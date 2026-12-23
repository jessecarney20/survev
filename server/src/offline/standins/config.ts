import type { ConfigType } from "../../../../configType.ts";

//
// Stands in for server/src/config.ts in the version without a server, which has
// no settings file to read. Only what a match looks at is here.
//

export const Config = {
    gameServer: { thisRegion: "local" },
    gameTps: 100,
    netSyncTps: 33,
    logging: { logDate: false, infoLogs: false, debugLogs: false, warnLogs: true, errorLogs: true },
    uniqueInGameNames: false,
    rateLimitsEnabled: false,
    // (the start scripts' key: it opens nothing but the menu of your own match)
    secrets: { SURVEV_OWNER_KEY: "admin123" },
    botLobbies: { enabled: true, botCount: 50, difficulty: "easy" },
    debug: { spawnMode: "default", allowBots: false, allowEditMsg: false, allowMockAccount: false },
    defaultItems: {},
    // (rolldown.offline.config.ts puts in the season that the owner has chosen)
    passType: process.env.PASS_TYPE,
    payments: { passPrice: 0, currency: "usd", testCheckout: true },
} as Partial<ConfigType> as ConfigType;
