import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Sheets } from "../../client/src/sheets.ts";

//
// The big pictures on their way to the graphics card: in which order they come, that nothing is
// drawn before all of it is there, and that a bad connection or a lost card only costs time.
//

// (a const enum is not there any more when the code runs)
const When = { First: 0, Now: 1, Late: 2 };

let now = 0;
/** how long a strip takes to go up */
let slow = 0;

class Bitmap {
    closed = false;
    constructor(readonly name: string, readonly width = 1024, readonly height = 1024) {}
    close() {
        this.closed = true;
    }
}

/** a graphics card that remembers what it was sent */
class Card {
    lost = false;
    strips: Array<{ name: string; from: number; rows: number }> = [];
    whole: string[] = [];
    /** what the picture for trying strips out looks like when it is read back */
    readBack = [0, 80, 140, 0];
    private skip = 0;
    TEXTURE_2D = 1;
    UNPACK_SKIP_ROWS = 2;
    createTexture = () => ({});
    createFramebuffer = () => ({});
    deleteFramebuffer() {}
    deleteTexture() {}
    bindTexture() {}
    bindFramebuffer() {}
    framebufferTexture2D() {}
    isContextLost = () => this.lost;
    readPixels(...args: unknown[]) {
        const out = args[6] as Uint8Array;
        this.readBack.forEach((red, row) => (out[row * 8] = red));
    }
    pixelStorei(what: number, value: number) {
        if (what === this.UNPACK_SKIP_ROWS) this.skip = value;
    }
    texImage2D(...args: unknown[]) {
        const picture = args.at(-1);
        if (!(picture instanceof Bitmap)) return;
        this.whole.push(picture.name);
        now += slow;
    }
    texSubImage2D(...args: unknown[]) {
        const picture = args.at(-1) as Bitmap;
        expect(picture.closed).toBe(false);
        const [, , , from, , rows] = args as number[];
        // the strip has to come out of the same rows of the picture that it goes into
        expect(this.skip).toBe(from);
        if (picture.name) this.strips.push({ name: picture.name, from, rows });
        now += slow;
    }
}

function screen(card = new Card(), version = 2) {
    const renderer = {
        type: 1,
        CONTEXT_UID: 1,
        gl: card,
        context: { webGLVersion: version },
        textureGC: { count: 7 },
        reset() {},
        texture: {
            initTexture(base: { _glTextures: Record<number, unknown> }) {
                return (base._glTextures[renderer.CONTEXT_UID] = { texture: {}, width: -1, height: -1 });
            },
            bind(base: { resource?: { upload: (...args: unknown[]) => boolean }; _glTextures?: any }) {
                if (!base.resource) return;
                const at = base._glTextures[renderer.CONTEXT_UID] ?? this.initTexture(base as never);
                base.resource.upload(renderer, base, at);
            },
        },
    };
    return renderer;
}

/** a server: the pictures it has been asked for, and what goes wrong with them */
let asked: string[] = [];
let broken = new Map<string, number>();
/** they stay on their way until they are let go */
let held: Map<string, () => void> | undefined;

const breathe = async () => {
    for (let i = 0; i < 12; i++) await Promise.resolve();
};

beforeEach(() => {
    now = 1000;
    slow = 0;
    asked = [];
    broken = new Map();
    held = undefined;
    vi.spyOn(performance, "now").mockImplementation(() => now);
    vi.spyOn(console, "log").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const arrives = async (url: string) => {
        asked.push(url);
        if (held) await new Promise<void>((resolve) => held!.set(url, resolve));
        const left = broken.get(url) ?? 0;
        broken.set(url, left - 1);
        if (left > 0) throw new Error("no connection");
    };
    vi.stubGlobal(
        "Blob",
        class Blob {
            constructor(readonly name: string) {}
        },
    );
    vi.stubGlobal(
        "ImageData",
        class ImageData {
            data = new Uint8ClampedArray(32);
        },
    );
    vi.stubGlobal("ImageBitmap", Bitmap);
    vi.stubGlobal(
        "Image",
        class Image {
            src = "";
            width = 1024;
            height = 1024;
            decode = () => arrives(this.src);
        },
    );
    vi.stubGlobal("createImageBitmap", async (from: { name?: string }) => new Bitmap(from.name ?? ""));
    vi.stubGlobal("fetch", async (url: string) => {
        await arrives(url);
        return { ok: true, blob: async () => new Blob(url as never) };
    });
});

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

/** so many frames of the game, 16 ms each */
async function frames(sheets: Sheets, count: number, share = 0.5) {
    for (let i = 0; i < count; i++) {
        now += 16;
        sheets.update(share);
        await breathe();
    }
}

