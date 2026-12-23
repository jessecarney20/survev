import { PassDefs } from "../../../shared/defs/gameObjects/passDefs.ts";
import { QuestDefs } from "../../../shared/defs/gameObjects/questDefs.ts";
import { UnlockDefs } from "../../../shared/defs/gameObjects/unlockDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import type { SettingsResponse, SyncedSettings } from "../../../shared/types/account.ts";
import type {
    ClaimResponse,
    CoinReason,
    HistoryResponse,
    Wallet,
    WalletResponse,
} from "../../../shared/types/economy.ts";
import type {
    MarketError,
    MarketItemResponse,
    MarketOffer,
    MarketResponse,
    MyMarketResponse,
    TradeResult,
} from "../../../shared/types/market.ts";
import {
    type AccountNews,
    OFFLINE_MODES,
    type OfflineStats,
    type SavedAccount,
    type SavedQuest,
} from "../../../shared/types/offline.ts";
import type {
    ClaimPassResponse,
    GetPassResponse,
    PassCheckoutResponse,
    PassState,
    ProfileResponse,
    UsernameResponse,
} from "../../../shared/types/user.ts";
import { AuraRanks, dailyPay, type MatchDeeds } from "../../../shared/utils/aura.ts";
import { type Item, ItemStatus, type Loadout, loadout as loadouts } from "../../../shared/utils/loadout.ts";
import {
    dailyShop,
    isFairPrice,
    isTradable,
    marketFee,
    MarketRules,
    nextShopDay,
    sellProblem,
    shopDay,
    shopPays,
    tradableItems,
} from "../../../shared/utils/market.ts";
import { type ClaimedPrize, passUtil } from "../../../shared/utils/passUtil.ts";
import { util } from "../../../shared/utils/util.ts";
import { Config } from "../config.ts";
import type { MatchReward } from "../game/auraTracker.ts";
import { questHelpers } from "../utils/questHelpers.ts";
import { botOffer, botOffers, botSales, OWN_OFFERS, timeToSell } from "./traders.ts";

//
// The one account there is without a server. It answers what the game asks a server under
// /api/user/, in the same words and by the same rules (server/src/api/economy); only the
// others in the market are bots. The page keeps it from one visit to the next.
//

/** enough for a look round the market */
const WELCOME = 1000;
const KEEP = 50;
const DAY = 24 * 60 * 60 * 1000;
const QUESTS = 2;

/** ends a trade. Nothing has been changed yet when it is thrown */
class TradeError extends Error {
    constructor(readonly reason: MarketError) {
        super(reason);
    }
}

type Pass = SavedAccount["passes"][string];

const stamp = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);

export function newAccount(now: number, loadout?: Loadout | null): SavedAccount {
    return {
        v: 1,
        stamp: stamp(),
        at: 0,
        wallet: { coins: WELCOME, aura: 0, bestAura: 0 },
        day: "",
        dayCoins: 0,
        items: UnlockDefs.unlock_new_account.unlocks.map((type) => ({
            type,
            source: "unlock_new_account",
            timeAcquired: now,
            status: ItemStatus.Ackd,
        })),
        loadout: loadouts.validate(loadout ?? {} as Loadout),
        ledger: [{ amount: WELCOME, balance: WELCOME, reason: "welcome", item: "", at: now }],
        passes: {},
        quests: [],
        offers: [],
        sales: [],
        bought: [],
        settings: null,
        settingsRev: 0,
        stats: { matches: 0, wins: 0, kills: 0, mostKills: 0, best: 0, time: 0 },
        everything: true,
    };
}

const count = (n: unknown, most = 1e9) =>
    typeof n === "number" && Number.isFinite(n) ? Math.max(0, Math.min(most, Math.floor(n))) : 0;
const list = <T>(x: unknown, good: (one: T) => boolean): T[] =>
    Array.isArray(x) ? x.filter((one) => !!one && typeof one === "object" && good(one as T)) : [];
const known = (type: unknown) => typeof type === "string" && !!GameObjectDefs.typeToDefSafe(type);

