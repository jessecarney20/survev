import { expect, test } from "vitest";
import { cloudWay, firstWall } from "../../client/src/objects/frostWay.ts";
import { collider } from "../../shared/utils/collider.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import "./testHelpers.ts";

test("a cloud flies as fast as the frost at first, then slows down and never turns back", () => {
    expect(cloudWay(0)).toBe(0);
    expect(cloudWay(0.5)).toBe(0.5);
    let last = 0;
    for (let u = 0.02; u < 3; u += 0.02) {
        const way = cloudWay(u);
        expect(way).toBeGreaterThan(last);
        expect(way).toBeLessThanOrEqual(Math.min(u, 1) + 1e-9);
        last = way;
    }
    expect(last).toBeGreaterThan(0.95);
    // no jump where it begins to slow down
    expect(cloudWay(0.6001) - cloudWay(0.5999)).toBeLessThan(0.001);
});

test("the breath stops at the first thing that would stop a bullet", () => {
    const wall = (x: number, change = {}) => ({
        active: true,
        dead: false,
        height: 0.5,
        layer: 0,
        collider: collider.createAabb(v2.create(x, -3), v2.create(x + 1, 3)),
        ...change,
    });
    const sled = (x: number, riders: number[] = []) => ({
        active: true,
        dead: false,
        layer: 0,
        carries: (id: number) => riders.includes(id),
        bulletCircles: () => [{ pos: v2.create(x, 0), rad: 1 }],
    });
    const beast = { intersect: (from: Vec2) => ({ point: v2.create(from.x + 4, 0), normal: v2.create(-1, 0) }) };
    const meet = (
        walls: ReturnType<typeof wall>[],
        vehicles: ReturnType<typeof sled>[] = [],
        layer = 0,
        dragon: typeof beast | null = null,
    ) => firstWall(v2.create(0, 0), v2.create(20, 0), layer, 7, { walls, vehicles, dragon });
    expect(meet([])).toBeNull();
    expect(meet([wall(12), wall(8)])?.dist).toBeCloseTo(8);
    expect(meet([wall(8)])?.normal.x).toBeCloseTo(-1);
    // what a bullet flies over, through or past doesn't stop it either
    for (const change of [{ height: 0.1 }, { dead: true }, { active: false }, { layer: 1 }]) {
        expect(meet([wall(8, change), wall(12)])?.dist).toBeCloseTo(12);
    }
    // a sled does, but not the one that they are sitting on
    expect(meet([wall(12)], [sled(6)])?.dist).toBeCloseTo(5);
    expect(meet([wall(12)], [sled(6, [7])])?.dist).toBeCloseTo(12);
    // and the dragon does, but not for somebody in a bunker
    expect(meet([], [], 0, beast)?.dist).toBeCloseTo(4);
    expect(meet([], [], 1, beast)).toBeNull();
});
