import type * as PIXI from "pixi.js-legacy";
import type { ReplayMsg } from "../../shared/net/replayMsg.ts";
import { math } from "../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { device } from "./device.ts";
import type { Map as GameMap } from "./map.ts";
import { perfMode } from "./perfMode.ts";
import { type Cast, ReplayStory, type StoryPlayer } from "./replayStory.ts";
import { canGiveFiles, giveFile } from "./saveFile.ts";
import { canSaveFilm, type FilmFile, saveFilm } from "./saveFilm.ts";
import type { Localization } from "./ui/localization.ts";

//
// The match replay on the results screen: the whole match in about twenty seconds, on
// the map. Everybody is a dot with a tail, your own way glows, kills flash where they
// happened and the red zone closes in. It can be paused and dragged through, made
// bigger (with a table of how everyone finished: pick someone to follow their way), and
// saved as a video, which happens right here in the browser. In watch mode it runs
// between two matches, with the winner's way glowing.
//
// The server writes the match down (server/src/game/replay.ts), replayStory.ts turns
// that into a story, this file draws it. Markup in index.html (#ui-replay), looks in
// game.css.
//

const COLOR: Record<Cast, string> = {
    me: "#ffd24a",
    mate: "#7df0a8",
    killer: "#ff5b6b",
    winner: "#d3a8ff",
    golem: "#74ecff",
    other: "#cfe4ff",
};
/** whose name gets its place first */
const WEIGHT: Record<Cast, number> = { me: 5, mate: 4, killer: 3, winner: 2, golem: 1, other: 0 };
const TONE = { me: "#ffd96a", bad: "#ff8d98", plain: "#ffffff", ice: "#a6f1ff", gold: "#ffd96a" };
const FONT = "\"Roboto Condensed\", Arial, sans-serif";

/** ready this many seconds before the results show */
const HEAD_START = 0.6;
/** seconds the last picture stays, in the video */
const HOLD = 3;
/** a caption stays this long */
const CAPTION = 1.7;
/** what a world unit is worth (the dial of the snowmobiles says 3 km/h to a unit a second) */
const METERS = 3 / 3.6;
/** the picture of the map, and the ways people went on it, in pixels */
const MAP_SIZE = 2048;
const WEB_SIZE = 1536;
/** points a second on the ways of those who matter */
const WAY_RATE = 2;
/** on a phone the picture shrinks, but what is written on it only this far */
const SMALLEST = 0.75;
/** and the names of the places are left out below this many pixels */
const ROOM_FOR_PLACES = 380;
/** the video: how big, and pictures a second */
const VIDEO = { size: 1080, rate: 60 };

export interface ReplayScene {
    map: GameMap;
    renderer: PIXI.IRenderer;
    canvasMode: boolean;
    nameOf: (id: number) => string;
    /** 0: only watched */
    me: number;
    mates: number[];
    /** seconds until the results are there to be seen */
    delay: number;
    /** next to them, behind a button when there is no room, or full screen between two watched matches */
    place: "aside" | "button" | "tv";
    /** false when they are gone again */
    visible: () => boolean;
}

function makeCanvas(size: number) {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    return canvas;
}

const easeOut = (t: number) => 1 - (1 - math.clamp(t, 0, 1)) ** 3;

/** draws any moment of a story, at any size */
class Painter {
    /** someone whose way is drawn on top of everyone's */
    pick: StoryPlayer | null = null;
    /** pixels of the picture to a pixel of the page: nothing gets too small to read */
    density = 1;

    private web = makeCanvas(WEB_SIZE);
    private webTime = 0;
    private ways = new Map<StoryPlayer, Vec2[]>();
    private glows: Record<string, HTMLCanvasElement> = {};

    constructor(
        readonly story: ReplayStory,
        /** the map by night */
        readonly map: HTMLCanvasElement,
        readonly places: Array<{ name: string; pos: Vec2 }>,
        /** what the map is called */
        readonly title: string,
        readonly localization: Localization,
    ) {}

    private glow(color: string) {
        let sprite = this.glows[color];
        if (!sprite) {
            sprite = this.glows[color] = makeCanvas(64);
            const ctx = sprite.getContext("2d")!;
            const light = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
            light.addColorStop(0, `${color}ff`);
            light.addColorStop(0.18, `${color}9c`);
            light.addColorStop(0.45, `${color}38`);
            light.addColorStop(1, `${color}00`);
            ctx.fillStyle = light;
            ctx.fillRect(0, 0, 64, 64);
        }
        return sprite;
    }

    /** where everyone has been so far, added to as the match goes on */
    private weave(time: number) {
        const { story, web } = this;
        const ctx = web.getContext("2d")!;
        if (time < this.webTime) {
            ctx.clearRect(0, 0, WEB_SIZE, WEB_SIZE);
            this.webTime = 0;
        }
        if (time <= this.webTime) return;
        const { width, height } = story.opts;
        const { interval } = story.msg;
        const step = Math.max(interval / 2, 0.5);
        const at = (pos: Vec2) => [(pos.x / width) * WEB_SIZE, (1 - pos.y / height) * WEB_SIZE] as const;
        const line = (players: StoryPlayer[]) => {
            ctx.beginPath();
            for (const player of players) {
                let last: Vec2 | null = null;
                for (let t = this.webTime;; t = Math.min(t + step, time)) {
                    const pos = story.posAt(player, t);
                    if (pos && last && v2.distance(pos, last) < 90) ctx.lineTo(...at(pos));
                    else if (pos) ctx.moveTo(...at(pos));
                    last = pos;
                    if (t >= time) break;
                }
            }
            ctx.stroke();
        };
        ctx.lineJoin = "round";
        ctx.strokeStyle = COLOR.other;
        ctx.globalAlpha = 0.2;
        ctx.lineWidth = 3;
        line(story.players.filter((p) => p.cast === "other" && p.start <= time && p.end >= this.webTime));
        ctx.globalAlpha = 1;
        this.webTime = time;
    }

