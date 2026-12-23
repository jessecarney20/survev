import { GameObjectDefs, MapObjectDefs } from "../../../../shared/defs/register.ts";
import { GameConfig } from "../../../../shared/gameConfig.ts";
import { ObjectType } from "../../../../shared/net/objectSerializeFns.ts";
import { type AABB, coldet } from "../../../../shared/utils/coldet.ts";
import { collider } from "../../../../shared/utils/collider.ts";
import { HuskyConfig, HuskyLooks, HuskyMood, huskySeat, HuskyVoice } from "../../../../shared/utils/husky.ts";
import { math } from "../../../../shared/utils/math.ts";
import { util } from "../../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../../shared/utils/v2.ts";
import type { Game } from "../game.ts";
import { BaseGameObject } from "./gameObject.ts";
import type { Loot } from "./loot.ts";
import type { Player } from "./player.ts";
import type { Vehicle } from "./vehicle.ts";

//
// Prismfall's huskies. They sleep in a few places on the island until somebody pets them;
// from then on they go with that player. A dog needs no route finding: it runs where its
// owner ran, step by step, and cuts the corners it can see across. It rides along on the
// snowmobile, sits down next to an owner who stands still, digs things out of the snow
// when it is quiet, and barks at people its owner can't see: out of the picture, under a
// roof, in a bush. Everybody around hears that bark too.
//
// Nothing hurts a husky. When its owner dies it stays with the body and howls, and goes
// with whoever pets it next.
//

/** how far behind its owner it runs, and how far beside them it sits down */
const HEEL = 3.7;
const BESIDE = 2.5;
/** and how much room it keeps while it is petted */
const ROOM = 2.35;
/** units a second: keeping up, and catching up (faster than anything else on the island) */
const RUN = 19;
const SPRINT = 50;
/** and through the air, off a Frost Geyser */
const FLY = 40;
/** the longest way it remembers, in steps of this many units */
const STEP = 0.8;
const MOST_STEPS = 500;
/** its owner stood still for this long: it sits down, and later curls up */
const SIT_AFTER = 0.6;
const SLEEP_AFTER = 25;

/** how far it smells somebody, and how long that takes */
const SCENT_RANGE = 42;
const SCENT_TIME = 0.9;
/** then it is quiet for a while, about the same person for longer */
const QUIET = 11;
const QUIET_ABOUT = 24;
/** when it barks, in seconds, and how long it stands there */
const BARKS = [0, 0.34, 0.95];
const BARK_TIME = 1.7;
/** nobody can be as close as this for it to go digging */
const PEACE = 46;
const DIG_EVERY = [55, 90] as const;
const DIG_TIME = 2.3;
/** how long it waits next to what it found */
const FOUND_TIME = 9;
/** petting your own dog does you good, once in so many seconds */
const TREAT_EVERY = 25;
const TREAT = 12;

/** in one match, however often the owner calls for one */
const MOST_DOGS = 16;

interface Step {
    pos: Vec2;
    layer: number;
    /** over the rocks, thrown by a Frost Geyser */
    air: boolean;
}

interface Dig {
    pos: Vec2;
    state: "going" | "digging" | "found";
    t: number;
    loot: Loot | null;
}

export class HuskyBarn {
    huskies: Husky[] = [];
    /** what they got up to, for the match simulator */
    stats = { friends: 0, alarms: 0, digs: 0, rides: 0 };

    constructor(readonly game: Game) {}

    addHusky(pos: Vec2, heading = util.random(-Math.PI, Math.PI)) {
        const taken = new Set(this.huskies.map((h) => h.look));
        const looks = HuskyLooks.map((_, i) => i);
        const free = looks.filter((i) => !taken.has(i));
        const husky = new Husky(this.game, pos, heading, util.randomItem(free.length ? free : looks));
        this.huskies.push(husky);
        this.game.objectRegister.register(husky);
        return husky;
    }

