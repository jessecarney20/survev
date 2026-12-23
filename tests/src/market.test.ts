import { beforeEach, describe, expect, test, vi } from "vitest";
import { PassDefs } from "../../shared/defs/gameObjects/passDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { Rarity } from "../../shared/gameConfig.ts";
import type { ProfileResponse } from "../../shared/types/user.ts";
import { AuraRanks } from "../../shared/utils/aura.ts";
import {
    dailyShop,
    isFairPrice,
    isTradable,
    MARKET_KINDS,
    marketFee,
    MarketRules,
    nextShopDay,
    priceRange,
    sellProblem,
    shopDay,
    shopPays,
    shopPrice,
    tradableItems,
} from "../../shared/utils/market.ts";
import { api, Browser, useDatabase } from "./apiTestHelpers.ts";

//
// The marketplace: nobody may lose anything in it, or get it twice.
//

vi.setConfig({ testTimeout: 30_000 });
useDatabase();

const DAY = 24 * 60 * 60 * 1000;
const SKIN = "outfitMeteor";

const wal = () => import("../../server/src/api/economy/wallet.ts");

let n = 0;
/** somebody with coins, and with items to sell */
async function player(coins = 0, items: string[] = [], source = "pass_survivr2", age = 0) {
    const browser = await Browser.player(`Trader${n++}`);
    if (coins > 0) {
        const { addCoins } = await wal();
        await api.db.transaction((tx) => addCoins(tx, browser.userId, coins, "match"));
    }
    for (const type of items) {
        await api.db
            .insert(api.schema.itemsTable)
            .values({ userId: browser.userId, type, source, timeAcquired: Date.now() - age });
    }
    return browser;
}

const coins = async (of: Browser) => (await of.post("user/wallet")).wallet.coins as number;
const owns = async (of: Browser) => {
    const rows = await api.db.select().from(api.schema.itemsTable);
    return rows.filter((r) => r.userId === of.userId).map((r) => r.type).sort();
};
const offersFor = async (of: Browser, item = SKIN) => (await of.post("user/market_item", { item })).offers;
/** puts something up for sale, and says which offer it is */
async function sell(seller: Browser, price: number, item = SKIN): Promise<number> {
    expect(await seller.post("user/market_sell", { item, price })).toMatchObject({ success: true });
    return (await offersFor(seller, item)).find((o: { mine: boolean }) => o.mine).id;
}
/** the coins in every wallet are what its history adds up to; returns all of them together */
async function allCoins() {
    const rows = await api.db.select().from(api.schema.coinLedgerTable);
    rows.sort((a, b) => a.id - b.id);
    const sums = new Map<string, number>();
    for (const row of rows) {
        const sum = (sums.get(row.userId) ?? 0) + row.amount;
        expect(row.balance).toBe(sum);
        expect(sum).toBeGreaterThanOrEqual(0);
        sums.set(row.userId, sum);
    }
    for (const wallet of await api.db.select().from(api.schema.userWalletTable)) {
        expect(wallet.coins, wallet.userId).toBe(sums.get(wallet.userId) ?? 0);
    }
    return [...sums.values()].reduce((a, b) => a + b, 0);
}
const clear = async () => {
    await api.db.delete(api.schema.marketOffersTable);
    await api.db.delete(api.schema.marketSalesTable);
};

