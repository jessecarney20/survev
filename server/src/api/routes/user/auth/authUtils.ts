import { generateRandomString } from "@oslojs/crypto/random";
import { eq } from "drizzle-orm";
import type { Context } from "hono";
import { deleteCookie, setCookie } from "hono/cookie";
import slugify from "slugify";
import { UnlockDefs } from "../../../../../../shared/defs/gameObjects/unlockDefs.ts";
import { util } from "../../../../../../shared/utils/util.ts";
import { Config } from "../../../../config.ts";
import { checkForBadWords } from "../../../../utils/badWords.ts";
import { createSession, invalidateSession } from "../../../auth/index.ts";
import { db } from "../../../db/index.ts";
import { itemsTable, usersTable, type UsersTableInsert } from "../../../db/schema.ts";

let oauthBaseURL: URL | undefined = undefined;
if (URL.canParse(Config.oauthBasePath)) {
    oauthBaseURL = new URL(Config.oauthBasePath);
}
export const cookieDomain = oauthBaseURL?.hostname;

const random = {
    read(bytes: Uint8Array<ArrayBuffer>) {
        crypto.getRandomValues(bytes);
    },
};
export function generateId(length: number) {
    const alphabet = "abcdefghijklmnopqrstuvwxyz0123456789";
    return generateRandomString(random, alphabet, length);
}

export function sanitizeSlug(username: string) {
    let slug = slugify(
        username
            .toLowerCase()
            .trim()
            .replace(/[.,?""!@#$%^&*()_=+;:<>/\\|}{[\]`~]/g, "-"),
        {
            trim: true,
            strict: true,
        },
    );

    if (!slug || checkForBadWords(slug)) {
        slug = `player_${generateId(6).toLowerCase()}`;
    }

    return slug;
}

/**
 * A browser throws secure cookies away on a page without https, and nobody could sign in
 * there: friends who play over the owner's own network (http://192.168…) are on such a page.
 */
export function secureCookie(c: Context) {
    return process.env.NODE_ENV === "production" && !c.req.header("origin")?.startsWith("http:");
}

export async function setSessionTokenCookie(userId: string, c: Context) {
    const sessionToken = crypto.randomUUID();
    const session = await createSession(sessionToken, userId);

    setCookie(c, "session", sessionToken, {
        httpOnly: true,
        secure: secureCookie(c),
        sameSite: "lax",
        path: "/",
        expires: session.expiresAt,
        domain: cookieDomain,
    });
    return session;
}

export async function logoutUser(c: Context, sessionId: string) {
    await invalidateSession(sessionId);
    deleteSessionTokenCookie(c);
    deleteCookie(c, "app-data");
}

export function deleteSessionTokenCookie(c: Context) {
    setCookie(c, "session", "", {
        httpOnly: true,
        secure: secureCookie(c),
        sameSite: "lax",
        path: "/",
        maxAge: 0,
        domain: cookieDomain,
    });
}

type Provider = "discord" | "google";

export async function handleAuthUser(c: Context, provider: Provider, authId: string) {
    const existingUser = await db.query.usersTable.findFirst({
        where: eq(usersTable.authId, authId),
        columns: {
            id: true,
        },
    });

    setCookie(c, "app-data", "1", {
        expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
        domain: cookieDomain,
    });

    if (existingUser) {
        await setSessionTokenCookie(existingUser.id, c);
        return;
    }

    let generateUsername = true;

    let username = "";
    let slug = "";

    while (generateUsername) {
        username = `Player ${generateId(6)}`;
        slug = sanitizeSlug(username);

        const slugTaken = await db.query.usersTable.findFirst({
            where: eq(usersTable.slug, slug),
            columns: {
                id: true,
            },
        });
        generateUsername = !!slugTaken;
    }

    const linkedProvider = provider === "discord" ? { linkedDiscord: true } : { linkedGoogle: true };

    const userId = generateId(15);
    await createNewUser({
        id: userId,
        authId,
        linked: true,
        username: username,
        slug,
        ...linkedProvider,
    });

    await setSessionTokenCookie(userId, c);
}

export type Transaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** `more` goes into the same transaction: the user is made with it or not at all */
export async function createNewUser(payload: UsersTableInsert, more?: (tx: Transaction) => Promise<void>) {
    await db.transaction(async (tx) => {
        await tx.insert(usersTable).values(payload);

        const unlockType = "unlock_new_account";
        const itemsToUnlock = UnlockDefs[unlockType].unlocks || [];

        if (itemsToUnlock.length) {
            const items = itemsToUnlock.map((outfit) => {
                return {
                    userId: payload.id,
                    source: unlockType,
                    type: outfit,
                    timeAcquired: Date.now(),
                };
            });

            await tx.insert(itemsTable).values(items);
        }

        await more?.(tx);
    });
}

/** the name somebody signs in with: neither capitals nor spare spaces matter */
export function loginName(name: string) {
    return name.normalize("NFKC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** the accounts in the config keep their names, even before they sign in for the first time */
export function isReservedName(name: string) {
    const slug = sanitizeSlug(name);
    return !!Config.localAccounts?.some((a) =>
        loginName(a.username) === loginName(name) || sanitizeSlug(a.username) === slug
    );
}

/** PostgreSQL's code for "there is one of these already" */
export function isUniqueViolation(err: unknown): boolean {
    for (let e = err as { code?: string; cause?: unknown } | undefined; e; e = e.cause as typeof e) {
        if (e.code === "23505") return true;
    }
    return false;
}

export function getRedirectUri(method: Provider) {
    const isProduction = process.env.NODE_ENV === "production";

    if (isProduction && !Config.oauthRedirectURI) {
        throw new Error("oauthRedirectURI is not defined.");
    }

    return `${Config.oauthRedirectURI}/api/auth/${method}/callback`;
}

const cooldownPeriod = util.daysToMs(10);

export function getTimeUntilNextUsernameChange(lastChangeTime: Date | null) {
    if (!(lastChangeTime instanceof Date)) return 0;

    const currentTime = Date.now();
    const timeSinceLastChange = currentTime - new Date(lastChangeTime).getTime();
    return cooldownPeriod - timeSinceLastChange;
}
