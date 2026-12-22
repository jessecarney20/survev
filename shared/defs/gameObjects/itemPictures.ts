//
// The names of the item pictures that were rendered in Blender. This file has no
// imports: the atlas builder (client/atlas-builder/defs/loadout.ts) reads it too,
// in worker threads that cannot load the item definitions.
//

/** every gun of the original game (client/art/prismfall3d/arsenal.py) */
// dprint-ignore
export const ArsenalGuns = [
    "mp5", "mac10", "ump9", "vector", "vector45", "scorpion", "vss", "m1a1", "famas", "hk416", "m4a1", "mk12",
    "l86", "qbb97", "scout_elite", "imbel", "ak47", "scar", "scarssr", "an94", "groza", "grozas", "ash12",
    "bar", "m249", "pkp", "dp28", "model94", "blr", "mkg45", "mosin", "sv98", "sv98_winter", "awc",
    "awc_winter", "m39", "svd", "svd_winter", "garand", "barrett", "m870", "m1100", "mp220", "saiga", "spas12",
    "spas16", "m1014", "usas", "m9", "m9_cursed", "m93r", "glock", "p30l", "ot38", "ots38", "colt45", "m1911",
    "deagle", "sw500", "flare_gun", "potato_cannon", "potato_smg", "potato_lmg", "bugle", "m9_dual",
    "m93r_dual", "glock_dual", "p30l_dual", "ot38_dual", "ots38_dual", "colt45_dual", "m1911_dual",
    "deagle_dual", "flare_gun_dual",
];

/** from above, in the hands; two of a kind share the picture of the single one */
export const heldPicture = (id: string) => `gun-3d-${id.replace(/_dual$/, "")}-top`;
/** from the side, on the ground and in the weapon slots */
export const gunPicture = (id: string) => `loot-weapon-3d-${id}`;

/** the files, for the atlas */
export const ItemPictures = [
    ...new Set(ArsenalGuns.map((id) => `guns/${heldPicture(id)}.png`)),
    ...ArsenalGuns.map((id) => `loot/${gunPicture(id)}.png`),
];
