import {
    VEHICLE_CIRCLES,
    VEHICLE_RAD,
    VEHICLE_REACH,
    VEHICLE_REACH_TO_RIDE,
    VEHICLE_SEAT,
    vehicleCircles,
    type VehicleDef,
} from "../../../../shared/defs/gameObjects/vehicleDefs.ts";
import { GameObjectDefs } from "../../../../shared/defs/register.ts";
import { GameConfig } from "../../../../shared/gameConfig.ts";
import { ObjectType } from "../../../../shared/net/objectSerializeFns.ts";
import { coldet } from "../../../../shared/utils/coldet.ts";
import { collider } from "../../../../shared/utils/collider.ts";
import { math } from "../../../../shared/utils/math.ts";
import { util } from "../../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../../shared/utils/v2.ts";
import type { Game } from "../game.ts";
import { BaseGameObject, type DamageParams, type GameObject } from "./gameObject.ts";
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

/** how fast sideways motion dies away (per second): low is a long slide */
const GRIP = { snow: 3.3, ice: 0.75, water: 2.2 };
/** how fast it slows down with nobody on the throttle (per second) */
const COAST = { snow: 0.95, ice: 0.25, water: 2 };
const TOP = { snow: 1, ice: 1.2, water: 0.75 };
/** skims over water above this speed; below it the sled wallows at a crawl */
const SKIM_SPEED = 10;
const WALLOW_SPEED = 6;
/** the rider is healing or reloading: half an eye on the road */
const BUSY_TOP = 0.65;
/** steering well away from the nose digs the skis in: it brakes and comes round tighter */
const HARD_TURN = { from: 1.0, full: 2.0, turn: 1.5, brake: 1.5 };
/** hits at more than this many units a second break things and hurt people */
const SMASH_SPEED = 8;
const RAM_SPEED = 9;
/** ...and hits on solid things above this hurt the sled */
const CRASH_SPEED = 11;
const SMASH_DAMAGE = 7;
const BOUNCE = 0.3;
/** seconds before the same person can be hit again */
const RAM_COOLDOWN = 0.7;
const BURNING = 0.15;
const BURN_DAMAGE = 7;
/** what a Frost Geyser does to a sled (player.ts has the numbers for people) */
const GEYSER_SPEED = 38;
const GEYSER_AIRTIME = 0.75;

type Ground = "snow" | "ice" | "water";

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
            if (vehicle.dead || vehicle.driver) continue;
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
            vehicle.dismount();
            vehicle.destroy();
        }
        this.vehicles = [];
    }
}

