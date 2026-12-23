//
// Where the clearing of the start screen is on the screen, and where something that stands in it
// is in the picture. The camera is the one that took the picture (client/art/prismfall3d/lobby.py).
// Nothing in here needs a browser.
//
import scene from "./lights.json" with { type: "json" };

/** where the character stands on the screen: its feet, and how many pixels one unit is there */
export interface Spot {
    x: number;
    y: number;
    unit: number;
}

/** the picture on the screen, in pixels, and the character in it */
export interface Frame extends Spot {
    left: number;
    top: number;
    width: number;
    height: number;
}

const { stand, size, camera } = scene;
export const ASPECT = size[0] / size[1];
/** the character with the highest hat, in units */
export const TALL = 3.15;
/** the picture is this much bigger than the screen: there is something left when it moves */
const ROOM = 1.03;

/**
 * The picture always fills the screen on the left, on the right and at the top; below it snow goes
 * on. So on a wide screen the character may be bigger than asked for, but never smaller.
 */
export function frameFor(width: number, height: number, spot: Spot): Frame {
    const high = Math.max(
        spot.unit / stand.unit,
        (Math.max(spot.x / stand.x, (width - spot.x) / (1 - stand.x)) / ASPECT) * ROOM,
        (spot.y / stand.y) * ROOM,
        1,
    );
    const wide = high * ASPECT;
    return {
        x: spot.x,
        y: spot.y,
        unit: high * stand.unit,
        left: spot.x - stand.x * wide,
        top: spot.y - stand.y * high,
        width: wide,
        height: high,
    };
}

/** The room that a window leaves: beside it, or above it where the screen is not wide enough. */
export function besideWindow(
    width: number,
    height: number,
    box: { right: number; top: number },
): Spot {
    const beside = width - box.right;
    const above = box.top;
    if (beside > 0.2 * width || beside > above) {
        // (with their arms out people are about as wide as they are high)
        const tall = Math.min(0.62 * height, 1.12 * beside);
        // (on a very wide screen not lost in the middle of nowhere)
        const x = box.right + Math.min(beside / 2, 0.95 * tall);
        return { x, y: height * 0.5 + tall * 0.58, unit: tall / TALL };
    }
    const tall = Math.min(0.84 * above, 0.88 * width);
    return { x: width / 2, y: 0.94 * above, unit: tall / TALL };
}

type Vec = readonly [number, number, number];
const minus = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const eye = camera.eye as unknown as Vec;
const ahead = (() => {
    const way = minus(camera.aim as unknown as Vec, eye);
    const l = Math.hypot(...way);
    return [way[0] / l, way[1] / l, way[2] / l] as const;
})();
/** (it looks straight ahead, only a little down) */
const upward: Vec = [0, -ahead[2], ahead[1]];
/** half of what it sees, a unit away from it (a film 36 mm wide) */
const HALF = 18 / camera.lens;

/** how far away the character stands */
const HERE = dot(minus([0, 0, 0.3], eye), ahead);

export interface Seen {
    /** parts of the picture's width and height, from the top left */
    x: number;
    y: number;
    /** how big it looks, against what stands where the character does */
    size: number;
    /** how much it moves when the eye does: 0 like the character, 1 endlessly far away, below 0 nearer */
    far: number;
}

/** Where in the picture something is: x to the right, y away from you, z up; the character at 0, 0 on the stone. */
export function look(x: number, y: number, z: number, out: Seen): Seen {
    const way: Vec = [x - eye[0], y - eye[1], z - eye[2]];
    const depth = Math.max(0.2, dot(way, ahead));
    out.x = 0.5 + way[0] / depth / (2 * HALF);
    out.y = 0.5 - (dot(way, upward) / depth / (2 * HALF)) * ASPECT;
    out.size = HERE / depth;
    out.far = 1 - out.size;
    return out;
}
