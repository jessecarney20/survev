//
// Paints the figures into a sheet of pictures, straight with WebGL 2: every figure that is
// in view gets a picture of what is under its weapon, one of what is over it (its head, its
// fingers), and one of its shadow on the ground. The game then shows these like any sprite.
//

import type { Material, Model } from "./meshes.ts";
import { VERTEX_BYTES } from "./meshes.ts";
import { BONE_COUNT, BONE_FLOATS } from "./pose.ts";
import {
    figureFragment,
    figureVertex,
    finishFragment,
    finishVertex,
    groundFragment,
    groundVertex,
    shadeFragment,
    shadeVertex,
} from "./shaders.ts";

/** a model in the memory of the graphics card */
export interface CardModel {
    vao: WebGLVertexArrayObject;
    buffers: WebGLBuffer[];
    legs: number;
    under: number;
    over: number;
    /** how its triangles are counted, and how many bytes that takes for each corner */
    kind: number;
    bytes: number;
    usedAt: number;
}

export interface Rect {
    x: number;
    y: number;
    w: number;
    h: number;
}

/** one figure to paint in this frame */
export interface Sitter {
    model: CardModel;
    /** its bones are in this row */
    row: number;
    /** pixels of the picture for one unit, and how big the figure is */
    scale: number;
    size: number;
    /** width and height of the picture, and where the figure's middle is in it (from the bottom left) */
    w: number;
    h: number;
    x: number;
    y: number;
    /** the same for the picture of its shadow */
    shadowW: number;
    shadowH: number;
    shadowX: number;
    shadowY: number;
    /** the height that is where the flat plan has it */
    level: number;
    /** nothing to see below the waist */
    noLegs: boolean;
    /** what is painted: the shadow on the ground (how long, how dark) or none */
    shadow: number;
    shadowDark: number;
    /** water: colour and height (below −0.5: none) */
    water: [number, number, number, number];
    /** frost, frozen, flash, time */
    cold: [number, number, number, number];
    /** the light where they are, four colours: see `DAYLIGHT` */
    light: Float32List;
    /** how much of an outline they have */
    line: number;
    /** big enough to see every stitch: painted with more care */
    close: boolean;
    /** where the pictures are in the sheet, in texels from the top left: filled in by `paint` */
    underAt: Rect;
    overAt: Rect;
    shadowAt: Rect;
}

export interface Quality {
    samples: number;
    /** texels of a figure's own shadow map, 0 for none */
    shade: number;
    /** pixels: how wide the outline is for a figure of 34 pixels a unit */
    outline: number;
    dark: number;
}

/**
 * What is left of the sun and of the sky (all of it: this is how everything on the island is lit),
 * a fire to the right, and a glow from the ground.
 */
export const DAYLIGHT: Float32List = new Float32Array([1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0]);

/** a shadow is painted this much smaller than the figure */
export const SHADOW_SIZE = 0.5;

const BONE_WIDTH = BONE_COUNT * 3;
const ROWS = 160;
/** the size of the painting that is then finished into the sheet, piece by piece */
const CANVAS = 1024;
const SHADE_SHEET = 1024;

const FIGURE_NAMES = [
    "uBones",
    "uRow",
    "uSize",
    "uView",
    "uPaint",
    "uLevel",
    "uPatterns",
    "uShadow",
    "uShade",
    "uShadeSize",
    "uWater",
    "uCold",
    "uLight",
];

interface Program {
    program: WebGLProgram;
    at: Record<string, WebGLUniformLocation | null>;
}

/** packs pictures into rows on a square; false when it is full */
class Shelves {
    x = 0;
    y = 0;
    row = 0;
    constructor(public size: number) {}
    reset(size = this.size) {
        this.size = size;
        this.x = this.y = this.row = 0;
    }
    take(w: number, h: number, out: Rect): boolean {
        if (this.x + w > this.size) {
            this.x = 0;
            this.y += this.row;
            this.row = 0;
        }
        if (this.y + h > this.size || w > this.size) return false;
        out.x = this.x;
        out.y = this.y;
        out.w = w;
        out.h = h;
        // (a little room in between, or the neighbour would shine in at the edge)
        this.x += w + 1;
        this.row = Math.max(this.row, h + 1);
        return true;
    }
}

const enum What {
    Under,
    Over,
    Shadow,
}

interface Job {
    sitter: Sitter;
    what: What;
    /** where it is in the painting */
    at: Rect;
    /** and in the sheet */
    to: Rect;
}

