import { Hono } from "hono";
import {
    type MarketItemResponse,
    type MarketResponse,
    MarketSchemas,
    type MyMarketResponse,
    type TradeResult,
} from "../../../../../shared/types/market.ts";
import { validateParams } from "../../auth/middleware.ts";
import {
    buyFromShop,
    buyOffer,
    cancelOffer,
    getMarket,
    getMarketItem,
    getMyMarket,
    sellItem,
    sellToShop,
} from "../../economy/market.ts";
import type { Context } from "../../index.ts";

export const MarketRouter = new Hono<Context>()
    .post("/market", async (c) => {
        return c.json<MarketResponse>(await getMarket(c.get("user")!.id), 200);
    })
    .post("/market_item", validateParams(MarketSchemas.item), async (c) => {
        return c.json<MarketItemResponse>(await getMarketItem(c.get("user")!.id, c.req.valid("json").item), 200);
    })
    .post("/market_mine", async (c) => {
        return c.json<MyMarketResponse>(await getMyMarket(c.get("user")!.id), 200);
    })
    .post("/market_buy", validateParams(MarketSchemas.buy), async (c) => {
        const { id, price } = c.req.valid("json");
        return c.json<TradeResult>(await buyOffer(c.get("user")!.id, id, price), 200);
    })
    .post("/market_sell", validateParams(MarketSchemas.sell), async (c) => {
        const { item, price } = c.req.valid("json");
        return c.json<TradeResult>(await sellItem(c.get("user")!.id, item, price), 200);
    })
    .post("/market_cancel", validateParams(MarketSchemas.cancel), async (c) => {
        return c.json<TradeResult>(await cancelOffer(c.get("user")!.id, c.req.valid("json").id), 200);
    })
    .post("/shop_buy", validateParams(MarketSchemas.sell), async (c) => {
        const { item, price } = c.req.valid("json");
        return c.json<TradeResult>(await buyFromShop(c.get("user")!.id, item, price), 200);
    })
    .post("/shop_sell", validateParams(MarketSchemas.sell), async (c) => {
        const { item, price } = c.req.valid("json");
        return c.json<TradeResult>(await sellToShop(c.get("user")!.id, item, price), 200);
    });
