//
// How your character passes the time on the start screen and in the Loadout: it breathes, shifts
// its weight from one leg to the other, looks at your mouse, and now and then it waves, rubs its
// cold hands or looks round. When there is something to celebrate it does.
// All of it is worked out from time alone. Nothing in here needs a browser.
//
import { type HeroPose, mixPose, restingPose } from "./pose.ts";

type Vec = [number, number, number];

const { sin, max, min, abs, exp } = Math;
const clamp = (v: number, lo: number, hi: number) => min(hi, max(lo, v));
/** 0 before `a`, 1 after `b`, gently in between */
const smooth = (a: number, b: number, t: number) => {
    const k = clamp((t - a) / (b - a), 0, 1);
    return k * k * (3 - 2 * k);
};
/** up and down again, like a jump: 0 at both ends, 1 in the middle */
const arc = (t: number) => (t <= 0 || t >= 1 ? 0 : 4 * t * (1 - t));

function set(v: Vec, x: number, y: number, z: number) {
    v[0] = x;
    v[1] = y;
    v[2] = z;
}

/**
 * What is in their right hand: nothing, something small that hangs at their side, something
 * that rests on their shoulder, or something so long that it stands on the ground beside them.
 */
export type Carried = "nothing" | "knife" | "blade" | "staff";

const CARRY: Record<Exclude<Carried, "nothing">, Pick<HeroPose, "handR" | "aimR" | "topR">> = {
    knife: { handR: [0.36, -1.08, 0.86], aimR: [0.42, -0.62, -0.42], topR: [0.1, -0.5, 0.8] },
    blade: { handR: [0.52, -1.02, 1.2], aimR: [-0.16, -0.42, 0.9], topR: [-0.15, -1, 0] },
    staff: { handR: [0.34, -1.3, 1.36], aimR: [0, -0.05, 1], topR: [0, -1, 0] },
};

interface Move {
    /** seconds, and how long it takes to get into it and out again */
    time: number;
    ease: number;
    /** with one hand: the other one does it when this one holds something */
    oneHand?: boolean;
    /** cannot be done with something in the hand */
    empty?: boolean;
    /** `p` is how they would stand anyway */
    pose(t: number, p: HeroPose): void;
}

