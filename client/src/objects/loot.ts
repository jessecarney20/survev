import * as PIXI from "pixi.js-legacy";

import type { LootDef } from "../../../shared/defs/gameObjectDefs.ts";
import type { XPDef } from "../../../shared/defs/gameObjects/xpDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig } from "../../../shared/gameConfig.ts";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import type { DebugRendererOpts } from "../config.ts";
import { debugLines } from "../debug/debugLines.ts";
import { device } from "../device.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { getLootPad, getRays, PAD_SIZE } from "./lootPads.ts";
import { AbstractObject, Pool } from "./objectPool.ts";
import type { Emitter, ParticleBarn } from "./particles.ts";
import type { Player } from "./player.ts";

// ---------------------------------------------------------------------------
// Rare loot glows, so a good find stands out across the snow: gold for the
// best there is (the mythic and crimson airdrop guns, level 3 gear, the 15x
// scope, the Sleighbell and the Frostbite), violet for the rare guns and the
// 8x scope. A halo with turning rays under the item, which breathes slowly.
// ---------------------------------------------------------------------------
const GLOW_GOLD = new Set([
    "usas",
    "scarssr",
    "sv98",
    "p30l_dual",
    "pkp",
    "m249",
    "barrett",
    "awc",
    "awc_winter",
    "deagle_dual",
    "ash12",
    "sw500",
    "chest03",
    "backpack03",
    "15xscope",
    "sleighbell",
    "frostbite_rifle",
    "frostmaw",
]);
const GLOW_VIOLET = new Set([
    "garand",
    "m4a1",
    "scorpion",
    "ots38_dual",
    "mosin",
    "saiga",
    "spas16",
    "l86",
    "grozas",
    "an94",
    "qbb97",
    "svd",
    "scar",
    "m1014",
    "sv98_winter",
    "8xscope",
    "candycane_smg",
    "nutcracker",
    "prism_blaster",
    "icicle_dmr",
]);
function glowColour(type: string): number | null {
    if (GLOW_GOLD.has(type) || type.startsWith("helmet03")) return 0xffc83d;
    if (GLOW_VIOLET.has(type)) return 0xb47bff;
    return null;
}

/** guns lie at an angle, the muzzle up to the right (a pair of them is crossed already) */
const GUN_TILT = -0.42;
/** the shadow things throw on their disc, to the lower right, in units */
const SHADOW = { x: 0.1, y: 0.16, alpha: 0.34 };

export class Loot implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Loot;
    active!: boolean;

    ticker = 0;
    playDropSfx = false;
    /** the light under rare loot */
    glow = new PIXI.Sprite(getRays());
    container = new PIXI.Container();
    /** the disc it lies on */
    pad = new PIXI.Sprite();
    shadow = new PIXI.Sprite();
    sprite = new PIXI.Sprite();
    emitter: Emitter | null = null;

    updatedData!: boolean;
    pos!: Vec2;
    visualPosOld!: Vec2;
    posInterpTicker!: number;
    isOld!: boolean;

    layer!: number;
    type!: string;
    count!: number;
    isPreloadedGun!: boolean;
    ownerId!: number;
    rad!: number;
    imgScale!: number;

    constructor() {
        this.glow.visible = false;
        this.shadow.tint = 0x0b1530;
        this.shadow.alpha = SHADOW.alpha;
        for (const part of [this.glow, this.pad, this.shadow, this.sprite]) {
            part.anchor.set(0.5, 0.5);
            this.container.addChild(part);
        }
    }

    m_init() {
        this.updatedData = false;
        this.visualPosOld = v2.create(0, 0);
    }

    m_free() {
        this.container.visible = false;
        if (this.emitter) {
            this.emitter.stop();
            this.emitter = null;
        }
    }

    m_updateData(
        data: ObjectData<ObjectType.Loot>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: {
            map: Map;
            renderer: Renderer;
            particleBarn: ParticleBarn;
        },
    ) {
        this.updatedData = true;

        if (!v2.eq(data.pos, this.visualPosOld)) {
            this.visualPosOld = v2.copy(isNew ? data.pos : this.pos);
            this.posInterpTicker = 0;
        }
        this.pos = v2.copy(data.pos);

        if (fullUpdate) {
            this.layer = data.layer;
            this.type = data.type;
            this.count = data.count;
            this.isOld = data.isOld;
            this.isPreloadedGun = data.isPreloadedGun;
            this.ownerId = data.hasOwner ? data.ownerId : 0;
        }

        if (isNew) {
            const itemDef = GameObjectDefs.typeToDef(this.type) as LootDef;
            this.ticker = 0;

            // Don't play the pop-in effect if this is an old piece of loot
            if (this.isOld) {
                this.ticker = 10;
            }

            if (
                !this.isOld
                && (itemDef as XPDef).sound.drop
                && !ctx.map.lootDropSfxIds.includes(this.__id)
            ) {
                this.playDropSfx = true;
            }

            this.rad = GameConfig.lootRadius[itemDef.type];
            this.imgScale = itemDef.lootImg.scale * 1.25;

            const innerScale = itemDef.lootImg.innerScale
                || 0.8;
            this.sprite.texture = PIXI.Texture.from(itemDef.lootImg.sprite);
            this.sprite.tint = itemDef.lootImg.tint;
            this.pad.texture = getLootPad(this.type, itemDef, this.isPreloadedGun);

            if (itemDef.type == "xp" && itemDef.emitter) {
                this.emitter = ctx.particleBarn.addEmitter(itemDef.emitter, {
                    pos: this.pos,
                    layer: this.layer,
                });
            }

            this.sprite.rotation = itemDef.type === "gun" && !itemDef.isDual
                ? GUN_TILT
                : (itemDef.lootImg.rot ?? 0);
            this.sprite.scale.set(itemDef.lootImg.mirror ? -innerScale : innerScale, innerScale);

            this.shadow.visible = !perfMode.enabled;
            this.shadow.texture = this.sprite.texture;
            this.shadow.rotation = this.sprite.rotation;
            this.shadow.scale.copyFrom(this.sprite.scale);
            // (one unit is 16 pixels at scale 1)
            this.shadow.position.set((SHADOW.x * 16) / this.imgScale, (SHADOW.y * 16) / this.imgScale);

            const glow = perfMode.enabled ? null : glowColour(this.type);
            this.glow.visible = glow !== null;
            if (glow !== null) {
                this.glow.tint = glow;
                // it reaches past the disc (whose pixels are the units here)
                this.glow.width = this.glow.height = PAD_SIZE * 2.15;
            }

            this.container.visible = true;
        }

        if (isNew || fullUpdate) {
            // Loot can change layers during a fullUpdate.
            // Should probably just readd it every frame.
            ctx.renderer.addPIXIObj(this.container, this.layer, 13, this.__id);
        }
    }
}