    /** the owner's menu: a dog comes to this player, and is theirs if they have none */
    call(player: Player) {
        if (this.huskies.length >= MOST_DOGS || player.dead || player.aloft) return;
        const back = Math.atan2(-player.dir.y, -player.dir.x);
        const spots = [0, 0.8, -0.8, 1.6, -1.6, 2.4, -2.4].map((a) =>
            v2.add(player.pos, v2.create(Math.cos(back + a) * BESIDE, Math.sin(back + a) * BESIDE))
        );
        const husky = this.addHusky(v2.copy(player.pos));
        husky.layer = player.layer;
        husky.pos = spots.find((pos) => husky.free(pos, player.layer)) ?? husky.pos;
        this.game.grid.updateObject(husky);
        husky.setDirty();
        husky.pet(player);
    }

    /** after the players: it goes where they went */
    update(dt: number) {
        for (const husky of this.huskies) husky.update(dt);
    }

    /** the dog that goes with this player */
    of(player: Player) {
        return this.huskies.find((h) => h.owner === player);
    }

    /** the closest one this player could pet from where they stand */
    pettableBy(player: Player): Husky | undefined {
        let best: Husky | undefined;
        let bestDist = Infinity;
        for (const husky of this.huskies) {
            if (!husky.canBePetBy(player)) continue;
            const dist = v2.distance(husky.pos, player.pos);
            if (dist < bestDist) {
                best = husky;
                bestDist = dist;
            }
        }
        return best;
    }

    /** the map is being made again (map.ts) */
    clear() {
        for (const husky of this.huskies) husky.destroy();
        this.huskies = [];
    }
}

export class Husky extends BaseGameObject {
    override readonly __type = ObjectType.Husky;
    bounds: AABB = collider.createAabbExtents(v2.create(0, 0), v2.create(2.4, 2.4));

    layer = 0;
    heading: number;
    /** which of the huskies it is (its name and its coat) */
    readonly look: number;
    mood = HuskyMood.Sleep;
    /** the last thing it said, and a count, so that saying it twice is heard twice */
    voice = HuskyVoice.Hello;
    voiceSeq = 0;
    /** which way it points and about how far that is, while it barks at somebody */
    scent: { angle: number; far: number } | null = null;

    owner: Player | null = null;
    ownerId = 0;
    /** the vehicle it sits on, or 0 */
    rideId = 0;
    private ride: Vehicle | null = null;

    private clock = 0;
    private speed = 0;
    /** the way its owner went since */
    private trail: Step[] = [];
    private cornerTicker = 0;
    /** how long its owner has stood still, and where */
    private still = 0;
    private stillAt = v2.create(0, 0);
    private place: Vec2 | null = null;
    /** how long it has sat where its owner points their gun */
    private inTheWay = 0;

    // its nose
    private noseTicker = util.random(0, 0.3);
    private smells: Player | null = null;
    private smellsSince = 0;
    private quietUntil = 0;
    private quietAbout = new Map<number, number>();
    /** barking: at whom, since when, how often so far */
    private alarm: { at: Vec2; t: number; barks: number } | null = null;
    private scentTicker = 0;

    private dig: Dig | null = null;
    private digAt = util.random(20, 45);
    /** seconds it still sits there being happy */
    private happy = 0;
    private treatAt = 0;

    /** with its dead owner: where they lie, and for how long it has been there */
    private grief: { pos: Vec2; t: number; howled: boolean; teamId: number } | null = null;
    private helloAt = 0;
    private awake = 0;

    constructor(game: Game, pos: Vec2, heading: number, look: number) {
        super(game, pos);
        this.heading = wrap(heading);
        this.look = look;
    }

    get name() {
        return HuskyLooks[this.look].name;
    }

    canBePetBy(player: Player) {
        if (player.dead || player.downed || player.aloft || player.vehicle || this.ride) return false;
        if (this.owner && this.owner.teamId !== player.teamId) return false;
        if (!util.sameLayer(this.layer, player.layer)) return false;
        return v2.distance(this.pos, player.pos) < player.rad + HuskyConfig.reach;
    }

