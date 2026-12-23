import { and, eq } from "drizzle-orm";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import { PassDefs } from "../../../../shared/defs/gameObjects/passDefs.ts";
import type { PassCheckoutResponse, PassOffer } from "../../../../shared/types/user.ts";
import { Config } from "../../config.ts";
import { server } from "../apiServer.ts";
import { db } from "../db/index.ts";
import { purchasesTable, userPassTable, usersTable } from "../db/schema.ts";
import { givePremium, passState, takePremium } from "./pass.ts";

//
// Selling the battle pass for money, through Stripe Checkout. The owner of the site enters
// their own keys (`payments` in the settings), and the money goes to them.
//
// Whoever buys pays on a page of Stripe's, so no card number ever gets near this server.
// Stripe then tells us with a signed message (a webhook) that the money is there: only that
// counts, never what the browser says when it comes back. The same message can come more than
// once, or late, or in the wrong order.
//

const PASS_NAMES: Record<string, string> = {
    pass_long_night: "Season Pass: The Long Night",
};

function how(): PassOffer["how"] {
    const { stripeSecretKey, stripeWebhookSecret, testCheckout } = Config.payments;
    // (with the first key alone people could pay, but nobody would tell us that they did)
    if (stripeSecretKey) return stripeWebhookSecret ? "stripe" : "none";
    return testCheckout ? "test" : "none";
}

export function passOffer(): PassOffer {
    const { passPrice, currency } = Config.payments;
    const sells = PassDefs[Config.passType]?.paid.length > 0;
    return { how: sells ? how() : "none", price: passPrice, currency };
}

/** `site`: where they come back to when they have paid */
export async function checkoutPass(userId: string, site: string): Promise<PassCheckoutResponse> {
    const type = Config.passType;
    const offer = passOffer();
    const pass = await db.query.userPassTable.findFirst({
        where: and(eq(userPassTable.userId, userId), eq(userPassTable.passType, type)),
    });
    if (pass?.premium) return { success: true, pass: passState(pass) };
    if (offer.how === "none") return { success: false, error: "not_for_sale" };
    if (offer.how === "test") {
        const state = await db.transaction(async (tx) => {
            await tx.insert(purchasesTable).values({
                id: `test_${randomUUID()}`,
                provider: "test",
                userId,
                product: type,
                amount: 0,
                currency: offer.currency,
            });
            return givePremium(tx, userId, type);
        });
        return { success: true, pass: state };
    }
    const url = await stripePage(userId, type, offer, site);
    return url ? { success: true, url } : { success: false, error: "failed" };
}

/** https://docs.stripe.com/api/checkout/sessions/create */
async function stripePage(userId: string, type: string, offer: PassOffer, site: string): Promise<string | undefined> {
    const form = new URLSearchParams({
        mode: "payment",
        success_url: `${site}/?pass=thanks`,
        cancel_url: `${site}/?pass=back`,
        client_reference_id: userId,
        // (the shortest time Stripe allows is half an hour)
        expires_at: String(Math.floor(Date.now() / 1000) + 45 * 60),
        "line_items[0][quantity]": "1",
        "line_items[0][price_data][currency]": offer.currency,
        "line_items[0][price_data][unit_amount]": String(offer.price),
        "line_items[0][price_data][product_data][name]": PASS_NAMES[type] ?? "Season Pass",
        "metadata[user]": userId,
        "metadata[pass]": type,
    });
    try {
        const res = await fetch("https://api.stripe.com/v1/checkout/sessions", {
            method: "POST",
            headers: { authorization: `Bearer ${Config.payments.stripeSecretKey}` },
            body: form,
            signal: AbortSignal.timeout(15_000),
        });
        const session = await res.json() as { url?: string; error?: { message?: string } };
        if (res.ok && session.url) return session.url;
        server.logger.error("Stripe did not open a checkout page:", session.error?.message ?? res.status);
    } catch (err) {
        server.logger.error("Stripe could not be reached:", err);
    }
    return undefined;
}

