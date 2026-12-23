import { readFileSync } from "node:fs";
import { describe, expect, test } from "vitest";
import {
    assemble,
    completeNet,
    type Material,
    type PeopleFile,
    readPeople,
    refineNet,
} from "../../client/src/people/meshes.ts";
import {
    BONE_COUNT,
    BONE_FLOATS,
    BONES,
    HAND_Z,
    Mode,
    newStance,
    poseFigure,
    tipped,
} from "../../client/src/people/pose.ts";
import { TILT } from "../../client/src/people/shaders.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { ItemStatus, loadout } from "../../shared/utils/loadout.ts";

const root = new URL("../../client/", import.meta.url);
const raw = readFileSync(new URL("public/img/prismfall/people.bin", root));
const file: PeopleFile = readPeople(raw.buffer.slice(raw.byteOffset, raw.byteOffset + raw.byteLength) as ArrayBuffer);
const patterns = JSON.parse(readFileSync(new URL("src/people/patterns.json", root), "utf8")) as string[];
const figures = Object.entries(file.head.figures);
const nothing: ReadonlySet<string> = new Set();

/** a net the way people_kit.py writes one: rings of points, then the points that close its ends */
function net(rings: number[][][], { start = 0, end = 0, loop = 0 } = {}) {
    const pts = rings.flat();
    const middle = (r: number[][]) => [0, 1, 2].map((k) => r.reduce((sum, p) => sum + p[k], 0) / r.length);
    if (start === 1) pts.push(middle(rings[0]));
    if (end === 1) pts.push(middle(rings[rings.length - 1]));
    const sides = Math.max(...rings.map((r) => r.length));
    return {
        row: [sides, rings.length, start, end, loop, 16, 0, 0, pts.length] as Parameters<typeof completeNet>[0],
        points: Int16Array.from(pts.flat()),
        count: pts.length,
    };
}
const ring = (n: number, r: number, z: number, way = 1) =>
    Array.from({ length: n }, (_, i) => {
        const a = (way * i * Math.PI * 2) / n;
        return [Math.round(Math.cos(a) * r), Math.round(Math.sin(a) * r), z];
    });

/** the space that a skin of triangles encloses: more than none when it is right side out */
function volume(skin: ReturnType<typeof completeNet>, points: Int16Array) {
    let sum = 0;
    const at = (i: number) => [0, 1, 2].map((k) => points[skin.from[i] * 3 + k]);
    for (let i = 0; i < skin.index.length; i += 3) {
        const [a, b, c] = [0, 1, 2].map((k) => at(skin.index[i + k]));
        sum += a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2])
            + a[2] * (b[0] * c[1] - b[1] * c[0]);
    }
    return sum / 6;
}

describe("the figures' file", () => {
    test("knows the same bones as the game", () => {
        expect(file.head.bones).toEqual([...BONES]);
    });

    test("only names patterns that are on the sheet of patterns", () => {
        const used = new Set(file.head.materials.map((m) => m.p).filter((p) => p));
        expect([...used].filter((p) => !patterns.includes(p!))).toEqual([]);
        // the sheet is one column of square tiles
        const png = readFileSync(new URL("public/img/prismfall/people-patterns.png", root));
        const [width, height] = [png.readUInt32BE(16), png.readUInt32BE(20)];
        expect(height / width).toBe(patterns.length);
    });

    test("says for every figure how much room it takes", () => {
        for (const [name, figure] of figures) {
            expect(figure.span, name).toHaveLength(3);
            for (const s of figure.span) {
                expect(s, name).toBeGreaterThan(0);
                expect(s, name).toBeLessThan(4);
            }
        }
    });

    test("has a character for every skin that is not a disguise", () => {
        const without = GameObjectDefs.getAllTypes().filter((type) => {
            const def = GameObjectDefs.typeToDefSafe(type);
            if (def?.type !== "outfit" || def.obstacleType || def.ghillie) return false;
            return !(type in file.head.figures);
        });
        expect(without).toEqual([]);
    });

    test("has every level of helmet, vest and backpack", () => {
        for (const kind of ["helmet", "chest", "backpack"]) {
            for (let level = 1; level <= 4; level++) expect(file.head.figures).toHaveProperty(`${kind}0${level}`);
        }
    });

    test("gives every character hands over the weapon, legs, and a face or a mask", () => {
        for (const [name, figure] of figures) {
            if (!name.startsWith("outfit")) continue;
            const on = (bone: string) => figure.parts.filter((p) => file.head.bones[p[1]] === bone);
            for (const side of ["L", "R"]) {
                expect(on(`hand${side}`).some((p) => p[4] === 1), `${name} fingers ${side}`).toBe(true);
                expect(on(`foot${side}`).length, `${name} foot ${side}`).toBeGreaterThan(0);
            }
            expect(on("head").length + on("eyes").length, `${name} head`).toBeGreaterThan(1);
        }
    });

    test("is not worth more than a few pictures", () => {
        expect(raw.byteLength).toBeLessThan(2.5e6);
    });

    test("is refused when it is something else", () => {
        expect(() => readPeople(new ArrayBuffer(4))).toThrow("not a file of figures");
        expect(() => readPeople(new TextEncoder().encode("<!doctype html>").buffer as ArrayBuffer)).toThrow();
    });
});

