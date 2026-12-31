import * as PIXI from "pixi.js-legacy";

import { math } from "../../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import { AuraArt } from "../aura/auraArt.ts";
import { device } from "../device.ts";
import { sheets, When } from "../sheets.ts";
import { CAMP_HEIGHTS, CAMP_LIGHTS, CAMP_VIEW } from "./camp.ts";
import { type Frame, heightAt } from "./framing.ts";

//
// The winter camp from above, behind your character on the start screen, in the Loadout and next
// to the battle pass: a picture made in 3D (client/art/prismfall3d/camp.py), and on top of it
// everything that moves. Trees and roofs lean away as the eye moves with the mouse, the fire
// flickers, lamps and fairy lights twinkle, snow falls past you, smoke comes from the chimney,
// and a husky sleeps through all of it.
//
// Places are in game units from the middle of the rug, where the character stands.
//

/** the dusk at the picture's edge, shown until it has loaded */
export const DUSK = 0x3d4a70;

const FIRE = v2.create(3, -4);
const CHIMNEY = v2.create(-16.35, 8.2);
const HUSKY = v2.create(-0.35, -4.3);
/** how much smaller than somebody's aura the campfire is */
const FIRE_SIZE = 0.6;
/** how far the top of something leans over when the eye is as far out as it goes, for each unit of its height */
const LEAN = 0.055;
/** snow begins to fall so high up */
const SKY = 15;

interface Floater {
    sprite: PIXI.Sprite;
    age: number;
    life: number;
    pos: Vec2;
    vel: Vec2;
    /** size at the start and at the end, in units */
    from: number;
    to: number;
    alpha: number;
    sway: number;
    phase: number;
    /** slows down on its way */
    drag: number;
}

type FloaterKind = "flame" | "spark" | "smoke" | "breath" | "sleep" | "glitter" | "puff";

interface Flake {
    sprite: PIXI.Sprite;
    x: number;
    y: number;
    /** how high it still is */
    z: number;
    speed: number;
    size: number;
    phase: number;
}

/** a round picture that is made once, by painting on a square of `size` */
function painted(name: string, size: number, paint: (g: CanvasRenderingContext2D, middle: number) => void) {
    if (!PIXI.utils.TextureCache[name]) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        paint(canvas.getContext("2d")!, size / 2);
        PIXI.Texture.addToCache(PIXI.Texture.from(canvas), name);
    }
    return PIXI.Texture.from(name);
}

function gradient(stops: Array<[number, number]>) {
    return (g: CanvasRenderingContext2D, m: number) => {
        const fade = g.createRadialGradient(m, m, 0, m, m, m);
        for (const [at, a] of stops) fade.addColorStop(at, `rgba(255,255,255,${a})`);
        g.fillStyle = fade;
        g.fillRect(0, 0, m * 2, m * 2);
    };
}

/** a soft round glow */
const glowTexture = () => painted("lobby-glow.img", 128, gradient([[0, 1], [0.18, 0.62], [0.45, 0.2], [1, 0]]));
/** light round the edge of the rug */
const ringTexture = () =>
    painted("lobby-ring.img", 256, gradient([[0.5, 0], [0.7, 0.35], [0.76, 1], [0.82, 0.3], [1, 0]]));
const flakeTexture = () => painted("lobby-flake.img", 32, gradient([[0, 1], [0.35, 0.85], [0.7, 0.25], [1, 0]]));
const letterTexture = () =>
    painted("lobby-z.img", 96, (g) => {
        g.font = "900 78px 'Roboto Condensed', Arial, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineJoin = "round";
        g.lineWidth = 12;
        g.strokeStyle = "rgba(30,38,62,0.75)";
        g.strokeText("z", 48, 44);
        g.fillStyle = "#ffffff";
        g.fillText("z", 48, 44);
    });

const VERTEX = `
precision highp float;
attribute vec2 aPlace;
attribute vec2 aPart;
attribute float aHigh;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform vec2 uEye;
uniform float uTime;
varying vec2 vPart;
varying vec3 vLight;
void main() {
    vPart = aPart;
    // northern lights, somewhere above: what they throw on the snow comes and goes
    float a = sin(aPlace.x * 0.21 + aPlace.y * 0.33 + uTime * 0.31) * sin(aPlace.x * 0.13 - aPlace.y * 0.17 + uTime * 0.19);
    float b = sin(aPlace.x * 0.17 - aPlace.y * 0.28 - uTime * 0.23) * sin(aPlace.y * 0.15 + uTime * 0.13);
    vLight = 1.0 + vec3(0.02, 0.17, 0.12) * max(a, 0.0) + vec3(0.13, 0.03, 0.2) * max(b, 0.0);
    vec2 at = vec2(aPlace.x, -aPlace.y) + uEye * aHigh;
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(at, 1.0)).xy, 0.0, 1.0);
}`;

