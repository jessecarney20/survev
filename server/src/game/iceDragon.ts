import { GameConfig } from "../../../shared/gameConfig.ts";
import { DragonMsg, DragonPhase, type DragonStrike } from "../../../shared/net/dragonMsg.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { coldet, type Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import {
    DragonBreath,
    dragonCircles,
    dragonMouth,
    dragonScale,
    DragonShape,
    dragonSpine,
    inDragonBreath,
} from "../../../shared/utils/dragonShape.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Game } from "./game.ts";
import type { MapIndicator } from "./objects/mapIndicator.ts";
import type { Player } from "./objects/player.ts";

//
// The Ice Dragon (gameConfig.iceDragon, scheduled by the gas). It comes in from the
// sea, circles over the thick of the fight and dives, again and again: a strip of
// ground is marked, a moment later it sweeps along it and breathes frost on everyone
// who is still there and not under a roof. Bullets reach it wherever it is. Shot down
// it falls out of the sky, ploughs through the snow and goes to pieces, and the best
// loot in the match lies where it ended. Leave it alone and it flies home after a while.
//

const SPEED = { arrive: 42, hunt: 26, dive: 34, leave: 36, fall: 23 };
/** how fast it can turn, radians per second, and how fast it gets into a turn */
const TURN = { most: 1, into: 2.6, fall: 1.5 };
/** it flies this high (1) and comes down this low to breathe */
const LOW = 0.2;
/** seconds between the strip on the ground and the frost */
const WARNING = 1.5;
/** what the frost does to whoever stands in it */
const FROST = { every: 0.4, damage: 18, freeze: 1.5, chill: 0.5 };
/** what it leaves on the ground: slippery ice, for this many seconds */
const ICE = { every: 5.4, rad: 4.2, time: 12 };
/** health: so much, and more for everyone who is still in the match; the worse the bots shoot, the less it takes */
const HEALTH = { base: 350, each: 38, share: { easy: 0.62, normal: 0.85, hard: 1.1, pro: 1.35, real: 0.85 } };
/** when it has had enough */
const STAY = { attacks: 7, seconds: 105 };
/** it circles this far from the thick of the fight */
const ORBIT = 27;
/** how long it falls (longer if it has to come round first), and how long it lies there before it goes to pieces */
const FALL_TIMES = [1.6, 2.1, 2.6, 3.1];
const DOWN_TIME = 2.7;
/** how fast the snow stops it (per second) */
const PLOUGH = 1.9;
const CRASH_DAMAGE = 45;

/** from its neck to where the frost begins to bite, and on to the middle of the strip */
const FRONT = DragonBreath.reach * 0.75 + DragonShape.mouth * DragonShape.size + DragonBreath.halfLength;
/** so far from the middle of the strip it wants to be, to come in straight and give fair warning */
const RUN_UP = FRONT + WARNING * SPEED.dive;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const toDir = (a: number) => v2.create(Math.cos(a), Math.sin(a));

interface Flight {
    pos: Vec2;
    heading: number;
    turnVel: number;
    speed: number;
}

/** a moment of flight: it leans into its turns and gathers speed slowly */
function flyOn(f: Flight, dt: number, want: number, most: number, speed: number) {
    const turn = math.clamp(math.angleDiff(f.heading, want) * 2.4, -most, most);
    const step = TURN.into * dt;
    f.turnVel += math.clamp(turn - f.turnVel, -step, step);
    f.heading = wrap(f.heading + f.turnVel * dt);
    f.speed += math.clamp(speed - f.speed, -16 * dt, 14 * dt);
    f.pos = v2.add(f.pos, v2.mul(toDir(f.heading), f.speed * dt));
}

export class IceDragon {
    /** seconds until it comes, or -1 */
    timer = -1;
    phase = DragonPhase.Gone;
    pos = v2.create(0, 0);
    heading = 0;
    speed = SPEED.hunt;
    height = 1;
    health = 0;
    maxHealth = 1;
    /** its back, from the neck to the tip of the tail */
    spine: Vec2[] = [];
    strike: (DragonStrike & { dir: Vec2 }) | null = null;
    breathing = false;
    /** who shot it down */
    slayer: Player | null = null;
    slayerId = 0;
    /** what became of it (for the match simulator) */
    stats = { came: -1, fell: -1, left: -1, attacks: 0, frozen: 0, kills: 0, health: 0 };

