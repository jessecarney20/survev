import {
    AccountRules,
    type ChangePasswordResponse,
    loginName,
    passwordProblem,
    type RecoverResponse,
    recoveryCode,
    type SignInResponse,
    type SignUpResponse,
    type SyncedSettings,
} from "../../../shared/types/account.ts";
import type { ClaimResponse } from "../../../shared/types/economy.ts";
import type { AccountNews, SavedAccount, SavedAccounts, SavedReward } from "../../../shared/types/offline.ts";
import type { UsernameResponse } from "../../../shared/types/user.ts";
import { ItemStatus, type Loadout, loadout as loadouts } from "../../../shared/utils/loadout.ts";
import { Config } from "../config.ts";
import type { MatchReward } from "../game/auraTracker.ts";
import { validateUserName } from "../utils/badWords.ts";
import { count, list, LocalAccount, merged, newAccount, repaired, text } from "./account.ts";
import { checkPassword, hashCode, hashPassword, randomBytes } from "./passwords.ts";

//
// Signing up and signing in without a server, in the same words and by the same rules as on one
// (server/src/api/routes/user/). The accounts belong to whoever is looking at the page: they are
// put away in this browser, and online where the page can keep something for that person.
// What happens inside of one is in account.ts.
//

/** together they still have to fit into one document online */
export const MOST_ACCOUNTS = 10;
/** whoever gets an account within so many days takes along what they earned as a guest */
const GUEST_DAYS = 3;
const GUEST_REWARDS = 20;
const DAY = 24 * 60 * 60 * 1000;

const stamp = () => Math.random().toString(36).slice(2, 12) + Date.now().toString(36);
const newId = () => [...randomBytes(12)].map((b) => (b % 36).toString(36)).join("");

//
// The owner's accounts are in the settings, like on a server: nobody else gets their names, and
// they are made when somebody signs in to one for the first time
//

const owners = () => Config.localAccounts ?? [];
const ownerId = (username: string) => `local:${loginName(username)}`;
const ownerOf = (id: string) => owners().find((one) => ownerId(one.username) === id);

const ALL = "unlock_all";

function unlockAll(state: SavedAccount) {
    if (!ownerOf(state.id)?.unlockAll) return;
    const have = new Set(state.items.map((item) => item.type));
    for (const type of loadouts.allCosmetics()) {
        if (!have.has(type)) state.items.push({ type, source: ALL, timeAcquired: 0, status: ItemStatus.Ackd });
    }
}

/** (what the owner has from the start is not put away: the game knows what there is) */
const packed = (saved: SavedAccounts): SavedAccounts => ({
    ...saved,
    accounts: saved.accounts.map((one) => ({ ...one, items: one.items.filter((item) => item.source !== ALL) })),
});

const waits = (reward: SavedReward, now: number) => reward.at > now - GUEST_DAYS * DAY;

/** What was put away may be damaged: whatever is good of it stays. */
export function repairedAccounts(saved: unknown, now: number): SavedAccounts {
    const s = (saved && typeof saved === "object" ? saved : {}) as Partial<SavedAccounts>;
    const accounts = new Map<string, SavedAccount>();
    for (const one of list<SavedAccount>(s.accounts, ({ id, name }) => !!text(id) && !!text(name))) {
        if (accounts.has(one.id)) continue;
        const state = repaired(one, now);
        unlockAll(state);
        accounts.set(one.id, state);
    }
    return {
        v: 2,
        stamp: text(s.stamp) || stamp(),
        at: count(s.at, Infinity),
        accounts: [...accounts.values()],
        last: text(s.last),
        rewards: list<SavedReward>(s.rewards, (one) => !!text(one.code) && waits(one, now))
            .map(({ code, coins, aura, xp, at }) => ({
                code,
                coins: count(coins, 1e4),
                aura: count(aura, 1e4),
                xp: count(xp, 1e4),
                at,
            })),
        before: s.before && typeof s.before === "object" ? repaired(s.before, now) : null,
    };
}

/** Things have happened on two devices that did not know of each other: nobody loses anything by it. */
export function mergedAccounts(a: SavedAccounts, b: SavedAccounts): SavedAccounts {
    const [late, early] = a.at >= b.at ? [a, b] : [b, a];
    const accounts = [...late.accounts];
    for (const one of early.accounts) {
        // (the same name twice: they made it on both devices, and it is one account now)
        const at = accounts.findIndex((x) => x.id === one.id || loginName(x.name) === loginName(one.name));
        if (at < 0) accounts.push(one);
        else accounts[at] = merged(accounts[at], one);
    }
    const codes = new Set(late.rewards.map((one) => one.code));
    return {
        ...late,
        accounts,
        rewards: [...late.rewards, ...early.rewards.filter((one) => !codes.has(one.code))],
        before: a.before && b.before ? merged(a.before, b.before) : a.before ?? b.before,
    };
}

