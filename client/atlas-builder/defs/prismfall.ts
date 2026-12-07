import fs from "node:fs";
import path from "node:path";
import type { AtlasDef } from "../atlasDefs.ts";

// Every Prismfall map sprite (client/public/img/map/prismfall-*.svg).
// Art source: client/art/prismfall/
const mapDir = path.join(import.meta.dirname, "..", "..", "public", "img", "map");

export const PrismfallAtlas: AtlasDef = {
    images: fs
        .readdirSync(mapDir)
        .filter((file) => file.startsWith("prismfall-") && file.endsWith(".svg"))
        .sort()
        .map((file) => `map/${file}`),
};
