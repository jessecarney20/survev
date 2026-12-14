import * as PIXI from "pixi.js-legacy";
import type { Vec2 } from "../../shared/utils/v2.ts";
import type { AudioManager } from "./audioManager.ts";
import type { Camera } from "./camera.ts";

//
// Hit markers: a quick confirmation that your shot landed. Four short strokes
// pop around the crosshair (on touch screens, where the bullet hit): white for a
// hit, amber when you knock someone down, red with a ring when you get the kill,
// each with its own short sound.
//

type Kind = "hit" | "down" | "kill";

const STYLE: Record<Kind, { color: number; size: number; life: number; sound: string; volume: number }> = {
    hit: { color: 0xffffff, size: 1, life: 0.26, sound: "hitmarker_01", volume: 0.55 },
    down: { color: 0xffb02e, size: 1.25, life: 0.5, sound: "knockdown_01", volume: 0.8 },
    kill: { color: 0xff3b4a, size: 1.45, life: 0.7, sound: "kill_confirm_01", volume: 0.9 },
};

export class HitMarkers {
    container = new PIXI.Container();
    private gfx = new PIXI.Graphics();
    private kind: Kind = "hit";
    private age = 1;
    private worldPos: Vec2 | null = null;
    private lastSound = 0;

    constructor(
        private audioManager: AudioManager,
        /** where the crosshair is on screen, or null on touch screens */
        private crosshair: () => Vec2 | null,
    ) {
        this.container.addChild(this.gfx);
        this.container.interactiveChildren = false;
        this.gfx.visible = false;
    }

    /** one of your bullets hit a player at this world position */
    hit(worldPos: Vec2) {
        // a kill or knock-down marker keeps showing over the hits that caused it
        if (this.kind !== "hit" && this.age < STYLE[this.kind].life * 0.6) return;
        this.show("hit", worldPos);
    }

    /** you knocked someone down (squads) */
    down() {
        this.show("down", this.worldPos);
    }

    /** you got the kill */
    kill() {
        this.show("kill", this.worldPos);
    }

    private show(kind: Kind, worldPos: Vec2 | null) {
        this.kind = kind;
        this.age = 0;
        this.worldPos = worldPos;
        // a shotgun's pellets land together: one tick, not eight
        const now = performance.now();
        if (kind !== "hit" || now - this.lastSound > 60) {
            this.lastSound = now;
            this.audioManager.playSound(STYLE[kind].sound, { channel: "ui", volumeScale: STYLE[kind].volume });
        }
    }

    update(dt: number, camera: Camera) {
        const style = STYLE[this.kind];
        this.age += dt;
        const t = this.age / style.life;
        if (t >= 1) {
            this.gfx.visible = false;
            return;
        }
        const at = this.crosshair() ?? (this.worldPos ? camera.m_pointToScreen(this.worldPos) : null);
        if (!at) {
            this.gfx.visible = false;
            return;
        }
        this.gfx.visible = true;
        this.gfx.position.set(at.x, at.y);
        // pop in slightly large, settle, then fade over the last half
        const pop = this.age < 0.07 ? 1.35 - (this.age / 0.07) * 0.35 : 1;
        this.gfx.scale.set(pop * style.size);
        this.gfx.alpha = t < 0.5 ? 1 : 1 - (t - 0.5) / 0.5;
        this.draw(style.color, this.kind === "kill" ? t : -1);
    }

    private draw(color: number, ring: number) {
        const g = this.gfx;
        g.clear();
        const inner = 6;
        const outer = 13;
        for (const [width, c, a] of [[5, 0x000000, 0.45], [2.5, color, 1]] as const) {
            g.lineStyle({ width, color: c, alpha: a, cap: PIXI.LINE_CAP.ROUND });
            for (const [sx, sy] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
                g.moveTo(sx * inner * 0.7071, sy * inner * 0.7071);
                g.lineTo(sx * outer * 0.7071, sy * outer * 0.7071);
            }
        }
        if (ring >= 0) {
            // the kill: a red ring opening out from the crosshair
            const r = 10 + ring * 20;
            g.lineStyle({ width: 2.5, color, alpha: 1 - ring });
            g.drawCircle(0, 0, r);
        }
    }
}
