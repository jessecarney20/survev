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
        /** nothing behind them */
        bare?: boolean;
        /** characters of dark glass */
        glass?: boolean;
        /** each one as a picture of its own too, so many pixels wide */
        icon?: number;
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
        const middle = [cell / 2, cell / 2];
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
            // (what does not fit fades away: no straight edges)
            const fade = ctx.createRadialGradient(size / 2, size / 2, size * 0.36, size / 2, size / 2, size * 0.5);
            fade.addColorStop(0, "#000");
            fade.addColorStop(1, "transparent");
            ctx.globalCompositeOperation = "destination-in";
            ctx.fillStyle = fade;
            ctx.fillRect(0, 0, size, size);
            return c.toDataURL("image/webp", 0.9);
        });
    }
    return { url: out.toDataURL("image/png"), error, perFrame, icons };
}

/** somebody in a picture; places in units */
export interface Figure {
    /** which one of the row; without one it is only the glow, like the campfire's */
    figure?: number;
    x: number;
    y: number;
    /** degrees: 90 looks down, so that you can see their face */
    turn: number;
    size?: number;
    aura?: string;
    level?: number;
    /** how wide what it goes round is: a player is 1 */
    wide?: number;
}

/** Circles somewhere, with their shadows and auras: the pictures of the ads. */
async function scene(options: {
    width: number;
    height: number;
    /** pixels a unit */
    px: number;
    /** the place seen from above, how many pixels it has a unit, and what is in the picture's left upper corner */
    back: string;
    backPx: number;
    corner: [number, number];
    /** colour of the light */
    light: number;
    dusk: number;
    figures: string;
    figurePx: number;
    figureUnits: number;
    people: Figure[];
    snow: number;
    seed: number;
}) {
    const { width, height, px, people } = options;
    const app = new PIXI.Application({ width, height, antialias: true, preserveDrawingBuffer: true, autoStart: false });
    const back = new PIXI.Sprite(await load(options.back));
    back.scale.set(px / options.backPx);
    back.position.set(-options.corner[0] * px, -options.corner[1] * px);
    back.tint = options.light;
    app.stage.addChild(back);

    const round = (stops: Array<[number, string]>) => {
        const c = document.createElement("canvas");
        c.width = c.height = 256;
        const g = c.getContext("2d")!;
        const fade = g.createRadialGradient(128, 128, 0, 128, 128, 128);
        for (const [at, color] of stops) fade.addColorStop(at, color);
        g.fillStyle = fade;
        g.fillRect(0, 0, 256, 256);
        return PIXI.Texture.from(c);
    };
    const dark = round([[0, "rgba(10,14,34,0.62)"], [0.55, "rgba(10,14,34,0.5)"], [1, "rgba(10,14,34,0)"]]);
    const flake = round([[0, "rgba(255,255,255,1)"], [0.35, "rgba(255,255,255,0.8)"], [1, "rgba(255,255,255,0)"]]);

    const sheet = await load(options.figures);
    const cell = options.figurePx * options.figureUnits;
    // what glows on the ground is under everybody, not only under the one it belongs to
    const ground = new PIXI.Container();
    const above = new PIXI.Container();
    app.stage.addChild(ground, above);
    const arts = people.map((p, i) => {
        const size = (p.size ?? 1) * px;
        const art = new AuraArt(options.seed + i * 0.37);
        for (const half of [art.under, art.over]) {
            half.position.set(p.x * px, p.y * px);
            half.scale.set(size / 16);
        }
        if (p.figure === undefined) {
            ground.addChild(art.under);
            return { art, p };
        }
        const shadow = new PIXI.Sprite(dark);
        shadow.anchor.set(0.5);
        shadow.width = shadow.height = size * 3.3;
        shadow.position.set((p.x + 0.26 * (p.size ?? 1)) * px, (p.y + 0.34 * (p.size ?? 1)) * px);
        ground.addChild(shadow);
        const figure = new PIXI.Sprite(
            new PIXI.Texture(sheet.baseTexture, new PIXI.Rectangle(p.figure * cell, 0, cell, cell)),
        );
        figure.anchor.set(0.5);
        figure.scale.set(size / options.figurePx);
        figure.angle = p.turn;
        figure.position.set(p.x * px, p.y * px);
        if (p.aura) ground.addChild(art.under);
        above.addChild(figure);
        if (p.aura) above.addChild(art.over);
        return { art, p };
    });
    for (let i = 0; i < 90; i++) {
        for (const { art, p } of arts) {
            if (!p.aura) continue;
            art.update(1 / 30, {
                type: p.aura,
                level: p.level ?? 3,
                alpha: 1,
                dusk: options.dusk,
                pos: { x: p.x, y: p.y },
                wide: p.wide,
            });
        }
    }

    // (the same snow every time)
    let s = options.seed * 7919 + 13;
    const next = () => (s = (s * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < options.snow; i++) {
        const near = next() ** 3;
        const sprite = new PIXI.Sprite(flake);
        sprite.anchor.set(0.5);
        sprite.position.set(next() * width, next() * height);
        sprite.width = sprite.height = 5 + near * 34;
        sprite.alpha = 0.75 - near * 0.4;
        app.stage.addChild(sprite);
    }
    app.render();
    return app.view.toDataURL!("image/png");
}

Object.assign(window, { auraSheet: auras, auraScene: scene });
