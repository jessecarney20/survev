import * as PIXI from "pixi.js-legacy";

import { GameObjectDefs, MapObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig } from "../../../shared/gameConfig.ts";
import type { ObjectData, ObjectType } from "./../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import { lights } from "../daylight.ts";
import type { Ctx } from "../game.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { getFilms } from "./blast.ts";
import { BLASTS } from "./blastSheet.ts";
import { playHitFx } from "./bullet.ts";
import { AbstractObject, Pool } from "./objectPool.ts";
import type { Obstacle } from "./obstacle.ts";
import type { Emitter, ParticleBarn } from "./particles.ts";
import type { Player } from "./player.ts";
import { getLampGlow } from "./vehicleArt.ts";

/** where the rock is in its picture, how long the fire's loop lasts, and how many units the
    fire is wide (in its own radii) on the ground and high up in the sky, close to the camera */
const METEOR = { rock: 0.5 + 1.62 / BLASTS.meteor.units, seconds: 0.5, near: 2.1, far: 4.2 };

export const halloweenSpriteMap: Record<string, string> = {
    "proj-frag-nopin-01.img": "proj-frag-nopin-02.img",
    "proj-frag-nopin-nolever-01.img": "proj-frag-nopin-nolever-02.img",
    "proj-frag-pin-01.img": "proj-frag-pin-02.img",
    "proj-mirv-mini-01.img": "proj-mirv-mini-02.img",
};

class Projectile implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Projectile;
    active!: boolean;

    isNew!: boolean;

    container = new PIXI.Container();
    trail = PIXI.Sprite.from("player-bullet-trail-02.img");
    sprite = new PIXI.Sprite();
    strobeSprite: PIXI.Sprite | null = null;
    /** what a ball from the Snowcat's cannon throws on the ground: that is how one sees how high it is */
    shadow: PIXI.Sprite | null = null;
    /** a ball loses snow all the way: how far it has flown since the last bit, and since the last frame */
    shed = 0;
    shedAt: Vec2 | null = null;
    /** on the snow maps the airstrike's bombs fall as meteors, trailing fire */
    meteor = false;
    meteorEmitter: Emitter | null = null;
    /** the burning rock's pictures (blast.ts), once they are there */
    film: PIXI.Texture[] | null = null;

    layer!: number;
    type!: string;
    rad!: number;
    pos!: Vec2;
    posOld!: Vec2;

    visualPosOld!: Vec2;
    posInterpTicker!: number;

    posZ!: number;
    posZOld!: number;
    dir!: Vec2;
    imgScale!: number;
    rot!: number;
    rotVel!: number;
    rotDrag!: number;
    velZ!: number;
    grounded!: boolean;
    inWater!: boolean;
    lastSoundObjId!: number;
    playHitSfx!: boolean;
    alwaysRenderOntop!: boolean;

    strobeScale!: number;
    strobeScaleMax!: number;
    strobeTicker!: number;
    strobeDir!: number;
    strobeSpeed!: number;

    constructor() {
        this.container.visible = false;
        this.trail.anchor.set(1, 0.5);
        this.trail.scale.set(1, 1);
        this.trail.visible = false;
        this.container.addChild(this.trail);
        this.sprite.anchor.set(0.5, 0.5);
        this.container.addChild(this.sprite);
    }

    m_init() {
        this.visualPosOld = v2.create(0, 0);
        this.posInterpTicker = 0;
    }
    m_free() {
        this.container.visible = false;
        if (this.strobeSprite) {
            this.strobeSprite.visible = false;
        }
        this.meteorEmitter?.stop();
        this.meteorEmitter = null;
        this.meteor = false;
        lights.glows.delete(100 + this.__id);
        if (this.shadow) this.shadow.visible = false;
    }

    m_updateData(
        data: ObjectData<ObjectType.Projectile>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: Ctx,
    ) {
        // Copy data
        if (fullUpdate) {
            const itemDef = GameObjectDefs.typeToDef(data.type, "throwable");
            this.layer = data.layer;
            this.type = data.type;
            // Use a smaller visual radius for collision effects
            this.rad = itemDef.rad * 0.5;
        }

        this.posOld = isNew ? v2.copy(data.pos) : v2.copy(this.pos);
        this.posZOld = isNew ? data.posZ : this.posZ;
        this.pos = v2.copy(data.pos);
        if (!v2.eq(data.pos, this.visualPosOld)) {
            this.visualPosOld = v2.copy(this.posOld);
            this.posInterpTicker = 0;
        }
        this.posZ = data.posZ;
        this.dir = v2.copy(data.dir);

        if (isNew) {
            const itemDef = GameObjectDefs.typeToDef(data.type, "throwable");
            const imgDef = itemDef.worldImg;
            this.imgScale = imgDef.scale;
            this.rot = 0;
            this.rotVel = itemDef.throwPhysics.spinVel;
            if (itemDef.throwPhysics.randomizeSpinDir && Math.random() < 0.5) {
                this.rotVel *= -1;
            }
            this.rotDrag = itemDef.throwPhysics.spinDrag * util.random(1, 2);
            this.velZ = 0;
            this.grounded = false;
            this.inWater = false;
            this.lastSoundObjId = 0;
            this.playHitSfx = !itemDef.explodeOnImpact;
            this.alwaysRenderOntop = false;
            let isVisible = true;

            // Airstrike-projectile related hacks
            if (this.type == "bomb_iron") {
                this.alwaysRenderOntop = true;

                const col = collider.createCircle(this.pos, 0.5);
                if (ctx.map.insideBuildingCeiling(col, true)) {
                    isVisible = false;
                }
            }

            // Setup sprite
            let sprite = imgDef.sprite;
            // @HACK: halloween sprites
            if (ctx.map.mapDef.gameMode.spookyKillSounds) {
                sprite = halloweenSpriteMap[sprite] || sprite;
            }
            this.sprite.texture = PIXI.Texture.from(sprite);
            this.sprite.tint = imgDef.tint;
            this.sprite.alpha = 1;

            // Starfall: on the snow maps the bombs are meteors
            this.meteor = this.type == "bomb_iron" && !!ctx.map.getMapDef().biome.particles.camera?.includes("snow");
            this.film = this.meteor ? getFilms("meteor")?.[0] ?? null : null;
            this.sprite.anchor.set(this.film ? METEOR.rock : 0.5, 0.5);
            if (this.meteor) {
                this.sprite.texture = this.film?.[0] ?? PIXI.Texture.from("part-meteor-01.img");
                this.sprite.tint = 0xffffff;
                this.rotVel = 0;
                this.meteorEmitter?.stop();
                this.meteorEmitter = isVisible
                    ? ctx.particleBarn.addEmitter(this.film ? "meteor_smoke" : "meteor_trail", {
                        pos: this.pos,
                        layer: this.layer,
                    })
                    : null;
            }

            this.container.visible = isVisible;
            this.shed = 0;
            this.shedAt = null;
            if (this.type === "snowcat_ball" && !this.shadow) {
                this.shadow = new PIXI.Sprite(getLampGlow());
                this.shadow.anchor.set(0.5, 0.5);
                this.shadow.tint = 0x1a2a44;
            }

            // Strobe variables
            if (data.type == "strobe") {
                if (!this.strobeSprite) {
                    this.strobeSprite = new PIXI.Sprite();
                    this.strobeSprite.texture = PIXI.Texture.from("part-strobe-01.img");
                    this.strobeSprite.anchor.set(0.5, 0.5);
                    this.container.addChild(this.strobeSprite);
                }
                this.strobeSprite.scale.set(0, 0);
                this.strobeSprite.visible = true;
                this.strobeScale = 0;
                this.strobeScaleMax = 12;
                this.strobeTicker = 0;
                this.strobeDir = 1;
                this.strobeSpeed = 1.25;
            }
        }
    }
}
const groundSounds = {
    grass: "frag_grass",
    sand: "frag_sand",
    water: "frag_water",
};

