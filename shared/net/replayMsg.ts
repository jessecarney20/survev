import { DamageType } from "../gameConfig.ts";
import { math } from "../utils/math.ts";
import type { Vec2 } from "../utils/v2.ts";
import { type AbstractMsg, type BitStream, Constants } from "./net.ts";

//
// The match replay: where everyone was from the start on, every kill and the red
// zone. The server writes it down (server/src/game/replay.ts) and sends it when
// somebody's match is over; the results screen plays it back on the map
// (client/src/matchReplay.ts).
//

/** half a world unit is plenty on a map this size */
const POS_BITS = 11;
/** seconds */
const MAX_TIME = 4095;

/** where one player was: a point for each frame of the replay */
export interface ReplayTrack {
    id: number;
    /** the frame the first point belongs to */
    from: number;
    points: Vec2[];
    /** on a snowmobile, for each point */
    riding: boolean[];
}

export interface ReplayKill {
    /** seconds into the match */
    time: number;
    pos: Vec2;
    targetId: number;
    /** 0: nobody (the red zone, a meteor) */
    killerId: number;
    damageType: DamageType;
    itemType: string;
    mapType: string;
}

export interface ReplayCircle {
    pos: Vec2;
    rad: number;
}

export enum ReplayEventType {
    /** the Frost Golem woke up (`id`: its player) */
    Golem,
    /** the Legendary Drop landed */
    Legendary,
}

export interface ReplayEvent {
    type: ReplayEventType;
    time: number;
    pos: Vec2;
    id: number;
}

const writePos = (s: BitStream, pos: Vec2) => {
    s.writeMapPos({
        x: math.clamp(pos.x, 0, Constants.MaxPosition),
        y: math.clamp(pos.y, 0, Constants.MaxPosition),
    }, POS_BITS);
};
const readPos = (s: BitStream) => s.readMapPos(POS_BITS);

const writeCircle = (s: BitStream, { pos, rad }: ReplayCircle) => {
    writePos(s, pos);
    s.writeFloat(math.clamp(rad, 0, Constants.MaxPosition), 0, Constants.MaxPosition, POS_BITS);
};
const readCircle = (s: BitStream): ReplayCircle => ({
    pos: readPos(s),
    rad: s.readFloat(0, Constants.MaxPosition, POS_BITS),
});

const writeTime = (s: BitStream, time: number) => s.writeFloat(math.clamp(time, 0, MAX_TIME), 0, MAX_TIME, 18);
const readTime = (s: BitStream) => s.readFloat(0, MAX_TIME, 18);

export class ReplayMsg implements AbstractMsg {
    /** seconds between two frames */
    interval = 1;
    /** where it ends, in seconds into the match */
    length = 0;
    /** the match is over, so this is all of it */
    over = false;
    /** the last one standing, when it is over (0: nobody) */
    winnerId = 0;
    /** how many took part */
    total = 0;
    tracks: ReplayTrack[] = [];
    kills: ReplayKill[] = [];
    /** the edge of the red zone, for each frame */
    gas: ReplayCircle[] = [];
    /** where it would move to next, from `time` on */
    safe: Array<ReplayCircle & { time: number }> = [];
    events: ReplayEvent[] = [];

    serialize(s: BitStream) {
        /* STRIP_FROM_PROD_CLIENT:START */
        s.writeUint8(Math.round(this.interval));
        writeTime(s, this.length);
        s.writeBoolean(this.over);
        s.writeUint16(this.winnerId);
        s.writeUint16(this.total);
        s.writeArray(this.tracks, 10, (track) => {
            s.writeUint16(track.id);
            s.writeUint16(track.from);
            s.writeArray(track.points, 16, (pos, i) => {
                writePos(s, pos);
                s.writeBoolean(track.riding[i]);
            });
        });
        s.writeArray(this.kills, 10, (kill) => {
            writeTime(s, kill.time);
            writePos(s, kill.pos);
            s.writeUint16(kill.targetId);
            s.writeUint16(kill.killerId);
            s.writeUint8(kill.damageType);
            s.writeGameType(kill.itemType);
            s.writeMapType(kill.mapType);
        });
        s.writeArray(this.gas, 16, (circle) => writeCircle(s, circle));
        s.writeArray(this.safe, 8, (circle) => {
            writeTime(s, circle.time);
            writeCircle(s, circle);
        });
        s.writeArray(this.events, 8, (event) => {
            s.writeUint8(event.type);
            writeTime(s, event.time);
            writePos(s, event.pos);
            s.writeUint16(event.id);
        });
        /* STRIP_FROM_PROD_CLIENT:END */
    }

    deserialize(s: BitStream) {
        this.interval = s.readUint8();
        this.length = readTime(s);
        this.over = s.readBoolean();
        this.winnerId = s.readUint16();
        this.total = s.readUint16();
        this.tracks = s.readArray(10, () => {
            const track: ReplayTrack = { id: s.readUint16(), from: s.readUint16(), points: [], riding: [] };
            track.points = s.readArray(16, () => {
                const pos = readPos(s);
                track.riding.push(s.readBoolean());
                return pos;
            });
            return track;
        });
        this.kills = s.readArray(10, () => ({
            time: readTime(s),
            pos: readPos(s),
            targetId: s.readUint16(),
            killerId: s.readUint16(),
            damageType: s.readUint8(),
            itemType: s.readGameType(),
            mapType: s.readMapType(),
        }));
        this.gas = s.readArray(16, () => readCircle(s));
        this.safe = s.readArray(8, () => ({ time: readTime(s), ...readCircle(s) }));
        this.events = s.readArray(8, () => ({
            type: s.readUint8(),
            time: readTime(s),
            pos: readPos(s),
            id: s.readUint16(),
        }));
    }
}