    /** a dog that belongs to nobody goes with whoever pets it (one each) */
    pet(player: Player) {
        if (!this.canBePetBy(player)) return false;
        if (!this.owner && !this.game.huskyBarn.of(player)) this.befriend(player);
        this.say(HuskyVoice.Love);
        this.happy = 1.5;
        if (this.owner === player && this.clock >= this.treatAt) {
            this.treatAt = this.clock + TREAT_EVERY;
            player.boost += TREAT;
        }
        return true;
    }

    befriend(player: Player) {
        player.questManager.deed("husky");
        this.owner = player;
        this.ownerId = player.__id;
        this.grief = null;
        this.dig = null;
        this.trail = [];
        this.still = 0;
        this.place = null;
        this.smells = null;
        this.quietAbout.clear();
        this.quietUntil = this.clock + 4;
        this.digAt = this.clock + util.random(18, 40);
        this.game.huskyBarn.stats.friends++;
        this.setDirty();
    }

    update(dt: number) {
        this.clock += dt;
        const { owner } = this;
        const from = v2.copy(this.pos);
        const heading = this.heading;
        const layer = this.layer;

        if (owner && (owner.dead || owner.destroyed)) this.mourn(owner);
        if (this.scent) {
            this.scentTicker -= dt;
            if (this.scentTicker <= 0) {
                this.scent = null;
                this.setDirty();
            }
        }
        if (this.owner) this.accompany(dt, this.owner);
        else if (this.grief) this.grieve(dt, this.grief);
        else this.wait(dt);

        if (this.layer !== layer) this.setDirty();
        if (!v2.eq(from, this.pos) || heading !== this.heading) {
            this.game.map.clampToMapBounds(this.pos);
            this.game.grid.updateObject(this);
            this.setPartDirty();
        }
    }

    // ------------------------------------------------------------ with its owner

    private accompany(dt: number, owner: Player) {
        this.remember(owner);
        if (this.sitOnRide(owner)) {
            this.stay(dt);
            return;
        }
        const moved = v2.distance(owner.pos, this.stillAt) > 0.5;
        if (moved || owner.vehicle) {
            this.stillAt = v2.copy(owner.pos);
            this.still = 0;
            this.place = null;
        } else {
            this.still += dt;
        }

        this.sniff(dt, owner);
        if (this.alarm) {
            this.bark(dt, this.alarm);
            return;
        }
        if (this.happy > 0) {
            // being petted: turned to whoever does it
            this.happy -= dt;
            this.speed = 0;
            this.makeRoom(dt, owner);
            this.face(dt, owner.pos, 7);
            this.feel(HuskyMood.Sit);
            return;
        }
        if (this.dig ? this.digging(dt, owner, this.dig) : this.wantsToDig(owner)) return;
        this.heel(dt, owner);
    }

    /** its owner's steps, to run after them */
    private remember(owner: Player) {
        const { trail } = this;
        const last = trail[trail.length - 1];
        const gap = last ? v2.distance(last.pos, owner.pos) : 0;
        if (last && gap < STEP && last.layer === owner.layer) return;
        // moved by the owner's menu: it was there already
        if (last && gap > 20) {
            trail.length = 0;
            this.place = null;
            this.dig = null;
            this.alarm = null;
            this.put(v2.add(owner.pos, v2.randomUnit(HEEL)), owner.layer);
        }
        trail.push({ pos: v2.copy(owner.pos), layer: owner.layer, air: owner.airborne > 0 });
        if (trail.length > MOST_STEPS) trail.splice(0, trail.length - MOST_STEPS);
    }

