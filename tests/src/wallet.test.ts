import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, test, vi } from "vitest";
import { AuraRanks, PayRules } from "../../shared/utils/aura.ts";
import { api, Browser, useDatabase } from "./apiTestHelpers.ts";

//
// Coins and aura in people's accounts.
//

vi.setConfig({ testTimeout: 30_000 });
useDatabase();

let n = 0;
let player: Browser;
beforeEach(async () => {
    player = await Browser.player(`Player${n++}`);
});

const reward = (more: object = {}) => ({
    code: randomUUID(),
    userId: player.userId as string | null,
    gameId: `game${n++}`,
    coins: 50,
    aura: 40,
    xp: 100,
    ...more,
});
const pay = (more?: object) => Browser.tell("match_reward", reward(more));
const wallet = async (of = player) => (await of.post("user/wallet")).wallet;
/** the wallet has to be what all entries in the ledger add up to */
async function balances(of = player) {
    const rows = (await api.db.select().from(api.schema.coinLedgerTable)).filter((r) => r.userId === of.userId);
    rows.sort((a, b) => a.id - b.id);
    let sum = 0;
    for (const row of rows) {
        sum += row.amount;
        expect(row.balance).toBe(sum);
    }
    expect((await wallet(of)).coins).toBe(sum);
    return rows;
}
const wal = () => import("../../server/src/api/economy/wallet.ts");

describe("what a match pays", () => {
    test("nothing at first", async () => {
        expect(await wallet()).toEqual({ coins: 0, aura: 0, bestAura: 0 });
        expect((await player.post("user/profile")).wallet).toEqual({ coins: 0, aura: 0, bestAura: 0 });
        expect((await player.post("user/coin_history")).entries).toEqual([]);
    });

    test("arrives in the account and in its history", async () => {
        expect((await pay()).status).toBe(200);
        expect(await wallet()).toEqual({ coins: 50, aura: 40, bestAura: 40 });
        const { entries } = await player.post("user/coin_history");
        expect(entries).toMatchObject([{ amount: 50, balance: 50, reason: "match", item: "" }]);
        expect(Math.abs(entries[0].at - Date.now())).toBeLessThan(60_000);
        expect((await player.post("user/profile")).wallet.coins).toBe(50);
        await balances();
    });

    test("once, even when it is told several times", async () => {
        const body = reward();
        const all = await Promise.all([1, 2, 3].map(() => Browser.tell("match_reward", body)));
        expect(all.map((r) => r.status)).toEqual([200, 200, 200]);
        // or with another code for the same match
        await Browser.tell("match_reward", { ...body, code: randomUUID() });
        expect((await wallet()).coins).toBe(50);
    });

    test("only when a match server says so", async () => {
        const body = reward();
        expect((await player.post("private/match_reward", body)).status).toBe(403);
        expect((await player.post("private/match_reward", body, { "survev-api-key": "guess" })).status).toBe(403);
        for (const odd of [{ coins: -5 }, { coins: 1.5 }, { coins: 1e9 }, { aura: 1e9 }, { code: "x" }]) {
            expect((await pay(odd)).status, JSON.stringify(odd)).toBe(400);
        }
        expect((await wallet()).coins).toBe(0);
    });

    test("after a good day fewer coins, and the next day all of them again", async () => {
        for (let i = 0; i < 6; i++) await pay({ coins: 500 });
        const { daily, after } = PayRules;
        expect((await wallet()).coins).toBe(daily + (3000 - daily) * after);
        const { userWalletTable } = api.schema;
        await api.db.update(userWalletTable).set({ day: "2020-01-01" });
        const before = (await wallet()).coins;
        await pay({ coins: 500 });
        expect((await wallet()).coins).toBe(before + 500);
        await balances();
    });
});

describe("aura", () => {
    test("goes up and down, but not below nothing, and the best is remembered", async () => {
        await pay({ aura: 200 });
        await pay({ aura: -60 });
        expect(await wallet()).toMatchObject({ aura: 140, bestAura: 200 });
        await pay({ aura: -500 });
        expect(await wallet()).toMatchObject({ aura: 0, bestAura: 200 });
    });

    test("a new rank brings its aura, and it stays", async () => {
        const items = async () => (await player.post("user/profile")).items.map((i: any) => [i.type, i.source]);
        expect(await items()).toEqual([]);
        await pay({ aura: AuraRanks[2].from });
        const first = AuraRanks.slice(1, 3).map((r) => [r.item, "aura_rank"]);
        expect(await items()).toEqual(first);
        await pay({ aura: -1000 });
        await pay({ aura: AuraRanks[2].from });
        expect(await items()).toEqual(first);
        // and can be worn
        const loadout = (await player.post("user/profile")).loadout;
        const wear = (aura: string) => player.post("user/loadout", { loadout: { ...loadout, aura } });
        expect((await wear("aura_frost")).loadout.aura).toBe("aura_frost");
        expect((await wear("aura_legend")).loadout.aura).toBe("aura_spark");
    });
});

