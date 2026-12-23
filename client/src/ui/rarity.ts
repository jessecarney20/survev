import type { Rarity } from "../../../shared/gameConfig.ts";

/** by `Rarity`: the ends of the texts "loadout-…", and the colours */
export const RarityNames: Record<Rarity, string> = ["stock", "common", "uncommon", "rare", "epic", "mythic"];

export const RarityColors: Record<Rarity, string> = [
    "#c5c5c5",
    "#c5c5c5",
    "#12ff00",
    "#00deff",
    "#f600ff",
    "#ff8a1f",
];
