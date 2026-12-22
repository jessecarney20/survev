import { DragonShape } from "../utils/dragonShape.ts";
import { v2, type Vec2 } from "../utils/v2.ts";
import type { AbstractMsg, BitStream } from "./net.ts";

//
// The Ice Dragon (server/src/game/iceDragon.ts, client/src/iceDragon.ts): sent to
// everybody with every update for as long as it is around, and once more when it is gone.
//

export enum DragonPhase {
    Gone,
    /** on its way in, circling, looking for someone */
    Hunting,
    /** down along the marked strip */
    Diving,
    /** had enough: off to the sea */
    Leaving,
    /** shot down */
    Falling,
    /** in the snow, about to go to pieces */
    Down,
}

/** it comes from and goes back to the sea off the edge of the map */
const FIELD = { min: -256, max: 1280, bits: 17 };

const writePos = (s: BitStream, pos: Vec2) => s.writeVec(pos, FIELD.min, FIELD.min, FIELD.max, FIELD.max, FIELD.bits);
const readPos = (s: BitStream) => s.readVec(FIELD.min, FIELD.min, FIELD.max, FIELD.max, FIELD.bits);

/** the strip of ground it is about to breathe on */
export interface DragonStrike {
    from: Vec2;
    to: Vec2;
    /** seconds until the frost gets there */
    time: number;
}

/** heights above this do not matter */
export const MAX_DRAGON_HEIGHT = 1.5;

export class DragonMsg implements AbstractMsg {
    phase = DragonPhase.Gone;
    /** its back: `DragonShape.points` points from the neck to the tip of the tail */
    spine: Vec2[] = [];
    /** 0 on the ground, 1 up where it circles */
    height = 1;
    /** 0 to 1 */
    healthT = 1;
    breathing = false;
    strike: DragonStrike | null = null;
    /** who shot it down (0: nobody has) */
    slayerId = 0;

    serialize(s: BitStream) {
        /* STRIP_FROM_PROD_CLIENT:START */
        s.writeBits(this.phase, 3);
        if (this.phase === DragonPhase.Gone) return;
        for (let i = 0; i < DragonShape.points; i++) writePos(s, this.spine[i]);
        s.writeFloat(this.height, 0, MAX_DRAGON_HEIGHT, 10);
        s.writeFloat(this.healthT, 0, 1, 12);
        s.writeBoolean(this.breathing);
        s.writeBoolean(this.strike !== null);
        if (this.strike) {
            writePos(s, this.strike.from);
            writePos(s, this.strike.to);
            s.writeFloat(this.strike.time, 0, 5, 9);
        }
        s.writeUint16(this.slayerId);
        /* STRIP_FROM_PROD_CLIENT:END */
    }

    deserialize(s: BitStream) {
        this.phase = s.readBits(3);
        if (this.phase === DragonPhase.Gone) return;
        this.spine = [];
        for (let i = 0; i < DragonShape.points; i++) this.spine.push(readPos(s));
        this.height = s.readFloat(0, MAX_DRAGON_HEIGHT, 10);
        this.healthT = s.readFloat(0, 1, 12);
        this.breathing = s.readBoolean();
        this.strike = s.readBoolean() ? { from: readPos(s), to: readPos(s), time: s.readFloat(0, 5, 9) } : null;
        this.slayerId = s.readUint16();
    }
}

/** how a boss on the ground is doing (the Frost Golem), sent a few times a second */
export class BossMsg implements AbstractMsg {
    /** its role */
    type = "";
    pos = v2.create(0, 0);
    /** 0 to 1 */
    healthT = 1;

    serialize(s: BitStream) {
        /* STRIP_FROM_PROD_CLIENT:START */
        s.writeGameType(this.type);
        writePos(s, this.pos);
        s.writeFloat(this.healthT, 0, 1, 12);
        /* STRIP_FROM_PROD_CLIENT:END */
    }

    deserialize(s: BitStream) {
        this.type = s.readGameType();
        this.pos = readPos(s);
        this.healthT = s.readFloat(0, 1, 12);
    }
}
