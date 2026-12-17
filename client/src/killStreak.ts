import type { AudioManager } from "./audioManager.ts";

//
// Kill streak callouts: kills in quick succession pop a banner near the top of
// the screen (DOUBLE KILL, TRIPLE KILL, QUAD KILL, RAMPAGE) with a rising chime,
// one note more for each step up.
//

/** seconds between kills that still keep a streak going */
const WINDOW = 5;

const TIERS = [
    { name: "DOUBLE KILL", from: "#fff2b8", to: "#ffb02e", sound: "streak_02" },
    { name: "TRIPLE KILL", from: "#ffd9a0", to: "#ff6a2a", sound: "streak_03" },
    { name: "QUAD KILL", from: "#ffc2d1", to: "#ff2d5a", sound: "streak_04" },
    { name: "RAMPAGE", from: "#e9dcff", to: "#9b5cff", sound: "streak_04" },
];

const CSS = `
#kill-streak{position:fixed;left:50%;top:20%;transform:translateX(-50%);z-index:900;pointer-events:none;
text-align:center;font-family:"Roboto Condensed",Arial,sans-serif;white-space:nowrap;padding:8px 80px 10px;opacity:0;
background:linear-gradient(90deg,rgba(8,12,22,0),rgba(8,12,22,.62) 22%,rgba(8,12,22,.62) 78%,rgba(8,12,22,0))}
#kill-streak .ks-name{font-size:52px;font-weight:700;font-style:italic;letter-spacing:2px;line-height:1;
-webkit-background-clip:text;background-clip:text;color:transparent;
filter:drop-shadow(0 2px 0 rgba(0,0,0,.65)) drop-shadow(0 0 10px rgba(0,0,0,.35))}
#kill-streak .ks-count{margin-top:4px;font-size:16px;font-weight:700;letter-spacing:3px;color:#fff;
text-shadow:0 1px 2px rgba(0,0,0,.8)}
#kill-streak.ks-show{animation:ks-pop 2.1s ease-out forwards}
@keyframes ks-pop{
0%{opacity:0;transform:translateX(-50%) scale(1.7)}
7%{opacity:1;transform:translateX(-50%) scale(.94)}
12%{transform:translateX(-50%) scale(1.04)}
17%{transform:translateX(-50%) scale(1)}
78%{opacity:1;transform:translateX(-50%) translateY(0)}
100%{opacity:0;transform:translateX(-50%) translateY(-14px)}}
@media (max-width:700px){#kill-streak{padding:6px 40px 8px}#kill-streak .ks-name{font-size:32px}#kill-streak .ks-count{font-size:12px}}
`;

export class KillStreak {
    private count = 0;
    private last = -Infinity;
    private el: HTMLDivElement | null = null;

    constructor(private audioManager: AudioManager) {}

    /** the watched player got a kill */
    kill() {
        const now = performance.now() / 1000;
        this.count = now - this.last <= WINDOW ? this.count + 1 : 1;
        this.last = now;
        if (this.count < 2) return;
        const tier = TIERS[Math.min(this.count, 5) - 2];
        this.show(tier, this.count);
        this.audioManager.playSound(tier.sound, { channel: "ui", volumeScale: 0.85 });
    }

    /** forget the streak and take the banner down (a new match, or spectating someone else) */
    reset() {
        this.count = 0;
        this.last = -Infinity;
        this.el?.remove();
        this.el = null;
    }

    private show(tier: (typeof TIERS)[number], count: number) {
        if (!document.getElementById("kill-streak-css")) {
            const style = document.createElement("style");
            style.id = "kill-streak-css";
            style.textContent = CSS;
            document.head.appendChild(style);
        }
        if (!this.el) {
            const el = document.createElement("div");
            el.id = "kill-streak";
            // hidden by default, so taking the class off at the end keeps it hidden
            el.addEventListener("animationend", () => el.classList.remove("ks-show"));
            document.body.appendChild(el);
            this.el = el;
        }
        const el = this.el;
        el.innerHTML = "";
        const name = document.createElement("div");
        name.className = "ks-name";
        name.textContent = tier.name;
        name.style.backgroundImage = `linear-gradient(180deg, ${tier.from}, ${tier.to})`;
        el.appendChild(name);
        if (count > 4) {
            const sub = document.createElement("div");
            sub.className = "ks-count";
            sub.textContent = `${count} KILLS IN A ROW`;
            el.appendChild(sub);
        }
        // restart the animation
        el.classList.remove("ks-show");
        void el.offsetWidth;
        el.classList.add("ks-show");
    }
}
