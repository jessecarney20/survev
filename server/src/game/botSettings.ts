import hjson from "hjson";
import fs from "node:fs";
import path from "node:path";
import { configFileName } from "../../../config.ts";
import { Config } from "../config.ts";

//
// The bots-per-match setting from the owner menu is saved in survev-config.hjson
// and read whenever a match is created, so every game process sees the latest value.
//

function configPath() {
    let dir = import.meta.dirname;
    while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
        const parent = path.dirname(dir);
        if (parent === dir) return path.join(process.cwd(), configFileName);
        dir = parent;
    }
    return path.join(dir, configFileName);
}

export function readBotSettings(): { enabled: boolean; botCount: number } {
    try {
        const file = hjson.parse(fs.readFileSync(configPath(), "utf8"));
        const lobbies = file?.botLobbies;
        if (lobbies && typeof lobbies.botCount === "number") {
            return { enabled: lobbies.enabled !== false, botCount: lobbies.botCount };
        }
    } catch {
        // fall back to the settings loaded at startup
    }
    return { enabled: Config.botLobbies.enabled, botCount: Config.botLobbies.botCount };
}

export function saveBotCount(botCount: number) {
    const count = Math.max(0, Math.min(79, Math.floor(botCount)));
    Config.botLobbies.botCount = count;
    Config.botLobbies.enabled = count > 0;
    try {
        const file = configPath();
        const current = fs.existsSync(file) ? hjson.parse(fs.readFileSync(file, "utf8")) : {};
        current.botLobbies = { ...current.botLobbies, enabled: count > 0, botCount: count };
        fs.writeFileSync(file, hjson.stringify(current, { bracesSameLine: true }));
    } catch (err) {
        console.error("Failed saving the bot setting", err);
    }
}
