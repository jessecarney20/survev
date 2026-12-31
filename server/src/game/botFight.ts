import { GameObjectDefs, MapObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig } from "../../../shared/gameConfig.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot, GunInfo } from "./botBarn.ts";
import type { Contact } from "./botSenses.ts";
import type { Obstacle } from "./objects/obstacle.ts";

//
// How a bot fights: where it stands, when it ducks, which of its guns it takes. The way
// people do it: never still in the open, a step out from behind a tree, a burst, and back
// while the gun is loaded; round somebody who hides; in close with a shotgun.
//

/** how far it looks for the next place to be */
const RINGS = [2.4, 4.6];
const AROUND = 10;
/** something to hide behind is worth a few steps */
const NOOKS = 7;
/** loading or pumping a gun for longer than this: out of sight */
const SLOW = 0.45;
/** this close, with nothing that shoots: a knife is faster than loading */
const BLADE = 4.2;

/** how far something that blows up when it breaks really hurts (none more than 11 units) */
export function blastReach(explosion: string) {
    const blast = GameObjectDefs.typeToDefSafe(explosion);
    return blast?.type === "explosion" ? math.lerp(0.6, blast.rad.min, blast.rad.max) : 0;
}

export class BotFight {
    /** where it goes for the next moment */
    private spot: Vec2 | null = null;
    private spotTicker = 0;
    private lastWay = v2.create(0, 0);
    /** back behind something between two bursts */
    private ducking = false;
    private rhythm = 0;
    private hid = false;
    private shiftTicker = 0;
    private shiftWay = v2.create(0, 0);
    /** since when it can't hit them */
    private blocked = 0;
    /** seconds since it last changed guns, and since this fight began */
    private inHand = 9;
    private lasted = 0;
    /** how long after a shot the hand gets to the other gun: a new one every time */
    private lag = 0.2;
    /** the gun in their hands, and what was in it when it got there: did they shoot with it yet? */
    private taken = { slot: -1, ammo: 0 };
    /** how much longer the knife stays out */
    private bladeTicker = 0;
    /** a barrel next to them, and the ones it did not think of */
    private bomb: Obstacle | null = null;
    private bombTicker = 0;
    private readonly missed = new Set<number>();

    constructor(private readonly bot: AiBot) {}

    /** somebody new: think again */
    begin() {
        this.spot = null;
        this.lasted = 0;
        this.ducking = false;
        this.rhythm = util.random(0.6, 1.8);
        this.blocked = 0;
        this.bombTicker = util.random(0, 0.6);
        this.missed.clear();
    }

    // ------------------------------------------------------------ guns

    /** the gun for this moment */
    gun(dt: number, dist: number): GunInfo | null {
        const { bot } = this;
        const p = bot.player;
        const guns = bot.guns();
        this.inHand += dt;
        this.lasted += dt;
        // (an empty one is no choice as long as the other one shoots)
        const loaded = guns.filter((g) => p.weapons[g.slot].ammo > 0);
        const best = bot.chooseGun(dist, loaded.length ? loaded : guns);
        const held = guns.find((g) => g.slot === p.curWeapIdx);
        const inIt = held ? p.weapons[held.slot].ammo : 0;
        if (this.taken.slot !== p.curWeapIdx || inIt > this.taken.ammo) {
            this.taken = { slot: p.curWeapIdx, ammo: inIt };
        }
        if (this.blade(dt, dist, guns, held)) return null;
        const pick = this.pick(dist, guns, best, held);
        if (pick && pick !== held) {
            this.inHand = 0;
            this.lag = math.lerp(bot.skill, 0.45, 0.04) * util.random(0.6, 1.5);
        }
        return pick;
    }

    /** right in front of them, and nothing in their hands that shoots: the knife, or the fists */
    private blade(dt: number, dist: number, guns: GunInfo[], held?: GunInfo): boolean {
        const { bot } = this;
        const p = bot.player;
        this.bladeTicker -= dt;
        // (not at a Snowcat)
        if (!guns.length || !bot.manner.blades || bot.target?.shielded || dist > BLADE + 1.3) {
            this.bladeTicker = 0;
            return false;
        }
        if (this.bladeTicker > 0) return true;
        const ready = guns.map((g) =>
            p.weapons[g.slot].ammo <= 0 ? 9 : g === held ? p.weapons[g.slot].cooldown : this.readyIn(g, held)
        );
        if (dist > BLADE || Math.min(...ready) < 0.7) return false;
        this.bladeTicker = util.random(0.8, 1.5);
        return true;
    }

