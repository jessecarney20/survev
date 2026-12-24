import type { FindGameBody, FindGameResponse, GameWsDisconnectReason, SiteInfoRes } from "../../../shared/types/api.ts";
import {
    type AccountNews,
    type FromMatch,
    OFFLINE_MODES,
    type OfflineBots,
    type OfflineMatch,
    type ToMatch,
} from "../../../shared/types/offline.ts";
import { Keeper } from "./keeper.ts";

//
// The game without a server: this script runs before the game's own and stands in
// for everything the game would ask one for. Matches run in a worker (server/src/offline/),
// the socket to them is made of messages, and so is signing in: the accounts are in there
// too. The game itself does not notice. `pnpm offline` puts it together.
//

const BOTS_KEY = "survev_offline_bots";
const MODE_KEY = "survev_offline_mode";
const HOST = "offline.invalid";

const read = (key: string) => {
    try {
        return JSON.parse(localStorage.getItem(key) ?? "null");
    } catch {
        return null;
    }
};

const write = (key: string, value: unknown) => {
    try {
        localStorage.setItem(key, JSON.stringify(value));
    } catch {
        // storage blocked: it lasts until the page closes
    }
};

//
// The match
//

const threads = navigator.hardwareConcurrency || 4;
const phone = window.matchMedia?.("(pointer: coarse)").matches ?? false;
// a match with fifty players is a lot of work for a small device: it steps less often there, with fewer bots
const small = phone || threads <= 4;

const worker = new Worker("js/match.js");
const send = (msg: ToMatch, transfer: ArrayBuffer[] = []) => worker.postMessage(msg, transfer);

const savedBots = read(BOTS_KEY) as OfflineBots | null;
const bots: OfflineBots = {
    botCount: typeof savedBots?.botCount === "number" ? savedBots.botCount : phone ? 30 : threads <= 4 ? 40 : 50,
    difficulty: savedBots?.difficulty ?? "real",
};

function matchFor(modeIdx: number, watch: boolean): OfflineMatch {
    const { mapName, teamMode } = OFFLINE_MODES[modeIdx] ?? OFFLINE_MODES[0];
    return { mapName, teamMode, watch };
}

let sockets = 0;
const open = new Map<number, MatchSocket>();
let asks = 0;
const waiting = new Map<number, (answer: unknown) => void>();

/** asks the worker something. Nothing comes back when it does not know, or is not there any more */
function askMatch<T>(question: (ask: number) => ToMatch): Promise<T | undefined> {
    const ask = ++asks;
    return new Promise((done) => {
        waiting.set(ask, done as (answer: unknown) => void);
        send(question(ask));
    });
}

function answered(ask: number, answer: unknown) {
    waiting.get(ask)?.(answer);
    waiting.delete(ask);
}

const keeper = new Keeper((accounts, merge) => send({ op: "accounts", accounts, merge }));
keeper.onChange = () => window.dispatchEvent(new Event("survev-kept"));

worker.onmessage = (event: MessageEvent<FromMatch>) => {
    const msg = event.data;
    switch (msg.op) {
        case "found":
            answered(msg.ask, msg);
            break;
        case "answer":
            answered(msg.ask, msg);
            break;
        case "accounts":
            keeper.keep(msg.accounts, msg.who);
            if (msg.news) window.dispatchEvent(new CustomEvent<AccountNews>("survev-account", { detail: msg.news }));
            break;
        case "opened":
            open.get(msg.socket)?.opened();
            break;
        case "message":
            open.get(msg.socket)?.onmessage?.({ data: msg.data });
            break;
        case "closed":
            open.get(msg.socket)?.closed(msg.reason);
            break;
        case "bots":
            write(BOTS_KEY, msg.bots);
            break;
    }
};
worker.onerror = (event) => {
    console.error("The match stopped:", event.message, event.filename, event.lineno);
    for (const socket of [...open.values()]) socket.closed("server_crashed");
    for (const ask of [...waiting.keys()]) answered(ask, undefined);
};

send({
    op: "start",
    tps: small ? 60 : 100,
    bots,
    first: matchFor(read(MODE_KEY) ?? 0, false),
    accounts: keeper.accounts ?? null,
    who: keeper.who,
});
keeper.start();

// the match waits while nobody is looking
const onVisibility = () => send({ op: "pause", paused: document.hidden });
document.addEventListener("visibilitychange", onVisibility);
if (document.hidden) onVisibility();

