import * as PIXI from "pixi.js-legacy";

import { VEHICLE_RAD } from "../../../shared/defs/gameObjects/vehicleDefs.ts";
import { GameObjectDefs, MapObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig } from "../../../shared/gameConfig.ts";
import type { Bullet } from "../../../shared/net/updateMsg.ts";
import { coldet } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import type { IceDragon } from "../iceDragon.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import type { FlareBarn } from "./flare.ts";
import type { ParticleBarn } from "./particles.ts";
import type { Player, PlayerBarn } from "./player.ts";
import type { VehicleBarn } from "./vehicle.ts";

export function createBullet(
    bullet: Bullet,
    bulletBarn: BulletBarn,
    flareBarn: FlareBarn,
    playerBarn: PlayerBarn,
    renderer: Renderer,
) {
    if (GameObjectDefs.typeToDef(bullet.bulletType, "bullet").addFlare) {
        flareBarn.addFlare(bullet, playerBarn);
    } else {
        bulletBarn.addBullet(bullet, playerBarn, renderer);
    }
}

export function playHitFx(
    particleName: string,
    soundName: string,
    pos: Vec2,
    dir: Vec2,
    layer: number,
    particleBarn: ParticleBarn,
    audioManager: AudioManager,
) {
    const numParticles = Math.floor(util.random(1, 2));
    let vel = v2.mul(dir, 9.5);
    for (let i = 0; i < numParticles; i++) {
        vel = v2.rotate(vel, ((Math.random() - 0.5) * Math.PI) / 3);
        particleBarn.addParticle(particleName, layer, pos, vel);
    }
    audioManager.playGroup(soundName, {
        channel: "hits",
        soundPos: pos,
        layer,
        filter: "muffled",
    });
}
// ---------------------------------------------------------------------------
// Muzzle flashes: a short glow in the bullet's tracer colour where it leaves
// the barrel. One radial texture made at runtime; pooled sprites.
// ---------------------------------------------------------------------------
let flashTexture: PIXI.Texture | null = null;
function getFlashTexture() {
    if (!flashTexture) {
        const size = 128;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const g = canvas.getContext("2d")!;
        const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.3, "rgba(255,255,255,0.75)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, size, size);
        flashTexture = PIXI.Texture.from(canvas);
    }
    return flashTexture;
}
const FLASH_LIFE = 0.08;

export class BulletBarn {
    flashes: Array<{ sprite: PIXI.Sprite; pos: Vec2; life: number; size: number }> = [];
    /** called when one of the active player's bullets hits another player (hit markers) */
    onLocalHit: ((pos: Vec2) => void) | null = null;
    /** called for each new bullet as it leaves the barrel (recoil kick) */
    onShot: ((playerId: number, dir: Vec2, damage: number) => void) | null = null;
    /** called when someone else's bullet hits the watched player (damage direction) */
    onLocalHurt: ((dir: Vec2) => void) | null = null;

    addFlash(pos: Vec2, layer: number, tint: number, renderer: Renderer, size: number) {
        if (perfMode.enabled) return;
        // shotgun pellets leave together: one flash is enough
        for (const f of this.flashes) {
            if (f.life > FLASH_LIFE * 0.6 && v2.distance(f.pos, pos) < 0.6) return;
        }
        let flash = this.flashes.find((f) => f.life <= 0);
        if (!flash) {
            const sprite = new PIXI.Sprite(getFlashTexture());
            sprite.anchor.set(0.5, 0.5);
            // normal blending, so the flash also shows on bright snow
            sprite.blendMode = PIXI.BLEND_MODES.NORMAL;
            flash = { sprite, pos: v2.create(0, 0), life: 0, size };
            this.flashes.push(flash);
        }
        flash.pos = v2.copy(pos);
        flash.life = FLASH_LIFE;
        flash.size = size;
        flash.sprite.tint = tint;
        flash.sprite.visible = true;
        renderer.addPIXIObj(flash.sprite, layer, 21);
    }

    bullets: Array<{
        alive: boolean;
        container: PIXI.Container;
        bulletTrail: PIXI.Sprite;
        isNew: boolean;
        collided: boolean;
        scale: number;
        playerId: number;
        pos: Vec2;
        dir: Vec2;
        layer: number;
        speed: number;
        distance: number;
        damageSelf: boolean;
        reflectCount: number;
        reflectObjId: number;
        whizHeard: boolean;
        startPos: Vec2;
        tracerLength: number;
        suppressed: boolean;
        tracerAlphaRate?: number;
        tracerAlphaMin?: number;
        combatStims: boolean;
        particleTicker: number;
    }> = [];

