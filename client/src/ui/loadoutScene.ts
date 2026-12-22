import * as PIXI from "pixi.js-legacy";

import { math } from "../../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import { perfMode } from "../perfMode.ts";
import { CAMP_LIGHTS, CAMP_VIEW } from "./loadoutCamp.ts";

// The winter camp behind your character on the Loadout screen: a picture made in 3D
// (client/art/prismfall3d/camp.py), and on top of it everything that moves: the fire and
// its light, the lamps and fairy lights, smoke from the chimney, breath in the cold air,
// and a husky that sleeps through all of it.
//
// Places are in game units from the middle of the rug, where the character stands.

const PICTURE = "img/prismfall/loadout-camp.webp";
/** the dusk at the picture's edge, shown until it has loaded */
export const DUSK = 0x3d4a70;

const FIRE = v2.create(3, -4);
const CHIMNEY = v2.create(-16.35, 8.2);
const HUSKY = v2.create(-0.35, -4.3);
const MOUTH = v2.create(0, -1.35);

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
}

type FloaterKind = "flame" | "spark" | "smoke" | "breath" | "sleep";

/** a soft round glow, made once */
function glowTexture() {
    const name = "loadout-glow.img";
    if (!PIXI.utils.TextureCache[name]) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 128;
        const g = canvas.getContext("2d")!;
        const fade = g.createRadialGradient(64, 64, 0, 64, 64, 64);
        fade.addColorStop(0, "rgba(255,255,255,1)");
        fade.addColorStop(0.18, "rgba(255,255,255,0.62)");
        fade.addColorStop(0.45, "rgba(255,255,255,0.2)");
        fade.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = fade;
        g.fillRect(0, 0, 128, 128);
        PIXI.Texture.addToCache(PIXI.Texture.from(canvas), name);
    }
    return PIXI.Texture.from(name);
}

function letterTexture() {
    const name = "loadout-z.img";
    if (!PIXI.utils.TextureCache[name]) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 96;
        const g = canvas.getContext("2d")!;
        g.font = "900 78px 'Roboto Condensed', Arial, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.lineJoin = "round";
        g.lineWidth = 12;
        g.strokeStyle = "rgba(30,38,62,0.75)";
        g.strokeText("z", 48, 44);
        g.fillStyle = "#ffffff";
        g.fillText("z", 48, 44);
        PIXI.Texture.addToCache(PIXI.Texture.from(canvas), name);
    }
    return PIXI.Texture.from(name);
}

export class LoadoutScene {
    /** under the character */
    readonly ground = new PIXI.Container();
    /** over it */
    readonly air = new PIXI.Container();

    private readonly picture: PIXI.Sprite;
    private readonly lights: Array<
        { sprite: PIXI.Sprite; pos: Vec2; size: number; alpha: number; kind: string; speed: number; phase: number }
    > = [];
    private readonly firelight: PIXI.Sprite;
    private readonly floaters: Floater[] = [];
    private time = 0;
    /** how long until the next one of each, and how many there have been */
    private readonly wait: Record<FloaterKind, number> = { flame: 0, spark: 0.4, smoke: 0, breath: 1.2, sleep: 0.8 };
    private readonly count: Record<FloaterKind, number> = { flame: 0, spark: 0, smoke: 0, breath: 0, sleep: 0 };

    constructor() {
        this.picture = PIXI.Sprite.from(PICTURE);
        // the middle of the rug is where the picture hangs from
        const { x0, x1, y0, y1 } = CAMP_VIEW;
        this.picture.anchor.set(-x0 / (x1 - x0), y1 / (y1 - y0));
        this.picture.alpha = 0;
        this.ground.addChild(this.picture);

        for (const [x, y, size, color, kind] of CAMP_LIGHTS) {
            // (someone on a slow machine gets the lamps without the fairy lights' twinkling)
            if (perfMode.enabled && kind === "bulb") continue;
            const sprite = new PIXI.Sprite(glowTexture());
            sprite.anchor.set(0.5);
            sprite.tint = color;
            sprite.blendMode = PIXI.BLEND_MODES.ADD;
            this.ground.addChild(sprite);
            this.lights.push({
                sprite,
                pos: v2.create(x, y),
                size,
                alpha: kind === "bulb" ? 0.8 : 0.2,
                kind,
                speed: kind === "bulb" ? 0.7 + Math.random() * 1.5 : 1,
                phase: Math.random() * Math.PI * 2,
            });
        }
        // the fire shines on whoever stands beside it, too
        this.firelight = new PIXI.Sprite(glowTexture());
        this.firelight.anchor.set(0.5);
        this.firelight.tint = 0xff9a45;
        this.firelight.blendMode = PIXI.BLEND_MODES.ADD;
        this.air.addChild(this.firelight);
    }

