import { collider } from "../../../utils/collider.ts";
import { util } from "../../../utils/util.ts";
import { v2, type Vec2 } from "../../../utils/v2.ts";
import { BaseBuildingDefs } from "./baseBuildingDefs.ts";
import type { BuildingDef } from "./buildingDefs.ts";
import { CacheDefs } from "./cacheDefs.ts";
import { ModeBuildingDefs } from "./modeBuildingDefs.ts";
import { PRISM_PLANS } from "./prismfallPlans.ts";

//
// Prismfall landmarks. Every landmark uses a fixed orientation (ori 0) so the
// light and shadows baked into its art match the rest of the island.
// Positions are in world units with +y pointing north.
//

type MapObj = BuildingDef["mapObjects"][number];

function obj(type: string, x: number, y: number, scale = 1): MapObj {
    return { type, pos: v2.create(x, y), scale, ori: 0, inheritOri: false };
}

function polar(r: number, deg: number): Vec2 {
    const a = (deg * Math.PI) / 180;
    return v2.create(Math.cos(a) * r, Math.sin(a) * r);
}

// ---------- The Heart ----------
// The geode shell is cracked into three pieces. The gaps between them are the
// three exits, toward Mirror Quarry (NW), Violet Hollows (NE) and Glasswater Crossing (S).
// These numbers must match client/art/prismfall/build_heart.py.
export const HEART_EXITS = [45, 135, 270];
const HEART_GAP = 12;
// the shell band runs from radius 20 to 28; two rows of small circles follow it
const SHELL_ROWS = [21.8, 26.2];
const SHELL_COL_RAD = 2.6;

function heartShell(): MapObj[] {
    const out: MapObj[] = [];
    const exits = [...HEART_EXITS].sort((a, b) => a - b);
    for (let i = 0; i < exits.length; i++) {
        for (const r of SHELL_ROWS) {
            // start each row so the circle edge lands exactly on the art's broken edge
            const edge = (SHELL_COL_RAD / r) * (180 / Math.PI);
            const start = exits[i] + HEART_GAP + edge;
            const end = (i === exits.length - 1 ? exits[0] + 360 : exits[i + 1]) - HEART_GAP - edge;
            const steps = Math.max(2, Math.ceil((end - start) / 8));
            for (let k = 0; k <= steps; k++) {
                const p = polar(r, start + ((end - start) * k) / steps);
                out.push(obj("prism_shell_col", p.x, p.y));
            }
        }
    }
    return out;
}

function heartChamber(): MapObj[] {
    const out: MapObj[] = [];
    // chunks of shell opposite each exit break the long sightlines across the chamber
    const chunks: Array<[number, number, string]> = [
        [13.5, 225, "prism_shell_chunk_01"],
        [13.5, 315, "prism_shell_chunk_02"],
        [13.5, 90, "prism_shell_chunk_01"],
        [15, 180, "prism_shell_chunk_02"],
    ];
    for (const [r, a, type] of chunks) {
        const p = polar(r, a);
        out.push(obj(type, p.x, p.y));
    }
    // loot between the chunks
    for (const a of [20, 160, 250]) {
        const p = polar(15, a);
        out.push(obj("loot_tier_2", p.x, p.y));
    }
    for (const a of [65, 200]) {
        const p = polar(16.5, a);
        out.push(obj("np_present_01", p.x, p.y, 0.85));
    }
    return out;
}