/** What was put away may be from an older version of the game, or damaged: whatever is good of it stays. */
export function repaired(saved: unknown, now: number): SavedAccount {
    const fresh = newAccount(now);
    if (!saved || typeof saved !== "object" || (saved as SavedAccount).v !== 1) return fresh;
    const s = structuredClone(saved) as Partial<SavedAccount>;
    const items = new Map<string, Item>();
    for (
        const { type, source, timeAcquired, status } of [
            ...fresh.items,
            ...list<Item>(s.items, (item) => known(item.type) && typeof item.source === "string"),
        ]
    ) items.set(type, { type, source, timeAcquired: count(timeAcquired, Infinity), status: count(status, 2) });

    const passes: SavedAccount["passes"] = {};
    for (const [type, pass] of Object.entries(s.passes ?? {})) {
        if (!PassDefs[type] || !pass) continue;
        const keys = Array.isArray(pass.claimed) ? pass.claimed.filter((key) => typeof key === "string") : [];
        passes[type] = { xp: count(pass.xp), premium: pass.premium === true, claimed: [...new Set(keys)] };
    }
    const stats = { ...fresh.stats };
    for (const key in stats) stats[key as keyof OfflineStats] = count(s.stats?.[key as keyof OfflineStats]);
    let { loadout } = fresh;
    try {
        loadout = loadouts.validate(s.loadout ?? {} as Loadout);
    } catch {
        // (then they wear what everybody begins with)
    }
    return {
        ...fresh,
        stamp: typeof s.stamp === "string" && s.stamp ? s.stamp : fresh.stamp,
        at: count(s.at, Infinity),
        wallet: {
            coins: count(s.wallet?.coins),
            aura: count(s.wallet?.aura),
            bestAura: Math.max(count(s.wallet?.bestAura), count(s.wallet?.aura)),
        },
        day: typeof s.day === "string" ? s.day : "",
        dayCoins: count(s.dayCoins),
        items: [...items.values()],
        loadout,
        ledger: list(s.ledger, (entry: SavedAccount["ledger"][number]) => Number.isFinite(entry.amount)).slice(0, KEEP),
        passes,
        quests: list(
            s.quests,
            (quest: SavedQuest) => !!QuestDefs[quest.type] && quest.idx >= 0 && quest.idx < QUESTS,
        ),
        offers: list(
            s.offers,
            (offer: SavedAccount["offers"][number]) =>
                items.has(offer.item) && isTradable(offer.item) && isFairPrice(offer.item, offer.price)
                && offer.id >= OWN_OFFERS && Number.isFinite(offer.sellsAt),
        ),
        sales: list(
            s.sales,
            (sale: SavedAccount["sales"][number]) => known(sale.item) && Number.isFinite(sale.price),
        ).slice(0, KEEP),
        bought: list(s.bought, (one: SavedAccount["bought"][number]) => Number.isInteger(one.id)),
        settings: s.settings && typeof s.settings === "object" ? s.settings : null,
        settingsRev: count(s.settingsRev),
        stats,
        everything: s.everything !== false,
    };
}

/**
 * Something happened on two devices that did not know of each other. Nobody loses anything
 * by it: what they own comes together, and of the numbers the higher one counts.
 */
export function merged(a: SavedAccount, b: SavedAccount): SavedAccount {
    const [late, early] = a.at >= b.at ? [a, b] : [b, a];
    const items = new Map(early.items.map((item) => [item.type, item]));
    for (const item of late.items) items.set(item.type, item);
    const passes = { ...early.passes };
    for (const [type, pass] of Object.entries(late.passes)) {
        const other = early.passes[type];
        passes[type] = {
            xp: Math.max(pass.xp, other?.xp ?? 0),
            premium: pass.premium || !!other?.premium,
            claimed: [...new Set([...pass.claimed, ...other?.claimed ?? []])],
        };
    }
    const stats = { ...late.stats };
    for (const key in stats) {
        const at = key as keyof OfflineStats;
        const two = [stats[at], early.stats[at]];
        // (the best place is the lowest, and 0 is none)
        stats[at] = at === "best" ? Math.min(...two.map((n) => n || Infinity)) : Math.max(...two);
        if (!Number.isFinite(stats[at])) stats[at] = 0;
    }
    return {
        ...late,
        wallet: {
            coins: Math.max(a.wallet.coins, b.wallet.coins),
            aura: Math.max(a.wallet.aura, b.wallet.aura),
            bestAura: Math.max(a.wallet.bestAura, b.wallet.bestAura),
        },
        items: [...items.values()],
        passes,
        stats,
        settings: late.settings ?? early.settings,
        settingsRev: Math.max(a.settingsRev, b.settingsRev),
    };
}