    turnVel = 0;
    /** the way it flew, newest last */
    private trail: Vec2[] = [];
    private phaseTime = 0;
    private stay = 0;
    private goneFor = Infinity;
    /** seconds until it wants to dive again */
    private rest = 0;
    private prey: Player | null = null;
    private preyTime = 0;
    private backingOff = false;
    private side = 1;
    /** the thick of the fight, and how long until it looks again */
    private focus = v2.create(0, 0);
    private focusTicker = 0;
    /** how long it has been breathing */
    private breathTime = 0;
    private frosted = new Map<Player, number>();
    private iceLaid = 0;
    private ice: Array<{ surface: { layer: number; colliders: Collider[] }; time: number }> = [];
    private damageBy = new Map<Player, number>();
    private crushed = new Set<number>();
    /** the way it falls: where it turns to, how long that takes, from how high */
    private fallTo = 0;
    private fallTime = FALL_TIMES[0];
    private fellFrom = 1;
    private exit = v2.create(0, 0);
    private indicator: MapIndicator | undefined;
    private msg = new DragonMsg();
    private clock = 0;

    constructor(readonly game: Game) {}

    /** on the wing: worth shooting at */
    get flying() {
        return this.phase === DragonPhase.Hunting || this.phase === DragonPhase.Diving
            || this.phase === DragonPhase.Leaving;
    }

    /** how much further people around it see: enough to watch it come, crash, and leave its loot */
    view(pos: Vec2) {
        if (v2.distance(this.pos, pos) > 120) return 0;
        if (this.flying) return 11;
        return this.phase !== DragonPhase.Gone || (this.stats.fell >= 0 && this.goneFor < 3) ? 20 : 0;
    }

    get vel(): Vec2 {
        return v2.mul(toDir(this.heading), this.speed);
    }

    schedule(wait: number) {
        if (this.phase === DragonPhase.Gone && this.timer < 0) this.timer = wait;
    }

    /** it comes: from the sea on a side picked at random, or from this place */
    arrive(start?: Vec2) {
        const { game } = this;
        if (game.over || game.stopped || this.phase !== DragonPhase.Gone) return;
        this.timer = -1;
        this.focus = this.findFocus();
        const back = v2.randomUnit(1);
        const from = start ?? this.pastTheEdge(this.focus, back, 50);
        const away = start ? v2.normalizeSafe(v2.sub(start, this.focus), back) : back;
        const a = Math.atan2(away.y, away.x);
        this.pos = v2.copy(from);
        this.heading = wrap(a + Math.PI);
        this.speed = SPEED.arrive;
        this.turnVel = 0;
        this.height = 1;
        this.trail = [];
        // (already strung out behind it as it comes over the horizon)
        for (let i = 40; i >= 0; i--) this.trail.push(v2.add(from, v2.mul(toDir(a), i)));
        this.maxHealth = (HEALTH.base + HEALTH.each * game.playerBarn.livingPlayers.length)
            * HEALTH.share[game.botBarn.settings.difficulty];
        this.health = this.maxHealth;
        this.slayer = null;
        this.slayerId = 0;
        this.stay = 0;
        this.rest = 0.5;
        this.prey = null;
        this.strike = null;
        this.breathing = false;
        this.focusTicker = 2;
        this.side = Math.random() < 0.5 ? 1 : -1;
        this.damageBy.clear();
        this.crushed.clear();
        this.stats = { came: game.startedTime, fell: -1, left: -1, attacks: 0, frozen: 0, kills: 0, health: 0 };
        this.enter(DragonPhase.Hunting);
        this.indicator?.kill();
        this.indicator = game.mapIndicatorBarn.allocIndicator("ice_dragon", true);
        // (it may be sent out before its first update: it needs its shape right away)
        this.moved();
    }

    private enter(phase: DragonPhase) {
        this.phase = phase;
        this.phaseTime = 0;
    }

    update(dt: number) {
        this.clock += dt;
        this.melt(dt);
        if (this.timer > 0) {
            this.timer -= dt;
            if (this.timer <= 0) this.arrive();
        }
        if (this.phase === DragonPhase.Gone) {
            this.goneFor += dt;
            return;
        }
        this.phaseTime += dt;
        switch (this.phase) {
            case DragonPhase.Hunting:
                this.hunt(dt);
                break;
            case DragonPhase.Diving:
                this.dive(dt);
                break;
            case DragonPhase.Leaving:
                this.leave(dt);
                break;
            case DragonPhase.Falling:
                this.fall(dt);
                break;
            case DragonPhase.Down:
                this.lie(dt);
                break;
        }
        this.moved();
    }

