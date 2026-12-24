import * as PIXI from "pixi.js-legacy";
import { NOISE_SIZE, weaveNoise } from "../aura/shaders.ts";
import { VIEW } from "../people/avatar.ts";
import type { Person } from "../people/person.ts";
import type { HeroPose } from "../people/pose.ts";
import { sheets, When } from "../sheets.ts";
import { type Frame, look, type Seen } from "./framing.ts";
import lights from "./lights.json" with { type: "json" };
import { flameFragment, flameVertex, mirrorFragment, mirrorVertex, sceneFragment, sceneVertex } from "./shaders.ts";

//
// The clearing at night that your character stands in, on the start screen and in the Loadout:
// pictures made in 3D (client/art/prismfall3d/lobby.py), and everything in them that moves: the
// sky, the fire and its light, lamps and fairy lights, smoke, sparks, breath and snow. Things
// that float have a place in the clearing, so they are as big and as far away as they should be.
//

const FOLDER = "img/lobby/";
const [FIRE_X, FIRE_Y] = lights.fire;
/** how far the eye goes to the side and up, for what is endlessly far away: parts of the picture */
const PEEK_X = 0.0098;
const PEEK_Y = 0.0085;

type Kind = "spark" | "smoke" | "breath" | "glitter" | "powder";

/** something that floats: places and speeds are units in the clearing */
interface Bit {
    sprite: PIXI.Sprite;
    kind: Kind;
    x: number;
    y: number;
    z: number;
    vx: number;
    vy: number;
    vz: number;
    age: number;
    life: number;
    from: number;
    to: number;
    alpha: number;
    sway: number;
    phase: number;
}

interface Flake {
    sprite: PIXI.Sprite;
    x: number;
    y: number;
    z: number;
    fall: number;
    size: number;
    phase: number;
}

interface Lamp {
    sprite: PIXI.Sprite;
    x: number;
    y: number;
    reach: number;
    far: number;
    kind: string;
    speed: number;
    phase: number;
}

const { sin, cos, exp, max, min } = Math;
const rand = (a: number, b: number) => a + Math.random() * (b - a);
/** red, green and blue from 0 to 1, the way a sprite's tint wants them */
const toHex = (c: ArrayLike<number>) =>
    [0, 1, 2].reduce((sum, i) => sum * 256 + Math.round(min(1, max(0, c[i])) * 255), 0);

/** soft shapes, painted once */
function soft(name: string, w: number, h: number, paint: (g: CanvasRenderingContext2D) => void) {
    const key = `lobby-${name}.img`;
    if (!PIXI.utils.TextureCache[key]) {
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        paint(canvas.getContext("2d")!);
        PIXI.Texture.addToCache(PIXI.Texture.from(canvas), key);
    }
    return PIXI.Texture.from(key);
}

function round(stops: Array<[number, number]>) {
    return (g: CanvasRenderingContext2D) => {
        const r = g.canvas.width / 2;
        const fade = g.createRadialGradient(r, r, 0, r, r, r);
        for (const [at, a] of stops) fade.addColorStop(at, `rgba(255,255,255,${a})`);
        g.fillStyle = fade;
        g.fillRect(0, 0, r * 2, r * 2);
    };
}

const glowTexture = () => soft("glow", 128, 128, round([[0, 1], [0.12, 0.66], [0.36, 0.24], [0.68, 0.06], [1, 0]]));
const flakeTexture = () => soft("flake", 64, 64, round([[0, 1], [0.5, 0.85], [0.8, 0.28], [1, 0]]));
/** (out of focus: a disc with a brighter edge) */
const blurTexture = () => soft("blur", 64, 64, round([[0, 0.5], [0.7, 0.62], [0.86, 0.75], [0.97, 0.1], [1, 0]]));
const shadeTexture = () => soft("shade", 128, 128, round([[0, 1], [0.35, 0.72], [0.7, 0.22], [1, 0]]));
const puffTexture = () =>
    soft("puff", 128, 128, (g) => {
        for (const [x, y, r] of [[64, 66, 44], [44, 58, 30], [84, 60, 32], [62, 44, 30], [56, 84, 28], [80, 82, 26]]) {
            const fade = g.createRadialGradient(x, y, 0, x, y, r);
            fade.addColorStop(0, "rgba(255,255,255,0.42)");
            fade.addColorStop(0.55, "rgba(255,255,255,0.2)");
            fade.addColorStop(1, "rgba(255,255,255,0)");
            g.fillStyle = fade;
            g.fillRect(0, 0, 128, 128);
        }
    });
