import { beforeEach, describe, expect, test, vi } from "vitest";
import { Config } from "../../server/src/config.ts";
import type { BotSettings } from "../../server/src/game/botSettings.ts";
import { Browser, useDatabase } from "./apiTestHelpers.ts";

//
// What the admin menu asks the server from the start screen: how the bots of the next matches
// are, and coins to try the market with. All of it only with the owner key.
//

/** (the real one writes into the owner's own survev-config.hjson: not from a test) */
const saved = vi.hoisted(() => ({ enabled: true, botCount: 50, difficulty: "easy" }) as BotSettings);
vi.mock("../../server/src/game/botSettings.ts", () => ({
    readBotSettings: () => ({ ...saved }),
    saveBotCount: (botCount: number) => Object.assign(saved, { botCount, enabled: botCount > 0 }),
    saveBotDifficulty: (difficulty: BotSettings["difficulty"]) => Object.assign(saved, { difficulty }),
}));

useDatabase(() => {
    Config.secrets.SURVEV_OWNER_KEY = "the-owners-own-key";
});

const key = "the-owners-own-key";
const coins = async (browser: Browser) => (await browser.post("user/wallet")).wallet.coins as number;

beforeEach(() => void Object.assign(saved, { enabled: true, botCount: 50, difficulty: "easy" }));

describe("the bots of the next matches", () => {
    test("with the key one hears how they are, signed in or not", async () => {
        expect(await new Browser().post("owner/bots", { key })).toEqual({
            status: 200,
            success: true,
            botCount: 50,
            difficulty: "easy",
        });
    });

    test("and changes one thing without the other", async () => {
        const owner = new Browser();
        expect(await owner.post("owner/bots", { key, difficulty: "real" })).toMatchObject({
            botCount: 50,
            difficulty: "real",
        });
        expect(await owner.post("owner/bots", { key, botCount: 20 })).toMatchObject({
            botCount: 20,
            difficulty: "real",
        });
        expect(saved).toEqual({ enabled: true, botCount: 20, difficulty: "real" });
    });

    test("none at all is a number too", async () => {
        expect(await new Browser().post("owner/bots", { key, botCount: 0 })).toMatchObject({ botCount: 0 });
        expect(saved.enabled).toBe(false);
        // (whoever switched them off in the file, but left the number)
        Object.assign(saved, { enabled: false, botCount: 50 });
        expect(await new Browser().post("owner/bots", { key })).toMatchObject({ botCount: 0 });
    });

    test.for([
        { botCount: 80 },
        { botCount: -1 },
        { botCount: 2.5 },
        { difficulty: "impossible" },
    ])("nonsense changes nothing: %o", async (change) => {
        expect((await new Browser().post("owner/bots", { key, ...change })).status).toBe(400);
        expect(saved).toEqual({ enabled: true, botCount: 50, difficulty: "easy" });
    });
});

describe("without the right key", () => {
    test("nothing happens", async () => {
        const somebody = await Browser.player("Curious");
        const before = await coins(somebody);
        for (const wrong of ["", "admin", `${key} `, "x".repeat(64)]) {
            // (each from somewhere else, or they would have to wait)
            somebody.address = `10.9.9.${wrong.length}`;
            const no = { status: 403, success: false, error: "wrong_key" };
            expect(await somebody.post("owner/bots", { key: wrong, botCount: 1 })).toEqual(no);
            expect(await somebody.post("owner/coins", { key: wrong, coins: 1000 })).toEqual(no);
        }
        expect((await somebody.post("owner/bots", { botCount: 1 })).status).toBe(400);
        expect(saved.botCount).toBe(50);
        expect(await coins(somebody)).toBe(before);
    });

    test("whoever keeps guessing has to wait, and then the right one does not help either", async () => {
        const guesser = new Browser();
        const tries = [];
        for (let i = 0; i < 12; i++) tries.push((await guesser.post("owner/bots", { key: `guess ${i}` })).status);
        expect(tries.slice(0, 8)).toEqual(Array(8).fill(403));
        expect(tries.slice(-3)).toEqual([429, 429, 429]);
        expect(await guesser.post("owner/bots", { key })).toMatchObject({ status: 429, error: "rate_limited" });
        // (nobody else has to)
        expect((await new Browser().post("owner/bots", { key })).status).toBe(200);
    });
});

describe("coins", () => {
    test("go to whoever is signed in, and the book says where they came from", async () => {
        const owner = await Browser.player("Owner");
        const before = await coins(owner);
        const answer = await owner.post("owner/coins", { key, coins: 1000 });
        expect(answer).toMatchObject({ status: 200, success: true, wallet: { coins: before + 1000 } });
        expect(await coins(owner)).toBe(before + 1000);
        const { entries } = await owner.post("user/coin_history");
        expect(entries[0]).toMatchObject({ amount: 1000, reason: "owner" });
    });

    test("not to a guest", async () => {
        expect((await new Browser().post("owner/coins", { key, coins: 1000 })).status).toBe(401);
    });

    test("not by the million", async () => {
        const owner = await Browser.player("Greedy");
        const before = await coins(owner);
        for (const coins of [0, -500, 10_001, 1.5]) {
            expect((await owner.post("owner/coins", { key, coins })).status).toBe(400);
        }
        expect(await coins(owner)).toBe(before);
    });
});
