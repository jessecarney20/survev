import { createHmac, randomUUID } from "node:crypto";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Config } from "../../server/src/config.ts";
import { PassDefs, PassOnly } from "../../shared/defs/gameObjects/passDefs.ts";
import { QuestDefs, QuestDifficulty } from "../../shared/defs/gameObjects/questDefs.ts";
import { dailyShop, isPaidSource, isSellableSource, shopDay, shopPays } from "../../shared/utils/market.ts";
import { passUtil } from "../../shared/utils/passUtil.ts";
import { api, Browser, useDatabase } from "./apiTestHelpers.ts";

//
// The battle pass: what it hands out, and that nobody gets anything they have not earned or
// paid for, or gets it twice.
//

vi.setConfig({ testTimeout: 30_000 });
useDatabase();

const PASS = "pass_long_night";
const def = PassDefs[PASS];

describe("the rewards", () => {
    test.for(Object.entries(PassDefs))("%s: are in order, and all can be reached", ([type, pass]) => {
        for (const row of [pass.free, pass.paid]) {
            const levels = row.map((reward) => reward.level);
            expect(levels).toEqual([...new Set(levels)].sort((a, b) => a - b));
            for (const { level, item, coins } of row) {
                expect(level).toBeGreaterThanOrEqual(1);
                expect(level).toBeLessThanOrEqual(pass.levels);
                expect(!!item !== !!coins, `level ${level}: one of the two`).toBe(true);
            }
        }
        const items = [...pass.free, ...pass.paid].flatMap((reward) => reward.item ?? []);
        expect(new Set(items).size).toBe(items.length);
        const keys = passUtil.prizes(type).map((prize) => prize.key);
        expect(new Set(keys).size).toBe(pass.free.length + pass.paid.length);
    });

    test("whoever pays gets something on every level", () => {
        expect(def.paid.map((reward) => reward.level)).toEqual(Array.from({ length: 50 }, (_, i) => i + 1));
        expect(def.free.length).toBeGreaterThanOrEqual(25);
    });

    test("the skins made for it are in it, and never in the shop", () => {
        const items = passUtil.prizes(PASS).map((prize) => prize.item);
        for (const skin of PassOnly) expect(items).toContain(skin);
        for (let day = 0; day < 400; day++) {
            for (const { item } of dailyShop(shopDay(Date.now()) + day)) expect(PassOnly.has(item), item).toBe(false);
        }
    });
});

describe("the levels", () => {
    test.for(Object.keys(PassDefs))("%s: every level begins where the one before ends", (type) => {
        const last = passUtil.getPassMaxLevel(type);
        for (let level = 1; level <= last; level++) {
            const xp = passUtil.xpForLevel(type, level);
            expect(passUtil.getPassLevelAndXp(type, xp)).toMatchObject({ level, xp: 0 });
            if (level > 1) expect(passUtil.getPassLevelAndXp(type, xp - 1).level).toBe(level - 1);
        }
        expect(passUtil.getPassLevelAndXp(type, 1e9).level).toBe(last);
    });

    test("nobody starts below the first one", () => {
        expect(passUtil.getPassLevelAndXp(PASS, -50)).toEqual({ level: 1, xp: 0, nextLevelXp: 60 });
    });

    test("it takes some sixty to eighty matches", () => {
        const all = passUtil.xpForLevel(PASS, 50);
        // (a match that goes well pays about 120, and there are two quests a day)
        expect(all / 120).toBeGreaterThan(50);
        expect(all / 100).toBeLessThan(80);
    });
});

