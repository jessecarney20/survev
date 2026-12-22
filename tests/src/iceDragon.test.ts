import { expect, test } from "vitest";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { DamageType, TeamMode } from "../../shared/gameConfig.ts";
import { DragonMsg, DragonPhase } from "../../shared/net/dragonMsg.ts";
import * as net from "../../shared/net/net.ts";
import {
    dragonAt,
    DragonBreath,
    dragonCircles,
    DragonShape,
    dragonSpine,
    inDragonBreath,
    onDragonStrip,
} from "../../shared/utils/dragonShape.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

/** Game.step goes in tenths of a second */
const TICK = 0.1;

/** puts a roof over someone's head, or takes it away (the game keeps working that out anew) */
function roof(player: Player, on: boolean) {
    Object.defineProperty(player, "roofed", { get: () => on, set: () => {}, configurable: true });
}

/** a few people in the middle of an empty field, and the dragon on its way to them */
function setup(...people: Vec2[]) {
    const game = createGame(TeamMode.Solo, "test_normal");
    const { width, height } = game.map;
    const middle = v2.create(width / 2, height / 2);
    // (with only two left it does not stay: a few more far away, where it can't see them)
    const far = [v2.create(-90, -90), v2.create(90, 90), v2.create(-90, 90)];
    const players = [...people, ...far].map((off) => game.playerBarn.addTestPlayer({ pos: v2.add(middle, off) }));
    for (const p of players.slice(people.length)) roof(p, true);
    game.step(0.1);
    const dragon = game.iceDragon;
    dragon.arrive(v2.add(middle, v2.create(-70, 0)));
    return { game, dragon, middle, players };
}

/** step by step until something is so: how long that took, or null if it never was */
function until(game: Game, done: () => boolean, seconds: number) {
    let t = 0;
    for (; t < seconds; t += TICK) {
        if (done()) return t;
        game.step(TICK);
    }
    return done() ? t : null;
}

test("the dragon's back is a smooth line as long as it is", () => {
    const trail = Array.from({ length: 80 }, (_, i) => v2.create(i, 6 * Math.sin(i / 9)));
    const spine = dragonSpine(trail, 0);
    expect(spine).toHaveLength(DragonShape.points);
    expect(spine[0]).toEqual(trail[79]);
    let length = 0;
    let before = dragonAt(spine, 0, DragonShape.size).pos;
    for (let behind = 0.5; behind <= DragonShape.length; behind += 0.5) {
        const { pos } = dragonAt(spine, behind, DragonShape.size);
        const step = v2.distance(pos, before);
        // no jumps anywhere along it
        expect(step).toBeLessThan(0.5 * DragonShape.size * 1.6);
        length += step;
        before = pos;
    }
    expect(length).toBeGreaterThan(DragonShape.length * DragonShape.size * 0.92);
    expect(length).toBeLessThan(DragonShape.length * DragonShape.size * 1.08);
});

test("a dragon that has not flown far yet is drawn out straight behind", () => {
    const spine = dragonSpine([v2.create(0, 0), v2.create(2, 0)], 1);
    expect(spine).toHaveLength(DragonShape.points);
    for (const p of spine) {
        expect(p.y).toBeCloseTo(0);
        expect(p.x).toBeLessThanOrEqual(2);
    }
});

test("what the dragon is doing arrives as it was sent", () => {
    const msg = new DragonMsg();
    msg.phase = DragonPhase.Diving;
    msg.spine = Array.from({ length: DragonShape.points }, (_, i) => v2.create(-40 + i * 3, 1100 - i * 2));
    msg.height = 0.4;
    msg.healthT = 0.35;
    msg.breathing = true;
    msg.strike = { from: v2.create(100, 200), to: v2.create(150, 210), time: 1.2 };
    msg.slayerId = 1234;
    const stream = new net.MsgStream(new ArrayBuffer(512));
    stream.serializeMsg(net.MsgType.Dragon, msg);
    const read = new net.MsgStream(stream.getBuffer());
    expect(read.deserializeMsgType()).toBe(net.MsgType.Dragon);
    const got = new DragonMsg();
    got.deserialize(read.getStream());
    expect(got.phase).toBe(DragonPhase.Diving);
    got.spine.forEach((p, i) => expect(v2.distance(p, msg.spine[i])).toBeLessThan(0.05));
    expect(got.height).toBeCloseTo(0.4, 2);
    expect(got.healthT).toBeCloseTo(0.35, 2);
    expect(got.breathing).toBe(true);
    expect(got.strike!.time).toBeCloseTo(1.2, 1);
    expect(v2.distance(got.strike!.to, msg.strike.to)).toBeLessThan(0.05);
    expect(got.slayerId).toBe(1234);
});

