import * as PIXI from "pixi.js-legacy";

//
// Long shadows with smooth edges, all of them at once. Each outline is drawn a single time, where
// its shadow begins, in a red that says how many steps it goes on from there. Then the picture is
// moved along the ground and laid over itself, one step less for each step: by 1, 2 and 3 steps,
// what came out of that by 4, 8 and 12, and that by 16, 32 and 48. Three rounds make 63 steps,
// however many shadows there are.
//

/** this far a shadow can go on from one outline: a step is a pixel of the picture */
export const STEPS = 63;
/** the last steps of a shadow, in which it fades */
const FADE = 1.5;
/** a piece reaches this far into the next one, so no light comes through between them */
export const OVERLAP = FADE + 1;
/** a step in the red, of 255 */
const LEVEL = 4;
const ROUNDS = [1, 4, 16];

const VERTEX = `
precision highp float;
attribute vec2 aVertexPosition;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec4 uTo;
uniform vec4 uFrom;
varying vec2 vAt;
void main() {
    vAt = uFrom.xy + aVertexPosition * uFrom.zw;
    vec3 at = projectionMatrix * translationMatrix * vec3(uTo.xy + aVertexPosition * uTo.zw, 1.0);
    gl_Position = vec4(at.xy, 0.0, 1.0);
}`;

const FRAGMENT = `
precision highp float;
varying vec2 vAt;
uniform sampler2D uMap;
uniform vec2 uStep;
uniform float uFall;
uniform float uFade;
uniform vec4 uShade;
void main() {
    // how far the shadow goes on from here, and how much of the pixel it covers
    float far = 0.0;
    float solid = 0.0;
    float best = 0.0;
    for (int i = 0; i < 4; i++) {
        vec4 c = texture2D(uMap, vAt - uStep * float(i));
        float left = c.r / max(c.a, 0.004) - uFall * float(i);
        float covers = c.a * clamp(left / uFade, 0.0, 1.0);
        // of two that cover it alike, the one that goes on for longer
        float good = covers + left * 0.02;
        if (covers > 0.0 && good > best) {
            best = good;
            far = left;
            solid = c.a;
        }
    }
    float shade = solid * clamp(far / uFade, 0.0, 1.0);
    gl_FragColor = uShade.a > 0.5
        ? vec4(mix(vec3(1.0), uShade.rgb, shade), 1.0)
        : vec4(far * solid, 0.0, 0.0, solid);
}`;

export const sweepProgram = () => PIXI.Program.from(VERTEX, FRAGMENT, "shadow-sweep");

/** into so many pieces a shadow of this length (in steps) is cut, so none is too long for the rounds */
export const pieces = (long: number) => Math.max(1, Math.ceil(long / (STEPS - OVERLAP)));

/** the colour that says how many steps an outline's shadow goes on */
export const stepsTint = (steps: number) => Math.min(255, Math.max(0, Math.round(steps * LEVEL))) << 16;

export class ShadowSweep {
    /** as much is drawn beyond the left and the upper edge: a shadow can come in from there */
    readonly margin: { x: number; y: number };
    private width = 0;
    private height = 0;
    private maps: PIXI.RenderTexture[] = [];
    private readonly rounds: PIXI.Mesh<PIXI.Shader>[];

    constructor(private readonly renderer: PIXI.IRenderer, private readonly dir: { x: number; y: number }) {
        this.margin = { x: Math.ceil(dir.x * (STEPS + 1)), y: Math.ceil(dir.y * (STEPS + 1)) };
        const quad = new PIXI.Geometry()
            .addAttribute("aVertexPosition", [0, 0, 1, 0, 1, 1, 0, 1], 2)
            .addIndex([0, 1, 2, 0, 2, 3]);
        this.rounds = ROUNDS.map((step) =>
            new PIXI.Mesh(
                quad,
                new PIXI.Shader(sweepProgram(), {
                    uMap: PIXI.Texture.EMPTY,
                    uTo: [0, 0, 1, 1],
                    uFrom: [0, 0, 1, 1],
                    uStep: [0, 0],
                    uFall: (step * LEVEL) / 255,
                    uFade: (FADE * LEVEL) / 255,
                    uShade: [1, 1, 1, 0],
                }),
            )
        );
    }

    /** the last round, which paints the finished shadows: for the picture they go into */
    get shade(): PIXI.DisplayObject {
        return this.rounds[ROUNDS.length - 1];
    }

    private resize(width: number, height: number) {
        if (this.width === width && this.height === height) return;
        this.width = width;
        this.height = height;
        for (const map of this.maps) map.destroy(true);
        const w = width + this.margin.x;
        const h = height + this.margin.y;
        this.maps = [0, 1].map(() => PIXI.RenderTexture.create({ width: w, height: h, resolution: 1 }));
        this.rounds.forEach((round, i) => {
            const { uniforms } = round.shader;
            uniforms.uStep = [(this.dir.x * ROUNDS[i]) / w, (this.dir.y * ROUNDS[i]) / h];
            const last = i === ROUNDS.length - 1;
            uniforms.uTo = last ? [0, 0, width, height] : [0, 0, w, h];
            uniforms.uFrom = last ? [this.margin.x / w, this.margin.y / h, width / w, height / h] : [0, 0, 1, 1];
        });
    }

    /** all but the last round: `outlines` is as big as the picture and its margin */
    run(outlines: PIXI.DisplayObject, width: number, height: number, colour: [number, number, number]) {
        this.resize(width, height);
        this.renderer.render(outlines as never, { renderTexture: this.maps[0], clear: true });
        this.rounds.forEach((round, i) => {
            const { uniforms } = round.shader;
            uniforms.uMap = this.maps[i % 2];
            if (i === ROUNDS.length - 1) uniforms.uShade = [...colour, 1];
            else this.renderer.render(round as never, { renderTexture: this.maps[1 - (i % 2)], clear: true });
        });
    }

    free() {
        for (const map of this.maps) map.destroy(true);
        this.maps = [];
        this.width = this.height = 0;
    }
}