/** what the game uses of a WebSocket, to the match in the worker */
class MatchSocket {
    static readonly CONNECTING = 0;
    static readonly OPEN = 1;
    static readonly CLOSING = 2;
    static readonly CLOSED = 3;
    readonly CONNECTING = 0;
    readonly OPEN = 1;
    readonly CLOSING = 2;
    readonly CLOSED = 3;

    binaryType = "arraybuffer";
    readonly bufferedAmount = 0;
    readyState = 0;

    onopen: (() => void) | null = null;
    onmessage: ((event: { data: ArrayBuffer }) => void) | null = null;
    onerror: ((event: unknown) => void) | null = null;
    onclose: ((event: { code: number; reason: string }) => void) | null = null;

    private readonly id = ++sockets;
    /** the ping test: its messages come straight back */
    private readonly echo: boolean;

    constructor(url: string | URL) {
        const { pathname } = new URL(url);
        this.echo = pathname === "/ptc";
        if (this.echo) {
            setTimeout(() => this.opened());
            return;
        }
        open.set(this.id, this);
        send({ op: "open", socket: this.id, match: pathname.slice(1) });
    }

    opened() {
        if (this.readyState !== this.CONNECTING) return;
        this.readyState = this.OPEN;
        this.onopen?.();
    }

    closed(reason?: GameWsDisconnectReason) {
        if (this.readyState === this.CLOSED) return;
        this.readyState = this.CLOSED;
        open.delete(this.id);
        this.onclose?.({ code: reason ? 3000 : 1000, reason: reason ?? "" });
    }

    send(data: BufferSource) {
        if (this.readyState !== this.OPEN) return;
        if (this.echo) {
            setTimeout(() => this.onmessage?.({ data: new ArrayBuffer(1) }));
            return;
        }
        // (a copy of just this message: the game uses the same memory for the next one)
        const copy = data instanceof ArrayBuffer
            ? data.slice(0)
            : new Uint8Array(data.buffer, data.byteOffset, data.byteLength).slice().buffer;
        send({ op: "message", socket: this.id, data: copy }, [copy]);
    }

    close() {
        if (this.readyState >= this.CLOSING) return;
        this.readyState = this.CLOSING;
        if (!this.echo) send({ op: "close", socket: this.id });
        setTimeout(() => this.closed());
    }
}

window.WebSocket = MatchSocket as unknown as typeof WebSocket;

//
// The API
//

const siteInfo: SiteInfoRes = {
    country: "",
    gitRevision: "",
    captchaEnabled: false,
    watchMode: true,
    modes: OFFLINE_MODES,
    clientTheme: "holiday",
    pops: {},
    youtube: { name: "", link: "" },
    twitch: [],
    // (nothing from outside can load here: the game speaks for itself)
    ads: { freeMatches: 0, secondsBetween: 60, skipAfter: 5, own: [], house: true },
};

async function findGame(body: FindGameBody): Promise<FindGameResponse> {
    const want = matchFor(body.gameModeIdx, !!body.watch);
    if (!body.watch) write(MODE_KEY, body.gameModeIdx);
    const found = await askMatch<{ match: string; token: string }>((ask) => ({ op: "find", ask, want }));
    if (!found) return { type: "error", error: "find_game_failed" };
    return { type: "success", res: { urls: [`wss://${HOST}/${found.match}`], joinToken: found.token } };
}

interface Answer {
    status: number;
    body: unknown;
}

async function answer(path: string, text: unknown): Promise<Answer> {
    const ok = (body: unknown): Answer => ({ status: 200, body });
    if (path.startsWith("/api/site_info")) return ok(siteInfo);
    const body = typeof text === "string" && text ? JSON.parse(text) as unknown : {};
    if (path.startsWith("/api/find_game")) return ok(await findGame(body as FindGameBody));
    if (/^\/api\/(user|auth|owner)\//.test(path)) {
        // (an account that they made on another device may still be on its way)
        if (path.startsWith("/api/auth/")) await keeper.known;
        const got = await askMatch<Answer>((ask) => ({ op: "ask", ask, path: path.slice("/api/".length), body }));
        return got ?? { status: 503, body: {} };
    }
    return ok({ success: true });
}

//
// Files. There are hundreds of small sounds and pictures: they come in a few big files,
// one after the other, with a list of where each one is (scripts/offline.ts).
//

const realFetch = window.fetch.bind(window);

