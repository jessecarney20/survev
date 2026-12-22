import { math } from "./math.ts";
import { v2, type Vec2 } from "./v2.ts";

//
// The flight in (server/src/game/sleighDrop.ts, client/src/sleighFlight.ts). On the snow
// maps everyone arrives together on one enormous sleigh. It crosses the island once: jump
// when you like, steer while you fall, and come down under a parachute.
//

export enum DropState {
    None,
    /** in a seat on the sleigh */
    Aboard,
    Falling,
    Chute,
}

export const DropConfig = {
    /** the sleigh, in units per second */
    speed: 36,
    /** seconds from the jump to the parachute, and from there to the ground */
    fallTime: 3.1,
    chuteTime: 3.5,
    /** how high the parachute opens (the sleigh flies at 1, the ground is 0) */
    chuteHeight: 0.4,
    /** how fast you can steer sideways, falling and under the parachute */
    fallSpeed: 28,
    chuteSpeed: 15,
    /** how much you see from up there (like the zoom of a scope) */
    zoom: 74,
    /** the sleigh and the people on it look this much bigger: they are closer to the eye */
    size: 1.25,
    /** the longest any of the states lasts, for the network */
    maxTime: 6,
};

/** how high somebody is, `time` seconds into falling or into hanging under the parachute */
export function dropHeight(state: DropState, time: number): number {
    const { fallTime, chuteTime, chuteHeight } = DropConfig;
    switch (state) {
        case DropState.Aboard:
            return 1;
        case DropState.Falling:
            return math.lerp(math.clamp(time / fallTime, 0, 1) ** 1.25, 1, chuteHeight);
        case DropState.Chute:
            return chuteHeight * (1 - math.clamp(time / chuteTime, 0, 1));
        default:
            return 0;
    }
}

/** the seats, from the front, inner ones first, in the sleigh's own units with its nose
    toward +x. The benches in client/art/prismfall3d/drop.py stand where these are */
export const SEATS: Vec2[] = [];
for (let row = 0; row < 13; row++) {
    const x = 12.6 - row * 2.2;
    for (const y of row === 0 ? [1.75, 3.6] : [1.85, 4.05]) {
        SEATS.push(v2.create(x, y), v2.create(x, -y));
    }
}

export function seatPos(seat: number, pos: Vec2, dir: Vec2): Vec2 {
    const at = v2.mul(SEATS[seat % SEATS.length], DropConfig.size);
    return v2.create(pos.x + at.x * dir.x - at.y * dir.y, pos.y + at.x * dir.y + at.y * dir.x);
}