const TOLERANCE = 5 * 60;

/** is this really from Stripe, and new? `header`: t=1700000000,v1=5257a8…,v1=… */
export function isFromStripe(body: string, header: string | undefined, secret: string, now = Date.now()): boolean {
    const parts = (header ?? "").split(",").map((part) => part.trim().split("="));
    const time = parts.find(([name]) => name === "t")?.[1];
    if (!secret || !time || !(Math.abs(now / 1000 - Number(time)) <= TOLERANCE)) return false;
    const right = createHmac("sha256", secret).update(`${time}.${body}`).digest();
    return parts.some(([name, value]) => {
        const given = name === "v1" ? Buffer.from(value ?? "", "hex") : undefined;
        return given?.length === right.length && timingSafeEqual(given, right);
    });
}

/** as much of an event as we look at */
export interface StripeEvent {
    type: string;
    data: {
        object: {
            id: string;
            payment_intent?: string | null;
            // a checkout session
            payment_status?: "paid" | "unpaid" | "no_payment_required";
            amount_total?: number | null;
            currency?: string | null;
            metadata?: Record<string, string> | null;
            // a charge: true once all of it went back
            refunded?: boolean;
            // a dispute
            status?: string;
        };
    };
}

export async function handleStripeEvent({ type, data: { object } }: StripeEvent) {
    switch (type) {
        case "checkout.session.completed":
        // some ways to pay take days: then the first one says `unpaid`, and this one follows
        case "checkout.session.async_payment_succeeded":
            if (object.payment_status === "paid") await paid(object);
            break;
        case "charge.refunded":
            if (object.refunded) await refunded(object.payment_intent);
            break;
        case "charge.dispute.closed":
            if (object.status === "lost") await refunded(object.payment_intent);
            break;
    }
}

async function paid(session: StripeEvent["data"]["object"]) {
    const { user: userId = "", pass: product = "" } = session.metadata ?? {};
    // (the owner may sell other things through the same account at Stripe)
    if (!userId || !PassDefs[product]) return;
    await db.transaction(async (tx) => {
        const [user] = await tx.select({ id: usersTable.id }).from(usersTable).where(eq(usersTable.id, userId));
        const fresh = await tx
            .insert(purchasesTable)
            .values({
                id: session.id,
                provider: "stripe",
                userId: user?.id ?? null,
                product,
                amount: session.amount_total ?? 0,
                currency: session.currency ?? "",
                payment: session.payment_intent ?? "",
            })
            .onConflictDoNothing()
            .returning({ id: purchasesTable.id });
        if (fresh.length === 0) return;
        if (!user) {
            server.logger.warn(`Paid for an account that is gone, please refund it at Stripe: ${session.id}`);
            return;
        }
        const others = await tx
            .select({ id: purchasesTable.id })
            .from(purchasesTable)
            .where(and(
                eq(purchasesTable.userId, userId),
                eq(purchasesTable.product, product),
                eq(purchasesTable.provider, "stripe"),
                eq(purchasesTable.state, "paid"),
            ));
        if (others.length > 1) {
            server.logger.warn(`Paid twice for the same pass, please refund one at Stripe: ${session.id}`);
        }
        await givePremium(tx, userId, product);
    });
}

async function refunded(payment: string | null | undefined) {
    if (!payment) return;
    await db.transaction(async (tx) => {
        const [purchase] = await tx
            .update(purchasesTable)
            .set({ state: "refunded", updatedAt: new Date() })
            .where(and(eq(purchasesTable.payment, payment), eq(purchasesTable.state, "paid")))
            .returning();
        if (!purchase?.userId) return;
        const { userId, product } = purchase;
        // they may have paid twice, and only got one of them back
        const others = await tx
            .select({ id: purchasesTable.id })
            .from(purchasesTable)
            .where(and(
                eq(purchasesTable.userId, userId),
                eq(purchasesTable.product, product),
                eq(purchasesTable.state, "paid"),
            ));
        if (others.length === 0) await takePremium(tx, userId, product);
    });
}
