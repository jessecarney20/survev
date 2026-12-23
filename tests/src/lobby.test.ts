import { describe, expect, test } from "vitest";
import { ASPECT, besideWindow, frameFor, look, type Seen, TALL } from "../../client/src/lobby/framing.ts";
import scene from "../../client/src/lobby/lights.json" with { type: "json" };
import { Hero, mirror, type MoveName, MOVES } from "../../client/src/people/hero.ts";
import {
    BONE_COUNT,
    BONE_FLOATS,
    type HeroPose,
    newStance,
    poseFigure,
    restingPose,
} from "../../client/src/people/pose.ts";

const screens = [[360, 640], [412, 780], [768, 1024], [667, 331], [780, 360], [1280, 720], [1440, 900], [2560, 1080]];

describe("the clearing on the start screen", () => {
    test("fills every screen, with some left over for when it moves", () => {
        for (const [w, h] of screens) {
            for (const [x, y] of [[0.5, 0.75], [0.2, 0.9], [0.85, 0.6]]) {
                const frame = frameFor(w, h, { x: x * w, y: y * h, unit: 40 });
                expect(frame.left, `${w}x${h}`).toBeLessThan(0);
                expect(frame.left + frame.width).toBeGreaterThan(w);
                expect(frame.top).toBeLessThan(0);
                expect(frame.width / frame.height).toBeCloseTo(ASPECT, 6);
            }
        }
    });

    test("puts the character's feet where they were asked to be, never smaller than asked", () => {
        for (const unit of [10, 60, 160]) {
            const frame = frameFor(1440, 900, { x: 700, y: 760, unit });
            expect([frame.x, frame.y]).toEqual([700, 760]);
            expect(frame.unit).toBeGreaterThanOrEqual(unit);
            // which is where the stone is in the picture
            expect(frame.left + scene.stand.x * frame.width).toBeCloseTo(700, 6);
            expect(frame.top + scene.stand.y * frame.height).toBeCloseTo(760, 6);
        }
    });

    test("knows where things are in the picture", () => {
        const at = (x: number, y: number, z: number) => look(x, y, z, {} as Seen);
        const feet = at(0, 0, 0.3);
        expect(feet.x).toBeCloseTo(scene.stand.x, 3);
        expect(feet.y).toBeCloseTo(scene.stand.y, 2);
        expect(feet.size).toBeCloseTo(1, 6);
        expect(feet.far).toBeCloseTo(0, 6);
        // a unit is as high as the picture says it is
        expect(feet.y - at(0, 0, 1.3).y).toBeCloseTo(scene.stand.unit, 2);
        // what is farther away is smaller, higher up, and moves less with you
        const behind = at(0, 12, 0.3);
        expect(behind.size).toBeLessThan(1);
        expect(behind.y).toBeLessThan(feet.y);
        expect(behind.far).toBeGreaterThan(0);
        // and right is right
        expect(at(2, 0, 0.3).x).toBeGreaterThan(feet.x);
    });

    test("shows the whole character next to the Loadout, or above it on a phone held upright", () => {
        // a window at the left …
        for (const [w, h, right] of [[1440, 900, 905], [780, 360, 460], [2560, 1080, 1270]]) {
            const spot = besideWindow(w, h, { right, top: 60 });
            const tall = spot.unit * TALL;
            expect(spot.x - 0.42 * tall, `${w}x${h}`).toBeGreaterThan(right);
            expect(spot.x + 0.42 * tall).toBeLessThan(w);
            expect(spot.y).toBeLessThan(h);
            expect(spot.y - tall).toBeGreaterThan(0);
        }
        // … and one at the bottom
        for (const [w, h] of [[360, 640], [412, 780], [768, 1024]]) {
            const top = 0.46 * h;
            const spot = besideWindow(w, h, { right: w - 8, top });
            const tall = spot.unit * TALL;
            expect(spot.x).toBe(w / 2);
            expect(spot.y).toBeLessThan(top);
            expect(spot.y - tall).toBeGreaterThan(0);
            expect(tall).toBeGreaterThan(0.6 * top);
            expect(tall).toBeLessThan(w);
        }
    });
});

/** every number of a pose, in one row */
const numbers = (p: HeroPose) => Object.values(p).flat() as number[];
const far = (a: number[], b: number[]) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
const nobody = { x: 0, y: 0 };
/** somebody who has stood there for a while */
function standing(seed = 0.5) {
    const hero = new Hero(() => seed);
    for (let i = 0; i < 120; i++) hero.update(1 / 60, nobody, false);
    return hero;
}

