import { GameConfig } from "../../gameConfig.ts";
import { util } from "../../utils/util.ts";
import { v2 } from "../../utils/v2.ts";
import type { MapDef } from "../mapDefs.ts";
import type { PartialMapDef } from "./baseDefs.ts";
import { Holiday } from "./holidayDefs.ts";

//
// Prismfall: a crystal meteor split open a frozen island at Christmas.
// The shattered geode (The Heart) sits at the centre; five more landmarks
// ring it, joined by an outer loop and paths through the middle.
// Map positions are fractions of the map size with +y pointing north.
//

/** landmark centres, as fractions of the map size (+y north) */
export const PRISMFALL_SPOTS = {
    heart: v2.create(0.5, 0.5),
    quarry: v2.create(0.26, 0.74),
    hollows: v2.create(0.75, 0.75),
    orrery: v2.create(0.8, 0.5),
    crossing: v2.create(0.5, 0.19),
    village: v2.create(0.21, 0.47),
    archNorth: v2.create(0.5, 0.825),
    archSouthWest: v2.create(0.255, 0.31),
    workshop: v2.create(0.645, 0.38),
    crater: v2.create(0.375, 0.375),
    frost: v2.create(0.5, 0.67),
};

const ring: Array<{ x: number; y: number }> = [];
for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    ring.push(v2.create(0.5 + Math.cos(a) * 0.061, 0.5 + Math.sin(a) * 0.061));
}

const p = (x: number, y: number) => v2.create(x, y);

