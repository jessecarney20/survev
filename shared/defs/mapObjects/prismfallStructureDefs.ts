import { collider } from "../../utils/collider.ts";
import { v2 } from "../../utils/v2.ts";
import type { StructureDef } from "./structureDefs.ts";

//
// Prismfall bunkers: a building on the surface, a building below ground
// (zIdx 1) and stairs between them. Walk south down the stairs to go down.
//

export const PrismfallStructureDefs: Record<string, StructureDef> = {
    // Starfall Crater with the Geode Vault under it
    prism_crater_structure: {
        type: "structure",
        ori: 0,
        terrain: { grass: true, beach: false },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, 0), v2.create(27, 27))],
        layers: [
            { type: "prism_crater", pos: v2.create(0, 0), ori: 0 },
            { type: "prism_vault", pos: v2.create(0, 0), ori: 0 },
        ],
        stairs: [
            {
                collision: collider.createAabbExtents(v2.create(0, 14), v2.create(2, 2.6)),
                downDir: v2.create(0, -1),
            },
        ],
        mask: [collider.createAabbExtents(v2.create(0, 1), v2.create(25, 17))],
    },
    // Frostbite Outpost with the Frostbite Bunker under it
    prism_frost_structure: {
        type: "structure",
        ori: 0,
        terrain: { grass: true, beach: false },
        mapObstacleBounds: [collider.createAabbExtents(v2.create(0, -6), v2.create(20, 20))],
        layers: [
            { type: "prism_outpost", pos: v2.create(0, 0), ori: 0 },
            { type: "prism_frost", pos: v2.create(0, 0), ori: 0 },
        ],
        stairs: [
            {
                collision: collider.createAabbExtents(v2.create(0, 4), v2.create(2, 2.6)),
                downDir: v2.create(0, -1),
            },
        ],
        mask: [collider.createAabbExtents(v2.create(0, -8.5), v2.create(19, 17))],
    },
};