export const PrismfallBuildingDefs: Record<string, BuildingDef> = {
    prism_heart: {
        type: "building",
        soundEmitters: [{
            sound: "amb_crystal_hum",
            channel: "ambient",
            pos: v2.create(0, 0),
            range: { min: 10, max: 34 },
            falloff: 1,
            volume: 0.35,
        }],
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createCircle(v2.create(0, 0), 28), color: 0x2b2c33 },
                { collider: collider.createCircle(v2.create(0, 0), 20), color: 0x3a2668 },
                { collider: collider.createCircle(v2.create(0, 0), 9.5), color: 0xbdf7ef },
            ],
        },
        mapObstacleBounds: [collider.createCircle(v2.create(0, 0), 34)],
        floor: {
            surfaces: [
                {
                    type: "tile",
                    collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(6.7, 6.7))],
                },
            ],
            // rendered in Blender (client/art/prismfall3d/heart.py), 32 px per unit
            imgs: [{ sprite: "prismfall3d-heart-floor-0.img", scale: 0.5, alpha: 1, tint: 0xffffff }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            obj("prism_heart_core", 0, 0),
            obj("prism_heart_crack_1", 0, 0),
            obj("prism_heart_crack_2", 0, 0),
            obj("prism_heart_crack_3", 0, 0),
            obj("prism_heart_crack_4", 0, 0),
            obj("prism_heart_spire", 0, 0),
            obj("loot_tier_prism_perk", 4, -6),
            ...heartShell(),
            ...heartChamber(),
            // decorated pines beside each entrance (destinations get the festive trees)
            obj("prism_pine_deco", 32.7, 12.5),
            obj("prism_pine_deco", -12.5, 32.7),
            obj("prism_pine_deco", -14.2, -32.0),
        ],
    },

    // ---------- Mirror Quarry (north-west) ----------
    // Pale cyan terraces step down to a frozen pool inside a looping service road.
    // A lower path slips behind the largest formation in the north-west corner.
    prism_quarry: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(6, -2), v2.create(24, 18)), color: 0xa9c3cf },
                { collider: collider.createAabbExtents(v2.create(5.5, -1.5), v2.create(9.5, 5.6)), color: 0xd6f7fb },
            ],
        },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, 0), v2.create(40, 33))],
        floor: {
            surfaces: [
                { type: "tile", collision: [collider.createAabbExtents(v2.create(5.5, -1.5), v2.create(9, 5))] },
            ],
            imgs: [{
                sprite: "prismfall3d-quarry-floor-0.img",
                pos: v2.create(2, 0),
                scale: 16 / 24,
                alpha: 1,
                tint: 0xffffff,
            }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            obj("prism_formation_cyan", -23, 18),
            obj("prism_crane", -10.2, -13.8),
            obj("prism_crystal_cyan_01", -20, -18),
            obj("prism_crystal_cyan_01", 29, 14),
            obj("prism_crystal_turquoise_01", 31, -16),
            obj("prism_shed", -34, -12),
            obj("prism_cutblock", -21, 4),
            obj("prism_cutblock", 31, 12),
            obj("prism_cutblock", 18, -23),
            obj("prism_crystal_cyan_01", 12, 28),
            obj("prism_crystal_cyan_01", 37, -6),
            obj("prism_crystal_cyan_01", -35, -28),
            obj("loot_tier_2", 6, -2),
            obj("loot_tier_2", -20, -8),
            obj("loot_tier_prism_perk", 9, -3),
            obj("np_crate", 16, -13),
            obj("np_present_02", -3, 10, 0.85),
            obj("np_lamp", -22, 22),
            obj("np_lamp", 33, -24),
        ],
    },

    // ---------- Violet Hollows (north-east) ----------
    // An amethyst cave under a snowy mountain. Two entrances (west and south),
    // a skylight, and the roof hides when you walk in so players stay visible.
    prism_hollows: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(29, 23)), color: 0x5b6170 },
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(25, 19)), color: 0x3a2668 },
            ],
        },
        mapObstacleBounds: [
            collider.createAabbExtents(v2.create(0, 0), v2.create(31, 25)),
            collider.createCircle(v2.create(35, 29), 8),
        ],
        floor: {
            surfaces: [{ type: "stone", collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(26, 20))] }],
            imgs: [{
                sprite: "prismfall3d-hollows-floor-0.img",
                pos: v2.create(0, 0),
                scale: 16 / 24,
                alpha: 1,
                tint: 0xffffff,
            }],
        },
        ceiling: {
            zoomRegions: [
                {
                    zoomIn: collider.createAabbExtents(v2.create(0, 0), v2.create(26, 20)),
                    zoomOut: collider.createAabbExtents(v2.create(0, 0), v2.create(28.5, 22.5)),
                },
            ],
            vision: { width: 6 },
            imgs: [{
                sprite: "prismfall3d-hollows-roof-0.img",
                pos: v2.create(2, -2),
                scale: 16 / 24,
                alpha: 1,
                tint: 0xffffff,
            }],
        },
        mapObjects: [
            obj("prism_cave_wall_n", 0, 21.25),
            obj("prism_cave_wall_s", -16.25, -21.25),
            obj("prism_cave_wall_s", 16.25, -21.25),
            obj("prism_cave_wall_e", 27.25, 0),
            obj("prism_cave_wall_w", -27.25, -12),
            obj("prism_cave_wall_w", -27.25, 12),
            obj("prism_crystal_violet_01", -20, 14),
            obj("prism_crystal_violet_01", 18, 14),
            obj("prism_crystal_violet_01", 20, -12),
            obj("prism_crystal_violet_01", -18, -11),
            obj("loot_tier_2", -8, 6),
            obj("loot_tier_2", 12, 1),
            obj("loot_tier_prism_perk", 2, 8),
            obj("np_present_03", 4, -10, 0.85),
            obj("np_crate", -11, -14),
            obj("prism_formation_violet", 35, 29),
        ],
    },

    // ---------- Astral Orrery (east) ----------
    prism_orrery: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createCircle(v2.create(0, 0), 16), color: 0x2b3146 },
                { collider: collider.createCircle(v2.create(0, 0), 12.5), color: 0xb08a2e },
                { collider: collider.createCircle(v2.create(0, 0), 10.5), color: 0x2b3146 },
                { collider: collider.createCircle(v2.create(0, 0), 2.6), color: 0xa660e8 },
            ],
        },
        mapObstacleBounds: [collider.createCircle(v2.create(0, 0), 17)],
        floor: {
            surfaces: [{
                type: "tile",
                collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(11.5, 11.5))],
            }],
            imgs: [{
                sprite: "prismfall3d-orrery-floor-0.img",
                pos: v2.create(0, 0),
                scale: 0.5,
                alpha: 1,
                tint: 0xffffff,
            }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            obj("prism_orrery_core", 0, 0),
            ...[45, 135, 225, 315].map((a) => {
                const p = polar(12.5, a);
                return obj("prism_orrery_post", p.x, p.y);
            }),
            obj("loot_tier_2", 6, -7),
            obj("loot_tier_2", -7, 6),
            obj("loot_tier_prism_perk", -5, -6),
            obj("np_present_01", 8, 7, 0.8),
            obj("np_lamp", -17, 5),
            obj("np_lamp", -17, -5),
        ],
    },

    // ---------- Glasswater Crossing (south) ----------
    // A dark river runs east-west. Glasswater Span (a broken crystal bridge) crosses
    // in the middle; a shallow ford upstream (west) makes the bridge a choice.
    // Surfaces: later entries win, so the ford and the bridge deck override the water.
    prism_crossing: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(136, 5)), color: 0x1a525b },
                { collider: collider.createAabbExtents(v2.create(-70, 0), v2.create(6, 5)), color: 0x6fb9c0 },
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(5, 10)), color: 0x6fe0d4 },
            ],
        },
        mapObstacleBounds: [
            collider.createAabbExtents(v2.create(0, 0), v2.create(140, 12)),
            collider.createAabbExtents(v2.create(40, -20), v2.create(10, 8)),
        ],
        floor: {
            surfaces: [
                {
                    type: "water",
                    data: { rippleColor: 0xbff4f2, waterColor: 0x1a525b },
                    collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(136, 5))],
                },
                { type: "stone", collision: [collider.createAabbExtents(v2.create(-70, 0), v2.create(6, 5.6))] },
                {
                    type: "tile",
                    collision: [
                        collider.createAabbExtents(v2.create(-0.9, 0), v2.create(4.1, 10)),
                        collider.createAabbExtents(v2.create(4.1, 5.55), v2.create(0.9, 4.45)),
                        collider.createAabbExtents(v2.create(4.1, -6.1), v2.create(0.9, 3.9)),
                    ],
                },
            ],
            imgs: [
                {
                    sprite: "prismfall3d-crossing-floor-0.img",
                    pos: v2.create(0, 0),
                    scale: 1.6,
                    alpha: 1,
                    tint: 0xffffff,
                },
                // the wooden bridge rendered in Blender (client/art/prismfall3d/bridge.py)
                { sprite: "prismfall3d-bridge-deck-0.img", pos: v2.create(0, 0), scale: 0.5, alpha: 1, tint: 0xffffff },
            ],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            obj("prism_span_post", -5.4, 10.2),
            obj("prism_span_post", 5.4, 10.2),
            obj("prism_span_post", -5.4, -10.2),
            obj("prism_span_post", 5.4, -10.2),
            obj("prism_station", 40, -20),
            obj("prism_formation_turquoise", -40, 17),
            obj("prism_crystal_turquoise_01", 62, 10),
            obj("prism_crystal_turquoise_01", -102, -10),
            obj("prism_crystal_turquoise_01", 104, 11),
            obj("np_lamp", -8, 13),
            obj("np_lamp", 8, 13),
            obj("np_lamp", -8, -13),
            obj("np_lamp", 8, -13),
            obj("np_crate", -76, 11),
            obj("loot_tier_1", 60, -12),
            obj("loot_tier_1", -60, 12),
            obj("np_present_02", -20, -13, 0.85),
        ],
    },

    // abandoned research station on the south bank: gold geodesic dome and a dish
    prism_station: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(8, 6)), color: 0x5d6672 },
                { collider: collider.createCircle(v2.create(-2, 0), 5.6), color: 0xe9b93c },
            ],
        },
        floor: {
            surfaces: [{ type: "tile", collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(8, 6))] }],
            imgs: [{ sprite: "prismfall-station-floor.img", scale: 0.5, alpha: 1, tint: 0xffffff }],
        },
        ceiling: {
            zoomRegions: [
                {
                    zoomIn: collider.createAabbExtents(v2.create(0, 0), v2.create(7.6, 5.6)),
                    zoomOut: collider.createAabbExtents(v2.create(0, 0), v2.create(8.6, 6.6)),
                },
            ],
            vision: { width: 4 },
            // rendered in Blender (client/art/prismfall3d/props.py)
            imgs: [{ sprite: "prismfall3d-station-roof-0.img", scale: 0.5, alpha: 1, tint: 0xffffff }],
        },
        mapObjects: [
            obj("prism_station_wall_h3", -5, 6),
            obj("prism_station_wall_h3", 5, 6),
            obj("prism_station_wall_h8", 0, -6),
            obj("prism_station_wall_v6", 8, 0),
            obj("prism_station_wall_v2", -8, -4),
            obj("prism_station_wall_v2", -8, 4),
            obj("loot_tier_2", -3, 0),
            obj("loot_tier_1", 4, -3),
            obj("loot_tier_prism_perk", -4, 3),
            obj("np_crate", 5, 3, 0.8),
        ],
    },

    // ---------- Emberglass Village (west) ----------
    // A Christmas village: red houses and shacks around a crooked main street,
    // warm lanterns, a decorated tree with presents, and black volcanic glass
    // at the edges. Back paths run behind both rows of houses.
    prism_village: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [{ collider: collider.createCircle(v2.create(0, -5), 7.5), color: 0xdccba6 }],
        },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, 0), v2.create(48, 40))],
        floor: {
            surfaces: [],
            // cobbled streets and plaza rendered in Blender (client/art/prismfall3d/village.py)
            imgs: [{
                sprite: "prismfall3d-village-floor-0.img",
                pos: v2.create(0, -2),
                scale: 0.5,
                alpha: 1,
                tint: 0xffffff,
            }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            obj("np_ginger", -26, 19),
            obj("np_ginger", 25, 19),
            obj("np_ginger", -30, -24),
            obj("np_ginger", 30, -24),
            obj("np_tree", 0, -27),
            obj("prism_pine_deco", -13, 8),
            obj("prism_pine_deco", 13, 8),
            obj("np_present_01", -6, -20, 0.85),
            obj("np_present_02", 6, -20, 0.85),
            obj("np_present_03", -7, -34, 0.85),
            obj("np_present_01", 7, -34, 0.85),
            obj("np_lamp", 39, 2.8),
            obj("np_lamp", 21, -5.8),
            obj("np_lamp", 6, 1.3),
            obj("np_lamp", -7, -7.3),
            obj("np_lamp", -22, -0.7),
            obj("np_lamp", -40, -9.1),
            obj("prism_fence", 0, 31),
            obj("prism_fence", 42, -12),
            obj("prism_fence", -42, -14),
            obj("prism_crystal_obsidian_01", -45, 10),
            obj("prism_crystal_obsidian_01", 45, 8),
            obj("prism_crystal_obsidian_01", -14, -34),
            obj("loot_tier_1", 0, -5),
            obj("loot_tier_prism_perk", 2, -8),
        ],
        // somebody left their snowmobile by the plaza
        vehicleSpawns: [{ type: "snowmobile", pos: v2.create(15, 1.5), rot: 0.25 }],
        // the village dog, by the plaza
        huskySpawns: [{ pos: v2.create(-9.5, -13), chance: 1 }],
    },

    // ---------- candy-cane arches over the paths ----------
    prism_candy_arch: candyArch(false),
    prism_candy_arch_v: candyArch(true),
    prism_icepond: frozenPond("ice-pond", 9),
    prism_icelake: frozenPond("ice-lake", 14),
    // a Frost Geyser: step on the pad and it throws you about 26 units the way its
    // chevrons point, over rocks, trees and crates (server/src/game/objects/player.ts).
    // Painted in Blender (props.py), pointing along +x; the random orientation turns it.
    prism_geyser: {
        type: "building",
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [{ collider: collider.createCircle(v2.create(0, 0), 2.6), color: 0x5fd8f0 }],
        },
        mapObstacleBounds: [collider.createCircle(v2.create(0, 0), 4)],
        floor: {
            surfaces: [{ type: "geyser", collision: [collider.createCircle(v2.create(0, 0), 2)] }],
            imgs: [{ sprite: "prismfall3d-geyser-pad-0.img", scale: 0.5, alpha: 1, tint: 0xffffff }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        occupiedEmitters: [
            { type: "geyser_steam", pos: v2.create(0, 0), rot: 0, scale: 1, layer: 0, alwaysOn: true },
        ],
        mapObjects: [],
    },
    // Two snowmobiles parked on a deck, noses toward the way out. Painted in Blender
    // with its shadow (vehicles.py), so it does not turn.
    prism_sled_stop: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(6.5, 4.5)), color: 0xff8a1f },
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(5.4, 3.4)), color: 0x7d5335 },
            ],
        },
        mapObstacleBounds: [
            collider.createAabbExtents(v2.create(0, 0), v2.create(9, 7)),
            // the way out
            collider.createAabbExtents(v2.create(0, -10), v2.create(6, 5)),
        ],
        floor: {
            surfaces: [{
                type: "house",
                collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(6.5, 4.5))],
            }],
            imgs: [{ sprite: "prismfall3d-sled-stop-0.img", scale: 0.5, alpha: 1, tint: 0xffffff }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [],
        vehicleSpawns: [
            { type: "snowmobile", pos: v2.create(-3, 0.3), rot: -Math.PI / 2 },
            { type: { snowmobile: 5, snowmobile_turbo: 1 }, pos: v2.create(3, 0.3), rot: -Math.PI / 2 },
        ],
    },
    // A concrete pad kept clear of snow, with a Snowcat on it. Painted in Blender with its
    // shadow (snowcat.py), so it does not turn: the way out is to the right.
    prism_snowcat_pad: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(8.5, 5.5)), color: 0xf0a81e },
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(7.4, 4.4)), color: 0x7e8692 },
            ],
        },
        mapObstacleBounds: [
            collider.createAabbExtents(v2.create(0, 0), v2.create(11, 8)),
            // the way out
            collider.createAabbExtents(v2.create(16, 0), v2.create(6, 6)),
        ],
        floor: {
            surfaces: [{
                type: "container",
                collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(8.5, 5.5))],
            }],
            imgs: [{ sprite: "prismfall3d-cat-pad-0.img", scale: 0.5, alpha: 1, tint: 0xffffff }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [],
        vehicleSpawns: [{ type: "snowcat", pos: v2.create(-0.4, 0), rot: 0 }],
    },
};

