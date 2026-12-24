import { z } from "zod";
import type { MapDefKey } from "../defs/mapDefs.ts";
import type { TeamMode } from "../gameConfig.ts";
import type { BotDifficulty } from "../net/editMsg.ts";

export const zFindGameBody = z.object({
    region: z.string(),
    zones: z.array(z.string()),
    version: z.number(),
    playerCount: z.number(),
    autoFill: z.boolean(),
    gameModeIdx: z.number(),
    turnstileToken: z.string().optional(),
    /** watch a match between bots instead of playing */
    watch: z.boolean().optional(),
});

export type FindGameBody = z.infer<typeof zFindGameBody>;

export interface FindGameMatchData {
    urls: string[];
    joinToken: string;
}

export const loadoutSchema = z.object({
    outfit: z.string(),
    melee: z.string(),
    heal: z.string(),
    boost: z.string(),
    /** (loadouts from before there were auras do not have one) */
    aura: z.string().default("aura_spark"),
    player_icon: z.string(),
    crosshair: z.object({
        type: z.string(),
        color: z.number(),
        size: z.string(),
        stroke: z.string(),
    }),
    emotes: z.array(z.string()).length(6),
});

export type FindGameError =
    | "banned"
    | "behind_proxy"
    | "find_game_failed"
    | "full"
    | "invalid_captcha"
    | "invalid_ip"
    | "invalid_protocol"
    | "invalid_region"
    | "join_game_failed"
    | "mode_disabled"
    | "rate_limited";

export type FindGamePrivateError =
    | "find_game_failed"
    | "full"
    | "invalid_protocol"
    | "invalid_region";

export type GameWsDisconnectReason =
    | "behind_proxy"
    | "full"
    | "host_closed"
    | "invalid_packet"
    | "invalid_protocol"
    | "invalid_token"
    | "ip_banned"
    | "player_not_found"
    | "rate_limited"
    | "server_crashed"
    | "server_restart";

export type FindGameResponse =
    | {
        type: "success";
        res: FindGameMatchData;
    }
    | {
        type: "error";
        error: FindGameError;
    }
    | {
        type: "banned";
        reason: string;
        permanent: boolean;
        expiresIn: Date | string;
    };

/** an ad of the owner's own: a picture, some words, and where it leads */
export interface OwnAd {
    /** wide (16:10 or so) and at least 1280 pixels across: `img/...` of this site, or `https://...` */
    picture: string;
    title: string;
    text?: string;
    /** the page behind the button; it opens in a new tab */
    link?: string;
    button?: string;
}

/** the ads between two matches, as the page has to know them (client/src/ads) */
export interface AdRules {
    /** so many matches on a device come without one */
    freeMatches: number;
    /** at least so many seconds lie between two of them */
    secondsBetween: number;
    /** they can be skipped after so many seconds (Google decides that for its own) */
    skipAfter: number;
    /** Google's ads for browser games */
    google?: { client: string; test: boolean; forChildren: boolean };
    own: OwnAd[];
    /** the game shows what it has to offer when there is no other ad */
    house: boolean;
}

export interface SiteInfoRes {
    country: string;
    gitRevision: string;
    captchaEnabled: boolean;
    /** there are bots here to watch */
    watchMode: boolean;
    modes: Array<{
        mapName: string;
        teamMode: TeamMode;
        enabled: boolean;
    }>;
    clientTheme: MapDefKey;
    pops: Record<
        string,
        {
            playerCount: number;
            l10n: string;
        }
    >;
    youtube: {
        name: string;
        link: string;
    };
    twitch: Array<{
        name: string;
        viewers: number;
        url: string;
        img: string;
    }>;
    /** left out where there are no ads */
    ads?: AdRules;
}

/** how the bots of the next matches are (/api/owner/bots, for the admin menu on the start screen) */
export interface OwnerBotsResponse {
    success: true;
    botCount: number;
    difficulty: BotDifficulty;
}

export interface ProxyDef {
    apiUrl?: string;
    google?: boolean;
    discord?: boolean;
    mock?: boolean;
    /** signing in with a name and a password */
    password?: boolean;
    /** making such an account (config accounts.signUp) */
    signUp?: boolean;
    all?: boolean;
}
