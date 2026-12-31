import { beforeEach, describe, expect, test } from "vitest";
import type { AiBot } from "../../server/src/game/botBarn.ts";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { EmoteMsg } from "../../shared/net/emoteMsg.ts";
import { InputMsg } from "../../shared/net/inputMsg.ts";
import { DropState } from "../../shared/utils/sleighDrop.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const HOME = v2.create(128, 128);
const GUN = GameConfig.WeaponSlot.Primary;

let game: Game;
beforeEach(() => {
    game = createGame(TeamMode.Squad, "test_normal");
});

/** a real player, with company or without */
function join(fill = true, pos = HOME) {
    const group = game.playerBarn.addGroup(fill);
    return game.playerBarn.addTestPlayer({ group, pos: v2.copy(pos), name: "Me" });
}

function addBots(count: number) {
    const from = game.botBarn.bots.length;
    for (let i = 0; i < count; i++) game.botBarn.addBot(from + i);
    return game.botBarn.bots.slice(from);
}

function put(player: Player, pos: Vec2) {
    v2.set(player.pos, pos);
    game.grid.updateObject(player);
}

/** the real player and three bots standing around them, all of them landed */
function squad(gun = "") {
    const me = join();
    const bots = addBots(3);
    game.step(0.1);
    bots.forEach((bot, i) => {
        bot.drop = null;
        bot.player.dropState = 0;
        put(bot.player, v2.add(me.pos, v2.create(6 + i * 3, 4)));
        if (gun) arm(bot.player, gun);
    });
    game.step(0.1);
    return { me, bots };
}

function arm(player: Player, gun = "mp5") {
    player.weaponManager.setWeapon(GUN, gun, 30);
    player.invManager.set("9mm", 90);
}

function signal(player: Player, type: string, pos = player.pos) {
    const msg = new EmoteMsg();
    msg.type = type;
    msg.isPing = type.startsWith("ping");
    msg.pos = v2.copy(pos);
    player.emoteFromMsg(msg);
}

const down = (player: Player) =>
    player.damage({ amount: 999, damageType: GameConfig.DamageType.Airdrop, dir: v2.create(1, 0) });
const apart = (a: { pos: Vec2 }, b: { pos: Vec2 }) => v2.distance(a.pos, b.pos);
const farthest = (me: Player, bots: AiBot[]) => Math.max(...bots.map((b) => apart(b.player, me)));

/** let the match run until something has happened: how long that took */
function until(done: () => boolean, most: number) {
    for (let t = 0; t < most; t += 0.1) {
        if (done()) return t;
        game.step(0.1);
    }
    return done() ? most : Infinity;
}

describe("who plays with whom", () => {
    test("a real player who wants company gets three bots", () => {
        const me = join();
        addBots(12);
        expect(me.group!.players).toHaveLength(4);
        for (const group of game.playerBarn.groups) expect(group.players.length).toBeLessThanOrEqual(4);
        const { players } = me.group!;
        expect(new Set(players.map((p) => p.teamId)).size).toBe(1);
        expect(game.botBarn.bots.filter((b) => b.squad.human === me)).toHaveLength(3);
    });

    test("and nobody turns up at somebody who plays alone", () => {
        const me = join(false);
        addBots(12);
        expect(me.group!.players).toEqual([me]);
    });

    test("the client gets the squad in the order it sorts it itself", () => {
        const me = join();
        addBots(3);
        const ids = me.group!.players.map((p) => p.__id);
        expect(ids).toEqual([...ids].sort((a, b) => a - b));
    });

    test("friends who are still on their way find their place free", () => {
        const me = join();
        me.group!.reservedSlots = 2;
        addBots(9);
        expect(me.group!.players).toHaveLength(3);
    });

    test("a friend nobody expected gets the place of a bot", () => {
        const me = join();
        const bots = addBots(3);
        game.botBarn.teams.makeRoom(me.group!);
        const friend = game.playerBarn.addTestPlayer({ group: me.group!, pos: v2.copy(HOME) });
        expect(me.group!.players).toHaveLength(4);
        expect(me.group!.players).toContain(friend);
        // whoever left has a squad of their own now
        const [gone] = bots.filter((b) => b.player.group !== me.group);
        expect(gone.player.group!.players).toEqual([gone.player]);
        expect(gone.player.teamId).not.toBe(me.teamId);
        expect(gone.squad.mates).toEqual([]);
    });

    test("somebody who comes late gets company from close by, and leaves nobody a group of none", () => {
        join(false, v2.create(20, 20));
        const bots = addBots(8);
        for (const bot of bots) {
            bot.drop = null;
            bot.player.dropState = 0;
            put(bot.player, v2.add(HOME, v2.create(10, 0)));
        }
        game.botBarn.filled = true;
        const me = join();
        game.botBarn.joined(me);
        expect(me.group!.players.length).toBeGreaterThan(1);
        expect(me.group!.players.length).toBeLessThanOrEqual(4);
        for (const bot of bots) expect(bot.player.group!.players).toContain(bot.player);
    });

    test("a real player's bots are not the worst of shots, whatever the owner menu says", () => {
        const { bots } = squad();
        game.botBarn.setDifficulty("easy");
        for (const bot of bots) expect(bot.skill).toBeGreaterThanOrEqual(0.5);
    });
});