    private heel(dt: number, owner: Player) {
        const { trail } = this;
        const toOwner = v2.distance(this.pos, owner.pos);
        const floor = util.sameLayer(this.layer, owner.layer);

        // its owner stands around: it comes and sits down beside them
        if (this.still > SIT_AFTER && toOwner < 9 && floor && this.clear(this.pos, owner.pos, this.layer)) {
            if (!this.place || (v2.distance(this.pos, this.place) < 0.2 && toOwner < 1.6)) {
                this.place = this.besideOwner(owner);
            }
            if (this.place && v2.distance(this.pos, this.place) > 0.15) {
                this.go(dt, this.place, math.clamp(v2.distance(this.pos, this.place) * 5, 2.5, 9));
                trail.length = 0;
                return;
            }
            this.stay(dt);
            if (this.speed > 0) return;
            // not in front of its owner's gun
            const at = v2.sub(this.pos, owner.pos);
            const inTheWay = v2.length(at) < 6 && v2.dot(v2.normalizeSafe(at), owner.dir) > 0.75;
            this.inTheWay = inTheWay ? this.inTheWay + dt : 0;
            if (this.inTheWay > 0.7) {
                this.inTheWay = 0;
                this.place = this.besideOwner(owner);
                if (this.place) return;
            }
            this.face(dt, v2.add(this.pos, owner.dir), 1.6, 0.6);
            this.feel(this.still > SLEEP_AFTER ? HuskyMood.Sleep : HuskyMood.Sit);
            return;
        }

        // somebody walks right into it: it hops aside
        if (toOwner < 1.7 && floor && v2.length(owner.moveVel) > 2) {
            const way = v2.normalize(owner.moveVel);
            const side = v2.perp(way);
            const left = v2.dot(v2.sub(this.pos, owner.pos), side) >= 0 ? 1 : -1;
            const to = v2.add(owner.pos, v2.mul(side, left * HEEL));
            if (this.clear(this.pos, to, this.layer)) {
                this.go(dt, to, 13);
                return;
            }
        }
        this.runAfter(dt, owner);
    }

    /** a free spot next to its owner: on the side it comes from, if there is room */
    private besideOwner(owner: Player) {
        const at = Math.atan2(this.pos.y - owner.pos.y, this.pos.x - owner.pos.x);
        const look = Math.atan2(owner.dir.y, owner.dir.x);
        // (not in front of their gun)
        const spots = [1.9, -1.9, 2.5, -2.5, 1.4, -1.4, Math.PI];
        spots.sort((a, b) => Math.abs(math.angleDiff(at, look + a)) - Math.abs(math.angleDiff(at, look + b)));
        for (const a of spots) {
            const to = v2.add(owner.pos, v2.create(Math.cos(look + a) * BESIDE, Math.sin(look + a) * BESIDE));
            if (this.free(to, owner.layer) && this.clear(owner.pos, to, owner.layer)) return to;
        }
        return null;
    }

    private runAfter(dt: number, owner: Player) {
        const { trail } = this;
        this.cornerTicker -= dt;
        if (this.cornerTicker <= 0 && trail.length > 1) {
            // straight to the furthest step it can run to
            this.cornerTicker = 0.14;
            const last = trail.length - 1;
            for (const i of [last, Math.floor(last * 0.66), Math.floor(last * 0.33), 1]) {
                const step = trail[i];
                if (i <= 0 || step.layer !== this.layer || step.layer > 1 || step.air) continue;
                if (trail.slice(0, i).some((s) => s.layer !== this.layer)) continue;
                if (v2.distance(step.pos, this.pos) > 40 || !this.clear(this.pos, step.pos, this.layer)) continue;
                trail.splice(0, i);
                break;
            }
        }
        let rest = 0;
        let at = this.pos;
        for (const step of trail) {
            rest += v2.distance(at, step.pos);
            at = step.pos;
        }
        rest -= HEEL;
        const flying = trail.length > 0 && trail[0].air;
        const pace = v2.length(owner.moveVel);
        const most = math.remap(math.clamp(rest, 18, 70), 18, 70, Math.max(RUN, pace * 1.25), SPRINT);
        const want = flying ? FLY : math.clamp(rest * 3 + pace * (rest > -0.6 ? 1 : 0), 0, most);
        this.accelerate(dt, want);
        if (this.speed < 0.4 || !trail.length) {
            this.feel(HuskyMood.Go);
            return;
        }
        let left = this.speed * dt;
        const from = v2.copy(this.pos);
        while (left > 0 && trail.length) {
            const step = trail[0];
            const dist = v2.distance(this.pos, step.pos);
            if (dist > left) {
                this.pos = v2.add(this.pos, v2.mul(v2.sub(step.pos, this.pos), left / dist));
                break;
            }
            left -= dist;
            this.pos = v2.copy(step.pos);
            this.layer = step.layer;
            trail.shift();
        }
        this.turnAlong(dt, from);
        this.feel(flying ? HuskyMood.Leap : HuskyMood.Go);
    }

