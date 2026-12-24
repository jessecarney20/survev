import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Cloud } from "../../client/src/offline/cloud.ts";
import { compare, Keeper } from "../../client/src/offline/keeper.ts";
import type { SavedAccounts } from "../../shared/types/offline.ts";

//
// Where the accounts of the version without a server are kept: in the browser, and online where
// the page can do that. The rule above all others: nothing newer is ever overwritten.
//

const KEY = "survev_accounts";
const OLD_KEY = "survev_offline_account";

/** (there is a lot more in them, but this is all that matters here) */
const kept = (stamp: string, at = 1, coins = 0) =>
    ({ v: 2, stamp, at, accounts: [{ wallet: { coins } }], before: null }) as unknown as SavedAccounts;
const coinsOf = (accounts?: SavedAccounts) => accounts?.accounts[0]?.wallet.coins;

describe("which one counts", () => {
    test.for<[string, SavedAccounts | undefined, string, SavedAccounts | undefined, string]>([
        ["nothing anywhere", undefined, "", undefined, "same"],
        ["nobody has played yet", kept("a", 0), "", undefined, "same"],
        ["the first time online", kept("a"), "", undefined, "send"],
        ["a new device", undefined, "", kept("b"), "take"],
        ["a new device, looked at only", kept("a", 0), "", kept("b"), "take"],
        ["the same on both", kept("a"), "", kept("a"), "same"],
        ["played here since", kept("a2"), "a1", kept("a1"), "send"],
        ["played somewhere else since", kept("a1"), "a1", kept("a2"), "take"],
        ["played on both", kept("a2"), "a1", kept("b1"), "merge"],
        ["played here before there was anything online", kept("a"), "", kept("b"), "merge"],
    ])("%s", ([, here, synced, there, todo]) => {
        expect(compare(here, synced, there)).toBe(todo);
    });
});

/** the database of a page: several of them can look at it */
class Server {
    /** what is in the place for the accounts */
    value: unknown;
    /** …and in the one from the time when there was a single one */
    old: unknown;
    sets = 0;
    fail: { code?: string } | undefined;
    slow = 0;
    /** so long until it says what is there */
    away = 10;
    /** how many were written at the same time */
    private now = 0;
    most = 0;
    private readonly watching = new Set<() => void>();

    private readonly paths = new Set<string>();