    tracerColors = {} as typeof GameConfig["tracerColors"];

    onMapLoad(map: Map) {
        this.tracerColors = util.mergeDeep<typeof GameConfig["tracerColors"]>(
            {},
            GameConfig.tracerColors,
            map.getMapDef().biome.tracerColors,
        );
    }

    addBullet(bullet: Bullet, playerBarn: PlayerBarn, renderer: Renderer) {
        let b: (typeof this.bullets)[number] | null = null;

        for (let i = 0; i < this.bullets.length; i++) {
            if (!this.bullets[i].alive && !this.bullets[i].collided) {
                b = this.bullets[i];
                break;
            }
        }

        if (!b) {
            b = {} as (typeof this.bullets)[number];
            b.alive = false;
            b.container = new PIXI.Container();
            b.container.pivot.set(14.5, 0);
            b.container.visible = false;
            b.bulletTrail = PIXI.Sprite.from("player-bullet-trail-02.img");
            b.bulletTrail.anchor.set(0.5, 0.5);
            b.container.addChild(b.bulletTrail);
            this.bullets.push(b);
        }

        const bulletDef = GameObjectDefs.typeToDef(bullet.bulletType, "bullet");

        const variance = 1 + bullet.varianceT * bulletDef.variance;
        const distAdj = math.remap(bullet.distAdjIdx, 0, 16, -1, 1);
        let distance = bulletDef.distance
            / Math.pow(GameConfig.bullet.reflectDistDecay, bullet.reflectCount);
        if (bullet.clipDistance) {
            distance = bullet.distance;
        }
        b.alive = true;
        b.isNew = true;
        b.collided = false;
        b.scale = 1;
        b.playerId = bullet.playerId;
        b.startPos = v2.copy(bullet.pos);
        b.pos = v2.copy(bullet.pos);
        b.dir = v2.copy(bullet.dir);
        b.layer = bullet.layer;
        b.speed = bulletDef.speed * bullet.speedMult * variance;
        b.distance = distance * bullet.distanceMult * variance + distAdj;
        b.damageSelf = bulletDef.shrapnel || bullet.reflectCount > 0;
        b.reflectCount = bullet.reflectCount;
        b.reflectObjId = bullet.reflectObjId;
        b.whizHeard = false;
        b.combatStims = bullet.combatStims;
        b.particleTicker = util.random(0.05, 0.15);
        if (bullet.reflectCount === 0 && !bulletDef.shrapnel) {
            this.onShot?.(bullet.playerId, b.dir, bulletDef.damage);
        }

        const angleRadians = Math.atan2(b.dir.x, b.dir.y);
        b.container.rotation = angleRadians - Math.PI / 2;

        b.layer = bullet.layer;
        const player = playerBarn.getPlayerById(b.playerId);
        if (player && player.layer & 2) {
            b.layer |= 2;
        }

        // Set default scale.x to standard working length of 0.8
        let tracerWidth = bulletDef.tracerWidth;
        if (bullet.trailSmall) {
            tracerWidth *= 0.5;
        }
        if (bullet.trailThick) {
            tracerWidth *= 2;
        }
        b.bulletTrail.scale.set(0.8, tracerWidth);
        b.tracerLength = bulletDef.tracerLength;
        b.suppressed = !!bulletDef.suppressed;

        // Use saturated color if the player is on a bright surface
        const tracerColors = this.tracerColors[bulletDef.tracerColor];
        let tracerTint = tracerColors.regular;
        if (bullet.apRounds && tracerColors.apSaturated) {
            tracerTint = tracerColors.apSaturated;
        } else if (bullet.trailSaturated) {
            tracerTint = tracerColors.chambered || tracerColors.saturated;
        } else if (player?.surface?.data.isBright) {
            tracerTint = tracerColors.saturated;
        }
        b.bulletTrail.tint = tracerTint;
        b.tracerAlphaRate = tracerColors.alphaRate;
        b.tracerAlphaMin = tracerColors.alphaMin;
        b.bulletTrail.alpha = 1;
        if (b.reflectCount > 0) {
            b.bulletTrail.alpha *= 0.5;
        }
        b.container.visible = true;
        renderer.addPIXIObj(b.container, b.layer, 20);
        if (bullet.reflectCount === 0) {
            const flashTint = tracerColors.saturated ?? tracerTint;
            this.addFlash(bullet.pos, b.layer, flashTint, renderer, bulletDef.tracerWidth > 0.15 ? 3.8 : 3.0);
        }
    }

