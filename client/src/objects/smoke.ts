import * as PIXI from "pixi.js-legacy";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import type { Ctx } from "../game.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { AbstractObject, Pool } from "./objectPool.ts";
import type { Player } from "./player.ts";

class Smoke implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Smoke;
    active!: boolean;

    m_particle!: SmokeParticle | null;
    m_pos!: Vec2;
    m_rad!: number;
    m_layer!: number;
    m_interior!: number;

    m_init() {}
    m_free() {
        this.m_particle!.fadeOut();
        this.m_particle = null;
    }

    m_updateData(
        data: ObjectData<ObjectType.Smoke>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: Ctx,
    ) {
        this.m_pos = v2.copy(data.pos);
        this.m_rad = data.rad;

        if (fullUpdate) {
            this.m_layer = data.layer;
            this.m_interior = data.interior;
        }

        if (isNew) {
            this.m_particle = ctx.smokeBarn.m_allocParticle();
            this.m_particle?.m_init(
                this.m_pos,
                this.m_rad,
                this.m_layer,
                this.m_interior,
                !!ctx.map.getMapDef().biome.snowFx,
            );
        }
        this.m_particle!.posTarget = v2.copy(this.m_pos);
        this.m_particle!.radTarget = this.m_rad;
    }
}

const particles = ["part-smoke-02.img", "part-smoke-03.img"];

/**
 * The snow maps have billowing clouds instead (client/art/prismfall3d/smoke.py). Such a picture
 * shows 2.5 of the cloud's own units, and what lies within 1 of them hides people like the
 * round ones do: that is where the radius goes that the server knows.
 */
const BILLOWS = [0, 1, 2, 3].map((i) => `prismfall3d-smoke-${i}.img`);
const BILLOW = { pixels: 320, across: 2.5 / 0.95, shadow: 80, sway: 0.07 };
/** its shadow falls to the right and down, like those of everything on the map */
const SHADOW = { x: 1.5, y: -1.5, alpha: 0.24 };

export class SmokeParticle {
    active = false;
    zIdx = 0;
    sprite = PIXI.Sprite.from(util.randomItem(particles));
    shadow = new PIXI.Sprite();
    /** a cloud with light and shade of its own */
    billows = false;
    mirrored = false;
    age = 0;

    pos!: Vec2;
    posTarget!: Vec2;
    rad!: number;
    radTarget!: number;

    rot!: number;
    rotVel!: number;
    fade!: boolean;
    fadeTicker!: number;
    fadeDuration!: number;
    tint!: number;
    layer!: number;
    interior!: number;

    constructor() {
        for (const sprite of [this.sprite, this.shadow]) {
            sprite.anchor.set(0.5, 0.5);
            sprite.visible = false;
        }
    }

    m_init(pos: Vec2, rad: number, layer: number, interior: number, billows: boolean) {
        this.billows = billows;
        this.mirrored = Math.random() < 0.5;
        this.age = 0;
        this.sprite.texture = PIXI.Texture.from(util.randomItem(billows ? BILLOWS : particles));
        if (billows) this.shadow.texture = PIXI.Texture.from("prismfall3d-smoke-shadow.img");
        this.pos = v2.copy(pos);
        this.posTarget = v2.copy(this.pos);
        this.rad = rad;
        this.radTarget = this.rad;
        this.rot = util.random(0, Math.PI * 2);
        this.rotVel = Math.PI * util.random(0.25, 0.5) * (Math.random() < 0.5 ? -1 : 1);
        this.fade = false;
        this.fadeTicker = 0;
        this.fadeDuration = util.random(0.5, 0.75);
        this.tint = util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        this.layer = layer;
        this.interior = interior;
    }

    fadeOut() {
        this.fade = true;
    }
}
export class SmokeBarn {
    m_smokePool = new Pool(Smoke);
    m_particles: SmokeParticle[] = [];
    zIdx = 2147483647;