export class LocalAccount {
    state: SavedAccount;

    constructor(
        saved: SavedAccount | null,
        loadout: Loadout | null,
        /** put it away */
        private readonly changed: (state: SavedAccount, news?: AccountNews) => void,
    ) {
        this.state = saved ? repaired(saved, Date.now()) : newAccount(Date.now(), loadout);
    }

    /** `quietly`: this happens by itself when the page is opened, so it is no reason yet to keep this account */
    private save(news?: AccountNews, quietly = false) {
        this.state.stamp = stamp();
        if (!quietly || this.state.at > 0) this.state.at = Date.now();
        this.changed(this.state, news);
    }

    /** another device has put this away */
    take(other: SavedAccount, merge: boolean) {
        const theirs = repaired(other, Date.now());
        this.state = merge ? merged(this.state, theirs) : theirs;
        if (merge) this.save("device");
        else this.changed(this.state, "device");
    }

    /** what a match lets them wear */
    wear(loadout: Loadout): Loadout {
        return this.state.everything
            ? loadouts.validate(loadout)
            : loadouts.validateWithAvailableItems(loadout, this.state.items);
    }

    //
    // Coins, aura, and what a match brings
    //

    private get wallet(): Wallet {
        return { ...this.state.wallet };
    }

    private coins(amount: number, reason: CoinReason, item = "") {
        if (amount === 0) return;
        const { wallet, ledger } = this.state;
        if (wallet.coins + amount < 0) throw new TradeError("not_enough_coins");
        wallet.coins += amount;
        ledger.unshift({ amount, balance: wallet.coins, reason, item, at: Date.now() });
        ledger.length = Math.min(ledger.length, KEEP);
    }

    private give(type: string, source: string, status = ItemStatus.New) {
        this.state.items.push({ type, source, timeAcquired: Date.now(), status });
    }

    private owned(type: string) {
        return this.state.items.find((item) => item.type === type);
    }

    /** (the owner menu has a button for some coins) */
    gift(coins: number) {
        this.coins(coins, "owner");
        this.save("wallet");
    }

    /** a match is over for them */
    reward({ coins, aura, xp }: MatchReward, { place, kills, time }: MatchDeeds) {
        const { state } = this;
        const day = new Date().toISOString().slice(0, 10);
        const today = state.day === day ? state.dayCoins : 0;
        Object.assign(state, { day, dayCoins: today + coins });
        this.coins(dailyPay(coins, today), "match");

        const { wallet, stats } = state;
        const before = wallet.bestAura;
        wallet.aura = Math.max(0, wallet.aura + Math.round(aura));
        wallet.bestAura = Math.max(before, wallet.aura);
        for (const { from, item } of AuraRanks) {
            if (from > before && from <= wallet.bestAura && !this.owned(item)) this.give(item, "aura_rank");
        }
        this.pass.xp += Math.max(0, xp);

        stats.matches++;
        stats.kills += kills;
        stats.mostKills = Math.max(stats.mostKills, kills);
        stats.time += Math.round(time);
        if (place === 1) stats.wins++;
        if (Number.isFinite(place)) stats.best = Math.min(stats.best || Infinity, place);
        this.save();
    }

    //
    // The battle pass and its quests
    //

    private get pass(): Pass {
        return this.state.passes[Config.passType] ??= { xp: 0, premium: false, claimed: [] };
    }

    private get passState(): PassState {
        const { xp: totalXp, premium, claimed } = this.pass;
        const { level, xp } = passUtil.getPassLevelAndXp(Config.passType, totalXp);
        return { type: Config.passType, totalXp, level, xp, premium, claimed: [...claimed] };
    }

    private newQuest(idx: number, now: number, others: ReadonlySet<string>, rerolling?: string): SavedQuest {
        const beginner = questHelpers.isBeginner(Config.passType, this.pass.xp);
        const types = questHelpers.getAvailableQuestsForModes(OFFLINE_MODES, others, rerolling, beginner);
        return {
            idx,
            type: util.randomItem(types) ?? "quest_kills",
            progress: 0,
            complete: false,
            rerolled: rerolling !== undefined,
            nextRefreshAt: passUtil.getNextQuestRefreshAt(now),
        };
    }

