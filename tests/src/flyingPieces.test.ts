import * as fs from "node:fs";
import * as path from "node:path";
import { afterAll, afterEach, expect, test, vi } from "vitest";
import type { Camera } from "../../client/src/camera.ts";
import type { Map as GameMap } from "../../client/src/map.ts";
import type { ParticleBarn } from "../../client/src/objects/particles.ts";
import type { Renderer } from "../../client/src/renderer.ts";
import { Game } from "../../server/src/game/game.ts";
import type { MapDefs } from "../../shared/defs/mapDefs.ts";
import { MapObjectDefs } from "../../shared/defs/register.ts";
import { TeamMode } from "../../shared/gameConfig.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";

//
// What flies when something breaks on the snow maps: every piece is a film of a 3D model that tumbles,
// throws a shadow, lands and stays for a moment (client/src/objects/bits.ts).
//

const low = vi.hoisted(() => ({ enabled: false }));
vi.mock("../../client/src/perfMode.ts", () => ({ perfMode: low }));
vi.mock("../../client/src/device.ts", () => ({ device: { mobile: false, screenWidth: 1280, screenHeight: 720 } }));
vi.mock("../../client/src/sdk/sdk.ts", () => ({ SDK: { disableBloodParticles: () => false } }));
// the sheets with the big pictures: there, or still on their way
const sheets = vi.hoisted(() => ({ there: true }));
vi.mock("../../client/src/bigPictures.ts", () => {
    const picture = (size: number) => ({ valid: size > 0, width: size, height: size, on() {}, once() {}, off() {} });
    const [bits, others, missing] = [picture(1216), picture(4096), picture(0)];
    return { bigPicture: (name: string) => (!sheets.there ? missing : name === "bits" ? bits : others) };
});

/** something to paint on that forgets it at once */
class Canvas {
    width = 1;
    height = 1;
    getContext() {
        const nothing: object = new Proxy(() => nothing, { get: () => nothing, set: () => true, apply: () => nothing });
        return nothing;
    }
}

vi.stubGlobal("HTMLCanvasElement", Canvas);
vi.stubGlobal("document", { createElement: () => new Canvas(), baseURI: "http://game.test/" });
vi.stubGlobal("location", new URL("http://game.test/"));
// (the small flat ones never come)
const picture = class {};
vi.stubGlobal("HTMLImageElement", picture);
vi.stubGlobal("Image", picture);
const { LOOKS } = await import("../../client/src/objects/bits.ts");
const { BITS, SHEET } = await import("../../client/src/objects/bitSheet.ts");
const particles = await import("../../client/src/objects/particles.ts");

const { barnOf, camera } = {
    camera: {
        m_pixels: (units: number) => units,
        m_pointToScreen: (pos: Vec2) => v2.create(pos.x * 16, -pos.y * 16),
    } as unknown as Camera,
    /** the particles of a match on a map with real snow, or on another one */
    barnOf(snowFx: boolean) {
        const drawn: { obj: unknown; zOrd: number }[] = [];
        const renderer = {
            addPIXIObj: (obj: { parent: unknown }, _: number, zOrd: number) => {
                obj.parent = {};
                drawn.push({ obj, zOrd });
            },
        };
        const barn = new particles.ParticleBarn(renderer as unknown as Renderer);
        barn.onMapLoad({ getMapDef: () => ({ biome: { valueAdjust: 1, snowFx } }) } as unknown as GameMap);
        /** where it is drawn now */
        const height = (obj: unknown) => drawn.findLast((it) => it.obj === obj)?.zOrd;
        const flying = () => barn.particles.filter((it) => it.active);
        return { barn, height, flying };
    },
};
type Shadowed = { shadow: { visible: boolean; position: Vec2 } };
/** the shadow of a piece, and how far away from it that is, in units */
const shadowOf = (p: ParticleBarn["particles"][number]) => {
    const { shadow } = p.flight as unknown as Shadowed;
    return { ...shadow, shown: shadow.visible, away: v2.distance(shadow.position, p.sprite.position) / 16 };
};
const step = (barn: ParticleBarn, seconds: number) => {
    for (let t = 0; t < seconds - 1e-6; t += 1 / 60) barn.m_update(1 / 60, camera);
};