    m_allocParticle() {
        let particle = null;
        for (let i = 0; i < this.m_particles.length; i++) {
            if (!this.m_particles[i].active) {
                particle = this.m_particles[i];
                break;
            }
        }
        if (!particle) {
            particle = new SmokeParticle();
            this.m_particles.push(particle);
        }
        particle.active = true;
        particle.zIdx = this.zIdx--;
        return particle;
    }

    m_update(
        dt: number,
        camera: Camera,
        activePlayer: Player,
        map: Map,
        renderer: Renderer,
    ) {
        // Update visual particles
        for (let m = 0; m < this.m_particles.length; m++) {
            const p = this.m_particles[m];
            if (p.active) {
                p.rad = math.lerp(dt * 3, p.rad, p.radTarget);
                p.pos = v2.lerp(dt * 3, p.pos, p.posTarget);
                p.rotVel *= 1 / (1 + dt * 0.1);
                p.rot += p.rotVel * dt;
                p.fadeTicker += p.fade ? dt : 0;
                p.active = p.fadeTicker < p.fadeDuration;

                const alpha = math.clamp(1 - p.fadeTicker / p.fadeDuration, 0, 1) * 0.9;

                // Always add to the top layer if visible and not occluded by
                // the layer mask (fixes issue of smokes spawning on the ground
                // level but occluded by the cellar when on the stairs).
                let layer = p.layer;
                if (
                    (!!util.sameLayer(p.layer, activePlayer.layer)
                        || !!(activePlayer.layer & 2))
                    && (p.layer == 1
                        || !(activePlayer.layer & 2)
                        || !map.insideStructureMask(collider.createCircle(p.pos, 1)))
                ) {
                    layer |= 2;
                }
                const zOrd = p.interior ? 500 : 1000;
                renderer.addPIXIObj(p.sprite, layer, zOrd, p.zIdx);

                p.age += dt;
                if (p.billows) {
                    this.drawBillows(p, camera, renderer, alpha / 0.9);
                    continue;
                }

                const screenPos = camera.m_pointToScreen(p.pos);
                const screenScale = camera.m_pixels((p.rad * 2) / camera.m_ppu);

                p.sprite.position.set(screenPos.x, screenPos.y);
                p.sprite.scale.set(screenScale, screenScale);
                p.sprite.rotation = p.rot;
                p.sprite.tint = p.tint;
                p.sprite.alpha = alpha;
                p.sprite.visible = p.active;
            }
        }
    }

    /** `alpha` goes from 1 to 0 when it blows away */
    private drawBillows(p: SmokeParticle, camera: Camera, renderer: Renderer, alpha: number) {
        const screenPos = camera.m_pointToScreen(p.pos);
        // it thins out as it spreads
        const wide = p.rad * BILLOW.across * (1 + 0.18 * (1 - alpha)) * (1 + 0.015 * Math.sin(p.age * 0.9 + p.rot));
        const scale = camera.m_pixels((wide * 16) / BILLOW.pixels);
        // the sun shines on it from the top left, so it may only sway; seen in a mirror that
        // stands in the light it is another cloud with the sun on the same side
        const sway = BILLOW.sway * Math.sin(p.age * 0.35 + p.rot);
        p.sprite.position.set(screenPos.x, screenPos.y);
        p.sprite.scale.set(scale, p.mirrored ? -scale : scale);
        p.sprite.rotation = sway + (p.mirrored ? Math.PI / 2 : 0);
        p.sprite.tint = p.tint;
        p.sprite.alpha = 0.96 * alpha;
        p.sprite.visible = p.active;

        p.shadow.visible = p.active && !p.interior && !perfMode.enabled;
        if (!p.shadow.visible) return;
        const on = camera.m_pointToScreen(v2.add(p.pos, v2.create(SHADOW.x, SHADOW.y)));
        const size = camera.m_pixels((wide * 16) / BILLOW.shadow);
        p.shadow.position.set(on.x, on.y);
        p.shadow.scale.set(size, size);
        p.shadow.alpha = SHADOW.alpha * alpha;
        renderer.addPIXIObj(p.shadow, p.layer, 9.2, p.zIdx);
    }
}
