import * as PIXI from "pixi.js-legacy";
import { type AuraDef, AuraDefs, type AuraKind } from "../../../shared/defs/gameObjects/auraDefs.ts";
import { MAX_AURA_LEVEL } from "../../../shared/utils/aura.ts";
import { HAND_Z } from "../people/pose.ts";
import { TILT } from "../people/shaders.ts";
import { auraFragment, auraVertex, NOISE_SIZE, weaveNoise } from "./shaders.ts";

//
// What burns, blows or glows round a player: two halves, one to draw before them and one after.
//

export interface AuraMood {
    /** which one; anything unknown is none */
    type: string;
    /** 0 to 3, how far it has grown in this match */
    level: number;
    /** 0 to 1: fades out at the edge of the screen and when they hide */
    alpha: number;
    /** 0 by day, 1 at night */
    dusk: number;
    /** where they are: it trails behind when they run. Nothing: they are not going anywhere */
    pos?: { x: number; y: number };
    /** how the space they stand in lies on the screen: a step away from you, one up */
    flat?: number;
    high?: number;
    /** just the half behind them, for slow computers */
    simple?: boolean;
    /** how much is seen of the half in front of them, 0..1: a portrait is about who wears it */
    front?: number;
}

/** how much there is of it, and how high it goes, at each level */
const POWER = [0.3, 0.58, 0.8, 1];
const HEIGHT = [1.5, 2.5, 3.4, 4.4];
/** how far from the middle of the player it stands */
const RADIUS = 1.34;
/** seconds that the air a unit above the ground is behind them */
const LAG = 0.03;

let noise: PIXI.BaseTexture | undefined;
let quad: PIXI.Geometry | undefined;

function noiseTexture() {
    if (!noise || noise.destroyed) {
        noise = PIXI.BaseTexture.fromBuffer(weaveNoise(), NOISE_SIZE, NOISE_SIZE, {
            wrapMode: PIXI.WRAP_MODES.REPEAT,
            scaleMode: PIXI.SCALE_MODES.LINEAR,
            mipmap: PIXI.MIPMAP_MODES.OFF,
            alphaMode: PIXI.ALPHA_MODES.NPM,
        });
    }
    return noise;
}

function square() {
    quad ??= new PIXI.Geometry()
        .addAttribute("aVertexPosition", [0, 0, 1, 0, 1, 1, 0, 1], 2)
        .addIndex([0, 1, 2, 0, 2, 3]);
    return quad;
}

