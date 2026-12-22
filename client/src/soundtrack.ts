import { math } from "../../shared/utils/math.ts";
import type { AudioManager } from "./audioManager.ts";
import { device } from "./device.ts";
import { CreateJS } from "./lib/createJS.ts";

//
// The music (client/art/prismfall3d/music.py), which follows the match: bells while the sleigh
// flies over the island and the drums once you jump; nothing at all while you look for loot and
// creep about; the dragon's own music when it (or the golem) is close; and in the last circle a
// clock that turns into the fight as soon as somebody shoots. Then a fanfare, or a few quiet notes.
//
// A piece with two layers plays both of them all the time and in step, and only fades the second
// one in and out, on the beat.
//

interface Piece {
    /** in audio/music/, a file for each layer */
    files: string[];
    bpm: number;
    /** beats until it comes round again, 0 if it is played only once */
    beats: number;
    volume: number;
}

const PIECES = {
    menu: { files: ["menu"], bpm: 84, beats: 28 * 4, volume: 0.85 },
    flight: { files: ["flight_1", "flight_2"], bpm: 124, beats: 16 * 4, volume: 0.62 },
    boss: { files: ["boss_1", "boss_2"], bpm: 138, beats: 24 * 4, volume: 0.62 },
    final: { files: ["final_1", "final_2"], bpm: 112, beats: 16 * 4, volume: 0.6 },
    victory: { files: ["victory"], bpm: 112, beats: 0, volume: 0.95 },
    defeat: { files: ["defeat"], bpm: 76, beats: 0, volume: 0.95 },
} satisfies Record<string, Piece>;
type PieceName = keyof typeof PIECES;

/** a loop's file starts this many seconds before the loop and ends as long after it */
const LAP = 0.25;
/** seconds a fade takes (to get two thirds of the way) */
const FADE = { in: 0.35, out: 1.1, up: 0.22, down: 1.7 };
/** the last circle's clock starts to tick when so many are left (of a full match) */
const FINAL = { alive: 10, of: 20 };
/** seconds without a shot or a hit before the music calms down again */
const CALM = 6;

/** what the music needs to know about a match */
export interface Mood {
    /** on the way to the island: in the sleigh, or on the way down */
    flight: "" | "ride" | "fall";
    /** a boss is around: 0 no, 0.5 yes, 1 it is fighting us */
    boss: number;
    alive: number;
    /** bullets are flying close by */
    shots: boolean;
    /** in a bunker: everything outside is far away */
    below: boolean;
    /** the results are on the screen */
    results: boolean;
}

class Playing {
    private sources: AudioBufferSourceNode[] = [];
    private gains: GainNode[] = [];
    private set: number[] = [];
    private readonly startedAt: number;
    readonly endsAt: number;
    /** seconds since it was last heard */
    silent = 0;

    constructor(readonly name: PieceName, readonly piece: Piece, buffers: AudioBuffer[]) {
        const { ctx, masterGainNode } = CreateJS.Sound;
        const loop = (piece.beats * 60) / piece.bpm;
        this.startedAt = ctx.currentTime + 0.03;
        for (const buffer of buffers) {
            const gain = ctx.createGain();
            gain.gain.setValueAtTime(0, ctx.currentTime);
            gain.connect(masterGainNode);
            const source = ctx.createBufferSource();
            source.buffer = buffer;
            if (loop) {
                // (the file goes on past both ends of the loop, so it does not matter where in
                // there it jumps back, or that decoders add a few milliseconds at the start)
                source.loop = true;
                source.loopStart = LAP / 2;
                source.loopEnd = LAP / 2 + loop;
            }
            source.connect(gain);
            source.start(this.startedAt, loop ? LAP : 0);
            this.sources.push(source);
            this.gains.push(gain);
            this.set.push(0);
        }
        this.endsAt = loop ? Infinity : this.startedAt + Math.max(...buffers.map((b) => b.duration));
    }

    /** heat: how much of the second layer */
    mix(volume: number, heat: number) {
        const { ctx } = CreateJS.Sound;
        const now = ctx.currentTime;
        for (let i = 0; i < this.gains.length; i++) {
            const to = volume * (i ? heat : 1);
            const from = this.set[i];
            if (Math.abs(to - from) < 0.002) continue;
            this.set[i] = to;
            let at = now;
            let time = to > from ? FADE.in : FADE.out;
            if (i && volume) {
                time = to > from ? FADE.up : FADE.down;
                // it comes in on the next beat
                const beat = 60 / this.piece.bpm;
                if (to > from) at = this.startedAt + Math.ceil((now - this.startedAt) / beat) * beat;
            }
            const { gain } = this.gains[i];
            // (from wherever an earlier fade has got to)
            gain.cancelScheduledValues(at);
            gain.setTargetAtTime(to, Math.max(at, now), time);
        }
    }

    stop() {
        for (const source of this.sources) {
            source.stop();
            source.disconnect();
        }
        for (const gain of this.gains) gain.disconnect();
    }
}

export class Soundtrack {
    /** is there music for what is going on? (The menu's only with the holiday theme, a match's only on its maps) */
    enabled = false;
    private buffers = new Map<string, { buffer: AudioBuffer | null; failed: boolean; idle: number }>();
    private playing: Playing[] = [];
    /** how it ended: played once, until the next match */
    private finale: "victory" | "defeat" | null = null;
    private heat = 0;
    private quiet = Infinity;
    private flown = 0;
    private bossTime = 0;
    private mostAlive = 0;
    private time = 0;

