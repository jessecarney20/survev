import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { FolderLock } from "../../server/src/utils/folderLock.ts";

let home = "";
beforeEach(() => {
    home = fs.mkdtempSync(path.join(os.tmpdir(), "survev-test-"));
});
afterEach(() => {
    // (a folder this made itself)
    fs.rmSync(home, { recursive: true, force: true });
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("A lock", () => {
    const BEAT = 40;
    const lockAt = (lost?: () => void) => new FolderLock(path.join(home, "x.lock"), lost, BEAT);
    const holder = (more: object) => {
        fs.writeFileSync(
            path.join(home, "x.lock"),
            JSON.stringify({ id: "someone", pid: process.pid, host: os.hostname(), beats: 3, ...more }),
        );
    };
    /** the number of a program that is not there any more */
    const deadPid = () => spawnSync(process.execPath, ["-e", "0"]).pid;

    test("is for one at a time", async () => {
        const [first, second] = [lockAt(), lockAt()];
        expect(await first.take()).toBe(true);
        expect(await second.take()).toBe(false);
        expect(second.held).toBe(false);
        // whoever does not have it cannot give it away either
        second.release();
        expect(await second.take()).toBe(false);

        first.release();
        expect(fs.existsSync(path.join(home, "x.lock"))).toBe(false);
        expect(await second.take()).toBe(true);
        second.release();
    });

    test("goes to one of two that come in the same moment", async () => {
        for (let round = 0; round < 5; round++) {
            const both = [lockAt(), lockAt()];
            const got = await Promise.all(both.map((lock) => lock.take()));
            expect(got.filter(Boolean)).toHaveLength(1);
            for (const lock of both) lock.release();
        }
    });

    test("that a program left behind when it was cut off is free at once", async () => {
        holder({ pid: deadPid() });
        const started = performance.now();
        const lock = lockAt();
        expect(await lock.take()).toBe(true);
        expect(performance.now() - started).toBeLessThan(BEAT * 4);
        lock.release();
    });

    test("whose number belongs to another program by now is free after a while", async () => {
        holder({});
        const lock = lockAt();
        expect(await lock.take()).toBe(true);
        lock.release();
    });

    test("of another computer is only free when nothing moves in there", async () => {
        let beats = 10;
        const far = () => holder({ pid: deadPid(), host: "another-computer", beats: beats++ });
        far();
        const timer = setInterval(far, BEAT);
        const lock = lockAt();
        expect(await lock.take()).toBe(false);
        clearInterval(timer);
        expect(await lock.take()).toBe(true);
        lock.release();
    });

    test("tells when somebody else took it", async () => {
        const lost = vi.fn();
        const lock = lockAt(lost);
        expect(await lock.take()).toBe(true);
        await sleep(BEAT * 3);
        expect(lost).not.toHaveBeenCalled();

        holder({ id: "a thief" });
        await sleep(BEAT * 3);
        expect(lost).toHaveBeenCalledOnce();
        expect(lock.held).toBe(false);
        // and leaves the other one's alone
        lock.release();
        expect(JSON.parse(fs.readFileSync(path.join(home, "x.lock"), "utf8")).id).toBe("a thief");
    });
});
