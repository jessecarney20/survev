import * as PIXI from "pixi.js-legacy";
import { device } from "../device.ts";
import { perfMode } from "../perfMode.ts";
import { BLOCK, FLOE, FLOE_TOP, PUFF, RIME, SHARD, SHEET } from "./frostSheet.ts";

//
// Everything that freezes: the clouds of the Frostmaw's breath, the ice around
// somebody who froze solid, its splinters, the floes on the water and the frost on
// whoever gets cold. All of it was modelled in 3D (client/art/prismfall3d/breath.py, frozen.py)
// and lies on one sheet that loads while a match starts.
//

const STILLS = { BLOCK, FLOE, FLOE_TOP, RIME };

let sheet: PIXI.BaseTexture | null = null;
let puffs: PIXI.Texture[][] | null = null;
const stills: Partial<Record<keyof typeof STILLS, PIXI.Texture[]>> = {};

/** false: still on its way */
export function loadFrost() {
    if (!sheet) {
        const small = perfMode.enabled || device.mobile;
        sheet = PIXI.BaseTexture.from(small ? SHEET.low : SHEET.url, { resolution: small ? 0.5 : 1 });
    }
    return sheet.valid;
}

function cut(spots: number[], size: number) {
    const pictures: PIXI.Texture[] = [];
    for (let i = 0; i < spots.length; i += 2) {
        pictures.push(new PIXI.Texture(sheet!, new PIXI.Rectangle(spots[i], spots[i + 1], size, size)));
    }
    return pictures;
}

/** the clouds, picture by picture, or null while the sheet is on its way */
export function getPuffs() {
    if (!loadFrost()) return null;
    return (puffs ??= PUFF.films.map((spots) => cut(spots, PUFF.size)));
}

/** every version of a thing made of ice, or null while the sheet is on its way */
export function getIce(kind: keyof typeof STILLS) {
    if (!loadFrost()) return null;
    return (stills[kind] ??= cut(STILLS[kind].spots, STILLS[kind].size));
}

/** the splinters under names of their own, for the particles (particles.ts) */
export const ICE_SHARDS = SHARD.spots.flatMap((_, i) => (i % 2 ? [] : [`part-ice-3d-0${i / 2 + 1}.img`]));

export function nameShards() {
    loadFrost();
    // (nothing is drawn of them until the sheet is there)
    cut(SHARD.spots, SHARD.size).forEach((texture, i) => PIXI.Texture.addToCache(texture, ICE_SHARDS[i]));
}