describe("a net", () => {
    test("becomes a closed skin that is right side out, whichever way round it was drawn", () => {
        for (const way of [1, -1]) {
            const { row, points } = net([ring(8, 100, 0, way), ring(8, 100, 200, way)], { start: 1, end: 1 });
            for (const seam of [false, true]) {
                const skin = completeNet(row, points, 1, seam);
                // eight sides of two triangles, and eight for each end
                expect(skin.index.length / 3).toBe(8 * 2 + 8 * 2);
                const full = Math.PI * 100 ** 2 * 200;
                expect(volume(skin, points) / full).toBeGreaterThan(0.85);
                expect(volume(skin, points) / full).toBeLessThan(1.001);
                // the normals point away from the axis
                for (let i = 0; i < 8; i++) {
                    const p = skin.from[i] * 3;
                    expect(skin.normal[i * 3] * points[p] + skin.normal[i * 3 + 1] * points[p + 1]).toBeGreaterThan(0);
                }
            }
        }
    });

    test("closes its pattern where it starts", () => {
        const { row, points, count } = net([ring(6, 50, 0), ring(6, 50, 100)]);
        const skin = completeNet(row, points, 1, true);
        expect(skin.count).toBe(count + 2);
        // the last point of a ring is the first one again, one turn of the pattern further
        expect(skin.from[6]).toBe(skin.from[0]);
        expect([skin.uv[0], skin.uv[12]]).toEqual([0, 1]);
        // without a pattern nothing is there twice
        expect(completeNet(row, points, 1, false).count).toBe(count);
    });

    test("may end in points, or run back into itself", () => {
        const ball = net([[[0, 0, -100]], ring(8, 80, -50), ring(8, 80, 50), [[0, 0, 100]]], { start: 2, end: 2 });
        expect(volume(completeNet(ball.row, ball.points, 1, true), ball.points)).toBeGreaterThan(0);
        const tyre = net(
            Array.from({ length: 10 }, (_, i) => {
                const a = (i * Math.PI * 2) / 10;
                return ring(6, 20, 0).map(([x, y]) => [
                    Math.round(Math.cos(a) * (100 + x)),
                    Math.round(Math.sin(a) * (100 + x)),
                    y,
                ]);
            }),
            { loop: 1 },
        );
        const skin = completeNet(tyre.row, tyre.points, 1, true);
        expect(skin.index.length / 3).toBe(10 * 6 * 2);
        expect(volume(skin, tyre.points)).toBeGreaterThan(0);
    });

    test("says so when points are missing", () => {
        const { row, points } = net([ring(6, 50, 0), ring(6, 50, 100)]);
        row[8] = 11;
        expect(() => completeNet(row, points, 1, false)).toThrow("a net of 12 points has 11");
    });
});

