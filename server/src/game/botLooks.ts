import type * as net from "../../../shared/net/net.ts";
import { util } from "../../../shared/utils/util.ts";

//
// Who the bots are: names like real players pick, and an outfit to go with each. The
// same name always turns up in the same clothes, so you get to know them.
//

export const BOT_NAMES = [
    "Frostbite",
    "Pinecone",
    "Sleet",
    "Tinsel",
    "Icicle",
    "Snowdrift",
    "Cocoa",
    "Mitten",
    "Flurry",
    "Juniper",
    "Holly",
    "Ember",
    "Gingersnap",
    "Nutmeg",
    "Glacier",
    "Tundra",
    "Comet",
    "Cedar",
    "Marble",
    "Whisker",
    "Pebble",
    "Rook",
    "Wren",
    "Kestrel",
    "Bramble",
    "Sable",
    "Quill",
    "Otter",
    "Marzipan",
    "Husky",
    "Snowcat",
    "Toboggan",
    "yeti4real",
    "SirSledsalot",
    "NoScopeNoel",
    "lil icicle",
    "frosty bytes",
    "ColdBrew",
    "brrrito",
    "SnowProblem",
    "chillbert",
    "snowmad",
    "PolarBert",
    "Mr Flakes",
    "GlacierGus",
    "sn0wball",
    "FrostyTips",
    "igloo igor",
    "KringleKat",
    "jinglebelle",
    "MerryMayhem",
    "SantaClutch",
    "coal4you",
    "ElfOnDuty",
    "NorthPaul",
    "CandyCaner",
    "HotCocoaHero",
    "tinselteeth",
    "OhDeer",
    "reindear",
    "snowonder",
    "EggnogEnjoyer",
    "frostnip",
    "SnowBusiness",
    "chillpill",
    "PineNeedle",
    "mistletoad",
    "sugarplum",
    "FruitcakeFan",
    "black ice",
    "wooly mitts",
    "cold feet",
    "IcyAim",
    "Permafrosty",
    "thaw me out",
    "BelowZero",
    "WindChill",
    "noreaster",
    "SnowedIn",
    "DriftQueen",
    "avalanche ali",
    "SlushMonster",
    "peppermint pat",
    "GumdropGoon",
    "Sled Zeppelin",
    "hail yes",
    "iced tee",
    "ShovelKnave",
    "scarfface",
    "Subzero Sue",
    "powder keg",
    "Frost Bitten",
    "sleigher",
    "BootsNoSocks",
    "numb thumbs",
    "Gale Force",
    "crampon",
    "Snowbrella",
    "ice capade",
    "Flake News",
    "Woolf",
    "Chestnut",
    "Moss",
    "Basil",
];

/** what most people wear, and what the ones who stand out wear */
const OUTFITS = {
    plain: ["outfitBase", "outfitWhite", "outfitRed", "outfitDarkShirt", "outfitKhaki", "outfitCamo"],
    showy: [
        "outfitPrismWarden",
        "outfitAmethystDrifter",
        "outfitObsidianGhost",
        "outfitAuroraKnight",
        "outfitHolidaySweater",
        "outfitElf",
    ],
    fancy: [
        "outfitSnow",
        "outfitBlackIce",
        "outfitSpetsnaz",
        "outfitNoir",
        "outfitWoodsCloak",
        "outfitImperial",
        "outfitLumber",
        "outfitVerde",
        "outfitPineapple",
        "outfitTarkhany",
        "outfitWaterElem",
        "outfitHeaven",
        "outfitMeteor",
        "outfitIslander",
        "outfitAqua",
        "outfitCoral",
        "outfitCasanova",
        "outfitJester",
        "outfitWoodland",
        "outfitRoyalFortune",
        "outfitKeyLime",
        "outfitCobaltShell",
        "outfitCarbonFiber",
        "outfitDarkGloves",
        "outfitCoconut",
        "outfitWave",
        "outfitParrotfish",
        "outfitGold",
        "outfitRain",
        "outfitCowz",
        "outfitPastel",
        "outfitChrys",
        "outfitFahrenheit",
        "outfitPotatoskin",
        "outfitAurora",
    ],
};

/** the little signs that rise from someone who heals or drinks a soda */
const HEALS = ["heal_basic", "heal_heart", "heal_moon", "heal_tomoe", "heal_diamond", "heal_ankh"];
const BOOSTS = [
    "boost_basic",
    "boost_star",
    "boost_naturalize",
    "boost_shuriken",
    "boost_club",
    "boost_hermes",
    "boost_lightning",
    "boost_gearshift",
];

/** some have earned something to show off with */
const AURAS = [
    "aura_ember",
    "aura_frost",
    "aura_blaze",
    "aura_blossom",
    "aura_storm",
    "aura_toxin",
    "aura_riptide",
    "aura_candy",
    "aura_eclipse",
    "aura_borealis",
    "aura_nightmare",
    "aura_prism",
    "aura_legend",
];

/** a number from a name, always the same one */
function hash(text: string) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
    return (h ^ (h >>> 15)) >>> 0;
}

/** what someone with this name turns up in (cosmetic only) */
export function botLoadout(name: string): net.JoinMsg["loadout"] {
    const h = hash(name);
    const share = h % 100;
    const from = share < 18 ? OUTFITS.plain : share < 52 ? OUTFITS.showy : OUTFITS.fancy;
    return {
        outfit: from[(h >>> 8) % from.length],
        melee: "fists",
        heal: HEALS[(h >>> 14) % HEALS.length],
        boost: BOOSTS[(h >>> 19) % BOOSTS.length],
        // (one in three, and the simple ones more often)
        aura: hash(`${name}*`) % 3
            ? "aura_spark"
            : AURAS[Math.floor(((hash(`${name}!`) % 1000) / 1000) ** 1.5 * AURAS.length)],
        emotes: [],
    };
}

/** the names in a random order, for one match */
export function shuffledNames() {
    const names = [...BOT_NAMES];
    util.shuffleArray(names);
    return names;
}