const mapDef: PartialMapDef = {
    desc: {
        name: "Prismfall",
        icon: "img/gui/prismfall-icon.svg",
        buttonCss: "btn-mode-prismfall",
        backgroundImg: "img/splashes/holiday.svg",
        cardImg: "img/lobby/map-prismfall.webp",
    },
    assets: {
        atlases: ["loadout", "shared", "snow", "holiday", "prismfall"],
    },
    biome: {
        colors: {
            background: 0x0a2a30,
            water: 0x1a525b,
            waterRipple: 0xbff4f2,
            beach: 0xe6edf2,
            riverbank: 0x8aa4b0,
            grass: 0xd5dde6,
            underground: 0x120c1c,
            playerSubmerge: 0x1f6a74,
            playerGhillie: 0xd5dde6,
        },
        paths: {
            width: 5,
            color: 0xdccba6,
            edgeColor: 0xc2ad86,
            lines: [
                ring,
                // spokes from the plaza ring to each landmark
                [p(0.457, 0.543), p(0.39, 0.61), p(0.29, 0.71)],
                [p(0.543, 0.543), p(0.62, 0.62), p(0.72, 0.72)],
                [p(0.561, 0.5), p(0.65, 0.505), p(0.775, 0.5)],
                [p(0.5, 0.439), p(0.497, 0.34), p(0.5, 0.215)],
                [p(0.439, 0.5), p(0.35, 0.49), p(0.255, 0.473)],
                // outer loop
                [p(0.29, 0.775), p(0.39, 0.82), p(0.5, 0.832), p(0.61, 0.82), p(0.71, 0.785)],
                [p(0.79, 0.71), p(0.835, 0.62), p(0.825, 0.555)],
                [p(0.79, 0.445), p(0.765, 0.345), p(0.67, 0.282), p(0.55, 0.255)],
                [p(0.45, 0.255), p(0.36, 0.268), p(0.29, 0.29), p(0.235, 0.34), p(0.205, 0.405)],
                [p(0.19, 0.535), p(0.195, 0.62), p(0.225, 0.69)],
                // south bank: bridge to the research station
                [p(0.5, 0.165), p(0.52, 0.145)],
                // Kringle Works: from the outer loop to the front door, and from the Orrery road to the back
                [p(0.71, 0.31), p(0.68, 0.33), p(0.645, 0.35)],
                [p(0.66, 0.505), p(0.66, 0.41)],
                // Starfall Crater: down from the village road to the stairs, up from the outer loop
                [p(0.37, 0.488), p(0.375, 0.418)],
                [p(0.33, 0.283), p(0.355, 0.335)],
                // Frostbite Outpost: north from the Heart, south from the north arch
                [p(0.5, 0.561), p(0.5, 0.655)],
                [p(0.5, 0.815), p(0.5, 0.69)],
            ],
        },
        groundTexture: { url: "img/prismfall/snow-tile.png", unitsPerTile: 32, alpha: 1 },
        playerShadow: true,
        cinematic: true,
    },
    /* STRIP_FROM_PROD_CLIENT:START */
    lootTable: {
        // the stock throwables, the Cryo Grenade and the Ice Wall
        tier_throwables: [
            { name: "frag", count: 2, weight: 1 },
            { name: "smoke", count: 1, weight: 1 },
            { name: "mirv", count: 2, weight: 0.05 },
            { name: "cryo_grenade", count: 2, weight: 0.6 },
            { name: "ice_wall", count: 2, weight: 0.9 },
        ],
    },
    mapGen: {
        map: {
            rivers: {
                lakes: [],
                // no random rivers: Glasswater Crossing has its own
                weights: [{ weight: 1, widths: [] }],
                smoothness: 0.45,
                spawnCabins: false,
                masks: [],
            },
        },
        // place labels count y from the top of the map (landmark spots count from the bottom)
        places: [
            { name: "The Heart", pos: v2.create(0.5, 0.43) },
            { name: "Mirror Quarry", pos: v2.create(0.26, 0.19) },
            { name: "Violet Hollows", pos: v2.create(0.75, 0.17) },
            { name: "Astral Orrery", pos: v2.create(0.8, 0.43) },
            { name: "Glasswater Crossing", pos: v2.create(0.5, 0.9) },
            { name: "Emberglass Village", pos: v2.create(0.21, 0.45) },
            { name: "Kringle Works", pos: v2.create(0.645, 0.59) },
            { name: "Starfall Crater", pos: v2.create(0.375, 0.59) },
            { name: "Frostbite Outpost", pos: v2.create(0.5, 0.29) },
        ],
        customSpawnRules: {
            locationSpawns: [
                { type: "prism_heart", pos: PRISMFALL_SPOTS.heart, rad: 2, retryOnFailure: true },
                { type: "prism_crossing", pos: PRISMFALL_SPOTS.crossing, rad: 2, retryOnFailure: true },
                { type: "prism_quarry", pos: PRISMFALL_SPOTS.quarry, rad: 4, retryOnFailure: true },
                { type: "prism_hollows", pos: PRISMFALL_SPOTS.hollows, rad: 4, retryOnFailure: true },
                { type: "prism_orrery", pos: PRISMFALL_SPOTS.orrery, rad: 3, retryOnFailure: true },
                { type: "prism_village", pos: PRISMFALL_SPOTS.village, rad: 3, retryOnFailure: true },
                { type: "prism_candy_arch_v", pos: PRISMFALL_SPOTS.archNorth, rad: 1, retryOnFailure: true },
                { type: "prism_candy_arch", pos: PRISMFALL_SPOTS.archSouthWest, rad: 1, retryOnFailure: true },
                { type: "prism_workshop", pos: PRISMFALL_SPOTS.workshop, rad: 2, retryOnFailure: true },
                { type: "prism_crater_structure", pos: PRISMFALL_SPOTS.crater, rad: 2, retryOnFailure: true },
                { type: "prism_frost_structure", pos: PRISMFALL_SPOTS.frost, rad: 1, retryOnFailure: true },
            ],
            placeSpawns: [],
        },
        importantSpawns: [
            "prism_heart",
            "prism_crossing",
            "prism_quarry",
            "prism_hollows",
            "prism_orrery",
            "prism_village",
            "prism_workshop",
            "prism_crater_structure",
            "prism_frost_structure",
        ],
        densitySpawns: [
            {
                ...Holiday.mapGen.densitySpawns[0],
                // Blender-rendered pines, boulders, shrubs and props instead of the flat
                // ones, in the same numbers (the cover stays the same)
                tree_10: 0,
                tree_11: 0,
                tree_holiday_01: 0,
                tree_holiday_02: 0,
                bush_01x: 0,
                snowman_01: 0,
                candycane_01: 0,
                lamp_holiday_01: 0,
                stone_01x: 0,
                crate_gift_01: 0,
                crate_gift_02: 0,
                crate_gift_03: 0,
                barrel_01: 0,
                barrel_holiday_01: 0,
                crate_01x: 0,
                crate_02x: 0,
                crate_03: 0,
                crate_03x: 0,
                silo_01: 0,
                hedgehog_01: 0,
                cache_06: 0,
                prism_pine_01: 87,
                prism_pine_02: 67,
                prism_pine_03: 56,
                prism_pine_lit: 90,
                prism_shrub: 78,
                np_snowman: 45,
                np_candycane: 35,
                np_lamp: 40,
                prism_rock_01: 140,
                prism_rock_02: 130,
                np_present_01: 8,
                np_present_02: 16,
                np_present_03: 8,
                prism_gift_blue: 6,
                prism_steel_drum: 36,
                prism_peppermint_barrel: 40,
                prism_crate_wood: 12,
                prism_crate_strong: 4,
                prism_crate_ammo: 9,
                prism_silo: 8,
                prism_hedgehog_01: 24,
                prism_cache_06: 12,
                container_01x: 0,
                container_02: 0,
                container_03: 0,
                container_04: 0,
                shack_01x: 0,
                outhouse_01x: 0,
                prism_container_01x: 2,
                prism_container_02: 2,
                prism_container_03: 2,
                prism_container_04: 2,
                prism_shack_01x: 4,
                prism_outhouse_01x: 5,
                prism_crystal_cyan_01: 28,
                prism_crystal_violet_01: 28,
                prism_crystal_turquoise_01: 22,
                prism_crystal_obsidian_01: 14,
            },
        ],
        // the holiday buildings, but Prismfall has its own bunkers (Geode Vault,
        // Frostbite Bunker) instead of the stock ones and the big warehouses
        fixedSpawns: [
            (() => {
                const spawns = { ...Holiday.mapGen.fixedSpawns[0] };
                for (
                    const type of [
                        "bunker_structure_01",
                        "bunker_structure_02",
                        "bunker_structure_03",
                        "bunker_structure_04",
                        "bunker_structure_05",
                        "warehouse_complex_01",
                        "teahouse_complex_01x",
                        "warehouse_01x",
                        "warehouse_03x",
                    ]
                ) {
                    delete spawns[type];
                }
                // the giant gift trees, from the pine kit
                delete spawns.tree_holiday_giant;
                spawns.prism_tree_giant = 2;
                // the stock houses and barns, with Blender roofs
                for (
                    const type of [
                        "house_red_01x",
                        "house_red_02x",
                        "barn_01x",
                        "barn_02x",
                        "hut_01x",
                        "hut_02x",
                        "hut_03",
                    ]
                ) {
                    spawns[`prism_${type}`] = spawns[type];
                    delete spawns[type];
                }
                // the camps, Santa's sleigh, the pirate chest (stock3d.py) and the greenhouse (roofs.py), in 3D
                for (
                    const [stock, prism] of [
                        ["camp_01", "prism_camp_01"],
                        ["sleigh_crate_01", "prism_sleigh"],
                        ["chest_01", "prism_pirate_chest"],
                        ["greenhouse_02", "prism_greenhouse_02"],
                    ]
                ) {
                    if (spawns[stock]) {
                        spawns[prism] = spawns[stock];
                        delete spawns[stock];
                    }
                }
                // frozen ponds to slide across
                spawns.prism_icepond = 5;
                spawns.prism_icelake = 2;
                // Frost Geysers that throw you across the map
                spawns.prism_geyser = 14;
                // snowmobiles, two at each stop
                spawns.prism_sled_stop = 6;
                // and a Snowcat on each of these
                spawns.prism_snowcat_pad = 2;
                // the few stock trees placed by name, from the pine kit
                if (spawns.tree_02) {
                    spawns.prism_pine_03 = spawns.tree_02;
                    delete spawns.tree_02;
                }
                return spawns;
            })(),
        ],
        randomSpawns: [{ spawns: ["prism_police_01x", "prism_bank_01x"], choose: 1 }],
        // furniture and the leaf-pile bush everywhere (in every building, and when
        // chosen at random) become their 3D versions; crates, drums and trees are
        // swapped where they are placed instead, as buildings can turn them and
        // their shadows must keep falling the island's way
        spawnReplacements: [
            {
                ...Holiday.mapGen.spawnReplacements[0],
                table_01: "prism_table_01x",
                table_01x: "prism_table_01x",
                drawers_01: "prism_drawers_01",
                drawers_02: "prism_drawers_02",
                bookshelf_02: "prism_bookshelf_02",
                stand_01: "prism_stand_01",
                toilet_01: "prism_toilet_01",
                toilet_02: "prism_toilet_02",
                oven_01: "prism_oven_01",
                refrigerator_01: "prism_refrigerator_01",
                bookshelf_01: "prism_bookshelf_01",
                couch_01: "prism_couch_01",
                pot_01: "prism_pot_01",
                tree_interior_11: "prism_tree_interior_11",
                woodpile_03: "prism_woodpile_03",
                bush_07: "prism_bush_07x",
                bush_07x: "prism_bush_07x",
                table_03: "prism_table_03x",
                table_03x: "prism_table_03x",
                // the police station and the bank
                locker_01: "prism_locker_01",
                locker_02: "prism_locker_02",
                toilet_03: "prism_toilet_03",
                toilet_04: "prism_toilet_04",
                vending_01: "prism_vending_01",
                control_panel_01: "prism_control_panel_01",
                crate_06: "prism_crate_06",
                fire_ext_01: "prism_fire_ext_01",
                sandbags_01: "prism_sandbags_01",
                deposit_box_01: "prism_deposit_box_01",
                deposit_box_02: "prism_deposit_box_02",
                crate_05: "prism_crate_05",
            },
        ],
    },
    /* STRIP_FROM_PROD_CLIENT:END */
};

