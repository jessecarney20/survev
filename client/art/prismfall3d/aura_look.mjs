//
// Pictures of the auras round a character, painted by the game's own code in a headless browser.
//
//     node client/art/prismfall3d/aura_look.mjs FIGURES.png OUT.png '<looks as JSON, or @file>' ['<options as JSON>']
//
// FIGURES.png: characters next to each other with nothing behind them (people_look.mjs … '{"bare":true}').
// With "icon" and "icons" in the options, each is written to the folder "icons" as well, "icon" pixels wide.
//
// looks: [{ "type": "aura_blaze", "level": 3, "dusk": 1, "figure": 0, "label": "…" }, …] (see aura_page.ts)
//
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const require = createRequire(import.meta.url);
const { rolldown } = await import(createRequire(path.join(root, "server/package.json")).resolve("rolldown"));
const { chromium } = require("playwright");

const [figures, out, looksText, optionsText = "{}"] = process.argv.slice(2);
const looks = JSON.parse(looksText.startsWith("@") ? fs.readFileSync(looksText.slice(1), "utf8") : looksText);
const options = {
    px: 40,
    columns: Math.min(looks.length, 7),
    units: 6,
    figurePx: 96,
    figureUnits: 5.2,
    day: "#e6edf8",
    night: "#1c2550",
    ...JSON.parse(optionsText),
    figures: `data:image/png;base64,${fs.readFileSync(figures).toString("base64")}`,
};

const build = await rolldown({ input: path.join(here, "aura_page.ts"), logLevel: "silent", platform: "browser" });
const { output } = await build.generate({ format: "iife", name: "look" });

const browser = await chromium.launch();
const page = await browser.newPage();
page.on("console", (m) => ["error", "warning"].includes(m.type()) && console.log("console:", m.text().slice(0, 1500)));
page.on("pageerror", (e) => console.log("error:", String(e)));
await page.setContent("<!doctype html><body></body>");
await page.addScriptTag({ content: output[0].code });
const start = Date.now();
const { url, error, perFrame, icons } = await page.evaluate(([a, b]) => window.auraSheet(a, b), [looks, options]);
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, Buffer.from(url.split(",")[1], "base64"));
if (options.icon) {
    fs.mkdirSync(options.icons, { recursive: true });
    icons.forEach((icon, i) =>
        fs.writeFileSync(path.join(options.icons, `${looks[i].type}.webp`), Buffer.from(icon.split(",")[1], "base64"))
    );
}
await browser.close();
console.log(
    `${out}: ${looks.length} auras in ${Date.now() - start} ms, ${
        perFrame.toFixed(1)
    } ms a frame, WebGL error ${error}`,
);