export class LootBarn {
    lootPool = new Pool(Loot);
    closestLoot: Loot | null = null;

    m_update(
        dt: number,
        activePlayer: Player,
        map: Map,
        audioManager: AudioManager,
        camera: Camera,
        debug: DebugRendererOpts,
    ) {
        this.closestLoot = null;
        let closestDist = Number.MAX_VALUE;
        const loots = this.lootPool.m_getPool();
        for (let i = 0; i < loots.length; i++) {
            const loot = loots[i];
            if (loot.active) {
                if (
                    util.sameLayer(loot.layer, activePlayer.layer)
                    && !activePlayer.m_netData.m_dead
                    && (loot.ownerId == 0 || loot.ownerId == activePlayer.__id)
                ) {
                    const pos = loot.pos;
                    const rad = device.touch
                        ? activePlayer.m_rad
                            + loot.rad * GameConfig.player.touchLootRadMult
                        : loot.rad;
                    const toPlayer = v2.sub(activePlayer.m_pos, pos);
                    const distSq = v2.lengthSqr(toPlayer);
                    if (distSq < rad * rad && distSq < closestDist) {
                        closestDist = distSq;
                        this.closestLoot = loot;
                    }
                }

                loot.ticker += dt;

                // Drop sound
                if (loot.playDropSfx) {
                    map.lootDropSfxIds.push(loot.__id);
                    loot.playDropSfx = false;
                    const itemDef = GameObjectDefs.typeToDef(loot.type, "xp");
                    audioManager.playSound(itemDef.sound.drop, {
                        channel: "sfx",
                        soundPos: loot.pos,
                        layer: loot.layer,
                        filter: "muffled",
                    });
                }

                // Passive particle effect
                if (loot.emitter) {
                    loot.emitter.pos = v2.add(loot.pos, v2.create(0, 0.1));
                    loot.emitter.layer = loot.layer;
                }

                const scaleIn = math.delerp(loot.ticker, 0, 1);
                const scale = math.easeOutElastic(scaleIn, 0.75);
                let pos = loot.pos;
                if (camera.m_interpEnabled) {
                    loot.posInterpTicker += dt;
                    const posT = math.clamp(
                        loot.posInterpTicker / camera.m_interpInterval,
                        0,
                        1,
                    );
                    pos = v2.lerp(posT, loot.visualPosOld, loot.pos);
                }
                const screenPos = camera.m_pointToScreen(pos);
                const screenScale = camera.m_pixels(loot.imgScale * scale);

                loot.container.position.set(screenPos.x, screenPos.y);
                loot.container.scale.set(screenScale, screenScale);
                if (loot.glow.visible) {
                    loot.glow.alpha = 0.58 + 0.18 * Math.sin(loot.ticker * 2.6 + loot.__id);
                    loot.glow.rotation = loot.ticker * 0.35 + loot.__id;
                }

                if (IS_DEV && debug.loot && activePlayer.layer === loot.layer) {
                    debugLines.addCircle(loot.pos, loot.rad, 0xff0000, 0);
                }
            }
        }
    }

    getClosestLoot() {
        return this.closestLoot;
    }
}