/** light that rises from the ground and fades on the way */
const beamTexture = () =>
    soft("beam", 128, 128, (g) => {
        const up = g.createLinearGradient(0, 128, 0, 0);
        up.addColorStop(0, "rgba(255,255,255,0.95)");
        up.addColorStop(0.3, "rgba(255,255,255,0.42)");
        up.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = up;
        g.fillRect(0, 0, 128, 128);
        g.globalCompositeOperation = "destination-in";
        const side = g.createLinearGradient(0, 0, 128, 0);
        for (const [at, a] of [[0, 0], [0.16, 0.7], [0.3, 1], [0.7, 1], [0.84, 0.7], [1, 0]]) {
            side.addColorStop(at, `rgba(255,255,255,${a})`);
        }
        g.fillStyle = side;
        g.fillRect(0, 0, 128, 128);
    });

function sprite(texture: PIXI.Texture, add = false) {
    const s = new PIXI.Sprite(texture);
    s.anchor.set(0.5);
    if (add) s.blendMode = PIXI.BLEND_MODES.ADD;
    return s;
}

const square = () =>
    new PIXI.Geometry()
        .addAttribute("aVertexPosition", [0, 0, 1, 0, 1, 1, 0, 1], 2)
        .addIndex([0, 1, 2, 0, 2, 3]);

export class LobbyScene {
    /** behind the character, and before it */
    readonly back = new PIXI.Container();
    readonly front = new PIXI.Container();
    /** how much of the pictures is there: they fade in when they have loaded */
    shown = 0;
    /** how bright the fire is at this moment, against how it usually is */
    fire = 1;

    private readonly pictures: PIXI.BaseTexture[] = [];
    private readonly noise: PIXI.BaseTexture;
    private readonly view: PIXI.Mesh<PIXI.Shader>;
    private readonly flame: PIXI.Mesh<PIXI.Shader> | undefined;
    private readonly mirror: PIXI.Mesh<PIXI.Shader> | undefined;
    private readonly lamps: Lamp[] = [];
    private readonly bits: Bit[] = [];
    private readonly flakes: Flake[] = [];
    private readonly beams: PIXI.Sprite[] = [];
    private readonly shades: PIXI.Sprite[] = [];
    private readonly warmth: PIXI.Sprite | undefined;
    private time = rand(0, 200);
    private readonly due: Record<string, number> = { spark: 0, smoke: 0, breath: 1.5 };
    private breaths = 0;
    private readonly shift = { x: 0, y: 0 };
    private readonly seen: Seen = { x: 0, y: 0, size: 1, far: 0 };
    private frame: Frame = { x: 0, y: 0, unit: 1, left: 0, top: 0, width: 1, height: 1 };
    /** the light of the stone: red, green, blue, and where it is going */
    private readonly ring = new Float32Array([0.5, 0.93, 1]);
    private readonly ringTo = [0.5, 0.93, 1];
    private flash = 0;

