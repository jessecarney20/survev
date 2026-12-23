import { Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { Config } from "../../config.ts";
import { databaseEnabledMiddleware } from "../auth/middleware.ts";
import { handleStripeEvent, isFromStripe, type StripeEvent } from "../economy/payments.ts";

/** where the payment provider tells us what was paid. Anybody can call it: the signature decides */
export const PaymentRouter = new Hono()
    .post("/stripe", databaseEnabledMiddleware, bodyLimit({ maxSize: 512 * 1024 }), async (c) => {
        // (the signature is about these very letters, so not `c.req.json()`)
        const body = await c.req.text();
        if (!isFromStripe(body, c.req.header("stripe-signature"), Config.payments.stripeWebhookSecret)) {
            return c.json({ error: "bad signature" }, 400);
        }
        // (when this throws, they get a 500 and try again later)
        await handleStripeEvent(JSON.parse(body) as StripeEvent);
        return c.json({ received: true }, 200);
    });
