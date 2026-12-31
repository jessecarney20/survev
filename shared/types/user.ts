import { type Item, type Loadout } from "../utils/loadout.ts";
import type { ClaimedPrize } from "../utils/passUtil.ts";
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
        /** for the owner's account, without a server or at the computer the game runs on: it opens the admin menu */
        ownerKey?: string;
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
    /** all of it, since the pass began */
    totalXp: number;
    level: number;
    /** of the level they are in */
    xp: number;
    /** they have bought it */
    premium: boolean;
    /** what they have taken already (the keys of shared/utils/passUtil.ts) */
    claimed: string[];
};

/** what the second row of the pass costs, and how somebody gets it */
export type PassOffer = {
    /** `test`: by pressing the button, to try it. `none`: it is not for sale here */
    how: "stripe" | "test" | "none";
    /** in cents */
    price: number;
    currency: string;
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
    offer: PassOffer;
};

export type ClaimPassResponse = {
    success: true;
    got: ClaimedPrize[];
    pass: PassState;
    wallet: Wallet;
};

export type PassCheckoutResponse =
    /** the page where they pay */
    | { success: true; url: string }
    /** it is theirs already */
    | { success: true; url?: undefined; pass: PassState }
    | { success: false; error: "not_for_sale" | "failed" };