/**
 * A frozen pond: ice you slide on (the "ice" surface: server/src/game/objects/player.ts),
 * painted in client/art/prismfall3d/ice_pond.py at 24 px per unit.
 */
function frozenPond(name: string, rad: number): BuildingDef {
    return {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [{ collider: collider.createCircle(v2.create(0, 0), rad), color: 0x8cc3dc }],
        },
        mapObstacleBounds: [collider.createCircle(v2.create(0, 0), rad + 3)],
        floor: {
            surfaces: [{ type: "ice", collision: [collider.createCircle(v2.create(0, 0), rad)] }],
            imgs: [{ sprite: `prismfall3d-${name}-0.img`, scale: 16 / 24, alpha: 1, tint: 0xffffff }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [],
    };
}

/** two striped posts with an arch overhead (roof art, so it draws above players but never hides them for long) */
function candyArch(vertical: boolean): BuildingDef {
    const a = vertical ? v2.create(0, 7.7) : v2.create(7.7, 0);
    return {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: true },
        map: { display: false },
        mapObstacleBounds: [collider.createCircle(v2.create(0, 0), 9)],
        floor: { surfaces: [], imgs: [] },
        ceiling: {
            zoomRegions: [],
            imgs: [
                {
                    // rendered in Blender (client/art/prismfall3d/props.py)
                    sprite: vertical ? "prismfall3d-candy-arch-v-0.img" : "prismfall3d-candy-arch-0.img",
                    scale: 0.5,
                    alpha: 0.95,
                    tint: 0xffffff,
                },
            ],
        },
        mapObjects: [obj("prism_arch_post", a.x, a.y), obj("prism_arch_post", -a.x, -a.y)],
    };
}

