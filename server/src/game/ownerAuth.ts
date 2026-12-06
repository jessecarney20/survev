import { createHash, timingSafeEqual } from "node:crypto";
import { Config } from "../config.ts";

/**
 * True when `key` matches the server's owner key (secrets.SURVEV_OWNER_KEY).
 * Compares hashes in constant time so the key can't be guessed by timing.
 */
export function isOwnerKey(key: string): boolean {
    const ownerKey = Config.secrets.SURVEV_OWNER_KEY;
    if (!ownerKey || !key) return false;
    const a = createHash("sha256").update(key).digest();
    const b = createHash("sha256").update(ownerKey).digest();
    return timingSafeEqual(a, b);
}
