import * as PIXI from "pixi.js-legacy";

import { MapObjectDefs } from "../../../shared/defs/register.ts";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import type { Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { assert, util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import type { DebugRendererOpts } from "../config.ts";
import { debugLines } from "../debug/debugLines.ts";
import type { Ctx } from "../game.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import type { AbstractObject } from "./objectPool.ts";
import type { Emitter, ParticleBarn } from "./particles.ts";
import type { Player, PlayerBarn } from "./player.ts";

/** height of the eye above the ground for the 3D perspective, in game units */
const PERSPECTIVE_EYE_HEIGHT = 100;
/** bands at least this high are drawn over players */
const BAND_OVER_PLAYERS = 2;

interface ObstacleSprite extends PIXI.Sprite {
    zIdx: number;
    zOrd: number;
    imgAlpha: number;
    imgScale: number;
    alpha: number;
    posOffset: Vec2;
}

export class Obstacle implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Obstacle;
    active!: boolean;

    sprite = new PIXI.Sprite() as ObstacleSprite;
    // optional additive light drawn over the obstacle (holiday lights etc)
    glowSprite = new PIXI.Sprite() as ObstacleSprite;
    /** Prismfall 3D: the higher parts of the object, drawn with perspective */
    bandSprites: ObstacleSprite[] = [];
    bandHeights: number[] = [];
    /** cracks over the top of an Ice Wall that has been shot at */
    crackSprite: PIXI.Sprite | null = null;
    /**
     * Ice Walls change size while they stand. The size they are drawn at swings after the
     * real one, so a block bursts out of the ground instead of growing in steps.
     */
    rises = false;
    sprouting = false;
    drawScale = 1;
    drawScaleVel = 0;
    glowPhase = 0;

    isNew!: boolean;
    smokeEmitter!: Emitter | null;
    /** the red flare by an unopened supply crate, a beacon you can see from afar */
    flareEmitter!: Emitter | null;
    sparkEmitter: Emitter | null = null;
    img!: string;

    type!: string;
    layer!: number;
    healthT!: number;
    dead!: boolean;
    isSkin!: boolean;

    rot!: number;
    scale!: number;
    pos!: Vec2;
    imgRot!: number;
    imgMirrorX!: boolean;
    imgMirrorY!: boolean;

    exploded!: boolean;
    collidable!: boolean;
    destructible!: boolean;
    height!: number;
    isWall!: boolean;
    isWindow!: boolean;
    isBush!: boolean;
    isDoor!: boolean;
    isButton!: boolean;
    isPuzzlePiece!: boolean;
    parentBuildingId!: number;

    button?: {
        interactionRad: number;
        interactionText: string;
        seq: number;
        seqOld: number;
        useItem?: string;
        useId?: number;
        canUse?: boolean;
        onOff?: boolean;
        isVat?: boolean;
        roleToPromote?: string;
    };

    door?: {
        openOneWay: boolean | number;
        closedPos: Vec2;
        autoOpen: boolean;
        interactionRad: number;
        interpSpeed: number;
        interpPos: Vec2;
        interpRot: number;
        seq: number;
        seqOld: number;
        open: boolean;
        wasOpen: boolean;
        locked: boolean;
        casingSprite: ObstacleSprite | null;
        canUse: boolean;
        wasLocked: boolean;
    };

    imgScale!: number;
    explodeParticle!: string | string[];
    skinPlayerId!: number;

    // for skin interpolation
    visualPosOld!: Vec2;
    posInterpTicker!: number;

    collider!: Collider;

    constructor() {
        this.sprite.anchor.set(0.5, 0.5);
        this.sprite.visible = false;
        this.glowSprite.anchor.set(0.5, 0.5);
        this.glowSprite.visible = false;
        this.glowSprite.blendMode = PIXI.BLEND_MODES.ADD;
    }

    m_init() {
        this.isNew = false;
        this.smokeEmitter = null;
        this.flareEmitter = null;
        this.sprite.visible = false;
        this.img = "";
        this.visualPosOld = v2.create(0, 0);
    }

    m_free() {
        this.sprite.visible = false;
        this.sprite.parent?.removeChild(this.sprite);
        this.glowSprite.visible = false;
        this.glowSprite.parent?.removeChild(this.glowSprite);
        for (const band of this.bandSprites) {
            band.visible = false;
            band.parent?.removeChild(band);
        }
        if (this.crackSprite) {
            this.crackSprite.visible = false;
            this.crackSprite.parent?.removeChild(this.crackSprite);
        }
        if (this.door?.casingSprite) {
            this.door.casingSprite.destroy();
            this.door.casingSprite = null;
        }
        if (this.smokeEmitter) {
            this.smokeEmitter.stop();
            this.smokeEmitter = null;
        }
        if (this.flareEmitter) {
            this.flareEmitter.stop();
            this.flareEmitter = null;
        }
        if (this.sparkEmitter) {
            this.sparkEmitter.stop();
            this.sparkEmitter = null;
        }
    }

    m_updateData(
        data: ObjectData<ObjectType.Obstacle>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: Ctx,
    ) {
        if (fullUpdate) {
            this.type = data.type;
            this.layer = data.layer;
            this.healthT = data.healthT;
            if (!data.dead) {
                util.removeFrom(ctx.map.deadObstacleIds, this.__id);
                this.exploded = false;
            }
            this.dead = data.dead;
            this.isSkin = data.isSkin;
            if (this.isSkin) {
                this.skinPlayerId = data.skinPlayerId!;
            }
        }
        const def = MapObjectDefs.typeToDef(this.type, "obstacle");

        if (!v2.eq(data.pos, this.visualPosOld)) {
            this.visualPosOld = v2.copy(isNew ? data.pos : this.pos);
            this.posInterpTicker = 0;
        }

        this.pos = v2.copy(data.pos);
        this.rot = math.oriToRad(data.ori);
        this.scale = data.scale;

        this.imgScale = def.img.scale!;
        this.imgMirrorY = def.img.mirrorY!;
        this.imgMirrorX = def.img.mirrorX!;
        this.collider = collider.transform(def.collision, this.pos, this.rot, this.scale);
        if (isNew) {
            this.isNew = true;
            this.exploded = ctx.map.deadObstacleIds.includes(this.__id);
            this.explodeParticle = def.explodeParticle;
            this.collidable = def.collidable && !this.isSkin;
            this.destructible = def.destructible;
            this.height = def.height;
            this.isWall = !!def.isWall;
            this.isWindow = !!def.isWindow;
            this.isBush = !!def.isBush;
            this.isDoor = def.door !== undefined;
            if (this.isDoor) {
                assert(def.door && data.door);
                this.door = {
                    openOneWay: def.door.openOneWay,
                    closedPos: v2.copy(data.pos),
                    autoOpen: def.door.autoOpen,
                    interactionRad: def.door.interactionRad,
                    interpSpeed: def.door.openSpeed,
                    interpPos: v2.copy(data.pos),
                    interpRot: math.oriToRad(data.ori),
                    seq: data.door.seq,
                    seqOld: data.door.seq,
                    open: data.door.open,
                    wasOpen: data.door.open,
                    locked: data.door.locked,
                    wasLocked: data.door.locked,
                    canUse: data.door.canUse,
                    casingSprite: null,
                };
                const casingImgDef = def.door.casingImg;
                if (casingImgDef !== undefined) {
                    let posOffset = casingImgDef.pos || v2.create(0, 0);
                    posOffset = v2.rotate(posOffset, this.rot + Math.PI * 0.5);
                    const sprite = new PIXI.Sprite() as ObstacleSprite;
                    sprite.texture = PIXI.Texture.from(casingImgDef.sprite);
                    sprite.anchor.set(0.5, 0.5);
                    sprite.posOffset = posOffset;
                    sprite.imgScale = casingImgDef.scale;
                    sprite.tint = casingImgDef.tint;
                    sprite.alpha = casingImgDef.alpha;
                    sprite.visible = true;
                    this.door.casingSprite = sprite;
                }
            }
            this.isButton = def.button !== undefined;
            if (this.isButton) {
                assert(def.button && data.button);
                this.button = {
                    interactionRad: def.button.interactionRad,
                    interactionText: def.button.interactionText || "game-use",
                    seq: data.button.seq,
                    seqOld: data.button.seq,
                    roleToPromote: def.button.roleToPromote,
                    isVat: def.button.isVat,
                };
            }
            this.isPuzzlePiece = data.isPuzzlePiece;
            this.parentBuildingId = this.isPuzzlePiece ? data.parentBuildingId! : 0;

            this.rises = !!def.img.rises;
            this.sprouting = this.rises && !data.dead && data.scale < 0.95 && data.healthT === 1;
            this.drawScale = data.scale;
            this.drawScaleVel = 0;

            if (def.img.randomRotation) {
                // use the ID, while its not technically random, the obstacle positions are
                // which makes the rotation of each obstacle on your screen effectively random
                // and the id keeps it consistent so the obstacle doesn't rotate every time its re-added
                // to your screen
                this.imgRot = math.deg2rad(this.__id % 360);
            } else {
                this.imgRot = 0;
            }
        }
        if (this.isDoor && fullUpdate) {
            assert(this.door && data.door && def.door);
            this.door.canUse = data.door.canUse;
            this.door.open = data.door.open;
            this.door.seq = data.door.seq;
            this.door.locked = data.door.locked;
            const offset = v2.rotate(
                v2.create(def.door?.slideOffset, 0),
                this.rot + Math.PI * 0.5,
            );
            this.door.closedPos = data.door.open
                ? v2.add(data.pos, offset)
                : v2.copy(data.pos);
        }
        if (this.isButton && fullUpdate) {
            assert(this.button && data.button);
            this.button.onOff = data.button.onOff;
            this.button.canUse = data.button.canUse;
            this.button.seq = data.button.seq;
        }
        // supply crates burn a red flare until someone opens them (the Legendary Drop a gold one)
        const legendary = this.type === "prism_airdrop_legendary";
        const flare = (this.type.startsWith("airdrop_crate") || legendary) && !this.dead && !perfMode.enabled;
        if (flare && !this.flareEmitter) {
            this.flareEmitter = ctx.particleBarn.addEmitter(legendary ? "legendary_flare" : "airdrop_flare", {
                // (up here: its parachute lies on the other side)
                pos: v2.add(this.pos, v2.create(2.9, 2.2)),
                dir: v2.normalize(v2.create(0.6, 1)),
                layer: this.layer,
            });
        } else if (!flare && this.flareEmitter) {
            this.flareEmitter.stop();
            this.flareEmitter = null;
        }
        // and gold sparks rise off the Legendary Drop until it is broken open
        const sparks = (legendary || this.type === "prism_crate_legendary") && !this.dead && !perfMode.enabled;
        if (sparks && !this.sparkEmitter) {
            this.sparkEmitter = ctx.particleBarn.addEmitter("legendary_sparks", {
                pos: v2.copy(this.pos),
                dir: v2.create(0, 1),
                layer: this.layer,
            });
        } else if (!sparks && this.sparkEmitter) {
            this.sparkEmitter.stop();
            this.sparkEmitter = null;
        }
        if (
            def.explosion !== undefined
            && !this.smokeEmitter
            && data.healthT < 0.5
            && !data.dead
        ) {
            const dir = v2.normalize(v2.create(1, 1));
            this.smokeEmitter = ctx.particleBarn.addEmitter("smoke_barrel", {
                pos: this.pos,
                dir,
                layer: this.layer,
            });
        }
        let doTint = false;
        let currentImg = this.dead ? def.img.residue : def.img.sprite;
        // the parts of a 3D object above the ground picture
        let bands = (this.dead ? undefined : def.img.bands) ?? [];
        if (this.isButton && this.button && def.button) {
            if (this.button.onOff && !this.dead && def.button.useImg) {
                currentImg = def.button.useImg;
                bands = def.button.useBands ?? [];
            } else if (!this.button.canUse && def.button.offImg) {
                currentImg = def.button.offImg;
            }
        }
        // performance mode: one flat picture instead of them
        if (perfMode.enabled && bands.length > 0) {
            currentImg = currentImg?.replace(/-0\.img$/, "-flat.img");
            bands = [];
        }
        if (currentImg != this.img) {
            let anchor = v2.create(0.5, 0.5);
            if (this.isDoor) {
                anchor = def.door!.spriteAnchor;
            }
            const hasImage = currentImg !== undefined;
            if (hasImage) {
                this.sprite.texture = currentImg == "none" || !currentImg
                    ? PIXI.Texture.EMPTY
                    : PIXI.Texture.from(currentImg);
                this.sprite.anchor.set(anchor.x, anchor.y);
                this.sprite.tint = def.img.tint!;
                this.sprite.imgAlpha = this.dead ? def.img.residueAlpha ?? 0.75 : def.img.alpha!;
                this.imgScale = (this.dead && def.img.residueScale) || def.img.scale!;
                this.sprite.zOrd = def.img.zIdx!;
                this.sprite.zIdx = Math.floor(this.scale * 1000) * 65535 + this.__id;
                this.sprite.alpha = this.sprite.imgAlpha;
                doTint = true;
            } else {
                this.sprite.parent?.removeChild(this.sprite);
            }
            this.sprite.visible = hasImage;
            this.img = currentImg || "";

            if (!hasImage) bands = [];
            for (let i = 0; i < Math.max(bands.length, this.bandSprites.length); i++) {
                if (i >= bands.length) {
                    this.bandSprites[i].visible = false;
                    this.bandSprites[i].parent?.removeChild(this.bandSprites[i]);
                    continue;
                }
                if (!this.bandSprites[i]) {
                    const band = new PIXI.Sprite() as ObstacleSprite;
                    band.anchor.set(0.5, 0.5);
                    this.bandSprites.push(band);
                }
                const band = this.bandSprites[i];
                band.texture = PIXI.Texture.from(bands[i].sprite);
                band.tint = def.img.tint!;
                band.alpha = def.img.alpha!;
                band.visible = true;
                this.bandHeights[i] = bands[i].height;
            }
        }
        const cracked = !def.img.cracks || this.dead || this.healthT > 0.8 ? 0 : this.healthT > 0.4 ? 1 : 2;
        if (cracked) {
            if (!this.crackSprite) {
                this.crackSprite = new PIXI.Sprite();
                this.crackSprite.anchor.set(0.5, 0.5);
            }
            this.crackSprite.texture = PIXI.Texture.from(
                def.img.cracks![Math.min(cracked, def.img.cracks!.length) - 1],
            );
            this.crackSprite.visible = true;
        } else if (this.crackSprite?.visible) {
            this.crackSprite.visible = false;
            this.crackSprite.parent?.removeChild(this.crackSprite);
        }
        const glowDef = def.img.glow;
        const showGlow = !!glowDef && !this.dead && !perfMode.enabled;
        if (showGlow && !this.glowSprite.visible) {
            this.glowSprite.texture = PIXI.Texture.from(glowDef.sprite);
            this.glowSprite.tint = glowDef.tint;
            this.glowSprite.imgAlpha = glowDef.alpha;
            this.glowSprite.imgScale = glowDef.scale;
            this.glowPhase = Math.random() * Math.PI * 2;
        } else if (!showGlow && this.glowSprite.visible) {
            this.glowSprite.parent?.removeChild(this.glowSprite);
        }
        this.glowSprite.visible = showGlow;

        const biomeValueAdjust = ctx.map.getMapDef().biome.valueAdjust;
        if (doTint && biomeValueAdjust < 1) {
            this.sprite.tint = util.adjustValue(this.sprite.tint as number, biomeValueAdjust);
        }
    }

    /** an Ice Wall's block: the size it is drawn at, and the ground breaking open for it */
    private updateRising(dt: number, particleBarn: ParticleBarn) {
        const steps = Math.min(8, Math.ceil(dt / 0.008));
        const h = Math.min(dt, 0.064) / steps;
        for (let i = 0; i < steps; i++) {
            this.drawScaleVel += ((this.scale - this.drawScale) * 1000 - this.drawScaleVel * 32) * h;
            this.drawScale += this.drawScaleVel * h;
        }
        if (!this.sprouting) return;
        this.sprouting = false;
        const count = perfMode.enabled ? 4 : 13;
        for (let i = 0; i < count; i++) {
            const out = v2.randomUnit();
            const type = i % 4 === 0 ? "iceShard" : i % 4 === 1 ? "snowPuff" : i % 4 === 2 ? "sledClod" : "sledSpray";
            particleBarn.addParticle(
                type,
                this.layer,
                v2.add(this.pos, v2.mul(out, util.random(0.3, 1))),
                v2.mul(out, type === "snowPuff" || type === "sledSpray" ? util.random(3, 7) : util.random(6, 14)),
                type === "iceShard" ? 0.7 : 1.35,
            );
        }
    }

    private meltAway(particleBarn: ParticleBarn, audioManager: AudioManager) {
        for (let i = 0; i < 2; i++) {
            particleBarn.addRippleParticle(this.pos, this.layer, 0xa9dcf5).setDelay(i * 0.12);
        }
        for (let i = 0; i < 3; i++) {
            particleBarn.addParticle("iceShard", this.layer, this.pos, v2.randomUnit(util.random(1.5, 4)), 0.6);
        }
        audioManager.playSound("ice_melt_01", {
            channel: "sfx",
            soundPos: this.pos,
            layer: this.layer,
            filter: "muffled",
        });
    }

    getInteraction(player: Player) {
        if (this.isButton && this.button?.canUse) {
            if (
                this.button.roleToPromote
                && this.button.roleToPromote === player.m_netData.m_role
            ) {
                return null;
            }

            return {
                rad: this.button.interactionRad,
                action: this.button.interactionText,
                object: `game-${this.type}`,
            };
        }
        if (this.isDoor && this.door?.canUse && !this.door.autoOpen) {
            return {
                rad: this.door.interactionRad,
                action: this.door.open ? "game-close-door" : "game-open-door",
                object: "",
            };
        }
        return null;
    }

    update(
        dt: number,
        map: Map,
        playerBarn: PlayerBarn,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        activePlayer: Player,
        renderer: Renderer,
    ) {
        if (this.isButton && this.button) {
            const button = this.button;
            if (button.seq != button.seqOld) {
                const def = MapObjectDefs.typeToDef(this.type, "obstacle");
                if (def.button?.useParticle) {
                    const aabb = collider.toAabb(this.collider);
                    const extent = v2.mul(v2.sub(aabb.max, aabb.min), 0.5);
                    const center = v2.add(aabb.min, extent);
                    const vel = v2.randomUnit(util.random(5, 15));
                    particleBarn.addParticle(
                        def.button.useParticle,
                        this.layer,
                        center,
                        vel,
                    );
                    particleBarn.addRest(def.button.useParticle, this.layer, center, extent);
                }
                const sound = this.button.onOff
                    ? def.button?.sound.on
                    : def.button?.sound.off;
                if (sound) {
                    audioManager.playSound(sound, {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                        filter: "muffled",
                    });
                }
            }
            button.seqOld = button.seq;
        }

        // Door
        if (this.isDoor && this.door) {
            const door = this.door;

            // Interpolate position
            const moveSpd = door.interpSpeed;
            const posDiff = v2.sub(this.pos, door.interpPos);
            const diffLen = v2.length(posDiff);
            let posMove = moveSpd * dt;
            if (diffLen < posMove) {
                posMove = diffLen;
            }
            const moveDir = diffLen > 0.0001 ? v2.div(posDiff, diffLen) : v2.create(1, 0);
            door.interpPos = v2.add(door.interpPos, v2.mul(moveDir, posMove));

            // Interpolate rotation
            const rotSpd = Math.PI * door.interpSpeed;
            const angDiff = math.angleDiff(door.interpRot, this.rot);
            let angMove = math.sign(angDiff) * rotSpd * dt;
            if (Math.abs(angDiff) < Math.abs(angMove)) {
                angMove = angDiff;
            }
            door.interpRot += angMove;

            const def = MapObjectDefs.typeToDef(this.type, "obstacle");
            // Door begin state change sound
            if (door.seq != door.seqOld) {
                const sound = def.door?.sound.change || "";
                if (sound != "") {
                    audioManager.playSound(sound, {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                        filter: "muffled",
                    });
                }
                door.seqOld = door.seq;
            }

            // Open/close sounds
            if (door.open != door.wasOpen) {
                const sound = door.open ? def.door!.sound.open : def.door!.sound.close;
                audioManager.playSound(sound, {
                    channel: "sfx",
                    soundPos: this.pos,
                    layer: this.layer,
                    filter: "muffled",
                });
                door.wasOpen = door.open;
            }

            if (door.wasLocked !== door.locked) {
                if (!door.locked && def.door?.sound.unlock) {
                    audioManager.playSound(def.door?.sound.unlock, {
                        channel: "sfx",
                        soundPos: this.pos,
                        layer: this.layer,
                        filter: "muffled",
                    });
                }
                door.wasLocked = door.locked;
            }
        }
        if (this.rises) this.updateRising(dt, particleBarn);
        if (this.dead && !this.exploded) {
            map.deadObstacleIds.push(this.__id);
            this.exploded = true;
            if (this.smokeEmitter) {
                this.smokeEmitter.stop();
                this.smokeEmitter = null;
            }

            // an Ice Wall that was left alone melts down to a puddle
            const melted = this.rises && this.scale < 0.62;
            if (melted && !this.isNew) this.meltAway(particleBarn, audioManager);
            if (!this.isNew && !melted) {
                const def = MapObjectDefs.typeToDef(this.type, "obstacle");

                // Destroy effect
                const aabb = collider.toAabb(this.collider);
                const extent = v2.mul(v2.sub(aabb.max, aabb.min), 0.5);
                const center = v2.add(aabb.min, extent);
                const numParticles = Math.floor(util.random(5, 11));
                for (let i = 0; i < numParticles; i++) {
                    const vel = v2.randomUnit(util.random(5, 15));
                    const particle = Array.isArray(this.explodeParticle)
                        ? util.randomItem(this.explodeParticle)
                        : this.explodeParticle;
                    particleBarn.addParticle(particle, this.layer, particleBarn.startOf(center, extent, vel), vel);
                }
                const main = Array.isArray(this.explodeParticle) ? this.explodeParticle[0] : this.explodeParticle;
                particleBarn.addRest(main, this.layer, center, extent);
                audioManager.playSound(def.sound.explode!, {
                    channel: "sfx",
                    soundPos: center,
                    layer: this.layer,
                    filter: "muffled",
                });
            }
        }

        if (this.smokeEmitter) {
            const healthT = this.isSkin ? 0.3 : 0.5;

            this.smokeEmitter.pos = v2.copy(this.pos);
            this.smokeEmitter.enabled = !this.dead && this.healthT < healthT;
        }

        if (this.sprite.visible && this.img) {
            let zOrd = this.dead ? 5 : this.sprite.zOrd;
            let zIdx = this.sprite.zIdx;
            let layer = this.layer;

            // Render trees, bushes, etc above stair elements when
            // viewing only the ground level
            if (!this.dead && zOrd >= 50 && this.layer == 0 && activePlayer.layer == 0) {
                zOrd += 100;
                layer |= 2;
            }

            if (!this.dead && this.isSkin) {
                const skinPlayer = playerBarn.getPlayerById(this.skinPlayerId);
                if (skinPlayer) {
                    zOrd = math.max(math.max(zOrd, skinPlayer.renderZOrd), 21);
                    if (skinPlayer.renderLayer != 0) {
                        layer = skinPlayer.renderLayer;
                        zOrd = skinPlayer.renderZOrd;
                    }
                    zIdx = skinPlayer.renderZIdx + 262144;
                }
            }

            renderer.addPIXIObj(this.sprite, layer, zOrd, zIdx);

            for (let i = 0; i < this.bandSprites.length; i++) {
                const band = this.bandSprites[i];
                if (!band.visible) continue;
                // parts taller than a player are drawn over players, like tree tops
                let bandZOrd = this.bandHeights[i] >= BAND_OVER_PLAYERS && zOrd < 50 ? 60 : zOrd;
                let bandLayer = layer;
                if (bandZOrd >= 50 && zOrd < 50 && this.layer == 0 && activePlayer.layer == 0) {
                    bandZOrd += 100;
                    bandLayer |= 2;
                }
                renderer.addPIXIObj(band, bandLayer, bandZOrd + 1 + i, zIdx);
                // (over the block's own top, and over the tops next to it)
                if (this.crackSprite?.visible && !this.bandSprites[i + 1]?.visible) {
                    renderer.addPIXIObj(this.crackSprite, bandLayer, bandZOrd + 2 + i, zIdx);
                }
            }
            if (this.crackSprite?.visible && !this.bandSprites[0]?.visible) {
                renderer.addPIXIObj(this.crackSprite, layer, zOrd + 1, zIdx);
            }

            if (this.glowSprite.visible) {
                renderer.addPIXIObj(this.glowSprite, layer, zOrd + 2, zIdx);
            }

            if (this.isDoor && this.door?.casingSprite) {
                renderer.addPIXIObj(this.door.casingSprite, layer, zOrd + 1, zIdx);
            }
        }
        this.isNew = false;
    }

    render(dt: number, camera: Camera, debug: DebugRendererOpts, layer: number) {
        let pos = this.isDoor ? this.door!.interpPos : this.pos;

        if (this.isSkin && camera.m_interpEnabled) {
            this.posInterpTicker += dt;
            const posT = math.clamp(this.posInterpTicker / camera.m_interpInterval, 0, 1);
            pos = v2.lerp(posT, this.visualPosOld, this.pos);
        }

        const rot = this.isDoor ? this.door!.interpRot : this.rot;
        const scale = this.rises ? this.drawScale : this.scale;

        const screenPos = camera.m_pointToScreen(pos);
        const screenScale = camera.m_pixels(scale * this.imgScale);

        this.sprite.position.set(screenPos.x, screenPos.y);
        this.sprite.scale.set(screenScale, screenScale);
        if (this.imgMirrorY) {
            this.sprite.scale.y *= -1;
        }
        if (this.imgMirrorX) {
            this.sprite.scale.x *= -1;
        }
        this.sprite.rotation = -rot + this.imgRot;

        // skip drawing what is well off screen (saves a lot on slower computers)
        const margin = (Math.abs(this.sprite.width) + Math.abs(this.sprite.height)) * 0.5 + 200;
        const onScreen = screenPos.x > -margin
            && screenPos.y > -margin
            && screenPos.x < camera.m_screenWidth + margin
            && screenPos.y < camera.m_screenHeight + margin;
        this.sprite.renderable = onScreen;

        // perspective: a point `h` units up appears pushed away from the screen
        // centre by h / (eye - h) of its distance from the camera
        for (let i = 0; i < this.bandSprites.length; i++) {
            const band = this.bandSprites[i];
            band.renderable = onScreen;
            if (!band.visible || !onScreen) continue;
            const h = this.bandHeights[i] * scale;
            const k = h / (PERSPECTIVE_EYE_HEIGHT - h);
            const bandScreen = camera.m_pointToScreen(
                v2.create(pos.x + (pos.x - camera.m_pos.x) * k, pos.y + (pos.y - camera.m_pos.y) * k),
            );
            band.position.set(bandScreen.x, bandScreen.y);
            band.scale.set(this.sprite.scale.x, this.sprite.scale.y);
            band.rotation = this.sprite.rotation;
        }
        if (this.crackSprite?.visible) {
            let under: PIXI.Sprite = this.sprite;
            for (const band of this.bandSprites) {
                if (band.visible) under = band;
            }
            this.crackSprite.renderable = onScreen;
            this.crackSprite.position.copyFrom(under.position);
            this.crackSprite.scale.copyFrom(under.scale);
            this.crackSprite.rotation = under.rotation;
            this.crackSprite.alpha = this.sprite.alpha;
        }

        if (this.glowSprite.visible) {
            const def = MapObjectDefs.typeToDef(this.type, "obstacle");
            const pulse = def.img.glow?.pulse ?? 0;
            const wave = def.img.glow?.wave;
            const t = performance.now() / 1000;
            let flicker = pulse > 0 ? 0.8 + 0.2 * Math.sin(t * pulse + this.glowPhase) : 1;
            let lit = true;
            if (wave) {
                // a short soft flash once per period, then rest; while resting the
                // sprite is skipped entirely (the dim cracks are painted in the floor)
                const phase = (((t - wave.delay) / wave.period) % 1 + 1) % 1;
                const flash = phase < 0.18 ? Math.sin((phase / 0.18) * Math.PI) : 0;
                flicker = flash;
                lit = flash > 0.01;
            }
            this.glowSprite.renderable = lit && onScreen;
            const glowScale = camera.m_pixels(scale * this.glowSprite.imgScale);
            this.glowSprite.position.set(screenPos.x, screenPos.y);
            this.glowSprite.scale.set(glowScale, glowScale);
            this.glowSprite.alpha = this.glowSprite.imgAlpha * flicker;
        }

        if (this.isDoor && this.door?.casingSprite) {
            const casingPos = camera.m_pointToScreen(
                v2.add(this.door.closedPos, this.door.casingSprite.posOffset),
            );
            const casingScale = camera.m_pixels(scale * this.door.casingSprite.imgScale);
            this.door.casingSprite.position.set(casingPos.x, casingPos.y);
            this.door.casingSprite.scale.set(casingScale, casingScale);
            this.door.casingSprite.rotation = -rot;
            this.door.casingSprite.visible = !this.dead;
        }

        if (IS_DEV && debug.obstacles && util.sameLayer(layer, this.layer)) {
            const def = MapObjectDefs.typeToDef(this.type, "obstacle");

            const color = def.collidable ? 0xff0000 : 0xffff00;
            debugLines.addCollider(this.collider, color, 0.1);

            // don't feel like adding a debug option for this rn
            // but its only used for trees
            // if (def.aabb) {
            //     const aabb = collider.transform(def.aabb, this.pos, this.rot, this.scale);
            //     debugLines.addCollider(aabb, 0x00ff00, 0.2);
            // }
        }
    }
}