describe("prices", () => {
    test("everything has a lowest and a highest one", () => {
        expect(tradableItems().length).toBeGreaterThan(80);
        for (const type of tradableItems()) {
            const { min, usual, max } = priceRange(type);
            expect(min, type).toBeGreaterThan(0);
            expect(usual, type).toBeGreaterThan(min);
            expect(max, type).toBeGreaterThan(usual);
            expect([min, usual, max].every((p) => p % 10 === 0), type).toBe(true);
            expect([isFairPrice(type, min), isFairPrice(type, max)], type).toEqual([true, true]);
            expect([isFairPrice(type, min - 1), isFairPrice(type, max + 1), isFairPrice(type, usual + 0.5)], type)
                .toEqual([false, false, false]);
            // the shop never undercuts the players, and nobody earns by buying there to sell it back
            expect(shopPrice(type), type).toBeGreaterThan(usual);
            expect(shopPrice(type), type).toBeLessThanOrEqual(max);
            expect(shopPays(type), type).toBeLessThan(shopPrice(type));
        }
    });

    test("the rarer, the dearer", () => {
        const usual = (type: string) => priceRange(type).usual;
        expect(usual("outfitRed")).toBeLessThan(usual("outfitSnow"));
        expect(usual("outfitSnow")).toBeLessThan(usual("outfitJester"));
        expect(usual("outfitJester")).toBeLessThan(usual(SKIN));
        expect(usual(SKIN)).toBeLessThan(usual("outfitGold"));
    });

    test("the market keeps a little of every sale", () => {
        expect([40, 100, 1000, 20_000].map(marketFee)).toEqual([2, 5, 50, 1000]);
    });
});

describe("what can be sold", () => {
    test("nothing that everybody has, that hides you, or that says who you are", () => {
        for (
            const type of [
                "outfitBase",
                "outfitPrismWarden",
                "fists",
                "heal_basic",
                "aura_spark",
                "outfitDev",
                "outfitMod",
                "outfitFrostGolem",
                "outfitMedic",
                "outfitRedLeader",
                "outfitGhillie",
                "crosshair_default",
                "emote_happyface",
                "ak47",
                "helmet01",
                "no_such_thing",
            ]
        ) {
            expect(isTradable(type), type).toBe(false);
        }
        for (const { item } of AuraRanks) expect(isTradable(item), item).toBe(false);
        for (const type of tradableItems()) {
            const def = GameObjectDefs.typeToDef(type) as { type: string; obstacleType?: string };
            expect(MARKET_KINDS).toContain(def.type);
            expect(def.obstacleType, type).toBeUndefined();
        }
    });

    test("not even if somebody calls a costume rare", () => {
        for (const type of ["outfitBarrel", "outfitGhillie", "outfitRedLeader"]) {
            const def = GameObjectDefs.typeToDef(type) as { rarity?: Rarity };
            const before = def.rarity;
            def.rarity = Rarity.Rare;
            expect(isTradable(type), type).toBe(false);
            def.rarity = before;
        }
    });

    test("everything out of the passes", () => {
        for (const { free, paid } of Object.values(PassDefs)) {
            for (const { item } of [...free, ...paid]) if (item) expect(isTradable(item), item).toBe(true);
        }
    });

    test("only when it was earned or bought", () => {
        const now = Date.now();
        const problem = (source: string, age = 0, type = SKIN) =>
            sellProblem({ type, source, timeAcquired: now - age }, now);
        for (const source of ["pass_survivr2", "shop", "market", "gift"]) expect(problem(source)).toBeUndefined();
        for (const source of ["unlock_all", "unlock_new_account", "unlock_default", "aura_rank", ""]) {
            expect(problem(source), source).toBe("not_sellable");
        }
        // what came with a payment only after a week: until then the payment could be taken back
        expect(problem("paid_season1", 6.9 * DAY)).toBe("too_new");
        expect(problem("paid_season1", 7.1 * DAY)).toBeUndefined();
    });
});

describe("the daily shop", () => {
    const today = shopDay(Date.UTC(2026, 11, 23, 13));

    test("is the same for everybody, all day", () => {
        expect(shopDay(Date.UTC(2026, 11, 23, 0))).toBe(today);
        expect(shopDay(Date.UTC(2026, 11, 23, 23, 59, 59))).toBe(today);
        expect(nextShopDay(Date.UTC(2026, 11, 23, 13))).toBe(Date.UTC(2026, 11, 24));
        expect(dailyShop(today)).toEqual(dailyShop(today));
        expect(dailyShop(today)).not.toEqual(dailyShop(today + 1));
    });

    test("has different things, and everything gets its turn", () => {
        const seen = new Set<string>();
        for (let day = today; day < today + 40; day++) {
            const shop = dailyShop(day);
            expect(shop).toHaveLength(MarketRules.shopFeatured + MarketRules.shopItems);
            expect(new Set(shop.map((s) => s.item)).size).toBe(shop.length);
            expect(shop.filter((s) => s.featured)).toHaveLength(MarketRules.shopFeatured);
            for (const { item, price } of shop) {
                expect(price).toBe(shopPrice(item));
                seen.add(item);
            }
        }
        expect(seen.size).toBeGreaterThan(tradableItems().length * 0.9);
    });
});

