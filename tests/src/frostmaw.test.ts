import { describe, expect, test, vi } from "vitest";
import { gunValue } from "../../server/src/game/botLoot.ts";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { InputMsg } from "../../shared/net/inputMsg.ts";
import { MsgStream, MsgType } from "../../shared/net/net.ts";
import { ObjectSerializeFns, ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { FrostConfig, frostReach } from "../../shared/utils/frost.ts";
import { math } from "../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const START = v2.create(128, 128);

function add(game: Game, at: Vec2, group?: Player["group"]) {
    const player = game.playerBarn.addTestPlayer({ pos: v2.copy(at), ...(group ? { group } : {}) });
    player.weaponManager.setWeapon(0, "frostmaw", 100);
    player.weaponManager.setCurWeapIndex(0, true);
    return player;
}

function input(player: Player, change: (msg: InputMsg) => void = () => {}) {
    const msg = new InputMsg();
    msg.toMouseDir = v2.copy(player.dir);
    msg.toMouseLen = 20;
    change(msg);
    player.handleInput(msg);
}

/** breathe in this direction for so many seconds */
function breathe(game: Game, player: Player, dir: Vec2, seconds: number, each?: () => void) {
    for (let i = 0; i < Math.round(seconds * 10); i++) {
        input(player, (m) => {
            m.toMouseDir = v2.copy(dir);
            m.shootHold = true;
            m.shootStart = i === 0;
        });
        game.step(0.1);
        each?.();
    }
    input(player);
}

const EAST = v2.create(1, 0);

/** somebody with the gun and somebody 8 units in front of them */
function facing(apart = 8) {
    const game = createGame(TeamMode.Solo, "test_normal");
    const shooter = add(game, START);
    shooter.dir = v2.copy(EAST);
    const target = add(game, v2.add(START, v2.create(apart, 0)));
    game.step(0.1);
    // (the gun comes up first)
    game.step(0.8);
    return { game, shooter, target };
}

describe("the Frostmaw's breath", () => {
    test("makes people cold and slow, and thaws again", () => {
        const { game, shooter, target } = facing();
        /** how far they get in three steps to the north */
        const walk = () => {
            const from = v2.copy(target.pos);
            for (let i = 0; i < 3; i++) {
                input(target, (m) => (m.moveUp = true));
                game.step(0.1);
            }
            input(target);
            return v2.distance(target.pos, from);
        };
        const warm = walk();
        target.pos = v2.add(START, v2.create(8, 0));
        breathe(game, shooter, EAST, 0.6);
        expect(target.cold.chill).toBeGreaterThan(0.2);
        expect(target.cold.chill).toBeLessThan(1);
        expect(target.health).toBeLessThan(100);
        const slow = walk();
        expect(slow).toBeLessThan(warm * 0.95);
        // it holds for a moment, then goes away by itself
        const { chill } = target.cold;
        game.step(FrostConfig.hold + 0.2);
        expect(target.cold.chill).toBeLessThan(chill);
        game.step(3);
        expect(target.cold.chill).toBe(0);
        expect(target.chill).toBe(0);
        expect(walk()).toBeCloseTo(warm, 1);
    });

    test("freezes them solid: they can do nothing until it breaks", () => {
        const { game, shooter, target } = facing();
        for (let i = 0; i < 20 && !target.solid; i++) breathe(game, shooter, EAST, 0.1);
        expect(target.solid).toBe(true);
        expect(target.dead).toBe(false);
        const pos = v2.copy(target.pos);
        const dir = v2.copy(target.dir);
        const { ammo } = target.weaponManager.weapons[0];
        for (let i = 0; i < 6; i++) {
            input(target, (m) => {
                m.moveUp = true;
                m.toMouseDir = v2.create(0, 1);
                m.shootHold = m.shootStart = true;
            });
            game.step(0.1);
        }
        expect(target.solid).toBe(true);
        expect(target.chill).toBe(FrostConfig.levels);
        expect(v2.distance(target.pos, pos)).toBeLessThan(0.01);
        expect(v2.distance(target.dir, dir)).toBeLessThan(0.01);
        expect(target.weaponManager.weapons[0].ammo).toBe(ammo);

        // it lets go by itself
        game.step(FrostConfig.solid);
        expect(target.solid).toBe(false);
        input(target, (m) => {
            m.moveUp = true;
            m.toMouseDir = v2.create(0, 1);
        });
        game.step(0.5);
        expect(v2.distance(target.pos, pos)).toBeGreaterThan(1);
        expect(target.dir.y).toBeGreaterThan(0.9);
    });

    test("a reload or a heal stops when one freezes", () => {
        const { game, target } = facing();
        target.weaponManager.weapons[0].ammo = 3;
        target.weaponManager.tryReload();
        game.step(0.2);
        expect(target.actionType).toBe(GameConfig.Action.Reload);
        target.cold.freeze();
        game.step(0.1);
        expect(target.actionType).toBe(GameConfig.Action.None);
    });

    test("the ice takes part of the damage and breaks, and nobody freezes again at once", () => {
        const { game, target } = facing();
        // (no lucky shots at the head)
        const luck = vi.spyOn(Math, "random").mockReturnValue(0.99);
        target.cold.freeze();
        const hit = (amount: number, weapon = "ak47") => {
            const before = target.health;
            target.damage({
                amount,
                damageType: GameConfig.DamageType.Player,
                dir: EAST,
                gameSourceType: weapon,
                weaponSourceType: weapon,
            });
            return before - target.health;
        };
        const through = hit(20);
        expect(through).toBeCloseTo(20 * FrostConfig.through, 1);
        expect(target.solid).toBe(true);
        // (more frost never frees anybody)
        for (let i = 0; i < 12; i++) hit(4, "frostmaw");
        expect(target.solid).toBe(true);
        hit(FrostConfig.ice);
        expect(target.solid).toBe(false);
        expect(target.cold.chill).toBeCloseTo(0.35);
        // out of the ice it hurts as much as ever
        target.health = 100;
        expect(hit(20)).toBeCloseTo(20, 1);
        luck.mockRestore();

        expect(target.cold.add(1)).toBe(false);
        expect(target.solid).toBe(false);
        game.step(FrostConfig.immune + 0.2);
        expect(target.cold.add(1)).toBe(true);
        expect(target.solid).toBe(true);
    });

    test("goes through people, as wide as it says, and stops at walls", () => {
        const game = createGame(TeamMode.Solo, "test_normal");
        const shooter = add(game, START);
        const at = (x: number, y: number) => add(game, v2.add(START, v2.create(x, y)));
        const first = at(7, 0);
        const second = at(12, 0);
        const beside = at(12, 6);
        const behind = at(-5, 0);
        const far = at(28, 0);
        game.step(0.9);
        breathe(game, shooter, EAST, 0.8);
        expect(first.cold.chill).toBeGreaterThan(0.1);
        expect(second.cold.chill).toBeGreaterThan(0.1);
        for (const p of [beside, behind, far, shooter]) expect([p.cold.chill, p.health]).toEqual([0, 100]);

        // a wall between them and the breath
        const other = createGame(TeamMode.Solo, "test_normal");
        const a = add(other, START);
        const b = add(other, v2.add(START, v2.create(12, 0)));
        other.map.genObstacle("brick_wall_ext_15", v2.add(START, v2.create(8, 0)), 0, 1);
        other.step(0.9);
        breathe(other, a, EAST, 0.8);
        expect([b.cold.chill, b.health]).toEqual([0, 100]);
    });

    test("doesn't reach round a wall beside it", () => {
        const cold = (wall: boolean) => {
            const game = createGame(TeamMode.Solo, "test_normal");
            const spread = vi.spyOn(Math, "random").mockReturnValue(0.5);
            const shooter = add(game, START);
            const target = add(game, v2.add(START, v2.create(18.4, 2.06)));
            // (it lies along the breath, between that and them)
            if (wall) game.map.genObstacle("shack_wall_top", v2.add(START, v2.create(15, 0.7)), 0, 0);
            game.step(0.9);
            breathe(game, shooter, EAST, 0.8);
            spread.mockRestore();
            return target.cold.chill;
        };
        expect(cold(false)).toBeGreaterThan(0.05);
        expect(cold(true)).toBe(0);
    });

    test("widens on its way", () => {
        expect(frostReach(15)).toBeGreaterThan(frostReach(1) + 0.5);
        // somebody beside its line: out of reach right in front of the muzzle, not further on
        const count = (x: number) => {
            const game = createGame(TeamMode.Solo, "test_normal");
            const spread = vi.spyOn(Math, "random").mockReturnValue(0.5);
            const shooter = add(game, START);
            const target = add(game, v2.add(START, v2.create(x, 1.6)));
            game.step(0.9);
            breathe(game, shooter, EAST, 0.6);
            spread.mockRestore();
            return target.cold.chill;
        };
        expect(count(4.6)).toBe(0);
        expect(count(15)).toBeGreaterThan(0.05);
    });

    test("spares their own team", () => {
        const game = createGame(TeamMode.Duo, "test_normal");
        const shooter = add(game, START);
        const friend = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(7, 0)), group: shooter.group });
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(11, 0)) });
        game.step(0.9);
        expect(friend.teamId).toBe(shooter.teamId);
        breathe(game, shooter, EAST, 0.8);
        expect([friend.cold.chill, friend.health]).toEqual([0, 100]);
        expect(enemy.cold.chill).toBeGreaterThan(0.1);
    });

    test("nobody freezes solid on a sled or on their knees; the golem feels nothing", () => {
        const game = createGame(TeamMode.Duo, "test_normal");
        const rider = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
        const sled = game.vehicleBarn.addVehicle("snowmobile", v2.add(START, v2.create(1, 0)), 0)!;
        game.step(0.1);
        sled.mount(rider);
        for (let i = 0; i < 30; i++) rider.cold.add(0.2);
        expect(rider.cold.chill).toBeCloseTo(0.9);
        expect(rider.solid).toBe(false);

        const golem = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(20, 0)) });
        golem.role = "frost_golem";
        golem.cold.add(1);
        expect(golem.cold.chill).toBe(0);
    });

    test("whoever dies in the ice is not left in it", () => {
        const { target } = facing();
        target.cold.freeze();
        target.kill({ damageType: GameConfig.DamageType.Player, dir: EAST });
        expect(target.dead).toBe(true);
        expect([target.solid, target.chill]).toEqual([false, 0]);
    });

    test("what it is like is sent whole, and changes of it are sent at all", () => {
        const { game, target } = facing();
        const read = () => {
            const s = new MsgStream(new ArrayBuffer(4096));
            const stream = s.getStream();
            ObjectSerializeFns[ObjectType.Player].serializePart(stream, target as never);
            ObjectSerializeFns[ObjectType.Player].serializeFull(stream, target as never);
            stream.index = 0;
            const data = {} as Record<string, unknown>;
            ObjectSerializeFns[ObjectType.Player].deserializePart(stream, data as never);
            ObjectSerializeFns[ObjectType.Player].deserializeFull(stream, data as never);
            return [data.chill, data.solid, data.iceSeq];
        };
        expect(read()).toEqual([0, false, 0]);
        target.cold.add(0.5);
        expect(read()).toEqual([Math.ceil(0.5 * FrostConfig.levels), false, 0]);
        target.cold.freeze();
        expect(read()).toEqual([FrostConfig.levels, true, 1]);
        // told when the cold can be seen to change, not on every step
        const dirty = vi.spyOn(target, "setDirty");
        target.cold.clear();
        dirty.mockClear();
        target.cold.add(0.5);
        expect(dirty).toHaveBeenCalled();
        dirty.mockClear();
        target.cold.freeze();
        target.cold.shatter();
        expect(dirty).toHaveBeenCalled();
        game.step(0.1);
        dirty.mockClear();
        target.cold.update(0.001);
        expect(dirty).not.toHaveBeenCalled();
    });
});