    /** makes sure there are some. `refresh`: new ones where the day is over */
    private refreshQuests(refresh: boolean): SavedQuest[] {
        const { state } = this;
        const now = Date.now();
        for (let idx = 0; idx < QUESTS; idx++) {
            const at = state.quests.findIndex((quest) => quest.idx === idx);
            if (at >= 0 && !(refresh && state.quests[at].nextRefreshAt < now)) continue;
            const others = new Set(state.quests.map((quest) => quest.type));
            const quest = this.newQuest(idx, now, others);
            if (at >= 0) state.quests[at] = quest;
            else state.quests.push(quest);
            this.save(undefined, true);
        }
        return state.quests.sort((a, b) => a.idx - b.idx);
    }

    /** what a match has to look out for */
    questTypes(): string[] {
        return this.refreshQuests(false).filter((quest) => !quest.complete).map((quest) => quest.type);
    }

    questProgress(progress: ReadonlyArray<{ id: string; delta: number }>) {
        for (const { id, delta } of progress) {
            const quest = this.state.quests.find((q) => q.type === id && !q.complete);
            if (!quest || delta <= 0) continue;
            const { target, xp } = QuestDefs[id];
            quest.progress = Math.min(target, quest.progress + delta);
            if (quest.progress < target) continue;
            quest.complete = true;
            this.pass.xp += xp;
        }
        this.save();
    }

    private swapQuest(idx: number): boolean {
        const { quests } = this.state;
        const at = quests.findIndex((quest) => quest.idx === idx);
        const quest = quests[at];
        const now = Date.now();
        const expired = !!quest && quest.nextRefreshAt < now;
        if (!quest || ((quest.rerolled || quest.complete) && !expired)) return false;
        const others = new Set(quests.map((q) => q.type));
        quests[at] = this.newQuest(idx, now, others, expired ? undefined : quest.type);
        this.save();
        return true;
    }

    private claim(keys: readonly string[]): ClaimedPrize[] {
        const type = Config.passType;
        const { pass } = this;
        const got: ClaimedPrize[] = [];
        for (const prize of passUtil.claimable(type, pass)) {
            if (!keys.includes(prize.key)) continue;
            const one = passUtil.open(type, prize, prize.item && this.owned(prize.item)?.source);
            got.push(one);
            if (one.item) this.give(one.item, passUtil.source(type, prize.track), ItemStatus.Confirmed);
            pass.claimed.push(prize.key);
        }
        if (got.length === 0) return got;
        this.coins(got.reduce((sum, one) => sum + one.coins, 0), "pass");
        this.save();
        return got;
    }

    //
    // The market
    //

    /** what the bots ask for something, without what was bought from them already */
    private botOffers(item: string) {
        const { bought } = this.state;
        return botOffers(item, Date.now()).filter((offer) => !bought.some(({ id }) => id === offer.id));
    }

    /** everything there is of one thing, the cheapest first */
    private offers(item: string): MarketOffer[] {
        const bots = this.botOffers(item).map(({ id, price, seller }) => ({ id, price, seller, mine: false }));
        const mine = this.state.offers
            .filter((offer) => offer.item === item)
            .map(({ id, price }) => ({ id, price, seller: "", mine: true }));
        return [...bots, ...mine].sort((a, b) => a.price - b.price || a.id - b.id);
    }

    /** out of the account, and off their character */
    private lose(type: string) {
        const { state } = this;
        state.items = state.items.filter((item) => item.type !== type);
        state.offers = state.offers.filter((offer) => offer.item !== type);
        if (!state.everything) state.loadout = loadouts.validateWithAvailableItems(state.loadout, state.items);
    }

    /** The bots go shopping. Says whether they took something */
    sellSome(): boolean {
        const now = Date.now();
        const sold = this.state.offers.filter((offer) => offer.sellsAt <= now).sort((a, b) => a.sellsAt - b.sellsAt);
        for (const { item, price, sellsAt } of sold) {
            const got = price - marketFee(price);
            this.lose(item);
            this.coins(got, "market_sell", item);
            // (at the time it happened: the page may have been closed)
            this.state.ledger[0].at = sellsAt;
            this.state.sales.unshift({ item, price, got, at: sellsAt, fresh: true });
        }
        this.state.sales.length = Math.min(this.state.sales.length, KEEP);
        return sold.length > 0;
    }

    /** now and then, while the page is open */
    tick() {
        if (this.sellSome()) this.save("wallet");
    }