export class ProjectileBarn {
    projectilePool = new Pool(Projectile);

    m_update(
        dt: number,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        activePlayer: Player,
        map: Map,
        renderer: Renderer,
        camera: Camera,
    ) {
        const projectiles = this.projectilePool.m_getPool();
        for (let i = 0; i < projectiles.length; i++) {
            const p = projectiles[i];
            if (p.active) {
                const itemDef = GameObjectDefs.typeToDef(p.type, "throwable");
                let rotDrag = p.rotDrag;
                if (p.inWater) {
                    rotDrag *= 3;
                }
                p.rotVel *= 1 / (1 + dt * rotDrag);
                p.rot += p.rotVel * dt;

                // Detect overlapping obstacles for sound effects
                const wallCol: {
                    obj: Obstacle | null;
                    pen: number;
                } = {
                    obj: null,
                    pen: 0,
                };
                const groundCol: {
                    obj: Obstacle | null;
                    pen: number;
                } = {
                    obj: null,
                    pen: 0,
                };
                const projCollider = collider.createCircle(p.pos, p.rad);
                const obstacles = map.m_obstaclePool.m_getPool();
                for (let j = 0; j < obstacles.length; j++) {
                    const o = obstacles[j];
                    if (o.active && !o.dead && util.sameLayer(o.layer, p.layer)) {
                        const res = collider.intersect(o.collider, projCollider);
                        if (res) {
                            const col = o.height > p.posZ ? wallCol : groundCol;
                            if (
                                res.pen > col.pen
                                && (!col.obj || col.obj.height <= o.height)
                            ) {
                                col.obj = o;
                                col.pen = res.pen;
                            }
                        }
                    }
                }

                // Wall sound
                const vel = v2.div(v2.sub(p.pos, p.posOld), dt);
                const speed = v2.length(vel);
                if (
                    wallCol.obj
                    && wallCol.obj.__id != p.lastSoundObjId
                    && speed > 7.5
                    && ((p.lastSoundObjId = wallCol.obj.__id), p.playHitSfx)
                ) {
                    const dir = v2.mul(v2.normalizeSafe(vel, v2.create(1, 0)), -1);
                    const mapDef = MapObjectDefs.typeToDef(wallCol.obj.type, "obstacle");
                    playHitFx(
                        mapDef.hitParticle,
                        mapDef.sound.bullet!,
                        p.pos,
                        dir,
                        p.layer,
                        particleBarn,
                        audioManager,
                    );
                }
                const surface = map.getGroundSurface(p.pos, p.layer);
                // Play an effect on initial ground contact

                if (p.posZ <= 0.01) {
                    if (!p.inWater && surface.type == "water") {
                        particleBarn.addRippleParticle(
                            p.pos,
                            p.layer,
                            surface.data.rippleColor,
                        );
                    }
                    p.inWater = surface.type == "water";
                }
                const velZOld = p.velZ;
                p.velZ = (p.posZ - p.posZOld) / dt;

                // Ground sound
                if (!p.isNew && !p.grounded && p.velZ >= 0 && velZOld < 0) {
                    // @HACK: there are two different functions for playing
                    // sounds, and we have to know which one to call for
                    // particular sound names. Same with the channel.
                    const sound: {
                        fn: "playGroup";
                        channel: string;
                        name: string;
                    } = {
                        fn: "playGroup",
                        channel: "hits",
                        name: "",
                    };
                    if (groundCol.obj) {
                        if (p.lastSoundObjId != groundCol.obj.__id) {
                            p.lastSoundObjId = groundCol.obj.__id;
                            const def = MapObjectDefs.typeToDef(groundCol.obj.type, "obstacle");
                            sound.name = def.sound.bullet!;
                        }
                    } else {
                        p.grounded = true;
                        sound.name = groundSounds[surface.type as keyof typeof groundSounds];
                        // @HACK: Attept to use a footstep sound if we failed
                        // finding a surface
                        if (sound.name === undefined) {
                            sound.name = `footstep_${surface.type}`;
                            sound.fn = "playGroup";
                            sound.channel = "sfx";
                        }
                    }
                    if (sound.name && p.playHitSfx) {
                        audioManager[sound.fn](sound.name, {
                            channel: sound.channel,
                            soundPos: p.pos,
                            layer: p.layer,
                            filter: "muffled",
                        });
                    }
                }

                // Strobe effects
                if (p.type == "strobe" && p.strobeSprite) {
                    p.strobeTicker = math.clamp(
                        p.strobeTicker + dt * p.strobeDir * p.strobeSpeed,
                        0,
                        1,
                    );
                    p.strobeScale = math.easeInExpo(p.strobeTicker) * p.strobeScaleMax;
                    p.strobeSprite.scale.set(p.strobeScale, p.strobeScale);
                    if (p.strobeScale >= p.strobeScaleMax || p.strobeTicker <= 0) {
                        p.strobeDir *= -1;
                    }
                }
                p.sprite.rotation = p.rot;
                p.sprite.alpha = p.inWater ? 0.3 : 1;

                // Trail
                if (itemDef.trail) {
                    const speed = v2.length(vel);
                    const trailT = math.remap(
                        speed,
                        itemDef.throwPhysics.speed * 0.25,
                        itemDef.throwPhysics.speed * 1,
                        0,
                        1,
                    )
                        * math.remap(
                            p.posZ,
                            0.1,
                            GameConfig.projectile.maxHeight * 0.5,
                            0,
                            1,
                        );
                    p.trail.scale.set(
                        itemDef.trail.maxLength * trailT,
                        itemDef.trail.width,
                    );
                    p.trail.rotation = -Math.atan2(p.dir.y, p.dir.x);
                    p.trail.tint = itemDef.trail.tint;
                    p.trail.alpha = itemDef.trail.alpha * trailT;
                    p.trail.visible = true;
                } else if (p.meteor && !p.film) {
                    // a meteor's tail of fire, longest while it is high in the sky
                    const t = math.remap(p.posZ, 0.2, GameConfig.projectile.maxHeight, 0.25, 1);
                    p.trail.scale.set(9 * t, 1.3);
                    p.trail.rotation = -Math.atan2(p.dir.y, p.dir.x);
                    p.trail.tint = 0xff9a3a;
                    p.trail.alpha = 0.6;
                    p.trail.visible = true;
                } else {
                    p.trail.visible = false;
                }

                let layer = p.layer;
                let zOrd = p.posZ < 0.25 ? 14 : 25;
                const stairCollider = collider.createCircle(p.pos, p.rad * 3);
                const onStairs = map.insideStructureStairs(stairCollider);
                const onMask = map.insideStructureMask(stairCollider);
                if (
                    p.posZ >= 0.25
                    && !!onStairs
                    && (p.layer & 1) == (activePlayer.layer & 1)
                    && (!onMask || !(activePlayer.layer & 2))
                ) {
                    layer |= 2;
                    zOrd += 100;
                }
                if (p.alwaysRenderOntop && activePlayer.layer == 0) {
                    zOrd = 1000;
                    layer |= 2;
                }
                renderer.addPIXIObj(p.container, layer, zOrd);
                // (a ball from the Snowcat is big enough as it is)
                const highest = p.type === "snowcat_ball" ? 1.9 : 4.75;
                const scale = p.imgScale
                    * math.remap(p.posZ, 0, GameConfig.projectile.maxHeight, 1, highest);

                let pos = p.pos;
                if (camera.m_interpEnabled) {
                    p.posInterpTicker += dt;
                    const posT = math.clamp(
                        p.posInterpTicker / camera.m_interpInterval,
                        0,
                        1,
                    );
                    pos = v2.lerp(posT, p.visualPosOld, p.pos);
                }

                const screenPos = camera.m_pointToScreen(pos);
                let screenScale = camera.m_pixels(scale);
                if (p.type === "snowcat_ball" && p.shadow) {
                    // up it is small and far out, and the ball falls onto it
                    const high = math.clamp(p.posZ / GameConfig.projectile.maxHeight, 0, 1);
                    const ground = camera.m_pointToScreen(v2.add(pos, v2.create(0.4 + 3.4 * high, -0.3 - 2.6 * high)));
                    const wide = (camera.m_scaleToScreen(1) * math.lerp(high, 3.6, 4.6)) / 64;
                    p.shadow.position.set(ground.x, ground.y);
                    p.shadow.scale.set(wide, wide * 0.86);
                    p.shadow.alpha = math.lerp(high, 0.85, 0.42);
                    p.shadow.visible = true;
                    renderer.addPIXIObj(p.shadow, layer, 14);
                    p.shed += v2.distance(pos, p.shedAt ?? pos) * (perfMode.enabled ? 0.25 : 1);
                    p.shedAt = pos;
                    while (p.shed > 0.9) {
                        p.shed -= 0.9;
                        // (as high up as the ball, so the bits leave from where it is drawn)
                        particleBarn.addParticle(
                            Math.random() < 0.55 ? "catBlast" : "snowLump",
                            p.layer,
                            v2.add(pos, v2.randomUnit(util.random(0.2, 0.9))),
                            v2.add(v2.mul(p.dir, util.random(2, 7)), v2.randomUnit(util.random(0.5, 2))),
                            Math.random() < 0.5 ? 0.5 : 1.3,
                        );
                    }
                }
                if (p.meteor) {
                    // a meteor flickers as it burns, and drags its fire behind it
                    screenScale *= 1.6 + 0.12 * Math.sin(performance.now() / 30 + p.__id);
                    if (p.film) {
                        const { seconds, near, far } = METEOR;
                        const at = (performance.now() / 1000 + p.__id * 0.137) / seconds;
                        p.sprite.texture = p.film[Math.floor((at % 1) * p.film.length)];
                        p.sprite.rotation = -Math.atan2(p.dir.y, p.dir.x);
                        const high = math.clamp(p.posZ / GameConfig.projectile.maxHeight, 0, 1);
                        screenScale = (camera.m_scaleToScreen(math.lerp(high, near, far)) * BLASTS.meteor.units)
                            / BLASTS.meteor.w;
                    }
                    if (p.meteorEmitter) {
                        p.meteorEmitter.pos = v2.copy(pos);
                        p.meteorEmitter.layer = layer;
                        // the fireball lights the ground as it falls (at night, daylight.ts)
                        const flicker = 0.52 + 0.08 * Math.sin(performance.now() / 37 + p.__id);
                        lights.glows.set(100 + p.__id, {
                            pos: v2.copy(pos),
                            rad: 13,
                            color: 0xff8026,
                            intensity: flicker,
                        });
                        if (p.film && p.posZ < 2.4) {
                            // (no more smoke close to the ground: it would lie on the blast like black balls)
                            p.meteorEmitter.stop();
                            p.meteorEmitter = null;
                        }
                    }
                }
                p.container.position.set(screenPos.x, screenPos.y);
                p.container.scale.set(screenScale, screenScale);
            }
        }
    }
}