    /** seconds until `next` could shoot, if they changed to it right now (weaponManager.ts) */
    private readyIn(next: GunInfo, held?: GunInfo): number {
        const p = this.bot.player;
        const gun = (g: GunInfo) => GameObjectDefs.typeToDef(p.weapons[g.slot].type, "gun");
        const { switchDelay, deployGroup } = gun(next);
        // (two pump guns: no tricks with those)
        const stiff = !!held && deployGroup !== undefined && gun(held).deployGroup === deployGroup
            && p.weapons[held.slot].cooldown > 0;
        return p.freeSwitchTimer < 0 && !stiff ? GameConfig.player.baseSwitchDelay : switchDelay;
    }

    /**
     * In a moment changing guns goes a lot faster than right now. (Not much faster: then now is
     * better. The game lets them change fast once a second, and that is best kept for the shot
     * after the next one: two shots at once, a breath, and two again.)
     */
    private tooSoon(next: GunInfo, held: GunInfo): boolean {
        const soon = Math.max(0, this.bot.player.freeSwitchTimer) + GameConfig.player.baseSwitchDelay;
        return this.readyIn(next, held) > soon + 0.3;
    }

    private pick(dist: number, guns: GunInfo[], best: GunInfo | null, held?: GunInfo): GunInfo | null {
        const { bot } = this;
        const p = bot.player;
        if (!held || !best) return best;
        const mine = p.weapons[held.slot];
        const loading = p.actionType === GameConfig.Action.Reload;
        const other = guns.find((g) => g !== held);
        const spare = other && p.weapons[other.slot].ammo > 0
                && dist < Math.min(other.longRange ? 60 : 24, other.reach)
            ? other
            : null;
        if (spare && bot.manner.swaps) {
            // empty, and they are right here: the other gun is out faster than this one is loaded
            if (mine.ammo === 0 || loading) return spare;
            // a shot, and while this one is being pumped another one with the other gun
            const { fireDelay } = GameObjectDefs.typeToDef(mine.type, "gun");
            const shot = mine.ammo < this.taken.ammo && fireDelay - mine.cooldown > this.lag;
            const quicker = shot && mine.cooldown > this.readyIn(spare, held) + 0.1;
            if (quicker && !(spare.close && dist > 13) && !this.tooSoon(spare, held)) return spare;
            // the sniper is out and loaded: one shot with that first, and then the other gun
            const fresh = mine.ammo > 0 && mine.ammo >= this.taken.ammo && mine.cooldown < 0.5;
            const soon = Math.min(this.inHand, this.lasted) < 3;
            if (held.longRange && fresh && soon && dist > 9 && dist < held.reach) return held;
        }
        // (loading this one: get it done)
        if (loading && dist > 7) return held;
        if (best === held || mine.ammo <= 0 || dist > held.reach) return best;
        // nobody changes guns all the time, or to an empty one, or to one just like it
        const alike = best.close === held.close && best.longRange === held.longRange && best.power < held.power * 1.5;
        const settled = this.inHand > math.lerp(bot.skill, 1.5, 0.7);
        return !settled || alike || p.weapons[best.slot].ammo <= 0 || this.tooSoon(best, held) ? held : best;
    }

    /** something right next to them that blows up: a shot at that is worth ten at them */
    barrel(dt: number, foe: Contact): Obstacle | null {
        this.bombTicker -= dt;
        if (this.bombTicker <= 0) {
            this.bombTicker = 0.5;
            this.bomb = this.findBarrel(foe);
        }
        return this.bomb?.dead ? null : this.bomb;
    }