afterEach(() => {
    low.enabled = false;
    sheets.there = true;
    vi.restoreAllMocks();
});
afterAll(() => {
    vi.unstubAllGlobals();
});

test("whatever breaks on the snow maps bursts into real pieces", () => {
    const flat = new Map<string, string>();
    const real = (names: string | string[] | undefined, of: string) => {
        for (const name of [names ?? []].flat()) if (!LOOKS[name]) flat.set(name, of);
    };
    const breaks = (type: string) => {
        const def = MapObjectDefs.typeToDef(type, "obstacle");
        real(def.hitParticle, type);
        if (def.destructible) real(def.explodeParticle, type);
        real(def.button?.useParticle, type);
    };
    for (const mapName of ["prismfall", "northpole", "holiday"] as (keyof typeof MapDefs)[]) {
        const { map } = new Game(`pieces ${mapName}`, { mapName, teamMode: TeamMode.Solo });
        for (const type of new Set(map.obstacles.map((it) => it.type))) breaks(type);
        for (const { type } of map.buildings) {
            real(MapObjectDefs.typeToDef(type, "building").ceiling.destroy?.particle, type);
        }
    }
    // what comes from the sky, and what is in it
    for (const type of ["airdrop_crate_holiday_01", "airdrop_crate_holiday_02", "prism_airdrop_legendary"]) {
        breaks(type);
        breaks(MapObjectDefs.typeToDef(type, "obstacle").destroyType!);
    }
    expect([...flat]).toEqual([]);
});

test("every look stands for a particle of the game, and so does what flies along with it", () => {
    const { barn } = barnOf(true);
    for (const [type, look] of Object.entries(LOOKS)) {
        for (const name of [type, ...(look.rest ?? []).map(([rest]) => rest)]) {
            expect(() => barn.addParticle(name, 0, v2.create(0, 0), v2.create(1, 0)), `${name}, of ${type}`).not
                .toThrow();
        }
        for (const kind of look.kinds) expect(BITS[kind]?.length, kind).toBeGreaterThan(0);
    }
});

test("all pictures are on the sheet, each in a place of its own", () => {
    // (the size is in the first bytes of the file)
    const sizeOf = (url: string) => {
        const file = fs.readFileSync(path.join(import.meta.dirname, "../../client/public", url));
        expect(file.toString("latin1", 12, 16)).toBe("VP8X");
        return [file.readUIntLE(24, 3) + 1, file.readUIntLE(27, 3) + 1];
    };
    const [width, height] = sizeOf(SHEET.url);
    expect(sizeOf(SHEET.low)).toEqual([width / 2, height / 2]);

    const strips = Object.values(BITS).flat();
    for (const { x, y, w, h, count, units } of strips) {
        expect(x + w * count).toBeLessThanOrEqual(width);
        expect(y + h).toBeLessThanOrEqual(height);
        // as sharp as each other
        expect(w / units).toBeCloseTo(52, -1);
    }
    for (const a of strips) {
        for (const b of strips) {
            if (a === b) continue;
            const apart = a.x + a.w * a.count <= b.x || b.x + b.w * b.count <= a.x || a.y + a.h <= b.y
                || b.y + b.h <= a.y;
            expect(apart, `${JSON.stringify(a)} ${JSON.stringify(b)}`).toBe(true);
        }
    }
});

