//
// pnpm play: runs the game the fast way.
//
// The first time, and again after an update or an edit, it builds an
// optimised version of the game: a minified client and pre-compiled servers.
// That version loads much faster and needs less CPU and memory than the
// developer servers, which matters on slower computers. Later starts reuse
// the build and take a few seconds.
//
// pnpm play:dev starts the developer servers instead (they reload as you edit).
//

import { type ChildProcess, spawn } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import readline from "node:readline";
import { getConfig } from "../config.ts";
import { FolderLock } from "../server/src/utils/folderLock.ts";

const root = path.resolve(import.meta.dirname, "..");
const stampPath = path.join(root, "client", "dist", ".play-build.json");

/** everything the build is made from */
const SOURCES = [
    "client/src",
    "client/public",
    "client/css",
    "client/stats",
    "client/atlas-builder",
    "client/vite-plugins",
    "client/index.html",
    "client/vite.config.mts",
    "client/package.json",
    "client/.env",
    "client/.env.production",
    "shared",
    "server/src",
    "server/rolldown.config.ts",
    "server/package.json",
    "config.ts",
    "configType.ts",
    "package.json",
    "pnpm-lock.yaml",
];
const SKIP_NAMES = new Set(["node_modules", "dist", ".git", "__pycache__"]);
const SKIP_PATHS = new Set(["client/atlas-builder/pngs"]);

const BUILD_OUTPUTS = [
    "server/dist/index.js",
    "server/dist/gameServer.js",
    "server/dist/gameProcess.js",
    "client/dist/index.html",
];

const color = (code: number, text: string) => `\x1b[${code}m${text}\x1b[0m`;

function fingerprint(config: ReturnType<typeof getConfig>): string {
    const hash = crypto.createHash("sha1");
    const walk = (rel: string) => {
        let stat: fs.Stats;
        try {
            stat = fs.statSync(path.join(root, rel));
        } catch {
            return;
        }
        if (stat.isDirectory()) {
            for (const name of fs.readdirSync(path.join(root, rel)).sort()) {
                const child = `${rel}/${name}`;
                if (SKIP_NAMES.has(name) || SKIP_PATHS.has(child)) continue;
                walk(child);
            }
        } else {
            hash.update(`${rel}\0${stat.size}\0${Math.floor(stat.mtimeMs)}\n`);
        }
    };
    for (const source of SOURCES) walk(source);

    // the settings from survev-config.hjson that are built into the client
    const s = config.secrets;
    hash.update(
        JSON.stringify({
            regions: config.regions,
            proxies: config.proxies,
            passType: config.passType,
            ads: config.ads.googleClient,
            keys: [
                s.TURNSTILE_SITE_KEY,
                s.AD_PREFIX,
                s.GAMEMONETIZE_ID,
                s.SPELLSYNC_PROJECT_ID,
                s.SPELLSYNC_PUBLIC_TOKEN,
            ],
        }),
    );
    return hash.digest("hex");
}

function buildIsCurrent(print: string): boolean {
    if (!BUILD_OUTPUTS.every((file) => fs.existsSync(path.join(root, file)))) return false;
    try {
        return JSON.parse(fs.readFileSync(stampPath, "utf8")).fingerprint === print;
    } catch {
        return false;
    }
}

/** path of a tool's script inside node_modules, run with this same Node */
function toolScript(workspace: string, pkg: string, bin: string): string {
    const pkgJson = path.join(root, workspace, "node_modules", pkg, "package.json");
    const json = JSON.parse(fs.readFileSync(pkgJson, "utf8"));
    const rel = typeof json.bin === "string" ? json.bin : json.bin[bin];
    return path.join(path.dirname(pkgJson), rel);
}

const toolEnv = {
    ...process.env,
    // hides a harmless notice vite prints about how it loads its config
    VITE_CONFIG_NATIVE_IGNORE_WARNING: "true",
    // the owner sits here: signed in as admin on this computer, they get the admin menu without its key
    SURVEV_OWN_COMPUTER: "1",
};

function runStep(args: string[], cwd: string): Promise<boolean> {
    return new Promise((resolve) => {
        const child = spawn(process.execPath, args, { cwd, stdio: "inherit", env: toolEnv });
        child.on("error", () => resolve(false));
        child.on("exit", (code) => resolve(code === 0));
    });
}

async function build(print: string): Promise<boolean> {
    console.log(color(36, "\nBuilding the fast version of the game."));
    console.log(color(36, "This happens the first time and after updates. A slow computer can take a few minutes.\n"));
    const started = Date.now();
    try {
        fs.rmSync(stampPath, { force: true });
        const serverOk = await runStep(
            [toolScript("server", "rolldown", "rolldown"), "-c", "rolldown.config.ts"],
            path.join(root, "server"),
        );
        if (!serverOk) return false;
        const clientOk = await runStep(
            [toolScript("client", "vite", "vite"), "build"],
            path.join(root, "client"),
        );
        if (!clientOk) return false;
    } catch (err) {
        console.error(err);
        return false;
    }
    fs.writeFileSync(stampPath, JSON.stringify({ fingerprint: print, builtAt: new Date().toISOString() }));
    console.log(color(32, `\nBuilt in ${Math.round((Date.now() - started) / 1000)} s.\n`));
    return true;
}

