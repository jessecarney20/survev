import { describe, expect, test, vi } from "vitest";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { EditMsg } from "../../shared/net/editMsg.ts";
import { InputMsg } from "../../shared/net/inputMsg.ts";
import { MsgStream, MsgType } from "../../shared/net/net.ts";
import { ObjectSerializeFns, ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { collider } from "../../shared/utils/collider.ts";
import { HuskyConfig, HuskyLooks, HuskyMood, huskySeat, HuskyVoice } from "../../shared/utils/husky.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const START = v2.create(128, 128);

/** somebody and the dog that goes with them */
function together(game: Game, at: Vec2 = START) {
    const owner = game.playerBarn.addTestPlayer({ pos: v2.copy(at) });
    const dog = game.huskyBarn.addHusky(v2.add(at, v2.create(-2, 0)), 0);
    game.step(0.1);
    dog.befriend(owner);
    return { owner, dog };
}

function press(player: Player, input: number) {
    const msg = new InputMsg();
    msg.addInput(input);
    msg.toMouseDir = v2.copy(player.dir);
    player.handleInput(msg);
}

/** go somewhere in a straight line, the way a person walks */
function walk(game: Game, player: Player, to: Vec2, each?: () => void) {
    for (let i = 0; i < 400 && v2.distance(player.pos, to) > 0.8; i++) {
        const way = v2.sub(to, player.pos);
        const msg = new InputMsg();
        msg.touchMoveActive = true;
        msg.touchMoveDir = v2.normalize(way);
        msg.touchMoveLen = 255;
        msg.toMouseDir = v2.normalize(way);
        player.handleInput(msg);
        game.step(0.1);
        each?.();
    }
    player.handleInput(new InputMsg());
    expect(v2.distance(player.pos, to)).toBeLessThan(1.5);
}

/** is any part of the dog inside something it can't walk through? */
function insideSomething(game: Game, pos: Vec2, layer: number) {
    return game.map.obstacles.some((o) => {
        if (o.dead || !o.collidable || (o.layer & 1) !== (layer & 1)) return false;
        const c = o.collider;
        if (c.type === 0) return v2.distance(c.pos, pos) < c.rad;
        return pos.x > c.min.x && pos.x < c.max.x && pos.y > c.min.y && pos.y < c.max.y;
    });
}

describe("husky", () => {
    test("goes with whoever pets it, one dog for each player", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const player = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
        const other = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(0, 30)) });
        const first = game.huskyBarn.addHusky(v2.add(START, v2.create(2, 0)));
        const second = game.huskyBarn.addHusky(v2.add(START, v2.create(0, -2.4)));
        game.step(0.1);
        expect(first.owner).toBeNull();
        press(player, GameConfig.Input.Interact);
        game.step(0.1);
        const mine = game.huskyBarn.of(player)!;
        expect([first, second]).toContain(mine);
        expect(mine.voice).toBe(HuskyVoice.Love);

        // the second one is pleased, and stays nobody's
        const left = mine === first ? second : first;
        expect(left.pet(player)).toBe(true);
        expect(left.owner).toBeNull();
        // and somebody else can't take the first
        other.pos = v2.add(mine.pos, v2.create(1.5, 0));
        expect(mine.pet(other)).toBe(false);
        expect(mine.owner).toBe(player);
    });

    test("somebody out of reach, on another floor or knocked down can't pet it", () => {
        const game = createGame(TeamMode.Duo, "test_normal");
        const player = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
        const dog = game.huskyBarn.addHusky(v2.add(START, v2.create(player.rad + HuskyConfig.reach + 0.2, 0)));
        expect(dog.pet(player)).toBe(false);
        dog.pos = v2.add(START, v2.create(2, 0));
        dog.layer = 1;
        expect(dog.pet(player)).toBe(false);
        dog.layer = 0;
        player.downed = true;
        expect(dog.pet(player)).toBe(false);
        player.downed = false;
        expect(dog.pet(player)).toBe(true);
    });

    test("petting your own dog does you good, but not again and again", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { owner, dog } = together(game);
        owner.boost = 0;
        dog.pet(owner);
        const once = owner.boost;
        expect(once).toBeGreaterThan(5);
        for (let i = 0; i < 5; i++) dog.pet(owner);
        expect(owner.boost).toBe(once);
    });

    test("keeps up with its owner and sits down beside them, out of the way of their gun", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { owner, dog } = together(game);
        let furthest = 0;
        walk(game, owner, v2.add(START, v2.create(45, 0)), () => {
            furthest = Math.max(furthest, v2.distance(dog.pos, owner.pos));
        });
        expect(furthest).toBeLessThan(9);
        game.step(2.5);
        expect(dog.mood).toBe(HuskyMood.Sit);
        const at = v2.sub(dog.pos, owner.pos);
        expect(v2.length(at)).toBeLessThan(3.6);
        expect(v2.length(at)).toBeGreaterThan(1.4);
        expect(v2.dot(v2.normalize(at), owner.dir)).toBeLessThan(0.75);
        // turned round to where it sits: it gets out of the way
        const msg = new InputMsg();
        msg.toMouseDir = v2.normalize(at);
        owner.handleInput(msg);
        game.step(3);
        expect(v2.dot(v2.normalize(v2.sub(dog.pos, owner.pos)), owner.dir)).toBeLessThan(0.75);
        // and falls asleep when nothing goes on (with a stranger in plain view it does not go digging)
        owner.zoom = 28;
        game.playerBarn.addTestPlayer({ pos: v2.add(owner.pos, v2.create(24, 0)) });
        game.step(30);
        expect(dog.mood).toBe(HuskyMood.Sleep);
    });

    test("left behind for a moment, it still takes no short cut through a wall", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const wall = game.map.genObstacle("brick_wall_ext_15", v2.add(START, v2.create(4, 0)), 0, 0);
        const { owner, dog } = together(game);
        // (it stays where it is and enjoys that while its owner is off already)
        dog.pet(owner);
        let last = v2.copy(dog.pos);
        let through = 0;
        const look = () => {
            if (collider.intersectSegment(wall.collider, last, dog.pos)) through++;
            last = v2.copy(dog.pos);
        };
        for (const [x, y] of [[0, 11], [9, 11], [9, 0]]) {
            walk(game, owner, v2.add(START, v2.create(x, y)), look);
        }
        for (let i = 0; i < 25; i++) {
            game.step(0.1);
            look();
        }
        expect(through).toBe(0);
        expect(v2.distance(dog.pos, owner.pos)).toBeLessThan(5);
    });

    test("runs round a wall as its owner did, not through it", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        // three walls in a row, 45 units of them, across the way
        const walls = [-15, 0, 15].map((y) =>
            game.map.genObstacle("brick_wall_ext_15", v2.add(START, v2.create(12, y)), 0, 0)
        );
        const { owner, dog } = together(game);
        let through = 0;
        let last = v2.copy(dog.pos);
        const look = () => {
            if (insideSomething(game, dog.pos, dog.layer)) through++;
            // (in one step of a match it runs further than a wall is thick)
            if (walls.some((w) => collider.intersectSegment(w.collider, last, dog.pos))) through++;
            last = v2.copy(dog.pos);
        };
        walk(game, owner, v2.add(START, v2.create(4, 27)), look);
        walk(game, owner, v2.add(START, v2.create(20, 27)), look);
        walk(game, owner, v2.add(START, v2.create(20, 0)), look);
        for (let i = 0; i < 25; i++) {
            game.step(0.1);
            look();
        }
        expect(through).toBe(0);
        expect(v2.distance(dog.pos, owner.pos)).toBeLessThan(5);
    });

    test("comes along down the stairs", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { owner, dog } = together(game);
        // (a floor is a number: the steps it follows have theirs)
        for (let i = 1; i <= 20; i++) {
            owner.pos = v2.add(START, v2.create(i, 0));
            owner.layer = i < 8 ? 0 : i < 12 ? 2 : 1;
            game.huskyBarn.update(0.1);
        }
        for (let i = 0; i < 20; i++) game.huskyBarn.update(0.1);
        expect(dog.layer).toBe(1);
        expect(v2.distance(dog.pos, owner.pos)).toBeLessThan(5);
    });

    test("rides along, on the sled and on the deck of the Snowcat", () => {
        for (const type of ["snowmobile", "snowcat"]) {
            const game = createGame(TeamMode.Solo, "test_normal");
            const { owner, dog } = together(game);
            const vehicle = game.vehicleBarn.addVehicle(type, v2.add(START, v2.create(3, 0)), 0);
            game.step(0.1);
            vehicle.mount(owner);
            game.step(2);
            expect(dog.rideId, type).toBe(vehicle.__id);
            const seat = huskySeat(vehicle.def, vehicle.deck.map((p) => p !== null)).pos;
            expect(v2.distance(dog.pos, vehicle.at(seat.x, seat.y)), type).toBeLessThan(0.3);
            // it goes where the vehicle goes
            for (let i = 0; i < 20; i++) {
                const msg = new InputMsg();
                msg.moveRight = true;
                owner.handleInput(msg);
                game.step(0.1);
            }
            expect(v2.distance(vehicle.pos, START), type).toBeGreaterThan(8);
            expect(v2.distance(dog.pos, vehicle.pos), type).toBeLessThan(4);
            vehicle.dismount(owner);
            game.step(1);
            expect(dog.rideId, type).toBe(0);
            expect(v2.distance(dog.pos, owner.pos), type).toBeLessThan(8);
        }
    });

    test("barks at somebody its owner can't see, and then holds its peace", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { owner, dog } = together(game);
        // (one player's picture goes 28 units to each side)
        owner.zoom = 28;
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(20, 4)) });
        game.step(8);
        // in plain view: nothing to say
        expect(game.huskyBarn.stats.alarms).toBe(0);
        enemy.pos = v2.add(START, v2.create(0, 34));
        game.grid.updateObject(enemy);
        game.step(1.6);
        expect(game.huskyBarn.stats.alarms).toBe(1);
        expect(dog.mood).toBe(HuskyMood.Bark);
        expect(dog.voice).toBe(HuskyVoice.Alarm);
        // it points at them, and tells about how far that is
        expect(dog.scent!.angle).toBeCloseTo(Math.PI / 2, 0);
        expect(HuskyConfig.scents[dog.scent!.far]).toBe(31);
        game.step(4);
        expect(dog.scent).toBeNull();
        game.step(10);
        expect(game.huskyBarn.stats.alarms).toBe(1);
        // much later it mentions them again
        game.step(18);
        expect(game.huskyBarn.stats.alarms).toBe(2);
    });

    test("does not bark at friends, or at somebody too far away", () => {
        const game = createGame(TeamMode.Duo, "test_normal");
        const group = game.playerBarn.addGroup(false);
        const team = game.playerBarn.addTeam(1);
        const owner = game.playerBarn.addTestPlayer({ pos: v2.copy(START), group, team });
        const dog = game.huskyBarn.addHusky(v2.add(START, v2.create(-2, 0)), 0);
        const friend = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(0, 30)), group, team });
        game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(70, 0)) });
        game.step(0.1);
        dog.befriend(owner);
        owner.zoom = 28;
        expect(friend.teamId).toBe(owner.teamId);
        game.step(12);
        expect(game.huskyBarn.stats.alarms).toBe(0);
        // a friend may pet it, and it stays with its owner
        friend.pos = v2.add(dog.pos, v2.create(1.6, 0));
        expect(dog.pet(friend)).toBe(true);
        expect(dog.owner).toBe(owner);
    });

    test("digs something up when nobody is about", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { owner, dog } = together(game);
        // (when the next time comes is a matter of chance)
        const loots = game.lootBarn.loots.length;
        let dug = false;
        for (let i = 0; i < 700 && !game.huskyBarn.stats.digs; i++) {
            game.step(0.1);
            if (dog.mood === HuskyMood.Dig) dug = true;
        }
        expect(dug).toBe(true);
        expect(game.huskyBarn.stats.digs).toBe(1);
        expect(dog.voice).toBe(HuskyVoice.Found);
        expect(game.lootBarn.loots.length).toBeGreaterThan(loots);
        // it waits next to it, then comes back
        game.step(1);
        expect(dog.mood).toBe(HuskyMood.Sit);
        game.step(14);
        expect(v2.distance(dog.pos, owner.pos)).toBeLessThan(5);
    });

    test("does not dig while an enemy is near", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { dog } = together(game);
        game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(24, 0)) });
        for (let i = 0; i < 700; i++) {
            game.step(0.1);
            expect(dog.mood).not.toBe(HuskyMood.Dig);
        }
        expect(game.huskyBarn.stats.digs).toBe(0);
    });

    test("howls for its owner, and then somebody else can take it along", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { owner, dog } = together(game);
        const other = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(26, 0)) });
        game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(90, 60)) });
        owner.kill({ damageType: GameConfig.DamageType.Gas, dir: v2.create(1, 0) } as never);
        game.step(0.2);
        expect(dog.owner).toBeNull();
        let howled = false;
        for (let i = 0; i < 60; i++) {
            game.step(0.1);
            if (dog.mood === HuskyMood.Howl) howled = true;
        }
        expect(howled).toBe(true);
        expect(v2.distance(dog.pos, START)).toBeLessThan(3.5);
        // nobody's dog again: it looks up when somebody comes by
        walk(game, other, v2.add(dog.pos, v2.create(2.2, 0)));
        expect(dog.mood).toBe(HuskyMood.Sit);
        press(other, GameConfig.Input.Interact);
        game.step(0.2);
        expect(dog.owner).toBe(other);
    });

    test("a teammate looks after the dog of a fallen friend", () => {
        const game = createGame(TeamMode.Duo, "test_normal");
        const group = game.playerBarn.addGroup(false);
        const team = game.playerBarn.addTeam(1);
        const owner = game.playerBarn.addTestPlayer({ pos: v2.copy(START), group, team });
        const friend = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(18, 0)), group, team });
        const dog = game.huskyBarn.addHusky(v2.add(START, v2.create(-2, 0)), 0);
        for (const y of [60, 90]) game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(60, y)) });
        game.step(0.1);
        dog.befriend(owner);
        owner.kill({ damageType: GameConfig.DamageType.Gas, dir: v2.create(1, 0) } as never);
        game.step(8);
        expect(dog.owner).toBe(friend);
        game.step(3);
        expect(v2.distance(dog.pos, friend.pos)).toBeLessThan(5);
    });

    test("a bot in need of a friend goes and gets one, and minds its bark", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        game.botBarn.addBot(0);
        const bot = game.botBarn.bots[0];
        bot.player.pos = v2.copy(START);
        game.grid.updateObject(bot.player);
        bot.likesDogs = true;
        // (not in the first seconds of a match, those are for a gun)
        bot.clock = 30;
        const dog = game.huskyBarn.addHusky(v2.add(START, v2.create(14, 6)));
        for (let i = 0; i < 400 && !dog.owner; i++) game.step(0.1);
        expect(dog.owner).toBe(bot.player);
        // its dog smells somebody, and it is told
        const heard = vi.spyOn(bot, "hearDog");
        const stranger = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
        for (let i = 0; i < 150 && !heard.mock.calls.length; i++) {
            stranger.health = 100;
            stranger.pos = v2.add(bot.player.pos, v2.create(-36, 0));
            game.grid.updateObject(stranger);
            game.step(0.1);
        }
        expect(heard).toHaveBeenCalled();
        stranger.kill({ damageType: GameConfig.DamageType.Gas, dir: v2.create(1, 0), amount: 100, source: undefined });
        // somebody behind it, out of its sight
        const to = v2.add(bot.player.pos, v2.create(-37, 0));
        game.botBarn.hearDog(bot.player, to);
        let best = -1;
        for (let i = 0; i < 25; i++) {
            game.step(0.1);
            const way = v2.normalize(v2.sub(to, bot.player.pos));
            best = Math.max(best, v2.dot(way, bot.player.dir));
        }
        expect(best).toBeGreaterThan(0.9);
    });

    test("the owner's menu brings one, but not without end", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const player = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
        game.step(0.1);
        const msg = new EditMsg();
        msg.summon = "husky";
        const stream = new MsgStream(new ArrayBuffer(256));
        stream.serializeMsg(MsgType.Edit, msg);
        stream.stream.index = 8;
        const got = new EditMsg();
        got.deserialize(stream.stream);
        expect(got.summon).toBe("husky");
        for (let i = 0; i < 40; i++) game.huskyBarn.call(player);
        expect(game.huskyBarn.huskies.length).toBe(16);
        expect(game.huskyBarn.huskies.filter((h) => h.owner === player).length).toBe(1);
        // (ids of their own, and every one of them known to the match)
        expect(new Set(game.huskyBarn.huskies.map((h) => h.__id)).size).toBe(16);
        game.step(1);
    });

    test("everything about it goes over the wire", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const { dog } = together(game);
        dog.scent = { angle: -2.4, far: 3 };
        dog.voiceSeq = 5;
        dog.mood = HuskyMood.Howl;
        dog.voice = HuskyVoice.Howl;
        dog.layer = 1;
        dog.setDirty();
        dog.serializeFull();
        const fns = ObjectSerializeFns[ObjectType.Husky];
        const data = {} as Parameters<typeof fns.deserializeFull>[1] & Parameters<typeof fns.deserializePart>[1];
        const part = dog.partialStream;
        const full = dog.fullStream;
        // (its type and its id come first)
        part.index = 24;
        full.index = 0;
        fns.deserializePart(part, data);
        fns.deserializeFull(full, data);
        expect(v2.distance(data.pos, dog.pos)).toBeLessThan(0.05);
        expect(data.look).toBe(dog.look);
        expect(HuskyLooks[data.look].name).toBe(dog.name);
        expect(data.mood).toBe(HuskyMood.Howl);
        expect(data.voice).toBe(HuskyVoice.Howl);
        expect(data.voiceSeq).toBe(5);
        expect(data.ownerId).toBe(dog.ownerId);
        expect(data.layer).toBe(1);
        expect(data.scent!.far).toBe(3);
        expect(data.scent!.angle).toBeCloseTo(-2.4, 0);
    });
});