const FRAGMENT = `
precision mediump float;
varying vec2 vPart;
varying vec3 vLight;
uniform sampler2D uSampler;
uniform float uShown;
uniform float uDim;
void main() {
    gl_FragColor = vec4(texture2D(uSampler, vPart).rgb * vLight * uDim, 1.0) * uShown;
}`;

export const campProgram = () => PIXI.Program.from(VERTEX, FRAGMENT, "camp");

/** the picture on a net with a knot every half a unit, each as high as what is there */
function net() {
    const { columns, rows } = CAMP_HEIGHTS;
    const { x0, x1, y0, y1 } = CAMP_VIEW;
    const place = new Float32Array(columns * rows * 2);
    const part = new Float32Array(columns * rows * 2);
    const high = new Float32Array(columns * rows);
    const index = new Uint16Array((columns - 1) * (rows - 1) * 6);
    for (let j = 0, n = 0, k = 0; j < rows; j++) {
        for (let i = 0; i < columns; i++, n++) {
            const [u, v] = [i / (columns - 1), j / (rows - 1)];
            const [x, y] = [x0 + (x1 - x0) * u, y1 - (y1 - y0) * v];
            place.set([x, y], n * 2);
            part.set([u, v], n * 2);
            // (the rim stays where it is, or there would be a gap at the edge of the screen)
            high[n] = i && j && i < columns - 1 && j < rows - 1 ? heightAt(x, y) : 0;
            if (i === columns - 1 || j === rows - 1) continue;
            index.set([n, n + 1, n + columns, n + 1, n + columns + 1, n + columns], k);
            k += 6;
        }
    }
    return new PIXI.Geometry()
        .addAttribute("aPlace", place as unknown as number[], 2)
        .addAttribute("aPart", part as unknown as number[], 2)
        .addAttribute("aHigh", high as unknown as number[], 1)
        .addIndex(index as unknown as number[]);
}

const rand = (a: number, b: number) => a + Math.random() * (b - a);

export class CampScene {
    /** under the character */
    readonly back = new PIXI.Container();
    /** over them */
    readonly front = new PIXI.Container();
    /** how much of it is there: 0 until the picture has come */
    shown = 0;

    private readonly picture: PIXI.BaseTexture;
    private readonly flat: PIXI.Sprite | undefined;
    private readonly mesh: PIXI.Mesh<PIXI.Shader> | undefined;
    private readonly lights: Array<
        {
            sprite: PIXI.Sprite;
            pos: Vec2;
            high: number;
            size: number;
            alpha: number;
            kind: string;
            speed: number;
            phase: number;
        }
    > = [];
    private readonly ring: PIXI.Sprite;
    private ringPower = 0;
    private ringGoal = 0;
    /** a ring of light that runs outwards */
    private readonly wave: PIXI.Sprite;
    private waveTime = Infinity;
    private readonly firelight: PIXI.Sprite;
    /** the flames are those of an aura, just smaller */
    private readonly flames: AuraArt | undefined;
    private readonly floaters: Floater[] = [];
    private readonly snow: Flake[] = [];
    private time = 0;
    private readonly eye = { x: 0, y: 0 };
    /** how long until the next one of each, and how many there have been */
    private readonly wait: Record<FloaterKind, number> = {
        flame: 0,
        spark: 0.4,
        smoke: 0,
        breath: 1.2,
        sleep: 0.8,
        glitter: 0,
        puff: 0,
    };
    private readonly count: Record<FloaterKind, number> = {
        flame: 0,
        spark: 0,
        smoke: 0,
        breath: 0,
        sleep: 0,
        glitter: 0,
        puff: 0,
    };

