import { eq } from "drizzle-orm";
import { type Context, Hono } from "hono";
import { setCookie } from "hono/cookie";
import { createHash, timingSafeEqual } from "node:crypto";
import z from "zod";
import { RawGameObjectDefs } from "../../../../../../shared/defs/gameObjectDefs.ts";
import {
    AccountRules,
    passwordProblem,
    type RecoverResponse,
    settingsSchema,
    type SignUpResponse,
} from "../../../../../../shared/types/account.ts";
import { loadoutSchema } from "../../../../../../shared/types/api.ts";
import loadout, { ItemStatus } from "../../../../../../shared/utils/loadout.ts";
import { Config } from "../../../../config.ts";
import { validateUserName } from "../../../../utils/badWords.ts";
import { HTTPRateLimit } from "../../../../utils/rateLimit.ts";
import { getHonoIp } from "../../../apiHelpers.ts";
import { server } from "../../../apiServer.ts";
import { invalidateAllSessions } from "../../../auth/index.ts";
import { validateParams } from "../../../auth/middleware.ts";
import {
    BusyError,
    checkPassword,
    checkRecoveryCode,
    Guesses,
    hashPassword,
    hashRecoveryCode,
    newRecoveryCode,
} from "../../../auth/password.ts";
import { db } from "../../../db/index.ts";
import { itemsTable, userPasswordTable, userSettingsTable, usersTable } from "../../../db/schema.ts";
import {
    cookieDomain,
    createNewUser,
    generateId,
    isReservedName,
    isUniqueViolation,
    loginName,
    sanitizeSlug,
    setSessionTokenCookie,
} from "./authUtils.ts";

//
// Accounts with a name and a password:
// - the ones players make themselves on the start screen (config accounts.signUp)
// - the ones the owner lists in the config (localAccounts)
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

/** signs in and tells the page that it is (it cannot see the session cookie) */
async function enter(c: Context, userId: string) {
    setCookie(c, "app-data", "1", {
        expires: new Date(Date.now() + 1000 * 60 * 60 * 24 * 30),
        domain: cookieDomain,
    });
    await setSessionTokenCookie(userId, c);
}

const guesses = new Guesses();
const ipOf = (c: Context) => getHonoIp(c, Config.apiServer.proxyIPHeader) ?? "";

/** the configured accounts: the first time one signs in it is made */
async function enterLocalAccount(c: Context, account: NonNullable<typeof Config.localAccounts>[number]) {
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
    await enter(c, user.id);
}

const zPassword = z.string().min(1).max(AccountRules.maxPassword);

PasswordRouter.post(
    "/",
    validateParams(z.object({ username: z.string().min(1).max(32), password: zPassword })),
    async (c) => {
        const { username, password } = c.req.valid("json");
        const login = loginName(username);
        const ip = ipOf(c);

        if (guesses.tooMany(login, ip)) return c.json({ error: "rate_limited" }, 429);

        const account = Config.localAccounts?.find((a) => loginName(a.username) === login);
        const row = account ? undefined : await db.query.userPasswordTable.findFirst({
            where: eq(userPasswordTable.login, login),
            columns: { userId: true, hash: true },
        });

        let right = false;
        try {
            right = account ? sameText(password, account.password) : await checkPassword(password, row?.hash);
        } catch (err) {
            if (err instanceof BusyError) return c.json({ error: "busy" }, 503);
            throw err;
        }

        if (!right) {
            guesses.wrong(login, ip);
            return c.json({ error: "invalid_login" }, 401);
        }

        guesses.right(login, ip);
        if (account) await enterLocalAccount(c, account);
        else await enter(c, row!.userId);
        return c.json({ success: true });
    },
);

// (a school or a family shares one address)
const signUpLimit = new HTTPRateLimit(20, 60 * 60 * 1000);

