import { util } from "../../utils/util.ts";
import type { MapDef } from "../mapDefs.ts";
import type { PartialMapDef } from "./baseDefs.ts";
import { Snow } from "./snowDefs.ts";
import { WinterLoot } from "./winterLoot.ts";

//
// Holiday map: a snowy night with decorated pines, gift box crates,
// candy-stripe barrels, snowmen and glowing candy-cane lamps.
// Builds on the Snow map and only overrides what is different.
//

const mapDef: PartialMapDef = {
    desc: {
        name: "Holiday",
        icon: "img/gui/holiday-gift.svg",
        buttonCss: "btn-mode-holiday",
        backgroundImg: "img/splashes/holiday.svg",
        cardImg: "img/lobby/map-holiday.webp",
    },
    assets: {
        atlases: ["loadout", "shared", "snow", "holiday"],
    },
    biome: {
        ambience: { music: "menu_music_xmas" },
        colors: {
            background: 0x0c1a2b,
            water: 0x1b4a66,
            waterRipple: 0xbfeaff,
            beach: 0xd9e1e8,
            riverbank: 0x7d93a6,
            grass: 0xd3dce4,
            underground: 0x1b0d03,
            playerSubmerge: 0x2b7ea4,
            playerGhillie: 0xc7d2dc,
        },
        particles: { camera: "falling_snow_holiday" },
        snowFx: true,
        frostVignette: 0.75,
        airdrop: {
            planeImg: "prismfall3d-supply-sleigh.img",
            planeSound: "plane_02",
            airdropImg: "prismfall3d-supply-chute.img",
            sleigh: true,
        },
    },
    /* STRIP_FROM_PROD_CLIENT:START */
    gameConfig: {
        planes: {
            crates: [
                { name: "airdrop_crate_holiday_01", weight: 10 },
                { name: "airdrop_crate_holiday_02", weight: 1 },
            ],
        },
    },
    lootTable: {
        // (Prismfall and the North Pole build on this map: they have the same)
        ...WinterLoot,
        tier_airdrop_outfits: [
            { name: "", count: 1, weight: 3 },
            { name: "outfitElf", count: 1, weight: 1 },
            { name: "outfitHolidaySweater", count: 1, weight: 1 },
        ],
    },
    mapGen: {
        densitySpawns: [
            {
                stone_01x: 320,
                barrel_01: 36,
                barrel_holiday_01: 40,
                silo_01: 8,
                crate_01x: 12,
                crate_gift_01: 16,
                crate_gift_02: 16,
                crate_gift_03: 6,
                crate_02x: 4,
                crate_03: 8,
                crate_03x: 1,
                bush_01x: 78,
                cache_06: 12,
                tree_10: 210,
                tree_holiday_01: 45,
                tree_holiday_02: 45,
                tree_11: 20,
                snowman_01: 45,
                lamp_holiday_01: 40,
                hedgehog_01: 24,
                container_01x: 5,
                container_02: 5,
                container_03: 5,
                container_04: 5,
                shack_01x: 7,
                outhouse_01x: 5,
                loot_tier_1: 24,
                loot_tier_beach: 4,
                candycane_01: 35,
            },
        ],
        fixedSpawns: [
            {
                ...Snow.mapGen.fixedSpawns[0],
                // landmarks: shoot the giant trees for a pile of presents
                tree_holiday_giant: 2,
                sleigh_crate_01: 3,
            },
        ],
    },
    /* STRIP_FROM_PROD_CLIENT:END */
};

export const Holiday = util.mergeDeep({}, Snow, mapDef) as MapDef;
