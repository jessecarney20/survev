import { util } from "../../utils/util.ts";
import { v2 } from "../../utils/v2.ts";
import type { MapDef } from "../mapDefs.ts";
import type { PartialMapDef } from "./baseDefs.ts";
import { Prismfall } from "./prismfallDefs.ts";

//
// North Pole: a whole new Christmas map. Every building, tree, rock, crate
// and prop on it is new and modeled in Blender (client/art/prismfall3d);
// nothing from the original map is placed here.
// Positions are fractions of the map size with +y pointing north.
//

export const NORTHPOLE_SPOTS = {
    plaza: v2.create(0.5, 0.5),
    workshop: v2.create(0.26, 0.72),
    post: v2.create(0.73, 0.69),
    frost: v2.create(0.5, 0.79),
    crater: v2.create(0.78, 0.37),
    stable: v2.create(0.27, 0.3),
    pond: v2.create(0.57, 0.22),
};

const S = NORTHPOLE_SPOTS;
const p = (x: number, y: number) => v2.create(x, y);
const ring: Array<{ x: number; y: number }> = [];
for (let i = 0; i <= 32; i++) {
    const a = (i / 32) * Math.PI * 2;
    ring.push(v2.create(0.5 + Math.cos(a) * 0.045, 0.5 + Math.sin(a) * 0.045));
}

const mapDef: PartialMapDef = {
    desc: {
        name: "North Pole",
        icon: "img/gui/northpole-icon.svg",
        buttonCss: "btn-mode-northpole",
        backgroundImg: "img/splashes/holiday.svg",
        cardImg: "img/lobby/map-northpole.webp",
    },
    biome: {
        paths: {
            width: 5,
            color: 0xd9c49b,
            edgeColor: 0xbfa97f,
            lines: [
                ring,
                // spokes from Santa's Plaza
                [p(0.468, 0.532), p(0.38, 0.62), p(0.29, 0.69)],
                [p(0.532, 0.532), p(0.62, 0.6), p(0.7, 0.665)],
                [p(0.5, 0.545), p(0.5, 0.66), p(0.5, 0.775)],
                [p(0.545, 0.49), p(0.66, 0.43), p(0.76, 0.39)],
                [p(0.468, 0.468), p(0.38, 0.39), p(0.29, 0.32)],
                [p(0.51, 0.455), p(0.54, 0.33), p(0.565, 0.25)],
                // the road around the island
                [p(0.29, 0.75), p(0.4, 0.82), p(0.5, 0.83), p(0.6, 0.82), p(0.72, 0.73)],
                [p(0.76, 0.66), p(0.82, 0.55), p(0.8, 0.41)],
                [p(0.76, 0.34), p(0.68, 0.24), p(0.6, 0.2)],
                [p(0.53, 0.2), p(0.4, 0.22), p(0.3, 0.27)],
                [p(0.24, 0.33), p(0.2, 0.45), p(0.2, 0.58), p(0.24, 0.69)],
            ],
        },
    },
    /* STRIP_FROM_PROD_CLIENT:START */
    mapGen: {
        map: {
            rivers: {
                lakes: [],
                weights: [{ weight: 1, widths: [] }],
                smoothness: 0.45,
                spawnCabins: false,
                masks: [],
            },
        },
        // place labels count y from the top of the map
        places: [
            { name: "Santa's Plaza", pos: v2.create(0.5, 0.44) },
            { name: "Kringle Works", pos: v2.create(0.26, 0.22) },
            { name: "Elf Post Office", pos: v2.create(0.73, 0.25) },
            { name: "Frostbite Outpost", pos: v2.create(0.5, 0.15) },
            { name: "Starfall Crater", pos: v2.create(0.78, 0.57) },
            { name: "Reindeer Stables", pos: v2.create(0.27, 0.64) },
            { name: "Frozen Pond", pos: v2.create(0.57, 0.72) },
        ],
        customSpawnRules: {
            locationSpawns: [
                { type: "np_plaza", pos: S.plaza, rad: 1, retryOnFailure: true },
                { type: "prism_workshop", pos: S.workshop, rad: 2, retryOnFailure: true },
                { type: "np_post", pos: S.post, rad: 2, retryOnFailure: true },
                { type: "prism_frost_structure", pos: S.frost, rad: 1, retryOnFailure: true },
                { type: "prism_crater_structure", pos: S.crater, rad: 2, retryOnFailure: true },
                { type: "np_stable", pos: S.stable, rad: 2, retryOnFailure: true },
                { type: "np_pond", pos: S.pond, rad: 2, retryOnFailure: true },
            ],
            placeSpawns: [],
        },
        importantSpawns: [
            "np_plaza",
            "prism_workshop",
            "np_post",
            "prism_frost_structure",
            "prism_crater_structure",
            "np_stable",
            "np_pond",
        ],
        densitySpawns: [
            {
                prism_pine_01: 85,
                prism_pine_02: 70,
                prism_pine_03: 60,
                prism_rock_01: 110,
                prism_rock_02: 100,
                np_candycane: 45,
                np_snowman: 30,
                np_present_01: 22,
                np_present_02: 22,
                np_present_03: 12,
                np_ornament_01: 14,
                np_ornament_02: 14,
                np_ice: 30,
                np_lamp: 28,
                np_bench: 10,
                loot_tier_1: 30,
                loot_tier_prism_perk: 6,
            },
        ],
        fixedSpawns: [
            {
                np_ginger: { small: 9, large: 12 },
                np_post: 1,
                np_stable: 1,
            },
        ],
        randomSpawns: [],
        spawnReplacements: [{}],
    },
    /* STRIP_FROM_PROD_CLIENT:END */
};

export const NorthPole = util.mergeDeep({}, Prismfall, mapDef) as MapDef;
