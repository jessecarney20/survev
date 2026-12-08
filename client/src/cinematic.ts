import * as PIXI from "pixi.js-legacy";
import { perfMode } from "./perfMode.ts";

//
// A film-like finish over the world (not the HUD) on the 3D maps: a soft cold
// vignette, and the warm glow of the low winter sun in the top-left corner,
// where all the map art is lit from. Two sprites, so it costs almost nothing;
// performance mode turns it off.
//

let textures: { vignette: PIXI.Texture; sun: PIXI.Texture } | null = null;

function gradientTexture(draw: (g: CanvasRenderingContext2D, size: number) => void): PIXI.Texture {
    const size = 512;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    draw(canvas.getContext("2d")!, size);
    return PIXI.Texture.from(canvas);
}

function getTextures() {
    textures ??= {
        vignette: gradientTexture((g, s) => {
            const grad = g.createRadialGradient(s / 2, s / 2, s * 0.3, s / 2, s / 2, s * 0.72);
            grad.addColorStop(0, "rgba(8, 14, 34, 0)");
            grad.addColorStop(0.55, "rgba(8, 14, 34, 0.1)");
            grad.addColorStop(1, "rgba(4, 8, 22, 0.46)");
            g.fillStyle = grad;
            g.fillRect(0, 0, s, s);
        }),
        sun: gradientTexture((g, s) => {
            const grad = g.createRadialGradient(0, 0, 0, 0, 0, s);
            grad.addColorStop(0, "rgba(255, 226, 168, 0.2)");
            grad.addColorStop(0.45, "rgba(255, 214, 160, 0.07)");
            grad.addColorStop(1, "rgba(255, 214, 160, 0)");
            g.fillStyle = grad;
            g.fillRect(0, 0, s, s);
        }),
    };
    return textures;
}

export class CinematicOverlay {
    container = new PIXI.Container();
    vignette: PIXI.Sprite;
    sun: PIXI.Sprite;

    constructor() {
        const t = getTextures();
        this.sun = new PIXI.Sprite(t.sun);
        this.sun.blendMode = PIXI.BLEND_MODES.ADD;
        this.vignette = new PIXI.Sprite(t.vignette);
        this.container.addChild(this.sun, this.vignette);
        this.container.interactiveChildren = false;
        this.container.visible = false;
    }

    setEnabled(on: boolean) {
        this.container.visible = on && !perfMode.enabled;
    }

    resize(width: number, height: number) {
        this.vignette.width = width;
        this.vignette.height = height;
        this.sun.width = width * 0.85;
        this.sun.height = height * 0.95;
    }
}
