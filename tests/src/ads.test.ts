import fs from "node:fs";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { AdBreaks, type AdEnd, type AdSource, SHORT_MATCH } from "../../client/src/ads/adBreaks.ts";
import { GoogleAds, PATIENCE } from "../../client/src/ads/googleAds.ts";
import { houseAds, type Places } from "../../client/src/ads/houseAds.ts";
import type { AdRules } from "../../shared/types/api.ts";
import { adRules, type AdSettings, adsTxt, googleClient } from "../../shared/utils/ads.ts";

const CLIENT = "ca-pub-1234567890123456";

const RULES: AdRules = { freeMatches: 1, secondsBetween: 120, skipAfter: 5, own: [], house: true };

describe("the owner's settings", () => {
    const settings = (change: Partial<AdSettings> = {}): AdSettings => ({
        enabled: true,
        freeMatches: 1,
        secondsBetween: 120,
        skipAfter: 5,
        googleClient: "",
        googleTest: true,
        forChildren: false,
        own: [],
        house: true,
        ...change,
    });

    test("no ads when they are switched off, or when there is nothing to show", () => {
        expect(adRules(settings())).toBeDefined();
        expect(adRules(settings({ enabled: false, googleClient: CLIENT }))).toBeUndefined();
        expect(adRules(settings({ house: false }))).toBeUndefined();
        expect(adRules(settings({ house: false, googleClient: CLIENT }))).toBeDefined();
        expect(adRules(settings({ house: false, own: [{ picture: "a.webp", title: "A" }] }))).toBeDefined();
    });

    test("the publisher id is taken the way people copy it", () => {
        expect(googleClient(CLIENT)).toBe(CLIENT);
        expect(googleClient(" pub-1234567890123456\n")).toBe(CLIENT);
        for (
            const wrong of ["", "1234567890123456", "ca-pub-", "ca-pub-12345678901234567890123", "pub-12\"><script>"]
        ) {
            expect(googleClient(wrong), wrong).toBe("");
        }
        const { google } = adRules(settings({ googleClient: "pub-1234567890123456", forChildren: true }))!;
        expect(google).toEqual({ client: CLIENT, test: true, forChildren: true });
    });

    test("a wrong publisher id is said, and the other ads go on", () => {
        const warn = vi.fn();
        const rules = adRules(settings({ googleClient: "my-account" }), warn)!;
        expect(rules.google).toBeUndefined();
        expect(rules.house).toBe(true);
        expect(warn).toHaveBeenCalledOnce();
    });

    test("their own ads need a picture and a title, and lead to real pages only", () => {
        const good = { picture: "img/ads/mine.webp", title: "Mine", link: "https://example.com/" };
        const warn = vi.fn();
        const rules = adRules(
            settings({
                own: [
                    good,
                    { picture: "", title: "No picture" },
                    { picture: "a.webp", title: "" },
                    { picture: "a.webp", title: "Script", link: "javascript:alert(1)" },
                    { picture: "a.webp", title: "No link" },
                ],
            }),
            warn,
        )!;
        expect(rules.own.map((ad) => ad.title)).toEqual(["Mine", "No link"]);
        expect(warn.mock.calls.map(([text]) => (/number (\d)/.exec(text as string))![1])).toEqual(["2", "3", "4"]);
    });

    test("nonsense numbers do not lock anybody out", () => {
        const odd = settings({ freeMatches: -3, secondsBetween: Number.NaN, skipAfter: 5000 });
        expect(adRules(odd)).toMatchObject({ freeMatches: 0, secondsBetween: 120, skipAfter: 30 });
    });

    test("ads.txt names the account", () => {
        expect(adsTxt(CLIENT)).toBe("google.com, pub-1234567890123456, DIRECT, f08c47fec0942fa0\n");
        expect(adsTxt("")).toBe("");
        expect(adsTxt("nothing")).toBe("");
    });
});

