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

/** every melee weapon (client/art/prismfall3d/melee.py), by the name of its old picture */
// dprint-ignore
export const MeleeWeapons = [
    "fists", "knuckles-rusted", "knuckles-heroic", "karambit-rugged", "karambit-prismatic", "karambit-drowned",
    "karambit-borealis", "bayonet-rugged", "bayonet-woodland", "huntsman-rugged", "huntsman-burnished",
    "bowie-vintage", "bowie-frontier", "machete-taiga", "kukri-trad", "kukri-sniper", "bonesaw-rusted",
    "bonesaw-healer", "woodaxe", "woodaxe-bloody", "fireaxe", "stonehammer", "sledgehammer", "warhammer-tank",
    "ice_pick", "katana", "katana-rusted", "katana-orchid", "katana-demo", "naginata", "naginata-daemon",
    "cutlass", "cutlass-gold", "hook-silver", "pan-black", "spade-assault", "crowbar", "crowbar-scout",
    "crowbar-recon",
];

/** a melee weapon lying on the ground, in the weapon slot and in the menus */
export const meleePicture = (name: string) => `loot-melee-3d-${name}`;
/** in the hand (a pan is held by its side) */
export const heldMeleePicture = (name: string) => `melee-3d-${name}`;

/** every skin: a portrait of the character (client/art/prismfall3d/people_icons.mjs), or the costume */
// dprint-ignore
export const Skins = [
    "Afterglow", "Airdrop", "AmethystDrifter", "Aqua", "Assault", "Aurora", "AuroraKnight", "Barrel", "Base",
    "BeachCamo", "BlackIce", "BlueLeader", "BlueLeaderAged", "Bush", "BushRiver", "Camo", "CarbonFiber", "Casanova",
    "Chameleon", "Chrys", "Classless", "CobaltShell", "Coconut", "Coral", "Cowz", "Crab", "Crate", "DarkGloves",
    "DarkShirt", "Demo", "DesertCamo", "Dev", "Elf", "EmberFox", "Event", "Fahrenheit", "Fragtastic", "FrostGolem",
    "GD", "Ghillie", "Gingerbread", "Gold", "HalloweenTree", "Heaven", "HolidaySweater", "Imperial", "Islander",
    "Jester", "KeyLime", "Khaki", "Lamplighter", "LeafPile", "LongNight", "Lumber", "Maintainer", "Medic", "Meteor",
    "Mod", "MountainCousin", "Noir", "ObsidianGhost", "Oven", "Parma", "ParmaPrestige", "Parrotfish", "Pastel",
    "Pineapple", "PolarNap", "Potatoskin", "PrismWarden", "Prisoner", "Pumpkin", "Rain", "Red", "RedLeader",
    "RedLeaderAged", "Refrigerator", "RoyalFortune", "Scout", "Sniper", "Snow", "SnowOwl", "Soviet", "Spetsnaz",
    "SpringTree", "Stone", "Stump", "StumpAxe", "Table", "Tank", "Tarkhany", "Toilet", "TreeSpooky", "Turkey",
    "Vending", "Verde", "WaterElem", "Wave", "Wheat", "White", "WindUpGuard", "WoodBarrel", "Woodland", "Woodpile",
    "WoodsCloak",
];

/** on the ground and in the menus */
export const skinPicture = (outfit: string) => `loot-3d-${outfit}`;

/** everything small that you pick up (client/art/prismfall3d/gear.py) */
// dprint-ignore
export const SmallItems = [
    "9mm", "762mm", "556mm", "12gauge", "50AE", "308sub", "flare", "45acp", "frost_breath", "potato_ammo",
    "bandage", "healthkit", "soda", "painkiller",
    "1xscope", "2xscope", "4xscope", "8xscope", "15xscope",
    "backpack00", "backpack01", "backpack02", "backpack03", "backpack04",
    "chest01", "chest02", "chest03", "chest04", "helmet01", "helmet02", "helmet03", "helmet04",
    "frag", "mirv", "smoke", "strobe", "cryo_grenade", "snowball", "potato", "coconut", "tomato",
];

/** on the ground, in the slots and in the menus */
export const itemPicture = (id: string) => `loot-3d-${id}`;

/** what is thrown, in the hand and in the air: the name of the old picture, and of the model */
export const ThrownThings: Record<string, string> = {
    "proj-frag-pin-01": "frag-pin",
    "proj-frag-nopin-01": "frag-nopin",
    "proj-frag-nopin-nolever-01": "frag-thrown",
    "proj-frag-pin-part": "ring",
    "proj-mirv-pin": "mirv-pin",
    "proj-mirv-nopin": "mirv-nopin",
    "proj-mirv-nopin-nolever": "mirv-thrown",
    "proj-mirv-mini-01": "mirv-mini",
    "proj-martyrdom-01": "martyrdom",
    "proj-smoke-pin": "smoke-pin",
    "proj-smoke-nopin": "smoke-nopin",
    "proj-smoke-nopin-nolever": "smoke-thrown",
    "proj-strobe-unarmed": "strobe-unarmed",
    "proj-strobe-arming": "strobe-arming",
    "proj-strobe-armed": "strobe-armed",
    "proj-cryo-pin-01": "cryo-pin",
    "proj-cryo-nopin-01": "cryo-nopin",
    "proj-cryo-nopin-nolever-01": "cryo-thrown",
    "proj-snowball-01": "snowball",
    "proj-snowball-02": "snowball-heavy",
    "proj-potato-01": "potato",
    "proj-potato-02": "potato-heavy",
    "proj-potato-03": "potato-small",
    "proj-wedge-01": "wedge",
    "proj-coconut-01": "coconut",
    "proj-tomato-01": "tomato",
    "proj-bomb-iron-01": "bomb",
};
export const thrownPicture = (name: string) => `proj-3d-${name}`;

/** the files, for the atlas */
export const ItemPictures = [
    ...Skins.map((name) => `loot/${skinPicture(`outfit${name}`)}.png`),
    ...new Set(ArsenalGuns.map((id) => `guns/${heldPicture(id)}.png`)),
    ...ArsenalGuns.map((id) => `loot/${gunPicture(id)}.png`),
    ...MeleeWeapons.map((name) => `loot/${meleePicture(name)}.png`),
    ...MeleeWeapons.filter((name) => name !== "fists").map((name) => `guns/${heldMeleePicture(name)}.png`),
    `guns/${heldMeleePicture("pan-black-side")}.png`,
    ...SmallItems.map((id) => `loot/${itemPicture(id)}.png`),
    ...Object.values(ThrownThings).map((name) => `proj/${thrownPicture(name)}.png`),
];
