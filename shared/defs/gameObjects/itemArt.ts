import {
    type AmmoDef,
    type BackpackDef,
    type BoostDef,
    type ChestDef,
    GearDefs,
    type HealDef,
    type HelmetDef,
    type ScopeDef,
} from "./gearDefs.ts";
import { type GunDef, GunDefs } from "./gunDefs.ts";
import {
    ArsenalGuns,
    gunPicture,
    heldMeleePicture,
    heldPicture,
    itemPicture,
    meleePicture,
    SmallItems,
    thrownPicture,
    ThrownThings,
} from "./itemPictures.ts";
import { type MeleeDef, MeleeDefs } from "./meleeDefs.ts";
import { type ThrowableDef, ThrowableDefs } from "./throwableDefs.ts";

//
// The pictures of everything that was modelled in Blender, put into the item
// definitions in one place (gameObjectDefs.ts calls useItemArt once).
//
// Guns (client/art/prismfall3d/arsenal.py):
//   img/loot/loot-weapon-3d-<id>.png   from the side: on the ground and in the weapon slots
//   img/guns/gun-3d-<id>-top.png       from above, in the hands: 64 px a unit, the hand at the
//                                      bottom, the muzzle where the bullets start
// Melee weapons (melee.py):
//   img/loot/loot-melee-3d-<name>.png  on the ground, in the weapon slot and in the menus
//   img/guns/melee-3d-<name>.png       in the hand, in the frame of the picture it replaced
// Ammo, heals, scopes, armor, backpacks, grenades (gear.py):
//   img/loot/loot-3d-<id>.png          on the ground, in the slots and in the menus
//   img/proj/proj-3d-<name>.png        a grenade in the hand and in the air, in the frame of the
//                                      picture it replaced. (What somebody wears stays flat, like them.)
//

/** the long side of every icon, in pixels */
export const ICON_SIZE = 240;
/** and those of skins (outfitDefs.ts), and of everything small */
export const SMALL_ICON_SIZE = 160;
/** the scale of what lies on the ground (loot.ts multiplies it with 1.25; 16 pixels are a unit) */
const GUN_SCALE = 0.3;
/** …and what its picture is scaled with, to be `units` long there */
const innerScale = (units: number) => (units * 16) / (ICON_SIZE * GUN_SCALE * 1.25);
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
        innerScale: innerScale(lengthOnGround(def)),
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

/** how large melee weapons are on the ground, in units (they lie across their disc, which is 3.4 wide) */
const MELEE_SIZE: [names: RegExp, units: number][] = [
    [/^(fists|knuckles|hook)/, 1.85],
    [/^(karambit|bayonet|huntsman|bowie)/, 2.15],
    [/^(katana|naginata|cutlass|warhammer)/, 2.7],
    [/^/, 2.45],
];

function useMeleePictures(def: MeleeDef) {
    const nameOf = (sprite: string) => sprite.replace(/^loot-(melee|weapon)-/, "").replace(/\.img$/, "");
    const name = nameOf(def.lootImg.sprite);
    def.lootImg = {
        ...def.lootImg,
        sprite: `${meleePicture(name)}.img`,
        tint: 0xffffff,
        scale: GUN_SCALE,
        innerScale: innerScale(MELEE_SIZE.find(([names]) => names.test(name))![1]),
    };
    for (const part of ["worldImg", "hipImg"] as const) {
        const img = def[part];
        if (img) def[part] = { ...img, sprite: `${heldMeleePicture(nameOf(img.sprite))}.img` };
    }
}

type SmallDef =
    | AmmoDef
    | HealDef
    | BoostDef
    | ScopeDef
    | HelmetDef
    | ChestDef
    | BackpackDef
    | ThrowableDef;

/** …of small things: as on the old pictures */
const SMALL_SCALE = 0.2;
/** how long they are on the ground, in units. Ammo stands on its own, the rest on a disc that is 2.1 wide. */
const SMALL_SIZE: Partial<Record<SmallDef["type"], number>> = { ammo: 1.7, chest: 1.75, backpack: 1.8, helmet: 1.7 };

/** what never lies about by itself shows what it is a kind of */
const KINDS: Record<string, string> = {
    "loot-helmet-03.img": "helmet03",
    "loot-throwable-frag.img": "frag",
    "loot-throwable-snowball.img": "snowball",
    "loot-throwable-potato.img": "potato",
};

function useSmallPicture(id: string, def: SmallDef) {
    const item = SmallItems.includes(id) ? id : KINDS[def.lootImg.sprite];
    // (the helmets of the leaders have a picture of their own)
    if (!item) return;
    const units = SMALL_SIZE[def.type] ?? 1.65;
    const img = {
        ...def.lootImg,
        sprite: `${itemPicture(item)}.img`,
        tint: 0xffffff,
        scale: SMALL_SCALE,
        innerScale: (units * 16) / (SMALL_ICON_SIZE * SMALL_SCALE * 1.25),
    };
    if (def.type === "ammo") img.color = def.lootImg.tint;
    def.lootImg = img as typeof def.lootImg;
}

function useThrownPictures(def: ThrowableDef) {
    const use = (img: { sprite: string } | undefined) => {
        const name = img && ThrownThings[img.sprite.replace(/\.img$/, "")];
        if (name) img.sprite = `${thrownPicture(name)}.img`;
    };
    use(def.worldImg);
    for (const hands of Object.values(def.handImg ?? {})) {
        use(hands.left);
        use(hands.right);
    }
}

export function useItemArt() {
    for (const [id, def] of Object.entries(GunDefs)) useLootPicture(id, def);
    // (the holiday guns bring their own, prismfallGunDefs.ts)
    for (const id of ArsenalGuns) useHeldPicture(id, GunDefs[id]);
    // the stock one was drawn from its far end, this one from the hand
    GunDefs.potato_lmg.worldImg.gunOffset = undefined;

    for (const def of Object.values(MeleeDefs)) useMeleePictures(def);

    for (const [id, def] of [...Object.entries(GearDefs), ...Object.entries(ThrowableDefs)]) {
        useSmallPicture(id, def as SmallDef);
    }
    for (const def of Object.values(ThrowableDefs)) useThrownPictures(def);
}