export const MOVES = {
    /** hello! */
    wave: {
        time: 2.5,
        ease: 0.34,
        oneHand: true,
        pose(t, p) {
            const w = sin((t - 0.3) * 9.5);
            set(p.handR, 0.28, -1.34 - 0.2 * w, 2.36 - 0.05 * abs(w));
            set(p.aimR, 0, 1, 0.28 * w);
            set(p.topR, 1, 0, 0.25);
            p.roll = 0.06;
            p.tilt = -0.13 + 0.03 * w;
            p.nod = 0.1;
            p.twist += 0.08;
            p.shift += 0.03;
            p.smile = 1;
            p.brows = 0.7;
        },
    },
    /** it is cold out here: hands together, and a warm breath into them */
    warm: {
        time: 4.2,
        ease: 0.45,
        empty: true,
        pose(t, p) {
            const blow = smooth(1.9, 2.3, t) * smooth(3.7, 3.3, t);
            const rub = (1 - blow) * 0.085 * sin(t * 15);
            const z = 1.42 + 0.3 * blow;
            const x = 0.83 - 0.06 * blow;
            set(p.handL, x + rub, 0.2 + 0.05 * blow, z + rub * 0.5);
            set(p.handR, x - rub, -0.2 - 0.05 * blow, z - rub * 0.5);
            set(p.aimL, 0.75, 0, 0.65);
            set(p.aimR, 0.75, 0, 0.65);
            set(p.topL, 0.1, 1, 0.35);
            set(p.topR, 0.1, -1, 0.35);
            p.lean = 0.05 + 0.03 * blow;
            p.nod = -0.12 - 0.12 * blow;
            p.sink += 0.02 + 0.012 * abs(sin(t * 7.5));
            p.roll *= 0.3;
            p.brows = 0.35 - 0.6 * blow;
            p.shut = 0.55 * blow;
        },
    },
    /** who is there? */
    look: {
        time: 3.6,
        ease: 0.4,
        pose(t, p) {
            const way = smooth(0.1, 0.6, t) - 2 * smooth(1.5, 2.1, t) + smooth(3, 3.5, t);
            p.turn = 0.62 * way;
            p.twist += 0.2 * way;
            p.tilt = -0.05 * way;
            p.nod = 0.08;
            p.shift += 0.04 * way;
            p.brows = 0.8 * abs(way);
        },
    },
    /** both fists up, and off the ground */
    cheer: {
        time: 2.1,
        ease: 0.22,
        pose(t, p) {
            const beat = (t - 0.18) / 0.52;
            const n = Math.floor(beat);
            const air = n >= 0 && n < 3 ? arc((beat - n) * 1.25) : 0;
            const land = n >= 0 && n < 3 ? arc((beat - n - 0.72) / 0.5) : 0;
            const up = 2.62 + 0.2 * air;
            set(p.handL, 0.3, 1.18, up);
            set(p.handR, 0.3, -1.18, up);
            set(p.aimL, 0, -1, 0);
            set(p.aimR, 0, 1, 0);
            set(p.topL, 0, 0.2, 1);
            set(p.topR, 0, -0.2, 1);
            p.hop = 0.34 * air;
            p.sink = 0.1 * land + 0.02;
            p.footL[2] = 0.1 * air;
            p.footR[2] = 0.18 * air;
            p.footR[0] = -0.12 * air;
            p.nod = 0.22;
            p.shift = 0;
            p.roll = 0.05 * sin(t * 6);
            p.smile = 1;
            p.brows = 1;
        },
    },
    /** something new on: a small jump, and arms out to show it */
    hop: {
        time: 1.5,
        ease: 0.16,
        pose(t, p) {
            const air = arc((t - 0.12) / 0.46);
            const show = smooth(0.3, 0.7, t) * smooth(1.5, 1.2, t);
            const wind = arc(t / 0.16) + 0.8 * arc((t - 0.56) / 0.24);
            set(p.handL, 0.34, 1.16 + 0.1 * show, 1.15 + 0.35 * air + 0.2 * show);
            set(p.handR, 0.34, -1.16 - 0.1 * show, 1.15 + 0.35 * air + 0.2 * show);
            set(p.aimL, 0.3, 1, 0.1);
            set(p.aimR, 0.3, -1, 0.1);
            set(p.topL, -0.6, 0, 1);
            set(p.topR, -0.6, 0, 1);
            p.hop = 0.42 * air;
            p.sink = 0.16 * wind;
            p.lean = 0.1 * wind;
            p.footL[2] = 0.16 * air;
            p.footR[2] = 0.1 * air;
            p.nod = 0.12;
            p.shift = 0;
            p.smile = 1;
            p.brows = 0.8;
        },
    },
    /** because they can */
    dance: {
        time: 4.8,
        ease: 0.3,
        pose(t, p) {
            const beat = t * 4.2;
            const side = sin(beat * 0.5 * Math.PI);
            const pump = abs(sin(beat * Math.PI * 0.5));
            p.shift = 0.13 * side;
            p.sink = 0.09 * pump;
            p.hips = 0.24 * side;
            p.twist = -0.3 * side;
            p.roll = -0.1 * side;
            p.tilt = 0.14 * side;
            p.nod = 0.06 + 0.07 * pump;
            // one arm up, the other down, and round again
            const l = 0.5 + 0.5 * side;
            const r = 1 - l;
            set(p.handL, 0.62, 0.95 + 0.12 * l, 1.15 + 1.25 * l);
            set(p.handR, 0.62, -0.95 - 0.12 * r, 1.15 + 1.25 * r);
            set(p.aimL, 0.25, -1, 0.1);
            set(p.aimR, 0.25, 1, 0.1);
            set(p.topL, 0.5, 0, 1);
            set(p.topR, 0.5, 0, 1);
            p.footL[2] = 0.13 * max(0, -side);
            p.footR[2] = 0.13 * max(0, side);
            p.smile = 1;
            p.brows = 0.4 + 0.4 * pump;
        },
    },
    /** a good stretch: up on the toes, arms wide */
    stretch: {
        time: 3.2,
        ease: 0.5,
        pose(t, p) {
            const k = smooth(0.2, 1.3, t) * smooth(3, 2.3, t);
            set(p.handL, -0.05, 1.05 + 0.32 * k, 1.75 + 0.95 * k);
            set(p.handR, -0.05, -1.05 - 0.32 * k, 1.75 + 0.95 * k);
            set(p.aimL, 0.2, -1, 0.1);
            set(p.aimR, 0.2, 1, 0.1);
            set(p.topL, 0, 0.3, 1);
            set(p.topR, 0, -0.3, 1);
            p.lean = -0.1 * k;
            p.nod = 0.1 + 0.3 * k;
            p.sink = -0.035 * k;
            p.shift = 0;
            p.tilt = 0.06 * sin(t * 2);
            p.shut = k;
            p.brows = 0.5 * k;
            p.smile = 0.9 * smooth(0.7, 1.2, t) * smooth(2.4, 2, t);
        },
    },
} satisfies Record<string, Move>;

