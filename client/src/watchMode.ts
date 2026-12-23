import * as PIXI from "pixi.js-legacy";
import { SpectateAction } from "../../shared/net/spectateMsg.ts";
import type { WatchMsg } from "../../shared/net/watchMsg.ts";
import { collider } from "../../shared/utils/collider.ts";
import { math } from "../../shared/utils/math.ts";
import { DropConfig, DropState } from "../../shared/utils/sleighDrop.ts";
import { util } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { AudioManager } from "./audioManager.ts";
import type { Camera } from "./camera.ts";
import { device } from "./device.ts";
import { helpers } from "./helpers.ts";
import type { Map } from "./map.ts";
import type { Player, PlayerBarn } from "./objects/player.ts";
import type { Localization } from "./ui/localization.ts";

//
// Watch mode: a match between bots on your screen, shot like a live broadcast. The
// server picks who to follow (server/src/game/director.ts). Here the camera frames
// them together with whoever they are fighting, everyone in the picture gets a name
// and a health bar, a card along the bottom shows the two sides of the fight, and a
// wipe covers the jumps from one side of the map to the other. When the match is won
// the next one starts by itself. Markup in index.html (#ui-watch, #watch-wipe),
// looks in game.css.
//

/** how far the picture reaches to the left and right of its middle, in world units */
const SHOT = {
    normal: 31,
    riding: 37,
    /** the first seconds: a look around */
    opening: 40,
    closest: 25,
    widest: 42,
    winner: 17,
    sleigh: 68,
};
/** how far the middle of the picture gets from who it follows (the server only sends
    what is within WATCH_VIEW of them) */
const REACH = { x: 15, y: 9 };
/** a new face this close is panned to instead of cut to */
const PAN_DISTANCE = 46;
/** seconds the winner gets before the replay of the match, or before the next match without one */
const WINNER_TIME = { replay: 6.5, next: 9 };
/** the wipe starts this long before the picture changes */
const COVER = 0.45;

const COLORS = { star: 0x8fe3ff, foe: 0xff6b78, other: 0xffffff };

interface Plate {
    container: PIXI.Container;
    text: PIXI.Text;
    bar: PIXI.Graphics;
    health: number;
    color: number;
    alpha: number;
    /** under a roof: checked now and then */
    covered: boolean;
    check: number;
    seen: boolean;
}

/** one side of the card along the bottom */
class Fighter {
    private name: HTMLElement;
    private kills: HTMLElement;
    private icon: HTMLElement;
    private left: HTMLElement;
    private lost: HTMLElement;
    private number: HTMLElement;
    private last: Record<string, string> = {};

    constructor(readonly root: HTMLElement) {
        const part = (name: string) => root.querySelector<HTMLElement>(`.ui-watch-${name}`)!;
        this.name = part("name");
        this.kills = part("kills");
        this.icon = part("icon");
        this.left = part("bar-left");
        this.lost = part("bar-lost");
        this.number = part("health");
    }

    /** only touches the page when something changed */
    private put(key: string, value: string, apply: () => void) {
        if (this.last[key] === value) return;
        this.last[key] = value;
        apply();
    }

    set(name: string, kills: string, health: number, weapon: string) {
        // someone new: the trail behind the health bar starts afresh
        if (this.last.name !== name) {
            this.lost.style.transition = "none";
            this.lost.style.width = `${health}%`;
            void this.lost.offsetWidth;
            this.lost.style.transition = "";
        }
        this.put("name", name, () => (this.name.textContent = name));
        this.put("kills", kills, () => (this.kills.textContent = kills));
        this.put("health", `${health}`, () => {
            this.left.style.width = `${health}%`;
            this.lost.style.width = `${health}%`;
            this.number.textContent = `${health}`;
            this.root.classList.toggle("low", health < 30);
        });
        this.put("weapon", weapon, () => {
            const img = helpers.getSvgFromGameType(weapon);
            this.icon.style.backgroundImage = img ? `url('${img}')` : "none";
            this.icon.style.transform = helpers.getCssTransformFromGameType(weapon);
        });
    }
}

