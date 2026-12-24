import { GameObjectDefs } from "../../shared/defs/register.ts";

/** the picture of something you can own, pick up or wear (helpers.getSvgFromGameType is what pages want) */
export function picturePath(gameType: string): string {
    const def = GameObjectDefs.typeToDefSafe(gameType);
    if (!def) return "";

    switch (def.type) {
        case "gun":
        case "melee":
        case "throwable":
        case "ammo":
        case "heal":
        case "boost":
        case "helmet":
        case "chest":
        case "scope":
        case "backpack":
        case "perk":
        case "outfit":
        case "xp": {
            const name = def.lootImg.sprite.slice(0, -4);
            // what was rendered in Blender (client/art/prismfall3d) are PNGs
            return `img/loot/${name}.${/^loot-(\w+-)?3d-|^loot-throwable-ice-wall/.test(name) ? "png" : "svg"}`;
        }
        case "heal_effect":
        case "boost_effect":
            return `img/particles/${def.texture.slice(0, -4)}.svg`;
        case "emote":
            // (an empty place on the wheel has none)
            return def.texture ? `img/emotes/${def.texture.slice(0, -4)}.svg` : "";
        case "crosshair":
            return `img/crosshairs/${def.texture.slice(0, -4)}.svg`;
        case "aura":
            // (client/art/prismfall3d/auras.sh)
            return `img/auras/${gameType}.webp`;
        default:
            return "";
    }
}
