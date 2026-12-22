import { expect, test } from "vitest";
import { AutoSharpness } from "../../client/src/autoSharpness.ts";

/** a computer that takes `frameMs` for a frame at a given resolution, on a screen of `hz` */
function play(
    frameMs: (resolution: number) => number,
    seconds: number,
    { full = 1, hz = 60, strict = false } = {},
) {
    const set: number[] = [];
    let resolution = full;
    const sharpness = new AutoSharpness(full, (r) => {
        resolution = r;
        set.push(r);
    });
    const refresh = 1000 / hz;
    const run = (time: number, cost = frameMs) => {
        for (let t = 0; t < time * 1000;) {
            // (`strict`: a frame that misses the refresh of the screen waits for the next one)
            const real = strict ? Math.ceil(cost(resolution) / refresh) * refresh : cost(resolution);
            const ms = Math.max(real, refresh) * (0.97 + Math.random() * 0.06);
            sharpness.frame(ms);
            t += ms;
        }
        return resolution;
    };
    run(seconds);
    return { sharpness, set, run, now: () => resolution };
}

test("a fast computer keeps the full picture", () => {
    expect(play((r) => 2 + 5 * r * r, 120).set).toEqual([]);
    expect(play((r) => 2 + 2 * r * r, 120, { full: 2, hz: 144 }).set).toEqual([]);
});

test("a weak graphics chip gets as many pixels as it can do in time", () => {
    // 31 ms at full sharpness, 17.7 ms at 0.7
    expect(play((r) => 5 + 26 * r * r, 25).now()).toBeCloseTo(0.7);
    // a dense screen has further to go
    const dense = play((r) => 5 + 12 * r * r, 40, { full: 2 }).now();
    expect(dense).toBeLessThan(1.3);
    expect(dense).toBeGreaterThanOrEqual(0.7);
});

test("also when a step only shows once the frame is in time for the screen", () => {
    // 28 ms, 21.3 ms and 15.8 ms: the first two both look like 33.3 ms
    expect(play((r) => 4 + 24 * r * r, 20, { strict: true }).now()).toBeCloseTo(0.7);
});

test("it settles, and does not keep changing", () => {
    // right between two steps: 22 ms at full, 17 ms at 0.85
    const game = play((r) => 4 + 18 * r * r, 15);
    expect(game.now()).toBeCloseTo(0.85);
    // a whole match: a few tries at being sharper, each for a moment
    let sharp = 0;
    for (let i = 0; i < 450; i++) if (game.run(1) === 1) sharp++;
    expect(game.set.length).toBeLessThan(12);
    expect(sharp).toBeLessThan(16);
    expect(game.now()).toBeCloseTo(0.85);
});

test("a slow processor is no reason for a softer picture", () => {
    const game = play(() => 30, 40);
    // tried it, did not help
    expect(game.set).toEqual([0.85, 0.7, 1]);
    // and asks less and less often (also with a phone that saves its battery at 30 a second)
    game.run(560);
    expect(game.now()).toBe(1);
    expect(game.set.length).toBeLessThanOrEqual(9);
});

test("sharp again when it gets quieter, and in the menu", () => {
    const busy = (r: number) => 4 + 24 * r * r;
    const game = play(busy, 40);
    expect(game.now()).toBeLessThan(1);
    expect(game.run(90, (r) => 2 + 6 * r * r)).toBe(1);

    game.run(20, busy);
    const level = game.now();
    expect(level).toBeLessThan(1);
    game.sharpness.stop();
    expect(game.now()).toBe(1);
    // the next match starts where the last one ended
    game.sharpness.start();
    expect(game.now()).toBe(level);
});

test("a hiccup now and then is not a slow computer", () => {
    const game = play((r) => 5 + 5 * r * r, 20);
    for (let i = 0; i < 40; i++) {
        game.sharpness.frame(i % 2 ? 400 : 60);
        game.run(1);
    }
    expect(game.set).toEqual([]);
});
