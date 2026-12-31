import * as PIXI from "pixi.js-legacy";

import type { DecalDef } from "../../../shared/defs/mapObjects/decalDefs.ts";
import { MapObjectDefs } from "../../../shared/defs/register.ts";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import type { Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { assert, util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import type { DebugRendererOpts } from "../config.ts";
import type { Ctx } from "../game.ts";
import type { Map } from "../map.ts";
import type { Renderer } from "../renderer.ts";
import { getScorch } from "./blast.ts";
import { getIce } from "./frostArt.ts";
import { FLOE } from "./frostSheet.ts";
import { AbstractObject, Pool } from "./objectPool.ts";
import { COLLAPSED } from "./supplyDrop.ts";

function lerpColor(t: number, a: number, b: number) {
    // util.lerpColor is relatively expensive; avoid if it possible
    return t == 0.0 ? a : t == 1.0 ? b : util.lerpColor(t, a, b);
}

/** in snow, explosions leave a real crater (blast.ts) and not a black star: how large, in units from side to side */
const CRATERS: Record<string, number | undefined> = {
    decal_barrel_explosion: 11,
    decal_frag_explosion: 10,
    decal_frag_small_explosion: 6,
    decal_rounds_explosion: 2.2,
    decal_bomb_iron_explosion: 12,
};

class Decal implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Decal;
    active!: boolean;

    decalRender: DecalRender | null = null;

    isNew!: boolean;
    goreT!: number;
    hasGore!: boolean;

    type!: string;
    pos!: Vec2;
    rot!: number;
    scale!: number;
    layer!: number;
    goreKills!: number;
    collider!: Collider;
    surface!: DecalDef["surface"] | null;

    m_init() {
        this.isNew = false;
        this.goreT = 0;
    }

    m_free() {
        if (this.decalRender) {
            this.decalRender.free();
            this.decalRender = null;
        }
    }

    m_updateData(
        data: ObjectData<ObjectType.Decal>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: Ctx,
    ) {
        if (fullUpdate) {
            const def = MapObjectDefs.typeToDef(data.type, "decal");

            // Copy data
            this.type = data.type;
            this.pos = v2.copy(data.pos);
            this.rot = math.oriToRad(data.ori);
            this.scale = data.scale;
            this.layer = data.layer;
            this.goreKills = data.goreKills;
            this.collider = collider.transform(
                def.collision,
                this.pos,
                this.rot,
                this.scale,
            );
            this.surface = def.surface ? util.cloneDeep(def.surface) : null;
            this.hasGore = def.gore !== undefined;

            // Setup render
            // The separate DecalRender object lets decals fade out
            // over time after the underlying GameObject has been deleted.
            this.isNew = isNew;
            if (this.isNew) {
                this.decalRender = ctx.decalBarn.allocDecalRender();
                this.decalRender.init(this, ctx.map);
                // the parachute of a supply drop: the one in the air falls over it first
                if (ctx.airdropBarn?.comesDownAt(this.pos)) this.decalRender.wait = COLLAPSED;
                if (this.type === "decal_ice_floe" && this.goreKills === 0) {
                    ctx.audioManager.playSound(Math.random() < 0.5 ? "ice_floe_01" : "ice_floe_02", {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                    });
                }
            }
        }
    }

    update(dt: number) {
        if (this.hasGore) {
            const def = MapObjectDefs.typeToDef(this.type, "decal");
            assert(def.gore);
            let goreTarget = math.delerp(
                this.goreKills,
                def.gore.fade.start,
                def.gore.fade.end,
            );
            goreTarget = Math.pow(goreTarget, def.gore.fade.pow);
            this.goreT = this.isNew
                ? goreTarget
                : math.lerp(dt * def.gore.fade.speed, this.goreT, goreTarget);

            // Adjust properties based on the gore level
            if (def.gore.tint !== undefined) {
                const tint = lerpColor(this.goreT, def.img.tint, def.gore.tint);
                this.decalRender!.setTint(tint);
            }
            if (def.gore.alpha !== undefined) {
                this.decalRender!.spriteAlpha = math.lerp(
                    this.goreT,
                    def.img.alpha,
                    def.gore.alpha,
                );
            }
            if (def.gore.waterColor !== undefined && this.surface) {
                this.surface.data.waterColor = lerpColor(
                    this.goreT,
                    def.surface!.data.waterColor,
                    def.gore.waterColor,
                );
            }
            if (def.gore.rippleColor !== undefined && this.surface) {
                this.surface.data.rippleColor = lerpColor(
                    this.goreT,
                    def.surface!.data.rippleColor,
                    def.gore.rippleColor,
                );
            }
        }
        this.isNew = false;
    }
}

/** the tops of the floes come after the rims of all of them: those that touch become one sheet of ice */
const FLOE_TOPS = 1 << 17;

class DecalRender {
    sprite = new PIXI.Sprite();
    /** the inside of a floe */
    top: PIXI.Sprite | null = null;

    pos!: Vec2;
    rot!: number;
    scale!: number;
    layer!: number;
    zIdx!: number;
    zOrd!: number;

    imgScale!: number;
    spriteAlpha!: number;
    valueAdjust!: number;
    inWater!: boolean;
    /** 0 to 1: a floe that is just freezing over */
    grown = 1;
    /** the time until it shows */
    wait = 0;

    flicker!: boolean;
    flickerMin!: number;
    flickerMax!: number;
    flickerTarget!: number;
    flickerRate!: number;
    flickerCooldown!: number;

    active!: boolean;
    deactivated!: boolean;
    fadeout!: boolean;
    fadeAlpha!: number;

    constructor() {
        this.sprite.anchor.set(0.5, 0.5);
        this.sprite.visible = false;
    }

    init(decal: Decal, map: Map) {
        const def = MapObjectDefs.typeToDef(decal.type, "decal");

        this.pos = v2.copy(decal.pos);
        this.rot = decal.rot;
        this.scale = decal.scale;
        this.layer = decal.layer;
        this.zIdx = def.img.zIdx;
        this.zOrd = decal.__id;

        const imgDef = def.img;
        // (snow counts as grass; on floors, roads and ice it stays the black star)
        const wide = CRATERS[decal.type];
        const inSnow = wide && (this.layer & 1) === 0
            && map.getGroundSurface(decal.pos, decal.layer).type === "grass"
            && !!map.getMapDef().biome.particles.camera?.includes("snow");
        const crater = inSnow ? getScorch(decal.__id) : null;
        // (it is lit from the top left)
        if (crater) this.rot = 0;
        this.sprite.texture = crater ?? PIXI.Texture.from(imgDef.sprite);
        this.sprite.alpha = 1;
        this.sprite.visible = true;

        this.imgScale = crater && wide ? (wide * 16) / crater.width : def.img.scale;
        this.spriteAlpha = crater ? 1 : imgDef.alpha;
        this.valueAdjust = imgDef.ignoreAdjust || crater ? 1 : map.getMapDef().biome.valueAdjust;
        this.setTint(crater ? 0xffffff : imgDef.tint);

        // a floe the Frostmaw made: its picture, and it grows while one watches (server/src/game/iceFloes.ts)
        const floes = decal.type === "decal_ice_floe" ? getIce("FLOE") : null;
        this.grown = 1;
        if (this.top) this.top.visible = false;
        if (floes) {
            this.sprite.texture = floes[decal.__id % floes.length];
            if (!this.top) {
                this.top = new PIXI.Sprite();
                this.top.anchor.set(0.5, 0.5);
            }
            this.top.texture = getIce("FLOE_TOP")![decal.__id % floes.length];
            this.top.visible = true;
            this.imgScale = (FLOE.units * 16) / FLOE.size;
            this.rot = 0;
            if (decal.goreKills === 0) this.grown = 0;
        }

        this.inWater = false;
        if (def.height < 0.25 && !floes) {
            const surface = map.getGroundSurface(decal.pos, decal.layer);
            this.inWater = surface.type == "water";
        }

        this.flicker = !!def.img.flicker;
        if (def.img.flicker) {
            this.flickerMin = def.img.flickerMin;
            this.flickerMax = def.img.flickerMax;
            this.flickerTarget = this.imgScale;
            this.flickerRate = def.img.flickerRate;
            this.flickerCooldown = 0;
        }

        this.wait = 0;
        this.active = true;
        this.deactivated = false;
        this.fadeout = def.lifetime !== undefined;
        this.fadeAlpha = 1;
    }

    free() {
        this.deactivated = true;
    }

    setTint(color: number) {
        if (this.valueAdjust < 1) {
            color = util.adjustValue(color, this.valueAdjust);
        }
        this.sprite.tint = color;
    }

    update(dt: number, camera: Camera, renderer: Renderer) {
        if (this.deactivated && this.fadeout) {
            this.fadeAlpha = math.lerp(dt * 3, this.fadeAlpha, 0);
            if (this.fadeAlpha < 0.01) {
                this.fadeAlpha = 0;
            }
        }
        if (!!this.deactivated && (!this.fadeout || !!math.eqAbs(this.fadeAlpha, 0))) {
            this.sprite.visible = false;
            if (this.top) this.top.visible = false;
            this.active = false;
        }

        if (this.flicker) {
            if (this.flickerCooldown < 0) {
                this.flickerTarget = util.random(this.flickerMin, this.flickerMax);
                this.flickerCooldown = util.random(0.05, this.flickerRate);
            } else {
                // Lerp towards the last target flicker
                this.imgScale = math.lerp(
                    this.flickerRate - this.flickerCooldown,
                    this.imgScale,
                    this.flickerTarget,
                );
                this.flickerCooldown -= dt;
            }
        }
        this.grown = math.min(1, this.grown + dt / 0.4);
        const screenPos = camera.m_pointToScreen(this.pos);
        const screenScale = camera.m_pixels(this.scale * this.imgScale * (1 - 0.75 * (1 - this.grown) ** 3));
        this.sprite.position.set(screenPos.x, screenPos.y);
        this.sprite.scale.set(screenScale, screenScale);
        this.sprite.rotation = -this.rot;
        this.wait -= dt;
        this.sprite.alpha = this.wait > 0 ? 0 : this.spriteAlpha * (this.inWater ? 0.3 : 1) * this.fadeAlpha;
        renderer.addPIXIObj(this.sprite, this.layer, this.zIdx, this.zOrd);
        if (this.top?.visible) {
            this.top.position.copyFrom(this.sprite.position);
            this.top.scale.copyFrom(this.sprite.scale);
            this.top.alpha = this.sprite.alpha;
            renderer.addPIXIObj(this.top, this.layer, this.zIdx, this.zOrd + FLOE_TOPS);
        }
    }
}
export class DecalBarn {
    decalPool = new Pool(Decal);
    decalRenders: DecalRender[] = [];

    allocDecalRender() {
        let decalRender = null;
        for (let i = 0; i < this.decalRenders.length; i++) {
            const d = this.decalRenders[i];
            if (!d.active) {
                decalRender = d;
                break;
            }
        }
        if (!decalRender) {
            decalRender = new DecalRender();
            this.decalRenders.push(decalRender);
        }
        return decalRender;
    }

    m_update(dt: number, camera: Camera, renderer: Renderer) {
        const decals = this.decalPool.m_getPool();
        for (let i = 0; i < decals.length; i++) {
            const decal = decals[i];
            if (decal.active) {
                decal.update(dt);
            }
        }
        for (let i = 0; i < this.decalRenders.length; i++) {
            const decalRender = this.decalRenders[i];
            if (decalRender.active) {
                decalRender.update(dt, camera, renderer);
            }
        }
    }

    m_render(_camera: Camera, _debug: DebugRendererOpts, _layer: number) {}
}
