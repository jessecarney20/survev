import { z } from "zod";

//
// Coins and aura of an account (server/src/api/economy).
//

export interface Wallet {
    coins: number;
    aura: number;
    /** the most they ever had: a rank once reached stays */
    bestAura: number;
}

export const EMPTY_WALLET: Wallet = { coins: 0, aura: 0, bestAura: 0 };

/** why coins came or went */
export type CoinReason =
    | "match"
    | "market_buy"
    | "market_sell"
    | "shop_buy"
    | "shop_sell"
    | "pass"
    | "owner"
    /** (without a server) something to begin with */
    | "welcome";

export interface CoinEntry {
    amount: number;
    /** what was in the wallet after it */
    balance: number;
    reason: CoinReason;
    /** the item it was about, if any */
    item: string;
    at: number;
}

export interface WalletResponse {
    success: true;
    wallet: Wallet;
}

export interface HistoryResponse {
    success: true;
    entries: CoinEntry[];
}

/** what guests earned, brought along when they sign up or in */
export const claimSchema = z.object({
    codes: z.array(z.string().max(64)).min(1).max(20),
});

export interface ClaimResponse {
    success: true;
    /** how much of it was good */
    coins: number;
    aura: number;
    wallet: Wallet;
}