describe("ice floes", () => {
    /** a place on the island with water all round it */
    function water(game: Game) {
        const { width, height } = game.map;
        for (let i = 0; i < 4000; i++) {
            const at = v2.create(
                math.lerp(((i * 37) % 101) / 101, 20, width - 20),
                math.lerp(((i * 53) % 97) / 97, 20, height - 20),
            );
            const wet = [v2.create(0, 0), v2.create(5, 0), v2.create(-5, 0), v2.create(0, 5), v2.create(0, -5)];
            if (wet.every((d) => game.map.isOnWater(v2.add(at, d), 0))) return at;
        }
        throw new Error("no water");
    }

    test("the breath freezes water, one can stand on it, and it melts", () => {
        const game = createGame(TeamMode.Solo, "prismfall");
        const at = water(game);
        const slippery = game.map.iceSurfaces.length;
        expect(game.iceFloes.freeze(at)).toBe(true);
        expect(game.map.iceSurfaces).toHaveLength(slippery + 1);
        expect(game.map.isOnWater(at, 0)).toBe(false);
        // not twice at the same place; the one that is there stays longer instead
        const [floe] = game.iceFloes.floes;
        floe.decal.lifeTime = 1;
        expect(game.iceFloes.freeze(v2.add(at, v2.create(1, 0)))).toBe(false);
        expect(game.iceFloes.floes).toHaveLength(1);
        expect(floe.decal.lifeTime).toBeGreaterThan(10);
        // whoever comes later doesn't see it freeze again
        expect(floe.decal.goreKills).toBe(0);
        game.iceFloes.update(1.1);
        expect(floe.decal.goreKills).toBe(1);

        floe.decal.lifeTime = 0;
        game.step(0.2);
        expect(game.iceFloes.floes).toHaveLength(0);
        expect(game.map.iceSurfaces).toHaveLength(slippery);
        expect(game.map.isOnWater(at, 0)).toBe(true);
    });

    test("never on land, and never more than a few dozen", () => {
        const game = createGame(TeamMode.Solo, "prismfall");
        const middle = v2.create(game.map.width / 2, game.map.height / 2);
        let land = middle;
        for (let r = 0; r < 200 && game.map.isOnWater(land, 0); r += 5) land = v2.add(middle, v2.create(r, 0));
        expect(game.iceFloes.freeze(land)).toBe(false);
        const at = water(game);
        for (let i = 0; i < 80; i++) {
            vi.spyOn(game.map, "isOnWater").mockReturnValue(true);
            game.iceFloes.freeze(v2.add(v2.create(60, 60), v2.create((i % 10) * 4, Math.floor(i / 10) * 4)));
            game.iceFloes.update(0.01);
        }
        expect(at).toBeDefined();
        expect(game.iceFloes.floes.length).toBeLessThanOrEqual(FrostConfig.floe.most + 1);
    });
});