    /** `calm`: for slow computers: nothing moves but the character */
    constructor(readonly calm: boolean) {
        const picture = (name: string) => {
            const base = sheets.open(`${FOLDER}${name}.webp`, { mipmap: PIXI.MIPMAP_MODES.OFF, when: When.First });
            this.pictures.push(base);
            return base;
        };
        const size = calm ? "-small" : "";
        this.noise = PIXI.BaseTexture.fromBuffer(weaveNoise(), NOISE_SIZE, NOISE_SIZE, {
            wrapMode: PIXI.WRAP_MODES.REPEAT,
            scaleMode: PIXI.SCALE_MODES.LINEAR,
            mipmap: PIXI.MIPMAP_MODES.OFF,
            alphaMode: PIXI.ALPHA_MODES.NPM,
        });
        const mesh = (vertex: string, fragment: string, uniforms: Record<string, unknown>) => {
            const m = new PIXI.Mesh(square(), PIXI.Shader.from(vertex, fragment, uniforms));
            m.eventMode = "none";
            return m as PIXI.Mesh<PIXI.Shader>;
        };
        this.view = mesh(sceneVertex, sceneFragment(calm), {
            uNear: picture(`near${size}`),
            uFar: picture(`far${size}`),
            uDepth: calm ? this.noise : picture("depth"),
            uNoise: this.noise,
            uScreen: new Float32Array(2),
            uFrame: new Float32Array(4),
            uShift: new Float32Array(2),
            uTime: 0,
            uFire: 0,
            uRing: this.ring,
            uPulse: 0,
            uDim: 0,
            uShown: 0,
        });
        this.back.addChild(this.view);

        // what the character does to the stone: a shadow under each foot, and all of it a little
        for (let i = 0; i < 3; i++) {
            const s = sprite(shadeTexture());
            s.tint = 0x04060c;
            this.shades.push(s);
        }
        if (!calm) {
            this.makeLamps();
            this.flame = mesh(flameVertex, flameFragment, { uNoise: this.noise, uTime: 0, uShown: 0 });
            this.back.addChild(this.flame);
            this.mirror = mesh(mirrorVertex, mirrorFragment, {
                uSheet: PIXI.Texture.EMPTY.baseTexture,
                uTo: new Float32Array(4),
                uFrom: new Float32Array(4),
                uShown: 0,
                uBlur: 0,
            });
            this.mirror.visible = false;
            for (const layer of [this.back, this.front]) {
                const beam = sprite(beamTexture(), true);
                beam.anchor.set(0.5, 1);
                this.beams.push(beam);
                layer.addChild(beam);
            }
            this.back.addChild(this.mirror);
            this.warmth = sprite(glowTexture(), true);
            this.warmth.tint = 0xff8a3a;
            this.front.addChild(this.warmth);
            this.makeSnow();
        }
        for (const s of this.shades) this.back.addChild(s);
    }

    get ready() {
        return this.pictures.every((p) => p.valid);
    }

    free() {
        // (they are big: the memory is better used in the match)
        for (const p of this.pictures) p.destroy();
        this.noise.destroy();
        this.pictures.length = 0;
    }

    private makeLamps() {
        for (const [x, y, reach, color, kind, far] of [...lights.far, ...lights.near] as unknown[][]) {
            if (!reach) continue;
            const s = sprite(glowTexture(), true);
            s.tint = Number.parseInt((color as string).slice(1), 16);
            this.back.addChild(s);
            this.lamps.push({
                sprite: s,
                x: x as number,
                y: y as number,
                reach: reach as number,
                far: far as number,
                kind: kind as string,
                speed: rand(0.6, 1.9),
                phase: rand(0, 6.28),
            });
        }
    }

    private makeSnow() {
        const phone = window.innerWidth * window.innerHeight < 500_000;
        for (let i = 0; i < (phone ? 110 : 230); i++) {
            const y = -11.5 + 27 * (i + Math.random()) / (phone ? 110 : 230);
            const near = y < -7.5;
            const s = sprite(near ? blurTexture() : flakeTexture());
            (y < 0 ? this.front : this.back).addChild(s);
            this.flakes.push({
                sprite: s,
                x: rand(-9, 9),
                y,
                z: rand(-0.4, 8),
                fall: rand(0.55, 1.05),
                size: rand(0.028, 0.06),
                phase: rand(0, 6.28),
            });
        }
    }