    /** on the back of what its owner rides */
    private sitOnRide(owner: Player) {
        const { vehicle } = owner;
        if (this.ride && this.ride !== vehicle) {
            // off it goes, to the side it can
            const ride = this.ride;
            this.ride = null;
            this.rideId = 0;
            this.trail.length = 0;
            for (const side of [2.6, -2.6]) {
                const to = ride.at(-1.6, side);
                if (!this.free(to, 0)) continue;
                this.pos = to;
                break;
            }
            this.setDirty();
            return false;
        }
        if (!vehicle || vehicle.dead) return false;
        if (!this.ride) {
            if (this.layer !== 0 || this.alarm || vehicle.airborne > 0) return false;
            if (vehicle.distanceTo(this.pos) > 1.8) return false;
            this.ride = vehicle;
            this.rideId = vehicle.__id;
            this.dig = null;
            this.speed = 0;
            this.game.huskyBarn.stats.rides++;
            this.setDirty();
        }
        const seat = huskySeat(vehicle.def, vehicle.deck.map((p) => p !== null));
        this.pos = vehicle.at(seat.pos.x, seat.pos.y);
        this.heading = wrap(vehicle.heading + seat.turn);
        this.trail.length = 0;
        this.feel(HuskyMood.Sit);
        return true;
    }

    // ------------------------------------------------------------ its nose

    private sniff(dt: number, owner: Player) {
        this.noseTicker -= dt;
        if (this.noseTicker > 0 || this.alarm) return;
        this.noseTicker = 0.25;
        if (owner.downed || owner.aloft || this.clock < this.quietUntil) return;
        let who: Player | null = null;
        let near = SCENT_RANGE;
        for (const other of this.game.playerBarn.livingPlayers) {
            if (other.teamId === owner.teamId || other.dead || other.aloft || other.disconnected) continue;
            if (!util.sameLayer(other.layer, this.layer)) continue;
            const dist = v2.distance(other.pos, this.pos);
            if (dist >= near || (this.quietAbout.get(other.__id) ?? 0) > this.clock) continue;
            if (!this.hidden(other, owner)) continue;
            who = other;
            near = dist;
        }
        if (who !== this.smells) {
            this.smells = who;
            this.smellsSince = this.clock;
        }
        if (!who || this.clock - this.smellsSince < SCENT_TIME) return;
        this.smells = null;
        this.quietUntil = this.clock + QUIET;
        this.quietAbout.set(who.__id, this.clock + QUIET_ABOUT);
        this.alarm = { at: v2.copy(who.pos), t: 0, barks: 0 };
        const { scents } = HuskyConfig;
        let far = 0;
        while (far < scents.length - 1 && near > (scents[far] + scents[far + 1]) / 2) far++;
        const to = v2.sub(who.pos, this.pos);
        this.scent = { angle: Math.atan2(to.y, to.x), far };
        this.scentTicker = 3;
        this.dig = null;
        this.happy = 0;
        this.game.huskyBarn.stats.alarms++;
        this.game.botBarn.hearDog(owner, who.pos);
        this.setDirty();
    }

