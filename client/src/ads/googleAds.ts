import type { AdRules } from "../../../shared/types/api.ts";
import type { AdEnd, AdSource } from "./adBreaks.ts";

//
// Google's ads for browser games ("H5 Games Ads", the Ad Placement API). Its script takes everything
// through one list, `window.adsbygoogle`: settings once, then a call for every break in the game.
// https://developers.google.com/ad-placement/apis
//

const SCRIPT = "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js";

/** nobody waits longer than this (in ms) for an ad that does not come */
export const PATIENCE = 4000;

interface AdBreak {
    /** "next": between two rounds */
    type: "next";
    name: string;
    beforeAd: () => void;
    afterAd: () => void;
    /** always comes, also when there was no ad */
    adBreakDone: (info: { breakStatus?: string }) => void;
}

interface AdConfig {
    preloadAdBreaks?: "on" | "auto";
    sound?: "on" | "off";
    onReady?: () => void;
}

declare global {
    interface Window {
        adsbygoogle?: { push(what: AdBreak | AdConfig): void };
    }
}

export class GoogleAds implements AdSource {
    private asked = false;
    private ready = false;

    constructor(
        /** the game is silent while an ad plays */
        private readonly silence: (on: boolean) => void,
        private readonly muted: () => boolean,
    ) {}

    private push(what: AdBreak | AdConfig) {
        window.adsbygoogle ??= [] as Array<AdBreak | AdConfig>;
        window.adsbygoogle.push(what);
    }

    prepare({ google, secondsBetween }: AdRules) {
        if (!google || this.asked) return;
        this.asked = true;
        const script = document.createElement("script");
        script.async = true;
        script.crossOrigin = "anonymous";
        script.src = `${SCRIPT}?client=${encodeURIComponent(google.client)}`;
        const { dataset } = script;
        dataset.adClient = google.client;
        // (Google allows no more than one in 30 seconds)
        dataset.adFrequencyHint = `${Math.max(30, Math.round(secondsBetween))}s`;
        if (google.test) dataset.adbreakTest = "on";
        if (google.forChildren) {
            dataset.tagForChildDirectedTreatment = "1";
            dataset.tagForUnderAgeOfConsent = "1";
        }
        // (when it does not load - most likely an ad blocker - `ready` stays false, and the others are asked)
        document.head.append(script);
        this.push({ preloadAdBreaks: "on", onReady: () => (this.ready = true) });
    }

    show({ google }: AdRules) {
        if (!google || !this.ready) return Promise.resolve<AdEnd>("none");
        return new Promise<AdEnd>((done) => {
            let playing = false;
            const patience = setTimeout(() => done("none"), PATIENCE);
            this.push({ sound: this.muted() ? "off" : "on" });
            this.push({
                type: "next",
                name: "next-match",
                beforeAd: () => {
                    playing = true;
                    clearTimeout(patience);
                    this.silence(true);
                },
                afterAd: () => this.silence(false),
                adBreakDone: ({ breakStatus }) => {
                    clearTimeout(patience);
                    done(playing || breakStatus === "viewed" || breakStatus === "dismissed" ? "over" : "none");
                },
            });
        });
    }
}
