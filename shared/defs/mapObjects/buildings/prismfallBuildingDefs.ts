import { collider } from "../../../utils/collider.ts";
import { v2, type Vec2 } from "../../../utils/v2.ts";
import type { BuildingDef } from "./buildingDefs.ts";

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
        out.push(obj("crate_gift_01", p.x, p.y, 0.85));
    }
    return out;
}

export const PrismfallBuildingDefs: Record<string, BuildingDef> = {
    prism_heart: {
        type: "building",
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
            imgs: [{ sprite: "prismfall-heart-floor.img", scale: 1, alpha: 1, tint: 0xffffff }],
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
            imgs: [{ sprite: "prismfall-quarry-floor.img", scale: 1, alpha: 1, tint: 0xffffff }],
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
            obj("crate_01x", 16, -13),
            obj("crate_gift_02", -3, 10, 0.85),
            obj("lamp_holiday_01", -22, 22),
            obj("lamp_holiday_01", 33, -24),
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
            imgs: [{ sprite: "prismfall-hollows-floor.img", scale: 1, alpha: 1, tint: 0xffffff }],
        },
        ceiling: {
            zoomRegions: [
                {
                    zoomIn: collider.createAabbExtents(v2.create(0, 0), v2.create(26, 20)),
                    zoomOut: collider.createAabbExtents(v2.create(0, 0), v2.create(28.5, 22.5)),
                },
            ],
            vision: { width: 6 },
            imgs: [{ sprite: "prismfall-hollows-ceiling.img", scale: 1, alpha: 1, tint: 0xffffff }],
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
            obj("crate_gift_03", 4, -10, 0.85),
            obj("crate_01x", -11, -14),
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
            imgs: [{ sprite: "prismfall-orrery-floor.img", scale: 1, alpha: 1, tint: 0xffffff }],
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
            obj("crate_gift_01", 8, 7, 0.8),
            obj("lamp_holiday_01", -17, 5),
            obj("lamp_holiday_01", -17, -5),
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
                { sprite: "prismfall-crossing-floor.img", scale: 2, alpha: 1, tint: 0xffffff },
                { sprite: "prismfall-span.img", scale: 0.5, alpha: 1, tint: 0xffffff },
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
            obj("lamp_holiday_01", -8, 13),
            obj("lamp_holiday_01", 8, 13),
            obj("lamp_holiday_01", -8, -13),
            obj("lamp_holiday_01", 8, -13),
            obj("crate_01x", -76, 11),
            obj("loot_tier_1", 60, -12),
            obj("loot_tier_1", -60, 12),
            obj("crate_gift_02", -20, -13, 0.85),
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
            imgs: [{ sprite: "prismfall-station-ceiling.img", scale: 0.5, alpha: 1, tint: 0xffffff }],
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
            obj("crate_01x", 5, 3, 0.8),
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
            imgs: [{ sprite: "prismfall-village-floor.img", scale: 1, alpha: 1, tint: 0xffffff }],
        },
        ceiling: { zoomRegions: [], imgs: [] },
        mapObjects: [
            obj("house_red_01x", -26, 19),
            obj("house_red_02x", 25, 19),
            obj("shack_01x", -30, -24),
            obj("shack_01x", 30, -24),
            obj("tree_holiday_giant", 0, -27),
            obj("crate_gift_01", -6, -20, 0.85),
            obj("crate_gift_02", 6, -20, 0.85),
            obj("crate_gift_03", -7, -34, 0.85),
            obj("crate_gift_01", 7, -34, 0.85),
            obj("lamp_holiday_01", 39, 2.8),
            obj("lamp_holiday_01", 21, -5.8),
            obj("lamp_holiday_01", 6, 1.3),
            obj("lamp_holiday_01", -7, -7.3),
            obj("lamp_holiday_01", -22, -0.7),
            obj("lamp_holiday_01", -40, -9.1),
            obj("prism_fence", 0, 31),
            obj("prism_fence", 42, -12),
            obj("prism_fence", -42, -14),
            obj("prism_crystal_obsidian_01", -45, 10),
            obj("prism_crystal_obsidian_01", 45, 8),
            obj("prism_crystal_obsidian_01", -14, -34),
            obj("loot_tier_1", 0, -5),
            obj("loot_tier_prism_perk", 2, -8),
        ],
    },

    // ---------- candy-cane arches over the paths ----------
    prism_candy_arch: candyArch(false),
    prism_candy_arch_v: candyArch(true),
};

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
                    sprite: vertical ? "prismfall-candy-arch-v.img" : "prismfall-candy-arch.img",
                    scale: 0.7,
                    alpha: 0.95,
                    tint: 0xffffff,
                },
            ],
        },
        mapObjects: [obj("prism_arch_post", a.x, a.y), obj("prism_arch_post", -a.x, -a.y)],
    };
}
