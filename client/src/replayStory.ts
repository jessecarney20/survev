import { ReplayEventType, type ReplayKill, type ReplayMsg, type ReplayTrack } from "../../shared/net/replayMsg.ts";
import { math } from "../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";

//
// A match replay, told: who is who, how fast it plays (slower around your kills and at
// the end), what the picture shows (all of the map first, then closer and closer with
// the red zone) and the captions. Only numbers in here; matchReplay.ts draws it.
// "Time" is always seconds into the match, "clock" seconds into the replay.
//

export type Cast = "me" | "mate" | "killer" | "winner" | "golem" | "other";

export interface StoryPlayer {
    id: number;
    name: string;
    cast: Cast;
    track: ReplayTrack;
    /** when it comes on, and when it is gone */
    start: number;
    end: number;
    /** how it ended, if it did */
    death: ReplayKill | null;
    kills: number;
    /** how it finished; 0: still in it when the replay ends */
    rank: number;
}

export interface StoryKill extends ReplayKill {
    /** when it shows */
    clock: number;
    killer: StoryPlayer | undefined;
    target: StoryPlayer | undefined;
    /** one of yours, or you */
    mine: boolean;
}

export interface Caption {
    clock: number;
    text: string;
    tone: "me" | "bad" | "plain" | "ice" | "gold";
}

export interface View {
    x: number;
    y: number;
    /** from the middle to the edge, in world units */
    half: number;
}

export interface StoryWords {
    youGot: string;
    gotYou: string;
    /** {0} got {1} */
    got: string;
    golemWakes: string;
    golemFalls: string;
    legendary: string;
}

export interface StoryOptions {
    /** 0: nobody (watch mode) */
    me: number;
    mates: number[];
    width: number;
    height: number;
    nameOf: (id: number) => string;
    words: StoryWords;
}

/** how long the main part takes, about */
const PLAY_TIME = 17;
/** seconds of the match in a second of the replay: never slower or faster than this */
const RATE = { min: 5, max: 45 };
/** and around what matters: your kills, and how it ends */
const SLOW_RATE = 3.2;
const SLOW = { kill: 3, end: 7 };
/** the steps in which the two clocks are lined up */
const STEP = 0.25;
/** how close the picture gets, following the red zone, and at the very end */
const CLOSEST = 92;
const FINALE = { half: 58, time: 2.6 };
/** pictures a second the camera's way is worked out in, and how lazily it follows */
const VIEW_RATE = 30;
const VIEW_LAG = 0.42;
/** further than this from one second to the next is a jump, not a walk */
const JUMP = 75;

const smooth = (t: number) => {
    const x = math.clamp(t, 0, 1);
    return x * x * (3 - 2 * x);
};

export class ReplayStory {
    readonly players: StoryPlayer[];
    readonly kills: StoryKill[];
    readonly captions: Caption[] = [];
    /** seconds of the match, and of its replay */
    readonly length: number;
    readonly duration: number;
    readonly total: number;
    readonly me: StoryPlayer | undefined;
    readonly winner: StoryPlayer | undefined;
    readonly golem: StoryPlayer | undefined;

    private byId = new Map<number, StoryPlayer>();
    /** the replay's clock at every step of the match */
    private clocks: Float64Array;
    private views: Float32Array;