describe("bots with the gun", () => {
    function bot() {
        const game = createGame(TeamMode.Solo, "test_normal");
        game.botBarn.addBot(0);
        const [ai] = game.botBarn.bots;
        game.step(0.1);
        const { player } = ai;
        player.weaponManager.setWeapon(0, "frostmaw", 100);
        player.weaponManager.setWeapon(1, "ak47", 30);
        return { game, ai, player };
    }

    test("breathe at whoever is close, and shoot at the others", () => {
        const { ai } = bot();
        expect(ai.chooseGun(6)?.slot).toBe(0);
        expect(ai.chooseGun(16)?.slot).toBe(1);
        expect(ai.chooseGun(30)?.slot).toBe(1);
        // it gets no further than it gets
        const def = GameObjectDefs.typeToDef("frostmaw", "gun");
        const { distance } = GameObjectDefs.typeToDef(def.bulletType, "bullet");
        const [frost] = ai.guns().filter((g) => g.slot === 0);
        expect(frost.reach).toBeLessThan(distance + def.barrelLength);
        expect(frost.reach).toBeGreaterThan(distance * 0.8);
    });

    test("know that it never runs out, and wouldn't swap it for a pistol", () => {
        const { game, ai, player } = bot();
        player.weaponManager.weapons[0].ammo = 0;
        expect(ai.guns().map((g) => g.slot)).toContain(0);
        game.lootBarn.addLoot("mp5", v2.add(player.pos, v2.create(5, 0)), 0, 1, { preloadGun: true });
        const mp5 = game.lootBarn.loots.find((l) => l.type === "mp5")!;
        expect(ai.loot.trade(mp5)?.slot).not.toBe(0);
        expect(gunValue("frostmaw").power).toBeGreaterThan(gunValue("m9").power * 1.5);
        expect(gunValue("frostmaw").power).toBeLessThan(gunValue("m249").power * 1.5);
    });
});

