//
// Where every bone of a figure is. Measures and places are in game units, seen from the figure:
// x is ahead, y is to its left, z is up. The hands go where the game wants them (so everything
// it knows about holding, swinging and throwing still works), and the arms and legs follow.
// Nothing in here needs a browser.
//
import { TILT } from "./shaders.ts";

export const BONES = [
    "root",
    "hips",
    "torso",
    "head",
    "eyes",
    "armL",
    "armR",
    "foreL",
    "foreR",
    "wristL",
    "wristR",
    "handL",
    "handR",
    "thighL",
    "thighR",
    "shinL",
    "shinR",
    "footL",
    "footR",
    "tail1",
    "tail2",
    "tail3",
    "bob",
    "brows",
    "mouth",
    "smile",
    "glint",
] as const;
export const BONE_COUNT = BONES.length;
/** rows of a 3×4 matrix, one after the other */
export const BONE_FLOATS = 12;

const [HIPS, TORSO, HEAD, EYES, ARM, FORE, WRIST, HAND, THIGH, SHIN, FOOT, TAIL, BOB, BROWS, MOUTH, SMILE, GLINT] = [
    1,
    2,
    3,
    4,
    5,
    7,
    9,
    11,
    13,
    15,
    17,
    19,
    22,
    23,
    24,
    25,
    26,
];

// the measures of people.py
export const HIP_Z = 0.95;
const HIP_Y = 0.27;
const SHOULDER = [0, 0.7, 1.72] as const;
const NECK_Z = 1.98;
const UPPER_ARM = 0.84;
const FOREARM = 0.86;
const THIGH_LENGTH = 0.42;
const SHIN_LENGTH = 0.4;
const ANKLE_Z = 0.15;
/** where the middle of the skull is in the head: ahead, up */
const HEAD_MIDDLE = [0.03, 0.45] as const;
/** how high the weapon is held: things at this height are where the game's flat plan has them */
export const HAND_Z = 1.45;

export enum Mode {
    /** on their feet */
    Stand,
    /** on a sled: knees bent, feet on the runners */
    Ride,
    /** in a hatch: nothing to see below the waist */
    Hatch,
    /** crawling, or falling through the sky: flat on the stomach */
    Prone,
    /** under a parachute: hands on the lines, legs dangling */
    Hang,
}

/**
 * Somebody who poses for you on the start screen (people/hero.ts). Hands and feet are where this
 * says, in all three directions, instead of where the game's flat plan has them.
 * Places are ahead, left, up; angles are in radians, and to the left.
 */
export interface HeroPose {
    /** the hips: to the left, down, turned */
    shift: number;
    sink: number;
    hips: number;
    /** the upper body: turned, leaning forward, leaning to the left */
    twist: number;
    lean: number;
    roll: number;
    /** the head: turned, chin up, leaning to the left */
    turn: number;
    nod: number;
    tilt: number;
    handL: [number, number, number];
    handR: [number, number, number];
    /** which way what they hold points, and where the back of the hand is */
    aimL: [number, number, number];
    aimR: [number, number, number];
    topL: [number, number, number];
    topR: [number, number, number];
    footL: [number, number, number];
    footR: [number, number, number];
    /** off the ground */
    hop: number;
    /** the face: brows up (1) or down (-1), a laughing mouth (0 to 1), eyes shut (0 to 1) */
    brows: number;
    smile: number;
    shut: number;
}

const ANGLES = [
    "shift",
    "sink",
    "hips",
    "twist",
    "lean",
    "roll",
    "turn",
    "nod",
    "tilt",
    "hop",
    "brows",
    "smile",
    "shut",
] as const;
const PLACES = ["handL", "handR", "aimL", "aimR", "topL", "topR", "footL", "footR"] as const;

/** from one pose (0) to another (1) */
export function mixPose(out: HeroPose, from: HeroPose, to: HeroPose, k: number) {
    for (const key of ANGLES) out[key] = from[key] + (to[key] - from[key]) * k;
    for (const key of PLACES) {
        const o = out[key], a = from[key], b = to[key];
        for (let i = 0; i < 3; i++) o[i] = a[i] + (b[i] - a[i]) * k;
    }
}

/** hanging arms: which way the fists point, and where the backs of the hands are */
const DOWN: readonly [number, number, number] = [0.6, 0, -0.8];