describe("staying together", () => {
    test("they go where the real player goes", () => {
        const { me, bots } = squad();
        // a walk across the map
        for (let i = 0; i < 100; i++) {
            put(me, v2.add(me.pos, v2.create(1, 0.3)));
            v2.set(me.moveVel, v2.create(10, 3));
            game.step(0.1);
        }
        expect(me.pos.x).toBeGreaterThan(220);
        expect(farthest(me, bots)).toBeLessThan(25);
    });

    test("whoever is left far behind catches up", () => {
        const { me, bots } = squad();
        put(bots[0].player, v2.add(HOME, v2.create(-75, 0)));
        expect(until(() => apart(bots[0].player, me) < 16, 9)).toBeLessThan(9);
    });

    test("they come when they are called", () => {
        const { me, bots } = squad();
        const there = v2.add(HOME, v2.create(0, 30));
        signal(me, "ping_coming", there);
        const close = () => bots.every((b) => v2.distance(b.player.pos, there) < 8);
        expect(until(close, 8)).toBeLessThan(8);
    });

    test("what lies at the player's feet is theirs", () => {
        const { me, bots } = squad();
        game.lootBarn.addLoot("ak47", v2.add(me.pos, v2.create(-2, 0)), 0, 1, {});
        game.step(6);
        expect(bots.map((b) => b.player.weapons[GUN].type)).toEqual(["", "", ""]);
        // (they don't seem to want it)
        const got = () => bots.some((b) => b.player.weapons.some((w) => w.type === "ak47"));
        expect(until(got, 12)).toBeLessThan(12);
    });

    test("nobody takes it by accident either", () => {
        const { me, bots: [bot, second] } = squad();
        for (const type of ["ak47", "helmet02"]) {
            game.lootBarn.addLoot(type, v2.add(me.pos, v2.create(-2, 0)), 0, 1, {});
        }
        const [loot, helmet] = ["ak47", "helmet02"].map((type) => game.lootBarn.loots.find((l) => l.type === type)!);
        second.player.helmet = "";
        // (they stand on it, and look for a door there: the same key)
        const keys: number[] = [];
        until(() => {
            put(bot.player, loot.pos);
            put(second.player, helmet.pos);
            const msg = new InputMsg();
            bot["openDoor"](msg);
            keys.push(...msg.inputs);
            return false;
        }, 5);
        expect(keys).toEqual([]);
        expect([loot.destroyed, helmet.destroyed]).toEqual([false, false]);
        // (nobody minds later on)
        const got = until(() => {
            put(bot.player, loot.pos);
            put(second.player, helmet.pos);
            return loot.destroyed && helmet.destroyed;
        }, 8);
        expect(got).toBeLessThan(8);
    });

    test("further away it is anybody's", () => {
        const { me, bots } = squad();
        game.lootBarn.addLoot("ak47", v2.add(me.pos, v2.create(14, 0)), 0, 1, {});
        const got = () => bots.some((b) => b.player.weapons.some((w) => w.type === "ak47"));
        expect(until(got, 5)).toBeLessThan(5);
    });
});

