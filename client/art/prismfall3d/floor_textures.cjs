// Rasterises the stock floor drawings named in interiors.json at 64 px per game
// unit (twice the game's 32), as textures for interiors.py:
//
//   node client/art/prismfall3d/floor_textures.cjs OUT_DIR
const fs = require("node:fs");
const path = require("node:path");
const sharp = require(require.resolve("sharp", { paths: [path.join(__dirname, "..", "..")] }));

const out = process.argv[2];
if (!out) throw new Error("usage: node floor_textures.cjs OUT_DIR");
fs.mkdirSync(out, { recursive: true });
const layouts = JSON.parse(fs.readFileSync(path.join(__dirname, "interiors.json"), "utf8"));
// one texture per drawing and tint; the game tints by multiplying the sRGB
// colours, so the tint is baked in here the same way
const jobs = new Map(Object.values(layouts).map((l) => [`${l.sprite}|${l.tint}`, l]));
(async () => {
    for (const l of jobs.values()) {
        const src = path.join(__dirname, "..", "..", "public", "img", "map", `${l.sprite}.svg`);
        // svg px * 0.5 scale / 16 = game units; 144 dpi doubles the 72 dpi default
        let img = sharp(src, { density: 144 });
        let name = l.sprite;
        if (l.tint !== 0xffffff) {
            const r = (l.tint >> 16) & 255, g = (l.tint >> 8) & 255, b = l.tint & 255;
            const raw = await img.ensureAlpha().raw().toBuffer({ resolveWithObject: true });
            for (let i = 0; i < raw.data.length; i += 4) {
                raw.data[i] = Math.round((raw.data[i] * r) / 255);
                raw.data[i + 1] = Math.round((raw.data[i + 1] * g) / 255);
                raw.data[i + 2] = Math.round((raw.data[i + 2] * b) / 255);
            }
            img = sharp(raw.data, { raw: raw.info });
            name = `${l.sprite}-${l.tint.toString(16).padStart(6, "0")}`;
        }
        await img.png().toFile(path.join(out, `${name}.png`));
        console.log("rasterised", name);
    }
})();