/** ms until it covers the screen (0.28 s in game.css) */
export const WIPE_TIME = 320;

/** the panel that sweeps over the screen between two places, and between two matches */
class Wipe {
    private state: "open" | "closed" = "open";
    private timer = 0;

    private get el() {
        return document.getElementById("watch-wipe");
    }

    get closed() {
        return this.state === "closed";
    }

    /** sweep in and stay; `instant`: be there already */
    close(instant = false) {
        const el = this.el;
        if (!el || this.state === "closed") return;
        this.state = "closed";
        clearTimeout(this.timer);
        el.className = instant ? "now" : "";
        void el.offsetWidth;
        el.className = instant ? "in now" : "in";
    }

    /** sweep on, off the other side */
    open() {
        const el = this.el;
        if (!el || this.state === "open") return;
        this.state = "open";
        this.title("");
        el.className = "in now";
        void el.offsetWidth;
        el.className = "out";
        this.timer = window.setTimeout(() => (el.className = ""), 600);
    }

    /** words on it, while it stays closed */
    title(text: string, sub = "") {
        const el = this.el;
        if (!el) return;
        el.querySelector("#watch-wipe-title")!.textContent = text;
        el.querySelector("#watch-wipe-sub")!.textContent = sub;
        el.classList.toggle("titled", !!text);
    }
}

export const watchWipe = new Wipe();

export class WatchMode {
    /** the name plates */
    container = new PIXI.Container();
    /** what the camera should show, in world units left and right of its middle */
    zoom = SHOT.opening;

    private msg: WatchMsg | null = null;
    private plates: Record<number, Plate> = {};
    private starId = 0;
    private cutting = false;
    private clock = 0;
    private offset = v2.create(0, 0);
    /** jump to the new framing instead of easing to it */
    private snap = true;
    private wheel = 1;
    /** the match is won: `left` seconds to the end of this stage */
    private winner: { id: number; shown: boolean; left: number; stage: "winner" | "replay" | "done" } | null = null;

    private root = document.getElementById("ui-watch")!;
    private star = new Fighter(document.getElementById("ui-watch-star")!);
    private foe = new Fighter(document.getElementById("ui-watch-foe")!);
    private card = document.getElementById("ui-watch-card")!;
    private panel = document.getElementById("ui-watch-table")!;
    private rows = [...this.root.querySelectorAll<HTMLElement>(".ui-watch-row")];
    private autoButton = document.getElementById("btn-watch-auto")!;
    private countdown = document.getElementById("ui-watch-next-match")!;
    private listeners = new AbortController();

    constructor(
        private audioManager: AudioManager,
        private localization: Localization,
        private send: (action: SpectateAction, playerId?: number) => void,
        private actions: {
            won: (player: Player) => void;
            /** plays all of the match back, over everything; false: there is nothing to play */
            replay: () => boolean;
            /** seconds until that is through */
            replayLeft: () => number;
            hasReplay: () => boolean;
            next: () => void;
            leave: () => void;
        },
    ) {
        document.body.classList.add("watching");
        this.root.classList.remove("over");
        this.card.classList.remove("versus", "on");
        const on = (id: string, run: () => void) => {
            const el = document.getElementById(id)!;
            // (a click on a button is not a click on the game)
            el.addEventListener("mousedown", (e) => e.stopPropagation(), { signal: this.listeners.signal });
            el.addEventListener("click", run, { signal: this.listeners.signal });
        };
        on("btn-watch-prev", () => this.send(SpectateAction.Prev));
        on("btn-watch-next", () => this.send(SpectateAction.Next));
        on("btn-watch-auto", () => this.send(SpectateAction.Auto));
        on("btn-watch-quit", () => this.actions.leave());
        this.panel.style.display = "none";
        this.rows.forEach((row, i) => {
            row.style.display = "none";
            on(row.id, () => {
                const pick = this.table[i];
                if (pick?.alive) this.send(SpectateAction.Follow, pick.id);
            });
        });
        window.addEventListener("wheel", (e) => {
            this.wheel = math.clamp(this.wheel * (e.deltaY > 0 ? 1.1 : 1 / 1.1), 0.7, 1.35);
        }, { signal: this.listeners.signal, passive: true });
        window.addEventListener("keydown", (e) => {
            if (e.code === "Space" && !e.repeat && !this.winner) this.send(SpectateAction.Auto);
        }, { signal: this.listeners.signal });
    }

