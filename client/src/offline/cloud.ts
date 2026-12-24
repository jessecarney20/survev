import type { SavedAccount, SavedAccounts } from "../../../shared/types/offline.ts";

//
// Where the page that shows the game can keep something for whoever is looking at it (an
// artifact on claude.ai can), their accounts are there on every device of theirs. Nobody else
// can read that place.
//
// This only fetches and stores. What is newer, here or there, is decided in keeper.ts, and
// what becomes of it when both know something new, in the match worker.
//

interface Snapshot {
    exists: boolean;
    data(): unknown;
    metadata: { fromCache: boolean; hasPendingWrites: boolean };
}

interface Doc {
    get(): Promise<Snapshot>;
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

const read = <T>(snap: Snapshot | undefined) => snap?.exists ? JSON.parse(JSON.stringify(snap.data())) as T : undefined;

/** Earlier there was a single account here, without a name: it goes to whoever signs in first. */
export function fromBefore(old: SavedAccount & { stamp?: string } | undefined): SavedAccounts | undefined {
    if (!old?.at) return undefined;
    return { v: 2, stamp: old.stamp ?? "", at: old.at, accounts: [], last: "", rewards: [], before: old };
}

export class Cloud {
    /** it has answered, so it can also be written to */
    ready = false;
    private doc: Doc | undefined;
    private next: SavedAccounts | undefined;
    private timer: ReturnType<typeof setTimeout> | undefined;
    private busy = false;

    constructor(
        /** what is there now, and again whenever it changes. Nothing: nobody has played yet */
        private readonly found: (accounts: SavedAccounts | undefined) => void,
        /** it is safe there */
        private readonly stored: (accounts: SavedAccounts) => void,
        private readonly gone: () => void,
    ) {}

    /** it is done as soon as it is known what is there, or that nobody is going to say */
    async open(host = (window as { claude?: Host }).claude) {
        if (typeof host?.use !== "function") return;
        try {
            const [db, user] = await Promise.all([host.use("db"), host.use("user")]);
            const id = await user?.id();
            if (!db || !id) return;
            const place = (name: string) => db.doc(`data/users/${id}/${name}`);
            const doc = this.doc = place("accounts");
            await new Promise<void>((known) => {
                doc.onSnapshot(async (snap) => {
                    // (its own memory of the last time does not count: it can be old, or empty)
                    if (snap.metadata.fromCache || snap.metadata.hasPendingWrites) return;
                    let there = read<SavedAccounts>(snap);
                    if (!there && !this.ready) {
                        there = fromBefore(read(await place("progress").get().catch(() => undefined)));
                        // (something newer has come meanwhile)
                        if (this.ready) return;
                    }
                    this.ready = true;
                    this.found(there);
                    known();
                }, (err) => {
                    this.failed(err);
                    known();
                });
            });
        } catch (err) {
            this.failed(err as { code?: string });
        }
    }

    save(accounts: SavedAccounts) {
        if (!this.ready) return;
        this.next = accounts;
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
        const accounts = this.next;
        if (!this.doc || !accounts || this.busy) return;
        this.next = undefined;
        this.busy = true;
        let wait = WAIT;
        try {
            await this.doc.set(accounts);
            this.stored(accounts);
        } catch (err) {
            this.next ??= accounts;
            wait = AGAIN;
            this.failed(err as { code?: string });
        }
        this.busy = false;
        if (this.next && this.ready) this.plan(wait);
    }

    private failed(err: { code?: string } | undefined) {
        console.warn("The accounts could not be saved online:", err?.code ?? err);
        if (!FOR_GOOD.has(err?.code ?? "")) return;
        this.ready = false;
        this.next = undefined;
        this.gone();
    }
}
