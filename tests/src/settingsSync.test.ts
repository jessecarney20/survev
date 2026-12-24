import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import type { Account } from "../../client/src/account.ts";
import type { ConfigManager } from "../../client/src/config.ts";
import { SettingsSync } from "../../client/src/settingsSync.ts";

vi.mock("../../client/src/api.ts", () => ({ api: { resolveUrl: (url: string) => url } }));

//
// Settings and the player's name follow the account from device to device.
//

describe("the settings of an account", () => {
    let config: Record<string, unknown>;
    let memory: Map<string, string>;
    /** what the server has */
    let there: Record<string, unknown> | undefined;
    let broken: boolean;
    let login: () => void;
    let account: { loggedIn: boolean; profile: { slug: string; username: string } };
    let changed: Array<(key: string) => void>;

    const set = (key: string, value: unknown) => {
        config[key] = value;
        for (const tell of changed) tell(key);
    };
    const wait = (ms = 2000) => vi.advanceTimersByTimeAsync(ms);

    beforeEach(() => {
        vi.useFakeTimers();
        memory = new Map();
        there = undefined;
        broken = false;
        changed = [];
        config = { playerName: "", soundVolume: 1 };
        account = { loggedIn: true, profile: { slug: "fox", username: "Fox" } };
        vi.stubGlobal("window", { addEventListener: () => {} });
        vi.stubGlobal("document", { addEventListener: () => {} });
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => memory.get(key) ?? null,
            setItem: (key: string, value: string) => memory.set(key, value),
            removeItem: (key: string) => memory.delete(key),
        });
        vi.stubGlobal("fetch", async (path: string, { body }: { body: string }) => {
            if (broken) throw new Error("cut off");
            if (path.endsWith("/save_settings")) there = JSON.parse(body).settings;
            return { ok: true, json: async () => ({ settings: there && { ...there } }) };
        });
    });

    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    function open() {
        const manager = {
            get: (key: string) => config[key],
            set,
            addModifiedListener: (tell: (key: string) => void) => changed.push(tell),
        };
        const who = {
            get loggedIn() {
                return account.loggedIn;
            },
            get profile() {
                return account.profile;
            },
            addEventListener: (_event: string, does: () => void) => login = does,
        };
        const shown = vi.fn();
        new SettingsSync(manager as unknown as ConfigManager, who as unknown as Account, shown);
        return shown;
    }

    test("the account's own ones come when somebody signs in", async () => {
        there = { playerName: "Foxy", soundVolume: 0.3 };
        config.playerName = "Somebody";
        const shown = open();
        login();
        await wait();
        expect(config).toMatchObject({ playerName: "Foxy", soundVolume: 0.3 });
        expect(shown).toHaveBeenCalled();
    });

    test("an account without any gets those of this device", async () => {
        config.playerName = "Somebody";
        open();
        login();
        await wait();
        expect(there).toMatchObject({ playerName: "Somebody", soundVolume: 1 });
        expect(config.playerName).toBe("Somebody");
    });

    test("whoever has not typed a name plays under the one of the account", async () => {
        open();
        login();
        await wait();
        expect(config.playerName).toBe("Fox");
        expect(there).toMatchObject({ playerName: "Fox" });
    });

    test("but only while they are signed in", async () => {
        open();
        login();
        account.loggedIn = false;
        await wait();
        expect(config.playerName).toBe("");
    });

    test("what could not be sent counts more than what is there", async () => {
        there = { playerName: "Foxy", soundVolume: 0.3 };
        open();
        login();
        await wait();
        broken = true;
        set("soundVolume", 0.7);
        await wait();
        expect(there).toMatchObject({ soundVolume: 0.3 });
        // (the page was closed; now it is opened once more, with a connection)
        broken = false;
        open();
        login();
        await wait();
        expect(there).toMatchObject({ playerName: "Foxy", soundVolume: 0.7 });
        expect(config.soundVolume).toBe(0.7);
    });
});
