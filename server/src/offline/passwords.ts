import { hmac } from "@oslojs/crypto/hmac";
import { SHA256, sha256 } from "@oslojs/crypto/sha2";
import { plainCode } from "../../../shared/types/account.ts";

//
// Passwords in the version without a server. The accounts are in the player's own browser, but
// somebody may use the same password elsewhere: only a salted and slow hash of it is kept, like
// on a server (server/src/api/auth/password.ts), and it never leaves the page.
//

const ROUNDS = 600_000;
/** a page without https has no `crypto.subtle`. There it is done by hand, and that takes far longer */
const ROUNDS_BY_HAND = 5_000;

const bytes = (text: string) => new TextEncoder().encode(text);
const hex = (data: Uint8Array) => [...data].map((b) => b.toString(16).padStart(2, "0")).join("");
const random = (count: number) => crypto.getRandomValues(new Uint8Array(count));

/** PBKDF2 with SHA-256, 32 bytes of it */
async function slowHash(password: string, salt: Uint8Array<ArrayBuffer>, rounds: number): Promise<string> {
    const secret = bytes(password.normalize("NFKC"));
    const subtle = crypto.subtle as SubtleCrypto | undefined;
    if (subtle) {
        const key = await subtle.importKey("raw", secret, "PBKDF2", false, ["deriveBits"]);
        const how = { name: "PBKDF2", hash: "SHA-256", salt, iterations: rounds };
        return hex(new Uint8Array(await subtle.deriveBits(how, key, 256)));
    }
    let block = hmac(SHA256, secret, new Uint8Array([...salt, 0, 0, 0, 1]));
    const sum = block.slice();
    for (let round = 1; round < rounds; round++) {
        block = hmac(SHA256, secret, block);
        for (let i = 0; i < sum.length; i++) sum[i] ^= block[i];
    }
    return hex(sum);
}

export async function hashPassword(password: string): Promise<string> {
    const salt = random(16);
    const rounds = crypto.subtle ? ROUNDS : ROUNDS_BY_HAND;
    return ["pbkdf2", rounds, hex(salt), await slowHash(password, salt, rounds)].join("$");
}

export async function checkPassword(password: string, hash: string | undefined): Promise<boolean> {
    const [kind, rounds, salt, right] = (hash ?? "").split("$");
    if (kind !== "pbkdf2" || !right) return false;
    const salted = Uint8Array.from(salt.match(/../g) ?? [], (pair) => Number.parseInt(pair, 16));
    return await slowHash(password, salted, Number(rounds)) === right;
}

/** (it is random and long: a fast hash is enough) */
export const hashCode = (code: string) => hex(sha256(bytes(plainCode(code))));

export const randomBytes = random;
