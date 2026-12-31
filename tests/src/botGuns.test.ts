import { beforeEach, describe, expect, test, vi } from "vitest";
import type { AiBot } from "../../server/src/game/botBarn.ts";
import { BotDrop } from "../../server/src/game/botDrop.ts";
import { botManner, type Kit } from "../../server/src/game/botLooks.ts";
import { gunValue, pairValue } from "../../server/src/game/botLoot.ts";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { MapDefs } from "../../shared/defs/mapDefs.ts";
import {
    NorthPoleObstacleDefs,
    PrismfallObstacleDefs,
} from "../../shared/defs/mapObjects/obstacles/prismfallObstacleDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

//
// What people who are good at this do with two guns, a knife and a bag full of drinks
// (server/src/game/botFight.ts, botLoot.ts, botDrop.ts, botTravel.ts)
//

const HOME = v2.create(128, 128);
const { Primary, Secondary, Melee } = GameConfig.WeaponSlot;
const TICK = 1 / 60;

let game: Game;
beforeEach(() => {
    game = createGame(TeamMode.Solo, "test_normal");
});

function put(player: Player, pos: Vec2) {
    v2.set(player.pos, pos);
    game.grid.updateObject(player);
}

const gunDef = (type: string) => GameObjectDefs.typeToDef(type, "gun");

/** a bot at HOME with these guns, the first one in its hands and all of them loaded */
function addBot(guns: string[], { skill = 0.95, swaps = true, blades = true } = {}) {
    game.botBarn.addBot(game.botBarn.bots.length);
    const bot = game.botBarn.bots[game.botBarn.bots.length - 1];
    game.step(0.1);
    bot.drop = null;
    const p = bot.player;
    p.dropState = 0;
    bot.skill = skill;
    bot.hands.phone = false;
    Object.assign(bot.manner, { swaps, blades });
    put(p, HOME);
    guns.forEach((type, slot) => {
        const { ammo, maxClip } = gunDef(type);
        p.weaponManager.setWeapon(slot, type, maxClip);
        p.invManager.set(ammo as "9mm", 90);
    });
    if (guns.length) p.weaponManager.setCurWeapIndex(Primary);
    p.weapons[Primary].cooldown = 0;
    p.freeSwitchTimer = -1;
    return bot;
}

interface Shot {
    at: number;
    gun: string;
}

/** somebody in front of it who walks up and down and can take it: when it shoots, and with what */
function duel(bot: AiBot, dist: number, seconds: number): Shot[] {
    const foe = game.playerBarn.addTestPlayer({ pos: v2.add(HOME, v2.create(dist, 0)) });
    const p = bot.player;
    vi.spyOn(bot, "think").mockImplementation(() => {});
    vi.spyOn(bot.senses, "look").mockReturnValue([]);
    bot.fight.begin();
    const shots: Shot[] = [];
    const inIt = () => [Primary, Secondary].map((slot) => p.weapons[slot].ammo);
    let before = inIt();
    for (let t = 0; t < seconds; t += TICK) {
        put(foe, v2.add(HOME, v2.create(dist, Math.sin(t * 2) * 5)));
        put(p, HOME);
        foe.health = p.health = 100;
        Object.assign(bot, {
            target: foe,
            visible: true,
            reactTicker: 0,
            lastSeenPos: v2.copy(foe.pos),
            lastSeenTime: bot.clock,
        });
        game.update(TICK);
        const now = inIt();
        now.forEach((ammo, slot) => {
            if (ammo < before[slot]) shots.push({ at: t, gun: p.weapons[slot].type });
        });
        before = now;
    }
    return shots;
}

/** how often a shot with one gun followed right after one with the other */
const pairs = (shots: Shot[]) =>
    shots.filter((s, i) => i > 0 && s.gun !== shots[i - 1].gun && s.at - shots[i - 1].at < 0.6).length;

