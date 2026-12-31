import * as PIXI from "pixi.js-legacy";

//
// The big pictures (the maps' atlases, the sheets with the explosions and the dogs, the
// start screen), on their way to the graphics card.
//
// It takes the browser a quarter of a second to unpack one of 4096 by 4096 pixels, and unpacked
// it is 64 MB. Left alone, each is unpacked at the moment something first draws it, with
// everything standing still: all of them together in the first picture of a match. So the
// browser unpacks them ahead of time and beside the page, and they go to the card in strips, as
// many each frame as there is time for.
//

/** how many may be unpacked and not on the card yet (each takes its 64 MB twice for that long) */
const AT_ONCE = 3;
/** the rows of a strip: 4 MB of the biggest pictures */
const STRIP = 256;

type Unpacked = ImageBitmap | HTMLImageElement;

/** in this order. Nobody waits for the late ones */
export const enum When {
    First,
    Now,
    Late,
}

interface Options {
    when?: When;
    resolution?: number;
    wrapMode?: PIXI.WRAP_MODES;
    mipmap?: PIXI.MIPMAP_MODES;
}

/** the picture behind a texture. All of it is on the card already when the texture says it is `valid` */
class SheetPicture extends PIXI.Resource {
    /** (it goes when its texture goes) */
    override internal = true;
    /** what the canvas renderer draws from */
    source: HTMLImageElement | null = null;
    /** where on the card it is */
    on: WebGLTexture | null = null;

    constructor(private readonly lost: () => void) {
        super();
    }

    override upload(_renderer: PIXI.Renderer, _base: PIXI.BaseTexture, to: PIXI.GLTexture) {
        if (this.on === to.texture) return true;
        // it is not on this card (any more): once more
        this.on = null;
        this.lost();
        return false;
    }
}

interface Sheet {
    readonly url: string;
    readonly when: When;
    readonly base: PIXI.BaseTexture;
    readonly picture: SheetPicture;
    step: "new" | "coming" | "here" | "unpacking" | "sending" | "done";
    /** how often it has not come */
    failed: number;
    notBefore: number;
    file?: Blob | HTMLImageElement;
    unpacked?: Unpacked;
    /** what it is being written into, and the rows that are there */
    card?: PIXI.GLTexture;
    rows: number;
}

async function image(url: string) {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
}

/** beside the page where the browser can do that */
async function unpack(file: Blob | HTMLImageElement, forCanvas: boolean): Promise<Unpacked> {
    if (!(file instanceof Blob)) return file;
    if (!forCanvas && typeof createImageBitmap === "function") {
        return createImageBitmap(file, { premultiplyAlpha: "premultiply" });
    }
    const url = URL.createObjectURL(file);
    try {
        return await image(url);
    } finally {
        URL.revokeObjectURL(url);
    }
}

const isBitmap = (it: Unpacked): it is ImageBitmap => typeof ImageBitmap === "function" && it instanceof ImageBitmap;

/** a picture of two by four, each row of it brighter than the one before */
async function ladder() {
    const picture = new ImageData(2, 4);
    for (let i = 0; i < 8; i++) picture.data.set([(i >> 1) * 60 + 20, 0, 0, 255], i * 4);
    return createImageBitmap(picture, { premultiplyAlpha: "premultiply" });
}

/** does a browser take the strip that it is told to take? (All should, but a wrong one would show half a map) */
function takesStrips(gl: WebGL2RenderingContext, picture: ImageBitmap) {
    const { TEXTURE_2D, FRAMEBUFFER, RGBA, UNSIGNED_BYTE } = gl;
    const texture = gl.createTexture();
    const frame = gl.createFramebuffer();
    gl.bindTexture(TEXTURE_2D, texture);
    gl.texImage2D(TEXTURE_2D, 0, gl.RGBA8, 2, 4, 0, RGBA, UNSIGNED_BYTE, null);
    writeStrip(gl, picture, 2, 1, 2);
    gl.bindFramebuffer(FRAMEBUFFER, frame);
    gl.framebufferTexture2D(FRAMEBUFFER, gl.COLOR_ATTACHMENT0, TEXTURE_2D, texture, 0);
    const out = new Uint8Array(2 * 4 * 4);
    gl.readPixels(0, 0, 2, 4, RGBA, UNSIGNED_BYTE, out);
    gl.bindFramebuffer(FRAMEBUFFER, null);
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(texture);
    return [0, 80, 140, 0].every((red, row) => Math.abs(out[row * 8] - red) < 4);
}

