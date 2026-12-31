import { describe, expect, test } from "vitest";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import type { Vehicle } from "../../server/src/game/objects/vehicle.ts";
import { ballFlight, turretPos } from "../../shared/defs/gameObjects/vehicleDefs.ts";
import { DamageType, GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { InputMsg } from "../../shared/net/inputMsg.ts";
import { math } from "../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

/** Game.step goes in tenths of a second */
const TICK = 0.1;
const START = v2.create(110, 128);

/** a Snowcat facing right with someone at the cannon */
function crewed(mode = TeamMode.Solo) {
    const game = createGame(mode, "test_normal");
    const driver = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
    const cat = game.vehicleBarn.addVehicle("snowcat", v2.copy(START), 0);
    game.step(TICK);
    expect(cat.mount(driver)).toBe(true);
    game.step(TICK);
    return { game, driver, cat };
}

/** the mouse of someone at the cannon, on a place in the world */
function aimAt(player: Player, at: Vec2, extra: Partial<InputMsg> = {}) {
    const msg = Object.assign(new InputMsg(), extra);
    const to = v2.sub(at, player.pos);
    msg.toMouseDir = v2.normalize(to);
    msg.toMouseLen = Math.min(v2.length(to), 64);
    player.handleInput(msg);
}

function until(game: Game, done: () => boolean, seconds: number) {
    let t = 0;
    for (; t < seconds && !done(); t += TICK) game.step(TICK);
    return done();
}

/** aims there until the cannon points at it and is loaded, then fires once */
function shootAt(game: Game, cat: Vehicle, at: Vec2) {
    const driver = cat.driver!;
    const shots = cat.shotSeq;
    const ready = until(game, () => {
        aimAt(driver, at);
        const to = v2.sub(at, turretPos(cat.def, cat.pos, cat.heading));
        return cat.reload <= 0 && Math.abs(math.angleDiff(cat.turret!, Math.atan2(to.y, to.x))) < 0.01;
    }, 6);
    expect(ready).toBe(true);
    aimAt(driver, at, { shootStart: true });
    game.step(TICK);
    expect(cat.shotSeq).toBe((shots + 1) % 8);
}

describe("getting on", () => {
    test("one drives, three teammates stand on the deck, and that is all it carries", () => {
        const { game, driver, cat } = crewed(TeamMode.Squad);
        const group = driver.group!;
        const mates = [1, 2, 3].map(() => game.playerBarn.addTestPlayer({ group, pos: v2.copy(START) }));
        expect(driver.vehicle).toBe(cat);
        for (const mate of mates) expect(cat.mount(mate)).toBe(true);
        expect(cat.aboard).toEqual([driver, ...mates]);
        for (const p of cat.aboard) expect(cat.carries(p.__id)).toBe(true);
        const fifth = game.playerBarn.addTestPlayer({ group, pos: v2.copy(START) });
        expect(cat.mount(fifth)).toBe(false);

        // everybody has a place of their own, behind the one at the cannon
        game.step(TICK);
        for (const [i, mate] of mates.entries()) {
            expect(v2.dot(v2.sub(mate.pos, driver.pos), cat.dir)).toBeLessThan(-1);
            for (const other of mates.slice(i + 1)) expect(v2.distance(mate.pos, other.pos)).toBeGreaterThan(1.7);
        }
    });

    test("nobody rides along with the enemy", () => {
        const { game, cat } = crewed();
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(0, 4)) });
        game.step(TICK);
        expect(game.vehicleBarn.rideableBy(enemy)).toBeUndefined();
        expect(cat.mount(enemy)).toBe(false);
        // once the driver is off it is anybody's
        cat.dismount(cat.driver!);
        expect(game.vehicleBarn.rideableBy(enemy)).toBe(cat);
    });

    test("a mate on the deck takes the wheel when they get off and on again", () => {
        const { game, driver, cat } = crewed(TeamMode.Duo);
        const mate = game.playerBarn.addTestPlayer({ group: driver.group!, pos: v2.copy(START) });
        cat.mount(mate);
        cat.dismount(driver);
        expect(cat.driver).toBeNull();
        expect(mate.vehicle).toBe(cat);
        cat.dismount(mate);
        game.step(TICK);
        game.vehicleBarn.rideableBy(mate)!.mount(mate);
        expect(cat.driver).toBe(mate);
    });

    test("getting off puts you beside it, on open ground", () => {
        const { game, driver, cat } = crewed();
        // walls on both sides
        for (const side of [-1, 1]) {
            game.map.genObstacle("brick_wall_ext_15", v2.add(START, v2.create(0, side * 4.6)), 0, 1);
        }
        cat.dismount(driver);
        expect(driver.vehicle).toBeNull();
        expect(cat.distanceTo(driver.pos)).toBeGreaterThan(driver.rad - 0.1);
        // so behind it, not in a wall
        expect(Math.abs(driver.pos.y - START.y)).toBeLessThan(1);
    });
});