    host() {
        const doc = {
            get: async () => ({
                exists: this.old !== undefined,
                data: () => this.old,
                metadata: { fromCache: false, hasPendingWrites: false },
            }),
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
        const place = (path: string) => {
            this.paths.add(path);
            return doc;
        };
        return {
            use: async (name: string) => name === "db" ? { doc: place } : { id: async () => "person" },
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
        const arrived: Array<[SavedAccounts, boolean]> = [];
        const keeper = new Keeper((there, merge) => {
            arrived.push([there, merge]);
            // (what the worker does with it, in short)
            const coins = Math.max(coinsOf(there) ?? 0, merge ? coinsOf(keeper.accounts) ?? 0 : 0);
            vi.stubGlobal("localStorage", own);
            keeper.keep(merge ? kept(`${there.stamp}+`, there.at + 1, coins) : there, keeper.who ?? "");
        });
        keeper.start();
        const keep = (what: SavedAccounts, who = "me") => {
            vi.stubGlobal("localStorage", own);
            keeper.keep(what, who);
        };
        await vi.advanceTimersByTimeAsync(20);
        return { keeper, keep, arrived, memory };
    }

    const wait = (ms = 3000) => vi.advanceTimersByTimeAsync(ms);
    const saved = () => server.value as SavedAccounts | undefined;

    test("looking at the page writes nothing", async () => {
        const { keeper, keep } = await device();
        keep(kept("a", 0));
        await wait();
        expect(keeper.where).toBe("online");
        // (it is sent when they come back with something, not now)
        expect(server.sets).toBeLessThanOrEqual(1);
    });

    test("what they earn is online a moment later, in one piece", async () => {
        const { keep } = await device();
        for (let i = 1; i <= 20; i++) keep(kept(`a${i}`, i, i));
        expect(server.sets).toBe(0);
        await wait();
        expect(server.sets).toBe(1);
        expect(saved()!.stamp).toBe("a20");
        expect(coinsOf(saved())).toBe(20);
    });

    test("another device gets it, plays on, and the first one hears of it", async () => {
        const phone = await device();
        phone.keep(kept("p1", 1, 100));
        await wait();
        const computer = await device();
        expect(computer.arrived).toMatchObject([[{ stamp: "p1", accounts: [{ wallet: { coins: 100 } }] }, false]]);
        computer.keep(kept("c1", 2, 250));
        await wait();
        expect(saved()!.stamp).toBe("c1");
        expect(phone.arrived.at(-1)).toMatchObject([{ stamp: "c1" }, false]);
        expect(phone.keeper.accounts!.stamp).toBe("c1");
        // and nobody goes on talking
        const { sets } = server;
        await wait(60_000);
        expect(server.sets).toBe(sets);
    });

    test("played offline on both: it comes together once, and then both agree", async () => {
        const phone = await device();
        phone.keep(kept("p1", 1, 100));
        await wait();
        const memory = new Map(phone.memory);
        phone.keep(kept("p2", 5, 700));
        await wait();
        // (the same browser again, with what it knew before, and something new of its own)
        const before = JSON.parse(memory.get(KEY)!);
        memory.set(KEY, JSON.stringify({ ...before, accounts: kept("x1", 6, 300) }));
        const other = await device(memory);
        expect(other.arrived).toMatchObject([[{ stamp: "p2" }, true]]);
        await wait();
        expect(saved()!.stamp).toBe("p2+");
        expect(coinsOf(saved())).toBe(700);
        expect(phone.keeper.accounts!.stamp).toBe("p2+");
        const { sets } = server;
        await wait(60_000);
        expect(server.sets).toBe(sets);
    });

    test("changes while it is being sent are not lost", async () => {
        const { keep } = await device();
        server.slow = 4000;
        keep(kept("a1", 1, 1));
        await wait(2000);
        keep(kept("a2", 2, 2));
        keep(kept("a3", 3, 3));
        await wait(15_000);
        expect(saved()!.stamp).toBe("a3");
        expect(server.sets).toBe(2);
        expect(server.most).toBe(1);
    });

    test("without the internet it stays in the browser and is sent later", async () => {
        const { keeper, keep, memory } = await device();
        server.fail = { code: "unavailable" };
        keep(kept("a1", 1, 9));
        await wait(5000);
        expect(saved()).toBeUndefined();
        expect(JSON.parse(memory.get(KEY)!)).toMatchObject({ accounts: { stamp: "a1" }, synced: "", who: "me" });
        server.fail = undefined;
        await wait(20_000);
        expect(saved()!.stamp).toBe("a1");
        expect(keeper.where).toBe("online");
    });

    test("where nothing may be saved online, the browser has to do", async () => {
        const { keeper, keep } = await device();
        server.fail = { code: "quota_exceeded" };
        keep(kept("a1", 1, 9));
        await wait();
        expect(keeper.where).toBe("browser");
        const { sets } = server;
        keep(kept("a2", 2, 9));
        await wait(60_000);
        expect(server.sets).toBe(sets);
    });

    test("a page that has no such place, and a browser that keeps nothing", async () => {
        const { keeper, keep } = await device(undefined, false);
        expect(keeper.where).toBe("browser");
        blocked = true;
        const told = vi.fn();
        keeper.onChange = told;
        keep(kept("a1"));
        expect(keeper.where).toBe("nowhere");
        expect(told).toHaveBeenCalledTimes(1);
        expect(keeper.accounts!.stamp).toBe("a1");
    });

    test("who is signed in stays the affair of this browser", async () => {
        const { keep, memory } = await device();
        keep(kept("a1", 1, 5), "fox");
        await wait();
        expect(saved()).not.toHaveProperty("who");
        expect((await device(memory)).keeper.who).toBe("fox");
        // (nobody is something else than not knowing)
        keep(kept("a2", 2, 5), "");
        expect((await device(memory)).keeper.who).toBe("");
        expect((await device(undefined, false)).keeper.who).toBeUndefined();
    });

    describe("from the time when there was a single account", () => {
        const single = (stamp: string, at: number, coins: number) => ({ v: 1, stamp, at, wallet: { coins } });

        test("the one in the browser is found, and stays where it was", async () => {
            const was = JSON.stringify({ account: single("s", 5, 70), synced: "s" });
            const { keeper, memory } = await device(new Map([[OLD_KEY, was]]), false);
            expect(keeper.accounts).toMatchObject({
                v: 2,
                stamp: "s",
                accounts: [],
                before: { wallet: { coins: 70 } },
            });
            expect(memory.get(OLD_KEY)).toBe(was);
        });

        test("the one online as well: it goes to a place of its own", async () => {
            server.old = single("s", 5, 70);
            const { arrived, keep } = await device();
            expect(arrived).toMatchObject([[{ v: 2, stamp: "s", before: { wallet: { coins: 70 } } }, false]]);
            keep(kept("a1", 6, 70));
            await wait();
            expect(saved()!.stamp).toBe("a1");
            expect(server.old).toEqual(single("s", 5, 70));
            // (from then on nobody asks for the old one)
            expect((await device()).arrived).toMatchObject([[{ stamp: "a1" }, false]]);
        });

        test("nobody had played with it yet: it is not worth keeping", async () => {
            server.old = single("s", 0, 1000);
            const { arrived, keeper } = await device(
                new Map([[OLD_KEY, JSON.stringify({ account: single("s", 0, 1000), synced: "" })]]),
            );
            expect(arrived).toEqual([]);
            expect(keeper.accounts).toBeUndefined();
        });
    });

    test("whoever signs in waits until it is known what is online, but not for ever", async () => {
        const settled = async (known: Promise<unknown>) => {
            let done = false;
            void known.then(() => done = true);
            await wait(0);
            return done;
        };
        server.away = 3000;
        const slow = await device();
        expect(await settled(slow.keeper.known)).toBe(false);
        await wait(3000);
        expect(slow.keeper.where).toBe("online");
        expect(await settled(slow.keeper.known)).toBe(true);

        server.away = 60_000;
        const { keeper } = await device();
        await wait(7000);
        expect(await settled(keeper.known)).toBe(false);
        await wait(1500);
        expect(await settled(keeper.known)).toBe(true);

        expect(await settled((await device(undefined, false)).keeper.known)).toBe(true);
    });

    test("damaged memory is no reason to stop", async () => {
        for (const key of [KEY, OLD_KEY]) {
            const { keeper } = await device(new Map([[key, "{oops"]]));
            expect(keeper.accounts).toBeUndefined();
            expect(keeper.who).toBeUndefined();
        }
    });

    test("a slow connection: nothing is sent before it has said what is there", async () => {
        server.value = kept("old", 3, 5000);
        server.away = 20_000;
        const memory = new Map([[KEY, JSON.stringify({ accounts: kept("x", 9, 7), synced: "" })]]);
        const { keep, keeper, arrived } = await device(memory);
        keep(kept("y", 10, 8));
        await wait(15_000);
        expect(server.sets).toBe(0);
        expect(keeper.where).toBe("browser");
        await wait(10_000);
        expect(arrived).toMatchObject([[{ stamp: "old" }, true]]);
        expect(coinsOf(saved())).toBe(5000);
    });

    test("closing the page sends what waits", async () => {
        const { keep } = await device();
        keep(kept("a1", 1, 5));
        listeners.get("pagehide")!();
        await vi.advanceTimersByTimeAsync(0);
        expect(saved()!.stamp).toBe("a1");
        await wait();
        expect(server.sets).toBe(1);
    });

    test("nothing is ever sent before what is there has been read", async () => {
        server.value = kept("old", 3, 5000);
        const sets: unknown[] = [];
        const cloud = new Cloud(() => {}, () => {}, () => {});
        const doc = { set: async (x: unknown) => void sets.push(x), onSnapshot: () => () => {} };
        void cloud.open({
            use: async (name: string) => name === "db" ? { doc: () => doc } : { id: async () => "person" },
        } as never);
        await wait(100);
        cloud.save(kept("new", 9, 1));
        cloud.flush();
        await wait(60_000);
        expect(sets).toEqual([]);
        expect(cloud.ready).toBe(false);
    });
});
