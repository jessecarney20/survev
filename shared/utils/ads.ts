import type { AdRules, OwnAd } from "../types/api.ts";

/** `ads` in the owner's settings (configType.ts, survev-config.hjson) */
export interface AdSettings {
    enabled: boolean;
    /** The first matches on a device come without an ad. */
    freeMatches: number;
    /** At least so many seconds lie between two ads. */
    secondsBetween: number;
    /** The ads of `own` and `house` can be skipped after so many seconds. Google decides that for its ads. */
    skipAfter: number;
    /**
     * Ads that pay you: Google's "H5 Games Ads". This is the publisher id of your account at
     * https://adsense.google.com, which begins with `ca-pub-`. Empty: no ads from Google.
     */
    googleClient: string;
    /**
     * Pretend ads that pay nothing. Leave it on while you try things out: Google closes the accounts
     * of people who watch and press their own real ads.
     */
    googleTest: boolean;
    /** For a game that is made for children: only ads that use no personal data. */
    forChildren: boolean;
    /**
     * Your own ads, for example for your other pages or for a friend's:
     * `{ picture: "img/ads/mine.webp", title: "...", text: "...", button: "...", link: "https://..." }`.
     * They take turns, and they come when Google has nothing to show.
     */
    own: OwnAd[];
    /** When there is no other ad, the game shows what it has to offer: the battle pass, the market... */
    house: boolean;
}

/** the account at Google as its script wants it, "ca-pub-1234567890123456"; "" when it is none */
export function googleClient(text: string) {
    const [, digits] = /^\s*(?:ca-)?pub-(\d{10,20})\s*$/.exec(text) ?? [];
    return digits ? `ca-pub-${digits}` : "";
}

/** the file `ads.txt` at the top of a site says who may sell the ads on it */
export function adsTxt(text: string) {
    const client = googleClient(text);
    return client ? `google.com, ${client.replace("ca-", "")}, DIRECT, f08c47fec0942fa0\n` : "";
}

function number(value: unknown, least: number, most: number, other: number) {
    const n = Number(value);
    return Number.isFinite(n) ? Math.min(most, Math.max(least, n)) : other;
}

const isPage = (link: string) => /^https?:\/\/[^\s/]/i.test(link);

/** what the page gets to know about them; undefined: there are none */
export function adRules(settings: AdSettings, warn: (text: string) => void = () => {}): AdRules | undefined {
    if (!settings.enabled) return undefined;
    const client = googleClient(settings.googleClient);
    if (settings.googleClient.trim() && !client) {
        warn("ads.googleClient is no publisher id (it looks like ca-pub-1234567890123456): no ads from Google");
    }
    const own = settings.own.filter((ad, i) => {
        const wrong = !ad.picture || !ad.title
            ? "needs a picture and a title"
            : ad.link && !isPage(ad.link)
            ? "has a link that does not begin with https://"
            : "";
        if (wrong) warn(`ads.own: number ${i + 1} ${wrong}, it is left out`);
        return !wrong;
    });
    if (!client && !own.length && !settings.house) return undefined;
    return {
        freeMatches: number(settings.freeMatches, 0, 100, 1),
        secondsBetween: number(settings.secondsBetween, 0, 3600, 120),
        skipAfter: number(settings.skipAfter, 0, 30, 5),
        google: client
            ? { client, test: settings.googleTest, forChildren: settings.forChildren }
            : undefined,
        own,
        house: settings.house,
    };
}
