import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { setCookie } from "hono/cookie";
import { createHash, timingSafeEqual } from "node:crypto";
import z from "zod";
import { RawGameObjectDefs } from "../../../../../../shared/defs/gameObjectDefs.ts";
import { ItemStatus } from "../../../../../../shared/utils/loadout.ts";
import { Config } from "../../../../config.ts";
import { validateParams } from "../../../auth/middleware.ts";
import { db } from "../../../db/index.ts";
import { itemsTable, usersTable } from "../../../db/schema.ts";
import { cookieDomain, createNewUser, generateId, sanitizeSlug, setSessionTokenCookie } from "./authUtils.ts";

//
// Username and password sign-in for the accounts listed in the config (localAccounts).
//

export const PasswordRouter = new Hono();

/** every cosmetic the loadout menu can use */
const COSMETIC_TYPES = new Set(["outfit", "melee", "heal_effect", "boost_effect", "emote", "crosshair"]);

function allCosmetics() {
    return Object.keys(RawGameObjectDefs).filter((type) => COSMETIC_TYPES.has(RawGameObjectDefs[type].type));
}

function sameText(a: string, b: string) {
    const ha = createHash("sha256").update(a).digest();
    const hb = createHash("sha256").update(b).digest();
    return timingSafeEqual(ha, hb);
}

export async function unlockAllItems(userId: string) {
    const now = Date.now();
    const items = allCosmetics().map((type) => ({
        userId,
        type,
        source: "unlock_all",
        timeAcquired: now,
        // already seen, so the loadout menu doesn't flag every item as new
        status: ItemStatus.Ackd,
    }));
    if (items.length) {
        await db.insert(itemsTable).values(items).onConflictDoNothing();
    }
}

PasswordRouter.post(
    "/",
    validateParams(
        z.object({
            username: z.string().min(1).max(32),
            password: z.string().min(1).max(128),
        }),
    ),
    async (c) => {
        const { username, password } = c.req.valid("json");

        const account = Config.localAccounts?.find(
            (a) => a.username.toLowerCase() === username.trim().toLowerCase(),
        );
        // always compare, so a wrong username takes as long as a wrong password
        const passwordOk = sameText(password, account?.password ?? "\u0000no-account");
        if (!account || !passwordOk) {
            return c.json({ error: "invalid_login" }, 401);
        }

        const authId = `local:${account.username.toLowerCase()}`;
        let user = await db.query.usersTable.findFirst({
            where: eq(usersTable.authId, authId),
            columns: { id: true },
        });

        if (!user) {
            const userId = generateId(15);
            await createNewUser({
                id: userId,
                authId,
                linked: true,
                username: account.username,
                usernameSet: true,
                slug: sanitizeSlug(account.username),
            });
            user = { id: userId };
        }

        if (account.unlockAll) {
            await unlockAllItems(user.id);
        }

        setCookie(c, "app-data", "1", {
            expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
            domain: cookieDomain,
        });
        await setSessionTokenCookie(user.id, c);

        return c.json({ success: true });
    },
);