    constructor(private audioManager: AudioManager) {
        // nobody is looking: a match without its sounds would be nothing but music
        document.addEventListener("visibilitychange", () => this.render(0));
    }

    /** back to the start: a new match, or the menu */
    reset() {
        this.finale = null;
        this.heat = 0;
        this.quiet = Infinity;
        this.flown =
            this.bossTime =
            this.mostAlive =
            this.time =
                0;
        this.wanted = null;
    }

    /** the match is over for us. False if there is no music for it: too late for a fanfare once it has loaded */
    end(won: boolean) {
        if (!this.enabled || this.finale === "victory" || (won && !this.ready("victory"))) return false;
        this.finale = won ? "victory" : "defeat";
        return true;
    }

    private wanted: PieceName | null = null;
    private volume = 1;

    /** @param mood null in the menus */
    update(dt: number, mood: Mood | null) {
        this.time += dt;
        const keep = new Set<PieceName>();
        this.wanted = null;
        this.volume = 1;
        let heat = 0;
        if (!mood) {
            this.wanted = "menu";
            // (a phone has better uses for its memory)
            if (!device.mobile) keep.add("flight");
        } else {
            this.quiet = mood.shots ? 0 : this.quiet + dt;
            this.mostAlive = Math.max(this.mostAlive, mood.alive);
            // once down, the last bar may ring out
            this.flown = mood.flight ? 1.4 : this.flown - dt;
            this.bossTime = mood.boss ? 5 : this.bossTime - dt;
            const last = mood.alive > 1 && mood.alive <= FINAL.alive && this.mostAlive >= FINAL.of;
            // back to watching the others
            if (this.finale === "defeat" && !mood.results) this.finale = null;
            if (this.finale) {
                this.wanted = this.finale;
            } else if (this.flown > 0) {
                this.wanted = "flight";
                heat = mood.flight === "ride" ? 0 : 1;
            } else if (this.bossTime > 0) {
                this.wanted = "boss";
                heat = mood.boss >= 1 || this.quiet < CALM ? 1 : 0;
            } else if (last) {
                this.wanted = "final";
                heat = this.quiet < CALM || mood.alive === 2 ? 1 : 0;
            }
            if (mood.below) this.volume = 0.6;
            // what may be needed next
            if (!this.finale) {
                if (mood.flight || this.time < 10) keep.add("flight");
                if (this.time > 45) keep.add("boss");
                if (mood.alive <= FINAL.alive + 6 && this.mostAlive >= FINAL.of) keep.add("final");
                if (mood.alive <= 6) keep.add("victory");
            }
        }
        if (this.wanted) keep.add(this.wanted);
        this.heat = heat;
        if (this.enabled) {
            for (const name of keep) this.load(name);
        }
        this.render(dt);
        this.tidy(dt, keep);
    }

    private render(dt: number) {
        const { ctx } = CreateJS.Sound;
        const { audioManager } = this;
        const wanted = this.enabled && !document.hidden ? this.wanted : null;
        if (wanted && !this.playing.some((p) => p.name === wanted) && this.ready(wanted)) {
            const piece: Piece = PIECES[wanted];
            this.playing.push(new Playing(wanted, piece, piece.files.map((f) => this.buffers.get(f)!.buffer!)));
        }
        const loud = audioManager.baseVolume * math.clamp(audioManager.musicVolume, 0, 1) * this.volume;
        for (let i = this.playing.length - 1; i >= 0; i--) {
            const p = this.playing[i];
            const on = p.name === wanted;
            p.mix(on ? p.piece.volume * loud : 0, this.heat);
            p.silent = on ? 0 : p.silent + dt;
            // (a tune that was only played once is not started again: it stays here, silent)
            const over = ctx.currentTime > p.endsAt && this.finale !== p.name;
            if (p.silent > FADE.out * 6 || over) {
                p.stop();
                this.playing.splice(i, 1);
            }
        }
    }

    private ready(name: PieceName) {
        return PIECES[name].files.every((f) => this.buffers.get(f)?.buffer);
    }

    private load(name: PieceName) {
        for (const file of PIECES[name].files) {
            if (this.buffers.has(file)) continue;
            const entry = { buffer: null as AudioBuffer | null, failed: false, idle: 0 };
            this.buffers.set(file, entry);
            fetch(`audio/music/${file}.mp3`)
                .then((res) => {
                    if (!res.ok) throw new Error(`${res.status}`);
                    return res.arrayBuffer();
                })
                .then((data) =>
                    new Promise<AudioBuffer>((done, fail) => CreateJS.Sound.ctx.decodeAudioData(data, done, fail))
                )
                .then((buffer) => {
                    entry.buffer = buffer;
                })
                .catch((err) => {
                    // (tried again in a while, by tidy())
                    entry.failed = true;
                    console.error(`Failed loading music: ${file}, err:`, err);
                });
        }
    }

    /** music takes a lot of memory once it is unpacked: what is not needed any more goes (the browser still has the file) */
    private tidy(dt: number, keep: Set<PieceName>) {
        for (const name of Object.keys(PIECES) as PieceName[]) {
            const used = keep.has(name) || this.playing.some((p) => p.name === name);
            for (const file of PIECES[name].files) {
                const entry = this.buffers.get(file);
                if (!entry) continue;
                entry.idle = used && !entry.failed ? 0 : entry.idle + dt;
                if (entry.idle > 20) this.buffers.delete(file);
            }
        }
    }
}
