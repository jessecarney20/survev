import { type PassDef, PassDefs, type PassReward } from "../defs/gameObjects/passDefs.ts";
import { isTradable, shopPays } from "./market.ts";

//
// The battle pass: how far somebody is, and what they may take for it.
//
// A pass has two rows of rewards. The free one is everybody's, the other one belongs to those
// who have bought it. A reward is taken by hand, once. Whoever buys the pass later gets
// everything on that row up to where they are.
//
// All of this is worked out from three things: the XP, whether it was bought, and the keys of
// what was taken already. The server does it, and so does a match in the player's own browser.
//

export type PassTrack = "free" | "paid";

export interface PassPrize extends PassReward {
    /** what it is known by: `f12`, or `p12` on the row that is paid for */
    key: string;
    track: PassTrack;
}

export interface PassProgress {
    xp: number;
    premium: boolean;
    /** the keys of the prizes that were taken */
    claimed: readonly string[];
}

export interface ClaimedPrize {
    key: string;
    /** what is new in the account */
    item?: string;
    coins: number;
    /** they had this one already, so it paid coins */
    double?: string;
}

/** for something they own that nobody could sell */
const DOUBLE_PAYS = 100;

const prizes = new Map<string, readonly PassPrize[]>();

export const passUtil = {
    getPassMaxLevel(passType: string) {
        return PassDefs[passType].levels;
    },
    /** what it takes to get from this level to the next */
    getPassLevelXp(passType: string, level: number) {
        const { xp } = PassDefs[passType];
        return xp[Math.min(level, xp.length) - 1];
    },
    getPassLevelAndXp(passType: string, passXp: number) {
        const last = passUtil.getPassMaxLevel(passType);
        let xp = Math.max(0, passXp);
        let level = 1;
        while (level < last) {
            const levelXp = passUtil.getPassLevelXp(passType, level);
            if (xp < levelXp) break;
            xp -= levelXp;
            level++;
        }
        return {
            level,
            xp,
            nextLevelXp: passUtil.getPassLevelXp(passType, level),
        };
    },
    /** all the XP it takes to get there */
    xpForLevel(passType: string, level: number) {
        let sum = 0;
        for (let i = 1; i < Math.min(level, passUtil.getPassMaxLevel(passType)); i++) {
            sum += passUtil.getPassLevelXp(passType, i);
        }
        return sum;
    },

    /** everything there is to get, by level */
    prizes(passType: string): readonly PassPrize[] {
        let list = prizes.get(passType);
        if (!list) {
            const def: PassDef = PassDefs[passType];
            const row = (track: PassTrack) =>
                def[track].map((reward) => ({ ...reward, track, key: `${track[0]}${reward.level}` }));
            list = [...row("free"), ...row("paid")].sort((a, b) => a.level - b.level);
            prizes.set(passType, list);
        }
        return list;
    },
    /** what somebody can take right now */
    claimable(passType: string, progress: PassProgress): PassPrize[] {
        const { level } = passUtil.getPassLevelAndXp(passType, progress.xp);
        return passUtil.prizes(passType).filter((prize) =>
            prize.level <= level
            && (prize.track === "free" || progress.premium)
            && !progress.claimed.includes(prize.key)
        );
    },
    /** what is written down as the origin of an item from here (see `isSellableSource` in market.ts) */
    source(passType: string, track: PassTrack): string {
        return track === "free" ? passType : passType.replace(/^pass_/, "paid_");
    },
    /** what a prize turns into for somebody. `owned`: where they have it from, if they do */
    open(passType: string, prize: PassPrize, owned: string | undefined): ClaimedPrize {
        const { key, item, coins = 0 } = prize;
        if (!item) return { key, coins };
        if (owned === undefined) return { key, item, coins };
        // (it is from this pass: they have had it)
        if (owned === passUtil.source(passType, prize.track)) return { key, coins };
        return { key, coins: coins + (isTradable(item) ? shopPays(item) : DOUBLE_PAYS), double: item };
    },

    timeUntilQuestRefresh(timeAcquired: number) {
        return (
            Math.floor((timeAcquired - 25200000 + 86400000 - 1) / 86400000) * 86400000
            + 25200000
            - Date.now()
        );
    },
    getNextQuestRefreshAt(timeAcquired: number) {
        return timeAcquired + this.timeUntilQuestRefresh(timeAcquired);
    },
};
