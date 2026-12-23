//
// pnpm offline: the whole game as a folder of plain files, with no server behind it.
//
// The match, bots and all, runs in a worker of the page (server/src/offline/), so any
// place that can serve files can serve the game. The folder is offline-build/.
//
//   pnpm offline                builds the client first if it is not there yet
//   pnpm offline --client       always builds it again
//   pnpm offline --out DIR      somewhere else than offline-build/
//

import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { QuestDefs } from "../shared/defs/gameObjects/questDefs.ts";
import { MapDefs } from "../shared/defs/mapDefs.ts";
import { OFFLINE_MODES } from "../shared/types/offline.ts";

const root = path.resolve(import.meta.dirname, "..");
const site = path.join(root, "client/dist");
const args = process.argv.slice(2);
const outArg = args.indexOf("--out");
const out = path.resolve(outArg >= 0 ? args[outArg + 1] : path.join(root, "offline-build"));

function run(cwd: string, file: string, ...rest: string[]) {
    const { status } = spawnSync(process.execPath, [path.join(root, cwd, "node_modules", file), ...rest], {
        cwd: path.join(root, cwd),
        stdio: "inherit",
        env: { ...process.env, OFFLINE_OUT: path.join(out, "js") },
    });
    if (status !== 0) process.exit(status ?? 1);
}

if (args.includes("--client") || !fs.existsSync(path.join(site, "index.html"))) {
    run("client", "vite/bin/vite.js", "build");
}

const from = (...rel: string[]) => path.join(site, ...rel);
const written = new Set<string>();

/** (only touches a file that is different, so that an update sends just what changed) */
function write(rel: string, data: string | Uint8Array) {
    const file = path.join(out, rel);
    written.add(rel);
    const bytes = Buffer.from(data as Uint8Array);
    if (fs.existsSync(file) && fs.readFileSync(file).equals(bytes)) return;
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, bytes);
}

function filesIn(dir: string): string[] {
    return fs.readdirSync(from(dir), { withFileTypes: true, recursive: true })
        .filter((entry) => entry.isFile())
        .map((entry) => path.relative(site, path.join(entry.parentPath, entry.name)).split(path.sep).join("/"))
        .sort();
}

const copy = (rel: string) => write(rel, fs.readFileSync(from(rel)));

//
// The scripts, and the page that starts them
//

run("server", "rolldown/bin/cli.mjs", "-c", "rolldown.offline.config.ts");
written.add("js/match.js").add("js/offline.js");

let html = fs.readFileSync(from("index.html"), "utf8");

function swap(find: RegExp, put: string) {
    if (!find.test(html)) throw new Error(`index.html has changed: nothing there matches ${find}`);
    html = html.replace(find, put);
}

const about = "Prismfall is a top-down battle royale on a snowy island. You jump out of a sleigh, find guns, ride"
    + " snowmobiles and fight bots until one is left. The whole match runs in this page: no download and no server."
    + " Mouse and keyboard, or two thumbs on a phone.";
swap(
    /<title>[^<]*<\/title>/,
    `<title>Play Prismfall</title>\n        <meta name="claude:search" content="${about}">\n`
        + `        <meta name="description" content="${about}">`,
);
// what speaks for the website this game comes from
for (
    const tag of [
        /\s*<link rel="manifest"[^>]*>/,
        /\s*<link rel="canonical"[^>]*>/,
        /\s*<meta\s+name="description"\s+content="Like games[^>]*>/,
        /\s*<meta\s+property="og:description"[^>]*>/,
        /\s*<meta\s+name="keywords"[^>]*>/,
        /\s*<meta property="og:type"[^>]*>/,
        /\s*<meta property="og:title"[^>]*>/,
        /\s*<meta property="og:url"[^>]*>/,
        /\s*<meta property="og:site_name"[^>]*>/,
        /\s*<meta content="[^"]*" property="og:image">/,
        /\s*<link href="https:\/\/fonts\.googleapis\.com[^>]*>/,
        /\s*<link rel="icon"[^>]*>/,
        /\s*<link rel="apple-touch-icon-precomposed"[^>]*>/,
    ]
) swap(tag, "");
html = html.replaceAll("content=\"survev.io\"", "content=\"Prismfall\"");
swap(/<html lang="en">/, "<html lang=\"en\" class=\"no-server\">");
html = html.replaceAll(" crossorigin ", " ");
html = html.replaceAll("img/splashes/main.webp", "img/splashes/holiday.svg");
// the news of the website it comes from
html = html.replace(
    /\n {40}<div data-date="([\d-]+)">[^]*?\n {40}<\/div>/g,
    (entry, date) => date < "2026-12-20" ? "" : entry,
);
swap(
    /<body>/,
    `<body>
        <div id="offline-loading">
            <img src="./img/prismfall_logo.webp" alt="Prismfall" width="1339" height="368">
            <div class="offline-bar"><div></div></div>
            <p>The whole game runs in this page. No download, no server.</p>
        </div>`,
);