    constructor(readonly msg: ReplayMsg, readonly opts: StoryOptions) {
        const { interval } = msg;
        this.length = Math.max(msg.length, 1);
        const golemId = msg.events.find((e) => e.type === ReplayEventType.Golem)?.id ?? 0;
        const deaths = new Map(msg.kills.map((kill) => [kill.targetId, kill]));
        const killerId = opts.me ? deaths.get(opts.me)?.killerId ?? 0 : 0;

        const castOf = (id: number): Cast => {
            if (id === opts.me) return "me";
            if (id === golemId) return "golem";
            if (opts.mates.includes(id)) return "mate";
            if (id === killerId) return "killer";
            if (id === msg.winnerId) return opts.me ? "winner" : "me";
            return "other";
        };
        this.players = msg.tracks.filter((track) => track.points.length > 0).map((track) => {
            const death = deaths.get(track.id) ?? null;
            const lastFrame = (track.from + track.points.length - 1) * interval;
            const player: StoryPlayer = {
                id: track.id,
                name: opts.nameOf(track.id),
                cast: castOf(track.id),
                track,
                start: track.from * interval,
                // (taken once a second: whoever is there in the last frame is there to the end)
                end: death ? Math.max(death.time, lastFrame) : lastFrame + interval * 1.5 >= this.length
                    ? this.length
                    : lastFrame,
                death,
                kills: 0,
                rank: 0,
            };
            this.byId.set(track.id, player);
            return player;
        });
        // the stars are drawn on top
        const order: Cast[] = ["other", "golem", "winner", "mate", "killer", "me"];
        this.players.sort((a, b) => order.indexOf(a.cast) - order.indexOf(b.cast));
        this.me = this.byId.get(opts.me);
        this.winner = this.byId.get(msg.winnerId);
        this.golem = this.byId.get(golemId);
        this.total = msg.total - (golemId ? 1 : 0);

        // who came where
        let left = this.total;
        for (const kill of msg.kills) {
            const target = this.byId.get(kill.targetId);
            if (kill.targetId !== golemId) {
                if (target) target.rank = left;
                left--;
            }
            const killer = this.byId.get(kill.killerId);
            if (killer && killer !== target) killer.kills++;
        }
        if (this.winner) this.winner.rank = 1;

        this.clocks = this.lineUp();
        this.duration = this.clocks[this.clocks.length - 1];
        this.kills = msg.kills.map((kill) => ({
            ...kill,
            clock: this.clockAt(kill.time),
            killer: this.byId.get(kill.killerId),
            target: this.byId.get(kill.targetId),
            mine: !!opts.me && (kill.killerId === opts.me || kill.targetId === opts.me),
        }));
        this.tell();
        this.views = this.film();
    }

    playerById(id: number) {
        return this.byId.get(id);
    }

    /** how long each bit of the match takes to show, added up */
    private lineUp() {
        const { me } = this.opts;
        const { kills } = this.msg;
        const usual = 1 / math.clamp(this.length / PLAY_TIME, RATE.min, RATE.max);
        const slow = Math.max(usual, 1 / SLOW_RATE);
        const mine = me ? kills.filter((k) => k.killerId === me || k.targetId === me) : [];
        // (somebody on a spree still has to get to the end)
        const slowKill = mine.length > 9 ? math.lerp(0.4, usual, slow) : slow;
        const steps = Math.ceil(this.length / STEP);
        const clocks = new Float64Array(steps + 1);
        for (let i = 0; i < steps; i++) {
            const time = (i + 0.5) * STEP;
            let pace = usual;
            for (const kill of mine) {
                const near = smooth(1.35 - Math.abs(time - kill.time) / SLOW.kill);
                pace = Math.max(pace, math.lerp(near, usual, slowKill));
            }
            pace = Math.max(pace, math.lerp(smooth((time - (this.length - SLOW.end)) / 3.5), usual, slow));
            clocks[i + 1] = clocks[i] + pace * STEP;
        }
        return clocks;
    }

    clockAt(time: number) {
        const f = math.clamp(time / STEP, 0, this.clocks.length - 1);
        const i = Math.min(Math.floor(f), this.clocks.length - 2);
        return math.lerp(f - i, this.clocks[i], this.clocks[i + 1]);
    }

    timeAt(clock: number) {
        const { clocks } = this;
        if (clock <= 0) return 0;
        if (clock >= this.duration) return this.length;
        let [low, high] = [0, clocks.length - 1];
        while (high - low > 1) {
            const middle = (low + high) >> 1;
            if (clocks[middle] <= clock) low = middle;
            else high = middle;
        }
        const t = (clock - clocks[low]) / Math.max(1e-6, clocks[high] - clocks[low]);
        return Math.min((low + t) * STEP, this.length);
    }