    // ------------------------------------------------------------ flying

    /** turn towards `want` (radians) and fly on */
    private fly(dt: number, want: number, most: number, speed: number, height: number) {
        flyOn(this, dt, want, most, speed);
        this.height += (height - this.height) * (1 - Math.exp(-dt * 2.3));
    }

    /** its back follows the way it flew */
    private moved() {
        const last = this.trail[this.trail.length - 1];
        if (!last || v2.distance(last, this.pos) > 0.05) this.trail.push(v2.copy(this.pos));
        else v2.set(last, this.pos);
        // (plenty for its length at any height)
        const keep = DragonShape.length * dragonScale(1.5) + 8;
        let length = 0;
        let i = this.trail.length - 1;
        for (; i > 0 && length < keep; i--) length += v2.distance(this.trail[i], this.trail[i - 1]);
        if (i > 0) this.trail.splice(0, i);
        dragonSpine(this.trail, this.height, this.spine);

        const { map } = this.game;
        this.indicator?.updatePosition(
            math.v2Clamp(this.pos, v2.create(0, 0), v2.create(map.width, map.height)),
        );
    }

    /** a point over the sea, `margin` past the edge of the map, in this direction */
    private pastTheEdge(from: Vec2, dir: Vec2, margin: number) {
        const { width, height } = this.game.map;
        const tx = dir.x > 0 ? (width + margin - from.x) / dir.x : dir.x < 0 ? (-margin - from.x) / dir.x : Infinity;
        const ty = dir.y > 0 ? (height + margin - from.y) / dir.y : dir.y < 0 ? (-margin - from.y) / dir.y : Infinity;
        return v2.add(from, v2.mul(dir, Math.min(tx, ty)));
    }

    /** people it can see from up there */
    private outdoors() {
        const golem = this.game.frostGolem.player;
        return this.game.playerBarn.livingPlayers.filter(
            (p) => p !== golem && !p.dead && !p.aloft && p.layer === 0 && !p.roofed,
        );
    }

    /** where most of them are */
    private findFocus() {
        const { gas } = this.game;
        const people = this.outdoors();
        let best = v2.copy(gas.posNew);
        let most = 0;
        for (const p of people) {
            let near = 0;
            for (const o of people) if (v2.distance(o.pos, p.pos) < 45) near++;
            // rather where the match is going
            const score = near + Math.max(0, 1 - v2.distance(p.pos, gas.posNew) / 200);
            if (score > most) {
                most = score;
                best = v2.copy(p.pos);
            }
        }
        return best;
    }

    /** whoever stands where the frost gets the most people */
    private pickPrey() {
        const people = this.outdoors();
        let best: Player | null = null;
        let most = -Infinity;
        for (const p of people) {
            let score = Math.random() * 1.6;
            for (const o of people) if (o !== p && v2.distance(o.pos, p.pos) < 16) score += 1;
            // not the same ones over and over, and rather somebody close
            if ((this.frosted.get(p) ?? -Infinity) > this.clock - 14) score -= 1.5;
            score -= v2.distance(p.pos, this.pos) / 130;
            if (score > most) {
                most = score;
                best = p;
            }
        }
        return best;
    }

