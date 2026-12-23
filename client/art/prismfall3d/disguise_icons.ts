//
// The pictures of the disguises in the menus and on the ground: the thing they look like, and
// somebody who looks out of it.
//
//     cd server && VITEST=true npx tsx ../client/art/prismfall3d/disguise_icons.ts OUTDIR
//
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RawGameObjectDefs } from "../../../shared/defs/gameObjectDefs.ts";
import type { OutfitDef } from "../../../shared/defs/gameObjects/outfitDefs.ts";
import { MapObjectDefs } from "../../../shared/defs/register.ts";
import type { ObstacleDef } from "../../../shared/defs/mapObjectsTyping.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const pictures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public/img");
const out = path.resolve(process.argv[2]);

/** where the eyes are (from the middle, in parts of the picture), how big, and which way they look */
const EYES: Record<string, [number, number, number, number]> = {
    outfitTable: [0, 0.02, 0.9, 0],
    outfitStumpAxe: [-0.06, 0.12, 0.85, -0.3],
    outfitToilet: [0, 0.16, 0.9, 0],
};

const jobs = [];
for (const [name, def] of Object.entries(RawGameObjectDefs)) {
    const { type, obstacleType, ghillie } = def as OutfitDef;
    if (type !== "outfit" || (!obstacleType && !ghillie)) continue;
    const img = (MapObjectDefs.typeToDef(obstacleType ?? "bush_01") as ObstacleDef).img;
    const sprite = img.sprite!.replace(/\.img$/, "");
    const file = ["svg", "png"].map((ext) => `${pictures}/map/${sprite}.${ext}`).find((f) => fs.existsSync(f));
    if (!file) throw new Error(`no picture for ${name}: ${sprite}`);
    jobs.push({
        name,
        url: `data:image/${file.endsWith("svg") ? "svg+xml" : "png"};base64,${
            fs.readFileSync(file).toString("base64")
        }`,
        tint: `#${(img.tint ?? 0xffffff).toString(16).padStart(6, "0")}`,
        alpha: img.alpha ?? 1,
        eyes: EYES[name] ?? [0, 0, 1, 0],
    });
}

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<!doctype html><body></body>");
const done = await page.evaluate(async (all: typeof jobs) => {
    const SIZE = 640;
    const results: Array<[string, string]> = [];
    for (const { name, url, tint, eyes: [ex, ey, big, look] } of all) {
        const img = new Image();
        img.src = url;
        await img.decode();
        const layer = document.createElement("canvas");
        layer.width = layer.height = SIZE;
        const g = layer.getContext("2d")!;
        const k = (SIZE * 0.86) / Math.max(img.width, img.height);
        const w = img.width * k;
        const h = img.height * k;
        g.drawImage(img, (SIZE - w) / 2, (SIZE - h) / 2, w, h);
        // the colour of the thing, and light from the top left like on everything else
        g.globalCompositeOperation = "multiply";
        const all = document.createElement("canvas");
        all.width = all.height = SIZE;
        const a = all.getContext("2d")!;
        a.drawImage(layer, 0, 0);
        a.globalCompositeOperation = "source-in";
        a.fillStyle = tint;
        a.fillRect(0, 0, SIZE, SIZE);
        const shade = a.createLinearGradient(SIZE * 0.15, SIZE * 0.1, SIZE * 0.85, SIZE * 0.95);
        shade.addColorStop(0, "rgba(255,255,255,1)");
        shade.addColorStop(0.45, "rgba(255,255,255,1)");
        shade.addColorStop(1, "rgba(120,125,160,1)");
        a.globalCompositeOperation = "multiply";
        a.fillStyle = shade;
        a.fillRect(0, 0, SIZE, SIZE);
        a.globalCompositeOperation = "destination-in";
        a.drawImage(layer, 0, 0);
        g.drawImage(all, 0, 0);
        g.globalCompositeOperation = "source-over";

        const x = SIZE * (0.5 + ex);
        const y = SIZE * (0.5 + ey);
        // a dark gap, and two eyes in it
        g.fillStyle = "#0b0d16";
        g.beginPath();
        g.ellipse(x, y, 150 * big, 72 * big, 0, 0, Math.PI * 2);
        g.fill();
        g.lineWidth = 9 * big;
        g.strokeStyle = "rgba(255,255,255,0.16)";
        g.stroke();
        for (const side of [-1, 1]) {
            const cx = x + side * 62 * big;
            g.fillStyle = "#ffffff";
            g.beginPath();
            g.ellipse(cx, y, 36 * big, 45 * big, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "#141726";
            g.beginPath();
            g.ellipse(cx + (8 + look * 20) * big, y + 6 * big, 19 * big, 26 * big, 0, 0, Math.PI * 2);
            g.fill();
            g.fillStyle = "#ffffff";
            g.beginPath();
            g.arc(cx + (1 + look * 20) * big, y - 6 * big, 8 * big, 0, Math.PI * 2);
            g.fill();
        }
        const small = document.createElement("canvas");
        small.width = small.height = 160;
        const s = small.getContext("2d")!;
        s.imageSmoothingQuality = "high";
        s.drawImage(layer, 0, 0, 160, 160);
        results.push([name, small.toDataURL("image/png")]);
    }
    return results;
}, jobs);
await browser.close();
fs.mkdirSync(out, { recursive: true });
for (const [name, url] of done) {
    fs.writeFileSync(`${out}/loot-3d-${name}.png`, Buffer.from(url.split(",")[1], "base64"));
}
console.log(`${done.length} disguises in ${out}`);