    /** can't its owner see this one? */
    private hidden(other: Player, owner: Player) {
        const off = v2.sub(other.pos, owner.pos);
        // out of the picture (as far as it goes on a wide screen)
        if (Math.abs(off.x) > owner.zoom || Math.abs(off.y) > owner.zoom * (9 / 16)) return true;
        const dist = v2.length(off);
        if (other.roofed && !(owner.roofed && dist < 14)) return true;
        const circle = collider.createCircle(other.pos, 0.4);
        for (const obj of this.game.grid.intersectCollider(circle)) {
            if (obj.__type === ObjectType.Smoke) {
                if (util.sameLayer(obj.layer, other.layer) && v2.distance(obj.pos, other.pos) < obj.rad) return true;
                continue;
            }
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !util.sameLayer(obj.layer, other.layer)) continue;
            if (!MapObjectDefs.typeToDef(obj.type, "obstacle").isBush) continue;
            if (coldet.test(circle, obj.collider)) return true;
        }
        return false;
    }

    private bark(dt: number, alarm: { at: Vec2; t: number; barks: number }) {
        this.speed = 0;
        this.face(dt, alarm.at, 14);
        this.feel(HuskyMood.Bark);
        if (alarm.barks < BARKS.length && alarm.t >= BARKS[alarm.barks]) {
            alarm.barks++;
            this.say(HuskyVoice.Alarm);
        }
        alarm.t += dt;
        if (alarm.t > BARK_TIME) this.alarm = null;
    }

    // ------------------------------------------------------------ digging

    /** true: it is off to dig */
    private wantsToDig(owner: Player) {
        if (this.clock < this.digAt) return false;
        // (tried again soon)
        this.digAt = this.clock + 2.5;
        if (this.layer !== 0 || owner.layer !== 0 || owner.vehicle || owner.downed || owner.indoors) return false;
        if (v2.distance(this.pos, owner.pos) > 8 || this.game.gas.isInGas(owner.pos)) return false;
        for (const other of this.game.playerBarn.livingPlayers) {
            if (other.teamId === owner.teamId || other.aloft) continue;
            if (v2.distance(other.pos, owner.pos) < PEACE) return false;
        }
        for (let i = 0; i < 6; i++) {
            const pos = v2.add(owner.pos, v2.randomUnit(util.random(4.5, 9)));
            if (!this.free(pos, 0, 1.6) || !this.clear(this.pos, pos, 0)) continue;
            if (this.game.map.getGroundSurface(pos, 0).type !== "grass") continue;
            this.dig = { pos, state: "going", t: 0, loot: null };
            return true;
        }
        return false;
    }

    /** false: back to its owner */
    private digging(dt: number, owner: Player, dig: Dig) {
        dig.t += dt;
        const away = v2.distance(owner.pos, this.pos);
        if (away > 26 || owner.vehicle || dig.t > 14) {
            this.stopDigging();
            return false;
        }
        switch (dig.state) {
            case "going":
                if (v2.distance(this.pos, dig.pos) > 0.3) {
                    this.go(dt, dig.pos, 14);
                    return true;
                }
                this.speed = 0;
                dig.state = "digging";
                dig.t = 0;
                break;
            case "digging":
                this.feel(HuskyMood.Dig);
                if (dig.t < DIG_TIME) break;
                dig.state = "found";
                dig.t = 0;
                dig.loot = this.find(owner);
                this.game.huskyBarn.stats.digs++;
                this.say(HuskyVoice.Found);
                break;
            case "found":
                // it waits there until you come and get it
                this.face(dt, owner.pos, 6, 0.3);
                this.feel(HuskyMood.Sit);
                if (dig.t > FOUND_TIME || (dig.t > 0.8 && away < 3.4) || !dig.loot || dig.loot.destroyed) {
                    this.stopDigging();
                    return false;
                }
                break;
        }
        return true;
    }

    private stopDigging() {
        this.dig = null;
        this.digAt = this.clock + util.random(DIG_EVERY[0], DIG_EVERY[1]);
    }

    /** something small out of the snow: rounds, if its owner is running out */
    private find(owner: Player): Loot | null {
        let type = "";
        let count = 1;
        for (const slot of [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary]) {
            const gun = GameObjectDefs.typeToDefSafe(owner.weapons[slot].type);
            if (gun?.type !== "gun" || !gun.ammo || !GameObjectDefs.typeExists(gun.ammo)) continue;
            const ammo = GameObjectDefs.typeToDef(gun.ammo);
            if (ammo.type !== "ammo" || owner.invManager.get(gun.ammo as "9mm") > gun.maxClip * 1.5) continue;
            type = gun.ammo;
            count = Math.max(gun.maxClip, ammo.minStackSize ?? 10);
            break;
        }
        if (!type || Math.random() < 0.35) {
            const item = this.game.lootBarn.getLootTable("tier_husky");
            if (!item) return null;
            type = item.name;
            count = item.count;
        }
        const nose = v2.create(Math.cos(this.heading), Math.sin(this.heading));
        const { loots } = this.game.lootBarn;
        const before = loots.length;
        this.game.lootBarn.addLoot(type, v2.add(this.pos, v2.mul(nose, 1.7)), 0, count, {
            pushSpeed: 1.5,
            dir: nose,
            source: "map",
        });
        return loots[before] ?? null;
    }

    // ------------------------------------------------------------ alone

    /** its owner fell */
    private mourn(owner: Player) {
        this.grief = { pos: v2.copy(owner.pos), t: 0, howled: false, teamId: owner.teamId };
        this.owner = null;
        this.ownerId = 0;
        if (this.ride) this.pos = this.ride.at(-1.6, 2.6);
        this.ride = null;
        this.rideId = 0;
        this.dig = null;
        this.alarm = null;
        this.happy = 0;
        this.setDirty();
    }

    private grieve(dt: number, grief: NonNullable<Husky["grief"]>) {
        const dist = v2.distance(this.pos, grief.pos);
        if (dist > 1.9 && !grief.howled && grief.t < 12) {
            // to where they lie, the way they went
            grief.t += dt * 0.5;
            const to = this.trail[0]?.pos ?? grief.pos;
            if (this.trail.length && v2.distance(this.pos, to) < 0.4) {
                this.layer = this.trail[0].layer;
                this.trail.shift();
            }
            this.go(dt, to, 17);
            return;
        }
        if (grief.t < 20) grief.t = 20;
        grief.t += dt;
        this.speed = 0;
        this.face(dt, grief.pos, 5);
        if (grief.t < 21) this.feel(HuskyMood.Sit);
        else if (grief.t < 24) {
            this.feel(HuskyMood.Howl);
            if (!grief.howled) {
                grief.howled = true;
                this.say(HuskyVoice.Howl);
            }
        } else {
            // a friend of theirs who is still there takes it along
            const friends = this.game.playerBarn.livingPlayers.filter((p) =>
                p.teamId === grief.teamId && !p.downed && !this.game.huskyBarn.of(p)
                && v2.distance(p.pos, this.pos) < 45 && util.sameLayer(p.layer, this.layer)
            );
            this.trail = [];
            this.grief = null;
            if (friends.length) this.befriend(friends[0]);
        }
    }

    /** nobody's dog: asleep, until somebody comes by */
    private wait(dt: number) {
        this.speed = 0;
        this.happy = Math.max(0, this.happy - dt);
        let visitor: Player | null = null;
        let near = 15;
        for (const player of this.game.playerBarn.livingPlayers) {
            if (player.aloft || !util.sameLayer(player.layer, this.layer)) continue;
            const dist = v2.distance(player.pos, this.pos);
            if (dist >= near) continue;
            visitor = player;
            near = dist;
        }
        if (!visitor) {
            this.awake -= dt;
            if (this.awake <= 0) this.feel(HuskyMood.Sleep);
            return;
        }
        this.awake = 5;
        this.feel(HuskyMood.Sit);
        this.makeRoom(dt, visitor);
        this.face(dt, visitor.pos, 4);
        if (near < 11 && this.clock > this.helloAt && !this.game.huskyBarn.of(visitor)) {
            this.helloAt = this.clock + 7;
            this.say(HuskyVoice.Hello);
        }
    }

    // ------------------------------------------------------------ legs

    private say(voice: HuskyVoice) {
        this.voice = voice;
        this.voiceSeq = (this.voiceSeq + 1) % 8;
        this.setDirty();
    }

    private feel(mood: HuskyMood) {
        if (this.mood === mood) return;
        this.mood = mood;
        this.setDirty();
    }

    private put(pos: Vec2, layer: number) {
        this.pos = pos;
        this.layer = layer;
        this.speed = 0;
        this.setDirty();
    }

    private accelerate(dt: number, want: number) {
        const most = (want > this.speed ? 48 : 70) * dt;
        this.speed += math.clamp(want - this.speed, -most, most);
    }

    /** straight there, slowing down in time */
    private go(dt: number, to: Vec2, speed: number) {
        const way = v2.sub(to, this.pos);
        const dist = v2.length(way);
        this.accelerate(dt, Math.min(speed, 2 + dist * 7));
        const step = this.speed * dt;
        const from = v2.copy(this.pos);
        this.pos = step >= dist ? v2.copy(to) : v2.add(this.pos, v2.mul(way, step / dist));
        this.turnAlong(dt, from);
        this.feel(HuskyMood.Go);
    }

    /** somebody stands on it: it shuffles back, so that one sees it (still close enough to pet) */
    private makeRoom(dt: number, player: Player) {
        const off = v2.sub(this.pos, player.pos);
        const dist = v2.length(off);
        if (dist >= ROOM) return;
        const away = v2.normalizeSafe(off, v2.create(Math.cos(this.heading), Math.sin(this.heading)));
        const to = v2.add(this.pos, v2.mul(away, Math.min(5 * dt, ROOM - dist)));
        if (this.free(to, this.layer) && this.clear(this.pos, to, this.layer)) this.pos = to;
    }

    private stay(dt: number) {
        this.accelerate(dt, 0);
        if (this.speed < 0.1) this.speed = 0;
    }

    private turnAlong(dt: number, from: Vec2) {
        const way = v2.sub(this.pos, from);
        if (v2.length(way) > 0.01) this.turnTo(dt, Math.atan2(way.y, way.x), 13);
    }

    /** turns its nose to something; slack: that close is good enough */
    private face(dt: number, at: Vec2, speed: number, slack = 0.05) {
        const way = v2.sub(at, this.pos);
        const angle = Math.atan2(way.y, way.x);
        if (Math.abs(math.angleDiff(this.heading, angle)) > slack) this.turnTo(dt, angle, speed);
    }

    private turnTo(dt: number, angle: number, speed: number) {
        const diff = math.angleDiff(this.heading, angle);
        this.heading = wrap(this.heading + math.clamp(diff, -speed * dt, speed * dt));
    }

    /** nothing in a dog's way between two places on the same floor */
    private clear(a: Vec2, b: Vec2, layer: number) {
        const way = v2.sub(b, a);
        if (v2.lengthSqr(way) < 0.01) return true;
        const side = v2.mul(v2.perp(v2.normalize(way)), 0.45);
        const lines = [[v2.add(a, side), v2.add(b, side)], [v2.sub(a, side), v2.sub(b, side)]];
        for (const obj of this.game.grid.intersectLineSegment(a, b)) {
            if (obj.__type !== ObjectType.Obstacle || !obj.collidable || obj.dead) continue;
            if (!util.sameLayer(obj.layer, layer)) continue;
            if (lines.some(([from, to]) => collider.intersectSegment(obj.collider, from, to))) return false;
        }
        return true;
    }

    free(pos: Vec2, layer: number, rad = 0.7) {
        const circle = collider.createCircle(pos, rad);
        for (const obj of this.game.grid.intersectCollider(circle)) {
            if (obj.__type !== ObjectType.Obstacle || !obj.collidable || obj.dead) continue;
            if (util.sameLayer(obj.layer, layer) && coldet.test(circle, obj.collider)) return false;
        }
        return true;
    }
}

function wrap(angle: number) {
    return math.clamp(math.angleDiff(0, angle), -Math.PI, Math.PI);
}
