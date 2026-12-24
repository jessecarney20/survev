import type { OfflineStats } from "../../shared/types/offline.ts";
import type { PassOffer, PassState, QuestState } from "../../shared/types/user.ts";
import { auraRank } from "../../shared/utils/aura.ts";
import type { Item, ItemStatus } from "../../shared/utils/loadout.ts";
import { type Loadout, loadout as loadouts } from "../../shared/utils/loadout.ts";
import { type ClaimedPrize, passUtil } from "../../shared/utils/passUtil.ts";
import { util } from "../../shared/utils/util.ts";
import { api } from "./api.ts";
import type { ConfigManager } from "./config.ts";
import { errorLogManager } from "./errorLogs.ts";
import { helpers } from "./helpers.ts";
import { offline, onAccountNews, signedInHere } from "./offline.ts";
import { proxy } from "./proxy.ts";
import type { PassNow } from "./ui/passView.ts";
import { type GuestReward, wallet } from "./wallet.ts";

import { hc } from "hono/client";
import type { UserRouterApp } from "../../server/src/api/routes/user/UserRouter.ts";

type UserRouter = ReturnType<typeof hc<UserRouterApp>>;

type AccountEventMap = {
    request: (account: Account) => void;
    requestsComplete: () => void;
    login: (account: Account) => void;
    loadout: (loadout: Loadout) => void;
    items: (items: Item[]) => void;
    error: (error: string, reason?: string) => void;
    /** (nothing any more: they have signed out) */
    pass: (pass: PassState | undefined, quests: QuestState[]) => void;
};

const NOBODY = {
    linked: false,
    usernameSet: false,
    username: "",
    slug: "",
    usernameChangeTime: 0,
    /** (not if they come through Google or Discord) */
    hasPassword: false,
};

/** the server keeps what guests earned for three days */
const freshRewards = (rewards: GuestReward[] | undefined) =>
    (Array.isArray(rewards) ? rewards : []).filter((r) => Date.now() - r.at < 3 * 24 * 60 * 60 * 1000);

export class Account {
    events: Record<string, Array<(...args: any[]) => void>> = {};
    requestsInFlight = 0;
    loggingIn = false;
    loggedIn = false;
    profile = { ...NOBODY };
    /** (without a server) the owner is signed in, and this opens the owner menu of their match */
    ownerKey = "";

    loadout = loadouts.defaultLoadout();
    items: Item[] = [];
    quests: QuestState[] = [];
    /** (nothing before they are signed in) */
    pass: PassState | undefined;
    offer: PassOffer | undefined;

    router: UserRouter;

    constructor(public config: ConfigManager) {
        this.router = hc<UserRouterApp>(api.resolveUrl("/api/user"), {
            init: {
                credentials: proxy.anyLoginSupported() ? "include" : "omit",
            },
        });
    }

    async fetchApi<Path extends keyof UserRouter>(
        path: Path,
        body: Parameters<UserRouter[Path]["$post"]>[0],
        cb: (
            error: null | any,
            res: Awaited<ReturnType<Awaited<ReturnType<UserRouter[Path]["$post"]>>["json"]>>,
        ) => void,
    ): Promise<void> {
        this.requestsInFlight++;
        this.emit("request", this);

        try {
            const res = await this.router[path].$post(body as any);
            const data = await res.json();
            cb(null, data as any);
        } catch (err) {
            cb(err, {} as any);
        }

        this.requestsInFlight--;
        this.emit("request", this);
        if (this.requestsInFlight == 0) {
            this.emit("requestsComplete");
        }
    }

    /** the same as a promise. Nothing comes back when the server cannot be reached */
    ask<Path extends keyof UserRouter>(path: Path, body: Parameters<UserRouter[Path]["$post"]>[0]) {
        type Answer = Awaited<ReturnType<Awaited<ReturnType<UserRouter[Path]["$post"]>>["json"]>>;
        return new Promise<Answer | undefined>((resolve) => {
            void this.fetchApi(path, body, (err, answer) => resolve(err ? undefined : answer));
        });
    }

    /** this account belongs to whoever runs the game: they have everything, and the admin menu */
    get isOwner() {
        return !!this.ownerKey || this.items.some(({ source }) => source === "unlock_all");
    }

    /** for the admin menu: with the owner key one may ask this (server/src/api/routes/OwnerRouter.ts) */
    async askOwner<T>(path: string, body: object): Promise<T | undefined> {
        try {
            const res = await fetch(api.resolveUrl(`/api/owner/${path}`), {
                method: "POST",
                credentials: proxy.anyLoginSupported() ? "include" : "omit",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify(body),
            });
            return await res.json() as T;
        } catch {
            return undefined;
        }
    }

    addEventListener<E extends keyof AccountEventMap>(
        event: E,
        callback: AccountEventMap[E],
    ) {
        this.events[event] = this.events[event] || [];
        this.events[event].push(callback);
    }

    removeEventListener<E extends keyof AccountEventMap>(
        event: E,
        callback: AccountEventMap[E],
    ) {
        const listeners = this.events[event] || [];
        for (let i = listeners.length - 1; i >= 0; i--) {
            if (listeners[i] == callback) {
                listeners.splice(i, 1);
            }
        }
    }

