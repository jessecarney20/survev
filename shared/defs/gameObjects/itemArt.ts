import { type GunDef, GunDefs } from "./gunDefs.ts";
import { ArsenalGuns, gunPicture, heldPicture } from "./itemPictures.ts";

//
// The pictures of everything that was modelled in Blender, put into the item
// definitions in one place (gameObjectDefs.ts calls useItemArt once).
//
// Guns (client/art/prismfall3d/arsenal.py):
//   img/loot/loot-weapon-3d-<id>.png   from the side: on the ground and in the weapon slots
//   img/guns/gun-3d-<id>-top.png       from above, in the hands: 64 px a unit, the hand at the
//                                      bottom, the muzzle where the bullets start
//

/** the long side of every icon, in pixels */
export const ICON_SIZE = 240;
/** the scale of what lies on the ground (loot.ts multiplies it with 1.25; 16 pixels are a unit) */
const GUN_SCALE = 0.3;
/** how the pictures of the held guns are drawn: 64 px a unit */
export const HELD_SCALE = 0.5;

/** how long a gun is on the ground, in units: pistols small, sniper rifles past the rim of their disc */
function lengthOnGround(def: GunDef) {
    return def.isDual ? 2.35 : Math.min(0.55 + def.barrelLength * 0.72, 3.8);
}

function useLootPicture(id: string, def: GunDef) {
    def.lootImg = {
        ...def.lootImg,
        sprite: `${gunPicture(id)}.img`,
        tint: 0xffffff,
        scale: GUN_SCALE,
        innerScale: (lengthOnGround(def) * 16) / (ICON_SIZE * GUN_SCALE * 1.25),
    };
}

function useHeldPicture(id: string, def: GunDef) {
    def.worldImg = {
        ...def.worldImg,
        sprite: `${heldPicture(id)}.img`,
        scale: { x: HELD_SCALE, y: HELD_SCALE },
        tint: 0xffffff,
        // (belts, boxes and pans are part of the model now)
        magImg: undefined,
        handsBelow: def.worldImg.handsBelow || def.worldImg.magImg?.top,
    };
}

export function useItemArt() {
    for (const [id, def] of Object.entries(GunDefs)) useLootPicture(id, def);
    // (the holiday guns bring their own, prismfallGunDefs.ts)
    for (const id of ArsenalGuns) useHeldPicture(id, GunDefs[id]);
    // the stock one was drawn from its far end, this one from the hand
    GunDefs.potato_lmg.worldImg.gunOffset = undefined;
}