describe("what can be taken", () => {
    const keys = (xp: number, premium: boolean, claimed: string[] = []) =>
        passUtil.claimable(PASS, { xp, premium, claimed }).map((prize) => prize.key);
    const at = (level: number) => passUtil.xpForLevel(PASS, level);

    test("only what was reached", () => {
        expect(keys(0, false)).toEqual([]);
        expect(keys(at(2) - 1, false)).toEqual([]);
        expect(keys(at(2), false)).toEqual(["f2"]);
        expect(keys(at(5), false)).toEqual(["f2", "f3", "f4", "f5"]);
    });

    test("the other row only when it is paid for, but then from the first level on", () => {
        expect(keys(0, true)).toEqual(["p1"]);
        expect(keys(at(3), true).sort()).toEqual(["f2", "f3", "p1", "p2", "p3"]);
        expect(keys(1e9, true)).toHaveLength(def.free.length + def.paid.length);
    });

    test("once", () => {
        expect(keys(at(3), true, ["f2", "p1", "p3"]).sort()).toEqual(["f3", "p2"]);
    });

    test("something they have already pays coins", () => {
        const prize = (key: string) => passUtil.prizes(PASS).find((p) => p.key === key)!;
        expect(passUtil.open(PASS, prize("p2"), undefined)).toEqual({ key: "p2", coins: 100 });
        expect(passUtil.open(PASS, prize("f7"), undefined)).toEqual({ key: "f7", item: "outfitParma", coins: 0 });
        expect(passUtil.open(PASS, prize("f7"), "market")).toEqual({
            key: "f7",
            double: "outfitParma",
            coins: shopPays("outfitParma"),
        });
        // (but not when it is from here)
        expect(passUtil.open(PASS, prize("f7"), PASS)).toEqual({ key: "f7", coins: 0 });
        expect(passUtil.open(PASS, prize("p5"), "paid_long_night")).toEqual({ key: "p5", coins: 0 });
    });

    test("what was paid for is known as such", () => {
        expect(passUtil.source(PASS, "free")).toBe("pass_long_night");
        expect(passUtil.source(PASS, "paid")).toBe("paid_long_night");
        for (const track of ["free", "paid"] as const) {
            expect(isSellableSource(passUtil.source(PASS, track))).toBe(true);
            expect(isPaidSource(passUtil.source(PASS, track))).toBe(track === "paid");
        }
    });
});

let n = 0;
let player: Browser;
beforeEach(async () => {
    Object.assign(Config, { passType: PASS });
    player = await Browser.player(`Pass${n++}`);
});
const payments = { ...Config.payments };
afterEach(() => {
    Object.assign(Config.payments, payments);
    vi.unstubAllGlobals();
});

/** a match that was worth so much XP */
const match = (xp: number, more: object = {}) =>
    Browser.tell("match_reward", {
        code: randomUUID(),
        userId: player.userId,
        gameId: `pass-game${n++}`,
        coins: 0,
        aura: 0,
        xp,
        ...more,
    });
/** (a match cannot pay more than 5000) */
async function reach(level: number) {
    let left = passUtil.xpForLevel(PASS, level);
    for (; left > 0; left -= 5000) await match(Math.min(5000, left));
}
const get = async (of = player) => (await of.post("user/get_pass", { tryRefreshQuests: false })).pass;
const claim = (...keys: string[]) => player.post("user/pass_claim", { keys });
const items = async (of = player) =>
    (await api.db.select().from(api.schema.itemsTable)).filter((item) => item.userId === of.userId);
const coins = async (of = player) => (await of.post("user/wallet")).wallet.coins as number;
const purchases = async (of = player) =>
    (await api.db.select().from(api.schema.purchasesTable)).filter((p) => p.userId === of.userId);