export type MoveName = keyof typeof MOVES;

/** what they do when nobody asks them to, and how often */
const PASTIMES: MoveName[] = ["warm", "look", "stretch", "warm", "look"];

const copy = (out: HeroPose, from: HeroPose) => mixPose(out, from, from, 0);

/** the same seen in a mirror */
export function mirror(p: HeroPose) {
    for (const key of ["shift", "hips", "twist", "roll", "turn", "tilt"] as const) p[key] = -p[key];
    for (const [l, r] of [["handL", "handR"], ["aimL", "aimR"], ["topL", "topR"], ["footL", "footR"]] as const) {
        const other = p[l];
        p[l] = p[r];
        p[r] = other;
        p[l][1] = -p[l][1];
        p[r][1] = -p[r][1];
    }
}

const REST = restingPose();

export class Hero {
    /** how they are now: for the painter */
    readonly pose = restingPose();
    private readonly rest = restingPose();
    private readonly moved = restingPose();
    private readonly before = restingPose();
    private time = 0;
    private move: Move | undefined;
    private moveAt = 0;
    /** out of what they were doing when something new begins */
    private fromBefore = 0;
    /** on which leg: -1 the right one, 1 the left one, and where they are going */
    private leg = 0;
    private legTo = 1;
    private legIn = 3;
    private idle = 6;
    private pastime = 0;
    private gazeX = 0;
    private gazeY = 0;
    carries: Carried = "nothing";
    /** where their hand is on something that stands on the ground */
    high = 1.36;
    /** how much they hold it like that, for each kind */
    private readonly held = { knife: 0, blade: 0, staff: 0 };

    constructor(private readonly random: () => number = Math.random) {
        this.pastime = Math.floor(random() * PASTIMES.length);
    }

    /** what they are doing, if anything */
    get busy() {
        return !!this.move;
    }

    /** into their hands: one can see their breath */
    get blowing() {
        return this.move === MOVES.warm && this.moveAt > 2.1 && this.moveAt < 3.5;
    }

    play(name: MoveName) {
        const move: Move = MOVES[name];
        this.idle = 7 + this.random() * 6;
        if (move.empty && this.carries !== "nothing") return;
        copy(this.before, this.pose);
        this.fromBefore = 1;
        this.move = move;
        this.moveAt = 0;
    }

