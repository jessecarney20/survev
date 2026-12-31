import { collider } from "../../../utils/collider.ts";
import { IceWallConfig } from "../../../utils/iceWall.ts";
import { type DeepPartial, util } from "../../../utils/util.ts";
import { v2 } from "../../../utils/v2.ts";
import { PRISM_BOX_SIZES } from "../buildings/prismfallPlans.ts";
import { autoLoot, tierLoot } from "../mapObjectHelpers.ts";
import { CrateDefs } from "./crateDefs.ts";
import { FurnitureDefs } from "./furnitureDefs.ts";
import { InteractableDefs } from "./interactableDefs.ts";
import { MapObstacleDefs } from "./mapObstacleDefs.ts";
import type { ObstacleDef } from "./obstacleDefs.ts";
import { bands3d, remains3d } from "./render3d.ts";

//
// Prismfall obstacles. Collision always covers the solid base of a crystal
// (its rock), never the decorative tips, so tips never act as invisible walls.
// Sprites are lit from the top-left and cast shadows to the bottom-right;
// none of them rotate, so every shadow on the island falls the same way.
//

/** a stock obstacle (gameplay, loot, sounds) drawn with a Blender render instead */
function render3d(
    base: ObstacleDef,
    name: string,
    pixelsPerUnit: number,
    parallax: number,
    overrides: DeepPartial<ObstacleDef> = {},
): ObstacleDef {
    const def = util.mergeDeep({}, base, overrides) as ObstacleDef;
    def.img = {
        ...def.img,
        sprite: `prismfall3d-${name}-0.img`,
        scale: 16 / pixelsPerUnit,
        tint: 0xffffff,
        mirrorX: false,
        mirrorY: false,
        // very tall renders sway less than their true height would make them
        bands: bands3d(name).map((band) => ({ ...band, height: band.height * parallax })),
    };
    return def;
}

/** and what it leaves behind when it breaks: a render as well, `size` times as large as it was made */
function broken(def: ObstacleDef, name: string, size = 1): ObstacleDef {
    const left = remains3d(name, def.scale.destroy);
    def.img = { ...def.img, ...left, residueScale: left.residueScale * size };
    return def;
}

function withGlow(def: ObstacleDef, glow: NonNullable<ObstacleDef["img"]["glow"]>): ObstacleDef {
    def.img.glow = glow;
    return def;
}

function createCrystal(overrides: DeepPartial<ObstacleDef>): ObstacleDef {
    const baseDef: ObstacleDef = {
        type: "obstacle",
        scale: { createMin: 1, createMax: 1, destroy: 0.6 },
        collision: collider.createCircle(v2.create(0, 0), 1.5),
        height: 10,
        collidable: true,
        destructible: true,
        health: 260,
        reflectBullets: false,
        hitParticle: "glassChip",
        explodeParticle: "glassPlank",
        loot: [],
        map: { display: true, color: 0x8a55e6, scale: 1 },
        terrain: { grass: true, beach: true },
        img: {
            sprite: "prismfall3d-crystal-violet-0.img",
            residue: "none",
            scale: 0.5,
            alpha: 1,
            tint: 0xffffff,
            zIdx: 11,
        },
        sound: {
            bullet: "glass_bullet",
            punch: "glass_bullet",
            explode: "window_break_01",
            enter: "none",
        },
    };
    return util.mergeDeep(baseDef, overrides);
}

/** one block of an Ice Wall: server/src/game/iceWall.ts makes it grow, stand and melt */
function createIceWall(shape: number): ObstacleDef {
    const name = `ice-wall-${shape}`;
    const def = render3d(
        createCrystal({
            scale: { destroy: 1 },
            collision: collider.createCircle(v2.create(0, 0), IceWallConfig.rad),
            health: 240,
            hitParticle: "iceChip",
            explodeParticle: "iceShard",
            map: { display: false },
            sound: { explode: "ice_shatter_01" },
        }),
        name,
        32,
        1.05,
    );
    def.img.cracks = [`prismfall3d-${name}-crack-1.img`, `prismfall3d-${name}-crack-2.img`];
    def.img.rises = true;
    return def;
}

