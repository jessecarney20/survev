export interface PassReward {
    level: number;
    /** one of the two */
    item?: string;
    coins?: number;
}

export interface PassDef {
    type: "pass";
    /** what it takes from each level to the next. The last one also counts for all levels after it */
    xp: number[];
    /** how far it goes */
    levels: number;
    /** what everybody gets */
    free: PassReward[];
    /** what comes on top for whoever has bought it */
    paid: PassReward[];
}

/** skins that were made for a pass: the shop never has them. (Whoever got one may still sell it) */
export const PassOnly: ReadonlySet<string> = new Set([
    "outfitLamplighter",
    "outfitGingerbread",
    "outfitMountainCousin",
    "outfitEmberFox",
    "outfitSnowOwl",
    "outfitWindUpGuard",
    "outfitPolarNap",
    "outfitAfterglow",
    "outfitLongNight",
]);

export const PassDefs: Record<string, PassDef> = {
    pass_survivr1: {
        type: "pass",
        // dprint-ignore
        xp: [
            50, 50, 50, 50, 50, 50, 50, 50, 75, 75, 75, 75, 75, 75, 100, 100, 100, 125,
            125, 150, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75,
            75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 75, 50,
        ],
        levels: 99,
        paid: [],
        free: [
            {
                level: 2,
                item: "outfitParma",
            },
            {
                level: 3,
                item: "heal_heart",
            },
            {
                level: 4,
                item: "emote_bandagedface",
            },
            {
                level: 5,
                item: "outfitWhite",
            },
            {
                level: 6,
                item: "boost_star",
            },
            {
                level: 7,
                item: "emote_ok",
            },
            {
                level: 8,
                item: "outfitRed",
            },
            {
                level: 9,
                item: "heal_moon",
            },
            {
                level: 10,
                item: "emote_pooface",
            },
            {
                level: 11,
                item: "knuckles_rusted",
            },
            {
                level: 12,
                item: "boost_naturalize",
            },
            {
                level: 13,
                item: "emote_ghost_base",
            },
            {
                level: 14,
                item: "outfitDarkGloves",
            },
            {
                level: 15,
                item: "heal_tomoe",
            },
            {
                level: 16,
                item: "emote_picassoface",
            },
            {
                level: 17,
                item: "outfitCarbonFiber",
            },
            {
                level: 18,
                item: "boost_shuriken",
            },
            {
                level: 19,
                item: "emote_rainbow",
            },
            {
                level: 20,
                item: "outfitParmaPrestige",
            },
            {
                level: 21,
                item: "knuckles_heroic",
            },
            {
                level: 30,
                item: "outfitTurkey",
            },
            {
                level: 50,
                item: "bayonet_rugged",
            },
            {
                level: 99,
                item: "bayonet_woodland",
            },
        ],
    },
    pass_survivr2: {
        type: "pass",
        xp: [
            50,
            50,
            50,
            50,
            50,
            50,
            75,
            75,
            75,
            75,
            75,
            75,
            100,
            100,
            100,
            100,
            100,
            100,
            250,
            250,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            75,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            50,
            125,
        ],
        levels: 99,
        paid: [],
        free: [
            {
                level: 2,
                item: "outfitRain",
            },
            {
                level: 3,
                item: "heal_diamond",
            },
            {
                level: 4,
                item: "emote_timeout",
            },
            {
                level: 5,
                item: "boost_club",
            },
            {
                level: 6,
                item: "outfitCowz",
            },
            {
                level: 7,
                item: "emote_salutingface",
            },
            {
                level: 8,
                item: "outfitChameleon",
            },
            {
                level: 9,
                item: "emote_bruh",
            },
            {
                level: 10,
                item: "heal_ankh",
            },
            {
                level: 11,
                item: "boost_hermes",
            },
            {
                level: 12,
                item: "emote_flatteredface",
            },
            {
                level: 13,
                item: "outfitPastel",
            },
            {
                level: 14,
                item: "heal_menacing",
            },
            {
                level: 15,
                item: "emote_screamingface",
            },
            {
                level: 16,
                item: "outfitChrys",
            },
            {
                level: 17,
                item: "boost_lightning",
            },
            {
                level: 18,
                item: "emote_traumatizedface",
            },
            {
                level: 19,
                item: "boost_gearshift",
            },
            {
                level: 20,
                item: "huntsman_rugged",
            },
            {
                level: 25,
                item: "outfitFahrenheit",
            },
            {
                level: 30,
                item: "huntsman_burnished",
            },
            {
                level: 40,
                item: "outfitPotatoskin",
            },
            {
                level: 50,
                item: "karambit_rugged",
            },
            {
                level: 75,
                item: "karambit_borealis",
            },
            {
                level: 99,
                item: "outfitAurora",
            },
        ],
    },
    // Season 1, "The Long Night"
    pass_long_night: {
        type: "pass",
        // 60 for the first one, and 4 more each time: about 7,300 in all, some 60 to 80 matches
        xp: Array.from({ length: 49 }, (_, i) => Math.min(200, 60 + 4 * i)),
        levels: 50,
        free: [
            { level: 2, item: "heal_heart" },
            { level: 3, item: "emote_ok" },
            { level: 4, coins: 50 },
            { level: 5, item: "outfitLamplighter" },
            { level: 7, item: "outfitParma" },
            { level: 8, item: "boost_star" },
            { level: 10, item: "knuckles_rusted" },
            { level: 12, item: "outfitWhite" },
            { level: 14, item: "emote_bandagedface" },
            { level: 15, coins: 100 },
            { level: 17, item: "heal_moon" },
            { level: 19, item: "outfitRed" },
            { level: 20, item: "outfitDarkGloves" },
            { level: 22, item: "emote_ghost_base" },
            { level: 24, item: "boost_naturalize" },
            { level: 25, item: "outfitGingerbread" },
            { level: 28, coins: 100 },
            { level: 30, item: "aura_toxin" },
            { level: 32, item: "outfitCarbonFiber" },
            { level: 34, item: "emote_rainbow" },
            { level: 36, coins: 150 },
            { level: 38, item: "heal_tomoe" },
            { level: 40, item: "knuckles_heroic" },
            { level: 43, item: "boost_shuriken" },
            { level: 46, coins: 200 },
            { level: 50, item: "outfitMountainCousin" },
        ],
        paid: [
            { level: 1, item: "outfitEmberFox" },
            { level: 2, coins: 100 },
            { level: 3, item: "emote_timeout" },
            { level: 4, item: "heal_diamond" },
            { level: 5, item: "outfitRain" },
            { level: 6, item: "aura_blossom" },
            { level: 7, coins: 100 },
            { level: 8, item: "boost_club" },
            { level: 9, item: "outfitCowz" },
            { level: 10, item: "outfitSnowOwl" },
            { level: 11, item: "emote_salutingface" },
            { level: 12, coins: 100 },
            { level: 13, item: "outfitChameleon" },
            { level: 14, item: "heal_ankh" },
            { level: 15, item: "huntsman_rugged" },
            { level: 16, item: "emote_bruh" },
            { level: 17, coins: 100 },
            { level: 18, item: "outfitPastel" },
            { level: 19, item: "boost_hermes" },
            { level: 20, item: "outfitWindUpGuard" },
            { level: 21, item: "emote_flatteredface" },
            { level: 22, coins: 150 },
            { level: 23, item: "aura_riptide" },
            { level: 24, item: "outfitChrys" },
            { level: 25, item: "karambit_rugged" },
            { level: 26, item: "heal_menacing" },
            { level: 27, coins: 150 },
            { level: 28, item: "emote_screamingface" },
            { level: 29, item: "outfitFahrenheit" },
            { level: 30, item: "outfitPolarNap" },
            { level: 31, item: "boost_lightning" },
            { level: 32, coins: 150 },
            { level: 33, item: "aura_candy" },
            { level: 34, item: "emote_traumatizedface" },
            { level: 35, item: "huntsman_burnished" },
            { level: 36, coins: 150 },
            { level: 37, item: "outfitPotatoskin" },
            { level: 38, item: "boost_gearshift" },
            { level: 39, item: "bowie_frontier" },
            { level: 40, item: "outfitAfterglow" },
            { level: 41, coins: 200 },
            { level: 42, item: "emote_picassoface" },
            { level: 43, item: "aura_nightmare" },
            { level: 44, item: "karambit_prismatic" },
            { level: 45, item: "outfitAurora" },
            { level: 46, coins: 200 },
            { level: 47, item: "karambit_borealis" },
            { level: 48, coins: 200 },
            { level: 49, item: "aura_prism" },
            { level: 50, item: "outfitLongNight" },
        ],
    },
};