describe("your character on the start screen", () => {
    test("goes into every move and out of it without a jump", () => {
        for (const name of Object.keys(MOVES) as MoveName[]) {
            const hero = standing();
            const before = numbers(hero.pose);
            hero.play(name);
            let last = before;
            let most = 0;
            let fastest = 0;
            for (let i = 0; i < (MOVES[name].time + 0.5) * 60; i++) {
                hero.update(1 / 60, nobody, false);
                const now = numbers(hero.pose);
                expect(now.every(Number.isFinite), name).toBe(true);
                fastest = Math.max(fastest, far(now, last));
                most = Math.max(most, far(now, before));
                last = now;
            }
            expect(most, `${name} does something`).toBeGreaterThan(0.3);
            expect(fastest, `${name} is not a jerk`).toBeLessThan(0.3);
            expect(hero.busy).toBe(false);
            expect(far(last, before), `${name} is over`).toBeLessThan(0.2);
        }
    });

    test("starts something new from what it is doing", () => {
        const hero = standing();
        hero.play("cheer");
        for (let i = 0; i < 40; i++) hero.update(1 / 60, nobody, false);
        const before = numbers(hero.pose);
        hero.play("wave");
        hero.update(1 / 60, nobody, false);
        expect(far(numbers(hero.pose), before)).toBeLessThan(0.2);
    });

    test("never bends into something its bones cannot do", () => {
        const out = new Float32Array(BONE_COUNT * BONE_FLOATS);
        for (const name of Object.keys(MOVES) as MoveName[]) {
            const hero = standing();
            hero.play(name);
            for (let i = 0; i < MOVES[name].time * 20; i++) {
                hero.update(1 / 20, nobody, false);
                poseFigure(Object.assign(newStance(), { hero: hero.pose, tip: 0.895 }), out);
                expect([...out].every(Number.isFinite), `${name} after ${i} steps`).toBe(true);
            }
        }
    });

    test("finds something to do when nobody asks, unless it should stand still", () => {
        const [bored, still] = [standing(), standing()];
        let did = false;
        for (let i = 0; i < 60 * 20; i++) {
            bored.update(1 / 60, nobody);
            still.update(1 / 60, nobody, false);
            did ||= bored.busy;
            expect(still.busy).toBe(false);
        }
        expect(did).toBe(true);
    });

    test("waves with the free hand, and keeps cold hands to itself while it holds something", () => {
        const hero = standing();
        hero.play("wave");
        for (let i = 0; i < 60; i++) hero.update(1 / 60, nobody, false);
        expect(hero.pose.handR[2]).toBeGreaterThan(2);
        expect(hero.pose.handL[2]).toBeLessThan(1);

        const armed = new Hero(() => 0.5);
        armed.carries = "blade";
        for (let i = 0; i < 120; i++) armed.update(1 / 60, nobody, false);
        const held = [...armed.pose.handR];
        armed.play("wave");
        for (let i = 0; i < 60; i++) armed.update(1 / 60, nobody, false);
        expect(armed.pose.handL[2]).toBeGreaterThan(2);
        expect(far(armed.pose.handR, held)).toBeLessThan(0.25);
        armed.play("warm");
        expect(armed.blowing).toBe(false);
        for (let i = 0; i < 200; i++) armed.update(1 / 60, nobody, false);
        expect(armed.busy).toBe(false);
    });

    test("looks at your mouse, as far as a neck goes", () => {
        const hero = standing();
        const look = (x: number, y: number) => {
            for (let i = 0; i < 90; i++) hero.update(1 / 60, { x, y }, false);
            return [hero.pose.turn, hero.pose.nod];
        };
        const ahead = look(0, 0);
        const left = look(0.6, 0);
        const up = look(0, 0.3);
        expect(left[0] - ahead[0]).toBeGreaterThan(0.45);
        expect(up[1] - ahead[1]).toBeGreaterThan(0.2);
        expect(look(9, 9)[0]).toBeLessThan(1.1);
        expect(look(9, 9)[1]).toBeLessThan(0.6);
    });

    test("is the same again when it is mirrored twice", () => {
        const p = restingPose();
        p.shift = 0.1;
        p.turn = -0.4;
        p.handL = [0.3, 1.1, 2];
        p.footR = [0.2, -0.4, 0.1];
        const before = JSON.stringify(p);
        mirror(p);
        expect(p.handR).toEqual([0.3, -1.1, 2]);
        expect(p.turn).toBe(0.4);
        mirror(p);
        expect(JSON.stringify(p)).toBe(before);
    });
});