    /** `calm`: for slow computers, only what matters */
    constructor(private readonly calm: boolean, canvas: boolean) {
        const small = calm || device.mobile || Math.max(device.screenWidth, device.screenHeight) < 1000;
        this.picture = sheets.open(`img/lobby/camp${small ? "-small" : ""}.webp`, { when: When.First });
        const { x0, x1, y0, y1 } = CAMP_VIEW;
        if (canvas) {
            this.flat = new PIXI.Sprite(new PIXI.Texture(this.picture));
            this.flat.position.set(x0, -y1);
            this.back.addChild(this.flat);
        } else {
            const shader = new PIXI.Shader(campProgram(), {
                uSampler: new PIXI.Texture(this.picture),
                uEye: new Float32Array(2),
                uTime: 0,
                uShown: 0,
                uDim: 1,
            });
            this.mesh = new PIXI.Mesh(net(), shader);
            this.back.addChild(this.mesh);
        }

        for (const [x, y, size, color, kind] of CAMP_LIGHTS) {
            // (the lamps without the fairy lights' twinkling)
            if (calm && kind === "bulb") continue;
            const sprite = this.light(this.back, color);
            this.lights.push({
                sprite,
                pos: v2.create(x, y),
                high: heightAt(x, y),
                size,
                alpha: kind === "bulb" ? 0.8 : 0.2,
                kind,
                speed: kind === "bulb" ? 0.7 + Math.random() * 1.5 : 1,
                phase: Math.random() * Math.PI * 2,
            });
        }
        if (!canvas) {
            this.flames = new AuraArt();
            this.flames.under.position.set(FIRE.x, -FIRE.y);
            this.flames.under.scale.set(FIRE_SIZE / 16);
            this.back.addChild(this.flames.under);
        }
        this.ring = this.light(this.back, 0xffffff, ringTexture());
        this.ring.width = this.ring.height = 7.5;
        this.wave = this.light(this.back, 0xffffff, ringTexture());
        this.wave.visible = false;
        // the fire shines on whoever stands beside it, too
        this.firelight = this.light(this.front, 0xff9a45);

        const flakes = calm ? 18 : small ? 40 : 80;
        for (let i = 0; i < flakes; i++) {
            const sprite = new PIXI.Sprite(flakeTexture());
            sprite.anchor.set(0.5);
            this.front.addChild(sprite);
            const flake: Flake = { sprite, x: 0, y: 0, z: 0, speed: 1, size: 1, phase: Math.random() * 6 };
            this.drop(flake);
            flake.z = Math.random() * SKY;
            this.snow.push(flake);
        }
    }

    private light(to: PIXI.Container, color: number, texture = glowTexture()) {
        const sprite = new PIXI.Sprite(texture);
        sprite.anchor.set(0.5);
        sprite.tint = color;
        sprite.blendMode = PIXI.BLEND_MODES.ADD;
        to.addChild(sprite);
        return sprite;
    }

    free() {
        // (it is a big picture: the memory is better used in the match)
        this.picture.destroy();
        this.mesh?.geometry.destroy();
        this.flames?.destroy();
    }

    /** The colour of the light round the rug, or nothing. */
    glow(color: number | undefined) {
        this.ringGoal = color === undefined ? 0 : 1;
        if (color === undefined) return;
        this.ring.tint = color;
    }

    /** something good has happened */
    celebrate(color = 0xffd86b) {
        this.waveTime = 0;
        this.wave.tint = color;
        const colors = [color, 0xffffff, 0xfff1b8];
        for (let i = 0; i < (this.calm ? 14 : 46); i++) this.float("glitter", colors[i % 3]);
    }

    /** somebody has landed on the rug */
    land() {
        for (let i = 0; i < (this.calm ? 6 : 14); i++) this.float("puff");
    }

