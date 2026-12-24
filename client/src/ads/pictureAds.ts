import type { AdRules } from "../../../shared/types/api.ts";
import type { AdEnd, AdSource } from "./adBreaks.ts";

//
// The ads that the page shows itself: the owner's own, and what the game has to offer (houseAds.ts).
// A picture over the whole screen with a few words, marked as an ad. It can be skipped after some
// seconds and goes away by itself. The look is in css/ads.css.
//

export interface Ad {
    picture: string;
    /** what has to stay on the screen when it is cut to another shape, as in CSS: "70% 40%" */
    focus?: string;
    title: string;
    text?: string;
    button?: string;
    /** a page outside, for a new tab */
    link?: string;
    /** a place in the game */
    press?: () => void;
}

export interface PictureHost {
    /** all there are at the moment; they take turns */
    list(rules: AdRules): Ad[];
    /** whose turn it is */
    turn: number;
    text(key: string, value?: number): string;
    /** the match behind it goes on, but not as loud */
    quieter(on: boolean): void;
    /** the battle pass takes the ads away: the way there, if there is one */
    noMore(): (() => void) | undefined;
}

/** so long (in s) it stays when nobody skips it */
const LENGTH = 12;
/** nobody waits longer than this (in ms) for a picture that has not come yet */
const PATIENCE = 1500;
/** how long it takes to go away (css/ads.css) */
const FADE = 300;

interface Next {
    ad: Ad;
    image: HTMLImageElement;
    /** false: the picture is not to be had */
    loaded: Promise<boolean>;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, name: string, ...inside: Array<Node | string>) {
    const el = document.createElement(tag);
    el.className = name;
    el.append(...inside);
    return el;
}

export class PictureAds implements AdSource {
    private next?: Next;

    constructor(private readonly host: PictureHost) {}

    // (chosen anew for every match: who plays in a team now gets no ad that leads away)
    prepare(rules: AdRules) {
        this.next = this.pick(rules);
    }

    private pick(rules: AdRules): Next | undefined {
        const list = this.host.list(rules);
        if (!list.length) return undefined;
        const ad = list[this.host.turn % list.length];
        const image = new Image();
        image.className = "ad-picture";
        image.alt = "";
        image.src = ad.picture;
        // (unpacked as well: it is there at once when it is wanted)
        return { ad, image, loaded: image.decode().then(() => true, () => false) };
    }

    async show(rules: AdRules): Promise<AdEnd> {
        const next = this.next ?? this.pick(rules);
        this.next = undefined;
        if (!next) return "none";
        this.host.turn++;
        const late = new Promise<boolean>((done) => setTimeout(done, PATIENCE, false));
        if (!await Promise.race([next.loaded, late])) return "none";
        return await this.play(next, rules.skipAfter);
    }

    private play({ ad, image }: Next, skipAfter: number) {
        const { host } = this;
        const before = document.activeElement as HTMLElement | null;
        if (ad.focus) image.style.objectPosition = ad.focus;

        const count = element("span", "ad-count");
        const skip = element("button", "ad-skip", count);
        skip.type = "button";
        skip.disabled = true;
        const words = element("div", "ad-words", element("h2", "", ad.title));
        if (ad.text) words.append(element("p", "", ad.text));
        const top = element("div", "ad-top", element("b", "ad-mark", host.text("ad-mark")), host.text("ad-next"));
        const line = element("i", "ad-line");
        const screen = element("div", "", image, element("div", "ad-shade"), top, words, skip, line);
        screen.id = "ad-screen";
        screen.tabIndex = -1;
        screen.setAttribute("role", "dialog");
        screen.setAttribute("aria-modal", "true");
        screen.setAttribute("aria-label", `${host.text("ad-mark")}: ${ad.title}`);
        screen.style.setProperty("--length", `${LENGTH}s`);

        return new Promise<AdEnd>((done) => {
            let time = 0;
            let over = false;
            const end = (how: AdEnd) => {
                if (over) return;
                over = true;
                clearInterval(ticking);
                window.removeEventListener("keydown", onKey, true);
                host.quieter(false);
                screen.classList.add("gone");
                setTimeout(() => screen.remove(), FADE);
                if (screen.contains(document.activeElement)) before?.focus({ preventScroll: true });
                done(how);
            };
            const follow = (press: () => void) => {
                end("left");
                press();
            };
            const tell = () => {
                const left = Math.ceil(skipAfter - time);
                const text = left > 0 ? host.text("ad-skip-in", left) : host.text("ad-skip");
                if (count.textContent !== text) count.textContent = text;
                if (left <= 0 && skip.disabled) {
                    skip.disabled = false;
                    if (document.activeElement === screen) skip.focus({ preventScroll: true });
                }
            };
            const ticking = setInterval(() => {
                // (nobody sees it: it waits)
                if (document.hidden) return;
                time += 0.1;
                tell();
                if (time >= Math.max(LENGTH, skipAfter)) end("over");
            }, 100);
            // the match behind it must not hear the keys
            const onKey = (e: KeyboardEvent) => {
                if (e.key === "Tab" || e.ctrlKey || e.metaKey || e.altKey) return;
                e.stopImmediatePropagation();
                if (e.key === "Escape" && !skip.disabled) end("over");
            };
            window.addEventListener("keydown", onKey, true);
            for (const type of ["mousedown", "touchstart", "wheel"] as const) {
                screen.addEventListener(type, (e) => e.stopPropagation(), { passive: true });
            }
            skip.addEventListener("click", () => end("over"));

            const { press } = ad;
            if (ad.button && press) {
                const go = element("button", "ad-go", ad.button);
                go.type = "button";
                go.addEventListener("click", () => follow(press));
                words.append(go);
            } else if (ad.link) {
                const go = element("a", "ad-go", ad.button || host.text("ad-visit"));
                go.href = ad.link;
                go.target = "_blank";
                go.rel = "noopener sponsored";
                words.append(go);
            }
            const noMore = host.noMore();
            if (noMore) {
                const button = element("button", "ad-none", host.text("ad-no-more"));
                button.type = "button";
                button.addEventListener("click", () => follow(noMore));
                top.append(button);
            }
            tell();
            host.quieter(true);
            document.body.append(screen);
            screen.focus({ preventScroll: true });
        });
    }
}
