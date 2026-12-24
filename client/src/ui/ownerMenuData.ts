import { RawGameObjectDefs } from "../../../shared/defs/gameObjectDefs.ts";
import { PrismfallGunDefs } from "../../../shared/defs/gameObjects/prismfallGunDefs.ts";
import { GameConfig } from "../../../shared/gameConfig.ts";
import type { BotDifficulty } from "../../../shared/net/editMsg.ts";
import type { TimeOfDay } from "../timeOfDay.ts";

//
// What the admin menu (ownerMenu.ts) has on offer.
//

/** for the "Go to a place" list: `prism_…` is on Prismfall, `np_…` at the North Pole */
export const LANDMARKS: Array<[string, string]> = [
    ["prism_heart", "The Heart"],
    ["prism_heart:south", "The Heart (south entrance)"],
    ["prism_quarry", "Mirror Quarry"],
    ["prism_hollows", "Violet Hollows"],
    ["prism_orrery", "Astral Orrery"],
    ["prism_crossing", "Glasswater Crossing"],
    ["prism_station", "Research Station"],
    ["prism_village", "Emberglass Village"],
    ["prism_village:tree", "Emberglass Village (Christmas tree)"],
    ["prism_tree_giant", "Giant gift tree"],
    ["prism_house_red_01x", "A red house (3D roof)"],
    ["prism_barn_01x", "A barn (3D roof)"],
    ["prism_house_red_01x:in", "Inside a red house"],
    ["prism_house_red_02x:in", "Inside a green house"],
    ["prism_barn_01x:in", "Inside a barn"],
    ["prism_outhouse_01x", "An outhouse"],
    ["prism_shack_01x", "A shack"],
    ["prism_hut_01x", "A hut by the river"],
    ["prism_container_01x", "A shipping container"],
    ["prism_police_01x", "The police station"],
    ["prism_bank_01x", "The bank"],
    ["prism_police_01x:in", "Inside the police station (lockers)"],
    ["prism_police_01x:cells", "The police station's cells"],
    ["prism_bank_01x:in", "Inside the bank vault"],
    ["prism_greenhouse_02", "The greenhouse"],
    ["prism_camp_01", "A woodland camp (campfire)"],
    ["prism_sled_stop", "A snowmobile stop"],
    ["prism_snowcat_pad", "The Snowcat"],
    ["prism_sleigh", "Santa's sleigh"],
    ["prism_pirate_chest", "The pirate chest"],
    ["prism_hedgehog_01", "An anti-tank hedgehog"],
    ["prism_silo", "A grain silo"],
    ["prism_candy_arch_v", "Candy Arch (north)"],
    ["prism_workshop", "Kringle Works"],
    ["prism_workshop:far", "Kringle Works (from the road)"],
    ["prism_crater", "Starfall Crater (Geode Vault)"],
    ["prism_outpost", "Frostbite Outpost (bunker)"],
    ["np_plaza", "Santa's Plaza"],
    ["np_post", "Elf Post Office"],
    ["np_stable", "Reindeer Stables"],
    ["np_pond", "Frozen Pond"],
    ["np_ginger", "Gingerbread House"],
];

export const DIFFICULTY_INFO: Record<BotDifficulty, [string, string]> = {
    easy: ["Easy", "Slow to react, and they miss a lot"],
    normal: ["Normal", "They play like an average player"],
    hard: ["Hard", "Quick and accurate"],
    pro: ["Pro", "Near-perfect aim and very fast reactions"],
    real: ["Real", "A mix like in a real match: beginners, good players and a few very good ones"],
};

export const TIME_NAMES: Record<TimeOfDay, string> = {
    auto: "Auto",
    day: "Day",
    golden: "Sunset",
    night: "Night",
};

export interface ItemGroup {
    name: string;
    types: string[];
}

/** what can be ordered, in groups */
export function itemGroups(): ItemGroup[] {
    const of = (...kinds: string[]) =>
        Object.keys(RawGameObjectDefs).filter((type) =>
            kinds.includes(RawGameObjectDefs[type].type) && "lootImg" in RawGameObjectDefs[type]
            // (everybody has these anyway)
            && !["fists", "backpack00", "1xscope"].includes(type)
        );
    // (the shells of the potato cannon and the like fit into no bag)
    const carried = (types: string[]) => types.filter((type) => type in GameConfig.bagSizes);
    return [
        { name: "New guns", types: Object.keys(PrismfallGunDefs) },
        { name: "Guns", types: of("gun") },
        { name: "Melee", types: of("melee") },
        { name: "Grenades", types: carried(of("throwable")) },
        { name: "Armor", types: of("helmet", "chest", "backpack") },
        { name: "Scopes", types: of("scope") },
        { name: "Heals", types: of("heal", "boost") },
        { name: "Ammo", types: of("ammo") },
        { name: "Perks", types: of("perk") },
    ];
}

/** what somebody means who types this: the best fit first. The names on the ground count, and those in the code */
export function findItems(text: string, all: Array<{ type: string; name: string }>): string[] {
    const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
    const want = plain(text);
    if (!want) return [];
    const rank = ({ type, name }: { type: string; name: string }) => {
        const words = [plain(name), plain(type)];
        if (words.includes(want)) return 0;
        if (words.some((word) => word.startsWith(want))) return 1;
        return words.some((word) => word.includes(want)) ? 2 : 3;
    };
    return all
        .map((one) => ({ type: one.type, at: rank(one) }))
        .filter(({ at }) => at < 3)
        .sort((a, b) => a.at - b.at)
        .map(({ type }) => type);
}