    /** seconds of the match in a second of the replay, right now */
    rateAt(clock: number) {
        return (this.timeAt(clock + 0.05) - this.timeAt(clock - 0.05)) / 0.1;
    }

    /** where somebody was, or null when it was not in the match */
    posAt(player: StoryPlayer, time: number): Vec2 | null {
        if (time < player.start || time > player.end) return null;
        const { points, from } = player.track;
        const { interval } = this.msg;
        const last = points.length - 1;
        const f = time / interval - from;
        const i = Math.floor(f);
        if (i >= last) {
            // the last steps, to where it died
            if (!player.death) return points[last];
            const since = (from + last) * interval;
            const t = player.end > since ? (time - since) / (player.end - since) : 1;
            return v2.lerp(math.clamp(t, 0, 1), points[last], player.death.pos);
        }
        const [a, b, t] = [points[i], points[i + 1], f - i];
        const step = v2.distance(a, b);
        if (step > JUMP * interval) return t < 0.5 ? a : b;
        // round corners rather than sharp ones
        const reach = step * 2.5 + 2;
        const near = (p: Vec2 | undefined, to: Vec2) => (p && v2.distance(p, to) < reach ? p : to);
        const before = near(points[i - 1], a);
        const after = near(points[i + 2], b);
        const curve = (p0: number, p1: number, p2: number, p3: number) =>
            0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                + (3 * p1 - p0 - 3 * p2 + p3) * t * t * t);
        return v2.create(curve(before.x, a.x, b.x, after.x), curve(before.y, a.y, b.y, after.y));
    }

    ridingAt(player: StoryPlayer, time: number) {
        return player.track.riding[Math.floor(time / this.msg.interval) - player.track.from] ?? false;
    }

    gasAt(time: number) {
        const { gas, interval } = this.msg;
        if (!gas.length) return null;
        const f = math.clamp(time / interval, 0, gas.length - 1);
        const i = Math.min(Math.floor(f), gas.length - 1);
        const [a, b] = [gas[i], gas[Math.min(i + 1, gas.length - 1)]];
        return { pos: v2.lerp(f - i, a.pos, b.pos), rad: math.lerp(f - i, a.rad, b.rad) };
    }

    /** where the red zone moves to next */
    safeAt(time: number) {
        const { safe } = this.msg;
        for (let i = safe.length - 1; i >= 0; i--) if (safe[i].time <= time) return safe[i];
        return null;
    }

    aliveAt(time: number) {
        let left = this.total;
        for (const kill of this.msg.kills) {
            if (kill.time <= time && kill.targetId !== this.golem?.id) left--;
        }
        return Math.max(left, 0);
    }

    /** how far somebody got, on foot and on a snowmobile, in world units */
    distance(player: StoryPlayer) {
        const { points, riding } = player.track;
        const way = { foot: 0, sled: 0 };
        for (let i = 1; i < points.length; i++) {
            const step = v2.distance(points[i - 1], points[i]);
            if (step > JUMP * this.msg.interval) continue;
            way[riding[i] ? "sled" : "foot"] += step;
        }
        return way;
    }

    /** everybody, the best first; whoever is still in it comes before them */
    standings() {
        return this.players.filter((p) => p.cast !== "golem").sort((a, b) =>
            a.rank - b.rank || b.kills - a.kills || a.id - b.id
        );
    }

    private tell() {
        const { words, me } = this.opts;
        const say = (time: number, text: string, tone: Caption["tone"]) => {
            this.captions.push({ clock: this.clockAt(time), text, tone });
        };
        for (const kill of this.kills) {
            const [killer, target] = [this.opts.nameOf(kill.killerId), this.opts.nameOf(kill.targetId)];
            if (kill.targetId === this.golem?.id) say(kill.time, words.golemFalls, "ice");
            else if (me && kill.targetId === me) {
                if (kill.killerId && kill.killerId !== me) {
                    say(kill.time - 1.5, words.gotYou.replace("{0}", killer), "bad");
                }
            } else if (me && kill.killerId === me) say(kill.time, words.youGot.replace("{0}", target), "me");
            else if (!me && kill.killerId && this.aliveAt(kill.time) < 6) {
                say(kill.time, words.got.replace("{0}", killer).replace("{1}", target), "plain");
            }
        }
        for (const event of this.msg.events) {
            if (event.type === ReplayEventType.Golem) say(event.time, words.golemWakes, "ice");
            if (event.type === ReplayEventType.Legendary) say(event.time, words.legendary, "gold");
        }
        this.captions.sort((a, b) => a.clock - b.clock);
    }

    /** the caption on screen: your own things go first */
    captionAt(clock: number, showFor: number) {
        const on = this.captions.filter((c) => c.clock <= clock && clock < c.clock + showFor);
        return on.filter((c) => c.tone === "me" || c.tone === "bad").at(-1) ?? on.at(-1) ?? null;
    }

    /** what the picture shows, all the way through */
    private film() {
        const { width, height } = this.opts;
        const whole = Math.max(width, height) / 2;
        const count = Math.max(2, Math.ceil(this.duration * VIEW_RATE) + 1);
        const views = new Float32Array(count * 3);
        // it ends on whoever it is about
        const hero = this.msg.over ? this.winner ?? this.me : this.me;
        const finale = this.duration - FINALE.time;
        for (let n = 0; n < count; n++) {
            const clock = n / VIEW_RATE;
            const time = this.timeAt(clock);
            const gas = this.gasAt(time);
            const view: View = { x: width / 2, y: height / 2, half: whole };
            if (gas && gas.rad * 1.12 < whole) {
                view.half = Math.max(gas.rad * 1.12, CLOSEST);
                view.x = gas.pos.x;
                view.y = gas.pos.y;
            }
            const at = hero && this.posAt(hero, Math.min(time, hero.end));
            if (at && clock > finale) {
                view.x = at.x;
                view.y = at.y;
                view.half = Math.min(view.half, FINALE.half);
            }
            // you are never out of the picture, wherever you were
            const you = this.me && this.posAt(this.me, time);
            if (you && clock <= finale) {
                const off = Math.max(Math.abs(you.x - view.x), Math.abs(you.y - view.y)) + 14;
                view.half = Math.min(Math.max(view.half, off), whole);
            }
            views[n * 3] = view.x;
            views[n * 3 + 1] = view.y;
            views[n * 3 + 2] = view.half;
        }
        // eased both ways, so that it is not late anywhere
        const ease = 1 - Math.exp(-1 / (VIEW_RATE * VIEW_LAG));
        for (const step of [1, -1]) {
            let n = step > 0 ? 1 : count - 2;
            for (; n >= 0 && n < count; n += step) {
                for (let k = 0; k < 3; k++) {
                    views[n * 3 + k] = math.lerp(ease, views[(n - step) * 3 + k], views[n * 3 + k]);
                }
            }
        }
        return views;
    }

    viewAt(clock: number): View {
        const { views } = this;
        const f = math.clamp(clock * VIEW_RATE, 0, views.length / 3 - 1);
        const i = Math.min(Math.floor(f), views.length / 3 - 2);
        const at = (k: number) => math.lerp(f - i, views[i * 3 + k], views[i * 3 + 3 + k]);
        const half = at(2);
        // no further than the edge of the map
        const inside = (x: number, size: number) => {
            const room = Math.min(half, size / 2);
            return math.clamp(x, room, size - room);
        };
        return { x: inside(at(0), this.opts.width), y: inside(at(1), this.opts.height), half };
    }
}
