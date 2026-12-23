import type { BotDifficulty } from "../../../../shared/net/editMsg.ts";
import type { OfflineBots } from "../../../../shared/types/offline.ts";
import { Config } from "../../config.ts";
import type { BotSettings } from "../../game/botSettings.ts";

//
// Stands in for server/src/game/botSettings.ts in the version without a server:
// the page remembers the owner menu's settings, not a file.
//

export const remember: { bots?: (bots: OfflineBots) => void } = {};

export function readBotSettings(): BotSettings {
    const { enabled, botCount, difficulty } = Config.botLobbies;
    return { enabled, botCount, difficulty: difficulty ?? "normal" };
}

function changed() {
    const { botCount, difficulty } = readBotSettings();
    remember.bots?.({ botCount, difficulty });
}

export function saveBotCount(botCount: number) {
    const count = Math.max(0, Math.min(79, Math.floor(botCount)));
    Config.botLobbies.botCount = count;
    Config.botLobbies.enabled = count > 0;
    changed();
}

export function saveBotDifficulty(difficulty: BotDifficulty) {
    Config.botLobbies.difficulty = difficulty;
    changed();
}
