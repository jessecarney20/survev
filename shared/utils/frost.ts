//
// The cold. Whoever stands in the Frostmaw's breath gets colder and slower, and in the
// end freezes solid: a block of ice that can't do anything until it thaws, or until it
// is shot to pieces. Over water the breath leaves floes one can walk on.
// (server/src/game/cold.ts, server/src/game/iceFloes.ts, client/src/frostBreath.ts)
//

export const FrostConfig = {
    /** share of their speed that somebody has lost just before they freeze */
    slow: 0.45,
    /** out of the breath for this long, one begins to thaw */
    hold: 0.6,
    /** and gets this much warmer in a second */
    thaw: 0.4,
    /** seconds in the ice */
    solid: 1.25,
    /** what the ice takes before it breaks, and the share of the damage that gets through it */
    ice: 45,
    through: 0.6,
    /** somebody just out of the ice can't be frozen again at once */
    immune: 2.5,
    /** what the clients are told: 0 to this */
    levels: 7,
    floe: {
        rad: 2.3,
        /** one every so many units */
        every: 2.5,
        time: 18,
        most: 48,
    },
} as const;

/** the breath widens on its way: how far from the middle of a puff it still touches somebody */
export function frostReach(travelled: number) {
    return 0.2 + 0.065 * travelled;
}
