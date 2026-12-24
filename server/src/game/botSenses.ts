import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Player } from "./objects/player.ts";
import { clearShot, covered, onScreen } from "./sight.ts";

//
// The eyes and ears of a bot. It sees what a person in its place would have on the screen,
// no more: a better scope shows more, a roof or a bush hides people, a rock does not. It
// takes a moment to notice somebody, longer when they stand still at the edge of the picture.
// And it hears shots from further than it can see.
//

/** somebody it has seen */
export interface Contact {
    readonly player: Player;
    /** where that was last, and which way they were going */
    at: Vec2;
    vel: Vec2;
    /** when that was (on the bot's clock) */
    time: number;
    dist: number;
    /** when it notices them */
    noticeAt: number;
    /** nothing in the way of a bullet */
    clear: boolean;
}

/** shots are heard from this far away */
export const EARSHOT = 80;
/** whoever is out of sight for this long has to be noticed all over again */
const FORGET = 5;
/** nobody keeps an eye on more people than this */
const MOST = 6;

export class BotSenses {
    private readonly known = new Map<number, Contact>();
    /** the house they are in (its id), 0 outside */
    private house = 0;
    /** the last shots it heard from somebody it can't see: roughly where, and when */
    noise: { pos: Vec2; dist: number; at: number } | null = null;
    private readonly noted = new Map<number, number>();

    constructor(private readonly bot: AiBot) {}

    /** what it knows of somebody */
    of(player: Player) {
        return this.known.get(player.__id);
    }

    /** somebody it is watching right now: every tick, while they fight */
    follow(player: Player): Contact {
        const { clock, player: p } = this.bot;
        const dist = v2.distance(player.pos, p.pos);
        let c = this.known.get(player.__id);
        if (!c) {
            c = { player, at: player.pos, vel: player.moveVel, time: clock, dist, noticeAt: clock, clear: false };
            this.known.set(player.__id, c);
        }
        c.at = v2.copy(player.pos);
        c.dist = dist;
        return c;
    }

    /** a few times a second: the enemies on the screen it has noticed, closest first */
    look(attacker: Player | null): Contact[] {
        const { bot } = this;
        const { clock, game, player: p } = bot;
        this.house = p.roofed && p.layer === 0 ? game.botBarn.houses.at(p.pos) : 0;
        const near: Array<[number, Player]> = [];
        for (const other of game.playerBarn.livingPlayers) {
            if (other === p || other.dead || other.aloft || other.teamId === p.teamId) continue;
            if (!util.sameLayer(other.layer, p.layer) || !onScreen(p, other.pos)) continue;
            near.push([v2.distance(other.pos, p.pos), other]);
        }
        near.sort((a, b) => a[0] - b[0]);
        const seen: Contact[] = [];
        for (let i = 0; i < near.length; i++) {
            const [dist, other] = near[i];
            if (i >= MOST && other !== attacker) continue;
            // (whoever shoots gives themselves away)
            const loud = this.shotAgo(other) < 0.6;
            if (covered(game, p, other) && !(loud && !other.roofed)) continue;
            let c = this.known.get(other.__id);
            if (!c || clock - c.time > FORGET) {
                const noticeAt = other === attacker ? clock : clock + this.noticeTime(other, dist, loud);
                c = { player: other, at: other.pos, vel: other.moveVel, time: clock, dist, noticeAt, clear: false };
                this.known.set(other.__id, c);
            } else if (loud || other === attacker) {
                c.noticeAt = Math.min(c.noticeAt, clock + util.random(0.1, 0.3));
            }
            c.at = v2.copy(other.pos);
            c.vel = v2.copy(other.moveVel);
            c.time = clock;
            c.dist = dist;
            if (clock < c.noticeAt) continue;
            c.clear = clearShot(game, p.pos, other.pos, p.layer);
            seen.push(c);
        }
        return seen;
    }

    /** something that lies or stands there: is it on the screen, and not under a roof? */
    sees(thing: { __id: number; pos: Vec2 }): boolean {
        const { game, player: p } = this.bot;
        if (!onScreen(p, thing.pos, 1)) return false;
        if (p.layer !== 0) return true;
        const roof = game.botBarn.houses.over(thing);
        if (!roof || roof === this.house) return true;
        // (a look in at the door)
        return v2.distance(thing.pos, p.pos) < 9 && clearShot(game, p.pos, thing.pos, p.layer);
    }

    /** how long until they catch its eye */
    private noticeTime(other: Player, dist: number, loud: boolean) {
        const { react, player: p } = this.bot;
        let time = util.random(react[0], react[1]) * math.lerp(math.clamp(dist / p.zoom, 0, 1), 0.35, 1.5);
        if (loud) time *= 0.4;
        else if (v2.length(other.moveVel) < 1) time *= 1.35;
        return time;
    }

    /** seconds since somebody last pulled the trigger */
    private shotAgo(other: Player) {
        const shot = this.bot.game.botBarn.shots.get(other.__id);
        return shot ? this.bot.game.botBarn.time - shot.at : Infinity;
    }

    /** a few times a second: did somebody shoot over there? */
    listen() {
        const { bot } = this;
        const { game, player: p, clock } = bot;
        const { shots, time } = game.botBarn;
        if (this.noise && clock - this.noise.at > 12) this.noise = null;
        for (const [id, shot] of shots) {
            if (time - shot.at > 0.5 || shot.by === p || shot.by.teamId === p.teamId) continue;
            if ((this.noted.get(id) ?? -99) > clock - 1.5) continue;
            const dist = v2.distance(shot.pos, p.pos);
            if (dist > EARSHOT) continue;
            this.noted.set(id, clock);
            // (one hears which way it was, and roughly how far)
            const pos = v2.add(shot.pos, util.randomPointInCircle(3 + dist * 0.12));
            const old = this.noise;
            if (!old || clock - old.at > 2 || dist < old.dist + 6) this.noise = { pos, dist, at: clock };
        }
    }
}
