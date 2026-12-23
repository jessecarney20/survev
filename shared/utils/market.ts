import type { GameObjectDef } from "../defs/gameObjectDefs.ts";
import type { OutfitDef } from "../defs/gameObjects/outfitDefs.ts";
import { PassOnly } from "../defs/gameObjects/passDefs.ts";
import { UnlockDefs } from "../defs/gameObjects/unlockDefs.ts";
import { GameObjectDefs } from "../defs/register.ts";
import { Rarity } from "../gameConfig.ts";
import { AuraRanks } from "./aura.ts";

//
// The rules of the marketplace, where players sell each other what they own, for coins.
//
// Every item has a lowest and a highest price, by how rare it is and what kind of thing. So
// nobody can be talked into selling something good for nothing, nobody can ask for the moon,
// and coins cannot be pushed from one account to another in one big sale.
//

const DAY = 24 * 60 * 60 * 1000;

export interface PriceRange {
    min: number;
    max: number;
    /** what it goes for on an ordinary day: where the slider starts, and what the shop goes by */
    usual: number;
}

const BY_RARITY: Partial<Record<Rarity, PriceRange>> = {
    [Rarity.Common]: { min: 100, max: 800, usual: 250 },
    [Rarity.Uncommon]: { min: 250, max: 1_600, usual: 500 },
    [Rarity.Rare]: { min: 500, max: 3_500, usual: 1_000 },
    [Rarity.Epic]: { min: 1_100, max: 8_000, usual: 2_200 },
    [Rarity.Mythic]: { min: 2_500, max: 20_000, usual: 5_000 },
};

/** the kinds of things that change hands, and what each is worth beside a skin */
const BY_KIND: Partial<Record<GameObjectDef["type"], number>> = {
    outfit: 1,
    melee: 1.2,
    aura: 1.5,
    heal_effect: 0.6,
    boost_effect: 0.6,
    emote: 0.4,
};

export const MARKET_KINDS = Object.keys(BY_KIND) as Array<GameObjectDef["type"]>;

export const MarketRules = {
    /** of the price, for the market: coins have to go somewhere, or everything gets dearer and dearer */
    fee: 0.05,
    /** offers one player can have open */
    maxOffers: 30,
    /** what came with a payment stays with whoever paid for this long */
    paidDays: 7,
    /** what the daily shop asks, beside the usual price */
    shop: 1.4,
    shopFeatured: 2,
    shopItems: 6,
};

/** where an item came from decides whether it can be sold on: never what everybody is given */
export function isSellableSource(source: string): boolean {
    return ["market", "shop", "gift"].includes(source) || source.startsWith("pass_") || isPaidSource(source);
}

/** it came with something that was paid for with money */
export const isPaidSource = (source: string) => source.startsWith("paid_");

/** everybody has these */
const GIVEN = new Set([
    ...UnlockDefs.unlock_default.unlocks,
    ...UnlockDefs.unlock_new_account.unlocks,
    ...AuraRanks.map((rank) => rank.item),
]);

/** signs of who somebody is, not things to buy */
const NEVER = new Set(["outfitDev", "outfitMaintainer", "outfitMod", "outfitGD", "outfitFrostGolem"]);

/** can this be bought and sold at all? */
export function isTradable(type: string): boolean {
    const def = GameObjectDefs.typeToDefSafe(type);
    if (!def || !(def.type in BY_KIND) || GIVEN.has(type) || NEVER.has(type)) return false;
    // (a skin to hide in would be an advantage for sale)
    if (def.type === "outfit" && isUnfair(def)) return false;
    return rarityOf(type) in BY_RARITY;
}

/** why somebody cannot sell this item of theirs, if they cannot */
export function sellProblem(
    item: { type: string; source: string; timeAcquired: number },
    now: number,
): "not_sellable" | "too_new" | undefined {
    if (!isTradable(item.type) || !isSellableSource(item.source)) return "not_sellable";
    if (isPaidSource(item.source) && now - item.timeAcquired < MarketRules.paidDays * DAY) return "too_new";
    return undefined;
}

function isUnfair(def: OutfitDef): boolean {
    return !!def.obstacleType || !!def.ghillie || !!def.noDrop;
}

export function rarityOf(type: string): Rarity {
    return (GameObjectDefs.typeToDefSafe(type) as { rarity?: Rarity } | undefined)?.rarity ?? Rarity.Stock;
}

const round = (n: number) => Math.round(n / 10) * 10;

/** between which prices something can be sold (only for what `isTradable`) */
export function priceRange(type: string): PriceRange {
    const def = GameObjectDefs.typeToDef(type);
    const range = BY_RARITY[rarityOf(type)];
    const factor = BY_KIND[def.type];
    if (!range || !factor) throw new Error(`${type} has no price`);
    return { min: round(range.min * factor), max: round(range.max * factor), usual: round(range.usual * factor) };
}

export function isFairPrice(type: string, price: number): boolean {
    const { min, max } = priceRange(type);
    return Number.isInteger(price) && price >= min && price <= max;
}

/** what the market keeps of a sale */
export function marketFee(price: number): number {
    return Math.ceil(price * MarketRules.fee);
}

/** what the daily shop asks for something */
export function shopPrice(type: string): number {
    const { max, usual } = priceRange(type);
    return Math.min(max, round(usual * MarketRules.shop));
}

/** what the shop pays for it, at once */
export function shopPays(type: string): number {
    return priceRange(type).min;
}

let tradable: string[] | undefined;

export function tradableItems(): readonly string[] {
    return tradable ??= GameObjectDefs.getAllTypes().filter(isTradable).sort();
}

//
// The daily shop: the same for everybody, from the date alone
//

export const shopDay = (now: number) => Math.floor(now / DAY);
export const nextShopDay = (now: number) => (shopDay(now) + 1) * DAY;

/** always the same row of numbers (0 to 1) for the same start */
export function dice(seed: number): () => number {
    let a = seed >>> 0;
    return () => {
        a = (a + 0x6d2b79f5) >>> 0;
        let t = a;
        t = Math.imul(t ^ (t >>> 15), t | 1);
        t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
        return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
}

function shuffled(items: readonly string[], seed: number): string[] {
    const list = [...items];
    const roll = dice(seed);
    for (let i = list.length - 1; i > 0; i--) {
        const j = Math.floor(roll() * (i + 1));
        [list[i], list[j]] = [list[j], list[i]];
    }
    return list;
}

/** `count` of them a day; all of them have had their day before one comes back */
function turn(items: readonly string[], count: number, day: number, seed: number): string[] {
    const days = Math.max(1, Math.floor(items.length / count));
    const round = Math.floor(day / days);
    const at = (day - round * days) * count;
    return shuffled(items, seed + round * 7919).slice(at, at + count);
}

export interface ShopItem {
    item: string;
    price: number;
    featured: boolean;
}

export function dailyShop(day: number): ShopItem[] {
    const all = tradableItems().filter((type) => !PassOnly.has(type));
    const special = all.filter((type) => rarityOf(type) >= Rarity.Epic);
    const others = all.filter((type) => rarityOf(type) < Rarity.Epic);
    const list = (items: string[], featured: boolean) =>
        items.map((item) => ({ item, price: shopPrice(item), featured }));
    return [
        ...list(turn(special, MarketRules.shopFeatured, day, 101), true),
        ...list(turn(others, MarketRules.shopItems, day, 202), false),
    ];
}