describe("two guns", () => {
    test("two snipers: a shot with one and right after it a shot with the other", () => {
        const good = duel(addBot(["sv98", "mosin"]), 20, 9);
        // (both of them have five bullets)
        expect(pairs(good)).toBeGreaterThanOrEqual(3);
        expect(new Set(good.map((s) => s.gun))).toEqual(new Set(["sv98", "mosin"]));
    });

    test("whoever does not know that trick shoots with one of them", () => {
        const shots = duel(addBot(["sv98", "mosin"], { swaps: false }), 20, 7);
        expect(shots.length).toBeGreaterThan(2);
        expect(pairs(shots)).toBe(0);
    });

    test("the sniper first, and then the automatic one", () => {
        const [first, second, ...rest] = duel(addBot(["mosin", "ak47"]), 17, 3);
        expect([first.gun, second.gun]).toEqual(["mosin", "ak47"]);
        expect(second.at - first.at).toBeLessThan(1.2);
        expect(rest.length).toBeGreaterThan(3);
        expect(rest.every((s) => s.gun === "ak47")).toBe(true);
    });

    test("up close they take the shotgun, but never an empty one", () => {
        const bot = addBot(["ak47", "m870"]);
        const { fight, player: { weapons } } = bot;
        fight.begin();
        // (long enough to have made up their mind)
        const choice = (dist: number) => {
            for (let i = 0; i < 20; i++) bot.equip(fight.gun(0.1, dist)!.slot);
            return bot.player.curWeapIdx;
        };
        expect(choice(6)).toBe(Secondary);
        weapons[Secondary].ammo = 0;
        expect(choice(6)).toBe(Primary);
        // (also with nothing in their hands, and right away)
        bot.player.weaponManager.setCurWeapIndex(Melee);
        expect(fight.gun(TICK, 6)!.slot).toBe(Primary);
    });

    test("the good ones pull again sooner once the gun is ready", () => {
        const waits = (skill: number) => {
            let sum = 0;
            for (let i = 0; i < 6; i++) {
                game = createGame(TeamMode.Solo, "test_normal");
                const shots = duel(addBot(["m39"], { skill }), 14, 6);
                const gaps = shots.slice(1).map((s, k) => s.at - shots[k].at).sort((a, b) => a - b);
                sum += gaps[Math.floor(gaps.length / 2)] - gunDef("m39").fireDelay;
            }
            return sum / 6;
        };
        const good = waits(0.95);
        expect(good).toBeLessThan(0.17);
        expect(good).toBeLessThan(waits(0.1));
    });

    test("whoever has a big scope starts from further away, if they know what it is for", () => {
        const range = (skill: number, zoom: number) => {
            const bot = addBot(["mosin"], { skill });
            Object.assign(bot, { aggression: 0.5 });
            bot.player.zoom = zoom;
            return bot.fightRange(bot.guns());
        };
        expect(range(0.9, 68)).toBeGreaterThan(range(0.9, 28) + 10);
        expect(range(0.2, 68)).toBe(range(0.2, 28));
    });
});

describe("the knife", () => {
    test("comes out when somebody is right there and nothing is loaded", () => {
        const bot = addBot(["mosin", "sv98"]);
        const { fight, player: { weapons } } = bot;
        fight.begin();
        expect(fight.gun(TICK, 3)).not.toBeNull();
        weapons[Primary].ammo = weapons[Secondary].ammo = 0;
        expect(fight.gun(TICK, 3)).toBeNull();
        // (they are gone: load it)
        expect(fight.gun(TICK, 12)).not.toBeNull();
    });

    test("not with beginners", () => {
        const bot = addBot(["mosin"], { blades: false });
        bot.player.weapons[Primary].ammo = 0;
        expect(bot.fight.gun(TICK, 3)).not.toBeNull();
    });

    test("a better one is worth picking up, a worse one is not", () => {
        const bot = addBot([]);
        const worth = (type: string) => {
            game.lootBarn.addLoot(type, v2.add(HOME, v2.create(5, 0)), 0, 1, {});
            return bot.loot.worth(game.lootBarn.loots.findLast((l) => l.type === type)!);
        };
        expect(worth("katana")).toBeGreaterThan(0);
        bot.player.weaponManager.setWeapon(Melee, "katana", 0);
        expect(worth("knuckles_rusted")).toBe(0);
    });
});

