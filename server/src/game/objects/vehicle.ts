import {
    ballFlight,
    ballRise,
    turretPos,
    VEHICLE_REACH_TO_RIDE,
    vehicleCircles,
    type VehicleDef,
    vehicleDistance,
    type VehicleTurret,
} from "../../../../shared/defs/gameObjects/vehicleDefs.ts";
import { GameObjectDefs } from "../../../../shared/defs/register.ts";
import { GameConfig } from "../../../../shared/gameConfig.ts";
import { ObjectType } from "../../../../shared/net/objectSerializeFns.ts";
import { type AABB, coldet } from "../../../../shared/utils/coldet.ts";
import { collider } from "../../../../shared/utils/collider.ts";
import { math } from "../../../../shared/utils/math.ts";
import { util } from "../../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../../shared/utils/v2.ts";
import type { Game } from "../game.ts";
import { BaseGameObject, type DamageParams, type GameObject } from "./gameObject.ts";
import type { MapIndicator } from "./mapIndicator.ts";
import type { Obstacle } from "./obstacle.ts";
import type { Player } from "./player.ts";
import type { Structure } from "./structure.ts";

//
// Snowmobiles. The nose turns toward wherever the rider steers and the engine
// pushes the way it points; the snow only slowly takes away what is left of the
// old direction, so a hard turn is a drift, and on a frozen pond a long slide.
// Hit something soft fast enough and it breaks; hit something solid and the sled
// bounces off and takes the knock. People in the way are hurt and thrown. Under
// 15% it burns, then blows up, taking whoever is close with it.
//
// The Snowcat is the same thing on belts: it turns where it stands, pushes through
// what a sled bounces off, and carries a cannon that follows the driver's aim. The
// driver stands in its hatch, behind armour; up to three teammates stand on the deck
// at the back, in the open, and shoot their own guns.
//

type Ground = "snow" | "ice" | "water";
type Feel = Record<Ground, number>;

interface Handling {
    /** how fast sideways motion dies away (per second): low is a long slide */
    grip: Feel;
    /** how fast it slows down with nobody on the throttle (per second) */
    coast: Feel;
    /** share of its top speed */
    top: Feel;
    /** how quickly it gets into a turn (per second) */
    into: number;
}
const RUNNERS: Handling = {
    grip: { snow: 3.3, ice: 0.75, water: 2.2 },
    coast: { snow: 0.95, ice: 0.25, water: 2 },
    top: { snow: 1, ice: 1.2, water: 0.75 },
    into: 16,
};
const BELTS: Handling = {
    grip: { snow: 9, ice: 4.5, water: 7 },
    coast: { snow: 2.4, ice: 1.3, water: 3.5 },
    top: { snow: 1, ice: 1, water: 0.6 },
    into: 7,
};
/** skims over water above this speed; below it the sled wallows at a crawl */
const SKIM_SPEED = 10;
const WALLOW_SPEED = 6;
/** the rider is healing or reloading: half an eye on the road */
const BUSY_TOP = 0.65;
/** steering well away from the nose digs the skis in: it brakes and comes round tighter */
const HARD_TURN = { from: 1.0, full: 2.0, turn: 1.5, brake: 1.5 };
/** hits on solid things above this many units a second hurt the sled */
const CRASH_SPEED = 11;
const BOUNCE = 0.3;
/** belts push: damage a second to whatever stands in the way */
const CRUSH = 190;
/** seconds before the same person can be hit again */
const RAM_COOLDOWN = 0.7;
const BURNING = 0.15;
/** share of its health it loses each second once it burns */
const BURN = 0.03;
/** what a Frost Geyser does to a sled (player.ts has the numbers for people) */
const GEYSER_SPEED = 38;
const GEYSER_AIRTIME = 0.75;
/** a click this long before the cannon is loaded still fires it */
const CLICK_COUNTS = 0.3;

export class VehicleBarn {
    vehicles: Vehicle[] = [];

    constructor(readonly game: Game) {}

    addVehicle(type: string, pos: Vec2, heading: number) {
        const vehicle = new Vehicle(this.game, type, pos, heading);
        this.vehicles.push(vehicle);
        this.game.objectRegister.register(vehicle);
        return vehicle;
    }

    update(dt: number) {
        for (let i = 0; i < this.vehicles.length; i++) {
            this.vehicles[i].update(dt);
        }
    }

