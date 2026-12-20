import * as PIXI from "pixi.js-legacy";
import { GasMode } from "../../shared/gameConfig.ts";
import type { Announcer } from "./announcer.ts";
import type { AudioManager } from "./audioManager.ts";
import type { Camera } from "./camera.ts";
import type { SoundHandle } from "./lib/createJS.ts";
import type { Map } from "./map.ts";
import type { Player } from "./objects/player.ts";

//
// The aurora finale on the snow maps. When the safe zone gets down to its last
// few circles, dusk falls over the map and curtains of green and violet light
// ripple across it, with a slow glassy chord under the fight. It stays up to the
// end of the match, fireworks included. Every player sees it at the same time:
// it follows the zone, which the server sends to everyone.
//

/** the finale starts with the circle that is this share of the map or smaller (the 0.075 circle) */
const FINALE_SHARE = 0.08;

const RIBBONS = [
    { y: 0.2, amp: 0.09, f1: 0.9, f2: 2.3, s1: 0.32, s2: 0.21, alpha: 0.55, phase: 0 },
    { y: 0.46, amp: 0.12, f1: 0.7, f2: 1.7, s1: -0.25, s2: 0.17, alpha: 0.42, phase: 2.1 },
    { y: 0.74, amp: 0.1, f1: 1.1, f2: 2.9, s1: 0.2, s2: -0.27, alpha: 0.34, phase: 4.2 },
];
const POINTS = 24;

let curtainTexture: PIXI.Texture | null = null;
/** a curtain of light: a bright green hem, rays rising off it that turn violet as they fade */
function getCurtainTexture() {
    if (!curtainTexture) {
        const w = 1024;
        const h = 256;
        const hem = 0.9;
        // the rays: seeded noise, smoothed, so the curtain is the same every match
        let seed = 3;
        const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        const raw = Array.from({ length: w + 8 }, rand);
        const kernel = [1, 2, 4, 6, 7, 6, 4, 2, 1];
        const rays = new Float32Array(w);
        const ends = new Float32Array(w);
        for (let x = 0; x < w; x++) {
            let n = 0;
            for (let k = 0; k < kernel.length; k++) n += raw[x + k] * kernel[k];
            n /= 33;
            const u = x / w;
            rays[x] = Math.min(1, Math.max(0, (n - 0.38) * 3.2)) * (0.55 + 0.45 * Math.sin(u * 9 + 1.2) ** 2);
            ends[x] = Math.min(1, Math.min(u, 1 - u) * 6);
        }
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const g = canvas.getContext("2d")!;
        const img = g.createImageData(w, h);
        for (let y = 0; y < h; y++) {
            const v = y / h;
            const body = v < hem ? Math.exp(-(hem - v) * 3) : Math.max(0, 1 - (v - hem) / 0.06);
            const line = Math.exp(-(((v - hem) / 0.018) ** 2)) * 0.55;
            const green = Math.min(1, Math.max(0, (v - 0.6) / 0.28));
            const r = 0.72 * (1 - green) + 0.25 * green;
            const gr = 0.32 * (1 - green) + 1.0 * green;
            const bl = 1.0 * (1 - green) + 0.6 * green;
            for (let x = 0; x < w; x++) {
                const a = Math.min(1, body * rays[x] * ends[x] + line * ends[x] * (0.6 + 0.4 * rays[x]));
                const i = (y * w + x) * 4;
                img.data[i] = r * 255;
                img.data[i + 1] = gr * 255;
                img.data[i + 2] = bl * 255;
                img.data[i + 3] = a * 255;
            }
        }
        g.putImageData(img, 0, 0);
        curtainTexture = PIXI.Texture.from(canvas);
    }
    return curtainTexture;
}

let duskTexture: PIXI.Texture | null = null;
function getDuskTexture() {
    if (!duskTexture) {
        const canvas = document.createElement("canvas");
        canvas.width = 4;
        canvas.height = 256;
        const g = canvas.getContext("2d")!;
        const grad = g.createLinearGradient(0, 0, 0, 256);
        grad.addColorStop(0, "rgba(8,14,46,0.5)");
        grad.addColorStop(0.55, "rgba(14,20,56,0.32)");
        grad.addColorStop(1, "rgba(20,26,64,0.26)");
        g.fillStyle = grad;
        g.fillRect(0, 0, 4, 256);
        duskTexture = PIXI.Texture.from(canvas);
    }
    return duskTexture;
}

