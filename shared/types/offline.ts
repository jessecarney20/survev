import type { MapDefKey } from "../defs/mapDefs.ts";
import type { BotDifficulty } from "../net/editMsg.ts";
import type { Item, Loadout } from "../utils/loadout.ts";
import type { SyncedSettings } from "./account.ts";
import type { GameWsDisconnectReason } from "./api.ts";
import type { CoinEntry, Wallet } from "./economy.ts";
import type { MySale } from "./market.ts";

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

//
// The player's account. There is no server to keep it, so the worker with the matches has it
// (server/src/offline/account.ts), and the page puts it away.
//

export interface SavedQuest {
    idx: number;
    type: string;
    progress: number;
    complete: boolean;
    rerolled: boolean;
    nextRefreshAt: number;
}

/** something of theirs that is for sale */
export interface SavedOffer {
    id: number;
    item: string;
    price: number;
    at: number;
    /** when somebody will have taken it */
    sellsAt: number;
}

export interface OfflineStats {
    matches: number;
    wins: number;
    kills: number;
    /** in one match */
    mostKills: number;
    /** the best place, 0 for none yet */
    best: number;
    /** seconds alive, in all */
    time: number;
}

export interface SavedAccount {
    v: 1;
    /** another one after every change */
    stamp: string;
    /** when that was. 0: nobody has done anything with it yet */
    at: number;
    wallet: Wallet;
    /** what matches paid today: after a good deal of coins it gets less */
    day: string;
    dayCoins: number;
    items: Item[];
    loadout: Loadout;
    ledger: CoinEntry[];
    /** by the name of the pass */
    passes: Record<string, { xp: number; premium: boolean; claimed: string[] }>;
    quests: SavedQuest[];
    offers: SavedOffer[];
    sales: MySale[];
    /** the bots' offers that they took, and when */
    bought: Array<{ id: number; at: number }>;
    settings: SyncedSettings | null;
    settingsRev: number;
    stats: OfflineStats;
    /** all there is can be worn, to try it, whether they own it or not */
    everything: boolean;
}

/** what the page did not ask for: a sale in the market, or things from another device */
export type AccountNews = "wallet" | "device";

/** from the page to the match */
export type ToMatch =
    | {
        op: "start";
        tps: number;
        bots: OfflineBots;
        first: OfflineMatch;
        /** what the page has put away, if anything */
        account: SavedAccount | null;
        /** (what they wore before there were accounts here) */
        loadout: Loadout | null;
    }
    /** a question to the account, like the ones a server gets under /api/user/ */
    | { op: "ask"; ask: number; path: string; body: unknown }
    /** another device has put this away. `merge`: things have happened on both */
    | { op: "account"; account: SavedAccount; merge: boolean }
    | { op: "find"; ask: number; want: OfflineMatch }
    /** this is what they will ask for next, it seems */
    | { op: "prepare"; want: OfflineMatch }
    | { op: "open"; socket: number; match: string }
    | { op: "message"; socket: number; data: ArrayBuffer }
    | { op: "close"; socket: number }
    /** nobody is looking at the page: the match waits */
    | { op: "pause"; paused: boolean };

/** from the match to the page */
export type FromMatch =
    | { op: "found"; ask: number; match: string; token: string }
    /** (nothing: there is no such question) */
    | { op: "answer"; ask: number; body: unknown }
    /** the account has changed: put it away */
    | { op: "account"; account: SavedAccount; news?: AccountNews }
    | { op: "opened"; socket: number }
    | { op: "message"; socket: number; data: ArrayBuffer }
    | { op: "closed"; socket: number; reason?: GameWsDisconnectReason }
    /** changed in the owner menu: the page remembers them */
    | { op: "bots"; bots: OfflineBots };
