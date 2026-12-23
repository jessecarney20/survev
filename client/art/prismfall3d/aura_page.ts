//
// Runs in the browser that aura_look.mjs opens: paints auras round characters with the game's own code.
//
import * as PIXI from "pixi.js-legacy";
import { AuraArt } from "../../src/aura/auraArt.ts";

export interface AuraLook {
    type: string;
    level: number;
    /** 0 by day, 1 at night */
    dusk?: number;
    /** where in the sheet of characters they are */
    figure?: number;
    speed?: [number, number];
    label?: string;
    /** seconds after it began */
    at?: number;
    /** it has just grown, this many seconds ago */
    burst?: number;
}

const load = async (url: string, glass?: boolean) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    if (!glass) return PIXI.Texture.from(img);
    // somebody of dark glass: it could be anybody
    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d")!;
    g.drawImage(img, 0, 0);
    const image = g.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < image.data.length; i += 4) {
        const [r, green, b] = image.data.subarray(i, i + 3);
        const v = 0.18 + 0.4 * ((0.3 * r + 0.59 * green + 0.11 * b) / 255);
        image.data[i] = 255 * v * 0.62;
        image.data[i + 1] = 255 * v * 0.74;
        image.data[i + 2] = 255 * v;
    }
    g.putImageData(image, 0, 0);
    return PIXI.Texture.from(c);
};

async function auras(
    looks: AuraLook[],
    options: {
        px: number;
        columns: number;
        units: number;
        /** a picture of characters, one after the other, each `figureUnits` wide */
        figures: string;
        figurePx: number;
        figureUnits: number;
        day: string;
        night: string;
        flat?: number;
        high?: number;
        /** nothing behind them */
        bare?: boolean;
        /** characters of dark glass */
        glass?: boolean;
        /** each one as a picture of its own too, so many pixels wide */
        icon?: number;
        /** how far the middle of each picture is above the middle of the character */
        up?: number;
    },
) {
    const cell = Math.round(options.units * options.px);
    const rows = Math.ceil(looks.length / options.columns);
    const app = new PIXI.Application({
        width: options.columns * cell,
        height: rows * cell,
        backgroundAlpha: options.bare ? 0 : 1,
        antialias: false,
        preserveDrawingBuffer: true,
        autoStart: false,
    });
    const sheet = await load(options.figures, options.glass);
    const size = options.figurePx * options.figureUnits;
    const arts = looks.map((look, i) => {
        const box = new PIXI.Container();
        box.position.set((i % options.columns) * cell, Math.floor(i / options.columns) * cell);
        const dusk = look.dusk ?? 0;
        if (!options.bare) {
            const back = new PIXI.Graphics();
            back.beginFill(dusk > 0.5 ? options.night : options.day).drawRect(0, 0, cell, cell);
            box.addChild(back);
        }
        const art = new AuraArt(1 + i * 0.37);
        const middle = [cell / 2, cell / 2 + (options.up ?? 0) * options.px];
        const figure = new PIXI.Sprite(
            new PIXI.Texture(sheet.baseTexture, new PIXI.Rectangle((look.figure ?? 0) * size, 0, size, size)),
        );
        figure.anchor.set(0.5);
        figure.position.set(middle[0], middle[1]);
        figure.scale.set(options.px / options.figurePx);
        if (dusk > 0.5) figure.tint = 0xa9b4dc;
        for (const half of [art.under, art.over]) {
            half.position.set(middle[0], middle[1]);
            half.scale.set(options.px / 16);
        }
        box.addChild(art.under, figure, art.over);
        const mask = new PIXI.Graphics().beginFill(0xffffff).drawRect(0, 0, cell, cell);
        box.addChild(mask);
        box.mask = mask;
        if (look.label) {
            const text = new PIXI.Text(look.label, {
                fontFamily: "Inter, sans-serif",
                fontWeight: "600",
                fontSize: Math.max(11, options.px * 0.24),
                fill: dusk > 0.5 ? "#d9e4ff" : "#33415c",
            });
            text.anchor.set(0.5, 1);
            text.position.set(cell / 2, cell - 4);
            box.addChild(text);
        }
        app.stage.addChild(box);
        return { art, look, dusk };
    });
    let time = 0;
    const step = (dt: number) => {
        time += dt;
        for (const { art, look, dusk } of arts) {
            art.update(dt, {
                type: look.type,
                level: look.level,
                alpha: 1,
                dusk,
                pos: { x: time * (look.speed?.[0] ?? 0), y: time * (look.speed?.[1] ?? 0) },
                flat: options.flat,
                high: options.high,
            });
        }
    };
    for (let i = 0; i < 60; i++) step(1 / 30);
    for (const { art, look } of arts) {
        if (look.burst !== undefined) {
            art.flare();
            for (let t = 0; t < look.burst; t += 1 / 60) step(1 / 60);
        }
    }
    app.render();
    const gl = (app.renderer as PIXI.Renderer).gl;
    const error = gl.getError();
    const out = document.createElement("canvas");
    out.width = app.view.width;
    out.height = app.view.height;
    const g = out.getContext("2d")!;
    if (options.bare) {
        // Light that is added to what is behind has no place in a picture: it becomes solid
        // instead, which looks the same on dark ground.
        const { width: w, height: h } = out;
        const pixels = new Uint8Array(w * h * 4);
        gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        const image = g.createImageData(w, h);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const from = ((h - 1 - y) * w + x) * 4;
                const to = (y * w + x) * 4;
                const a = Math.max(pixels[from], pixels[from + 1], pixels[from + 2], pixels[from + 3]);
                for (let k = 0; k < 3; k++) image.data[to + k] = a ? (pixels[from + k] * 255) / a : 0;
                image.data[to + 3] = a;
            }
        }
        g.putImageData(image, 0, 0);
    } else {
        g.drawImage(app.view as HTMLCanvasElement, 0, 0);
    }

    const start = performance.now();
    for (let i = 0; i < 20; i++) {
        step(1 / 60);
        app.render();
    }
    gl.finish();
    const perFrame = (performance.now() - start) / 20;

    let icons: string[] = [];
    if (options.icon) {
        const size = options.icon;
        icons = looks.map((_, i) => {
            const c = document.createElement("canvas");
            c.width = c.height = size;
            const ctx = c.getContext("2d")!;
            ctx.imageSmoothingQuality = "high";
            const x = (i % options.columns) * cell;
            const y = Math.floor(i / options.columns) * cell;
            ctx.drawImage(out, x, y, cell, cell, 0, 0, size, size);
            return c.toDataURL("image/webp", 0.9);
        });
    }
    return { url: out.toDataURL("image/png"), error, perFrame, icons };
}

(window as unknown as { auraSheet: typeof auras }).auraSheet = auras;
