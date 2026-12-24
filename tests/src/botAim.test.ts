import { expect, test } from "vitest";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { v2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const AT = v2.create(128, 128);
const GUN = GameConfig.WeaponSlot.Primary;

/** a bot shooting at somebody, with something in that direction: how much it shoots, and hurts itself */
function duel(thing: string, health: number, { thingAt = 9, foeAt = 7, gun = "mp5" } = {}) {
    const FOE = v2.add(AT, v2.create(foeAt, 0));
    const game = createGame(TeamMode.Solo, "test_normal");
    const wall = game.map.genObstacle(thing, v2.add(AT, v2.create(thingAt, 0)));
    game.botBarn.addBot(0);
    const bot = game.botBarn.bots[0];
    const { player } = bot;
    game.step(0.1);
    bot.drop = null;
    player.dropState = 0;
    player.weaponManager.setWeapon(GUN, gun, 30);
    player.weaponManager.setCurWeapIndex(GUN);
    const foe = game.playerBarn.addTestPlayer({ pos: v2.copy(FOE) });
    bot.think = () => {};
    let fired = 0;
    let hurt = 0;
    for (let i = 0; i < 200; i++) {
        // nobody moves, nobody runs out of anything
        player.pos = v2.copy(AT);
        foe.pos = v2.copy(FOE);
        foe.health = 100;
        player.health = health;
        player.weapons[GUN].ammo = 30;
        game.grid.updateObject(player);
        bot.target = foe;
        bot.visible = true;
        bot.reactTicker = 0;
        game.step(0.1);
        fired += 30 - player.weapons[GUN].ammo;
        hurt += health - player.health;
    }
    return { fired, hurt, broken: wall.dead };
}

test("a hurt bot does not shoot where its own bullets come back", () => {
    const wall = "metal_wall_ext_10";
    const healthy = duel(wall, 100);
    const wounded = duel(wall, 40);
    const wood = duel("crate_01", 40, { thingAt: 11 });
    // healthy, it is worth it
    expect(healthy.fired).toBeGreaterThan(50);
    expect(healthy.hurt).toBeGreaterThan(0);
    // now only at angles where they fly past
    expect(wounded.hurt).toBeLessThan(healthy.hurt * 0.15);
    // nothing comes back from wood
    expect(wood.fired).toBeGreaterThan(50);
    expect(wood.hurt).toBe(0);
});

test("nobody shoots the barrel right in front of them", () => {
    for (const gun of ["mp5", "m870"]) {
        const near = duel("barrel_01", 100, { thingAt: 5, foeAt: 14, gun });
        expect(near.broken).toBe(false);
        expect(near.hurt).toBe(0);
    }
    // one that is far enough away is fair game, and so is an enemy in front of one
    const far = duel("barrel_01", 100, { thingAt: 13, foeAt: 18 });
    expect(far.broken).toBe(true);
    expect(duel("barrel_01", 100, { thingAt: 9, foeAt: 5 }).fired).toBeGreaterThan(50);
});