    private float(kind: FloaterKind, color = 0xffffff, heading = 0) {
        const lit = kind === "flame" || kind === "spark" || kind === "glitter";
        const sprite = new PIXI.Sprite(
            kind === "sleep"
                ? letterTexture()
                : lit || kind === "puff"
                ? glowTexture()
                : PIXI.Texture.from("part-smoke-soft-01.img"),
        );
        sprite.anchor.set(0.5);
        if (lit) sprite.blendMode = PIXI.BLEND_MODES.ADD;
        const f: Floater = {
            sprite,
            age: 0,
            life: 1,
            pos: v2.create(0, 0),
            vel: v2.create(0, 0),
            from: 1,
            to: 1,
            alpha: 1,
            sway: 0,
            phase: rand(0, 6),
            drag: 0,
        };
        const way = rand(0, Math.PI * 2);
        const out = v2.create(Math.cos(way), Math.sin(way));
        switch (kind) {
            case "flame":
                f.pos = v2.add(FIRE, v2.create(rand(-0.38, 0.38), rand(-0.42, 0.18)));
                f.vel = v2.create(rand(-0.15, 0.15), rand(0.7, 1.5));
                f.life = rand(0.35, 0.75);
                f.from = rand(0.8, 1.3);
                f.to = 0.25;
                f.alpha = 0.8;
                sprite.tint = [0xff7a26, 0xffa33c, 0xffc65a][Math.floor(Math.random() * 3)];
                break;
            case "spark":
                // (they fly up, so towards you, and the wind takes them along)
                f.pos = v2.add(FIRE, v2.mul(out, 0.3));
                f.vel = v2.add(v2.mul(out, rand(0.4, 1.5)), v2.create(0.4, 0.25));
                f.life = rand(1.1, 2.4);
                f.from = 0.1;
                f.to = 0.24;
                f.sway = 0.5;
                sprite.tint = 0xffb860;
                break;
            case "smoke":
                f.pos = v2.add(CHIMNEY, v2.create(rand(-0.15, 0.15), 0));
                f.vel = v2.create(rand(0.35, 0.6), rand(0.7, 1));
                f.life = rand(4.5, 6);
                f.from = 0.9;
                f.to = 4.2;
                f.alpha = 0.34;
                sprite.tint = 0xb9c4dd;
                break;
            case "breath": {
                const ahead = v2.create(Math.cos(heading), Math.sin(heading));
                f.pos = v2.mul(ahead, 1.3);
                f.vel = v2.add(v2.mul(ahead, rand(0.5, 0.75)), v2.create(rand(-0.12, 0.12), rand(-0.12, 0.12)));
                f.life = rand(1.1, 1.5);
                f.from = 0.35;
                f.to = 1.3;
                f.alpha = 0.5;
                break;
            }
            case "sleep":
                f.pos = v2.copy(HUSKY);
                f.vel = v2.create(0.16, 0.5);
                f.life = 2.6;
                // z, z, Z
                f.from = 0.26 + (this.count.sleep % 3) * 0.09;
                f.to = 0.42 + (this.count.sleep % 3) * 0.13;
                f.alpha = 0.95;
                f.sway = 0.18;
                break;
            case "glitter":
                f.pos = v2.mul(out, rand(0.8, 1.3));
                f.vel = v2.mul(out, rand(3, 10));
                f.life = rand(0.7, 1.6);
                f.from = rand(0.22, 0.5);
                f.to = 0.05;
                f.drag = 2.6;
                f.sway = 0.3;
                sprite.tint = color;
                break;
            case "puff":
                f.pos = v2.mul(out, 1);
                f.vel = v2.mul(out, rand(2, 4));
                f.life = rand(0.35, 0.6);
                f.from = 0.5;
                f.to = 1.1;
                f.alpha = 0.55;
                f.drag = 4;
                sprite.tint = 0xe8f0ff;
                break;
        }
        // (one that is made between two updates has no size yet: it would fill the whole screen once)
        sprite.visible = false;
        this.floaters.push(f);
        this.front.addChild(sprite);
    }

    private spawn(dt: number, heading: number) {
        /** `row` of them close together, then a pause */
        const due = (kind: FloaterKind, gap: number, row = 1, pause = gap) => {
            this.wait[kind] -= dt;
            if (this.wait[kind] > 0) return;
            this.float(kind, undefined, heading);
            this.wait[kind] = ++this.count[kind] % row === 0 ? pause : gap;
        };
        if (!this.flames) due("flame", 0.12);
        due("spark", (this.calm ? 0.4 : 0.1) + Math.random() * 0.4);
        due("smoke", this.calm ? 1.1 : 0.55);
        due("breath", 0.12, 3, 3.1);
        due("sleep", 0.6, 3, 2.4);
    }

    private drop(flake: Flake) {
        flake.x = rand(-17, 17);
        flake.y = rand(-11, 11);
        flake.z = SKY;
        flake.speed = rand(1.9, 3.4);
        flake.size = rand(0.07, 0.15);
    }