const rgb = (hex: string) => {
    const n = Number.parseInt(hex.slice(1), 16);
    return new Float32Array([(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255]);
};

export const auraProgram = (kind: AuraKind) => PIXI.Program.from(auraVertex, auraFragment(kind), `aura-${kind}`);

/** `half`: 1 behind them, -1 before them */
function makeHalf(def: AuraDef, half: number, seed: number) {
    const { colors } = def.look;
    const shader = new PIXI.Shader(auraProgram(def.look.kind), {
        uNoise: noiseTexture(),
        uTime: 0,
        uHalf: half,
        uPower: 0,
        uHigh: 1,
        uWide: 1,
        uSeed: seed,
        uDusk: 0,
        uBurst: 0,
        uFade: 1,
        uLevel: HAND_Z,
        uAxes: new Float32Array([1, TILT]),
        uLean: new Float32Array(2),
        uBox: new Float32Array(4),
        uDeep: rgb(colors[0]),
        uMain: rgb(colors[1]),
        uHot: rgb(colors[2]),
    });
    const mesh = new PIXI.Mesh(square(), shader);
    // (it answers no clicks, and nobody has to know how big it is)
    mesh.eventMode = "none";
    mesh.visible = false;
    return mesh;
}

type Half = ReturnType<typeof makeHalf>;

export class AuraArt {
    /** goes behind the player, and before them */
    readonly under = new PIXI.Container();
    readonly over = new PIXI.Container();

    private type = "";
    private tint = 0xffffff;
    private halves: [Half, Half] | undefined;
    private time = 0;
    private power = 0;
    private high = 0;
    private burst = 0;
    private level = -1;
    private readonly lean = { x: 0, y: 0 };
    private last: { x: number; y: number } | undefined;
    private fade = 0;

    constructor(private readonly seed = Math.random() * 10) {}

    get def(): AuraDef | undefined {
        return AuraDefs[this.type];
    }

    get kind(): AuraKind | undefined {
        return this.def?.look.kind;
    }

    /** the light it throws at night: 0 to about 1 */
    get light() {
        return this.halves ? this.power * this.fade * (this.def?.look.light ?? 1) * (1 + this.burst) : 0;
    }

    get color() {
        return this.tint;
    }

    /** a new player in this place: nothing of the one before is left */
    reset() {
        this.level = -1;
        this.fade = 0;
        this.last = undefined;
        this.lean.x = this.lean.y = 0;
        this.burst = 0;
    }

    hide() {
        this.fade = 0;
        for (const mesh of this.halves ?? []) mesh.visible = false;
    }

    private wear(type: string) {
        if (type === this.type) return;
        this.drop();
        this.type = type;
        const { def } = this;
        if (!def) return;
        this.halves = [makeHalf(def, 1, this.seed), makeHalf(def, -1, this.seed)];
        this.under.addChild(this.halves[0]);
        this.over.addChild(this.halves[1]);
        this.level = -1;
        this.power = 0;
        this.tint = Number.parseInt(def.look.colors[1].slice(1), 16);
    }

    /** it just grew: it flares up */
    flare() {
        this.burst = 1;
    }

    update(dt: number, mood: AuraMood) {
        this.wear(mood.type);
        const { def, halves } = this;
        if (!def || !halves) return;
        const { look } = def;

        const level = Math.max(0, Math.min(MAX_AURA_LEVEL, mood.level));
        // (not when somebody comes into view who has had it for long)
        if (this.level >= 0 && level > this.level) this.flare();
        const first = this.level < 0;
        this.level = level;
        const ease = first ? 1 : 1 - Math.exp(-dt * 3);
        const start = this.type === "aura_spark" && level === 0 ? 0 : POWER[level];
        this.power += (start - this.power) * ease;
        this.high += (HEIGHT[level] * (look.height ?? 1) - this.high) * ease;
        this.burst = Math.max(0, this.burst - dt * 1.5);
        this.time += dt * (look.speed ?? 1) * (1 + this.burst);

        // it is slower than they are
        const { pos } = mood;
        const slow = 1 - Math.exp(-dt * 6);
        const step = pos && this.last && dt > 0 ? 1 / dt : 0;
        const far = step ? Math.hypot(pos!.x - this.last!.x, pos!.y - this.last!.y) > 6 : true;
        this.lean.x += ((far ? 0 : (pos!.x - this.last!.x) * step * LAG) - this.lean.x) * slow;
        this.lean.y += ((far ? 0 : (pos!.y - this.last!.y) * step * LAG) - this.lean.y) * slow;
        this.last = pos && { x: pos.x, y: pos.y };

        const flat = mood.flat ?? 1;
        const up = mood.high ?? TILT;
        const wide = RADIUS * (look.width ?? 1);
        const high = this.high * (1 + 0.35 * this.burst);
        this.fade = mood.alpha;
        const shown = mood.alpha > 0.01 && this.power + this.burst > 0.02;
        for (const [i, mesh] of halves.entries()) {
            mesh.visible = shown && (i === 0 || !mood.simple);
            if (!mesh.visible) continue;
            const { uniforms } = mesh.shader;
            uniforms.uTime = this.time;
            uniforms.uPower = Math.min(1, this.power + this.burst * 0.4);
            uniforms.uFade = mood.alpha * Math.min(1, (this.power + this.burst) * 6) * (i === 1 ? mood.front ?? 1 : 1);
            uniforms.uHigh = high;
            uniforms.uWide = wide;
            uniforms.uDusk = mood.dusk;
            uniforms.uBurst = this.burst;
            uniforms.uAxes[0] = flat;
            uniforms.uAxes[1] = up;
            uniforms.uLean[0] = this.lean.x;
            uniforms.uLean[1] = this.lean.y * flat;
            // as much of the screen as it can reach
            const out = wide * (this.burst > 0 ? 3.6 : 2.7);
            const top = high * 1.3;
            uniforms.uBox[0] = -out - Math.max(0, this.lean.x * top);
            uniforms.uBox[2] = out + Math.max(0, -this.lean.x * top);
            uniforms.uBox[1] = -out * flat - HAND_Z * up - Math.max(0, this.lean.y * flat * top);
            uniforms.uBox[3] = out * flat + (top - HAND_Z) * up + Math.max(0, -this.lean.y * flat * top);
        }
    }

    private drop() {
        for (const mesh of this.halves ?? []) mesh.destroy();
        this.halves = undefined;
        this.type = "";
    }

    destroy() {
        this.drop();
        this.under.destroy();
        this.over.destroy();
    }
}
