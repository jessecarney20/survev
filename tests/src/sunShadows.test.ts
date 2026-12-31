import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { collider } from "../../shared/utils/collider.ts";
import { v2 } from "../../shared/utils/v2.ts";

/** something to paint on that forgets it at once */
class Canvas {
    width = 0;
    height = 0;
    getContext() {
        const nothing: object = new Proxy(() => nothing, { get: () => nothing, set: () => true, apply: () => nothing });
        return nothing;
    }
}

let PIXI: typeof import("../../client/node_modules/pixi.js-legacy");
let sweeps: typeof import("../../client/src/shadowSweep.ts");
let SunShadows: typeof import("../../client/src/sunShadows.ts").SunShadows;
let Silhouettes: typeof import("../../client/src/silhouettes.ts").Silhouettes;
let sheets: typeof import("../../client/src/sheets.ts").sheets;
beforeAll(async () => {
    vi.stubGlobal("HTMLCanvasElement", Canvas);
    vi.stubGlobal("HTMLImageElement", class {});
    vi.stubGlobal("Image", class {});
    vi.stubGlobal("location", new URL("http://localhost/"));
    vi.stubGlobal("document", { baseURI: "http://localhost/", createElement: () => new Canvas() });
    PIXI = await import("../../client/node_modules/pixi.js-legacy");
    sweeps = await import("../../client/src/shadowSweep.ts");
    ({ SunShadows } = await import("../../client/src/sunShadows.ts"));
    ({ Silhouettes } = await import("../../client/src/silhouettes.ts"));
    ({ sheets } = await import("../../client/src/sheets.ts"));
});
afterAll(() => {
    vi.unstubAllGlobals();
});

test("no piece of a shadow is longer than the rounds can carry it", () => {
    const { pieces, STEPS, OVERLAP } = sweeps;
    expect(pieces(0)).toBe(1);
    expect(pieces(STEPS - OVERLAP)).toBe(1);
    for (const long of [5, 61, 62, 63, 200, 1000.25]) {
        expect(long / pieces(long) + OVERLAP).toBeLessThanOrEqual(STEPS);
        // (and no more of them than it takes)
        expect(long / (pieces(long) - 1) + OVERLAP).toBeGreaterThan(STEPS);
    }
});

test("the red of an outline says its steps, and can say all of them", () => {
    const { stepsTint, STEPS } = sweeps;
    expect(stepsTint(0)).toBe(0);
    expect(stepsTint(10)).toBe(40 << 16);
    expect(stepsTint(STEPS)).toBeLessThanOrEqual(0xff0000);
    expect(stepsTint(STEPS)).toBeGreaterThan(stepsTint(STEPS - 1));
    expect(stepsTint(500)).toBe(0xff0000);
});

/** what a picture of `width` × `height` pixels at (20, 10) and its slices would throw at sunset */
function shadowsOf(thing: object, rooms: object[] = []) {
    const pictures: object[] = [];
    const renderer = { render: (it: object) => pictures.push(it) };
    const white = new PIXI.Texture(new PIXI.BaseTexture(undefined, { width: 64, height: 64 }));
    const silhouettes = { scale: 0.25, get: () => white };
    const shadows = new SunShadows(renderer as never, silhouettes as never);
    const none = { m_getPool: () => [] };
    // (32 pixels a unit, the middle of the screen at (0, 0))
    const camera = {
        m_screenWidth: 1200,
        m_screenHeight: 500,
        m_z: () => 32,
        m_pixels: (n: number) => n,
        m_pointToScreen: (p: { x: number; y: number }) => ({ x: 600 + p.x * 32, y: 250 - p.y * 32 }),
    };
    const drawn: object[] = [];
    shadows.update(
        2.5,
        0.9,
        {
            m_buildingPool: { m_getPool: () => rooms },
            m_obstaclePool: { m_getPool: () => [thing] },
        } as never,
        camera as never,
        { addPIXIObj: (it: object) => drawn.push(it) } as never,
        { playerPool: none } as never,
        { vehiclePool: none } as never,
        { huskyPool: none } as never,
    );
    expect(drawn).toHaveLength(1);
    const outlines = pictures[0] as InstanceType<typeof PIXI.Container>;
    return outlines.children.filter((it) => it.visible) as Array<InstanceType<typeof PIXI.Sprite>>;
}

