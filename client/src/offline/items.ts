import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { type Item, ItemStatus } from "../../../shared/utils/loadout.ts";
import { offline } from "../offline.ts";

const COSMETICS = new Set(["outfit", "melee", "aura", "heal_effect", "boost_effect", "emote", "crosshair"]);

/** without a server there are no accounts, so everything is unlocked */
export function offlineItems(): Item[] {
    if (!offline) return [];
    return GameObjectDefs.getAllTypes()
        .filter((type) => COSMETICS.has(GameObjectDefs.typeToDef(type).type))
        .map((type) => ({ type, source: "unlock_all", timeAcquired: 0, status: ItemStatus.Ackd }));
}
