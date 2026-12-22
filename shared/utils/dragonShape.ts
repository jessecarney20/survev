import { math } from "./math.ts";
import { v2, type Vec2 } from "./v2.ts";

//
// The Ice Dragon's shape, shared by the server (what bullets hit, where it breathes)
// and the client (what is drawn). The art (client/art/prismfall3d/dragon.py) has the
// neck at x = 12, the shoulders at 4.2 and the tip of the tail at -20; here everything
// is measured backwards from the neck.
//

export const DragonShape = {
    /** units in the game for one of the art, on the ground */
    size: 0.78,
    /** how much bigger it is drawn high up (height 1) */
    grow: 0.28,
    /** neck to the tip of the tail, in the art's units */
    length: 32,
    /** the shoulders, that far behind the neck */
    shoulder: 7.8,
    /** the wings sit this far off the middle */
    wingGap: 1.1,
    /** the head's middle, that far ahead of the neck, and how much bigger it is than in the art */
    head: 0.9,
    headSize: 1.2,
    /** its mouth, that far ahead of the neck */
    mouth: 6.2,
    /** the points sent for its back, from the neck to the tail */
    points: 7,
};

/** how thick it is along its back: [behind the neck, radius], in the art's units */
const BODY: Array<[number, number]> = [
    [-4.2, 1.9],
    [-1.4, 1.7],
    [1.6, 1.7],
    [5, 2.5],
    [8.6, 3],
    [12.2, 2.8],
    [15.8, 2.4],
    [19.2, 1.9],
    [22.4, 1.5],
    [25.4, 1.1],
];

/** how big it is at a height from 0 (on the ground) to 1 */
export function dragonScale(height: number) {
    return DragonShape.size * (1 + DragonShape.grow * Math.max(0, height));
}

/**
 * A point of its back and the way it runs there (towards the head), `behind` the neck
 * in the art's units: a smooth curve through the points of the spine.
 */
export function dragonAt(spine: Vec2[], behind: number, scale: number): { pos: Vec2; dir: Vec2 } {
    const last = spine.length - 1;
    const t = (behind / DragonShape.length) * last;
    if (t <= 0 || last < 2) {
        const dir = dragonHeading(spine);
        return { pos: v2.add(spine[0], v2.mul(dir, -behind * scale)), dir };
    }
    const i = Math.min(last - 1, Math.floor(t));
    const f = Math.min(1, t - i);
    const p1 = spine[i];
    const p2 = spine[i + 1];
    // (past both ends the curve carries on the way it was going)
    const p0 = i > 0 ? spine[i - 1] : v2.sub(v2.mul(p1, 2), p2);
    const p3 = i + 2 <= last ? spine[i + 2] : v2.sub(v2.mul(p2, 2), p1);
    const axis = (a: number, b: number, c: number, d: number) => ({
        at: 0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f * f * f),
        slope: 0.5 * (c - a + 2 * (2 * a - 5 * b + 4 * c - d) * f + 3 * (3 * b - a - 3 * c + d) * f * f),
    });
    const x = axis(p0.x, p1.x, p2.x, p3.x);
    const y = axis(p0.y, p1.y, p2.y, p3.y);
    return {
        pos: v2.create(x.at, y.at),
        dir: v2.normalizeSafe(v2.create(-x.slope, -y.slope), v2.create(1, 0)),
    };
}

/** the way it flies: along the first bit of its neck, straightened for the bend behind it */
export function dragonHeading(spine: Vec2[]): Vec2 {
    const a = v2.sub(spine[0], spine[1]);
    if (spine.length < 3) return v2.normalizeSafe(a, v2.create(1, 0));
    const b = v2.sub(spine[1], spine[2]);
    return v2.normalizeSafe(v2.sub(v2.mul(a, 1.5), v2.mul(b, 0.5)), v2.normalizeSafe(a, v2.create(1, 0)));
}

/** its body as circles, from the head back: what a bullet hits */
export function dragonCircles(spine: Vec2[], height: number): Array<{ pos: Vec2; rad: number }> {
    const scale = dragonScale(height);
    return BODY.map(([behind, rad]) => ({ pos: dragonAt(spine, behind, scale).pos, rad: rad * scale }));
}

/** where the frost comes out of it */
export function dragonMouth(spine: Vec2[], height: number): { pos: Vec2; dir: Vec2 } {
    return dragonAt(spine, -DragonShape.mouth, dragonScale(height));
}

/** the back of something that flew along `trail` (oldest first, newest last) */
export function dragonSpine(trail: Vec2[], height: number, out: Vec2[] = []): Vec2[] {
    const step = (DragonShape.length * dragonScale(height)) / (DragonShape.points - 1);
    out.length = 0;
    let i = trail.length - 1;
    let at = trail[i];
    out.push(v2.copy(at));
    let need = step;
    while (out.length < DragonShape.points) {
        if (i <= 0) {
            // it has not flown that far yet: straight on back
            const before = out.length > 1 ? out[out.length - 2] : trail[Math.min(1, trail.length - 1)];
            const back = v2.normalizeSafe(v2.sub(out[out.length - 1], before), v2.create(-1, 0));
            out.push(v2.add(at, v2.mul(back, need)));
            at = out[out.length - 1];
            need = step;
            continue;
        }
        const next = trail[i - 1];
        const d = v2.distance(at, next);
        if (d >= need && d > 1e-6) {
            at = v2.lerp(math.clamp(need / d, 0, 1), at, next);
            out.push(v2.copy(at));
            need = step;
        } else {
            need -= d;
            at = next;
            i--;
        }
    }
    return out;
}

/** the frost it breathes: this long and this wide, and what it leaves on the ground */
export const DragonBreath = {
    /** how far it reaches ahead of the mouth, in units */
    reach: 13,
    /** half as wide as it is at the mouth and at its far end */
    near: 2.6,
    far: 5.2,
    /** the marked strip on the ground: half its length and half its width */
    halfLength: 27,
    halfWidth: 5.6,
};

/** is someone at `pos` in the frost? (`mouth` and `dir`: where it comes from) */
export function inDragonBreath(pos: Vec2, rad: number, mouth: Vec2, dir: Vec2, reach: number) {
    const off = v2.sub(pos, mouth);
    const along = v2.dot(off, dir);
    if (along < -rad || along > reach + rad) return false;
    const across = Math.abs(off.x * dir.y - off.y * dir.x);
    return across < math.lerp(math.clamp(along / DragonBreath.reach, 0, 1), DragonBreath.near, DragonBreath.far) + rad;
}

/** is `pos` on the marked strip, or less than `margin` away from it? */
export function onDragonStrip(pos: Vec2, from: Vec2, to: Vec2, margin = 0) {
    const dir = v2.normalizeSafe(v2.sub(to, from), v2.create(1, 0));
    const off = v2.sub(pos, from);
    const along = v2.dot(off, dir);
    const across = Math.abs(off.x * dir.y - off.y * dir.x);
    return along > -margin && along < v2.distance(from, to) + margin && across < DragonBreath.halfWidth + margin;
}
