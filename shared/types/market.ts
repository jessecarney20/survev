import { z } from "zod";
import type { ShopItem } from "../utils/market.ts";
import type { Wallet } from "./economy.ts";

//
// What the marketplace's window and the server say to each other
// (server/src/api/economy/market.ts, client/src/ui/marketWindow.ts).
//

export type MarketError =
    /** somebody was faster, or it was taken back */
    | "gone"
    /** it costs something else now than what the buyer saw */
    | "price_changed"
    | "own_offer"
    | "already_owned"
    | "not_enough_coins"
    | "not_yours"
    /** everybody has it, or it is not for sale at all */
    | "not_sellable"
    /** it came with a payment, and that was only just */
    | "too_new"
    /** below the lowest price or above the highest */
    | "bad_price"
    | "too_many_offers";

/** what is for sale, by item: how many of them, and the cheapest */
export interface MarketEntry {
    item: string;
    offers: number;
    from: number;
}

export interface MarketResponse {
    success: true;
    entries: MarketEntry[];
    shop: ShopItem[];
    /** in so many ms the shop has other things */
    shopChangesIn: number;
    wallet: Wallet;
}

export interface MarketOffer {
    id: number;
    price: number;
    /** the seller's name */
    seller: string;
    mine: boolean;
}

export interface MarketItemResponse {
    success: true;
    item: string;
    /** the cheapest ones first */
    offers: MarketOffer[];
    /** all of them, as `offers` stops at some point */
    count: number;
    /** what it was sold for, the latest first */
    sales: Array<{ price: number; at: number }>;
}

export interface MyOffer {
    id: number;
    item: string;
    price: number;
    at: number;
    /** somebody asks less for the same */
    cheaper: number;
}

export interface MySale {
    item: string;
    price: number;
    /** what arrived, without the market's fee */
    got: number;
    at: number;
    /** they have not seen this one yet */
    fresh: boolean;
}

export interface MyMarketResponse {
    success: true;
    offers: MyOffer[];
    sales: MySale[];
}

/** something changed hands, or was put up or taken back */
export interface TradeResponse {
    success: true;
    wallet: Wallet;
}

export interface MarketErrorResponse {
    success: false;
    error: MarketError;
}

export type TradeResult = TradeResponse | MarketErrorResponse;

const item = z.string().min(1).max(64);
const price = z.int().min(0).max(1_000_000);

export const MarketSchemas = {
    item: z.object({ item }),
    /** (the price the buyer saw: nobody pays another one) */
    buy: z.object({ id: z.int().min(0).max(2 ** 31 - 1), price }),
    sell: z.object({ item, price }),
    cancel: z.object({ id: z.int().min(0).max(2 ** 31 - 1) }),
};