    private table: WatchMsg["table"] = [];

    receive(msg: WatchMsg, playerBarn: PlayerBarn) {
        this.msg = msg;
        if (msg.table.length) {
            this.table = msg.table;
            this.drawTable(playerBarn);
        }
        this.autoButton.classList.toggle("on", msg.auto);
        // a jump is coming: cover the screen, and take the cover off behind it
        if (msg.cutting && !this.cutting) {
            watchWipe.close();
            this.audioManager.playSound("watch_wipe_01", { channel: "ui", volumeScale: 0.5 });
        }
        if (!msg.cutting && this.cutting) requestAnimationFrame(() => watchWipe.open());
        this.cutting = msg.cutting;
        if (msg.winnerId && !this.winner) {
            const left = this.actions.hasReplay() ? WINNER_TIME.replay : WINNER_TIME.next;
            this.winner = { id: msg.winnerId, shown: false, left, stage: "winner" };
        }
    }

    private drawTable(playerBarn: PlayerBarn) {
        this.panel.style.display = this.table.length ? "" : "none";
        this.rows.forEach((row, i) => {
            const entry = this.table[i];
            row.style.display = entry ? "" : "none";
            if (!entry) return;
            const [name, kills] = [...row.querySelectorAll<HTMLElement>("span")];
            name.textContent = playerBarn.getPlayerName(entry.id, 0, false);
            kills.textContent = `${entry.kills}`;
            row.classList.toggle("dead", !entry.alive);
            row.classList.toggle("on", entry.id === this.starId);
        });
    }

    /** once a frame, before the camera moves: where it goes */
    updateCamera(dt: number, camera: Camera, star: Player, playerBarn: PlayerBarn): Vec2 {
        this.clock += dt;
        const at = star.m_visualPos;
        if (star.__id !== this.starId) {
            const first = !this.starId;
            this.starId = star.__id;
            const toOld = v2.sub(camera.m_pos, at);
            if (!first && v2.length(toOld) < PAN_DISTANCE) {
                // next to the last one: pan over
                this.offset = toOld;
                this.snap = false;
            } else {
                this.snap = true;
                // (picked by hand, there was no warning: the cover comes off right away)
                if (!first && !watchWipe.closed) {
                    watchWipe.close(true);
                    requestAnimationFrame(() => watchWipe.open());
                }
            }
        }

        const foe = this.msg?.foeId ? playerBarn.getPlayerById(this.msg.foeId) : undefined;
        let offset = v2.create(0, 0);
        let zoom = SHOT.normal;
        if (this.winner) {
            zoom = SHOT.winner;
        } else if (foe && !foe.m_netData.m_dead) {
            // both of them, with some room around
            const to = v2.sub(foe.m_visualPos, at);
            offset = v2.mul(to, 0.5);
            zoom = math.clamp(
                Math.max(Math.abs(to.x) / 2 + 10, (Math.abs(to.y) / 2 + 7) * (16 / 9)),
                SHOT.closest,
                SHOT.widest,
            );
        } else if (star.vehicle) {
            offset = v2.mul(star.vehicle.vel, 0.3);
            zoom = SHOT.riding;
            // at the cannon: more of where it points
            if (star.atCannon) {
                const { visualTurret } = star.vehicle;
                offset = v2.add(offset, v2.create(Math.cos(visualTurret) * 8, Math.sin(visualTurret) * 5));
                zoom = SHOT.widest;
            }
        } else if (this.clock < 7) {
            zoom = SHOT.opening;
        }
        offset.x = math.clamp(offset.x, -REACH.x, REACH.x);
        offset.y = math.clamp(offset.y, -REACH.y, REACH.y);
        // the flight in: the whole sleigh, then closer and closer to whoever jumped
        const height = star.dropHeight;
        const widest = math.lerp(height, 47, DropConfig.zoom);
        if (height > 0) zoom = Math.max(SHOT.normal, math.lerp(height, SHOT.normal, SHOT.sleigh));

        this.offset = this.snap ? offset : v2.lerp(1 - Math.exp(-dt * 2.6), this.offset, offset);
        this.zoom = Math.min(zoom * (this.winner ? 1 : this.wheel), widest);
        return v2.add(at, this.offset);
    }

