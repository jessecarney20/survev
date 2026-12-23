import { describe, expect, test, vi } from "vitest";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { questHelpers } from "../../server/src/utils/questHelpers.ts";
import { QuestDefs } from "../../shared/defs/gameObjects/questDefs.ts";
import type { MapDefKey } from "../../shared/defs/mapDefs.ts";
import { GameObjectDefs, MapObjectDefs } from "../../shared/defs/register.ts";
import { DamageType, GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { InputMsg } from "../../shared/net/inputMsg.ts";
import { AuraEvents } from "../../shared/utils/aura.ts";
import { v2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

//
// The quests that only the winter maps have, each of them done in a match.
//

const START = v2.create(128, 128);

/** somebody with an account who has these quests */
function somebody(game: Game, quests: string[], pos = START) {
    const player = game.playerBarn.addTestPlayer({ pos: v2.copy(pos), userId: "meow" });
    player.questManager.quests = quests.map((id) => ({ id, delta: 0, totalDelta: 0 }));
    return player;
}

const done = (player: Player, id: string) => player.questManager.quests.find((q) => q.id === id)!.totalDelta;

function setup(...quests: string[]) {
    const game = createGame(TeamMode.Solo, "test_normal");
    const player = somebody(game, quests);
    game.step(0.1);
    // (great deeds only count once it has begun)
    game.started = true;
    return { game, player };
}

const hit = (target: Player, source: Player, amount: number) =>
    target.damage({
        amount,
        damageType: GameConfig.DamageType.Player,
        dir: v2.create(1, 0),
        source,
        gameSourceType: "fists",
    });

test("fly with a geyser, on foot and on a sled", () => {
    const { game, player } = setup("quest_geysers");
    game.map.genBuilding("prism_geyser", v2.create(160, 128), 0, 0);
    player.pos = v2.create(160, 128);
    game.grid.updateObject(player);
    game.step(0.3);
    expect(done(player, "quest_geysers")).toBe(1);

    const other = somebody(game, ["quest_geysers"], v2.create(60, 60));
    const sled = game.vehicleBarn.addVehicle("snowmobile", v2.create(60, 60), 0);
    game.step(0.1);
    sled.mount(other);
    game.step(0.1);
    sled.pos = v2.create(160, 128);
    game.step(0.2);
    expect(done(other, "quest_geysers")).toBe(1);
});

test("ride: as far as the sled went, and only while they sit on it", () => {
    const { game, player } = setup("quest_ride");
    const sled = game.vehicleBarn.addVehicle("snowmobile", v2.copy(START), 0);
    game.step(0.1);
    sled.mount(player);
    const from = v2.copy(sled.pos);
    for (let i = 0; i < 20; i++) {
        const msg = new InputMsg();
        msg.moveRight = true;
        player.handleInput(msg);
        game.step(0.1);
    }
    const way = v2.distance(sled.pos, from);
    expect(way).toBeGreaterThan(15);
    expect(done(player, "quest_ride")).toBeGreaterThan(way * 0.9);
    expect(done(player, "quest_ride")).toBeLessThan(way * 1.3);

    sled.dismount(player);
    const before = done(player, "quest_ride");
    game.step(0.5);
    expect(done(player, "quest_ride")).toBe(before);
});

test("befriend a husky", () => {
    const { game, player } = setup("quest_husky");
    const dog = game.huskyBarn.addHusky(v2.add(START, v2.create(-2, 0)), 0);
    game.step(0.1);
    dog.befriend(player);
    expect(done(player, "quest_husky")).toBe(1);
    game.step(1);
    expect(done(player, "quest_husky")).toBe(1);
});

test("throw up an Ice Wall", () => {
    const { game, player } = setup("quest_ice_walls");
    player.invManager.set("ice_wall", 3);
    player.weaponManager.setWeapon(GameConfig.WeaponSlot.Throwable, "ice_wall", 0);
    player.weaponManager.setCurWeapIndex(GameConfig.WeaponSlot.Throwable);
    game.step(0.5);
    for (const hold of [true, false]) {
        const msg = new InputMsg();
        msg.toMouseDir = v2.create(1, 0);
        msg.toMouseLen = 12;
        msg.shootStart = msg.shootHold = hold;
        player.handleInput(msg);
        game.step(0.2);
    }
    game.step(1.5);
    expect(done(player, "quest_ice_walls")).toBe(1);
});

test("freeze somebody with a Cryo Grenade", () => {
    const { game, player } = setup("quest_freeze");
    const victim = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(20, 0)) });
    game.step(0.1);
    const { explosionType } = GameObjectDefs.typeToDef("cryo_grenade", "throwable");
    const blast = (source: Player | undefined) =>
        game.explosionBarn.addExplosion(explosionType, victim.pos, 0, {
            source,
            damageType: DamageType.Player,
            gameSourceType: "cryo_grenade",
            weaponSourceType: "cryo_grenade",
        });
    blast(player);
    game.step(0.1);
    expect(victim.frozen).toBe(true);
    expect(done(player, "quest_freeze")).toBe(1);
    // who is frozen already does not count twice
    blast(player);
    game.step(0.1);
    expect(done(player, "quest_freeze")).toBe(1);
});

