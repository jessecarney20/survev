import { math } from "./math.ts";
import { v2, type Vec2 } from "./v2.ts";

//
// The Ice Wall: a core one throws, and where it lands blocks of ice shoot out of the
// ground, side by side across the way it was thrown. Used by the server that raises the
// wall and by the client that shows where it would stand.
//

export const IceWallConfig = {
    /** blocks next to each other, and how far apart their middles are */
    blocks: 5,
    spacing: 1.95,
    /** the ends curve back toward the one who threw it */
    bend: 0.36,
    rad: 1.15,
    /** it never comes up closer than this in front of whoever threw it */
    minDist: 2.9,
    /** seconds: a block's way up, the next one out starting this much later */
    grow: 0.2,
    stagger: 0.05,
    /** how long it stands, and how much of that it is melting */
    life: 20,
    melt: 4,
    /** what is left of its size at the end */
    meltTo: 0.55,
} as const;

/** how the core flies, see throwableDefs.ts and Projectile (server) */
export const IceWallThrow = {
    speed: 21,
    velZ: 2.4,
    /** the hand lets go of it this high up, this far to the front and to the side */
    fromHeight: 0.5,
    hand: v2.create(0.5, -1),
    aimDistance: 8,
    gravity: 10.5,
} as const;

/** seconds from the hand to the ground */
const FLIGHT = (IceWallThrow.velZ
    + Math.sqrt(IceWallThrow.velZ ** 2 + 2 * IceWallThrow.gravity * IceWallThrow.fromHeight))
    / IceWallThrow.gravity;

/** where a core thrown from `pos` toward `dir` starts and lands when nothing is in its way */
export function iceWallThrow(pos: Vec2, dir: Vec2, toMouseLen: number, maxMouseLen: number, speedMult = 1) {
    const from = v2.add(pos, v2.rotate(IceWallThrow.hand, Math.atan2(dir.y, dir.x)));
    const way = v2.normalizeSafe(v2.sub(v2.add(pos, v2.mul(dir, IceWallThrow.aimDistance)), from), dir);
    const reach = (math.clamp(toMouseLen, 0, maxMouseLen) / maxMouseLen) * IceWallThrow.speed * speedMult * FLIGHT;
    return { from, way, to: v2.add(from, v2.mul(way, reach)) };
}

/** the middle of the wall for a core that came down at `at`: not on the thrower's own feet */
export function iceWallCentre(at: Vec2, dir: Vec2, thrower?: Vec2): Vec2 {
    if (!thrower) return at;
    const away = v2.sub(at, thrower);
    const ahead = v2.dot(away, dir);
    // (someone who ran far past it, or off to the side, is not in the way)
    if (ahead > IceWallConfig.minDist || ahead < -3 || Math.abs(v2.dot(away, v2.perp(dir))) > 5) return at;
    return v2.add(at, v2.mul(dir, IceWallConfig.minDist - ahead));
}

export interface IceWallSpot {
    pos: Vec2;
    /** 1 to 3: which of the three blocks */
    shape: number;
    /** seconds after the first one */
    delay: number;
}

/** the places of all the blocks, the middle one first */
export function iceWallSpots(centre: Vec2, dir: Vec2): IceWallSpot[] {
    const side = v2.perp(dir);
    const { blocks, spacing, bend, stagger } = IceWallConfig;
    const half = (blocks - 1) / 2;
    const spots: IceWallSpot[] = [];
    for (let i = -half; i <= half; i++) {
        const out = Math.abs(i);
        spots.push({
            pos: v2.add(centre, v2.add(v2.mul(side, i * spacing), v2.mul(dir, -bend * out * out * 0.5))),
            shape: ((i + half) % 3) + 1,
            delay: out * stagger,
        });
    }
    return spots.sort((a, b) => a.delay - b.delay);
}
