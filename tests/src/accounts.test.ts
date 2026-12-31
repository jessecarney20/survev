import fs from "node:fs";
import os from "node:os";
import npath from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";

import { Config } from "../../server/src/config.ts";
import { passwordProblem, settingsSchema, SYNCED_KEYS } from "../../shared/types/account.ts";

//
// Accounts with a name and a password, against a real (embedded) database in a
// folder of its own.
//

// (hashing a password is slow on purpose, and on a busy computer even slower)
vi.setConfig({ testTimeout: 60_000 });

const dir = fs.mkdtempSync(npath.join(os.tmpdir(), "survev-accounts-"));

/** the two parts of the server that this is about */
let routers: Record<
    string,
    { request: (path: string, init: RequestInit, env: object) => Response | Promise<Response> }
>;
let db: typeof import("../../server/src/api/db/index.ts").db;
let schema: typeof import("../../server/src/api/db/schema.ts");
let ip = 1;

beforeAll(async () => {
    Object.assign(Config.database, { enabled: true, embedded: true, embeddedDir: dir });
    Config.localAccounts = [{ username: "Boss", password: "the-boss-1", unlockAll: true }];
    Config.accounts.signUp = true;
    ({ db } = await import("../../server/src/api/db/index.ts"));
    schema = await import("../../server/src/api/db/schema.ts");
    const { AuthRouter } = await import("../../server/src/api/routes/user/AuthRouter.ts");
    const { UserRouter } = await import("../../server/src/api/routes/user/UserRouter.ts");
    routers = { auth: AuthRouter, user: UserRouter };
}, 60_000);

afterAll(() => {
    // (a folder this file made itself)
    fs.rmSync(dir, { recursive: true, force: true });
});

/** a browser: it keeps its cookies */
class Browser {
    cookies = new Map<string, string>();
    address = `10.0.0.${ip++}`;

    async post(path: string, body: object = {}, headers: Record<string, string> = {}) {
        const [part, ...rest] = path.split("/");
        const res = await routers[part].request(`/${rest.join("/")}`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
                ...headers,
            },
            body: JSON.stringify(body),
        }, { incoming: { socket: { remoteAddress: this.address } } });
        for (const cookie of res.headers.getSetCookie()) {
            const [name, value] = cookie.split(";")[0].split("=");
            if (value) this.cookies.set(name, value);
            else this.cookies.delete(name);
        }
        return { status: res.status, ...await res.json() as any };
    }

    signUp(username: string, password: string, more = {}) {
        return this.post("auth/password/signup", { username, password, ...more });
    }

    signIn(username: string, password: string) {
        return this.post("auth/password", { username, password });
    }

    async name(): Promise<string | undefined> {
        return (await this.post("user/profile")).profile?.username;
    }
}