describe("a net for close-ups", () => {
    /** edges that do not belong to exactly two triangles, once each way */
    const holes = (skin: ReturnType<typeof completeNet>) => {
        const edges = new Map<string, number>();
        for (let i = 0; i < skin.index.length; i += 3) {
            const t = [0, 1, 2].map((k) => skin.from[skin.index[i + k]]);
            for (const [a, b] of [[t[0], t[1]], [t[1], t[2]], [t[2], t[0]]]) {
                const key = a < b ? `${a} ${b}` : `${b} ${a}`;
                edges.set(key, (edges.get(key) ?? 0) + (a < b ? 1 : 100));
            }
        }
        return [...edges.values()].filter((n) => n !== 101).length;
    };
    const fine = (n: ReturnType<typeof net>, soft: Uint8Array | null = null) =>
        refineNet(n.row, n.points, new Uint8Array(n.count).fill(200), soft);

    test("is rounder than the one it was made from, and still closed and right side out", () => {
        const shapes = {
            tin: net([ring(8, 1000, 0), ring(8, 1000, 1500), ring(8, 1000, 3000)], { start: 1, end: 1 }),
            ball: net([[[0, 0, -1000]], ring(8, 860, -500), ring(8, 860, 500), [[0, 0, 1000]]], { start: 2, end: 2 }),
            tyre: net(
                Array.from({ length: 10 }, (_, i) => {
                    const a = (i * Math.PI * 2) / 10;
                    return ring(6, 300, 0).map(([x, y]) => [
                        Math.round(Math.cos(a) * (1000 + x)),
                        Math.round(Math.sin(a) * (1000 + x)),
                        y,
                    ]);
                }),
                { loop: 1 },
            ),
        };
        for (const [name, coarse] of Object.entries(shapes)) {
            const f = fine(coarse);
            const skin = completeNet(f.row, f.points, 1, false);
            const rough = completeNet(coarse.row, coarse.points, 1, false);
            expect(holes(rough), name).toBe(0);
            expect(holes(skin), name).toBe(0);
            expect(skin.index.length / rough.index.length, name).toBeGreaterThan(2);
            expect(volume(skin, f.points), name).toBeGreaterThan(volume(rough, coarse.points));
        }
        // a round tin: the new points lie on the circle, not on the flat sides between the old ones
        const tin = fine(shapes.tin);
        for (let s = 0; s < 16; s++) {
            expect(Math.hypot(tin.points[s * 3], tin.points[s * 3 + 1])).toBeGreaterThan(960);
            expect(Math.hypot(tin.points[s * 3], tin.points[s * 3 + 1])).toBeLessThan(1010);
        }
    });

    test("keeps the light and the bones of the points it had, and has something between them for the rest", () => {
        const n = net([ring(6, 500, 0), ring(6, 500, 900)]);
        const lights = Uint8Array.from({ length: n.count }, (_, i) => (i < 6 ? 40 : 240));
        const soft = Uint8Array.from({ length: n.count }, (_, i) => (i < 6 ? 0 : 255));
        const f = refineNet(n.row, n.points, lights, soft);
        const total = f.points.length / 3;
        expect(f.row.slice(0, 2)).toEqual([12, 3]);
        expect([f.lights.length, f.soft!.length]).toEqual([total, total]);
        expect([...f.lights.subarray(0, 12)]).toEqual(Array(12).fill(40));
        expect([...f.lights.subarray(12, 24)]).toEqual(Array(12).fill(140));
        expect([...f.lights.subarray(24, 36)]).toEqual(Array(12).fill(240));
        expect(f.soft![0]).toBe(0);
        expect(f.soft![35]).toBe(255);
    });

    test("leaves flat faces flat", () => {
        const n = net([ring(4, 500, 0), ring(4, 500, 900)], { start: 1, end: 1 });
        n.row[6] = 1;
        const f = fine(n);
        expect(f.points).toEqual(n.points);
        expect(f.row[0]).toBe(4);
    });

    test("gives every skin about four times as many triangles, on the same bones", () => {
        for (const name of ["outfitBase", "outfitFrostGolem", "outfitJester"]) {
            const rough = assemble(file, [{ figure: name }], nothing, () => 0);
            const close = assemble(file, [{ figure: name }], nothing, () => 0, true);
            const more = close.index.length / rough.index.length;
            expect(more, name).toBeGreaterThan(name === "outfitFrostGolem" ? 1.5 : 3);
            expect(more, name).toBeLessThan(4.5);
            const bones = (m: typeof rough) => {
                const bytes = new Uint8Array(m.vertices);
                return [...new Set(Array.from({ length: m.count }, (_, i) => bytes[i * 24 + 12]))].sort();
            };
            expect(bones(close), name).toEqual(bones(rough));
        }
    });
});