/** an invisible stone collider, for building walls drawn into floor art */
function createSolid(rad: number): ObstacleDef {
    return {
        type: "obstacle",
        scale: { createMin: 1, createMax: 1, destroy: 1 },
        collision: collider.createCircle(v2.create(0, 0), rad),
        height: 10,
        collidable: true,
        destructible: false,
        health: 1000,
        reflectBullets: false,
        hitParticle: "rockChip",
        explodeParticle: "rockBreak",
        loot: [],
        map: { display: false },
        terrain: { grass: true, beach: true },
        img: { sprite: "none", scale: 1, alpha: 1, tint: 0xffffff, zIdx: 10 },
        sound: {
            bullet: "stone_bullet",
            punch: "stone_bullet",
            explode: "stone_break_01",
            enter: "none",
        },
    };
}

/** light only: no collision, drawn under players so moving players stay easy to see */
function createLight(glow: NonNullable<ObstacleDef["img"]["glow"]>): ObstacleDef {
    return {
        type: "obstacle",
        scale: { createMin: 1, createMax: 1, destroy: 1 },
        collision: collider.createCircle(v2.create(0, 0), 0.1),
        height: 0,
        collidable: false,
        destructible: false,
        health: 1000,
        reflectBullets: false,
        hitParticle: "rockChip",
        explodeParticle: "rockBreak",
        loot: [],
        map: { display: false },
        terrain: { grass: true, beach: true },
        img: { sprite: "none", scale: 1, alpha: 1, tint: 0xffffff, zIdx: 9, glow },
        sound: { bullet: "none", punch: "none", explode: "none", enter: "none" },
    };
}

/** an invisible box wall, for cave and station walls drawn into roof art */
function createSolidBox(ex: number, ey: number): ObstacleDef {
    const def = createSolid(1);
    def.collision = collider.createAabbExtents(v2.create(0, 0), v2.create(ex, ey));
    def.isWall = true;
    return def;
}

const crackGlow = (n: number, delay: number) =>
    createLight({
        sprite: `prismfall-heart-cracks-${n}.img`,
        scale: 2,
        alpha: 0.18,
        tint: 0xaef6ff,
        wave: { period: 7, delay },
    });