// what the page asks for by its name
const named = new Set<string>();
const findNamed = (text: string) => {
    for (const [rel] of text.matchAll(/img\/[\w./-]+\.(?:svg|png|webp)/g)) named.add(rel);
};
findNamed(html);
for (const [, rel] of html.matchAll(/(?:src|href)="\.\/((?:js|css)\/[^"]+)"/g)) {
    findNamed(fs.readFileSync(from(rel), "utf8"));
    copy(rel);
}

//
// Pictures. The ones of the maps are all packed in the atlases already
//

const atlases = new Set(OFFLINE_MODES.flatMap(({ mapName }) => MapDefs[mapName].assets.atlases));
for (const rel of filesIn("assets")) {
    if (atlases.has(path.basename(rel).replace(/-\d+-\d+-\w+\.\w+$/, "") as never)) copy(rel);
}

/** the icons of the menus are hundreds of small files: all the drawn ones together, and all the rendered ones */
const icons = { svg: {} as Record<string, string>, png: {} as Record<string, [number, number]> };
const rendered: Buffer[] = [];
let end = 0;

// (what the quests show: crates, barrels, …)
const onQuests = new Set(Object.values(QuestDefs).flatMap((quest) => quest.icon?.urls ?? []));

for (const rel of filesIn("img")) {
    if (/^img\/(map|guns|player|proj|melee)\//.test(rel) && !onQuests.has(rel)) continue;
    // (the names and signs of others: the website, its shop, its friends)
    if (/^img\/([^/]+\.(png|svg)$|ui\/(icon|stats)_)/.test(rel)) continue;
    // (and the start screens of other seasons)
    if (/^img\/splashes\/(?!holiday)/.test(rel)) continue;
    // (the 3D people, as text: some places only hand files of a known kind to every visitor)
    if (rel.endsWith(".bin")) {
        write(rel.replace(/bin$/, "json"), JSON.stringify(fs.readFileSync(from(rel)).toString("base64")));
        continue;
    }
    const icon = /^img\/(loot|emotes|particles|crosshairs)\//.test(rel);
    if (icon && rel.endsWith(".svg")) {
        icons.svg[rel] = fs.readFileSync(from(rel), "utf8");
    } else if (icon && rel.endsWith(".png")) {
        const data = fs.readFileSync(from(rel));
        icons.png[rel] = [end, data.length];
        rendered.push(data);
        end += data.length;
    }
    if (!icon || named.has(rel)) copy(rel);
}
const iconList = JSON.stringify(icons);
write("img/icons.json", iconList);
write("img/icons.png", Buffer.concat(rendered));

// the game's own script waits for them
swap(
    /<script type="module" src="([^"]+)"><\/script>/,
    `<link rel="modulepreload" href="$1">\n        <script src="./js/offline.js" data-game="$1" data-size="${
        end + Buffer.byteLength(iconList)
    }"></script>`,
);
write("index.html", html);

for (const rel of [...filesIn("fonts"), ...filesIn("l10n").filter((f) => !f.includes("/stats/"))]) copy(rel);

//
// Sounds: hundreds of small files, one after the other in a few big ones
//

const PACK_SIZE = 3 * 1024 * 1024;
const ORDER = ["ui", "hits", "guns", "sfx", "reverb", "ambient"];
const rank = (rel: string) => ORDER.indexOf(rel.split("/")[1]);
const sounds: Record<string, [number, number, number]> = {};
const packs: string[] = [];
let pack: Buffer[] = [];
let size = 0;

function closePack() {
    if (!size) return;
    const rel = `audio/pack-${packs.length}.mp3`;
    write(rel, Buffer.concat(pack));
    packs.push(rel);
    pack = [];
    size = 0;
}

for (const rel of filesIn("audio").sort((a, b) => rank(a) - rank(b) || (a < b ? -1 : 1))) {
    // (music is long and comes when it is needed)
    if (rel.startsWith("audio/music/") || !rel.endsWith(".mp3")) {
        copy(rel);
        continue;
    }
    const data = fs.readFileSync(from(rel));
    if (size && size + data.length > PACK_SIZE) closePack();
    sounds[rel] = [packs.length, size, data.length];
    pack.push(data);
    size += data.length;
}
closePack();
write("audio/sounds.json", JSON.stringify({ packs, sounds }));

// what an earlier build left behind
for (const entry of fs.readdirSync(out, { withFileTypes: true, recursive: true })) {
    const rel = path.relative(out, path.join(entry.parentPath, entry.name)).split(path.sep).join("/");
    if (entry.isFile() && !written.has(rel)) fs.rmSync(path.join(out, rel));
}

const total = [...written].reduce((sum, rel) => sum + fs.statSync(path.join(out, rel)).size, 0);
console.log(`\n${written.size} files, ${(total / 1024 / 1024).toFixed(1)} MB in ${out}`);
console.log("Any place that serves files can serve it, for example: npx serve offline-build\n");