test("it can be sent out the very moment it is called", () => {
    // (the owner's button: messages go out before the match's next step)
    const { dragon, middle } = setup(v2.create(0, 0));
    const stream = new net.MsgStream(new ArrayBuffer(512));
    stream.serializeMsg(net.MsgType.Dragon, dragon.message());
    const read = new net.MsgStream(stream.getBuffer());
    expect(read.deserializeMsgType()).toBe(net.MsgType.Dragon);
    const msg = new DragonMsg();
    msg.deserialize(read.getStream());
    expect(v2.distance(msg.spine[0], v2.add(middle, v2.create(-70, 0)))).toBeLessThan(0.1);
    // strung out behind it, away from where it is going
    expect(msg.spine[6].x).toBeLessThan(msg.spine[0].x - 20);
});

test("whoever it comes for sees further", () => {
    const { game, players } = setup(v2.create(0, 0));
    const [me, , farAway] = players;
    const before = farAway.zoom;
    game.step(TICK * 2);
    expect(me.zoom).toBe(before + 11);
    expect(farAway.zoom).toBe(before);
});

test("frost only reaches what is in front of the mouth", () => {
    const mouth = v2.create(0, 0);
    const dir = v2.create(1, 0);
    const hit = (x: number, y: number) => inDragonBreath(v2.create(x, y), 1, mouth, dir, DragonBreath.reach);
    expect(hit(6, 0)).toBe(true);
    expect(hit(12, 5)).toBe(true);
    expect(hit(1, 5)).toBe(false);
    expect(hit(-3, 0)).toBe(false);
    expect(hit(DragonBreath.reach + 2, 0)).toBe(false);
    expect(onDragonStrip(v2.create(20, 5), v2.create(0, 0), v2.create(50, 0))).toBe(true);
    expect(onDragonStrip(v2.create(20, 7), v2.create(0, 0), v2.create(50, 0))).toBe(false);
});

test("it marks a strip, gives fair warning, and freezes whoever is still on it", () => {
    const { game, dragon, players } = setup(v2.create(0, 0));
    const [stays] = players;
    const aside = players[1];
    const roofed = players[2];
    expect(until(game, () => !!dragon.strike, 25)).not.toBeNull();
    const strike = dragon.strike!;
    expect(onDragonStrip(stays.pos, strike.from, strike.to)).toBe(true);

    // one next to the strip, and one on it with a roof over their head
    const side = v2.perp(strike.dir);
    v2.set(aside.pos, v2.add(stays.pos, v2.mul(side, DragonBreath.halfWidth + 4)));
    roof(aside, false);
    v2.set(roofed.pos, v2.add(stays.pos, v2.mul(strike.dir, 5)));

    // time to get off it: at least a second
    expect(until(game, () => stays.health < 100, 6)).toBeGreaterThan(1);
    expect(stays.frozen).toBe(true);
    // the same cold as the gun that is made of its head
    expect(stays.cold.chill).toBeGreaterThan(0.2);
    expect(until(game, () => !dragon.strike, 6)).not.toBeNull();
    expect(aside.health).toBe(100);
    expect(roofed.health).toBe(100);
    expect(dragon.phase).toBe(DragonPhase.Hunting);
});

test("a hut keeps the frost out, an open camp does not", () => {
    const game = createGame(TeamMode.Solo, "test_normal");
    const middle = v2.create(game.map.width / 2, game.map.height / 2);
    const inside = (type: string, off: Vec2) => {
        const pos = v2.add(middle, off);
        const building = game.map.genBuilding(type, pos, 0, 0)!;
        const { min, max } = building.zoomRegions.find((r) => r.zoomIn)!.zoomIn!;
        return game.playerBarn.addTestPlayer({ pos: v2.lerp(0.5, min, max) });
    };
    const camper = inside("prism_camp_01", v2.create(-50, 0));
    const guest = inside("prism_hut_01x", v2.create(50, 0));
    game.step(TICK);
    expect(camper.roofed).toBe(false);
    expect(guest.roofed).toBe(true);
});

test("its breath leaves ice, and the ice melts", () => {
    const { game, dragon } = setup(v2.create(0, 0));
    const before = game.map.iceSurfaces.length;
    expect(until(game, () => game.map.iceSurfaces.length > before + 4, 30)).not.toBeNull();
    expect(game.decalBarn.decals.some((d) => d.type === "decal_dragon_frost")).toBe(true);
    // no more of it
    dragon.phase = DragonPhase.Gone;
    expect(until(game, () => game.map.iceSurfaces.length === before, 14)).not.toBeNull();
});

