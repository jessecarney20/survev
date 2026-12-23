import { OAuth2RequestError } from "arctic";
import { Hono } from "hono";
import { Config } from "../../../config.ts";
import { server } from "../../apiServer.ts";
import { databaseEnabledMiddleware, rateLimitMiddleware } from "../../auth/middleware.ts";
import { DiscordRouter } from "./auth/discord.ts";
import { GoogleRouter } from "./auth/google.ts";
import { MockRouter } from "./auth/mock.ts";
import { PasswordRouter } from "./auth/password.ts";

export const AuthRouter = new Hono();

AuthRouter.onError((err, c) => {
    server.logger.error(`${c.req.path} Error:`, err);
    if (err instanceof OAuth2RequestError && err.message === "bad_verification_code") {
        // invalid code
        return c.json({ error: "bad_verification_code" }, 400);
    }
    return c.json({ error: "Internal Server Error" }, 500);
});

AuthRouter.use(databaseEnabledMiddleware);
// (a name that is taken, a password that is too short: signing up can take a few tries)
AuthRouter.use(rateLimitMiddleware(20, 60 * 1000));

AuthRouter.route("/discord", DiscordRouter);
AuthRouter.route("/google", GoogleRouter);

if (Config.accounts.signUp || Config.localAccounts?.length) {
    AuthRouter.route("/password", PasswordRouter);
}

if (Config.debug.allowMockAccount) {
    AuthRouter.route("/mock", MockRouter);
}