PasswordRouter.post(
    "/signup",
    validateParams(z.object({
        username: z.string().max(64),
        password: z.string().max(AccountRules.maxPassword * 2),
        // what a guest had set up so far comes along
        settings: settingsSchema.optional(),
        loadout: loadoutSchema.optional(),
    })),
    async (c) => {
        const no = (error: Extract<SignUpResponse, { error: string }>["error"], status: 400 | 403 | 409 | 429 | 503) =>
            c.json<SignUpResponse>({ error }, status);

        if (!Config.accounts.signUp) return no("closed", 403);

        const body = c.req.valid("json");
        const name = body.username.trim().replace(/\s+/g, " ");
        if (name.length < AccountRules.minName) return no("name_short", 400);

        const { validName, originalWasInvalid } = validateUserName(name);
        if (originalWasInvalid || validName !== name) return no("name_invalid", 400);
        if (isReservedName(name)) return no("name_taken", 409);

        const problem = passwordProblem(body.password, name);
        if (problem) return no(problem, 400);

        const login = loginName(name);
        const slug = sanitizeSlug(name);
        const taken = await db.query.usersTable.findFirst({ where: eq(usersTable.slug, slug), columns: { id: true } })
            ?? await db.query.userPasswordTable.findFirst({
                where: eq(userPasswordTable.login, login),
                columns: { userId: true },
            });
        if (taken) return no("name_taken", 409);

        if (signUpLimit.isRateLimited(ipOf(c))) return no("rate_limited", 429);

        const recoveryCode = newRecoveryCode();
        const userId = generateId(15);
        try {
            const hash = await hashPassword(body.password);
            await createNewUser(
                {
                    id: userId,
                    authId: `password:${userId}`,
                    linked: true,
                    username: name,
                    usernameSet: true,
                    slug,
                    ...body.loadout && { loadout: loadout.validateWithAvailableItems(body.loadout, []) },
                },
                async (tx) => {
                    await tx.insert(userPasswordTable).values({
                        userId,
                        login,
                        hash,
                        recoveryHash: hashRecoveryCode(recoveryCode),
                    });
                    if (body.settings) {
                        await tx.insert(userSettingsTable).values({ userId, data: body.settings });
                    }
                },
            );
        } catch (err) {
            if (err instanceof BusyError) return no("busy", 503);
            // (two people asked for the same name at the same moment)
            if (isUniqueViolation(err)) return no("name_taken", 409);
            throw err;
        }

        server.logger.info(`New account: ${slug}`);
        await enter(c, userId);
        return c.json<SignUpResponse>({ success: true, recoveryCode }, 200);
    },
);

PasswordRouter.post(
    "/recover",
    validateParams(z.object({
        username: z.string().min(1).max(32),
        code: z.string().min(1).max(64),
        password: z.string().max(AccountRules.maxPassword * 2),
    })),
    async (c) => {
        const { username, code, password } = c.req.valid("json");
        const login = loginName(username);
        const ip = ipOf(c);
        if (guesses.tooMany(login, ip)) return c.json<RecoverResponse>({ error: "rate_limited" }, 429);

        const row = await db.query.userPasswordTable.findFirst({
            where: eq(userPasswordTable.login, login),
            columns: { userId: true, recoveryHash: true },
        });
        if (!checkRecoveryCode(code, row?.recoveryHash)) {
            guesses.wrong(login, ip);
            return c.json<RecoverResponse>({ error: "invalid_login" }, 401);
        }

        const problem = passwordProblem(password, username);
        if (problem) return c.json<RecoverResponse>({ error: problem }, 400);

        // a code works once: the next one comes with the answer
        const recoveryCode = newRecoveryCode();
        try {
            await db.update(userPasswordTable).set({
                hash: await hashPassword(password),
                recoveryHash: hashRecoveryCode(recoveryCode),
                changedAt: new Date(),
            }).where(eq(userPasswordTable.userId, row!.userId));
        } catch (err) {
            if (err instanceof BusyError) return c.json<RecoverResponse>({ error: "busy" }, 503);
            throw err;
        }
        // whoever else was signed in is out now
        await invalidateAllSessions(row!.userId);
        guesses.right(login, ip);
        await enter(c, row!.userId);
        return c.json<RecoverResponse>({ success: true, recoveryCode }, 200);
    },
);