interface Answer {
    status: number;
    body: unknown;
}
type Questions = Record<string, (body: any) => object | Promise<object>>;

export class LocalAccounts {
    /** who is signed in */
    current: LocalAccount | undefined;
    private saved: SavedAccounts;
    /** nobody has signed in or out in this browser yet: then it is whoever did so last on another device */
    private untouched: boolean;

    constructor(
        saved: unknown,
        who: string | undefined,
        /** put them away */
        private readonly changed: (saved: SavedAccounts, who: string, news?: AccountNews) => void,
    ) {
        this.saved = repairedAccounts(saved, Date.now());
        this.untouched = who === undefined;
        this.sit(who ?? this.saved.last);
    }

    /** This one plays now. How far somebody came here before there were names is theirs */
    private sit(id: string) {
        const { saved } = this;
        const state = this.find(id);
        if (state && saved.before) {
            const { name, password, recovery } = state;
            Object.assign(state, merged(state, saved.before), { id, name, password, recovery });
            saved.before = null;
        }
        const ownerKey = ownerOf(id) && Config.secrets.SURVEV_OWNER_KEY;
        this.current = state && new LocalAccount(state, (news) => this.save(news), ownerKey);
    }

    private find(id: string) {
        return this.saved.accounts.find((one) => one.id === id);
    }

    private save(news?: AccountNews) {
        Object.assign(this.saved, { stamp: stamp(), at: Date.now() });
        this.put(news);
    }

    private put(news?: AccountNews) {
        this.changed(packed(this.saved), this.current?.state.id ?? "", news);
    }

    /** another device has put this away. `merge`: things have happened here as well */
    take(other: unknown, merge: boolean) {
        const theirs = repairedAccounts(other, Date.now());
        const me = this.current?.state;
        this.saved = merge ? mergedAccounts(this.saved, theirs) : theirs;
        const still = me && (this.find(me.id) ?? this.named(me.name));
        this.sit(still?.id ?? (this.untouched ? this.saved.last : ""));
        if (merge) this.save("device");
        else this.put("device");
    }

    //
    // In and out
    //

    private named(name: string) {
        const login = loginName(name);
        return this.saved.accounts.find((one) => loginName(one.name) === login);
    }

    private taken(name: string, by = "") {
        const id = ownerId(name);
        const other = this.named(name);
        return (!!ownerOf(id) && id !== by) || (!!other && other.id !== by);
    }

    /** somebody comes in, or ("") everybody is out */
    private enter(id: string) {
        this.saved.last = id;
        this.untouched = false;
        this.sit(id);
        this.save();
    }

    private async signUp(
        { username, password, settings, loadout }: {
            username: string;
            password: string;
            settings?: SyncedSettings;
            loadout?: Loadout;
        },
    ): Promise<SignUpResponse> {
        const name = username.trim().replace(/\s+/g, " ");
        if (name.length < AccountRules.minName) return { error: "name_short" };
        const { validName, originalWasInvalid } = validateUserName(name);
        if (originalWasInvalid || validName !== name) return { error: "name_invalid" };
        if (this.taken(name)) return { error: "name_taken" };
        const problem = passwordProblem(password, name);
        if (problem) return { error: problem };
        if (this.saved.accounts.length >= MOST_ACCOUNTS) return { error: "too_many" };

        const code = recoveryCode(randomBytes(16));
        const hash = await hashPassword(password);
        // (that took a moment: they may have pressed the button twice)
        if (this.taken(name)) return { error: "name_taken" };
        const state = newAccount(Date.now(), { id: newId(), name, password: hash, recovery: hashCode(code) });
        state.settings = settings ?? null;
        if (loadout) state.loadout = loadouts.validateWithAvailableItems(loadout, []);
        this.saved.accounts.push(state);
        this.enter(state.id);
        return { success: true, recoveryCode: code };
    }

    private async signIn({ username, password }: { username: string; password: string }): Promise<SignInResponse> {
        const id = ownerId(username);
        const owner = ownerOf(id);
        const right = owner
            ? password === owner.password
            : await checkPassword(password, this.named(username)?.password);
        if (!right) return { error: "invalid_login" };
        const state = owner ? this.find(id) ?? this.ownerComes(owner) : this.named(username);
        if (!state) return { error: "invalid_login" };
        this.enter(state.id);
        return { success: true };
    }

    /** the first time somebody signs in to an account of the settings */
    private ownerComes({ username }: { username: string }) {
        const state = newAccount(Date.now(), { id: ownerId(username), name: username, password: "", recovery: "" });
        unlockAll(state);
        this.saved.accounts.push(state);
        return state;
    }