export const PrismfallObstacleDefs: Record<string, ObstacleDef> = {
    // --- The Heart ---
    prism_shell_col: createSolid(2.6),
    prism_solid_2: createSolid(2),
    prism_solid_3: createSolid(3),
    prism_shell_chunk_01: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 2.1),
        hitParticle: "rockChip",
        map: { color: 0x2b2c33 },
        img: { sprite: "prismfall3d-chunk-01-0.img", scale: 0.5, bands: bands3d("chunk-01") },
        sound: { bullet: "stone_bullet", punch: "stone_bullet" },
    }),
    prism_shell_chunk_02: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 2.1),
        hitParticle: "rockChip",
        map: { color: 0x2b2c33 },
        img: { sprite: "prismfall3d-chunk-02-0.img", scale: 0.5, bands: bands3d("chunk-02") },
        sound: { bullet: "stone_bullet", punch: "stone_bullet" },
    }),
    prism_heart_spire: createCrystal({
        hitParticle: "turquoiseChip",
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 1.9),
        map: { display: true, color: 0x6fe0d4, scale: 1.5 },
        img: {
            sprite: "prismfall3d-spire-0.img",
            scale: 16 / 24,
            zIdx: 12,
            bands: bands3d("spire"),
            glow: { sprite: "prismfall-glow.img", scale: 1.6, alpha: 0.28, tint: 0x9ff7ef, pulse: 0.5 },
        },
    }),
    prism_heart_core: createLight({ sprite: "prismfall-glow.img", scale: 3, alpha: 0.3, tint: 0xe8fbff, pulse: 0.6 }),
    prism_heart_crack_1: crackGlow(1, 0),
    prism_heart_crack_2: crackGlow(2, 0.45),
    prism_heart_crack_3: crackGlow(3, 0.9),
    prism_heart_crack_4: crackGlow(4, 1.35),

    // --- walls (drawn into roof art) ---
    prism_cave_wall_n: createSolidBox(28.5, 1.25),
    prism_cave_wall_s: createSolidBox(12.25, 1.25),
    prism_cave_wall_e: createSolidBox(1.25, 20),
    prism_cave_wall_w: createSolidBox(1.25, 8),
    prism_station_wall_h3: createSolidBox(3, 0.4),
    prism_station_wall_h8: createSolidBox(8, 0.4),
    prism_station_wall_v6: createSolidBox(0.4, 6),
    prism_station_wall_v2: createSolidBox(0.4, 2),
    prism_arch_post: createSolid(0.7),

    // --- landmark props ---
    prism_crane: createCrystal({
        destructible: false,
        // collision is the timber base only; the boom swings over the quarry pit
        collision: collider.createAabbExtents(v2.create(-3.78, -4.2), v2.create(2.25, 2.25)),
        hitParticle: "woodChip",
        explodeParticle: "woodPlank",
        map: { display: true, color: 0x7a4e26, scale: 1 },
        img: { sprite: "prismfall-crane.img", scale: 0.75, zIdx: 13 },
        sound: { bullet: "wood_prop_bullet", punch: "wood_prop_bullet", explode: "wall_break_01" },
    }),
    prism_shed: createCrystal({
        destructible: false,
        collision: collider.createAabbExtents(v2.create(0, 0), v2.create(2.5, 2)),
        hitParticle: "woodChip",
        explodeParticle: "woodPlank",
        map: { display: true, color: 0x7a4e26, scale: 1 },
        img: { sprite: "prismfall-shed.img", scale: 0.5 },
        sound: { bullet: "wood_prop_bullet", punch: "wood_prop_bullet", explode: "wall_break_01" },
    }),
    prism_cutblock: createCrystal({
        hitParticle: "iceChip",
        explodeParticle: "iceShard",
        health: 300,
        collision: collider.createAabbExtents(v2.create(0.06, 0.25), v2.create(1.5, 1.2)),
        map: { color: 0xa5ecf5 },
        img: { sprite: "prismfall3d-cutblock-0.img", scale: 0.5 },
    }),
    prism_orrery_core: createCrystal({
        hitParticle: "violetChip",
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 2.5),
        map: { display: true, color: 0xa660e8, scale: 1 },
        img: {
            sprite: "prismfall3d-orrery-core-0.img",
            scale: 0.5,
            bands: bands3d("orrery-core"),
            zIdx: 12,
            glow: { sprite: "prismfall-glow.img", scale: 1.8, alpha: 0.3, tint: 0xd9b8ff, pulse: 0.8 },
        },
    }),
    prism_orrery_post: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 0.7),
        hitParticle: "goldChip",
        map: { display: false },
        img: { sprite: "prismfall3d-orrery-post-0.img", scale: 0.5, bands: bands3d("orrery-post") },
        sound: { bullet: "barrel_bullet", punch: "barrel_bullet" },
    }),
    prism_span_post: createCrystal({
        hitParticle: "violetChip",
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 0.95),
        map: { display: false },
        img: {
            sprite: "prismfall3d-span-post-0.img",
            scale: 0.5,
            bands: bands3d("span-post"),
            zIdx: 12,
            glow: { sprite: "prismfall-glow.img", scale: 0.7, alpha: 0.3, tint: 0xc9a2ff, pulse: 1.1 },
        },
    }),
    prism_fence: broken(
        createCrystal({
            health: 120,
            collision: collider.createAabbExtents(v2.create(0, 0), v2.create(3.7, 0.4)),
            hitParticle: "woodChip",
            explodeParticle: "woodPlank",
            map: { display: false },
            img: { sprite: "prismfall3d-fence-0.img", scale: 0.5 },
            sound: { bullet: "wood_prop_bullet", punch: "wood_prop_bullet", explode: "wall_break_01" },
        }),
        "rubble-fence",
    ),
    prism_crystal_obsidian_01: broken(
        createCrystal({
            collision: collider.createCircle(v2.create(0, 0), 1.5),
            hitParticle: "obsidianChip",
            explodeParticle: "obsidianBreak",
            map: { color: 0x2e303b },
            img: { sprite: "prismfall3d-crystal-obsidian-0.img", bands: bands3d("crystal-obsidian") },
        }),
        "rubble-crystal-obsidian",
    ),

    // --- crystals around the island ---
    prism_crystal_cyan_01: broken(
        createCrystal({
            hitParticle: "cyanChip",
            explodeParticle: "cyanBreak",
            collision: collider.createCircle(v2.create(0, 0), 1.5),
            map: { color: 0xa5ecf5 },
            img: { sprite: "prismfall3d-crystal-cyan-0.img", bands: bands3d("crystal-cyan") },
        }),
        "rubble-crystal-cyan",
    ),
    prism_crystal_violet_01: broken(
        createCrystal({
            hitParticle: "violetChip",
            explodeParticle: "violetBreak",
            collision: collider.createCircle(v2.create(0, 0), 1.5),
            map: { color: 0x8a55e6 },
            img: { sprite: "prismfall3d-crystal-violet-0.img", bands: bands3d("crystal-violet") },
        }),
        "rubble-crystal-violet",
    ),
    prism_crystal_turquoise_01: broken(
        createCrystal({
            hitParticle: "turquoiseChip",
            explodeParticle: "turquoiseBreak",
            collision: collider.createCircle(v2.create(0, 0), 1.5),
            map: { color: 0x6fe0d4 },
            img: { sprite: "prismfall3d-crystal-turquoise-0.img", bands: bands3d("crystal-turquoise") },
        }),
        "rubble-crystal-turquoise",
    ),

    // --- giant formations: the island's silhouette. Collision is the rock base only. ---
    prism_formation_cyan: createCrystal({
        hitParticle: "cyanChip",
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 6.4),
        map: { display: true, color: 0xa5ecf5, scale: 1.2 },
        img: { sprite: "prismfall3d-formation-cyan-0.img", scale: 0.8, zIdx: 12, bands: bands3d("formation-cyan") },
    }),
    prism_formation_violet: createCrystal({
        hitParticle: "violetChip",
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 6.4),
        map: { display: true, color: 0xa660e8, scale: 1.2 },
        img: { sprite: "prismfall3d-formation-violet-0.img", scale: 0.8, zIdx: 12, bands: bands3d("formation-violet") },
    }),
    prism_formation_turquoise: createCrystal({
        hitParticle: "turquoiseChip",
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 6.4),
        map: { display: true, color: 0x6fe0d4, scale: 1.2 },
        img: {
            sprite: "prismfall3d-formation-turquoise-0.img",
            scale: 0.8,
            zIdx: 12,
            bands: bands3d("formation-turquoise"),
        },
    }),
    prism_formation_obsidian: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 6.4),
        hitParticle: "obsidianChip",
        map: { display: true, color: 0x2e303b, scale: 1.2 },
        img: {
            sprite: "prismfall3d-formation-obsidian-0.img",
            scale: 0.8,
            zIdx: 12,
            bands: bands3d("formation-obsidian"),
        },
    }),

    // --- 3D snowy pines and boulders (the island's trees and rocks) ---
    // the pine kit (client/art/prismfall3d/pines.py): ordinary pines frame the routes,
    // decorated ones gather at destinations
    prism_pine_01: createPine("pine-01", 1),
    prism_pine_02: createPine("pine-02", 0.85),
    prism_pine_03: createPine("pine-03", 0.95),
    prism_pine_deco: createPine("pine-deco", 1, 0x3d6b4c),
    // fairy-light pines out in the open, in place of the flat holiday trees
    prism_pine_lit: withGlow(createPine("pine-lit", 1.3, 0x2c5a33), {
        sprite: "map-holiday-glow-01.img",
        scale: 1.0,
        alpha: 0.18,
        tint: 0xffc56e,
        pulse: 1.2,
    }),
    // the giant gift tree (shoot it for presents), now from the same pine kit
    prism_tree_giant: broken(render3d(MapObstacleDefs.tree_holiday_giant, "pine-giant", 24, 0.75), "stump", 2),
    // snowy juniper shrubs to hide in, in place of the flat bushes
    prism_shrub: render3d(MapObstacleDefs.bush_01x, "shrub", 32, 1, {
        map: { color: 0x2f5a45 },
        img: { residue: "prismfall3d-shrub-rubble-0.img" },
    }),
    // survev's stock props in the Prismfall style (client/art/prismfall3d/stock3d.py),
    // keeping their collision, health, loot and explosions
    prism_peppermint_barrel: render3d(MapObstacleDefs.barrel_holiday_01, "peppermint-barrel", 32, 1),
    prism_steel_drum: render3d(MapObstacleDefs.barrel_01, "steel-drum", 32, 1),
    prism_crate_wood: broken(render3d(CrateDefs.crate_01x, "crate-wood", 32, 1), "rubble-crate"),
    prism_crate_strong: broken(render3d(CrateDefs.crate_02x, "crate-strong", 32, 1), "rubble-crate-strong"),
    prism_crate_ammo: broken(render3d(CrateDefs.crate_03, "crate-ammo", 32, 1), "rubble-crate-ammo"),
    prism_crate_snowball: broken(
        render3d(CrateDefs.crate_03x, "crate-snowball", 32, 1, { hitParticle: "iceChip", explodeParticle: "iceShard" }),
        "rubble-crate-snowball",
    ),
    // what is inside the presents of a supply drop (airdrop_crate_holiday_01 and _02 in crateDefs.ts)
    prism_cargo_01: broken(render3d(CrateDefs.crate_10, "supply-cargo", 32, 1), "supply-rubble"),
    prism_cargo_02: broken(render3d(CrateDefs.crate_11, "supply-cargo-gold", 32, 1), "supply-rubble-gold"),
    // the Legendary Drop (circle 2 on Prismfall), rendered in Blender (stock3d.py): it
    // lands locked, opens like any supply crate, and breaks open for the best loot in the match
    prism_airdrop_legendary: render3d(CrateDefs.airdrop_crate_holiday_01, "crate-legendary", 32, 1, {
        destroyType: "prism_crate_legendary",
        button: {
            useImg: "prismfall3d-crate-legendary-open-0.img",
            useBands: bands3d("crate-legendary-open"),
        },
        explodeParticle: "airdropCrate02x",
    }),
    prism_crate_legendary: broken(
        render3d(CrateDefs.crate_11, "crate-legendary-open", 32, 1, {
            loot: [
                tierLoot("tier_prismfall_legendary", 1, 1),
                autoLoot("helmet03", 1),
                autoLoot("chest03", 1),
                autoLoot("backpack03", 1),
                autoLoot("8xscope", 1),
                tierLoot("tier_prismfall_perks", 1, 1),
                tierLoot("tier_medical", 3, 3),
                tierLoot("tier_airdrop_ammo", 4, 4),
                tierLoot("tier_airdrop_throwables", 2, 2),
            ],
        }),
        "rubble-legendary",
    ),
    prism_gift_blue: broken(render3d(CrateDefs.crate_gift_03, "gift-blue", 32, 1), "rubble-gift-blue", 1.35),
    prism_silo: render3d(MapObstacleDefs.silo_01, "silo", 32, 1),
    // furniture in the stock buildings (client/art/prismfall3d/furniture.py), lit from
    // above so it can turn with a floor plan; swapped in by the map's spawnReplacements
    prism_drawers_01: broken(render3d(FurnitureDefs.drawers_01, "furn-drawers", 32, 1), "rubble-furniture"),
    prism_stand_01: broken(render3d(FurnitureDefs.stand_01, "furn-stand", 32, 1), "rubble-furniture", 0.72),
    prism_table_01x: broken(render3d(FurnitureDefs.table_01x, "furn-table", 32, 1), "rubble-furniture"),
    prism_toilet_01: broken(render3d(FurnitureDefs.toilet_01, "furn-toilet", 32, 1), "rubble-china"),
    prism_toilet_02: broken(render3d(FurnitureDefs.toilet_02, "furn-toilet", 32, 1), "rubble-china"),
    prism_oven_01: broken(render3d(FurnitureDefs.oven_01, "furn-oven", 32, 1), "rubble-oven"),
    prism_refrigerator_01: render3d(FurnitureDefs.refrigerator_01, "furn-fridge", 32, 1),
    prism_bookshelf_01: broken(render3d(FurnitureDefs.bookshelf_01, "furn-bookshelf", 32, 1), "rubble-furniture"),
    // the loot variants share the same pieces (same size, their own loot)
    prism_drawers_02: broken(render3d(FurnitureDefs.drawers_02, "furn-drawers", 32, 1), "rubble-furniture"),
    prism_bookshelf_02: broken(render3d(FurnitureDefs.bookshelf_02, "furn-bookshelf", 32, 1), "rubble-furniture"),
    prism_couch_01: broken(render3d(FurnitureDefs.couch_01, "furn-couch", 32, 1), "rubble-couch"),
    prism_pot_01: broken(render3d(FurnitureDefs.pot_01, "furn-pot", 32, 1), "rubble-pot"),
    prism_tree_interior_11: broken(
        render3d(MapObstacleDefs.tree_interior_11, "furn-tree-indoor", 32, 1),
        "rubble-tree-indoor",
    ),
    prism_woodpile_03: broken(render3d(MapObstacleDefs.woodpile_03, "furn-woodpile", 32, 1), "rubble-logs"),
    // the police station and the bank (furniture.py, round 10), swapped in by the
    // map's spawnReplacements; lit from above, so they turn with the floor plan
    prism_locker_01: broken(render3d(FurnitureDefs.locker_01, "furn-locker", 32, 1), "rubble-locker"),
    prism_locker_02: broken(render3d(FurnitureDefs.locker_02, "furn-locker-gold", 32, 1), "rubble-locker"),
    prism_toilet_03: broken(render3d(FurnitureDefs.toilet_03, "furn-toilet-steel", 32, 1), "rubble-china-steel"),
    prism_toilet_04: broken(render3d(FurnitureDefs.toilet_04, "furn-toilet-stash", 32, 1), "rubble-china-steel"),
    prism_vending_01: broken(render3d(FurnitureDefs.vending_01, "furn-vending", 32, 1), "rubble-vending"),
    prism_control_panel_01: broken(
        render3d(InteractableDefs.control_panel_01, "furn-console", 32, 1, {
            // pressed, its red button goes dark
            button: {
                useImg: "prismfall3d-furn-console-used-0.img",
                useBands: bands3d("furn-console-used"),
            },
        }),
        "rubble-console",
    ),
    prism_crate_06: broken(render3d(CrateDefs.crate_06, "furn-crate-police", 32, 1), "rubble-furniture", 0.85),
    prism_fire_ext_01: broken(render3d(FurnitureDefs.fire_ext_01, "furn-extinguisher", 32, 1), "rubble-extinguisher"),
    prism_sandbags_01: render3d(MapObstacleDefs.sandbags_01, "furn-sandbags", 32, 1),
    prism_deposit_box_01: broken(render3d(FurnitureDefs.deposit_box_01, "furn-deposit", 32, 1), "rubble-deposit"),
    prism_deposit_box_02: broken(render3d(FurnitureDefs.deposit_box_02, "furn-deposit-gold", 32, 1), "rubble-deposit"),
    prism_crate_05: render3d(CrateDefs.crate_05, "furn-gold-crate", 32, 1),
    // the small fruiting trees at camps keep their loot, drawn as the juniper
    prism_tree_02: render3d(MapObstacleDefs.tree_02, "shrub", 32, 1, {
        map: { color: 0x2f5a45 },
        img: { residue: "prismfall3d-shrub-rubble-0.img" },
    }),
    prism_tree_02h: render3d(MapObstacleDefs.tree_02h, "shrub", 32, 1, {
        map: { color: 0x2f5a45 },
        img: { residue: "prismfall3d-shrub-rubble-0.img" },
    }),
    // round 8 (stock3d.py): Santa's sleigh full of presents, the camps' fire and the
    // pirate chest, each with the stock object's collision, loot and sounds
    prism_sleigh: render3d(CrateDefs.sleigh_crate_01, "sleigh", 32, 1, {
        scale: { destroy: 0.85 },
        explodeParticle: ["redPlank", "giftBreak"],
        img: { residue: "prismfall3d-sleigh-empty-0.img" },
    }),
    // (no glow sprite: on bright snow it reads as a grey disk; the embers glow in the render)
    prism_campfire: render3d(MapObstacleDefs.campfire_01, "campfire", 32, 1, {
        // the stock fire is drawn at half size; the render is already to scale
        scale: { createMin: 1, createMax: 1, destroy: 0.8 },
        collision: collider.createCircle(v2.create(0, 0), 1.375),
    }),
    prism_pirate_chest: broken(render3d(CrateDefs.chest_01, "chest", 32, 1), "rubble-chest"),
    // the potted bushes in houses and barns: the juniper, without snow
    prism_bush_02: render3d(MapObstacleDefs.bush_02, "shrub-indoor", 32, 1, {
        map: { color: 0x2f5a45 },
        img: { residue: "prismfall3d-shrub-rubble-0.img" },
    }),
    prism_table_03x: broken(render3d(FurnitureDefs.table_03x, "furn-table-round", 32, 1), "rubble-furniture"),
    // the leaf-pile bush (cache_06, it hides loot): the juniper with red poinsettias, so it
    // still stands out from ordinary bushes as the stock one does
    prism_bush_07x: render3d(MapObstacleDefs.bush_07x, "shrub-poinsettia", 32, 1, {
        map: { color: 0x2f5a45 },
        img: { residue: "prismfall3d-shrub-rubble-0.img" },
    }),
    prism_rock_01: createRock("rock-01", 1.9),
    prism_rock_02: createRock("rock-02", 1.5),

    // --- Starfall Crater and Frostbite Outpost ---
    prism_meteor: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 3.0),
        hitParticle: "obsidianChip",
        map: { display: true, color: 0x2a2233, scale: 1.2 },
        img: {
            sprite: "prismfall3d-meteor-0.img",
            scale: 0.5,
            zIdx: 12,
            bands: bands3d("meteor"),
            glow: { sprite: "prismfall-glow.img", scale: 2.2, alpha: 0.3, tint: 0xb69cff, pulse: 0.7 },
        },
        sound: { bullet: "stone_bullet", punch: "stone_bullet" },
    }),
    prism_mast: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 1.1),
        hitParticle: "barrelChip",
        map: { display: true, color: 0xc62828, scale: 1 },
        img: {
            sprite: "prismfall3d-mast-0.img",
            scale: 16 / 24,
            zIdx: 12,
            bands: bands3d("mast"),
        },
        sound: { bullet: "barrel_bullet", punch: "barrel_bullet", explode: "barrel_break_01" },
    }),

    // --- walls and solid props of the 3D buildings (see client/art/prismfall3d/plans.py) ---
    ...Object.fromEntries(Object.entries(PRISM_BOX_SIZES).map(([type, [ex, ey]]) => [type, createSolidBox(ex, ey)])),
};

