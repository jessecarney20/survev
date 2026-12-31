import * as PIXI from "pixi.js-legacy";
import { cardOf, sheets } from "./sheets.ts";

/**
 * Small all-white copies of pictures, to paint an outline in any one colour:
 * roofs in the night's light map (daylight.ts), shadows on the snow (sunShadows.ts).
 */
export class Silhouettes {
    /** the size of the copies: they only ever go into soft, half-size layers */
    readonly scale = 0.25;
    private made = new Map<PIXI.Texture, PIXI.RenderTexture>();
    /** the graphics card they are on: once the browser has taken it away, they are gone */
    private card = -1;

    constructor(private renderer: PIXI.IRenderer) {}

    get(texture: PIXI.Texture): PIXI.Texture {
        const card = cardOf(this.renderer);
        if (card !== this.card) this.made.clear();
        this.card = card;
        const done = this.made.get(texture);
        if (done) return done;
        if (texture.width <= 1 || !texture.valid || !sheets.here(texture.baseTexture)) return PIXI.Texture.EMPTY;
        const white = PIXI.RenderTexture.create({
            width: Math.max(1, Math.ceil(texture.width * this.scale)),
            height: Math.max(1, Math.ceil(texture.height * this.scale)),
        });
        const sprite = new PIXI.Sprite(texture);
        sprite.scale.set(this.scale);
        const filter = new PIXI.ColorMatrixFilter();
        filter.matrix = [0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 1, 0];
        sprite.filters = [filter];
        this.renderer.render(sprite, { renderTexture: white, clear: true });
        sprite.destroy();
        this.made.set(texture, white);
        return white;
    }
}
