import $ from "jquery";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import type { Rarity } from "../../../shared/gameConfig.ts";
import type { LoadoutItemDef } from "../../../shared/utils/loadout.ts";
import { rarityOf } from "../../../shared/utils/market.ts";
import { helpers } from "../helpers.ts";
import type { Localization } from "./localization.ts";
import { RarityColors, RarityNames } from "./rarity.ts";
import { thousands } from "./rewards.ts";

//
// Things for the Loadout as cards, wherever they are shown: the market, the shop, the pass.
//

export function itemName(localization: Localization, type: string): string {
    return localization.translate(`game-${type}`) || (GameObjectDefs.typeToDef(type) as LoadoutItemDef).name || type;
}

/** "Skin", "Aura", … */
export function itemKind(localization: Localization, type: string): string {
    return localization.translate(`kind-${GameObjectDefs.typeToDef(type).type}`);
}

/** which part of the loadout something goes to */
const SLOTS = {
    outfit: "outfit",
    melee: "melee",
    aura: "aura",
    heal_effect: "heal",
    boost_effect: "boost",
} as const;
export type WornSlot = (typeof SLOTS)[keyof typeof SLOTS];

/** (nothing for emotes: they have several places) */
export function slotOf(type: string): WornSlot | undefined {
    return SLOTS[GameObjectDefs.typeToDef(type).type as keyof typeof SLOTS];
}

export function rarityName(localization: Localization, type: string): string {
    return localization.translate(`loadout-${RarityNames[rarityOf(type)]}`);
}

export const rarityColor = (rarity: Rarity) => RarityColors[rarity];

/** its picture, in front of the glow of how rare it is */
export function itemPicture(type: string): JQuery {
    const def = GameObjectDefs.typeToDef(type) as LoadoutItemDef & { lootImg?: { tint?: number } };
    return $("<div/>", { class: `item-picture item-picture-${def.type}` })
        .css("--rarity", rarityColor(rarityOf(type)))
        .append(
            $("<i/>").css({
                "background-image": `url(${helpers.getSvgFromGameType(type)})`,
                "transform": helpers.getCssTransformFromGameType(type),
                "filter": def.type === "outfit" ? helpers.getSvgFilterForTint(def.lootImg.tint) : "",
            }),
        );
}

export function coins(amount: number, className = ""): JQuery {
    return $("<span/>", { class: `coins ${className}` })
        .append($("<img/>", { src: "img/gui/coin.svg", alt: "" }))
        .append(document.createTextNode(thousands(amount)));
}
