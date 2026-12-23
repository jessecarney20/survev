import { randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Config } from "../../server/src/config.ts";
import { LocalAccount, merged, newAccount, repaired } from "../../server/src/offline/account.ts";
import { botOffer, botOffers, botSales, OWN_OFFERS, timeToSell } from "../../server/src/offline/traders.ts";
import { QuestDefs, QuestDifficulty } from "../../shared/defs/gameObjects/questDefs.ts";
import type { AccountNews, SavedAccount } from "../../shared/types/offline.ts";
import { AuraRanks, PayRules } from "../../shared/utils/aura.ts";
import { ItemStatus, loadout as loadouts } from "../../shared/utils/loadout.ts";
import {
    dailyShop,
    isFairPrice,
    marketFee,
    MarketRules,
    priceRange,
    shopDay,
    shopPays,
    tradableItems,
} from "../../shared/utils/market.ts";
import { passUtil } from "../../shared/utils/passUtil.ts";
import { api, Browser, useDatabase } from "./apiTestHelpers.ts";

//
// The account that the version without a server keeps itself. It must answer like a server
// (the client cannot tell them apart), and what is saved must survive whatever happens to it.
//

vi.setConfig({ testTimeout: 30_000 });

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const PASS = "pass_long_night";
const SKIN = "outfitMeteor";

const saves: Array<{ state: SavedAccount; news?: AccountNews }> = [];
function open(change: (state: SavedAccount) => void = () => {}, saved = newAccount(Date.now())) {
    change(saved);
    saves.length = 0;
    return new LocalAccount(saved, null, (state, news) => saves.push({ state: structuredClone(state), news }));
}
const owning = (type: string, source = "shop") => ({
    type,
    source,
    timeAcquired: Date.now() - 30 * DAY,
    status: ItemStatus.Ackd,
});
const ask = (account: LocalAccount, path: string, body: object = {}) => account.answer(path, body) as any;
const has = (account: LocalAccount, type: string) => account.state.items.some((item) => item.type === type);
const coinsOf = (account: LocalAccount) => account.state.wallet.coins;
const match = { code: "c", userId: "you", gameId: "g", coins: 40, aura: 250, xp: 90 };
const deeds = { time: 300, kills: 3, place: 4, of: 50, golems: 0, dragons: 0, legendary: 0 };

/** something a bot sells right now */
function onSale() {
    for (const item of tradableItems()) {
        const [offer] = botOffers(item, Date.now());
        if (offer) return offer;
    }
    throw new Error("nobody sells anything");
}

