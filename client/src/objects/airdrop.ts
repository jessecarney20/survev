import * as PIXI from "pixi.js-legacy";
import { GameConfig } from "../../../shared/gameConfig.ts";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import type { Ctx } from "../game.ts";
import type { SoundHandle } from "../lib/createJS.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { AbstractObject, Pool } from "./objectPool.ts";
import type { ParticleBarn } from "./particles.ts";
import type { Player } from "./player.ts";
import { SupplyChute } from "./supplyDrop.ts";

class AirDrop implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Airdrop;
    active!: boolean;

    sprite = new PIXI.Sprite();

    playedLandFx!: boolean;
    landed!: boolean;
    fallInstance!: SoundHandle | null;
    chuteDeployed!: boolean;
    soundUpdateThrottle!: number;
    pos!: Vec2;
    isNew!: boolean;
    fallTicker!: number;
    rad!: number;
    /** the time since it landed; endless if one did not see it land */
    landedTicker!: number;
    /** on the snow maps: a present under a striped parachute */
    supply: SupplyChute | null = null;
    isSupply!: boolean;

    constructor() {
        this.sprite.anchor.set(0.5, 0.5);
        this.sprite.visible = false;
    }

    m_init() {
        this.playedLandFx = false;
        this.landed = false;
        this.fallInstance = null;
        this.chuteDeployed = false;
        this.soundUpdateThrottle = 0;
        this.pos = v2.create(0, 0);
        this.isNew = false;
        this.fallTicker = 0;
        this.landedTicker = 0;
        this.isSupply = false;
    }

    m_free() {
        this.fallInstance?.stop();
        this.fallInstance = null;
        this.sprite.visible = false;
        this.supply?.hide();
    }

    m_updateData(
        data: ObjectData<ObjectType.Airdrop>,
        fullUpdate: boolean,
        isNew: boolean,
        ctx: Ctx,
    ) {
        if (isNew) {
            this.isNew = true;
            this.fallTicker = data.fallT * GameConfig.airdrop.fallTime;
            // (whoever comes by later sees only the crate and the cloth on the ground)
            this.landedTicker = data.landed ? Infinity : 0;
            const airdrop = ctx.map.getMapDef().biome.airdrop;
            this.sprite.texture = PIXI.Texture.from(airdrop.airdropImg);
            this.isSupply = !!airdrop.sleigh;
            if (this.isSupply) {
                this.supply ??= new SupplyChute();
                this.supply.init(data.legendary);
            }
        }
        if (fullUpdate) {
            this.pos = v2.copy(data.pos);
        }
        this.landed = data.landed;
    }
}
export class AirdropBarn {
    airdropPool = new Pool(AirDrop);

    /** whether a drop comes down right here, right now: its parachute has yet to fall over */
    comesDownAt(pos: Vec2) {
        return this.airdropPool.m_getPool().some((a) =>
            a.active && a.isSupply && !a.isNew && a.landedTicker < 0.3 && v2.distance(a.pos, pos) < 1
        );
    }

    m_free() {
        const airdrops = this.airdropPool.m_getPool();
        for (let i = 0; i < airdrops.length; i++) {
            airdrops[i].m_free();
        }
    }

