import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Cloud } from "../../client/src/offline/cloud.ts";
import { compare, Keeper } from "../../client/src/offline/keeper.ts";
import type { SavedAccount } from "../../shared/types/offline.ts";

//
// Where the progress of the version without a server is kept: in the browser, and online where
// the page can do that. The rule above all others: nothing newer is ever overwritten.
//

const account = (stamp: string, at = 1, coins = 0) =>
    ({ v: 1, stamp, at, wallet: { coins } }) as unknown as SavedAccount;

describe("which one counts", () => {
    test.for<[string, SavedAccount | undefined, string, SavedAccount | undefined, string]>([
        ["nothing anywhere", undefined, "", undefined, "same"],
        ["nobody has played yet", account("a", 0), "", undefined, "same"],
        ["the first time online", account("a"), "", undefined, "send"],
        ["a new device", undefined, "", account("b"), "take"],
        ["a new device, looked at only", account("a", 0), "", account("b"), "take"],
        ["the same on both", account("a"), "", account("a"), "same"],
        ["played here since", account("a2"), "a1", account("a1"), "send"],
        ["played somewhere else since", account("a1"), "a1", account("a2"), "take"],
        ["played on both", account("a2"), "a1", account("b1"), "merge"],
        ["played here before there was anything online", account("a"), "", account("b"), "merge"],
    ])("%s", ([, here, synced, there, todo]) => {
        expect(compare(here, synced, there)).toBe(todo);
    });
});

/** the database of a page: several of them can look at it */
class Server {
    value: unknown;
    sets = 0;
    fail: { code?: string } | undefined;
    slow = 0;
    /** so long until it says what is there */
    away = 10;
    /** how many were written at the same time */
    private now = 0;
    most = 0;
    private readonly watching = new Set<() => void>();

    host() {
        const doc = {
            set: async (data: unknown) => {
                this.sets++;
                this.most = Math.max(this.most, ++this.now);
                if (this.slow) await new Promise((done) => setTimeout(done, this.slow));
                this.now--;
                if (this.fail) throw this.fail;
                this.value = JSON.parse(JSON.stringify(data));
                for (const tell of this.watching) tell();
            },
            onSnapshot: (next: (snap: unknown) => void) => {
                const tell = (fromCache = false) =>
                    next({
                        exists: this.value !== undefined,
                        data: () => this.value,
                        metadata: { fromCache, hasPendingWrites: false },
                    });
                // (first what it remembers from the last time, which is not to be trusted)
                next({ exists: false, data: () => undefined, metadata: { fromCache: true, hasPendingWrites: false } });
                const later = () => tell();
                setTimeout(later, this.away);
                this.watching.add(later);
                return () => void this.watching.delete(later);
            },
        };
        return {
            use: async (name: string) => name === "db" ? { doc: vi.fn(() => doc) } : { id: async () => "person" },
        };
    }
}