    /**
     * `gaze`: where they look: how far to their left and up, in radians, from straight ahead.
     * `pastimes`: whether they find something to do when nothing happens.
     */
    update(dt: number, gaze: { x: number; y: number }, pastimes = true) {
        this.time += dt;
        const { time, rest: p, moved } = this;
        copy(p, REST);

        // ---- the weight goes from one leg to the other
        this.legIn -= dt;
        if (this.legIn < 0) {
            this.legTo = -this.legTo * (0.75 + this.random() * 0.25);
            this.legIn = 4.5 + this.random() * 5;
        }
        this.leg += (this.legTo - this.leg) * (1 - exp(-dt * 2.1));
        const { leg } = this;
        p.shift = 0.085 * leg;
        p.sink = 0.012 + 0.014 * abs(leg);
        p.hips = -0.1 * leg;
        p.roll = -0.035 * leg;
        p.tilt = 0.045 * leg;
        // the leg that rests is a little ahead
        const rests = leg > 0 ? p.footR : p.footL;
        rests[0] += 0.13 * abs(leg);
        rests[1] *= 1 + 0.12 * abs(leg);

        // ---- they breathe, and nothing is ever quite still
        const breath = sin(time * 1.9);
        p.twist = 0.03 * sin(time * 0.61 + 1);
        p.lean = 0.012 * breath;
        for (const [i, hand] of [p.handL, p.handR].entries()) {
            const side = i === 0 ? 1 : -1;
            hand[0] += 0.03 * sin(time * 0.9 + i * 2.1) + 0.02 * leg * side;
            hand[1] += side * (0.012 * breath) + 0.05 * leg;
            hand[2] += 0.012 * breath + 0.02 * sin(time * 0.53 + i);
        }

        // ---- what they carry
        for (const kind of ["knife", "blade", "staff"] as const) {
            this.held[kind] += ((this.carries === kind ? 1 : 0) - this.held[kind]) * (1 - exp(-dt * 9));
            const k = this.held[kind];
            if (k < 0.002) continue;
            const way = CARRY[kind];
            const steady = kind === "staff" ? 0.25 : 1;
            for (let i = 0; i < 3; i++) {
                const sway = (p.handR[i] - REST.handR[i]) * steady;
                const to = kind === "staff" && i === 2 ? this.high : way.handR[i];
                p.handR[i] += (to + sway - p.handR[i]) * k;
                p.aimR[i] += (way.aimR[i] - p.aimR[i]) * k;
                p.topR[i] += (way.topR[i] - p.topR[i]) * k;
            }
        }

        // ---- the eyes first, the head follows, and the shoulders a little
        const follow = 1 - exp(-dt * 6);
        this.gazeX += (clamp(gaze.x, -0.95, 0.95) - this.gazeX) * follow;
        this.gazeY += (clamp(gaze.y, -0.3, 0.42) - this.gazeY) * follow;
        p.turn = this.gazeX + 0.03 * sin(time * 0.37);
        p.nod = REST.nod + this.gazeY + 0.015 * breath;
        p.twist += this.gazeX * 0.16;

        // ---- something to do
        if (!this.move && pastimes) {
            this.idle -= dt;
            if (this.idle < 0) {
                this.play(PASTIMES[this.pastime++ % PASTIMES.length]);
            }
        }
        if (this.move) {
            this.moveAt += dt;
            const { move, moveAt: t } = this;
            if (t >= move.time) {
                this.move = undefined;
                copy(this.pose, p);
            } else {
                copy(moved, p);
                this.act(move, t, moved);
                mixPose(this.pose, p, moved, smooth(0, move.ease, t) * smooth(move.time, move.time - move.ease, t));
            }
        } else {
            copy(this.pose, p);
        }
        if (this.fromBefore > 0) {
            this.fromBefore = max(0, this.fromBefore - dt / 0.28);
            mixPose(this.pose, this.pose, this.before, smooth(0, 1, this.fromBefore));
        }
    }

    private act(move: Move, t: number, p: HeroPose) {
        if (this.carries === "nothing") {
            move.pose(t, p);
            return;
        }
        const { aimR, topR } = p;
        const aim = [...aimR];
        const top = [...topR];
        if (move.oneHand) {
            mirror(p);
            move.pose(t, p);
            mirror(p);
            return;
        }
        move.pose(t, p);
        // what is in a raised hand points up, whatever the hand does
        const k = smooth(1.3, 2.1, p.handR[2]);
        const upright = [0.1, -0.24, 1];
        const outside = [0, -1, 0.1];
        for (let i = 0; i < 3; i++) {
            p.aimR[i] = aim[i] + (upright[i] - aim[i]) * k;
            p.topR[i] = top[i] + (outside[i] - top[i]) * k;
        }
    }
}