describe("on the way", () => {
    test("nothing can be drawn before all of it is there", async () => {
        const card = new Card();
        const sheets = new Sheets();
        sheets.start(screen(card) as never);
        await frames(sheets, 2);
        const base = sheets.open("a.webp");
        await breathe();
        slow = 20;
        const seen: boolean[] = [];
        for (let i = 0; i < 6; i++) {
            await frames(sheets, 1);
            seen.push(base.valid);
        }
        expect(card.strips).toEqual([0, 256, 512, 768].map((from) => ({ name: "a.webp", from, rows: 256 })));
        // a strip a frame, when one takes longer than there is time for
        expect(seen).toEqual([false, false, false, true, true, true]);
        expect([base.width, base.height]).toEqual([1024, 1024]);
        expect(sheets.progress).toBe(1);
    });

    test("as many strips as there is time for", async () => {
        const card = new Card();
        const sheets = new Sheets();
        sheets.start(screen(card) as never);
        await frames(sheets, 2);
        sheets.open("a.webp");
        await breathe();
        slow = 3;
        // 8 of the 16 ms
        await frames(sheets, 1);
        expect(card.strips.length).toBe(3);
    });

    test("the last strip is as high as what is left", async () => {
        const card = new Card();
        const sheets = new Sheets();
        vi.stubGlobal("createImageBitmap", async (from: { name?: string }) => new Bitmap(from.name ?? "", 300, 600));
        sheets.start(screen(card) as never);
        sheets.open("a.webp");
        await frames(sheets, 3);
        expect(card.strips.map(({ rows }) => rows)).toEqual([256, 256, 88]);
    });

    test("a browser that takes other rows than it is told gets whole pictures", async () => {
        const card = new Card();
        card.readBack = [0, 20, 80, 0];
        const sheets = new Sheets();
        sheets.start(screen(card) as never);
        const base = sheets.open("a.webp");
        await frames(sheets, 3);
        expect(card.whole).toEqual(["a.webp"]);
        expect(base.valid).toBe(true);
    });

    test("the same picture is only there once", () => {
        const sheets = new Sheets();
        expect(sheets.open("a.webp")).toBe(sheets.open("a.webp"));
        expect(asked).toEqual(["a.webp"]);
    });

    test("nothing goes up before there is something to draw with", async () => {
        const sheets = new Sheets();
        const base = sheets.open("a.webp");
        await frames(sheets, 3);
        expect(base.valid).toBe(false);
        sheets.start(screen() as never);
        await frames(sheets, 3);
        expect(base.valid).toBe(true);
    });

    test("without a graphics card it is drawn from the picture itself", async () => {
        vi.stubGlobal("URL", { createObjectURL: () => "blob:a", revokeObjectURL() {} });
        const sheets = new Sheets();
        sheets.start({ type: 2 } as never);
        const base = sheets.open("a.webp");
        await frames(sheets, 2);
        expect(base.valid).toBe(true);
        expect((base.resource as unknown as { source: { src: string } }).source.src).toBe("blob:a");
    });
});

describe("the order", () => {
    test("the start screen first, the late ones when everything else is here", async () => {
        const sheets = new Sheets();
        sheets.start(screen() as never);
        held = new Map();
        sheets.open("late.webp", { when: When.Late as never });
        sheets.open("map1.webp");
        sheets.open("menu.webp", { when: When.First as never });
        sheets.open("map2.webp");
        await frames(sheets, 3);
        expect(asked).toEqual(["map1.webp", "menu.webp", "map2.webp"]);
        for (const url of ["map1.webp", "map2.webp"]) held.get(url)!();
        await frames(sheets, 3);
        expect(asked).not.toContain("late.webp");
        held.get("menu.webp")!();
        await frames(sheets, 3);
        expect(asked).toContain("late.webp");
        // nobody waits for it
        expect(sheets.progress).toBe(1);
        expect(sheets.idle).toBe(false);
        held.get("late.webp")!();
        await frames(sheets, 3);
        expect(sheets.idle).toBe(true);
    });

    test("only a few are unpacked at the same time", async () => {
        const sheets = new Sheets();
        const card = new Card();
        sheets.start(screen(card) as never);
        let open = 0;
        let most = 0;
        vi.stubGlobal("createImageBitmap", async (from: { name?: string }) => {
            most = Math.max(most, ++open);
            const picture = new Bitmap(from.name ?? "");
            const close = picture.close.bind(picture);
            picture.close = () => (open--, close());
            return picture;
        });
        slow = 20;
        const all = Array.from({ length: 8 }, (_, i) => sheets.open(`${i}.webp`));
        await frames(sheets, 40);
        expect(all.every((base) => base.valid)).toBe(true);
        expect(most).toBe(3);
        expect(open).toBe(0);
    });

    test("how far it is only goes up", async () => {
        const sheets = new Sheets();
        sheets.start(screen() as never);
        expect(sheets.progress).toBe(1);
        slow = 20;
        for (const url of ["a.webp", "b.webp"]) sheets.open(url);
        let last = 0;
        for (let i = 0; i < 12; i++) {
            expect(sheets.progress).toBeGreaterThanOrEqual(last);
            last = sheets.progress;
            await frames(sheets, 1);
        }
        expect(last).toBe(1);
    });
});

