import fs from "node:fs";
import path from "node:path";
import type { AtlasDef } from "../atlasDefs.ts";
import { HolidayAtlas } from "./holiday.ts";

// Every Prismfall map sprite: client/public/img/map/prismfall-*.svg (drawn,
// source in client/art/prismfall/) and prismfall3d-*.png (rendered in Blender,
// source in client/art/prismfall3d/), but for those that the holiday atlas has: every map
// that loads this one loads that one as well.
const mapDir = path.join(import.meta.dirname, "..", "..", "public", "img", "map");

export const PrismfallAtlas: AtlasDef = {
    images: fs
        .readdirSync(mapDir)
        .filter((file) =>
            (file.startsWith("prismfall-") && file.endsWith(".svg"))
            || (file.startsWith("prismfall3d-") && file.endsWith(".png"))
        )
        .sort()
        .map((file) => `map/${file}`)
        .filter((image) => !HolidayAtlas.images.includes(image)),
};