    emit<E extends keyof AccountEventMap>(event: E, ...args: Parameters<AccountEventMap[E]>): void {
        const listenersCopy = (this.events[event] || []).slice(0);
        for (let i = 0; i < listenersCopy.length; i++) {
            listenersCopy[i](...args);
        }
    }

    init() {
        wallet.fetch = () => {
            this.loadWallet();
            if (this.loggedIn) void this.getPass(false);
        };
        wallet.keep = (waiting) => this.config.set("rewards", waiting);
        wallet.setWaiting(freshRewards(this.config.get("rewards")));

        if (this.config.get("sessionCookie")) {
            this.setSessionCookies();
        }

        onAccountNews((news) => {
            // (another device has deleted the account)
            if (!this.signedIn) return this.loggedIn ? this.signedOut() : undefined;
            // (from another device: the settings as well)
            const settings = news === "device" && this.loggedIn;
            this.loadProfile();
            void this.getPass(false);
            if (settings) this.emit("login", this);
        });

        if (this.signedIn) this.login();
        else this.signedOut();
    }

    /** somebody was signed in the last time */
    private get signedIn() {
        return offline ? signedInHere() : !!helpers.getCookie("app-data");
    }

    /** nobody is signed in: everything shows what a guest has */
    private signedOut() {
        Object.assign(this, { loggedIn: false, loggingIn: false, profile: { ...NOBODY }, ownerKey: "" });
        Object.assign(this, { items: [], quests: [], pass: undefined, offer: undefined });
        wallet.set(undefined);
        // (what they wore the last time, unless it belongs to an account)
        const last = util.mergeDeep<Loadout>({}, loadouts.defaultLoadout(), this.config.get("loadout")!);
        this.loadout = loadouts.validateWithAvailableItems(last, []);
        this.emit("request", this);
        this.emit("items", this.items);
        this.emit("loadout", this.loadout);
        this.emit("pass", undefined, this.quests);
    }

    setSessionCookies() {
        this.clearSessionCookies();
        document.cookie = this.config.get("sessionCookie")!;
        document.cookie = `app-data=${Date.now()}`;
    }

    clearSessionCookies() {
        document.cookie = "app-sid=;expires=Thu, 01 Jan 1970 00:00:01 GMT;";
        document.cookie = "app-data=;expires=Thu, 01 Jan 1970 00:00:01 GMT;";
    }

    login() {
        if (this.signedIn) {
            this.loadProfile();
            this.getPass(true);
        }
    }

    logout(done = () => {}) {
        // (somebody has an account here: the window shows them the way in first)
        this.config.set("profile", { slug: "" });
        this.config.set("sessionCookie", null);
        this.config.set("loadout", loadouts.defaultLoadout());
        this.fetchApi("logout", {}, () => this.gone(done));
    }

    /** The server's page starts afresh. Without one that would load the whole game again */
    private gone(done: () => void) {
        const { username } = this.profile;
        this.loggedIn = false;
        // (the name they played under leaves with them, if it is the one of the account)
        if (this.config.get("playerName") === username) this.config.set("playerName", "");
        if (!offline) return window.location.reload();
        this.signedOut();
        done();
    }

    loadProfile() {
        this.loggingIn = !this.loggedIn;
        this.fetchApi("profile", {}, (err, data) => {
            const wasLogginIn = this.loggingIn;
            this.loggingIn = false;
            this.loggedIn = false;
            this.profile = { ...NOBODY };
            this.ownerKey = "";
            this.items = [];
            if (err) {
                errorLogManager.storeGeneric("account", "load_profile_error");
            } else if (data.banned) {
                this.emit("error", "account_banned", data.reason);
            } else if (data.success) {
                this.loggedIn = true;
                this.profile = data.profile;
                this.ownerKey = data.ownerKey ?? "";
                this.items = data.items;
                this.loadout = data.loadout;
                wallet.set(data.wallet);
                wallet.setSold(data.sold);
                const profile = this.config.get("profile") || { slug: "" };
                profile.slug = data.profile.slug;
                this.config.set("profile", profile);
            }
            if (!this.loggedIn) {
                this.config.set("sessionCookie", null);
                wallet.set(undefined);
            }
            if (wasLogginIn && this.loggedIn) {
                this.emit("login", this);
            }
            this.emit("items", this.items);
            this.emit("loadout", this.loadout);
            if (this.loggedIn && wallet.waiting.length > 0) this.claimRewards();
        });
    }

    /** the coins and the aura, after a match or a purchase */
    loadWallet() {
        if (!this.loggedIn) return;
        const { bestAura } = wallet.now;
        this.fetchApi("wallet", {}, (err, data) => {
            if (err || !data.success) return;
            wallet.set(data.wallet);
            // a new rank brings something new to wear
            if (auraRank(data.wallet.bestAura).rank > auraRank(bestAura).rank) this.loadProfile();
        });
    }