describe("it answers like a server", () => {
    useDatabase(() => Config.payments.testCheckout = true);

    /** the same kind of answer, whatever is in it */
    const alike = (a: unknown, b: unknown, at: string) => {
        const kind = (x: unknown) => x === null ? "null" : Array.isArray(x) ? "list" : typeof x;
        expect(kind(a), at).toBe(kind(b));
        if (Array.isArray(a) && Array.isArray(b)) {
            if (a.length > 0 && b.length > 0) alike(a[0], b[0], `${at}[0]`);
        } else if (a && b && typeof a === "object") {
            const [mine, theirs] = [a, b] as Array<Record<string, unknown>>;
            expect(Object.keys(mine).sort(), at).toEqual(Object.keys(theirs).sort());
            for (const key in mine) alike(mine[key], theirs[key], `${at}.${key}`);
        }
    };

    /** both are asked the same, one after the other, and must come to the same end */
    test("the same words, for everything the client asks", async () => {
        const browser = await Browser.player("Twin");
        const local = open((state) => {
            state.wallet.coins = 0;
            state.ledger = [];
        });
        const { itemsTable, userPassTable } = api.schema;
        const rich = async (type: string) => {
            const { source, timeAcquired, status } = owning(type);
            await api.db.insert(itemsTable).values({ userId: browser.userId, type, source, timeAcquired, status });
            local.state.items.push(owning(type));
        };
        await Browser.tell("give_coins", { userId: browser.userId, coins: 50_000 });
        local.gift(50_000);
        await rich(SKIN);
        await rich("outfitJester");
        // (and somebody else is there too)
        const seller = await Browser.player("Seller");
        await api.db.insert(itemsTable).values({ userId: seller.userId, ...owning(SKIN) });
        await seller.post("user/market_sell", { item: SKIN, price: priceRange(SKIN).usual });

        async function same(path: string, body: object = {}, theirs: object = body) {
            const { status, ...server } = await browser.post(`user/${path}`, body);
            const mine = ask(local, path, theirs);
            const { everything: _, ...rest } = mine;
            expect({ path, status }).toEqual({ path, status: 200 });
            alike(rest, server, path);
            return { server, mine };
        }

        await same("wallet");
        await same("coin_history");
        await same("get_pass", { tryRefreshQuests: true });
        await same("settings");
        await same("save_settings", { settings: { screenShake: false } });
        await same("settings");
        await same("loadout", { loadout: loadouts.defaultLoadout() });
        await same("set_item_status", { status: 2, itemTypes: [SKIN] });
        await same("refresh_quest", { idx: 0 });
        await same("reset_stats");
        await same("claim_rewards", { codes: [randomUUID()] });

        // the pass
        await api.db.update(userPassTable).set({ totalXp: 2000 });
        local.state.passes[PASS].xp = 2000;
        await same("pass_checkout");
        const { server, mine } = await same("pass_claim", { keys: ["f2", "f4", "p1", "p2"] });
        const got = (x: any) => x.got.map((one: { key: string }) => one.key).sort();
        expect(got(mine)).toEqual(got(server));
        expect(mine.pass).toMatchObject({ level: server.pass.level, xp: server.pass.xp, claimed: server.pass.claimed });

        // the shop and the market
        const [first, second] = dailyShop(shopDay(Date.now())).filter((s) => s.item !== SKIN && !has(local, s.item));
        await same("market");
        await same("shop_buy", { item: first.item, price: first.price });
        expect(await same("shop_buy", { item: first.item, price: first.price })).toMatchObject({
            mine: { success: false, error: "already_owned" },
            server: { success: false, error: "already_owned" },
        });
        expect(await same("shop_buy", { item: second.item, price: 1 })).toMatchObject({
            mine: { error: "price_changed" },
            server: { error: "price_changed" },
        });
        expect(await same("market_sell", { item: SKIN, price: 1 })).toMatchObject({
            mine: { error: "bad_price" },
            server: { error: "bad_price" },
        });
        expect(await same("market_sell", { item: "outfitGold", price: 9000 })).toMatchObject({
            mine: { error: "not_yours" },
            server: { error: "not_yours" },
        });
        await same("market_sell", { item: SKIN, price: priceRange(SKIN).max });
        await same("market_mine");
        await same("market_item", { item: SKIN });
        const id = (from: any) => from.offers.find((offer: { mine: boolean }) => offer.mine).id;
        const theirs = id(await browser.post("user/market_item", { item: SKIN }));
        const ours = id(ask(local, "market_item", { item: SKIN }));
        expect(await same("market_cancel", { id: 77 })).toMatchObject({
            mine: { error: "gone" },
            server: { error: "gone" },
        });
        expect(await same("market_buy", { id: theirs, price: 8000 }, { id: ours, price: 8000 })).toMatchObject({
            mine: { error: "own_offer" },
            server: { error: "own_offer" },
        });
        await same("market_cancel", { id: theirs }, { id: ours });
        await same("shop_sell", { item: "outfitJester", price: shopPays("outfitJester") });

        // and in the end both know the same about them
        const end = await same("profile");
        // (the player here was made without signing up, which would have brought a few things)
        const types = (x: any) =>
            x.items.filter((item: any) => item.source !== "unlock_new_account").map((item: any) => item.type).sort();
        expect(types(end.mine)).toEqual(types(end.server));
        expect(end.mine.wallet).toEqual(end.server.wallet);
    });

    test("it says nothing to what it does not know", () => {
        const local = open();
        expect(local.answer("logout_everybody", {})).toBeUndefined();
        expect(local.answer("constructor", {})).toBeUndefined();
        expect(local.answer("toString", {})).toBeUndefined();
    });
});