    /** true once after a cut: the zoom jumps too */
    takeSnap() {
        const snap = this.snap;
        this.snap = false;
        return snap;
    }

    /** once a frame, after the camera moved */
    update(dt: number, camera: Camera, star: Player, playerBarn: PlayerBarn, map: Map) {
        const msg = this.msg;
        if (!msg) return;
        this.updateCard(star, playerBarn);
        this.updatePlates(dt, camera, star, playerBarn, map);

        this.updateEnd(dt, star, playerBarn);
    }

    /** the match is won: the winner, then all of it once more on the map, then the next match */
    private updateEnd(dt: number, star: Player, playerBarn: PlayerBarn) {
        const { winner, actions } = this;
        if (!winner || winner.stage === "done") return;
        const replay = winner.stage === "winner" && actions.hasReplay();
        const player = playerBarn.getPlayerById(winner.id);
        if (!winner.shown && player && player === star) {
            winner.shown = true;
            // (the replay counts down by itself)
            this.root.classList.toggle("over", !replay);
            actions.won(player);
        }
        // (if the winner never shows up on screen it still goes on)
        winner.left = winner.stage === "replay" ? actions.replayLeft() : winner.left - dt;
        const text = this.localization.translate("watch-next-match-in")
            .replace("{0}", `${Math.max(0, Math.ceil(winner.left))}`);
        if (this.countdown.textContent !== text) this.countdown.textContent = text;
        if (winner.left < COVER && !watchWipe.closed) {
            watchWipe.close();
            watchWipe.title(this.localization.translate(replay ? "replay-title" : "watch-next-match"));
        }
        if (winner.left > 0) return;
        if (replay && actions.replay()) {
            winner.stage = "replay";
            winner.left = actions.replayLeft();
            requestAnimationFrame(() => watchWipe.open());
            return;
        }
        winner.stage = "done";
        actions.next();
    }

    private killsText(kills: number) {
        return kills === 1
            ? this.localization.translate("watch-one-kill")
            : `${kills} ${this.localization.translate("watch-kills")}`;
    }

    private healthOf(id: number) {
        return this.msg?.players.find((p) => p.id === id)?.health ?? 0;
    }

    private kills: Record<number, number> = {};

    /** somebody got a kill (the table only has the top five) */
    countKill(playerId: number, kills: number) {
        this.kills[playerId] = kills;
    }

    killsOf(id: number) {
        return Math.max(this.kills[id] ?? 0, this.table.find((r) => r.id === id)?.kills ?? 0);
    }

    private lastFoe = 0;