describe("when an ad comes", () => {
    let now: number;
    let matches: number;
    let spared: boolean;
    let rules: AdRules | undefined;
    const go = vi.fn();

    const source = (...ends: AdEnd[]) => {
        const show = vi.fn(async () => ends.length > 1 ? ends.shift()! : ends[0]);
        return { prepare: vi.fn(), show } satisfies AdSource;
    };
    const breaks = (...sources: AdSource[]) =>
        new AdBreaks({
            rules: () => rules,
            spared: () => spared,
            get matches() {
                return matches;
            },
            set matches(n) {
                matches = n;
            },
            now: () => now,
        }, sources);

    beforeEach(() => {
        now = 1000;
        matches = 5;
        spared = false;
        rules = { ...RULES };
        go.mockReset();
    });

    test("after a match and only once", async () => {
        const ad = source("over");
        const ads = breaks(ad);
        await ads.between(go);
        expect(ad.show, "nobody has played yet").not.toHaveBeenCalled();
        ads.matchOver(200);
        await ads.between(go);
        expect(ad.show).toHaveBeenCalledOnce();
        now += 1000;
        await ads.between(go);
        expect(ad.show, "back in the menu, Play pressed again").toHaveBeenCalledOnce();
        expect(go).toHaveBeenCalledTimes(3);
    });

    test("the next match waits until it is over", async () => {
        let done!: (end: AdEnd) => void;
        const ads = breaks({ prepare() {}, show: () => new Promise((resolve) => (done = resolve)) });
        ads.matchOver(200);
        const all = Promise.all([ads.between(go), ads.between(go)]);
        await Promise.resolve();
        expect(go).not.toHaveBeenCalled();
        done("over");
        await all;
        expect(go, "pressed twice, and still one match").toHaveBeenCalledOnce();
    });

    test("not after a very short match", async () => {
        const ad = source("over");
        const ads = breaks(ad);
        ads.matchOver(SHORT_MATCH - 1);
        await ads.between(go);
        expect(ad.show).not.toHaveBeenCalled();
        expect(matches).toBe(5);
        expect(go).toHaveBeenCalledOnce();
    });

    test("not after the first matches on a device", async () => {
        matches = 0;
        const ad = source("over");
        const ads = breaks(ad);
        ads.prepare();
        expect(ad.prepare, "nothing to get ready for the first match").not.toHaveBeenCalled();
        ads.matchOver(200);
        await ads.between(go);
        expect(ad.show).not.toHaveBeenCalled();
        ads.prepare();
        expect(ad.prepare).toHaveBeenCalledOnce();
        ads.matchOver(200);
        await ads.between(go);
        expect(ad.show).toHaveBeenCalledOnce();
        expect(matches).toBe(2);
    });

    test("never too often", async () => {
        const ad = source("over");
        const ads = breaks(ad);
        ads.matchOver(100);
        await ads.between(go);
        now += rules!.secondsBetween - 1;
        ads.matchOver(100);
        await ads.between(go);
        expect(ad.show).toHaveBeenCalledOnce();
        now += 1;
        await ads.between(go);
        expect(ad.show).toHaveBeenCalledTimes(2);
        expect(go).toHaveBeenCalledTimes(3);
    });

    test("never for somebody who has bought the pass, and none where there are no ads", async () => {
        const ad = source("over");
        const ads = breaks(ad);
        ads.matchOver(200);
        spared = true;
        ads.prepare();
        await ads.between(go);
        spared = false;
        rules = undefined;
        ads.prepare();
        await ads.between(go);
        expect(await ads.showOne()).toBe("none");
        expect(ad.prepare).not.toHaveBeenCalled();
        expect(ad.show).not.toHaveBeenCalled();
        expect(go).toHaveBeenCalledTimes(2);
    });

    test("the first one that has something shows it", async () => {
        const [empty, full, last] = [source("none"), source("over"), source("over")];
        const ads = breaks(empty, full, last);
        ads.matchOver(200);
        await ads.between(go);
        expect(empty.show).toHaveBeenCalledOnce();
        expect(full.show).toHaveBeenCalledOnce();
        expect(last.show).not.toHaveBeenCalled();
    });

    test("one that breaks does not keep anybody from playing", async () => {
        const errors = vi.spyOn(console, "error").mockImplementation(() => {});
        const broken = { prepare() {}, show: () => Promise.reject(new Error("blocked")) };
        const ad = source("over");
        const ads = breaks(broken, ad);
        ads.matchOver(200);
        await ads.between(go);
        expect(ad.show).toHaveBeenCalledOnce();

        const alone = breaks(broken);
        alone.matchOver(200);
        await alone.between(go);
        expect(go).toHaveBeenCalledTimes(2);
        expect(errors).toHaveBeenCalledTimes(2);
        errors.mockRestore();
    });

    test("when there was none to show it is tried again the next time", async () => {
        const ad = source("none", "over");
        const ads = breaks(ad);
        ads.matchOver(200);
        await ads.between(go);
        await ads.between(go);
        await ads.between(go);
        expect(ad.show).toHaveBeenCalledTimes(2);
        expect(go).toHaveBeenCalledTimes(3);
    });

    test("whoever follows the ad does not land in the next match", async () => {
        const ad = source("left");
        const ads = breaks(ad);
        ads.matchOver(200);
        await ads.between(go);
        expect(go).not.toHaveBeenCalled();
        await ads.between(go);
        expect(ad.show, "it was seen").toHaveBeenCalledOnce();
        expect(go).toHaveBeenCalledOnce();
    });

    test("the owner can have one at any time", async () => {
        matches = 0;
        const ad = source("over");
        expect(await breaks(ad).showOne()).toBe("over");
        expect(ad.show).toHaveBeenCalledOnce();
    });
});

