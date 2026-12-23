import { drizzle as drizzlePostgres, type NodePgDatabase } from "drizzle-orm/node-postgres";
import { drizzle as drizzlePglite } from "drizzle-orm/pglite";
import { migrate } from "drizzle-orm/pglite/migrator";
import fs from "node:fs";
import path from "node:path";
import pg from "pg";
import { Config } from "../../config.ts";
import { server } from "../apiServer.ts";
import { DatabaseInUse, EmbeddedDatabase } from "./embedded.ts";
import * as schema from "./schema.ts";

type Database = NodePgDatabase<typeof schema>;

let embedded: EmbeddedDatabase | undefined;

function createPostgresDb(): Database {
    const poolConnection = new pg.Pool({
        ...Config.database,
        idleTimeoutMillis: 60 * 1000,
    });

    poolConnection.on("connect", () => {
        server.logger.info("Connected to database");
    });

    poolConnection.on("error", (err) => {
        server.logger.error("pg pool error:", err);
    });

    return drizzlePostgres({
        client: poolConnection,
        schema,
    });
}

/** The repository root, found from this file in both the source and the built server. */
function findRepoRoot() {
    let dir = import.meta.dirname;
    while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
        const parent = path.dirname(dir);
        if (parent === dir) return process.cwd();
        dir = parent;
    }
    return dir;
}

/**
 * Embedded PostgreSQL (PGlite) stored in a folder, so accounts work
 * without installing a database server. Tables are created and updated
 * from the same migrations a normal PostgreSQL server uses.
 */
async function createEmbeddedDb(): Promise<Database> {
    const root = findRepoRoot();
    // (another folder to try things out, without touching the players' accounts)
    const chosen = process.env.SURVEV_DATABASE_DIR || Config.database.embeddedDir;
    const dataDir = path.resolve(root, chosen ?? "user-data/database");

    try {
        embedded = await EmbeddedDatabase.open(dataDir, server.logger, () => {
            server.logger.error("Another server has taken over the players' accounts: stopping.");
            process.exit(1);
        });
    } catch (err) {
        if (!(err instanceof DatabaseInUse)) throw err;
        server.logger.error(err.message);
        process.exit(1);
    }
    // (before an update of the game changes anything in there)
    await copyDatabase();

    const embeddedDb = drizzlePglite({ client: embedded.client, schema });

    await migrate(embeddedDb, {
        migrationsFolder: path.join(root, "server", "src", "api", "db", "drizzle"),
    });
    server.logger.info(`Using embedded database at ${dataDir}`);

    // both drivers expose the same query builder
    return embeddedDb as unknown as Database;
}

/** Puts a copy of the embedded database aside, if the newest is old. */
export async function copyDatabase() {
    try {
        await embedded?.copy();
    } catch (err) {
        server.logger.error("Failed to put a copy of the players' accounts aside:", err);
    }
}

/** Before the server stops. */
export async function closeDatabase() {
    await embedded?.close();
}

export const db: Database = Config.database.enabled && Config.database.embedded
    ? await createEmbeddedDb()
    : createPostgresDb();