    /** the closest free vehicle this player can hop on from where they stand */
    rideableBy(player: Player): Vehicle | undefined {
        if (player.vehicle || player.layer !== 0 || player.downed || player.dead) return undefined;
        let best: Vehicle | undefined;
        let bestDist = player.rad + VEHICLE_REACH_TO_RIDE;
        for (const vehicle of this.vehicles) {
            if (vehicle.placeFor(player) < 0) continue;
            const dist = vehicle.distanceTo(player.pos);
            if (dist < bestDist) {
                best = vehicle;
                bestDist = dist;
            }
        }
        return best;
    }

    /** the map is being made again (map.ts) */
    clear() {
        for (const vehicle of this.vehicles) {
            for (const player of vehicle.aboard) vehicle.dismount(player);
            vehicle.destroy();
        }
        this.vehicles = [];
    }
}

export class Vehicle extends BaseGameObject {
    override readonly __type = ObjectType.Vehicle;
    bounds: AABB;

    layer = 0;
    type: string;
    def: VehicleDef;

    heading: number;
    vel = v2.create(0, 0);
    /** how fast the nose is coming round, radians per second */
    turnVel = 0;
    health: number;
    healthT = 1;
    dead = false;
    hitSeq = 0;

    driver: Player | null = null;
    driverId = 0;
    /** whoever rode it last answers for what it does after they jump off */
    lastDriver: Player | null = null;
    /** who stands on its deck, a place each */
    deck: Array<Player | null>;
    deckIds: number[];

    /** the way the cannon points, and how often it has fired (0 to 7, over and over) */
    turret: number | null = null;
    shotSeq = 0;
    /** seconds until it can fire again */
    reload = 0;
    /** seconds for which a click still counts, when it came just before the cannon was loaded */
    private trigger = 0;
    private indicator: MapIndicator | undefined;
    /** the last thing that hurt it, for the credit when it blows up */
    private lastHit: DamageParams | null = null;
    private lastHitAt = 0;

    /** thrown by a Frost Geyser: over rocks and trees, not walls */
    airborne = 0;
    private geyserCooldown = 0;
    private clock = 0;
    private ramUntil = new Map<number, number>();

    constructor(game: Game, type: string, pos: Vec2, heading: number) {
        super(game, pos);
        this.type = type;
        const def = GameObjectDefs.typeToDef(type, "vehicle");
        this.def = def;
        this.bounds = collider.createAabbExtents(v2.create(0, 0), v2.create(def.reach, def.reach));
        this.heading = wrap(heading);
        this.health = def.health;
        this.deck = def.deck.map(() => null);
        this.deckIds = def.deck.map(() => 0);
        if (def.turret) this.turret = this.heading;
        if (def.mapIndicator) {
            this.indicator = game.mapIndicatorBarn.allocIndicator(type, false);
            this.indicator?.updatePosition(pos);
        }
    }

    override destroy() {
        this.indicator?.kill();
        this.indicator = undefined;
        super.destroy();
    }

    get dir() {
        return v2.create(Math.cos(this.heading), Math.sin(this.heading));
    }

    get speed() {
        return v2.length(this.vel);
    }

    /** from its own axes (forward, left) to the world */
    at(forward: number, left: number): Vec2 {
        return v2.add(this.pos, v2.rotate(v2.create(forward, left), this.heading));
    }

    circles() {
        return vehicleCircles(this.def, this.pos, this.heading);
    }

    /** what stops a bullet: where somebody stands in the open there is only them */
    bulletCircles() {
        const open = this.def.turret ? this.deck.some((p) => p) : this.driver !== null;
        return vehicleCircles(this.def, this.pos, this.heading, open ? this.def.open : -1);
    }

    /** from a point to its side (0 inside it) */
    distanceTo(pos: Vec2) {
        return vehicleDistance(this.def, this.pos, this.heading, pos);
    }

    // ------------------------------------------------------------ riding

    /** everyone on it, the driver first */
    get aboard(): Player[] {
        return [this.driver, ...this.deck].filter((p) => p !== null);
    }

    carries(id: number) {
        return id !== 0 && (this.driverId === id || this.deckIds.includes(id));
    }

    /** in the hatch, behind armour: the machine takes what is meant for them */
    shields(player: Player) {
        return !!this.def.turret && this.driver === player;
    }

