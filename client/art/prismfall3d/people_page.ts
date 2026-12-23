//
// Runs in the browser that people_look.mjs opens: paints figures with the game's own code
// and puts them on a sheet, with a gun in their hands if asked for.
//
import { assemble, readPeople, type Wear } from "../../src/people/meshes.ts";
import { DAYLIGHT, Painter, SHADOW_SIZE, type Sitter } from "../../src/people/painter.ts";
import { HAND_Z, Mode, newStance, poseFigure, type Stance } from "../../src/people/pose.ts";

export interface Look {
    wears: Wear[];
    hide?: string[];
    stance?: Partial<Omit<Stance, "heading">>;
    /** degrees */
    heading: number;
    gun?: string;
    label?: string;
    water?: [number, number, number, number];
    cold?: [number, number, number, number];
    /** what is left of the sun and the sky, a fire on the right, a glow from below; how much outline */
    light?: number[];
    line?: number;
    size?: number;
    /** as on the start screen: a finer model, painted with more care */
    close?: boolean;
}

const canvas = document.createElement("canvas");
const gl = canvas.getContext("webgl2", { antialias: false })!;
const painter = new Painter(gl);
const bytes = (text: string) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0));

const picture = async (url: string) => {
    const img = new Image();
    img.src = url;
    await img.decode();
    return img;
};

async function sheet(
    file: string,
    patterns: { names: string[]; url: string } | null,
    looks: Look[],
    options: {
        px: number;
        columns: number;
        units: number;
        back: string;
        guns: Record<string, string>;
        samples?: number;
        /** how thick the dark line round them is */
        outline?: number;
        /** just the figures: nothing behind them, no shadow on the ground */
        bare?: boolean;
        /** where the middle of the picture is, in units to the right of and above the figure's */
        at?: [number, number];
    },
) {
    const people = readPeople(bytes(file).buffer);
    if (patterns) {
        const img = await picture(patterns.url);
        const c = document.createElement("canvas");
        c.width = img.width;
        c.height = img.height;
        const g = c.getContext("2d")!;
        g.drawImage(img, 0, 0);
        painter.setPatterns(
            patterns.names,
            img.width,
            new Uint8Array(g.getImageData(0, 0, img.width, img.height).data.buffer),
        );
    }
    const cell = Math.ceil(options.units * options.px);
    const size = Math.min(4096, Math.max(cell * 3, 2048));
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, size, size);
    const target = gl.createFramebuffer()!;
    gl.bindFramebuffer(gl.FRAMEBUFFER, target);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);

    const out = document.createElement("canvas");
    out.width = options.columns * cell;
    out.height = Math.ceil(looks.length / options.columns) * cell;
    const g = out.getContext("2d")!;
    if (!options.bare) {
        g.fillStyle = options.back;
        g.fillRect(0, 0, out.width, out.height);
    }
    const [right, up] = options.at ?? [0, 0];

    let triangles = 0;
    for (let i = 0; i < looks.length; i++) {
        const look = looks[i];
        const model = assemble(people, look.wears, new Set(look.hide ?? []), painter.paintNumber, look.close);
        triangles = Math.max(triangles, model.index.length / 3);
        const card = painter.upload(model);
        const figure = people.head.figures[look.wears[0].figure];
        const stance = {
            ...newStance(),
            handL: [1.72, -0.02, HAND_Z],
            handR: [0.9, -0.06, HAND_Z],
            eyes: figure.eyes,
            mouth: figure.mouth,
            tail: figure.tail,
            bob: figure.bob,
            ...look.stance,
            heading: (look.heading * Math.PI) / 180,
        } as Stance;
        poseFigure(stance, painter.bones, 0);
        const rect = () => ({ x: 0, y: 0, w: 0, h: 0 });
        const sitter: Sitter = {
            model: card,
            row: 0,
            scale: options.px,
            size: look.size ?? 1,
            w: cell,
            h: cell,
            x: cell / 2 - right * options.px,
            y: cell / 2 - up * options.px,
            shadowW: cell * SHADOW_SIZE,
            shadowH: cell * SHADOW_SIZE,
            shadowX: (cell / 2) * SHADOW_SIZE,
            shadowY: (cell / 2) * SHADOW_SIZE,
            level: stance.mode === Mode.Prone ? 0.5 : HAND_Z,
            noLegs: stance.mode === Mode.Hatch,
            shadow: options.bare ? 0 : 0.55,
            shadowDark: 0.34,
            water: look.water ?? [0, 0, 0, -1],
            cold: look.cold ?? [0, 0, 0, 0],
            light: look.light ?? DAYLIGHT,
            line: look.line ?? 1,
            close: look.close ?? false,
            underAt: rect(),
            overAt: rect(),
            shadowAt: rect(),
        };
        if (!Painter.arrange([sitter], size)) throw new Error("the sheet is too small");
        painter.paint([sitter], 1, target, size, {
            samples: options.samples ?? 4,
            shade: 128,
            outline: options.outline ?? 1.15,
            dark: 0.85,
        });
        const error = gl.getError();
        if (error) throw new Error(`WebGL error ${error}`);
        const pixels = new Uint8ClampedArray(size * size * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.readPixels(0, 0, size, size, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        // (a canvas wants its colours not yet multiplied by how solid they are)
        for (let k = 0; k < pixels.length; k += 4) {
            const a = pixels[k + 3];
            if (a > 0 && a < 255) {
                for (let j = 0; j < 3; j++) pixels[k + j] = Math.min(255, (pixels[k + j] * 255) / a);
            }
        }
        const all = document.createElement("canvas");
        all.width = all.height = size;
        all.getContext("2d")!.putImageData(new ImageData(pixels, size, size), 0, 0);
        const x = (i % options.columns) * cell;
        const y = Math.floor(i / options.columns) * cell;
        const show = (r: { x: number; y: number; w: number; h: number }) =>
            g.drawImage(all, r.x, r.y, r.w, r.h, x, y, cell, cell);
        if (!options.bare) show(sitter.shadowAt);
        show(sitter.underAt);
        if (look.gun) {
            const img = await picture(options.guns[look.gun]);
            const k = options.px / 64;
            g.save();
            g.translate(x + cell / 2, y + cell / 2);
            g.rotate(Math.PI / 2 - stance.heading);
            g.drawImage(img, (-img.width / 2) * k, (-0.61 * 64 - img.height) * k, img.width * k, img.height * k);
            g.restore();
        }
        show(sitter.overAt);
        if (look.label) {
            g.fillStyle = "#33415c";
            g.font = `600 ${Math.max(11, Math.round(options.px * 0.2))}px Inter, sans-serif`;
            g.textAlign = "center";
            g.fillText(look.label, x + cell / 2, y + cell - options.px * 0.12);
        }
        painter.drop(card);
    }
    gl.deleteFramebuffer(target);
    gl.deleteTexture(texture);
    return { url: out.toDataURL("image/png"), triangles };
}

(window as unknown as { peopleSheet: typeof sheet }).peopleSheet = sheet;
