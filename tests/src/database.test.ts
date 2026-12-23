import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, test, vi } from "vitest";
import { DatabaseInUse, EmbeddedDatabase } from "../../server/src/api/db/embedded.ts";

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("The players' accounts", () => {
    let home = "";
    /** a new database, which every test starts from (making one takes the longest) */
    const made = fs.mkdtempSync(path.join(os.tmpdir(), "survev-test-"));
    beforeAll(async () => {
        const db = await EmbeddedDatabase.open(path.join(made, "database"), log);
        await db.close();
    }, 60_000);
    afterAll(() => {
        fs.rmSync(made, { recursive: true, force: true });
    });

    const said: string[] = [];
    const log = {
        info: (...text: unknown[]) => void said.push(text.join(" ")),
        error: (...text: unknown[]) => void said.push(text.join(" ")),
    };
    const dir = () => path.join(home, "database");
    const open = () => EmbeddedDatabase.open(dir(), log);
    const names = async ({ client }: EmbeddedDatabase) =>
        (await client.query<{ name: string }>("SELECT name FROM users ORDER BY name")).rows.map((row) => row.name);
    const add = ({ client }: EmbeddedDatabase, ...who: string[]) =>
        client.exec([
            "CREATE TABLE IF NOT EXISTS users (name text)",
            ...who.map((name) => `INSERT INTO users VALUES ('${name}')`),
        ].join(";"));
    /** what two servers on one folder leave behind */
    const damage = () => {
        const file = path.join(dir(), "global", "pg_control");
        fs.writeFileSync(file, Buffer.alloc(fs.statSync(file).size, 7));
    };
    const folders = (start: string) => fs.readdirSync(home).filter((name) => name.startsWith(start));
    /** makes the copies look older than they are */
    const age = (files: string[], hours: number) => {
        const then = Date.now() / 1000 - hours * 3600;
        for (const file of files) fs.utimesSync(file, then, then);
    };

    beforeEach(() => {
        said.length = 0;
        home = fs.mkdtempSync(path.join(os.tmpdir(), "survev-test-"));
        fs.cpSync(path.join(made, "database"), dir(), { recursive: true });
    });
    afterEach(() => {
        vi.restoreAllMocks();
        // (a folder this made itself)
        fs.rmSync(home, { recursive: true, force: true });
    });

    test("stay, and only one server has them", async () => {
        const first = await open();
        await add(first, "Ann", "Bo");
        await expect(open()).rejects.toThrow(DatabaseInUse);
        // (the one who was turned away did no harm)
        expect(await names(first)).toEqual(["Ann", "Bo"]);
        await first.close();

        const next = await open();
        expect(await names(next)).toEqual(["Ann", "Bo"]);
        await next.close();
        expect(folders("database")).toEqual(["database"]);
    }, 60_000);

    test("are copied when the last copy is old", async () => {
        const db = await open();
        await db.copy();
        // nobody in there: nothing to copy
        expect(db.copies).toEqual([]);

        await add(db, "Ann");
        await db.copy();
        expect(db.copies).toHaveLength(1);
        await db.copy();
        expect(db.copies).toHaveLength(1);

        age(db.copies, 13);
        await sleep(1100); // (their names go by the second)
        await db.copy();
        expect(db.copies).toHaveLength(2);
        expect(fs.readdirSync(path.join(home, "backups")).filter((name) => name.endsWith(".part"))).toEqual([]);

        // ten are kept, and it is the old ones that go
        const [newest] = db.copies;
        for (let day = 10; day < 25; day++) {
            fs.writeFileSync(path.join(home, "backups", `accounts-2020-01-${day}T00-00-00.tar.gz`), "x");
        }
        fs.writeFileSync(path.join(home, "backups", "my own notes.txt"), "x");
        await sleep(1100);
        await db.copy(true);
        expect(db.copies).toHaveLength(10);
        expect(db.copies[1]).toBe(newest);
        expect(path.basename(db.copies[9])).toBe("accounts-2020-01-18T00-00-00.tar.gz");
        expect(fs.existsSync(path.join(home, "backups", "my own notes.txt"))).toBe(true);
        await db.close();
    }, 60_000);

    test("come back from the newest copy when their folder is damaged", async () => {
        const db = await open();
        await add(db, "Ann");
        await db.copy();
        await sleep(1100);
        await add(db, "Bo");
        await db.copy(true);
        await add(db, "Late");
        await db.close();
        damage();

        const back = await open();
        expect(await names(back)).toEqual(["Ann", "Bo"]);
        // nothing is thrown away
        expect(folders("database-broken-")).toHaveLength(1);
        expect(said.join("\n")).toContain("accounts are back");
        await add(back, "Cy");
        await back.close();

        const again = await open();
        expect(await names(again)).toEqual(["Ann", "Bo", "Cy"]);
        await again.close();
        expect(folders("database-broken-")).toHaveLength(1);
    }, 60_000);

    test("come back from an older copy when the newest is no good", async () => {
        const db = await open();
        await add(db, "Ann");
        await db.copy();
        const [good] = db.copies;
        await db.close();
        const bad = path.join(home, "backups", "accounts-2999-01-01T00-00-00.tar.gz");
        fs.writeFileSync(bad, fs.readFileSync(good).subarray(0, 50_000));
        damage();

        const back = await open();
        expect(await names(back)).toEqual(["Ann"]);
        expect(back.copies).toEqual([good]);
        expect(fs.existsSync(`${bad}.unusable`)).toBe(true);
        await back.close();
    }, 60_000);

    test("start empty when there is no copy, and the old folder is kept", async () => {
        const db = await open();
        await add(db, "Ann");
        await db.close();
        damage();

        const fresh = await open();
        await add(fresh);
        expect(await names(fresh)).toEqual([]);
        await fresh.close();
        expect(folders("database-broken-")).toHaveLength(1);
        expect(said.join("\n")).toContain("no copy");
    }, 60_000);

    test("take a second start when the folder cannot be moved yet", async () => {
        const db = await open();
        await add(db, "Ann");
        await db.copy();
        await db.close();
        damage();

        const move = vi.spyOn(fs, "renameSync").mockImplementationOnce(() => {
            throw Object.assign(new Error("EBUSY"), { code: "EBUSY" });
        });
        await expect(open()).rejects.toThrow("Start the game again");
        expect(move).toHaveBeenCalledOnce();
        expect(folders("database-broken-")).toEqual([]);

        const back = await open();
        expect(await names(back)).toEqual(["Ann"]);
        expect(folders("database-broken-")).toHaveLength(1);
        expect(folders("database.broken")).toEqual([]);
        await back.close();
    }, 60_000);

    test("are left alone when they are too new or the disk is full", async () => {
        const db = await open();
        await add(db, "Ann");
        await db.copy();
        await db.close();
        const version = path.join(dir(), "PG_VERSION");
        const own = fs.readFileSync(version, "utf8");
        expect(own.trim()).toMatch(/^\d+$/);

        fs.writeFileSync(version, "99\n");
        await expect(open()).rejects.toThrow("PostgreSQL 99");
        fs.writeFileSync(version, own);
        expect(folders("database-broken-")).toEqual([]);

        const control = path.join(dir(), "global", "pg_control");
        const good = fs.readFileSync(control);
        damage();
        vi.spyOn(fs, "statfsSync").mockReturnValue({ bavail: 10, bsize: 4096 } as fs.StatsFs);
        await expect(open()).rejects.toThrow("disk is full");
        vi.restoreAllMocks();
        fs.writeFileSync(control, good);

        const still = await open();
        expect(await names(still)).toEqual(["Ann"]);
        await still.close();
    }, 60_000);

    test("in a table that cannot be read count as damaged", async () => {
        const db = await open();
        await add(db, "Ann");
        await db.copy();
        const { rows: [{ file }] } = await db.client.query<{ file: string }>(
            "SELECT pg_relation_filepath('users') AS file",
        );
        await db.close();
        const at = path.join(dir(), file);
        fs.writeFileSync(at, Buffer.alloc(Math.max(8192, fs.statSync(at).size), 0x5a));

        const back = await open();
        expect(await names(back)).toEqual(["Ann"]);
        await back.close();
    }, 60_000);
});