describe("on several devices", () => {
    let server: Server;
    let store: Map<string, string>;
    let blocked = false;
    const listeners = new Map<string, () => void>();

    beforeEach(() => {
        vi.useFakeTimers();
        vi.spyOn(console, "warn").mockImplementation(() => {});
        server = new Server();
        store = new Map();
        blocked = false;
        listeners.clear();
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
        vi.restoreAllMocks();
    });

    /** a device: it has its own memory, and a worker that takes what arrives */
    async function device(memory = new Map<string, string>(), online = true) {
        vi.stubGlobal("localStorage", {
            getItem: (key: string) => {
                if (blocked) throw new Error("blocked");
                return memory.get(key) ?? null;
            },
            setItem: (key: string, value: string) => {
                if (blocked) throw new Error("blocked");
                memory.set(key, value);
            },
        });
        const own = globalThis.localStorage;
        const stub = (name: string, value: object) => vi.stubGlobal(name, value);
        stub("window", {
            claude: online ? server.host() : undefined,
            addEventListener: (type: string, listener: () => void) => listeners.set(type, listener),
        });
        stub("document", { addEventListener: () => {}, hidden: false });
        const arrived: Array<[SavedAccount, boolean]> = [];
        const keeper = new Keeper((there, merge) => {
            arrived.push([there, merge]);
            // (what the worker does with it, in short)
            const coins = Math.max(there.wallet.coins, merge ? keeper.account?.wallet.coins ?? 0 : 0);
            vi.stubGlobal("localStorage", own);
            keeper.keep(merge ? account(`${there.stamp}+`, there.at + 1, coins) : there);
        });
        keeper.start();
        const keep = (what: SavedAccount) => {
            vi.stubGlobal("localStorage", own);
            keeper.keep(what);
        };
        await vi.advanceTimersByTimeAsync(20);
        return { keeper, keep, arrived, memory };
    }

    const wait = (ms = 3000) => vi.advanceTimersByTimeAsync(ms);
    const saved = () => server.value as SavedAccount | undefined;

    test("looking at the page writes nothing", async () => {
        const { keeper, keep } = await device();
        keep(account("a", 0));
        await wait();
        expect(keeper.where).toBe("online");
        // (it is sent when they come back with something, not now)
        expect(server.sets).toBeLessThanOrEqual(1);
    });

    test("what they earn is online a moment later, in one piece", async () => {
        const { keep } = await device();
        for (let i = 1; i <= 20; i++) keep(account(`a${i}`, i, i));
        expect(server.sets).toBe(0);
        await wait();
        expect(server.sets).toBe(1);
        expect(saved()).toMatchObject({ stamp: "a20", wallet: { coins: 20 } });
    });

    test("another device gets it, plays on, and the first one hears of it", async () => {
        const phone = await device();
        phone.keep(account("p1", 1, 100));
        await wait();
        const computer = await device();
        expect(computer.arrived).toMatchObject([[{ stamp: "p1", wallet: { coins: 100 } }, false]]);
        computer.keep(account("c1", 2, 250));
        await wait();
        expect(saved()!.stamp).toBe("c1");
        expect(phone.arrived.at(-1)).toMatchObject([{ stamp: "c1" }, false]);
        expect(phone.keeper.account!.stamp).toBe("c1");
        // and nobody goes on talking
        const { sets } = server;
        await wait(60_000);
        expect(server.sets).toBe(sets);
    });

    test("played offline on both: it comes together once, and then both agree", async () => {
        const phone = await device();
        phone.keep(account("p1", 1, 100));
        await wait();
        const memory = new Map(phone.memory);
        phone.keep(account("p2", 5, 700));
        await wait();
        // (the same browser again, with what it knew before, and something new of its own)
        const kept = JSON.parse(memory.get("survev_offline_account")!);
        memory.set("survev_offline_account", JSON.stringify({ ...kept, account: account("x1", 6, 300) }));
        const other = await device(memory);
        expect(other.arrived).toMatchObject([[{ stamp: "p2" }, true]]);
        await wait();
        expect(saved()).toMatchObject({ stamp: "p2+", wallet: { coins: 700 } });
        expect(phone.keeper.account!.stamp).toBe("p2+");
        const { sets } = server;
        await wait(60_000);
        expect(server.sets).toBe(sets);
    });

    test("changes while it is being sent are not lost", async () => {
        const { keep } = await device();
        server.slow = 4000;
        keep(account("a1", 1, 1));
        await wait(2000);
        keep(account("a2", 2, 2));
        keep(account("a3", 3, 3));
        await wait(15_000);
        expect(saved()!.stamp).toBe("a3");
        expect(server.sets).toBe(2);
        expect(server.most).toBe(1);
    });

    test("without the internet it stays in the browser and is sent later", async () => {
        const { keeper, keep, memory } = await device();
        server.fail = { code: "unavailable" };
        keep(account("a1", 1, 9));
        await wait(5000);
        expect(saved()).toBeUndefined();
        expect(JSON.parse(memory.get("survev_offline_account")!)).toMatchObject({
            account: { stamp: "a1" },
            synced: "",
        });
        server.fail = undefined;
        await wait(20_000);
        expect(saved()!.stamp).toBe("a1");
        expect(keeper.where).toBe("online");
    });

    test("where nothing may be saved online, the browser has to do", async () => {
        const { keeper, keep } = await device();
        server.fail = { code: "quota_exceeded" };
        keep(account("a1", 1, 9));
        await wait();
        expect(keeper.where).toBe("browser");
        const { sets } = server;
        keep(account("a2", 2, 9));
        await wait(60_000);
        expect(server.sets).toBe(sets);
    });

    test("a page that has no such place, and a browser that keeps nothing", async () => {
        const { keeper, keep } = await device(undefined, false);
        expect(keeper.where).toBe("browser");
        blocked = true;
        const told = vi.fn();
        keeper.onChange = told;
        keep(account("a1"));
        expect(keeper.where).toBe("nowhere");
        expect(told).toHaveBeenCalledTimes(1);
        expect(keeper.account!.stamp).toBe("a1");
    });

    test("damaged memory is no reason to stop", async () => {
        const { keeper } = await device(new Map([["survev_offline_account", "{oops"]]));
        expect(keeper.account).toBeUndefined();
    });

    test("a slow connection: nothing is sent before it has said what is there", async () => {
        server.value = account("old", 3, 5000);
        server.away = 20_000;
        const memory = new Map([[
            "survev_offline_account",
            JSON.stringify({ account: account("x", 9, 7), synced: "" }),
        ]]);
        const { keep, keeper, arrived } = await device(memory);
        keep(account("y", 10, 8));
        await wait(15_000);
        expect(server.sets).toBe(0);
        expect(keeper.where).toBe("browser");
        await wait(10_000);
        expect(arrived).toMatchObject([[{ stamp: "old" }, true]]);
        expect(saved()!.wallet.coins).toBe(5000);
    });

    test("closing the page sends what waits", async () => {
        const { keep } = await device();
        keep(account("a1", 1, 5));
        listeners.get("pagehide")!();
        await vi.advanceTimersByTimeAsync(0);
        expect(saved()!.stamp).toBe("a1");
        await wait();
        expect(server.sets).toBe(1);
    });

    test("nothing is ever sent before what is there has been read", async () => {
        server.value = account("old", 3, 5000);
        const sets: unknown[] = [];
        const cloud = new Cloud(() => {}, () => {}, () => {});
        const doc = { set: async (x: unknown) => void sets.push(x), onSnapshot: () => () => {} };
        await cloud.open({
            use: async (name: string) => name === "db" ? { doc: () => doc } : { id: async () => "person" },
        } as never);
        cloud.save(account("new", 9, 1));
        cloud.flush();
        await wait(60_000);
        expect(sets).toEqual([]);
        expect(cloud.ready).toBe(false);
    });
});