describe("the cannon", () => {
    test("the ball comes down where the driver aims, near and far", () => {
        for (const off of [v2.create(12, 4), v2.create(-6, 24), v2.create(-20, -30)]) {
            const { game, cat } = crewed();
            const at = v2.add(turretPos(cat.def, cat.pos, cat.heading), off);
            shootAt(game, cat, at);
            const ball = game.projectileBarn.projectiles.find((p) => p.type === "snowcat_ball")!;
            expect(ball).toBeDefined();
            const bursts: Vec2[] = [];
            const add = game.explosionBarn.addExplosion.bind(game.explosionBarn);
            game.explosionBarn.addExplosion = (type, pos, ...rest) => {
                if (type === "explosion_snowcat_ball") bursts.push(v2.copy(pos));
                add(type, pos, ...rest);
            };
            game.step(ballFlight(v2.length(off)) + 0.3);
            expect(bursts).toHaveLength(1);
            expect(v2.distance(bursts[0], at)).toBeLessThan(2);
        }
    });

    test("it hurts, freezes and throws whoever stands there, and not its own driver", () => {
        const { game, driver, cat } = crewed();
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(20, 0)) });
        game.step(TICK);
        shootAt(game, cat, v2.add(enemy.pos, v2.create(-2.5, 0)));
        const before = v2.copy(enemy.pos);
        expect(until(game, () => enemy.health < 100, 2)).toBe(true);
        expect(enemy.health).toBeLessThan(80);
        expect(enemy.health).toBeGreaterThan(40);
        expect(enemy.frozen).toBe(true);
        game.step(0.5);
        // away from where it came down
        expect(enemy.pos.x - before.x).toBeGreaterThan(3);
        expect(driver.health).toBe(100);
        expect(cat.healthT).toBe(1);
    });

    test("out at the rim of the burst one is hurt but not frozen", () => {
        const { game, cat } = crewed();
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(20, 0)) });
        game.step(TICK);
        shootAt(game, cat, v2.add(enemy.pos, v2.create(-6, 0)));
        expect(until(game, () => enemy.health < 100, 2)).toBe(true);
        expect(enemy.health).toBeGreaterThan(80);
        expect(enemy.frozen).toBe(false);
    });

    test("being run over hurts badly, but does not kill anyone who is well", () => {
        const { game, driver, cat } = crewed();
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(30, 0)) });
        const drive = () => {
            const msg = new InputMsg();
            msg.moveRight = true;
            driver.handleInput(msg);
            return enemy.health < 100;
        };
        expect(until(game, drive, 5)).toBe(true);
        expect(cat.speed).toBeGreaterThan(10);
        expect(enemy.health).toBeLessThan(75);
        expect(enemy.health).toBeGreaterThan(45);
        game.step(1);
        expect(enemy.dead).toBe(false);
    });

    test("it takes its time to load, but a click just before still counts", () => {
        const { game, driver, cat } = crewed();
        const at = v2.add(START, v2.create(25, 0));
        shootAt(game, cat, at);
        const { shotSeq } = cat;
        // holding the button down does not make it any faster
        for (let t = 0; t < cat.def.turret!.reload - 0.35; t += TICK) {
            aimAt(driver, at, { shootHold: true });
            game.step(TICK);
        }
        expect(cat.shotSeq).toBe(shotSeq);
        aimAt(driver, at);
        expect(cat.reload).toBeGreaterThan(0.05);
        expect(cat.reload).toBeLessThan(0.3);
        aimAt(driver, at, { shootStart: true });
        game.step(TICK);
        aimAt(driver, at);
        game.step(0.3);
        expect(cat.shotSeq).toBe(shotSeq + 1);
    });

    test("the driver's own guns stay on their back, and work again on foot", () => {
        const { game, driver, cat } = crewed();
        const gun = GameConfig.WeaponSlot.Primary;
        driver.weaponManager.setWeapon(gun, "mosin", 5);
        driver.weaponManager.setCurWeapIndex(gun);
        for (let i = 0; i < 15; i++) {
            aimAt(driver, v2.add(START, v2.create(0, 30)), { shootStart: true, shootHold: true });
            game.step(TICK);
        }
        expect(driver.weapons[gun].ammo).toBe(5);
        expect(cat.shotSeq).toBeGreaterThan(0);
        cat.dismount(driver);
        game.step(TICK);
        aimAt(driver, v2.add(START, v2.create(0, 30)), { shootStart: true, shootHold: true });
        game.step(TICK);
        expect(driver.weapons[gun].ammo).toBe(4);
    });
});