    m_update(
        dt: number,
        playerBarn: PlayerBarn,
        vehicleBarn: VehicleBarn,
        map: Map,
        camera: Camera,
        activePlayer: Player,
        renderer: Renderer,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        dragon: IceDragon | null = null,
    ) {
        for (const f of this.flashes) {
            if (f.life <= 0) continue;
            f.life -= dt;
            if (f.life <= 0) f.sprite.visible = false;
        }
        const players = playerBarn.playerPool.m_getPool();
        for (let i = 0; i < this.bullets.length; i++) {
            const b = this.bullets[i];
            if (b.collided) {
                b.scale = math.max(b.scale - dt * 6, 0);
                if (b.scale <= 0) {
                    b.collided = false;
                    b.container.visible = false;
                }
            }
            if (b.alive) {
                const distLeft = b.distance - v2.length(v2.sub(b.startPos, b.pos));
                const distTravel = math.min(distLeft, dt * b.speed);
                const posOld = v2.copy(b.pos);
                b.pos = v2.add(b.pos, v2.mul(b.dir, distTravel));

                b.particleTicker += dt;
                if (b.combatStims && b.particleTicker >= 0.15) {
                    const particle = particleBarn.addParticle(
                        "boost_basic",
                        b.layer,
                        b.pos,
                        b.dir,
                    );
                    particle.setColor(PIXI.Color.shared.setValue(b.bulletTrail.tint).toNumber());
                    b.particleTicker = util.random(0, 0.1); // Done to make the particles for shotguns less periodic and more continuous
                }

                if (
                    !activePlayer.m_netData.m_dead
                    && util.sameAudioLayer(activePlayer.layer, b.layer)
                    && v2.length(v2.sub(camera.m_pos, b.pos)) < 7.5
                    && !b.whizHeard
                    && b.playerId != activePlayer.__id
                ) {
                    audioManager.playGroup("bullet_whiz", {
                        soundPos: b.pos,
                        fallOff: 4,
                    });
                    b.whizHeard = true;
                }

                // Trail alpha
                if (b.tracerAlphaRate && b.suppressed) {
                    const rate = b.tracerAlphaRate;
                    b.bulletTrail.alpha = math.max(
                        b.tracerAlphaMin!,
                        b.bulletTrail.alpha * rate,
                    );
                }

                // Gather colliding obstacles and players
                const colObjs: Array<{
                    type: string;
                    obstacleType?: string;
                    collidable: boolean;
                    point: Vec2;
                    normal: Vec2;
                    dist?: number;
                    player?: Player;
                    layer?: number;
                }> = [];

                // Obstacles
                const obstacles = map.m_obstaclePool.m_getPool();
                for (let j = 0; j < obstacles.length; j++) {
                    const obstacle = obstacles[j];
                    if (
                        !!obstacle.active
                        && !obstacle.dead
                        && !!util.sameLayer(obstacle.layer, b.layer)
                        && obstacle.height >= GameConfig.bullet.height
                        && (b.reflectCount <= 0 || obstacle.__id != b.reflectObjId)
                    ) {
                        const res = collider.intersectSegment(
                            obstacle.collider,
                            posOld,
                            b.pos,
                        );
                        if (res) {
                            colObjs.push({
                                type: "obstacle",
                                obstacleType: obstacle.type,
                                collidable: obstacle.collidable,
                                point: res.point,
                                normal: res.normal,
                            });
                        }
                    }
                }
                // Snowmobiles; your own does not stop your bullets
                const vehicles = vehicleBarn.vehiclePool.m_getPool();
                for (let j = 0; j < vehicles.length; j++) {
                    const vehicle = vehicles[j];
                    if (
                        !vehicle.active || vehicle.dead || !util.sameLayer(vehicle.layer, b.layer)
                        || (vehicle.driverId !== 0 && vehicle.driverId === b.playerId)
                    ) continue;
                    for (const at of vehicle.circles()) {
                        const res = coldet.intersectSegmentCircle(posOld, b.pos, at, VEHICLE_RAD);
                        if (!res) continue;
                        colObjs.push({
                            type: "vehicle",
                            collidable: true,
                            point: res.point,
                            normal: res.normal,
                            layer: vehicle.layer,
                        });
                    }
                }
                // the Ice Dragon, for those who are not underground
                const scales = b.layer & 1 ? null : dragon?.intersect(posOld, b.pos);
                if (scales) {
                    colObjs.push({ type: "dragon", collidable: true, point: scales.point, normal: scales.normal });
                }
                for (let j = 0; j < players.length; j++) {
                    const player = players[j];
                    if (
                        player.active
                        && !player.m_netData.m_dead
                        && (util.sameLayer(player.m_netData.m_layer, b.layer)
                            || player.m_netData.m_layer & 2)
                        && (player.__id != b.playerId || b.damageSelf)
                    ) {
                        let panCollision = null;
                        if (player.m_hasActivePan()) {
                            const panSeg = player.m_getPanSegment()!;
                            const oldSegment = math.transformSegment(
                                panSeg.p0,
                                panSeg.p1,
                                player.m_posOld,
                                player.m_dirOld,
                            );
                            const newSegment = math.transformSegment(
                                panSeg.p0,
                                panSeg.p1,
                                player.m_pos,
                                player.m_dir,
                            );
                            const newIntersection = coldet.intersectSegmentSegment(
                                posOld,
                                b.pos,
                                oldSegment.p0,
                                oldSegment.p1,
                            );
                            const oldIntersection = coldet.intersectSegmentSegment(
                                posOld,
                                b.pos,
                                newSegment.p0,
                                newSegment.p1,
                            );
                            const finalIntersection = oldIntersection || newIntersection;
                            if (finalIntersection) {
                                const normal = v2.normalize(
                                    v2.perp(v2.sub(newSegment.p1, newSegment.p0)),
                                );
                                panCollision = {
                                    point: finalIntersection.point,
                                    normal: normal,
                                };
                            }
                        }
                        const collision = coldet.intersectSegmentCircle(
                            posOld,
                            b.pos,
                            player.m_pos,
                            player.m_rad,
                        );
                        if (
                            collision
                            && (!panCollision
                                || v2.length(v2.sub(collision.point, b.startPos))
                                    < v2.length(v2.sub(panCollision.point, b.startPos)))
                        ) {
                            colObjs.push({
                                type: "player",
                                player,
                                point: collision.point,
                                normal: collision.normal,
                                layer: player.layer,
                                collidable: true,
                            });
                            if (player.m_hasPerk("steelskin")) {
                                colObjs.push({
                                    type: "pan",
                                    point: v2.add(
                                        collision.point,
                                        v2.mul(collision.normal, 0.1),
                                    ),
                                    normal: collision.normal,
                                    layer: player.layer,
                                    collidable: false,
                                });
                            }
                        } else if (panCollision) {
                            colObjs.push({
                                type: "pan",
                                point: panCollision.point,
                                normal: panCollision.normal,
                                layer: player.layer,
                                collidable: true,
                            });
                        }
                        if (collision || panCollision) {
                            break;
                        }
                    }
                }

                for (let j = 0; j < colObjs.length; j++) {
                    const col = colObjs[j];
                    col.dist = v2.length(v2.sub(col.point, posOld));
                }

                colObjs.sort((a, b) => {
                    return a.dist! - b.dist!;
                });

                let shooterDead = false;
                const shooter = playerBarn.getPlayerById(b.playerId);
                if (shooter && (shooter.m_netData.m_dead || shooter.m_netData.m_downed)) {
                    shooterDead = true;
                }
                let hit = false;
                for (let j = 0; j < colObjs.length; j++) {
                    const col = colObjs[j];
                    if (col.type == "obstacle") {
                        const mapDef = MapObjectDefs.typeToDef(col.obstacleType!, "obstacle");
                        playHitFx(
                            mapDef.hitParticle,
                            mapDef.sound.bullet!,
                            col.point,
                            col.normal,
                            b.layer,
                            particleBarn,
                            audioManager,
                        );

                        // Continue travelling if non-collidable
                        hit = col.collidable;
                    } else if (col.type == "player") {
                        // Don't create a hit particle if the shooting
                        // player is dead; this helps avoid confusion around
                        // bullets being inactivated when a player dies.
                        if (!shooterDead) {
                            const collidedPlayer = col.player!;
                            if (map.turkeyMode && shooter?.m_hasPerk("turkey_shoot")) {
                                const vel = v2.randomUnit(util.random(3, 6));
                                particleBarn.addParticle(
                                    "turkeyFeathersHit",
                                    collidedPlayer.layer,
                                    collidedPlayer.m_pos,
                                    vel,
                                );
                            }
                            const diff = v2.sub(col.point, collidedPlayer?.m_pos);
                            diff.y *= -1;
                            particleBarn.addParticle(
                                "bloodSplat",
                                collidedPlayer.layer,
                                v2.mul(diff, camera.m_ppu),
                                v2.create(0, 0),
                                1,
                                1,
                                collidedPlayer.container,
                            );
                            audioManager.playGroup("player_bullet_hit", {
                                soundPos: collidedPlayer.m_pos,
                                fallOff: 1,
                                layer: collidedPlayer.layer,
                                filter: "muffled",
                            });
                            if (b.playerId == activePlayer.__id && collidedPlayer != activePlayer) {
                                this.onLocalHit?.(col.point);
                            } else if (collidedPlayer == activePlayer && b.playerId != activePlayer.__id) {
                                this.onLocalHurt?.(b.dir);
                            }
                        }
                        hit = col.collidable;
                    } else if (col.type == "dragon") {
                        dragon?.chip(col.point, col.normal, particleBarn);
                        if (b.playerId == activePlayer.__id) this.onLocalHit?.(col.point);
                        hit = true;
                    } else if (col.type == "vehicle") {
                        playHitFx(
                            "barrelChip",
                            "barrel_bullet",
                            col.point,
                            col.normal,
                            col.layer!,
                            particleBarn,
                            audioManager,
                        );
                        hit = col.collidable;
                    } else if (col.type == "pan") {
                        playHitFx(
                            "barrelChip",
                            GameObjectDefs.typeToDef("pan", "melee").sound.bullet!,
                            col.point,
                            col.normal,
                            col.layer!,
                            particleBarn,
                            audioManager,
                        );
                        hit = col.collidable;
                    }
                    if (hit) {
                        b.pos = col.point;
                        break;
                    }
                }
                if (!(b.layer & 2)) {
                    const structures = map.m_structurePool.m_getPool();
                    let targetLayer = b.layer;
                    for (let j = 0; j < structures.length; j++) {
                        const struct = structures[j];
                        if (struct.active) {
                            let onStair = false;
                            let onMask = false;
                            for (let k = 0; k < struct.stairs.length; k++) {
                                const stair = struct.stairs[k];
                                if (
                                    !stair?.lootOnly
                                    && collider.intersectSegment(
                                        stair?.collision,
                                        b.pos,
                                        posOld,
                                    )
                                ) {
                                    onStair = true;
                                    break;
                                }
                            }
                            for (let k = 0; k < struct.mask.length; k++) {
                                if (
                                    collider.intersectSegment(struct.mask[k], b.pos, posOld)
                                ) {
                                    onMask = true;
                                    break;
                                }
                            }
                            if (onStair && !onMask) {
                                targetLayer |= 2;
                            }
                        }
                    }
                    if (targetLayer != b.layer) {
                        b.layer = targetLayer;
                        renderer.addPIXIObj(b.container, b.layer, 20);
                    }
                }
                if (
                    !hit && math.eqAbs(distLeft, distTravel) && map.getMapDef().biome.snowFx && !perfMode.enabled
                ) {
                    // bullet dropped into the snow
                    for (let k = 0; k < 4; k++) {
                        particleBarn.addParticle(
                            "snowPuff",
                            b.layer,
                            b.pos,
                            v2.randomUnit(util.random(1, 4)),
                        );
                    }
                }
                if (hit || math.eqAbs(distLeft, distTravel)) {
                    b.collided = true;
                    b.alive = false;
                }
                b.isNew = false;
            }
        }
    }