describe("signing up", () => {
    test("makes an account and signs in", async () => {
        const b = new Browser();
        const res = await b.signUp("Snow Fox", "winter-is-here");
        expect(res).toMatchObject({ status: 200, success: true });
        expect(res.recoveryCode).toMatch(/^([0-9A-Z]{4}-){3}[0-9A-Z]{4}$/);
        const profile = await b.post("user/profile");
        expect(profile.profile).toMatchObject({
            username: "Snow Fox",
            usernameSet: true,
            linked: true,
            hasPassword: true,
        });
        // the page can see that it is signed in, but not the session
        expect(b.cookies.get("app-data")).toBe("1");
    });

    test("keeps neither the password nor the code", async () => {
        const b = new Browser();
        const { recoveryCode } = await b.signUp("Secretive", "nobody-knows-this");
        const rows = () => db.select().from(schema.userPasswordTable);
        const row = (await rows()).find((r) => r.login === "secretive")!;
        const all = JSON.stringify(row);
        expect(all).not.toContain("nobody-knows-this");
        expect(all).not.toContain(recoveryCode);
        expect(all).not.toContain(recoveryCode.replaceAll("-", ""));
        expect(row.hash).toMatch(/^scrypt\$32768\$8\$3\$/);
        // …and the same password looks different for somebody else
        await new Browser().signUp("Secretive Too", "nobody-knows-this");
        const other = (await rows()).find((r) => r.login === "secretive too")!;
        expect(other.hash).not.toBe(row.hash);
    });

    test("a name belongs to one player, however it is written", async () => {
        expect((await new Browser().signUp("Penguin", "waddle-waddle")).success).toBe(true);
        for (const name of ["Penguin", "penguin", "  PENGUIN "]) {
            expect(await new Browser().signUp(name, "waddle-waddle")).toMatchObject({
                status: 409,
                error: "name_taken",
            });
        }
        // the owner's accounts are taken before they sign in for the first time
        expect(await new Browser().signUp("boss", "waddle-waddle")).toMatchObject({ error: "name_taken" });
    });

    test("two people who want the same name at the same moment", async () => {
        const all = await Promise.all(["a", "b", "c"].map((x) => new Browser().signUp("Twins", `password-${x}-xyz`)));
        expect(all.filter((r) => r.success)).toHaveLength(1);
        expect(all.filter((r) => r.error === "name_taken")).toHaveLength(2);
        const users = (await db.select().from(schema.usersTable)).filter((u) => u.username === "Twins");
        expect(users).toHaveLength(1);
    });

    test.for([
        ["ab", "good-password", "name_short"],
        ["   ", "good-password", "name_short"],
        ["this name is far too long", "good-password", "name_invalid"],
        ["Shorty", "1234567", "password_short"],
        ["Common", "password1", "password_common"],
        ["Aaaron", "aaaaaaaaaa", "password_common"],
        ["SnowLeopard", "snowleopard99", "password_name"],
    ])("%s / %s is refused: %s", async ([name, password, error]) => {
        expect(await new Browser().signUp(name, password)).toMatchObject({ status: 400, error });
    });

    test("what a guest had set up comes along", async () => {
        const b = new Browser();
        const loadout = {
            outfit: "outfitBase",
            melee: "fists",
            heal: "heal_basic",
            boost: "boost_basic",
            player_icon: "",
            crosshair: { type: "crosshair_default", color: 0xff0000, size: "1.20", stroke: "0.00" },
            emotes: ["emote_happyface", "emote_thumbsup", "emote_surviv", "emote_sadface", "", ""],
        };
        await b.signUp("Settler", "bring-it-all", { settings: { masterVolume: 0.25, language: "de" }, loadout });
        expect(await b.post("user/settings")).toMatchObject({
            settings: { masterVolume: 0.25, language: "de" },
            rev: 1,
        });
        const profile = await b.post("user/profile");
        expect(profile.loadout.crosshair).toMatchObject({ color: 0xff0000 });
    });

    test("can be closed", async () => {
        Config.accounts.signUp = false;
        expect(await new Browser().signUp("Latecomer", "good-password")).toMatchObject({
            status: 403,
            error: "closed",
        });
        Config.accounts.signUp = true;
    });
});

