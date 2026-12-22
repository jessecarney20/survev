import { expect, test } from "vitest";
import { Game } from "../../server/src/game/game.ts";
import { DamageType, TeamMode } from "../../shared/gameConfig.ts";
import { v2 } from "../../shared/utils/v2.ts";
import "./testHelpers.ts";

test("the storm is done with whoever has won", () => {
    // (a watched match goes on for a few seconds after it is won)
    const game = new Game("test", { mapName: "test_normal", teamMode: TeamMode.Solo, watch: true });
    game.director.hasAudience = () => true;
    const [winner, loser] = [0, 1].map((i) => game.playerBarn.addTestPlayer({ pos: v2.create(100 + i * 30, 100) }));
    game.step(0.1);
    game.started = true;
    game.gas.damage = 5;
    const storm = (seconds: number) => {
        const before = winner.health;
        for (let t = 0; t < seconds; t += 0.1) {
            game.gas.currentRad = 0;
            game.step(0.1);
        }
        return before - winner.health;
    };
    expect(storm(4)).toBeGreaterThan(0);
    expect(winner.dead).toBe(false);

    loser.kill({ damageType: DamageType.Player, dir: v2.create(1, 0), source: winner, amount: 100 });
    game.step(0.1);
    expect(game.over).toBe(true);
    expect(storm(6)).toBe(0);
    expect(game.stopped).toBe(false);
});
