import { and, eq, inArray, ne, notInArray, sql } from "drizzle-orm";
import { Hono } from "hono";
import z from "zod";
import { UnlockDefs } from "../../../../../shared/defs/gameObjects/unlockDefs.ts";
import { Constants } from "../../../../../shared/net/net.ts";
import {
    AccountRules,
    type ChangePasswordResponse,
    loginName,
    passwordProblem,
    type RecoverResponse,
    type SettingsResponse,
    settingsSchema,
} from "../../../../../shared/types/account.ts";
import { loadoutSchema } from "../../../../../shared/types/api.ts";
import {
    type ClaimResponse,
    claimSchema,
    type HistoryResponse,
    type WalletResponse,
} from "../../../../../shared/types/economy.ts";
import { type ProfileResponse, type UsernameResponse } from "../../../../../shared/types/user.ts";
import loadout, { ItemStatus } from "../../../../../shared/utils/loadout.ts";
import { Config } from "../../../config.ts";
import { validateUserName } from "../../../utils/badWords.ts";
import { HTTPRateLimit } from "../../../utils/rateLimit.ts";
import { atThisComputer } from "../../apiHelpers.ts";
import { server } from "../../apiServer.ts";
import {
    authMiddleware,
    databaseEnabledMiddleware,
    rateLimitMiddleware,
    validateParams,
} from "../../auth/middleware.ts";
import { BusyError, checkPassword, hashPassword, hashRecoveryCode, newRecoveryCode } from "../../auth/password.ts";
import { db } from "../../db/index.ts";
import {
    itemsTable,
    matchDataTable,
    sessionTable,
    userPasswordTable,
    userSettingsTable,
    usersTable,
} from "../../db/schema.ts";
import { countFreshSales } from "../../economy/market.ts";
import { claimRewards, getHistory, getWallet } from "../../economy/wallet.ts";
import type { Context } from "../../index.ts";
import {
    getTimeUntilNextUsernameChange,
    isReservedName,
    isUniqueViolation,
    logoutUser,
    sanitizeSlug,
} from "./auth/authUtils.ts";
import { isOwnersAccount } from "./auth/password.ts";
import { MarketRouter } from "./MarketRouter.ts";
import { PassRouter } from "./PassRouter.ts";

/** guesses at the current password, by somebody who found an open game */
const passwordGuesses = new HTTPRateLimit(8, 60 * 1000);

