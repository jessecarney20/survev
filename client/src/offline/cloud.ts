import type { SavedAccount } from "../../../shared/types/offline.ts";

//
// Where the page that shows the game can keep something for whoever is looking at it (an
// artifact on claude.ai can), what they have earned is there on every device of theirs.
//
// This only fetches and stores. Which of two accounts is the newer one is decided in
// keeper.ts, and what becomes of two that both know something new, in the match worker.
//

interface Snapshot {
    exists: boolean;
    data(): unknown;
    metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

interface Doc {
    set(data: unknown): Promise<unknown>;
    onSnapshot(next: (snap: Snapshot) => void, error: (err: { code?: string }) => void): () => void;
}

interface Host {
    use(name: "db"): Promise<{ doc(path: string): Doc } | null>;
    use(name: "user"): Promise<{ id(): Promise<string | null> } | null>;
}

/** so long after a change it is sent: often another one comes right after it */
const WAIT = 1500;
const AGAIN = 8000;
/** then it has no room for this, or not for this person: no use in asking again */
const FOR_GOOD = new Set([
    "invalid_argument",
    "quota_exceeded",
    "revoked",
    "not_granted",
    "capability_disabled",
    "permission_denied",
]);

export class Cloud {
    /** it has answered, so it can also be written to */
    ready = false;
    private doc: Doc | undefined;
    private next: SavedAccount | undefined;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private busy = false;

    constructor(
        /** what is there now, and again whenever it changes. Nothing: nobody has played yet */
        private readonly found: (account: SavedAccount | undefined) => void,
        /** it is safe there */
        private readonly stored: (account: SavedAccount) => void,
        private readonly gone: () => void,
    ) {}

    async open(host = (window as { claude?: Host }).claude) {
        if (typeof host?.use !== "function") return;
        try {
            const [db, user] = await Promise.all([host.use("db"), host.use("user")]);
            const id = await user?.id();
            if (!db || !id) return;
            this.doc = db.doc(`data/users/${id}/progress`);
            this.doc.onSnapshot((snap) => {
                // (its own memory of the last time does not count: it can be old, or empty)
                if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
                this.ready = true;
                this.found(snap.exists ? JSON.parse(JSON.stringify(snap.data())) as SavedAccount : undefined);
            }, (err) => this.failed(err));
        } catch (err) {
            this.failed(err as { code?: string });
        }
    }

    save(account: SavedAccount) {
        if (!this.ready) return;
        this.next = account;
        this.plan(WAIT);
    }

    /** the page may be about to close */
    flush() {
        if (!this.next || this.busy) return;
        clearTimeout(this.timer);
        void this.send();
    }

    private plan(wait: number) {
        clearTimeout(this.timer);
        this.timer = setTimeout(() => void this.send(), wait);
    }

    /** one at a time */
    private async send() {
        const account = this.next;
        if (!this.doc || !account || this.busy) return;
        this.next = undefined;
        this.busy = true;
        let wait = WAIT;
        try {
            await this.doc.set(account);
            this.stored(account);
        } catch (err) {
            this.next ??= account;
            wait = AGAIN;
            this.failed(err as { code?: string });
        }
        this.busy = false;
        if (this.next && this.ready) this.plan(wait);
    }

    private failed(err: { code?: string } | undefined) {
        console.warn("The progress could not be saved online:", err?.code ?? err);
        if (!FOR_GOOD.has(err?.code ?? "")) return;
        this.ready = false;
        this.next = undefined;
        this.gone();
    }
}
