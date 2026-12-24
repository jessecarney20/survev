import { randomUUID } from "node:crypto";
import { afterAll, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { Config } from "../../server/src/config.ts";
import { newAccount } from "../../server/src/offline/account.ts";
import { LocalAccounts, mergedAccounts, MOST_ACCOUNTS, repairedAccounts } from "../../server/src/offline/accounts.ts";
import { Config as OfflineConfig } from "../../server/src/offline/standins/config.ts";
import type { AccountNews, SavedAccounts } from "../../shared/types/offline.ts";
import { loadout as loadouts } from "../../shared/utils/loadout.ts";
import { Browser, useDatabase } from "./apiTestHelpers.ts";

//
// Signing up and in without a server. It has to feel like the real thing: the same answers as a
// server gives, nobody gets in without the password, and nobody loses what they had.
//

// (hashing a password is slow on purpose, and on a busy computer even slower)
vi.setConfig({ testTimeout: 60_000 });

const DAY = 24 * 60 * 60 * 1000;
const SKIN = "outfitMeteor";
const PASSWORD = "three-random-words";
const KEY = "the-owner-key";

const old = { localAccounts: Config.localAccounts, key: Config.secrets.SURVEV_OWNER_KEY };
beforeAll(() => {
    Config.localAccounts = [{ username: "Boss", password: "boss1", unlockAll: true }, {
        username: "Guard",
        password: "guard1",
    }];
    Config.secrets.SURVEV_OWNER_KEY = KEY;
});
afterAll(() => {
    Config.localAccounts = old.localAccounts;
    Config.secrets.SURVEV_OWNER_KEY = old.key;
});

interface Put {
    saved: SavedAccounts;
    who: string;
    news?: AccountNews;
}
let puts: Put[] = [];
beforeEach(() => void (puts = []));

/** a browser in which the page is open */
function open(saved?: unknown, who?: string) {
    // (what is put away is text: nothing may only live in memory)
    const keep = (state: SavedAccounts, name: string, news?: AccountNews) =>
        puts.push({ saved: JSON.parse(JSON.stringify(state)), who: name, news });
    return new LocalAccounts(saved && JSON.parse(JSON.stringify(saved)), who, keep);
}
/** …closed, and opened again */
const again = () => open(puts.at(-1)!.saved, puts.at(-1)!.who);

async function ask(page: LocalAccounts, path: string, body: object = {}) {
    const { status, body: answer } = await page.answer(path, body);
    return { status, ...answer as any };
}
const signUp = (page: LocalAccounts, username: string, more = {}) =>
    ask(page, "auth/password/signup", { username, password: PASSWORD, ...more });
const signIn = (page: LocalAccounts, username: string, password = PASSWORD) =>
    ask(page, "auth/password", { username, password });
const nameOf = async (page: LocalAccounts) => (await ask(page, "user/profile")).profile?.username;
const thing = (type: string, source = "shop") => ({ type, source, timeAcquired: 1, status: 2 });
const reward = (code: string, coins = 40) => ({ code, userId: null, gameId: "g", coins, aura: 250, xp: 90 });

describe("as on a server", () => {
    useDatabase(() => Config.accounts.signUp = true);

    /** the two of them are asked the same things, and have to say the same */
    test("signing up, in, back in and out, and everything that can go wrong", async () => {
        const browser = new Browser();
        const page = open();
        const codes = { server: "", page: "" };

        async function same(path: string, body: Record<string, unknown> = {}) {
            const { status, ...server } = await browser.post(path, { ...body });
            const mine = body.code === "right" ? { ...body, code: codes.page } : body;
            const { status: _, ...local } = await ask(page, path, mine);
            const known = (answer: any) => {
                const { recoveryCode, profile, items: __, loadout, wallet, ownerKey: ___, ...rest } = answer;
                // (with statistics that everybody sees nobody may change their name all the time)
                const own = { ...profile, slug: "", usernameChangeTime: 0 };
                return {
                    ...rest,
                    code: typeof recoveryCode,
                    ...profile && { profile: own, loadout, wallet: Object.keys(wallet).sort() },
                };
            };
            expect(known(local), `${path} ${JSON.stringify(body)}`).toEqual(known(server));
            if (server.recoveryCode) Object.assign(codes, { server: server.recoveryCode, page: local.recoveryCode });
            return { status, ...server };
        }

        // nobody is signed in
        for (const path of ["profile", "wallet", "market", "username", "logout", "delete", "get_pass"]) {
            expect((await same(`user/${path}`)).status, path).toBe(401);
        }
        for (
            const [username, password] of [
                ["ab", PASSWORD],
                ["   ", PASSWORD],
                ["this name is far too long", PASSWORD],
                ["boss", PASSWORD],
                [" GUARD ", PASSWORD],
                ["Shorty", "1234567"],
                ["Common", "password1"],
                ["SnowLeopard", "snowleopard99"],
            ]
        ) {
            expect((await same("auth/password/signup", { username, password })).error).toBeTypeOf("string");
        }
        expect(page.current).toBeUndefined();

        expect(await same("auth/password/signup", { username: " Snow   Fox ", password: PASSWORD })).toMatchObject({
            success: true,
        });
        expect((await same("user/profile")).profile.username).toBe("Snow Fox");
        await same("auth/password/signup", { username: "SNOW FOX", password: PASSWORD });
        await same("user/claim_rewards", { codes: [randomUUID()] });

        await same("user/change_password", { current: "wrong-one", password: "another-fine-one" });
        await same("user/change_password", { current: PASSWORD, password: "short" });
        await same("user/change_password", { current: PASSWORD, password: "snow-fox-1" });
        await same("user/change_password", { current: PASSWORD, password: "another-fine-one" });
        await same("user/new_recovery_code", { current: PASSWORD });
        await same("user/new_recovery_code", { current: "another-fine-one" });
        await same("user/username", { username: "boss" });
        await same("user/username", { username: "Ice Fox" });
        expect((await same("user/profile")).profile.username).toBe("Ice Fox");

        await same("user/logout");
        expect((await same("user/profile")).status).toBe(401);
        await same("auth/password", { username: "Snow Fox", password: "another-fine-one" });
        await same("auth/password", { username: "Ice Fox", password: PASSWORD });
        await same("auth/password", { username: "nobody", password: PASSWORD });
        await same("auth/password", { username: " ice FOX ", password: "another-fine-one" });
        await same("user/logout");

        // a lost password
        const recover = { username: "ice fox", password: "a-third-one-now" };
        await same("auth/password/recover", { ...recover, code: "AAAA-BBBB-CCCC-DDDD" });
        const typed = (code: string) => code.toLowerCase().replaceAll("-", " ").replace(/0/g, "o").replace(/1/g, "l");
        const used = { ...codes };
        for (const code of [used, used]) {
            const server = await browser.post("auth/password/recover", { ...recover, code: typed(code.server) });
            const local = await ask(page, "auth/password/recover", { ...recover, code: typed(code.page) });
            expect(local.error).toBe(server.error);
            expect(local.success).toBe(server.success);
        }
        expect(await nameOf(page)).toBe("Ice Fox");
        await same("user/logout");
        await same("auth/password", { username: "ice fox", password: "a-third-one-now" });

        await same("user/delete");
        await same("auth/password", { username: "ice fox", password: "a-third-one-now" });

        // the owner's
        await same("auth/password", { username: "Boss", password: "boss2" });
        await same("auth/password", { username: "boss ", password: "boss1" });
        const { profile } = await same("user/profile");
        expect(profile).toMatchObject({ username: "Boss", hasPassword: false });
        await same("user/change_password", { current: "boss1", password: "another-fine-one" });
        await same("auth/password/recover", { ...recover, username: "Boss", code: "AAAA-BBBB-CCCC-DDDD" });
        const types = (answer: any) =>
            answer.items.map((item: any) => item.type).filter((type: string) => type !== "unlock_new_account").sort();
        expect(types(await ask(page, "user/profile"))).toEqual(types(await browser.post("user/profile")));
    });
});

describe("the owner", () => {
    test("in the link it is the account from the start scripts", () => {
        expect(OfflineConfig.localAccounts).toEqual([{ username: "admin", password: "admin123", unlockAll: true }]);
        expect(OfflineConfig.secrets).toEqual({ SURVEV_OWNER_KEY: "admin123" });
    });

    test("owns everything there is to wear, and can wear it", async () => {
        const page = open();
        expect(await signIn(page, "Boss", "boss1")).toEqual({ status: 200, success: true });
        const { items, ownerKey } = await ask(page, "user/profile");
        const types = new Set(items.map((item: any) => item.type));
        const plain = new Set(loadouts.getUserAvailableItems([]).map((item) => item.type));
        for (const type of loadouts.allCosmetics()) expect(types.has(type) || plain.has(type), type).toBe(true);
        expect(types.size).toBe(items.length);
        // (some are everybody's: they are not in this list)
        expect(items.length).toBeGreaterThan(200);
        expect(ownerKey).toBe(KEY);
        const wish = { ...loadouts.defaultLoadout(), outfit: SKIN, aura: "aura_legend", melee: "karambit_rugged" };
        expect(page.wear(wish)).toMatchObject({ outfit: SKIN, aura: "aura_legend", melee: "karambit_rugged" });
        // (it cannot be made into coins)
        expect(await ask(page, "user/market_sell", { item: SKIN, price: 1500 })).toMatchObject({
            error: "not_sellable",
        });
    });

    test("that is not put away: it would be too much for the place online", async () => {
        const page = open();
        await signIn(page, "Boss", "boss1");
        await ask(page, "user/loadout", { loadout: { ...loadouts.defaultLoadout(), outfit: SKIN } });
        page.current!.gift(5);
        const { saved } = puts.at(-1)!;
        expect(JSON.stringify(saved).length).toBeLessThan(6000);
        expect(JSON.stringify(saved)).not.toContain("boss1");
        // and it is all there again the next time
        const later = again();
        expect(await nameOf(later)).toBe("Boss");
        expect((await ask(later, "user/profile")).items.length).toBeGreaterThan(200);
        expect(later.current!.state.loadout.outfit).toBe(SKIN);
        expect(later.current!.wallet.coins).toBe(1005);
    });

    test("others get neither the skins nor the key", async () => {
        const page = open();
        await signUp(page, "Fox");
        const { items, ownerKey } = await ask(page, "user/profile");
        expect(items.length).toBeLessThan(20);
        expect(ownerKey).toBeUndefined();
        await ask(page, "user/logout");
        // (this one is the owner's as well, but without the skins)
        await signIn(page, "guard", "guard1");
        const guard = await ask(page, "user/profile");
        expect(guard.items.length).toBeLessThan(20);
        expect(guard.ownerKey).toBe(KEY);
    });

    test("wrong password: nothing happens, not even an account", async () => {
        const page = open();
        for (const password of ["", "boss", "BOSS1", "boss1 "]) {
            expect(await signIn(page, "Boss", password)).toEqual({ status: 200, error: "invalid_login" });
        }
        expect(puts).toEqual([]);
        expect(page.current).toBeUndefined();
    });

    test("with another name they still come in with the one from the settings", async () => {
        const page = open();
        await signIn(page, "Boss", "boss1");
        page.current!.gift(500);
        expect(await ask(page, "user/username", { username: "Captain" })).toMatchObject({ result: "success" });
        await ask(page, "user/logout");
        expect(await signIn(page, "Captain", "boss1")).toMatchObject({ error: "invalid_login" });
        await signIn(page, "boss", "boss1");
        expect(await nameOf(page)).toBe("Captain");
        expect(page.current!.wallet.coins).toBe(1500);
        await ask(page, "user/logout");
        // (and nobody else can call themselves either)
        for (const name of ["boss", "captain"]) expect(await signUp(page, name)).toMatchObject({ error: "name_taken" });
    });
});

describe("accounts of their own", () => {
    test("the password is not kept, nor the code, and nobody gets in without them", async () => {
        const page = open();
        const { recoveryCode } = await signUp(page, "Fox");
        const [account] = puts.at(-1)!.saved.accounts;
        const all = JSON.stringify(puts);
        expect(all).not.toContain(PASSWORD);
        expect(all).not.toContain(recoveryCode);
        expect(all).not.toContain(recoveryCode.replaceAll("-", ""));
        expect(account.password).toMatch(/^pbkdf2\$/);

        await ask(page, "user/logout");
        for (const password of [account.password, account.recovery, recoveryCode, "", PASSWORD.toUpperCase()]) {
            expect(await signIn(page, "Fox", password), password).toMatchObject({ error: "invalid_login" });
        }
        for (const code of ["", account.recovery, PASSWORD, undefined, null, 7]) {
            const body = { username: "Fox", code: String(code), password: "something-else-1" };
            expect(await ask(page, "auth/password/recover", body)).toMatchObject({ error: "invalid_login" });
        }
        expect(page.current).toBeUndefined();
        expect(await signIn(page, "fox")).toMatchObject({ success: true });
    });

    test("they stay signed in, and signed out, when they come back", async () => {
        const page = open();
        await signUp(page, "Fox");
        expect(puts.at(-1)!.who).toBe(page.current!.state.id);
        page.current!.gift(250);
        const later = again();
        expect(await nameOf(later)).toBe("Fox");
        expect(later.current!.wallet.coins).toBe(1250);
        await ask(later, "user/logout");
        expect(puts.at(-1)!.who).toBe("");
        const last = again();
        expect(last.current).toBeUndefined();
        await signIn(last, "Fox");
        expect(last.current!.wallet.coins).toBe(1250);
    });

    test("everybody has their own things", async () => {
        const page = open();
        await signUp(page, "Fox");
        page.current!.gift(5000);
        page.current!.state.items.push(thing(SKIN));
        await ask(page, "user/logout");
        await signUp(page, "Owl");
        expect(page.current!.wallet.coins).toBe(1000);
        expect(page.wear({ ...loadouts.defaultLoadout(), outfit: SKIN }).outfit).toBe("outfitBase");
        await ask(page, "user/logout");
        await signIn(page, "Fox");
        expect(page.current!.wallet.coins).toBe(6000);
        expect(page.wear({ ...loadouts.defaultLoadout(), outfit: SKIN }).outfit).toBe(SKIN);
    });

    test("settings come along, and clothes only if everybody has them", async () => {
        const page = open();
        const loadout = { ...loadouts.defaultLoadout(), outfit: SKIN, emotes: ["emote_thumbsup"] };
        await signUp(page, "Fox", { settings: { screenShake: false }, loadout });
        expect(await ask(page, "user/settings")).toMatchObject({ settings: { screenShake: false } });
        expect(page.current!.state.loadout.outfit).toBe("outfitBase");
    });

    test("a deleted account is gone, the others stay, and the name is free", async () => {
        const page = open();
        await signUp(page, "Owl");
        await ask(page, "user/logout");
        await signUp(page, "Fox");
        page.current!.gift(500);
        await ask(page, "user/delete");
        expect(page.current).toBeUndefined();
        expect(puts.at(-1)).toMatchObject({ who: "", saved: { last: "", accounts: [{ name: "Owl" }] } });
        expect(puts.at(-1)!.saved.accounts).toHaveLength(1);
        expect(await signIn(page, "Fox")).toMatchObject({ error: "invalid_login" });
        await signUp(page, "Fox");
        expect(page.current!.wallet.coins).toBe(1000);
    });

    test("ten of them at the most, pressing twice makes one", async () => {
        const page = open();
        const twice = await Promise.all([signUp(page, "Fox"), signUp(page, "fox")]);
        expect(twice.map((answer) => answer.success ?? answer.error).sort()).toEqual(["name_taken", true]);
        const saved = structuredClone(puts.at(-1)!.saved);
        for (let i = 1; i < MOST_ACCOUNTS; i++) {
            saved.accounts.push({ ...saved.accounts[0], id: `id${i}`, name: `Fox ${i}` });
        }
        const full = open(saved, "");
        expect(await signUp(full, "Owl")).toMatchObject({ error: "too_many" });
        // (the owner always fits in)
        expect(await signIn(full, "Boss", "boss1")).toMatchObject({ success: true });
        await ask(full, "user/logout");
        await signIn(full, "Fox 3");
        await ask(full, "user/delete");
        await signIn(full, "Boss", "boss1");
        await ask(full, "user/delete");
        expect(await signUp(full, "Owl")).toMatchObject({ success: true });
    });

    test("it says nothing to what it does not know", async () => {
        const page = open();
        await signUp(page, "Fox");
        for (
            const path of ["user/everything", "user/constructor", "auth/google", "toString", "user/", "", "private/x"]
        ) {
            expect(await page.answer(path, {}), path).toEqual({ status: 404, body: {} });
        }
    });
});

describe("who has no account", () => {
    test("wears what everybody has", () => {
        const page = open();
        const wish = { ...loadouts.defaultLoadout(), outfit: SKIN, aura: "aura_ember" };
        expect(page.wear(wish)).toEqual(loadouts.defaultLoadout());
    });

    test("keeps what a match brought until there is one", async () => {
        const page = open();
        page.guestEarned(reward("a"));
        page.guestEarned(reward("b", 25));
        const later = again();
        expect(later.current).toBeUndefined();
        await signUp(later, "Fox");
        // (not by itself: the page knows the codes)
        expect(later.current!.wallet.coins).toBe(1000);
        const claim = (codes: string[]) => ask(later, "user/claim_rewards", { codes });
        expect(await claim(["a", "b", "made-up"])).toMatchObject({
            success: true,
            coins: 65,
            aura: 500,
            wallet: { coins: 1065, aura: 500 },
        });
        expect(later.current!.state.passes.pass_long_night.xp).toBe(180);
        expect(await claim(["a", "b"])).toMatchObject({ coins: 0, aura: 0, wallet: { coins: 1065 } });
        expect(puts.at(-1)!.saved.rewards).toEqual([]);
    });

    test("only for three days, and only the last ones", async () => {
        vi.useFakeTimers({ now: Date.UTC(2026, 11, 24, 12), toFake: ["Date"] });
        const page = open();
        page.guestEarned(reward("old"));
        vi.setSystemTime(Date.now() + 2 * DAY);
        for (let i = 0; i < 25; i++) page.guestEarned(reward(`new${i}`));
        expect(puts.at(-1)!.saved.rewards).toHaveLength(20);
        expect(puts.at(-1)!.saved.rewards[0].code).toBe("new5");
        const first = open(puts[0].saved, "");
        vi.setSystemTime(Date.now() + 1.1 * DAY);
        await signIn(first, "Boss", "boss1");
        expect(await ask(first, "user/claim_rewards", { codes: ["old"] })).toMatchObject({ coins: 0 });
        vi.useRealTimers();
    });
});

describe("what somebody had before there were names", () => {
    /** (as the page put it away in those days) */
    const before = () => {
        const { id: _, name: __, password: ___, recovery: ____, ...rest } = newAccount(5);
        return {
            v: 1,
            stamp: "old",
            everything: true,
            ...rest,
            wallet: { coins: 7000, aura: 400, bestAura: 400 },
            items: [...rest.items, thing(SKIN)],
            settings: { screenShake: false },
        };
    };
    const kept = () => ({
        v: 2,
        stamp: "old",
        at: 5,
        accounts: [],
        last: "",
        rewards: [],
        before: before(),
    });

    test("waits for the first account, whichever it is, and goes there once", async () => {
        const page = open(kept(), undefined);
        expect(page.current).toBeUndefined();
        await signUp(page, "Fox");
        expect(page.current!.state).toMatchObject({
            name: "Fox",
            wallet: { coins: 7000, aura: 400 },
            settings: { screenShake: false },
        });
        expect(page.current!.state.items.some((item) => item.type === SKIN)).toBe(true);
        expect(puts.at(-1)!.saved.before).toBeNull();
        await ask(page, "user/logout");
        await signUp(page, "Owl");
        expect(page.current!.wallet.coins).toBe(1000);
        // (the password is still their own)
        await ask(page, "user/logout");
        expect(await signIn(again(), "Fox")).toMatchObject({ success: true });
    });

    test("the owner gets it too", async () => {
        const page = open(kept(), undefined);
        await signIn(page, "Boss", "boss1");
        expect(page.current!.state).toMatchObject({ id: "local:boss", name: "Boss", wallet: { coins: 7000 } });
        expect(puts.at(-1)!.saved.accounts[0].items.length).toBeLessThan(20);
    });

    test("it also reaches somebody who is signed in already", async () => {
        const page = open();
        await signUp(page, "Fox");
        page.take({ ...puts.at(-1)!.saved, stamp: "x", before: before() }, true);
        expect(page.current!.state).toMatchObject({ name: "Fox", wallet: { coins: 7000 } });
        expect(puts.at(-1)!.saved.before).toBeNull();
    });
});

describe("on several devices", () => {
    test("a new one starts with whoever was signed in last, one that they know does not", async () => {
        const phone = open();
        await signIn(phone, "Boss", "boss1");
        const { saved } = puts.at(-1)!;
        const computer = open(undefined, undefined);
        computer.take(saved, false);
        expect(await nameOf(computer)).toBe("Boss");
        expect(puts.at(-1)).toMatchObject({ news: "device", who: "local:boss", saved: { stamp: saved.stamp } });
        // (here they signed out)
        const laptop = open(undefined, "");
        laptop.take(saved, false);
        expect(laptop.current).toBeUndefined();
    });

    test("it stays with whoever is signed in here", async () => {
        const phone = open();
        await signUp(phone, "Fox");
        const { saved, who } = puts.at(-1)!;
        const computer = open(saved, who);
        computer.current!.gift(700);
        await ask(computer, "user/logout");
        await signUp(computer, "Owl");
        phone.take(puts.at(-1)!.saved, false);
        expect(await nameOf(phone)).toBe("Fox");
        expect(phone.current!.wallet.coins).toBe(1700);
        // the account is deleted somewhere else: nobody is signed in any more
        await ask(computer, "user/logout");
        await signIn(computer, "Fox");
        await ask(computer, "user/delete");
        phone.take(puts.at(-1)!.saved, false);
        expect(phone.current).toBeUndefined();
        expect(puts.at(-1)!.who).toBe("");
    });

    test("both have played without knowing of each other: it comes together", async () => {
        const phone = open();
        await signUp(phone, "Fox");
        const { saved, who } = puts.at(-1)!;
        const computer = open(saved, who);
        phone.current!.gift(900);
        phone.current!.state.items.push(thing(SKIN));
        computer.current!.gift(100);
        computer.current!.state.items.push(thing("outfitJester"));
        computer.current!.gift(1);
        await ask(computer, "user/logout");
        await signUp(computer, "Owl");
        const theirs = puts.at(-1)!.saved;
        phone.take(theirs, true);
        expect(await nameOf(phone)).toBe("Fox");
        expect(phone.current!.wallet.coins).toBe(1900);
        const last = puts.at(-1)!;
        expect(last).toMatchObject({ news: "device", who });
        // (it is a new one, which the other device has to get)
        expect(last.saved.stamp).not.toBe(theirs.stamp);
        expect(last.saved.accounts.map((one) => one.name).sort()).toEqual(["Fox", "Owl"]);
        const types = last.saved.accounts.find((one) => one.name === "Fox")!.items.map((item) => item.type);
        expect(types).toEqual(expect.arrayContaining([SKIN, "outfitJester"]));
    });

    test("the same name made on two devices is one account afterwards", async () => {
        const phone = open();
        await signUp(phone, "Fox");
        phone.current!.gift(500);
        const a = puts.at(-1)!.saved;
        const computer = open();
        await signUp(computer, "FOX");
        const both = mergedAccounts(a, puts.at(-1)!.saved);
        expect(both.accounts).toHaveLength(1);
        expect(both.accounts[0].wallet.coins).toBe(1500);
        phone.take(both, false);
        expect(phone.current!.wallet.coins).toBe(1500);
        expect(await signIn(phone, "fox")).toMatchObject({ success: true });
    });

    test("something arrives while the password is being checked", async () => {
        const phone = open();
        await signUp(phone, "Fox");
        await ask(phone, "user/logout");
        const { saved } = puts.at(-1)!;
        const computer = open(saved, "");
        const answer = signIn(computer, "Fox");
        const richer = structuredClone(saved);
        richer.stamp = "later";
        richer.accounts[0].wallet.coins = 9000;
        computer.take(richer, false);
        expect(await answer).toMatchObject({ success: true });
        expect(computer.current!.wallet.coins).toBe(9000);
        computer.current!.gift(1);
        expect(puts.at(-1)!.saved.accounts[0].wallet.coins).toBe(9001);
    });

    test("rewards of a guest come together as well", () => {
        const a = open();
        a.guestEarned(reward("one"));
        const first = puts.at(-1)!.saved;
        const b = open();
        b.guestEarned(reward("two"));
        const both = mergedAccounts(first, { ...puts.at(-1)!.saved, rewards: [...puts.at(-1)!.saved.rewards] });
        expect(both.rewards.map((one) => one.code).sort()).toEqual(["one", "two"]);
        expect(mergedAccounts(both, first).rewards).toHaveLength(2);
    });
});

describe("damage", () => {
    test("stops nobody from playing or from signing in", async () => {
        const page = open();
        await signUp(page, "Fox");
        const good = puts.at(-1)!.saved;
        const junk = [undefined, null, 7, "x", "", [], [null], [{}], {}, { a: 1 }, true, [[1]], [{ id: "a" }]];
        for (const key of Object.keys(good) as Array<keyof SavedAccounts>) {
            for (const bad of junk) {
                const broken = open({ ...good, [key]: bad }, "");
                const what = `${key} = ${JSON.stringify(bad)}`;
                expect(await signIn(broken, "Boss", "boss1"), what).toMatchObject({ success: true });
                expect(await nameOf(broken), what).toBe("Boss");
                broken.guestEarned(reward("x"));
                if (key !== "accounts") {
                    const names = puts.at(-1)!.saved.accounts.map((one) => one.name);
                    expect(names, what).toContain("Fox");
                }
            }
        }
        for (const bad of junk) expect(repairedAccounts(bad, 1)).toMatchObject({ v: 2, accounts: [], before: null });
        expect(repairedAccounts({ ...good, accounts: [good.accounts[0], good.accounts[0]] }, 1).accounts).toHaveLength(
            1,
        );
    });
});
