import { type BulletDef, BulletDefs } from "./bulletDefs.ts";
import { type GunDef, GunDefs } from "./gunDefs.ts";

//
// New guns, modeled and rendered in Blender (client/art/prismfall3d/guns.py).
// Each starts from a game gun of the same kind and changes its stats, bullets
// and tracer colour. Loot icons: img/loot/loot-weapon-3d-<id>.png,
// held in the hands: img/guns/gun-3d-<id>-top.png.
//

function gun(id: string, base: string, name: string, overrides: Partial<GunDef>): GunDef {
    const def = GunDefs[base];
    return {
        ...def,
        ...overrides,
        name,
        lootImg: { ...def.lootImg, sprite: `loot-weapon-3d-${id}.img` },
        // a shot synthesized for this gun (client/art/prismfall3d/sounds.py)
        sound: { ...def.sound, shoot: `${id}_01` },
        worldImg: {
            ...def.worldImg,
            sprite: `gun-3d-${id}-top.img`,
            scale: { x: 0.5, y: 0.5 },
            tint: 0xffffff,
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
};

export const PrismfallGunDefs: Record<string, GunDef> = {
    // fast and steady 9mm SMG with a curled candy-cane stock
    candycane_smg: gun("candycane_smg", "mp5", "Candy Cane SMG", {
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
    // a pump shotgun in a toy soldier's red and gold, with a tighter spread
    nutcracker: gun("nutcracker", "m870", "Nutcracker", {
        quality: 1,
        shotSpread: 8,
        bulletType: "bullet_nutcracker",
    }),
    // bolt-action sniper with an ice-crystal stock and scope rings
    frostbite_rifle: gun("frostbite_rifle", "mosin", "Frostbite", {
        quality: 1,
        bulletType: "bullet_frostbite",
    }),
    // a light machine gun fed from a drum of sleigh bells
    sleighbell: gun("sleighbell", "m249", "Sleighbell", {
        bulletType: "bullet_sleighbell",
    }),
    // a 5.56 rifle with a glowing crystal core; purple tracers
    prism_blaster: gun("prism_blaster", "m4a1", "Prism Blaster", {
        quality: 1,
        fireDelay: 0.08,
        bulletType: "bullet_prism",
    }),
    // a marksman rifle with an icicle bayonet
    icicle_dmr: gun("icicle_dmr", "mk12", "Icicle", {
        quality: 1,
        bulletType: "bullet_icicle",
    }),
};

// shared/defs/gameObjectDefs.ts adds these to the game's own tables