describe("what a match brings", () => {
    test("coins, aura, XP and statistics", () => {
        const account = open();
        account.reward(match, deeds);
        account.reward({ ...match, coins: 10, aura: -20, xp: 15 }, { ...deeds, kills: 1, place: 1, time: 61.4 });
        expect(account.state.wallet).toEqual({ coins: 1050, aura: 230, bestAura: 250 });
        expect(account.state.passes[PASS].xp).toBe(105);
        expect(account.state.stats).toEqual({ matches: 2, wins: 1, kills: 4, mostKills: 3, best: 1, time: 361 });
        expect(ask(account, "coin_history").entries.map((e: any) => [e.reason, e.amount, e.balance])).toEqual([
            ["match", 10, 1050],
            ["match", 40, 1040],
            ["welcome", 1000, 1000],
        ]);
        expect(saves.at(-1)!.state).toEqual(account.state);
    });

    test("a bad match costs aura, but nobody owes any", () => {
        const account = open();
        account.reward({ ...match, aura: -500 }, deeds);
        expect(account.state.wallet).toMatchObject({ aura: 0, bestAura: 0 });
        account.reward({ ...match, aura: 120 }, deeds);
        account.reward({ ...match, aura: -500 }, deeds);
        expect(account.state.wallet).toMatchObject({ aura: 0, bestAura: 120 });
    });

    test("less and less on a day with a lot of matches, all of it again on the next", () => {
        vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 20) });
        const account = open();
        for (let i = 0; i < 70; i++) account.reward(match, deeds);
        const first = coinsOf(account) - 1000;
        expect(first).toBeLessThan(70 * 40);
        expect(first).toBe(PayRules.daily + Math.round((70 * 40 - PayRules.daily) * PayRules.after));
        vi.setSystemTime(Date.UTC(2026, 11, 24, 0, 1));
        account.reward(match, deeds);
        expect(coinsOf(account)).toBe(1000 + first + 40);
        vi.useRealTimers();
    });

    test("a new rank brings its aura, once", () => {
        const account = open();
        const [, second, third] = AuraRanks;
        account.reward({ ...match, aura: second.from }, deeds);
        expect(has(account, second.item)).toBe(true);
        expect(has(account, third.item)).toBe(false);
        expect(ask(account, "profile").items.find((i: any) => i.type === second.item)).toMatchObject({
            source: "aura_rank",
            status: ItemStatus.New,
        });
        account.reward({ ...match, aura: -second.from }, deeds);
        account.reward({ ...match, aura: second.from }, deeds);
        expect(account.state.items.filter((i) => i.type === second.item)).toHaveLength(1);
        account.reward({ ...match, aura: 60_000 }, deeds);
        for (const { item } of AuraRanks.slice(1)) expect(has(account, item), item).toBe(true);
    });

    test("the owner menu's coins are a present, and the page hears of it", () => {
        const account = open();
        account.gift(1000);
        expect(coinsOf(account)).toBe(2000);
        expect(saves.at(-1)!.news).toBe("wallet");
    });
});

