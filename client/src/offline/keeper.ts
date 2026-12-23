import type { SavedAccount } from "../../../shared/types/offline.ts";
import { Cloud } from "./cloud.ts";

//
// Keeps the player's account between two visits: in this browser, and online where that is
// possible (cloud.ts). The account itself lives in the worker with the matches.
//

const KEY = "survev_offline_account";

interface Kept {
    account: SavedAccount;
    /** the stamp of what was online when the two were last the same */
    synced: string;
}

/** what to do about the account that is online, seen from this device */
export function compare(
    here: SavedAccount | undefined,
    synced: string,
    there: SavedAccount | undefined,
): "same" | "send" | "take" | "merge" {
    if (!there) return here && here.at > 0 ? "send" : "same";
    if (!here || here.at === 0) return "take";
    if (here.stamp === there.stamp) return "same";
    // (nothing new came from anywhere else)
    if (there.stamp === synced) return "send";
    return here.stamp === synced ? "take" : "merge";
}

export class Keeper {
    account: SavedAccount | undefined;
    private synced = "";
    /** (what this page has sent may come back while there is something newer already) */
    private readonly sent = new Set<string>();
    private inBrowser = true;
    private readonly cloud: Cloud;
    /** where it is safe; the page says so */
    onChange = () => {};

    constructor(
        /** the account online is another one: over to the worker */
        private readonly arrived: (account: SavedAccount, merge: boolean) => void,
    ) {
        try {
            const kept = JSON.parse(localStorage.getItem(KEY) ?? "null") as Kept | null;
            this.account = kept?.account;
            this.synced = kept?.synced ?? "";
        } catch {
            // (blocked, or damaged)
        }
        this.cloud = new Cloud(
            (there) => this.found(there),
            (account) => {
                this.synced = account.stamp;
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
        void this.cloud.open();
        window.addEventListener("pagehide", () => this.cloud.flush());
        document.addEventListener("visibilitychange", () => document.hidden && this.cloud.flush());
    }

    /** the worker says that it has changed */
    keep(account: SavedAccount) {
        this.account = account;
        this.store();
        this.send();
    }

    private send() {
        const { account } = this;
        if (!account || account.stamp === this.synced) return;
        this.sent.add(account.stamp);
        this.cloud.save(account);
    }

    private store() {
        const was = this.inBrowser;
        try {
            const kept = { account: this.account, synced: this.synced };
            localStorage.setItem(KEY, JSON.stringify(kept));
            this.inBrowser = true;
        } catch {
            this.inBrowser = false;
        }
        if (was !== this.inBrowser) this.onChange();
    }

    private found(there: SavedAccount | undefined) {
        this.onChange();
        // (something this page has written itself)
        if (there && this.sent.has(there.stamp)) return;
        const todo = compare(this.account, this.synced, there);
        if (there && todo !== "send") this.synced = there.stamp;
        if (todo === "send") this.send();
        else if (there && todo !== "same") this.arrived(there, todo === "merge");
    }
}