    /** the light round the stone, 0xrrggbb */
    glow(color: number, flash = false) {
        for (let i = 0; i < 3; i++) this.ringTo[i] = ((color >> (16 - i * 8)) & 255) / 255;
        if (flash) this.flash = 1;
    }

    get ringColor(): ArrayLike<number> {
        return this.ring;
    }

    /** from a place in the clearing to one on the screen; `size` is then pixels for a unit there */
    private spot(x: number, y: number, z: number) {
        const { seen, frame, shift } = this;
        look(x, y, z, seen);
        seen.x = frame.left + (seen.x + shift.x * seen.far) * frame.width;
        seen.y = frame.top + (seen.y + shift.y * seen.far) * frame.height;
        seen.size *= frame.unit;
        return seen;
    }

    private float(kind: Kind, x: number, y: number, z: number) {
        const add = kind === "spark" || kind === "glitter";
        const s = sprite(add ? glowTexture() : puffTexture(), add);
        const b: Bit = {
            sprite: s,
            kind,
            x,
            y,
            z,
            vx: 0,
            vy: 0,
            vz: 0,
            age: 0,
            life: 1,
            from: 1,
            to: 1,
            alpha: 1,
            sway: 0,
            phase: rand(0, 6),
        };
        if (kind === "spark") {
            b.vx = rand(-0.35, 0.35);
            b.vz = rand(1.1, 2.3);
            b.life = rand(1.1, 2.6);
            b.from = rand(0.12, 0.2);
            b.to = 0.05;
            b.sway = 0.55;
            s.tint = [0xffb04a, 0xff8a30, 0xffd27a][Math.floor(Math.random() * 3)];
        } else if (kind === "smoke") {
            b.vx = rand(0.35, 0.6);
            b.vz = rand(0.7, 1);
            b.life = rand(6, 8);
            b.from = 0.9;
            b.to = 4.6;
            b.alpha = 0.3;
            s.tint = 0x9fb0d8;
            s.rotation = rand(0, 6);
        } else if (kind === "glitter") {
            const way = rand(0, 6.28);
            const speed = rand(0.8, 2.6);
            b.vx = cos(way) * speed;
            b.vy = sin(way) * speed;
            b.vz = rand(1.6, 4.4);
            b.life = rand(0.7, 1.4);
            b.from = rand(0.1, 0.24);
            b.to = 0.03;
            s.tint = Math.random() < 0.4
                ? 0xffffff
                : toHex(this.ringTo);
        } else if (kind === "powder") {
            const way = rand(0, 6.28);
            b.vx = cos(way) * rand(1.2, 2.2);
            b.vy = sin(way) * rand(1.2, 2.2);
            b.vz = rand(0.1, 0.5);
            b.life = rand(0.5, 0.9);
            b.from = 0.3;
            b.to = rand(0.8, 1.4);
            b.alpha = 0.4;
            s.rotation = way;
        }
        this.bits.push(b);
        (kind === "smoke" || (kind === "spark" && y > 0) ? this.back : this.front).addChild(s);
        return b;
    }

    /** a breath in the cold, from `x`, `y`, `z` towards `vx`, `vy` */
    breathe(x: number, y: number, z: number, vx: number, vy: number, strong = 1) {
        if (this.calm) return;
        const b = this.float("breath", x + rand(-0.04, 0.04), y, z + rand(-0.03, 0.03));
        b.vx = vx * rand(0.5, 0.8) + rand(-0.06, 0.06);
        b.vy = vy * rand(0.5, 0.8);
        b.vz = rand(0.05, 0.2);
        b.life = rand(0.9, 1.5);
        b.from = 0.16;
        b.to = rand(0.6, 0.95) * (0.8 + 0.2 * strong);
        b.alpha = 0.34 * strong;
        b.sprite.rotation = rand(0, 6);
    }