describe("the pass and its quests", () => {
    test("two quests that are not the same, and what the match has to look out for", () => {
        for (let i = 0; i < 400; i++) {
            const account = open();
            const { quests } = ask(account, "get_pass", { tryRefreshQuests: true });
            expect(quests.map((q: any) => q.idx)).toEqual([0, 1]);
            expect(quests[0].type).not.toBe(quests[1].type);
            expect(quests[0].timeToRefresh).toBeGreaterThan(0);
            expect(account.questTypes()).toEqual(quests.map((q: any) => q.type));
        }
    });

    test("beginners get easy ones, those who know the game all of them", () => {
        const easy = (xp: number) => {
            let count = 0;
            for (let i = 0; i < 100; i++) {
                const account = open((state) => state.passes[PASS] = { xp, premium: false, claimed: [] });
                ask(account, "refresh_quest", { idx: 0 });
                count += account.questTypes().filter((q) => QuestDefs[q].difficulty === QuestDifficulty.Easy).length;
            }
            return count;
        };
        expect(easy(0)).toBe(200);
        expect(easy(5000)).toBeLessThan(150);
    });

    test("a quest pays when it is done, and only once", () => {
        const account = open();
        const [one, two] = account.questTypes();
        const { target, xp } = QuestDefs[one];
        account.questProgress([{ id: one, delta: target - 1 }, { id: "quest_from_somewhere", delta: 5 }]);
        expect(account.state.passes[PASS]?.xp ?? 0).toBe(0);
        account.questProgress([{ id: one, delta: 3 }]);
        account.questProgress([{ id: one, delta: 3 }]);
        expect(account.state.passes[PASS].xp).toBe(xp);
        expect(account.state.quests[0]).toMatchObject({ progress: target, complete: true });
        expect(account.questTypes()).toEqual([two]);
    });

    test("each can be swapped once a day, but not when it is done", () => {
        vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12) });
        const account = open();
        const [one, two] = account.questTypes();
        expect(ask(account, "refresh_quest", { idx: 0 })).toEqual({ success: true });
        const [other] = account.questTypes();
        expect([one, two]).not.toContain(other);
        expect(ask(account, "refresh_quest", { idx: 0 })).toEqual({ success: false });
        account.questProgress([{ id: two, delta: 1e6 }]);
        expect(ask(account, "refresh_quest", { idx: 1 })).toEqual({ success: false });
        expect(ask(account, "refresh_quest", { idx: 7 })).toEqual({ success: false });

        // tomorrow there are new ones
        ask(account, "get_pass", { tryRefreshQuests: true });
        expect(account.state.quests[1].complete).toBe(true);
        vi.advanceTimersByTime(DAY);
        ask(account, "get_pass", { tryRefreshQuests: false });
        expect(account.state.quests[1].complete).toBe(true);
        ask(account, "get_pass", { tryRefreshQuests: true });
        expect(account.state.quests.map((q) => [q.complete, q.rerolled, q.progress])).toEqual([
            [false, false, 0],
            [false, false, 0],
        ]);
        vi.useRealTimers();
    });

    test("rewards: only what was reached, only once, the other row after the test purchase", () => {
        const account = open((state) => state.passes[PASS] = { xp: 1e6, premium: false, claimed: [] });
        const prizes = passUtil.prizes(PASS);
        const all = prizes.map((prize) => prize.key);
        const free = prizes.filter((prize) => prize.track === "free");
        let answer = ask(account, "pass_claim", { keys: all });
        expect(answer.got).toHaveLength(free.length);
        const sum = (got: any[]) => got.reduce((n, one) => n + one.coins, 0);
        expect(coinsOf(account)).toBe(1000 + sum(answer.got));
        expect(ask(account, "pass_claim", { keys: all }).got).toEqual([]);

        ask(account, "pass_checkout");
        const before = coinsOf(account);
        answer = ask(account, "pass_claim", { keys: all });
        expect(answer.got).toHaveLength(prizes.length - free.length);
        expect(coinsOf(account)).toBe(before + sum(answer.got));
        for (const { item } of prizes) if (item) expect(has(account, item), item).toBe(true);
        expect(new Set(account.state.items.map((i) => i.type)).size).toBe(account.state.items.length);
    });

    test("nothing below the level", () => {
        const account = open();
        expect(ask(account, "pass_claim", { keys: ["f2", "p1", "f50"] }).got).toEqual([]);
        expect(coinsOf(account)).toBe(1000);
    });
});

describe("the bots in the market", () => {
    beforeEach(() => void vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12) }));
    afterEach(() => void vi.useRealTimers());

    test("ask fair prices, say that they are bots, and can be found again", () => {
        const ids = new Set<number>();
        let n = 0;
        for (let day = 0; day < 12; day++) {
            const now = Date.now() + day * 17 * HOUR;
            const seen = new Set<number>();
            for (const item of tradableItems()) {
                for (const offer of botOffers(item, now)) {
                    n++;
                    expect(isFairPrice(item, offer.price), `${item} for ${offer.price}`).toBe(true);
                    expect(offer.seller).toMatch(/^Bot /);
                    expect(offer.id).toBeLessThan(OWN_OFFERS);
                    expect(seen.has(offer.id)).toBe(false);
                    seen.add(offer.id);
                    ids.add(offer.id);
                    expect(botOffer(offer.id, now)).toEqual(offer);
                    expect(botOffer(offer.id, offer.until)).toBeUndefined();
                }
            }
            expect(seen.size).toBeGreaterThan(50);
        }
        // (and they do not stay the same)
        expect(ids.size).toBeGreaterThan(n / 3);
    });

    test("what was sold is in the past, for prices that are allowed", () => {
        let n = 0;
        for (const item of tradableItems()) {
            for (const { price, at } of botSales(item, Date.now())) {
                n++;
                expect(at).toBeLessThanOrEqual(Date.now());
                expect(at).toBeGreaterThan(Date.now() - 30 * DAY);
                expect(isFairPrice(item, price)).toBe(true);
            }
        }
        expect(n).toBeGreaterThan(1000);
    });

    test("something for nothing never works", () => {
        expect(botOffer(-1, Date.now())).toBeUndefined();
        expect(botOffer(OWN_OFFERS + 5, Date.now())).toBeUndefined();
        expect(botOffer(2 ** 29, Date.now())).toBeUndefined();
        const account = open();
        for (const body of [{}, { id: "1", price: 10 }, { id: Number.NaN, price: 0 }, { id: 1.5, price: 10 }]) {
            expect(ask(account, "market_buy", body)).toEqual({ success: false, error: "gone" });
        }
    });

    test("buying: the coins go, the thing comes, and the offer is gone", () => {
        const account = open((state) => state.wallet.coins = 30_000);
        const offer = onSale();
        const shown = () => ask(account, "market_item", { item: offer.item });
        const before = shown();
        expect(ask(account, "market_buy", { id: offer.id, price: offer.price - 10 }).error).toBe("price_changed");
        expect(ask(account, "market_buy", { id: offer.id, price: offer.price })).toMatchObject({
            success: true,
            wallet: { coins: 30_000 - offer.price },
        });
        expect(account.state.items.find((i) => i.type === offer.item)).toMatchObject({ source: "market" });
        const after = shown();
        expect(after.count).toBe(before.count - 1);
        expect(after.offers.some((o: any) => o.id === offer.id)).toBe(false);
        // (the price they paid is in the list of prices)
        expect(after.sales[0]).toEqual({ price: offer.price, at: Date.now() });
        expect(ask(account, "market_buy", { id: offer.id, price: offer.price }).error).toBe("gone");
        const entry = ask(account, "market").entries.find((e: any) => e.item === offer.item);
        expect(entry?.offers ?? 0).toBe(before.count - 1);
    });

    test("not without the coins, and not what is theirs already", () => {
        const offer = onSale();
        const poor = open((state) => state.wallet.coins = offer.price - 1);
        const old = structuredClone(poor.state);
        expect(ask(poor, "market_buy", { id: offer.id, price: offer.price }).error).toBe("not_enough_coins");
        expect(poor.state).toEqual(old);
        const owner = open((state) => {
            state.wallet.coins = 90_000;
            state.items.push(owning(offer.item));
        });
        expect(ask(owner, "market_buy", { id: offer.id, price: offer.price }).error).toBe("already_owned");
        expect(coinsOf(owner)).toBe(90_000);
    });
});

