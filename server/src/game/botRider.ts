import { ballFlight, turretPos } from "../../../shared/defs/gameObjects/vehicleDefs.ts";
import { MapObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig } from "../../../shared/gameConfig.ts";
import * as net from "../../../shared/net/net.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { coldet, type Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Player } from "./objects/player.ts";
import type { Vehicle } from "./objects/vehicle.ts";

//
// How bots use snowmobiles. A bot takes one when it has somewhere far to go (the
// next safe zone, the Legendary Drop) or just feels like a ride, steers round what
// it can't break, and gets off when it arrives, when a fight is better on foot, or
// when the sled is about to blow. The pushy ones run people over.
//
// The Snowcat they take whenever they get the chance, and stay in it: it goes for
// whoever they see, firing its cannon. When a teammate drives one, they hop on the deck.
//
// In a squad nobody goes for a ride alone: a sled is there to keep up with the others.
//

/** the nearest something has to be for a ride to be worth it */
const FAR = 55;
/** how far a bot walks for a sled, and for a Snowcat */
const WALK = 32;
const WALK_FOR_CANNON = 50;
/** ...and for a place on a teammate's deck */
const WALK_TO_DECK = 20;
/** headings to try, fanning out from where it wants to go */
const FAN = [0, 1, -1, 2, -2, 3, -3, 4, -4, 5, -5, 6, -6, 8, -8, 10, -10, 12].map((i) => (i * Math.PI) / 12);
/** the sled and a bit of air on each side; the Snowcat with its plough */
const CLEAR_RAD = 1.75;
const CLEAR_RAD_TRACKED = 3.4;
/** how far a Snowcat stays from whoever it shells */
const CANNON_DISTANCE = 25;

type Trip = { pos: Vec2; why: "gas" | "legendary" | "roam" | "squad" };

export class BotRider {
    /** the sled it is walking to */
    sled: Vehicle | null = null;
    private giveUp = 0;
    /** sleds that are no use for now (vehicle id -> until when) */
    private skip = new Map<number, number>();
    private nextLook = util.random(4, 12);
    /** half the bots ride for the fun of it, the rest only when it is far */
    private likes = Math.random() < 0.5;

    trip: Trip | null = null;
    /** someone it is trying to run over, and until when */
    prey: Player | null = null;
    private preyUntil = 0;
    private preySeen = 0;
    /** the last enemy it made up its mind about, and when */
    private judged: { id: number; at: number } = { id: 0, at: -99 };
    private leaving = 0;

    private dir = v2.create(1, 0);
    private steerTicker = 0;
    private stuckTicker = 0;
    private stuckCount = 0;
    private lastPos = v2.create(0, 0);
    private escape: { dir: Vec2; until: number } | null = null;

    /** at the cannon: how far off it aims, and until when */
    private slip = v2.create(0, 0);
    private slipTicker = 0;
    /** how long until it pulls the trigger, once the cannon is loaded */
    private trigger = 0;
    /** on the deck: how long nobody has been driving */
    private driverless = 0;

    /** what it got up to, for the match simulator */
    stats = { rides: 0, time: 0, dist: 0, stuck: 0, bailed: 0, cannon: 0, shots: 0, deck: 0 };

    constructor(readonly bot: AiBot) {}

    /** who we go along with, if they are not sitting on our own deck */
    private get ahead() {
        const { squad, player } = this.bot;
        const { ahead } = squad;
        return ahead && player.vehicle && ahead.vehicle === player.vehicle ? null : ahead;
    }

    // ------------------------------------------------------------ on foot

