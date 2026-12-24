import type { SavedAccounts } from "../../../shared/types/offline.ts";
import { Cloud, fromBefore } from "./cloud.ts";

//
// Keeps the players' accounts between two visits: in this browser, and online where that is
// possible (cloud.ts). The accounts themselves live in the worker with the matches.
//

const KEY = "survev_accounts";
/** (from the time when there was a single one without a name) */
const OLD_KEY = "survev_offline_account";
/** so long somebody who wants to sign in waits at most until it is known what is online */
const PATIENCE = 8000;

interface Kept {
    accounts?: SavedAccounts;
    /** the stamp of what was online when the two were last the same */
    synced: string;
    /** who is signed in here, "" for nobody */
    who?: string;
}

/** what to do about what is online, seen from this device */
export function compare(
    here: SavedAccounts | undefined,
    synced: string,
    there: SavedAccounts | undefined,
): "same" | "send" | "take" | "merge" {
    if (!there) return here && here.at > 0 ? "send" : "same";
    if (!here || here.at === 0) return "take";
    if (here.stamp === there.stamp) return "same";
    // (nothing new came from anywhere else)
    if (there.stamp === synced) return "send";
    return here.stamp === synced ? "take" : "merge";
}

function remembered(): Kept {
    try {
        const read = (key: string) => JSON.parse(localStorage.getItem(key) ?? "null");
        return read(KEY) as Kept | null ?? { accounts: fromBefore(read(OLD_KEY)?.account), synced: "" };
    } catch {
        // (blocked, or damaged)
        return { synced: "" };
    }
}

export class Keeper {
    accounts: SavedAccounts | undefined;
    who: string | undefined;
    /** all there is to know about what is online is known (or it takes too long) */
    known: Promise<unknown> = Promise.resolve();
    private synced: string;
    /** (what this page has sent may come back while there is something newer already) */
    private readonly sent = new Set<string>();
    private inBrowser = true;
    private readonly cloud: Cloud;
    /** where it is safe; the page says so */
    onChange = () => {};

    constructor(
        /** what is online is something else: over to the worker */
        private readonly arrived: (accounts: SavedAccounts, merge: boolean) => void,
    ) {
        ({ accounts: this.accounts, synced: this.synced, who: this.who } = remembered());
        this.cloud = new Cloud(
            (there) => this.found(there),
            (accounts) => {
                this.synced = accounts.stamp;
                this.store();
                this.onChange();
            },
            () => this.onChange(),
        );
    }

    get where(): "online" | "browser" | "nowhere" {
        return this.cloud.ready ? "online" : this.inBrowser ? "browser" : "nowhere";
    }

    start() {
        this.known = Promise.race([this.cloud.open(), new Promise((done) => setTimeout(done, PATIENCE))]);
        window.addEventListener("pagehide", () => this.cloud.flush());
        document.addEventListener("visibilitychange", () => document.hidden && this.cloud.flush());
    }

    /** the worker says that something has changed */
    keep(accounts: SavedAccounts, who: string) {
        this.accounts = accounts;
        this.who = who;
        this.store();
        this.send();
    }

    private send() {
        const { accounts } = this;
        if (!accounts || accounts.stamp === this.synced) return;
        this.sent.add(accounts.stamp);
        this.cloud.save(accounts);
    }

    private store() {
        const was = this.inBrowser;
        try {
            const kept: Kept = { accounts: this.accounts, synced: this.synced, who: this.who };
            localStorage.setItem(KEY, JSON.stringify(kept));
            this.inBrowser = true;
        } catch {
            this.inBrowser = false;
        }
        if (was !== this.inBrowser) this.onChange();
    }

    private found(there: SavedAccounts | undefined) {
        this.onChange();
        // (something this page has written itself)
        if (there && this.sent.has(there.stamp)) return;
        const todo = compare(this.accounts, this.synced, there);
        if (there && todo !== "send") this.synced = there.stamp;
        if (todo === "send") this.send();
        else if (there && todo !== "same") this.arrived(there, todo === "merge");
    }
}