    /** where this player could get on: 0 drives, 1 and up stand on the deck, -1 nowhere */
    placeFor(player: Player) {
        if (this.dead) return -1;
        // (nobody shares a ride with the enemy)
        if (this.aboard.some((p) => p.teamId !== player.teamId)) return -1;
        return this.driver ? this.deck.indexOf(null) + 1 || -1 : 0;
    }

    seatOf(player: Player): Vec2 {
        const { def } = this;
        const place = this.deck.indexOf(player);
        if (place >= 0) return this.at(def.deck[place].x, def.deck[place].y);
        if (!def.turret || this.turret === null) return this.at(def.seat.x, def.seat.y);
        const back = v2.create(Math.cos(this.turret), Math.sin(this.turret));
        return v2.sub(turretPos(def, this.pos, this.heading), v2.mul(back, def.turret.hatch));
    }

    mount(player: Player) {
        if (player.vehicle || player.dead || player.downed || player.layer !== 0) return false;
        const place = this.placeFor(player);
        if (place < 0) return false;
        player.cancelAction();
        if (place === 0) {
            this.driver = player;
            this.driverId = player.__id;
            this.lastDriver = player;
            // (no shot from the click that was meant for something else)
            this.reload = Math.max(this.reload, 0.35);
            this.trigger = 0;
            this.mark();
        } else {
            this.deck[place - 1] = player;
            this.deckIds[place - 1] = player.__id;
        }
        player.vehicle = this;
        this.setDirty();
        return true;
    }

    /** off beside it, keeping some of the speed */
    dismount(player: Player, thrown = false) {
        const seat = this.seatOf(player);
        const place = this.deck.indexOf(player);
        if (this.driver === player) {
            this.driver = null;
            this.driverId = 0;
            this.mark();
        } else if (place >= 0) {
            this.deck[place] = null;
            this.deckIds[place] = 0;
        } else {
            return;
        }
        player.vehicle = null;
        this.setDirty();

        const side = v2.perp(this.dir);
        const along = v2.dot(v2.sub(seat, this.pos), this.dir);
        const out = Math.max(...this.def.circles.map((c) => c.rad)) + player.rad + 0.15;
        const ends = this.def.reach + player.rad;
        const spots = [
            v2.add(this.at(along, 0), v2.mul(side, out)),
            v2.sub(this.at(along, 0), v2.mul(side, out)),
            this.at(-ends, 0),
            this.at(ends, 0),
        ];
        const spot = spots.find((pos) => this.hasRoom(pos, player.rad)) ?? seat;
        player.pos = v2.copy(spot);
        this.game.map.clampToMapBounds(player.pos, player.rad);
        player.launchVel = v2.mul(this.vel, thrown ? 0.9 : 0.55);
        if (thrown) {
            player.airborne = 0.4;
            player.launchVel = v2.add(player.launchVel, v2.mul(v2.normalizeSafe(v2.sub(spot, this.pos)), 12));
        }
        player.setPartDirty();
        this.game.grid.updateObject(player);
    }

    /** its place on everyone's map, if it is that kind of machine */
    private mark() {
        if (!this.indicator) return;
        const taken = this.driver !== null;
        if (this.indicator.equipped !== taken) {
            this.indicator.equipped = taken;
            this.indicator.dirty = true;
        }
        this.indicator.updatePosition(this.pos);
    }

    private hasRoom(pos: Vec2, rad: number) {
        for (const obj of this.game.grid.intersectCollider(collider.createCircle(pos, rad))) {
            if (obj.__type === ObjectType.Obstacle) {
                if (!obj.collidable || obj.dead || !util.sameLayer(obj.layer, 0)) continue;
                if (collider.intersectCircle(obj.collider, pos, rad)) return false;
            } else if (obj.__type === ObjectType.Vehicle && obj !== this && !obj.dead) {
                if (obj.distanceTo(pos) < rad) return false;
            }
        }
        return true;
    }

    // ------------------------------------------------------------ driving

