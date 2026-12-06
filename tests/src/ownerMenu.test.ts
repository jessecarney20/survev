import { expect, test } from "vitest";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { createGame } from "./gameTestHelpers.ts";

// shots a pump shotgun fires while the trigger is held for one second
function shotsWhileHolding(rapidFire: boolean) {
    const game = createGame(TeamMode.Solo, "test_normal");
    const player = game.playerBarn.addTestPlayer({});
    player.weaponManager.setWeapon(GameConfig.WeaponSlot.Primary, "m870", 5);
    player.weaponManager.setCurWeapIndex(GameConfig.WeaponSlot.Primary);
    player.debug.autoFire = rapidFire;

    for (let i = 0; i < 100; i++) {
        player.shootHold = true;
        player.update(0.01);
    }
    return 5 - player.weapons[GameConfig.WeaponSlot.Primary].ammo;
}

test("Owner menu OP rapid fire", () => {
    // normally a pump shotgun needs a fresh click for every shot
    expect(shotsWhileHolding(false)).toBe(0);
    // with rapid fire, holding the trigger empties the magazine quickly
    expect(shotsWhileHolding(true)).toBe(5);
});
