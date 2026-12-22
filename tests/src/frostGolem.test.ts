import { expect, test, vi } from "vitest";
import { DamageType, TeamMode } from "../../shared/gameConfig.ts";
import * as net from "../../shared/net/net.ts";
import { v2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

test("nobody's place or win waits for the Frost Golem", () => {
    const game = createGame(TeamMode.Solo, "test_normal");
    const people = [0, 1, 2].map((i) => game.playerBarn.addTestPlayer({ pos: v2.create(100 + i * 30, 100) }));
    game.step(0.1);
    game.frostGolem.spawn();
    // it only stands there
    game.frostGolem.update = () => {};
    const golem = game.frostGolem.player!;
    game.step(0.1);
    expect(game.playerBarn.livingPlayers).toContain(golem);
    expect(game.aliveCount).toBe(3);

    const sent = vi.spyOn(people[0].client, "sendMsg");
    const kill = (i: number) =>
        people[i].kill({
            damageType: DamageType.Player,
            dir: v2.create(1, 0),
            source: golem,
            amount: 100,
        });
    game.started = true;
    kill(0);
    game.step(0.1);
    expect(game.over).toBe(false);
    const over = sent.mock.calls.find(([type]) => type === net.MsgType.GameOver)?.[1] as net.GameOverMsg;
    expect(over.teamRank).toBe(3);

    kill(1);
    game.step(0.1);
    expect(game.over).toBe(true);
    expect(golem.dead).toBe(false);
    expect(game.winningTeamId).toBe(people[2].teamId);
    expect(game.modeManager.getPlayersSortedByRank().map(({ player }) => player)).toEqual([
        people[2],
        people[1],
        people[0],
    ]);
});