    update(dt: number) {
        if (this.dead) return;
        this.clock += dt;

        for (const p of this.aboard) {
            if (p.dead || p.downed || p.destroyed || p.layer !== 0) this.dismount(p);
        }

        if (this.healthT < BURNING) {
            this.takeDamage({
                ...this.lastHit,
                amount: this.def.health * BURN * dt,
                damageType: this.lastHit?.damageType ?? GameConfig.DamageType.Player,
                dir: v2.create(0, 1),
            }, false);
            if (this.dead) return;
        }

        if (this.reload > 0) this.reload -= dt;
        if (this.driver && this.def.turret) this.man(dt, this.driver, this.def.turret);

        // parked
        if (!this.driver && v2.lengthSqr(this.vel) < 0.02 && this.airborne <= 0) {
            this.vel = v2.create(0, 0);
            return;
        }

        if (this.airborne > 0) this.airborne -= dt;
        else this.steer(dt);
        this.ride(dt);

        this.game.map.clampToMapBounds(this.pos, this.def.reach * 0.6);
        this.setPartDirty();
        this.mark();
        this.game.grid.updateObject(this);
    }

    // ------------------------------------------------------------ the cannon

    /** it comes round to where the driver aims, and fires the way it points */
    private man(dt: number, driver: Player, gun: VehicleTurret) {
        const aim = v2.sub(driver.mousePos, turretPos(this.def, this.pos, this.heading));
        if (!driver.frozen && v2.lengthSqr(aim) > 1) {
            const off = math.angleDiff(this.turret!, Math.atan2(aim.y, aim.x));
            this.turret = wrap(
                this.turret! + math.clamp(off * Math.min(1, 14 * dt), -gun.turnSpeed * dt, gun.turnSpeed * dt),
            );
        }
        this.trigger = driver.shootStart ? CLICK_COUNTS : this.trigger - dt;
        if ((this.trigger > 0 || driver.shootHold) && !driver.frozen && this.reload <= 0) this.fire(driver, gun);
    }

    /** a snowball the size of a person, lobbed at where the driver aims */
    private fire(driver: Player, gun: VehicleTurret) {
        const dir = v2.create(Math.cos(this.turret!), Math.sin(this.turret!));
        const pivot = turretPos(this.def, this.pos, this.heading);
        const reach = math.clamp(v2.dot(v2.sub(driver.mousePos, pivot), dir), gun.range.min, gun.range.max);
        // (with the muzzle through a wall it goes off on this side of it)
        const muzzle = v2.add(pivot, v2.mul(dir, gun.muzzle));
        const from = this.blocked(pivot, muzzle) ? pivot : muzzle;
        const dist = reach - v2.distance(pivot, from);
        const time = ballFlight(dist);
        const ball = this.game.projectileBarn.addProjectile(
            driver.__id,
            gun.ball,
            v2.copy(from),
            gun.height,
            0,
            v2.mul(dir, dist / time),
            time + 1,
            GameConfig.DamageType.Player,
            dir,
        );
        ball.velZ = ballRise(gun, dist);
        this.reload = gun.reload;
        this.trigger = 0;
        this.shotSeq = (this.shotSeq + 1) % 8;
        this.vel = v2.sub(this.vel, v2.mul(dir, 1.6));
        this.setDirty();
    }