test("a board turns over in the air, comes down, slides a little and lies there under the loot", () => {
    const { barn, height } = barnOf(true);
    const board = barn.addParticle("woodPlank", 0, v2.create(100, 100), v2.create(8, 0));
    expect(board.sprite.visible).toBe(false);
    const { life } = board;

    // in the air: over everybody's heads, its shadow far from it, another picture every moment
    const seen = new Set<unknown>();
    let highest = 0;
    for (let i = 0; i < Math.floor(life * 0.4 * 60); i++) {
        step(barn, 1 / 60);
        seen.add(board.sprite.texture);
        highest = Math.max(highest, shadowOf(board).away);
    }
    expect(board.sprite.visible).toBe(true);
    expect(seen.size).toBeGreaterThanOrEqual(5);
    expect(highest).toBeGreaterThan(1);
    expect(height(board.sprite)).toBe(20);

    // on the ground: next to its shadow, below the loot (13), and it stays where it is
    step(barn, life * 0.3);
    const lies = v2.copy(board.pos);
    const picture = board.sprite.texture;
    expect(height(board.sprite)).toBeLessThan(13);
    expect(shadowOf(board).away).toBeLessThan(0.15);
    step(barn, life * 0.12);
    expect(v2.distance(board.pos, lies)).toBeLessThan(0.1);
    expect(board.sprite.texture).toBe(picture);
    expect(board.sprite.alpha).toBeGreaterThan(0.5);
    expect(board.pos.x).toBeGreaterThan(101);

    // and it is gone, shadow and all
    step(barn, life * 0.25);
    expect(board.active).toBe(false);
    expect(board.sprite.visible).toBe(false);
    expect(shadowOf(board).shown).toBe(false);
});

test("a piece that has flown can be anything else the next time", () => {
    const { barn, height } = barnOf(true);
    const board = barn.addParticle("woodPlank", 0, v2.create(100, 100), v2.create(8, 0));
    step(barn, board.life + 0.1);
    const puff = barn.addParticle("woodDust", 0, v2.create(100, 100), v2.create(1, 0));
    // (the same object, in use again)
    expect(puff).toBe(board);
    step(barn, 1 / 60);
    expect(puff.flight?.active).toBe(false);
    expect(shadowOf(puff).shown).toBe(false);
    // dust stays under everybody's feet
    expect(height(puff.sprite)).toBeLessThan(10);
});

test("until the sheet is there, and on the other maps, the flat ones fly", () => {
    sheets.there = false;
    const snow = barnOf(true);
    const early = snow.barn.addParticle("woodPlank", 0, v2.create(0, 0), v2.create(8, 0));
    step(snow.barn, 0.1);
    expect(early.flight?.active).toBe(false);
    expect(early.sprite.visible).toBe(true);

    sheets.there = true;
    const grass = barnOf(false);
    const flat = grass.barn.addParticle("woodPlank", 0, v2.create(0, 0), v2.create(8, 0));
    step(grass.barn, 0.1);
    expect(flat.flight).toBe(null);
    expect(flat.sprite.visible).toBe(true);
    // and nothing else flies along
    const before = grass.flying().length;
    grass.barn.addRest("woodPlank", 0, v2.create(0, 0), v2.create(1, 1));
    expect(grass.flying().length).toBe(before);
    expect(grass.barn.startOf(v2.create(3, 4), v2.create(1, 1), v2.create(5, 5))).toEqual(v2.create(3, 4));
});

test("the pieces come from all over what burst, and never from outside of it", () => {
    const { barn } = barnOf(true);
    const from = Array.from({ length: 200 }, () => barn.startOf(v2.create(50, 50), v2.create(4, 1), v2.randomUnit(10)));
    expect(Math.max(...from.map((at) => Math.abs(at.x - 50)))).toBeGreaterThan(2);
    for (const at of from) {
        expect(Math.abs(at.x - 50)).toBeLessThanOrEqual(4);
        expect(Math.abs(at.y - 50)).toBeLessThanOrEqual(1);
    }
});

test("performance mode: fewer crumbs and no shadows", () => {
    const count = () => {
        const { barn, flying } = barnOf(true);
        barn.addRest("woodPlank", 0, v2.create(0, 0), v2.create(1, 1));
        const all = flying();
        step(barn, 0.2);
        return { all: all.length, shadows: all.filter((it) => it.flight?.active && shadowOf(it).shown).length };
    };
    const full = count();
    expect(full.all).toBe(9);
    expect(full.shadows).toBe(6);
    low.enabled = true;
    expect(count()).toEqual({ all: 3, shadows: 0 });
});