function writeStrip(gl: WebGL2RenderingContext, picture: ImageBitmap, width: number, from: number, rows: number) {
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, from);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, from, width, rows, gl.RGBA, gl.UNSIGNED_BYTE, picture);
    gl.pixelStorei(gl.UNPACK_SKIP_ROWS, 0);
}

/** which graphics card this is: another one as soon as the browser has taken it away and given it back */
export const cardOf = (renderer: PIXI.IRenderer) =>
    renderer.type === PIXI.RENDERER_TYPE.WEBGL ? (renderer as PIXI.Renderer).CONTEXT_UID : -1;

export class Sheets {
    /** the ones that come first are first */
    private readonly sheets: Sheet[] = [];
    private renderer: PIXI.IRenderer | undefined;
    private webgl: PIXI.Renderer | undefined;
    /** the card that they are on: when the browser takes it away and gives another, all of them are gone */
    private card = -1;
    /** pictures can go to the card in strips */
    private strips = false;
    private ladder: ImageBitmap | undefined;
    /** when the frame before this one was */
    private last = performance.now();

    /** before that nothing is unpacked: it depends on what draws */
    start(renderer: PIXI.IRenderer) {
        this.renderer = renderer;
        this.webgl = renderer.type === PIXI.RENDERER_TYPE.WEBGL ? renderer as PIXI.Renderer : undefined;
        this.card = this.webgl?.CONTEXT_UID ?? -1;
        if (this.webgl?.context.webGLVersion === 2 && typeof createImageBitmap === "function") {
            ladder().then((picture) => (this.ladder = picture), () => {});
        }
        this.next();
    }

    /** the texture is `valid` as soon as all of the picture is there */
    open(url: string, { when = When.Now, ...style }: Options = {}) {
        const known = this.sheets.find((sheet) => sheet.url === url);
        if (known) return known.base;
        const picture = new SheetPicture(() => {
            if (sheet.step === "done") sheet.step = "new";
        });
        const base = new PIXI.BaseTexture(picture as PIXI.Resource, style);
        const sheet: Sheet = { url, when, base, picture, step: "new", failed: 0, notBefore: 0, rows: 0 };
        const after = this.sheets.findIndex((other) => other.when > when);
        this.sheets.splice(after < 0 ? this.sheets.length : after, 0, sheet);
        base.once("destroyed", () => {
            this.sheets.splice(this.sheets.indexOf(sheet), 1);
            this.drop(sheet);
        });
        if (when !== When.Late) this.download(sheet);
        return base;
    }

    /** how much of everything that somebody waits for is there, 0 to 1 */
    get progress() {
        const part = { new: 0, coming: 0.1, here: 0.6, unpacking: 0.7, sending: 0.8, done: 1 };
        let sum = 0;
        let count = 0;
        for (const { step, when } of this.sheets) {
            if (when === When.Late) continue;
            sum += part[step];
            count++;
        }
        return count ? sum / count : 1;
    }

    /** can it be drawn from? (After a lost card everything is still `valid`, but comes back bit by bit) */
    here(base: PIXI.BaseTexture) {
        const sheet = this.sheets.find((it) => it.base === base);
        if (!sheet) return base.valid;
        return sheet.step === "done" && (!this.webgl || this.card === this.webgl.CONTEXT_UID);
    }

    /** nothing is on its way, late ones included */
    get idle() {
        return this.sheets.every(({ step }) => step === "done");
    }

    /** `share`: the part of the time that it may use, 0 to 1 */
    update(share: number) {
        const start = performance.now();
        const time = Math.min(start - this.last, 500) * share;
        this.last = start;
        this.tryStrips();
        if (this.webgl && this.card !== this.webgl.CONTEXT_UID) {
            this.card = this.webgl.CONTEXT_UID;
            // (not only when they are needed: they take a while)
            for (const sheet of this.sheets) if (sheet.step === "done") sheet.step = "new";
        }

        let coming = false;
        let left = !this.webgl?.gl.isContextLost();
        for (const sheet of this.sheets) {
            // (what nobody has drawn for a while is thrown off the card. Not these: a gun that is
            // seen for the first time in a minute must not stop the game)
            if (this.webgl) sheet.base.touched = this.webgl.textureGC.count;

            const wait = sheet.when === When.Late && coming;
            if (sheet.step === "new" && start >= sheet.notBefore && !wait) this.download(sheet);
            if (sheet.step === "new" || sheet.step === "coming") coming = true;
            while (left && sheet.step === "sending") {
                this.send(sheet);
                left = performance.now() - start < time;
            }
        }
    }