describe("Google's ads", () => {
    interface Script {
        src: string;
        dataset: Record<string, string>;
    }
    type Pushed = Record<string, unknown> & {
        beforeAd?: () => void;
        afterAd?: () => void;
        adBreakDone?: (info: object) => void;
        onReady?: () => void;
    };
    let scripts: Script[];
    let pushed: Pushed[];
    const silence = vi.fn();
    const rules: AdRules = { ...RULES, google: { client: CLIENT, test: true, forChildren: false } };

    beforeEach(() => {
        vi.useFakeTimers();
        scripts = [];
        pushed = [];
        silence.mockReset();
        vi.stubGlobal("window", { adsbygoogle: { push: (what: Pushed) => pushed.push(what) } });
        vi.stubGlobal("document", {
            createElement: () => ({ dataset: {} }),
            head: { append: (script: Script) => scripts.push(script) },
        });
    });
    afterEach(() => {
        vi.useRealTimers();
        vi.unstubAllGlobals();
    });

    const ready = () => {
        const ads = new GoogleAds(silence, () => false);
        ads.prepare(rules);
        pushed[0].onReady!();
        pushed.length = 0;
        return ads;
    };
    const call = () => pushed.find((what) => what.adBreakDone)!;

    test("its script loads once, with the owner's account and wishes", () => {
        const ads = new GoogleAds(silence, () => false);
        ads.prepare(RULES);
        expect(scripts, "no account, no script").toHaveLength(0);
        ads.prepare(rules);
        ads.prepare(rules);
        expect(scripts).toHaveLength(1);
        expect(scripts[0].src).toBe(`https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js?client=${CLIENT}`);
        expect(scripts[0].dataset).toEqual({ adClient: CLIENT, adFrequencyHint: "120s", adbreakTest: "on" });
        expect(pushed[0].preloadAdBreaks).toBe("on");
    });

    test("real ads carry no test mark, and a game for children says so", () => {
        new GoogleAds(silence, () => false).prepare({
            ...rules,
            secondsBetween: 5,
            google: { client: CLIENT, test: false, forChildren: true },
        });
        expect(scripts[0].dataset).toEqual({
            adClient: CLIENT,
            adFrequencyHint: "30s",
            tagForChildDirectedTreatment: "1",
            tagForUnderAgeOfConsent: "1",
        });
    });

    test("nothing is asked for before the script is there (or when it is blocked)", async () => {
        const ads = new GoogleAds(silence, () => false);
        expect(await ads.show(rules)).toBe("none");
        ads.prepare(rules);
        pushed.length = 0;
        expect(await ads.show(rules)).toBe("none");
        expect(pushed).toHaveLength(0);
    });

    test("the game is silent while an ad plays, however long that takes", async () => {
        const end = ready().show(rules);
        const { type, beforeAd, afterAd, adBreakDone } = call();
        expect(type).toBe("next");
        beforeAd!();
        expect(silence.mock.calls).toEqual([[true]]);
        vi.advanceTimersByTime(PATIENCE * 10);
        afterAd!();
        expect(silence.mock.calls).toEqual([[true], [false]]);
        adBreakDone!({ breakStatus: "viewed" });
        expect(await end).toBe("over");
    });

    test("no ad to be had: on to the others", async () => {
        const end = ready().show(rules);
        call().adBreakDone!({ breakStatus: "noAdPreloaded" });
        expect(await end).toBe("none");
        expect(silence).not.toHaveBeenCalled();
    });

    test("no answer at all: nobody waits for long", async () => {
        const end = ready().show(rules);
        vi.advanceTimersByTime(PATIENCE);
        expect(await end).toBe("none");
    });
});

describe("what the game shows of itself", () => {
    const client = path.join(import.meta.dirname, "../../client");
    const texts = JSON.parse(fs.readFileSync(path.join(client, "src/en.json"), "utf8")) as Record<string, string>;
    const everywhere = { pass: vi.fn(), aura: vi.fn(), market: vi.fn(), watch: vi.fn(), guide: vi.fn() };

    test("every one has its picture and its words, and leads to its place", () => {
        const missing: string[] = [];
        const ads = houseAds(everywhere, true, (key) => texts[key] ?? missing.push(key));
        expect(missing).toEqual([]);
        expect(ads.length).toBeGreaterThan(5);
        for (const { picture, title, text, button } of ads) {
            expect(fs.existsSync(path.join(client, "public", picture)), picture).toBe(true);
            expect(title && text && button).toBeTruthy();
        }
        for (const ad of ads) ad.press!();
        for (const [place, open] of Object.entries(everywhere)) expect(open, place).toHaveBeenCalled();
        expect(everywhere.guide).toHaveBeenCalledWith("dragon");
    });

    test("no ad for what is not there", () => {
        const places: Places = { guide() {} };
        const ads = houseAds(places, true, (key) => key);
        expect(ads.length).toBeGreaterThan(0);
        expect(ads.some((ad) => /pass|market|aura|watch/.test(ad.picture))).toBe(false);
        expect(houseAds({}, true, (key) => key)).toEqual([]);
    });

    test("on the way back to their team nobody can walk off", () => {
        for (const ad of houseAds(everywhere, false, (key) => key)) {
            expect(ad.button).toBeUndefined();
            expect(ad.press).toBeUndefined();
        }
    });

    test("the guide has a card for every ad that leads there", () => {
        const page = fs.readFileSync(path.join(client, "index.html"), "utf8");
        const opened: string[] = [];
        for (const ad of houseAds({ guide: (id) => opened.push(id) }, true, (key) => key)) ad.press!();
        for (const id of opened) expect(page).toContain(`img/guide/${id}.webp`);
    });
});