describe("what somebody wears", () => {
    const paints = (seen: Material[]) => (m: Material) => (seen.push(m), 0);

    test("is one model: legs first, then what is under the weapon, then the fingers and the head", () => {
        const model = assemble(file, [{ figure: "outfitBase" }, { figure: "helmet03" }], nothing, () => 7);
        expect(model.legs).toBeGreaterThan(0);
        expect(model.over).toBeGreaterThan(0);
        expect(model.legs + model.under + model.over).toBe(model.index.length);
        expect(Math.max(...model.index)).toBe(model.count - 1);
        // the last triangles hang on the hands and the head
        const bones = new Uint8Array(model.vertices);
        const names = new Set<string>();
        for (let i = model.legs + model.under; i < model.index.length; i++) {
            names.add(BONES[bones[model.index[i] * 24 + 12]]);
        }
        expect([...names].sort()).toEqual(["brows", "eyes", "glint", "handL", "handR", "head", "mouth", "smile"]);
    });

    test("takes other colours where the model has a name for them, and only there", () => {
        const plain: Material[] = [];
        const dyed: Material[] = [];
        assemble(file, [{ figure: "outfitBase" }], nothing, paints(plain));
        assemble(file, [{ figure: "outfitBase", colors: { main: 0x0012ab } }], nothing, paints(dyed));
        expect(dyed).toHaveLength(plain.length);
        let changed = 0;
        for (let i = 0; i < plain.length; i++) {
            if (plain[i].n === "main") {
                expect(dyed[i].c).toBe("#0012ab");
                changed++;
            } else expect(dyed[i]).toEqual(plain[i]);
        }
        expect(changed).toBeGreaterThan(0);
        // and the file itself keeps its colours
        expect(file.head.materials.some((m) => m.c === "#0012ab")).toBe(false);
    });

    test("leaves out what a helmet covers", () => {
        const all = assemble(file, [{ figure: "outfitBase" }], nothing, () => 0);
        const bald = assemble(file, [{ figure: "outfitBase" }], new Set(["hair", "hat"]), () => 0);
        expect(bald.count).toBeLessThan(all.count);
    });

    test("fits into one model for every skin with everything on", () => {
        for (const [name] of figures) {
            if (!name.startsWith("outfit")) continue;
            const model = assemble(
                file,
                [{ figure: name }, { figure: "helmet04" }, { figure: "chest04" }, { figure: "backpack04" }],
                nothing,
                () => 0,
            );
            expect(model.count, name).toBeLessThan(65536);
        }
    });

    test("does not mind something the file does not have", () => {
        expect(assemble(file, [{ figure: "outfitNobody" }], nothing, () => 0).count).toBe(0);
    });
});

describe("a pose", () => {
    const bone = (out: Float32Array, name: (typeof BONES)[number]) => {
        const m = out.subarray(BONES.indexOf(name) * BONE_FLOATS, (BONES.indexOf(name) + 1) * BONE_FLOATS);
        return [m[3], m[7], m[11]];
    };

    test("puts the hands exactly where the game has them, wherever they are", () => {
        const out = new Float32Array(BONE_COUNT * BONE_FLOATS);
        for (const mode of [Mode.Stand, Mode.Ride, Mode.Hatch, Mode.Prone, Mode.Hang]) {
            for (const [ahead, left] of [[0.9, 0.7], [1.75, 0.3], [3.4, 0], [-0.2, 1.1], [0, 0]]) {
                const s = newStance();
                Object.assign(s, { mode, phase: 1.1, stride: 1, way: 0.7, crouch: 0.4, time: 3 });
                s.handL = [ahead, left, HAND_Z];
                s.handR = [ahead * 0.6, -left, HAND_Z];
                poseFigure(s, out);
                expect([...out].every(Number.isFinite), `mode ${mode}, hand at ${ahead}, ${left}`).toBe(true);
                bone(out, "handL").forEach((v, k) => expect(v).toBeCloseTo(s.handL[k], 4));
                bone(out, "handR").forEach((v, k) => expect(v).toBeCloseTo(s.handR[k], 4));
            }
        }
    });

    test("turns everything to where the figure looks", () => {
        const ahead = new Float32Array(BONE_COUNT * BONE_FLOATS);
        const left = new Float32Array(BONE_COUNT * BONE_FLOATS);
        poseFigure(newStance(), ahead);
        poseFigure(Object.assign(newStance(), { heading: Math.PI / 2 }), left);
        for (const name of ["handL", "armR", "footL", "torso"] as const) {
            const [x, y, z] = bone(ahead, name);
            const [u, v, w] = bone(left, name);
            expect(u).toBeCloseTo(-y, 5);
            expect(v).toBeCloseTo(x, 5);
            expect(w).toBeCloseTo(z, 5);
        }
    });

    test("does not depend on who was posed before", () => {
        const first = new Float32Array(BONE_COUNT * BONE_FLOATS);
        const again = new Float32Array(BONE_COUNT * BONE_FLOATS * 2);
        poseFigure(newStance(), first);
        poseFigure(Object.assign(newStance(), { mode: Mode.Prone, heading: 2, crouch: 1, blink: 1, eyes: 0.4 }), again);
        poseFigure(newStance(), again, BONE_COUNT * BONE_FLOATS);
        expect([...again.subarray(BONE_COUNT * BONE_FLOATS)]).toEqual([...first]);
    });

    test("lifts one foot after the other when walking, and none when standing", () => {
        const out = new Float32Array(BONE_COUNT * BONE_FLOATS);
        const heights = (stride: number) => {
            const seen = { L: 0, R: 0 };
            for (let i = 0; i < 24; i++) {
                poseFigure(Object.assign(newStance(), { stride, phase: (i / 24) * Math.PI * 2 }), out);
                const [l, r] = [bone(out, "footL")[2], bone(out, "footR")[2]];
                // never both in the air
                expect(Math.min(l, r)).toBeLessThan(0.18);
                seen.L = Math.max(seen.L, l);
                seen.R = Math.max(seen.R, r);
            }
            return seen;
        };
        const walk = heights(1);
        expect(walk.L).toBeGreaterThan(0.3);
        expect(walk.R).toBeGreaterThan(0.3);
        expect(heights(0).L).toBeCloseTo(0.15, 5);
    });
});