    private updateCard(star: Player, playerBarn: PlayerBarn) {
        const show = (side: Fighter, player: Player) => {
            side.set(
                playerBarn.getPlayerName(player.__id, 0, false),
                this.killsText(this.killsOf(player.__id)),
                this.healthOf(player.__id),
                player.m_netData.m_activeWeapon,
            );
        };
        show(this.star, star);
        this.card.classList.add("on");
        const foe = this.msg!.foeId ? playerBarn.getPlayerById(this.msg!.foeId) : undefined;
        this.card.classList.toggle("versus", !!foe && !this.winner);
        // the camera moves on to who won the fight: not on both sides while the other card closes
        this.card.classList.toggle("moved-on", !foe && this.lastFoe === star.__id);
        if (foe) {
            show(this.foe, foe);
            this.lastFoe = foe.__id;
        }
    }

    private updatePlates(dt: number, camera: Camera, star: Player, playerBarn: PlayerBarn, map: Map) {
        for (const id in this.plates) this.plates[id].seen = false;
        const scale = math.clamp(device.screenHeight / 750, 0.8, 1.6);
        for (const { id, health } of this.msg!.players) {
            const player = playerBarn.getPlayerById(id);
            if (!player || player.m_netData.m_dead) continue;
            const plate = this.plates[id] ??= this.makePlate();
            plate.seen = true;

            const color = id === star.__id ? COLORS.star : id === this.msg!.foeId ? COLORS.foe : COLORS.other;
            const name = playerBarn.getPlayerName(id, 0, false);
            if (plate.text.text !== name) plate.text.text = name;
            if (plate.health !== health || plate.color !== color) {
                plate.health = health;
                plate.color = color;
                plate.text.tint = color;
                plate.bar.clear();
                plate.bar.beginFill(0x0a1424, 0.75);
                plate.bar.drawRoundedRect(-25, -3.5, 50, 7, 3.5);
                plate.bar.endFill();
                if (health > 0) {
                    plate.bar.beginFill(health < 30 ? 0xff4757 : color === COLORS.other ? 0xd7e6f2 : color, 1);
                    plate.bar.drawRoundedRect(-23.5, -2, 47 * (health / 100), 4, 2);
                    plate.bar.endFill();
                }
            }

            plate.check -= dt;
            if (plate.check <= 0) {
                plate.check = 0.2;
                plate.covered = map.insideBuildingCeiling(collider.createCircle(player.m_pos, 0.1), true);
            }
            // (fifty names on one sleigh are too many)
            const hidden = !util.sameLayer(player.layer, star.layer)
                || (player.m_netData.m_dropState === DropState.Aboard && player !== star);
            const target = hidden ? 0 : plate.covered ? 0.45 : 1;
            plate.alpha += (target - plate.alpha) * math.clamp(dt * 8, 0, 1);
            const at = camera.m_pointToScreen(player.m_visualPos);
            plate.container.position.set(at.x, at.y - camera.m_scaleToScreen(player.m_rad + 1.1));
            plate.container.scale.set(scale);
            plate.container.alpha = plate.alpha;
            plate.container.visible = plate.alpha > 0.02;
        }
        for (const id in this.plates) {
            if (this.plates[id].seen) continue;
            this.plates[id].container.destroy({ children: true, texture: true, baseTexture: true });
            delete this.plates[id];
        }
    }

    private makePlate(): Plate {
        const text = new PIXI.Text("", {
            fontFamily: "Roboto Condensed, Arial, sans-serif",
            fontWeight: "bold",
            fontSize: 30,
            fill: 0xffffff,
            stroke: 0x0a1424,
            strokeThickness: 7,
            lineJoin: "round",
        });
        text.anchor.set(0.5, 1);
        text.scale.set(0.5);
        text.position.set(0, -5);
        const bar = new PIXI.Graphics();
        const container = new PIXI.Container();
        container.addChild(bar, text);
        this.container.addChild(container);
        return { container, text, bar, health: -1, color: -1, alpha: 0, covered: false, check: 0, seen: true };
    }

    free() {
        this.listeners.abort();
        document.body.classList.remove("watching");
        this.card.classList.remove("on", "versus");
        this.root.classList.remove("over");
        this.countdown.textContent = "";
    }
}
