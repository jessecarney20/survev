import { v2, type Vec2 } from "../../utils/v2.ts";
import { type BulletDef, BulletDefs } from "./bulletDefs.ts";
import { type GunDef, GunDefs } from "./gunDefs.ts";

//
// New guns, modeled and rendered in Blender (client/art/prismfall3d/guns.py).
// Each starts from a game gun of the same kind and changes its stats, bullets
// and tracer colour. Loot icons: img/loot/loot-weapon-3d-<id>.png,
// held in the hands: img/guns/gun-3d-<id>-top.png.
//

function gun(
    id: string,
    base: string,
    name: string,
    // where the left hand holds it (it should not cover the best part of the picture)
    leftHandOffset: Vec2,
    overrides: Partial<GunDef>,
): GunDef {
    const def = GunDefs[base];
    return {
        ...def,
        ...overrides,
        name,
        lootImg: { ...def.lootImg, sprite: `loot-weapon-3d-${id}.img`, scale: 0.2 },
        // a shot synthesized for this gun (client/art/prismfall3d/sounds.py)
        sound: { ...def.sound, shoot: `${id}_01` },
        worldImg: {
            ...def.worldImg,
            sprite: `gun-3d-${id}-top.img`,
            scale: { x: 0.5, y: 0.5 },
            tint: 0xffffff,
            leftHandOffset,
            magImg: undefined,
        },
    };
}

function bullet(base: string, overrides: Partial<BulletDef>): BulletDef {
    return { ...BulletDefs[base], ...overrides };
}

export const PrismfallBulletDefs: Record<string, BulletDef> = {
    bullet_candycane: bullet("bullet_mp5", { damage: 12.5, speed: 90, distance: 120, tracerColor: "candy" }),
    bullet_nutcracker: bullet("bullet_buckshot", { damage: 13, tracerColor: "gold" }),
    bullet_frostbite: bullet("bullet_mosin", { damage: BulletDefs.bullet_mosin.damage * 1.1, tracerColor: "frost" }),
    bullet_sleighbell: bullet("bullet_m249", { damage: BulletDefs.bullet_m249.damage * 1.05, tracerColor: "gold" }),
    bullet_prism: bullet("bullet_m4a1", {
        damage: BulletDefs.bullet_m4a1.damage * 1.08,
        speed: 110,
        tracerColor: "prism",
    }),
    bullet_icicle: bullet("bullet_mk12", { damage: BulletDefs.bullet_mk12.damage * 1.08, tracerColor: "frost" }),
    // one puff of the Frostmaw's breath
    bullet_frostmaw: bullet("bullet_mp5", {
        damage: 6,
        obstacleDamage: 0.6,
        falloff: 0.7,
        distance: 16,
        speed: 38,
        tracerColor: "frost",
        suppressed: true,
        noDistAdj: true,
        frost: { chill: 0.11 },
    }),
};

export const PrismfallGunDefs: Record<string, GunDef> = {
    // fast and steady 9mm SMG fed from a candy cane, with gumdrops to aim along
    candycane_smg: gun("candycane_smg", "mp5", "Candy Cane SMG", v2.create(4, 1.5), {
        quality: 1,
        fireDelay: 0.075,
        maxClip: 36,
        maxReload: 36,
        extendedClip: 48,
        extendedReload: 48,
        moveSpread: 3.5,
        shotSpread: 2.5,
        bulletType: "bullet_candycane",
    }),
    // a pump shotgun with a toy soldier lying on it, and a tighter spread
    nutcracker: gun("nutcracker", "m870", "Nutcracker", v2.create(14, 1), {
        quality: 1,
        shotSpread: 8,
        bulletType: "bullet_nutcracker",
    }),
    // bolt-action sniper that ice has grown over
    frostbite_rifle: gun("frostbite_rifle", "mosin", "Frostbite", v2.create(7, 0.5), {
        quality: 1,
        bulletType: "bullet_frostbite",
    }),
    // a light machine gun fed from a gift box; its muzzle is a golden bell
    sleighbell: gun("sleighbell", "m249", "Sleighbell", v2.create(11, 1), {
        bulletType: "bullet_sleighbell",
    }),
    // a 5.56 rifle, a white shell round a glowing crystal; purple tracers
    prism_blaster: gun("prism_blaster", "m4a1", "Prism Blaster", v2.create(5, 1), {
        quality: 1,
        fireDelay: 0.08,
        bulletType: "bullet_prism",
    }),
    // a marksman rifle whose barrel is one long icicle
    icicle_dmr: gun("icicle_dmr", "mk12", "Icicle", v2.create(-1, 1), {
        quality: 1,
        bulletType: "bullet_icicle",
    }),
    // the head of the Ice Dragon, and it still breathes: six seconds of frost, then it takes
    // a breath of its own. It slows, freezes people solid and turns water into ice (utils/frost.ts)
    frostmaw: {
        name: "Frostmaw",
        type: "gun",
        quality: 1,
        fireMode: "auto",
        caseTiming: "none",
        noPotatoSwap: true,
        ammo: "frost_breath",
        ammoSpawnCount: 0,
        ammoInfinite: true,
        maxClip: 100,
        maxReload: 100,
        extendedClip: 130,
        extendedReload: 130,
        reloadTime: 2.8,
        fireDelay: 0.06,
        switchDelay: 0.75,
        barrelLength: 3.9,
        barrelOffset: 0,
        recoilTime: 1e10,
        moveSpread: 3,
        shotSpread: 16,
        bulletCount: 1,
        bulletType: "bullet_frostmaw",
        noSplinter: true,
        headshotMult: 1,
        speed: { equip: -1, attack: 0 },
        lootImg: {
            sprite: "loot-weapon-3d-frostmaw.img",
            tint: 0xff00,
            border: "loot-circle-outer-01.img",
            borderTint: 0,
            scale: 0.2,
        },
        worldImg: {
            sprite: "gun-3d-frostmaw-top.img",
            scale: { x: 0.5, y: 0.5 },
            tint: 0xffffff,
            leftHandOffset: { x: 5, y: 0 },
            gunOffset: { x: -3, y: 0 },
            recoil: 0.4,
        },
        particle: { shellScale: 0, shellOffset: 0 },
        sound: {
            shoot: "frostmaw_breath_01",
            reload: "frostmaw_reload_01",
            pickup: "gun_pickup_01",
            empty: "empty_fire_01",
            deploy: "frostmaw_switch_01",
        },
    },
};

// shared/defs/gameObjectDefs.ts adds these to the game's own tables
