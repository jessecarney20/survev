import type { KillMsg } from "../../../shared/net/killMsg.ts";
import * as net from "../../../shared/net/net.ts";
import {
    type ReplayCircle,
    type ReplayEvent,
    ReplayEventType,
    type ReplayKill,
    ReplayMsg,
    type ReplayTrack,
} from "../../../shared/net/replayMsg.ts";
import { v2 } from "../../../shared/utils/v2.ts";
import type { Client } from "./client.ts";
import type { Game } from "./game.ts";
import type { Player } from "./objects/player.ts";

//
// Writes down the match for the replay on the results screen: where everyone is, once
// a second, every kill and the red zone. Whoever's match is over gets it (shared/net/
// replayMsg.ts, played by client/src/matchReplay.ts).
//

/** seconds between two frames, to begin with */
const INTERVAL = 1;
/** this much fits: when there is more, every second frame goes, and from then on they
    are taken half as often (a message of about 45 KB at most) */
const MAX_SIZE = 15000;
/** the message with some room */
const BUFFER = 65536;

export class ReplayRecorder {
    private interval = INTERVAL;
    /** how many have been taken */
    private frames = 0;
    private size = 0;
    private tracks = new Map<Player, ReplayTrack>();
    private kills: ReplayKill[] = [];
    private gas: ReplayCircle[] = [];
    private safe: Array<ReplayCircle & { time: number }> = [];
    private events: ReplayEvent[] = [];
    private seen = new Set<ReplayEventType>();
    /** who has it already, and whether that was all of it */
    private sent = new WeakMap<Client, boolean>();

    constructor(readonly game: Game) {}

    update() {
        const { game } = this;
        if (!game.started || game.over) return;
        this.watch();
        while (game.startedTime >= this.frames * this.interval) this.take();
        if (this.size > MAX_SIZE) this.thin();
    }

    private take() {
        const { game } = this;
        for (const player of game.playerBarn.livingPlayers) {
            let track = this.tracks.get(player);
            if (!track) {
                track = { id: player.__id, from: this.frames, points: [], riding: [] };
                this.tracks.set(player, track);
            }
            track.points.push(v2.copy(player.pos));
            track.riding.push(!!player.vehicle);
        }
        this.gas.push({ pos: v2.copy(game.gas.currentPos), rad: game.gas.currentRad });
        this.size += game.playerBarn.livingPlayers.length + 2;
        this.frames++;
    }

    /** half as many frames, twice as far apart */
    private thin() {
        for (const track of this.tracks.values()) {
            const even = (_: unknown, i: number) => (track.from + i) % 2 === 0;
            track.points = track.points.filter(even);
            track.riding = track.riding.filter(even);
            track.from = Math.ceil(track.from / 2);
        }
        this.gas = this.gas.filter((_, i) => i % 2 === 0);
        this.interval *= 2;
        this.frames = this.gas.length;
        this.size = this.frames * 2;
        for (const track of this.tracks.values()) this.size += track.points.length;
    }

    /** things that happen once, and the next circle */
    private watch() {
        const { gas, map, frostGolem, startedTime: time } = this.game;
        const last = this.safe[this.safe.length - 1];
        if (!last || last.rad !== gas.radNew || !v2.eq(last.pos, gas.posNew)) {
            this.safe.push({ time, pos: v2.copy(gas.posNew), rad: gas.radNew });
        }
        const once = (type: ReplayEventType, what: { pos: { x: number; y: number }; id?: number } | null) => {
            if (!what || this.seen.has(type)) return;
            this.seen.add(type);
            this.events.push({ type, time, pos: v2.copy(what.pos), id: what.id ?? 0 });
        };
        const golem = frostGolem.player;
        once(ReplayEventType.Golem, golem && { pos: golem.pos, id: golem.__id });
        once(ReplayEventType.Legendary, map.legendaryCrate);
    }

    kill(target: Player, msg: KillMsg) {
        if (!this.game.started) return;
        this.kills.push({
            time: this.game.startedTime,
            pos: v2.copy(target.pos),
            targetId: target.__id,
            killerId: msg.killCreditId || msg.killerId,
            damageType: msg.damageType,
            itemType: msg.itemSourceType,
            mapType: msg.mapSourceType,
        });
    }

    /** what someone gets to see */
    messageFor(client: Client) {
        const { game } = this;
        const me = client.player;
        const msg = new ReplayMsg();
        msg.interval = this.interval;
        msg.length = game.startedTime;
        msg.over = game.over;
        msg.winnerId = game.over ? game.playerBarn.contenders[0]?.__id ?? 0 : 0;
        msg.total = this.tracks.size;
        for (const [player, track] of this.tracks) {
            // while the match goes on, real people who are still in it stay out of the picture
            const secret = !game.over && !player.dead && !player.client.isAiBot
                && player !== me && player !== me?.killedBy && player.teamId !== me?.teamId;
            if (!secret) msg.tracks.push(track);
        }
        msg.kills = this.kills;
        msg.gas = this.gas;
        msg.safe = this.safe;
        msg.events = this.events;
        return msg;
    }

    /** (right away: the messages of a tick share a buffer that this one would fill) */
    send(client: Client | undefined) {
        if (!client || client.isAiBot || client.socket.closed() || !this.frames) return;
        const known = this.sent.get(client);
        if (known || (known === false && !this.game.over)) return;
        this.sent.set(client, this.game.over);
        client.sendInstantMsg(net.MsgType.Replay, this.messageFor(client), BUFFER);
    }

    /** the match is over: all of it, for everyone who is still here */
    finish() {
        for (const client of this.game.clientBarn.clients) this.send(client);
    }
}