describe("standing in front of you in the Loadout", () => {
    const TIP = 0.62;
    const headings = Array.from({ length: 16 }, (_, i) => (i * Math.PI) / 8);
    const out = new Float32Array(BONE_COUNT * BONE_FLOATS);
    /** where a bone is on the screen, to the right and up */
    const seen = (name: (typeof BONES)[number]) => {
        const at = BONES.indexOf(name) * BONE_FLOATS;
        return [out[at + 3], out[at + 7] + TILT * (out[at + 11] - HAND_Z)];
    };

    test("hands stay on what they hold, whichever way it is turned", () => {
        for (const heading of headings) {
            const stance = { ...newStance(), heading, tip: TIP };
            stance.handL = [1.3, -0.2, HAND_Z];
            stance.handR = [0.4, -0.9, HAND_Z];
            poseFigure(stance, out);
            for (const [name, [x, y]] of [["handL", stance.handL], ["handR", stance.handR]] as const) {
                const [px, py] = seen(name);
                expect(px).toBeCloseTo(x * Math.cos(heading) - y * Math.sin(heading), 4);
                expect(py).toBeCloseTo(x * Math.sin(heading) + y * Math.cos(heading), 4);
            }
        }
    });

    test("the feet stay in one place when it turns", () => {
        const feet = headings.map((heading) => {
            poseFigure({ ...newStance(), heading, tip: TIP }, out);
            const [l, r] = [seen("footL"), seen("footR")];
            return [(l[0] + r[0]) / 2, (l[1] + r[1]) / 2 - tipped(TIP, heading).up];
        });
        for (const [x, y] of feet) {
            expect(Math.abs(x - feet[0][0])).toBeLessThan(0.08);
            expect(Math.abs(y - feet[0][1])).toBeLessThan(0.08);
        }
    });

    test("one sees more of them than from above", () => {
        const tall = [0, TIP].map((tip) => {
            poseFigure({ ...newStance(), heading: -Math.PI / 2, tip }, out);
            return seen("head")[1] - seen("footL")[1];
        });
        expect(tall[1]).toBeGreaterThan(tall[0] * 1.5);
    });
});

test("nothing is in the Loadout twice, even with everything unlocked", () => {
    const all = GameObjectDefs.getAllTypes().filter((type) => GameObjectDefs.typeToDef(type).type === "outfit");
    const items = loadout.getUserAvailableItems(
        all.map((type) => ({ type, source: "unlock_all", timeAcquired: 0, status: ItemStatus.Ackd })),
    ).map((item) => item.type);
    expect(new Set(items).size).toBe(items.length);
    expect(all.filter((type) => !items.includes(type))).toEqual([]);
});