describe("on the server", () => {
    test("begins at level 1 with nothing", async () => {
        expect(await get()).toEqual({ type: PASS, totalXp: 0, level: 1, xp: 0, premium: false, claimed: [] });
        expect((await claim("f2", "p1")).got).toEqual([]);
        expect(await items()).toEqual([]);
    });

    test("a match brings it forward, once", async () => {
        const body = { code: randomUUID(), gameId: `twice${n}` };
        await match(100, body);
        await match(100, body);
        expect(await get()).toMatchObject({ totalXp: 100, level: 2, xp: 40 });
    });

    test("so does a quest", async () => {
        const { quests } = await player.post("user/get_pass", { tryRefreshQuests: false });
        const quest = quests[0];
        await Browser.tell("quest_progress", {
            userId: player.userId,
            progress: [{ id: quest.type, delta: quest.target }],
        });
        expect((await get()).totalXp).toBeGreaterThan(0);
    });

    test("a new player's quests are easy ones, swapped ones too", async () => {
        const easy = (quests: Array<{ type: string }>) =>
            quests.every(({ type }) => QuestDefs[type].difficulty === QuestDifficulty.Easy);
        const ask = async (of: Browser) => (await of.post("user/get_pass", { tryRefreshQuests: true })).quests;
        const other = await Browser.player(`beginner${n}`);
        for (const one of [player, other]) {
            const before = await ask(one);
            expect(easy(before)).toBe(true);
            for (const idx of [1, 0]) {
                expect(await one.post("user/refresh_quest", { idx })).toMatchObject({ success: true });
            }
            const after = await ask(one);
            expect(easy(after)).toBe(true);
            expect(after.map((quest: { idx: number }) => quest.idx)).toEqual([0, 1]);
            for (const idx of [0, 1]) expect(after[idx].type).not.toBe(before[idx].type);
        }
    });

    test("what a guest played comes along", async () => {
        const code = randomUUID();
        await match(200, { code, userId: null });
        expect((await get()).totalXp).toBe(0);
        await player.post("user/claim_rewards", { codes: [code] });
        expect((await get()).totalXp).toBe(200);
    });

    test("rewards are taken by hand, once", async () => {
        await reach(5);
        const first = await claim("f2", "f4", "f7", "p1", "nonsense");
        expect(first).toMatchObject({
            success: true,
            got: [{ key: "f2", item: "heal_heart", coins: 0 }, { key: "f4", coins: 50 }],
            pass: { claimed: ["f2", "f4"] },
            wallet: { coins: 50 },
        });
        expect(await items()).toMatchObject([{ type: "heal_heart", source: PASS }]);
        expect((await claim("f2", "f4")).got).toEqual([]);
        expect(await coins()).toBe(50);
        expect((await player.post("user/coin_history")).entries).toMatchObject([{ amount: 50, reason: "pass" }]);
        // two presses at the same moment
        const both = await Promise.all([claim("f5"), claim("f5")]);
        expect(both.flatMap((answer) => answer.got)).toHaveLength(1);
        // it is really theirs to wear
        const { items: mine } = await player.post("user/profile");
        expect(mine.map((item: { type: string }) => item.type)).toContain("outfitLamplighter");
    });

    test("a skin they have bought already pays coins instead", async () => {
        await reach(7);
        await api.db.insert(api.schema.itemsTable).values({
            userId: player.userId,
            type: "outfitParma",
            source: "market",
            timeAcquired: Date.now(),
        });
        expect((await claim("f7")).got).toEqual([{
            key: "f7",
            double: "outfitParma",
            coins: shopPays("outfitParma"),
        }]);
        expect(await items()).toMatchObject([{ type: "outfitParma", source: "market" }]);
        expect(await coins()).toBe(shopPays("outfitParma"));
    });

    test("odd requests are refused", async () => {
        for (const keys of [[], "f2", [2], Array(300).fill("f2"), ["x".repeat(20)]]) {
            expect((await player.post("user/pass_claim", { keys })).status).toBe(400);
        }
        expect((await new Browser().post("user/pass_claim", { keys: ["f2"] })).status).toBe(401);
        expect((await new Browser().post("user/pass_checkout")).status).toBe(401);
    });
});