// ---------------------------------------------------------------------------
// Prismfall 3D: buildings and bunkers rendered in Blender (client/art/prismfall3d).
// Their walls come from the same floor plans as the art (prismfallPlans.ts).
// ---------------------------------------------------------------------------

function plan(name: string): MapObj[] {
    return PRISM_PLANS[name].map(([type, x, y]) => obj(type, x, y));
}

const img = (sprite: string, x: number, y: number, scale: number) => ({
    sprite,
    pos: v2.create(x, y),
    scale,
    alpha: 1,
    tint: 0xffffff,
});

/** stock floor drawings and their lit 3D versions (client/art/prismfall3d/interiors.py) */
const LIT_FLOORS: Record<string, string> = {
    "map-building-house-floor-01.img": "prismfall3d-floor-house-01-0.img",
    "map-building-house-floor-02.img": "prismfall3d-floor-house-02-0.img",
    "map-building-barn-floor-01.img": "prismfall3d-floor-barn-0.img",
    "map-building-outhouse-floor.img": "prismfall3d-floor-outhouse-0.img",
    "map-building-shack-floor-01.img": "prismfall3d-floor-shack-0.img",
    "map-building-hut-floor-01.img": "prismfall3d-floor-hut-0.img",
    // (lit room by room: the police station's parking lot stays in daylight)
    "map-building-police-floor-01.img": "prismfall3d-floor-police-01-0.img",
    "map-building-police-floor-02.img": "prismfall3d-floor-police-02-0.img",
    "map-building-bank-floor-01.img": "prismfall3d-floor-bank-01-0.img",
    "map-building-bank-floor-02.img": "prismfall3d-floor-bank-02-0.img",
};

/**
 * Stock trees, drums, crates and bushes round (and in) a building, as their 3D
 * versions. Their light is baked in, so they always stand upright: no turn of
 * their own and none from the building. All are round or square, so turning
 * them back changes no cover.
 */
const YARD: Record<string, string> = {
    tree_01: "prism_pine_01",
    tree_10: "prism_pine_02",
    tree_09: "prism_pine_03",
    tree_02: "prism_tree_02",
    tree_02h: "prism_tree_02h",
    barrel_01: "prism_steel_drum",
    crate_01: "prism_crate_wood",
    crate_01x: "prism_crate_wood",
    crate_02: "prism_crate_strong",
    crate_02x: "prism_crate_strong",
    crate_03: "prism_crate_ammo",
    crate_03x: "prism_crate_snowball",
    bush_01: "prism_shrub",
    bush_01x: "prism_shrub",
    cache_06: "prism_cache_06",
    campfire_01: "prism_campfire",
    woodpile_03: "prism_woodpile_03",
};

