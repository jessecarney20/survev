// Written by client/art/prismfall3d/finish_bits.py from the renders of bits.py.

export const SHEET = { url: "img/prismfall/bits.webp", low: "img/prismfall/bits-low.webp" };

/**
 * Every piece in all its versions. `units`: how wide its pictures are in the game, `x`, `y`: where the
 * first of them is, the others follow to the right. `whole`: they go all the way round, where the
 * others only go half of it, because those look the same from below.
 */
export const BITS = {
    plank: [
        { units: 1.6691, x: 0, y: 464, w: 86, h: 24, count: 8, whole: false },
        { units: 1.2864, x: 0, y: 348, w: 66, h: 28, count: 8, whole: false },
    ],
    splinter: [
        { units: 1.05, x: 860, y: 540, w: 54, h: 16, count: 6, whole: false },
        { units: 1.05, x: 0, y: 564, w: 54, h: 16, count: 6, whole: false },
    ],
    twig: [
        { units: 1.7543, x: 402, y: 272, w: 92, h: 34, count: 8, whole: false },
        { units: 1.3363, x: 274, y: 312, w: 70, h: 32, count: 8, whole: false },
    ],
    panel: [
        { units: 1.8713, x: 0, y: 0, w: 98, h: 66, count: 12, whole: true },
    ],
    sheet: [
        { units: 1.5381, x: 0, y: 134, w: 80, h: 56, count: 10, whole: true },
    ],
    scrap: [
        { units: 0.757, x: 802, y: 134, w: 40, h: 42, count: 8, whole: true },
        { units: 0.6662, x: 0, y: 312, w: 34, h: 34, count: 8, whole: true },
    ],
    shard: [
        { units: 0.5524, x: 872, y: 348, w: 28, h: 28, count: 10, whole: true },
        { units: 0.4552, x: 0, y: 378, w: 24, h: 28, count: 10, whole: true },
    ],
    crumb: [
        { units: 0.3945, x: 552, y: 564, w: 20, h: 14, count: 8, whole: true },
        { units: 0.2942, x: 714, y: 564, w: 16, h: 14, count: 8, whole: true },
    ],
    stone: [
        { units: 0.5489, x: 692, y: 436, w: 28, h: 26, count: 8, whole: true },
        { units: 0.503, x: 306, y: 490, w: 26, h: 24, count: 8, whole: true },
    ],
    paper: [
        { units: 1.8809, x: 0, y: 68, w: 98, h: 64, count: 12, whole: true },
    ],
    shred: [
        { units: 0.6028, x: 602, y: 540, w: 32, h: 18, count: 8, whole: true },
        { units: 0.5267, x: 326, y: 564, w: 28, h: 16, count: 8, whole: true },
    ],
    ribbon: [
        { units: 1.6708, x: 0, y: 192, w: 86, h: 38, count: 10, whole: true },
    ],
    book: [
        { units: 1.1726, x: 0, y: 232, w: 60, h: 38, count: 10, whole: true },
        { units: 1.1726, x: 602, y: 232, w: 60, h: 38, count: 10, whole: true },
    ],
    cloth: [
        { units: 0.9592, x: 0, y: 272, w: 50, h: 38, count: 8, whole: true },
    ],
    leaf: [
        { units: 0.85, x: 0, y: 436, w: 44, h: 26, count: 8, whole: true },
    ],
    glass: [
        { units: 0.825, x: 354, y: 436, w: 42, h: 26, count: 8, whole: false },
        { units: 0.7304, x: 0, y: 490, w: 38, h: 24, count: 8, whole: false },
    ],
    violet: [
        { units: 1.1423, x: 516, y: 490, w: 60, h: 22, count: 10, whole: true },
        { units: 0.9175, x: 242, y: 378, w: 48, h: 26, count: 10, whole: true },
    ],
    cyan: [
        { units: 1.1423, x: 0, y: 516, w: 60, h: 22, count: 10, whole: true },
        { units: 0.9175, x: 724, y: 378, w: 48, h: 26, count: 10, whole: true },
    ],
    ice: [
        { units: 0.8144, x: 690, y: 464, w: 42, h: 24, count: 10, whole: true },
        { units: 0.6625, x: 530, y: 348, w: 34, h: 28, count: 10, whole: true },
    ],
    snow: [
        { units: 0.6281, x: 836, y: 312, w: 32, h: 32, count: 4, whole: true },
    ],
    turquoise: [
        { units: 1.1423, x: 602, y: 516, w: 60, h: 22, count: 10, whole: true },
        { units: 0.9175, x: 0, y: 408, w: 48, h: 26, count: 10, whole: true },
    ],
    obsidian: [
        { units: 1.1423, x: 0, y: 540, w: 60, h: 22, count: 10, whole: true },
        { units: 0.9175, x: 482, y: 408, w: 48, h: 26, count: 10, whole: true },
    ],
};
