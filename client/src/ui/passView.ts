import { PassOnly } from "../../../shared/defs/gameObjects/passDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { rarityOf } from "../../../shared/utils/market.ts";
import { type PassPrize, type PassTrack, passUtil } from "../../../shared/utils/passUtil.ts";

//
// What the battle pass shows: which state a reward is in, what to look at first, and what lies
// next to it. Nothing in here needs a browser.
//

export interface PassNow {
    type: string;
    level: number;
    premium: boolean;
    claimed: readonly string[];
}

/** `ahead`: not reached yet. `locked`: on the row that they have not bought */
export type PrizeState = "taken" | "ready" | "ahead" | "locked";

export function prizeState(prize: PassPrize, now: PassNow): PrizeState {
    if (now.claimed.includes(prize.key)) return "taken";
    if (prize.track === "paid" && !now.premium) return "locked";
    return prize.level <= now.level ? "ready" : "ahead";
}

export const readyPrizes = (now: PassNow) =>
    passUtil.prizes(now.type).filter((prize) => prizeState(prize, now) === "ready");

/** how much somebody would like to have it: skins before all else, and coins last */
function worth({ item }: PassPrize) {
    if (!item) return 0;
    return 1 + rarityOf(item) * 2 + (GameObjectDefs.typeToDef(item).type === "outfit" ? 1 : 0);
}

/** the best of what the next levels bring, in the order they bring it */
export function comingUp(now: PassNow, count: number, levels = 10): PassPrize[] {
    return passUtil
        .prizes(now.type)
        .filter((prize) =>
            prize.level >= now.level && prize.level < now.level + levels && prizeState(prize, now) !== "taken"
        )
        .sort((a, b) => worth(b) - worth(a) || a.level - b.level)
        .slice(0, count)
        .sort((a, b) => a.level - b.level);
}

/** what the pass opens with: something to take, or else the best that is near */
export function firstLook(now: PassNow): PassPrize {
    const prizes = passUtil.prizes(now.type);
    return readyPrizes(now)[0] ?? comingUp(now, 1)[0] ?? prizes[prizes.length - 1];
}

/** where the arrow keys go from a reward */
export function neighbour(type: string, from: PassPrize, way: "left" | "right" | "up" | "down"): PassPrize {
    const track: PassTrack = way === "up" ? "paid" : way === "down" ? "free" : from.track;
    const row = passUtil.prizes(type).filter((prize) => prize.track === track);
    if (way === "left" || way === "right") {
        const at = row.findIndex((prize) => prize.key === from.key) + (way === "right" ? 1 : -1);
        return row[Math.max(0, Math.min(row.length - 1, at))];
    }
    const off = (prize: PassPrize) => Math.abs(prize.level - from.level);
    return row.reduce((best, prize) => off(prize) < off(best) ? prize : best);
}

/** everything that is on one row */
export function contents(type: string, track: PassTrack) {
    const row = passUtil.prizes(type).filter((prize) => prize.track === track);
    const items = row.flatMap((prize) => prize.item ?? []);
    return {
        rewards: row.length,
        coins: row.reduce((sum, prize) => sum + (prize.coins ?? 0), 0),
        items,
        /** (the best one first) */
        only: items.filter((item) => PassOnly.has(item)).reverse(),
    };
}

/** "$4.99": Stripe counts in the smallest coin that there is, and not every money has cents */
export function priceText(amount: number, currency: string, locale?: string) {
    try {
        const format = new Intl.NumberFormat(locale, { style: "currency", currency });
        return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
    } catch {
        // (the owner wrote something that is no money)
        return `${amount / 100} ${currency}`;
    }
}
