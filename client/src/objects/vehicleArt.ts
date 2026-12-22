import * as PIXI from "pixi.js-legacy";
import type { Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { SoundHandle } from "../lib/createJS.ts";

//
// What the snowmobiles (vehicle.ts) and the Snowcat (snowcat.ts) are drawn and heard with.
// The light on this island never moves, so whatever turns is sixteen pictures, each lit
// from the top-left; the two nearest to its heading are turned the rest of the way and
// blended.
//

export const FRAMES = 16;
export const STEP = (Math.PI * 2) / FRAMES;
/** the pictures have 32 pixels to the unit, the world 16 */
export const ART_SCALE = 0.5;
export const PPU = 16;

export function sprite(texture = PIXI.Texture.EMPTY) {
    const s = new PIXI.Sprite(texture);
    s.anchor.set(0.5, 0.5);
    s.scale.set(ART_SCALE, ART_SCALE);
    return s;
}

let lampTexture: PIXI.Texture | null = null;
/** the glow round a lamp */
export function getLampGlow() {
    if (!lampTexture) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        const g = canvas.getContext("2d")!;
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.25, "rgba(255,255,255,0.5)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
        lampTexture = PIXI.Texture.from(canvas);
    }
    return lampTexture;
}

/** a glow added on top of the picture */
export function lamp(color: number, size: number) {
    const s = sprite(getLampGlow());
    s.blendMode = PIXI.BLEND_MODES.ADD;
    s.tint = color;
    s.scale.set(size, size);
    return s;
}

const frameCache: Record<string, PIXI.Texture[]> = {};
function framesOf(name: string) {
    return (frameCache[name] ??= Array.from(
        { length: FRAMES },
        (_, k) => PIXI.Texture.from(`${name}-${String(k).padStart(2, "0")}.img`),
    ));
}

/** `name`'s pictures for this heading: one under the other, the second faded in as the first turns away */
export function showHeading(under: PIXI.Sprite, over: PIXI.Sprite, name: string, heading: number) {
    const frames = framesOf(name);
    const f = (((heading / STEP) % FRAMES) + FRAMES) % FRAMES;
    const a = Math.floor(f) % FRAMES;
    const part = f - Math.floor(f);
    under.texture = frames[a];
    under.rotation = -part * STEP;
    over.texture = frames[(a + 1) % FRAMES];
    over.rotation = (1 - part) * STEP;
    over.alpha = part;
}

interface Loop {
    name: string;
    volume: number;
    rate: number;
}

/** the sounds a machine makes for as long as it runs */
export class MachineLoops {
    private playing: Record<string, SoundHandle | null> = {};
    private retry = 0;

    stop() {
        for (const name in this.playing) this.playing[name]?.stop();
        this.playing = {};
        this.retry = 0;
    }

    update(dt: number, audioManager: AudioManager, pos: Vec2, loops: Loop[], rangeMult: number, layer = 0) {
        this.retry -= dt;
        // (sound may be off, or not loaded yet)
        const start = this.retry <= 0;
        if (start) this.retry = 1;
        const options = { layer, rangeMult, fallOff: 1, ignoreMinAllowable: true };
        for (const { name, volume, rate } of loops) {
            let sound = this.playing[name];
            if (start && (!sound || !audioManager.isSoundPlaying(sound))) {
                sound = this.playing[name] = audioManager.playSound(name, {
                    ...options,
                    channel: "sfx",
                    soundPos: pos,
                    loop: true,
                    startSilent: true,
                });
            }
            if (!sound) continue;
            sound.rate = rate;
            // (0 would count as "not given")
            audioManager.updateSound(sound, "sfx", pos, { ...options, volumeScale: Math.max(0.001, volume) });
        }
    }
}