    /** a few times a second: is there a sled worth taking? */
    look() {
        const bot = this.bot;
        const p = bot.player;
        const sled = this.sled;
        if (sled) {
            if (sled.placeFor(p) < 0 || bot.clock > this.giveUp || bot.target || p.layer !== 0) {
                this.skip.set(sled.__id, bot.clock + 15);
                this.sled = null;
            }
            return;
        }
        if (p.vehicle || p.downed || p.layer !== 0 || bot.target || bot.clock < this.nextLook) return;
        this.nextLook = bot.clock + util.random(0.7, 1.4);

        let best: Vehicle | null = null;
        let bestDist = Infinity;
        const { ahead } = this;
        for (const vehicle of bot.game.vehicleBarn.vehicles) {
            const place = vehicle.placeFor(p);
            if (place < 0 || vehicle.healthT < 0.4) continue;
            if ((this.skip.get(vehicle.__id) ?? 0) > bot.clock) continue;
            const dist = v2.distance(vehicle.pos, p.pos);
            const walk = place > 0 ? WALK_TO_DECK : vehicle.def.turret ? WALK_FOR_CANNON : WALK;
            // (a cannon is worth the longer walk)
            const cost = vehicle.def.turret ? dist * 0.5 : dist;
            if (dist > walk || (place > 0 && vehicle.speed > 9) || cost >= bestDist) continue;
            if (ahead && vehicle.def.turret && v2.distance(vehicle.pos, ahead.pos) > WALK_FOR_CANNON) continue;
            best = vehicle;
            bestDist = cost;
        }
        if (!best) return;
        if (best.def.turret) {
            // no question about that one
            if (bot.guns().length === 0 && best.driver) return;
            this.trip = null;
            this.sled = best;
            this.giveUp = bot.clock + 6 + v2.distance(best.pos, p.pos) / 5;
            return;
        }
        const trip = this.plan();
        const riding = trip?.why === "squad" && !!ahead?.vehicle;
        if (!trip || (!riding && v2.distance(trip.pos, p.pos) < bestDist * 1.5)) return;
        this.trip = trip;
        this.sled = best;
        this.giveUp = bot.clock + 5 + bestDist / 6;
    }

    /** on the way to a sled: which way to walk (it hops on when it gets there) */
    walk(): Vec2 | null {
        const sled = this.sled;
        if (!sled) return null;
        const p = this.bot.player;
        if (this.bot.game.vehicleBarn.rideableBy(p)?.mount(p)) {
            this.sled = null;
            this.stats.rides++;
            if (p.shielded) this.stats.cannon++;
            else if (p.vehicle!.driver !== p) this.stats.deck++;
            this.driverless = 0;
            this.prey = null;
            this.leaving = 0;
            this.escape = null;
            this.stuckTicker = 0;
            this.stuckCount = 0;
            this.steerTicker = 0;
            this.dir = p.vehicle!.dir;
            this.lastPos = v2.copy(p.vehicle!.pos);
            return v2.create(0, 0);
        }
        return v2.sub(sled.pos, p.pos);
    }

    /** somewhere worth riding to */
    private plan(): Trip | null {
        const bot = this.bot;
        const p = bot.player;
        const { gas, map } = bot.game;

        const { ahead } = this;
        if (ahead) {
            const behind = v2.distance(ahead.pos, p.pos);
            return behind > (ahead.vehicle ? 8 : FAR) ? { pos: v2.copy(ahead.pos), why: "squad" } : null;
        }
        if (v2.distance(p.pos, gas.posNew) - gas.radNew * 0.8 > FAR) {
            return { pos: this.openSpot(gas.posNew, gas.radNew * 0.6), why: "gas" };
        }
        const crate = map.legendaryCrate;
        if (crate && !crate.dead && crate.button?.canUse && crate.layer === 0) {
            const dist = v2.distance(crate.pos, p.pos);
            if (dist > FAR && dist < 120 + bot.aggression * 140) return { pos: v2.copy(crate.pos), why: "legendary" };
        }
        if (!this.likes || gas.radNew < 60 || bot.squad.mates.length) return null;
        // done looting, or no gun yet and bold enough to use the sled as one
        const guns = bot.guns().length;
        if (guns === 0 ? bot.temper < 0.6 : !!bot.lootTarget || !!bot.crate) return null;
        return { pos: this.roamTo(), why: "roam" };
    }

