import * as PIXI from "pixi.js-legacy";
import type { MapDef } from "../../shared/defs/mapDefs.ts";
import { device } from "./device.ts";
import { SHEET as BITS } from "./objects/bitSheet.ts";
import { SHEET as BLASTS } from "./objects/blastSheet.ts";
import { SHEET as FROST } from "./objects/frostSheet.ts";
import { HUSKY_SHEET as HUSKY } from "./objects/huskySheet.ts";
import { perfMode } from "./perfMode.ts";
import { sheets, When } from "./sheets.ts";

//
// The big pictures of a match that are on no atlas: they come right after the map's own, so that the
// first explosion or the first dog does not stop the game while the browser unpacks its picture.
//

/** `low`: half the size, for phones and slow computers */
const PICTURES: Record<"bits" | "blasts" | "frost" | "husky" | "ferns", { url: string; low?: string }> = {
    bits: BITS,
    blasts: BLASTS,
    frost: FROST,
    husky: HUSKY,
    ferns: { url: "img/prismfall/frost-ferns.webp" },
};

/** (not there yet as long as it is not `valid`) */
export function bigPicture(name: keyof typeof PICTURES) {
    const { url, low } = PICTURES[name];
    const small = low && (perfMode.enabled || device.mobile);
    return sheets.open(small ? low : url, { when: When.Late, resolution: small ? 0.5 : 1 });
}

/** a picture that is laid side by side */
export function tile(url: string) {
    return sheets.open(url, { wrapMode: PIXI.WRAP_MODES.REPEAT });
}

/** the clouds under the sleigh */
export const SEA_TILE = "img/prismfall/cloud-tile.webp";

/** has everything brought that a match on this map shows */
export function openPictures(map: MapDef) {
    const { groundTexture, snowFx } = map.biome;
    // (these are there from the first moment, the others have the time of the flight to the island.
    // Which maps have a flight only the server knows: the pictures of the sleigh say it as well)
    if (map.assets.atlases.includes("prismfall")) tile(SEA_TILE);
    if (groundTexture && !perfMode.enabled) tile(groundTexture.url);
    bigPicture("blasts");
    bigPicture("frost");
    if (snowFx) {
        bigPicture("bits");
        bigPicture("husky");
        bigPicture("ferns");
    }
}
