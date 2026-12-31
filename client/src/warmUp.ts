import * as PIXI from "pixi.js-legacy";
import { auraProgram } from "./aura/auraArt.ts";
import { auraKinds } from "./aura/shaders.ts";
import { getCurtain } from "./aurora.ts";
import { frostProgram } from "./chillScreen.ts";
import { drawPads, padSheet } from "./objects/lootPads.ts";
import { drawPuffs } from "./objects/particles.ts";
import { perfMode } from "./perfMode.ts";
import { sweepProgram } from "./shadowSweep.ts";
import { trackProgram } from "./sledTracks.ts";

//
// Some things are made the first time they are needed: a program for the graphics card, the discs
// that loot lies on. Each stops the game for a moment, a program for up to a tenth of a second,
// and the first time is always in the middle of a match. So they are made ahead: one after the
// other on the start screen, and without a break while somebody waits who has pressed Play.
//

/** seconds between two jobs while nobody waits */
const BREAK = 0.12;

/** does a part of its work, and says whether that was all */
type Job = () => boolean;

/** what pixi does to make a program out of its two texts, and what has been done already when it does */
const DONE = ["createShader", "shaderSource", "compileShader", "attachShader", "linkProgram", "bindAttribLocation"];

/**
 * Makes a program for the graphics card. Where the browser can, it works on it beside the page,
 * and pixi, which would wait for it, only gets it when it is finished.
 */
function program(renderer: PIXI.Renderer, get: () => PIXI.Program): Job {
    const { gl } = renderer;
    const beside = gl.getExtension("KHR_parallel_shader_compile");
    let made: WebGLProgram | null = null;
    let madeFor = -1;
    let placed = false;
    const finished = () => gl.getProgramParameter(made!, beside!.COMPLETION_STATUS_KHR);
    return () => {
        if (gl.isContextLost()) return true;
        const wanted = get();
        if (wanted.glPrograms[renderer.CONTEXT_UID]) return true;
        if (!beside) {
            renderer.shader.bind(new PIXI.Shader(wanted), true);
            return true;
        }
        if (!made) {
            madeFor = renderer.CONTEXT_UID;
            made = gl.createProgram()!;
            for (
                const [kind, text] of [[gl.VERTEX_SHADER, wanted.vertexSrc], [gl.FRAGMENT_SHADER, wanted.fragmentSrc]]
            ) {
                const shader = gl.createShader(kind as number)!;
                gl.shaderSource(shader, text as string);
                gl.compileShader(shader);
                gl.attachShader(made, shader);
                gl.deleteShader(shader);
            }
            gl.linkProgram(made);
            return false;
        }
        // (the browser has taken the card away in the meantime, and what was on it)
        if (madeFor !== renderer.CONTEXT_UID) return true;
        if (!finished()) return false;
        if (!placed) {
            // what each point brings along is in the order of the alphabet, as pixi has it
            placed = true;
            const names: string[] = [];
            const count = gl.getProgramParameter(made, gl.ACTIVE_ATTRIBUTES) as number;
            for (let i = 0; i < count; i++) names.push(gl.getActiveAttrib(made, i)!.name);
            names.filter((name) => !name.startsWith("gl_")).sort().forEach((name, i) => {
                gl.bindAttribLocation(made!, i, name);
            });
            gl.linkProgram(made);
            return false;
        }
        const answers: Record<string | symbol, unknown> = { createProgram: () => made, deleteShader: () => {} };
        for (const name of DONE) answers[name] = () => {};
        const card = new Proxy(gl, {
            get(real, name) {
                const own = answers[name] ?? Reflect.get(real, name);
                return typeof own === "function" && !(name in answers) ? own.bind(real) : own;
            },
        });
        wanted.glPrograms[renderer.CONTEXT_UID] = PIXI.generateProgram(card, wanted);
        return true;
    };
}

/** the programs of pixi's own things */
function* pixiPrograms(renderer: PIXI.Renderer) {
    const { batch, tilingSprite } = renderer.plugins as Record<string, Record<string, PIXI.Shader | undefined>>;
    // sprites, the clouds under the sleigh
    for (const shader of [batch?._shader, tilingSprite?.simpleShader]) {
        if (shader) yield () => shader.program;
    }
    // what the lights at night throw, and the aurora
    yield () => new PIXI.MeshMaterial(PIXI.Texture.WHITE).program;
    // roofs at night, and when one dies
    yield () => new PIXI.ColorMatrixFilter().program;
}

export class WarmUp {
    private readonly jobs: Job[] = [];
    private pause = 1;

    constructor(renderer: PIXI.IRenderer) {
        if (renderer instanceof PIXI.Renderer) {
            const add = (get: () => PIXI.Program) => this.jobs.push(program(renderer, get));
            for (const get of pixiPrograms(renderer)) add(get);
            if (!perfMode.enabled) {
                add(trackProgram);
                add(frostProgram);
                add(sweepProgram);
            }
            for (const kind of auraKinds) add(() => auraProgram(kind));
        }
        const draw = (it: () => void) => this.jobs.push(() => (it(), true));
        draw(drawPuffs);
        if (!perfMode.enabled) draw(getCurtain);
        this.jobs.push(() => {
            if (!drawPads(6)) return false;
            // (all of them go to the card at once)
            if (renderer instanceof PIXI.Renderer) renderer.texture.bind(padSheet(), 0);
            return true;
        });
    }

    get done() {
        return !this.jobs.length;
    }

    /** `hurry`: somebody waits for a match to start */
    update(dt: number, hurry: boolean) {
        this.pause -= dt;
        if (this.pause > 0 && !hurry) return;
        // (in a hurry all of them, side by side)
        const end = performance.now() + 12;
        for (const job of hurry ? [...this.jobs] : this.jobs.slice(0, 1)) {
            let done = true;
            try {
                done = job();
            } catch (err) {
                // (then it is made when it is needed, like before)
                console.warn("Could not make something ahead", err);
            }
            if (done) {
                this.jobs.splice(this.jobs.indexOf(job), 1);
                this.pause = BREAK;
            }
            if (performance.now() >= end) return;
        }
    }
}