/** on both feet, arms hanging */
export function restingPose(): HeroPose {
    return {
        shift: 0,
        sink: 0,
        hips: 0,
        twist: 0,
        lean: 0,
        roll: 0,
        turn: 0,
        nod: 0.05,
        tilt: 0,
        handL: [0.12, 1, 0.64],
        handR: [0.12, -1, 0.64],
        aimL: [...DOWN],
        aimR: [...DOWN],
        topL: [0, 1, 0.1],
        topR: [0, -1, 0.1],
        footL: [0.02, 0.33, 0],
        footR: [0.02, -0.33, 0],
        hop: 0,
        brows: 0,
        smile: 0,
        shut: 0,
    };
}

export interface Stance {
    mode: Mode;
    /** where they look, in radians, counter-clockwise from the right */
    heading: number;
    /** where the hands are: ahead, left, up */
    handL: [number, number, number];
    handR: [number, number, number];
    /** which way what they hold points, against the heading */
    turnL: number;
    turnR: number;
    /** where the feet are when they do not walk (Prone) */
    footL: [number, number];
    footR: [number, number];
    /** the walk: where in the step, how hard (0 to 1), and which way against the heading */
    phase: number;
    stride: number;
    way: number;
    /** how far the hips are behind when they turn on the spot */
    hips: number;
    /** 0 upright, 1 on one knee */
    crouch: number;
    /** time, for breathing and for what flutters */
    time: number;
    /** 0 open, 1 shut */
    blink: number;
    /** brows up (1) or down (-1), and a laughing mouth instead of a closed one (0 to 1) */
    brows: number;
    smile: number;
    /** how far the chin is up, in degrees */
    look: number;
    /** for portraits: the whole figure tipped back on the screen, so that one sees more of its front
     * (radians), around a line from left to right through where their hands are */
    tip: number;
    /** they pose, and nothing below but heading, tip, time, blink and drag counts */
    hero?: HeroPose;
    /** what hangs from them trails behind: ahead and left, up to about 1 */
    drag: [number, number, number, number, number, number];
    /** places where the cape bends and where the bobble hangs */
    tail?: Array<[number, number, number]>;
    bob?: [number, number, number];
    /** how high the eyes and the mouth are in the head */
    eyes?: number;
    mouth?: number;
}

export function newStance(): Stance {
    return {
        mode: Mode.Stand,
        heading: 0,
        handL: [0.875, 0.766, HAND_Z],
        handR: [0.875, -0.766, HAND_Z],
        turnL: 0,
        turnR: 0,
        footL: [-0.98, 0.56],
        footR: [-0.98, -0.56],
        phase: 0,
        stride: 0,
        way: 0,
        hips: 0,
        crouch: 0,
        time: 0,
        blink: 0,
        brows: 0,
        smile: 0,
        look: 10,
        tip: 0,
        drag: [0, 0, 0, 0, 0, 0],
    };
}

// ---------------------------------------------------------------- small matrices, made once

type Mat = Float64Array;
const mat = (): Mat => Float64Array.from([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0]);

function mul(out: Mat, a: Mat, b: Mat) {
    for (let r = 0; r < 3; r++) {
        const a0 = a[r * 4], a1 = a[r * 4 + 1], a2 = a[r * 4 + 2], a3 = a[r * 4 + 3];
        for (let c = 0; c < 4; c++) {
            tmp[r * 4 + c] = a0 * b[c] + a1 * b[4 + c] + a2 * b[8 + c] + (c === 3 ? a3 : 0);
        }
    }
    out.set(tmp);
}
const tmp = mat();
const turnZ = mat();
const turnY = mat();
const turnX = mat();

function identity(m: Mat) {
    m.fill(0);
    m[0] = m[5] = m[10] = 1;
}