describe("selling", () => {
    beforeEach(() => void vi.useFakeTimers({ now: Date.UTC(2026, 11, 23, 12) }));
    afterEach(() => void vi.useRealTimers());

    test("a good price finds a buyer soon, a bad one takes long", () => {
        const { min, usual, max } = priceRange(SKIN);
        const wait = (price: number, cheaper = 0) => timeToSell(SKIN, price, cheaper, 0.5);
        expect(wait(min)).toBeLessThan(HOUR);
        expect(wait(usual)).toBeGreaterThan(wait(min));
        expect(wait(max)).toBeGreaterThan(DAY);
        expect(wait(usual, 2)).toBeGreaterThan(wait(usual));
        for (const luck of [0, 0.001, 0.5, 0.999]) {
            const time = timeToSell(SKIN, usual, 0, luck);
            expect(time).toBeGreaterThan(0);
            expect(Number.isFinite(time)).toBe(true);
        }
    });

    test("sold: the coins come, the thing goes, they hear of it, and see it once as new", () => {
        const account = open((state) => {
            state.everything = false;
            state.items.push(owning(SKIN));
        });
        ask(account, "loadout", { loadout: { ...loadouts.defaultLoadout(), outfit: SKIN } });
        const { min } = priceRange(SKIN);
        expect(ask(account, "market_sell", { item: SKIN, price: min })).toMatchObject({ success: true });
        // (until then it stays theirs)
        expect(has(account, SKIN)).toBe(true);
        expect(ask(account, "market_mine").offers).toMatchObject([{ item: SKIN, price: min, cheaper: 0 }]);
        const at = account.state.offers[0].sellsAt;
        saves.length = 0;
        account.tick();
        expect(saves).toEqual([]);

        vi.setSystemTime(at + 5 * HOUR);
        account.tick();
        expect(saves).toHaveLength(1);
        expect(saves[0].news).toBe("wallet");
        const got = min - marketFee(min);
        expect(coinsOf(account)).toBe(1000 + got);
        expect(has(account, SKIN)).toBe(false);
        expect(account.state.loadout.outfit).toBe("outfitBase");
        expect(account.state.offers).toEqual([]);
        expect(ask(account, "coin_history").entries[0]).toMatchObject({ reason: "market_sell", amount: got, at });
        expect(ask(account, "profile").sold).toBe(1);
        expect(ask(account, "market_mine").sales).toEqual([{ item: SKIN, price: min, got, at, fresh: true }]);
        expect(ask(account, "market_mine").sales[0].fresh).toBe(false);
        expect(ask(account, "profile").sold).toBe(0);
    });

    test("it sells while the page is closed", () => {
        const first = open((state) => state.items.push(owning(SKIN)));
        ask(first, "market_sell", { item: SKIN, price: priceRange(SKIN).min });
        const saved = JSON.parse(JSON.stringify(first.state)) as SavedAccount;
        vi.advanceTimersByTime(3 * DAY);
        const later = open(undefined, saved);
        expect(ask(later, "profile")).toMatchObject({ sold: 1 });
        expect(has(later, SKIN)).toBe(false);
    });

    test("one offer for a thing, changed or taken back whenever they like", () => {
        const account = open((state) => state.items.push(owning(SKIN)));
        const { usual, max } = priceRange(SKIN);
        ask(account, "market_sell", { item: SKIN, price: usual });
        ask(account, "market_sell", { item: SKIN, price: max });
        const { offers } = ask(account, "market_mine");
        expect(offers).toHaveLength(1);
        expect(offers[0].price).toBe(max);
        expect(ask(account, "market_buy", { id: offers[0].id, price: max }).error).toBe("own_offer");
        expect(ask(account, "market_cancel", { id: offers[0].id })).toMatchObject({ success: true });
        expect(ask(account, "market_cancel", { id: offers[0].id }).error).toBe("gone");
        expect(has(account, SKIN)).toBe(true);
    });

    test("thirty things at the most", () => {
        const types = tradableItems().slice(0, MarketRules.maxOffers + 1);
        const account = open((state) => {
            for (const type of types) {
                state.items = state.items.filter((item) => item.type !== type);
                state.items.push(owning(type));
            }
        });
        const sell = (item: string) => ask(account, "market_sell", { item, price: priceRange(item).max });
        for (const type of types.slice(0, -1)) expect(sell(type), type).toMatchObject({ success: true });
        expect(sell(types.at(-1)!).error).toBe("too_many_offers");
        // (but a new price for one of them is fine)
        expect(sell(types[0])).toMatchObject({ success: true });
        expect(new Set(account.state.offers.map((offer) => offer.id)).size).toBe(MarketRules.maxOffers);
    });

    test("not what everybody has, and what came with a payment only after a week", () => {
        const account = open((state) => {
            state.items.push({ ...owning(SKIN, "paid_long_night"), timeAcquired: Date.now() - 6 * DAY });
        });
        const price = priceRange(SKIN).usual;
        expect(ask(account, "market_sell", { item: SKIN, price }).error).toBe("too_new");
        expect(ask(account, "shop_sell", { item: SKIN, price: shopPays(SKIN) }).error).toBe("too_new");
        vi.advanceTimersByTime(2 * DAY);
        expect(ask(account, "market_sell", { item: SKIN, price })).toMatchObject({ success: true });
        const [plain] = account.state.items;
        expect(ask(account, "market_sell", { item: plain.type, price: 500 }).error).toBe("not_sellable");
    });

    test("to the shop: at once, for its price", () => {
        const account = open((state) => state.items.push(owning(SKIN)));
        ask(account, "market_sell", { item: SKIN, price: priceRange(SKIN).max });
        expect(ask(account, "shop_sell", { item: SKIN, price: 5 }).error).toBe("price_changed");
        expect(ask(account, "shop_sell", { item: SKIN, price: shopPays(SKIN) })).toMatchObject({ success: true });
        expect(coinsOf(account)).toBe(1000 + shopPays(SKIN));
        expect(has(account, SKIN)).toBe(false);
        // (and nobody can buy it from them any more)
        expect(account.state.offers).toEqual([]);
    });

    test("the coins are always what their history adds up to", () => {
        const account = open((state) => {
            state.wallet.coins = 0;
            state.ledger = [];
        });
        account.gift(60_000);
        const wanted = tradableItems().filter((item) => !has(account, item));
        for (let day = 0; day < 9; day++) {
            for (const { item, price } of dailyShop(shopDay(Date.now()))) ask(account, "shop_buy", { item, price });
            for (const item of wanted) {
                const [offer] = botOffers(item, Date.now());
                if (offer && offer.price < 900) ask(account, "market_buy", { id: offer.id, price: offer.price });
            }
            for (const { type } of [...account.state.items]) {
                if (day % 2) ask(account, "market_sell", { item: type, price: priceRange(type).usual });
                else if (type.length % 3 === 0) ask(account, "shop_sell", { item: type, price: shopPays(type) });
            }
            vi.advanceTimersByTime(DAY);
            const { ledger } = account.state;
            for (let i = 0; i < ledger.length - 1; i++) {
                expect(ledger[i].balance).toBe(ledger[i + 1].balance + ledger[i].amount);
                expect(ledger[i].balance).toBeGreaterThanOrEqual(0);
            }
            expect(coinsOf(account)).toBe(ledger[0].balance);
            const types = account.state.items.map((item) => item.type);
            expect(new Set(types).size).toBe(types.length);
        }
        expect(account.state.sales.length).toBeGreaterThan(5);
    });
});