    private tryStrips() {
        const { ladder, webgl } = this;
        if (!ladder || !webgl || webgl.gl.isContextLost()) return;
        this.ladder = undefined;
        webgl.texture.bind(PIXI.Texture.EMPTY, 0);
        this.strips = takesStrips(webgl.gl as WebGL2RenderingContext, ladder);
        ladder.close();
        webgl.reset();
    }

    /** unpacks as many as there is room for */
    private next() {
        if (!this.renderer) return;
        let open = 0;
        for (const { step } of this.sheets) if (step === "unpacking" || step === "sending") open++;
        for (const sheet of this.sheets) {
            if (sheet.step !== "here" || (open >= AT_ONCE && sheet.when !== When.First)) continue;
            open++;
            this.unpack(sheet);
        }
    }

    private async download(sheet: Sheet) {
        sheet.step = "coming";
        try {
            // (every other time the way pictures come on any page)
            if (sheet.failed % 2) {
                sheet.file = await image(sheet.url);
            } else {
                const answer = await fetch(sheet.url);
                if (!answer.ok) throw new Error(String(answer.status));
                sheet.file = await answer.blob();
            }
            sheet.step = "here";
            this.next();
        } catch (err) {
            this.again(sheet, err);
        }
    }

    private async unpack(sheet: Sheet) {
        sheet.step = "unpacking";
        try {
            const unpacked = await unpack(sheet.file!, !this.webgl);
            sheet.unpacked = unpacked;
            sheet.file = undefined;
            sheet.rows = 0;
            if (sheet.base.destroyed) {
                this.drop(sheet);
                return this.next();
            }
            if (this.webgl) {
                sheet.step = "sending";
            } else {
                sheet.picture.source = unpacked as HTMLImageElement;
                this.done(sheet, unpacked.width, unpacked.height);
            }
        } catch (err) {
            this.again(sheet, err);
        }
    }

    /** (the connection of a phone comes and goes) */
    private again(sheet: Sheet, err: unknown) {
        if (sheet.base.destroyed) return;
        console.warn("Could not load a picture, trying again", sheet.url, err);
        sheet.failed++;
        sheet.notBefore = performance.now() + Math.min(sheet.failed - 1, 5) * 1000;
        sheet.file = undefined;
        sheet.step = "new";
        this.next();
    }

    /** the next strip */
    private send(sheet: Sheet) {
        const renderer = this.webgl!;
        const { gl, texture: textures } = renderer;
        const { base } = sheet;
        const unpacked = sheet.unpacked!;
        const { width, height } = unpacked;
        const { RGBA, UNSIGNED_BYTE, TEXTURE_2D } = gl;

        const card = base._glTextures[renderer.CONTEXT_UID] ?? textures.initTexture(base);
        textures.bind(PIXI.Texture.EMPTY, 0);
        gl.bindTexture(TEXTURE_2D, card.texture);
        if (this.strips && isBitmap(unpacked)) {
            const gl2 = gl as WebGL2RenderingContext;
            if (sheet.card !== card) {
                sheet.card = card;
                sheet.rows = 0;
                gl2.texImage2D(TEXTURE_2D, 0, gl2.RGBA8, width, height, 0, RGBA, UNSIGNED_BYTE, null);
            }
            const rows = Math.min(STRIP, height - sheet.rows);
            writeStrip(gl2, unpacked, width, sheet.rows, rows);
            sheet.rows += rows;
        } else {
            gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
            gl.texImage2D(TEXTURE_2D, 0, RGBA, RGBA, UNSIGNED_BYTE, unpacked);
            sheet.rows = height;
        }
        textures.bind(PIXI.Texture.EMPTY, 0);
        if (sheet.rows < height) return;

        card.width = width;
        card.height = height;
        sheet.picture.on = card.texture;
        this.done(sheet, width, height);
        // (its smaller versions are made now, and not when it is first drawn)
        textures.bind(base, 0);
        textures.bind(PIXI.Texture.EMPTY, 0);
    }

    private done(sheet: Sheet, width: number, height: number) {
        sheet.step = "done";
        sheet.failed = 0;
        this.drop(sheet);
        this.next();
        if (sheet.base.valid) {
            sheet.base.update();
        } else {
            sheet.picture.resize(width, height);
            console.log("Loaded texture", sheet.url);
        }
    }

    /** what it took to get there */
    private drop(sheet: Sheet) {
        if (sheet.unpacked && isBitmap(sheet.unpacked)) sheet.unpacked.close();
        sheet.unpacked = undefined;
        sheet.file = undefined;
        sheet.card = undefined;
    }
}

export const sheets = new Sheets();