    private sellable(type: string) {
        const item = this.owned(type);
        if (!item) throw new TradeError("not_yours");
        const problem = sellProblem(item, Date.now());
        if (problem) throw new TradeError(problem);
    }

    private pay(price: number, reason: CoinReason, item: string) {
        if (this.owned(item)) throw new TradeError("already_owned");
        this.coins(-price, reason, item);
    }

    private readonly trades = {
        market_buy: ({ id, price }: { id: number; price: number }) => {
            const { state } = this;
            if (state.offers.some((offer) => offer.id === id)) throw new TradeError("own_offer");
            const now = Date.now();
            const offer = botOffer(id, now);
            if (!offer || state.bought.some((one) => one.id === id)) throw new TradeError("gone");
            if (offer.price !== price) throw new TradeError("price_changed");
            this.pay(price, "market_buy", offer.item);
            this.give(offer.item, "market");
            state.bought = [{ id, at: now }, ...state.bought.filter((one) => one.at > now - 3 * DAY)];
        },
        market_sell: ({ item, price }: { item: string; price: number }) => {
            const { state } = this;
            this.sellable(item);
            if (!isFairPrice(item, price)) throw new TradeError("bad_price");
            const others = state.offers.filter((offer) => offer.item !== item);
            if (others.length >= MarketRules.maxOffers) throw new TradeError("too_many_offers");
            const now = Date.now();
            const id = Math.max(OWN_OFFERS, ...state.offers.map((offer) => offer.id)) + 1;
            const cheaper = this.botOffers(item).filter((offer) => offer.price < price).length;
            const sellsAt = now + timeToSell(item, price, cheaper, Math.random());
            state.offers = [...others, { id, item, price, at: now, sellsAt }];
        },
        market_cancel: ({ id }: { id: number }) => {
            const { state } = this;
            const left = state.offers.filter((offer) => offer.id !== id);
            if (left.length === state.offers.length) throw new TradeError("gone");
            state.offers = left;
        },
        shop_buy: ({ item, price }: { item: string; price: number }) => {
            const found = dailyShop(shopDay(Date.now())).find((s) => s.item === item);
            if (!found) throw new TradeError("gone");
            if (found.price !== price) throw new TradeError("price_changed");
            this.pay(price, "shop_buy", item);
            this.give(item, "shop");
        },
        shop_sell: ({ item, price }: { item: string; price: number }) => {
            this.sellable(item);
            if (shopPays(item) !== price) throw new TradeError("price_changed");
            this.lose(item);
            this.coins(price, "shop_sell", item);
        },
    };

    private trade(name: keyof LocalAccount["trades"], body: never): TradeResult {
        try {
            this.trades[name](body);
        } catch (err) {
            if (err instanceof TradeError) return { success: false, error: err.reason };
            throw err;
        }
        this.save();
        return { success: true, wallet: this.wallet };
    }

    private market(): MarketResponse {
        const now = Date.now();
        return {
            success: true,
            entries: tradableItems().flatMap((item) => {
                const offers = this.offers(item);
                return offers.length > 0 ? [{ item, offers: offers.length, from: offers[0].price }] : [];
            }),
            shop: dailyShop(shopDay(now)),
            shopChangesIn: nextShopDay(now) - now,
            wallet: this.wallet,
        };
    }

    private marketItem(item: string): MarketItemResponse {
        const { state } = this;
        const offers = this.offers(item);
        const took = state.ledger.filter((entry) => entry.reason === "market_buy" && entry.item === item);
        const sales = [
            ...botSales(item, Date.now()),
            ...took.map(({ amount, at }) => ({ price: -amount, at })),
            ...state.sales.filter((sale) => sale.item === item).map(({ price, at }) => ({ price, at })),
        ];
        sales.sort((a, b) => b.at - a.at);
        return { success: true, item, offers: offers.slice(0, 40), count: offers.length, sales: sales.slice(0, 30) };
    }

    private marketMine(): MyMarketResponse {
        const { state } = this;
        const answer: MyMarketResponse = {
            success: true,
            offers: [...state.offers]
                .sort((a, b) => b.id - a.id)
                .map(({ id, item, price, at }) => {
                    const cheaper = this.offers(item).filter((offer) => offer.price < price).length;
                    return { id, item, price, at, cheaper };
                }),
            sales: state.sales.slice(0, 30).map((sale) => ({ ...sale })),
        };
        // (they have seen them now)
        if (state.sales.some((sale) => sale.fresh)) {
            for (const sale of state.sales) sale.fresh = false;
            this.save();
        }
        return answer;
    }

