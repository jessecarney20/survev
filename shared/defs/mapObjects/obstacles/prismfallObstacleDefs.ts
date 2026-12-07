import { collider } from "../../../utils/collider.ts";
import { type DeepPartial, util } from "../../../utils/util.ts";
import { v2 } from "../../../utils/v2.ts";
import type { ObstacleDef } from "./obstacleDefs.ts";

//
// Prismfall obstacles. Collision always covers the solid base of a crystal
// (its rock), never the decorative tips, so tips never act as invisible walls.
// Sprites are lit from the top-left and cast shadows to the bottom-right;
// none of them rotate, so every shadow on the island falls the same way.
//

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
            sprite: "prismfall-crystal-violet-01.img",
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
        alpha: 0.3,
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
        collision: collider.createCircle(v2.create(0.2, -0.3), 2.1),
        hitParticle: "rockChip",
        map: { color: 0x2b2c33 },
        img: { sprite: "prismfall-shell-chunk-01.img", scale: 0.5 },
        sound: { bullet: "stone_bullet", punch: "stone_bullet" },
    }),
    prism_shell_chunk_02: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0.2, -0.3), 2.1),
        hitParticle: "rockChip",
        map: { color: 0x2b2c33 },
        img: { sprite: "prismfall-shell-chunk-02.img", scale: 0.5 },
        sound: { bullet: "stone_bullet", punch: "stone_bullet" },
    }),
    prism_heart_spire: createCrystal({
        destructible: false,
        // the spire's base ring, offset to where the sprite stands
        collision: collider.createCircle(v2.create(0.24, -0.72), 1.7),
        map: { display: true, color: 0x6fe0d4, scale: 1.5 },
        img: {
            sprite: "prismfall-heart-spire.img",
            scale: 0.5,
            zIdx: 12,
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
        health: 300,
        collision: collider.createAabbExtents(v2.create(0.06, 0.25), v2.create(1.5, 1.2)),
        map: { color: 0xa5ecf5 },
        img: { sprite: "prismfall-cutblock.img", scale: 0.5 },
    }),
    prism_orrery_core: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 2.5),
        map: { display: true, color: 0xa660e8, scale: 1 },
        img: {
            sprite: "prismfall-orrery-core.img",
            scale: 0.5,
            zIdx: 12,
            glow: { sprite: "prismfall-glow.img", scale: 1.8, alpha: 0.3, tint: 0xd9b8ff, pulse: 0.8 },
        },
    }),
    prism_orrery_post: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 0.7),
        hitParticle: "goldChip",
        map: { display: false },
        img: { sprite: "prismfall-orrery-post.img", scale: 0.5 },
        sound: { bullet: "barrel_bullet", punch: "barrel_bullet" },
    }),
    prism_span_post: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, 0), 0.95),
        map: { display: false },
        img: {
            sprite: "prismfall-span-post.img",
            scale: 0.5,
            zIdx: 12,
            glow: { sprite: "prismfall-glow.img", scale: 0.7, alpha: 0.3, tint: 0xc9a2ff, pulse: 1.1 },
        },
    }),
    prism_fence: createCrystal({
        health: 120,
        collision: collider.createAabbExtents(v2.create(0, 0), v2.create(3.7, 0.4)),
        hitParticle: "woodChip",
        explodeParticle: "woodPlank",
        map: { display: false },
        img: { sprite: "prismfall-fence.img", scale: 0.5 },
        sound: { bullet: "wood_prop_bullet", punch: "wood_prop_bullet", explode: "wall_break_01" },
    }),
    prism_crystal_obsidian_01: createCrystal({
        collision: collider.createCircle(v2.create(0.38, -0.56), 1.5),
        hitParticle: "blackChip",
        map: { color: 0x2e303b },
        img: { sprite: "prismfall-crystal-obsidian-01.img" },
    }),

    // --- crystals around the island ---
    prism_crystal_cyan_01: createCrystal({
        collision: collider.createCircle(v2.create(0.38, -0.56), 1.5),
        map: { color: 0xa5ecf5 },
        img: { sprite: "prismfall-crystal-cyan-01.img" },
    }),
    prism_crystal_violet_01: createCrystal({
        collision: collider.createCircle(v2.create(0.38, -0.56), 1.5),
        map: { color: 0x8a55e6 },
        img: { sprite: "prismfall-crystal-violet-01.img" },
    }),
    prism_crystal_turquoise_01: createCrystal({
        collision: collider.createCircle(v2.create(0.38, -0.56), 1.5),
        map: { color: 0x6fe0d4 },
        img: { sprite: "prismfall-crystal-turquoise-01.img" },
    }),

    // --- giant formations: the island's silhouette. Collision is the rock base only. ---
    prism_formation_cyan: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, -0.95), 6.4),
        map: { display: true, color: 0xa5ecf5, scale: 1.2 },
        img: { sprite: "prismfall-formation-cyan.img", scale: 1, zIdx: 12 },
    }),
    prism_formation_violet: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, -0.95), 6.4),
        map: { display: true, color: 0xa660e8, scale: 1.2 },
        img: { sprite: "prismfall-formation-violet.img", scale: 1, zIdx: 12 },
    }),
    prism_formation_turquoise: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, -0.95), 6.4),
        map: { display: true, color: 0x6fe0d4, scale: 1.2 },
        img: { sprite: "prismfall-formation-turquoise.img", scale: 1, zIdx: 12 },
    }),
    prism_formation_obsidian: createCrystal({
        destructible: false,
        collision: collider.createCircle(v2.create(0, -0.95), 6.4),
        hitParticle: "blackChip",
        map: { display: true, color: 0x2e303b, scale: 1.2 },
        img: { sprite: "prismfall-formation-obsidian.img", scale: 1, zIdx: 12 },
    }),
};
