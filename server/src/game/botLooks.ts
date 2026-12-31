import type * as net from "../../../shared/net/net.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";

//
// Who the bots are: names like real players pick, and an outfit and a way of playing to go
// with each. The same name always turns up in the same clothes and plays the same way, so
// you get to know them.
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

/** what they brought along: not everybody goes with bare hands */
const BLADES = [
    "knuckles_rusted",
    "karambit_rugged",
    "bayonet_rugged",
    "huntsman_rugged",
    "bowie_vintage",
    "bayonet_woodland",
    "bowie_frontier",
    "huntsman_burnished",
    "knuckles_heroic",
    "karambit_drowned",
    "karambit_prismatic",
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

/** what somebody wants to say */
export type Mood = "hello" | "kill" | "yes" | "thanks" | "won" | "lost";

/** everybody has a favourite for each of these */
const EMOTES: Record<Mood, string[]> = {
    hello: [
        "emote_happyface",
        "emote_thumbsup",
        "emote_surviv",
        "emote_snowman",
        "emote_santahat",
        "emote_dabface",
        "emote_heart",
        "emote_salutingface",
    ],
    kill: [
        "emote_gg",
        "emote_joyface",
        "emote_sunglassface",
        "emote_flex",
        "emote_dabface",
        "emote_happyface",
        "emote_headshotface",
        "emote_salt",
        "emote_surviv",
    ],
    yes: ["emote_thumbsup", "emote_ok", "emote_salutingface", "emote_happyface"],
    thanks: ["emote_heart", "emote_thumbsup", "emote_happyface", "emote_joyface"],
    won: ["emote_chickendinner", "emote_flex", "emote_dabface", "emote_sunglassface", "emote_surviv"],
    lost: ["emote_sadface", "emote_sobface", "emote_gg", "emote_angryface", "emote_bruh", "emote_salt"],
};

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
        // (a good half of them, and the plain ones more often)
        melee: hash(`${name}/`) % 100 < 42
            ? "fists"
            : BLADES[Math.floor(((hash(`${name}\\`) % 1000) / 1000) ** 1.4 * BLADES.length)],
        heal: HEALS[(h >>> 14) % HEALS.length],
        boost: BOOSTS[(h >>> 19) % BOOSTS.length],
        // (one in three, and the simple ones more often)
        aura: hash(`${name}*`) % 3
            ? "aura_spark"
            : AURAS[Math.floor(((hash(`${name}!`) % 1000) / 1000) ** 1.5 * AURAS.length)],
        // (half of them have picked something for the end of the match)
        emotes: hash(`${name}?`) % 2
            ? ["", "", "", "", botEmote(name, "won"), botEmote(name, "lost")]
            : [],
    };
}

/** what somebody with this name says then */
export function botEmote(name: string, mood: Mood) {
    const list = EMOTES[mood];
    return list[hash(name + mood) % list.length];
}

/** the two guns somebody wants in their hands */
export type Kit =
    /** whatever is good */
    | "any"
    /** a shotgun for up close, and something fast */
    | "rush"
    /** a shotgun, and a sniper for everybody who is further away */
    | "hunt"
    /** two snipers: a shot with one, a shot with the other, and away */
    | "snipe";

/** how somebody plays, besides how well */
export interface Manner {
    /** on a phone: a stick to walk with, and the body turns with it */
    phone: boolean;
    /** 0 is careful, 1 is reckless */
    temper: number;
    kit: Kit;
    /** goes for a fist fight right after landing */
    brawler: boolean;
    /** how much they like to fight from behind something, 0 to 1 */
    hugs: number;
    /** how long they wait for somebody who hides, before they go round */
    patience: number;
    /** takes the other gun instead of loading this one */
    swaps: boolean;
    /** knows that a knife is faster than an empty gun */
    blades: boolean;
    /** runs with the gun put away: that is faster */
    stows: boolean;
    /** can't keep the hands still: punches the air on the way */
    restless: boolean;
    /** how much they have to say, 0 to 1 */
    chatty: number;
    /** gets a friendly dog, if there is one */
    likesDogs: boolean;
}

/** how somebody with this name plays; the good ones know a few tricks more */
export function botManner(name: string, skill: number): Manner {
    const roll = (what: string) => (hash(name + what) % 1000) / 1000;
    const temper = roll("temper");
    return {
        phone: roll("phone") < 0.25,
        temper,
        kit: favouriteGuns(roll("guns"), temper, skill),
        brawler: roll("fists") < 0.3,
        hugs: math.clamp(roll("cover") * 0.8 + skill * 0.4, 0, 1),
        patience: 0.4 + roll("wait") ** 2 * 5,
        swaps: roll("swap") < 0.3 + skill * 0.7,
        blades: roll("blade") < skill * 1.2 - 0.2,
        stows: roll("stow") < 0.55 + skill * 0.5,
        restless: roll("bored") < 0.25,
        chatty: roll("emote"),
        likesDogs: roll("dog") < 0.7,
    };
}

/** beginners take what they find; the bold ones run at people, the patient ones shoot from far away */
function favouriteGuns(taste: number, temper: number, skill: number): Kit {
    if (skill < 0.3 || taste < 0.25) return "any";
    if (temper > 0.55) return taste < 0.75 ? "rush" : "hunt";
    // (two snipers are of no use to somebody who misses)
    return taste < 0.55 || skill < 0.55 ? "hunt" : "snipe";
}

/** the names in a random order, for one match */
export function shuffledNames() {
    const names = [...BOT_NAMES];
    util.shuffleArray(names);
    return names;
}
