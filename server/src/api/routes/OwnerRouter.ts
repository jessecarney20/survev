import { type Context as AnyContext, Hono } from "hono";
import z from "zod";
import { BOT_DIFFICULTIES } from "../../../../shared/net/editMsg.ts";
import type { OwnerBotsResponse } from "../../../../shared/types/api.ts";
import type { WalletResponse } from "../../../../shared/types/economy.ts";
import { Config } from "../../config.ts";
import { readBotSettings, saveBotCount, saveBotDifficulty } from "../../game/botSettings.ts";
import { isOwnerKey } from "../../game/ownerAuth.ts";
import { getHonoIp } from "../apiHelpers.ts";
import { authMiddleware, databaseEnabledMiddleware, validateParams } from "../auth/middleware.ts";
import { Guesses } from "../auth/password.ts";
import { db } from "../db/index.ts";
import { addCoins, getWallet } from "../economy/wallet.ts";
import type { Context } from "../index.ts";

//
// The admin menu on the start screen: what it can do without being in a match. (In one, its
// orders go along with the EditMsg.) Whoever has the owner key may do it, like there.
//

const guesses = new Guesses();
const KEY = "owner key";
const key = z.string().max(64);

/** the answer for whoever does not have the key. After a few wrong ones they have to wait */
function refusal(c: AnyContext, key: string) {
    const ip = getHonoIp(c, Config.apiServer.proxyIPHeader) ?? "";
    if (guesses.tooMany(KEY, ip)) return c.json({ success: false as const, error: "rate_limited" }, 429);
    if (isOwnerKey(key)) {
        guesses.right(KEY, ip);
        return;
    }
    guesses.wrong(KEY, ip);
    return c.json({ success: false as const, error: "wrong_key" }, 403);
}

export const OwnerRouter = new Hono<Context>()
    /** changes how the bots of the next matches are, if it says so, and tells how they are */
    .post(
        "/bots",
        validateParams(z.object({
            key,
            botCount: z.number().int().min(0).max(79).optional(),
            difficulty: z.enum(BOT_DIFFICULTIES).optional(),
        })),
        (c) => {
            const body = c.req.valid("json");
            const no = refusal(c, body.key);
            if (no) return no;
            if (body.botCount !== undefined) saveBotCount(body.botCount);
            if (body.difficulty) saveBotDifficulty(body.difficulty);
            const { enabled, botCount, difficulty } = readBotSettings();
            return c.json<OwnerBotsResponse>({ success: true, botCount: enabled ? botCount : 0, difficulty }, 200);
        },
    )
    /** for the market, to whoever is signed in */
    .post(
        "/coins",
        databaseEnabledMiddleware,
        authMiddleware,
        validateParams(z.object({ key, coins: z.number().int().min(1).max(10_000) })),
        async (c) => {
            const body = c.req.valid("json");
            const no = refusal(c, body.key);
            if (no) return no;
            const { id } = c.get("user")!;
            await db.transaction((tx) => addCoins(tx, id, body.coins, "owner"));
            return c.json<WalletResponse>({ success: true, wallet: await getWallet(id) }, 200);
        },
    );