    /** what they earned before they had an account comes along */
    private claimRewards() {
        const codes = wallet.waiting.map((reward) => reward.code);
        this.fetchApi("claim_rewards", { json: { codes } }, (err, data) => {
            // (without an answer they wait for the next time)
            if (err || !data.success) return;
            wallet.setWaiting([]);
            wallet.keep([]);
            void this.getPass(false);
            const old = auraRank(wallet.now.bestAura).rank;
            wallet.set(data.wallet);
            if (auraRank(data.wallet.bestAura).rank > old) this.loadProfile();
        });
    }

    resetStats() {
        this.fetchApi("reset_stats", {}, (err) => {
            if (err) {
                errorLogManager.storeGeneric("account", "reset_stats_error");
                this.emit("error", "server_error");
            }
        });
    }

    deleteAccount(done = () => {}) {
        this.fetchApi("delete", {}, (err) => {
            if (err) {
                errorLogManager.storeGeneric("account", "delete_error");
                this.emit("error", "server_error");
                return;
            }
            this.config.set("profile", null);
            this.config.set("sessionCookie", null);
            this.gone(done);
        });
    }

    /** (without a server) what they have done in all their matches */
    async localStats(): Promise<OfflineStats | undefined> {
        const res = await fetch(api.resolveUrl("/api/user/stats"), { method: "POST", body: "{}" });
        return (await res.json() as { stats?: OfflineStats }).stats;
    }

    setUsername(username: string, callback: (err?: string) => void) {
        this.fetchApi("username", { json: { username } }, (err, res) => {
            if (err) {
                errorLogManager.storeGeneric("account", "set_username_error");
                callback(err);
                return;
            }
            if (res.result == "success") {
                this.loadProfile();
                callback();
            } else {
                callback(res.result);
            }
        });
    }

    setLoadout(loadout: Loadout) {
        // Preemptively set the new loadout and revert if the call fail
        const loadoutPrev = this.loadout;
        this.loadout = loadout;
        this.emit("loadout", this.loadout);
        this.config.set("loadout", loadout);

        if (!this.signedIn) return;

        this.fetchApi("loadout", { json: { loadout } }, (err, res) => {
            if (err) {
                errorLogManager.storeGeneric("account", "set_loadout_error");
                this.emit("error", "server_error");
            }
            if (err || !res.loadout) {
                this.loadout = loadoutPrev;
            } else {
                this.loadout = res.loadout;
            }
            this.emit("loadout", this.loadout);
        });
    }

    setItemStatus(status: ItemStatus, itemTypes: string[]) {
        if (itemTypes.length != 0) {
            // Preemptively mark the item status as modified on our local copy
            for (let i = 0; i < itemTypes.length; i++) {
                const item = this.items.find((x) => {
                    return x.type == itemTypes[i];
                });
                if (item) {
                    item.status = Math.max(item.status!, status);
                }
            }

            this.emit("items", this.items);
            this.fetchApi("set_item_status", {
                json: {
                    status,
                    itemTypes,
                },
            }, (err) => {
                if (err) {
                    errorLogManager.storeGeneric("account", "set_item_status_error");
                }
            });
        }
    }

    //
    // The battle pass
    //

    private setPass(pass: PassState) {
        this.pass = pass;
        wallet.setXp(pass.totalXp);
        this.emit("pass", pass, this.quests);
    }

    /** how far they are. A guest sees where they will be once they have an account */
    get season(): PassNow & { xp: number } {
        const type = this.pass?.type ?? PASS_TYPE;
        const { xp } = wallet;
        return {
            type,
            xp,
            level: passUtil.getPassLevelAndXp(type, xp).level,
            premium: !!this.pass?.premium,
            claimed: this.pass?.claimed ?? [],
        };
    }

    async getPass(tryRefreshQuests: boolean) {
        const answer = await this.ask("get_pass", { json: { tryRefreshQuests } });
        if (!answer?.success) {
            errorLogManager.storeGeneric("account", "get_pass_error");
            return;
        }
        this.quests = answer.quests.sort((a, b) => a.idx - b.idx);
        this.offer = answer.offer;
        this.setPass(answer.pass);
    }

    /** takes these rewards. What came of it, or nothing when it did not work */
    async claimPass(keys: string[]): Promise<ClaimedPrize[] | undefined> {
        const answer = await this.ask("pass_claim", { json: { keys } });
        if (!answer?.success) return undefined;
        wallet.set(answer.wallet);
        this.setPass(answer.pass);
        if (answer.got.some((one) => one.item)) this.loadProfile();
        return answer.got;
    }

    /** the second row of rewards: the page where they pay for it, or none when it is theirs now */
    async buyPass(): Promise<{ url?: string } | undefined> {
        const answer = await this.ask("pass_checkout", {});
        if (!answer || !("success" in answer) || !answer.success) return undefined;
        if ("url" in answer) return { url: answer.url };
        this.setPass(answer.pass);
        return {};
    }

    /** another quest in place of this one */
    async refreshQuest(idx: number) {
        const answer = await this.ask("refresh_quest", { json: { idx } });
        if (answer?.success) await this.getPass(false);
        else if (this.pass) this.emit("pass", this.pass, this.quests);
    }
}
