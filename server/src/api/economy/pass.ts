import { and, eq, inArray } from "drizzle-orm";
import { PassDefs } from "../../../../shared/defs/gameObjects/passDefs.ts";
import type { ClaimPassResponse, PassState } from "../../../../shared/types/user.ts";
import { ItemStatus } from "../../../../shared/utils/loadout.ts";
import { type ClaimedPrize, passUtil } from "../../../../shared/utils/passUtil.ts";
import { Config } from "../../config.ts";
import { db } from "../db/index.ts";
import { itemsTable, userPassTable, type UserPassTableSelect } from "../db/schema.ts";
import { takeItem } from "./market.ts";
import { addCoins, getWallet, lockWallet, type Tx } from "./wallet.ts";

//
// The battle pass: XP from matches and quests, and the rewards that people take for it. The
// rules are in shared/utils/passUtil.ts.
//
// Locks, in this order (the market's come after them): the wallet, the row of the pass.
//

const mine = (userId: string, type: string) => and(eq(userPassTable.userId, userId), eq(userPassTable.passType, type));

/** somebody's row, made if there is none; nobody else changes it until `tx` is done */
async function lockPass(tx: Tx, userId: string, type: string): Promise<UserPassTableSelect> {
    await tx.insert(userPassTable).values({ userId, passType: type }).onConflictDoNothing();
    const [pass] = await tx.select().from(userPassTable).where(mine(userId, type)).for("update");
    return pass;
}

function change(tx: Tx, pass: UserPassTableSelect, to: Partial<UserPassTableSelect>) {
    Object.assign(pass, to);
    return tx
        .update(userPassTable)
        .set({ ...to, updatedAt: new Date() })
        .where(mine(pass.userId, pass.passType));
}

/** how the client gets to see it */
export function passState({ passType, totalXp, premium, claimed }: UserPassTableSelect): PassState {
    const { level, xp } = passUtil.getPassLevelAndXp(passType, totalXp);
    return { type: passType, totalXp, level, xp, premium, claimed };
}

export async function addPassXp(tx: Tx, userId: string, xp: number) {
    // (an empty name in the settings: no pass)
    if (xp <= 0 || !PassDefs[Config.passType]) return;
    const pass = await lockPass(tx, userId, Config.passType);
    await change(tx, pass, { totalXp: pass.totalXp + xp });
}

/** takes these rewards, as far as they can have them; all others are left alone */
export async function claimPass(userId: string, keys: readonly string[]): Promise<ClaimPassResponse> {
    const type = Config.passType;
    const got: ClaimedPrize[] = [];
    const pass = await db.transaction(async (tx) => {
        await lockWallet(tx, userId);
        const pass = await lockPass(tx, userId, type);
        const prizes = passUtil
            .claimable(type, { ...pass, xp: pass.totalXp })
            .filter((prize) => keys.includes(prize.key));
        if (prizes.length === 0) return pass;

        const items = prizes.flatMap((prize) => prize.item ?? []);
        const owned = items.length === 0 ? [] : await tx
            .select({ type: itemsTable.type, source: itemsTable.source })
            .from(itemsTable)
            .where(and(eq(itemsTable.userId, userId), inArray(itemsTable.type, items)));
        for (const prize of prizes) {
            const one = passUtil.open(type, prize, owned.find((item) => item.type === prize.item)?.source);
            got.push(one);
            if (!one.item) continue;
            await tx.insert(itemsTable).values({
                userId,
                type: one.item,
                source: passUtil.source(type, prize.track),
                timeAcquired: Date.now(),
                // (they have just seen it: that is how they took it)
                status: ItemStatus.Confirmed,
            });
        }
        await addCoins(tx, userId, got.reduce((sum, one) => sum + one.coins, 0), "pass");
        await change(tx, pass, { claimed: [...pass.claimed, ...prizes.map((prize) => prize.key)] });
        return pass;
    });
    return { success: true, got, pass: passState(pass), wallet: await getWallet(userId) };
}

/** they have bought it */
export async function givePremium(tx: Tx, userId: string, type: string) {
    const pass = await lockPass(tx, userId, type);
    await change(tx, pass, { premium: true });
    return passState(pass);
}

/**
 * The money went back, and so does what it bought. What they have sold or spent by then is
 * gone: those rewards stay taken, so that nobody gets them twice by paying and asking for
 * the money again and again.
 */
export async function takePremium(tx: Tx, userId: string, type: string) {
    const wallet = await lockWallet(tx, userId);
    const pass = await lockPass(tx, userId, type);
    const bought = await tx
        .select({ type: itemsTable.type })
        .from(itemsTable)
        .where(and(eq(itemsTable.userId, userId), eq(itemsTable.source, passUtil.source(type, "paid"))));
    for (const item of bought) await takeItem(tx, userId, item.type);

    const taken = passUtil.prizes(type).filter((prize) => prize.track === "paid" && pass.claimed.includes(prize.key));
    const coins = taken.reduce((sum, prize) => sum + (prize.coins ?? 0), 0);
    const spent = wallet.coins < coins;
    await addCoins(tx, userId, -Math.min(wallet.coins, coins), "pass");

    const back = new Set(
        taken
            .filter((prize) => prize.item ? bought.some((item) => item.type === prize.item) : !spent)
            .map((prize) => prize.key),
    );
    await change(tx, pass, { premium: false, claimed: pass.claimed.filter((key) => !back.has(key)) });
}