/** a Blender-rendered snowy pine: trunk collision, boughs drawn over players like other trees */
/** a pine from the Blender pine kit, rendered at 32 px per unit */
function createPine(name: string, size: number, mapColor = 0x2f5a45): ObstacleDef {
    return {
        type: "obstacle",
        scale: { createMin: 0.9, createMax: 1.1, destroy: 0.5 },
        collision: collider.createCircle(v2.create(0, 0), 1.0 * size),
        height: 10,
        collidable: true,
        destructible: true,
        health: 175,
        hitParticle: "woodChip",
        explodeParticle: "woodLog",
        reflectBullets: false,
        isTree: true,
        loot: [],
        map: { display: true, color: mapColor, scale: 2.5 * size },
        terrain: { grass: true, beach: false },
        img: {
            sprite: `prismfall3d-${name}-0.img`,
            residue: "prismfall3d-stump-0.img", // a sawn 3D stump with roots
            scale: 16 / 32,
            alpha: 1,
            tint: 0xffffff,
            zIdx: 800,
            bands: bands3d(name),
        },
        sound: {
            bullet: "tree_bullet",
            punch: "tree_bullet",
            explode: "tree_break_01",
            enter: "none",
        },
    };
}

/** a Blender-rendered boulder with snow on top */
function createRock(name: string, rad: number): ObstacleDef {
    return {
        type: "obstacle",
        scale: { createMin: 0.85, createMax: 1.1, destroy: 0.5 },
        collision: collider.createCircle(v2.create(0, 0), rad),
        height: 0.5,
        collidable: true,
        destructible: true,
        health: 250,
        hitParticle: "rockChip",
        explodeParticle: "rockBreak",
        reflectBullets: true,
        loot: [],
        map: { display: true, color: 0x6b7180, scale: 1 },
        terrain: { grass: true, beach: true },
        img: {
            sprite: `prismfall3d-${name}-0.img`,
            residue: "prismfall3d-rock-rubble-0.img", // broken 3D chunks
            scale: 0.5,
            alpha: 1,
            tint: 0xffffff,
            zIdx: 10,
        },
        sound: {
            bullet: "stone_bullet",
            punch: "stone_bullet",
            explode: "stone_break_01",
            enter: "none",
        },
    };
}