describe("selling", () => {
    beforeEach(clear);

    test("puts an offer up that everybody sees, and it can be taken back", async () => {
        const [seller, other] = [await player(0, [SKIN]), await player()];
        const id = await sell(seller, 2000);
        expect(await offersFor(other)).toEqual([{ id, price: 2000, seller: `Trader${n - 2}`, mine: false }]);
        const market = await other.post("user/market");
        expect(market.entries).toEqual([{ item: SKIN, offers: 1, from: 2000 }]);
        expect(market.shop).toHaveLength(8);
        expect(market.shopChangesIn).toBeGreaterThan(0);
        expect(market.shopChangesIn).toBeLessThanOrEqual(DAY);
        // it is still theirs until somebody buys it
        expect(await owns(seller)).toContain(SKIN);

        expect(await other.post("user/market_cancel", { id })).toEqual({ status: 200, success: false, error: "gone" });
        expect(await seller.post("user/market_cancel", { id })).toMatchObject({ success: true });
        expect(await offersFor(other)).toEqual([]);
        expect(await owns(seller)).toContain(SKIN);
    });

    test("another price replaces the first one", async () => {
        const seller = await player(0, [SKIN]);
        const first = await sell(seller, 2000);
        const second = await sell(seller, 1500);
        expect(second).not.toBe(first);
        expect(await offersFor(seller)).toMatchObject([{ id: second, price: 1500, mine: true }]);
    });

    test("only what is theirs, and only for a fair price", async () => {
        const seller = await player(0, [SKIN]);
        const given = await player(0, [SKIN], "unlock_all");
        const paid = await player(0, [SKIN], "paid_season1", DAY);
        const tries: Array<[Browser, string, number, string]> = [
            [seller, "outfitGold", 5000, "not_yours"],
            [seller, SKIN, priceRange(SKIN).min - 1, "bad_price"],
            [seller, SKIN, priceRange(SKIN).max + 1, "bad_price"],
            [given, SKIN, 2000, "not_sellable"],
            [paid, SKIN, 2000, "too_new"],
        ];
        for (const [who, item, price, error] of tries) {
            expect(await who.post("user/market_sell", { item, price }), error).toMatchObject({ error });
        }
        for (const odd of [{ price: 2000 }, { item: SKIN }, { item: SKIN, price: 1000.5 }, { item: SKIN, price: -1 }]) {
            expect((await seller.post("user/market_sell", odd)).status, JSON.stringify(odd)).toBe(400);
        }
        expect(await api.db.select().from(api.schema.marketOffersTable)).toEqual([]);
    });

    test("not more than so many things at once", async () => {
        const items = tradableItems().slice(0, MarketRules.maxOffers + 1);
        const seller = await player(0, items);
        const all = await Promise.all(
            items.map((item) => seller.post("user/market_sell", { item, price: priceRange(item).usual })),
        );
        expect(all.filter((r) => r.success)).toHaveLength(MarketRules.maxOffers);
        expect(all.find((r) => !r.success)?.error).toBe("too_many_offers");
        // another price for one of them is fine
        const [open] = await api.db.select().from(api.schema.marketOffersTable);
        await sell(seller, priceRange(open.item).max, open.item);
    });

    test("nobody gets in without an account", async () => {
        for (const path of ["market", "market_mine", "market_item", "market_buy", "shop_buy", "shop_sell"]) {
            expect((await new Browser().post(`user/${path}`, { item: SKIN, price: 1, id: 1 })).status, path).toBe(401);
        }
    });
});

