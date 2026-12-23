import { and, asc, count, desc, eq, lt, min, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type {
    MarketError,
    MarketItemResponse,
    MarketResponse,
    MyMarketResponse,
    TradeResult,
} from "../../../../shared/types/market.ts";
import { ItemStatus, loadout } from "../../../../shared/utils/loadout.ts";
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
} from "../../../../shared/utils/market.ts";
import { db } from "../db/index.ts";
import { itemsTable, marketOffersTable, marketSalesTable, usersTable } from "../db/schema.ts";
import { addCoins, getWallet, lockWallet, NotEnoughCoinsError, type Tx } from "./wallet.ts";

//
// The marketplace: players sell each other what they own, for coins.
//
// A trade is one transaction: coins, item and offer all change hands, or nothing does. So
// nothing can get lost or be there twice, whatever happens in the middle of it.
//
// Two people can want the same thing at the same moment. Everything here takes its locks in
// the same order, so they wait for each other but never both at once:
//   wallets (by user id), offers, items, users
//

/** ends a trade, and takes back whatever it did so far */
class TradeError extends Error {
    constructor(readonly reason: MarketError) {
        super(reason);
    }
}

/** `run` can also return a reason why nothing was traded: then what it cleaned up stays that way */
async function trade(userId: string, run: (tx: Tx) => Promise<MarketError | void>): Promise<TradeResult> {
    try {
        const error = await db.transaction(run);
        if (error) return { success: false, error };
    } catch (err) {
        if (err instanceof TradeError) return { success: false, error: err.reason };
        if (err instanceof NotEnoughCoinsError) return { success: false, error: "not_enough_coins" };
        throw err;
    }
    return { success: true, wallet: await getWallet(userId) };
}

/** nobody owns the same thing twice */
async function giveItem(tx: Tx, userId: string, type: string, source: string) {
    const given = await tx
        .insert(itemsTable)
        .values({ userId, type, source, timeAcquired: Date.now(), status: ItemStatus.New })
        .onConflictDoNothing()
        .returning({ type: itemsTable.type });
    if (given.length === 0) throw new TradeError("already_owned");
}

/** out of somebody's account: from their offers too, and off their character. False if they did not have it */
export async function takeItem(tx: Tx, userId: string, type: string): Promise<boolean> {
    await tx
        .delete(marketOffersTable)
        .where(and(eq(marketOffersTable.sellerId, userId), eq(marketOffersTable.item, type)));
    const taken = await tx
        .delete(itemsTable)
        .where(and(eq(itemsTable.userId, userId), eq(itemsTable.type, type)))
        .returning({ type: itemsTable.type });
    if (taken.length === 0) return false;

    const [user] = await tx
        .select({ loadout: usersTable.loadout })
        .from(usersTable)
        .where(eq(usersTable.id, userId))
        .for("update");
    const left = await tx.select({ type: itemsTable.type }).from(itemsTable).where(eq(itemsTable.userId, userId));
    await tx
        .update(usersTable)
        .set({ loadout: loadout.validateWithAvailableItems(user.loadout, left) })
        .where(eq(usersTable.id, userId));
    return true;
}

/** puts something up for sale, or asks another price for it */
export function sellItem(userId: string, item: string, price: number): Promise<TradeResult> {
    return trade(userId, async (tx) => {
        await lockWallet(tx, userId);
        const [owned] = await tx
            .select()
            .from(itemsTable)
            .where(and(eq(itemsTable.userId, userId), eq(itemsTable.type, item)));
        if (!owned) throw new TradeError("not_yours");
        const problem = sellProblem(owned, Date.now());
        if (problem) throw new TradeError(problem);
        if (!isFairPrice(item, price)) throw new TradeError("bad_price");

        // (another price for something that is up already is no new offer)
        await tx
            .delete(marketOffersTable)
            .where(and(eq(marketOffersTable.sellerId, userId), eq(marketOffersTable.item, item)));
        const [{ open }] = await tx
            .select({ open: count() })
            .from(marketOffersTable)
            .where(eq(marketOffersTable.sellerId, userId));
        if (open >= MarketRules.maxOffers) throw new TradeError("too_many_offers");
        await tx.insert(marketOffersTable).values({ sellerId: userId, item, price });
    });
}

export function cancelOffer(userId: string, id: number): Promise<TradeResult> {
    return trade(userId, async (tx) => {
        await lockWallet(tx, userId);
        const gone = await tx
            .delete(marketOffersTable)
            .where(and(eq(marketOffersTable.id, id), eq(marketOffersTable.sellerId, userId)))
            .returning({ id: marketOffersTable.id });
        if (gone.length === 0) throw new TradeError("gone");
    });
}

/** `price` is what the buyer saw: nobody pays another one */
export function buyOffer(buyerId: string, id: number, price: number): Promise<TradeResult> {
    return trade(buyerId, async (tx) => {
        const [seen] = await tx.select().from(marketOffersTable).where(eq(marketOffersTable.id, id));
        if (!seen) throw new TradeError("gone");
        const { sellerId, item } = seen;
        if (sellerId === buyerId) throw new TradeError("own_offer");
        for (const userId of [buyerId, sellerId].sort()) await lockWallet(tx, userId);

        // whoever comes first gets it. All the others waited above, and find nothing here
        const [offer] = await tx.delete(marketOffersTable).where(eq(marketOffersTable.id, id)).returning();
        if (!offer) throw new TradeError("gone");
        if (offer.price !== price) throw new TradeError("price_changed");
        // (the rules may have changed since it was put up)
        if (!isTradable(item) || !isFairPrice(item, price)) return "gone";
        if (!await takeItem(tx, sellerId, item)) return "gone";

        await giveItem(tx, buyerId, item, "market");
        const fee = marketFee(price);
        await addCoins(tx, buyerId, -price, "market_buy", item);
        await addCoins(tx, sellerId, price - fee, "market_sell", item);
        await tx.insert(marketSalesTable).values({ item, price, fee, sellerId, buyerId });
    });
}

