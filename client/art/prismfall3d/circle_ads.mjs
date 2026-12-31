//
// The pictures of the game's own ads that show players: circles in the winter camp, with their auras
// painted by the game's own code in a headless browser.
//
//     node client/art/prismfall3d/circle_ads.mjs OUTDIR [pass|aura …]
//
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const { rolldown } = await import(createRequire(path.join(root, "server/package.json")).resolve("rolldown"));
const { chromium } = createRequire(import.meta.url)("playwright");

const [out, ...only] = process.argv.slice(2);

/** `who` stands `x` to the right and `y` further down than the middle of the rug, in units */
const PICTURES = {
    // everybody from the pass round the one that you get last
    pass: {
        left: -10.9,
        top: -5,
        wide: 16,
        light: 0xc3cbec,
        dusk: 0.7,
        people: [
            { who: "outfitLongNight", x: 0, y: 0.1, turn: 90, size: 1.25, aura: "aura_borealis" },
            { who: "outfitMountainCousin", x: 0, y: -3.3, turn: 92 },
            { who: "outfitSnowOwl", x: 2.45, y: -2.4, turn: 106 },
            { who: "outfitEmberFox", x: 3.45, y: 0.1, turn: 98 },
            { who: "outfitGingerbread", x: 2.5, y: 2.65, turn: 78 },
            { who: "outfitAfterglow", x: 0, y: 3.65, turn: 90 },
            { who: "outfitPolarNap", x: -2.5, y: 2.65, turn: 104 },
            { who: "outfitWindUpGuard", x: -3.45, y: 0.1, turn: 84 },
            { who: "outfitLamplighter", x: -2.45, y: -2.4, turn: 76 },
        ],
    },
    aura: {
        left: -9.2,
        top: -4.4,
        wide: 14,
        light: 0x8f9cd6,
        dusk: 1,
        people: [
            { who: "outfitEmberFox", x: 0, y: 0, turn: 80, size: 1.35, aura: "aura_blaze" },
            { who: "outfitWindUpGuard", x: 3.35, y: -2.7, turn: 104, aura: "aura_legend" },
            { who: "outfitSnowOwl", x: 3.2, y: 2.75, turn: 76, aura: "aura_storm" },
            { who: "outfitPolarNap", x: -3.6, y: -2.75, turn: 74, aura: "aura_borealis" },
            { who: "outfitGingerbread", x: -3.5, y: 2.6, turn: 102, aura: "aura_candy" },
        ],
    },
};

const picture = (file) =>
    `data:image/${path.extname(file).slice(1)};base64,${fs.readFileSync(file).toString("base64")}`;
const camp = fs.readFileSync(path.join(root, "client/src/lobby/camp.ts"), "utf8");
const [fireX, fireY] = camp.match(/\[(\S+), (\S+), \S+, \S+, "fire"\]/).slice(1).map(Number);
const [x0, , x1, y1] = camp.match(/CAMP_VIEW = \{ x0: (\S+), y0: (\S+), x1: (\S+), y1: (\S+) \}/).slice(1).map(Number);

const build = await rolldown({ input: path.join(here, "aura_page.ts"), logLevel: "silent", platform: "browser" });
const { output } = await build.generate({ format: "iife", name: "look" });
const work = fs.mkdtempSync(path.join(os.tmpdir(), "ads-"));
fs.mkdirSync(out, { recursive: true });
const browser = await chromium.launch();
for (const [name, { left, top, wide, people, light, dusk }] of Object.entries(PICTURES)) {
    if (only.length && !only.includes(name)) continue;
    execFileSync(
        "npx",
        ["tsx", "../client/art/prismfall3d/skin_icons.ts", work, ...people.map((p) => p.who)],
        { cwd: path.join(root, "server"), env: { ...process.env, VITEST: "true", STRIP: "150" } },
    );
    const page = await browser.newPage();
    page.on("pageerror", (e) => console.log("error:", String(e)));
    await page.setContent("<!doctype html><body></body>");
    await page.addScriptTag({ content: output[0].code });
    const [width, height] = [1600, 1000];
    const back = picture(path.join(root, "client/public/img/lobby/camp.webp"));
    const url = await page.evaluate(async (o) => {
        const img = new Image();
        img.src = o.back;
        await img.decode();
        return window.auraScene({ ...o, backPx: img.width / o.units });
    }, {
        width,
        height,
        px: width / wide,
        back,
        units: x1 - x0,
        corner: [left - x0, top + y1],
        light,
        dusk,
        figures: picture(path.join(work, "strip.png")),
        figurePx: 150,
        figureUnits: 5.2,
        people: [
            { x: fireX - left, y: -fireY - top, turn: 0, size: 0.6, aura: "aura_blaze", level: 2, wide: 0.12 },
            ...people.map((p, i) => ({ ...p, figure: i, x: p.x - left, y: p.y - top })),
        ],
        snow: 90,
        seed: 3,
    });
    fs.writeFileSync(path.join(out, `${name}.png`), Buffer.from(url.split(",")[1], "base64"));
    console.log(`${name}.png`);
    await page.close();
}
await browser.close();
