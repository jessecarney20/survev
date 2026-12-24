import hjson from "hjson";
import fs from "node:fs";
import path from "node:path";
import { configFileName } from "../../../config.ts";
import { BOT_DIFFICULTIES, type BotDifficulty } from "../../../shared/net/editMsg.ts";
import { Config } from "../config.ts";

//
// The bot settings from the owner menu (bots per match, difficulty) are saved in
// survev-config.hjson and read whenever a match is created, so every game process
// sees the latest values.
//

export interface BotSettings {
    enabled: boolean;
    botCount: number;
    difficulty: BotDifficulty;
}

function configPath() {
    let dir = import.meta.dirname;
    while (!fs.existsSync(path.join(dir, "pnpm-workspace.yaml"))) {
        const parent = path.dirname(dir);
        if (parent === dir) return path.join(process.cwd(), configFileName);
        dir = parent;
    }
    return path.join(dir, configFileName);
}

/** (tests neither depend on what the owner has set, nor change it) */
const inTest = !!process.env.VITEST;

function toDifficulty(value: unknown): BotDifficulty {
    return BOT_DIFFICULTIES.includes(value as BotDifficulty) ? (value as BotDifficulty) : "normal";
}

export function readBotSettings(): BotSettings {
    try {
        const file = inTest ? undefined : hjson.parse(fs.readFileSync(configPath(), "utf8"));
        const lobbies = file?.botLobbies;
        if (lobbies && typeof lobbies.botCount === "number") {
            return {
                enabled: lobbies.enabled !== false,
                botCount: lobbies.botCount,
                difficulty: toDifficulty(lobbies.difficulty ?? Config.botLobbies.difficulty),
            };
        }
    } catch {
        // fall back to the settings loaded at startup
    }
    return {
        enabled: Config.botLobbies.enabled,
        botCount: Config.botLobbies.botCount,
        difficulty: toDifficulty(Config.botLobbies.difficulty),
    };
}

function saveLobbySettings(changes: Partial<BotSettings>) {
    if (inTest) return;
    try {
        const file = configPath();
        const current = fs.existsSync(file) ? hjson.parse(fs.readFileSync(file, "utf8")) : {};
        current.botLobbies = { ...current.botLobbies, ...changes };
        fs.writeFileSync(file, hjson.stringify(current, { bracesSameLine: true }));
    } catch (err) {
        console.error("Failed saving the bot setting", err);
    }
}

export function saveBotCount(botCount: number) {
    const count = Math.max(0, Math.min(79, Math.floor(botCount)));
    Config.botLobbies.botCount = count;
    Config.botLobbies.enabled = count > 0;
    saveLobbySettings({ enabled: count > 0, botCount: count });
}

export function saveBotDifficulty(difficulty: BotDifficulty) {
    Config.botLobbies.difficulty = difficulty;
    saveLobbySettings({ difficulty });
}
