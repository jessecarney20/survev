//
// Sets up survev-config.hjson for playing on your own computer:
// holiday map, bot lobbies, no database, and the settings that let one
// Cloudflare tunnel link share the game. Keeps anything you already set.
//
import hjson from "hjson";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

const configPath = path.join(import.meta.dirname, "..", "survev-config.hjson");

let config: Record<string, any> = {};
if (fs.existsSync(configPath)) {
    config = hjson.parse(fs.readFileSync(configPath, "utf8"));
}

config.secrets ??= {};
config.secrets.SURVEV_API_KEY ??= randomBytes(64).toString("base64");
config.secrets.SURVEV_IP_SECRET ??= randomBytes(32).toString("base64");
// unlocks the admin menu; keep it private
config.secrets.SURVEV_OWNER_KEY ??= randomBytes(9).toString("base64url");
// a .bat file can choose the key, e.g. set SURVEV_OWNER_KEY=mykey
if (process.env.SURVEV_OWNER_KEY) config.secrets.SURVEV_OWNER_KEY = process.env.SURVEV_OWNER_KEY;

// built-in database (a folder in user-data/), so accounts work without installing PostgreSQL
if (!config.database || (config.database.enabled === false && !config.database.host)) {
    config.database = { enabled: true, embedded: true };
}
// sign in with username and password; this account owns every skin
config.localAccounts ??= [{ username: "admin", password: "admin123", unlockAll: true }];
// players make their own accounts with a name and a password
config.accounts ??= { signUp: true };
// the battle pass is free to buy here, to try it: with a Stripe key it costs money (PLAY_WITH_BOTS.md)
config.payments ??= { testCheckout: true };
// between two matches: the game's own ads until there is an account at Google (PLAY_WITH_BOTS.md)
config.ads ??= { enabled: true, googleClient: "", googleTest: true, own: [] };
// friends joining through the Cloudflare link all come from the same address
config.rateLimitsEnabled ??= false;
config.clientTheme ??= "holiday";
config.botLobbies ??= { enabled: true, botCount: 50 };
// older setups used 24 bots; fill the map more
if (config.botLobbies.botCount === 24) config.botLobbies.botCount = 50;
// (the start screen shows the maps and their team sizes in this order)
if (!config.modes?.some((m: { mapName: string }) => m.mapName === "northpole")) {
    config.modes = [
        { mapName: "prismfall", teamMode: 1, enabled: true },
        { mapName: "northpole", teamMode: 1, enabled: true },
        { mapName: "prismfall", teamMode: 4, enabled: true },
    ];
}
// all three maps: Prismfall solo and squads, the original holiday map, the North Pole
if (config.modes.every((m: { mapName: string }) => ["prismfall", "northpole", "holiday"].includes(m.mapName))) {
    config.modes = [
        { mapName: "prismfall", teamMode: 1, enabled: true },
        { mapName: "prismfall", teamMode: 4, enabled: true },
        { mapName: "holiday", teamMode: 1, enabled: true },
        { mapName: "northpole", teamMode: 1, enabled: true },
    ];
}
config.vite ??= {};
config.vite.allowedHosts ??= [".trycloudflare.com"];
config.regions ??= {};
config.regions.local ??= {
    https: false,
    address: "127.0.0.1:8001",
    l10n: "index-local",
    sameOrigin: true,
};

fs.writeFileSync(configPath, hjson.stringify(config, { bracesSameLine: true }));
console.log(`Ready: ${configPath}`);
console.log("Open http://127.0.0.1:3000 once the servers start.");
console.log(`Admin menu: press the crown on the start screen, or F8. Its key: ${config.secrets.SURVEV_OWNER_KEY}`);