describe("armour", () => {
    /** a rifle bullet flying straight at someone */
    function shoot(game: Game, by: Player, at: Vec2) {
        game.bulletBarn.fireBullet({
            playerId: by.__id,
            bulletType: "bullet_mosin",
            gameSourceType: "mosin",
            damageType: DamageType.Player,
            pos: v2.copy(by.pos),
            dir: v2.normalize(v2.sub(at, by.pos)),
            layer: 0,
            damageMult: 1,
            shotFx: false,
            shotOffhand: false,
            lastShot: false,
        });
        game.step(0.4);
    }

    test("the driver is behind it, the people on the deck are not", () => {
        const { game, driver, cat } = crewed(TeamMode.Duo);
        const mate = game.playerBarn.addTestPlayer({ group: driver.group!, pos: v2.copy(START) });
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(-4, 24)) });
        cat.mount(mate);
        game.step(TICK);
        shoot(game, enemy, driver.pos);
        expect(driver.health).toBe(100);
        expect(cat.healthT).toBeLessThan(1);
        const { health } = cat;
        shoot(game, enemy, mate.pos);
        expect(mate.health).toBeLessThan(60);
        expect(cat.health).toBe(health);
    });

    test("blasts hurt the machine, not the driver; on foot they hurt you", () => {
        const { game, driver, cat } = crewed();
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(60, 0)) });
        const blast = () => {
            game.explosionBarn.addExplosion("explosion_frag", v2.add(cat.pos, v2.create(0, 4)), 0, {
                source: enemy,
                damageType: DamageType.Player,
                gameSourceType: "frag",
            });
            game.step(TICK);
        };
        blast();
        expect(driver.health).toBe(100);
        expect(cat.health).toBeLessThan(cat.def.health - 60);
        cat.dismount(driver);
        driver.pos = v2.add(cat.pos, v2.create(0, 6));
        game.grid.updateObject(driver);
        blast();
        expect(driver.health).toBeLessThan(60);
    });

    test("shot to pieces it burns, blows up, and throws everyone off", () => {
        const { game, driver, cat } = crewed(TeamMode.Duo);
        const mate = game.playerBarn.addTestPlayer({ group: driver.group!, pos: v2.copy(START) });
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(0, 40)) });
        cat.mount(mate);
        const hit = (amount: number) =>
            cat.damage({ amount, damageType: DamageType.Player, source: enemy, dir: v2.create(0, 1) });
        hit((cat.def.health * 0.88) / cat.def.armor);
        game.step(TICK);
        expect(cat.dead).toBe(false);
        // on fire: it is only a matter of time
        expect(until(game, () => cat.dead, 6)).toBe(true);
        expect(driver.vehicle).toBeNull();
        expect(mate.vehicle).toBeNull();
        expect(cat.aboard).toEqual([]);
        expect(driver.health).toBeLessThan(100);
        expect(game.mapIndicatorBarn.mapIndicators.filter((i) => i.type === "snowcat" && !i.dead)).toHaveLength(0);
    });
});

