import { createHash, randomBytes, scrypt, timingSafeEqual } from "node:crypto";

//
// Passwords. Only a slow, salted hash of them is kept (scrypt with the cost OWASP
// asks for: 32 MiB and three passes), so a stolen database gives nobody's away.
//

const COST = { N: 2 ** 15, r: 8, p: 3 };
const KEY_BYTES = 32;

/**
 * Hashing keeps a thread busy for about a tenth of a second and needs 32 MiB:
 * a few at a time, and a crowd of sign-ins waits in line.
 */
const AT_ONCE = 2;
const LINE = 60;
let running = 0;
const waiting: Array<() => void> = [];

export class BusyError extends Error {
    constructor() {
        super("too many people are signing in");
    }
}

async function derive(password: string, salt: Buffer, { N, r, p }: typeof COST): Promise<Buffer> {
    if (running >= AT_ONCE) {
        if (waiting.length >= LINE) throw new BusyError();
        await new Promise<void>((resolve) => waiting.push(resolve));
    }
    running++;
    try {
        return await new Promise((resolve, reject) => {
            scrypt(
                password.normalize("NFKC"),
                salt,
                KEY_BYTES,
                { N, r, p, maxmem: 256 * N * r },
                (err, key) => err ? reject(err) : resolve(key),
            );
        });
    } finally {
        running--;
        waiting.shift()?.();
    }
}

export async function hashPassword(password: string): Promise<string> {
    const salt = randomBytes(16);
    const key = await derive(password, salt, COST);
    return ["scrypt", COST.N, COST.r, COST.p, salt.toString("base64url"), key.toString("base64url")].join("$");
}

/** what a wrong name is compared with, so it takes as long to say no as for a wrong password */
let nobody: Promise<string> | undefined;

export async function checkPassword(password: string, hash: string | undefined): Promise<boolean> {
    const stored = hash ?? await (nobody ??= hashPassword(randomBytes(16).toString("hex")));
    const [kind, N, r, p, salt, key] = stored.split("$");
    if (kind !== "scrypt" || !salt || !key) return false;
    const wanted = Buffer.from(key, "base64url");
    const got = await derive(password, Buffer.from(salt, "base64url"), { N: +N, r: +r, p: +p });
    return wanted.length === got.length && timingSafeEqual(wanted, got) && hash !== undefined;
}

//
// The recovery code: accounts have no email, so this is the only way back in
// for somebody who forgot their password.
//

// (no I, L, O or U: they are too easy to misread)
const CODE_LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

/** 80 random bits, like 7K2M-XQ4T-9BDA-HW3E */
export function newRecoveryCode(): string {
    const letters = [...randomBytes(16)].map((b) => CODE_LETTERS[b & 31]);
    return letters.join("").replace(/(.{4})(?=.)/g, "$1-");
}

/** (it is random and long: a fast hash is enough) */
export function hashRecoveryCode(code: string): string {
    const plain = code.toUpperCase().replace(/O/g, "0").replace(/[IL]/g, "1").replace(/[^0-9A-Z]/g, "");
    return createHash("sha256").update(plain).digest("hex");
}

export function checkRecoveryCode(code: string, hash: string | undefined): boolean {
    const wanted = Buffer.from(hash ?? "0".repeat(64), "hex");
    const got = Buffer.from(hashRecoveryCode(code), "hex");
    return wanted.length === got.length && timingSafeEqual(wanted, got) && hash !== undefined;
}

//
// Guessing: a few wrong passwords for a name from the same address and it has to
// wait; very many from everywhere and the name has to wait for everybody.
//

const WINDOW = 15 * 60 * 1000;
const TRIES = 8;
const TRIES_FROM_ANYWHERE = 100;

export class Guesses {
    private counts = new Map<string, { wrong: number; until: number }>();

    constructor(private now: () => number = Date.now) {}

    private get(key: string) {
        const entry = this.counts.get(key);
        if (!entry || entry.until <= this.now()) {
            this.counts.delete(key);
            return undefined;
        }
        return entry;
    }

    tooMany(login: string, ip: string): boolean {
        return (this.get(`${login}\n${ip}`)?.wrong ?? 0) >= TRIES
            || (this.get(login)?.wrong ?? 0) >= TRIES_FROM_ANYWHERE;
    }

    wrong(login: string, ip: string) {
        // (forget the old ones now and then)
        if (this.counts.size > 5000) { for (const key of [...this.counts.keys()]) this.get(key); }
        for (const key of [`${login}\n${ip}`, login]) {
            const entry = this.get(key) ?? { wrong: 0, until: this.now() + WINDOW };
            entry.wrong++;
            this.counts.set(key, entry);
        }
    }

    right(login: string, ip: string) {
        this.counts.delete(`${login}\n${ip}`);
    }
}