export const Prismfall = util.mergeDeep({}, Holiday, mapDef) as MapDef;

/* STRIP_FROM_PROD_CLIENT:START */
// Starfall: twice a match a meteor shower rains down on a marked zone where the
// players are. It is the airstrike (zone warning, bombs falling along lines),
// drawn on the snow maps as meteors trailing fire (client/src/objects/projectile.ts).
Prismfall.gameConfig.planes.timings = [
    ...Prismfall.gameConfig.planes.timings,
    {
        circleIdx: 2,
        wait: 32,
        options: {
            type: GameConfig.Plane.Airstrike,
            numPlanes: [
                { count: 2, weight: 3 },
                { count: 3, weight: 1 },
            ],
            airstrikeZoneRad: 48,
            wait: 2,
            delay: 1.2,
        },
    },
    // the Legendary Drop: one golden crate with the best loot, inside the next safe zone,
    // early enough that most of the lobby is still alive to fight over it (and the meteor
    // shower later in the circle tends to find the crowd round it)
    {
        circleIdx: 2,
        wait: 6,
        options: { type: GameConfig.Plane.Airdrop, airdropType: "prism_airdrop_legendary" },
    },
    {
        circleIdx: 4,
        wait: 12,
        options: {
            type: GameConfig.Plane.Airstrike,
            numPlanes: [
                { count: 3, weight: 2 },
                { count: 4, weight: 1 },
            ],
            airstrikeZoneRad: 40,
            wait: 2,
            delay: 1,
        },
    },
];

// The Frost Golem wakes 30 s into circle 1 (server/src/game/frostGolem.ts)
Prismfall.gameConfig.frostGolem = { circleIdx: 1, wait: 30 };
// and the Ice Dragon comes over the sea as circle 3 begins (server/src/game/iceDragon.ts)
Prismfall.gameConfig.iceDragon = { circleIdx: 3, wait: 3 };
Prismfall.gameConfig.sleighDrop = true;
/* STRIP_FROM_PROD_CLIENT:END */