// ---------------------------------------------------------------------------
// North Pole: every object has a new Blender-rendered look
// (client/art/prismfall3d/northpole.py). Each takes its behaviour (health,
// loot, sounds) from the game object it replaces.
// ---------------------------------------------------------------------------

function npObject(
    base: ObstacleDef,
    name: string,
    pixelsPerUnit: number,
    collision: ObstacleDef["collision"],
    overrides: DeepPartial<ObstacleDef> = {},
): ObstacleDef {
    const def = util.mergeDeep({}, base, overrides) as ObstacleDef;
    def.collision = collision;
    def.scale = { createMin: 1, createMax: 1, destroy: base.scale.destroy };
    def.img = {
        ...def.img,
        sprite: `prismfall3d-${name}-0.img`,
        scale: 16 / pixelsPerUnit,
        tint: 0xffffff,
        mirrorX: false,
        mirrorY: false,
        bands: bands3d(name),
    };
    return def;
}

const circle = (r: number) => collider.createCircle(v2.create(0, 0), r);
const glass = { bullet: "glass_bullet", punch: "glass_bullet", explode: "window_break_01" };

export const NorthPoleObstacleDefs: Record<string, ObstacleDef> = {
    np_candycane: broken(npObject(MapObstacleDefs.candycane_01, "np-candycane", 32, circle(0.45)), "rubble-candycane"),
    np_snowman: broken(npObject(MapObstacleDefs.snowman_01, "np-snowman", 32, circle(1.15)), "rubble-snowman"),
    np_present_01: broken(
        npObject(
            CrateDefs.crate_gift_01,
            "np-present-01",
            32,
            collider.createAabbExtents(v2.create(0, 0), v2.create(1.15, 1.15)),
            { sound: { explode: "gift_open_01" } },
        ),
        "rubble-gift-red",
    ),
    np_present_02: broken(
        npObject(
            CrateDefs.crate_gift_02,
            "np-present-02",
            32,
            collider.createAabbExtents(v2.create(0, 0), v2.create(1.15, 1.15)),
            { sound: { explode: "gift_open_01" } },
        ),
        "rubble-gift-green",
    ),
    np_present_03: broken(
        npObject(
            CrateDefs.crate_gift_01,
            "np-present-03",
            32,
            collider.createAabbExtents(v2.create(0, 0), v2.create(1.15, 1.15)),
            { sound: { explode: "gift_open_01" } },
        ),
        "rubble-gift-blue",
    ),
    np_ornament_01: broken(
        npObject(CrateDefs.crate_gift_02, "np-ornament-01", 32, circle(1.05), {
            hitParticle: "ornamentRedChip",
            explodeParticle: "ornamentRedBreak",
            sound: glass,
        }),
        "rubble-ornament-red",
    ),
    np_ornament_02: broken(
        npObject(CrateDefs.crate_gift_01, "np-ornament-02", 32, circle(1.05), {
            hitParticle: "ornamentGoldChip",
            explodeParticle: "ornamentGoldBreak",
            sound: glass,
        }),
        "rubble-ornament-gold",
    ),
    np_crate: broken(
        npObject(
            CrateDefs.mil_crate_04,
            "np-crate",
            32,
            collider.createAabbExtents(v2.create(0, 0), v2.create(1.15, 1.15)),
            { loot: [tierLoot("tier_guns", 1, 1), tierLoot("tier_throwables", 1, 2), tierLoot("tier_medical", 1, 1)] },
        ),
        "rubble-crate-ammo",
        0.8,
    ),
    np_ice: broken(
        npObject(MapObstacleDefs.stone_01, "np-ice", 32, circle(1.35), {
            hitParticle: "iceChip",
            explodeParticle: "iceShard",
            sound: glass,
        }),
        "rubble-ice",
    ),
    // (shoot it, and it goes dark)
    np_lamp: broken(
        npObject(MapObstacleDefs.lamp_holiday_01, "np-lamp", 32, circle(0.4), {
            destructible: true,
            health: 90,
            explodeParticle: "windowBreak",
            sound: { explode: "window_break_01" },
            img: { glow: { sprite: "prismfall-glow.img", scale: 1.3, alpha: 0.35, tint: 0xffcf86, pulse: 0 } },
        }),
        "rubble-lamp",
    ),
    np_bench: broken(
        npObject(
            MapObstacleDefs.stone_01,
            "np-bench",
            32,
            collider.createAabbExtents(v2.create(0, 0), v2.create(1.75, 0.55)),
            {
                height: 0.5,
                hitParticle: "woodChip",
                explodeParticle: "woodPlank",
                sound: { bullet: "wood_prop_bullet", punch: "wood_prop_bullet", explode: "wall_break_01" },
            },
        ),
        "rubble-bench",
    ),
    // the giant tree in Santa's Plaza: shoot it for a pile of presents
    // the plaza trees share the giant gift tree from the pine kit
    np_tree: {
        ...broken(render3d(MapObstacleDefs.tree_holiday_giant, "pine-giant", 24, 0.75), "stump", 2),
        collision: circle(1.6),
    },
    ice_wall_1: createIceWall(1),
    ice_wall_2: createIceWall(2),
    ice_wall_3: createIceWall(3),
};
