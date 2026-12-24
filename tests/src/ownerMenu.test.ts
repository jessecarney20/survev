import { expect, test, vi } from "vitest";
import type { BotSettings } from "../../server/src/game/botSettings.ts";
import { PrismfallGunDefs } from "../../shared/defs/gameObjects/prismfallGunDefs.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { BOT_DIFFICULTIES } from "../../shared/net/editMsg.ts";
import * as net from "../../shared/net/net.ts";
import { createGame } from "./gameTestHelpers.ts";

/** (what the owner has set, without their file) */
const saved = vi.hoisted(() => ({ enabled: true, botCount: 50, difficulty: "normal" }) as BotSettings);
vi.mock("../../server/src/game/botSettings.ts", () => ({
    readBotSettings: () => ({ ...saved }),
    saveBotCount: () => {},
    saveBotDifficulty: () => {},
}));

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

test("Owner menu messages keep the bot and new gun settings", () => {
    const stream = new net.MsgStream(new ArrayBuffer(1 << 12));
    const inMsg = new net.EditMsg();
    inMsg.ownerKey = "key";
    inMsg.botCount = 30;
    inMsg.botDifficulty = BOT_DIFFICULTIES.indexOf("pro");
    inMsg.maxGearNew = true;
    inMsg.giveGun = "prism_blaster";
    stream.serializeMsg(net.MsgType.Edit, inMsg);
    stream.stream.index = 0;
    expect(stream.deserializeMsgType()).toBe(net.MsgType.Edit);
    const outMsg = new net.EditMsg();
    outMsg.deserialize(stream.getStream());
    expect(outMsg.botCount).toBe(30);
    expect(BOT_DIFFICULTIES[outMsg.botDifficulty]).toBe("pro");
    expect(outMsg.maxGearNew).toBe(true);
    expect(outMsg.giveGun).toBe("prism_blaster");
});

test("Owner menu New max gives only the new guns", () => {
    const game = createGame(TeamMode.Solo, "test_normal");
    const player = game.playerBarn.addTestPlayer({});
    player.giveMaxGear(true);
    for (const slot of [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary]) {
        expect(Object.keys(PrismfallGunDefs)).toContain(player.weapons[slot].type);
    }
    expect(player.helmet).toBe("helmet03");
    expect(player.chest).toBe("chest03");
    expect(player.backpack).toBe("backpack03");
});

test("Owner menu new gun buttons put the gun in your hands with ammo", () => {
    const game = createGame(TeamMode.Solo, "test_normal");
    const player = game.playerBarn.addTestPlayer({});
    for (const type of Object.keys(PrismfallGunDefs)) {
        player.giveGun(type);
        const weap = player.weapons[player.curWeapIdx];
        expect(weap.type).toBe(type);
        expect(weap.ammo).toBe(PrismfallGunDefs[type].maxClip);
        // (the Frostmaw never runs out: it only has to breathe in again)
        if (PrismfallGunDefs[type].ammoInfinite) continue;
        const ammo = PrismfallGunDefs[type].ammo as keyof typeof player.inventory;
        expect(player.inventory[ammo]).toBeGreaterThan(0);
    }
});

test("a match that was made before the owner changed the bots takes the new ones", () => {
    Object.assign(saved, { botCount: 50, difficulty: "easy" });
    const game = createGame(TeamMode.Solo, "test_normal");
    game.step(0.1);
    Object.assign(saved, { botCount: 20, difficulty: "real" });
    game.step(0.1);
    // (nobody is there yet)
    expect(game.botBarn.settings.difficulty).toBe("easy");
    game.playerBarn.addTestPlayer({});
    game.step(0.1);
    expect(game.botBarn.settings).toMatchObject({ botCount: 20, difficulty: "real" });
    // from then on only the menu in the match counts
    Object.assign(saved, { botCount: 10, difficulty: "pro" });
    game.step(0.5);
    expect(game.botBarn.settings).toMatchObject({ botCount: 20, difficulty: "real" });
});