export const Prismfall3dBuildingDefs: Record<string, BuildingDef> = {
    // ---------- Kringle Works: the toy factory ----------
    // Brick walls, a snowy sawtooth roof with skylights and chimneys, conveyor
    // belts full of presents. Doors on every side and a loading bay to the east.
    prism_workshop: {
        type: "building",
        soundEmitters: [{
            sound: "amb_factory",
            channel: "ambient",
            pos: v2.create(0, 0),
            range: { min: 8, max: 26 },
            falloff: 1,
            volume: 0.35,
        }],
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(22.5, 15.5)), color: 0x7a3328 },
                { collider: collider.createAabbExtents(v2.create(2, -9.5), v2.create(10, 1.6)), color: 0xb3121f },
                // the gift-loading yard
                { collider: collider.createAabbExtents(v2.create(30, -4), v2.create(6.5, 8)), color: 0x9da2a8 },
            ],
        },
        mapObstacleBounds: [
            collider.createAabbExtents(v2.create(0, 0), v2.create(26, 19)),
            collider.createAabbExtents(v2.create(30, -4), v2.create(8, 9.5)),
        ],
        floor: {
            surfaces: [{ type: "house", collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(22, 15))] }],
            imgs: [img("prismfall3d-workshop-floor-0.img", 7.5, 0, 0.5)],
        },
        ceiling: {
            zoomRegions: [
                {
                    zoomIn: collider.createAabbExtents(v2.create(0, 0), v2.create(21.5, 14.5)),
                    zoomOut: collider.createAabbExtents(v2.create(0, 0), v2.create(23, 16)),
                },
            ],
            vision: { width: 4 },
            imgs: [img("prismfall3d-workshop-roof-0.img", 2.5, -3, 0.5)],
        },
        // smoke from both chimneys
        occupiedEmitters: [
            { type: "snow_campfire_smoke", pos: v2.create(-15, 10), rot: 0, scale: 1, layer: 0, alwaysOn: true },
            { type: "snow_campfire_smoke", pos: v2.create(-8.5, 10), rot: 0, scale: 1, layer: 0, alwaysOn: true },
        ],
        mapObjects: [
            ...plan("workshop"),
            obj("loot_tier_vault_floor", 16, 9.5),
            obj("loot_tier_2", -14, -1),
            obj("loot_tier_2", 6, -10),
            obj("loot_tier_1", -10, 10),
            obj("loot_tier_prism_perk", -6, -1),
            obj("np_present_01", -18, 11, 0.85),
            obj("np_present_02", 4, 11.5, 0.85),
            obj("np_present_03", 18, -12, 0.85),
            // presents and crates waiting in the loading yard
            obj("np_present_01", 33, -7, 0.9),
            obj("np_present_02", 33, -1, 0.9),
            obj("np_present_03", 28.6, 2.6, 0.85),
            obj("np_crate", 35.2, -10.4),
            obj("prism_pine_deco", -27.5, -14),
            obj("prism_pine_deco", -27.5, 13),
        ],
        // the workshop's own project, by the loading yard
        vehicleSpawns: [{ type: "snowmobile_turbo", pos: v2.create(27.5, -9.5), rot: -Math.PI / 2 }],
        // and its watchdog
        huskySpawns: [{ pos: v2.create(24.6, 4.5), chance: 0.75 }],
    },

    // ---------- Starfall Crater: a meteor fell here ----------
    // Scorched glassy bowl with glowing cracks, the meteor in the middle and
    // a stairway cut into the north slope down to the Geode Vault.
    prism_crater: {
        type: "building",
        // smoke still rising from the meteor
        occupiedEmitters: [
            { type: "snow_campfire_smoke", pos: v2.create(0, 0), rot: 0, scale: 1.4, layer: 0, alwaysOn: true },
            { type: "snow_campfire_smoke", pos: v2.create(1.4, -0.9), rot: 0, scale: 1, layer: 0, alwaysOn: true },
        ],
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createCircle(v2.create(0, 0), 21), color: 0x3a3040 },
                { collider: collider.createAabbExtents(v2.create(0, 14), v2.create(2.5, 3)), color: 0x15121b },
            ],
        },
        floor: {
            surfaces: [{ type: "stone", collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(20, 20))] }],
            imgs: [img("prismfall3d-crater-floor-0.img", 0, 0, 1)],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            ...plan("crater"),
            obj("prism_meteor", 0, 0),
            obj("prism_crystal_violet_01", -14, 7),
            obj("prism_crystal_cyan_01", 15, 5),
            obj("prism_crystal_obsidian_01", 7, -14),
            obj("prism_crystal_violet_01", -9, -14),
            obj("loot_tier_2", -11, -4),
            obj("loot_tier_1", 11, -5),
        ],
    },
    // the Geode Vault, under the crater: a glowing crystal cave around a lit pool
    prism_vault: {
        type: "building",
        soundEmitters: [{
            sound: "amb_crystal_hum",
            channel: "ambient",
            pos: v2.create(0, -3),
            range: { min: 8, max: 26 },
            falloff: 1,
            volume: 0.45,
        }],
        ori: 0,
        zIdx: 1,
        terrain: { grass: true, beach: false },
        map: { display: false },
        floor: {
            surfaces: [
                {
                    type: "stone",
                    collision: [
                        collider.createAabbExtents(v2.create(0, -3), v2.create(21, 11)),
                        collider.createAabbExtents(v2.create(0, 12.5), v2.create(3, 5)),
                    ],
                },
            ],
            imgs: [img("prismfall3d-vault-floor-0.img", 0, 0.5, 0.8)],
        },
        ceiling: {
            zoomRegions: [{ zoomIn: collider.createAabbExtents(v2.create(0, 2), v2.create(24, 17)) }],
            vision: { dist: 5, width: 3 },
            imgs: [],
        },
        mapObjects: [
            ...plan("vault"),
            obj("loot_tier_vault_floor", -9, -4),
            obj("loot_tier_vault_floor", 9, -4),
            obj("loot_tier_police_floor", 0, -11),
            obj("loot_tier_prism_perk", 0, 4),
            obj("prism_crystal_violet_01", -14, 2),
            obj("prism_crystal_cyan_01", 14, 2),
            obj("prism_crystal_violet_01", -8, -11),
            obj("prism_crystal_cyan_01", 8, -11),
        ],
    },

    // ---------- Frostbite Outpost: an army bunker under the snow ----------
    prism_outpost: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createAabbExtents(v2.create(0, 0), v2.create(12.5, 6.5)), color: 0x8f949c },
                { collider: collider.createAabbExtents(v2.create(0, 4.75), v2.create(3.5, 4.75)), color: 0x5d636c },
            ],
        },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, 1), v2.create(15, 12))],
        floor: {
            surfaces: [{ type: "asphalt", collision: [collider.createAabbExtents(v2.create(0, 2), v2.create(9, 8))] }],
            imgs: [img("prismfall3d-outpost-floor-0.img", 0, 2, 0.8)],
        },
        ceiling: {
            zoomRegions: [
                {
                    zoomIn: collider.createAabbExtents(v2.create(0, 4.75), v2.create(2.5, 4.75)),
                    zoomOut: collider.createAabbExtents(v2.create(0, 4.75), v2.create(3.5, 5.25)),
                },
            ],
            vision: { width: 3 },
            imgs: [img("prismfall3d-outpost-roof-0.img", 1.5, 3, 16 / 24)],
        },
        mapObjects: [
            ...plan("outpost"),
            obj("prism_mast", 8.5, 6),
            obj("np_crate", -8, -3),
            obj("np_crate", 8, -3.2, 0.85),
            obj("loot_tier_2", -8, 3),
            obj("np_crate", -8, 8.5, 0.85),
        ],
        huskySpawns: [{ pos: v2.create(-11.5, 10.5), chance: 1 }],
    },
    // the Frostbite Bunker: a corridor to an armory, a barracks and the radio room
    prism_frost: {
        type: "building",
        soundEmitters: [{
            sound: "amb_bunker",
            channel: "ambient",
            pos: v2.create(0, -8),
            range: { min: 6, max: 24 },
            falloff: 1,
            volume: 0.45,
        }],
        ori: 0,
        zIdx: 1,
        terrain: { grass: true, beach: false },
        map: { display: false },
        floor: {
            surfaces: [
                {
                    type: "bunker",
                    collision: [
                        collider.createAabbExtents(v2.create(0, 2.6), v2.create(3, 4.8)),
                        collider.createAabbExtents(v2.create(0, -8.2), v2.create(3, 6.7)),
                        collider.createAabbExtents(v2.create(-10.5, -7), v2.create(7.5, 5.5)),
                        collider.createAabbExtents(v2.create(10.5, -7), v2.create(7.5, 5.5)),
                        collider.createAabbExtents(v2.create(0, -19.5), v2.create(12, 5)),
                    ],
                },
            ],
            imgs: [img("prismfall3d-frost-floor-0.img", 0, -8, 0.8)],
        },
        ceiling: {
            zoomRegions: [{ zoomIn: collider.createAabbExtents(v2.create(0, -8.5), v2.create(18.5, 17)) }],
            vision: { dist: 5, width: 3 },
            imgs: [],
        },
        mapObjects: [
            ...plan("frost"),
            obj("loot_tier_police_floor", -10, -4.5),
            obj("loot_tier_police_floor", -10, -9.5),
            obj("np_crate", -6, -10.2, 0.9),
            obj("loot_tier_2", 8, -7),
            obj("loot_tier_1", 11, -3.5),
            obj("loot_tier_vault_floor", 0, -18.5),
            obj("loot_tier_prism_perk", -8, -18),
            obj("loot_tier_scopes_sniper", 8, -18),
        ],
    },

    // ---------- survev's stock houses and barns with Blender roofs ----------
    // (client/art/prismfall3d/roofs.py) Same walls, doors, loot and roof hiding.
    // (smoke rises from each house's chimney, where roofs.py puts it)
    prism_house_red_01x: prismRoofed(ModeBuildingDefs.house_red_01x, "house-roof-01", 0, 0, v2.create(8, -6)),
    prism_house_red_02x: prismRoofed(ModeBuildingDefs.house_red_02x, "house-roof-02", 0, 0, v2.create(-8, 6)),
    prism_barn_01x: prismRoofed(ModeBuildingDefs.barn_01x, "barn-roof", 0, 0.2),
    prism_barn_02x: prismRoofed(ModeBuildingDefs.barn_02x, "barn-roof", 0, 0.2),

    // the small stock buildings with Blender roofs (roofs.py): the shack's stovepipe smokes
    prism_outhouse_01x: prismRoofed(ModeBuildingDefs.outhouse_01x, "outhouse-roof", 0, 1.45),
    prism_shack_01x: prismRoofed(ModeBuildingDefs.shack_01x, "shack-roof", 0, 0.965, v2.create(3.5, 3.0)),
    prism_container_01x: prismContainer(ModeBuildingDefs.container_01x, "container-red", 2.475, "red", 0.1),
    prism_container_02: prismContainer(BaseBuildingDefs.container_02, "container-blue", 2.475, "blue", 0.1),
    prism_container_03: prismContainer(BaseBuildingDefs.container_03, "container-green", 2.475, "green", 0.1),
    prism_container_04: prismContainer(BaseBuildingDefs.container_04, "container-open", 0, "orange", 0),
    // the greenhouse under frosted glass (roofs.py); the glass still shatters
    // once enough of its walls are shot out
    prism_greenhouse_02: prismRoofed(ModeBuildingDefs.greenhouse_02, "greenhouse-roof", 0, 0),
    // the police station and the bank (one of the two is on each map)
    prism_police_01x: withChildren(prismRoofed(ModeBuildingDefs.police_01x, "police-roof", 0, 0), {
        hedgehog_01: "prism_hedgehog_01",
    }),
    prism_bank_01x: withChildren(prismRoofed(ModeBuildingDefs.bank_01x, "bank-roof", 0, 0), {
        vault_01: "prism_vault_01",
    }),
    // the bank's vault: the bank's 3D roof covers it (and hides while you are inside)
    prism_vault_01: (() => {
        const def = util.mergeDeep({}, BaseBuildingDefs.vault_01) as BuildingDef;
        def.ceiling = { ...def.ceiling, imgs: [] };
        return def;
    })(),
    // huts face the river with their pier, so they keep turning; their thatch is lit from above
    prism_hut_01x: prismHut(ModeBuildingDefs.hut_01x),
    prism_hut_02x: prismHut(ModeBuildingDefs.hut_02x),
    prism_hut_03: prismHut(BaseBuildingDefs.hut_03),

    // the anti-tank hedgehog as welded steel I-beams (stock3d.py), same two walls
    prism_hedgehog_01: (() => {
        const def = util.mergeDeep({}, BaseBuildingDefs.hedgehog_01) as BuildingDef;
        def.ori = 0;
        delete def.oris;
        def.floor = { ...def.floor, imgs: [img("prismfall3d-hedgehog-flat.img", 0, 0, 16 / 32)] };
        return def;
    })(),
    // the woodland camp: the 3D campfire (it still heals), pines, juniper, drums,
    // crates and woodpiles, on open snow (the stock camp stands on squares of grey gravel)
    prism_camp_01: (() => {
        const def = withYard(util.mergeDeep({}, ModeBuildingDefs.camp_01) as BuildingDef);
        def.mapGroundPatches = [];
        // it likes the fire
        def.huskySpawns = [{ pos: v2.create(-3.6, 2.6), chance: 1 }];
        // soft smoke that reads as smoke on snow, drifting off in the open (not
        // tied to the camp's roof layer, which hides while you stand in the camp)
        def.occupiedEmitters = (def.occupiedEmitters ?? []).map((e) =>
            e.type === "campfire_smoke"
                ? { ...e, type: "snow_campfire_smoke", parentToCeiling: false, alwaysOn: true }
                : e
        );
        return def;
    })(),
    // the leaf-pile cache, its bush drawn as the poinsettia juniper
    prism_cache_06: (() => {
        const def = util.mergeDeep({}, CacheDefs.cache_06) as BuildingDef;
        def.mapObjects = def.mapObjects.map((o) =>
            o.type === "bush_07" || o.type === "bush_07x" ? { ...o, type: "prism_bush_07x" } : o
        );
        return def;
    })(),
};

