import { math } from "../../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Player } from "../objects/player.ts";

//
// How a boss is doing: its name and its health at the top of the screen, for whoever is
// near one (the Ice Dragon, the Frost Golem). What it has just lost stays pale for a
// moment before it goes, so a good burst shows.
//

const CSS = `
#boss-bar{position:absolute;left:50%;top:10px;transform:translate(-50%,-14px);z-index:2;pointer-events:none;opacity:0;
width:min(400px,42vw);transition:opacity .35s,transform .35s;font-family:"Roboto Condensed",Arial,sans-serif;text-align:center}
#boss-bar.on{opacity:1;transform:translate(-50%,0)}
#boss-bar .bb-name{font-size:17px;font-weight:700;font-style:italic;letter-spacing:.16em;line-height:20px;color:#eafaff;
text-shadow:0 1px 2px rgba(0,0,0,.85),0 0 6px rgba(0,0,0,.55)}
#boss-bar .bb-track{position:relative;height:13px;margin-top:2px;border-radius:4px;overflow:hidden;background:rgba(6,12,24,.72);
box-shadow:0 0 0 2px rgba(214,244,255,.82),0 2px 8px rgba(0,0,0,.5)}
#boss-bar .bb-left,#boss-bar .bb-lost{position:absolute;inset:0;transform-origin:0 50%}
#boss-bar .bb-lost{background:#fff;opacity:.8}
#boss-bar .bb-left{background:linear-gradient(180deg,#c9f4ff,#4bbcff 45%,#1c7ff0)}
#boss-bar.low .bb-left{background:linear-gradient(180deg,#ffd9d0,#ff6a4d 45%,#d92b1f)}
#boss-bar .bb-marks{position:absolute;inset:0;
background:repeating-linear-gradient(90deg,transparent 0,transparent calc(10% - 1px),rgba(6,12,24,.5) calc(10% - 1px),rgba(6,12,24,.5) 10%)}
#boss-bar.hit .bb-track{animation:bb-hit .16s}
@keyframes bb-hit{0%{filter:brightness(1.7)}100%{filter:none}}
@media (max-width:850px),(max-width:1050px) and (max-height:500px){#boss-bar{top:5px;width:min(230px,34vw)}
#boss-bar .bb-name{font-size:11px;line-height:13px}#boss-bar .bb-track{height:7px;margin-top:1px;box-shadow:0 0 0 1px rgba(214,244,255,.82)}}
@media (max-width:850px) and (orientation:portrait){#boss-bar{top:176px;width:52vw}}
/* the scopes make room for it */
@media (min-width:851px) and (min-height:501px),(min-width:1051px){#ui-top-center-scopes-wrapper{transition:opacity .5s,top .35s}
body.boss-near #ui-top-center-scopes-wrapper{top:42px}}
`;

interface Boss {
    name: string;
    pos: Vec2;
    healthT: number;
    /** it is shown to whoever is closer than this */
    near: number;
    /** seconds since anything was heard of it */
    age: number;
}

/** a boss nobody has heard of for this long is not there any more */
const FORGET = 4;

export class BossBar {
    private bosses = new Map<string, Boss>();
    private el: HTMLElement | null = null;
    private name: HTMLElement | null = null;
    private left: HTMLElement | null = null;
    private lost: HTMLElement | null = null;
    private showing = "";
    /** seconds since it was last hurt */
    private sinceHit = Infinity;
    /** for the music: 0 there is none, 0.5 one is around, 1 it is close or being shot at */
    presence = 0;
    private lostT = 1;
    private hold = 0;
    private last = { left: -1, lost: -1 };

    /** how one is doing (as often as anything is known) */
    set(id: string, name: string, pos: Vec2, healthT: number, near: number) {
        const boss = this.bosses.get(id);
        if (boss) {
            if (healthT < boss.healthT - 0.0005 && this.showing === id) this.hit();
            boss.pos = pos;
            boss.healthT = healthT;
            boss.age = 0;
        } else if (healthT > 0) {
            this.bosses.set(id, { name, pos, healthT, near, age: 0 });
        }
    }

    remove(id: string) {
        this.bosses.delete(id);
    }

    private hit() {
        this.hold = 0.45;
        this.sinceHit = 0;
        const { el } = this;
        if (!el || el.classList.contains("hit")) return;
        el.classList.add("hit");
        setTimeout(() => el.classList.remove("hit"), 160);
    }

    private build() {
        if (this.el) return;
        if (!document.getElementById("boss-bar-css")) {
            const style = document.createElement("style");
            style.id = "boss-bar-css";
            style.textContent = CSS;
            document.head.appendChild(style);
        }
        const el = document.createElement("div");
        el.id = "boss-bar";
        const add = (parent: HTMLElement, name: string) => {
            const part = document.createElement("div");
            part.className = name;
            parent.appendChild(part);
            return part;
        };
        this.name = add(el, "bb-name");
        const track = add(el, "bb-track");
        this.lost = add(track, "bb-lost");
        this.left = add(track, "bb-left");
        add(track, "bb-marks");
        (document.getElementById("ui-game") ?? document.body).appendChild(el);
        this.el = el;
    }

    update(dt: number, player: Player) {
        let id = "";
        let nearest = Infinity;
        for (const [key, boss] of this.bosses) {
            boss.age += dt;
            if (boss.age > FORGET) {
                this.bosses.delete(key);
                continue;
            }
            if (player.layer & 1) continue;
            // (a little further once it is up, so it does not come and go)
            const dist = v2.distance(player.m_visualPos, boss.pos) - (key === this.showing ? 12 : 0);
            if (dist > boss.near || dist > nearest) continue;
            nearest = dist;
            id = key;
        }
        if (id !== this.showing) {
            if (id) {
                this.build();
                this.name!.textContent = this.bosses.get(id)!.name;
                this.lostT = this.bosses.get(id)!.healthT;
            }
            this.showing = id;
            this.el?.classList.toggle("on", !!id);
            document.body.classList.toggle("boss-near", !!id);
        }
        const boss = this.bosses.get(id);
        this.sinceHit += dt;
        this.presence = !boss ? 0 : nearest < 32 || this.sinceHit < 8 ? 1 : 0.5;
        if (!boss) return;
        this.hold -= dt;
        if (this.hold <= 0) this.lostT = Math.max(boss.healthT, this.lostT - dt * 0.35);
        this.lostT = Math.max(this.lostT, boss.healthT);
        const left = math.clamp(Math.round(boss.healthT * 1000) / 1000, 0, 1);
        const lost = Math.round(this.lostT * 1000) / 1000;
        if (left !== this.last.left) {
            this.last.left = left;
            this.left!.style.transform = `scaleX(${left})`;
            this.el!.classList.toggle("low", left < 0.25);
        }
        if (lost !== this.last.lost) {
            this.last.lost = lost;
            this.lost!.style.transform = `scaleX(${lost})`;
        }
    }

    free() {
        this.bosses.clear();
        this.el?.remove();
        this.el = null;
        document.body.classList.remove("boss-near");
        this.showing = "";
        this.presence = 0;
        this.last = { left: -1, lost: -1 };
    }
}
