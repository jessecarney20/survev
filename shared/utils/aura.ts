//
// Aura. Do something great in a match and you gain some, embarrass yourself and you lose
// some. It grows round you while the match goes on, for everybody to see, and all of it
// together is your rank, which unlocks new auras to wear.
//
// Coins come from the same match: they buy skins in the market (shared/utils/market.ts).
//

/** what counts, and how much */
export const AuraEvents = {
    kill: 10,
    // on top of the kill:
    long_shot: 10,
    melee: 15,
    fists: 30,
    ram: 15,
    shatter: 10,
    clutch: 15,
    double: 10,
    spree: 20,
    leader_down: 25,
    // once a match
    leader: 15,
    top_10: 10,
    top_5: 20,
    top_3: 30,
    win: 100,
    // the rest
    revive: 15,
    legendary: 20,
    golem: 60,
    dragon: 120,
    // ouch
    gas: -30,
    own_blast: -60,
    meteor: -20,
    punched: -15,
    first_out: -25,
} as const;

export type AuraEvent = keyof typeof AuraEvents;
/** (sent as their place in this list) */
export const AuraEventList = Object.keys(AuraEvents) as AuraEvent[];

export const AuraRules = {
    /** a kill from this far away is a long shot (a 4x scope shows you 48 units) */
    longShot: 46,
    /** with less health than this it is clutch */
    clutchHealth: 20,
    /** seconds between two kills of a spree */
    spree: 10,
    /** nobody loses more than this in one match */
    lowest: -100,
};

/** how much of it in one match makes your aura grow to the next size */
const LEVELS = [30, 100, 220] as const;
export const MAX_AURA_LEVEL = LEVELS.length;

/** 0 (nothing yet) to MAX_AURA_LEVEL */
export function auraLevel(points: number): number {
    let level = 0;
    while (level < LEVELS.length && points >= LEVELS[level]) level++;
    return level;
}

export interface AuraRank {
    /** all the aura you ever earned */
    from: number;
    /** what you get to wear for it */
    item: string;
}

export const AuraRanks: readonly AuraRank[] = [
    { from: 0, item: "aura_spark" },
    { from: 300, item: "aura_ember" },
    { from: 1_000, item: "aura_frost" },
    { from: 2_500, item: "aura_blaze" },
    { from: 6_000, item: "aura_storm" },
    { from: 12_000, item: "aura_eclipse" },
    { from: 25_000, item: "aura_borealis" },
    { from: 50_000, item: "aura_legend" },
];

/** which rank somebody with this much aura has, and how far it is to the next (0 to 1) */
export function auraRank(aura: number): { rank: number; progress: number; next: AuraRank | undefined } {
    let rank = 0;
    while (rank + 1 < AuraRanks.length && aura >= AuraRanks[rank + 1].from) rank++;
    const next = AuraRanks[rank + 1];
    const from = AuraRanks[rank].from;
    return { rank, next, progress: next ? Math.min(1, Math.max(0, (aura - from) / (next.from - from))) : 1 };
}

//
// What a match pays
//

/** what somebody did, as far as it pays */
export interface MatchDeeds {
    /** seconds alive */
    time: number;
    kills: number;
    /** 1: won */
    place: number;
    /** players, or teams, that were in the match */
    of: number;
    golems: number;
    dragons: number;
    legendary: number;
}

export const PayRules = {
    /** nobody is paid for jumping in and out: so many seconds, or a kill */
    leastTime: 45,
    minute: 2,
    longest: 15,
    kill: 6,
    /** the best of these that fits, if at least twice as many were in the match */
    places: [[1, 60], [3, 35], [5, 22], [10, 12]] as ReadonlyArray<readonly [number, number]>,
    golem: 25,
    dragon: 50,
    legendary: 10,
    /** what the battle pass gets */
    xp: { minute: 10, kill: 8, place: 1.5, boss: 40 },
    /** a day's coins count in full up to here, and after that only this much of them */
    daily: 2_500,
    after: 0.25,
};

export const PayKinds = ["time", "kills", "place", "bosses"] as const;
export type PayKind = (typeof PayKinds)[number];
export type Pay = Record<PayKind, number>;

/** the coins, and what each of them is for */
export function matchPay(d: MatchDeeds): Pay {
    if (d.time < PayRules.leastTime && d.kills === 0) return { time: 0, kills: 0, place: 0, bosses: 0 };
    return {
        time: Math.floor(Math.min(d.time / 60, PayRules.longest) * PayRules.minute),
        kills: Math.min(d.kills, 100) * PayRules.kill,
        place: placePay(d),
        bosses: d.golems * PayRules.golem + d.dragons * PayRules.dragon + d.legendary * PayRules.legendary,
    };
}

function placePay({ place, of }: MatchDeeds): number {
    for (const [upTo, coins] of PayRules.places) {
        if (place <= upTo && of >= upTo * 2) return coins;
    }
    return 0;
}

export function totalPay(pay: Pay): number {
    return pay.time + pay.kills + pay.place + pay.bosses;
}

/** what the same match is worth for the battle pass */
export function matchXp(d: MatchDeeds): number {
    if (d.time < PayRules.leastTime && d.kills === 0) return 0;
    const { minute, kill, place, boss } = PayRules.xp;
    return Math.round(
        Math.min(d.time / 60, PayRules.longest) * minute
            + Math.min(d.kills, 100) * kill
            + placePay(d) * place
            + (d.golems + d.dragons) * boss,
    );
}

/** what is left of a match's coins when somebody has earned this much today already */
export function dailyPay(coins: number, today: number): number {
    const full = Math.max(0, Math.min(coins, PayRules.daily - today));
    return full + Math.ceil((coins - full) * PayRules.after);
}