    private async recover(
        { username, code, password }: { username: string; code: string; password: string },
    ): Promise<RecoverResponse> {
        const right = () => {
            const state = this.named(username);
            return state?.recovery && state.recovery === hashCode(code) ? state : undefined;
        };
        if (!right()) return { error: "invalid_login" };
        const problem = passwordProblem(password, username);
        if (problem) return { error: problem };
        const hash = await hashPassword(password);
        const state = right();
        if (!state) return { error: "invalid_login" };
        // a code works once: the next one comes with the answer
        const next = recoveryCode(randomBytes(16));
        this.change(state, { password: hash, recovery: hashCode(next) });
        this.enter(state.id);
        return { success: true, recoveryCode: next };
    }

    /** what anybody can ask */
    private readonly outside: Questions = {
        "auth/password": (body) => this.signIn(body),
        "auth/password/signup": (body) => this.signUp(body),
        "auth/password/recover": (body) => this.recover(body),
    };

    //
    // About the account itself: only for whoever is signed in
    //

    private get me() {
        return this.current!.state;
    }

    /** (the newer one counts when two devices know different things about it) */
    private change(state: SavedAccount, what: Partial<SavedAccount>) {
        Object.assign(state, what, { at: Date.now() });
        this.save();
    }

    private async changePassword(
        { current, password }: { current: string; password: string },
    ): Promise<ChangePasswordResponse> {
        if (!this.me.password) return { error: "no_password" };
        const problem = passwordProblem(password, this.me.name);
        if (problem) return { error: problem };
        if (!await checkPassword(current, this.me.password)) return { error: "wrong_password" };
        const hash = await hashPassword(password);
        this.change(this.me, { password: hash });
        return { success: true };
    }

    private async newCode({ current }: { current: string }): Promise<RecoverResponse> {
        if (!await checkPassword(current, this.me.password)) return { error: "invalid_login" };
        const code = recoveryCode(randomBytes(16));
        this.change(this.me, { recovery: hashCode(code) });
        return { success: true, recoveryCode: code };
    }

    private rename({ username }: { username: string }): UsernameResponse {
        const { validName, originalWasInvalid } = validateUserName(username);
        if (originalWasInvalid) return { result: "invalid" };
        if (this.taken(validName, this.me.id)) return { result: "taken" };
        this.change(this.me, { name: validName });
        return { result: "success" };
    }

    /** what they earned before they had an account comes along */
    private claim({ codes }: { codes: string[] }): ClaimResponse {
        const { saved, current } = this;
        const theirs = saved.rewards.filter((one) => codes.includes(one.code) && waits(one, Date.now()));
        saved.rewards = saved.rewards.filter((one) => !theirs.includes(one));
        const sum = { coins: 0, aura: 0 };
        for (const one of theirs) {
            sum.coins += current!.earn(one);
            sum.aura += one.aura;
        }
        this.save();
        return { success: true, ...sum, wallet: current!.wallet };
    }

    private readonly inside: Questions = {
        change_password: (body) => this.changePassword(body),
        new_recovery_code: (body) => this.newCode(body),
        username: (body) => this.rename(body),
        claim_rewards: (body) => this.claim(body),
        logout: () => {
            this.enter("");
            return {};
        },
        delete: () => {
            const { id } = this.me;
            this.saved.accounts = this.saved.accounts.filter((one) => one.id !== id);
            this.enter("");
            return {};
        },
    };

    /** `path` is what comes after /api/ */
    async answer(path: string, body: unknown): Promise<Answer> {
        const ok = (answer: unknown) => ({ status: 200, body: answer });
        if (Object.hasOwn(this.outside, path)) return ok(await this.outside[path](body));
        const nothing = { status: 404, body: {} };
        if (!path.startsWith("user/")) return nothing;
        if (!this.current) return { status: 401, body: { error: "Authentication failed" } };
        const about = path.slice("user/".length);
        if (Object.hasOwn(this.inside, about)) return ok(await this.inside[about](body));
        const answer = this.current.answer(about, body);
        return answer === undefined ? nothing : ok(answer);
    }

    //
    // For the matches
    //

    /** nobody is signed in: it waits until somebody has an account */
    guestEarned({ code, coins, aura, xp }: MatchReward) {
        const now = Date.now();
        const { saved } = this;
        saved.rewards = [...saved.rewards.filter((one) => waits(one, now)), { code, coins, aura, xp, at: now }]
            .slice(-GUEST_REWARDS);
        this.save();
    }

    /** what they may wear in a match. (Everybody has a few things) */
    wear(loadout: Loadout): Loadout {
        const { current } = this;
        if (!current) return loadouts.validateWithAvailableItems(loadout, []);
        return current.wear({ ...current.state.loadout, ...loadout });
    }
}
