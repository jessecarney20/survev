//
// The announcer: big callouts that pop near the top of the screen on a dark
// ribbon (kill streaks, TOP 10, BLIZZARD, VICTORY). One banner at a time; a new
// callout replaces the one showing.
//

export interface Announcement {
    text: string;
    /** gradient of the lettering, top to bottom */
    from: string;
    to: string;
    sub?: string;
    big?: boolean;
    /** seconds on screen (default 2.1) */
    duration?: number;
    /** a callout never replaces a more important one still showing (VICTORY over the rest) */
    priority?: number;
}

/** the priority of the winner's callout (matchEvents.ts) */
export const WINNER = 9;

const CSS = `
#announcer{position:fixed;left:50%;top:24%;transform:translateX(-50%);z-index:900;pointer-events:none;opacity:0;
text-align:center;font-family:"Roboto Condensed",Arial,sans-serif;white-space:nowrap;padding:8px 80px 10px;
background:linear-gradient(90deg,rgba(8,12,22,0),rgba(8,12,22,.62) 22%,rgba(8,12,22,.62) 78%,rgba(8,12,22,0))}
#announcer .an-name,#announcer .an-sub{width:max-content;margin-left:auto;margin-right:auto}
#announcer .an-name{font-size:52px;font-weight:700;font-style:italic;letter-spacing:.04em;line-height:1;
-webkit-background-clip:text;background-clip:text;color:transparent;
filter:drop-shadow(0 2px 0 rgba(0,0,0,.65)) drop-shadow(0 0 10px rgba(0,0,0,.35))}
#announcer.an-big{top:19%;padding:14px 120px 16px}
#announcer.an-big .an-name{font-size:96px;letter-spacing:.06em}
#announcer .an-sub{margin-top:6px;font-size:16px;font-weight:700;letter-spacing:.19em;color:#fff;
text-shadow:0 1px 2px rgba(0,0,0,.8)}
#announcer.an-big .an-sub{font-size:22px;letter-spacing:.22em}
#announcer.an-show{animation:an-pop 2.1s ease-out forwards}
@keyframes an-pop{
0%{opacity:0;transform:translateX(-50%) scale(1.7)}
7%{opacity:1;transform:translateX(-50%) scale(.94)}
12%{transform:translateX(-50%) scale(1.04)}
17%{transform:translateX(-50%) scale(1)}
80%{opacity:1;transform:translateX(-50%) translateY(0)}
100%{opacity:0;transform:translateX(-50%) translateY(-14px)}}
/* on lower screens: above the red zone messages (#ui-announcement), which come at the same moments */
@media (max-height:860px){#announcer,#announcer.an-big{top:auto;bottom:calc(100% - 174px)}
#announcer.an-big .an-name{font-size:76px}}
@media (max-width:850px),(max-height:480px){#announcer,#announcer.an-big{padding:6px 40px 8px}
#announcer .an-name{font-size:32px}#announcer.an-big .an-name{font-size:46px}
#announcer .an-sub{font-size:12px}#announcer.an-big .an-sub{font-size:14px}}
@media (max-height:480px){#announcer,#announcer.an-big{bottom:calc(100% - 82px)}}
/* on a phone held upright: below the map and the timers */
@media (max-width:850px) and (orientation:portrait){#announcer,#announcer.an-big{top:172px;bottom:auto;padding:8px 10px 10px}}
`;

export class Announcer {
    private el: HTMLDivElement | null = null;
    private showing = { priority: 0, until: 0 };

    /** @param busy is something open that callouts would only cover? The winner is still announced. */
    constructor(private busy: () => boolean = () => false) {}

    show(a: Announcement) {
        const now = performance.now();
        const priority = a.priority ?? 0;
        if (priority < WINNER && this.busy()) return;
        if (priority < this.showing.priority && now < this.showing.until) return;
        this.showing = { priority, until: now + (a.duration ?? 2.1) * 1000 };
        if (!document.getElementById("announcer-css")) {
            const style = document.createElement("style");
            style.id = "announcer-css";
            style.textContent = CSS;
            document.head.appendChild(style);
        }
        if (!this.el) {
            const el = document.createElement("div");
            el.id = "announcer";
            // hidden by default, so taking the class off at the end keeps it hidden
            el.addEventListener("animationend", () => el.classList.remove("an-show"));
            document.body.appendChild(el);
            this.el = el;
        }
        const el = this.el;
        el.innerHTML = "";
        const name = document.createElement("div");
        name.className = "an-name";
        name.textContent = a.text;
        name.style.backgroundImage = `linear-gradient(180deg, ${a.from}, ${a.to})`;
        el.appendChild(name);
        if (a.sub) {
            const sub = document.createElement("div");
            sub.className = "an-sub";
            sub.textContent = a.sub;
            el.appendChild(sub);
        }
        el.classList.toggle("an-big", !!a.big);
        // a long name on a narrow phone: smaller, until it fits
        const room = window.innerWidth - 20;
        for (const line of el.children as Iterable<HTMLElement>) {
            const wide = line.offsetWidth;
            if (wide > room) line.style.fontSize = `${(parseFloat(getComputedStyle(line).fontSize) * room) / wide}px`;
        }
        el.style.animationDuration = `${a.duration ?? 2.1}s`;
        // restart the animation
        el.classList.remove("an-show");
        void el.offsetWidth;
        el.classList.add("an-show");
    }

    /** take the banner down (a new match) */
    clear() {
        this.el?.remove();
        this.el = null;
        this.showing = { priority: 0, until: 0 };
    }
}