    /** something new on: light and glitter from the stone */
    celebrate() {
        this.flash = 1;
        if (this.calm) return;
        for (let i = 0; i < 46; i++) {
            const way = rand(0, 6.28);
            this.float("glitter", cos(way) * rand(0.5, 1.5), sin(way) * rand(0.5, 1.5), 0.3 + rand(0, 0.4));
        }
    }

    /** landing after a jump: snow from the edge of the stone */
    land() {
        if (this.calm) return;
        for (let i = 0; i < 14; i++) {
            const way = rand(0, 6.28);
            this.float("powder", cos(way) * 1.1, sin(way) * 1.1, 0.35);
        }
    }

    /**
     * `eye`: how far the mouse is from the middle of the screen, −1 to 1 to the right and down.
     * `dim`: how dark the edges of the screen are, under the menus.
     */
    update(dt: number, width: number, height: number, frame: Frame, eye: { x: number; y: number }, dim: number) {
        this.time += dt;
        const { time, shift } = this;
        this.frame = frame;
        if (this.ready) this.shown = min(1, this.shown + dt * 2.2);
        const { shown } = this;

        // the eye wanders a little by itself, and follows the mouse
        const follow = 1 - exp(-dt * 3.2);
        const x = max(-1, min(1, eye.x)) * PEEK_X + 0.0028 * sin(time * 0.23);
        const y = -max(-1, min(1, eye.y)) * PEEK_Y * 0.6 + 0.002 * sin(time * 0.31 + 1);
        shift.x += (x - shift.x) * follow;
        shift.y += (y - shift.y) * follow;
        if (this.calm) shift.x = shift.y = 0;

        this.fire = 1 + 0.13 * sin(time * 9.7) * sin(time * 2.9) + 0.08 * sin(time * 23.1 + 1)
            + 0.07 * sin(time * 5.3 + 4);
        this.flash = max(0, this.flash - dt * 0.9);
        const flash = this.flash * this.flash;
        for (let i = 0; i < 3; i++) this.ring[i] += (this.ringTo[i] - this.ring[i]) * (1 - exp(-dt * 5));
        const pulse = 0.1 * sin(time * 1.7) + 1.5 * flash;

        const u = this.view.shader.uniforms;
        u.uScreen[0] = width;
        u.uScreen[1] = height;
        u.uFrame[0] = frame.left;
        u.uFrame[1] = frame.top;
        u.uFrame[2] = frame.width;
        u.uFrame[3] = frame.height;
        u.uShift[0] = shift.x;
        u.uShift[1] = shift.y;
        u.uTime = time % 1000;
        u.uFire = (this.fire - 1) * 1.1;
        u.uPulse = pulse;
        u.uDim = dim;
        u.uShown = shown;
        if (this.calm) return;

        for (const l of this.lamps) {
            const s = l.sprite;
            s.position.set(
                frame.left + (l.x + shift.x * l.far) * frame.width,
                frame.top + (l.y + shift.y * l.far) * frame.height,
            );
            let size = l.reach * frame.width * 2;
            let a = 0.3;
            if (l.kind === "bulb") {
                const beat = sin(time * l.speed * 1.9 + l.phase);
                a = 0.16 + 0.62 * max(0, beat) ** 2;
                size *= 0.8 + 0.35 * max(0, beat);
            } else if (l.kind === "fire") {
                a = 0.2 * this.fire;
                size *= 0.9 + 0.12 * this.fire;
            } else if (l.kind === "gem") {
                a = 0.24 + 0.1 * sin(time * 1.3 + l.phase);
            } else if (l.kind === "heart") {
                // (it beats: twice, and a pause)
                const t = time % 2.6;
                a = 0.34 + 0.3 * exp(-(((t - 0.3) * 6) ** 2)) + 0.2 * exp(-(((t - 0.72) * 6) ** 2));
                size *= 0.9 + a * 0.5;
            } else if (l.kind === "star") {
                a = 0.6 + 0.12 * sin(time * 2.1);
                size *= 1.5;
            } else {
                a = 0.3 + 0.03 * sin(time * 3.1 + l.phase) * sin(time * 1.3 + l.phase * 2);
            }
            s.width = s.height = size;
            s.alpha = a * shown;
        }

        const foot = this.spot(FIRE_X, FIRE_Y - 0.1, 0.12);
        const flame = this.flame!;
        flame.position.set(foot.x, foot.y);
        flame.scale.set(foot.size * 0.95, foot.size * (1.75 + 0.2 * this.fire));
        flame.shader.uniforms.uTime = time % 500;
        flame.shader.uniforms.uShown = shown;

        // the light of the stone stands in the air round the character
        const tint = toHex(this.ring);
        this.beams.forEach((beam, i) => {
            beam.tint = tint;
            beam.position.set(frame.x, frame.y + frame.unit * (i === 0 ? -0.16 : 0.5));
            beam.width = frame.unit * (i === 0 ? 3.5 : 3.9);
            beam.height = frame.unit * ((i === 0 ? 3.2 : 1.5) + 1.2 * flash);
            beam.alpha = shown * ((i === 0 ? 0.2 : 0.11) * (1 + 0.16 * sin(time * 1.7 + i)) + 0.5 * flash);
        });
        this.warmth!.position.set(frame.x + frame.unit * 1.7, frame.y - frame.unit * 0.9);
        this.warmth!.width = this.warmth!.height = frame.unit * 5;
        this.warmth!.alpha = shown * 0.075 * this.fire;

        if (shown > 0.4) this.spawn(dt);
        this.moveBits(dt);
        this.moveSnow(dt);
    }

