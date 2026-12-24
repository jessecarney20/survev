import type { MapDefKey } from "./shared/defs/mapDefs.ts";
import type { TeamMode } from "./shared/gameConfig.ts";
import type { BotDifficulty } from "./shared/net/editMsg.ts";
import type { ProxyDef } from "./shared/types/api.ts";
import type { AdSettings } from "./shared/utils/ads.ts";
import type { DeepPartial } from "./shared/utils/util.ts";
import type { Vec2 } from "./shared/utils/v2.ts";

/**
 * Common keys used by both API and game server.
 */
interface ServerConfig {
    host: string;
    port: number;

    /**
     * HTTP Header used to get IP addresses.
     *
     * NOTE: Only use this when running the specified server under a proxy.
     * Setting a proxy IP header and exposing a direct (without a proxy) connection to the server allows attackers to spoof their IP with the header!
     *
     * A commonly used value is "X-Real-IP"
     */
    proxyIPHeader?: string;

    /**
     * SSL file paths. Not needed if behind an HTTPS proxy.
     */
    ssl?: {
        keyFile: string;
        certFile: string;
    };
}

export interface ConfigType {
    /**
     * API server configuration.
     * Not needed if only deploying a game server.
     */
    apiServer: ServerConfig;

    /**
     * Game server configuration.
     */
    gameServer: ServerConfig & {
        /**
         * The full URL of the main API server.
         * Used by the game server to send data like player count and saving match history to the database.
         */
        apiServerUrl: string;

        /**
         * Which region this game server represents.
         * Should be a valid key from the `regions` object.
         */
        thisRegion: string;

        /**
         * First port used by games, each game gets its own port.
         *
         * The last port will be `firstGamePort` + `maxGames`.
         */
        firstGamePort: number;

        /**
         * Maximum amount of games the server can run.
         */
        maxGames: number;
    };

    /**
     * Client dev server.
     */
    vite: {
        host: string;
        port: number;
        /**
         * Extra host names the dev server answers to, for example ".trycloudflare.com"
         * when sharing a local game through a Cloudflare tunnel.
         */
        allowedHosts?: string[];
    };

    /**
     * Game servers / regions.
     *
     * Used for the API server to communicate with the game servers, and for the client server selector.
     *
     * Example:
     * ```hjson
     * {
     *     regions: {
     *         na: {
     *             https: true
     *             address: "na.mycoolsurvevserver.io"
     *             l10n: "index-north-america"
     *         }
     *         sa: {
     *             https: true
     *             address: "sa.mycoolsurvevserver.io"
     *             l10n: "index-south-america"
     *         }
     *     }
     * }
     * ```
     */
    regions: Record<
        string,
        {
            https: boolean;
            /**
             * The region address with port but without the protocol.
             */
            address: string;
            /**
             * The translation key used by the client server selector.
             *
             * Example: "index-south-america" will translate to "South America" in english.
             */
            l10n: string;
            /**
             * Send players to games through the web server at /play/<port>,
             * on whatever address they opened the page from, instead of connecting to `address` directly.
             * Lets one link (such as a Cloudflare tunnel) serve the menu and the games.
             * Works with the dev server, which proxies /play/<port> to each game.
             */
            sameOrigin?: boolean;
        }
    >;

    proxies: Record<string, ProxyDef>;

    /**
     * Enabled game modes. this will update on the UI without requiring a client rebuild, since they are fetched from the server every time the page is loaded.
     *
     * Defaults to Solo, Duo and Squad, all enabled and on "main" / normal map.
     *
     * Each map gets a picture on the start screen and each of its team sizes a button (client/src/ui/modePicker.ts),
     * in the order of this list. There can be any number of them.
     */
    modes: Array<{
        /**
         * The ID of the map this mode will be running
         */
        mapName: MapDefKey;
        /**
         * The team mode, "Solo", "Duo" or "Squad" are the only supported values
         */
        teamMode: TeamMode;
        /**
         * Enables / disables the mode, will apply a "disabled" effect to the button client-side
         */
        enabled: boolean;
    }>;

    /**
     * The client theme, changes the splash screen background and for some the menu music.
     *
     * NOTE: Required at build time, unlike modes it wont update by fetching from the server!
     */
    clientTheme: MapDefKey;

    /**
     * The battle pass, set to an empty string to disable it
     */
    passType: string;