export class Vehicle extends BaseGameObject {
    override readonly __type = ObjectType.Vehicle;
    bounds = collider.createAabbExtents(v2.create(0, 0), v2.create(VEHICLE_REACH, VEHICLE_REACH));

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
        this.def = GameObjectDefs.typeToDef(type, "vehicle");
        this.heading = wrap(heading);
        this.health = this.def.health;
    }

    get dir() {
        return v2.create(Math.cos(this.heading), Math.sin(this.heading));
    }

    get speed() {
        return v2.length(this.vel);
    }

    get seat() {
        return v2.add(this.pos, v2.rotate(VEHICLE_SEAT, this.heading));
    }

    circles(hideMiddle = false) {
        return vehicleCircles(this.pos, this.heading, hideMiddle);
    }

    /** from a point to the sled's side (0 inside it) */
    distanceTo(pos: Vec2) {
        let best = Infinity;
        for (const c of this.circles()) {
            best = Math.min(best, v2.distance(c, pos) - VEHICLE_RAD);
        }
        return Math.max(0, best);
    }

    // ------------------------------------------------------------ riding

    mount(player: Player) {
        if (this.dead || this.driver || player.vehicle || player.dead || player.downed || player.layer !== 0) {
            return false;
        }
        player.cancelAction();
        this.driver = player;
        this.driverId = player.__id;
        this.lastDriver = player;
        player.vehicle = this;
        this.setDirty();
        return true;
    }

    /** the rider hops off beside it, keeping some of the speed */
    dismount(thrown = false) {
        const player = this.driver;
        if (!player) return;
        this.driver = null;
        this.driverId = 0;
        player.vehicle = null;
        this.setDirty();

        const seat = this.seat;
        const side = v2.perp(this.dir);
        const out = VEHICLE_RAD + player.rad + 0.15;
        const spots = [
            v2.add(seat, v2.mul(side, out)),
            v2.sub(seat, v2.mul(side, out)),
            v2.sub(this.pos, v2.mul(this.dir, VEHICLE_REACH + player.rad)),
            v2.add(this.pos, v2.mul(this.dir, VEHICLE_REACH + player.rad)),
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

        const driver = this.driver;
        if (driver && (driver.dead || driver.downed || driver.destroyed || driver.layer !== 0)) this.dismount();

        if (this.healthT < BURNING) {
            this.takeDamage({
                ...this.lastHit,
                amount: BURN_DAMAGE * dt,
                damageType: this.lastHit?.damageType ?? GameConfig.DamageType.Player,
                dir: v2.create(0, 1),
            }, false);
            if (this.dead) return;
        }

        // parked
        if (!this.driver && v2.lengthSqr(this.vel) < 0.02 && this.airborne <= 0) {
            this.vel = v2.create(0, 0);
            return;
        }

        if (this.airborne > 0) this.airborne -= dt;
        else this.steer(dt);
        this.ride(dt);

        this.game.map.clampToMapBounds(this.pos, VEHICLE_REACH * 0.6);
        this.setPartDirty();
        this.game.grid.updateObject(this);
    }

    private ground(): Ground {
        const map = this.game.map;
        if (map.iceSurfaces.length > 0 && map.isOnIce(this.pos, 0)) return "ice";
        return map.isOnWater(this.pos, 0) ? "water" : "snow";
    }

    /** the engine, the steering, and how the ground holds the sled */
    private steer(dt: number) {
        const ground = this.ground();
        const driver = this.driver;
        const want = driver && !driver.frozen ? driver.moveInput() : v2.create(0, 0);
        const steering = v2.lengthSqr(want) > 0.01;

        // the nose comes round toward where the rider steers, slower at speed
        let turn = 0;
        let throttle = 0;
        let brake = 0;
        if (steering) {
            const off = math.angleDiff(this.heading, Math.atan2(want.y, want.x));
            const speedT = math.clamp(this.speed / this.def.topSpeed, 0, 1);
            const hard = math.clamp((Math.abs(off) - HARD_TURN.from) / (HARD_TURN.full - HARD_TURN.from), 0, 1);
            const most = this.def.turnSpeed * math.lerp(speedT, 1, 0.68) * (ground === "water" ? 0.6 : 1)
                * math.lerp(hard * speedT, 1, HARD_TURN.turn);
            turn = math.clamp(off * 9, -most, most);
            // facing the wrong way the engine only helps it round
            throttle = Math.max(0.22, Math.cos(off));
            brake = hard * speedT * HARD_TURN.brake * Math.min(1, GRIP[ground] / GRIP.snow);
        }
        this.turnVel += (turn - this.turnVel) * (1 - Math.exp(-dt * 16));
        this.heading = wrap(this.heading + this.turnVel * dt);

        const dir = this.dir;
        const side = v2.perp(dir);
        let fwd = v2.dot(this.vel, dir);
        let lat = v2.dot(this.vel, side);

        let top = this.def.topSpeed * TOP[ground];
        if (driver && driver.actionType !== GameConfig.Action.None) top *= BUSY_TOP;
        if (ground === "water" && fwd < SKIM_SPEED) top = WALLOW_SPEED;
        if (throttle > 0) {
            fwd += this.def.accel * throttle * (1 - (Math.max(fwd, 0) / top) ** 2) * dt;
            fwd *= Math.exp(-dt * brake);
        } else {
            fwd *= Math.exp(-dt * COAST[ground]);
            fwd -= math.clamp(fwd, -2.5 * dt, 2.5 * dt);
        }
        // the snow takes the sideways motion, and gives a little of it back as speed
        const held = lat * (1 - Math.exp(-dt * GRIP[ground]));
        lat -= held;
        if (steering && fwd > 0 && fwd < top) fwd += Math.abs(held) * 0.35;

        this.vel = v2.add(v2.mul(dir, fwd), v2.mul(side, lat));
    }

    /** move, and deal with everything in the way */
    private ride(dt: number) {
        const map = this.game.map;
        if (this.geyserCooldown > 0) this.geyserCooldown -= dt;
        if (this.geyserCooldown <= 0 && map.geysers.length > 0) {
            const geyser = map.geyserAt(this.pos, 0);
            if (geyser) {
                this.vel = v2.mul(geyser.dir, GEYSER_SPEED);
                this.airborne = GEYSER_AIRTIME;
                this.geyserCooldown = 1.5;
            }
        }

        const dist = this.speed * dt;
        const steps = Math.max(1, Math.ceil(dist / 0.4));
        const reach = VEHICLE_REACH + dist + 0.5;
        const objs = this.game.grid.intersectCollider(
            collider.createAabbExtents(this.pos, v2.create(reach, reach)),
        );
        for (let i = 0; i < steps && !this.dead; i++) {
            v2.set(this.pos, v2.add(this.pos, v2.mul(this.vel, dt / steps)));
            for (let j = 0; j < objs.length && !this.dead; j++) {
                const obj: GameObject = objs[j];
                switch (obj.__type) {
                    case ObjectType.Obstacle:
                        this.hitObstacle(obj);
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
    private shove(circle: number, dir: Vec2, pen: number) {
        v2.set(this.pos, v2.add(this.pos, v2.mul(dir, pen + 0.001)));
        const into = -v2.dot(this.vel, dir);
        if (into <= 0) return 0;
        this.vel = v2.add(this.vel, v2.mul(dir, into * (into > CRASH_SPEED ? 1 + BOUNCE : 1)));
        // a knock on the nose or the tail swings the sled round
        const arm = v2.mul(this.dir, VEHICLE_CIRCLES[circle]);
        this.turnVel += math.clamp((arm.x * dir.y - arm.y * dir.x) * into * 0.12, -4, 4);
        return into;
    }

    private hitObstacle(obj: Obstacle) {
        if (obj.dead || !obj.collidable || obj.isSkin || !util.sameLayer(obj.layer, 0)) return;
        if (this.airborne > 0 && !obj.isWall && !obj.isDoor && !obj.isWindow) return;
        const circles = this.circles();
        for (let i = 0; i < circles.length; i++) {
            const hit = collider.intersectCircle(obj.collider, circles[i], VEHICLE_RAD);
            if (!hit) continue;

            const into = -v2.dot(this.vel, hit.dir);
            if (into > SMASH_SPEED && obj.destructible) {
                obj.damage({
                    amount: into * SMASH_DAMAGE,
                    damageType: GameConfig.DamageType.Player,
                    gameSourceType: this.type,
                    source: this.driver ?? this.lastDriver ?? undefined,
                    dir: v2.neg(hit.dir),
                });
                if (obj.dead) {
                    // straight through
                    this.vel = v2.mul(this.vel, obj.isTree ? 0.72 : 0.86);
                    this.crash(into * (obj.isTree ? 0.8 : 0.4));
                    return;
                }
            }
            const speed = this.shove(i, hit.dir, hit.pen);
            if (speed > CRASH_SPEED) this.crash((speed - CRASH_SPEED * 0.8) * 1.7);
            if (this.dead) return;
        }
    }

    /** sleds do not take the stairs */
    private hitStairs(structure: Structure) {
        for (const stair of structure.stairs) {
            if (stair.lootOnly) continue;
            const circles = this.circles();
            for (let i = 0; i < circles.length; i++) {
                const hit = coldet.intersectAabbCircle(
                    stair.collision.min,
                    stair.collision.max,
                    circles[i],
                    VEHICLE_RAD,
                );
                if (hit) this.shove(i, hit.dir, hit.pen);
            }
        }
    }

    private hitVehicle(other: Vehicle) {
        if (other.dead || this.airborne > 0 || other.airborne > 0) return;
        const mine = this.circles();
        const theirs = other.circles();
        for (let i = 0; i < mine.length; i++) {
            for (let j = 0; j < theirs.length; j++) {
                const hit = coldet.intersectCircleCircle(theirs[j], VEHICLE_RAD, mine[i], VEHICLE_RAD);
                if (!hit) continue;
                const into = -v2.dot(v2.sub(this.vel, other.vel), hit.dir);
                v2.set(this.pos, v2.add(this.pos, v2.mul(hit.dir, hit.pen / 2 + 0.001)));
                v2.set(other.pos, v2.sub(other.pos, v2.mul(hit.dir, hit.pen / 2 + 0.001)));
                other.setPartDirty();
                this.game.grid.updateObject(other);
                if (into <= 0) return;
                // like two pucks
                const push = v2.mul(hit.dir, into * 0.65);
                this.vel = v2.add(this.vel, push);
                other.vel = v2.sub(other.vel, push);
                if (into > CRASH_SPEED) {
                    const damage = (into - CRASH_SPEED * 0.7) * 2;
                    const byMe = this.driver ?? this.lastDriver ?? undefined;
                    const byThem = other.driver ?? other.lastDriver ?? undefined;
                    other.crash(damage, byMe);
                    this.crash(damage, byThem);
                }
                return;
            }
        }
    }

    private hitPlayer(player: Player) {
        if (player === this.driver || player.vehicle || player.dead || this.airborne > 0) return;
        // hopped off at speed: your own sled rolls past you, it does not run you over
        if (!this.driver && player === this.lastDriver) return;
        if (!util.sameLayer(player.layer, 0) || player.airborne > 0) return;
        const speed = this.speed;
        if (speed < RAM_SPEED) return;
        if ((this.ramUntil.get(player.__id) ?? 0) > this.clock) return;
        const circles = this.circles();
        for (let i = 0; i < circles.length; i++) {
            const reach = VEHICLE_RAD + player.rad;
            if (v2.distance(circles[i], player.pos) > reach) continue;
            const away = v2.normalizeSafe(v2.sub(player.pos, circles[i]), this.dir);
            const into = v2.dot(this.vel, away);
            // brushing past only pushes them aside (player.ts)
            if (into < RAM_SPEED * 0.6) continue;

            this.ramUntil.set(player.__id, this.clock + RAM_COOLDOWN);
            const rider = this.driver ?? this.lastDriver ?? undefined;
            if (rider && rider !== player && rider.teamId === player.teamId) return;

            if (player.bossScale > 0) {
                // the Frost Golem does not move for anybody
                player.damage(this.ramParams(into * this.def.ramDamage * 2, rider, away));
                this.shove(i, v2.neg(away), 0.05);
                this.crash(into * 2.5, player);
                return;
            }
            player.launchVel = v2.add(v2.mul(this.vel, 0.85), v2.mul(away, speed * 0.3));
            player.launchCooldown = Math.max(player.launchCooldown, 0.4);
            player.airborne = 0.35;
            this.vel = v2.mul(this.vel, 0.88);
            this.crash(into * 0.25);
            player.damage(this.ramParams(into * this.def.ramDamage, rider, away));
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
            const hit = coldet.intersectCircleCircle(c, VEHICLE_RAD, pos, rad);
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
        const rider = this.driver;
        // a teammate's bullets do not wreck your ride
        if (rider && by?.__type === ObjectType.Player && by !== rider && by.teamId === rider.teamId) return;
        this.lastHit = params;
        this.lastHitAt = this.clock;
        this.takeDamage(params);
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
        this.dismount(true);
        this.dead = true;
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
