import { expect, test } from "vitest";
import type { Game } from "../../server/src/game/game.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { collider } from "../../shared/utils/collider.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const AT = v2.create(128, 128);

function setup() {
    return createGame(TeamMode.Solo, "test_normal");
}

/** a bot that only wants to get to `to` */
function walker(game: Game, from: Vec2, to: Vec2, layer = 0) {
    game.botBarn.addBot(0);
    const bot = game.botBarn.bots[0];
    const { player } = bot;
    game.step(0.1);
    bot.drop = null;
    player.dropState = 0;
    player.pos = v2.copy(from);
    player.layer = layer;
    game.grid.updateObject(player);
    bot.think = () => {};
    bot.pickWanderPos = () => {};
    bot.wanderPos = to;
    bot.wanderTicker = 999;
    return bot;
}

/** how long until it is there, Infinity when it never gets there */
function walk(game: Game, bot: ReturnType<typeof walker>, to: Vec2, max = 20) {
    for (let t = 0; t < max; t += 0.1) {
        game.step(0.1);
        if (bot.player.layer === 0 && v2.distance(bot.player.pos, to) < 4) return t;
    }
    return Infinity;
}

/** the whole way from one place to another, worked out at once */
function way(game: Game, from: Vec2, to: Vec2, floor = 0) {
    const { nav } = game.botBarn;
    const search = nav.ask({ pos: from, floor }, { pos: to, floor: 0, rad: 2 });
    while (!search.done) nav.update();
    return search;
}

test.each([0, 1, 2, 3])("a bot finds the door of a house (turned %i times)", (ori) => {
    const game = setup();
    game.map.genBuilding("house_red_01", AT, 0, ori);
    const to = v2.add(AT, v2.create(-34, -30));
    // the middle of the living room, for each way the house can stand
    const bot = walker(game, v2.add(AT, v2.rotate(v2.create(-3, -8), (ori * Math.PI) / 2)), to);
    expect(game.botBarn.nav.straight(bot.player.pos, to, 0)).toBe(false);
    expect(walk(game, bot, to)).toBeLessThan(15);
});

test("a bot comes up the stairs of a bunker", () => {
    const game = setup();
    game.map.genStructure("bunker_structure_02", AT, 0, 0);
    const structure = game.map.structures[0];
    // down there, a few steps from the foot of the stairs
    const stair = structure.stairs.find((s) => !s.lootOnly)!;
    const { nav } = game.botBarn;
    let from: Vec2 | undefined;
    for (let i = 0; i < 400 && !from; i++) {
        const pos = v2.add(stair.center, v2.randomUnit(6 + (i % 10)));
        if (nav.canStand(pos, 1) && way(game, pos, v2.add(AT, v2.create(45, 45)), 1).whole) from = pos;
    }
    expect(from).toBeDefined();
    const to = v2.add(AT, v2.create(45, 45));
    const bot = walker(game, from!, to, 1);
    expect(walk(game, bot, to)).toBeLessThan(20);
});

test("a wall that goes up is in the way, one that breaks is not", () => {
    const game = setup();
    const { nav } = game.botBarn;
    const [a, b] = [v2.add(AT, v2.create(-10, 0)), v2.add(AT, v2.create(10, 0))];
    expect(nav.straight(a, b, 0)).toBe(true);
    const wall = game.map.genObstacle("stone_01", AT);
    expect(nav.straight(a, b, 0)).toBe(false);
    const { whole, path } = way(game, a, b);
    expect(whole).toBe(true);
    for (const { pos } of path!) expect(v2.distance(pos, AT)).toBeGreaterThan(2);
    wall.kill({ damageType: GameConfig.DamageType.Player, dir: v2.create(1, 0) });
    expect(nav.straight(a, b, 0)).toBe(true);
});

test("nobody walks through the leaf of an open vault door", () => {
    const game = setup();
    game.map.genBuilding("bank_01", AT, 0, 0);
    const door = game.map.obstacles.find((o) => o.type === "vault_door_main")!;
    const { nav } = game.botBarn;
    door.interact();
    game.step(5);
    expect(door.door!.open).toBe(true);
    const { min, max } = collider.toAabb(door.collider);
    expect(nav.canStand(v2.mul(v2.add(min, max), 0.5), 0)).toBe(false);
});

test("geysers are short cuts, but only the way they point", () => {
    const game = createGame(TeamMode.Solo, "prismfall");
    const { geysers } = game.map;
    expect(geysers.length).toBeGreaterThan(0);
    let used = 0;
    for (const { colliders, dir } of geysers) {
        const { min, max } = collider.toAabb(colliders[0]);
        const at = v2.mul(v2.add(min, max), 0.5);
        const { nav } = game.botBarn;
        // over it the way it points, and back again
        const [before, after] = [v2.sub(at, v2.mul(dir, 12)), v2.add(at, v2.mul(dir, 45))];
        if (!nav.canStand(before, 0) || !nav.canStand(after, 0)) continue;
        const jumps = (path: ReturnType<typeof way>) => path.path!.filter((p) => p.jump).length;
        if (jumps(way(game, before, after))) used++;
        expect(jumps(way(game, after, before))).toBe(0);
    }
    expect(used).toBeGreaterThan(0);
});

test("bots only want what they can use", () => {
    const game = setup();
    const bot = walker(game, AT, AT);
    const { player } = bot;
    const drop = (type: string, count = 1) => {
        game.lootBarn.addLoot(type, v2.add(AT, v2.create(1, 0)), 0, count, { noSideAmmo: true });
        return game.lootBarn.loots[game.lootBarn.loots.length - 1];
    };
    // no gun: any gun, before anything else
    expect(bot.loot.worth(drop("m9"))).toBeGreaterThan(bot.loot.worth(drop("chest01")));

    player.weaponManager.setWeapon(GameConfig.WeaponSlot.Primary, "mp5", 30);
    player.weaponManager.setWeapon(GameConfig.WeaponSlot.Secondary, "m9", 15);
    player.invManager.set("9mm", 60);
    player.chest = "chest02";

    // ammo for the guns in hand, and only as long as it fits
    expect(bot.loot.worth(drop("9mm", 30))).toBeGreaterThan(0);
    expect(bot.loot.worth(drop("556mm", 30))).toBe(0);
    player.invManager.set("9mm", player.invManager.getMaxCapacity("9mm"));
    expect(bot.loot.worth(drop("9mm", 30))).toBe(0);

    // armor when it is better
    expect(bot.loot.worth(drop("chest03"))).toBeGreaterThan(0);
    expect(bot.loot.worth(drop("chest02"))).toBe(0);
    expect(bot.loot.worth(drop("chest01"))).toBe(0);

    // a second one of something there is only one of
    player.invManager.set("2xscope", 1);
    expect(bot.loot.worth(drop("2xscope"))).toBe(0);

    // a better gun for the pistol, and never back again
    player.invManager.set("762mm", 60);
    const ak = drop("ak47");
    const trade = bot.loot.trade(ak);
    expect(trade?.slot).toBe(GameConfig.WeaponSlot.Secondary);
    player.weaponManager.setWeapon(GameConfig.WeaponSlot.Secondary, "ak47", 30);
    expect(bot.loot.trade(drop("m9"))).toBeNull();
    expect(bot.loot.worth(drop("m9"))).toBe(0);
});
