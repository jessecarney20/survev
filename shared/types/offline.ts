import type { MapDefKey } from "../defs/mapDefs.ts";
import type { BotDifficulty } from "../net/editMsg.ts";
import type { GameWsDisconnectReason } from "./api.ts";

//
// The game without a server. The whole match runs in a worker of the page
// (server/src/offline/), and the page (client/src/offline/) talks to it with
// these messages instead of a network. `pnpm offline` puts it together.
//

/** what the start screen offers there (team modes: 1 solo, 2 duo, 4 squad) */
export const OFFLINE_MODES: Array<{ mapName: MapDefKey; teamMode: 1 | 2 | 4; enabled: boolean }> = [
    { mapName: "prismfall", teamMode: 1, enabled: true },
    { mapName: "prismfall", teamMode: 4, enabled: true },
    { mapName: "holiday", teamMode: 1, enabled: true },
    { mapName: "northpole", teamMode: 1, enabled: true },
];

/** the owner menu's bot settings */
export interface OfflineBots {
    botCount: number;
    difficulty: BotDifficulty;
}

export interface OfflineMatch {
    mapName: MapDefKey;
    teamMode: 1 | 2 | 4;
    /** a match between bots, to look at */
    watch: boolean;
}

/** from the page to the match */
export type ToMatch =
    | { op: "start"; tps: number; bots: OfflineBots; first: OfflineMatch }
    | { op: "find"; ask: number; want: OfflineMatch }
    | { op: "open"; socket: number; match: string }
    | { op: "message"; socket: number; data: ArrayBuffer }
    | { op: "close"; socket: number }
    /** nobody is looking at the page: the match waits */
    | { op: "pause"; paused: boolean };

/** from the match to the page */
export type FromMatch =
    | { op: "found"; ask: number; match: string; token: string }
    | { op: "opened"; socket: number }
    | { op: "message"; socket: number; data: ArrayBuffer }
    | { op: "closed"; socket: number; reason?: GameWsDisconnectReason }
    /** changed in the owner menu: the page remembers them */
    | { op: "bots"; bots: OfflineBots };