describe("buying", () => {
    beforeEach(clear);

    test("moves the item one way and the coins the other", async () => {
        const [seller, buyer] = [await player(10, [SKIN, "outfitRed"]), await player(2500)];
        const id = await sell(seller, 2000);
        const answer = await buyer.post("user/market_buy", { id, price: 2000 });
        expect(answer).toMatchObject({ success: true, wallet: { coins: 500 } });
        expect(await owns(buyer)).toEqual([SKIN]);
        expect(await owns(seller)).toEqual(["outfitRed"]);
        expect(await coins(seller)).toBe(10 + 2000 - 100);
        expect(await offersFor(buyer)).toEqual([]);

        const [bought] = (await buyer.post("user/profile")).items;
        expect(bought).toMatchObject({ type: SKIN, source: "market", status: 0 });
        expect((await buyer.post("user/coin_history")).entries[0])
            .toMatchObject({ amount: -2000, balance: 500, reason: "market_buy", item: SKIN });
        expect((await seller.post("user/coin_history")).entries[0])
            .toMatchObject({ amount: 1900, reason: "market_sell", item: SKIN });
        // everybody can look up what it went for
        const { sales } = await seller.post("user/market_item", { item: SKIN });
        expect(sales).toMatchObject([{ price: 2000 }]);
        await allCoins();
    });

    test("and the buyer can sell it on", async () => {
        const [first, second, third] = [await player(0, [SKIN]), await player(3000), await player(3000)];
        await second.post("user/market_buy", { id: await sell(first, 1200), price: 1200 });
        await third.post("user/market_buy", { id: await sell(second, 2400), price: 2400 });
        expect([await owns(first), await owns(second), await owns(third)]).toEqual([[], [], [SKIN]]);
        expect(await coins(second)).toBe(3000 - 1200 + 2400 - 120);
    });

    test("the seller takes it off", async () => {
        const [seller, buyer] = [await player(0, [SKIN, "karambit_rugged"]), await player(5000)];
        const { loadout } = await seller.post("user/profile");
        await seller.post("user/loadout", { loadout: { ...loadout, outfit: SKIN, melee: "karambit_rugged" } });
        expect((await seller.post("user/profile")).loadout.outfit).toBe(SKIN);
        await buyer.post("user/market_buy", { id: await sell(seller, 2000), price: 2000 });
        const after = (await seller.post("user/profile")).loadout;
        expect([after.outfit, after.melee]).toEqual(["outfitBase", "karambit_rugged"]);
    });

    test("does not happen when something is wrong", async () => {
        const [seller, poor, rich, owner] = [
            await player(0, [SKIN]),
            await player(1999),
            await player(9000),
            await player(9000, [SKIN]),
        ];
        const id = await sell(seller, 2000);
        const tries: Array<[Browser, object, string]> = [
            [poor, { id, price: 2000 }, "not_enough_coins"],
            [rich, { id, price: 1900 }, "price_changed"],
            [rich, { id: id + 999, price: 2000 }, "gone"],
            [seller, { id, price: 2000 }, "own_offer"],
            [owner, { id, price: 2000 }, "already_owned"],
        ];
        for (const [who, body, error] of tries) {
            const before = await coins(who);
            expect(await who.post("user/market_buy", body)).toEqual({ status: 200, success: false, error });
            expect(await coins(who), error).toBe(before);
        }
        // and it is still for sale
        expect(await offersFor(rich)).toMatchObject([{ id, price: 2000 }]);
        expect(await owns(seller)).toEqual([SKIN]);
        await allCoins();
    });

    test("ten people click at the same moment, and one of them gets it", async () => {
        const seller = await player(0, [SKIN]);
        const crowd = await Promise.all(Array.from({ length: 10 }, () => player(2000)));
        const id = await sell(seller, 2000);
        const all = await Promise.all(crowd.map((who) => who.post("user/market_buy", { id, price: 2000 })));
        expect(all.filter((r) => r.success)).toHaveLength(1);
        expect(all.filter((r) => r.error === "gone")).toHaveLength(9);
        const with0 = (await Promise.all(crowd.map(coins))).filter((c) => c === 0);
        expect(with0).toHaveLength(1);
        expect(await coins(seller)).toBe(1900);
        const rows = (await api.db.select().from(api.schema.itemsTable)).filter((r) =>
            r.type === SKIN && [seller, ...crowd].some((who) => who.userId === r.userId)
        );
        expect(rows).toHaveLength(1);
    });

    test("nobody buys two things with the same coins", async () => {
        const seller = await player(0, [SKIN, "outfitHeaven", "outfitCasanova"]);
        const buyer = await player(2500);
        const ids = [];
        for (const item of [SKIN, "outfitHeaven", "outfitCasanova"]) ids.push(await sell(seller, 2000, item));
        const all = await Promise.all(ids.map((id) => buyer.post("user/market_buy", { id, price: 2000 })));
        expect(all.filter((r) => r.success)).toHaveLength(1);
        expect(all.filter((r) => r.error === "not_enough_coins")).toHaveLength(2);
        expect(await coins(buyer)).toBe(500);
    });

    test("an offer for something that is not there any more goes away", async () => {
        const [seller, buyer] = [await player(0, [SKIN]), await player(5000)];
        const id = await sell(seller, 2000);
        await api.db.delete(api.schema.itemsTable);
        expect(await buyer.post("user/market_buy", { id, price: 2000 })).toMatchObject({ error: "gone" });
        expect(await offersFor(buyer)).toEqual([]);
        expect(await coins(buyer)).toBe(5000);
    });
});

