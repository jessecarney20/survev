import { describe, expect, test } from "vitest";
import { CAMP_HEIGHTS, CAMP_LIGHTS, CAMP_VIEW } from "../../client/src/lobby/camp.ts";
import { besideWindow, frameFor, heightAt, inBox, RUG } from "../../client/src/lobby/framing.ts";
import { type MoveName, MOVES, Moves } from "../../client/src/lobby/moves.ts";

const screens = [
    [360, 640],
    [412, 780],
    [768, 1024],
    [667, 331],
    [780, 360],
    [1280, 590],
    [1440, 900],
    [1920, 1080],
    [2560, 1080],
    [3840, 1080],
];

describe("the camp on the start screen", () => {
    test("fills every screen, wherever they stand", () => {
        for (const [w, h] of screens) {
            for (const [x, y] of [[0.5, 0.46], [0.2, 0.8], [0.85, 0.3]]) {
                const frame = frameFor(w, h, { x: x * w, y: y * h, unit: 20 });
                expect(frame.left, `${w}x${h}`).toBeLessThanOrEqual(1e-6);
                expect(frame.top).toBeLessThanOrEqual(1e-6);
                expect(frame.left + frame.width).toBeGreaterThanOrEqual(w - 1e-6);
                expect(frame.top + frame.height).toBeGreaterThanOrEqual(h - 1e-6);
            }
        }
    });

    test("has the rug where it was asked to be, and never smaller than asked", () => {
        for (const unit of [10, 60, 160]) {
            const frame = frameFor(1440, 900, { x: 700, y: 410, unit });
            expect([frame.x, frame.y]).toEqual([700, 410]);
            expect(frame.unit).toBeGreaterThanOrEqual(unit);
            // which is where the rug is in the picture
            expect(frame.left - CAMP_VIEW.x0 * frame.unit).toBeCloseTo(700, 6);
            expect(frame.top + CAMP_VIEW.y1 * frame.unit).toBeCloseTo(410, 6);
        }
        // big enough by itself, it is as big as it was asked to be
        expect(frameFor(1440, 900, { x: 700, y: 410, unit: 70 }).unit).toBe(70);
    });

    test("fits the whole rug into a box on the page", () => {
        const spot = inBox({ left: 100, top: 50, width: 400, height: 300 });
        expect([spot.x, spot.y]).toEqual([300, 200]);
        expect(spot.unit * RUG).toBeCloseTo(300, 6);
    });

    test("shows the whole rug next to the Loadout, or above it on a phone held upright", () => {
        // a window at the left …
        for (const [w, h, right] of [[1440, 900, 905], [780, 360, 460], [2560, 1080, 1270], [1366, 590, 880]]) {
            const spot = besideWindow(w, h, { right, top: 60 });
            const half = (spot.unit * RUG) / 2;
            expect(spot.x - half, `${w}x${h}`).toBeGreaterThanOrEqual(right);
            expect(spot.x + half).toBeLessThanOrEqual(w);
            expect(spot.y - half).toBeGreaterThan(0);
            expect(spot.y + half).toBeLessThan(h);
            expect(half).toBeGreaterThan(0.2 * h);
        }
        // … and one at the bottom
        for (const [w, h] of [[360, 640], [412, 780], [768, 1024]]) {
            const top = 0.46 * h;
            const spot = besideWindow(w, h, { right: w - 8, top });
            const half = (spot.unit * RUG) / 2;
            expect(spot.x).toBe(w / 2);
            expect(spot.y + half).toBeLessThan(top);
            expect(spot.y - half).toBeGreaterThan(0);
            expect(half * 2).toBeLessThan(w);
            expect(half * 2).toBeGreaterThan(0.6 * top);
        }
    });

    test("knows how high everything in the picture is", () => {
        expect(atob(CAMP_HEIGHTS.data).length).toBe(CAMP_HEIGHTS.columns * CAMP_HEIGHTS.rows);
        // they stand on the ground, and so does the snow round them
        expect(heightAt(0, 0)).toBeLessThan(0.6);
        expect(heightAt(-3, -1)).toBeLessThan(1);
        // the big tree with the presents under it
        expect(heightAt(7, 9)).toBeGreaterThan(3);
        const { x0, x1, y0, y1 } = CAMP_VIEW;
        for (const [x, y] of [[x0, y0], [x1, y1], [x0, y1], [x1, y0], [x0 - 5, y1 + 5], [0.3, -0.7]]) {
            const z = heightAt(x, y);
            expect(z).toBeGreaterThanOrEqual(0);
            expect(z).toBeLessThanOrEqual(CAMP_HEIGHTS.most);
        }
        // no steps: a tree does not tear when it leans
        for (let x = x0; x < x1; x += 0.25) {
            expect(Math.abs(heightAt(x + 0.05, 2) - heightAt(x, 2)), `at ${x}`).toBeLessThan(0.6);
        }
    });

    test("has all of its lamps in the picture, and one fire", () => {
        for (const [x, y, reach] of CAMP_LIGHTS) {
            expect(x).toBeGreaterThan(CAMP_VIEW.x0);
            expect(x).toBeLessThan(CAMP_VIEW.x1);
            expect(y).toBeGreaterThan(CAMP_VIEW.y0);
            expect(y).toBeLessThan(CAMP_VIEW.y1);
            expect(reach).toBeGreaterThan(0);
        }
        expect(CAMP_LIGHTS.filter(([, , , , kind]) => kind === "fire")).toHaveLength(1);
        expect(CAMP_LIGHTS.length).toBeGreaterThan(30);
    });
});

describe("your character on the start screen", () => {
    const names = Object.keys(MOVES) as MoveName[];
    const step = 1 / 60;

    test("goes into every move and out of it without a jerk", () => {
        for (const name of names) {
            const moves = new Moves();
            expect(moves.play(name)).toBe(true);
            let last = { turn: 0, lift: 0 };
            let high = 0;
            let landings = 0;
            for (let i = 0; i < (MOVES[name].time + 0.3) / step; i++) {
                moves.update(step);
                const { turn, lift } = moves.shift;
                // (all the way round is where they were)
                const gap = Math.atan2(Math.sin(turn - last.turn), Math.cos(turn - last.turn));
                expect(Math.abs(gap), `${name} turns`).toBeLessThan(0.3);
                expect(Math.abs(lift - last.lift), `${name} jumps`).toBeLessThan(0.25);
                expect(lift).toBeGreaterThanOrEqual(0);
                last = { turn, lift };
                high = Math.max(high, lift);
                if (moves.landed) landings++;
            }
            expect(high, `${name} leaves the ground`).toBeGreaterThan(0.3);
            expect(landings, `${name} comes down again`).toBeGreaterThan(0);
            expect(moves.busy).toBe(false);
            expect(moves.shift).toEqual({ turn: 0, lift: 0 });
        }
    });

    test("does one thing to the end, however often somebody pokes it", () => {
        const moves = new Moves();
        moves.play("cheer");
        let rounds = 0;
        for (let i = 0; i < 0.9 * MOVES.cheer.time / step; i++) {
            moves.update(step);
            if (i < 0.7 * MOVES.cheer.time / step && moves.play("hop")) rounds++;
        }
        expect(rounds).toBe(0);
        // as good as over: the next one may begin
        expect(moves.play("spin")).toBe(true);
    });

    test("stands still when nothing happens", () => {
        const moves = new Moves();
        moves.update(1);
        expect(moves.shift).toEqual({ turn: 0, lift: 0 });
        expect(moves.busy).toBe(false);
        expect(moves.landed).toBe(false);
    });
});
