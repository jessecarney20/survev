import { afterAll, beforeAll, expect, test, vi } from "vitest";
import { CampScene } from "../../client/src/lobby/campScene.ts";

vi.mock("../../client/src/device.ts", () => ({ device: { mobile: true, screenWidth: 800, screenHeight: 400 } }));
vi.mock("../../client/src/aura/auraArt.ts", () => ({ AuraArt: class {} }));
// (the picture of the camp never comes)
vi.mock("../../client/src/sheets.ts", () => ({
    When: { First: 0 },
    sheets: { open: () => ({ valid: false, once() {}, on() {}, off() {} }) },
}));

/** something to paint on that forgets it at once */
class Canvas {
    width = 0;
    height = 0;
    getContext() {
        const nothing: object = new Proxy(() => nothing, { get: () => nothing, set: () => true, apply: () => nothing });
        return nothing;
    }
}

const frame = { x: 400, y: 200, unit: 40 };
const still = { x: 0, y: 0 };

beforeAll(() => {
    vi.stubGlobal("HTMLCanvasElement", Canvas);
    vi.stubGlobal("document", { createElement: () => new Canvas() });
});
afterAll(() => {
    vi.unstubAllGlobals();
});

/** how wide the largest thing is that would be drawn over the camp now, in units */
const largest = (scene: CampScene) =>
    Math.max(
        ...scene.front.children.filter((it) => it.visible).map((it) => (it as unknown as { width: number }).width),
    );

test.for(
    [
        ["they land after a hop", (scene: CampScene) => scene.land()],
        ["something is celebrated", (scene: CampScene) => scene.celebrate()],
    ] as const,
)("the screen does not flash when %s", ([, happens]) => {
    const scene = new CampScene(false, true);
    const update = () => scene.update(1 / 60, frame as Parameters<CampScene["update"]>[1], still, 0, 1);
    update();
    const before = scene.front.children.length;
    // (the camp is 34 units wide, the light of its fire 9)
    expect(largest(scene)).toBeLessThan(10);

    happens(scene);
    expect(scene.front.children.length).toBeGreaterThan(before);
    // whatever has just been made is drawn once before the next update
    expect(largest(scene)).toBeLessThan(10);

    update();
    expect(largest(scene)).toBeLessThan(10);
    expect(scene.front.children.slice(before).some((it) => it.visible)).toBe(true);
});
