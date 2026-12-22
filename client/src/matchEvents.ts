import { type Announcer, WINNER } from "./announcer.ts";
import type { AudioManager } from "./audioManager.ts";

//
// The match's big moments:
// - as the field thins out, TOP 10, TOP 5 and FINAL TWO callouts (while you are
//   still in it);
// - when you win, a VICTORY banner, a fanfare and fireworks bursting over the
//   screen in festive colours, with snow-white confetti drifting down.
//

const CALLOUTS: Array<{ at: number; text: string; from: string; to: string; sub: string }> = [
    { at: 10, text: "TOP 10", from: "#e6f7ff", to: "#4fc3f7", sub: "TEN LEFT STANDING" },
    { at: 5, text: "TOP 5", from: "#fff4c2", to: "#ffb02e", sub: "FIVE LEFT" },
    { at: 2, text: "FINAL TWO", from: "#ffd1d1", to: "#ff3b4a", sub: "ONE MORE TO GO" },
];

export class MatchEvents {
    private lastAlive = -1;
    private fireworks: Fireworks | null = null;

    constructor(
        private audioManager: AudioManager,
        private announcer: Announcer,
    ) {}

    /** the number of players alive changed; `inIt` while the watched player is alive */
    alive(count: number, inIt: boolean) {
        const last = this.lastAlive;
        this.lastAlive = count;
        // the first count of a match (or after joining late) sets the baseline
        if (last < 0 || !inIt) return;
        for (const c of CALLOUTS) {
            if (count <= c.at && last > c.at) {
                this.announcer.show({ text: c.text, from: c.from, to: c.to, sub: c.sub, duration: 2.6, priority: 2 });
                this.audioManager.playSound("callout_01", { channel: "ui", volumeScale: 0.9 });
                break;
            }
        }
    }

    private firstBlood = false;

    /** someone killed someone: the first kill of the match is FIRST BLOOD */
    kill(killerName: string, local: boolean) {
        if (this.firstBlood) return;
        this.firstBlood = true;
        this.announcer.show({
            text: "FIRST BLOOD",
            from: "#ffd6d6",
            to: "#e0142f",
            sub: local ? "YOU DREW FIRST BLOOD" : `${killerName.toUpperCase()} DREW FIRST BLOOD`,
            priority: 2,
        });
        this.audioManager.playSound("callout_01", { channel: "ui", volumeScale: local ? 0.9 : 0.6 });
    }

    private leader = -1;

    /** the kill leader changed; `me` is the watched player's id */
    killLeader(id: number, kills: number, me: number) {
        const was = this.leader;
        this.leader = id;
        if (id !== me || was === me || kills < 2) return;
        this.announcer.show({
            text: "KILL LEADER",
            from: "#fff4c2",
            to: "#ffb02e",
            sub: `${kills} KILLS: THE MOST IN THE MATCH`,
            priority: 2,
            duration: 2.6,
        });
        this.audioManager.playSound("streak_03", { channel: "ui", volumeScale: 0.8 });
    }

    /** the watched player's team won. fanfare: the music does not have one of its own */
    victory(team: boolean, fanfare: boolean) {
        // (fades as the results come in: ui.ts, RESULTS_DELAY)
        this.celebrate("VICTORY", team ? "YOUR TEAM IS THE LAST STANDING" : "LAST ONE STANDING", 4.1, fanfare);
    }

    /** watch mode: someone won the match */
    winner(name: string, kills: number, fanfare: boolean) {
        this.celebrate(
            name.toUpperCase(),
            `WINS THE MATCH WITH ${kills} ${kills === 1 ? "KILL" : "KILLS"}`,
            5,
            fanfare,
        );
    }

    private celebrate(text: string, sub: string, duration: number, fanfare: boolean) {
        this.announcer.show({ text, from: "#fff7d6", to: "#ffb02e", sub, big: true, duration, priority: WINNER });
        if (fanfare) this.audioManager.playSound("victory_fanfare_01", { channel: "ui", volumeScale: 0.9 });
        this.fireworks?.stop();
        this.fireworks = new Fireworks(this.audioManager, 6.5);
    }

    reset() {
        this.lastAlive = -1;
        this.firstBlood = false;
        this.leader = -1;
        this.fireworks?.stop();
        this.fireworks = null;
    }
}

// ---------------------------------------------------------------------------
// Fireworks: a full-screen canvas over the game (clicks pass through), but behind the
// match replay, where every dot is somebody, and behind the menu. Rockets
// climb from the bottom and burst into sparks that fall and fade; confetti in
// the island's colours drifts down the whole time.
// ---------------------------------------------------------------------------

const COLOURS = ["#ff3b4a", "#ffcf4a", "#3ddc84", "#4fc3f7", "#bb9dff", "#ffffff"];

interface Spark {
    x: number;
    y: number;
    vx: number;
    vy: number;
    life: number;
    max: number;
    colour: string;
    size: number;
    rocket?: boolean;
    trail?: boolean;
}

class Fireworks {
    private canvas = document.createElement("canvas");
    private ctx = this.canvas.getContext("2d")!;
    private sparks: Spark[] = [];
    private confetti: Array<Spark & { spin: number; angle: number }> = [];
    private t = 0;
    private nextRocket = 0;
    private last = performance.now();
    private raf = 0;

    constructor(
        private audioManager: AudioManager,
        private duration: number,
    ) {
        const c = this.canvas;
        c.style.cssText = "position:fixed;inset:0;width:100%;height:100%;z-index:3;pointer-events:none";
        document.body.appendChild(c);
        this.resize();
        for (let i = 0; i < 140; i++) this.addConfetti(Math.random() * c.height);
        this.raf = requestAnimationFrame(this.frame);
    }

