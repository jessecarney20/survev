import { expect, test } from "vitest";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { InputMsg } from "../../shared/net/inputMsg.ts";
import { iceWallCentre, IceWallConfig, iceWallSpots, iceWallThrow } from "../../shared/utils/iceWall.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const RANGE = GameConfig.player.throwableMaxMouseDist;

function setup(pos = v2.create(120, 120)) {
    const game = createGame(TeamMode.Solo, "test_normal");
    const player = game.playerBarn.addTestPlayer({ pos });
    player.invManager.set("ice_wall", 3);
    player.weaponManager.setWeapon(GameConfig.WeaponSlot.Throwable, "ice_wall", 0);
    player.weaponManager.setCurWeapIndex(GameConfig.WeaponSlot.Throwable);
    game.step(0.5);
    return { game, player };
}

/** presses and lets go, like a click */
function throwWall(game: Game, player: Player, dir: Vec2, len: number) {
    for (const hold of [true, false]) {
        const msg = new InputMsg();
        msg.toMouseDir = v2.copy(dir);
        msg.toMouseLen = len;
        msg.shootStart = msg.shootHold = hold;
        player.handleInput(msg);
        game.step(0.2);
    }
}

function blocks(game: Game) {
    return game.map.obstacles.filter((o) => o.type.startsWith("ice_wall") && !o.dead);
}

/** where the client draws the see-through wall (client/src/iceWallAim.ts) */
function preview(player: Player, dir: Vec2, len: number) {
    const { way, to } = iceWallThrow(player.pos, dir, len, RANGE);
    return iceWallSpots(iceWallCentre(to, way, player.pos), way).map((s) => s.pos);
}

test.each([
    ["far", v2.create(1, 0), RANGE],
    ["half way", v2.normalize(v2.create(1, 1)), RANGE / 2],
    ["at the own feet", v2.normalize(v2.create(-1, 2)), 0.5],
])("Ice Wall thrown %s stands where the preview shows it", (_name, dir, len) => {
    const { game, player } = setup();
    const spots = preview(player, dir, len);
    throwWall(game, player, dir, len);
    game.step(1.2);

    expect(blocks(game)).toHaveLength(IceWallConfig.blocks);
    for (const spot of spots) {
        const off = Math.min(...blocks(game).map((b) => v2.distance(b.pos, spot)));
        expect(off).toBeLessThan(0.5);
    }
    // and nobody is stuck in it
    for (const block of blocks(game)) {
        expect(v2.distance(block.pos, player.pos)).toBeGreaterThan(IceWallConfig.rad + player.rad - 0.05);
    }
    expect(player.invManager.get("ice_wall")).toBe(2);
});

test("Ice Wall leaves out blocks where something solid stands", () => {
    const { game, player } = setup();
    const dir = v2.create(0, 1);
    const spots = preview(player, dir, RANGE);
    game.map.genObstacle("stone_01", v2.copy(spots[3]));
    throwWall(game, player, dir, RANGE);
    game.step(1.2);

    expect(blocks(game).length).toBeGreaterThan(1);
    expect(blocks(game).length).toBeLessThan(IceWallConfig.blocks);
});

test("Ice Wall melts and leaves nothing behind", () => {
    const { game, player } = setup();
    const before = game.map.obstacles.length;
    throwWall(game, player, v2.create(1, 0), RANGE);
    game.step(IceWallConfig.life - IceWallConfig.melt - 1);
    expect(blocks(game).every((b) => b.scale === 1)).toBeTruthy();
    game.step(IceWallConfig.melt - 0.5);
    expect(blocks(game)).toHaveLength(IceWallConfig.blocks);
    expect(blocks(game).every((b) => b.scale < 0.8)).toBeTruthy();
    game.step(3);
    expect(blocks(game)).toHaveLength(0);
    expect(game.map.obstacles).toHaveLength(before);
});
