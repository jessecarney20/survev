import * as PIXI from "pixi.js-legacy";
import type { AudioManager } from "./audioManager.ts";
import type { Player } from "./objects/player.ts";

//
// The moment you die: over about a second the world drains of colour to a
// cold grey and darkens a little, with a low thud, and stays that way behind
// the results. It clears as soon as you watch someone still alive.
//

const FADE = 1.1;

export class DeathFx {
    private filter: PIXI.ColorMatrixFilter | null = null;
    private t = -1;
    private wasAlive = false;

    constructor(
        private stage: PIXI.Container,
        private audioManager: AudioManager,
        /** filters need WebGL (the canvas renderer cannot draw them) */
        private supported: boolean,
    ) {}

    /** player: the watched player; local: whether that is you (not spectating) */
    update(dt: number, player: Player | null, local: boolean) {
        const alive = !!player && !player.m_netData.m_dead;
        if (this.wasAlive && !alive && local) this.start();
        this.wasAlive = alive;
        if (alive && this.t >= 0) this.stop();
        if (this.t < 0 || !this.filter) return;
        this.t += dt;
        const x = Math.min(this.t / FADE, 1);
        const k = x * x * (3 - 2 * x);
        this.setMatrix(k);
    }

    private start() {
        this.audioManager.playSound("death_01", { channel: "ui", volumeScale: 0.9 });
        if (!this.supported) return;
        this.filter = new PIXI.ColorMatrixFilter();
        this.stage.filters = [...(this.stage.filters ?? []), this.filter];
        this.t = 0;
        this.setMatrix(0);
    }

    stop() {
        if (this.filter) {
            this.stage.filters = (this.stage.filters ?? []).filter((f) => f !== this.filter);
            if (!this.stage.filters.length) this.stage.filters = null;
            this.filter = null;
        }
        this.t = -1;
    }

    /** k = 0: full colour; k = 1: cold grey, a little darker */
    private setMatrix(k: number) {
        const f = this.filter!;
        // luminance weights, tinted a touch blue, dimmed to 78%
        const dim = 1 - 0.22 * k;
        const tint = [0.92, 0.96, 1.08];
        const lum = [0.3, 0.59, 0.11];
        const m: number[] = [];
        for (let r = 0; r < 3; r++) {
            for (let c = 0; c < 3; c++) {
                const id = r === c ? 1 : 0;
                m.push((id * (1 - k) + lum[c] * tint[r] * k) * dim);
            }
            m.push(0, 0);
        }
        m.push(0, 0, 0, 1, 0);
        f.matrix = m as PIXI.ColorMatrix;
    }
}
