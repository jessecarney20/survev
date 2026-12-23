import { type Item, type Loadout } from "../utils/loadout.ts";
import type { Wallet } from "./economy.ts";

export type ProfileResponse =
    | {
        readonly banned: true;
        reason: string;
        success?: false;
    }
    | {
        banned?: false;
        readonly success: true;
        profile: {
            slug: string;
            username: string;
            usernameSet: boolean;
            linked: boolean;
            usernameChangeTime: number;
            /** they sign in with a password of their own, which they can change */
            hasPassword: boolean;
        };
        loadout: Loadout;
        items: Item[];
        wallet: Wallet;
        /** how many of their offers in the market found a buyer since they last looked */
        sold: number;
    };

export type UsernameResponse =
    | {
        result: "success";
    }
    | {
        result: "failed" | "invalid" | "taken" | "change_time_not_expired";
    };

//
// PASS
//

export type PassState = {
    type: string;
    level: number;
    xp: number;
    unlocks: Record<string, boolean>;
    newItems: boolean;
};

export type QuestState = {
    idx: number;
    type: string;
    progress: number;
    target: number;
    complete: boolean;
    rerolled: boolean;
    timeToRefresh: number;
};

export type GetPassResponse = {
    success: true;
    pass: PassState;
    quests: QuestState[];
};