describe("signing in", () => {
    test("on another device, with the name written any way", async () => {
        await new Browser().signUp("Ice Queen", "let-it-freeze");
        const b = new Browser();
        expect(await b.name()).toBeUndefined();
        expect(await b.signIn(" ice  QUEEN ", "let-it-freeze")).toMatchObject({ status: 200, success: true });
        expect(await b.name()).toBe("Ice Queen");
    });

    test("not with a wrong password or name, and both sound the same", async () => {
        await new Browser().signUp("Careful", "only-this-one");
        const b = new Browser();
        const wrong = await b.signIn("Careful", "not-this-one");
        const unknown = await b.signIn("Nobody Here", "not-this-one");
        expect(wrong).toEqual({ status: 401, error: "invalid_login" });
        expect(unknown).toEqual(wrong);
        expect(b.cookies.size).toBe(0);
    });

    test("whoever guesses has to wait, the owner of the account does not", async () => {
        await new Browser().signUp("Guess Me", "a-long-secret-1");
        const thief = new Browser();
        const answers: number[] = [];
        for (let i = 0; i < 10; i++) answers.push((await thief.signIn("Guess Me", `guess-${i}`)).status);
        expect(answers).toEqual([...Array(8).fill(401), 429, 429]);
        // even the right one is not told any more
        expect((await thief.signIn("Guess Me", "a-long-secret-1")).status).toBe(429);
        expect((await new Browser().signIn("Guess Me", "a-long-secret-1")).success).toBe(true);
    });

    test("the accounts in the owner's config still work", async () => {
        const b = new Browser();
        expect((await b.signIn("boss", "wrong")).status).toBe(401);
        expect((await b.signIn("boss", "the-boss-1")).success).toBe(true);
        const profile = await b.post("user/profile");
        expect(profile.profile).toMatchObject({ username: "Boss", hasPassword: false });
        expect(profile.items.length).toBeGreaterThan(100);
    });

    describe("the owner at home gets the admin menu without its key:", () => {
        const HOME = { origin: "http://127.0.0.1:3000" };

        beforeEach(() => {
            vi.stubEnv("SURVEV_OWN_COMPUTER", "1");
            Config.secrets.SURVEV_OWNER_KEY = "the owner's own key";
        });
        afterEach(() => {
            vi.unstubAllEnvs();
            Config.vite.host = "127.0.0.1";
        });

        /** signs in there and says which key comes with the account */
        async function key(address: string, headers: Record<string, string>, name = "Boss", password = "the-boss-1") {
            const b = new Browser();
            b.address = address;
            const { success } = await b.signIn(name, password);
            expect(success).toBe(true);
            return (await b.post("user/profile", {}, headers)).ownerKey;
        }

        test("at the computer the game runs on", async () => {
            expect(await key("127.0.0.1", HOME)).toBe("the owner's own key");
            expect(await key("::ffff:127.0.0.1", { origin: "http://localhost:3000" })).toBe("the owner's own key");
            expect(await key("::1", { origin: "http://[::1]:3000" })).toBe("the owner's own key");
        });

        test("nobody else there", async () => {
            await new Browser().signUp("Not the boss", "some-password-5");
            expect(await key("127.0.0.1", HOME, "Not the boss", "some-password-5")).toBeUndefined();
        });

        test("not from anywhere else, and not through a link that was shared", async () => {
            expect(await key("192.168.0.20", HOME)).toBeUndefined();
            expect(await key("127.0.0.1", { origin: "https://some-words.trycloudflare.com" })).toBeUndefined();
            for (const header of ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "forwarded"]) {
                expect(await key("127.0.0.1", { ...HOME, [header]: "203.0.113.5" }), header).toBeUndefined();
            }
            expect(await key("127.0.0.1", {})).toBeUndefined();
        });

        test("not when the whole network can open the page, and not on a real host", async () => {
            Config.vite.host = "0.0.0.0";
            expect(await key("127.0.0.1", HOME)).toBeUndefined();
            Config.vite.host = "127.0.0.1";
            vi.stubEnv("SURVEV_OWN_COMPUTER", "");
            expect(await key("127.0.0.1", HOME)).toBeUndefined();
        });
    });

    test("leaving", async () => {
        const b = new Browser();
        await b.signUp("Leaver", "bye-bye-bye");
        const session = b.cookies.get("session")!;
        await b.post("user/logout");
        expect(await b.name()).toBeUndefined();
        // the old session is gone for good
        b.cookies.set("session", session);
        expect(await b.name()).toBeUndefined();
    });
});

describe("a lost password", () => {
    test("the recovery code sets a new one, works once and signs everybody else out", async () => {
        const first = new Browser();
        const { recoveryCode } = await first.signUp("Forgetful", "what-was-it-again");
        const b = new Browser();
        const recover = (code: string, password = "easy-to-remember") =>
            b.post("auth/password/recover", { username: "forgetful", code, password });

        expect(await recover("AAAA-BBBB-CCCC-DDDD")).toMatchObject({ status: 401, error: "invalid_login" });
        expect(await recover(recoveryCode, "short")).toMatchObject({ status: 400, error: "password_short" });
        // (typed in small letters and without the dashes)
        const res = await recover(recoveryCode.toLowerCase().replaceAll("-", " "));
        expect(res).toMatchObject({ status: 200, success: true });
        expect(res.recoveryCode).not.toBe(recoveryCode);
        expect(await b.name()).toBe("Forgetful");
        expect(await first.name()).toBeUndefined();

        expect((await recover(recoveryCode)).status).toBe(401);
        expect((await new Browser().signIn("Forgetful", "what-was-it-again")).status).toBe(401);
        expect((await new Browser().signIn("Forgetful", "easy-to-remember")).success).toBe(true);
    });
});