/**
 * A stock building whose roof drawing (and its snow decals) is replaced by one
 * Blender picture covering the same area. It keeps one orientation, so the light
 * on its roof comes from the island's key light like everything else.
 */

/**
 * The floor you see when the roof hides: the same drawing, lit like a room
 * (relief and varnish, light from above, daylight through the windows, soft
 * shade along the walls). Same size and place; the tint is baked in.
 */
function litFloor(def: BuildingDef) {
    def.floor = {
        ...def.floor,
        imgs: def.floor.imgs.map((i) =>
            LIT_FLOORS[i.sprite] ? { ...i, sprite: LIT_FLOORS[i.sprite], tint: 0xffffff } : i
        ),
    };
}

function prismRoofed(base: BuildingDef, roof: string, x: number, y: number, chimney?: Vec2): BuildingDef {
    if (!base) throw new Error(`prismRoofed: no stock building for ${roof}`);
    const def = util.mergeDeep({}, base) as BuildingDef;
    litFloor(def);
    def.ori = 0;
    delete def.oris;
    def.ceiling = { ...def.ceiling, imgs: [img(`prismfall3d-${roof}-0.img`, x, y, 16 / 32)] };
    // the living-room tree and the potted bushes opt out of the map's
    // replacements, so swap them here
    const swap: Record<string, string> = { tree_interior_11: "prism_tree_interior_11", bush_02: "prism_bush_02" };
    def.mapObjects = def.mapObjects.map((o) =>
        typeof o.type === "string" && swap[o.type] ? { ...o, type: swap[o.type] } : o
    );
    withYard(def);
    if (chimney) {
        def.occupiedEmitters = [
            ...(def.occupiedEmitters ?? []),
            // parented to the roof, like the stock cabin's chimney, so the smoke
            // draws above the roof instead of under it
            {
                type: "snow_chimney_smoke",
                pos: chimney,
                rot: 0,
                scale: 1,
                layer: 0,
                parentToCeiling: true,
                alwaysOn: true,
            },
        ];
    }
    return def;
}