    /** the way of somebody who matters, two points a second */
    private wayOf(player: StoryPlayer) {
        let way = this.ways.get(player);
        if (!way) {
            way = [];
            for (let t = player.start; t < player.end + 1 / WAY_RATE; t += 1 / WAY_RATE) {
                const pos = this.story.posAt(player, Math.min(t, player.end));
                if (pos) way.push(pos);
            }
            this.ways.set(player, way);
        }
        return way;
    }

    /** the ways of those who matter, as thin up close as from far away, and older parts fainter */
    private paintWays(
        ctx: CanvasRenderingContext2D,
        time: number,
        k: number,
        X: (x: number) => number,
        Y: (y: number) => number,
    ) {
        const CHUNK = 20;
        ctx.lineJoin = "round";
        ctx.lineCap = "butt";
        for (const player of this.story.players) {
            if (player.cast === "other" || player === this.pick || player.start >= time) continue;
            const way = this.wayOf(player);
            const until = (Math.min(time, player.end) - player.start) * WAY_RATE;
            const main = player.cast === "me";
            ctx.strokeStyle = COLOR[player.cast];
            for (let from = 0; from < until; from += CHUNK) {
                const age = time - player.start - from / WAY_RATE;
                const fresh = 1 - math.clamp((age - 20) / 110, 0, 1);
                ctx.beginPath();
                let last: Vec2 | null = null;
                for (let i = from; i <= Math.min(from + CHUNK, way.length - 1, Math.floor(until)); i++) {
                    const pos = way[i];
                    if (last && v2.distance(last, pos) < 55) ctx.lineTo(X(pos.x), Y(pos.y));
                    else ctx.moveTo(X(pos.x), Y(pos.y));
                    last = pos;
                }
                if (main) {
                    ctx.globalAlpha = 0.05 + 0.13 * fresh;
                    ctx.lineWidth = 7 * k;
                    ctx.stroke();
                }
                ctx.globalAlpha = main ? 0.25 + 0.6 * fresh : 0.12 + 0.4 * fresh;
                ctx.lineWidth = (main ? 2 : 1.4) * k;
                ctx.stroke();
            }
        }
        ctx.globalAlpha = 1;
    }