function portInUse(port: number): Promise<boolean> {
    return new Promise((resolve) => {
        const socket = net.connect(port, "127.0.0.1");
        socket.once("connect", () => {
            socket.destroy();
            resolve(true);
        });
        socket.once("error", () => {
            socket.destroy();
            resolve(false);
        });
    });
}

async function waitForPort(port: number, timeoutMs: number): Promise<boolean> {
    const end = Date.now() + timeoutMs;
    while (Date.now() < end) {
        if (await portInUse(port)) return true;
        await new Promise((r) => setTimeout(r, 300));
    }
    return false;
}

const children: ChildProcess[] = [];
let stopping = false;

/** two of these at the same time would build into the same folder */
const lock = new FolderLock(path.join(root, "user-data", "play.lock"));

/** @param told the servers have heard about it themselves */
async function stopAll(code: number, told = false) {
    if (stopping) return;
    stopping = true;
    const running = children.filter((child) => child.exitCode === null && child.signalCode === null);
    const gone = Promise.all(running.map((child) => new Promise((resolve) => child.once("exit", resolve))));
    if (!told) { for (const child of running) child.kill(); }
    // (they close the players' accounts first)
    await Promise.race([gone, new Promise((resolve) => setTimeout(resolve, 4000))]);
    for (const child of running) child.kill("SIGKILL");
    lock.release();
    process.exit(code);
}

// (on Windows Ctrl+C reaches the servers as well, and kill() would cut them off while they tidy up)
process.on("SIGINT", () => stopAll(0, process.platform === "win32"));
process.on("SIGTERM", () => stopAll(0));

function startServer(name: string, tint: number, args: string[], cwd: string) {
    const child = spawn(process.execPath, args, { cwd, stdio: ["ignore", "pipe", "pipe"], env: toolEnv });
    const tag = color(tint, `[${name}]`);
    for (const stream of [child.stdout, child.stderr]) {
        readline.createInterface({ input: stream }).on("line", (line) => {
            console.log(`${tag} ${line}`);
        });
    }
    child.on("exit", (code) => {
        if (stopping) return;
        console.log(color(31, `\nThe ${name} server stopped (code ${code}), so the game is stopping too.`));
        stopAll(code || 1);
    });
    children.push(child);
}

function openBrowser(url: string) {
    const [cmd, args] = process.platform === "win32"
        ? ["cmd", ["/c", "start", "", url]]
        : process.platform === "darwin"
        ? ["open", [url]]
        : ["xdg-open", [url]];
    try {
        spawn(cmd, args, { stdio: "ignore", detached: true }).on("error", () => {}).unref();
    } catch {
        // no browser to open: the address is printed above
    }
}

function runDevServers() {
    console.log(color(33, "Starting the developer version instead.\n"));
    const child = spawn("pnpm dev", { cwd: root, stdio: "inherit", shell: true });
    child.on("exit", (code) => process.exit(code ?? 0));
}

async function main() {
    if (process.argv.includes("--dev")) {
        runDevServers();
        return;
    }

    fs.mkdirSync(path.dirname(lock.file), { recursive: true });
    if (!(await lock.take())) {
        console.log(color(31, "\nThe game is already running, or just starting, in another window."));
        console.log("Use that window, or close it and run this again.");
        process.exit(1);
    }

    const config = getConfig(true, "");
    const web = config.vite.port;
    const ports = [web, config.apiServer.port, config.gameServer.port];
    for (const port of ports) {
        if (await portInUse(port)) {
            console.log(
                color(31, `\nPort ${port} is already in use: the game may already be running in another window.`),
            );
            console.log("Close that window (or restart the computer), then run this again.");
            lock.release();
            process.exit(1);
        }
    }

    const print = fingerprint(config);
    if (buildIsCurrent(print)) {
        console.log(color(32, "Using the fast version of the game (already built)."));
    } else if (!(await build(print))) {
        console.log(color(31, "\nThe fast version could not be built (see the messages above)."));
        runDevServers();
        return;
    }

    const serverDir = path.join(root, "server");
    startServer("api", 35, ["--enable-source-maps", "dist/index.js"], serverDir);
    startServer("game", 34, ["--enable-source-maps", "dist/gameServer.js"], serverDir);

    // open the web page last, so the menu finds the servers ready
    const serversUp = await waitForPort(config.apiServer.port, 120_000)
        && await waitForPort(config.gameServer.port, 120_000);
    if (stopping) return;
    if (!serversUp) {
        console.log(color(31, "\nThe game servers did not start in time."));
        stopAll(1);
        return;
    }
    startServer(
        "web",
        36,
        [toolScript("client", "vite", "vite"), "preview", "--strictPort"],
        path.join(root, "client"),
    );
    if (!(await waitForPort(web, 60_000)) || stopping) return;

    const line = "=".repeat(60);
    console.log(color(32, `\n${line}`));
    console.log(color(32, "  The game is running (fast version)."));
    console.log(color(32, `  Open http://127.0.0.1:${web} and press Play Solo.`));
    console.log(color(32, "  Stop it with Ctrl+C or by closing this window."));
    console.log(color(32, `${line}\n`));

    // the Windows .bat files ask for this
    if (process.env.SURVEV_OPEN_BROWSER === "1") openBrowser(`http://127.0.0.1:${web}`);
}

main();
