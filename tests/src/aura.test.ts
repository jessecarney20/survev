import { describe, expect, test } from "vitest";
import { AuraTracker, type MatchReward } from "../../server/src/game/auraTracker.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { AuraDefs } from "../../shared/defs/gameObjects/auraDefs.ts";
import { UnlockDefs } from "../../shared/defs/gameObjects/unlockDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { DamageType, Rarity, TeamMode } from "../../shared/gameConfig.ts";
import { helpsYourself } from "../../shared/net/editMsg.ts";
import * as net from "../../shared/net/net.ts";
import {
    type AuraEvent,
    AuraEventList,
    AuraEvents,
    auraLevel,
    auraRank,
    AuraRanks,
    AuraRules,
    dailyPay,
    type MatchDeeds,
    matchPay,
    matchXp,
    MAX_AURA_LEVEL,
    PayKinds,
    PayRules,
    totalPay,
} from "../../shared/utils/aura.ts";
import { v2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

/** a match with so many people in it, some way apart, that has begun */
function match(count = 6, mode = TeamMode.Solo, userIds = true) {
    const game = createGame(mode, "test_normal");
    const rewards: MatchReward[] = [];
    game.paysRewards = true;
    game.sendReward = (reward) => {
        rewards.push(reward);
    };
    const sent = new Map<Player, Array<net.AuraMsg | net.RewardsMsg>>();
    const people = Array.from({ length: count }, (_, i) => {
        const group = mode === TeamMode.Solo
            ? undefined
            : i % 2
            ? game.playerBarn.groups.at(-1)
            : game.playerBarn.addGroup(false);
        const player = game.playerBarn.addTestPlayer({
            group,
            pos: v2.create(60 + (i % 8) * 5, 60 + Math.floor(i / 8) * 5),
            userId: userIds ? `user${i}` : undefined,
        });
        const all: Array<net.AuraMsg | net.RewardsMsg> = [];
        sent.set(player, all);
        const { client } = player;
        const send = client.sendMsg.bind(client);
        client.sendMsg = (type, msg) => {
            if (type === net.MsgType.Aura || type === net.MsgType.Rewards) all.push(msg as net.AuraMsg);
            send(type, msg);
        };
        return player;
    });
    game.step(0.1);
    game.started = true;
    const rewardOf = (p: Player) => sent.get(p)!.find((m) => m instanceof net.RewardsMsg);
    return { game, people, rewards, rewardOf, heard: (p: Player) => sent.get(p)! };
}

function kill(victim: Player, by?: Player, more: object = {}) {
    victim.kill({
        damageType: DamageType.Player,
        dir: v2.create(1, 0),
        source: by,
        amount: 100,
        gameSourceType: "ak47",
        weaponSourceType: "ak47",
        ...more,
    });
}

const deeds = (more: Partial<MatchDeeds> = {}): MatchDeeds => ({
    time: 300,
    kills: 0,
    place: 40,
    of: 50,
    golems: 0,
    dragons: 0,
    legendary: 0,
    ...more,
});

describe("the rules", () => {
    test("ranks go up, and each gives an aura that exists", () => {
        for (const [i, { from, item }] of AuraRanks.entries()) {
            expect(AuraDefs[item], item).toBeDefined();
            if (i > 0) expect(from).toBeGreaterThan(AuraRanks[i - 1].from);
        }
        expect(AuraRanks[0].from).toBe(0);
        // everybody has the first one from the start
        expect(UnlockDefs.unlock_default.unlocks).toContain(AuraRanks[0].item);
        expect(auraRank(0)).toMatchObject({ rank: 0, progress: 0, next: AuraRanks[1] });
        expect(auraRank(AuraRanks[1].from - 1).rank).toBe(0);
        expect(auraRank(AuraRanks[1].from)).toMatchObject({ rank: 1, progress: 0 });
        const between = (AuraRanks[2].from + AuraRanks[3].from) / 2;
        expect(auraRank(between)).toMatchObject({ rank: 2, progress: 0.5 });
        expect(auraRank(1e9)).toMatchObject({ rank: AuraRanks.length - 1, progress: 1, next: undefined });
    });

    test("every aura can be drawn", () => {
        for (const [type, def] of Object.entries(AuraDefs)) {
            expect(GameObjectDefs.typeToDef(type)).toBe(def);
            for (const color of def.look.colors) expect(color, type).toMatch(/^#[0-9a-f]{6}$/);
            expect(def.rarity, type).toBeGreaterThanOrEqual(Rarity.Stock);
        }
    });

    test("it grows in steps", () => {
        expect(auraLevel(-100)).toBe(0);
        expect(auraLevel(29)).toBe(0);
        expect(auraLevel(30)).toBe(1);
        expect(auraLevel(1e6)).toBe(MAX_AURA_LEVEL);
        // it has to fit in two bits
        expect(MAX_AURA_LEVEL).toBeLessThan(4);
    });

    test("a match pays for time, kills, the place and bosses", () => {
        expect(matchPay(deeds())).toEqual({ time: 10, kills: 0, place: 0, bosses: 0 });
        expect(matchPay(deeds({ kills: 3 })).kills).toBe(3 * PayRules.kill);
        expect(matchPay(deeds({ place: 1 })).place).toBe(60);
        expect(matchPay(deeds({ place: 2 })).place).toBe(35);
        expect(matchPay(deeds({ place: 10 })).place).toBe(12);
        expect(matchPay(deeds({ place: 11 })).place).toBe(0);
        expect(matchPay(deeds({ golems: 1, dragons: 1, legendary: 2 })).bosses).toBe(25 + 50 + 20);
        // it does not go up for ever
        expect(matchPay(deeds({ time: 1e6 })).time).toBe(PayRules.longest * PayRules.minute);
        expect(matchXp(deeds({ place: 1, kills: 5 }))).toBeGreaterThan(matchXp(deeds({ place: 1 })));
    });

    test("no pay for jumping in and out, or for beating nobody", () => {
        const { leastTime } = PayRules;
        expect(totalPay(matchPay(deeds({ time: leastTime - 1, place: 1 })))).toBe(0);
        expect(matchXp(deeds({ time: leastTime - 1, place: 1 }))).toBe(0);
        expect(totalPay(matchPay(deeds({ time: leastTime - 1, kills: 1 })))).toBeGreaterThan(0);
        // alone, or with one friend who let them win
        expect(matchPay(deeds({ place: 1, of: 1 })).place).toBe(0);
        expect(matchPay(deeds({ place: 2, of: 3 })).place).toBe(0);
        expect(matchPay(deeds({ place: 1, of: 2 })).place).toBe(60);
    });

    test("after a good day's worth coins come more slowly", () => {
        const { daily, after } = PayRules;
        expect(dailyPay(100, 0)).toBe(100);
        expect(dailyPay(100, daily - 40)).toBe(40 + Math.ceil(60 * after));
        expect(dailyPay(100, daily * 3)).toBe(Math.ceil(100 * after));
        expect(dailyPay(0, daily)).toBe(0);
    });
});

describe("in a match", () => {
    test("a kill gives aura, tells them, and what one sees grows", () => {
        const { people: [a, ...others], heard } = match();
        kill(others[0], a);
        expect(a.aura.counts).toEqual({ kill: 1 });
        expect(heard(a)).toMatchObject([{ event: "kill", total: 10 }]);
        expect(a.aura.level).toBe(0);
        kill(others[1], a);
        kill(others[2], a);
        // the second and third come quickly after the first, and there are only three left
        expect(a.aura.counts).toEqual({ kill: 3, double: 1, spree: 1, leader: 1, top_3: 1 });
        expect(a.aura.points).toBe(3 * 10 + 10 + 20 + 15 + 30);
        expect(a.auraLevel).toBe(2);
    });

    test("not for friends, not for oneself, and not before it starts", () => {
        const { game, people: [a, friend, enemy] } = match(4, TeamMode.Duo);
        kill(friend, a);
        expect(a.aura.points).toBe(0);
        game.started = false;
        kill(enemy, a);
        expect(a.aura.points).toBe(0);
        expect(enemy.aura.points).toBe(0);
    });

    test("a spree ends when they take their time", () => {
        const { game, people: [a, b, c] } = match();
        kill(b, a);
        game.startedTime += AuraRules.spree + 1;
        kill(c, a);
        expect(a.aura.counts).toEqual({ kill: 2 });
    });

    test.each<[AuraEvent, object, (a: Player, b: Player) => void]>([
        ["long_shot", { gameSourceType: "mosin", weaponSourceType: "mosin" }, (a, b) => {
            b.pos = v2.add(a.pos, v2.create(AuraRules.longShot + 1, 0));
        }],
        ["fists", { gameSourceType: "fists", weaponSourceType: "fists" }, () => {}],
        ["melee", { gameSourceType: "katana", weaponSourceType: "katana" }, () => {}],
        ["ram", { gameSourceType: "snowmobile", weaponSourceType: "snowmobile" }, () => {}],
        ["clutch", {}, (a) => {
            a.health = AuraRules.clutchHealth - 1;
        }],
        ["shatter", {}, (_, b) => {
            Object.defineProperty(b.cold, "frozen", { get: () => true });
        }],
        ["leader_down", {}, (_, b) => {
            b.isKillLeader = true;
        }],
    ])("%s", (event, params, set) => {
        const { people: [a, b] } = match();
        set(a, b);
        kill(b, a, params);
        expect(a.aura.counts).toEqual({ kill: 1, [event]: 1 });
        expect(a.aura.points).toBe(AuraEvents.kill + AuraEvents[event]);
    });

    test("a long way off with a grenade is no long shot", () => {
        const { people: [a, b] } = match();
        b.pos = v2.add(a.pos, v2.create(100, 0));
        kill(b, a, { gameSourceType: "frag", weaponSourceType: "frag", isExplosion: true });
        kill(b, a, { gameSourceType: "mosin", isExplosion: true });
        expect(a.aura.counts).toEqual({ kill: 1 });
    });

    test.each<[AuraEvent, object]>([
        ["gas", { damageType: DamageType.Gas, source: undefined }],
        ["meteor", { damageType: DamageType.Airstrike, source: undefined }],
        ["punched", { gameSourceType: "fists", weaponSourceType: "fists" }],
    ])("dying is embarrassing: %s", (event, params) => {
        const { people: [a, b] } = match();
        kill(a, b, params);
        expect(a.aura.counts).toEqual({ [event]: 1 });
        expect(a.aura.points).toBe(AuraEvents[event]);
    });

    test("blowing oneself up costs the most, but nobody goes lower than the bottom", () => {
        const { people: [a] } = match();
        a.aura.points = -70;
        kill(a, a, { gameSourceType: "frag", isExplosion: true });
        expect(a.aura.counts).toEqual({ own_blast: 1 });
        expect(a.aura.points).toBe(AuraRules.lowest);
    });

    test("an ordinary death costs nothing, and what one sees never shrinks", () => {
        const { people: [a, b, c] } = match();
        for (let i = 0; i < 3; i++) a.aura.add("golem");
        expect(a.auraLevel).toBe(2);
        kill(a, b);
        expect(a.aura.points).toBe(180);
        for (let i = 0; i < 2; i++) c.aura.add("kill");
        c.aura.add("leader");
        expect(c.auraLevel).toBe(1);
        c.aura.add("meteor");
        expect(c.auraLevel).toBe(1);
    });

    test("the first one out of a big match", () => {
        const { people } = match(12);
        kill(people[3], people[0]);
        kill(people[4], people[0]);
        expect(people[3].aura.counts).toEqual({ first_out: 1 });
        expect(people[4].aura.counts).toEqual({});
    });

    test("the last ten, five and three, when there were enough", () => {
        const { people } = match(12);
        const last = people.at(-1)!;
        for (let i = 0; i < 9; i++) kill(people[i], undefined, { gameSourceType: "" });
        // twelve are too few for a top 10
        expect(last.aura.counts).toEqual({ top_5: 1, top_3: 1 });
    });

    test("the winner", () => {
        const { game, people: [a, b], rewards, rewardOf } = match(2);
        a.timeAlive = b.timeAlive = 120;
        kill(b, a);
        game.step(0.1);
        expect(game.over).toBe(true);
        expect(a.aura.counts).toMatchObject({ kill: 1, win: 1 });
        expect(rewards.map((r) => r.userId).sort()).toEqual(["user0", "user1"]);
        const mine = rewards.find((r) => r.userId === "user0")!;
        expect(mine.aura).toBe(a.aura.points);
        expect(mine.coins).toBe(4 + PayRules.kill + 60);
        expect(rewardOf(a)).toMatchObject({ state: net.RewardState.Saved, aura: a.aura.points, code: mine.code });
    });

    test("friends are paid when the last of them is out, all with the same place", () => {
        const { game, people, rewards } = match(8, TeamMode.Duo);
        for (const p of people) p.timeAlive = 60;
        const [a, b] = people;
        kill(a, people[2]);
        game.step(0.1);
        expect(rewards).toEqual([]);
        // whatever they do meanwhile still counts for them
        kill(people[2], b);
        kill(people[3], b);
        kill(b, people[4]);
        game.step(0.1);
        const paid = (id: string) => rewards.find((r) => r.userId === id)!;
        expect(rewards.map((r) => r.userId).sort()).toEqual(["user0", "user1", "user2", "user3"]);
        expect(paid("user1").coins - paid("user0").coins).toBe(2 * PayRules.kill);
        kill(people[4], people[6]);
        kill(people[5], people[6]);
        game.step(0.1);
        expect(game.over).toBe(true);
        expect(rewards).toHaveLength(8);
        // the friend who only watched has won too
        expect(people[7].aura.counts.win).toBe(1);
        expect(paid("user7").coins).toBe(2 + 60);
    });

    test("bosses and the golden crate", () => {
        const { people: [a], rewards } = match();
        a.aura.openedCrate("crate_01");
        expect(a.aura.points).toBe(0);
        a.aura.openedCrate("prism_airdrop_legendary");
        a.aura.shotDragon();
        expect(a.aura.points).toBe(AuraEvents.legendary + AuraEvents.dragon);
        a.timeAlive = 60;
        kill(a);
        expect(rewards[0].coins).toBe(2 + PayRules.dragon + PayRules.legendary);
    });

    test("helping a friend up counts, but not for ever", () => {
        const { people: [a] } = match();
        for (let i = 0; i < 9; i++) a.aura.add("revive");
        expect(a.aura.counts.revive).toBe(5);
        a.aura.add("leader");
        a.aura.add("leader");
        expect(a.aura.counts.leader).toBe(1);
    });
});

describe("what they are paid", () => {
    test("once, whatever happens afterwards", () => {
        const { game, people: [a, b, c], rewards, heard } = match(4);
        a.timeAlive = 100;
        kill(a, b);
        a.aura.settle();
        a.aura.add("kill");
        game.playerBarn.removePlayer(a);
        kill(b, c);
        game.step(0.1);
        expect(rewards.filter((r) => r.userId === "user0")).toHaveLength(1);
        expect(heard(a).filter((m) => m instanceof net.RewardsMsg)).toHaveLength(1);
    });

    test("guests get a code to bring along, and nothing if they leave", () => {
        const { people: [a, b], rewards, rewardOf } = match(4, TeamMode.Solo, false);
        a.timeAlive = 100;
        kill(a);
        expect(rewards).toHaveLength(1);
        expect(rewards[0]).toMatchObject({ userId: null, code: rewardOf(a)!.code });
        expect(rewardOf(a)).toMatchObject({ state: net.RewardState.Guest });
        b.timeAlive = 100;
        b.client.disconnected = true;
        b.aura.settle();
        expect(rewards).toHaveLength(1);
    });

    test("whoever leaves alive gets no place", () => {
        const { people: [a, b, c, d], rewards } = match(4);
        d.timeAlive = 60;
        kill(b, d);
        kill(c, d);
        d.client.disconnected = true;
        d.aura.settle();
        expect(rewards.find((r) => r.userId === "user3")!.coins).toBe(2 + 2 * PayRules.kill);
        expect(a.aura.settled).toBe(false);
    });

    test("not with the owner menu's help", () => {
        const { people: [a], rewards, rewardOf } = match();
        a.timeAlive = 100;
        a.aura.cheated = true;
        kill(a);
        expect(rewards).toEqual([]);
        expect(rewardOf(a)).toMatchObject({ state: net.RewardState.Owner });
    });

    test("where there are no accounts they still see what it would have been", () => {
        const { game, people: [a], rewards, rewardOf } = match();
        game.paysRewards = false;
        a.timeAlive = 60;
        kill(a);
        expect(rewards).toEqual([]);
        expect(rewardOf(a)).toMatchObject({ state: net.RewardState.None, pay: { time: 2 } });
    });

    test("bots gain aura for everybody to see, but nobody pays them", () => {
        const { game, people, rewards } = match(4);
        game.botBarn.addBot(0);
        const bot = game.playerBarn.players.at(-1)!;
        expect(bot.client.isAiBot).toBe(true);
        bot.timeAlive = 100;
        for (const p of people.slice(0, 3)) kill(p, bot);
        expect(bot.aura.points).toBeGreaterThan(60);
        expect(bot.auraLevel).toBeGreaterThan(0);
        kill(bot);
        expect(rewards.every((r) => r.userId)).toBe(true);
        expect(bot.aura.settled).toBe(true);
    });
});

test("which of the owner menu's buttons are help", () => {
    const msg = new net.EditMsg();
    expect(helpsYourself(msg)).toBe(false);
    msg.godMode = true;
    expect(helpsYourself(msg)).toBe(true);
});

test("messages arrive as they were sent", () => {
    const carry = <T extends net.AuraMsg | net.RewardsMsg>(msg: T, into: T): T => {
        const stream = new net.MsgStream(new ArrayBuffer(256));
        msg.serialize(stream.getStream());
        into.deserialize(new net.MsgStream(stream.getBuffer()).getStream());
        return into;
    };
    for (const event of AuraEventList) {
        const msg = new net.AuraMsg();
        msg.event = event;
        msg.total = -100;
        expect(carry(msg, new net.AuraMsg())).toEqual(msg);
    }
    const msg = new net.RewardsMsg();
    msg.state = net.RewardState.Guest;
    msg.code = "0b7a4c1e-5d0b-4d6b-9c86-6f2f9f0f9a11";
    msg.aura = -42;
    for (const [i, kind] of PayKinds.entries()) msg.pay[kind] = i * 111;
    expect(carry(msg, new net.RewardsMsg())).toEqual(msg);
});

test("everybody sees how far somebody's aura has grown", () => {
    const { game, people: [a] } = match();
    expect(a.aura).toBeInstanceOf(AuraTracker);
    a.aura.add("golem");
    a.aura.add("golem");
    game.step(0.1);
    a.serializeFull();
    const { fullStream } = a as unknown as { fullStream: { index: number } };
    expect(fullStream.index).toBeGreaterThan(0);
    expect(a.auraLevel).toBe(2);
});