/** a shipping container: its inside and its doors in the snow have its own colour (containers.py) */
function prismContainer(base: BuildingDef, roof: string, roofY: number, color: string, floorY: number): BuildingDef {
    const def = prismRoofed(base, roof, 0, roofY);
    def.floor = { ...def.floor, imgs: [img(`prismfall3d-container-floor-${color}-0.img`, 0, floorY, 16 / 32)] };
    return def;
}

function withYard(def: BuildingDef): BuildingDef {
    def.mapObjects = def.mapObjects.map((o) => {
        if (typeof o.type === "string") {
            return YARD[o.type] ? { ...o, type: YARD[o.type], ori: 0, inheritOri: false } : o;
        }
        // one picked at random from a weighted list
        const types = Object.entries(o.type ?? {});
        if (!types.some(([t]) => YARD[t])) return o;
        const picked: Record<string, number> = {};
        for (const [t, w] of types) picked[YARD[t] ?? t] = (picked[YARD[t] ?? t] ?? 0) + w;
        return { ...o, type: picked, ori: 0, inheritOri: false };
    });
    return def;
}

/** swap some of a building's child objects or buildings for their Prismfall versions */
function withChildren(def: BuildingDef, swap: Record<string, string>): BuildingDef {
    def.mapObjects = def.mapObjects.map((o) =>
        typeof o.type === "string" && swap[o.type] ? { ...o, type: swap[o.type] } : o
    );
    return def;
}

