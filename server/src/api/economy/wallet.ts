import { and, desc, eq, gt, isNull, lt, or, sql } from "drizzle-orm";
import type { CoinEntry, CoinReason, Wallet } from "../../../../shared/types/economy.ts";
import { AuraRanks, dailyPay } from "../../../../shared/utils/aura.ts";
import type { MatchReward } from "../../game/auraTracker.ts";
import { db } from "../db/index.ts";
import { coinLedgerTable, itemsTable, matchRewardsTable, userWalletTable } from "../db/schema.ts";
import { isUniqueViolation } from "../routes/user/auth/authUtils.ts";
import { addPassXp } from "./pass.ts";

//
// Everybody's coins and aura. Coins only ever move through `addCoins`: it cannot take more
// than there is, however many requests come at once, and it writes every one down.
//

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

const DAY = 24 * 60 * 60 * 1000;
/** guests have this long to sign up for what they earned */
const GUEST_DAYS = 3;
const KEEP_DAYS = 60;

export class NotEnoughCoinsError extends Error {
    constructor() {
        super("not enough coins");
    }
}

/** makes sure there is a wallet, and keeps everybody else from changing it until `tx` is done */
export async function lockWallet(tx: Tx, userId: string) {
    await tx.insert(userWalletTable).values({ userId }).onConflictDoNothing();
    const [wallet] = await tx.select().from(userWalletTable).where(eq(userWalletTable.userId, userId)).for("update");
    return wallet;
}

/** gives coins, or takes them (then `amount` is below zero); returns what is left */
export async function addCoins(
    tx: Tx,
    userId: string,
    amount: number,
    reason: CoinReason,
    item = "",
): Promise<number> {
    if (!Number.isSafeInteger(amount)) throw new Error(`${amount} is no number of coins`);
    const wallet = await lockWallet(tx, userId);
    if (amount === 0) return wallet.coins;
    const balance = wallet.coins + amount;
    if (balance < 0) throw new NotEnoughCoinsError();
    await tx
        .update(userWalletTable)
        .set({ coins: balance, updatedAt: new Date() })
        .where(eq(userWalletTable.userId, userId));
    await tx.insert(coinLedgerTable).values({ userId, amount, balance, reason, item });
    return balance;
}

/** changes somebody's aura, and hands out what comes with a new rank */
export async function addAura(tx: Tx, userId: string, amount: number) {
    const wallet = await lockWallet(tx, userId);
    const aura = Math.max(0, wallet.aura + Math.round(amount));
    const bestAura = Math.max(wallet.bestAura, aura);
    await tx
        .update(userWalletTable)
        .set({ aura, bestAura, updatedAt: new Date() })
        .where(eq(userWalletTable.userId, userId));
    const reached = AuraRanks.filter((rank) => rank.from > wallet.bestAura && rank.from <= bestAura);
    if (reached.length > 0) {
        await tx
            .insert(itemsTable)
            .values(reached.map(({ item }) => ({ userId, type: item, source: "aura_rank", timeAcquired: Date.now() })))
            .onConflictDoNothing();
    }
}

export async function getWallet(userId: string): Promise<Wallet> {
    const wallet = await db.query.userWalletTable.findFirst({
        where: eq(userWalletTable.userId, userId),
        columns: { coins: true, aura: true, bestAura: true },
    });
    return wallet ?? { coins: 0, aura: 0, bestAura: 0 };
}

export async function getHistory(userId: string): Promise<CoinEntry[]> {
    const rows = await db
        .select()
        .from(coinLedgerTable)
        .where(eq(coinLedgerTable.userId, userId))
        .orderBy(desc(coinLedgerTable.id))
        .limit(50);
    return rows.map(({ amount, balance, reason, item, createdAt }) => ({
        amount,
        balance,
        reason: reason as CoinReason,
        item,
        at: createdAt.getTime(),
    }));
}

/** a match's coins, aura and XP; after a good deal of them in one day the coins get fewer */
async function pay(tx: Tx, userId: string, { coins, aura, xp }: { coins: number; aura: number; xp: number }) {
    const wallet = await lockWallet(tx, userId);
    const day = new Date().toISOString().slice(0, 10);
    const today = wallet.day === day ? wallet.dayCoins : 0;
    const paid = dailyPay(coins, today);
    if (paid > 0) {
        await tx.update(userWalletTable).set({ day, dayCoins: today + coins }).where(
            eq(userWalletTable.userId, userId),
        );
        await addCoins(tx, userId, paid, "match");
    }
    await addAura(tx, userId, aura);
    await addPassXp(tx, userId, xp);
    return paid;
}

/** what somebody's match paid. Told twice it still only pays once */
export async function rewardMatch(reward: MatchReward) {
    await db.transaction(async (tx) => {
        const fresh = await tx
            .insert(matchRewardsTable)
            .values(reward)
            .onConflictDoNothing()
            .returning({ code: matchRewardsTable.code });
        if (fresh.length > 0 && reward.userId) await pay(tx, reward.userId, reward);
    });
}

/** somebody who played as a guest has an account now: what they earned goes there */
export async function claimRewards(userId: string, codes: string[]) {
    const sum = { coins: 0, aura: 0 };
    for (const code of new Set(codes)) {
        try {
            await db.transaction(async (tx) => {
                const [reward] = await tx
                    .update(matchRewardsTable)
                    .set({ userId })
                    .where(and(
                        eq(matchRewardsTable.code, code),
                        isNull(matchRewardsTable.userId),
                        gt(matchRewardsTable.createdAt, new Date(Date.now() - GUEST_DAYS * DAY)),
                    ))
                    .returning();
                if (!reward) return;
                sum.coins += await pay(tx, userId, reward);
                sum.aura += reward.aura;
            });
        } catch (err) {
            // (they were in the same match twice, once signed in)
            if (!isUniqueViolation(err)) throw err;
        }
    }
    return sum;
}

/** every night: what no guest came back for, and what is too old to matter */
export async function cleanupRewards() {
    const before = (days: number) => new Date(Date.now() - days * DAY);
    await db.delete(matchRewardsTable).where(or(
        and(isNull(matchRewardsTable.userId), lt(matchRewardsTable.createdAt, before(GUEST_DAYS))),
        lt(matchRewardsTable.createdAt, before(KEEP_DAYS)),
    ));
    await db.delete(coinLedgerTable).where(lt(coinLedgerTable.createdAt, sql`now() - interval '1 year'`));
}
