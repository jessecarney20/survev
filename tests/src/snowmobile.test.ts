import { describe, expect, test } from "vitest";
import type { Game } from "../../server/src/game/game.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { InputMsg } from "../../shared/net/inputMsg.ts";
import { v2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const START = v2.create(90, 128);

/** somebody on a sled going flat out to the right */
function ride(game: Game) {
    const rider = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
    const sled = game.vehicleBarn.addVehicle("snowmobile", v2.copy(START), 0);
    game.step(0.1);
    sled.mount(rider);
    for (let i = 0; i < 20; i++) {
        const msg = new InputMsg();
        msg.moveRight = true;
        rider.handleInput(msg);
        game.step(0.1);
    }
    return { rider, sled };
}

describe("snowmobile", () => {
    test("your own sled does not run you over when you hop off at full speed", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { rider, sled } = ride(game);
        expect(sled.speed).toBeGreaterThan(15);
        const health = rider.health;
        sled.dismount(rider);
        // right in its way
        rider.pos = v2.add(sled.pos, v2.mul(sled.dir, 4));
        rider.launchVel = v2.create(0, 0);
        game.grid.updateObject(rider);
        game.step(1);
        expect(rider.health).toBe(health);
        expect(rider.vehicle).toBeNull();
    });

    test("anybody else in the way is hit, by a riderless one too", () => {
        for (const riderless of [false, true]) {
            const game = createGame(TeamMode.Solo, "test_normal");
            const { rider, sled } = ride(game);
            const other = game.playerBarn.addTestPlayer({ pos: v2.add(sled.pos, v2.mul(sled.dir, 6)) });
            const health = other.health;
            if (riderless) sled.dismount(rider);
            game.step(0.6);
            expect(other.health).toBeLessThan(health);
            expect(rider.health).toBe(100);
        }
    });

    test("a bot swerves round a barrel, even one it finds right in front of it", () => {
        for (const ahead of [8, 16]) {
            for (let off = -1; off <= 1; off += 0.25) {
                const game = createGame(TeamMode.Solo, "test_normal");
                game.botBarn.addBot(0);
                const bot = game.botBarn.bots[0];
                game.step(0.1);
                bot.drop = null;
                bot.player.dropState = 0;
                bot.player.pos = v2.copy(START);
                game.grid.updateObject(bot.player);
                const sled = game.vehicleBarn.addVehicle("snowmobile", v2.copy(START), 0);
                sled.mount(bot.player);
                sled.vel = v2.create(22, 0);
                bot.rider.trip = { pos: v2.add(START, v2.create(120, 0)), why: "roam" };
                const barrel = game.map.genObstacle("barrel_01", v2.add(START, v2.create(ahead, off)));
                game.step(1.3);
                expect(sled.pos.x).toBeGreaterThan(START.x + ahead);
                expect(barrel.dead).toBe(false);
                expect(bot.player.health).toBe(100);
            }
        }
    });
});
