import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";

/** what stands in the lock's file */
interface Holder {
    id: string;
    pid: number;
    host: string;
    /** goes up as long as whoever holds it is alive */
    beats: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Makes sure that something is only done by one program at a time, such as keeping a
 * database in a folder. A file says who has it. A program that was cut off cannot tidy up
 * after itself, so whoever has it keeps counting in there, and a file where nothing moves
 * is nobody's.
 */
export class FolderLock {
    private readonly id = randomUUID();
    private beats = 0;
    private timer?: NodeJS.Timeout;

    /**
     * @param file where it is written down
     * @param lost somebody else took it (which can only happen after this program stood still for long)
     * @param beat ms between two signs of life
     */
    constructor(
        readonly file: string,
        private readonly lost: () => void = () => {},
        private readonly beat = 2000,
    ) {}

    /** false: somebody else has it */
    async take(): Promise<boolean> {
        const there = this.read();
        if (there && this.maybeAlive(there) && !(await this.standsStill(there))) return false;

        this.write();
        // (two that start in the same moment: whoever wrote last has it)
        await sleep(Math.min(150, this.beat / 4));
        if (this.read()?.id !== this.id) return false;

        this.timer = setInterval(() => {
            const now = this.read();
            if (now && now.id !== this.id) {
                clearInterval(this.timer);
                this.timer = undefined;
                this.lost();
                return;
            }
            this.write();
        }, this.beat);
        this.timer.unref();
        return true;
    }

    get held() {
        return this.timer !== undefined;
    }

    release() {
        if (!this.held) return;
        clearInterval(this.timer);
        this.timer = undefined;
        if (this.read()?.id === this.id) fs.rmSync(this.file, { force: true });
    }

    private maybeAlive(holder: Holder) {
        // (the numbers of another computer's programs mean nothing here)
        if (holder.host !== os.hostname()) return true;
        if (holder.pid === process.pid) return true;
        try {
            process.kill(holder.pid, 0);
            return true;
        } catch (err) {
            return (err as NodeJS.ErrnoException).code === "EPERM";
        }
    }

    /** its number may belong to another program by now: does it still count? */
    private async standsStill(holder: Holder) {
        const end = Date.now() + this.beat * 7;
        while (Date.now() < end) {
            await sleep(this.beat / 10);
            const now = this.read();
            if (!now) return true;
            if (now.id !== holder.id || now.beats !== holder.beats) return false;
        }
        return true;
    }

    private read(): Holder | undefined {
        for (let tries = 0; tries < 5; tries++) {
            try {
                return JSON.parse(fs.readFileSync(this.file, "utf8"));
            } catch (err) {
                if ((err as NodeJS.ErrnoException).code === "ENOENT") return undefined;
                // (it is being written right now)
            }
        }
        return undefined;
    }

    private write() {
        const holder: Holder = { id: this.id, pid: process.pid, host: os.hostname(), beats: ++this.beats };
        try {
            fs.writeFileSync(this.file, JSON.stringify(holder));
        } catch {
            // (somebody is reading it right now: the next beat gets through)
        }
    }
}