/** turned by `yaw` round z, then `pitch` round y (forward), then `roll` round x, about a point */
function turned(m: Mat, x: number, y: number, z: number, yaw: number, pitch: number, roll = 0) {
    identity(turnZ);
    turnZ[0] = turnZ[5] = Math.cos(yaw);
    turnZ[4] = Math.sin(yaw);
    turnZ[1] = -turnZ[4];
    identity(turnY);
    turnY[0] = turnY[10] = Math.cos(pitch);
    turnY[2] = Math.sin(pitch);
    turnY[8] = -turnY[2];
    identity(turnX);
    turnX[5] = turnX[10] = Math.cos(roll);
    turnX[9] = Math.sin(roll);
    turnX[6] = -turnX[9];
    mul(m, turnZ, turnY);
    mul(m, m, turnX);
    m[3] = x - (m[0] * x + m[1] * y + m[2] * z);
    m[7] = y - (m[4] * x + m[5] * y + m[6] * z);
    m[11] = z - (m[8] * x + m[9] * y + m[10] * z);
}

/** the same, but flat: only `k` as high as it is, around the height `z`. Gone altogether at 0. */
function flattened(m: Mat, from: Mat, z: number, k: number) {
    m.set(from);
    for (let r = 0; r < 12; r += 4) {
        m[r + 3] += m[r + 2] * z * (1 - k);
        m[r + 2] *= k;
        if (k < 0.01) m[r] = m[r + 1] = m[r + 2] = 0;
    }
}

type Vec = [number, number, number];
function apply(m: Mat, x: number, y: number, z: number, out: Vec): Vec {
    out[0] = m[0] * x + m[1] * y + m[2] * z + m[3];
    out[1] = m[4] * x + m[5] * y + m[6] * z + m[7];
    out[2] = m[8] * x + m[9] * y + m[10] * z + m[11];
    return out;
}

/** a bone that starts at a place, points along x, with its top towards `up` */
function bone(m: Mat, o: Vec, dx: number, dy: number, dz: number, ux: number, uy: number, uz: number, stretch = 1) {
    let l = Math.hypot(dx, dy, dz) || 1;
    dx /= l;
    dy /= l;
    dz /= l;
    const d = ux * dx + uy * dy + uz * dz;
    ux -= dx * d;
    uy -= dy * d;
    uz -= dz * d;
    l = Math.hypot(ux, uy, uz);
    if (l < 1e-5) {
        // straight up: any side will do
        ux = -dz;
        uy = 0;
        uz = dx;
        l = Math.hypot(ux, uy, uz) || 1;
    }
    ux /= l;
    uy /= l;
    uz /= l;
    const sx = uy * dz - uz * dy, sy = uz * dx - ux * dz, sz = ux * dy - uy * dx;
    m[0] = dx * stretch;
    m[4] = dy * stretch;
    m[8] = dz * stretch;
    m[1] = sx;
    m[5] = sy;
    m[9] = sz;
    m[2] = ux;
    m[6] = uy;
    m[10] = uz;
    m[3] = o[0];
    m[7] = o[1];
    m[11] = o[2];
}

/**
 * The elbow or knee of a limb that starts at `a` and ends at `t`, bending towards `pole`.
 * When it does not reach, both parts get a little longer; returns by how much.
 */
export function joint(
    a: Readonly<Vec>,
    t: Readonly<Vec>,
    upper: number,
    lower: number,
    px: number,
    py: number,
    pz: number,
    out: Vec,
): number {
    let ux = t[0] - a[0], uy = t[1] - a[1], uz = t[2] - a[2];
    const dist = Math.max(1e-4, Math.hypot(ux, uy, uz));
    ux /= dist;
    uy /= dist;
    uz /= dist;
    const k = Math.max(1, dist / ((upper + lower) * 0.998));
    const l1 = upper * k;
    const l2 = lower * k;
    const along = Math.max(-l1, Math.min(l1, (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)));
    const h = Math.sqrt(Math.max(0, l1 * l1 - along * along));
    const d = px * ux + py * uy + pz * uz;
    px -= ux * d;
    py -= uy * d;
    pz -= uz * d;
    const l = Math.hypot(px, py, pz) || 1;
    out[0] = a[0] + ux * along + (px / l) * h;
    out[1] = a[1] + uy * along + (py / l) * h;
    out[2] = a[2] + uz * along + (pz / l) * h;
    return k;
}

// ---------------------------------------------------------------- the whole body

const M: Mat[] = BONES.map(mat);
const all = mat();
const local = mat();
const chain = mat();
const a: Vec = [0, 0, 0];
const b: Vec = [0, 0, 0];
const c: Vec = [0, 0, 0];
const e: Vec = [0, 0, 0];

/** how far heads lean back on the screen */
const CHEAT = 0.3;

