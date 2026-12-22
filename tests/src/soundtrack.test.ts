import { afterEach, beforeEach, expect, test, vi } from "vitest";
import type { Mood, Soundtrack } from "../../client/src/soundtrack.ts";

/** a sound device that only remembers what it was told */
const { ctx, sources } = vi.hoisted(() => {
    interface Source {
        file: string;
        at: number;
        gain: Gain | null;
        stopped: boolean;
    }
    interface Gain {
        file: string;
        to: number;
        gain: object;
        connect(): void;
        disconnect(): void;
    }
    const sources: Source[] = [];
    const ctx = {
        currentTime: 0,
        createGain() {
            const node: Gain = {
                file: "",
                to: 0,
                gain: {
                    setValueAtTime: (to: number) => (node.to = to),
                    setTargetAtTime: (to: number) => (node.to = to),
                    cancelScheduledValues() {},
                },
                connect() {},
                disconnect() {},
            };
            return node;
        },
        createBufferSource() {
            const source = { file: "", at: 0, gain: null, stopped: false } as Source;
            sources.push(source);
            return {
                set buffer(b: { file: string }) {
                    source.file = b.file;
                },
                connect: (gain: Gain) => (source.gain = gain),
                disconnect() {},
                start: (at: number) => (source.at = at),
                stop: () => (source.stopped = true),
            };
        },
        decodeAudioData: (file: string, done: (b: object) => void) => done({ file, duration: 24 }),
    };
    return { ctx, sources };
});
vi.mock("../../client/src/device.ts", () => ({ device: { mobile: false } }));
vi.mock("../../client/src/lib/createJS.ts", () => ({ CreateJS: { Sound: { ctx, masterGainNode: {} } } }));

const page = { hidden: false, changed: () => {}, addEventListener: (_: string, fn: () => void) => (page.changed = fn) };
let loaded: string[] = [];
let music: Soundtrack;

beforeEach(async () => {
    ctx.currentTime = 0;
    sources.length = 0;
    loaded = [];
    page.hidden = false;
    vi.stubGlobal("document", page);
    vi.stubGlobal("fetch", async (url: string) => {
        const file = url.replace(/^.*\/|\.mp3$/g, "");
        loaded.push(file);
        return { ok: true, arrayBuffer: async () => file };
    });
    const { Soundtrack } = await import("../../client/src/soundtrack.ts");
    music = new Soundtrack({ baseVolume: 0.5, musicVolume: 1 } as any);
    music.enabled = true;
});
afterEach(() => vi.unstubAllGlobals());

const quiet: Mood = { flight: "", boss: 0, alive: 50, shots: false, below: false, results: false };
async function play(seconds: number, mood: Partial<Mood> | null) {
    for (let t = 0; t < seconds; t += 0.1) {
        ctx.currentTime += 0.1;
        music.update(0.1, mood && { ...quiet, ...mood });
        await new Promise<void>((next) => setImmediate(next));
    }
}
const heard = () => sources.filter((s) => !s.stopped && s.gain!.to > 0).map((s) => s.file).sort();
const running = () => sources.filter((s) => !s.stopped).map((s) => s.file).sort();

test("the music follows a match from the menu to the victory", async () => {
    await play(1, null);
    expect(heard()).toEqual(["menu"]);

    music.reset();
    await play(4, { flight: "ride" });
    expect(heard()).toEqual(["flight_1"]);
    await play(1, { flight: "fall" });
    expect(heard()).toEqual(["flight_1", "flight_2"]);
    // both layers run in step from the start: the drums only have to be faded in
    const [first, second] = sources.filter((s) => s.file.startsWith("flight"));
    expect(first.at).toBe(second.at);

    // nothing but the island while you look for loot
    await play(3, {});
    expect(heard()).toEqual([]);
    await play(60, {});
    expect(running()).toEqual([]);

    await play(1, { boss: 0.5 });
    expect(heard()).toEqual(["boss_1"]);
    await play(1, { boss: 1 });
    expect(heard()).toEqual(["boss_1", "boss_2"]);
    await play(7, {});
    expect(heard()).toEqual([]);

    // the last ten: a clock, and a fight as soon as somebody shoots
    await play(2, { alive: 10 });
    expect(heard()).toEqual(["final_1"]);
    await play(0.2, { alive: 9, shots: true });
    expect(heard()).toEqual(["final_1", "final_2"]);
    await play(8, { alive: 6 });
    expect(heard()).toEqual(["final_1"]);
    await play(1, { alive: 2 });
    expect(heard()).toEqual(["final_1", "final_2"]);

    expect(music.end(true)).toBe(true);
    await play(1, { alive: 1, results: true });
    expect(heard()).toEqual(["victory"]);
    // once is enough
    await play(40, { alive: 1, results: true });
    expect(sources.filter((s) => s.file === "victory").length).toBe(1);

    music.reset();
    await play(10, null);
    expect(heard()).toEqual(["menu"]);
    expect(running()).toEqual(["menu"]);
});

test("a few notes for whoever is out, and the match's music for those who go on watching", async () => {
    await play(1, { alive: 9 });
    await play(1, { alive: 30 });
    expect(music.end(false)).toBe(true);
    await play(1, { alive: 30, results: true });
    expect(heard()).toEqual(["defeat"]);
    await play(1, { alive: 30, boss: 1 });
    expect(heard()).toEqual(["boss_1", "boss_2"]);
});

test("without its music a victory keeps the game's fanfare", async () => {
    await play(1, { alive: 30 });
    expect(music.end(true)).toBe(false);
    await play(2, { alive: 1, results: true });
    expect(heard()).toEqual([]);
});

test("small matches have no last circle, other maps no music", async () => {
    await play(3, { alive: 12 });
    await play(3, { alive: 5, shots: true });
    expect(heard()).toEqual([]);

    music.enabled = false;
    loaded = [];
    await play(3, { flight: "ride" });
    expect(loaded).toEqual([]);
    expect(heard()).toEqual([]);
});

test("it is quiet while nobody looks at the page", async () => {
    await play(1, { boss: 1 });
    page.hidden = true;
    page.changed();
    expect(heard()).toEqual([]);
    page.hidden = false;
    page.changed();
    expect(heard()).toEqual(["boss_1", "boss_2"]);
});

test("music that is not needed any more leaves the memory", async () => {
    await play(4, { flight: "ride" });
    await play(100, {});
    loaded = [];
    await play(1, { flight: "ride" });
    expect(loaded).toEqual(["flight_1", "flight_2"]);
});
