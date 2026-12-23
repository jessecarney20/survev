import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
import path from "node:path";
import { promisify } from "node:util";
import zlib from "node:zlib";
import { FolderLock } from "../../utils/folderLock.ts";

//
// Looks after the folder that the embedded database lives in, because PGlite does not:
//
// - Two servers that have the same folder open write over each other, and after that it never
//   opens again. So there is a lock, and whoever comes second is turned away.
// - Twice a day a copy is put aside. If the folder cannot be opened one day (the power went
//   out, the disk was full), the newest copy takes its place. The broken folder is kept.
//

/** another server has this folder open */
export class DatabaseInUse extends Error {
    constructor(dir: string) {
        super(
            `Another server has the players' accounts open already (${dir}). `
                + "The game is probably running in another window: close that one first.",
        );
    }
}

export interface Log {
    info: (...text: unknown[]) => void;
    error: (...text: unknown[]) => void;
}

/** ms after which a new copy is made */
const COPY_EVERY = 12 * 60 * 60 * 1000;
const COPIES_KEPT = 10;
const COPY = /^accounts-[\d-]+T[\d-]+\.tar\.gz$/;
/** a disk with less room than this is why it does not open */
const ROOM_NEEDED = 30 * 1024 * 1024;

const gzip = promisify(zlib.gzip);
const gunzip = promisify(zlib.gunzip);

const stamp = () => new Date().toISOString().slice(0, 19).replaceAll(":", "-");

export class EmbeddedDatabase {
    client!: PGlite;
    private readonly lock: FolderLock;
    private readonly copiesDir: string;
    /** a broken folder that could not be moved yet, because this program still had it open (Windows) */
    private readonly brokenMark: string;

    private constructor(private readonly dir: string, private readonly log: Log, lost: () => void) {
        this.lock = new FolderLock(`${dir}.lock`, lost);
        this.copiesDir = path.join(path.dirname(dir), "backups");
        this.brokenMark = `${dir}.broken`;
    }

    /**
     * @param lost another server has taken the folder: stop using it at once
     */
    static async open(dir: string, log: Log, lost: () => void = () => {}) {
        fs.mkdirSync(path.dirname(dir), { recursive: true });
        const database = new EmbeddedDatabase(dir, log, lost);
        if (!(await database.lock.take())) throw new DatabaseInUse(dir);
        try {
            database.client = await database.openOrRestore();
        } catch (err) {
            database.lock.release();
            throw err;
        }
        return database;
    }

    /** every copy, the newest first */
    get copies() {
        if (!fs.existsSync(this.copiesDir)) return [];
        return fs.readdirSync(this.copiesDir).filter((name) => COPY.test(name)).sort().reverse()
            .map((name) => path.join(this.copiesDir, name));
    }

    /** Puts a copy aside if the newest is old. `now`: whatever its age. */
    async copy(now = false) {
        const [newest] = this.copies;
        if (!now && newest && Date.now() - fs.statSync(newest).mtimeMs < COPY_EVERY) return;
        if (!(await this.hasAccounts())) return;

        await this.client.exec("CHECKPOINT");
        const data = await this.client.dumpDataDir("none");
        const packed = await gzip(await data.arrayBuffer());
        fs.mkdirSync(this.copiesDir, { recursive: true });
        const file = path.join(this.copiesDir, `accounts-${stamp()}.tar.gz`);
        // (only a whole copy gets the name of one)
        fs.writeFileSync(`${file}.part`, packed);
        fs.renameSync(`${file}.part`, file);
        for (const old of this.copies.slice(COPIES_KEPT)) fs.rmSync(old, { force: true });
        this.log.info(`Put a copy of the players' accounts aside: ${file}`);
    }

    async close() {
        // (if the lock was lost, somebody else writes there now)
        if (this.lock.held) await this.client.close();
        this.lock.release();
    }

    /** a new database has nothing worth keeping */
    private async hasAccounts() {
        const { rows: [table] } = await this.client.query<{ there: boolean }>(
            "SELECT to_regclass('public.users') IS NOT NULL AS there",
        );
        if (!table.there) return false;
        const { rows } = await this.client.query("SELECT 1 FROM users LIMIT 1");
        return rows.length > 0;
    }

    private async openOrRestore() {
        const marked = fs.existsSync(this.brokenMark);
        if (!marked) {
            try {
                return await this.tryToOpen();
            } catch (err) {
                this.checkRoom();
                await this.checkVersion();
                this.log.error("The players' accounts cannot be opened:", err);
            }
        }

        const aside = `${this.dir}-broken-${stamp()}`;
        this.clearAway(() => fs.renameSync(this.dir, aside));
        this.log.error(`The damaged accounts are kept in ${aside}`);

        for (const file of this.copies) {
            try {
                // (unpacked here: PGlite lets the error of half a file escape)
                const tar = new Uint8Array(await gunzip(fs.readFileSync(file)));
                const client = await this.tryToOpen(new Blob([tar], { type: "application/x-tar" }));
                this.log.info(`The players' accounts are back, from the copy ${path.basename(file)}`);
                return client;
            } catch (err) {
                this.log.error(`The copy ${path.basename(file)} cannot be used:`, err);
                fs.renameSync(file, `${file}.unusable`);
                // (what came out of it, nothing else)
                this.clearAway(() => fs.rmSync(this.dir, { recursive: true, force: true }));
            }
        }
        this.log.error("There is no copy of the players' accounts: starting with an empty database.");
        return this.tryToOpen();
    }

    /** Windows does not let go of a folder while this program still has files of it open: next time, then. */
    private clearAway(how: () => void) {
        try {
            how();
        } catch (err) {
            fs.writeFileSync(this.brokenMark, `${err}`);
            throw new Error(
                "The players' accounts are damaged. Start the game again: then the newest copy takes over.",
                { cause: err },
            );
        }
        fs.rmSync(this.brokenMark, { force: true });
    }

    private async tryToOpen(loadDataDir?: Blob) {
        fs.mkdirSync(this.dir, { recursive: true });
        const client = new PGlite(this.dir, { loadDataDir });
        await client.waitReady;
        // (a damaged table only shows when somebody reads it)
        const { rows } = await client.query<{ name: string }>(
            "SELECT quote_ident(tablename) AS name FROM pg_tables WHERE schemaname = 'public'",
        );
        for (const { name } of rows) await client.query(`SELECT count(*) FROM ${name}`);
        return client;
    }

    /** a full disk is no reason to put anything aside */
    private checkRoom() {
        const { bavail, bsize } = fs.statfsSync(path.dirname(this.dir));
        if (bavail * bsize < ROOM_NEEDED) {
            throw new Error("The disk is full, so the players' accounts cannot be opened. Make some room first.");
        }
    }

    /** neither is a database that was made by another version of PostgreSQL */
    private async checkVersion() {
        const file = path.join(this.dir, "PG_VERSION");
        if (!fs.existsSync(file)) return;
        const made = fs.readFileSync(file, "utf8").trim();
        const own = new PGlite();
        const { rows: [{ version }] } = await own.query<{ version: string }>(
            "SELECT current_setting('server_version') AS version",
        );
        await own.close();
        if (version.split(".")[0] !== made) {
            throw new Error(
                `The players' accounts were made with PostgreSQL ${made}, and this version of the game has ${version}. `
                    + "Nothing was changed.",
            );
        }
    }
}
