import * as PIXI from "pixi.js-legacy";
import type { Vec2 } from "../../shared/utils/v2.ts";
import type { AudioManager } from "./audioManager.ts";
import type { Camera } from "./camera.ts";
import type { Player } from "./objects/player.ts";

//
// Damage feedback for the player you are watching:
// - a red arc around them that points to where a bullet came from, so you can
//   turn and find the shooter;
// - a short red flash at the edges of the screen when hit;
// - when health runs low, the edges of the screen glow red and pulse like a
//   heartbeat, faster as health drops; below a quarter health the beat is
//   heard too, quietly.
//

const ARC_LIFE = 1.1;
const ARC_SPREAD = 0.42; // half-width of an arc, radians
const LOW_HEALTH = 35;
const HEARD_BELOW = 25;

let vignetteTexture: PIXI.Texture | null = null;
function getVignetteTexture() {
    if (!vignetteTexture) {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const g = canvas.getContext("2d")!;
        // clear in the middle, deep red at the edges (strong enough to read on bright snow)
        const grad = g.createRadialGradient(size / 2, size / 2, size * 0.2, size / 2, size / 2, size * 0.6);
        grad.addColorStop(0, "rgba(200,0,20,0)");
        grad.addColorStop(0.55, "rgba(200,0,20,0.45)");
        grad.addColorStop(1, "rgba(150,0,14,1)");
        g.fillStyle = grad;
        g.fillRect(0, 0, size, size);
        vignetteTexture = PIXI.Texture.from(canvas);
    }
    return vignetteTexture;
}

export class DamageFeedback {
    container = new PIXI.Container();
    private vignette = new PIXI.Sprite(getVignetteTexture());
    private arcs = new PIXI.Graphics();
    private hits: Array<{ angle: number; age: number }> = [];
    private flash = 0;
    private beat = 0;

    constructor(private audioManager: AudioManager) {
        this.container.interactiveChildren = false;
        this.vignette.visible = false;
        this.container.addChild(this.vignette, this.arcs);
    }

    /** a bullet hit the watched player, travelling along dir */
    hurt(dir: Vec2) {
        // the shot came from the opposite way; screen y points down
        const angle = Math.atan2(dir.y, -dir.x);
        const near = this.hits.find((h) =>
            Math.abs(Math.atan2(Math.sin(h.angle - angle), Math.cos(h.angle - angle))) < 0.3
        );
        if (near) {
            near.angle = angle;
            near.age = 0;
        } else {
            this.hits.push({ angle, age: 0 });
            if (this.hits.length > 5) this.hits.shift();
        }
        this.flash = 1;
    }

    /** forget everything, e.g. when a new match starts */
    reset() {
        this.hits.length = 0;
        this.flash = 0;
    }

    update(dt: number, camera: Camera, player: Player | null) {
        const alive = !!player && !player.m_netData.m_dead;
        if (!alive) {
            this.reset();
            this.vignette.visible = false;
            this.arcs.clear();
            return;
        }

        // the vignette: a hit flash, and a heartbeat when health is low
        const health = player.m_localData.m_health;
        const low = player.m_netData.m_downed ? 1 : Math.max(0, (LOW_HEALTH - health) / LOW_HEALTH);
        this.flash = Math.max(0, this.flash - dt / 0.35);
        let alpha = this.flash * 0.5;
        if (low > 0) {
            // 70 to 110 beats a minute; each beat is a strong and a soft pulse
            const bpm = 70 + 40 * low;
            const next = this.beat + (dt * bpm) / 60;
            if (next >= 1 && health < HEARD_BELOW && !player.m_netData.m_downed) {
                this.audioManager.playSound("heartbeat_01", { channel: "ui", volumeScale: 0.35 + 0.35 * low });
            }
            this.beat = next % 1;
            const pulse = Math.exp(-((this.beat - 0.05) ** 2) / 0.003)
                + 0.6 * Math.exp(-((this.beat - 0.25) ** 2) / 0.003);
            alpha = Math.max(alpha, low * (0.5 + 0.35 * pulse));
        } else {
            this.beat = 0;
        }
        this.vignette.visible = alpha > 0.01;
        if (this.vignette.visible) {
            this.vignette.alpha = Math.min(alpha, 0.9);
            this.vignette.width = camera.m_screenWidth;
            this.vignette.height = camera.m_screenHeight;
        }

        // the arcs around the player
        const g = this.arcs;
        g.clear();
        if (!this.hits.length) return;
        const at = camera.m_pointToScreen(player.m_pos);
        const radius = Math.max(70, 3.2 * camera.m_z());
        for (const h of this.hits) h.age += dt;
        this.hits = this.hits.filter((h) => h.age < ARC_LIFE);
        for (const h of this.hits) {
            const t = h.age / ARC_LIFE;
            const a = t < 0.6 ? 1 : 1 - (t - 0.6) / 0.4;
            // pops out a little, then settles
            const r = radius + (h.age < 0.08 ? (1 - h.age / 0.08) * 8 : 0);
            const a0 = h.angle - ARC_SPREAD;
            const a1 = h.angle + ARC_SPREAD;
            g.lineStyle({ width: 9, color: 0x000000, alpha: 0.35 * a, cap: PIXI.LINE_CAP.ROUND });
            g.moveTo(at.x + Math.cos(a0) * r, at.y + Math.sin(a0) * r);
            g.arc(at.x, at.y, r, a0, a1);
            g.lineStyle({ width: 5, color: 0xff2a2a, alpha: 0.95 * a, cap: PIXI.LINE_CAP.ROUND });
            g.moveTo(at.x + Math.cos(a0) * r, at.y + Math.sin(a0) * r);
            g.arc(at.x, at.y, r, a0, a1);
            // a brighter tip in the middle, pointing at the shooter
            const tip = r + 9;
            g.lineStyle(0);
            g.beginFill(0xff4a3a, 0.95 * a);
            g.moveTo(at.x + Math.cos(h.angle) * tip, at.y + Math.sin(h.angle) * tip);
            g.lineTo(at.x + Math.cos(h.angle - 0.09) * (r + 1), at.y + Math.sin(h.angle - 0.09) * (r + 1));
            g.lineTo(at.x + Math.cos(h.angle + 0.09) * (r + 1), at.y + Math.sin(h.angle + 0.09) * (r + 1));
            g.closePath();
            g.endFill();
        }
    }
}
