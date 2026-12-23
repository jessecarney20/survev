import { Config } from "../../config.ts";

/** stands in for server/src/game/ownerAuth.ts in the version without a server */
export function isOwnerKey(key: string): boolean {
    return !!key && key === Config.secrets.SURVEV_OWNER_KEY;
}