    private hunt(dt: number) {
        this.stay += dt;
        const contenders = this.game.playerBarn.contenders.length;
        if (this.stats.attacks >= STAY.attacks || this.stay > STAY.seconds || contenders <= 2 || this.game.over) {
            this.enter(DragonPhase.Leaving);
            // straight on, more or less, until it is over the sea
            const { map } = this.game;
            const middle = v2.create(map.width / 2, map.height / 2);
            const out = v2.normalizeSafe(v2.sub(this.pos, middle), toDir(this.heading));
            this.exit = this.pastTheEdge(
                this.pos,
                v2.normalizeSafe(v2.add(out, toDir(this.heading)), out),
                90,
            );
            this.leave(dt);
            return;
        }

        this.focusTicker -= dt;
        if (this.focusTicker <= 0) {
            this.focusTicker = 1.5;
            this.focus = this.findFocus();
        }

        this.rest -= dt;
        if (this.prey && (this.prey.dead || this.prey.roofed || this.prey.layer !== 0)) this.prey = null;
        if (!this.prey && this.rest <= 0 && v2.distance(this.pos, this.focus) < 170) {
            this.prey = this.pickPrey();
            this.preyTime = 0;
            this.backingOff = false;
        }

        const cruise = v2.distance(this.pos, this.focus) > 150 ? SPEED.arrive : SPEED.hunt;
        const { prey } = this;
        if (!prey) {
            // round and round the thick of it
            const off = v2.sub(this.pos, this.focus);
            const dist = v2.length(off);
            const out = v2.normalizeSafe(off, toDir(this.heading));
            const round = v2.mul(v2.perp(out), this.side);
            const pull = math.clamp((ORBIT - dist) / 26, -1.6, 1.2);
            const way = v2.add(round, v2.mul(out, pull));
            this.fly(dt, Math.atan2(way.y, way.x), TURN.most, cruise, 1);
            return;
        }

        // it needs room to come in straight: away from them first, then round
        const off = v2.sub(prey.pos, this.pos);
        const dist = v2.length(off);
        // the warning they would get if it went down now
        const warning = (dist - FRONT) / Math.max(this.speed, SPEED.dive);
        const early = warning < WARNING * 0.93;
        this.preyTime += dt;
        if (this.preyTime > 15) {
            this.prey = null;
            return;
        }
        const want = Math.atan2(off.y, off.x);
        const err = Math.abs(math.angleDiff(this.heading, want));
        if (early) this.backingOff = true;
        if (dist > RUN_UP * 1.12) this.backingOff = false;
        if (this.backingOff) {
            this.fly(dt, want + Math.PI, TURN.most, SPEED.hunt * 1.12, 1);
            return;
        }
        this.fly(dt, want, TURN.most, SPEED.hunt, 1);
        if (!early && err < 0.13 && Math.abs(this.turnVel) < 0.35 && dist < RUN_UP * 1.3) this.startDive(prey);
    }

    /** the strip is marked */
    private startDive(prey: Player) {
        const aim = v2.add(prey.pos, v2.mul(prey.moveVel, WARNING * 0.3));
        const dir = v2.normalizeSafe(v2.sub(aim, this.pos), toDir(this.heading));
        const half = v2.mul(dir, DragonBreath.halfLength);
        this.strike = { from: v2.sub(aim, half), to: v2.add(aim, half), dir, time: WARNING };
        this.prey = null;
        this.breathTime = 0;
        this.iceLaid = -ICE.every;
        this.stats.attacks++;
        this.enter(DragonPhase.Diving);
    }

    private dive(dt: number) {
        const strike = this.strike!;
        const length = v2.distance(strike.from, strike.to);
        const along = v2.dot(v2.sub(this.pos, strike.from), strike.dir);
        // down the middle of the strip
        const ahead = v2.add(strike.from, v2.mul(strike.dir, along + 24));
        const way = v2.sub(ahead, this.pos);
        this.fly(dt, Math.atan2(way.y, way.x), TURN.most, SPEED.dive, LOW);

        const mouth = dragonMouth(this.spine, this.height);
        const mouthAlong = v2.dot(v2.sub(mouth.pos, strike.from), strike.dir);
        strike.time = math.clamp((-mouthAlong - DragonBreath.reach * 0.75) / SPEED.dive, 0, 5);
        this.breathing = mouthAlong > -DragonBreath.reach * 0.75 && mouthAlong < length - 5;
        if (this.breathing) {
            this.breathTime += dt;
            this.breathe(strike, mouth, mouthAlong, length);
        } else if (mouthAlong >= length - 5) {
            // up again
            this.strike = null;
            this.rest = util.random(3, 5.5);
            this.side = Math.random() < 0.5 ? 1 : -1;
            this.focus = this.findFocus();
            this.enter(DragonPhase.Hunting);
        }
    }

