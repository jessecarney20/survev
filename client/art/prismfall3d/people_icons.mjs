//
// The pictures of the skins in the menus and on the ground: a portrait of every character,
// painted by the game's own code.
//
//     node client/art/prismfall3d/people_icons.mjs OUTDIR [skin …]      (no names: all of them)
//
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(here, "../../..");
const file = path.join(root, "client/public/img/prismfall/people.bin");
const [out, ...names] = process.argv.slice(2);

const bytes = fs.readFileSync(file);
const head = JSON.parse(bytes.subarray(8, 8 + bytes.readUInt32LE(4)).toString("utf8"));
const skins = names.length ? names : Object.keys(head.figures).filter((name) => name.startsWith("outfit")).sort();

const looks = skins.map((figure) => ({
    wears: [{ figure }],
    heading: 288,
    close: true,
    stance: { tip: 0.78, look: 12, handL: [0.62, 0.86, 0.72], handR: [0.62, -0.86, 0.72] },
}));
const work = fs.mkdtempSync(path.join(os.tmpdir(), "people-icons-"));
const list = path.join(work, "looks.json");
fs.writeFileSync(list, JSON.stringify(looks));
const columns = 10;
execFileSync("node", [
    path.join(here, "people_look.mjs"),
    file,
    path.join(work, "all.png"),
    `@${list}`,
    // about three times as big as the pictures will be, with room for the highest hat
    JSON.stringify({ px: 200, units: 3.4, columns, bare: true, at: [0.02, 1.38], outline: 2.4 }),
], { stdio: "inherit" });
fs.mkdirSync(out, { recursive: true });
fs.writeFileSync(path.join(work, "names.json"), JSON.stringify(skins));
execFileSync("python3", [
    "-c",
    `
import json, sys
from PIL import Image, ImageChops, ImageDraw
work, out, columns = sys.argv[1], sys.argv[2], int(sys.argv[3])
names = json.load(open(work + "/names.json"))
sheet = Image.open(work + "/all.png").convert("RGBA")
# round at the bottom: the shoulders end like on a coin, the hat may stick out at the top
badge = Image.new("L", (640, 640), 0)
pen = ImageDraw.Draw(badge)
pen.rectangle((0, 0, 640, 300), fill=255)
pen.ellipse((320 - 338, 300 - 338, 320 + 338, 300 + 338), fill=255)
badge = badge.resize((160, 160), Image.LANCZOS)
cell = sheet.width // columns
for i, name in enumerate(names):
    x, y = i % columns * cell, i // columns * cell
    one = sheet.crop((x, y, x + cell, y + cell))
    # from the top of the hat down to the chest
    top = max(0, one.getbbox()[1] - 8)
    side = min(cell, max(440, cell - 12 - top))
    left = (cell - side) // 2
    one = one.crop((left, cell - 12 - side, left + side, cell - 12))
    # (averaging must not mix in what is behind clear places)
    one = one.convert("RGBa").resize((160, 160), Image.LANCZOS).convert("RGBA")
    one.putalpha(ImageChops.multiply(one.getchannel("A"), badge))
    one.save(f"{out}/loot-3d-{name}.png", optimize=True)
`,
    work,
    out,
    String(columns),
], { stdio: "inherit" });
fs.rmSync(work, { recursive: true });
console.log(`${skins.length} portraits in ${out}`);