    free() {
        // (it is a big picture: the memory is better used in the match)
        this.picture.texture.baseTexture.destroy();
        PIXI.Texture.removeFromCache(PICTURE);
        PIXI.BaseTexture.removeFromCache(PICTURE);
    }

    private float(kind: FloaterKind) {
        const rand = (a: number, b: number) => a + Math.random() * (b - a);
        const glow = kind === "flame" || kind === "spark";
        const sprite = new PIXI.Sprite(
            kind === "sleep" ? letterTexture() : glow ? glowTexture() : PIXI.Texture.from("part-smoke-soft-01.img"),
        );
        sprite.anchor.set(0.5);
        if (glow) sprite.blendMode = PIXI.BLEND_MODES.ADD;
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
        };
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
                f.pos = v2.add(FIRE, v2.create(rand(-0.3, 0.3), rand(-0.2, 0.3)));
                f.vel = v2.create(rand(-0.5, 0.5), rand(1.2, 2.4));
                f.life = rand(0.9, 1.9);
                f.from = 0.2;
                f.to = 0.08;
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
            case "breath":
                f.pos = v2.add(MOUTH, v2.create(rand(-0.1, 0.1), 0));
                f.vel = v2.create(rand(-0.12, 0.12), rand(-0.75, -0.5));
                f.life = rand(1.1, 1.5);
                f.from = 0.35;
                f.to = 1.3;
                f.alpha = 0.5;
                break;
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
        }
        this.floaters.push(f);
        this.air.addChild(sprite);
    }

    private spawn(dt: number) {
        /** `row` of them close together, then a pause */
        const due = (kind: FloaterKind, gap: number, row = 1, pause = gap) => {
            this.wait[kind] -= dt;
            if (this.wait[kind] > 0) return;
            this.float(kind);
            this.wait[kind] = ++this.count[kind] % row === 0 ? pause : gap;
        };
        due("flame", 0.045);
        due("spark", 0.12 + Math.random() * 0.5);
        due("smoke", 0.55);
        due("breath", 0.12, 3, 3.1);
        due("sleep", 0.6, 3, 2.4);
    }

    /** `you`: where the character stands, in the world of the camera */
    update(dt: number, camera: Camera, you: Vec2) {
        this.time += dt;
        const unit = camera.m_scaleToScreen(1);
        const at = camera.m_pointToScreen(you);
        const loaded = this.picture.texture.baseTexture.valid;

        // on a very wide screen the whole camp grows until it fills it
        const { x0, x1, y0, y1 } = CAMP_VIEW;
        const cover = Math.max(
            1,
            at.x / (-x0 * unit),
            (camera.m_screenWidth - at.x) / (x1 * unit),
            at.y / (y1 * unit),
            (camera.m_screenHeight - at.y) / (-y0 * unit),
        );
        const u = unit * cover;
        for (const layer of [this.ground, this.air]) {
            layer.position.set(at.x, at.y);
            layer.scale.set(u);
        }
        if (loaded) {
            this.picture.width = x1 - x0;
            this.picture.height = y1 - y0;
            this.picture.alpha = Math.min(1, this.picture.alpha + dt * 2.5);
        }
        const shown = this.picture.alpha;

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
            l.sprite.position.set(l.pos.x, -l.pos.y);
            l.sprite.width = l.sprite.height = l.size * 2 * (fire ? 0.92 + 0.1 * flicker : 1);
            l.sprite.alpha = shown * beat * (fire ? 0.36 : l.alpha);
        }
        this.firelight.position.set(FIRE.x * 0.55, -FIRE.y * 0.55);
        this.firelight.width = this.firelight.height = 9;
        this.firelight.alpha = shown * 0.13 * flicker;

        if (shown > 0.5) this.spawn(dt);
        for (let i = this.floaters.length - 1; i >= 0; i--) {
            const f = this.floaters[i];
            f.age += dt;
            const t = f.age / f.life;
            if (t >= 1) {
                f.sprite.destroy();
                this.floaters.splice(i, 1);
                continue;
            }
            f.pos.x += (f.vel.x + Math.cos(f.phase + f.age * 4) * f.sway) * dt;
            f.pos.y += f.vel.y * dt;
            f.sprite.position.set(f.pos.x, -f.pos.y);
            f.sprite.width = f.sprite.height = math.lerp(t, f.from, f.to);
            f.sprite.alpha = f.alpha * Math.min(1, t * 6) * (1 - t) ** 0.8;
        }
    }
}
