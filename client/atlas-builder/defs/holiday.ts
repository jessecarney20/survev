import type { AtlasDef } from "../atlasDefs.ts";

// Sprites of the holiday map, which also loads the snow atlas; Prismfall and the North Pole
// load this one too.
export const HolidayAtlas: AtlasDef = {
    images: [
        "map/map-holiday-barrel-01.svg",
        "map/map-holiday-candycane-01.svg",
        "map/map-holiday-gift-01.svg",
        "map/map-holiday-gift-02.svg",
        "map/map-holiday-gift-03.svg",
        "map/map-holiday-gift-res-01.svg",
        "map/map-holiday-glow-01.svg",
        "map/map-holiday-lamp-01.svg",
        "map/map-holiday-sleigh-crate-01.svg",
        "map/map-holiday-sleigh-crate-res-01.svg",
        "map/map-holiday-snowman-01.svg",
        "map/map-holiday-snowman-res-01.svg",
        "map/map-holiday-tree-01.svg",
        "map/map-holiday-tree-02.svg",
        "map/map-holiday-tree-giant.svg",

        // supply drops, which are the same on all three maps (client/src/objects/supplyDrop.ts)
        ...["crate", "crate-open", "cargo", "cargo-gold"].flatMap((crate) =>
            ["0", "1", "flat"].map((part) => `map/prismfall3d-supply-${crate}-${part}.png`)
        ),
        "map/prismfall3d-supply-canopy-0.png",
        "map/prismfall3d-supply-canopy-legendary-0.png",
        "map/prismfall3d-supply-rubble-0.png",
        "map/prismfall3d-supply-rubble-gold-0.png",
        "map/prismfall3d-smoke-0.png",
        "map/prismfall3d-smoke-1.png",
        "map/prismfall3d-smoke-2.png",
        "map/prismfall3d-smoke-3.png",
        "map/prismfall3d-smoke-shadow.png",
        "map/prismfall3d-supply-chute.png",
        "map/prismfall3d-supply-chute-legendary.png",
        "map/prismfall3d-supply-sleigh.png",
        "map/prismfall3d-supply-sleigh-shadow.png",
        "map/prismfall3d-drop-chute-shadow.png",
        "map/prismfall3d-drop-deer-shadow.png",
        ...[0, 1, 2, 3, 4, 5].map((step) => `map/prismfall3d-drop-deer-${step}.png`),

        "particles/part-footprint-01.svg",
        "particles/part-sparkle-01.svg",
    ],
};
