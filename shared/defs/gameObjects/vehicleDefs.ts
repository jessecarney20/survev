import { v2, type Vec2 } from "../../utils/v2.ts";

//
// Things you ride. The driving is in server/src/game/objects/vehicle.ts, the
// drawing in client/src/objects/vehicle.ts (snowcat.ts for the Snowcat) and the art
// in client/art/prismfall3d/vehicles.py and snowcat.py. Everything here is in world
// units, with the nose toward +x, and has to match the art.
//

/** a round piece of a vehicle */
export interface VehicleCircle {
    pos: Vec2;
    rad: number;
}

export interface VehicleTurret {
    /** where it turns, along the middle of the machine */
    x: number;
    /** the hatch the driver stands in is this far behind that, the muzzle this far in front */
    hatch: number;
    muzzle: number;
    /** how fast it comes round, radians per second */
    turnSpeed: number;
    /** what it throws (throwableDefs.ts), and how high the muzzle is */
    ball: string;
    height: number;
    /** how far from the turret a ball can land */
    range: { min: number; max: number };
    /** seconds between two */
    reload: number;
}

export interface VehicleDef {
    readonly type: "vehicle";
    name: string;
    /** sprites `${frames}-00.img` to `-15.img`: one for each 22.5 degrees, counter-clockwise from +x */
    frames: string;

    /** the solid shape */
    circles: VehicleCircle[];
    /** half its length, for bounds */
    reach: number;
    /** where the driver sits (with a turret: in its hatch instead) */
    seat: Vec2;
    /** the circle that lets bullets through to whoever sits there in the open */
    open: number;
    /** places on the back where teammates can ride along, and shoot */
    deck: Vec2[];
    turret?: VehicleTurret;

    health: number;
    /** the share of a bullet or a blow that gets through to it */
    armor: number;
    /** units per second on snow (people run at about 12) */
    topSpeed: number;
    accel: number;
    /** how fast the nose comes round, radians per second */
    turnSpeed: number;
    /** on belts: turns where it stands, grips on ice, wades, and is too heavy to throw */
    tracked: boolean;
    /** in a crash with another vehicle the heavier one keeps going */
    mass: number;
    /** it breaks what it hits from this speed on, with this much damage for each unit per second */
    smash: { speed: number; damage: number };
    /** the same for people */
    ram: { speed: number; damage: number };
    /** how much further the driver sees */
    view: number;
    explosion: string;
    /** the colour of its glow on the snow, and of its mark in the speedometer */
    color: number;
    /** where it is shows on everyone's map */
    mapIndicator?: {
        sprite: string;
        tint: number;
        pulse: boolean;
        pulseTint: number;
    };
}

/** how close you have to be to hop on, past the edges of you and the vehicle */
export const VEHICLE_REACH_TO_RIDE = 1.1;

/** the circles of a vehicle as it stands now, without the one numbered `open` */
export function vehicleCircles(def: VehicleDef, pos: Vec2, heading: number, open = -1): VehicleCircle[] {
    const x = Math.cos(heading);
    const y = Math.sin(heading);
    const out: VehicleCircle[] = [];
    for (let i = 0; i < def.circles.length; i++) {
        if (i === open) continue;
        const c = def.circles[i];
        out.push({ pos: v2.create(pos.x + x * c.pos.x - y * c.pos.y, pos.y + y * c.pos.x + x * c.pos.y), rad: c.rad });
    }
    return out;
}

/** from a point to the vehicle's side (0 inside it) */
export function vehicleDistance(def: VehicleDef, pos: Vec2, heading: number, to: Vec2) {
    let best = Infinity;
    for (const c of vehicleCircles(def, pos, heading)) best = Math.min(best, v2.distance(c.pos, to) - c.rad);
    return Math.max(0, best);
}

/** where the turret turns */
export function turretPos(def: VehicleDef, pos: Vec2, heading: number): Vec2 {
    const x = def.turret?.x ?? 0;
    return v2.create(pos.x + Math.cos(heading) * x, pos.y + Math.sin(heading) * x);
}

/** what pulls a ball down (server/src/game/objects/projectile.ts), halved */
const HALF_GRAVITY = 5.25;

/** seconds a ball of the Snowcat's cannon is in the air */
export function ballFlight(dist: number) {
    return 0.35 + dist / 42;
}

/** how fast it goes up, to come down `dist` further on */
export function ballRise(gun: VehicleTurret, dist: number) {
    const time = ballFlight(dist);
    return HALF_GRAVITY * time - gun.height / time;
}

/** and how high it is after this share of its way */
export function ballHeight(gun: VehicleTurret, dist: number, share: number) {
    const time = ballFlight(dist) * share;
    return gun.height + ballRise(gun, dist) * time - HALF_GRAVITY * time * time;
}

const circle = (x: number, y: number, rad: number): VehicleCircle => ({ pos: v2.create(x, y), rad });

const sled = {
    type: "vehicle" as const,
    circles: [circle(-2, 0, 1.15), circle(0, 0, 1.15), circle(2, 0, 1.15)],
    reach: 3.2,
    seat: v2.create(-0.55, 0),
    // from the side bullets hit the rider, from the front and the back the sled itself gives cover
    open: 1,
    deck: [],
    armor: 1,
    tracked: false,
    mass: 1,
    smash: { speed: 8, damage: 7 },
    ram: { speed: 9, damage: 2.7 },
    view: 0,
    explosion: "explosion_snowmobile",
};

export const VehicleDefs: Record<string, VehicleDef> = {
    snowmobile: {
        ...sled,
        name: "Snowmobile",
        frames: "prismfall3d-sled-red",
        health: 240,
        topSpeed: 27,
        accel: 26,
        turnSpeed: 3.5,
        color: 0xff5a4a,
    },
    snowmobile_turbo: {
        ...sled,
        name: "Turbo Snowmobile",
        frames: "prismfall3d-sled-turbo",
        health: 280,
        topSpeed: 34,
        accel: 36,
        turnSpeed: 3.8,
        color: 0xb07bff,
    },
    // The Snowcat: slow, heavy and armoured. Whoever drives it aims the cannon on its roof,
    // teammates shoot from the deck on its back, and very little stands in its way.
    snowcat: {
        type: "vehicle",
        name: "Snowcat",
        frames: "prismfall3d-cat-body",
        circles: [
            circle(-2.05, 0, 2.7),
            circle(0.1, 0, 2.7),
            circle(2.2, 0, 2.6),
            // the ends of the plough
            circle(4.35, 2.3, 0.9),
            circle(4.35, -2.3, 0.9),
        ],
        reach: 6,
        seat: v2.create(0, 0),
        open: 0,
        deck: [v2.create(-1.95, 1.05), v2.create(-1.95, -1.05), v2.create(-3.45, 0)],
        turret: {
            x: 0.8,
            hatch: 1,
            muzzle: 3.7,
            turnSpeed: 3.4,
            ball: "snowcat_ball",
            height: 1.4,
            range: { min: 7, max: 44 },
            reload: 1.7,
        },
        health: 900,
        armor: 0.6,
        topSpeed: 14,
        accel: 17,
        turnSpeed: 1.75,
        tracked: true,
        mass: 6,
        smash: { speed: 3.5, damage: 30 },
        ram: { speed: 6, damage: 2.8 },
        view: 14,
        explosion: "explosion_snowcat",
        color: 0xffa31a,
        mapIndicator: {
            sprite: "prismfall3d-cat-icon.img",
            tint: 0xffffff,
            pulse: false,
            pulseTint: 0xffa31a,
        },
    },
};