    paint(ctx: CanvasRenderingContext2D, size: number, clock: number) {
        const { story } = this;
        const { width, height } = story.opts;
        const time = story.timeAt(clock);
        const view = story.viewAt(clock);
        const whole = Math.max(width, height) / 2;
        /** a pixel of a picture 600 pixels wide */
        const k = Math.max(size / 600, this.density * SMALLEST);
        const scale = size / (view.half * 2);
        /** things get bigger up close, but not as much as the map does */
        const grow = k * Math.pow(whole / view.half, 0.38);
        const X = (x: number) => (x - view.x) * scale + size / 2;
        const Y = (y: number) => (view.y - y) * scale + size / 2;
        const near = (pos: Vec2, edge = 20) => {
            const [x, y] = [X(pos.x), Y(pos.y)];
            return x > -edge * k && y > -edge * k && x < size + edge * k && y < size + edge * k;
        };
        const light = (color: string, pos: Vec2, rad: number, alpha = 1) => {
            ctx.globalAlpha = alpha;
            ctx.drawImage(this.glow(color), X(pos.x) - rad, Y(pos.y) - rad, rad * 2, rad * 2);
            ctx.globalAlpha = 1;
        };

        ctx.save();
        ctx.imageSmoothingQuality = "high";
        ctx.fillStyle = "#0a1424";
        ctx.fillRect(0, 0, size, size);

        // the map, and everyone's ways on it
        const layer = (picture: HTMLCanvasElement) => {
            const [px, py] = [picture.width / width, picture.height / height];
            ctx.drawImage(
                picture,
                (view.x - view.half) * px,
                (height - view.y - view.half) * py,
                view.half * 2 * px,
                view.half * 2 * py,
                0,
                0,
                size,
                size,
            );
        };
        layer(this.map);
        this.weave(time);
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = math.lerp(math.clamp((whole / view.half - 1) / 3.5, 0, 1), 0.9, 0.34);
        layer(this.web);
        ctx.globalAlpha = 1;
        ctx.globalCompositeOperation = "source-over";

        // the red zone, and where it goes next
        const gas = story.gasAt(time);
        if (gas) {
            const [x, y, rad] = [X(gas.pos.x), Y(gas.pos.y), gas.rad * scale];
            ctx.beginPath();
            ctx.rect(0, 0, size, size);
            ctx.arc(x, y, rad, 0, Math.PI * 2, true);
            ctx.fillStyle = "rgba(168, 24, 36, 0.4)";
            ctx.fill("evenodd");
            ctx.beginPath();
            ctx.arc(x, y, rad, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(255, 96, 84, 0.28)";
            ctx.lineWidth = 7 * k;
            ctx.stroke();
            ctx.strokeStyle = "rgba(255, 158, 140, 0.95)";
            ctx.lineWidth = 1.6 * k;
            ctx.stroke();
        }
        const safe = story.safeAt(time);
        if (safe && gas && safe.rad < gas.rad - 1) {
            ctx.beginPath();
            ctx.arc(X(safe.pos.x), Y(safe.pos.y), safe.rad * scale, 0, Math.PI * 2);
            ctx.strokeStyle = "rgba(255, 255, 255, 0.55)";
            ctx.lineWidth = 1.2 * k;
            ctx.setLineDash([5 * k, 5 * k]);
            ctx.stroke();
            ctx.setLineDash([]);
        }

        if (size / this.density > ROOM_FOR_PLACES) this.paintPlaces(ctx, k, X, Y, near);

        // where people fell
        const cross = (pos: Vec2, r: number) => {
            const [x, y] = [X(pos.x), Y(pos.y)];
            ctx.moveTo(x - r, y - r);
            ctx.lineTo(x + r, y + r);
            ctx.moveTo(x + r, y - r);
            ctx.lineTo(x - r, y + r);
        };
        for (const mine of [false, true]) {
            ctx.beginPath();
            for (const kill of story.kills) {
                if (kill.clock <= clock && kill.mine === mine && near(kill.pos)) {
                    cross(kill.pos, (mine ? 3.8 : 2.7) * grow);
                }
            }
            ctx.lineCap = "round";
            ctx.strokeStyle = "rgba(6, 14, 28, 0.8)";
            ctx.lineWidth = (mine ? 4.4 : 3) * grow;
            ctx.stroke();
            ctx.strokeStyle = mine ? COLOR.me : "rgba(255, 141, 152, 0.75)";
            ctx.lineWidth = (mine ? 2.2 : 1.3) * grow;
            ctx.stroke();
        }

        this.paintWays(ctx, time, k, X, Y);
        if (this.pick) this.paintPick(ctx, time, k, X, Y);
        this.paintTails(ctx, clock, time, grow, X, Y);

        // everyone
        const here = story.players.map((player) => ({ player, pos: story.posAt(player, time) })).filter((
            p,
        ): p is { player: StoryPlayer; pos: Vec2 } => !!p.pos && near(p.pos));
        ctx.globalCompositeOperation = "lighter";
        for (const { player, pos } of here) {
            const star = player.cast !== "other";
            light(COLOR[player.cast], pos, (star ? 20 : 9) * grow, star ? 0.85 : 0.6);
        }
        ctx.globalCompositeOperation = "source-over";
        for (const { player, pos } of here) {
            const star = player.cast !== "other" || player === this.pick;
            const rad = (player.cast === "golem" ? 5.4 : star ? 4.4 : 2.6) * grow;
            ctx.beginPath();
            ctx.arc(X(pos.x), Y(pos.y), rad, 0, Math.PI * 2);
            ctx.fillStyle = COLOR[player.cast];
            ctx.strokeStyle = star ? "#ffffff" : "rgba(8, 18, 36, 0.7)";
            ctx.lineWidth = (star ? 1.5 : 0.8) * grow;
            ctx.fill();
            ctx.stroke();
        }

        this.paintKills(ctx, clock, time, grow, X, Y, light);

        // names: yours, whoever got you once they are near, and everybody when few are left
        const few = here.length < 7;
        const me = here.find((p) => p.player === story.me);
        const taken: Array<{ x: number; y: number; half: number }> = [];
        const tall = 13.5 * k;
        for (const { player, pos } of here.sort((a, b) => WEIGHT[b.player.cast] - WEIGHT[a.player.cast])) {
            const close = me && v2.distance(me.pos, pos) < 130 && story.duration - clock < 6;
            // (nobody's own replay: the winner is the one to follow)
            const named = player === this.pick || player.cast === "me" || few || player.cast === "mate"
                || (player.cast === "killer" && close)
                || (player.cast === "winner" && story.duration - clock < 6);
            // (whoever just fell has the mark of the kill there)
            if (!named || (player.death && player.death.time <= time)) continue;
            const name = player === story.me ? this.localization.translate("replay-you") : player.name;
            ctx.font = `700 ${tall}px ${FONT}`;
            const half = ctx.measureText(name).width / 2 + 3 * k;
            const x = X(pos.x);
            // over the dot, or under it when another name is there already
            const free = (y: number) =>
                !taken.some((t) => Math.abs(t.x - x) < t.half + half && Math.abs(t.y - y) < tall * 1.05);
            const [over, under] = [Y(pos.y) - 8 * grow, Y(pos.y) + 7 * grow + tall];
            const y = free(over) ? over : free(under) ? under : over - tall;
            taken.push({ x, y, half });
            this.text(ctx, name, x, y, tall, {
                color: player === this.pick ? "#ffffff" : COLOR[player.cast],
                align: "center",
            });
        }

        this.paintFrame(ctx, size, k, clock, time);
        ctx.restore();
    }

    private text(
        ctx: CanvasRenderingContext2D,
        text: string,
        x: number,
        y: number,
        size: number,
        { color = "#ffffff", align = "left" as CanvasTextAlign, weight = 700, shade = true, italic = false } = {},
    ) {
        ctx.font = `${italic ? "italic " : ""}${weight} ${size}px ${FONT}`;
        ctx.textAlign = align;
        if (shade) {
            ctx.lineJoin = "round";
            ctx.strokeStyle = "rgba(6, 13, 26, 0.75)";
            ctx.lineWidth = size * 0.22;
            ctx.strokeText(text, x, y);
        }
        ctx.fillStyle = color;
        ctx.fillText(text, x, y);
        return ctx.measureText(text).width;
    }

    private paintPlaces(
        ctx: CanvasRenderingContext2D,
        k: number,
        X: (x: number) => number,
        Y: (y: number) => number,
        near: (pos: Vec2) => boolean,
    ) {
        const { width, height } = this.story.opts;
        ctx.globalAlpha = 0.5;
        for (const place of this.places) {
            const pos = v2.create(place.pos.x * width, (1 - place.pos.y) * height);
            if (!near(pos)) continue;
            this.text(ctx, place.name, X(pos.x), Y(pos.y), 12 * k, { align: "center", color: "#bcd6f5" });
        }
        ctx.globalAlpha = 1;
    }

    /** the whole way of whoever was picked from the table */
    private paintPick(
        ctx: CanvasRenderingContext2D,
        time: number,
        k: number,
        X: (x: number) => number,
        Y: (y: number) => number,
    ) {
        const player = this.pick!;
        const end = Math.min(time, player.end);
        ctx.beginPath();
        let last: Vec2 | null = null;
        for (let t = player.start; t <= end; t += 0.5) {
            const pos = this.story.posAt(player, t);
            if (!pos) continue;
            if (last && v2.distance(last, pos) < 90) ctx.lineTo(X(pos.x), Y(pos.y));
            else ctx.moveTo(X(pos.x), Y(pos.y));
            last = pos;
        }
        ctx.lineJoin = "round";
        ctx.strokeStyle = "rgba(6, 14, 28, 0.6)";
        ctx.lineWidth = 5 * k;
        ctx.stroke();
        ctx.strokeStyle = "#ffffff";
        ctx.lineWidth = 2 * k;
        ctx.stroke();
    }

    /** the last few steps of everyone, brighter towards where they are */
    private paintTails(
        ctx: CanvasRenderingContext2D,
        clock: number,
        time: number,
        grow: number,
        X: (x: number) => number,
        Y: (y: number) => number,
    ) {
        const { story } = this;
        const bits = 9;
        const tail = math.clamp(story.rateAt(clock) * 0.55, 2, 15);
        const jump = Math.max(60, (tail / bits) * 60);
        ctx.lineCap = "round";
        for (const star of [false, true]) {
            const players = story.players.filter((p) =>
                (p.cast !== "other") === star && p.start < time && p.end > time - tail
            );
            const ways = players.map((p) =>
                Array.from({ length: bits + 1 }, (_, i) => story.posAt(p, time - tail * (1 - i / bits)))
            );
            for (let i = 1; i <= bits; i++) {
                const t = i / bits;
                // (the ordinary ones all at once: they look the same)
                const draw = (group: number[], color: string) => {
                    ctx.beginPath();
                    for (const n of group) {
                        const [a, b] = [ways[n][i - 1], ways[n][i]];
                        if (!a || !b || v2.distance(a, b) > jump) continue;
                        ctx.moveTo(X(a.x), Y(a.y));
                        ctx.lineTo(X(b.x), Y(b.y));
                    }
                    ctx.strokeStyle = color;
                    ctx.globalAlpha = t * t * (star ? 0.95 : 0.7);
                    ctx.lineWidth = (star ? 1 + 3 * t : 0.6 + 1.6 * t) * grow;
                    ctx.stroke();
                };
                if (!star) draw(players.map((_, n) => n), COLOR.other);
                else players.forEach((p, n) => draw([n], COLOR[p.cast]));
            }
        }
        ctx.globalAlpha = 1;
    }

    private paintKills(
        ctx: CanvasRenderingContext2D,
        clock: number,
        time: number,
        grow: number,
        X: (x: number) => number,
        Y: (y: number) => number,
        light: (color: string, pos: Vec2, rad: number, alpha?: number) => void,
    ) {
        const { story } = this;
        for (const kill of story.kills) {
            const age = clock - kill.clock;
            if (age < 0 || age > 1.6) continue;
            const own = kill.targetId === story.me?.id;
            const color = own ? COLOR.killer : kill.mine ? COLOR.me : "#ff9aa5";
            const size = own ? 2.2 : kill.mine ? 1.6 : 1;
            const [x, y] = [X(kill.pos.x), Y(kill.pos.y)];
            ctx.globalCompositeOperation = "lighter";
            if (age < 0.35) light(color, kill.pos, 26 * size * grow, 1 - age / 0.35);
            // the shot
            const from = kill.killer && kill.killer !== kill.target && story.posAt(kill.killer, time);
            if (from && age < 0.4) {
                ctx.beginPath();
                ctx.moveTo(X(from.x), Y(from.y));
                ctx.lineTo(x, y);
                ctx.strokeStyle = color;
                ctx.globalAlpha = 1 - age / 0.4;
                ctx.lineWidth = 1.8 * grow;
                ctx.stroke();
            }
            for (const [late, reach] of kill.mine ? [[0, 24], [0.18, 34]] : [[0, 15]]) {
                const t = (age - late) / 0.8;
                if (t <= 0 || t >= 1) continue;
                ctx.beginPath();
                ctx.arc(x, y, (3 + reach * easeOut(t)) * size * 0.8 * grow, 0, Math.PI * 2);
                ctx.strokeStyle = color;
                ctx.globalAlpha = (1 - t) * 0.9;
                ctx.lineWidth = 2 * (1 - t) * grow + 0.4;
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
            ctx.globalCompositeOperation = "source-over";
            if (kill.mine && !own) {
                const t = age / 1.6;
                ctx.globalAlpha = 1 - t ** 3;
                this.text(ctx, `+1 ${kill.target?.name ?? ""}`, x, y - (10 + 14 * easeOut(t)) * grow, 9 * grow, {
                    color: COLOR.me,
                    align: "center",
                });
                ctx.globalAlpha = 1;
            }
        }
    }

    /** the time, how many are left, the caption, and how it ended */
    private paintFrame(ctx: CanvasRenderingContext2D, size: number, k: number, clock: number, time: number) {
        const { story, localization } = this;
        const shade = ctx.createLinearGradient(0, 0, 0, 74 * k);
        shade.addColorStop(0, "rgba(6, 13, 26, 0.78)");
        shade.addColorStop(1, "rgba(6, 13, 26, 0)");
        ctx.fillStyle = shade;
        ctx.fillRect(0, 0, size, 74 * k);
        ctx.textBaseline = "alphabetic";
        const minutes = Math.floor(time / 60);
        const seconds = `${Math.floor(time % 60)}`.padStart(2, "0");
        this.text(ctx, `${minutes}:${seconds}`, 16 * k, 35 * k, 27 * k, { shade: false });
        this.text(ctx, this.title, size / 2, 33 * k, 17 * k, {
            align: "center",
            italic: true,
            color: "#bcd6f5",
            shade: false,
        });
        const word = localization.translate("replay-alive");
        const wide = this.text(ctx, word, size - 16 * k, 35 * k, 15 * k, {
            align: "right",
            weight: 400,
            color: "#bcd6f5",
            shade: false,
        });
        this.text(ctx, `${story.aliveAt(time)}`, size - 22 * k - wide, 35 * k, 27 * k, {
            align: "right",
            shade: false,
        });

        const ribbon = (y: number, tall: number, alpha: number) => {
            const dark = ctx.createLinearGradient(0, 0, size, 0);
            dark.addColorStop(0, "rgba(6, 13, 26, 0)");
            dark.addColorStop(0.24, `rgba(6, 13, 26, ${0.8 * alpha})`);
            dark.addColorStop(0.76, `rgba(6, 13, 26, ${0.8 * alpha})`);
            dark.addColorStop(1, "rgba(6, 13, 26, 0)");
            ctx.fillStyle = dark;
            ctx.fillRect(0, y, size, tall);
        };
        const done = clock - story.duration + 0.5;
        const caption = story.captionAt(clock, CAPTION);
        if (caption && done < 0) {
            const age = clock - caption.clock;
            const alpha = Math.min(1, age / 0.14, (CAPTION - age) / 0.35);
            ribbon(size - 66 * k, 38 * k, alpha);
            ctx.globalAlpha = alpha;
            this.text(ctx, caption.text, size / 2, size - 40 * k, 21 * k * (1 + 0.25 * (1 - easeOut(age / 0.2))), {
                align: "center",
                color: TONE[caption.tone],
                italic: true,
                shade: false,
            });
            ctx.globalAlpha = 1;
        }
        if (done > 0) this.paintEnd(ctx, size, k, math.clamp(done / 0.45, 0, 1), ribbon);
    }

    private paintEnd(
        ctx: CanvasRenderingContext2D,
        size: number,
        k: number,
        alpha: number,
        ribbon: (y: number, tall: number, alpha: number) => void,
    ) {
        const { story, localization } = this;
        const hero = story.me ?? story.winner;
        if (!hero) return;
        ribbon(size - 104 * k, 82 * k, alpha);
        ctx.globalAlpha = alpha;
        const rise = 10 * k * (1 - easeOut(alpha));
        const rank = hero.rank || story.aliveAt(story.length) + (hero.death ? 1 : 0);
        const title = story.me
            ? `#${rank} ${localization.translate("replay-of").replace("{0}", `${story.total}`)}`
            : localization.translate("replay-wins").replace("{0}", hero.name);
        this.text(ctx, title, size / 2, size - 62 * k + rise, 34 * k, {
            align: "center",
            color: rank === 1 || !story.me ? COLOR.me : "#ffffff",
            italic: true,
            shade: false,
        });
        const way = story.distance(hero);
        const far = (units: number) => {
            const meters = units * METERS;
            return meters < 1000 ? `${Math.round(meters / 10) * 10} m` : `${(meters / 1000).toFixed(1)} km`;
        };
        const facts = [
            `${hero.kills} ${localization.translate(hero.kills === 1 ? "replay-kill" : "replay-kills")}`,
            localization.translate("replay-on-foot").replace("{0}", far(way.foot)),
        ];
        if (way.sled > 60) facts.push(localization.translate("replay-by-sled").replace("{0}", far(way.sled)));
        this.text(ctx, facts.join("   ·   "), size / 2, size - 36 * k + rise, 15.5 * k, {
            align: "center",
            color: "#c9dcf2",
            weight: 400,
            shade: false,
        });
        ctx.globalAlpha = 1;
    }
}

export class MatchReplay {
    private root = document.getElementById("ui-replay")!;
    private stats = document.getElementById("ui-stats")!;
    private canvas = document.getElementById("ui-replay-canvas") as HTMLCanvasElement;
    private line = document.getElementById("ui-replay-line") as HTMLCanvasElement;
    private list = document.getElementById("ui-replay-list")!;
    private saveButton = document.getElementById("ui-replay-save")!;
    private nextButton = document.getElementById("ui-replay-next")!;
    private rows = new Map<number, HTMLElement>();

    private msg: ReplayMsg | null = null;
    private scene: ReplayScene | null = null;
    private painter: Painter | null = null;
    private clock = 0;
    private playing = false;
    private frame = 0;
    private last = 0;
    private wait = 0;
    /** the last picture has been drawn, nothing moves */
    private settled = false;
    /** a video is being made (saveFilm.ts) */
    private saving: { stopped: boolean } | null = null;
    /** made, but they have not taken it yet */
    private film: FilmFile | null = null;
    private canGive = false;
    private timer = 0;
    private listeners = new AbortController();

    constructor(private localization: Localization) {
        void canGiveFiles().then((can) => {
            this.canGive = can;
            this.buttons();
        });
        const { signal } = this.listeners;
        const on = (id: string, run: () => void) => {
            const el = document.getElementById(id)!;
            el.addEventListener("click", run, { signal });
        };
        // (nothing in here is meant for the game underneath)
        for (const type of ["mousedown", "mouseup", "touchstart", "touchend", "wheel"]) {
            this.root.addEventListener(type, (e) => e.stopPropagation(), { signal, passive: true });
        }
        on("ui-replay-play", () => this.toggle());
        on("ui-replay-canvas", () => this.toggle());
        on("ui-replay-grow", () => this.grow(!this.big));
        on("ui-replay-open", () => {
            this.grow(true);
            this.play(0);
        });
        on("ui-replay-rest", () => this.start(0));
        on("ui-replay-save", () => this.save());
        on("ui-replay-next", () => this.skip());
        window.addEventListener("keydown", (e) => {
            if (e.code === "Space" && !e.repeat && this.scene?.place === "tv") this.skip();
        }, { signal });
        const seek = (e: PointerEvent) => {
            const box = this.line.getBoundingClientRect();
            const t = math.clamp((e.clientX - box.left) / Math.max(1, box.width), 0, 1);
            this.clock = t * (this.painter?.story.duration ?? 0);
            this.settled = false;
        };
        this.line.addEventListener("pointerdown", (e) => {
            if (!this.painter || this.saving) return;
            const before = this.playing;
            this.playing = false;
            seek(e);
            this.line.setPointerCapture(e.pointerId);
            const drag = new AbortController();
            this.line.addEventListener("pointermove", seek, { signal: drag.signal });
            const drop = () => {
                drag.abort();
                this.playing = before && this.clock < this.painter!.story.duration;
                this.buttons();
            };
            for (const type of ["pointerup", "pointercancel"] as const) {
                this.line.addEventListener(type, drop, { signal: drag.signal });
            }
        }, { signal });
    }

    get big() {
        return this.root.classList.contains("big");
    }

    /** it comes just before the results do, and once more when the match is over */
    receive(msg: ReplayMsg) {
        this.msg = msg;
        // still looking at the results: there is more to see now
        if (this.scene) this.root.classList.add("more");
    }

    /** the server has sent all of the match, to the end */
    get whole() {
        return !!this.msg?.over;
    }

    /** the results are about to show; false: there is nothing to play */
    open(scene: ReplayScene): boolean {
        if (!this.msg) return false;
        this.close();
        this.scene = scene;
        const { place } = scene;
        this.stats.classList.toggle("with-replay", place === "aside");
        this.root.classList.toggle("aside", place === "aside");
        this.root.classList.toggle("tv", place === "tv");
        const home = place === "tv" ? document.getElementById("ui-game")! : this.stats;
        if (this.root.parentElement !== home) home.append(this.root);
        if (place === "tv") {
            // (behind the wipe)
            this.grow(true);
            return this.start(0.5);
        }
        // (the picture of the map takes a moment: not while the last shot is still ringing)
        this.timer = window.setTimeout(() => this.start(HEAD_START), Math.max(0, scene.delay - HEAD_START) * 1000);
        return true;
    }

    /** seconds until it has all been shown; it stands still while somebody looks closer */
    get left() {
        if (!this.painter) return 0;
        if (this.saving) return HOLD;
        return Math.max(0, this.painter.story.duration - this.clock) + HOLD - this.after;
    }

    /** on to the next match */
    private skip() {
        if (!this.painter) return;
        if (this.saving) this.saving.stopped = true;
        this.saving = null;
        this.playing = false;
        this.clock = this.painter.story.duration;
        this.after = Math.max(this.after, HOLD - 0.5);
        this.settled = false;
        this.buttons();
    }

    private start(delay: number): boolean {
        const { msg, scene } = this;
        if (!msg || !scene) return false;
        this.stop();
        this.root.classList.remove("more");
        const { map } = scene;
        const word = (key: string) => this.localization.translate(key);
        const story = new ReplayStory(msg, {
            me: scene.me,
            mates: scene.mates,
            width: map.width,
            height: map.height,
            nameOf: scene.nameOf,
            words: {
                youGot: word("replay-you-got"),
                gotYou: word("replay-got-you"),
                got: word("replay-got"),
                golemWakes: word("replay-golem-wakes"),
                golemFalls: word("replay-golem-falls"),
                legendary: word("replay-legendary"),
            },
        });
        const size = device.mobile || perfMode.enabled ? MAP_SIZE / 2 : MAP_SIZE;
        const picture = this.painter?.map ?? map.getPicture(scene.renderer, scene.canvasMode, size);
        if (!picture) return false;
        const { name } = map.getMapDef().desc;
        this.painter = new Painter(story, picture, map.mapData.places, name, this.localization);
        this.fillList();
        this.root.classList.add("on");
        this.showMyRow();
        this.wait = delay;
        this.play(0);
        return true;
    }

    private play(clock: number) {
        if (!this.painter) return;
        this.clock = clock;
        this.after = 0;
        this.playing = true;
        this.settled = false;
        this.buttons();
        cancelAnimationFrame(this.frame);
        this.last = performance.now();
        // (the first picture at once: no empty frame to look at)
        this.tick(this.last);
    }

    private toggle() {
        if (!this.painter || this.saving) return;
        if (this.clock >= this.painter.story.duration) this.play(0);
        else {
            this.playing = !this.playing;
            this.buttons();
        }
    }

    private grow(big: boolean) {
        this.root.classList.toggle("big", big);
        this.settled = false;
        this.buttons();
        this.showMyRow();
    }

    /** the table starts where you are in it */
    private showMyRow() {
        const row = this.rows.get(this.painter?.story.me?.id ?? 0);
        if (row) this.list.scrollTop = row.offsetTop - this.list.offsetTop - this.list.clientHeight / 2;
    }

    private buttons() {
        const over = !!this.painter && this.clock >= this.painter.story.duration;
        this.root.dataset.state = this.playing ? "playing" : over ? "over" : "paused";
        this.saveButton.style.display = this.canGive && canSaveFilm() ? "" : "none";
    }

    private tick = (now: number) => {
        const { painter, scene } = this;
        if (!painter || !scene) return;
        // (the results screen has been left)
        if (!scene.visible()) {
            this.close();
            return;
        }
        this.frame = requestAnimationFrame(this.tick);
        const dt = Math.min((now - this.last) / 1000, 0.25);
        this.last = now;
        const { duration } = painter.story;
        if (this.wait > 0) {
            this.wait -= dt;
        } else if (this.playing) {
            this.clock = Math.min(this.clock + dt, duration);
            if (this.clock >= duration) {
                this.playing = false;
                this.buttons();
            }
        }
        const resized = [this.canvas, this.line].map((canvas) => this.fit(canvas)).some(Boolean);
        painter.density = this.density;
        if (this.settled && !resized) return;
        // at rest, with the last effects run out
        this.settled = !this.playing && this.afterglow(dt);
        if (!this.saving) painter.paint(this.canvas.getContext("2d")!, this.canvas.width, this.clock + this.after);
        this.paintLine();
        this.updateList();
        if (scene.place === "tv") {
            const text = this.localization.translate("watch-next-match-in")
                .replace("{0}", `${Math.ceil(this.left)}`);
            if (this.nextButton.textContent !== text) this.nextButton.textContent = text;
        }
    };

    /** after the end the rings of the last kill still run out, and the result comes up */
    private after = 0;
    private afterglow(dt: number) {
        const { duration } = this.painter!.story;
        if (this.clock < duration) {
            this.after = 0;
            return true;
        }
        this.after = Math.min(this.after + dt, HOLD);
        return this.after >= HOLD;
    }

    private get density() {
        return Math.min(window.devicePixelRatio || 1, 2);
    }

    /** as many pixels as the screen has for it */
    private fit(canvas: HTMLCanvasElement) {
        const ratio = this.density;
        const [w, h] = [Math.round(canvas.clientWidth * ratio), Math.round(canvas.clientHeight * ratio)];
        if (!w || !h || (canvas.width === w && canvas.height === h)) return false;
        canvas.width = w;
        canvas.height = h;
        return true;
    }

    /** the bar under the picture: when people died, your kills, and where we are */
    private paintLine() {
        const { line, clock } = this;
        const { story } = this.painter!;
        const ctx = line.getContext("2d")!;
        const [w, h] = [line.width, line.height];
        const k = h / 34;
        const x = (at: number) => (at / story.duration) * w;
        ctx.clearRect(0, 0, w, h);
        const count = Math.max(20, Math.floor(w / (7 * k)));
        const bars = new Array<number>(count).fill(0);
        for (const kill of story.kills) bars[Math.min(count - 1, Math.floor((kill.clock / story.duration) * count))]++;
        const most = Math.max(...bars, 2);
        const base = h - 9 * k;
        for (let i = 0; i < count; i++) {
            const played = (i + 0.5) / count < clock / story.duration;
            const tall = (2 + (bars[i] / most) * 18) * k;
            ctx.fillStyle = played ? "#8fe3ff" : "rgba(190, 214, 240, 0.32)";
            ctx.fillRect((i / count) * w + k, base - tall, w / count - 2 * k, tall);
        }
        ctx.fillStyle = "rgba(190, 214, 240, 0.25)";
        ctx.fillRect(0, base + 2 * k, w, 2 * k);
        ctx.fillStyle = "#8fe3ff";
        ctx.fillRect(0, base + 2 * k, x(clock), 2 * k);
        for (const kill of story.kills) {
            if (!kill.mine) continue;
            ctx.beginPath();
            ctx.arc(x(kill.clock), base + 3 * k, 3.4 * k, 0, Math.PI * 2);
            ctx.fillStyle = kill.targetId === story.me?.id ? COLOR.killer : COLOR.me;
            ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(math.clamp(x(clock), 5 * k, w - 5 * k), base + 3 * k, 5 * k, 0, Math.PI * 2);
        ctx.fillStyle = "#ffffff";
        ctx.fill();
    }

    /** how everyone finished */
    private fillList() {
        const { story } = this.painter!;
        this.rows.clear();
        this.list.replaceChildren(
            ...story.standings().map((player) => {
                const row = document.createElement("a");
                row.className = `ui-replay-row ${player.cast}`;
                const cell = (name: string, text: string) => {
                    const span = document.createElement("span");
                    span.className = `ui-replay-row-${name}`;
                    span.textContent = text;
                    row.append(span);
                };
                cell("rank", player.rank ? `${player.rank}` : "–");
                cell("name", player.name);
                cell("kills", `${player.kills}`);
                row.addEventListener("click", () => {
                    const painter = this.painter!;
                    painter.pick = painter.pick === player ? null : player;
                    for (const [id, el] of this.rows) el.classList.toggle("on", id === painter.pick?.id);
                    this.settled = false;
                });
                this.rows.set(player.id, row);
                return row;
            }),
        );
    }

    private updateList() {
        if (!this.big) return;
        const { story } = this.painter!;
        const time = story.timeAt(this.clock);
        for (const player of story.players) {
            this.rows.get(player.id)?.classList.toggle("dead", !!player.death && player.death.time <= time);
        }
    }

    /** the whole replay as a file, made picture by picture; a second click stops it */
    private async save() {
        const { painter } = this;
        if (this.saving) this.saving.stopped = true;
        if (!painter || this.saving) return;
        if (this.film) return void this.give(this.film);
        const saving = this.saving = { stopped: false };
        this.playing = false;
        this.after = 0;
        this.buttons();
        const { story } = painter;
        const canvas = makeCanvas(VIDEO.size);
        const ctx = canvas.getContext("2d")!;
        const own = new Painter(story, painter.map, painter.places, painter.title, this.localization);
        own.pick = painter.pick;
        const seconds = story.duration + HOLD;
        const file = await saveFilm({
            canvas,
            seconds,
            rate: VIDEO.rate,
            paint: (clock) => own.paint(ctx, VIDEO.size, clock),
            stopped: () => saving.stopped,
            progress: (share) => {
                // the same picture on the screen
                this.canvas.getContext("2d")!.drawImage(canvas, 0, 0, this.canvas.width, this.canvas.height);
                this.clock = Math.min(share * seconds, story.duration);
                this.settled = false;
                const word = this.localization.translate("replay-saving");
                this.saveButton.textContent = word.replace("{0}", `${Math.floor(share * 100)}`);
            },
        });
        if (file && !saving.stopped) void this.give(file);
        this.saveButton.textContent = this.localization.translate("replay-save");
        // (closed, or already at something else)
        if (this.saving !== saving) return;
        this.saving = null;
        if (file) {
            this.clock = story.duration;
            // (between two matches: a last look before the next one)
            this.after = this.scene?.place === "tv" ? 0 : HOLD;
        }
        this.settled = false;
        this.buttons();
    }

    /** what they did not take is kept, so that the next click does not have to make it again */
    private async give(film: FilmFile) {
        this.film = film;
        const taken = await giveFile(`match-replay.${film.type}`, film.blob);
        if (taken && this.film === film) this.film = null;
    }

    private stop() {
        clearTimeout(this.timer);
        cancelAnimationFrame(this.frame);
        if (this.saving) this.saving.stopped = true;
        this.saving = null;
        this.playing = false;
        this.after = 0;
    }

    /** the results screen is gone */
    close() {
        this.stop();
        this.film = null;
        this.scene = null;
        this.painter = null;
        this.rows.clear();
        this.list.replaceChildren();
        this.stats.classList.remove("with-replay");
        this.root.classList.remove("on", "big", "more", "aside", "tv");
    }

    free() {
        this.close();
        this.msg = null;
        this.listeners.abort();
    }
}