    /**
     * Selling the second row of the battle pass, for real money. See "Selling the battle pass" in PLAY_WITH_BOTS.md.
     *
     * Without the two keys nothing is for sale. They belong into survev-config.hjson, which stays on your
     * computer: never write them into a file that goes to GitHub.
     */
    payments: {
        /**
         * From https://dashboard.stripe.com/apikeys. Begins with `sk_test_` (or `rk_test_`) while you try it
         * out, with pretend cards, and with `sk_live_` (or `rk_live_`) when it is for real.
         */
        stripeSecretKey: string;
        /**
         * Begins with `whsec_`. Stripe shows it for the webhook that you point at
         * https://your-site/api/payments/stripe
         */
        stripeWebhookSecret: string;
        /** What the pass costs, in cents. */
        passPrice: number;
        /** Three letters, small: usd, eur, gbp... */
        currency: string;
        /**
         * Everybody gets the pass by pressing the button, without paying: to try it all on your own computer.
         * It has no effect as soon as there is a Stripe key.
         */
        testCheckout: boolean;
    };

    /**
     * Ads between two matches, never during one. Whoever has bought the battle pass sees none.
     * See "Ads between matches" in PLAY_WITH_BOTS.md.
     */
    ads: AdSettings;

    /**
     * Game tick rate.
     * Controls how many physics and logic ticks the game will try to process every second, defaults to 100.
     */
    gameTps: number;
    /**
     * "Net Synchronization" tick rate.
     * Controls how frequently the game will try sending updates to clients, defaults to 33.
     *
     * Updates done in the game tick will accumulate to be sent on the next net sync tick.
     */
    netSyncTps: number;

    /**
     * Server logger configuration
     */
    logging: {
        /**
         * If the logger class should include the date.
         * Useful to disable it when using logging tools that add a date by default (like journalctl)
         */
        logDate: boolean;

        // logging categories enabled

        /**
         * Information logs
         */
        infoLogs: boolean;

        /**
         * Debug logs, disabled by default on production
         */
        debugLogs: boolean;

        /**
         * Warning logs
         */
        warnLogs: boolean;

        /**
         * Error logs, will also log to a webhook if `errorLoggingWebhook` is set.
         */
        errorLogs: boolean;
    };
    /**
     * Webhook URL to log server errors.
     */
    errorLoggingWebhook?: string;

    /**
     * Webhook URL to log client errors.
     */
    clientErrorLoggingWebhook?: string;

    /**
     * PostgreSQL Database configuration, this will enable features like accounts, IP bans, leaderboards etc.
     */
    database: {
        /**
         * If database support is enabled.
         * Disabling this will make all API routes that need the database return an error.
         */
        enabled: boolean;

        /** @default "127.0.0.1" */
        host: string;
        /** @default "survev" */
        user: string;
        /** @default "survev" */
        password: string;
        /** @default "survev" */
        database: string;
        /** @default 5432 */
        port: number;

        /**
         * Use a built-in database stored in a folder instead of a PostgreSQL server.
         * Good for running the game on your own computer.
         */
        embedded?: boolean;
        /** Folder for the built-in database, relative to the repository. @default "user-data/database" */
        embeddedDir?: string;
    };

    /**
     * Accounts with a name and a password. They need the database.
     */
    accounts: {
        /** Lets everybody make one on the start screen. @default true */
        signUp: boolean;
    };

    /**
     * Used for account oauth2 redirects (https://www.oauth.com/oauth2-servers/redirect-uris/).
     * Should be the full hosted website url, example: https://mycoolsurvevserver.io.
     */
    oauthRedirectURI: string;

    /**
     * Base path of the client
     * Used if the API is on a subdomain instead of the main one
     * So the auth code can redirect to it instead of `/`
     */
    oauthBasePath: string;