    private breathe(
        strike: DragonStrike & { dir: Vec2 },
        mouth: { pos: Vec2; dir: Vec2 },
        along: number,
        length: number,
    ) {
        const reach = DragonBreath.reach * Math.min(1, this.breathTime / 0.18);
        for (const p of [...this.game.playerBarn.livingPlayers]) {
            // (the Snowcat's cab keeps the frost out)
            if (p.dead || p.aloft || p.layer !== 0 || p.roofed || p.shielded) continue;
            if ((this.frosted.get(p) ?? -Infinity) > this.clock - FROST.every) continue;
            if (!inDragonBreath(p.pos, p.rad, mouth.pos, strike.dir, reach)) continue;
            this.frosted.set(p, this.clock);
            const before = p.health;
            p.damage({
                amount: FROST.damage,
                damageType: GameConfig.DamageType.Dragon,
                gameSourceType: "ice_dragon",
                dir: v2.copy(strike.dir),
            });
            this.stats.frozen++;
            this.stats.health += before - p.health;
            if (p.dead) this.stats.kills++;
            // (the golem is made of the stuff)
            else if (p.role !== "frost_golem") {
                p.freeze("explosion_cryo", util.randomInt(0, 3), FROST.freeze);
                p.cold.add(FROST.chill);
            }
        }
        // its breath freezes the ground
        const end = Math.min(length, along + reach);
        while (this.iceLaid + ICE.every < end) {
            this.iceLaid = Math.max(this.iceLaid + ICE.every, 0);
            this.freezeGround(v2.add(strike.from, v2.mul(strike.dir, this.iceLaid)));
        }
    }

    private freezeGround(at: Vec2) {
        const { map } = this.game;
        const pos = v2.add(at, util.randomPointInCircle(1));
        if (pos.x < 4 || pos.y < 4 || pos.x > map.width - 4 || pos.y > map.height - 4) return;
        if (this.roofAt(pos)) return;
        if (map.isOnWater(pos, 0)) {
            // water turns into floes, as wide as the breath is
            for (let i = 0; i < 3; i++) this.game.iceFloes.freeze(v2.add(pos, util.randomPointInCircle(4)));
            return;
        }
        this.game.decalBarn.addDecal("decal_dragon_frost", pos, 0, util.randomInt(0, 3), util.random(0.9, 1.15));
        const surface = { layer: 0, colliders: [collider.createCircle(pos, ICE.rad)] };
        map.iceSurfaces.push(surface);
        this.ice.push({ surface, time: ICE.time });
    }

    private melt(dt: number) {
        for (let i = this.ice.length - 1; i >= 0; i--) {
            const patch = this.ice[i];
            patch.time -= dt;
            if (patch.time > 0) continue;
            util.removeFrom(this.game.map.iceSurfaces, patch.surface);
            this.ice.splice(i, 1);
        }
    }

    private roofAt(pos: Vec2) {
        for (const obj of this.game.grid.intersectPos(pos)) {
            if (obj.__type !== ObjectType.Building || obj.ceilingDead || !obj.hasRoof) continue;
            for (const region of obj.zoomRegions) {
                if (region.zoomIn && coldet.testPointAabb(pos, region.zoomIn.min, region.zoomIn.max)) return true;
            }
        }
        return false;
    }

    private leave(dt: number) {
        const way = v2.sub(this.exit, this.pos);
        this.fly(dt, Math.atan2(way.y, way.x), TURN.most, SPEED.leave, 1.3);
        const { width, height } = this.game.map;
        const { x, y } = this.pos;
        const out = Math.max(-x, -y, x - width, y - height);
        if (out > 70 || this.phaseTime > 30) {
            this.stats.left = this.game.startedTime;
            this.gone();
        }
    }

    private gone() {
        this.enter(DragonPhase.Gone);
        this.goneFor = 0;
        this.strike = null;
        this.breathing = false;
        this.indicator?.kill();
        this.indicator = undefined;
        this.frosted.clear();
    }

    // ------------------------------------------------------------ shot down

    /** a bullet or a blast reached it */
    hit(amount: number, by: Player | null | undefined) {
        if (!this.flying || amount <= 0) return;
        by?.questManager.deed("dragon_damage", (Math.min(amount, this.health) / this.maxHealth) * 100);
        this.health = Math.max(0, this.health - amount);
        if (by) this.damageBy.set(by, (this.damageBy.get(by) ?? 0) + amount);
        if (this.health > 0) return;
        this.slayer = by ?? null;
        this.slayerId = by?.__id ?? 0;
        by?.aura.shotDragon();
        this.strike = null;
        this.breathing = false;
        this.stats.fell = this.game.startedTime;
        this.pickLanding();
        this.fellFrom = this.height;
        this.enter(DragonPhase.Falling);
    }