/** the game's own shop, which has a few things every day */
export function buyFromShop(userId: string, item: string, price: number): Promise<TradeResult> {
    return trade(userId, async (tx) => {
        const found = dailyShop(shopDay(Date.now())).find((s) => s.item === item);
        if (!found) throw new TradeError("gone");
        if (found.price !== price) throw new TradeError("price_changed");
        await lockWallet(tx, userId);
        await giveItem(tx, userId, item, "shop");
        await addCoins(tx, userId, -price, "shop_buy", item);
    });
}

/** the shop takes everything that can be sold, at once, for the lowest price */
export function sellToShop(userId: string, item: string, price: number): Promise<TradeResult> {
    return trade(userId, async (tx) => {
        await lockWallet(tx, userId);
        const [owned] = await tx
            .select()
            .from(itemsTable)
            .where(and(eq(itemsTable.userId, userId), eq(itemsTable.type, item)));
        if (!owned) throw new TradeError("not_yours");
        const problem = sellProblem(owned, Date.now());
        if (problem) throw new TradeError(problem);
        if (shopPays(item) !== price) throw new TradeError("price_changed");
        await takeItem(tx, userId, item);
        await addCoins(tx, userId, price, "shop_sell", item);
    });
}

/** everything there is, for a first look */
export async function getMarket(userId: string): Promise<MarketResponse> {
    const { item, price } = marketOffersTable;
    const rows = await db.select({ item, offers: count(), from: min(price) }).from(marketOffersTable).groupBy(item);
    const now = Date.now();
    return {
        success: true,
        entries: rows
            .filter((row) => isTradable(row.item))
            .map((row) => ({ item: row.item, offers: row.offers, from: row.from ?? 0 })),
        shop: dailyShop(shopDay(now)),
        shopChangesIn: nextShopDay(now) - now,
        wallet: await getWallet(userId),
    };
}

/** who asks how much for something, and what it went for lately */
export async function getMarketItem(userId: string, item: string): Promise<MarketItemResponse> {
    const offers = await db
        .select({
            id: marketOffersTable.id,
            price: marketOffersTable.price,
            sellerId: marketOffersTable.sellerId,
            seller: usersTable.username,
        })
        .from(marketOffersTable)
        .innerJoin(usersTable, eq(usersTable.id, marketOffersTable.sellerId))
        .where(eq(marketOffersTable.item, item))
        .orderBy(asc(marketOffersTable.price), asc(marketOffersTable.id))
        .limit(40);
    const [{ all }] = await db
        .select({ all: count() })
        .from(marketOffersTable)
        .where(eq(marketOffersTable.item, item));
    const sales = await db
        .select({ price: marketSalesTable.price, at: marketSalesTable.createdAt })
        .from(marketSalesTable)
        .where(eq(marketSalesTable.item, item))
        .orderBy(desc(marketSalesTable.id))
        .limit(30);
    return {
        success: true,
        item,
        offers: offers.map(({ id, price, seller, sellerId }) => ({ id, price, seller, mine: sellerId === userId })),
        count: all,
        sales: sales.map(({ price, at }) => ({ price, at: at.getTime() })),
    };
}

/** what somebody has for sale and what they sold. They have seen those sales then */
export async function getMyMarket(userId: string): Promise<MyMarketResponse> {
    const others = alias(marketOffersTable, "others");
    const offers = await db
        .select({
            id: marketOffersTable.id,
            item: marketOffersTable.item,
            price: marketOffersTable.price,
            at: marketOffersTable.createdAt,
            cheaper: count(others.id),
        })
        .from(marketOffersTable)
        .leftJoin(others, and(eq(others.item, marketOffersTable.item), lt(others.price, marketOffersTable.price)))
        .where(eq(marketOffersTable.sellerId, userId))
        .groupBy(marketOffersTable.id)
        .orderBy(desc(marketOffersTable.id));
    const sales = await db
        .select()
        .from(marketSalesTable)
        .where(eq(marketSalesTable.sellerId, userId))
        .orderBy(desc(marketSalesTable.id))
        .limit(30);
    if (sales.some((sale) => sale.fresh)) {
        await db
            .update(marketSalesTable)
            .set({ fresh: false })
            .where(and(eq(marketSalesTable.sellerId, userId), eq(marketSalesTable.fresh, true)));
    }
    return {
        success: true,
        offers: offers.map((offer) => ({ ...offer, at: offer.at.getTime() })),
        sales: sales.map(({ item, price, fee, createdAt, fresh }) => ({
            item,
            price,
            got: price - fee,
            at: createdAt.getTime(),
            fresh,
        })),
    };
}

/** how many of somebody's things were sold since they last looked */
export async function countFreshSales(userId: string): Promise<number> {
    const [{ sold }] = await db
        .select({ sold: count() })
        .from(marketSalesTable)
        .where(and(eq(marketSalesTable.sellerId, userId), eq(marketSalesTable.fresh, true)));
    return sold;
}

/** every night: what nobody looks at any more, and offers that do not fit the rules of today */
export async function cleanupMarket() {
    await db.delete(marketSalesTable).where(lt(marketSalesTable.createdAt, sql`now() - interval '1 year'`));
    const offers = await db.select().from(marketOffersTable);
    for (const { id, item, price } of offers) {
        if (isTradable(item) && isFairPrice(item, price)) continue;
        await db.delete(marketOffersTable).where(eq(marketOffersTable.id, id));
    }
}