describe("trying everything", () => {
    test("with it they wear what they like, without it what is theirs", () => {
        const account = open();
        const wish = { ...loadouts.defaultLoadout(), outfit: SKIN, aura: "aura_ember" };
        expect(ask(account, "profile").everything).toBe(true);
        expect(account.wear(wish)).toMatchObject({ outfit: SKIN, aura: "aura_ember" });
        ask(account, "loadout", { loadout: wish });
        // (it is still not in their things)
        expect(ask(account, "profile").items.some((item: any) => item.type === SKIN)).toBe(false);
        expect(ask(account, "market_sell", { item: SKIN, price: 5000 }).error).toBe("not_yours");

        ask(account, "everything", { on: false, loadout: wish });
        expect(ask(account, "profile")).toMatchObject({ everything: false, loadout: { outfit: "outfitBase" } });
        expect(account.wear(wish).outfit).toBe("outfitBase");
        account.state.items.push(owning(SKIN));
        expect(account.wear(wish)).toMatchObject({ outfit: SKIN, aura: loadouts.defaultLoadout().aura });
        ask(account, "everything", { on: true, loadout: wish });
        expect(account.state.loadout).toMatchObject({ outfit: SKIN, aura: "aura_ember" });
    });
});

describe("what is kept", () => {
    const full = () => {
        const account = open((state) => state.wallet.coins = 40_000);
        account.reward(match, deeds);
        account.questTypes();
        ask(account, "pass_checkout");
        const offer = onSale();
        ask(account, "market_buy", { id: offer.id, price: offer.price });
        ask(account, "market_sell", { item: offer.item, price: priceRange(offer.item).max });
        ask(account, "save_settings", { settings: { screenShake: false } });
        return account.state;
    };

    test("comes back as it was", () => {
        const state = full();
        const back = repaired(JSON.parse(JSON.stringify(state)), Date.now());
        expect(back).toEqual(state);
    });

    test("looking at the page is no reason to keep anything", () => {
        const account = open();
        ask(account, "profile");
        ask(account, "get_pass", { tryRefreshQuests: true });
        ask(account, "save_settings", { settings: {} });
        ask(account, "market");
        expect(account.state.at).toBe(0);
        ask(account, "loadout", { loadout: loadouts.defaultLoadout() });
        expect(account.state.at).toBeGreaterThan(0);
    });

    test("damage stops nothing: what is still good stays", () => {
        expect(repaired(undefined, 5).wallet.coins).toBe(1000);
        expect(repaired("junk", 5).items.length).toBeGreaterThan(0);
        expect(repaired({ ...full(), v: 7 }, 5).wallet.aura).toBe(0);
        const junk = [undefined, null, 7, -3, Number.NaN, "x", "", [], [null], [{}], {}, { a: 1 }, true, [[1]], 1e300];
        const keys = Object.keys(full()) as Array<keyof SavedAccount>;
        for (const key of keys) {
            for (const bad of junk) {
                const state = repaired({ ...full(), [key]: bad, ...(key === "v" ? {} : { v: 1 }) }, Date.now());
                const account = open(undefined, state);
                // it can still be used for everything
                account.reward(match, deeds);
                account.questProgress(account.questTypes().map((id) => ({ id, delta: 1 })));
                for (const path of ["profile", "market", "market_mine", "coin_history", "stats", "settings"]) {
                    expect(ask(account, path), `${key} = ${JSON.stringify(bad)}: ${path}`).toBeDefined();
                }
                expect(ask(account, "get_pass", { tryRefreshQuests: true }).success).toBe(true);
                expect(Number.isInteger(coinsOf(account))).toBe(true);
                expect(() => JSON.stringify(account.state)).not.toThrow();
            }
        }
    });

    test("nothing in it that is not allowed", () => {
        const state = repaired({
            ...full(),
            items: [owning(SKIN), owning("outfitThatNeverWas"), { type: "__proto__", source: "x" }, owning(SKIN)],
            offers: [
                { id: OWN_OFFERS + 1, item: SKIN, price: 5, at: 1, sellsAt: 2 },
                { id: 4, item: SKIN, price: priceRange(SKIN).usual, at: 1, sellsAt: 2 },
                { id: OWN_OFFERS + 2, item: "outfitGold", price: priceRange("outfitGold").usual, at: 1, sellsAt: 2 },
            ],
            quests: [{ idx: 9, type: "quest_kills" }, { idx: 0, type: "quest_that_never_was" }],
            passes: { pass_long_night: { xp: -4, claimed: [1, "f2", "f2"] }, pass_that_never_was: { xp: 1 } },
        }, Date.now());
        const own = state.items.map((item) => item.type);
        expect(own).toContain(SKIN);
        expect(own).not.toContain("outfitThatNeverWas");
        expect(new Set(own).size).toBe(own.length);
        expect(state.offers).toEqual([]);
        expect(state.quests).toEqual([]);
        expect(state.passes).toEqual({ [PASS]: { xp: 0, premium: false, claimed: ["f2"] } });
    });

    test("starting over: everything goes but the settings", () => {
        const account = open(undefined, full());
        ask(account, "everything", { on: false, loadout: account.state.loadout });
        ask(account, "delete");
        expect(account.state).toMatchObject({
            wallet: { coins: 1000, aura: 0 },
            passes: {},
            offers: [],
            stats: { matches: 0 },
            settings: { screenShake: false },
            everything: false,
        });
        expect(saves.at(-1)!.state).toEqual(account.state);
        expect(account.state.at).toBeGreaterThan(0);
    });
});

