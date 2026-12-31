//
// What your character does on the start screen when something happens or somebody pokes it.
// It is a circle seen from above: it can turn, and jump towards you. Nothing here needs a browser.
//

export type MoveName = "hop" | "spin" | "cheer" | "dance";

/** a turn, in radians, and how far off the ground they are: 0 to about 1 */
export interface Shift {
    turn: number;
    lift: number;
}

/** up and down again, once between 0 and 1 */
const arc = (t: number) => (t > 0 && t < 1 ? 4 * t * (1 - t) : 0);
const ease = (t: number) => {
    const x = Math.min(1, Math.max(0, t));
    return x * x * (3 - 2 * x);
};

interface Move {
    /** seconds */
    time: number;
    at(t: number): Shift;
}

/** `t` in seconds */
export const MOVES: Record<MoveName, Move> = {
    hop: { time: 0.5, at: (t) => ({ turn: 0, lift: 0.8 * arc(t / 0.46) }) },
    spin: {
        time: 0.8,
        at: (t) => ({ turn: Math.PI * 2 * ease(t / 0.72), lift: arc(t / 0.72) }),
    },
    // twice, and the second time all the way round
    cheer: {
        time: 1.3,
        at: (t) => ({
            turn: Math.PI * 2 * ease((t - 0.42) / 0.8),
            lift: 0.6 * arc(t / 0.4) + 1.1 * arc((t - 0.42) / 0.8),
        }),
    },
    // from one side to the other
    dance: {
        time: 2.4,
        at: (t) => ({
            turn: 0.6 * Math.sin(t * Math.PI * 2.5) * ease(t / 0.2) * ease((2.4 - t) / 0.3),
            lift: 0.35 * Math.abs(Math.sin(t * Math.PI * 2.5)) * ease((2.4 - t) / 0.2),
        }),
    },
};

export class Moves {
    private move: Move | undefined;
    private time = 0;
    readonly shift: Shift = { turn: 0, lift: 0 };
    /** they have come down again in this step */
    landed = false;

    play(name: MoveName) {
        // (whoever pokes on and on does not make them jerk: what they do they do to the end)
        if (this.move && this.time < this.move.time * 0.8) return false;
        this.move = MOVES[name];
        this.time = 0;
        return true;
    }

    get busy() {
        return !!this.move;
    }

    update(dt: number) {
        const { shift } = this;
        const before = shift.lift;
        this.landed = false;
        if (!this.move) return;
        this.time += dt;
        if (this.time >= this.move.time) {
            this.move = undefined;
            shift.turn = shift.lift = 0;
        } else {
            Object.assign(shift, this.move.at(this.time));
        }
        this.landed = before > 0.02 && shift.lift <= 0.02;
    }
}