describe("buying it", () => {
    test("is off without the owner's keys", async () => {
        const { offer } = await player.post("user/get_pass", { tryRefreshQuests: false });
        expect(offer).toEqual({ how: "none", price: 499, currency: "usd" });
        expect(await player.post("user/pass_checkout")).toMatchObject({ success: false, error: "not_for_sale" });
        // with only one of the two they could pay, but we would never know
        Object.assign(Config.payments, { stripeSecretKey: "sk_test_1", testCheckout: true });
        expect(await player.post("user/pass_checkout")).toMatchObject({ success: false, error: "not_for_sale" });
        expect((await get()).premium).toBe(false);
    });

    test("can be tried without paying", async () => {
        Config.payments.testCheckout = true;
        await reach(3);
        expect(await player.post("user/pass_checkout")).toMatchObject({ success: true, pass: { premium: true } });
        // a second time changes nothing
        expect(await player.post("user/pass_checkout")).toMatchObject({ success: true, pass: { premium: true } });
        expect(await purchases()).toMatchObject([{ provider: "test", product: PASS, amount: 0, state: "paid" }]);
        // everything up to here is theirs now
        const { got, wallet } = await claim("f2", "p1", "p2", "p3", "p4");
        expect(got.map((one: { key: string }) => one.key).sort()).toEqual(["f2", "p1", "p2", "p3"]);
        expect(wallet.coins).toBe(100);
        const fox = (await items()).find((item) => item.type === "outfitEmberFox");
        expect(fox?.source).toBe("paid_long_night");
        // (and stays with them for a week)
        expect(await player.post("user/market_sell", { item: "outfitEmberFox", price: 2200 })).toMatchObject({
            success: false,
            error: "too_new",
        });
    });

    test("opens a page at Stripe", async () => {
        Object.assign(Config.payments, { stripeSecretKey: "sk_test_1", stripeWebhookSecret: "whsec_1" });
        const fetched = vi.fn(async (_url: string, _init: RequestInit) =>
            Response.json({ id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" })
        );
        vi.stubGlobal("fetch", fetched);
        const answer = await player.post("user/pass_checkout", {}, { origin: "https://my-game.example" });
        expect(answer).toMatchObject({ success: true, url: "https://checkout.stripe.com/c/pay/cs_1" });
        const [url, init] = fetched.mock.calls[0];
        expect(url).toBe("https://api.stripe.com/v1/checkout/sessions");
        expect(init.headers).toEqual({ authorization: "Bearer sk_test_1" });
        const form = Object.fromEntries(init.body as URLSearchParams);
        expect(form).toMatchObject({
            mode: "payment",
            success_url: "https://my-game.example/?pass=thanks",
            cancel_url: "https://my-game.example/?pass=back",
            client_reference_id: player.userId,
            "line_items[0][price_data][currency]": "usd",
            "line_items[0][price_data][unit_amount]": "499",
            "line_items[0][quantity]": "1",
            "metadata[user]": player.userId,
            "metadata[pass]": PASS,
        });
        // the page alone is no payment
        expect((await get()).premium).toBe(false);

        // nobody can be sent to another place afterwards
        await player.post("user/pass_checkout", {}, { origin: "javascript:alert(1)//" });
        expect((fetched.mock.calls[1][1].body as URLSearchParams).get("success_url")).toMatch(/^http:\/\/127\.0\.0\.1/);

        fetched.mockResolvedValueOnce(Response.json({ error: { message: "no" } }, { status: 402 }) as never);
        expect(await player.post("user/pass_checkout")).toMatchObject({ success: false, error: "failed" });
        fetched.mockRejectedValueOnce(new Error("offline"));
        expect(await player.post("user/pass_checkout")).toMatchObject({ success: false, error: "failed" });
    });
});

describe("Stripe's messages", () => {
    const SECRET = "whsec_test";
    let router: { request: (path: string, init: RequestInit) => Response | Promise<Response> };
    let lib: typeof import("../../server/src/api/economy/payments.ts");
    beforeEach(async () => {
        router = (await import("../../server/src/api/routes/PaymentRouter.ts")).PaymentRouter;
        lib = await import("../../server/src/api/economy/payments.ts");
        Object.assign(Config.payments, { stripeSecretKey: "sk_test_1", stripeWebhookSecret: SECRET });
    });
    const now = () => Math.floor(Date.now() / 1000);
    const sign = (body: string, time = now(), secret = SECRET) =>
        createHmac("sha256", secret).update(`${time}.${body}`).digest("hex");
    async function send(type: string, object: object, header?: (body: string) => string) {
        const body = JSON.stringify({ id: `evt_${randomUUID()}`, type, data: { object } });
        const res = await router.request("/stripe", {
            method: "POST",
            headers: { "stripe-signature": header?.(body) ?? `t=${now()},v1=${sign(body)}` },
            body,
        });
        return res.status;
    }
    const session = (more: object = {}) => ({
        id: `cs_${randomUUID()}`,
        payment_intent: `pi_${randomUUID()}`,
        payment_status: "paid",
        amount_total: 499,
        currency: "usd",
        metadata: { user: player.userId, pass: PASS },
        ...more,
    });

    test("are believed only with the right signature, while they are new", () => {
        const body = "{\"a\":1}";
        const ok = (header: string | undefined, text = body, secret = SECRET) => lib.isFromStripe(text, header, secret);
        const t = now();
        expect(ok(`t=${t},v1=${sign(body, t)}`)).toBe(true);
        // (there can be several, while the owner changes the secret)
        expect(ok(`t=${t},v1=${"00".repeat(32)},v1=${sign(body, t)},v0=abc`)).toBe(true);
        expect(ok(`t=${t},v1=${sign(body, t)}`, body + " ")).toBe(false);
        expect(ok(`t=${t + 1},v1=${sign(body, t)}`)).toBe(false);
        expect(ok(`t=${t},v0=${sign(body, t)}`)).toBe(false);
        expect(ok(`t=${t},v1=${sign(body, t, "whsec_other")}`)).toBe(false);
        expect(ok(`t=${t - 400},v1=${sign(body, t - 400)}`)).toBe(false);
        expect(ok(`t=${t},v1=${sign(body, t, "")}`, body, "")).toBe(false);
        expect(ok(`v1=${sign(body, t)}`)).toBe(false);
        for (const odd of [undefined, "", "t=,v1=", `t=x,v1=${sign(body)}`, `t=${t},v1=zz`, `t=${t}`]) {
            expect(ok(odd), odd).toBe(false);
        }
    });

    test("a payment opens the second row, however often it is told", async () => {
        const one = session();
        expect(await send("checkout.session.completed", one, () => "t=1,v1=00")).toBe(400);
        expect((await get()).premium).toBe(false);
        for (let i = 0; i < 3; i++) expect(await send("checkout.session.completed", one)).toBe(200);
        expect((await get()).premium).toBe(true);
        expect(await purchases()).toMatchObject([{
            id: one.id,
            provider: "stripe",
            product: PASS,
            amount: 499,
            currency: "usd",
            payment: one.payment_intent,
            state: "paid",
        }]);
    });

    test("a slow payment counts when the money is there", async () => {
        const one = session({ payment_status: "unpaid" });
        await send("checkout.session.completed", one);
        expect((await get()).premium).toBe(false);
        await send("checkout.session.async_payment_succeeded", { ...one, payment_status: "paid" });
        expect((await get()).premium).toBe(true);
    });

    test("what is not ours is left alone", async () => {
        for (const metadata of [null, {}, { user: player.userId }, { user: player.userId, pass: "t-shirt" }]) {
            expect(await send("checkout.session.completed", session({ metadata }))).toBe(200);
        }
        expect(await send("customer.created", { id: "cus_1" })).toBe(200);
        expect(await send("charge.refunded", { id: "ch_1", refunded: true, payment_intent: "pi_other" })).toBe(200);
        expect((await get()).premium).toBe(false);
        expect(await purchases()).toEqual([]);
        // an account that is gone: it is written down for the owner, and nobody has to try again
        expect(await send("checkout.session.completed", session({ metadata: { user: "nobody", pass: PASS } })))
            .toBe(200);
    });

    test("with the money goes what it bought", async () => {
        const one = session();
        await send("checkout.session.completed", one);
        await reach(3);
        await claim("f2", "p1", "p2", "p3");
        expect(await coins()).toBe(100);
        // a part of it back changes nothing
        await send("charge.refunded", { id: "ch_1", refunded: false, payment_intent: one.payment_intent });
        expect((await get()).premium).toBe(true);
        await send("charge.refunded", { id: "ch_1", refunded: true, payment_intent: one.payment_intent });
        expect(await get()).toMatchObject({ premium: false, level: 3, claimed: ["f2"] });
        expect((await items()).map((item) => item.type)).toEqual(["heal_heart"]);
        expect(await coins()).toBe(0);
        expect(await purchases()).toMatchObject([{ state: "refunded" }]);
        // the old message coming late does not bring it back
        await send("checkout.session.completed", one);
        expect((await get()).premium).toBe(false);
        // they can change their mind, and get it all again
        await send("checkout.session.completed", session());
        expect((await claim("p1", "p2", "p3")).got).toHaveLength(3);
    });

    test("nobody gets rewards twice by asking for the money", async () => {
        const one = session();
        await send("checkout.session.completed", one);
        await reach(3);
        await claim("p1", "p2", "p3");
        // sold (a week later) and spent
        const { itemsTable } = api.schema;
        await api.db.update(itemsTable).set({ timeAcquired: Date.now() - 8 * 24 * 60 * 60 * 1000 });
        await player.post("user/shop_sell", { item: "outfitEmberFox", price: shopPays("outfitEmberFox") });
        const { addCoins } = await import("../../server/src/api/economy/wallet.ts");
        const all = await coins();
        await api.db.transaction((tx) => addCoins(tx, player.userId, 30 - all, "shop_buy"));

        await send("charge.dispute.closed", { id: "dp_1", status: "won", payment_intent: one.payment_intent });
        expect((await get()).premium).toBe(true);
        await send("charge.dispute.closed", { id: "dp_1", status: "lost", payment_intent: one.payment_intent });
        expect(await coins()).toBe(0);
        expect(await get()).toMatchObject({ premium: false, claimed: ["p1", "p2"] });
        await send("checkout.session.completed", session());
        expect((await claim("p1", "p2", "p3")).got).toMatchObject([{ key: "p3" }]);
    });

    test("somebody who paid twice keeps it when one of them goes back", async () => {
        const [one, two] = [session(), session()];
        await send("checkout.session.completed", one);
        await send("checkout.session.completed", two);
        expect(await purchases()).toHaveLength(2);
        await send("charge.refunded", { id: "ch_1", refunded: true, payment_intent: one.payment_intent });
        expect((await get()).premium).toBe(true);
        await send("charge.refunded", { id: "ch_2", refunded: true, payment_intent: two.payment_intent });
        expect((await get()).premium).toBe(false);
    });

    test("the books stay when somebody deletes their account", async () => {
        const one = session();
        await send("checkout.session.completed", one);
        await player.post("user/delete");
        const rows = await api.db.select().from(api.schema.purchasesTable);
        expect(rows.find((row) => row.id === one.id)).toMatchObject({ userId: null, amount: 499 });
    });
});