    //
    // The questions
    //

    private readonly answers: Record<string, (body: any) => unknown> = {
        profile: () => {
            const { items, loadout, sales, everything } = this.state;
            return {
                success: true,
                profile: {
                    slug: "you",
                    // (the page knows their name: it is the one from the start screen)
                    username: "",
                    usernameSet: true,
                    linked: true,
                    usernameChangeTime: 0,
                    hasPassword: false,
                },
                loadout,
                items: items.filter((item) => !UnlockDefs.unlock_default.unlocks.includes(item.type)),
                wallet: this.wallet,
                sold: sales.filter((sale) => sale.fresh).length,
                everything,
            } satisfies ProfileResponse;
        },
        wallet: () => ({ success: true, wallet: this.wallet }) satisfies WalletResponse,
        coin_history: () => ({ success: true, entries: this.state.ledger }) satisfies HistoryResponse,
        // (nobody is a guest here)
        claim_rewards: () => ({ success: true, coins: 0, aura: 0, wallet: this.wallet }) satisfies ClaimResponse,
        username: () => ({ result: "success" }) satisfies UsernameResponse,
        loadout: ({ loadout }: { loadout: Loadout }) => {
            this.state.loadout = this.wear(loadout);
            this.save();
            return { loadout: this.state.loadout };
        },
        settings: () => {
            const { settings, settingsRev: rev } = this.state;
            return { settings, rev } satisfies SettingsResponse;
        },
        save_settings: ({ settings }: { settings: SyncedSettings }) => {
            // (the first ones are what the browser came with)
            const first = !this.state.settings;
            this.state.settings = settings;
            this.state.settingsRev++;
            this.save(undefined, first);
            return { rev: this.state.settingsRev };
        },
        set_item_status: ({ status, itemTypes }: { status: ItemStatus; itemTypes: string[] }) => {
            for (const item of this.state.items) if (itemTypes.includes(item.type)) item.status = status;
            this.save(undefined, true);
            return {};
        },
        get_pass: ({ tryRefreshQuests }: { tryRefreshQuests: boolean }) => {
            const now = Date.now();
            const quests = this.refreshQuests(tryRefreshQuests).map(({ nextRefreshAt, ...quest }) => ({
                ...quest,
                target: QuestDefs[quest.type].target,
                timeToRefresh: nextRefreshAt - now,
            }));
            const { passPrice: price, currency } = Config.payments;
            return {
                success: true,
                pass: this.passState,
                offer: { how: "test", price, currency },
                quests,
            } satisfies GetPassResponse;
        },
        refresh_quest: ({ idx }: { idx: number }) => ({ success: this.swapQuest(idx) }),
        pass_claim: ({ keys }: { keys: string[] }) => {
            const got = this.claim(keys);
            return { success: true, got, pass: this.passState, wallet: this.wallet } satisfies ClaimPassResponse;
        },
        pass_checkout: () => {
            this.pass.premium = true;
            this.save();
            return { success: true, pass: this.passState } satisfies PassCheckoutResponse;
        },
        market: () => this.market(),
        market_item: ({ item }: { item: string }) => this.marketItem(item),
        market_mine: () => this.marketMine(),
        reset_stats: () => {
            this.state.stats = newAccount(0).stats;
            this.save();
            return {};
        },
        // all over again. (What they have set up stays, and so does what they can try on)
        delete: () => {
            const { settings, settingsRev, everything } = this.state;
            this.state = { ...newAccount(Date.now()), settings, settingsRev, everything };
            this.save();
            return {};
        },

        // and what only this version of the game asks
        everything: ({ on, loadout }: { on: boolean; loadout: Loadout }) => {
            const { state } = this;
            state.everything = on;
            state.loadout = this.wear(loadout);
            this.save();
            return {};
        },
        stats: () => ({ stats: this.state.stats }),
    };

    /** `path` is what comes after /api/user/. Nothing comes back for what it does not know */
    answer(path: string, body: unknown): unknown {
        this.tick();
        if (Object.hasOwn(this.trades, path)) return this.trade(path as keyof LocalAccount["trades"], body as never);
        return Object.hasOwn(this.answers, path) ? this.answers[path](body ?? {}) : undefined;
    }
}
