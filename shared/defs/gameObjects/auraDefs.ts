import { Rarity } from "../../gameConfig.ts";
import type { BaseLoadoutItem } from "./itemTypes.ts";

//
// What burns, blows or glows round you. The first eight come with your aura rank
// (shared/utils/aura.ts), the others from the battle pass and the market.
// The painting is in client/src/aura.
//

/** what it is made of: the painter has one way for each */
export type AuraKind =
    | "wisps"
    | "fire"
    | "mist"
    | "storm"
    | "shade"
    | "curtain"
    | "rays"
    | "petals"
    | "shards"
    | "swirl";

export interface AuraDef extends BaseLoadoutItem {
    readonly type: "aura";
    name: string;
    rarity: Rarity;
    look: {
        kind: AuraKind;
        /** deep in it, most of it, and where it is hottest */
        colors: readonly [string, string, string];
        /** how high it goes, how far from you it is and how fast it moves: 1 is usual */
        height?: number;
        width?: number;
        speed?: number;
        /** the light it throws on the ground at night: 1 is usual */
        light?: number;
    };
}

export const AuraDefs: Record<string, AuraDef> = {
    aura_spark: {
        type: "aura",
        name: "First Spark",
        lore: "Everybody starts somewhere. Get a few kills and watch it grow.",
        rarity: Rarity.Stock,
        look: { kind: "wisps", colors: ["#5f8fd8", "#a9dcff", "#ffffff"], light: 0.6 },
    },
    aura_ember: {
        type: "aura",
        name: "Ember",
        lore: "It does not look like much. Neither does a spark in a dry forest.",
        rarity: Rarity.Common,
        look: { kind: "fire", colors: ["#8f2413", "#ff7a2a", "#ffe08a"], height: 0.6, speed: 0.8, light: 0.8 },
    },
    aura_frost: {
        type: "aura",
        name: "Frostbound",
        lore: "Your breath is not the only thing that steams.",
        rarity: Rarity.Uncommon,
        look: { kind: "mist", colors: ["#3f78d6", "#8fd8ff", "#f4fdff"] },
    },
    aura_blaze: {
        type: "aura",
        name: "Blaze",
        lore: "Snow melts before you get there.",
        rarity: Rarity.Rare,
        look: { kind: "fire", colors: ["#a3150c", "#ff5a1c", "#ffe27a"], height: 1.15, light: 1.2 },
    },
    aura_storm: {
        type: "aura",
        name: "Stormcaller",
        lore: "Do not touch door handles.",
        rarity: Rarity.Rare,
        look: { kind: "storm", colors: ["#3a2bd0", "#7f8cff", "#f0f4ff"], light: 1.1 },
    },
    aura_eclipse: {
        type: "aura",
        name: "Eclipse",
        lore: "The light goes round you.",
        rarity: Rarity.Epic,
        look: { kind: "shade", colors: ["#0b0614", "#3d1a6b", "#c08bff"], height: 1.1, light: 0.7 },
    },
    aura_borealis: {
        type: "aura",
        name: "Borealis",
        lore: "People stop shooting to look. Some of them.",
        rarity: Rarity.Epic,
        look: { kind: "curtain", colors: ["#5a35d8", "#2fe8a4", "#c9ffe9"], height: 1.25, light: 1.1 },
    },
    aura_legend: {
        type: "aura",
        name: "Living Legend",
        lore: "They will tell their squad about you.",
        rarity: Rarity.Mythic,
        look: { kind: "rays", colors: ["#b8690a", "#ffc63d", "#fffbe0"], height: 1.3, light: 1.5 },
    },

    aura_blossom: {
        type: "aura",
        name: "Winter Blossom",
        lore: "Falls upwards. Nobody knows why.",
        rarity: Rarity.Uncommon,
        look: { kind: "petals", colors: ["#d8437f", "#ff9fc6", "#fff0f6"] },
    },
    aura_toxin: {
        type: "aura",
        name: "Toxin",
        lore: "Not covered by any insurance.",
        rarity: Rarity.Uncommon,
        look: { kind: "mist", colors: ["#1f6b1c", "#7be03a", "#f0ffb0"], speed: 1.3 },
    },
    aura_nightmare: {
        type: "aura",
        name: "Nightmare",
        lore: "It has been following you since the drop.",
        rarity: Rarity.Epic,
        look: { kind: "shade", colors: ["#120305", "#6b0f1f", "#ff4a4a"], height: 1.2, speed: 1.2, light: 0.8 },
    },
    aura_riptide: {
        type: "aura",
        name: "Riptide",
        lore: "Goes round and round and takes everyone with it.",
        rarity: Rarity.Rare,
        look: { kind: "swirl", colors: ["#0b4fa8", "#2fb4ef", "#e6fbff"] },
    },
    aura_candy: {
        type: "aura",
        name: "Sugar Rush",
        lore: "Two hundred percent peppermint.",
        rarity: Rarity.Rare,
        look: { kind: "swirl", colors: ["#a30f26", "#f2374f", "#fff4f4"], speed: 1.35 },
    },
    aura_prism: {
        type: "aura",
        name: "Heart of the Island",
        lore: "A piece of the Heart followed you home.",
        rarity: Rarity.Mythic,
        look: { kind: "shards", colors: ["#6a3df0", "#7fe6ff", "#ffffff"], height: 1.15, light: 1.3 },
    },
};