describe("bosses", () => {
    test("fight the Frost Golem: by how much of its health they took", () => {
        const { game, player } = setup("quest_golem", "quest_golem_hard");
        game.frostGolem.spawn();
        game.frostGolem.update = () => {};
        const golem = game.frostGolem.player!;
        game.step(0.1);
        const full = golem.health;
        hit(golem, player, 30);
        const took = full - golem.health;
        expect(took).toBeGreaterThan(0);
        expect(done(player, "quest_golem")).toBeCloseTo((took / full) * 100, 4);
        expect(done(player, "quest_golem_hard")).toBe(0);
        // the golem's own blows are nobody's quest
        hit(player, golem, 10);
        expect(done(player, "quest_golem")).toBeCloseTo((took / full) * 100, 4);

        hit(golem, player, 9999);
        game.step(0.1);
        expect(golem.dead).toBe(true);
        expect(done(player, "quest_golem")).toBeCloseTo(100, 4);
        expect(done(player, "quest_golem_hard")).toBe(1);
    });

    test("fight the Ice Dragon: in hundredths of its health", () => {
        const { game, player } = setup("quest_dragon");
        for (let i = 0; i < 4; i++) game.playerBarn.addTestPlayer({ pos: v2.create(60 + i * 10, 60) });
        game.step(0.1);
        const dragon = game.iceDragon;
        dragon.arrive(v2.create(60, 128));
        const max = dragon.maxHealth;
        dragon.hit(max / 10, player);
        expect(done(player, "quest_dragon")).toBeCloseTo(10, 4);
        // no more than it had left
        dragon.hit(max * 5, player);
        expect(done(player, "quest_dragon")).toBeCloseTo(100, 4);
    });
});

test("open a Legendary Drop", () => {
    const { game, player } = setup("quest_legendary");
    const crate = game.map.genObstacle("prism_airdrop_legendary", v2.add(START, v2.create(4, 0)));
    const def = MapObjectDefs.typeToDef("prism_airdrop_legendary", "obstacle");
    crate.interact(player);
    game.step((def.button?.useDelay ?? 0) + 0.2);
    expect(done(player, "quest_legendary")).toBe(1);
});

test("great deeds, and the aura they are worth", () => {
    const { player } = setup("quest_aura", "quest_long_shots", "quest_double_kills", "quest_ram");
    player.aura.add("long_shot");
    player.aura.add("double");
    player.aura.add("ram");
    // (what costs aura takes nothing away again)
    player.aura.add("gas");
    expect(done(player, "quest_long_shots")).toBe(1);
    expect(done(player, "quest_double_kills")).toBe(1);
    expect(done(player, "quest_ram")).toBe(1);
    expect(done(player, "quest_aura")).toBe(AuraEvents.long_shot + AuraEvents.double + AuraEvents.ram);
});

test("nothing counts for somebody who helped themselves with the owner menu", () => {
    for (const cheated of [false, true]) {
        const { game, player } = setup("quest_husky");
        const sent = vi.spyOn(game, "sendQuestProgress");
        player.questManager.deed("husky");
        player.aura.cheated = cheated;
        player.questManager.flushProgress();
        expect(sent).toHaveBeenCalledTimes(cheated ? 0 : 1);
        if (!cheated) expect(sent).toHaveBeenCalledWith("meow", [{ id: "quest_husky", delta: 1 }]);
    }
});

describe("Quests are only given out where they can be done", () => {
    const on = (...modes: Array<[MapDefKey, TeamMode]>) =>
        questHelpers.getAvailableQuestsForModes(
            modes.map(([mapName, teamMode]) => ({ mapName, teamMode, enabled: true })),
            new Set(),
        );
    const winter = [
        "quest_geysers",
        "quest_ride",
        "quest_ram",
        "quest_freeze",
        "quest_ice_walls",
        "quest_golem",
        "quest_dragon",
        "quest_legendary",
    ];

    test("the winter ones on the winter maps", () => {
        const prismfall = on(["prismfall", TeamMode.Solo]);
        const main = on(["main", TeamMode.Solo]);
        for (const quest of winter) {
            expect(prismfall).toContain(quest);
            expect(main).not.toContain(quest);
        }
        expect(prismfall).toContain("quest_husky");
        expect(on(["northpole", TeamMode.Solo])).toContain("quest_husky");
        expect(on(["northpole", TeamMode.Solo])).not.toContain("quest_geysers");
    });

    test("no docks and no club where there are none", () => {
        const prismfall = on(["prismfall", TeamMode.Solo]);
        for (const quest of ["quest_docks_kills", "quest_club_kills"]) {
            expect(prismfall).not.toContain(quest);
            expect(on(["main", TeamMode.Solo])).toContain(quest);
        }
    });

    test("a place among the duos only when somebody can play a duo", () => {
        const team = Object.keys(QuestDefs).filter((id) => QuestDefs[id].filters?.some((f) => f.type === "team_mode"));
        expect(team.length).toBeGreaterThan(2);
        const modeOf = (id: string) => {
            const filter = QuestDefs[id].filters!.find((f) => f.type === "team_mode")!;
            return (filter as { mode: TeamMode }).mode;
        };
        for (const mode of [TeamMode.Solo, TeamMode.Duo, TeamMode.Squad]) {
            const given = on(["prismfall", mode]).filter((id) => team.includes(id));
            for (const id of given) expect(modeOf(id)).toBe(mode);
        }
    });
});