    private resize() {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        this.canvas.width = Math.round(window.innerWidth * dpr);
        this.canvas.height = Math.round(window.innerHeight * dpr);
    }

    private addConfetti(y: number) {
        const w = this.canvas.width;
        this.confetti.push({
            x: Math.random() * w,
            y: y - this.canvas.height * 0.1,
            vx: (Math.random() - 0.5) * 40,
            vy: 60 + Math.random() * 80,
            life: 0,
            max: 99,
            colour: COLOURS[Math.floor(Math.random() * COLOURS.length)],
            size: 5 + Math.random() * 6,
            spin: (Math.random() - 0.5) * 8,
            angle: Math.random() * Math.PI,
        });
    }

    private launch() {
        const { width: w, height: h } = this.canvas;
        this.sparks.push({
            x: w * (0.15 + Math.random() * 0.7),
            y: h + 10,
            vx: (Math.random() - 0.5) * 120,
            vy: -(h * (0.75 + Math.random() * 0.35)),
            life: 0,
            max: 0.75 + Math.random() * 0.35,
            colour: "#fff1c9",
            size: 3,
            rocket: true,
        });
    }

    private burst(x: number, y: number) {
        const colour = COLOURS[Math.floor(Math.random() * COLOURS.length)];
        const second = COLOURS[Math.floor(Math.random() * COLOURS.length)];
        const n = 70 + Math.floor(Math.random() * 40);
        const speed = this.canvas.height * (0.28 + Math.random() * 0.12);
        for (let i = 0; i < n; i++) {
            const a = (i / n) * Math.PI * 2 + Math.random() * 0.1;
            const s = speed * (0.55 + Math.random() * 0.45);
            this.sparks.push({
                x,
                y,
                vx: Math.cos(a) * s,
                vy: Math.sin(a) * s,
                life: 0,
                max: 1.1 + Math.random() * 0.7,
                colour: i % 3 ? colour : second,
                size: 2.2 + Math.random() * 2,
                trail: true,
            });
        }
        this.audioManager.playSound("firework_01", { channel: "ui", volumeScale: 0.5 + Math.random() * 0.3 });
    }

    private frame = (now: number) => {
        const dt = Math.min(0.05, (now - this.last) / 1000);
        this.last = now;
        this.t += dt;
        const { width: w, height: h } = this.canvas;
        if (w !== Math.round(window.innerWidth * Math.min(window.devicePixelRatio || 1, 2))) this.resize();
        const ctx = this.ctx;
        ctx.clearRect(0, 0, w, h);
        const fading = this.t > this.duration;
        if (!fading) {
            this.nextRocket -= dt;
            if (this.nextRocket <= 0) {
                this.launch();
                if (Math.random() < 0.35) this.launch();
                this.nextRocket = 0.35 + Math.random() * 0.4;
            }
        }
        const g = h * 0.35;
        ctx.globalCompositeOperation = "lighter";
        for (const s of this.sparks) {
            s.life += dt;
            s.x += s.vx * dt;
            s.y += s.vy * dt;
            if (s.rocket) {
                s.vy += g * 0.6 * dt;
                if (s.life >= s.max) {
                    s.life = 99;
                    this.burst(s.x, s.y);
                }
            } else {
                s.vx *= 1 - 1.6 * dt;
                s.vy = s.vy * (1 - 1.6 * dt) + g * dt;
            }
            const a = Math.max(0, 1 - s.life / s.max);
            if (a <= 0) continue;
            ctx.globalAlpha = s.rocket ? 1 : a;
            ctx.fillStyle = s.colour;
            ctx.beginPath();
            ctx.arc(s.x, s.y, s.size * (s.rocket ? 1 : 0.6 + a * 0.6) * (w / 1600 + 0.4), 0, Math.PI * 2);
            ctx.fill();
            if (s.trail && a > 0.4) {
                ctx.globalAlpha = a * 0.35;
                ctx.beginPath();
                ctx.arc(s.x - s.vx * 0.03, s.y - s.vy * 0.03, s.size * 0.6, 0, Math.PI * 2);
                ctx.fill();
            }
        }
        this.sparks = this.sparks.filter((s) => s.life < s.max);
        ctx.globalCompositeOperation = "source-over";
        for (const c of this.confetti) {
            c.x += (c.vx + Math.sin(this.t * 2 + c.angle) * 30) * dt;
            c.y += c.vy * dt;
            c.angle += c.spin * dt;
            ctx.globalAlpha = fading ? Math.max(0, 1 - (this.t - this.duration) / 1.5) : 0.95;
            ctx.fillStyle = c.colour;
            ctx.save();
            ctx.translate(c.x, c.y);
            ctx.rotate(c.angle);
            ctx.fillRect(-c.size / 2, -c.size / 4, c.size, c.size / 2 + Math.abs(Math.sin(c.angle * 2)) * c.size * 0.4);
            ctx.restore();
        }
        if (!fading) {
            for (const c of this.confetti) if (c.y > h + 20) Object.assign(c, { y: -20, x: Math.random() * w });
        }
        ctx.globalAlpha = 1;
        if (fading && this.t > this.duration + 1.6 && !this.sparks.length) {
            this.stop();
            return;
        }
        this.raf = requestAnimationFrame(this.frame);
    };

    stop() {
        cancelAnimationFrame(this.raf);
        this.canvas.remove();
    }
}