test("a wild day at the market: nothing gets lost, and nothing is there twice", async () => {
    await clear();
    const things = tradableItems().filter((_, i) => i % 9 === 0).slice(0, 8);
    const crowd = await Promise.all(
        Array.from({ length: 6 }, (_, i) => player(6000, things.filter((_, j) => j % 6 === i))),
    );
    const before = await allCoins();
    const roll = (max: number) => Math.floor(Math.random() * max);
    let trades = 0;
    for (let round = 0; round < 12; round++) {
        await Promise.all(crowd.map(async (who) => {
            const item = things[roll(things.length)];
            const { min, max } = priceRange(item);
            const what = roll(4);
            if (what === 0) await who.post("user/market_sell", { item, price: min + roll(max - min) });
            else if (what === 1 && round % 4 === 3) {
                const [mine] = (await who.post("user/market_mine")).offers;
                if (mine) await who.post("user/market_cancel", { id: mine.id });
            } else {
                const offers = await offersFor(who, item);
                for (const { id, price } of offers.slice(0, 2)) {
                    const answer = await who.post("user/market_buy", { id, price });
                    expect(answer.status).toBe(200);
                    if (answer.success) trades++;
                }
            }
        }));
    }
    const ids = new Set(crowd.map((who) => who.userId));
    const rows = (await api.db.select().from(api.schema.itemsTable)).filter((r) => ids.has(r.userId));
    expect(rows.map((r) => r.type).sort()).toEqual([...things].sort());
    // the only coins that are gone are the market's
    const sales = await api.db.select().from(api.schema.marketSalesTable);
    expect(sales).toHaveLength(trades);
    expect(before - await allCoins()).toBe(sales.reduce((sum, s) => sum + s.fee, 0));
    // everything that is up for sale is there
    for (const { sellerId, item } of await api.db.select().from(api.schema.marketOffersTable)) {
        expect(rows.some((r) => r.userId === sellerId && r.type === item)).toBe(true);
    }
});

