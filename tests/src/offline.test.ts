import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { Config } from "../../server/src/config.ts";
import { Client } from "../../server/src/game/client.ts";
import { OfflineHost } from "../../server/src/offline/host.ts";
import { MapDefs } from "../../shared/defs/mapDefs.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import * as net from "../../shared/net/net.ts";
import { type FromMatch, OFFLINE_MODES, type OfflineMatch } from "../../shared/types/offline.ts";

describe("the match without a server", () => {
    const solo: OfflineMatch = { mapName: "test_normal", teamMode: TeamMode.Solo, watch: false };
    const settings = { tps: Config.gameTps, bots: { ...Config.botLobbies }, owners: Config.localAccounts };

    let said: FromMatch[];
    let host: OfflineHost;

    beforeEach(() => {
        vi.useFakeTimers();
        Config.logging.infoLogs = false;
        Config.localAccounts = [{ username: "Boss", password: "boss1", unlockAll: true }];
        said = [];
        host = new OfflineHost((msg) => said.push(msg));
        host.handle({
            op: "start",
            tps: 60,
            bots: { botCount: 7, difficulty: "normal" },
            first: solo,
            accounts: null,
        });
    });

    afterEach(() => {
        host.stop();
        vi.useRealTimers();
        Config.gameTps = settings.tps;
        Config.localAccounts = settings.owners;
        Object.assign(Config.botLobbies, settings.bots);
    });

    const last = <T extends FromMatch["op"]>(op: T) =>
        said.findLast((msg) => msg.op === op) as Extract<FromMatch, { op: T }> | undefined;

    let asked = 100;
    /** a question of the page, and what it is told */
    async function ask(path: string, body: object = {}) {
        const id = asked++;
        host.handle({ op: "ask", ask: id, path, body });
        await vi.waitUntil(() => last("answer")?.ask === id, { timeout: 20_000 });
        return last("answer")!;
    }
    const signIn = () => ask("auth/password", { username: "Boss", password: "boss1" });
    const signUp = () => ask("auth/password/signup", { username: "Fox", password: "three-random-words" });

    function join(token: string, socket: number, outfit = "outfitBase", protocol = GameConfig.protocolVersion) {
        const msg = new net.JoinMsg();
        msg.protocol = protocol;
        msg.joinToken = token;
        msg.name = "Me";
        Object.assign(msg.loadout, {
            outfit,
            melee: "karambit_rugged",
            heal: "heal_basic",
            boost: "boost_basic",
            emotes: [],
        });
        const stream = new net.MsgStream(new ArrayBuffer(512));
        stream.serializeMsg(net.MsgType.Join, msg);
        const bytes = stream.getBuffer();
        host.handle({ op: "message", socket, data: bytes.slice().buffer as ArrayBuffer });
    }

    /** presses Play and is in the match */
    function play(want = solo, socket = 1) {
        host.handle({ op: "find", ask: socket, want });
        const { match, token } = last("found")!;
        host.handle({ op: "open", socket, match });
        join(token, socket, "outfitCarbonFiber");
        return host.matches.get(match)!;
    }

    test("takes the page's settings and has a match ready before Play is pressed", () => {
        expect(Config.gameTps).toBe(60);
        expect(Config.botLobbies).toMatchObject({ enabled: true, botCount: 7, difficulty: "normal" });
        const ready = host.spare!.match;
        host.handle({ op: "find", ask: 3, want: solo });
        expect(last("found")).toMatchObject({ ask: 3, match: ready.id });
        expect(host.matches.get(ready.id)).toBe(ready);
    });

    test("makes another one when a different mode is picked", () => {
        const ready = host.spare!.match;
        host.handle({ op: "find", ask: 1, want: { ...solo, teamMode: TeamMode.Squad } });
        const match = host.matches.get(last("found")!.match)!;
        expect(match).not.toBe(ready);
        expect(match.teamMode).toBe(TeamMode.Squad);
    });

    test("draws up the map they picked before they press Play, but not while they are playing", () => {
        const squad: OfflineMatch = { ...solo, teamMode: TeamMode.Squad };
        const first = host.spare!.match;
        host.handle({ op: "prepare", want: squad });
        const ready = host.spare!.match;
        expect(ready).not.toBe(first);
        expect(ready.teamMode).toBe(TeamMode.Squad);
        // (the same again: nothing to do)
        host.handle({ op: "prepare", want: { ...squad } });
        expect(host.spare!.match).toBe(ready);
        expect(play(squad)).toBe(ready);

        host.handle({ op: "prepare", want: solo });
        expect(host.spare).toBeUndefined();
        // it is made when they come back
        host.handle({ op: "close", socket: 1 });
        vi.advanceTimersByTime(2000);
        expect(host.spare!.want).toEqual(solo);
    });

    test("lets the page in, wearing what is theirs, and sends it the match", async () => {
        // (the owner has everything)
        await signIn();
        const match = play();
        expect(last("opened")).toMatchObject({ socket: 1 });
        const [me] = match.playerBarn.players;
        expect(me.name).toBe("Me");
        expect(me.outfit).toBe("outfitCarbonFiber");
        expect(me.weapons[2].type).toBe("karambit_rugged");

        vi.advanceTimersByTime(300);
        const got = said.filter((msg) => msg.op === "message");
        expect(got.length).toBeGreaterThan(4);
        const types = got.map((msg) => new net.MsgStream(msg.data).deserializeMsgType());
        // (the map comes in the first one too)
        expect(types[0]).toBe(net.MsgType.Joined);
        expect(got[0].data.byteLength).toBeGreaterThan(100);
        expect(types).toContain(net.MsgType.Update);
    });

    test("somebody without an account wears what everybody has, somebody with one their own things", async () => {
        const [guest] = play().playerBarn.players;
        expect(guest.userId).toBeNull();
        expect(guest.outfit).toBe("outfitBase");
        expect(guest.weapons[2].type).toBe("fists");
        await signUp();
        const { state } = host.accounts.current!;
        state.items.push({ type: "karambit_rugged", source: "shop", timeAcquired: 1, status: 2 });
        const [me] = play(solo, 2).playerBarn.players;
        expect(me.userId).toBe(state.id);
        expect(me.outfit).toBe("outfitBase");
        expect(me.weapons[2].type).toBe("karambit_rugged");
    });

    describe("the account", () => {
        beforeEach(async () => void await signUp());

        const kept = () => last("accounts")!.accounts.accounts[0];
        const mine = () => host.accounts.current!.state;

        /** they were in it for a while, and now they are out */
        function playOn(change: (match: ReturnType<typeof play>) => void = () => {}) {
            const match = play();
            const [me] = match.playerBarn.players;
            match.playerBarn.addTestPlayer({ team: undefined } as never);
            match.started = true;
            me.timeAlive = 150;
            me.kills = 2;
            change(match);
            me.kill({ damageType: GameConfig.DamageType.Bleeding, dir: { x: 1, y: 0 } });
            vi.advanceTimersByTime(100);
            return match;
        }

        test("gets what a match pays, and the page keeps it", () => {
            const sent = vi.spyOn(Client.prototype, "sendMsg");
            mine().at = 1;
            playOn();
            const { wallet, stats, passes, at } = kept();
            // (two and a half minutes, two kills)
            expect(wallet.coins).toBe(1000 + 5 + 12);
            expect(stats).toMatchObject({ matches: 1, kills: 2, best: 2, time: 150 });
            expect(passes.pass_long_night.xp).toBeGreaterThan(20);
            expect(at).toBeGreaterThan(1);
            // (and the results screen hears of it)
            const [, msg] = sent.mock.calls.find(([type]) => type === net.MsgType.Rewards)!;
            expect(msg).toMatchObject({ state: net.RewardState.Saved });
            sent.mockRestore();
        });

        test("a match that ends because the page left it counts as well", () => {
            const match = play();
            match.playerBarn.addTestPlayer({ team: undefined } as never);
            match.started = true;
            match.playerBarn.players[0].timeAlive = 130;
            host.handle({ op: "close", socket: 1 });
            expect(kept()).toMatchObject({ wallet: { coins: 1004 }, stats: { matches: 1, best: 0 } });
        });

        test("without one it waits until there is one", async () => {
            await ask("user/logout");
            const sent = vi.spyOn(Client.prototype, "sendMsg");
            playOn();
            const [, msg] = sent.mock.calls.find(([type]) => type === net.MsgType.Rewards)!;
            expect(msg).toMatchObject({ state: net.RewardState.Guest });
            sent.mockRestore();
            expect(kept().wallet.coins).toBe(1000);
            const [reward] = last("accounts")!.accounts.rewards;
            expect(reward).toMatchObject({ coins: 17 });
            await ask("auth/password", { username: "Fox", password: "three-random-words" });
            await ask("user/claim_rewards", { codes: [reward.code] });
            expect(kept().wallet.coins).toBe(1017);
        });

        test("whoever signs out during a match gets nothing for it, nor does somebody else", async () => {
            const match = play();
            match.playerBarn.addTestPlayer({ team: undefined } as never);
            match.started = true;
            const [me] = match.playerBarn.players;
            me.timeAlive = 150;
            await ask("user/logout");
            await signIn();
            me.kill({ damageType: GameConfig.DamageType.Bleeding, dir: { x: 1, y: 0 } });
            vi.advanceTimersByTime(100);
            const { accounts, rewards } = last("accounts")!.accounts;
            expect(accounts.map((one) => [one.name, one.wallet.coins])).toEqual([["Fox", 1000], ["Boss", 1000]]);
            // (the other one here is a guest, who was in it for no time)
            expect(rewards.filter((one) => one.coins > 0)).toEqual([]);
        });

        test("its quests count in the match", async () => {
            await ask("user/get_pass");
            Object.assign(mine().quests[0], { type: "quest_kills", progress: 0, target: 5 });
            playOn((match) => {
                const [me, other] = match.playerBarn.players;
                expect(me.questManager.quests.map((quest) => quest.id)).toContain("quest_kills");
                other.kill({ damageType: GameConfig.DamageType.Player, dir: { x: 1, y: 0 }, source: me });
            });
            expect(kept().quests[0]).toMatchObject({ type: "quest_kills", progress: 1, complete: false });
        });

        test("answers what the page asks, in the order it was asked", async () => {
            said.length = 0;
            host.handle({ op: "ask", ask: 7, path: "user/wallet", body: {} });
            host.handle({ op: "ask", ask: 8, path: "user/there_is_no_such_thing", body: {} });
            await ask("user/wallet");
            const answers = said.filter((msg) => msg.op === "answer");
            expect(answers).toMatchObject([
                { ask: 7, status: 200, body: { wallet: { coins: 1000 } } },
                { ask: 8, status: 404 },
                { status: 200 },
            ]);
        });

        test("a question that breaks it is answered all the same", async () => {
            vi.spyOn(console, "error").mockImplementation(() => {});
            vi.spyOn(host.accounts, "answer").mockRejectedValueOnce(new Error("oops"));
            expect(await ask("user/wallet")).toMatchObject({ op: "answer", status: 500 });
        });

        test("what is sold in the meantime is paid during the match too", async () => {
            mine().items.push({ type: "outfitMeteor", source: "shop", timeAcquired: 1, status: 2 });
            await ask("user/market_sell", { item: "outfitMeteor", price: 1500 });
            const [offer] = mine().offers;
            offer.sellsAt = Date.now() + 1000;
            play();
            vi.advanceTimersByTime(16_000);
            expect(last("accounts")!.news).toBe("wallet");
            expect(kept()).toMatchObject({ offers: [], wallet: { coins: 2425 } });
        });

        test("what another device has put away comes in", async () => {
            const theirs = structuredClone(last("accounts")!.accounts);
            theirs.accounts[0].wallet.coins = 4321;
            host.handle({ op: "accounts", accounts: { ...theirs, stamp: "theirs" }, merge: false });
            expect((await ask("user/wallet")).body).toMatchObject({ wallet: { coins: 4321 } });
            expect(last("accounts")).toMatchObject({ news: "device", accounts: { stamp: "theirs" } });
        });
    });

    describe("the admin menu on the start screen", () => {
        const key = Config.secrets.SURVEV_OWNER_KEY = "the owner's own key";

        test("changes the bots, also those of the match that is ready already", async () => {
            const ready = host.spare!.match;
            expect((await ask("owner/bots", { key })).body).toEqual({
                success: true,
                botCount: 7,
                difficulty: "normal",
            });
            const change = { key, botCount: 12, difficulty: "pro" };
            expect((await ask("owner/bots", change)).body).toMatchObject({ botCount: 12, difficulty: "pro" });
            expect(play()).toBe(ready);
            vi.advanceTimersByTime(100);
            expect(ready.botBarn.settings).toMatchObject({ botCount: 12, difficulty: "pro" });
        });

        test("none at all is a number too, and nonsense changes nothing", async () => {
            expect((await ask("owner/bots", { key, botCount: 0 })).body).toMatchObject({ botCount: 0 });
            const nonsense = { key, botCount: "many", difficulty: "impossible" };
            expect((await ask("owner/bots", nonsense)).body).toMatchObject({ botCount: 0, difficulty: "normal" });
        });

        test("gives coins to whoever is signed in, and the page keeps them", async () => {
            expect(await ask("owner/coins", { key, coins: 1000 })).toMatchObject({ status: 401 });
            await signUp();
            expect((await ask("owner/coins", { key, coins: 1000 })).body).toMatchObject({ wallet: { coins: 2000 } });
            expect(last("accounts")!.accounts.accounts[0].wallet.coins).toBe(2000);
        });

        test("does nothing without the key", async () => {
            await signUp();
            for (const wrong of [{}, { key: "" }, { key: "not it" }]) {
                const no = { status: 403, body: { error: "wrong_key" } };
                expect(await ask("owner/bots", { ...wrong, botCount: 1 })).toMatchObject(no);
                expect(await ask("owner/coins", { ...wrong, coins: 1000 })).toMatchObject(no);
            }
            expect(Config.botLobbies.botCount).toBe(7);
            expect(host.accounts.current!.wallet.coins).toBe(1000);
        });
    });

    test("turns away an old page with the reason", () => {
        host.handle({ op: "find", ask: 1, want: solo });
        const { match, token } = last("found")!;
        host.handle({ op: "open", socket: 1, match });
        join(token, 1, "outfitBase", GameConfig.protocolVersion - 1);
        expect(last("closed")).toMatchObject({ socket: 1, reason: "invalid_protocol" });
    });

    test("says so when a match is gone", () => {
        host.handle({ op: "open", socket: 5, match: "offline-long-ago" });
        expect(last("closed")).toMatchObject({ socket: 5, reason: "host_closed" });
        expect(last("opened")).toBeUndefined();
    });

    test("ends the match when the page leaves, and gets the next one ready", () => {
        const match = play();
        host.handle({ op: "close", socket: 1 });
        expect(match.stopped).toBe(true);
        expect(host.matches.size).toBe(0);
        expect(host.spare).toBeUndefined();
        vi.advanceTimersByTime(1600);
        expect(host.spare).toBeDefined();
        const next = play(solo, 2);
        expect(next).not.toBe(match);
        expect(next.playerBarn.players).toHaveLength(1);
    });

    test("stands still while nobody looks at the page", () => {
        const match = play();
        vi.advanceTimersByTime(200);
        const steps = vi.spyOn(match, "update");
        host.handle({ op: "pause", paused: true });
        vi.advanceTimersByTime(1000);
        expect(steps).not.toHaveBeenCalled();
        host.handle({ op: "pause", paused: false });
        vi.advanceTimersByTime(1000);
        // (not all the missed steps at once)
        expect(steps.mock.calls.length).toBeGreaterThan(50);
        expect(steps.mock.calls.length).toBeLessThan(65);
    });

    test("one bad step does not end the match", () => {
        const match = play();
        vi.spyOn(console, "error").mockImplementation(() => {});
        vi.spyOn(match, "update").mockImplementationOnce(() => {
            throw new Error("oops");
        });
        vi.advanceTimersByTime(200);
        expect(host.matches.has(match.id)).toBe(true);
        expect(match.stopped).toBe(false);
    });

    test("offers only maps that exist", () => {
        for (const { mapName, teamMode } of OFFLINE_MODES) {
            expect(MapDefs[mapName]).toBeDefined();
            expect([1, 2, 4]).toContain(teamMode);
        }
    });
});
