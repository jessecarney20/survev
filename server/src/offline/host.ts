import { TeamMode } from "../../../shared/gameConfig.ts";
import { BOT_DIFFICULTIES } from "../../../shared/net/editMsg.ts";
import * as net from "../../../shared/net/net.ts";
import type { GameWsDisconnectReason, OwnerBotsResponse } from "../../../shared/types/api.ts";
import type { WalletResponse } from "../../../shared/types/economy.ts";
import type { FromMatch, OfflineMatch, ToMatch } from "../../../shared/types/offline.ts";
import type { MatchDeeds } from "../../../shared/utils/aura.ts";
import type { Loadout } from "../../../shared/utils/loadout.ts";
import { Config } from "../config.ts";
import type { MatchReward } from "../game/auraTracker.ts";
import { readBotSettings, saveBotCount, saveBotDifficulty } from "../game/botSettings.ts";
import type { Client } from "../game/client.ts";
import { Game } from "../game/game.ts";
import { isOwnerKey } from "../game/ownerAuth.ts";
import { ClientSocket } from "../game/socket.ts";
import { LocalAccounts } from "./accounts.ts";

//
// Runs matches for the version without a server. It does what gameProcess.ts does
// for a real one, but its only player sits in the same browser: messages take the
// place of the network, and what they earn goes to their account in here (accounts.ts).
//

type Post = (msg: FromMatch, transfer?: ArrayBuffer[]) => void;

class PageSocket extends ClientSocket<Client> {
    private isClosed = false;

    constructor(readonly id: number, private readonly post: Post) {
        super();
    }

    ip(): string {
        return "127.0.0.1";
    }

    closed(): boolean {
        return this.isClosed;
    }

    send(data: Uint8Array<ArrayBuffer>): void {
        if (this.isClosed) return;
        // (a copy: the match writes its next message into the same memory)
        const copy = data.slice().buffer;
        this.post({ op: "message", socket: this.id, data: copy }, [copy]);
    }

    close(reason?: GameWsDisconnectReason): void {
        if (this.isClosed) return;
        this.isClosed = true;
        this.post({ op: "closed", socket: this.id, reason });
    }

    /** the page closed it: nobody has to be told */
    gone() {
        this.isClosed = true;
    }
}

const same = (a: OfflineMatch, b: OfflineMatch) =>
    a.mapName === b.mapName && a.teamMode === b.teamMode && a.watch === b.watch;

let made = 0;

/** a match that pays into the account of whoever is signed in */
class LocalGame extends Game {
    override paysRewards = true;

    constructor(want: OfflineMatch, private readonly accounts: () => LocalAccounts) {
        super(`offline-${++made}`, { ...want });
    }

    /** (they may have signed out while the match went on) */
    private account(userId: string) {
        const { current } = this.accounts();
        return current?.state.id === userId ? current : undefined;
    }

    override sendReward(reward: MatchReward, deeds: MatchDeeds) {
        if (reward.userId) this.account(reward.userId)?.reward(reward, deeds);
        else this.accounts().guestEarned(reward);
    }

    override sendQuestProgress(userId: string, progress: Array<{ id: string; delta: number }>) {
        this.account(userId)?.questProgress(progress);
    }

    override giveCoins(userId: string, coins: number) {
        this.account(userId)?.gift(coins);
    }
}

/** how often the others in the market look round */
const MARKET_MS = 15_000;

export class OfflineHost {
    /** the matches that somebody is in, or is about to join */
    readonly matches = new Map<string, Game>();
    /** the next match, made while nobody has to wait for it. Its clock stands still */
    spare?: { want: OfflineMatch; match: Game };
    paused = false;
    accounts!: LocalAccounts;

    private readonly sockets = new Map<number, { socket: PageSocket; match: Game }>();
    private lastWant: OfflineMatch = { mapName: "prismfall", teamMode: TeamMode.Solo, watch: false };
    private timers: Array<ReturnType<typeof setInterval>> = [];

    constructor(private readonly post: Post) {}

    handle(msg: ToMatch) {
        switch (msg.op) {
            case "start":
                Config.gameTps = msg.tps;
                Config.botLobbies.botCount = msg.bots.botCount;
                Config.botLobbies.enabled = msg.bots.botCount > 0;
                Config.botLobbies.difficulty = msg.bots.difficulty;
                this.accounts = new LocalAccounts(
                    msg.accounts,
                    msg.who,
                    (accounts, who, news) => this.post({ op: "accounts", accounts, who, news }),
                );
                this.lastWant = msg.first;
                this.run();
                this.prepare();
                break;
            case "ask":
                void this.ask(msg.ask, msg.path, msg.body);
                break;
            case "accounts":
                this.accounts.take(msg.accounts, msg.merge);
                break;
            case "find":
                this.find(msg.ask, msg.want);
                break;
            case "prepare":
                // (making a match takes a moment: not while one is being played)
                this.lastWant = msg.want;
                if (this.matches.size === 0) this.prepare();
                break;
            case "open": {
                const match = this.matches.get(msg.match);
                if (!match || match.stopped) {
                    this.post({ op: "closed", socket: msg.socket, reason: "host_closed" });
                    break;
                }
                this.sockets.set(msg.socket, { socket: new PageSocket(msg.socket, this.post), match });
                this.post({ op: "opened", socket: msg.socket });
                break;
            }
            case "message": {
                const at = this.sockets.get(msg.socket);
                if (!at) break;
                if (!at.socket.getUserData()) this.dress(at.match, msg.data);
                at.match.clientBarn.handleMsg(msg.data, at.socket);
                break;
            }
            case "close": {
                const at = this.sockets.get(msg.socket);
                if (!at) break;
                this.sockets.delete(msg.socket);
                at.socket.gone();
                at.match.clientBarn.handleSocketClose(at.socket);
                // nobody else can be in it
                this.end(at.match);
                break;
            }
            case "pause":
                this.paused = msg.paused;
                this.run();
                break;
        }
    }