describe("what goes wrong", () => {
    test("a picture that does not come is asked for again", async () => {
        broken.set("a.webp", 3);
        const sheets = new Sheets();
        sheets.start(screen() as never);
        const base = sheets.open("a.webp");
        await frames(sheets, 60);
        // (after one second, and after two more)
        expect(asked.length).toBe(2);
        await frames(sheets, 200);
        expect(asked.length).toBe(4);
        expect(base.valid).toBe(true);
    });

    test("what is on the card stays there", async () => {
        const sheets = new Sheets();
        const renderer = screen();
        sheets.start(renderer as never);
        const base = sheets.open("a.webp");
        await frames(sheets, 4);
        renderer.textureGC.count = 5000;
        await frames(sheets, 1);
        expect(base.touched).toBe(5000);
    });

    test("everything comes again when the browser has taken the card away", async () => {
        const card = new Card();
        const renderer = screen(card);
        const sheets = new Sheets();
        sheets.start(renderer as never);
        const base = sheets.open("a.webp");
        const late = sheets.open("late.webp", { when: When.Late as never });
        await frames(sheets, 6);
        expect([base.valid, late.valid]).toEqual([true, true]);
        const { dirtyId } = base;

        expect([sheets.here(base), sheets.here(late)]).toEqual([true, true]);

        card.lost = true;
        await frames(sheets, 3);
        card.lost = false;
        card.strips.length = 0;
        renderer.CONTEXT_UID++;
        // (it still calls itself valid, but there is nothing on the new card yet)
        expect([base.valid, sheets.here(base)]).toEqual([true, false]);
        slow = 20;
        await frames(sheets, 3);
        expect(sheets.here(base)).toBe(false);
        slow = 0;
        await frames(sheets, 10);
        expect([sheets.here(base), sheets.here(late)]).toEqual([true, true]);
        for (const name of ["a.webp", "late.webp"]) {
            expect(card.strips.filter((strip) => strip.name === name).map(({ from }) => from)).toEqual([
                0,
                256,
                512,
                768,
            ]);
        }
        // (then everybody knows that there is something new to see)
        expect(base.dirtyId).toBe(dirtyId + 1);
        expect(sheets.idle).toBe(true);
    });

    test("the card goes while a picture is on its way up", async () => {
        const card = new Card();
        const renderer = screen(card);
        const sheets = new Sheets();
        sheets.start(renderer as never);
        await frames(sheets, 2);
        const base = sheets.open("a.webp");
        await breathe();
        slow = 20;
        await frames(sheets, 2);
        expect(card.strips.length).toBe(2);
        card.lost = true;
        await frames(sheets, 3);
        expect(card.strips.length).toBe(2);
        card.lost = false;
        renderer.CONTEXT_UID++;
        await frames(sheets, 8);
        // from the start: the two that were there are gone
        expect(card.strips.slice(2).map(({ from }) => from)).toEqual([0, 256, 512, 768]);
        expect(base.valid).toBe(true);
    });

    test("nobody wants it any more", async () => {
        const sheets = new Sheets();
        sheets.start(screen() as never);
        held = new Map();
        const pictures: Bitmap[] = [];
        vi.stubGlobal("createImageBitmap", async (from: { name?: string }) => {
            const picture = new Bitmap(from.name ?? "");
            pictures.push(picture);
            return picture;
        });
        // while it is on its way, and while it is being unpacked
        const base = sheets.open("a.webp");
        await frames(sheets, 1);
        base.destroy();
        held.get("a.webp")!();
        const other = sheets.open("b.webp");
        await frames(sheets, 1);
        held.get("b.webp")!();
        while (!pictures.length) await Promise.resolve();
        other.destroy();
        await frames(sheets, 3);
        expect(pictures.map(({ name, closed }) => [name, closed])).toEqual([["b.webp", true]]);
        expect(sheets.idle).toBe(true);
        expect(sheets.progress).toBe(1);
        // and when it is wanted again, it comes again
        held = undefined;
        const again = sheets.open("a.webp");
        await frames(sheets, 4);
        expect(again).not.toBe(base);
        expect(again.valid).toBe(true);
    });
});
