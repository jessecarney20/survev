// Written by client/art/prismfall3d/finish_breath.py from the renders of breath.py and frozen.py.

export const SHEET = { url: "img/prismfall/frost.webp", low: "img/prismfall/frost-low.webp" };

// `units`: how wide a picture is in the game, `size`: how wide it is on the sheet,
// `spots`: where they are on it (x, y, x, y, ...)

/** a cloud of frozen breath, picture by picture, in several versions; its units are the cloud's own radius */
export const PUFF = {
    units: 2.6,
    size: 160,
    films: [
        [
            0,
            0,
            160,
            0,
            320,
            0,
            480,
            0,
            640,
            0,
            800,
            0,
            960,
            0,
            1120,
            0,
            1280,
            0,
            1440,
            0,
            0,
            160,
            160,
            160,
            320,
            160,
            480,
            160,
            640,
            160,
            800,
            160,
            960,
            160,
            1120,
            160,
        ],
        [
            1280,
            160,
            1440,
            160,
            0,
            320,
            160,
            320,
            320,
            320,
            480,
            320,
            640,
            320,
            800,
            320,
            960,
            320,
            1120,
            320,
            1280,
            320,
            1440,
            320,
            0,
            480,
            160,
            480,
            320,
            480,
            480,
            480,
            640,
            480,
            800,
            480,
        ],
        [
            960,
            480,
            1120,
            480,
            1280,
            480,
            1440,
            480,
            0,
            640,
            160,
            640,
            320,
            640,
            480,
            640,
            640,
            640,
            800,
            640,
            960,
            640,
            1120,
            640,
            1280,
            640,
            1440,
            640,
            0,
            800,
            160,
            800,
            320,
            800,
            480,
            800,
        ],
    ],
};

/** the ice around somebody who froze solid */
export const BLOCK = { units: 5.4, size: 240, spots: [0, 960, 240, 960] };

/** a plate of ice on the water: its rim ... */
export const FLOE = { units: 5.4, size: 216, spots: [480, 960, 696, 960, 912, 960] };

/** ... and all that lies inside of it */
export const FLOE_TOP = { units: 5.4, size: 216, spots: [1128, 960, 1344, 960, 0, 1200] };

/** frost on somebody's back, more and more of it */
export const RIME = { units: 2.2, size: 96, spots: [216, 1200, 312, 1200, 408, 1200] };

/** splinters of ice */
export const SHARD = {
    units: 1.67,
    size: 96,
    spots: [504, 1200, 600, 1200, 696, 1200, 792, 1200, 888, 1200, 984, 1200],
};
