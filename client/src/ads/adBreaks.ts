import type { AdRules } from "../../../shared/types/api.ts";

//
// Ads between two matches, never during one. A match that somebody played owes one ad; it comes when
// they go on: "Play Again", "Back to the Team" or Play on the start screen. The sources are asked one
// after the other: Google's ads, the owner's own, and what the game itself has to offer.
//

/** there was none to show; it is over; or they followed it to another place in the game */
export type AdEnd = "none" | "over" | "left";

export interface AdSource {
    /** gets the next one ready while nobody waits for it */
    prepare(rules: AdRules): void;
    /** shows one, and is done when it is gone */
    show(rules: AdRules): Promise<AdEnd>;
}

export interface AdHost {
    /** the owner's rules; undefined: there are no ads here */
    rules(): AdRules | undefined;
    /** whoever has bought the battle pass sees none */
    spared(): boolean;
    /** how many matches have been played on this device */
    matches: number;
    /** in seconds */
    now(): number;
}

/** a match shorter than this (in seconds) owes no ad: somebody who was out at once wants to try again */
export const SHORT_MATCH = 45;

export class AdBreaks {
    private owed = false;
    private lastAt = -Infinity;
    private running = false;

    constructor(private readonly host: AdHost, private readonly sources: AdSource[]) {}

    /** they are out of a match after so many seconds */
    matchOver(seconds: number) {
        if (seconds < SHORT_MATCH) return;
        this.host.matches++;
        this.owed = true;
    }

    get due() {
        const { host } = this;
        const rules = host.rules();
        return !!rules && this.owed && !host.spared() && host.matches > rules.freeMatches
            && host.now() - this.lastAt >= rules.secondsBetween;
    }

    /** a match begins: at its end there may be one */
    prepare() {
        const { host } = this;
        const rules = host.rules();
        if (!rules || host.spared() || host.matches < rules.freeMatches) return;
        for (const source of this.sources) source.prepare(rules);
    }

    /** an ad if one is due, and then `go`: only once, and always, unless the ad led them elsewhere */
    async between(go: () => void) {
        // (pressed twice)
        if (this.running) return;
        const end = this.due ? await this.showOne() : "none";
        if (end !== "left") go();
    }

    /** one right now, due or not (the owner wants to see what they look like) */
    async showOne(): Promise<AdEnd> {
        const rules = this.host.rules();
        if (!rules || this.running) return "none";
        this.running = true;
        let end: AdEnd = "none";
        for (const source of this.sources) {
            try {
                end = await source.show(rules);
            } catch (err) {
                console.error("This ad did not work", err);
            }
            if (end !== "none") break;
        }
        this.running = false;
        if (end !== "none") {
            this.owed = false;
            this.lastAt = this.host.now();
        }
        return end;
    }
}