    private async ask(ask: number, path: string, body: unknown) {
        try {
            const answer = path.startsWith("owner/")
                ? this.askOwner(path, body as { key?: string; botCount?: number; difficulty?: string; coins?: number })
                : await this.accounts.answer(path, body);
            this.post({ op: "answer", ask, ...answer });
        } catch (err) {
            console.error(path, err);
            this.post({ op: "answer", ask, status: 500, body: {} });
        }
    }

    /** the admin menu on the start screen, as on a server (server/src/api/routes/OwnerRouter.ts) */
    private askOwner(path: string, body: { key?: string; botCount?: number; difficulty?: string; coins?: number }) {
        if (!isOwnerKey(body.key ?? "")) return { status: 403, body: { success: false, error: "wrong_key" } };
        if (path === "owner/bots") {
            if (typeof body.botCount === "number") saveBotCount(body.botCount);
            const difficulty = BOT_DIFFICULTIES.find((one) => one === body.difficulty);
            if (difficulty) saveBotDifficulty(difficulty);
            const now = readBotSettings();
            const answer: OwnerBotsResponse = {
                success: true,
                botCount: now.enabled ? now.botCount : 0,
                difficulty: now.difficulty,
            };
            return { status: 200, body: answer };
        }
        if (path === "owner/coins") {
            const { current } = this.accounts;
            if (!current) return { status: 401, body: { error: "Authentication failed" } };
            current.gift(Math.max(1, Math.min(10_000, Math.floor(body.coins ?? 0))));
            return { status: 200, body: { success: true, wallet: current.wallet } satisfies WalletResponse };
        }
        return { status: 404, body: {} };
    }

    private find(ask: number, want: OfflineMatch) {
        this.lastWant = want;
        // one match at a time: the page has only one screen
        for (const match of [...this.matches.values()]) this.end(match);

        const match = this.spare && same(this.spare.want, want) ? this.spare.match : this.make(want);
        this.spare = undefined;
        this.matches.set(match.id, match);

        const token = `offline-${match.id}`;
        if (want.watch) {
            match.addWatchTokens([token]);
        } else {
            const { current } = this.accounts;
            const quests = current?.questTypes() ?? [];
            const userId = current?.state.id ?? null;
            match.addJoinTokens([{ joinToken: token, userId, ip: "127.0.0.1", quests }], true);
        }
        this.post({ op: "found", ask, match: match.id, token });
    }

    private make(want: OfflineMatch): Game {
        return new LocalGame(want, () => this.accounts);
    }

    /** has a match ready for the next press on Play (drawing up a map takes a moment) */
    prepare() {
        if (this.spare && same(this.spare.want, this.lastWant)) return;
        this.spare = { want: this.lastWant, match: this.make(this.lastWant) };
    }

    private end(match: Game) {
        if (!this.matches.delete(match.id)) return;
        for (const [id, at] of this.sockets) {
            if (at.match === match) this.sockets.delete(id);
        }
        // (what its clients get from this is that it has closed)
        match.stop();
        if (this.matches.size === 0) setTimeout(() => this.matches.size === 0 && this.prepare(), 1500);
    }

    /** (re)starts the clocks, or stops them */
    private run() {
        for (const timer of this.timers) clearInterval(timer);
        this.timers = this.paused ? [] : [
            setInterval(() => this.update(), 1000 / Config.gameTps),
            setInterval(() => this.netSync(), 1000 / Config.netSyncTps),
            setInterval(() => this.accounts.current?.tick(), MARKET_MS),
        ];
    }

    /**
     * What they wear in a match is what the page says, as far as the account lets them.
     * (On a server it comes with the token, from the account's own server.)
     */
    private dress(match: Game, data: ArrayBuffer) {
        try {
            const stream = new net.MsgStream(data);
            if (stream.deserializeMsgType() !== net.MsgType.Join) return;
            const join = new net.JoinMsg();
            join.deserialize(stream.getStream());
            const token = match.joinTokens.get(join.joinToken);
            // (the crosshair and the icon next to the name are the page's own business)
            if (token?.type !== "join") return;
            token.data.loadout = this.accounts.wear(join.loadout as Loadout);
        } catch {
            // (the match turns away what it cannot read)
        }
    }

    update(dt?: number) {
        for (const match of [...this.matches.values()]) {
            try {
                match.update(dt);
            } catch (err) {
                // (one bad moment must not end the match)
                console.error(err);
            }
            if (match.stopped) this.end(match);
        }
    }

    netSync() {
        for (const match of this.matches.values()) {
            try {
                match.netSync();
            } catch (err) {
                console.error(err);
            }
        }
    }

    stop() {
        this.paused = true;
        this.run();
    }
}
