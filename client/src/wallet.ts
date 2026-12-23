import type { RewardsMsg } from "../../shared/net/auraMsg.ts";
import { RewardState } from "../../shared/net/auraMsg.ts";
import { EMPTY_WALLET, type Wallet } from "../../shared/types/economy.ts";
import { type Pay, totalPay } from "../../shared/utils/aura.ts";

//
// The coins, the aura and the XP for the battle pass of whoever plays here, for every place that
// shows them. account.ts keeps it up to date, and the match says what it paid.
//

/** what a guest earned, kept on this computer until they have an account */
export interface GuestReward {
    code: string;
    coins: number;
    aura: number;
    /** (older ones have none) */
    xp?: number;
    at: number;
}

export interface MatchPaid {
    state: RewardState;
    aura: number;
    coins: number;
    pay: Pay;
    xp: number;
    /** what they had before it */
    before: Wallet & { xp: number };
}

type Listener = () => void;

class WalletStore {
    now: Wallet = { ...EMPTY_WALLET };
    /** there is an account that it belongs to */
    mine = false;
    private accountXp = 0;
    /** what waits for a guest */
    waiting: GuestReward[] = [];
    /** what the last match paid */
    paid: MatchPaid | undefined;
    /** how many of their offers in the market found a buyer since they last looked */
    sold = 0;
    private readonly listeners = new Set<Listener>();

    /** (account.ts does these) */
    fetch = () => {};
    keep = (_waiting: GuestReward[]) => {};

    onChange(listener: Listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    set(wallet: Wallet | undefined) {
        this.now = wallet ?? { ...EMPTY_WALLET };
        this.mine = !!wallet;
        if (!wallet) {
            this.sold = 0;
            this.accountXp = 0;
        }
        this.tell();
    }

    setSold(sold: number) {
        if (sold === this.sold) return;
        this.sold = sold;
        this.tell();
    }

    setXp(xp: number) {
        this.accountXp = xp;
        this.tell();
    }

    /** for the battle pass. A guest's is what they will have once they make an account */
    get xp() {
        return this.mine ? this.accountXp : this.waiting.reduce((sum, r) => sum + (r.xp ?? 0), 0);
    }

    setWaiting(waiting: GuestReward[]) {
        this.waiting = waiting;
        this.tell();
    }

    get waitingCoins() {
        return this.waiting.reduce((sum, r) => sum + r.coins, 0);
    }

    get waitingAura() {
        return Math.max(0, this.waiting.reduce((sum, r) => sum + r.aura, 0));
    }

    /** a match is over */
    matchPaid(msg: RewardsMsg) {
        const coins = totalPay(msg.pay);
        this.paid = {
            state: msg.state,
            aura: msg.aura,
            pay: msg.pay,
            coins,
            xp: msg.xp,
            before: {
                ...(this.mine
                    ? this.now
                    : { coins: this.waitingCoins, aura: this.waitingAura, bestAura: 0 }),
                xp: this.xp,
            },
        };
        if (msg.state === RewardState.Guest && (coins > 0 || msg.aura > 0 || msg.xp > 0)) {
            const reward = { code: msg.code, coins, aura: msg.aura, xp: msg.xp, at: Date.now() };
            this.setWaiting([...this.waiting, reward].slice(-20));
            this.keep(this.waiting);
        } else if (msg.state === RewardState.Saved) {
            // (the match server tells the account server first)
            for (const wait of [1200, 5000]) setTimeout(() => this.fetch(), wait);
        }
    }

    private tell() {
        for (const listener of this.listeners) listener();
    }
}

export const wallet = new WalletStore();