    private roamTo() {
        const { gas } = this.bot.game;
        const from = this.bot.player.pos;
        for (let i = 0; i < 8; i++) {
            const pos = this.openSpot(v2.add(from, v2.randomUnit(util.random(80, 170))), 8);
            if (v2.distance(pos, gas.posNew) < gas.radNew * 0.8) return pos;
        }
        return this.openSpot(gas.posNew, gas.radNew * 0.6);
    }

    /** a clear bit of dry ground somewhere in a circle */
    private openSpot(center: Vec2, rad: number) {
        const { map } = this.bot.game;
        let pos = v2.copy(center);
        for (let i = 0; i < 8; i++) {
            pos = v2.add(center, v2.randomUnit(rad * Math.sqrt(Math.random())));
            map.clampToMapBounds(pos, map.shoreInset + 6);
            if (this.bot.clearAt(pos) && !map.isOnWater(pos, 0)) break;
        }
        return pos;
    }

    // ------------------------------------------------------------ riding

    /** every tick on the sled: which way to steer (nothing at all lets it run out) */
    drive(dt: number, msg: net.InputMsg, away: Vec2 | null): Vec2 {
        const sled = this.bot.player.vehicle!;
        if (sled.driver !== this.bot.player) {
            this.rideAlong(dt, msg, sled);
            return v2.create(0, 0);
        }
        const dir = this.choose(dt, msg, away);
        return this.dodge(sled) ?? dir;
    }

    /** on a teammate's deck: nothing to do but shoot, and get off in time */
    private rideAlong(dt: number, msg: net.InputMsg, sled: Vehicle) {
        this.stats.time += dt;
        this.driverless = sled.driver ? 0 : this.driverless + dt;
        if (sled.healthT > 0.18 && this.driverless < 1.5) return;
        this.skip.set(sled.__id, this.bot.clock + 25);
        msg.addInput(GameConfig.Input.Interact);
    }

    /** in the Snowcat: where the cannon points, and when it fires */
    aimCannon(dt: number, msg: net.InputMsg) {
        const { bot } = this;
        const p = bot.player;
        const sled = p.vehicle!;
        const gun = sled.def.turret!;
        const pivot = turretPos(sled.def, sled.pos, sled.heading);
        msg.shootStart = false;
        msg.shootHold = false;
        const foe = bot.target && !bot.target.dead && bot.visible ? bot.target : null;
        let aim: Vec2;
        if (foe) {
            // ahead of them, and off by a little that changes with every shot
            this.slipTicker -= dt;
            if (this.slipTicker <= 0) {
                this.slipTicker = util.random(0.8, 1.6);
                this.slip = v2.randomUnit(util.random(0, 1) * math.lerp(bot.skill, 5.5, 1.2));
            }
            const dist = v2.distance(foe.pos, pivot);
            const lead = v2.mul(foe.moveVel, (ballFlight(dist) + 0.15) * (0.3 + bot.skill * 0.7));
            aim = v2.add(v2.add(foe.pos, lead), this.slip);
            const to = v2.sub(aim, pivot);
            const off = Math.abs(math.angleDiff(sled.turret!, Math.atan2(to.y, to.x)));
            const close = math.clamp(2 / v2.length(to), 0.07, 0.25);
            if (sled.reload > 0) {
                // (nobody fires the very moment it is loaded, every time)
                this.trigger = util.random(0.1, 0.9) * (1.7 - bot.skill);
            } else if (off < close && v2.length(to) < gun.range.max + 3 && (this.trigger -= dt) <= 0) {
                msg.shootStart = true;
                this.stats.shots++;
            }
        } else {
            // (it swings about a bit: someone is in there, looking)
            const look = sled.heading + Math.sin(bot.clock * 0.6 + p.__id) * 0.7;
            aim = v2.add(pivot, v2.mul(v2.create(Math.cos(look), Math.sin(look)), 22));
        }
        const from = v2.sub(aim, p.pos);
        msg.toMouseDir = v2.normalizeSafe(from, sled.dir);
        msg.toMouseLen = math.clamp(v2.length(from), 1, net.Constants.MouseMaxDist);
    }

