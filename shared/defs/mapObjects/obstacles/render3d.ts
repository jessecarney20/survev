import { PRISM_BANDS } from "./prismfall3dBands.ts";

//
// Helpers for objects that are drawn with Blender renders (client/art/prismfall3d).
//

/** the parts of it that stand above the ground picture, each at its height */
export const bands3d = (name: string) =>
    (PRISM_BANDS[name] ?? []).map((height, i) => ({ sprite: `prismfall3d-${name}-${i + 1}.img`, height }));

/**
 * What is left of it once it is broken (rubble.py). An obstacle shrinks with every hit it
 * takes, down to `destroy` of its size; what it leaves is drawn as large as it was modelled.
 */
export const remains3d = (name: string, destroy: number) => ({
    residue: `prismfall3d-${name}-0.img`,
    residueScale: 0.5 / destroy,
    residueAlpha: 1,
});
