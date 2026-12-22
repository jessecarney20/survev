import { v2, type Vec2 } from "../../utils/v2.ts";

//
// Things you ride. The driving is in server/src/game/objects/vehicle.ts, the
// drawing in client/src/objects/vehicle.ts and the art in
// client/art/prismfall3d/vehicles.py. Everything here is in world units, with the
// nose toward +x, and has to match the art.
//

export interface VehicleDef {
    readonly type: "vehicle";
    name: string;
    /** sprites `${frames}-00.img` to `-15.img`: one for each 22.5 degrees, counter-clockwise from +x */
    frames: string;
    health: number;
    /** units per second on snow (people run at about 12) */
    topSpeed: number;
    accel: number;
    /** how fast the nose comes round, radians per second */
    turnSpeed: number;
    /** damage to whoever it hits, for each unit per second */
    ramDamage: number;
    explosion: string;
    /** the colour of its glow on the snow, and of its mark in the speedometer */
    color: number;
}

/** the solid shape: circles along its length */
export const VEHICLE_CIRCLES = [-2, 0, 2];
export const VEHICLE_RAD = 1.15;
/** half its length and half its width, for bounds */
export const VEHICLE_REACH = 3.2;
/** where the rider sits */
export const VEHICLE_SEAT = v2.create(-0.55, 0);
/** how close you have to be to hop on, past the edges of you and the sled */
export const VEHICLE_REACH_TO_RIDE = 1.1;

/**
 * The circles of a vehicle as it stands now. For bullets the middle one goes away
 * while someone rides it: from the side they hit the rider, from the front and the
 * back the sled itself gives cover.
 */
export function vehicleCircles(pos: Vec2, heading: number, hideMiddle = false): Vec2[] {
    const x = Math.cos(heading);
    const y = Math.sin(heading);
    const out: Vec2[] = [];
    for (const at of VEHICLE_CIRCLES) {
        if (hideMiddle && at === 0) continue;
        out.push(v2.create(pos.x + x * at, pos.y + y * at));
    }
    return out;
}

export const VehicleDefs: Record<string, VehicleDef> = {
    snowmobile: {
        type: "vehicle",
        name: "Snowmobile",
        frames: "prismfall3d-sled-red",
        health: 240,
        topSpeed: 27,
        accel: 26,
        turnSpeed: 3.5,
        ramDamage: 2.7,
        explosion: "explosion_snowmobile",
        color: 0xff5a4a,
    },
    snowmobile_turbo: {
        type: "vehicle",
        name: "Turbo Snowmobile",
        frames: "prismfall3d-sled-turbo",
        health: 280,
        topSpeed: 34,
        accel: 36,
        turnSpeed: 3.8,
        ramDamage: 2.7,
        explosion: "explosion_snowmobile",
        color: 0xb07bff,
    },
};