    private spawn(dt: number) {
        const due = (what: string, gap: number, make: () => void) => {
            this.due[what] -= dt;
            if (this.due[what] > 0) return;
            this.due[what] = gap;
            make();
        };
        due("spark", rand(0.05, 0.32), () => {
            this.float("spark", FIRE_X + rand(-0.3, 0.3), FIRE_Y + rand(-0.3, 0.2), rand(0.7, 1.3));
        });
        // (the chimney of the cabin, client/art/prismfall3d/lobby.py)
        due("smoke", 0.62, () => void this.float("smoke", -4.17 + rand(-0.15, 0.15), 18.1, 8.75));
    }

    private moveBits(dt: number) {
        for (let i = this.bits.length - 1; i >= 0; i--) {
            const b = this.bits[i];
            b.age += dt;
            const t = b.age / b.life;
            if (t >= 1) {
                b.sprite.destroy();
                this.bits.splice(i, 1);
                continue;
            }
            if (b.kind === "glitter") b.vz -= 5.2 * dt;
            else if (b.kind === "powder" || b.kind === "breath") {
                const slow = exp(-dt * 2.4);
                b.vx *= slow;
                b.vy *= slow;
            }
            b.x += (b.vx + sin(b.phase + b.age * 4) * b.sway) * dt;
            b.y += b.vy * dt;
            b.z += b.vz * dt;
            const at = this.spot(b.x, b.y, b.z);
            const s = b.sprite;
            s.position.set(at.x, at.y);
            s.width = s.height = at.size * (b.from + (b.to - b.from) * (b.kind === "breath" ? 1 - (1 - t) ** 2 : t));
            s.alpha = this.shown * b.alpha * min(1, t * 7) * (1 - t) ** 0.9;
        }
    }