    /** where a segment (a bullet's way in this tick) meets it, if it does */
    intersect(from: Vec2, to: Vec2) {
        if (!this.flying) return null;
        // nowhere near: most bullets
        if (v2.distance(v2.lerp(0.5, from, to), this.pos) > 42 + v2.distance(from, to) / 2) return null;
        let best: { point: Vec2; normal: Vec2 } | null = null;
        let nearest = Infinity;
        for (const c of dragonCircles(this.spine, this.height)) {
            const res = coldet.intersectSegmentCircle(from, to, c.pos, c.rad);
            if (!res) continue;
            const dist = v2.distance(from, res.point);
            if (dist < nearest) {
                nearest = dist;
                best = res;
            }
        }
        return best;
    }

    /** an explosion close enough, while it is low */
    blast(pos: Vec2, rad: number, damage: number, by: Player | null | undefined) {
        if (!this.flying || this.height > 0.75) return;
        for (const c of dragonCircles(this.spine, this.height)) {
            const dist = v2.distance(c.pos, pos) - c.rad;
            if (dist > rad) continue;
            this.hit(damage * math.clamp(1 - Math.max(0, dist) / rad, 0.25, 1), by);
            return;
        }
    }

    /**
     * The emptiest place it can still get to: no houses, no sea, inside the safe zone,
     * and where whoever brought it down can see it, even if it has to come round for that.
     */
    private pickLanding() {
        const { map, gas, grid } = this.game;
        const hunter = this.slayer && !this.slayer.dead && this.slayer.layer === 0 ? this.slayer.pos : null;
        const slide = SPEED.fall / PLOUGH;
        const options: Array<{ end: Vec2; to: number; time: number; cost: number }> = [];
        for (let i = -9; i <= 9; i++) {
            const to = wrap(this.heading + i * 0.31);
            const f: Flight = { pos: this.pos, heading: this.heading, turnVel: this.turnVel, speed: this.speed };
            let t = 0;
            for (const time of FALL_TIMES) {
                for (; t < time; t += 0.05) flyOn(f, 0.05, to, TURN.fall, SPEED.fall);
                const end = v2.add(f.pos, v2.mul(toDir(f.heading), slide * 0.8));
                options.push({ end, to, time, cost: Math.abs(i) * 0.3 + (time - FALL_TIMES[0]) * 1.4 });
            }
        }
        let least = Infinity;
        for (const { end, to, time, cost: effort } of options) {
            let cost = effort + Math.random() * 0.4;
            if (hunter) {
                // (screens are wider than they are high)
                const off = Math.hypot(end.x - hunter.x, (end.y - hunter.y) * 1.8);
                cost += Math.max(0, off - 22) / 8 + (off < 10 ? 3 : 0);
            }
            const edge = 26;
            const out = Math.max(
                edge - end.x,
                edge - end.y,
                end.x - (map.width - edge),
                end.y - (map.height - edge),
                0,
            );
            cost += out * 0.8;
            if (map.isOnWater(end, 0)) cost += 6;
            cost += math.clamp((v2.distance(end, gas.currentPos) - gas.currentRad + 6) / 8, 0, 6);
            for (const obj of grid.intersectCollider(collider.createCircle(end, 11))) {
                if (obj.__type === ObjectType.Building && obj.layer === 0 && obj.hasRoof) cost += 4;
                else if (obj.__type === ObjectType.Obstacle && !obj.dead && obj.collidable && !obj.destructible) {
                    cost += 0.5;
                }
            }
            if (cost >= least) continue;
            least = cost;
            this.fallTo = to;
            this.fallTime = time;
        }
    }

    private fall(dt: number) {
        const t = math.clamp(this.phaseTime / this.fallTime, 0, 1);
        this.fly(dt, this.fallTo, TURN.fall, SPEED.fall, 0);
        // falling, not gliding: slowly at first. Hit just above the ground it rears up once more
        const rear = Math.max(0, 0.5 - this.fellFrom) * Math.sin(Math.PI * t);
        this.height = this.fellFrom * (1 - t ** 1.9) + rear;
        if (t < 1) return;
        this.height = 0;
        this.enter(DragonPhase.Down);
    }