export class Painter {
    private readonly figure: Program;
    /** for close-ups: only made when it is needed */
    private closeUp: Program | null = null;
    private readonly shade: Program;
    private readonly ground: Program;
    private readonly finish: Program;
    private readonly boneTexture: WebGLTexture;
    readonly bones = new Float32Array(ROWS * BONE_WIDTH * 4);
    private readonly paintTexture: WebGLTexture;
    private paints: Material[] = [];
    private readonly paintNumbers = new Map<string, number>();
    private paintsSent = 0;
    private patternTexture: WebGLTexture;
    private patternNames: string[] = [];
    private readonly corners: WebGLVertexArrayObject;
    private readonly cornerBuffer: WebGLBuffer;
    /** the painting: with several samples for each pixel, and what comes out of it */
    private canvas: WebGLFramebuffer | null = null;
    private canvasParts: WebGLRenderbuffer[] = [];
    private canvasSamples = -1;
    private readonly resolved: WebGLFramebuffer;
    private readonly painting: WebGLTexture;
    private readonly shadeBuffer: WebGLFramebuffer;
    private readonly shadeTexture: WebGLTexture;
    private readonly shelves = new Shelves(CANVAS);
    private readonly shadeShelves = new Shelves(SHADE_SHEET);

    constructor(readonly gl: WebGL2RenderingContext) {
        const link = (vertex: string, fragment: string, names: string[]) => makeProgram(gl, vertex, fragment, names);
        const body = ["uBones", "uRow", "uSize", "uView"];
        this.figure = makeProgram(gl, figureVertex(false), figureFragment(false), FIGURE_NAMES);
        this.shade = link(shadeVertex, shadeFragment, body);
        this.ground = link(groundVertex, groundFragment, [...body, "uLevel", "uReach"]);
        this.finish = link(finishVertex, finishFragment, ["uPainting", "uTexel", "uTo", "uFrom", "uEdge"]);

        this.boneTexture = floatTexture(gl, BONE_WIDTH, ROWS);
        this.paintTexture = floatTexture(gl, 64 * 4, 32);
        // until the patterns are loaded: one plain one
        this.patternTexture = patternArray(gl, 1, 1, new Uint8Array([0, 0, 128, 255]));

        this.corners = gl.createVertexArray()!;
        gl.bindVertexArray(this.corners);
        this.cornerBuffer = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, this.cornerBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
        gl.enableVertexAttribArray(0);
        gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
        gl.bindVertexArray(null);

        this.painting = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, this.painting);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, CANVAS, CANVAS);
        filter(gl, gl.TEXTURE_2D, gl.LINEAR);
        this.resolved = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.resolved);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, this.painting, 0);

        this.shadeTexture = gl.createTexture()!;
        gl.bindTexture(gl.TEXTURE_2D, this.shadeTexture);
        gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SHADE_SHEET, SHADE_SHEET);
        filter(gl, gl.TEXTURE_2D, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL);
        this.shadeBuffer = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuffer);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, this.shadeTexture, 0);
        gl.drawBuffers([gl.NONE]);
        gl.readBuffer(gl.NONE);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }

    /** the number by which the points of a model know what they are made of */
    paintNumber = (material: Material): number => {
        const key = JSON.stringify(material);
        let n = this.paintNumbers.get(key);
        if (n === undefined) {
            n = this.paints.length;
            this.paints.push(material);
            this.paintNumbers.set(key, n);
        }
        return n;
    };

    /** the patterns: square pictures, one under the other */
    setPatterns(names: string[], size: number, pixels: Uint8Array) {
        this.gl.deleteTexture(this.patternTexture);
        this.patternTexture = patternArray(this.gl, size, names.length, pixels);
        this.patternNames = names;
        this.paintsSent = 0;
    }

    upload(model: Model): CardModel {
        const gl = this.gl;
        const vao = gl.createVertexArray()!;
        gl.bindVertexArray(vao);
        const points = gl.createBuffer()!;
        gl.bindBuffer(gl.ARRAY_BUFFER, points);
        gl.bufferData(gl.ARRAY_BUFFER, model.vertices, gl.STATIC_DRAW);
        const index = gl.createBuffer()!;
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, index);
        gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, model.index, gl.STATIC_DRAW);
        for (let i = 0; i < 6; i++) gl.enableVertexAttribArray(i);
        gl.vertexAttribPointer(0, 3, gl.SHORT, false, VERTEX_BYTES, 0);
        gl.vertexAttribPointer(1, 2, gl.UNSIGNED_BYTE, true, VERTEX_BYTES, 6);
        gl.vertexAttribPointer(2, 4, gl.BYTE, true, VERTEX_BYTES, 8);
        gl.vertexAttribIPointer(3, 2, gl.UNSIGNED_BYTE, VERTEX_BYTES, 12);
        gl.vertexAttribIPointer(4, 1, gl.UNSIGNED_SHORT, VERTEX_BYTES, 14);
        gl.vertexAttribPointer(5, 2, gl.FLOAT, false, VERTEX_BYTES, 16);
        gl.bindVertexArray(null);
        return {
            vao,
            buffers: [points, index],
            legs: model.legs,
            under: model.under,
            over: model.over,
            kind: model.index instanceof Uint32Array ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT,
            bytes: model.index.BYTES_PER_ELEMENT,
            usedAt: 0,
        };
    }

    drop(model: CardModel) {
        this.gl.deleteVertexArray(model.vao);
        for (const buffer of model.buffers) this.gl.deleteBuffer(buffer);
    }

    /** where the bones of a figure go */
    rowOffset(row: number) {
        return row * BONE_WIDTH * 4;
    }
    static readonly rows = ROWS;

    private sendPaints() {
        if (this.paintsSent === this.paints.length) return;
        this.paintsSent = this.paints.length;
        const gl = this.gl;
        const data = new Float32Array(64 * 4 * 32 * 4);
        this.paints.forEach((p, i) => {
            const pattern = p.p ? this.patternNames.indexOf(p.p) : -1;
            data.set([...linear(p.c), p.r], i * 16);
            data.set([...linear(p.d ?? p.c), p.m], i * 16 + 4);
            data.set([...linear(p.e ?? p.c), p.h], i * 16 + 8);
            data.set([pattern, p.k, p.g, p.t], i * 16 + 12);
        });
        gl.bindTexture(gl.TEXTURE_2D, this.paintTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 64 * 4, 32, gl.RGBA, gl.FLOAT, data);
    }

    private makeCanvas(samples: number) {
        if (this.canvasSamples === samples) return;
        const gl = this.gl;
        this.canvasSamples = samples;
        if (this.canvas) gl.deleteFramebuffer(this.canvas);
        for (const part of this.canvasParts) gl.deleteRenderbuffer(part);
        this.canvas = gl.createFramebuffer()!;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.canvas);
        this.canvasParts = [];
        for (const [format, place] of [[gl.RGBA8, gl.COLOR_ATTACHMENT0], [gl.DEPTH_COMPONENT16, gl.DEPTH_ATTACHMENT]]) {
            const part = gl.createRenderbuffer()!;
            gl.bindRenderbuffer(gl.RENDERBUFFER, part);
            if (samples > 0) gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples, format, CANVAS, CANVAS);
            else gl.renderbufferStorage(gl.RENDERBUFFER, format, CANVAS, CANVAS);
            gl.framebufferRenderbuffer(gl.FRAMEBUFFER, place, gl.RENDERBUFFER, part);
            this.canvasParts.push(part);
        }
    }

    /** the biggest picture that fits */
    static readonly biggest = CANVAS;
    /** how many places for pictures the programs use, from the first one on */
    static readonly units = 5;

    /**
     * Finds a place in a sheet of this size for every picture. False when they do not all fit.
     */
    static arrange(sitters: Sitter[], size: number): boolean {
        const shelves = new Shelves(size);
        // (the highest first, so that little room is lost)
        const order = sitters.map((_, i) => i).sort((a, b) => sitters[b].h - sitters[a].h);
        for (const i of order) {
            const s = sitters[i];
            if (!shelves.take(s.w, s.h, s.underAt) || !shelves.take(s.w, s.h, s.overAt)) return false;
        }
        for (const i of order) {
            const s = sitters[i];
            s.shadowAt.w = 0;
            if (s.shadow > 0 && !shelves.take(s.shadowW, s.shadowH, s.shadowAt)) return false;
        }
        return true;
    }

    /**
     * Paints everyone into `target` (a framebuffer of `size` × `size`, its first row at the top of the pictures).
     * `rows`: how many rows of `bones` are filled.
     */
    paint(sitters: Sitter[], rows: number, target: WebGLFramebuffer | null, size: number, quality: Quality) {
        const gl = this.gl;
        const samples = Math.min(quality.samples, gl.getParameter(gl.MAX_SAMPLES) as number);
        this.makeCanvas(samples);
        // (whoever used the card before may have left these on: they would change our numbers)
        gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        this.sendPaints();
        gl.bindTexture(gl.TEXTURE_2D, this.boneTexture);
        gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, BONE_WIDTH, rows, gl.RGBA, gl.FLOAT, this.bones, 0);

        gl.disable(gl.BLEND);
        gl.disable(gl.STENCIL_TEST);
        gl.enable(gl.CULL_FACE);
        gl.cullFace(gl.BACK);
        gl.frontFace(gl.CCW);
        gl.depthMask(true);
        gl.colorMask(true, true, true, true);
        gl.depthFunc(gl.LESS);
        gl.enable(gl.SCISSOR_TEST);

        const bind = (unit: number, kind: number, texture: WebGLTexture) => {
            gl.activeTexture(gl.TEXTURE0 + unit);
            gl.bindTexture(kind, texture);
        };
        bind(0, gl.TEXTURE_2D, this.boneTexture);
        bind(1, gl.TEXTURE_2D, this.paintTexture);
        bind(2, gl.TEXTURE_2D_ARRAY, this.patternTexture);

        // the sheet starts empty
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, size, size);
        gl.scissor(0, 0, size, size);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT);

        // ---- the shadows figures throw on themselves
        const shades = new Map<Sitter, Rect>();
        const shadeSize = quality.shade;
        if (shadeSize > 0) {
            gl.bindFramebuffer(gl.FRAMEBUFFER, this.shadeBuffer);
            gl.enable(gl.DEPTH_TEST);
            gl.viewport(0, 0, SHADE_SHEET, SHADE_SHEET);
            gl.scissor(0, 0, SHADE_SHEET, SHADE_SHEET);
            gl.clearDepth(1);
            gl.clear(gl.DEPTH_BUFFER_BIT);
            gl.enable(gl.POLYGON_OFFSET_FILL);
            gl.polygonOffset(1.5, 3);
            gl.useProgram(this.shade.program);
            gl.uniform1i(this.shade.at.uBones, 0);
            this.shadeShelves.reset();
            for (const s of sitters) {
                const at = { x: 0, y: 0, w: 0, h: 0 };
                const sharper = s.close ? 8 : s.w > 420 ? 4 : s.w > 210 ? 2 : 1;
                const wide = Math.min(SHADE_SHEET, shadeSize * sharper);
                if (!this.shadeShelves.take(wide, wide, at)) break;
                shades.set(s, at);
                gl.viewport(at.x, at.y, at.w, at.h);
                gl.scissor(at.x + 1, at.y + 1, at.w - 2, at.h - 2);
                gl.uniform1i(this.shade.at.uRow, s.row);
                gl.uniform1f(this.shade.at.uSize, s.size);
                gl.uniform4f(this.shade.at.uView, 1, 1, 0, 0);
                this.draw(s, s.noLegs ? s.model.legs : 0, s.model.legs + s.model.under + s.model.over);
            }
            gl.disable(gl.POLYGON_OFFSET_FILL);
        }
        bind(3, gl.TEXTURE_2D, this.shadeTexture);

        // ---- the figures, as many at a time as fit
        const jobs: Job[] = [];
        for (const s of sitters) {
            jobs.push(
                { sitter: s, what: What.Under, at: { x: 0, y: 0, w: s.w, h: s.h }, to: s.underAt },
                { sitter: s, what: What.Over, at: { x: 0, y: 0, w: s.w, h: s.h }, to: s.overAt },
            );
        }
        jobs.sort((a, b) => b.at.h - a.at.h);
        for (const s of sitters) {
            if (s.shadowAt.w > 0) {
                jobs.push({
                    sitter: s,
                    what: What.Shadow,
                    at: { x: 0, y: 0, w: s.shadowAt.w, h: s.shadowAt.h },
                    to: s.shadowAt,
                });
            }
        }
        for (let first = 0; first < jobs.length;) {
            this.shelves.reset();
            let last = first;
            while (last < jobs.length && this.shelves.take(jobs[last].at.w, jobs[last].at.h, jobs[last].at)) last++;
            if (last === first) {
                first++; // too big for the painting: left out
                continue;
            }
            this.paintSome(jobs, first, last, shades);
            this.finishSome(jobs, first, last, target, size, quality);
            first = last;
        }

        gl.disable(gl.SCISSOR_TEST);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        gl.bindVertexArray(null);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.activeTexture(gl.TEXTURE2);
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, null);
        gl.activeTexture(gl.TEXTURE0);
    }

    private draw(s: Sitter, from: number, to: number) {
        const gl = this.gl;
        if (to <= from) return;
        gl.bindVertexArray(s.model.vao);
        gl.drawElements(gl.TRIANGLES, to - from, s.model.kind, from * s.model.bytes);
    }

    private paintSome(jobs: Job[], first: number, last: number, shades: Map<Sitter, Rect>) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, this.canvas);
        gl.viewport(0, 0, CANVAS, CANVAS);
        gl.scissor(0, 0, CANVAS, CANVAS);
        gl.enable(gl.DEPTH_TEST);
        gl.clearColor(0, 0, 0, 0);
        gl.clearDepth(1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

        let program: Program | null = null;
        for (let i = first; i < last; i++) {
            const { sitter: s, what, at } = jobs[i];
            if (what === What.Shadow) continue;
            if (s.close) this.closeUp ??= makeProgram(gl, figureVertex(true), figureFragment(true), FIGURE_NAMES);
            const wanted = s.close ? this.closeUp! : this.figure;
            if (program !== wanted) {
                program = wanted;
                gl.useProgram(program.program);
                gl.uniform1i(program.at.uBones, 0);
                gl.uniform1i(program.at.uPaint, 1);
                gl.uniform1i(program.at.uPatterns, 2);
                gl.uniform1i(program.at.uShadow, 3);
            }
            gl.viewport(at.x, at.y, at.w, at.h);
            gl.scissor(at.x, at.y, at.w, at.h);
            gl.uniform1i(program.at.uRow, s.row);
            gl.uniform1f(program.at.uSize, s.size);
            gl.uniform1f(program.at.uLevel, s.level);
            gl.uniform4f(
                program.at.uView,
                (2 * s.scale) / s.w,
                (2 * s.scale) / s.h,
                (2 * s.x) / s.w - 1,
                (2 * s.y) / s.h - 1,
            );
            const shade = shades.get(s);
            gl.uniform1f(program.at.uShadeSize, shade ? SHADE_SHEET : 0);
            if (shade) {
                gl.uniform4f(
                    program.at.uShade,
                    shade.x / SHADE_SHEET,
                    shade.y / SHADE_SHEET,
                    shade.w / SHADE_SHEET,
                    shade.h / SHADE_SHEET,
                );
            }
            gl.uniform4fv(program.at.uWater, s.water);
            gl.uniform4fv(program.at.uCold, s.cold);
            gl.uniform3fv(program.at.uLight, s.light);
            const { legs, under, over } = s.model;
            if (what === What.Under) this.draw(s, s.noLegs ? legs : 0, legs + under);
            else this.draw(s, legs + under, legs + under + over);
        }

        const flat = this.ground;
        gl.useProgram(flat.program);
        gl.uniform1i(flat.at.uBones, 0);
        gl.disable(gl.DEPTH_TEST);
        for (let i = first; i < last; i++) {
            const { sitter: s, what, at } = jobs[i];
            if (what !== What.Shadow) continue;
            gl.viewport(at.x, at.y, at.w, at.h);
            gl.scissor(at.x, at.y, at.w, at.h);
            gl.uniform1i(flat.at.uRow, s.row);
            gl.uniform1f(flat.at.uSize, s.size);
            gl.uniform1f(flat.at.uLevel, s.level);
            gl.uniform1f(flat.at.uReach, s.shadow);
            const k = 2 * s.scale * SHADOW_SIZE;
            gl.uniform4f(
                flat.at.uView,
                k / s.shadowW,
                k / s.shadowH,
                (2 * s.shadowX) / s.shadowW - 1,
                (2 * s.shadowY) / s.shadowH - 1,
            );
            this.draw(s, 0, s.model.legs + s.model.under + s.model.over);
        }

        gl.bindFramebuffer(gl.READ_FRAMEBUFFER, this.canvas);
        gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, this.resolved);
        gl.scissor(0, 0, CANVAS, CANVAS);
        gl.blitFramebuffer(0, 0, CANVAS, CANVAS, 0, 0, CANVAS, CANVAS, gl.COLOR_BUFFER_BIT, gl.NEAREST);
        gl.invalidateFramebuffer(gl.READ_FRAMEBUFFER, [gl.COLOR_ATTACHMENT0, gl.DEPTH_ATTACHMENT]);
    }

    private finishSome(
        jobs: Job[],
        first: number,
        last: number,
        target: WebGLFramebuffer | null,
        size: number,
        quality: Quality,
    ) {
        const gl = this.gl;
        gl.bindFramebuffer(gl.FRAMEBUFFER, target);
        gl.viewport(0, 0, size, size);
        gl.scissor(0, 0, size, size);
        gl.disable(gl.DEPTH_TEST);
        gl.disable(gl.CULL_FACE);
        const program = this.finish;
        gl.useProgram(program.program);
        gl.activeTexture(gl.TEXTURE4);
        gl.bindTexture(gl.TEXTURE_2D, this.painting);
        gl.uniform1i(program.at.uPainting, 4);
        gl.uniform2f(program.at.uTexel, 1 / CANVAS, 1 / CANVAS);
        gl.bindVertexArray(this.corners);
        for (let i = first; i < last; i++) {
            const { sitter: s, what, at, to } = jobs[i];
            gl.uniform4f(program.at.uFrom, at.x, at.y, at.w, at.h);
            // the painting has its first row at the bottom, the sheet at the top
            gl.uniform4f(
                program.at.uTo,
                (2 * to.x) / size - 1,
                (2 * (to.y + to.h)) / size - 1,
                (2 * to.w) / size,
                (-2 * to.h) / size,
            );
            if (what === What.Shadow) {
                gl.uniform4f(program.at.uEdge, 0, 0, Math.max(0.6, s.scale * 0.018), s.shadowDark);
            } else {
                const wide = quality.outline * Math.max(0.55, Math.min(2.6, s.scale / 34));
                gl.uniform4f(program.at.uEdge, wide, quality.dark * s.line, 0, 0);
            }
            gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
        }
        gl.enable(gl.CULL_FACE);
    }

    free() {
        const gl = this.gl;
        for (const p of [this.figure, this.closeUp, this.shade, this.ground, this.finish]) {
            if (p) gl.deleteProgram(p.program);
        }
        for (const t of [this.boneTexture, this.paintTexture, this.patternTexture, this.painting, this.shadeTexture]) {
            gl.deleteTexture(t);
        }
        for (const f of [this.canvas, this.resolved, this.shadeBuffer]) gl.deleteFramebuffer(f);
        for (const r of this.canvasParts) gl.deleteRenderbuffer(r);
        gl.deleteVertexArray(this.corners);
        gl.deleteBuffer(this.cornerBuffer);
    }
}