describe("what they like", () => {
    const value = (kit: Kit, a: string, b: string) => pairValue(gunValue(a), gunValue(b), kit);

    test("one of each is better than two of a kind, unless somebody wants two snipers", () => {
        expect(value("any", "mosin", "m870")).toBeGreaterThan(value("any", "mosin", "sv98"));
        expect(value("snipe", "mosin", "sv98")).toBeGreaterThan(value("snipe", "mosin", "m870"));
        expect(value("rush", "mp5", "m870")).toBeGreaterThan(value("rush", "mp5", "mosin"));
        expect(value("hunt", "mosin", "m870")).toBeGreaterThan(value("hunt", "mp5", "m870"));
    });

    test("the bold ones want a shotgun, the patient ones a sniper, beginners take anything", () => {
        const kits = { bold: new Set<Kit>(), calm: new Set<Kit>(), new: new Set<Kit>() };
        for (let i = 0; i < 400; i++) {
            const { kit, temper } = botManner(`player ${i}`, 0.9);
            kits[temper > 0.55 ? "bold" : "calm"].add(kit);
            kits.new.add(botManner(`player ${i}`, 0.1).kit);
        }
        expect(kits.bold).toEqual(new Set(["any", "rush", "hunt"]));
        expect(kits.calm).toEqual(new Set(["any", "hunt", "snipe"]));
        expect(kits.new).toEqual(new Set(["any"]));
    });

    test("the good ones keep the yellow bar up, and everybody empties the bag for the last fights", () => {
        const drinks = (skill: number, boost: number, late: boolean) => {
            const bot = addBot([], { skill });
            bot.lateGame = () => late;
            const p = bot.player;
            p.health = 100;
            p.boost = boost;
            p.invManager.set("soda", 6);
            return bot["healItem"]();
        };
        expect(drinks(0.9, 60, false)).toBe("soda");
        expect(drinks(0.9, 90, false)).toBeNull();
        expect(drinks(0.5, 60, false)).toBeNull();
        expect(drinks(0.5, 45, false)).toBe("soda");
        expect(drinks(0.1, 45, false)).toBeNull();
        expect(drinks(0.5, 60, true)).toBe("soda");
    });
});

describe("where they go", () => {
    test("the bold ones jump where the others go, the careful ones where nobody does", () => {
        const [crowd, quiet] = [v2.create(70, 128), v2.create(190, 128)];
        vi.spyOn(game.sleigh, "passes").mockReturnValue({ along: 50, off: 10 });
        Object.assign(game.sleigh, { jumpFrom: 0, jumpUntil: 200 });
        for (const at of [crowd, quiet]) {
            for (let i = 0; i < 6; i++) {
                game.lootBarn.addLoot("bandage", v2.add(at, v2.create(i * 3 + 20, 0)), 0, 5, {});
            }
        }
        const others = [0, 1, 2].map(() => addBot([]));
        const lands = (temper: number) => {
            const bot = addBot([]);
            bot.temper = temper;
            others.forEach((other, i) => {
                other.drop = { target: v2.add(crowd, v2.create(0, i * 3)) } as BotDrop;
            });
            const { target } = new BotDrop(bot);
            others.forEach((other) => (other.drop = null));
            return v2.distance(target, crowd);
        };
        for (let i = 0; i < 12; i++) {
            expect(lands(0.95)).toBeLessThan(45);
            expect(lands(0.05)).toBeGreaterThan(60);
        }
    });

    test("with two guns the bold ones go where the last shots came from", () => {
        const goes = (aggression: number, guns: string[]) => {
            const bot = addBot(guns);
            Object.assign(bot, { aggression, lootUntil: 999 });
            bot.clock = 60;
            game.botBarn.pace = 1;
            bot.lateGame = () => false;
            bot.senses.noise = { pos: v2.add(HOME, v2.create(50, 20)), at: 45 } as typeof bot.senses.noise;
            bot.travel.next();
            return bot.travel.why;
        };
        expect(goes(0.9, ["mp5", "m870"])).toBe("shots");
        expect(goes(0.9, ["mp5"])).not.toBe("shots");
        expect(goes(0.3, ["mp5", "m870"])).not.toBe("shots");
    });
});

test("our own guns, snipers and drinks can be found on every winter map", () => {
    for (const map of ["holiday", "prismfall", "northpole"] as const) {
        const tables = MapDefs[map].lootTable;
        const guns = tables.tier_guns.map((item) => item.name);
        for (
            const gun of [
                "candycane_smg",
                "nutcracker",
                "prism_blaster",
                "frostbite_rifle",
                "icicle_dmr",
                "sleighbell",
                "mosin",
                "scout_elite",
            ]
        ) {
            expect(guns, `${gun} on ${map}`).toContain(gun);
        }
        const medical = Object.fromEntries(tables.tier_medical.map((item) => [item.name, item.weight]));
        expect(medical.soda + medical.painkiller, map).toBeGreaterThan(medical.bandage);
        // (and none of them leads nowhere)
        for (const { name } of tables.tier_winter_melee) expect(GameObjectDefs.typeToDef(name).type).toBe("melee");
    }
});

test("no crate of the snow maps holds the same gun over and over", () => {
    for (const [type, def] of Object.entries({ ...PrismfallObstacleDefs, ...NorthPoleObstacleDefs })) {
        const things = (def.loot ?? []).flatMap((it) => it.type ?? []);
        const guns = things.filter((thing) => GameObjectDefs.typeToDef(thing).type === "gun");
        expect(guns.length, type).toBe(new Set(guns).size);
    }
});
