import { sql } from "drizzle-orm";
import {
    bigint,
    boolean,
    check,
    index,
    integer,
    json,
    jsonb,
    pgTable,
    primaryKey,
    serial,
    text,
    timestamp,
    uniqueIndex,
    uuid,
} from "drizzle-orm/pg-core";
import { TeamMode } from "../../../../shared/gameConfig.ts";
import type { SyncedSettings } from "../../../../shared/types/account.ts";
import { ItemStatus, type Loadout, loadout } from "../../../../shared/utils/loadout.ts";

export const sessionTable = pgTable("session", {
    id: text("id").primaryKey(),
    userId: text("user_id")
        .notNull()
        .references(() => usersTable.id, {
            onDelete: "cascade",
            onUpdate: "cascade",
        }),
    expiresAt: timestamp("expires_at").notNull(),
});

export type SessionTableSelect = typeof sessionTable.$inferSelect;

export const usersTable = pgTable("users", {
    id: text("id").notNull().primaryKey(),
    authId: text("auth_id").notNull(),
    slug: text("slug").notNull().unique(),
    banned: boolean("banned").notNull().default(false),
    banReason: text("ban_reason").notNull().default(""),
    bannedBy: text("banned_by").notNull().default(""),
    username: text("username").notNull().default(""),
    usernameSet: boolean("username_set").notNull().default(false),
    userCreated: timestamp("user_created", { withTimezone: true }).notNull().defaultNow(),
    lastUsernameChangeTime: timestamp("last_username_change_time"),
    linked: boolean("linked").notNull().default(false),
    linkedGoogle: boolean("linked_google").notNull().default(false),
    linkedDiscord: boolean("linked_discord").notNull().default(false),
    loadout: json("loadout")
        .notNull()
        .default(loadout.validate({} as Loadout))
        .$type<Loadout>(),
});

export type UsersTableInsert = typeof usersTable.$inferInsert;
export type UsersTableSelect = typeof usersTable.$inferSelect;

/** accounts made with a name and a password */
export const userPasswordTable = pgTable("user_password", {
    userId: text("user_id")
        .primaryKey()
        .references(() => usersTable.id, {
            onDelete: "cascade",
            onUpdate: "cascade",
        }),
    /** the name they sign in with, in lower case */
    login: text("login").notNull().unique(),
    /** see auth/password.ts */
    hash: text("hash").notNull(),
    recoveryHash: text("recovery_hash").notNull(),
    changedAt: timestamp("changed_at", { withTimezone: true }).notNull().defaultNow(),
});