    /** a barrel right ahead: hard round the short way (steering that far from the nose brakes, too) */
    private dodge(sled: Vehicle): Vec2 | null {
        const { pos, speed, heading } = sled;
        if (speed < 7 || sled.airborne > 0 || sled.def.tracked) return null;
        const way = v2.normalizeSafe(sled.vel, sled.dir);
        const far = 3 + speed * 0.75;
        let nearest = far;
        let out: Vec2 | null = null;
        const area = collider.createCircle(v2.add(pos, v2.mul(way, far / 2)), far / 2 + 3);
        for (const obj of this.bot.game.grid.intersectCollider(area)) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !util.sameLayer(obj.layer, 0)) continue;
            if (!MapObjectDefs.typeToDef(obj.type, "obstacle").explosion) continue;
            const to = v2.sub(obj.pos, pos);
            const along = v2.dot(to, way);
            const side = way.x * to.y - way.y * to.x;
            if (along < 0 || along > nearest || Math.abs(side) > 3.3) continue;
            nearest = along;
            const turn = heading + (side > 0 ? -1.9 : 1.9);
            out = v2.create(Math.cos(turn), Math.sin(turn));
        }
        return out;
    }

    /** where it wants to go */
    private choose(dt: number, msg: net.InputMsg, away: Vec2 | null): Vec2 {
        const bot = this.bot;
        const p = bot.player;
        const sled = p.vehicle!;
        const gas = bot.game.gas;
        this.stats.time += dt;
        this.stats.dist += sled.speed * dt;

        // it is going to blow
        const { tracked } = sled.def;
        if (sled.healthT < 0.2) {
            this.stats.bailed++;
            this.skip.set(sled.__id, bot.clock + 99);
            msg.addInput(GameConfig.Input.Interact);
            return v2.create(0, 0);
        }

        const foe = bot.target && !bot.target.dead ? bot.target : null;
        this.judge(foe, sled);

        const inGas = v2.distance(p.pos, gas.currentPos) > gas.currentRad * 0.95;
        if (this.leaving > 0 && !inGas) {
            this.leaving += dt;
            // off once it has slowed, or straight away if it takes too long
            if (sled.speed < 9 || this.leaving > 1.4) {
                this.skip.set(sled.__id, bot.clock + util.random(6, 14));
                msg.addInput(GameConfig.Input.Interact);
            }
            return v2.create(0, 0);
        }

        // where to
        let goal: Vec2;
        let hunting = false;
        if (away) {
            goal = v2.add(sled.pos, v2.mul(v2.normalizeSafe(away), 30));
        } else if (inGas) {
            goal = gas.posNew;
        } else if (this.prey) {
            hunting = true;
            goal = this.intercept(this.prey, sled);
        } else {
            const { ahead } = this;
            if (ahead) this.trip = { pos: v2.copy(ahead.pos), why: "squad" };
            else if (this.trip?.why === "squad") this.trip = null;
            this.trip ??= { pos: this.roamTo(), why: "roam" };
            // the safe zone moved while we were out for a ride
            if (v2.distance(this.trip.pos, gas.posNew) > gas.radNew * 0.95) this.trip = this.plan() ?? this.trip;
            goal = this.trip.pos;
            const near = v2.distance(goal, sled.pos) < (ahead ? 10 : 5) + sled.speed * 0.75;
            // (they are riding, too, or this is the Snowcat: wait for them up here)
            if (near && ahead && (tracked || ahead.vehicle)) return v2.create(0, 0);
            if (near) {
                // there: get off, or carry on if it is only out for a ride
                if (tracked || (this.trip.why === "roam" && this.stats.time < 60 && Math.random() < 0.6)) {
                    this.trip = { pos: this.roamTo(), why: "roam" };
                } else {
                    this.trip = null;
                    this.leaving = dt;
                    return v2.create(0, 0);
                }
            }
        }

        // nose against a wall: come round to wherever there is room
        this.stuckTicker += dt;
        // (belts turning on the spot are not stuck, and take their time with what they push over)
        if (tracked && Math.abs(sled.turnVel) > 0.5) this.stuckTicker = 0;
        if (this.stuckTicker > (tracked ? 1.7 : 0.8)) {
            this.stuckTicker = 0;
            if (v2.distance(sled.pos, this.lastPos) < 1.5) {
                this.stats.stuck++;
                if (++this.stuckCount >= 4) {
                    this.stuckCount = 0;
                    this.skip.set(sled.__id, bot.clock + 40);
                    this.leaving = 1.4;
                }
                this.escape = { dir: this.wayOut(sled), until: bot.clock + (tracked ? 2.4 : 1.1) };
            } else if (this.stuckCount > 0 && v2.distance(sled.pos, this.lastPos) > 6) {
                this.stuckCount--;
            }
            this.lastPos = v2.copy(sled.pos);
        }
        if (this.escape && bot.clock < this.escape.until) return this.escape.dir;
        this.escape = null;

        this.steerTicker -= dt;
        if (this.steerTicker <= 0) {
            this.steerTicker = 0.08;
            this.dir = this.pick(goal, sled, hunting);
        }
        return this.dir;
    }

    /** an enemy in sight: run them over, get off and fight, or ride on */
    private judge(foe: Player | null, sled: Vehicle) {
        const bot = this.bot;
        if (this.prey) {
            const prey = this.prey;
            if (prey === foe && bot.visible) this.preySeen = bot.clock;
            if (
                prey.dead || prey.layer !== 0 || sled.healthT < 0.35
                || bot.clock > this.preyUntil || bot.clock - this.preySeen > 2
            ) this.prey = null;
            return;
        }
        if (!foe || !bot.visible || this.leaving > 0) return;
        if (this.judged.id === foe.__id && bot.clock - this.judged.at < 9) return;
        this.judged = { id: foe.__id, at: bot.clock };

        const dist = v2.distance(foe.pos, sled.pos);
        if (sled.def.turret) {
            // after them, cannon and all
            if (foe.layer !== 0 || dist > 60) return;
            this.prey = foe;
            this.preySeen = bot.clock;
            this.preyUntil = bot.clock + util.random(12, 20);
            return;
        }
        const bold = bot.aggression > (foe.vehicle ? 0.75 : 0.5) && sled.healthT > 0.45 && foe.bossScale <= 0;
        if (bold && foe.layer === 0 && dist < 38) {
            this.prey = foe;
            this.preySeen = bot.clock;
            this.preyUntil = bot.clock + util.random(6, 11);
        } else if (this.trip?.why !== "gas" && dist < 26 && bot.guns().length > 0) {
            this.leaving = 0.01;
        }
    }

    /** where someone will be when the sled gets there */
    private intercept(prey: Player, sled: Vehicle): Vec2 {
        const to = v2.sub(prey.pos, sled.pos);
        const dist = v2.length(to);
        const off = Math.abs(math.angleDiff(sled.heading, Math.atan2(to.y, to.x)));
        if (sled.def.tracked) {
            // the cannon does the work: round them at a distance, over those who come too close
            if (dist < 12 && off < 0.8) return v2.add(prey.pos, v2.mul(v2.normalizeSafe(to), 5));
            const round = v2.rotate(v2.normalizeSafe(v2.neg(to), v2.neg(sled.dir)), sled.__id % 2 ? 0.7 : -0.7);
            return v2.add(prey.pos, v2.mul(round, CANNON_DISTANCE));
        }
        // too close to turn in on them: straight on, and come back round
        if (dist < 9 && off > 0.9 && sled.speed > 10) return v2.add(sled.pos, v2.mul(sled.dir, 14));
        const time = math.clamp(dist / Math.max(sled.speed, 14), 0, 1.3);
        const lead = v2.mul(prey.moveVel, time * (0.3 + this.bot.skill * 0.7));
        // through them, not up to them
        return v2.add(v2.add(prey.pos, lead), v2.mul(v2.normalizeSafe(to), 5));
    }

    /** the heading closest to the goal that has room ahead */
    private pick(goal: Vec2, sled: Vehicle, hunting: boolean): Vec2 {
        const want = v2.normalizeSafe(v2.sub(goal, sled.pos), sled.dir);
        const base = Math.atan2(want.y, want.x);
        const far = math.clamp(sled.speed * 0.8, 8, 20);
        const solids = this.solids(sled, far);
        // (no need to look past the person it is about to hit)
        const reach = hunting ? Math.min(far, Math.max(3, v2.distance(goal, sled.pos) - 4)) : far;
        const nose = sled.dir;
        let best = want;
        let bestScore = -Infinity;
        for (const turn of FAN) {
            const dir = v2.create(Math.cos(base + turn), Math.sin(base + turn));
            const score = v2.dot(dir, want) * 2 + v2.dot(dir, nose) * 0.8 + v2.dot(dir, this.dir) * 0.3;
            if (score <= bestScore) continue;
            const room = this.room(solids, sled, dir, reach);
            const total = score - (1 - room / reach) * 6;
            if (total > bestScore) {
                bestScore = total;
                best = dir;
            }
        }
        return best;
    }

    /** the most open direction, for backing out of a corner */
    private wayOut(sled: Vehicle): Vec2 {
        const solids = this.solids(sled, 10);
        const from = Math.random() * Math.PI * 2;
        let best = v2.neg(sled.dir);
        let bestRoom = -1;
        for (let i = 0; i < 12; i++) {
            const a = from + (i / 12) * Math.PI * 2;
            const dir = v2.create(Math.cos(a), Math.sin(a));
            const room = this.room(solids, sled, dir, 10);
            if (room > bestRoom) {
                bestRoom = room;
                best = dir;
            }
        }
        return best;
    }

    /** how far it could go that way before it hits something */
    private room(solids: Collider[], sled: Vehicle, dir: Vec2, far: number) {
        const { tracked } = sled.def;
        const circle = collider.createCircle(sled.pos, tracked ? CLEAR_RAD_TRACKED : CLEAR_RAD);
        for (let d = tracked ? 3.4 : 2.4; d < far; d += 2.2) {
            circle.pos = v2.add(sled.pos, v2.mul(dir, d));
            for (const solid of solids) {
                if (coldet.test(circle, solid)) return d;
            }
        }
        return far;
    }

    /** everything near it that a sled does not go through */
    private solids(sled: Vehicle, far: number): Collider[] {
        const out: Collider[] = [];
        const { tracked, smash } = sled.def;
        const area = collider.createCircle(sled.pos, far + (tracked ? 5 : 3));
        for (const obj of this.bot.game.grid.intersectCollider(area)) {
            if (obj.__type === ObjectType.Obstacle) {
                if (obj.dead || !obj.collidable || obj.isSkin || !util.sameLayer(obj.layer, 0)) continue;
                if (MapObjectDefs.typeToDef(obj.type, "obstacle").explosion) {
                    // it blows up: a wide berth
                    out.push(collider.createCircle(obj.pos, tracked ? 2 : 3.2));
                    continue;
                }
                // at speed a crate is only a bump, and to the Snowcat most things are
                if (obj.destructible && tracked && obj.health < 12 * smash.damage) continue;
                if (obj.destructible && sled.speed > 13 && obj.health < sled.speed * 5) continue;
                out.push(obj.collider);
            } else if (obj.__type === ObjectType.Vehicle) {
                if (obj !== sled && !obj.dead && obj !== this.prey?.vehicle) {
                    out.push(...obj.circles().map((c) => collider.createCircle(c.pos, c.rad)));
                }
            } else if (obj.__type === ObjectType.Structure) {
                for (const stair of obj.stairs) if (!stair.lootOnly) out.push(stair.collision);
            }
        }
        return out;
    }
}