    private moveSnow(dt: number) {
        const { time } = this;
        const wind = 0.32 + 0.3 * sin(time * 0.13) + 0.18 * sin(time * 0.47 + 2);
        for (const f of this.flakes) {
            f.z -= f.fall * dt;
            f.x += (wind + 0.35 * sin(time * 1.1 + f.phase)) * dt;
            // (just as wide and high as what the eye sees that far away)
            const wide = (f.y + 14.8) * 0.62 + 0.6;
            if (f.z < -0.5) {
                f.z += 3.5 + (f.y + 14.8) * 0.3;
                f.x = rand(-wide, wide);
            }
            if (f.x > wide) f.x -= wide * 2;
            const at = this.spot(f.x, f.y, f.z);
            f.sprite.position.set(at.x, at.y);
            f.sprite.width = f.sprite.height = max(1.5, at.size * f.size * 1.5);
            f.sprite.alpha = this.shown * (f.y < -7.5 ? 0.3 : f.y < 0 ? 0.7 : 0.8 - f.y * 0.025);
        }
    }

    /** What the character does to the stone it stands on, when it is in its place for this frame. */
    ground(person: Person, holder: PIXI.Container, pose: HeroPose, heading: number, much: number) {
        const { frame, shades, mirror } = this;
        const { unit } = frame;
        const c = cos(heading);
        const s = sin(heading);
        const { hop } = pose;
        const near = exp(-hop * 3.5) * much * this.shown;
        const put = (i: number, x: number, y: number, wide: number, a: number) => {
            shades[i].position.set(
                frame.x + (c * x - s * y) * unit,
                frame.y - VIEW.flat * (s * x + c * y) * unit,
            );
            shades[i].width = wide * unit;
            shades[i].height = wide * unit * 0.36;
            shades[i].alpha = a;
        };
        put(0, 0, 0, 3.1 + hop, 0.5 * near);
        put(1, pose.footL[0] + 0.08, pose.footL[1], 1.05, 0.72 * near * exp(-pose.footL[2] * 5));
        put(2, pose.footR[0] + 0.08, pose.footR[1], 1.05, 0.72 * near * exp(-pose.footR[2] * 5));

        if (!mirror) return;
        const { under } = person;
        mirror.visible = under.visible && much > 0;
        if (!mirror.visible) return;
        const { texture } = under;
        const sheet = texture.baseTexture;
        const k = under.scale.x * holder.scale.x; // pixels of the screen for one of the sheet
        const left = holder.position.x + under.position.x * holder.scale.x;
        const top = holder.position.y + under.position.y * holder.scale.y;
        const deep = 0.95 * unit;
        const u = mirror.shader.uniforms;
        u.uSheet = sheet;
        u.uTo[0] = left;
        u.uTo[1] = frame.y + 0.03 * unit;
        u.uTo[2] = texture.frame.width * k;
        u.uTo[3] = deep;
        u.uFrom[0] = texture.frame.x / sheet.realWidth;
        u.uFrom[1] = (texture.frame.y + (frame.y + 0.03 * unit - top) / k) / sheet.realHeight;
        u.uFrom[2] = texture.frame.width / sheet.realWidth;
        u.uFrom[3] = deep / k / sheet.realHeight;
        u.uBlur = (unit * 0.035) / k / sheet.realWidth;
        u.uShown = 0.5 * much * this.shown;
    }

    /** breath from the mouth of whoever stands there: often when they blow into their hands */
    breath(dt: number, heading: number, warm: boolean) {
        this.due.breath -= dt;
        if (this.due.breath > 0 || this.calm) return;
        const c = cos(heading);
        const s = sin(heading);
        this.breathe(
            c * 0.72,
            s * 0.72,
            0.3 + (warm ? 2.02 : 2.18),
            c * (warm ? 1.4 : 0.9),
            s * (warm ? 1.4 : 0.9),
            warm ? 1.4 : 1,
        );
        // (three small clouds, and a pause)
        this.due.breath = warm ? 0.09 : ++this.breaths % 3 === 0 ? 3.4 + rand(0, 1) : 0.13;
    }
}