/** settings, key binds and the like: they follow a player to every device */
export const userSettingsTable = pgTable("user_settings", {
    userId: text("user_id")
        .primaryKey()
        .references(() => usersTable.id, {
            onDelete: "cascade",
            onUpdate: "cascade",
        }),
    data: json("data").notNull().$type<SyncedSettings>(),
    rev: integer("rev").notNull().default(1),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const itemsTable = pgTable(
    "items",
    {
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        type: text("type").notNull(),
        timeAcquired: bigint("time_acquired", { mode: "number" }).notNull(),
        source: text("source").notNull().default("unlock_new_account"),
        status: integer("status").notNull().default(ItemStatus.New),
    },
    (table) => [uniqueIndex("uq_items_user_type").on(table.userId, table.type)],
);

/** coins and aura (economy/wallet.ts is the only one who changes them) */
export const userWalletTable = pgTable(
    "user_wallet",
    {
        userId: text("user_id")
            .primaryKey()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        coins: integer("coins").notNull().default(0),
        aura: integer("aura").notNull().default(0),
        /** the most they ever had: a rank once reached stays */
        bestAura: integer("best_aura").notNull().default(0),
        /** what matches paid on this day, as they get less after a while */
        day: text("day").notNull().default(""),
        dayCoins: integer("day_coins").notNull().default(0),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        check("wallet_coins", sql`${table.coins} >= 0`),
        check("wallet_aura", sql`${table.aura} >= 0`),
    ],
);

/** where every coin came from and went */
export const coinLedgerTable = pgTable(
    "coin_ledger",
    {
        id: serial("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        amount: integer("amount").notNull(),
        /** what was in the wallet after it */
        balance: integer("balance").notNull(),
        reason: text("reason").notNull(),
        item: text("item").notNull().default(""),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [index("idx_coin_ledger_user").on(table.userId, table.id)],
);

/** what each match paid each player: once, and guests can sign up for theirs later */
export const matchRewardsTable = pgTable(
    "match_rewards",
    {
        /** the player's game knows it too */
        code: text("code").primaryKey(),
        /** nobody yet: a guest's */
        userId: text("user_id")
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        gameId: text("game_id").notNull(),
        coins: integer("coins").notNull(),
        aura: integer("aura").notNull(),
        xp: integer("xp").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex("uq_match_rewards_user_game").on(table.userId, table.gameId),
        index("idx_match_rewards_created").on(table.createdAt),
    ],
);

/** what players sell each other. An item stays with its seller until somebody buys it */
export const marketOffersTable = pgTable(
    "market_offers",
    {
        id: serial("id").primaryKey(),
        sellerId: text("seller_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        item: text("item").notNull(),
        price: integer("price").notNull(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        uniqueIndex("uq_market_offers_seller_item").on(table.sellerId, table.item),
        index("idx_market_offers_item").on(table.item, table.price),
        check("market_offers_price", sql`${table.price} > 0`),
    ],
);

/** what was sold, and for how much */
export const marketSalesTable = pgTable(
    "market_sales",
    {
        id: serial("id").primaryKey(),
        item: text("item").notNull(),
        price: integer("price").notNull(),
        /** the part of the price that the market kept */
        fee: integer("fee").notNull(),
        sellerId: text("seller_id").references(() => usersTable.id, { onDelete: "set null", onUpdate: "cascade" }),
        buyerId: text("buyer_id").references(() => usersTable.id, { onDelete: "set null", onUpdate: "cascade" }),
        /** the seller has not looked since */
        fresh: boolean("fresh").notNull().default(true),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_market_sales_item").on(table.item, table.id),
        index("idx_market_sales_seller").on(table.sellerId, table.id),
    ],
);

export const userPassTable = pgTable(
    "user_pass",
    {
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        passType: text("pass_type").notNull().default("pass_survivr1"),
        totalXp: integer("total_xp").notNull().default(0),
        unlocks: json("unlocks").notNull().default({}).$type<Record<string, boolean>>(),
        newItems: boolean("new_items").notNull().default(false),
        /** they have bought it, so the second row of rewards is theirs too */
        premium: boolean("premium").notNull().default(false),
        /** the keys of the rewards they have taken (shared/utils/passUtil.ts) */
        claimed: jsonb("claimed").notNull().default([]).$type<string[]>(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [uniqueIndex("user_pass_user_type").on(table.userId, table.passType)],
);

export type UserPassTableSelect = typeof userPassTable.$inferSelect;

/** what somebody paid for with money (server/src/api/economy/payments.ts) */
export const purchasesTable = pgTable(
    "purchases",
    {
        /** the payment provider's name for it: however often they tell us, it only counts once */
        id: text("id").primaryKey(),
        provider: text("provider").notNull(),
        // (somebody may delete their account, but not what the books say)
        userId: text("user_id").references(() => usersTable.id, { onDelete: "set null", onUpdate: "cascade" }),
        /** the pass it was for */
        product: text("product").notNull(),
        /** in cents */
        amount: integer("amount").notNull(),
        currency: text("currency").notNull(),
        /** what a refund goes by */
        payment: text("payment").notNull().default(""),
        state: text("state").notNull().default("paid").$type<"paid" | "refunded">(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    },
    (table) => [
        index("idx_purchases_user").on(table.userId),
        index("idx_purchases_payment").on(table.payment),
    ],
);

export const userQuestTable = pgTable(
    "user_quest",
    {
        id: serial("id").primaryKey(),
        userId: text("user_id")
            .notNull()
            .references(() => usersTable.id, {
                onDelete: "cascade",
                onUpdate: "cascade",
            }),
        idx: integer("idx").notNull(),
        questType: text("quest_type").notNull(),
        progress: integer("progress").notNull().default(0),
        target: integer("target").notNull(),
        complete: boolean("complete").notNull().default(false),
        rerolled: boolean("rerolled").notNull().default(false),
        timeAcquired: bigint("time_acquired", { mode: "number" }).notNull(),
        nextRefreshAt: bigint("next_refresh_at", { mode: "number" }).notNull(),
    },
    (table) => [uniqueIndex("user_quest_user_idx").on(table.userId, table.idx)],
);

export type UserQuestTableSelect = typeof userQuestTable.$inferSelect;

export const matchDataTable = pgTable(
    "match_data",
    {
        userId: text("user_id").default(""),
        userBanned: boolean("user_banned").default(false),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        region: text("region").notNull(),
        mapId: integer("map_id").notNull(),
        gameId: uuid("game_id").notNull(),
        mapSeed: bigint("map_seed", { mode: "number" }).notNull(),
        username: text("username").notNull(),
        playerId: integer("player_id").notNull(),
        teamMode: integer("team_mode").$type<TeamMode>().notNull(),
        teamCount: integer("team_count").notNull(),
        teamTotal: integer("team_total").notNull(),
        teamId: integer("team_id").notNull(),
        timeAlive: integer("time_alive").notNull(),
        rank: integer("rank").notNull(),
        died: boolean("died").notNull(),
        kills: integer("kills").notNull(),
        teamKills: integer("team_kills").notNull().default(0),
        damageDealt: integer("damage_dealt").notNull(),
        damageTaken: integer("damage_taken").notNull(),
        killerId: integer("killer_id").notNull(),
        killedIds: integer("killed_ids").array().notNull(),
        role: text("role").notNull().default(""),
    },
    (table) => [
        index("idx_match_data_user_stats").on(
            table.userId,
            table.teamMode,
            table.rank,
            table.kills,
            table.damageDealt,
            table.timeAlive,
        ),
        index("idx_game_id").on(table.gameId),
        index("idx_user_id").on(table.userId),
        index("idx_match_data_team_query").on(
            table.teamMode,
            table.mapId,
            table.createdAt,
            table.gameId,
            table.teamId,
            table.region,
            table.kills,
        ),
        primaryKey({ columns: [table.gameId, table.playerId] }),
    ],
);

export type MatchDataTable = typeof matchDataTable.$inferInsert;

//
// LOGS
//
export const ipLogsTable = pgTable(
    "ip_logs",
    {
        id: serial().primaryKey(),
        createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
        region: text("region").notNull(),
        gameId: text("game_id").notNull(),
        mapId: integer("map_id").notNull(),
        username: text("username").notNull(),
        userId: text("user_id").default(""),
        encodedIp: text("encoded_ip").notNull(),
        teamMode: integer("team_mode").$type<TeamMode>().notNull().default(TeamMode.Solo),
        ip: text("ip").notNull(),
        // also store the IP that was used in api/find_game...
        // since one could exploit that to never get banned
        // by requesting it with a different IP than the in-game one
        findGameIp: text("find_game_ip").notNull(),
        findGameEncodedIp: text("find_game_encoded_ip").notNull(),
    },
    (table) => [index("name_created_at_idx").on(table.username, table.createdAt)],
);

export type IpLogsTable = typeof ipLogsTable.$inferSelect;

export const bannedIpsTable = pgTable("banned_ips", {
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    expiresIn: timestamp("expires_in").notNull(),
    encodedIp: text("encoded_ip").notNull().primaryKey(),
    permanent: boolean("permanent").notNull().default(false),
    reason: text("reason").notNull().default(""),
    bannedBy: text("banned_by").notNull().default("admin"),
});