function makeProgram(gl: WebGL2RenderingContext, vertex: string, fragment: string, names: string[]): Program {
    const program = gl.createProgram()!;
    const shaders = ([[gl.VERTEX_SHADER, vertex], [gl.FRAGMENT_SHADER, fragment]] as const).map(([kind, text]) => {
        const shader = gl.createShader(kind)!;
        gl.shaderSource(shader, text);
        gl.compileShader(shader);
        gl.attachShader(program, shader);
        return shader;
    });
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
        const why = shaders.map((s) => gl.getShaderInfoLog(s)).join("\n") + gl.getProgramInfoLog(program);
        throw new Error(`the figures cannot be painted here: ${why}`);
    }
    for (const shader of shaders) gl.deleteShader(shader);
    const at: Program["at"] = {};
    for (const name of names) at[name] = gl.getUniformLocation(program, name);
    return { program, at };
}

function filter(gl: WebGL2RenderingContext, kind: number, how: number) {
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, how);
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, how);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
}

function floatTexture(gl: WebGL2RenderingContext, w: number, h: number): WebGLTexture {
    const texture = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, w, h);
    filter(gl, gl.TEXTURE_2D, gl.NEAREST);
    return texture;
}

function patternArray(gl: WebGL2RenderingContext, size: number, count: number, pixels: Uint8Array): WebGLTexture {
    const texture = gl.createTexture()!;
    const kind = gl.TEXTURE_2D_ARRAY;
    gl.bindTexture(kind, texture);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage3D(kind, 0, gl.RGBA8, size, size, count, 0, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
    gl.generateMipmap(kind);
    gl.texParameteri(kind, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(kind, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(kind, gl.TEXTURE_WRAP_T, gl.REPEAT);
    return texture;
}

/** "#rrggbb" as amounts of light */
function linear(color: string): [number, number, number] {
    const n = Number.parseInt(color.slice(1), 16);
    const one = (v: number) => {
        const c = v / 255;
        return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
    };
    return [one((n >> 16) & 255), one((n >> 8) & 255), one(n & 255)];
}