    /** on its belly through the snow, then still, then to pieces */
    private lie(dt: number) {
        this.height = 0;
        this.speed = SPEED.fall * Math.exp(-this.phaseTime * PLOUGH);
        this.turnVel *= Math.exp(-dt * 4);
        this.heading = wrap(this.heading + this.turnVel * dt);
        if (this.speed > 0.6) {
            this.pos = v2.add(this.pos, v2.mul(toDir(this.heading), this.speed * dt));
            this.game.map.clampToMapBounds(this.pos, 6);
            this.moved();
            this.plough();
        }
        if (this.phaseTime < DOWN_TIME) return;
        this.dropLoot();
        this.gone();
    }

    /** trees, crates and people in its way */
    private plough() {
        const dir = toDir(this.heading);
        for (const c of dragonCircles(this.spine, 0).slice(0, 7)) {
            const circle = collider.createCircle(c.pos, c.rad);
            for (const obj of this.game.grid.intersectCollider(circle)) {
                if (obj.__type === ObjectType.Obstacle) {
                    if (obj.dead || !obj.destructible || obj.layer !== 0 || obj.isSkin) continue;
                    if (!coldet.test(obj.collider, circle)) continue;
                    obj.damage({
                        amount: 1000,
                        damageType: GameConfig.DamageType.Dragon,
                        gameSourceType: "ice_dragon",
                        source: this.slayer ?? undefined,
                        dir: v2.copy(dir),
                    });
                } else if (obj.__type === ObjectType.Player) {
                    if (obj.dead || obj.aloft || obj.layer !== 0 || obj.roofed || obj.shielded) continue;
                    if (this.crushed.has(obj.__id)) continue;
                    if (v2.distance(obj.pos, c.pos) > c.rad + obj.rad) continue;
                    this.crushed.add(obj.__id);
                    const away = v2.normalizeSafe(v2.sub(obj.pos, c.pos), v2.perp(dir));
                    if (!obj.vehicle && obj.bossScale === 0) {
                        obj.launchVel = v2.add(v2.mul(dir, this.speed * 0.5), v2.mul(away, 16));
                        obj.launchCooldown = Math.max(obj.launchCooldown, 0.4);
                        obj.airborne = 0.35;
                    }
                    obj.damage({
                        amount: CRASH_DAMAGE,
                        damageType: GameConfig.DamageType.Dragon,
                        gameSourceType: "ice_dragon",
                        dir: away,
                    });
                }
            }
        }
    }

    /** the best loot in the match, along its body */
    private dropLoot() {
        const { lootBarn } = this.game;
        const drop = (type: string, count = 1) => {
            const at = this.spine[util.randomInt(0, 3)];
            const pos = v2.add(at, util.randomPointInCircle(3));
            this.game.map.clampToMapBounds(pos, 2);
            lootBarn.addLoot(type, pos, 0, count, {});
        };
        for (let i = 0; i < 2; i++) {
            const gun = lootBarn.getLootTable("tier_prismfall_legendary");
            if (gun) drop(gun.name, gun.count);
        }
        // its own head, made into a cannon that still breathes
        lootBarn.addLoot("frostmaw", v2.copy(this.spine[1]), 0, 1, {});
        for (const type of ["helmet03", "chest03", "backpack03", "8xscope"]) drop(type);
        drop("healthkit", 2);
        drop("soda", 3);
        drop("painkiller", 2);
        drop("cryo_grenade", 4);
        drop("ice_wall", 2);
    }

    // ------------------------------------------------------------ telling everybody

    /** there is something about it to tell the clients (for a moment longer than it exists) */
    get news() {
        return this.phase !== DragonPhase.Gone || this.goneFor < 1;
    }

    message() {
        const { msg } = this;
        msg.phase = this.phase;
        msg.spine = this.spine;
        msg.height = math.clamp(this.height, 0, 1.5);
        msg.healthT = math.clamp(this.health / this.maxHealth, 0, 1);
        msg.breathing = this.breathing;
        msg.strike = this.strike;
        msg.slayerId = this.slayerId;
        return msg;
    }

    /** the map is being made again (map.ts) */
    reset() {
        this.timer = -1;
        this.ice = [];
        if (this.phase !== DragonPhase.Gone) this.gone();
    }
}