    private findBarrel(foe: Contact): Obstacle | null {
        const { bot } = this;
        const { game, player: p } = bot;
        for (const obj of game.grid.intersectCollider(collider.createCircle(foe.at, 6))) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !util.sameLayer(obj.layer, p.layer)) continue;
            const { explosion } = MapObjectDefs.typeToDef(obj.type, "obstacle");
            if (!explosion || this.missed.has(obj.__id)) continue;
            const reach = blastReach(explosion);
            // (not with one of us standing there)
            const safe = [p, ...bot.squad.mates].every((m) => v2.distance(m.pos, obj.pos) > reach + 2.5);
            if (!safe || v2.distance(foe.at, obj.pos) > reach) continue;
            const { min, max } = collider.toAabb(obj.collider);
            const edge = v2.create(math.clamp(p.pos.x, min.x, max.x), math.clamp(p.pos.y, min.y, max.y));
            const short = v2.sub(edge, v2.mul(v2.normalizeSafe(v2.sub(edge, p.pos)), 0.3));
            if (!bot.lineOfSight(p.pos, short)) continue;
            // (right in the way it is hard to overlook)
            if (!foe.clear || Math.random() < 0.1 + bot.skill * 0.65) return obj;
            this.missed.add(obj.__id);
        }
        return null;
    }

    // ------------------------------------------------------------ feet

    /** every tick: which way to walk */
    move(dt: number, foe: Contact, gun: GunInfo | null): Vec2 {
        const { bot } = this;
        const p = bot.player;
        if (!gun) return this.brawl(foe);

        this.blocked = foe.clear ? 0 : this.blocked + dt;
        this.rhythm -= dt;
        if (this.rhythm <= 0) {
            // out for a burst, back for a breath
            this.ducking = !this.ducking && Math.random() < bot.manner.hugs;
            this.rhythm = this.ducking ? util.random(0.35, 0.9) : util.random(0.9, 2.4);
        }
        const busy = p.actionType !== GameConfig.Action.None;
        const pumping = bot.skill > 0.45 && p.weapons[gun.slot].cooldown > SLOW;
        // they are behind something: the patient ones wait for them, the others go round it
        const waiting = !foe.clear && this.blocked < bot.manner.patience;
        const hide = busy || pumping || waiting || (this.ducking && foe.clear);

        this.spotTicker -= dt;
        // that hurt: away from here
        if (bot.clock - bot.hurtTime < 0.05) this.spotTicker = Math.min(this.spotTicker, util.random(0, 0.25));
        const there = !!this.spot && v2.distance(this.spot, p.pos) < 0.6;
        if (!this.spot || (there && !this.hid) || this.spotTicker <= 0 || hide !== this.hid) {
            this.hid = hide;
            this.spot = this.find(foe, gun, hide);
            this.spotTicker = util.random(0.35, 0.95) * (hide ? 1.4 : 1);
            this.lastWay = v2.normalizeSafe(v2.sub(this.spot, p.pos), this.lastWay);
        }
        const way = v2.sub(this.spot, p.pos);
        return v2.length(way) < 0.5 ? this.shift(dt, foe) : way;
    }

    /** behind something and waiting: a little to and fro, never out in the open */
    private shift(dt: number, foe: Contact): Vec2 {
        const { bot } = this;
        const p = bot.player;
        this.shiftTicker -= dt;
        if (this.shiftTicker <= 0) {
            this.shiftTicker = util.random(0.15, 0.6);
            const side = v2.perp(v2.normalizeSafe(v2.sub(foe.at, p.pos), p.dir));
            const way = v2.mul(side, Math.random() < 0.5 ? 1 : -1);
            const to = v2.add(p.pos, v2.mul(way, 1.8));
            const fine = bot.clearAt(to) && (foe.clear || !bot.lineOfSight(to, foe.at));
            this.shiftWay = fine ? way : v2.create(0, 0);
        }
        return this.shiftWay;
    }

    /** the best place to be for the next moment */
    private find(foe: Contact, gun: GunInfo, hide: boolean): Vec2 {
        const { bot } = this;
        const p = bot.player;
        const { gas } = bot.game;
        const dist = v2.distance(foe.at, p.pos);
        const dir = v2.normalizeSafe(v2.sub(foe.at, p.pos), p.dir);
        const side = v2.perp(dir);
        const ideal = this.distance(gun, foe, dir);
        const { hugs } = bot.manner;

        const places = this.nooks(foe.at, hide);
        const turn = Math.random() * Math.PI;
        for (let i = 0; i < AROUND; i++) {
            const a = turn + (i / AROUND) * Math.PI * 2;
            places.push(v2.add(p.pos, v2.mul(v2.create(Math.cos(a), Math.sin(a)), RINGS[i % RINGS.length])));
        }
        let best = v2.copy(p.pos);
        // (right here: fine behind something, not in the open. Beginners don't know that)
        let bestScore = hide && !foe.clear ? 2.4 : math.lerp(bot.skill, 0.9, -0.6);
        // people keep going the way they went, or turn on their heels
        const again = Math.random() < 0.55 ? 0.5 : -0.6;
        for (const at of places) {
            const off = v2.sub(at, p.pos);
            const far = v2.length(off);
            if (!bot.clearAt(at) || (far > 3 && !bot.clearAt(v2.add(p.pos, v2.mul(off, 0.5))))) continue;
            const way = v2.normalizeSafe(off, side);
            const d = v2.distance(at, foe.at);
            const open = bot.lineOfSight(at, foe.at);
            let score = util.random(0, 0.8);
            if (hide) {
                score += (open ? 0 : 2.6) - far * 0.12 + (d - dist) * 0.05;
            } else {
                score += open ? 1.6 : hugs * 0.4;
                score -= Math.min(2.4, Math.abs(d - ideal) / 6);
                // across their line of fire, not along it
                score += Math.abs(v2.dot(way, side)) * 0.7;
                if (open && hugs > 0.25) {
                    // one step from being out of sight again
                    const step = v2.mul(side, 2.6);
                    if (!bot.lineOfSight(v2.add(at, step), foe.at) || !bot.lineOfSight(v2.sub(at, step), foe.at)) {
                        score += hugs * 1.5;
                    }
                }
            }
            score += v2.dot(way, this.lastWay) * again;
            if (v2.distance(at, gas.currentPos) > gas.currentRad * 0.95) score -= 4;
            if (score > bestScore) {
                bestScore = score;
                best = at;
            }
        }
        return best;
    }

    /** next to the trees, rocks and crates around here: behind them, or beside them with a view */
    private nooks(foe: Vec2, hide: boolean): Vec2[] {
        const { bot } = this;
        const p = bot.player;
        const out: Array<{ dist: number; at: Vec2[] }> = [];
        for (const obj of bot.game.grid.intersectCollider(collider.createCircle(p.pos, NOOKS))) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !obj.collidable || obj.isWall || obj.isDoor) continue;
            if (!util.sameLayer(obj.layer, p.layer) || obj.height < GameConfig.bullet.height) continue;
            // (nobody who knows them hides behind a barrel)
            if (MapObjectDefs.typeToDef(obj.type, "obstacle").explosion) continue;
            const { min, max } = collider.toAabb(obj.collider);
            const half = v2.mul(v2.sub(max, min), 0.5);
            const size = Math.max(half.x, half.y);
            if (size < 0.8 || size > 5) continue;
            const mid = v2.add(min, half);
            const away = v2.normalizeSafe(v2.sub(mid, foe));
            const side = v2.perp(away);
            const reach = (d: Vec2) => Math.abs(d.x) * half.x + Math.abs(d.y) * half.y;
            const at = hide
                ? [v2.add(mid, v2.mul(away, reach(away) + 1.2))]
                : [1, -1].map((s) =>
                    v2.add(mid, v2.add(v2.mul(side, s * (reach(side) + 1.25)), v2.mul(away, reach(away) * 0.6)))
                );
            out.push({ dist: v2.distance(mid, p.pos), at });
        }
        return out.sort((a, b) => a.dist - b.dist).slice(0, 3).flatMap((n) => n.at);
    }

    /** how far away it wants to be from them with this gun */
    private distance(gun: GunInfo, foe: Contact, dir: Vec2) {
        const { bot } = this;
        const p = bot.player;
        // nobody backs out of their own screen
        const edge = Math.min(
            p.zoom / Math.max(0.01, Math.abs(dir.x)),
            (p.zoom * 9) / 16 / Math.max(0.01, Math.abs(dir.y)),
        );
        let want = Math.min(gun.ideal * (1.15 - bot.aggression * 0.35), edge * 0.8);
        // nobody walks up to a Snowcat
        if (foe.player.shielded) return Math.max(want, 18);
        // caught with a bandage or an empty gun: now
        if (foe.player.actionType !== GameConfig.Action.None && bot.skill + bot.aggression > 0.8) want *= 0.5;
        return want;
    }

    /** fists: in, a punch, and out of their reach again */
    private brawl(foe: Contact): Vec2 {
        const { bot } = this;
        const p = bot.player;
        const to = v2.sub(foe.player.pos, p.pos);
        const dist = v2.length(to);
        const dir = v2.normalizeSafe(to, p.dir);
        const ready = p.weapons[GameConfig.WeaponSlot.Melee].cooldown < 0.12;
        const round = v2.mul(v2.perp(dir), bot.strafeDir);
        if (ready || dist > 4.5) return dist > 1.9 ? v2.add(dir, v2.mul(round, 0.25)) : round;
        return bot.skill > 0.3 ? v2.add(v2.mul(dir, -1), v2.mul(round, 0.6)) : round;
    }
}