export const UserRouter = new Hono<Context>()
    .use(databaseEnabledMiddleware)
    .use(rateLimitMiddleware(120, 60 * 1000))
    .use(authMiddleware)
    .route("/", PassRouter)
    .route("/", MarketRouter)
    .post("/profile", async (c) => {
        const user = c.get("user")!;

        const {
            loadout: savedLoadout,
            slug,
            linked,
            username,
            usernameSet,
            lastUsernameChangeTime,
            banned,
            banReason,
        } = user;

        if (banned) {
            const session = c.get("session")!;
            await logoutUser(c, session.id);

            return c.json<ProfileResponse>({
                banned: true,
                reason: banReason,
            });
        }

        const timeUntilNextChange = getTimeUntilNextUsernameChange(lastUsernameChangeTime);

        const password = await db.query.userPasswordTable.findFirst({
            where: eq(userPasswordTable.userId, user.id),
            columns: { userId: true },
        });

        const defaultUnlockItems = UnlockDefs["unlock_default"].unlocks;

        const items = await db
            .select({
                type: itemsTable.type,
                timeAcquired: itemsTable.timeAcquired,
                source: itemsTable.source,
                status: itemsTable.status,
            })
            .from(itemsTable)
            .where(
                and(
                    eq(itemsTable.userId, user.id),
                    notInArray(itemsTable.type, defaultUnlockItems),
                ),
            );

        // the owner at home needs no key for the admin menu
        const ownerKey = isOwnersAccount(user.authId) && atThisComputer(c) && Config.secrets.SURVEV_OWNER_KEY;

        return c.json<ProfileResponse>(
            {
                success: true,
                profile: {
                    slug,
                    linked,
                    username,
                    usernameSet,
                    usernameChangeTime: timeUntilNextChange,
                    hasPassword: !!password,
                },
                loadout: loadout.validate(savedLoadout),
                items: items,
                wallet: await getWallet(user.id),
                sold: await countFreshSales(user.id),
                ...ownerKey && { ownerKey },
            },
            200,
        );
    })
    .post("/wallet", async (c) => {
        return c.json<WalletResponse>({ success: true, wallet: await getWallet(c.get("user")!.id) }, 200);
    })
    .post("/coin_history", async (c) => {
        return c.json<HistoryResponse>({ success: true, entries: await getHistory(c.get("user")!.id) }, 200);
    })
    .post("/claim_rewards", validateParams(claimSchema), async (c) => {
        const { id } = c.get("user")!;
        const sum = await claimRewards(id, c.req.valid("json").codes);
        return c.json<ClaimResponse>({ success: true, ...sum, wallet: await getWallet(id) }, 200);
    })
    .post(
        "/username",
        validateParams(
            z.object({
                username: z.string().trim().min(1).max(Constants.PlayerNameMaxLen),
            }),
            { result: "invalid" } satisfies UsernameResponse,
        ),
        async (c) => {
            const user = c.get("user")!;
            const { username } = c.req.valid("json");
            const timeUntilNextChange = getTimeUntilNextUsernameChange(
                user.lastUsernameChangeTime,
            );

            if (timeUntilNextChange > 0) {
                return c.json<UsernameResponse>({ result: "change_time_not_expired" }, 200);
            }

            const { validName, originalWasInvalid } = validateUserName(username);

            if (originalWasInvalid) {
                return c.json<UsernameResponse>({ result: "invalid" }, 200);
            }

            const slug = sanitizeSlug(validName);

            const slugTaken = await db.query.usersTable.findFirst({
                where: and(eq(usersTable.slug, slug), ne(usersTable.id, user.id)),
                columns: {
                    id: true,
                },
            });

            if (slugTaken || (isReservedName(validName) && loginName(user.username) !== loginName(validName))) {
                return c.json<UsernameResponse>({ result: "taken" }, 200);
            }

            try {
                await db.transaction(async (tx) => {
                    await tx
                        .update(usersTable)
                        .set({
                            username: validName,
                            slug: slug,
                            usernameSet: true,
                            lastUsernameChangeTime: new Date(),
                        })
                        .where(eq(usersTable.id, user.id));
                    // it is the name they sign in with from now on
                    await tx
                        .update(userPasswordTable)
                        .set({ login: loginName(validName) })
                        .where(eq(userPasswordTable.userId, user.id));
                });
            } catch (err) {
                if (isUniqueViolation(err)) {
                    return c.json<UsernameResponse>({ result: "taken" }, 200);
                }
                server.logger.error("/api/username: Error updating username", err);
                return c.json<UsernameResponse>({ result: "failed" }, 500);
            }

            return c.json<UsernameResponse>({ result: "success" }, 200);
        },
    )
    .post("/loadout", validateParams(z.object({ loadout: loadoutSchema })), async (c) => {
        const user = c.get("user")!;
        const { loadout: userLoadout } = c.req.valid("json");

        const validatedLoadout = await db.transaction(async (tx) => {
            // (somebody may be buying one of these items from them just now: one after the other)
            await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, user.id)).for("update");
            const items = await tx
                .select({ type: itemsTable.type })
                .from(itemsTable)
                .where(eq(itemsTable.userId, user.id));
            const validated = loadout.validateWithAvailableItems(userLoadout, items);
            await tx.update(usersTable).set({ loadout: validated }).where(eq(usersTable.id, user.id));
            return validated;
        });

        return c.json(
            {
                loadout: validatedLoadout,
            },
            200,
        );
    })
    .post("/settings", async (c) => {
        const user = c.get("user")!;
        const saved = await db.query.userSettingsTable.findFirst({ where: eq(userSettingsTable.userId, user.id) });
        return c.json<SettingsResponse>({ settings: saved?.data ?? null, rev: saved?.rev ?? 0 }, 200);
    })
    .post("/save_settings", validateParams(z.object({ settings: settingsSchema })), async (c) => {
        const user = c.get("user")!;
        const { settings } = c.req.valid("json");

        const [saved] = await db
            .insert(userSettingsTable)
            .values({ userId: user.id, data: settings })
            .onConflictDoUpdate({
                target: userSettingsTable.userId,
                set: { data: settings, rev: sql`${userSettingsTable.rev} + 1`, updatedAt: new Date() },
            })
            .returning({ rev: userSettingsTable.rev });

        return c.json({ rev: saved.rev }, 200);
    })
    .post(
        "/change_password",
        validateParams(z.object({
            current: z.string().max(AccountRules.maxPassword),
            password: z.string().max(AccountRules.maxPassword * 2),
        })),
        async (c) => {
            const user = c.get("user")!;
            const session = c.get("session")!;
            const { current, password } = c.req.valid("json");

            const saved = await db.query.userPasswordTable.findFirst({ where: eq(userPasswordTable.userId, user.id) });
            if (!saved) return c.json<ChangePasswordResponse>({ error: "no_password" }, 400);
            if (passwordGuesses.isRateLimited(user.id)) {
                return c.json<ChangePasswordResponse>({ error: "rate_limited" }, 429);
            }
            const problem = passwordProblem(password, user.username);
            if (problem) return c.json<ChangePasswordResponse>({ error: problem }, 400);

            try {
                if (!await checkPassword(current, saved.hash)) {
                    return c.json<ChangePasswordResponse>({ error: "wrong_password" }, 400);
                }
                await db
                    .update(userPasswordTable)
                    .set({ hash: await hashPassword(password), changedAt: new Date() })
                    .where(eq(userPasswordTable.userId, user.id));
            } catch (err) {
                if (err instanceof BusyError) return c.json<ChangePasswordResponse>({ error: "busy" }, 503);
                throw err;
            }
            // everywhere else they have to sign in again
            await db
                .delete(sessionTable)
                .where(and(eq(sessionTable.userId, user.id), ne(sessionTable.id, session.id)));
            return c.json<ChangePasswordResponse>({ success: true }, 200);
        },
    )
    .post(
        "/new_recovery_code",
        validateParams(z.object({ current: z.string().max(AccountRules.maxPassword) })),
        async (c) => {
            const user = c.get("user")!;
            const { current } = c.req.valid("json");
            const saved = await db.query.userPasswordTable.findFirst({ where: eq(userPasswordTable.userId, user.id) });
            if (!saved) return c.json<RecoverResponse>({ error: "invalid_login" }, 400);
            if (passwordGuesses.isRateLimited(user.id)) return c.json<RecoverResponse>({ error: "rate_limited" }, 429);
            try {
                if (!await checkPassword(current, saved.hash)) {
                    return c.json<RecoverResponse>({ error: "invalid_login" }, 400);
                }
            } catch (err) {
                if (err instanceof BusyError) return c.json<RecoverResponse>({ error: "busy" }, 503);
                throw err;
            }
            const recoveryCode = newRecoveryCode();
            await db
                .update(userPasswordTable)
                .set({ recoveryHash: hashRecoveryCode(recoveryCode) })
                .where(eq(userPasswordTable.userId, user.id));
            return c.json<RecoverResponse>({ success: true, recoveryCode }, 200);
        },
    )
    .post("/logout", async (c) => {
        const session = c.get("session")!;

        await logoutUser(c, session.id);

        return c.json({}, 200);
    })
    .post("/delete", async (c) => {
        const user = c.get("user")!;
        const session = c.get("session")!;

        // logout out the user
        await logoutUser(c, session.id);

        // delete the account
        await db.delete(usersTable).where(eq(usersTable.id, user.id));

        // remove reference to the user from match data
        await db
            .update(matchDataTable)
            .set({ userId: null })
            .where(eq(matchDataTable.userId, user.id));

        return c.json({}, 200);
    })
    .post(
        "/set_item_status",
        validateParams(z.object({
            status: z.enum(ItemStatus),
            itemTypes: z.array(z.string()).max(50),
        })),
        async (c) => {
            const user = c.get("user")!;
            const { itemTypes, status } = c.req.valid("json");

            await db
                .update(itemsTable)
                .set({
                    status: status,
                })
                .where(and(eq(itemsTable.userId, user.id), inArray(itemsTable.type, itemTypes)));

            return c.json({}, 200);
        },
    )
    .post("/reset_stats", async (c) => {
        const user = c.get("user")!;

        await db
            .update(matchDataTable)
            .set({ userId: null })
            .where(eq(matchDataTable.userId, user.id));

        return c.json({}, 200);
    });

export type UserRouterApp = typeof UserRouter;