    /**
     * `frame`: where it is on the screen. `eye`: how far the one who looks has moved, -1 to 1.
     * `heading`: which way the character looks. `dim`: less light, behind a window.
     */
    update(dt: number, frame: Frame, eye: { x: number; y: number }, heading: number, dim: number) {
        this.time += dt;
        const { valid } = this.picture;
        const { x0, x1, y0, y1 } = CAMP_VIEW;
        for (const layer of [this.back, this.front]) {
            layer.position.set(frame.x, frame.y);
            layer.scale.set(frame.unit);
        }
        if (valid) this.shown = Math.min(1, this.shown + dt * 2.5);
        const { shown } = this;
        const ease = 1 - Math.exp(-dt * 5);
        this.eye.x += ((this.calm ? 0 : eye.x) - this.eye.x) * ease;
        this.eye.y += ((this.calm ? 0 : eye.y) - this.eye.y) * ease;
        // (the eye goes to the right: what is high comes to the left)
        const leanX = -this.eye.x * LEAN;
        const leanY = -this.eye.y * LEAN;
        if (this.mesh) {
            const { uniforms } = this.mesh.shader;
            uniforms.uEye[0] = leanX;
            uniforms.uEye[1] = leanY;
            uniforms.uTime = this.time;
            uniforms.uShown = shown;
            uniforms.uDim = dim;
        } else if (this.flat && valid) {
            this.flat.width = x1 - x0;
            this.flat.height = y1 - y0;
            this.flat.alpha = shown * dim;
        }

        // (inside the containers one unit is one unit, and y points down)
        const flicker = 0.82 + 0.11 * Math.sin(this.time * 9.7) + 0.07 * Math.sin(this.time * 23.1 + 1)
            + 0.05 * Math.sin(this.time * 5.3 + 4);
        for (const l of this.lights) {
            const fire = l.kind === "fire";
            const beat = fire
                ? flicker
                : l.kind === "bulb"
                ? 0.35 + 0.65 * (0.5 + 0.5 * Math.sin(this.time * l.speed * 2.2 + l.phase))
                : 0.88 + 0.12 * Math.sin(this.time * 3.1 + l.phase) * Math.sin(this.time * 1.3 + l.phase * 2);
            l.sprite.position.set(l.pos.x + leanX * l.high, -l.pos.y + leanY * l.high);
            l.sprite.width = l.sprite.height = l.size * 2 * (fire ? 0.92 + 0.1 * flicker : 1);
            l.sprite.alpha = shown * dim * beat * (fire ? 0.16 : l.alpha);
        }
        this.flames?.update(dt, { type: "aura_blaze", level: 2, alpha: shown * dim * 0.9, dusk: 0.35, wide: 0.12 });
        this.firelight.position.set(FIRE.x * 0.55, -FIRE.y * 0.55);
        this.firelight.width = this.firelight.height = 9;
        this.firelight.alpha = shown * 0.13 * flicker;

        this.ringPower += (this.ringGoal - this.ringPower) * (1 - Math.exp(-dt * 4));
        this.ring.alpha = shown * this.ringPower * (0.5 + 0.1 * Math.sin(this.time * 1.7));
        this.waveTime += dt;
        this.wave.visible = this.waveTime < 0.9;
        if (this.wave.visible) {
            const t = this.waveTime / 0.9;
            this.wave.width = this.wave.height = math.lerp(1 - (1 - t) ** 2, 3, 17);
            this.wave.alpha = shown * (1 - t) ** 1.5;
        }

        for (const flake of this.snow) {
            flake.z -= flake.speed * dt;
            if (flake.z < 0) this.drop(flake);
            const { z } = flake;
            flake.x += (0.35 + 0.3 * Math.sin(this.time * 0.9 + flake.phase)) * dt;
            flake.y -= 0.25 * dt;
            // what is nearer to you is bigger and further out
            const near = 1 + z * 0.05;
            flake.sprite.position.set((flake.x + leanX * 9) * near, (-flake.y + leanY * 9) * near);
            flake.sprite.width = flake.sprite.height = flake.size * (1 + z * 0.13) * 2;
            flake.sprite.alpha = shown * 0.85 * Math.min(1, z * 1.5, (SKY - z) * 0.7);
        }

        if (shown > 0.5) this.spawn(dt, heading);
        for (let i = this.floaters.length - 1; i >= 0; i--) {
            const f = this.floaters[i];
            f.age += dt;
            const t = f.age / f.life;
            if (t >= 1) {
                f.sprite.destroy();
                this.floaters.splice(i, 1);
                continue;
            }
            if (f.drag) f.vel = v2.mul(f.vel, Math.exp(-dt * f.drag));
            f.pos.x += (f.vel.x + Math.cos(f.phase + f.age * 4) * f.sway) * dt;
            f.pos.y += f.vel.y * dt;
            f.sprite.position.set(f.pos.x, -f.pos.y);
            f.sprite.width = f.sprite.height = math.lerp(t, f.from, f.to);
            f.sprite.alpha = f.alpha * Math.min(1, t * 6) * (1 - t) ** 0.8;
            f.sprite.visible = true;
        }
    }
}