    private blocked(from: Vec2, to: Vec2) {
        for (const obj of this.game.grid.intersectLineSegment(from, to)) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !obj.collidable) continue;
            if (!util.sameLayer(obj.layer, 0) || obj.height < 1.5) continue;
            if (collider.intersectSegment(obj.collider, from, to)) return true;
        }
        return false;
    }

    // ------------------------------------------------------------ on the snow

    private ground(): Ground {
        const map = this.game.map;
        if (map.iceSurfaces.length > 0 && map.isOnIce(this.pos, 0)) return "ice";
        return map.isOnWater(this.pos, 0) ? "water" : "snow";
    }

    /** the engine, the steering, and how the ground holds the sled */
    private steer(dt: number) {
        const ground = this.ground();
        const { tracked } = this.def;
        const { grip, coast, top: share, into } = tracked ? BELTS : RUNNERS;
        const driver = this.driver;
        const want = driver && !driver.frozen ? driver.moveInput() : v2.create(0, 0);
        const steering = v2.lengthSqr(want) > 0.01;

        // the nose comes round toward where the rider steers, slower at speed
        let turn = 0;
        let throttle = 0;
        let brake = 0;
        if (steering && tracked) {
            // round on the spot first, then off
            const off = math.angleDiff(this.heading, Math.atan2(want.y, want.x));
            const most = this.def.turnSpeed * (ground === "water" ? 0.7 : 1);
            turn = math.clamp(off * 6, -most, most);
            throttle = math.clamp((Math.cos(off) - 0.3) / 0.6, 0, 1);
            brake = 2.6 * (1 - throttle);
        } else if (steering) {
            const off = math.angleDiff(this.heading, Math.atan2(want.y, want.x));
            const speedT = math.clamp(this.speed / this.def.topSpeed, 0, 1);
            const hard = math.clamp((Math.abs(off) - HARD_TURN.from) / (HARD_TURN.full - HARD_TURN.from), 0, 1);
            const most = this.def.turnSpeed * math.lerp(speedT, 1, 0.68) * (ground === "water" ? 0.6 : 1)
                * math.lerp(hard * speedT, 1, HARD_TURN.turn);
            turn = math.clamp(off * 9, -most, most);
            // facing the wrong way the engine only helps it round
            throttle = Math.max(0.22, Math.cos(off));
            brake = hard * speedT * HARD_TURN.brake * Math.min(1, grip[ground] / grip.snow);
        }
        this.turnVel += (turn - this.turnVel) * (1 - Math.exp(-dt * into));
        this.heading = wrap(this.heading + this.turnVel * dt);

        const dir = this.dir;
        const side = v2.perp(dir);
        let fwd = v2.dot(this.vel, dir);
        let lat = v2.dot(this.vel, side);

        let top = this.def.topSpeed * share[ground];
        if (driver && driver.actionType !== GameConfig.Action.None) top *= BUSY_TOP;
        if (!tracked && ground === "water" && fwd < SKIM_SPEED) top = WALLOW_SPEED;
        if (throttle > 0) {
            fwd += this.def.accel * throttle * (1 - (Math.max(fwd, 0) / top) ** 2) * dt;
            fwd *= Math.exp(-dt * brake);
        } else {
            fwd *= Math.exp(-dt * (coast[ground] + brake));
            fwd -= math.clamp(fwd, -2.5 * dt, 2.5 * dt);
        }
        // the snow takes the sideways motion, and gives a little of it back as speed
        const held = lat * (1 - Math.exp(-dt * grip[ground]));
        lat -= held;
        if (!tracked && steering && fwd > 0 && fwd < top) fwd += Math.abs(held) * 0.35;

        this.vel = v2.add(v2.mul(dir, fwd), v2.mul(side, lat));
    }

    /** move, and deal with everything in the way */
    private ride(dt: number) {
        const map = this.game.map;
        if (this.geyserCooldown > 0) this.geyserCooldown -= dt;
        if (!this.def.tracked && this.geyserCooldown <= 0 && map.geysers.length > 0) {
            const geyser = map.geyserAt(this.pos, 0);
            if (geyser) {
                this.vel = v2.mul(geyser.dir, GEYSER_SPEED);
                this.airborne = GEYSER_AIRTIME;
                this.geyserCooldown = 1.5;
                this.driver?.questManager.deed("geyser");
            }
        }

        const dist = this.speed * dt;
        this.driver?.questManager.deed("ride", dist);
        const steps = Math.max(1, Math.ceil(dist / 0.4));
        const reach = this.def.reach + dist + 0.5;
        const objs = this.game.grid.intersectCollider(
            collider.createAabbExtents(this.pos, v2.create(reach, reach)),
        );
        for (let i = 0; i < steps && !this.dead; i++) {
            v2.set(this.pos, v2.add(this.pos, v2.mul(this.vel, dt / steps)));
            for (let j = 0; j < objs.length && !this.dead; j++) {
                const obj: GameObject = objs[j];
                switch (obj.__type) {
                    case ObjectType.Obstacle:
                        this.hitObstacle(obj, dt / steps);
                        break;
                    case ObjectType.Structure:
                        this.hitStairs(obj);
                        break;
                    case ObjectType.Vehicle:
                        if (obj !== this) this.hitVehicle(obj);
                        break;
                    case ObjectType.Player:
                        this.hitPlayer(obj);
                        break;
                }
            }
        }
    }

    /** pushed out of something solid at one of its circles: slides along it, or bounces off */
    private shove(circle: Vec2, dir: Vec2, pen: number) {
        const arm = v2.sub(circle, this.pos);
        v2.set(this.pos, v2.add(this.pos, v2.mul(dir, pen + 0.001)));
        const into = -v2.dot(this.vel, dir);
        if (into <= 0) return 0;
        const bounce = into > CRASH_SPEED && !this.def.tracked ? BOUNCE : 0;
        this.vel = v2.add(this.vel, v2.mul(dir, into * (1 + bounce)));
        // a knock on the nose or the tail swings it round
        const swing = 0.12 / this.def.mass;
        this.turnVel += math.clamp((arm.x * dir.y - arm.y * dir.x) * into * swing, -4, 4);
        return into;
    }

    private hitObstacle(obj: Obstacle, dt: number) {
        if (obj.dead || !obj.collidable || obj.isSkin || !util.sameLayer(obj.layer, 0)) return;
        if (this.airborne > 0 && !obj.isWall && !obj.isDoor && !obj.isWindow) return;
        const { smash, mass, tracked } = this.def;
        for (const c of this.circles()) {
            // (it may have been pushed out of one thing since the last)
            const hit = collider.intersectCircle(obj.collider, c.pos, c.rad);
            if (!hit) continue;

            const into = -v2.dot(this.vel, hit.dir);
            // at speed it breaks through; belts also grind slowly through what they lean on
            const amount = into > smash.speed ? into * smash.damage : tracked && into > 0.1 ? CRUSH * dt : 0;
            if (amount > 0 && obj.destructible) {
                obj.damage({
                    amount,
                    damageType: GameConfig.DamageType.Player,
                    gameSourceType: this.type,
                    source: this.driver ?? this.lastDriver ?? undefined,
                    dir: v2.neg(hit.dir),
                });
                if (obj.dead) {
                    // straight through
                    this.vel = v2.mul(this.vel, 1 - (obj.isTree ? 0.28 : 0.14) / Math.sqrt(mass));
                    this.crash(into * (obj.isTree ? 0.8 : 0.4) / mass);
                    return;
                }
            }
            const speed = this.shove(c.pos, hit.dir, hit.pen);
            if (speed > CRASH_SPEED) this.crash((speed - CRASH_SPEED * 0.8) * 1.7);
            return;
        }
    }

    /** sleds do not take the stairs */
    private hitStairs(structure: Structure) {
        for (const stair of structure.stairs) {
            if (stair.lootOnly) continue;
            for (const c of this.circles()) {
                const hit = coldet.intersectAabbCircle(stair.collision.min, stair.collision.max, c.pos, c.rad);
                if (!hit) continue;
                this.shove(c.pos, hit.dir, hit.pen);
                break;
            }
        }
    }

    private hitVehicle(other: Vehicle) {
        if (other.dead || this.airborne > 0 || other.airborne > 0) return;
        const mine = this.circles();
        const theirs = other.circles();
        // the lighter one gives way
        const give = other.def.mass / (this.def.mass + other.def.mass);
        for (const a of mine) {
            for (const b of theirs) {
                const hit = coldet.intersectCircleCircle(b.pos, b.rad, a.pos, a.rad);
                if (!hit) continue;
                const into = -v2.dot(v2.sub(this.vel, other.vel), hit.dir);
                v2.set(this.pos, v2.add(this.pos, v2.mul(hit.dir, hit.pen * give + 0.001)));
                v2.set(other.pos, v2.sub(other.pos, v2.mul(hit.dir, hit.pen * (1 - give) + 0.001)));
                other.setPartDirty();
                other.mark();
                this.game.grid.updateObject(other);
                if (into <= 0) return;
                // like two pucks
                this.vel = v2.add(this.vel, v2.mul(hit.dir, into * 1.3 * give));
                other.vel = v2.sub(other.vel, v2.mul(hit.dir, into * 1.3 * (1 - give)));
                const heavy = Math.max(this.def.mass, other.def.mass) > 2;
                if (into > (heavy ? CRASH_SPEED * 0.6 : CRASH_SPEED)) {
                    const damage = (into - CRASH_SPEED * (heavy ? 0.4 : 0.7)) * (heavy ? 9 : 2);
                    const byMe = this.driver ?? this.lastDriver ?? undefined;
                    const byThem = other.driver ?? other.lastDriver ?? undefined;
                    other.crash(damage * 2 * (1 - give), byMe);
                    this.crash(damage * 2 * give, byThem);
                }
                return;
            }
        }
    }

    private hitPlayer(player: Player) {
        if (player.vehicle || player.dead || this.airborne > 0) return;
        // hopped off at speed: your own sled rolls past you, it does not run you over
        if (!this.driver && player === this.lastDriver) return;
        if (!util.sameLayer(player.layer, 0) || player.airborne > 0) return;
        const speed = this.speed;
        const { ram, mass } = this.def;
        if (speed < ram.speed) return;
        if ((this.ramUntil.get(player.__id) ?? 0) > this.clock) return;
        for (const c of this.circles()) {
            if (v2.distance(c.pos, player.pos) > c.rad + player.rad) continue;
            const away = v2.normalizeSafe(v2.sub(player.pos, c.pos), this.dir);
            const into = v2.dot(this.vel, away);
            // brushing past only pushes them aside (player.ts)
            if (into < ram.speed * 0.6) continue;

            this.ramUntil.set(player.__id, this.clock + RAM_COOLDOWN);
            const rider = this.driver ?? this.lastDriver ?? undefined;
            if (rider && rider !== player && rider.teamId === player.teamId) return;

            if (player.bossScale > 0) {
                // the Frost Golem does not move for anybody
                player.damage(this.ramParams(into * ram.damage * 2, rider, away));
                this.shove(c.pos, v2.neg(away), 0.05);
                this.crash(into * 2.5, player);
                return;
            }
            player.launchVel = v2.add(v2.mul(this.vel, 0.85), v2.mul(away, speed * 0.3));
            player.launchCooldown = Math.max(player.launchCooldown, 0.4);
            player.airborne = 0.35;
            this.vel = v2.mul(this.vel, 1 - 0.12 / mass);
            this.crash(into * 0.25 / mass);
            player.damage(this.ramParams(into * ram.damage, rider, away));
            return;
        }
    }

    private ramParams(amount: number, rider: Player | undefined, dir: Vec2): DamageParams {
        return {
            amount,
            damageType: GameConfig.DamageType.Player,
            gameSourceType: this.type,
            weaponSourceType: this.type,
            source: rider,
            dir: v2.copy(dir),
        };
    }

    /** people on foot cannot stand inside it: where to put them */
    pushOut(pos: Vec2, rad: number) {
        if (this.dead) return;
        for (const c of this.circles()) {
            const hit = coldet.intersectCircleCircle(c.pos, c.rad, pos, rad);
            if (hit) v2.set(pos, v2.add(pos, v2.mul(hit.dir, hit.pen + 0.001)));
        }
    }

    // ------------------------------------------------------------ damage

    /** its own knocks: hurt by what it ran into */
    private crash(amount: number, by?: Player) {
        // shot at a moment ago: that is who gets the credit
        const shooter = this.clock - this.lastHitAt < 8 ? this.lastHit?.source as Player | undefined : undefined;
        this.takeDamage({
            amount,
            damageType: GameConfig.DamageType.Player,
            gameSourceType: this.type,
            weaponSourceType: this.type,
            source: by ?? shooter ?? this.driver ?? this.lastDriver ?? undefined,
            dir: v2.create(0, 1),
        });
    }

    override damage(params: DamageParams) {
        const by = params.source;
        const rider = this.aboard[0];
        // a teammate's bullets do not wreck your ride
        if (rider && by?.__type === ObjectType.Player && by.teamId === rider.teamId) {
            // and its own cannon, fired at someone close, does not either
            if (by !== rider || params.gameSourceType === this.def.turret?.ball) return;
        }
        this.lastHit = params;
        this.lastHitAt = this.clock;
        // armour stops bullets, not blasts
        this.takeDamage(
            params.isExplosion ? params : { ...params, amount: (params.amount ?? 0) * this.def.armor },
        );
    }

    private takeDamage(params: DamageParams, knock = true) {
        const amount = params.amount ?? 0;
        if (this.dead || amount <= 0) return;
        this.health = Math.max(0, this.health - amount);
        this.healthT = this.health / this.def.health;
        if (knock) this.hitSeq = (this.hitSeq + 1) % 8;
        this.setDirty();
        if (this.health <= 0) this.explode(params);
    }

    private explode(params: DamageParams) {
        for (const player of this.aboard) this.dismount(player, true);
        this.dead = true;
        this.indicator?.kill();
        this.indicator = undefined;
        this.health = 0;
        this.healthT = 0;
        this.vel = v2.create(0, 0);
        this.turnVel = 0;
        this.setDirty();
        this.game.explosionBarn.addExplosion(this.def.explosion, v2.copy(this.pos), 0, {
            // (nobody's fault when an airstrike or a barrel did it)
            source: params.source,
            damageType: params.damageType,
            gameSourceType: this.type,
            weaponSourceType: params.weaponSourceType ?? params.gameSourceType,
        });
    }
}

function wrap(angle: number) {
    return math.angleDiff(0, angle);
}