describe("guests", () => {
    test("bring what they earned when they sign up, once", async () => {
        const mine = reward({ userId: null });
        const other = reward({ userId: null, coins: 30, aura: -10 });
        await Browser.tell("match_reward", mine);
        await Browser.tell("match_reward", other);
        const codes = [mine.code, other.code, other.code, "nonsense"];
        expect(await player.post("user/claim_rewards", { codes })).toMatchObject({
            status: 200,
            coins: 80,
            aura: 30,
            wallet: { coins: 80, aura: 30 },
        });
        // neither twice nor by somebody else
        const thief = await Browser.player(`Thief${n++}`);
        expect((await player.post("user/claim_rewards", { codes })).coins).toBe(0);
        expect((await thief.post("user/claim_rewards", { codes })).coins).toBe(0);
        expect((await wallet(thief)).coins).toBe(0);
        await balances();
    });

    test("cannot take what somebody with an account earned", async () => {
        const theirs = reward();
        await Browser.tell("match_reward", theirs);
        const thief = await Browser.player(`Thief${n++}`);
        expect((await thief.post("user/claim_rewards", { codes: [theirs.code] })).coins).toBe(0);
        expect((await new Browser().post("user/claim_rewards", { codes: [theirs.code] })).status).toBe(401);
    });

    test("have a few days for it", async () => {
        const late = reward({ userId: null });
        await Browser.tell("match_reward", late);
        const old = new Date(Date.now() - 4 * 24 * 60 * 60 * 1000);
        const { matchRewardsTable } = api.schema;
        await api.db.update(matchRewardsTable).set({ createdAt: old });
        expect((await player.post("user/claim_rewards", { codes: [late.code] })).coins).toBe(0);
        const fresh = reward({ userId: null });
        await Browser.tell("match_reward", fresh);
        await (await wal()).cleanupRewards();
        const left = (await api.db.select().from(matchRewardsTable)).filter((r) => !r.userId).map((r) => r.code);
        expect(left).toContain(fresh.code);
        expect(left).not.toContain(late.code);
    });
});

describe("the wallet", () => {
    test("never goes below nothing, however many hands are in it", async () => {
        await pay({ coins: 100 });
        const { addCoins, NotEnoughCoinsError } = await wal();
        const spend = () => api.db.transaction((tx) => addCoins(tx, player.userId, -30, "shop_buy", "outfitRed"));
        const all = await Promise.allSettled(Array.from({ length: 8 }, spend));
        const failed = all.filter((r) => r.status === "rejected");
        expect(failed).toHaveLength(5);
        for (const f of failed) expect(f.reason).toBeInstanceOf(NotEnoughCoinsError);
        expect((await wallet()).coins).toBe(10);
        const rows = await balances();
        expect(rows).toHaveLength(4);
    });

    test("knows only whole coins", async () => {
        const { addCoins } = await wal();
        for (const amount of [1.5, Number.NaN, Infinity]) {
            await expect(api.db.transaction((tx) => addCoins(tx, player.userId, amount, "match"))).rejects.toThrow();
        }
    });

    test("takes what the owner gives, by account or by the name of the stats page", async () => {
        const { profile } = await player.post("user/profile");
        await Browser.tell("give_coins", { userId: player.userId, coins: 1000 });
        await Browser.tell("give_coins", { slug: profile.slug, coins: 50 });
        expect((await wallet()).coins).toBe(1050);
        // nobody in particular, or nothing useful
        for (const body of [{ coins: 10 }, { slug: "nobody-1", coins: 10 }]) {
            expect((await Browser.tell("give_coins", body)).message).toBe("User not found");
        }
        expect((await Browser.tell("give_coins", { userId: player.userId, coins: -5 })).status).toBe(400);
        expect((await wallet()).coins).toBe(1050);
    });

    test("is gone with the account", async () => {
        await pay();
        await player.post("user/delete");
        for (const table of [api.schema.userWalletTable, api.schema.coinLedgerTable, api.schema.matchRewardsTable]) {
            const rows = await api.db.select().from(table);
            expect(rows.filter((r) => r.userId === player.userId)).toEqual([]);
        }
    });
});
