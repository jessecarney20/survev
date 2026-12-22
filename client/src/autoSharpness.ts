//
// Keeps a match smooth on a computer that cannot fill every pixel in time: the picture gets
// a little less sharp, one step at a time, for as long as that helps, and sharper again when
// there is room to spare. What is not about pixels (a slow processor) it leaves alone.
// Settings has a switch for it. (Most of the HUD is HTML, which stays sharp.)
//

/** of the full sharpness */
const STEPS = [1, 0.85, 0.7, 0.6, 0.5];
/** never fewer pixels than this to one of the page */
const LOWEST = 0.7;
/** milliseconds a frame: too slow, and comfortably fast */
const SLOW = 1000 / 50;
const FAST = 1000 / 57;
/** every verdict is about this much play, in milliseconds */
const WINDOW = 2000;
/** slow for this long: do something about it */
const PATIENCE = 4000;
/** fast for this long: try to be sharper; every time that was too much, it waits longer */
const EASY = 16000;
const LONGEST_EASY = 180000;
/** softer did not help: do not try again for this long, and longer every time */
const REST = 60000;
const LONGEST_REST = 600000;
/**
 * A screen shows a frame when it refreshes and not before, so one step can be real progress
 * and still change nothing: it takes this many to say that the pixels are not the problem.
 */
const TRIES = 2;
/** the start of a match loads things, and a change of size costs a few frames */
const SETTLE = 4000;
const PAUSE = 300;
const STORAGE_KEY = "survev_sharpness";

export class AutoSharpness {
    /** which step the picture is at (0: full sharpness) */
    level = 0;
    private readonly steps: number[];
    /** the window so far */
    private ms = 0;
    private frames = 0;
    private wait = 0;
    private slowFor = 0;
    private fastFor = 0;
    private easy = EASY;
    private rest = 0;
    private nextRest = REST;
    /** the last change, until the next verdict */
    private trying: "" | "softer" | "sharper" = "";
    /** where it was, and what a frame took there, before it got softer */
    private from = 0;
    private before = 0;
    private playing = false;

    /** `full`: pixels of the picture to one of the page; `apply` sets another number */
    constructor(readonly full: number, private readonly apply: (resolution: number) => void) {
        this.steps = STEPS.map((step) => full * step).filter((r, i) => i === 0 || r >= LOWEST - 1e-6);
        try {
            const saved = Math.round(Number(localStorage.getItem(STORAGE_KEY))) || 0;
            this.level = Math.max(0, Math.min(saved, this.steps.length - 1));
        } catch {
            // storage blocked: it finds out again
        }
    }

    get resolution() {
        return this.steps[this.level];
    }

    /** a match begins */
    start() {
        this.playing = true;
        this.ms = 0;
        this.frames = 0;
        this.slowFor = 0;
        this.fastFor = 0;
        this.easy = EASY;
        this.rest = 0;
        this.nextRest = REST;
        this.trying = "";
        if (this.level > 0) this.apply(this.resolution);
        this.wait = SETTLE;
    }

    /** back to the menu, or switched off: everything sharp */
    stop() {
        if (!this.playing) return;
        this.playing = false;
        if (this.level > 0) this.apply(this.full);
    }

    /** call for every frame of a match, with how long it took */
    frame(ms: number) {
        if (!this.playing) this.start();
        // (another tab, or something large loading)
        if (ms > 250) return;
        if (this.wait > 0) {
            this.wait -= ms;
            return;
        }
        this.ms += ms;
        this.frames++;
        if (this.ms < WINDOW) return;
        const average = this.ms / this.frames;
        this.ms = 0;
        this.frames = 0;
        this.judge(average);
    }

    private judge(ms: number) {
        const { trying } = this;
        const lowest = this.steps.length - 1;
        this.trying = "";

        if (trying === "softer" && ms > this.before * 0.94) {
            if (this.level < lowest && this.level - this.from < TRIES) {
                this.trying = "softer";
                this.to(this.level + 1);
            } else {
                // it was not the pixels
                this.rest = this.nextRest;
                this.nextRest = Math.min(this.nextRest * 3, LONGEST_REST);
                this.to(this.from);
            }
            return;
        }
        if (trying === "sharper") {
            if (ms > SLOW) {
                this.easy = Math.min(this.easy * 3, LONGEST_EASY);
                this.to(this.level + 1);
                return;
            }
            this.easy = EASY;
        }

        if (this.rest > 0) {
            this.rest -= WINDOW;
        } else if (ms > SLOW) {
            this.fastFor = 0;
            this.slowFor += WINDOW;
            if (this.slowFor < PATIENCE || this.level >= lowest) return;
            this.trying = "softer";
            this.from = this.level;
            this.before = ms;
            this.to(this.level + 1);
        } else {
            this.slowFor = 0;
            this.fastFor = ms < FAST ? this.fastFor + WINDOW : 0;
            if (this.fastFor < this.easy || this.level === 0) return;
            this.trying = "sharper";
            this.to(this.level - 1);
        }
    }

    private to(level: number) {
        this.level = level;
        this.slowFor = 0;
        this.fastFor = 0;
        this.wait = PAUSE;
        this.apply(this.resolution);
        try {
            localStorage.setItem(STORAGE_KEY, String(level));
        } catch {
            // only for this visit, then
        }
    }
}