describe("the shop", () => {
    beforeEach(clear);
    const today = () => dailyShop(shopDay(Date.now()));

    test("sells what it has today, for its price", async () => {
        const [first, second] = today();
        const who = await player(first.price + 5);
        expect(await who.post("user/shop_buy", { item: first.item, price: first.price - 10 }))
            .toMatchObject({ error: "price_changed" });
        expect(await who.post("user/shop_buy", first)).toMatchObject({ success: true, wallet: { coins: 5 } });
        expect(await owns(who)).toEqual([first.item]);
        expect(await who.post("user/shop_buy", second)).toMatchObject({ error: "not_enough_coins" });
        const other = tradableItems().find((item) => !today().some((s) => s.item === item))!;
        expect(await who.post("user/shop_buy", { item: other, price: shopPrice(other) }))
            .toMatchObject({ error: "gone" });
        // only once each
        const rich = await player(first.price * 3);
        const twice = await Promise.all([1, 2].map(() => rich.post("user/shop_buy", first)));
        expect(twice.map((r) => r.success).sort()).toEqual([false, true]);
        expect(await coins(rich)).toBe(first.price * 2);
        await allCoins();
    });

    test("takes things for the lowest price, at once", async () => {
        const who = await player(0, [SKIN]);
        await sell(who, 2000);
        expect(await who.post("user/shop_sell", { item: SKIN, price: 5000 })).toMatchObject({ error: "price_changed" });
        const all = await Promise.all(
            [1, 2, 3].map(() => who.post("user/shop_sell", { item: SKIN, price: shopPays(SKIN) })),
        );
        expect(all.map((r) => r.error ?? "sold").sort()).toEqual(["not_yours", "not_yours", "sold"]);
        expect(await coins(who)).toBe(priceRange(SKIN).min);
        expect(await owns(who)).toEqual([]);
        expect(await offersFor(who)).toEqual([]);
        const given = await player(0, [SKIN], "unlock_all");
        expect(await given.post("user/shop_sell", { item: SKIN, price: shopPays(SKIN) }))
            .toMatchObject({ error: "not_sellable" });
    });
});

describe("a seller", () => {
    beforeEach(clear);

    test("hears what was sold while they were away", async () => {
        const [seller, buyer] = [await player(0, [SKIN, "outfitRed"]), await player(5000)];
        const profile = async () => (await seller.post("user/profile")) as ProfileResponse & { sold: number };
        expect((await profile()).sold).toBe(0);
        await buyer.post("user/market_buy", { id: await sell(seller, 2000), price: 2000 });
        expect((await profile()).sold).toBe(1);
        const mine = await seller.post("user/market_mine");
        expect(mine.sales).toMatchObject([{ item: SKIN, price: 2000, got: 1900, fresh: true }]);
        expect((await profile()).sold).toBe(0);
        expect((await seller.post("user/market_mine")).sales).toMatchObject([{ fresh: false }]);
        // the buyer sold nothing
        expect((await buyer.post("user/market_mine")).sales).toEqual([]);
    });

    test("sees when somebody else asks less", async () => {
        const [a, b, c] = [await player(0, [SKIN, "outfitRed"]), await player(0, [SKIN]), await player(0, [SKIN])];
        await sell(a, 2000);
        await sell(a, 300, "outfitRed");
        await sell(b, 1500);
        await sell(c, 2500);
        const { offers } = await a.post("user/market_mine");
        expect(offers).toMatchObject([
            { item: "outfitRed", price: 300, cheaper: 0 },
            { item: SKIN, price: 2000, cheaper: 1 },
        ]);
        expect((await offersFor(a)).map((o: { price: number }) => o.price)).toEqual([1500, 2000, 2500]);
    });
});

test("what the owner takes away from somebody is not for sale any more", async () => {
    await clear();
    const seller = await player(0, [SKIN]);
    await sell(seller, 2000);
    await Browser.tell("remove_item", { item: SKIN, slug: `trader${n - 1}` });
    expect(await owns(seller)).toEqual([]);
    expect(await offersFor(seller)).toEqual([]);
});

test("at night offers go that do not fit the rules any more", async () => {
    await clear();
    const seller = await player(0, [SKIN, "outfitRed", "outfitDev"]);
    await sell(seller, 2000);
    await api.db.insert(api.schema.marketOffersTable).values([
        { sellerId: seller.userId, item: "outfitRed", price: 9999 },
        { sellerId: seller.userId, item: "outfitDev", price: 500 },
    ]);
    const { cleanupMarket } = await import("../../server/src/api/economy/market.ts");
    await cleanupMarket();
    expect((await seller.post("user/market_mine")).offers.map((o: { item: string }) => o.item)).toEqual([SKIN]);
});
