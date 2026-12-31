import { and, eq, inArray, sql } from "drizzle-orm";
import type { Context } from "hono";
import { isIP } from "node:net";
import { db } from "../api/db/index.ts";
import { userQuestTable, usersTable } from "../api/db/schema.ts";
import { Config } from "../config.ts";
import type { FindGamePrivateBody } from "../utils/types.ts";

export function getHonoIp(c: Context, proxyHeader?: string): string | undefined {
    const ip = proxyHeader
        ? c.req.header(proxyHeader)
        : c.env?.incoming?.socket?.remoteAddress;

    if (!ip || isIP(ip) == 0) return undefined;
    if (ip.includes("::ffff:")) return ip.split("::ffff:")[1];
    return ip;
}

const THIS_COMPUTER = /^(?:localhost|127(?:\.\d{1,3}){3}|\[?::1\]?)$/;
/** what a shared link or a web server in between adds: where somebody really comes from */
const PASSED_ON = ["cf-connecting-ip", "x-forwarded-for", "x-real-ip", "forwarded"];

/**
 * Do they sit at the very computer that the game runs on, with the page open there? Only `pnpm play` runs it on
 * somebody's own computer, and says so (SURVEV_OWN_COMPUTER).
 */
export function atThisComputer(c: Context): boolean {
    const origin = c.req.header("origin") ?? "";
    return !!process.env.SURVEV_OWN_COMPUTER
        // (open to the whole network? Then everybody in it comes through the page's server on this computer)
        && THIS_COMPUTER.test(Config.vite.host)
        && THIS_COMPUTER.test(getHonoIp(c) ?? "")
        && !PASSED_ON.some((name) => c.req.header(name))
        && URL.canParse(origin) && THIS_COMPUTER.test(new URL(origin).hostname);
}

export async function verifyTurnsStile(token: string, ip: string): Promise<boolean> {
    const url = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
    const result = await fetch(url, {
        body: JSON.stringify({
            secret: Config.secrets.TURNSTILE_SECRET_KEY,
            response: token,
            remoteip: ip,
        }),
        method: "POST",
        headers: {
            "Content-Type": "application/json",
        },
    });

    const outcome = await result.json();

    if (!outcome.success) {
        return false;
    }
    return true;
}

export async function getFindGamePlayerData(
    players: Pick<FindGamePrivateBody["playerData"][number], "joinToken" | "userId" | "ip">[],
): Promise<FindGamePrivateBody["playerData"]> {
    const userIds = [
        ...new Set(players.map((p) => p.userId).filter((id) => id !== null)),
    ];

    let accountData: Record<
        string,
        {
            loadout: FindGamePrivateBody["playerData"][0]["loadout"];
            quests: FindGamePrivateBody["playerData"][0]["quests"];
        }
    > = {};

    if (userIds.length) {
        const query = await db
            .select({
                userId: usersTable.id,
                loadout: usersTable.loadout,
                quests: sql<
                    string[]
                >`array_agg(${userQuestTable.questType}) filter (where ${userQuestTable.questType} is not null)`,
            })
            .from(usersTable)
            .leftJoin(userQuestTable, and(eq(userQuestTable.userId, usersTable.id)))
            .where(inArray(usersTable.id, userIds))
            .groupBy(usersTable.id);

        accountData = Object.fromEntries(query.map((r) => [r.userId, r]));
    }

    return players.map(({ joinToken, userId, ip }) => ({
        joinToken,
        userId,
        ip,
        loadout: userId ? accountData[userId]?.loadout : undefined,
        quests: userId ? (accountData[userId]?.quests ?? []) : [],
    }));
}