const slice = (width = 64) => ({ visible: true, texture: { width, height: width } });
function thing(rad: number, bandHeights: number[], more: object = {}) {
    const pos = v2.create(2, 1);
    return {
        active: true,
        dead: false,
        layer: 0,
        height: 10,
        collidable: true,
        scale: 1,
        pos,
        collider: collider.createCircle(pos, rad),
        sprite: { visible: true, rotation: 0, scale: { x: 0.5, y: 0.5 }, texture: { width: 64, height: 64 } },
        bandSprites: bandHeights.map(() => slice()),
        bandHeights,
        ...more,
    };
}
/** how far a stamp is from where the thing stands, along the ground (its picture has a pixel for each on the screen) */
const away = (it: { x: number; y: number }) => (it.x - 52 - 664) / 0.8;
const steps = (it: { tint: unknown }) => ((it.tint as number) >> 16) / 4;

test("a crate throws one outline as far as it is high", () => {
    const stamps = shadowsOf(thing(2.2, [2])).sort((a, b) => away(a) - away(b));
    // 2 units high, 2.5 units a unit, 32 pixels a unit
    expect(away(stamps[0])).toBeCloseTo(0);
    const end = Math.max(...stamps.map((it) => away(it) + steps(it)));
    expect(end).toBeGreaterThan(160);
    expect(end).toBeLessThan(164);
    // (it took 8 of them for steps one can see)
    expect(stamps.length).toBeLessThanOrEqual(3);
    for (const it of stamps) expect((it.y - 39 - 218) / 0.6).toBeCloseTo(away(it));
});

test("the slices of a tree follow each other, and the longest is drawn last", () => {
    const stamps = shadowsOf(thing(1.5, [1, 1.4, 2.6]));
    const sorted = stamps.map(steps);
    expect([...sorted].sort((a, b) => a - b)).toEqual(sorted);
    let reached = 0;
    for (const it of [...stamps].sort((a, b) => away(a) - away(b))) {
        expect(away(it)).toBeLessThanOrEqual(reached + 0.01);
        reached = Math.max(reached, away(it) + steps(it));
    }
    expect(reached).toBeGreaterThan(2.6 * 2.5 * 32);
});

test("a lamp post is a thin line with its lamp at the end", () => {
    const stamps = shadowsOf(thing(0.4, [4]));
    const post = stamps.filter((it) => it.scale.x < 0.5);
    const lamp = stamps.filter((it) => it.scale.x >= 0.5);
    expect(Math.min(...post.map(away))).toBeCloseTo(0);
    expect(Math.max(...post.map((it) => away(it) + steps(it)))).toBeGreaterThan(4 * 2.5 * 32);
    // half a pixel of its picture for each pixel on the screen: a thin one
    for (const it of post) expect(it.scale.x * 60).toBeLessThan(0.8 * 32);
    expect(lamp).toHaveLength(1);
    expect(away(lamp[0])).toBeCloseTo(3.5 * 2.5 * 32);
});

test("what stands in a house throws none", () => {
    const wide = { min: v2.create(-6, -6), max: v2.create(6, 6) };
    const house = {
        active: true,
        layer: 0,
        ceilingDead: false,
        imgs: [{
            isCeiling: true,
            sprite: {
                x: 600,
                y: 250,
                width: 300,
                height: 300,
                rotation: 0,
                scale: { x: 1, y: 1 },
                texture: slice().texture,
            },
        }],
        ceiling: { fadeAlpha: 1, zoomRegions: [{ zoomIn: collider.createAabb(wide.min, wide.max) }] },
    };
    const roof = shadowsOf(thing(1, [], { active: false }), [house]);
    expect(roof.length).toBeGreaterThan(0);
    expect(shadowsOf(thing(2.2, [2]), [house])).toHaveLength(roof.length);
    expect(shadowsOf(thing(2.2, [2], { pos: v2.create(9, 1) }), [house]).length).toBeGreaterThan(roof.length);
});

test("outlines are made once, and again when the graphics card has been away", () => {
    let made = 0;
    const renderer = { type: 1, CONTEXT_UID: 1, render: () => made++ };
    const outlines = new Silhouettes(renderer as never);
    const picture = new PIXI.Texture(new PIXI.BaseTexture(undefined, { width: 64, height: 32 }));
    picture.baseTexture.valid = picture.valid = true;
    const here = vi.spyOn(sheets, "here").mockReturnValue(true);

    const first = outlines.get(picture);
    expect([first.width, first.height]).toEqual([16, 8]);
    expect(outlines.get(picture)).toBe(first);
    expect(made).toBe(1);

    // the pictures themselves come back bit by bit: until then there is nothing to make an outline of
    renderer.CONTEXT_UID = 2;
    here.mockReturnValue(false);
    expect(outlines.get(picture).width).toBeLessThanOrEqual(1);
    expect(made).toBe(1);
    here.mockReturnValue(true);
    const second = outlines.get(picture);
    expect(second).not.toBe(first);
    expect(second.width).toBe(16);
    expect(outlines.get(picture)).toBe(second);
    expect(made).toBe(2);
    here.mockRestore();
});