/** empty a gun at its body, from underneath */
function shoot(game: Game, by: Player, shots: number) {
    const dragon = game.iceDragon;
    for (let i = 0; i < shots && dragon.flying; i++) {
        const at = dragonCircles(dragon.spine, dragon.height)[3].pos;
        const dir = v2.normalize(v2.sub(at, by.pos));
        game.bulletBarn.fireBullet(
            {
                bulletType: "bullet_ak47",
                gameSourceType: "ak47",
                damageType: DamageType.Player,
                damageMult: 1,
                playerId: by.__id,
                pos: v2.sub(at, v2.mul(dir, 8)),
                dir,
                layer: 0,
            } as Parameters<typeof game.bulletBarn.fireBullet>[0],
        );
        game.step(TICK);
        game.step(TICK);
        game.step(TICK);
    }
}

test("bullets bring it down, and the best loot lies where it ends up", () => {
    const { game, dragon, players } = setup(v2.create(0, 0));
    until(game, () => v2.distance(dragon.pos, players[0].pos) < 40, 10);
    const full = dragon.health;
    shoot(game, players[0], 4);
    expect(dragon.health).toBeLessThan(full);
    expect(dragon.flying).toBe(true);

    shoot(game, players[0], 400);
    expect(dragon.phase).toBe(DragonPhase.Falling);
    expect(dragon.slayer).toBe(players[0]);
    expect(dragon.message().slayerId).toBe(players[0].__id);

    const loot = game.lootBarn.loots.length;
    expect(until(game, () => dragon.phase === DragonPhase.Down, 3)).not.toBeNull();
    expect(dragon.height).toBe(0);
    expect(until(game, () => dragon.phase === DragonPhase.Gone, 4)).not.toBeNull();
    const dropped = game.lootBarn.loots.slice(loot).map((l) => l.type);
    expect(dropped.length).toBeGreaterThan(8);
    expect(dropped).toContain("8xscope");
    // always its own head
    expect(dropped.filter((type) => type === "frostmaw")).toHaveLength(1);
    const { width, height } = game.map;
    for (const l of game.lootBarn.loots.slice(loot)) {
        expect(l.pos.x).toBeGreaterThan(0);
        expect(l.pos.x).toBeLessThan(width);
        expect(l.pos.y).toBeGreaterThan(0);
        expect(l.pos.y).toBeLessThan(height);
    }
});

test("whoever shoots it down gets to see the crash", () => {
    for (let i = 0; i < 6; i++) {
        const { game, dragon, players } = setup(v2.create(0, 0));
        const [hunter] = players;
        // (over their head and on its way: as far as it can still carry it off)
        expect(until(game, () => v2.distance(dragon.pos, hunter.pos) < 24 + i, 20)).not.toBeNull();
        dragon.hit(9999, hunter);
        expect(until(game, () => dragon.phase === DragonPhase.Down, 4)).not.toBeNull();
        expect(v2.distance(dragon.pos, hunter.pos)).toBeLessThan(55);
        expect(hunter.zoom).toBeGreaterThan(45);
    }
});

test("hit on its way out it comes round again, and crashes on the screen of whoever hit it", () => {
    for (let i = 0; i < 6; i++) {
        const { game, dragon, players } = setup(v2.create(0, 0));
        const [hunter] = players;
        hunter.damage = () => {};
        // past them, close, as fast as it gets
        const passing = () => {
            const off = v2.sub(dragon.pos, hunter.pos);
            return dragon.speed > 32 && v2.length(off) > 16 && v2.length(off) < 32
                && v2.dot(off, dragon.vel) > 0.9 * v2.length(off) * dragon.speed;
        };
        expect(until(game, passing, 60)).not.toBeNull();
        dragon.hit(9999, hunter);
        expect(until(game, () => dragon.phase === DragonPhase.Gone, 8)).not.toBeNull();
        const off = v2.sub(dragon.pos, hunter.pos);
        // (what they see is wider than it is high)
        expect(Math.hypot(off.x, off.y * 1.7)).toBeLessThan(48);
    }
});

test("left alone it goes home after a while, and is on nobody's map any more", () => {
    const { game, dragon, players } = setup(v2.create(0, 0));
    for (const p of players) p.damage = () => {};
    expect(until(game, () => dragon.phase === DragonPhase.Leaving, 150)).not.toBeNull();
    expect(dragon.stats.attacks).toBeGreaterThan(3);
    expect(until(game, () => dragon.phase === DragonPhase.Gone, 40)).not.toBeNull();
    game.step(0.1);
    expect(game.mapIndicatorBarn.mapIndicators.filter((i) => i.type === "ice_dragon" && !i.dead)).toHaveLength(0);
    expect(dragon.stats.left).toBeGreaterThan(0);
});