test("bots hold the breath on somebody instead of stopping and starting", () => {
    const game = createGame(TeamMode.Solo, "test_normal");
    game.botBarn.addBot(0);
    const [ai] = game.botBarn.bots;
    const { player } = ai;
    player.weaponManager.setWeapon(0, "frostmaw", 100);
    player.weaponManager.setCurWeapIndex(0, true);
    const target = game.playerBarn.addTestPlayer({ pos: v2.add(player.pos, v2.create(6, 0)) });
    // (it can be shot at for as long as we like)
    target.damage = () => {};
    let held = 0;
    let steps = 0;
    for (let i = 0; i < 90; i++) {
        game.step(0.1);
        target.pos = v2.add(player.pos, v2.create(6, 0));
        target.cold.clear();
        if (player.weaponManager.weapons[0].ammo < 6) player.weaponManager.weapons[0].ammo = 100;
        if (!steps && !player.shootHold) continue;
        steps++;
        if (player.shootHold) held++;
    }
    expect(steps).toBeGreaterThan(30);
    expect(held / steps).toBeGreaterThan(0.93);
});

describe("the gun", () => {
    test("needs no ammo and isn't lying about: it comes from the dragon", () => {
        const def = GameObjectDefs.typeToDef("frostmaw", "gun");
        expect(def.ammoInfinite).toBe(true);
        const game = createGame(TeamMode.Solo, "test_normal");
        const shooter = add(game, START);
        game.step(0.9);
        shooter.weaponManager.weapons[0].ammo = 1;
        breathe(game, shooter, EAST, 0.5);
        game.step(def.reloadTime + 1);
        expect(shooter.weaponManager.weapons[0].ammo).toBeGreaterThan(50);
    });
});
