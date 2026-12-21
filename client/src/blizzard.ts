import * as PIXI from "pixi.js-legacy";
import { GasMode } from "../../shared/gameConfig.ts";
import { v2 } from "../../shared/utils/v2.ts";
import type { Announcer } from "./announcer.ts";
import type { AudioManager } from "./audioManager.ts";
import type { Camera } from "./camera.ts";
import type { SoundHandle } from "./lib/createJS.ts";
import type { Map } from "./map.ts";
import type { Emitter, ParticleBarn } from "./objects/particles.ts";
import type { Player } from "./objects/player.ts";

//
// Blizzards on the snow maps. Twice a match, while the safe zone waits to close
// (the 65-second and the 40-second waits), a storm rolls in: snow driven sideways
// by the wind, the edges of the screen whiting out so you see less far, and the
// wind howling; in the thick of it, lightning flashes and thunder rolls in
// (thundersnow). It builds over a few seconds, rages, and dies down before the
// zone moves. Every player is in it at once: it follows the zone's own timing,
// which the server sends to everyone.
//

/** the waiting phases with a blizzard, by the size of the next safe zone (share of the map) */
const STORM_PHASES = [0.3125, 0.1375];
const WIND = v2.normalize(v2.create(1, -0.32));

let whiteoutTexture: PIXI.Texture | null = null;
function getWhiteoutTexture() {
    if (!whiteoutTexture) {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const g = canvas.getContext("2d")!;
        const grad = g.createRadialGradient(size / 2, size / 2, size * 0.12, size / 2, size / 2, size * 0.66);
        grad.addColorStop(0, "rgba(236,242,250,0.1)");
        grad.addColorStop(0.45, "rgba(236,242,250,0.55)");
        grad.addColorStop(1, "rgba(244,248,252,1)");
        g.fillStyle = grad;
        g.fillRect(0, 0, size, size);
        whiteoutTexture = PIXI.Texture.from(canvas);
    }
    return whiteoutTexture;
}

/** how strong the storm is through a waiting phase (t from 0 to 1) */
function envelope(t: number) {
    if (t < 0.02 || t > 0.95) return 0;
    if (t < 0.14) return (t - 0.02) / 0.12;
    if (t > 0.82) return (0.95 - t) / 0.13;
    return 1;
}

export class Blizzard {
    container = new PIXI.Container();
    private whiteout = new PIXI.Sprite(getWhiteoutTexture());
    /** thundersnow: the lightning's flash, and when the next one comes */
    private flash = new PIXI.Sprite(PIXI.Texture.WHITE);
    private flashT = 0;
    private nextBolt = 6;
    private thunderIn = -1;
    private emitter: Emitter | null = null;
    private wind: SoundHandle | null = null;
    private intensity = 0;
    private announcedPhase = -1;

    constructor(
        private particleBarn: ParticleBarn,
        private audioManager: AudioManager,
        private announcer: Announcer,
        private lite: boolean,
    ) {
        this.container.interactiveChildren = false;
        this.whiteout.visible = false;
        this.container.addChild(this.whiteout);
        this.flash.tint = 0xe6eeff;
        this.flash.visible = false;
        this.container.addChild(this.flash);
    }

    /** which storm phase the zone is in, or -1 */
    private phase(mode: number, nextRad: number, map: Map) {
        if (mode !== GasMode.Waiting) return -1;
        const share = nextRad / ((map.width + map.height) / 2);
        return STORM_PHASES.findIndex((p) => Math.abs(share - p) < 0.012);
    }