    createBulletHit(
        playerBarn: PlayerBarn,
        targetId: number,
        audioManager: AudioManager,
    ) {
        const player = playerBarn.getPlayerById(targetId);
        if (player) {
            audioManager.playGroup("player_bullet_hit", {
                soundPos: player.m_pos,
                fallOff: 1,
                layer: player.layer,
                filter: "muffled",
            });
        }
    }

    m_render(camera: Camera) {
        for (const f of this.flashes) {
            if (f.life <= 0) continue;
            const screen = camera.m_pointToScreen(f.pos);
            const t = f.life / FLASH_LIFE;
            const scale = camera.m_scaleToScreen(f.size * (0.7 + 0.3 * t)) / 128;
            f.sprite.position.set(screen.x, screen.y);
            f.sprite.scale.set(scale, scale);
            f.sprite.alpha = 0.95 * t;
        }
        for (let i = 0; i < this.bullets.length; i++) {
            const b = this.bullets[i];
            if (b.alive || b.collided) {
                const dist = v2.length(v2.sub(b.pos, b.startPos));
                const screenPos = camera.m_pointToScreen(b.pos);
                b.container.position.set(screenPos.x, screenPos.y);
                const screenScale = camera.m_pixels(1);
                const trailLength = math.min(b.tracerLength * 15, dist / 2);
                b.container.scale.set(screenScale * trailLength * b.scale, screenScale);
            }
        }
    }
}