describe("helping", () => {
    test("somebody gets the player back on their feet", () => {
        const { me } = squad();
        down(me);
        expect(me.downed).toBe(true);
        expect(until(() => !me.downed, 14)).toBeLessThan(14);
        expect(me.dead).toBe(false);
    });

    test("only one of them does that", () => {
        const { me, bots } = squad();
        down(me);
        let most = 0;
        until(() => {
            most = Math.max(most, bots.filter((b) => b.squad.patient === me).length);
            return !me.downed;
        }, 14);
        expect(most).toBe(1);
    });

    test("they bring bandages when asked, and leave them with whoever asked", () => {
        const { me, bots } = squad();
        for (const bot of bots) bot.player.invManager.set("bandage", 10);
        me.health = 100;
        signal(me, "emote_medical");
        const lying = () => game.lootBarn.loots.filter((l) => l.type === "bandage");
        expect(until(() => lying().length > 0, 8)).toBeLessThan(8);
        game.step(3);
        const [bandage] = lying();
        expect(bandage).toBeDefined();
        expect(apart(bandage, me)).toBeLessThan(9);
    });

    test("nobody gives away what they do not have", () => {
        const { me, bots } = squad();
        signal(me, "emote_medical");
        game.step(3);
        expect(game.lootBarn.loots).toHaveLength(0);
        for (const bot of bots) expect(bot.squad.asked(me, "emote_medical")).toBeNull();
    });

    test("whoever attacks the player has all of them to deal with", () => {
        const { me, bots } = squad("mp5");
        game.step(0.5);
        const foe = game.playerBarn.addTestPlayer({ pos: v2.add(HOME, v2.create(24, 0)) });
        arm(foe);
        foe.weaponManager.setCurWeapIndex(GUN);
        me.damage({ amount: 20, damageType: GameConfig.DamageType.Player, dir: v2.create(-1, 0), source: foe });
        const all = () => bots.filter((b) => b.target === foe).length >= 2;
        expect(until(all, 4)).toBeLessThan(4);
        expect(until(() => foe.downed || foe.dead, 15)).toBeLessThan(15);
    });

    test("whoever is up comes before whoever is down", () => {
        const { bots: [bot] } = squad("mp5");
        const p = bot.player;
        const group = game.playerBarn.addGroup(false);
        const foe = (x: number, y: number) =>
            game.playerBarn.addTestPlayer({ group, pos: v2.add(p.pos, v2.create(x, y)) });
        const [lying, standing] = [foe(5, 0), foe(9, 6)];
        arm(standing);
        standing.weaponManager.setCurWeapIndex(GUN);
        standing.health = 100;
        down(lying);
        expect(lying.downed).toBe(true);
        expect(until(() => bot.target === standing, 3)).toBeLessThan(3);
    });
});

describe("down", () => {
    test("they crawl to the others and get up again", () => {
        const { me, bots: [bot] } = squad();
        put(bot.player, v2.add(HOME, v2.create(24, 0)));
        down(bot.player);
        const from = apart(bot.player, me);
        game.step(1);
        expect(bot.doing).toBe("down");
        expect(until(() => !bot.player.downed, 20)).toBeLessThan(20);
        expect(apart(bot.player, me)).toBeLessThan(from);
    });

    test("and say so", () => {
        const { me, bots: [bot] } = squad();
        const pings: string[] = [];
        const { playerBarn } = game;
        const addMapPing = playerBarn.addMapPing.bind(playerBarn);
        playerBarn.addMapPing = (type, pos, id) => {
            pings.push(type);
            addMapPing(type, pos, id);
        };
        down(bot.player);
        game.step(0.5);
        expect(pings).toContain("ping_help");
        // (without a real player there is nobody to tell)
        pings.length = 0;
        me.kill({ damageType: GameConfig.DamageType.Gas, dir: v2.create(1, 0) });
        game.step(10);
        expect(pings).toEqual([]);
    });
});

test("they jump when the real player jumps, and come down next to them", () => {
    game = createGame(TeamMode.Squad, "prismfall");
    game.started = true;
    game.sleigh.enabled = true;
    const me = join();
    game.sleigh.welcome(me);
    const bots = addBots(3);
    until(() => game.sleigh.along > game.sleigh.jumpFrom + 90, 40);
    expect(me.aloft).toBe(true);
    // nobody has gone without them
    for (const bot of bots) expect(bot.player.dropState).toBe(me.dropState);
    game.sleigh.jump(me);
    expect(me.dropState).toBe(DropState.Falling);
    expect(until(() => [me, ...bots.map((b) => b.player)].every((p) => !p.aloft), 25)).toBeLessThan(25);
    expect(farthest(me, bots)).toBeLessThan(35);
});