describe("on its belts", () => {
    /** the stick held that way */
    function drive(game: Game, driver: Player, dir: Vec2, seconds: number) {
        for (let t = 0; t < seconds; t += TICK) {
            const msg = new InputMsg();
            msg.touchMoveActive = true;
            msg.touchMoveDir = v2.normalize(dir);
            msg.touchMoveLen = 255;
            driver.isMobile = true;
            driver.handleInput(msg);
            game.step(TICK);
        }
    }

    test("it turns round where it stands", () => {
        const { game, driver, cat } = crewed();
        drive(game, driver, v2.create(-1, 0.05), 1.4);
        expect(v2.distance(cat.pos, START)).toBeLessThan(2.5);
        expect(Math.cos(cat.heading)).toBeLessThan(-0.2);
        drive(game, driver, v2.create(-1, 0), 2.5);
        expect(cat.pos.x).toBeLessThan(START.x - 10);
    });

    test("it goes over trees and through crates, and stops at what does not break", () => {
        const { game, driver, cat } = crewed();
        const tree = game.map.genObstacle("tree_01", v2.add(START, v2.create(13, 0.5)));
        const crate = game.map.genObstacle("crate_01", v2.add(START, v2.create(24, -1)));
        const wall = game.map.genObstacle("brick_wall_ext_15", v2.add(START, v2.create(50, 0)));
        expect(wall.destructible).toBe(false);
        drive(game, driver, v2.create(1, 0), 6);
        expect(tree.dead).toBe(true);
        expect(crate.dead).toBe(true);
        expect(cat.pos.x).toBeGreaterThan(START.x + 30);
        expect(cat.pos.x).toBeLessThan(wall.pos.x - 5);
        expect(cat.healthT).toBeGreaterThan(0.8);
    });

    test("from a standstill it grinds through a tree it leans on", () => {
        const { game, driver, cat } = crewed();
        const tree = game.map.genObstacle("tree_01", v2.add(START, v2.create(cat.def.reach + 1.3, 0)));
        drive(game, driver, v2.create(1, 0), 3);
        expect(tree.dead).toBe(true);
    });

    test("it shoves a snowmobile aside and hardly feels it", () => {
        const { game, driver, cat } = crewed();
        const sled = game.vehicleBarn.addVehicle("snowmobile", v2.add(START, v2.create(16, 0)), Math.PI / 2);
        drive(game, driver, v2.create(1, 0), 3);
        expect(sled.pos.x).toBeGreaterThan(START.x + 20);
        expect(sled.healthT).toBeLessThan(1);
        expect(cat.healthT).toBeGreaterThan(0.93);
        expect(cat.speed).toBeGreaterThan(8);
    });
});

test("where it stands shows on everybody's map, and whether someone is in it", () => {
    const game = createGame(TeamMode.Solo, "test_normal");
    const cat = game.vehicleBarn.addVehicle("snowcat", v2.copy(START), 0);
    const mark = game.mapIndicatorBarn.mapIndicators.find((i) => i.type === "snowcat")!;
    expect(mark.pos).toEqual(START);
    expect(mark.equipped).toBe(false);
    const driver = game.playerBarn.addTestPlayer({ pos: v2.copy(START) });
    game.step(TICK);
    cat.mount(driver);
    expect(mark.equipped).toBe(true);
    // snowmobiles are nobody's business
    game.vehicleBarn.addVehicle("snowmobile", v2.create(60, 60), 0);
    expect(game.mapIndicatorBarn.mapIndicators).toHaveLength(1);
});

describe("bots", () => {
    function botNear(off: Vec2) {
        const game = createGame(TeamMode.Solo, "test_normal");
        game.botBarn.addBot(0);
        const bot = game.botBarn.bots[0];
        game.step(TICK);
        bot.drop = null;
        bot.player.dropState = 0;
        bot.player.pos = v2.add(START, off);
        game.grid.updateObject(bot.player);
        const cat = game.vehicleBarn.addVehicle("snowcat", v2.copy(START), 0);
        return { game, bot, cat };
    }

    test("one walks to a Snowcat and drives it", () => {
        const { game, bot, cat } = botNear(v2.create(-24, 10));
        // (nobody else in sight, and the zone is no worry; it looks round before it has strolled off)
        Object.assign(bot.rider, { nextLook: 0 });
        expect(until(game, () => cat.driver === bot.player, 25)).toBe(true);
    });

    test("a good one at the cannon hits somebody walking about", () => {
        const { game, bot, cat } = botNear(v2.create(0, 0));
        // (a beginner aims at where they are, not at where they will be)
        bot.skill = 0.9;
        cat.mount(bot.player);
        const enemy = game.playerBarn.addTestPlayer({ pos: v2.add(START, v2.create(26, -12)) });
        const hit = until(game, () => {
            // (to and fro in front of it: they don't see further than 36)
            const { x, y } = v2.sub(enemy.pos, bot.player.pos);
            const msg = new InputMsg();
            msg.moveUp = y < -10 || (enemy.moveVel.y > 0 && y < 10);
            msg.moveDown = !msg.moveUp;
            msg.moveRight = x < 18;
            msg.moveLeft = x > 28;
            enemy.handleInput(msg);
            return enemy.health < 100;
        }, 20);
        expect(hit).toBe(true);
        expect(cat.shotSeq).toBeGreaterThan(0);
        expect(bot.player.health).toBe(100);
    });
});