describe("two devices", () => {
    test("nobody loses anything", () => {
        const phone = newAccount(1);
        Object.assign(phone, {
            at: 100,
            wallet: { coins: 900, aura: 700, bestAura: 700 },
            items: [...phone.items, owning(SKIN)],
            passes: { [PASS]: { xp: 500, premium: true, claimed: ["f2", "p1"] } },
            stats: { matches: 9, wins: 0, kills: 20, mostKills: 4, best: 3, time: 900 },
            settings: { screenShake: false },
        });
        const computer = newAccount(1);
        Object.assign(computer, {
            at: 200,
            wallet: { coins: 1500, aura: 100, bestAura: 200 },
            items: [...computer.items, owning("outfitJester")],
            passes: { [PASS]: { xp: 800, premium: false, claimed: ["f2", "f3"] } },
            stats: { matches: 4, wins: 1, kills: 30, mostKills: 11, best: 5, time: 1200 },
            everything: false,
        });
        for (const both of [merged(phone, computer), merged(computer, phone)]) {
            expect(both.wallet).toEqual({ coins: 1500, aura: 700, bestAura: 700 });
            const types = both.items.map((item) => item.type);
            expect(types).toEqual(expect.arrayContaining([SKIN, "outfitJester"]));
            expect(new Set(types).size).toBe(types.length);
            expect(both.passes[PASS]).toMatchObject({ xp: 800, premium: true });
            expect([...both.passes[PASS].claimed].sort()).toEqual(["f2", "f3", "p1"]);
            expect(both.stats).toEqual({ matches: 9, wins: 1, kills: 30, mostKills: 11, best: 3, time: 1200 });
            // (what they have set last counts)
            expect(both.everything).toBe(false);
            expect(both.settings).toEqual({ screenShake: false });
        }
    });

    test("the other device's account comes over, or both come together", () => {
        const other = newAccount(1);
        Object.assign(other, { at: 50, stamp: "other", wallet: { coins: 77, aura: 0, bestAura: 0 } });
        const account = open();
        account.take(other, false);
        expect(account.state).toMatchObject({ stamp: "other", wallet: { coins: 77 } });
        expect(saves).toHaveLength(1);
        expect(saves[0].news).toBe("device");

        account.gift(1000);
        account.state.items.push(owning(SKIN));
        account.take({ ...other, wallet: { coins: 5000, aura: 3, bestAura: 3 } }, true);
        expect(account.state.wallet).toEqual({ coins: 5000, aura: 3, bestAura: 3 });
        expect(has(account, SKIN)).toBe(true);
        // (that is a new one, which the other device has to get)
        expect(account.state.stamp).not.toBe("other");
        expect(saves.at(-1)).toMatchObject({ news: "device", state: { stamp: account.state.stamp } });
    });
});
