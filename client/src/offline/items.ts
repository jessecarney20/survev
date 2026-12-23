import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { type Item, ItemStatus } from "../../../shared/utils/loadout.ts";

const COSMETICS = new Set(["outfit", "melee", "aura", "heal_effect", "boost_effect", "emote", "crosshair"]);

/** Without a server everything can be worn, to try it: this is all that they do not own yet. */
export function trialItems(owned: readonly Item[]): Item[] {
    const have = new Set(owned.map((item) => item.type));
    return GameObjectDefs.getAllTypes()
        .filter((type) => COSMETICS.has(GameObjectDefs.typeToDef(type).type) && !have.has(type))
        // (listed the way the game lists them, after everything that is really theirs)
        .map((type, i, { length }) => ({
            type,
            source: "trial",
            timeAcquired: length - i,
            status: ItemStatus.Ackd,
        }));
}