    m_update(
        dt: number,
        activePlayer: Player,
        camera: Camera,
        map: Map,
        particleBarn: ParticleBarn,
        renderer: Renderer,
        audioManager: AudioManager,
    ) {
        const airdrops = this.airdropPool.m_getPool();
        for (let i = 0; i < airdrops.length; i++) {
            const airdrop = airdrops[i];
            if (!airdrop.active) {
                continue;
            }

            airdrop.fallTicker += dt;
            const fallT = math.clamp(
                airdrop.fallTicker / GameConfig.airdrop.fallTime,
                0.0,
                1.0,
            );

            let layer = 0;
            if (
                (util.sameLayer(layer, activePlayer.layer) || activePlayer.layer & 0x2)
                && (!(activePlayer.layer & 0x2)
                    || !map.insideStructureMask(collider.createCircle(airdrop.pos, 1.0)))
            ) {
                layer |= 0x2;
            }

            if (airdrop.landed && !airdrop.playedLandFx) {
                airdrop.playedLandFx = true;

                if (!airdrop.isNew) {
                    const surface = map.getGroundSurface(airdrop.pos, layer);
                    if (airdrop.isSupply) {
                        this.throwUpSnow(airdrop.pos, particleBarn, surface.type === "water");
                        camera.m_addShake(airdrop.pos, 0.6);
                    } else {
                        // Make some crate particles?
                        for (let j = 0; j < 10; j++) {
                            const vel = v2.randomUnit();
                            particleBarn.addParticle("airdropSmoke", layer, airdrop.pos, vel);
                        }
                    }

                    // Water landing effects
                    if (surface.type == "water") {
                        for (let j = 0; j < 12; j++) {
                            const ripplePos = v2.add(
                                airdrop.pos,
                                v2.randomUnit(util.random(4.5, 6.0)),
                            );
                            const part = particleBarn.addRippleParticle(
                                ripplePos,
                                layer,
                                surface.data.rippleColor,
                            );
                            part.setDelay(j * 0.075);
                        }
                    }

                    // Play the crate hitting ground sound
                    const crashSound = surface.type == "water" ? "airdrop_crash_02" : "airdrop_crash_01";
                    audioManager.playSound(crashSound, {
                        channel: "sfx",
                        soundPos: airdrop.pos,
                        layer,
                        filter: "muffled",
                    });
                    audioManager.stopSound(airdrop.fallInstance!);
                    airdrop.fallInstance = null;
                }
            }

            // Play airdrop chute and falling sounds once
            if (!airdrop.chuteDeployed && fallT <= 0.1) {
                audioManager.playSound("airdrop_chute_01", {
                    channel: "sfx",
                    soundPos: airdrop.pos,
                    layer,
                    rangeMult: 1.75,
                });
                airdrop.chuteDeployed = true;
            }

            if (!airdrop.landed && !airdrop.fallInstance) {
                airdrop.fallInstance = audioManager.playSound("airdrop_fall_01", {
                    channel: "sfx",
                    soundPos: airdrop.pos,
                    layer,
                    rangeMult: 1.75,
                    ignoreMinAllowable: true,
                    offset: airdrop.fallTicker,
                });
            }

            if (airdrop.fallInstance && airdrop.soundUpdateThrottle < 0.0) {
                airdrop.soundUpdateThrottle = 0.1;
                audioManager.updateSound(airdrop.fallInstance, "sfx", airdrop.pos, {
                    layer,
                    rangeMult: 1.75,
                    ignoreMinAllowable: true,
                });
            } else {
                airdrop.soundUpdateThrottle -= dt;
            }

            if (airdrop.isSupply) {
                if (airdrop.landed) airdrop.landedTicker += dt;
                airdrop.supply!.draw(
                    camera,
                    renderer,
                    layer,
                    airdrop.__id,
                    airdrop.pos,
                    airdrop.fallTicker,
                    fallT,
                    airdrop.landed ? airdrop.landedTicker : -1,
                );
                airdrop.isNew = false;
                continue;
            }

            airdrop.rad = math.lerp((1.0 - fallT) ** 1.1, 5.0, 12.0);
            renderer.addPIXIObj(airdrop.sprite, layer, 1500, airdrop.__id);

            const screenPos = camera.m_pointToScreen(airdrop.pos);
            const screenScale = camera.m_pixels((2.0 * airdrop.rad) / camera.m_ppu);
            airdrop.sprite.position.set(screenPos.x, screenPos.y);
            airdrop.sprite.scale.set(screenScale, screenScale);
            airdrop.sprite.tint = 0xffff00;
            airdrop.sprite.alpha = 1.0;
            airdrop.sprite.visible = !airdrop.landed;

            airdrop.isNew = false;
        }
    }

    /** the powder rolls out from under it on all sides, with clods of snow flying ahead */
    private throwUpSnow(pos: Vec2, particleBarn: ParticleBarn, onWater: boolean) {
        const throwOut = (type: string, count: number, from: number, slow: number, fast: number, scale = 1) => {
            for (let i = 0; i < count; i++) {
                const dir = v2.rotate(v2.create(1, 0), ((i + util.random(-0.4, 0.4)) / count) * Math.PI * 2);
                const vel = v2.mul(dir, util.random(slow, fast));
                particleBarn.addParticle(type, 0, v2.add(pos, v2.mul(dir, from)), vel, scale);
            }
        };
        const few = perfMode.enabled ? 0.4 : 1;
        throwOut("supplyPowder", Math.round(30 * few), 1.7, 5, 15);
        if (!onWater) throwOut("sledClod", Math.round(22 * few), 2.2, 8, 17, 1.35);
    }
}