/** `got` hears how many bytes are here so far */
async function load(url: string, got?: (bytes: number) => void): Promise<ArrayBuffer> {
    for (let tries = 0;; tries++) {
        try {
            const res = await realFetch(url);
            if (!res.ok) throw new Error(`${url}: ${res.status}`);
            const reader = got && res.body?.getReader();
            if (!reader) return await res.arrayBuffer();
            const parts: Uint8Array<ArrayBuffer>[] = [];
            let bytes = 0;
            for (let part = await reader.read(); !part.done; part = await reader.read()) {
                parts.push(part.value);
                got(bytes += part.value.length);
            }
            return await new Blob(parts).arrayBuffer();
        } catch (err) {
            if (tries >= 3) throw err;
            await new Promise((done) => setTimeout(done, 800 * (tries + 1)));
        }
    }
}

const json = <T>(data: ArrayBuffer) => JSON.parse(new TextDecoder().decode(data)) as T;

//
// The icons of the menus. The drawn ones come as text. The game's own script starts
// when they are all here; until then a bar shows how far they are.
//

interface IconList {
    svg: Record<string, string>;
    /** from where, how long */
    png: Record<string, [number, number]>;
}

const script = document.currentScript as HTMLScriptElement;
const icons = new Map<string, Blob>();
const addresses = new Map<string, string>();

window.survevOffline = {
    picture(path) {
        const known = addresses.get(path);
        if (known) return known;
        const icon = icons.get(path);
        if (!icon) return undefined;
        const address = URL.createObjectURL(icon);
        addresses.set(path, address);
        icons.delete(path);
        return address;
    },
    ready() {
        clearTimeout(patience);
        document.documentElement.classList.add("menu-ready");
    },
    kept: () => keeper.where,
    signedIn: () => !!keeper.who,
    prepare: (mode) => send({ op: "prepare", want: matchFor(mode, false) }),
};

/** The start screen does not come: say so instead of a bar that never ends, and say why if that is known. */
function stuck(why = "") {
    if (document.documentElement.classList.contains("menu-ready")) return;
    const line = document.querySelector("#offline-loading p");
    if (!line) return;
    line.textContent = "This is taking longer than it should. Close the page and open it again.";
    if (why) line.append(document.createElement("br"), `(${why.slice(0, 160)})`);
}
let trouble = "";
const patience = setTimeout(() => stuck(trouble), 40000);
window.addEventListener("error", (event) => {
    if (event.message) trouble ||= event.message;
});
window.addEventListener("unhandledrejection", (event) => {
    trouble ||= String(event.reason?.message ?? event.reason);
});

async function loadIcons() {
    const total = Number(script.dataset.size);
    const here = [0, 0];
    const got = (idx: number) => (bytes: number) => {
        here[idx] = bytes;
        const part = Math.min(1, (here[0] + here[1]) / total);
        document.documentElement.style.setProperty("--loaded", part.toFixed(3));
    };
    const [list, png] = await Promise.all([
        load("img/icons.json", got(0)).then((data) => json<IconList>(data)),
        load("img/icons.png", got(1)),
    ]);
    for (const path in list.svg) icons.set(path, new Blob([list.svg[path]], { type: "image/svg+xml" }));
    for (const path in list.png) {
        const [from, length] = list.png[path];
        icons.set(path, new Blob([new Uint8Array(png, from, length)], { type: "image/png" }));
    }
}

loadIcons().catch((err) => console.error("Failed loading the icons", err)).then(() => {
    const game = document.createElement("script");
    game.type = "module";
    game.src = script.dataset.game!;
    game.onerror = () => stuck("the game itself did not load");
    document.head.append(game);
});

//
// Sounds
//

interface SoundList {
    packs: string[];
    /** which pack, from where, how long */
    sounds: Record<string, [number, number, number]>;
}

let soundList: Promise<SoundList> | undefined;
const packs = new Map<number, { data: Promise<ArrayBuffer>; left: number }>();

async function packedSound(path: string): Promise<Response | undefined> {
    soundList ??= load("audio/sounds.json").then((data) => json<SoundList>(data));
    const { packs: urls, sounds } = await soundList;
    const at = sounds[path];
    if (!at) return undefined;
    const [idx, from, length] = at;
    let pack = packs.get(idx);
    if (!pack) {
        const left = Object.values(sounds).filter((s) => s[0] === idx).length;
        pack = { data: load(urls[idx]), left };
        packs.set(idx, pack);
    }
    const sound = (await pack.data).slice(from, from + length);
    // every sound is asked for once: then its pack can go
    if (--pack.left <= 0) packs.delete(idx);
    return new Response(sound);
}

window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    const path = url.startsWith(window.location.origin) ? url.slice(window.location.origin.length) : url;
    if (path.startsWith("/api/")) {
        const { status, body } = await answer(path, init?.body);
        return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
    }
    if (path.startsWith("audio/")) {
        const sound = await packedSound(path);
        if (sound) return sound;
    }
    return realFetch(input, init);
};
