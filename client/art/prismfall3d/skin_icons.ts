//
// The pictures of the skins in the menus and on the ground: the player from above, as in a match,
// with both fists up and a backpack on. (Disguises have their own: disguise_icons.ts.)
//
//     cd server && VITEST=true npx tsx ../client/art/prismfall3d/skin_icons.ts OUTDIR [outfit …]
//
// With STRIP=100 (pixels a unit) the skins stand next to each other in one picture instead
// (strip.png), each 5.2 units wide and looking to the right, or turned by TURN degrees:
// aura_look.mjs puts the auras round them.
//
import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { RawGameObjectDefs } from "../../../shared/defs/gameObjectDefs.ts";
import type { OutfitDef } from "../../../shared/defs/gameObjects/outfitDefs.ts";

const { chromium } = createRequire(import.meta.url)("playwright");
const pictures = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../public/img/player");
const out = path.resolve(process.argv[2]);
const only = process.argv.slice(3);
const strip = Number(process.env.STRIP ?? 0);
const turn = (Number(process.env.TURN ?? 0) * Math.PI) / 180;

/** what one is made of, from the bottom to the top; places and sizes as in objects/player.ts */
interface Part {
    url: string;
    tint: string;
    /** pixels to the front and to the right of the middle, at 16 a unit */
    at: [number, number];
    scale: number;
}

function part(sprite: string, tint: number, at: [number, number], scale: number): Part {
    const name = sprite.replace(/\.img$/, "");
    const file = ["svg", "png"].map((ext) => `${pictures}/${name}.${ext}`).find((f) => fs.existsSync(f));
    if (!file) throw new Error(`no picture: ${name}`);
    const type = file.endsWith("svg") ? "svg+xml" : "png";
    return {
        url: `data:image/${type};base64,${fs.readFileSync(file).toString("base64")}`,
        tint: `#${tint.toString(16).padStart(6, "0")}`,
        at,
        scale,
    };
}

const jobs: Array<{ name: string; parts: Part[] }> = [];
for (const [name, def] of Object.entries(RawGameObjectDefs)) {
    const { type, obstacleType, ghillie, skinImg } = def as OutfitDef;
    if (type !== "outfit" || obstacleType || ghillie || (only.length && !only.includes(name))) continue;
    const hands = skinImg.handSprite;
    const [left, right] = typeof hands === "string" ? [hands, hands] : [hands.left, hands.right];
    jobs.push({
        name,
        parts: [
            part(skinImg.backpackSprite, skinImg.backpackTint, [-10.25, 0], 0.215),
            part(skinImg.baseSprite, skinImg.baseTint, [0, 0], 0.25),
            part(left, skinImg.handTint, [14, -12.25], 0.175),
            part(right, skinImg.handTint, [14, 12.25], 0.175),
        ],
    });
}

const browser = await chromium.launch();
const page = await browser.newPage();
await page.setContent("<!doctype html><body></body>");
// (tsx puts calls of this helper of its own around the functions below)
await page.addScriptTag({ content: "window.__name = (f) => f" });
if (only.length) jobs.sort((a, b) => only.indexOf(a.name) - only.indexOf(b.name));
const { icons, row } = await page.evaluate(async ([all, strip, turn]: [typeof jobs, number, number]) => {
    /** draws somebody with their middle at 0, 0, `k` pixels for one of the game's */
    const draw = async (g: CanvasRenderingContext2D, parts: Part[], k: number) => {
        for (const { url, tint, at, scale } of parts) {
            const img = new Image();
            img.src = url;
            await img.decode();
            const w = Math.round(img.width * scale * k);
            const h = Math.round(img.height * scale * k);
            const layer = document.createElement("canvas");
            layer.width = w;
            layer.height = h;
            const l = layer.getContext("2d")!;
            l.imageSmoothingQuality = "high";
            l.drawImage(img, 0, 0, w, h);
            l.globalCompositeOperation = "multiply";
            l.fillStyle = tint;
            l.fillRect(0, 0, w, h);
            l.globalCompositeOperation = "destination-in";
            l.drawImage(img, 0, 0, w, h);
            g.drawImage(layer, at[0] * k - w / 2, at[1] * k - h / 2);
        }
    };
    const paper = (width: number, height: number) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const g = canvas.getContext("2d")!;
        g.imageSmoothingQuality = "high";
        return g;
    };

    if (strip) {
        const size = Math.round(strip * 5.2);
        const g = paper(size * all.length, size);
        for (const [i, { parts }] of all.entries()) {
            g.setTransform(1, 0, 0, 1, size * (i + 0.5), size / 2);
            g.rotate(turn);
            await draw(g, parts, strip / 16);
        }
        return { icons: [], row: g.canvas.toDataURL("image/png") };
    }

    const SIZE = 640;
    const K = 12.2;
    /** they look at you, a little to the side */
    const TURN = Math.PI * 0.42;
    const icons: Array<[string, string]> = [];
    for (const { name, parts } of all) {
        const g = paper(SIZE, SIZE);
        g.translate(SIZE / 2 - 24, SIZE / 2);
        g.rotate(TURN);
        // (the backpack sticks out further than the fists)
        g.translate(1.6 * K, 0);
        await draw(g, parts, K);
        const small = paper(160, 160);
        small.drawImage(g.canvas, 0, 0, 160, 160);
        icons.push([name, small.canvas.toDataURL("image/png")]);
    }
    return { icons, row: "" };
}, [jobs, strip, turn] as [typeof jobs, number, number]);
await browser.close();
fs.mkdirSync(out, { recursive: true });
const write = (name: string, url: string) =>
    fs.writeFileSync(`${out}/${name}.png`, Buffer.from(url.split(",")[1], "base64"));
for (const [name, url] of icons) write(name, url);
if (row) write("strip", row);
console.log(`${jobs.length} skins`);
