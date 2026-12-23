//
// Pictures of the characters, painted by the game's own code in a headless browser.
//
//     node client/art/prismfall3d/people_look.mjs PEOPLE.bin OUT.png '<looks as JSON>' ['<options as JSON>']
//
// looks: [{ "wears": [{ "figure": "outfitBase" }], "heading": 270, "gun": "gun-3d-ak47-top", "label": "…" }, …]
// options: { "px": 96, "columns": 4, "units": 5.2, "back": "#e6edf8" }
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

const [file, out, looksText, optionsText = "{}"] = process.argv.slice(2);
const looks = JSON.parse(looksText.startsWith("@") ? fs.readFileSync(looksText.slice(1), "utf8") : looksText);
const options = { px: 96, columns: Math.min(looks.length, 4), units: 5.2, back: "#e6edf8", ...JSON.parse(optionsText) };

const build = await rolldown({ input: path.join(here, "people_page.ts"), logLevel: "silent" });
const { output } = await build.generate({ format: "iife", name: "look" });
const code = output[0].code;

const image = (name) => `data:image/png;base64,${fs.readFileSync(name).toString("base64")}`;
const guns = {};
for (const { gun } of looks) {
    if (gun) guns[gun] = image(path.join(root, "client/public/img/guns", `${gun}.png`));
}
const patternFile = path.join(root, "client/public/img/prismfall/people-patterns.png");
const patterns = fs.existsSync(patternFile)
    ? {
        names: JSON.parse(fs.readFileSync(path.join(root, "client/src/people/patterns.json"), "utf8")),
        url: image(patternFile),
    }
    : null;

const browser = await chromium.launch();
const page = await browser.newPage();
page.on("console", (m) => m.type() === "error" && console.log("console:", m.text()));
page.on("pageerror", (e) => console.log("error:", String(e)));
await page.setContent("<!doctype html><body></body>");
await page.addScriptTag({ content: code });
const start = Date.now();
const { url, triangles } = await page.evaluate(
    ([a, b, c, d]) => window.peopleSheet(a, b, c, d),
    [fs.readFileSync(file).toString("base64"), patterns, looks, { ...options, guns }],
);
fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
fs.writeFileSync(out, Buffer.from(url.split(",")[1], "base64"));
await browser.close();
console.log(`${out}: ${looks.length} pictures in ${Date.now() - start} ms, at most ${triangles} triangles`);
