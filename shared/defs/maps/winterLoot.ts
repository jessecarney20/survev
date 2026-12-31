//
// What there is to find on the winter maps (Holiday, Prismfall, North Pole). The stock tables
// are made for another map: hardly one rifle with a scope in a whole match, not even a drink
// for everybody, and none of our own guns. These have all of that, and now and then a blade
// that somebody left behind.
//

interface Item {
    name: string;
    count: number;
    weight: number;
}

const item = (name: string, weight: number, count = 1): Item => ({ name, count, weight });

/** a crate or a spot on the ground, guns aside */
const things = [
    item("tier_ammo", 0.04),
    item("tier_scopes", 0.14),
    item("tier_armor", 0.11),
    item("tier_medical", 0.25),
    item("tier_throwables", 0.05),
    item("tier_packs", 0.08),
];

export const WinterLoot: Record<string, Item[]> = {
    tier_world: [item("tier_guns", 0.3), item("tier_winter_melee", 0.015), ...things],
    tier_surviv: [item("tier_winter_melee", 0.015), ...things],
    tier_container: [
        item("tier_guns", 0.3),
        item("tier_winter_melee", 0.03),
        ...things,
        item("tier_outfits", 0.035),
    ],
    tier_medical: [
        item("bandage", 12, 5),
        item("healthkit", 4),
        item("soda", 24),
        item("painkiller", 10),
    ],
    tier_guns: [
        // what most of them are
        item("m9", 17),
        item("mp5", 10),
        item("m870", 9),
        item("ot38", 7),
        item("glock", 6.5),
        item("mac10", 6),
        item("m1100", 6),
        item("m93r", 4.5),
        item("hk416", 4),
        item("ump9", 3),
        item("ak47", 3),
        item("mp220", 2),
        item("spas12", 1.4),
        item("famas", 1),
        item("groza", 0.8),
        item("dp28", 0.6),
        // ours (prismfallGunDefs.ts)
        item("candycane_smg", 2.2),
        item("nutcracker", 1.6),
        item("prism_blaster", 1.4),
        item("frostbite_rifle", 1),
        item("icicle_dmr", 1),
        item("sleighbell", 0.12),
        // for whoever likes to keep their distance
        item("mosin", 1.1),
        item("scout_elite", 1.1),
        item("blr", 0.7),
        item("model94", 0.6),
        item("sv98_winter", 0.4),
        item("mk12", 0.3),
        item("m39", 0.3),
        item("vss", 0.3),
        // a lucky day
        item("saiga", 0.15),
        item("deagle", 0.15),
        item("bar", 0.1),
        item("scar", 0.05),
        item("vector", 0.03),
        item("qbb97", 0.02),
        item("m249", 0.01),
        item("pkp", 0.01),
        item("flare_gun", 0.145),
        item("flare_gun_dual", 0.0025),
    ],
    tier_winter_melee: [
        item("woodaxe", 3),
        item("crowbar", 3),
        item("iceaxe", 2.5),
        item("spade", 2),
        item("pan", 2),
        item("machete_taiga", 2),
        item("kukri_trad", 2),
        item("fireaxe", 1.5),
        item("hook", 1.5),
        item("bonesaw_rusted", 1.5),
        item("katana_rusted", 1.2),
        item("cutlass", 1),
        item("stonehammer", 1),
        item("sledgehammer", 1),
        item("katana", 0.8),
        item("naginata", 0.5),
    ],
};