    /**
     * API keys for accounts and other features.
     */
    secrets: {
        /**
         * API key used for game server and API server to communicate.
         * A default random one is generated when creating the config file
         */
        SURVEV_API_KEY: string;

        /**
         * Used to encode IP addresses on the database
         */
        SURVEV_IP_SECRET: string;

        /**
         * Unlocks the in-game owner menu (press F8) for whoever enters it.
         * Leave empty to turn the owner menu off.
         */
        SURVEV_OWNER_KEY?: string;

        /**
         * Discord client ID.
         * If this and the secret ID are present the discord login button will be enabled client-side.
         */
        DISCORD_CLIENT_ID?: string;

        /**
         * Discord secret ID.
         * If this and the client ID are present the discord login button will be enabled client-side.
         */
        DISCORD_SECRET_ID?: string;

        /**
         * Google client ID.
         * If this and the secret ID are present the google login button will be enabled client-side.
         */
        GOOGLE_CLIENT_ID?: string;
        /**
         * Google secret ID.
         * If this and the client ID are present the google login button will be enabled client-side.
         */
        GOOGLE_SECRET_ID?: string;

        /**
         * Discord bot token.
         */
        DISCORD_BOT_TOKEN?: string;

        /**
         * Enables proxycheck.io to ban VPNs and proxies from connecting.
         */
        PROXYCHECK_KEY?: string;

        /**
         * Turnstile captcha secret key.
         */
        TURNSTILE_SECRET_KEY?: string;

        /**
         * Turnstile captcha site key.
         */
        TURNSTILE_SITE_KEY?: string;
        /**
         * CrazyGames and GameMonetize ad IDs.
         */
        AD_PREFIX?: string;
        GAMEMONETIZE_ID?: string;

        /**
         * SpellSync project ID and public token.
         * Used for the SpellSync integration.
         */
        SPELLSYNC_PROJECT_ID?: string;
        SPELLSYNC_PUBLIC_TOKEN?: string;
    };

    /**
     * Role ID for users with moderation permissions
     */
    discordRoleId?: string;

    /**
     * Guild ID
     */
    discordGuildId?: string;

    /**
     * Enables caching some expensive API requests (like leaderboards) with Redis.
     *
     * This requires a Redis server to be set up with the API server.
     */
    cachingEnabled: boolean;

    /**
     * If the turnstile captcha state is enabled.
     * Used by the API server and will be returned on site_info API.
     *
     * Requires the turnstile keys on secrets object.
     */
    captchaEnabled: boolean;

    /**
     * Enables IP rate limits.
     * This both limits how many requests per second IP's can make to the API server and how many simultaneous IP's can connect to the game server.
     *
     * Enabled by default on production.
     */
    rateLimitsEnabled: boolean;

    /**
     * If in-game names should be unique.
     * Useful for banning players.
     */
    uniqueInGameNames: boolean;
    /**
     * Fill every game with computer-controlled players when the first real player joins,
     * so you can play a full match on your own.
     */
    /**
     * Accounts that sign in with a username and password (no Discord or Google needed).
     * Needs the database. `unlockAll` gives the account every skin, emote and crosshair.
     */
    localAccounts?: Array<{
        username: string;
        password: string;
        unlockAll?: boolean;
    }>;

    botLobbies: {
        enabled: boolean;
        /** how many bots join each game */
        botCount: number;
        /**
         * how well bots play: easy, normal, hard, pro, or real for a mix of all of them like in
         * any match (the owner menu changes it)
         */
        difficulty?: BotDifficulty;
    };

    /**
     * Debugging config for development :)
     * All the boolean ones default to false on production and true otherwise.
     */
    debug: {
        /**
         * If should use the map default spawn mode or a fixed one
         */
        spawnMode: "default" | "fixed";
        /**
         * Fixed spawn mode position, if not set will use the map center
         */
        spawnPos?: Vec2;
        /**
         * If clients that tag themselves as bots can join
         * This is used for the stress test bots so they get no custom loadout
         */
        allowBots: boolean;
        /**
         * If clients can send edit msgs from the client-side debug editor
         */
        allowEditMsg: boolean;
        /**
         * If the "mock" test account is enabled, used for testing account features without requiring discord or google oauth2 keys
         */
        allowMockAccount: boolean;
    };

    /**
     * Overrides default items players spawn with, mostly for development.
     * Account loadouts and mode spawn items (eg from cobalt) can still override this!
     */
    defaultItems: {
        weapons?: [
            {
                type: string;
                ammo: number;
            },
        ];
        outfit?: string;
        backpack?: string;
        helmet?: string;
        chest?: string;
        scope?: string;
        perks?: Array<{ type: string; droppable?: boolean }>;
        /**
         * ammo, grenades, healing items and scopes
         */
        inventory?: Record<string, number>;
    };
}

export type PartialConfig = DeepPartial<ConfigType>;