export class Aurora {
    container = new PIXI.Container();
    private dusk = new PIXI.Sprite(getDuskTexture());
    private ribbons: { rope: PIXI.SimpleRope; points: PIXI.Point[] }[] = [];
    private intensity = 0;
    private on = false;
    private announced = false;
    private time = 0;
    private pad: SoundHandle | null = null;

    constructor(
        private audioManager: AudioManager,
        private announcer: Announcer,
        private lite: boolean,
    ) {
        this.container.interactiveChildren = false;
        this.container.visible = false;
        this.container.addChild(this.dusk);
        if (!lite) {
            for (let r = 0; r < RIBBONS.length; r++) {
                const points: PIXI.Point[] = [];
                for (let i = 0; i < POINTS; i++) points.push(new PIXI.Point(0, 0));
                const rope = new PIXI.SimpleRope(getCurtainTexture(), points);
                rope.blendMode = PIXI.BLEND_MODES.ADD;
                this.container.addChild(rope);
                this.ribbons.push({ rope, points });
            }
        }
    }

    update(
        dt: number,
        gas: { mode: number; circleNew: { rad: number } },
        map: Map,
        camera: Camera,
        player: Player | null,
        /** false once the match is over for us: the aurora stays, the chord fades */
        live = true,
    ) {
        if (!this.on && live && map.mapLoaded && gas.mode !== GasMode.Inactive) {
            const snowy = !!map.getMapDef().biome.particles.camera?.includes("snow");
            const share = gas.circleNew.rad / ((map.width + map.height) / 2);
            if (snowy && share > 0 && share <= FINALE_SHARE) this.on = true;
        }
        if (!this.on) return;

        this.time += dt;
        this.intensity = Math.min(1, this.intensity + dt / 6);
        // called once the light is up, clear of the zone's own message at the start of the wait
        if (!this.announced && this.intensity > 0.7 && live) {
            this.announced = true;
            this.announcer.show({
                text: "AURORA",
                from: "#b9ffe6",
                to: "#b06bff",
                sub: "THE FINAL CIRCLES",
                duration: 3,
                priority: 1,
            });
        }
        // no sky underground
        const outside = !player || player.layer === 0;
        const k = this.intensity * (outside ? 1 : 0);
        this.container.visible = k > 0.01;

        const w = camera.m_screenWidth;
        const h = camera.m_screenHeight;
        if (this.container.visible) {
            this.dusk.width = w;
            this.dusk.height = h;
            this.dusk.alpha = k;
            for (let r = 0; r < this.ribbons.length; r++) {
                const def = RIBBONS[r];
                const { rope, points } = this.ribbons[r];
                const t = this.time;
                for (let i = 0; i < POINTS; i++) {
                    const u = i / (POINTS - 1);
                    const x = -0.15 * w + u * 1.3 * w;
                    const wave = 0.6 * Math.sin(u * Math.PI * 2 * def.f1 + t * def.s1 + def.phase)
                        + 0.4 * Math.sin(u * Math.PI * 2 * def.f2 - t * def.s2);
                    points[i].set(x, (def.y + def.amp * wave) * h);
                }
                // the curtains brighten and fade on their own slow breaths
                rope.alpha = def.alpha * k * (0.7 + 0.3 * Math.sin(t * 0.45 + def.phase * 1.7));
            }
        }

        // the chord under the fight
        const volume = this.intensity * (outside ? 0.55 : 0.2) * (live ? 1 : 0.4);
        if (!this.pad) {
            this.pad = this.audioManager.playSound("aurora_01", { channel: "ambient", loop: true, volumeScale: 0.01 });
        }
        if (this.pad) this.audioManager.setVolume(this.pad, volume, "sound");
    }

    reset() {
        if (this.pad) this.audioManager.stopSound(this.pad);
        this.pad = null;
        this.on = false;
        this.announced = false;
        this.intensity = 0;
        this.time = 0;
        this.container.visible = false;
    }
}