/** how far in front of them people hold their hands */
const HANDS_AHEAD = 0.875;

/**
 * How a figure that is tipped back looks on the screen.
 * `line`: where the line is that it is tipped around.
 * `flat`, `high`: how far something moves up on the screen for a unit on the ground, and in the air.
 * `lift`: how much higher hands have to be for every unit they are behind that line, so that they
 * stay on what they hold.
 * `up`: how much higher the feet are than when it looks towards whoever sees the picture.
 */
export function tipped(tip: number, heading: number) {
    const line = HANDS_AHEAD * Math.sin(heading);
    const flat = Math.cos(tip) - TILT * Math.sin(tip);
    const high = Math.sin(tip) + TILT * Math.cos(tip);
    return { line, flat, high, lift: (1 - flat) / high, up: (1 - flat) * (line + HANDS_AHEAD) };
}

const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
const DEG = Math.PI / 180;

/** Fills `out` with the matrices of all bones (rows of 3×4), turned to where the figure looks. */
export function poseFigure(s: Stance, out: Float32Array, offset = 0) {
    const prone = s.mode === Mode.Prone;
    const { hero } = s;
    // (who poses is tipped back round their own middle)
    const portrait = tipped(s.tip, hero ? 0 : s.heading);
    const { line } = portrait;
    const walking = s.mode === Mode.Stand ? s.stride : 0;
    const swing = Math.sin(s.phase);
    const breath = Math.sin(s.time * 2.1);

    // the shoulder of the arm that reaches further comes forward
    const reach = (s.handL[0] - s.handR[0]) * 0.55 - (s.handL[1] + s.handR[1]) * 0.25;
    let twist = -Math.atan(clamp(reach, -0.6, 0.6));
    twist += swing * 0.07 * walking;

    // hips: how high, how far they lag behind, and the lean into the step
    const ahead = Math.cos(s.way);
    const aside = Math.sin(s.way);
    let hipX = 0;
    let hipZ = HIP_Z - 0.055 * walking * swing * swing - 0.36 * s.crouch;
    let hipYaw = s.hips + twist * 0.35;
    let lean = 0.11 * ahead * walking + 0.32 * s.crouch;
    let roll = -0.08 * aside * walking;
    if (s.mode === Mode.Ride) {
        hipX = -0.12;
        hipZ = 0.86;
        lean = 0.16;
    } else if (prone) {
        hipX = -0.5;
        hipZ = 0.32;
        lean = 78 * DEG;
        hipYaw = 0;
        twist *= 0.3;
        roll = swing * 0.05;
    } else if (s.mode === Mode.Hang) {
        lean = 0.05 + 0.05 * Math.sin(s.time * 1.7);
        roll = 0.06 * Math.sin(s.time * 1.3 + 1);
    } else if (hero) {
        hipZ = HIP_Z - hero.sink;
        hipYaw = hero.hips;
        ({ twist, lean, roll } = hero);
    }

    identity(M[0]);
    turned(M[HIPS], 0, 0, HIP_Z, hipYaw, prone ? lean : lean * 0.4, 0);
    M[HIPS][3] += hipX;
    M[HIPS][11] += hipZ - HIP_Z;
    // (leaning to the left is a turn round what is ahead, the other way)
    turned(M[TORSO], 0, 0, HIP_Z, twist, lean, hero ? -roll : roll);
    if (hero) {
        M[HIPS][7] += hero.shift;
        M[TORSO][7] += hero.shift;
    }
    M[TORSO][3] += hipX;
    M[TORSO][11] += hipZ - HIP_Z + breath * 0.006;

    // the head keeps looking where the figure looks, whatever the body does. It leans away from
    // whoever looks at the picture, or from so high up one would never see a face
    apply(M[TORSO], 0.03, 0, NECK_Z, a);
    const chin = s.look * DEG;
    if (hero) turned(M[HEAD], 0, 0, 0, hero.turn, -hero.nod, -hero.tilt);
    else turned(M[HEAD], 0, 0, 0, twist * 0.15, prone ? 38 * DEG - chin : lean * 0.25 - chin, roll * 0.3);
    turned(local, 0, 0, 0, s.heading, 0, 0);
    mul(M[HEAD], local, M[HEAD]);
    turned(local, 0, 0, 0, 0, 0, -(prone ? 0.5 : 1) * CHEAT * Math.max(0, 1 - s.tip * 1.6));
    mul(M[HEAD], local, M[HEAD]);
    turned(local, 0, 0, 0, -s.heading, 0, 0);
    mul(M[HEAD], local, M[HEAD]);
    M[HEAD][3] += a[0];
    M[HEAD][7] += a[1];
    M[HEAD][11] += a[2] + breath * 0.004;
    // the eyelids: the eyes get flat
    const shut = Math.max(s.blink, hero?.shut ?? 0);
    flattened(M[EYES], M[HEAD], s.eyes ?? 0, s.eyes === undefined ? 1 : 1 - 0.88 * shut);
    M[GLINT].set(M[HEAD]);
    if (shut > 0.45) flattened(M[GLINT], M[HEAD], 0, 0);
    // the brows slide over the forehead, and a closed mouth makes room for a laughing one
    const { brows, smile } = hero ?? s;
    turned(local, HEAD_MIDDLE[0], 0, HEAD_MIDDLE[1], 0, -0.14 * brows);
    mul(M[BROWS], M[HEAD], local);
    const mouth = s.mouth ?? 0.23;
    flattened(M[MOUTH], M[HEAD], mouth, clamp(1 - smile * 2.2, 0, 1));
    flattened(M[SMILE], M[HEAD], mouth, clamp(smile * 2.2 - 1.2, 0, 1));

    for (let i = 0; i < 2; i++) {
        const side = i === 0 ? 1 : -1;
        const hand = hero ? (i === 0 ? hero.handL : hero.handR) : i === 0 ? s.handL : s.handR;
        const turn = i === 0 ? s.turnL : s.turnR;
        // the arm
        apply(M[TORSO], SHOULDER[0], SHOULDER[1] * side, SHOULDER[2], a);
        b[0] = hand[0];
        b[1] = hand[1];
        b[2] = hand[2];
        if (s.tip && !hero) b[2] += (b[0] * Math.sin(s.heading) + b[1] * Math.cos(s.heading) - line) * portrait.lift;
        let k: number;
        if (s.mode === Mode.Hang) k = joint(a, b, UPPER_ARM, FOREARM, 0.3, side, 0.1, c);
        else if (prone) k = joint(a, b, UPPER_ARM, FOREARM, -0.2, side, 0.25, c);
        else k = joint(a, b, UPPER_ARM, FOREARM, -0.35, side * 0.75, -0.75, c);
        bone(M[ARM + i], a, c[0] - a[0], c[1] - a[1], c[2] - a[2], 0, 0, 1, k);
        const fx = b[0] - c[0], fy = b[1] - c[1], fz = b[2] - c[2];
        bone(M[FORE + i], c, fx, fy, fz, 0, 0, 1, k);
        e[0] = c[0] + fx * 0.72;
        e[1] = c[1] + fy * 0.72;
        e[2] = c[2] + fz * 0.72;
        bone(M[WRIST + i], e, fx, fy, fz, 0, 0, 1);
        // the hand points along what it holds
        if (hero) {
            const aim = i === 0 ? hero.aimL : hero.aimR;
            const top = i === 0 ? hero.topL : hero.topR;
            bone(M[HAND + i], b, aim[0], aim[1], aim[2], top[0], top[1], top[2]);
        } else if (s.mode === Mode.Hang) bone(M[HAND + i], b, 0, 0, 1, -1, 0, 0);
        else bone(M[HAND + i], b, Math.cos(turn), Math.sin(turn), 0, 0, 0, 1);

        // the leg
        apply(M[HIPS], 0, HIP_Y * side, HIP_Z, a);
        const lift = Math.cos(s.phase) * side;
        const step = swing * side;
        let px = 1;
        let py = 0.1 * side;
        let pz = 0;
        let yaw = s.hips + 0.12 * side;
        let toe = 0;
        if (prone) {
            const foot = i === 0 ? s.footL : s.footR;
            b[0] = foot[0] - 0.12;
            b[1] = foot[1] * 0.85;
            b[2] = 0.2;
            px = 0.2;
            py = side;
            pz = 0.1;
        } else if (s.mode === Mode.Ride) {
            b[0] = 0.26;
            b[1] = 0.46 * side;
            b[2] = 0.44;
            px = 0.5;
            py = 0.7 * side;
            pz = 0.6;
        } else if (s.mode === Mode.Hang) {
            b[0] = 0.06 + 0.12 * Math.sin(s.time * 1.7 + i * 1.9);
            b[1] = 0.24 * side;
            b[2] = 0.24;
            toe = 0.5;
        } else if (hero) {
            const foot = i === 0 ? hero.footL : hero.footR;
            b[0] = foot[0];
            b[1] = foot[1];
            b[2] = ANKLE_Z + foot[2];
            // (a foot in the air hangs a little)
            toe = Math.min(0.6, foot[2] * 1.5);
            yaw = 0.22 * side + hero.hips * 0.3;
        } else {
            // out to the side they walk to, and up on the way forward
            const c1 = Math.cos(s.hips), s1 = Math.sin(s.hips);
            const stand = 0.31 * side;
            b[0] = -s1 * stand + ahead * step * 0.42 * walking + 0.02;
            b[1] = c1 * stand + aside * step * 0.34 * walking;
            b[2] = ANKLE_Z + Math.max(0, lift) * 0.2 * walking;
            toe = -Math.min(0, lift) * 0.12 * walking - Math.max(0, -step * Math.sign(ahead || 1)) * 0.55 * walking;
            toe = -toe;
            if (s.crouch > 0) {
                // the right knee goes down to the ground
                b[0] += (i === 0 ? 0.28 : -0.42) * s.crouch;
                toe += (i === 0 ? 0 : 0.9) * s.crouch;
                b[2] += (i === 0 ? 0 : 0.12) * s.crouch;
            }
            // feet turn a little towards the side they walk to
            yaw += clamp(Math.sin(s.way) * (ahead < -0.1 ? -1 : 1), -1, 1) * 0.5 * walking;
        }
        const l = joint(a, b, THIGH_LENGTH, SHIN_LENGTH, px, py, pz, c);
        bone(M[THIGH + i], a, c[0] - a[0], c[1] - a[1], c[2] - a[2], 1, 0, 0, l);
        bone(M[SHIN + i], c, b[0] - c[0], b[1] - c[1], b[2] - c[2], 1, 0, 0, l);
        if (prone) {
            // the toes on the ground, the sole looking back
            bone(M[FOOT + i], b, -0.25, side * 0.55, -0.55, 1, 0, 0.25);
        } else {
            const p = Math.cos(toe);
            bone(M[FOOT + i], b, Math.cos(yaw) * p, Math.sin(yaw) * p, -Math.sin(toe), 0, 0, 1);
        }
    }

    // what hangs from the shoulders swings behind, each piece a little later than the one before
    chain.set(M[TORSO]);
    for (let i = 0; i < 3; i++) {
        const at = s.tail?.[i];
        if (at) {
            const x = s.drag[i * 2], y = s.drag[i * 2 + 1];
            const wind = (0.04 + 0.1 * Math.min(1, Math.hypot(x, y))) * Math.sin(s.time * 7 - i * 1.1);
            turned(local, at[0], at[1], at[2], 0, clamp(x + wind, -0.25, 1.1) * 0.62, clamp(y, -0.8, 0.8) * 0.45);
            mul(chain, chain, local);
        }
        M[TAIL + i].set(chain);
    }
    M[BOB].set(M[HEAD]);
    if (s.bob) {
        turned(local, s.bob[0], s.bob[1], s.bob[2], 0, clamp(-s.drag[0], -1, 1) * 0.6, clamp(s.drag[1], -1, 1) * 0.6);
        mul(M[BOB], M[HEAD], local);
    }

    // everything turned to where they look
    identity(all);
    all[0] = all[5] = Math.cos(s.heading);
    all[4] = Math.sin(s.heading);
    all[1] = -all[4];
    if (hero) all[11] = hero.hop;
    if (s.tip) {
        const cos = Math.cos(s.tip);
        const sin = Math.sin(s.tip);
        const z = HAND_Z;
        local.set([1, 0, 0, 0, 0, cos, sin, line - cos * line - sin * z, 0, -sin, cos, z + sin * line - cos * z]);
        mul(all, local, all);
    }
    for (let i = 0; i < BONE_COUNT; i++) {
        mul(local, all, M[i]);
        out.set(local, offset + i * BONE_FLOATS);
    }
}