    update(
        dt: number,
        gas: { mode: number; circleT: number; circleNew: { rad: number } },
        map: Map,
        camera: Camera,
        player: Player | null,
        /** false once the match is over for us: the storm dies down and stays quiet */
        live = true,
    ) {
        const snowy = map.mapLoaded && !!map.getMapDef().biome.particles.camera?.includes("snow");
        const phase = snowy && live ? this.phase(gas.mode, gas.circleNew.rad, map) : -1;
        // a little time to reach the target, so joining mid-storm doesn't pop
        const target = phase >= 0 ? envelope(gas.circleT) : 0;
        const step = dt * 0.6;
        this.intensity += Math.max(-step, Math.min(step, target - this.intensity));
        if (phase >= 0 && phase !== this.announcedPhase && gas.circleT < 0.3) {
            this.announcedPhase = phase;
            this.announcer.show({
                text: "BLIZZARD",
                from: "#ffffff",
                to: "#8fd3ff",
                sub: "THE STORM IS ROLLING IN",
                duration: 3,
                priority: 1,
            });
        }
        const k = this.intensity;
        // underground there is no weather
        const outside = !player || player.layer === 0;
        const shown = outside ? k : 0;

        // the white-out round the edges
        this.whiteout.visible = shown > 0.01;
        if (this.whiteout.visible) {
            this.whiteout.alpha = shown * 0.78;
            this.whiteout.width = camera.m_screenWidth;
            this.whiteout.height = camera.m_screenHeight;
        }

        // driving snow
        if (shown > 0.01) {
            if (!this.emitter) {
                this.emitter = this.particleBarn.addEmitter("blizzard_snow", {
                    pos: v2.copy(camera.m_pos),
                    dir: WIND,
                    layer: 99999,
                });
            }
            const radius = Math.min(player ? player.m_getZoom() * 2.2 : 60, 110);
            this.emitter.radius = radius;
            // spawn upwind, so the flakes blow across the whole view
            this.emitter.pos = v2.sub(camera.m_pos, v2.mul(WIND, radius * 0.55));
            const area = (radius * radius) / (60 * 60);
            this.emitter.rateMult = (this.lite ? 2 : 1) / Math.max(0.05, shown * area);
            this.emitter.enabled = true;
        } else if (this.emitter) {
            this.emitter.stop();
            this.emitter = null;
        }

        // thundersnow: in the thick of the storm, lightning lights the snow now and
        // then, and the thunder rolls in a moment later
        if (k > 0.75 && outside) {
            this.nextBolt -= dt;
            if (this.nextBolt <= 0) {
                this.nextBolt = 7 + Math.random() * 9;
                this.flashT = 0.45;
                this.thunderIn = 0.4 + Math.random() * 1.4;
            }
        }
        if (this.thunderIn > 0) {
            this.thunderIn -= dt;
            if (this.thunderIn <= 0) {
                this.audioManager.playSound(Math.random() < 0.5 ? "thunder_01" : "thunder_02", {
                    channel: "ambient",
                    volumeScale: 0.85,
                });
            }
        }
        this.flashT = Math.max(0, this.flashT - dt);
        this.flash.visible = this.flashT > 0 && !this.lite;
        if (this.flash.visible) {
            // a double flicker: a bright stroke, a dip, a second fainter one, then gone
            const t = 0.45 - this.flashT;
            const a = t < 0.06 ? 0.55 : t < 0.12 ? 0.12 : t < 0.18 ? 0.35 : 0.35 * (1 - (t - 0.18) / 0.27);
            this.flash.alpha = Math.max(0, a);
            this.flash.width = camera.m_screenWidth;
            this.flash.height = camera.m_screenHeight;
        }

        // the wind, louder the stronger the storm
        if (k > 0.01) {
            if (!this.wind) {
                this.wind = this.audioManager.playSound("blizzard_wind_01", {
                    channel: "ambient",
                    loop: true,
                    volumeScale: 0.01,
                });
            }
            if (this.wind) this.audioManager.setVolume(this.wind, k * (outside ? 1 : 0.35), "sound");
        } else if (this.wind) {
            this.audioManager.stopSound(this.wind);
            this.wind = null;
        }
    }

    reset() {
        this.emitter?.stop();
        this.emitter = null;
        if (this.wind) this.audioManager.stopSound(this.wind);
        this.wind = null;
        this.intensity = 0;
        this.announcedPhase = -1;
        this.flashT = 0;
        this.flash.visible = false;
        this.nextBolt = 6;
        this.thunderIn = -1;
    }
}