/** a hut with the Blender thatch roof; it keeps its own orientation */
function prismHut(base: BuildingDef): BuildingDef {
    if (!base) throw new Error("prismHut: no stock hut");
    const def = util.mergeDeep({}, base) as BuildingDef;
    litFloor(def);
    def.ceiling = { ...def.ceiling, imgs: [img("prismfall3d-hut-roof-0.img", 0, 0, 16 / 32)] };
    return withYard(def);
}

// ---------------------------------------------------------------------------
// North Pole buildings (client/art/prismfall3d/northpole.py)
// ---------------------------------------------------------------------------

function npHouse(
    name: string,
    floor: { pos: [number, number]; scale: number },
    roof: { pos: [number, number]; scale: number },
    inside: [number, number],
    color: number,
    surface: BuildingDef["floor"]["surfaces"][number]["type"],
    objects: MapObj[],
    { chimney, husky }: { chimney?: Vec2; husky?: Vec2 } = {},
): BuildingDef {
    const [ex, ey] = inside;
    return {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [{ collider: collider.createAabbExtents(v2.create(0, 0), v2.create(ex + 1, ey + 1)), color }],
        },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, 0), v2.create(ex + 4, ey + 4))],
        floor: {
            surfaces: [{ type: surface, collision: [collider.createAabbExtents(v2.create(0, 0), v2.create(ex, ey))] }],
            imgs: [img(`prismfall3d-${name}-floor-0.img`, floor.pos[0], floor.pos[1], floor.scale)],
        },
        ceiling: {
            zoomRegions: [
                {
                    zoomIn: collider.createAabbExtents(v2.create(0, 0), v2.create(ex - 0.5, ey - 0.5)),
                    zoomOut: collider.createAabbExtents(v2.create(0, 0), v2.create(ex + 0.5, ey + 0.5)),
                },
            ],
            vision: { width: 4 },
            imgs: [img(`prismfall3d-${name}-roof-0.img`, roof.pos[0], roof.pos[1], roof.scale)],
        },
        occupiedEmitters: chimney
            ? [{ type: "snow_campfire_smoke", pos: chimney, rot: 0, scale: 1, layer: 0, alwaysOn: true }]
            : [],
        mapObjects: objects,
        // (there are two of each house with a dog)
        huskySpawns: husky && [{ pos: husky, chance: 0.5 }],
    };
}

export const NorthPoleBuildingDefs: Record<string, BuildingDef> = {
    // a gingerbread cottage: iced shingles, gumdrops, candy-cane corners
    np_ginger: npHouse(
        "np-ginger",
        { pos: [0, 0], scale: 16 / 24 },
        { pos: [1.5, -1.5], scale: 0.5 },
        [8, 6],
        0xa8632f,
        "house",
        [
            ...plan("ginger"),
            obj("loot_tier_1", -2, 1.5),
            obj("loot_tier_2", 5, -3.5),
            obj("np_present_01", -5.5, -3.5),
        ],
        { chimney: v2.create(-5.4, 3.6) },
    ),
    // the elf post office: a sorting counter, pigeonholes and sacks of letters
    np_post: npHouse("np-post", { pos: [0, 0], scale: 0.8 }, { pos: [2, -2], scale: 0.8 }, [12, 9], 0x2f7d78, "house", [
        ...plan("post"),
        obj("loot_tier_2", -9.5, -6),
        obj("loot_tier_2", 8.5, -5.5),
        obj("loot_tier_1", 0, 3),
        obj("loot_tier_prism_perk", 6, 2),
        obj("np_present_02", -9.5, 3),
    ], { husky: v2.create(-15, 2) }),
    // the reindeer stables: stalls with hay along the back wall
    np_stable: npHouse(
        "np-stable",
        { pos: [0, 0], scale: 0.8 },
        { pos: [2, -2.5], scale: 0.8 },
        [14, 7],
        0x8e2a24,
        "house",
        [
            ...plan("stable"),
            obj("loot_tier_2", -3.5, 3),
            obj("loot_tier_1", 10.5, 2.5),
            obj("loot_tier_1", 0, -3),
            obj("np_present_03", -10.5, -4),
        ],
        { husky: v2.create(17, -2) },
    ),
    // Santa's Plaza: cobblestones and lights around the giant tree
    np_plaza: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [
                { collider: collider.createCircle(v2.create(0, 0), 22), color: 0x7a737c },
                { collider: collider.createCircle(v2.create(0, 0), 7), color: 0x17402c },
            ],
        },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, 0), v2.create(24, 24))],
        floor: { surfaces: [], imgs: [img("prismfall3d-np-plaza-floor-0.img", 0, 0, 1)] },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            ...plan("plaza"),
            obj("np_tree", 0, 0),
            ...[0, 60, 120, 180, 240, 300].map((deg, i) =>
                obj(`np_present_0${(i % 3) + 1}`, polar(8.5, deg + 15).x, polar(8.5, deg + 15).y)
            ),
            ...[22.5, 67.5, 112.5, 157.5, 202.5, 247.5, 292.5, 337.5].map((deg) =>
                obj("np_lamp", polar(19.5, deg).x, polar(19.5, deg).y)
            ),
            obj("loot_tier_2", 11, 11),
            obj("loot_tier_2", -11, -11),
            obj("loot_tier_prism_perk", 11, -11),
        ],
        huskySpawns: [{ pos: v2.create(-3.5, -13.5), chance: 1 }],
    },
    // the frozen pond: ice for skating, snowbanks and benches around it
    np_pond: {
        type: "building",
        ori: 0,
        terrain: { grass: true, beach: false },
        map: {
            display: true,
            shapes: [{ collider: collider.createCircle(v2.create(0, 0), 17.5), color: 0x9fd6ec }],
        },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, 0), v2.create(22, 22))],
        floor: { surfaces: [], imgs: [img("prismfall3d-np-pond-floor-0.img", 0, 0, 0.5)] },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            obj("np_ice", -6, 4),
            obj("np_ice", 7, -5),
            obj("np_ice", 2, 9),
            obj("np_bench", 0, -21),
            obj("np_bench", 0, 21),
            obj("loot_tier_2", 0, 0),
            obj("loot_tier_1", -9, -8),
        ],
        huskySpawns: [{ pos: v2.create(4.5, -20.5), chance: 1 }],
    },
};