describe("changing", () => {
    test("the password: needs the old one, other devices are signed out", async () => {
        const b = new Browser(), other = new Browser();
        await b.signUp("Changer", "the-first-one");
        await other.signIn("Changer", "the-first-one");
        expect(await b.post("user/change_password", { current: "nope", password: "the-second-one" }))
            .toMatchObject({ error: "wrong_password" });
        expect(await b.post("user/change_password", { current: "the-first-one", password: "short" }))
            .toMatchObject({ error: "password_short" });
        expect(await b.post("user/change_password", { current: "the-first-one", password: "the-second-one" }))
            .toMatchObject({ success: true });
        expect(await b.name()).toBe("Changer");
        expect(await other.name()).toBeUndefined();
        expect((await new Browser().signIn("Changer", "the-second-one")).success).toBe(true);
    });

    test("the name: it is the one to sign in with", async () => {
        const b = new Browser();
        await b.signUp("Old Name", "same-password");
        expect(await b.post("user/username", { username: "boss" })).toMatchObject({ result: "taken" });
        expect(await b.post("user/username", { username: "New Name" })).toMatchObject({ result: "success" });
        expect((await new Browser().signIn("Old Name", "same-password")).status).toBe(401);
        expect((await new Browser().signIn("New Name", "same-password")).success).toBe(true);
        // the old one is free again
        expect((await new Browser().signUp("Old Name", "somebody-else")).success).toBe(true);
    });

    test("a new recovery code replaces the old one", async () => {
        const b = new Browser();
        const { recoveryCode } = await b.signUp("Codes", "lost-the-paper");
        expect((await b.post("user/new_recovery_code", { current: "wrong" })).error).toBe("invalid_login");
        const next = await b.post("user/new_recovery_code", { current: "lost-the-paper" });
        expect(next.success).toBe(true);
        const recover = (code: string) =>
            new Browser().post("auth/password/recover", { username: "Codes", code, password: "something-new" });
        expect((await recover(recoveryCode)).status).toBe(401);
        expect((await recover(next.recoveryCode)).success).toBe(true);
    });
});

describe("settings", () => {
    test("follow the player to another device", async () => {
        const pc = new Browser(), phone = new Browser();
        await pc.signUp("Wanderer", "two-devices-here");
        expect(await pc.post("user/settings")).toEqual({ status: 200, settings: null, rev: 0 });
        const settings = { musicVolume: 0.1, screenShake: false, binds: "AbC=", touchMoveStyle: "locked" };
        expect((await pc.post("user/save_settings", { settings })).rev).toBe(1);
        await phone.signIn("Wanderer", "two-devices-here");
        expect(await phone.post("user/settings")).toMatchObject({ settings, rev: 1 });
        expect((await phone.post("user/save_settings", { settings: { ...settings, musicVolume: 0.9 } })).rev).toBe(2);
        expect((await pc.post("user/settings")).settings.musicVolume).toBe(0.9);
    });

    test("only take what is a setting", async () => {
        const b = new Browser();
        await b.signUp("Tamperer", "let-me-try-this");
        for (const settings of [{ masterVolume: 7 }, { binds: "x".repeat(5000) }, { touchAimStyle: "sideways" }]) {
            expect((await b.post("user/save_settings", { settings })).status).toBe(400);
        }
        await b.post("user/save_settings", { settings: { masterVolume: 0.5, isAdmin: true } });
        expect((await b.post("user/settings")).settings).toEqual({ masterVolume: 0.5 });
    });

    test("nothing without signing in", async () => {
        for (const route of ["settings", "save_settings", "change_password", "new_recovery_code"]) {
            expect((await new Browser().post(`user/${route}`, { settings: {}, current: "x", password: "x" })).status)
                .toBe(401);
        }
    });

    test("every synced setting is one the game has", async () => {
        const source = fs.readFileSync(npath.join(import.meta.dirname, "../../client/src/config.ts"), "utf8");
        for (const key of SYNCED_KEYS) expect(source, key).toContain(`${key}:`);
        expect(settingsSchema.parse({})).toEqual({});
    });
});

test("deleting an account takes the password and the settings with it", async () => {
    const b = new Browser();
    await b.signUp("Goodbye", "delete-me-please");
    await b.post("user/save_settings", { settings: { masterVolume: 0.5 } });
    await b.post("user/delete");
    const left = (await db.select().from(schema.userPasswordTable)).filter((r) => r.login === "goodbye");
    expect(left).toEqual([]);
    expect((await new Browser().signUp("Goodbye", "somebody-new-1")).success).toBe(true);
});

test("which passwords are good enough", () => {
    expect(passwordProblem("correct horse", "Horse")).toBeUndefined();
    expect(passwordProblem("Passw0rd", "x")).toBe("password_common");
    expect(passwordProblem("x".repeat(500), "x")).toBe("password_long");
    expect(passwordProblem("Snowy-1234", "Snowy")).toBe("password_name");
});
