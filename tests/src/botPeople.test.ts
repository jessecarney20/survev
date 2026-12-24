import { beforeEach, describe, expect, test } from "vitest";
import type { AiBot } from "../../server/src/game/botBarn.ts";
import { KEYS } from "../../server/src/game/botHands.ts";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { clearShot, onScreen } from "../../server/src/game/sight.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { math } from "../../shared/utils/math.ts";
import { util } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

const HOME = v2.create(128, 128);
const GUN = GameConfig.WeaponSlot.Primary;

let game: Game;
beforeEach(() => {
    game = createGame(TeamMode.Solo, "test_normal");
});

function put(player: Player, pos: Vec2) {
    v2.set(player.pos, pos);
    game.grid.updateObject(player);
}

/** a bot on the ground at HOME, with a keyboard, and this good */
function addBot({ skill = 0.6, phone = false, gun = "" } = {}) {
    game.botBarn.addBot(game.botBarn.bots.length);
    const bot = game.botBarn.bots[game.botBarn.bots.length - 1];
    game.step(0.1);
    bot.drop = null;
    bot.player.dropState = 0;
    bot.skill = skill;
    bot.hands.phone = phone;
    bot.player.scopeZoomRadius = GameConfig.scopeZoomRadius.desktop;
    put(bot.player, HOME);
    if (gun) arm(bot.player, gun);
    return bot;
}

function arm(player: Player, gun = "mp5") {
    player.weaponManager.setWeapon(GUN, gun, 30);
    player.weaponManager.setCurWeapIndex(GUN);
    player.invManager.set("9mm", 90);
}

const enemy = (x: number, y: number) => game.playerBarn.addTestPlayer({ pos: v2.add(HOME, v2.create(x, y)) });
const angle = (v: Vec2) => Math.atan2(v.y, v.x);
const between = (a: Vec2, b: Vec2) => Math.abs(math.angleDiff(angle(a), angle(b)));
/** let its clock run without the rest of the match */
function wait(bot: AiBot, seconds: number, each: () => void) {
    for (let t = 0; t < seconds; t += 0.05) {
        bot.clock += 0.05;
        game.botBarn.time += 0.05;
        each();
    }
}

describe("hands", () => {
    test("a keyboard knows eight directions, and they take one that roughly leads there", () => {
        const { hands, ...bot } = addBot();
        expect(bot).toBeDefined();
        for (let i = 0; i < 200; i++) {
            const want = v2.randomUnit();
            const dir = hands.keys(want, () => true);
            expect(KEYS).toContain(dir);
            expect(between(dir, want)).toBeLessThan(Math.PI / 8 + 0.46);
        }
    });

    test("a key stays down when the way there wobbles", () => {
        const bot = addBot();
        // right between two of them
        const border = Math.PI / 8;
        let changes = 0;
        let last: Vec2 | null = null;
        wait(bot, 5, () => {
            const a = border + util.random(-0.12, 0.12);
            const dir = bot.hands.keys(v2.create(Math.cos(a), Math.sin(a)), () => true);
            if (last && dir !== last) changes++;
            last = dir;
        });
        expect(changes).toBe(0);
    });

    test("where one key runs into a wall they use the one next to it", () => {
        const { hands } = addBot();
        const free = (dir: Vec2) => dir !== KEYS[0];
        const dir = hands.keys(v2.create(1, 0.1), free);
        expect(KEYS).toContain(dir);
        expect(dir).not.toBe(KEYS[0]);
    });

    test("a thumb on a phone goes any way it likes", () => {
        const { hands } = addBot({ phone: true });
        const want = v2.normalize(v2.create(3, 1));
        expect(hands.keys(want, () => true)).toBe(want);
    });

    test("the cursor needs a moment to get to the other side, less with a good hand", () => {
        const time = (skill: number) => {
            const { hands } = addBot({ skill });
            hands.cursor = v2.create(-8, 0);
            const there = v2.add(HOME, v2.create(8, 1));
            for (let t = 0; t < 2; t += 1 / 60) {
                hands.point(1 / 60, there);
                if (hands.off < 0.05) return t;
            }
            return Infinity;
        };
        const [sharp, shaky] = [time(1), time(0.1)];
        expect(sharp).toBeGreaterThan(0.04);
        expect(shaky).toBeGreaterThan(sharp * 1.5);
        expect(shaky).toBeLessThan(0.8);
    });

    test("whoever dodges is harder to hit than whoever stands still", () => {
        const miss = (skill: number, dodges: boolean) => {
            const bot = addBot({ skill });
            const foe = enemy(16, 0);
            let sum = 0;
            let way = 1;
            for (let i = 0; i < 1200; i++) {
                const dt = 1 / 60;
                bot.clock += dt;
                if (dodges) {
                    if (i % 24 === 0) way = -way;
                    v2.set(foe.moveVel, v2.create(0, 12 * way));
                    put(foe, v2.add(foe.pos, v2.mul(foe.moveVel, dt)));
                }
                bot.hands.aim(dt, foe, 90, true);
                if (i > 60) sum += between(bot.hands.dir, v2.sub(foe.pos, HOME));
            }
            return sum / 1140;
        };
        for (const skill of [0.2, 0.9]) expect(miss(skill, true)).toBeGreaterThan(miss(skill, false) * 1.5);
        expect(miss(0.9, true)).toBeLessThan(miss(0.2, true));
        // (a good hand on somebody who does not move hits them: they are one unit wide each way)
        expect(miss(0.9, false)).toBeLessThan(Math.atan2(1, 16));
    });

    test("the body does not turn with every step", () => {
        const bot = addBot();
        const { hands } = bot;
        let same = 0;
        const walk = v2.create(1, 0);
        for (let i = 0; i < 3600; i++) {
            bot.clock += 1 / 60;
            // (now this way, now that way)
            if (i % 40 === 0) v2.set(walk, KEYS[util.randomInt(0, 7)]);
            hands.rest(1 / 60, walk);
            if (between(hands.dir, walk) < 0.09) same++;
        }
        expect(same / 3600).toBeLessThan(0.5);
    });
});

describe("eyes and ears", () => {
    const notices = (bot: AiBot, seconds = 3) => {
        let seen: Player[] = [];
        wait(bot, seconds, () => seen = bot.senses.look(null).map((c) => c.player));
        return seen;
    };

    test("they see what is on their screen, and nothing else", () => {
        const bot = addBot();
        const { zoom } = bot.player;
        const [near, right, above] = [enemy(6, 3), enemy(zoom + 1, 0), enemy(0, (zoom * 9) / 16 + 1)];
        expect(onScreen(bot.player, near.pos)).toBe(true);
        const seen = notices(bot);
        expect(seen).toContain(near);
        expect(seen).not.toContain(right);
        expect(seen).not.toContain(above);
    });

    test("it takes a moment to notice somebody", () => {
        const bot = addBot();
        const foe = enemy(14, 0);
        expect(bot.senses.look(null)).toEqual([]);
        expect(notices(bot)).toEqual([foe]);
    });

    test("a rock hides nobody from somebody who looks from above, but it stops a bullet", () => {
        const bot = addBot();
        game.map.genObstacle("stone_01", v2.add(HOME, v2.create(8, 0)));
        const foe = enemy(16, 0);
        expect(notices(bot)).toEqual([foe]);
        expect(bot.senses.of(foe)!.clear).toBe(false);
        expect(clearShot(game, HOME, foe.pos, 0)).toBe(false);
        expect(clearShot(game, HOME, v2.add(HOME, v2.create(0, 16)), 0)).toBe(true);
    });

    test("a bush does hide people, until they stand next to it... or shoot", () => {
        const bot = addBot();
        const foe = enemy(14, 0);
        game.map.genObstacle("bush_01", foe.pos);
        expect(notices(bot)).toEqual([]);
        game.botBarn.heardShot(foe);
        expect(bot.senses.look(null)).toBeDefined();
        const seen = [];
        wait(bot, 1, () => {
            game.botBarn.heardShot(foe);
            seen.push(...bot.senses.look(null));
        });
        expect(seen.length).toBeGreaterThan(0);
    });

    test("a roof hides whoever is under it from the ones outside", () => {
        const bot = addBot();
        const foe = enemy(16, 0);
        foe.roofed = true;
        expect(notices(bot)).toEqual([]);
        // both in the same place: no roof in the way
        bot.player.roofed = true;
        put(foe, v2.add(HOME, v2.create(8, 0)));
        expect(notices(bot)).toEqual([foe]);
    });

    test("shots are heard from further than they see, and only roughly where", () => {
        const bot = addBot();
        const foe = enemy(0, 55);
        const { senses } = bot;
        senses.listen();
        expect(senses.noise).toBeNull();
        game.botBarn.heardShot(foe);
        senses.listen();
        expect(senses.noise).not.toBeNull();
        const off = v2.distance(senses.noise!.pos, foe.pos);
        expect(off).toBeGreaterThan(0);
        expect(off).toBeLessThan(12);
        // too far away, and nothing keeps ringing in their ears for long
        wait(bot, 13, () => senses.listen());
        expect(senses.noise).toBeNull();
        put(foe, v2.add(HOME, v2.create(0, 100)));
        game.botBarn.heardShot(foe);
        senses.listen();
        expect(senses.noise).toBeNull();
    });
});

describe("in a fight", () => {
    /** a fight in the open against somebody who stands there: what the bot does all the time */
    function fight(health: number, thing = "") {
        const bot = addBot({ gun: "mp5" });
        if (thing) game.map.genObstacle(thing, v2.add(HOME, v2.create(-6, 0)));
        const foe = enemy(9, 0);
        arm(foe);
        const count = { still: 0, hidden: 0, all: 0, ways: new Set<number>() };
        // (that gets their attention)
        const { Player } = GameConfig.DamageType;
        bot.player.damage({ amount: 1, damageType: Player, dir: v2.create(-1, 0), source: foe });
        for (let i = 0; i < 100; i++) {
            foe.health = 100;
            bot.player.health = health;
            bot.player.weapons[GUN].ammo = 30;
            bot.player.invManager.set("bandage", 0);
            game.step(0.1);
            if (bot.target !== foe || i < 10) continue;
            count.all++;
            const speed = v2.length(bot.player.moveVel);
            if (speed < 1) count.still++;
            else count.ways.add(Math.round((angle(bot.player.moveVel) / Math.PI) * 180));
            if (!clearShot(game, bot.player.pos, foe.pos, 0)) count.hidden++;
        }
        return count;
    }

    test("nobody stands still in the open", () => {
        const { still, all, ways } = fight(100);
        expect(all).toBeGreaterThan(50);
        expect(still / all).toBeLessThan(0.2);
        expect(ways.size).toBeGreaterThan(3);
        // (all of them ways one can walk with a keyboard)
        for (const way of ways) expect(Math.abs(way % 45)).toBe(0);
    });

    test("whoever is badly hurt gets behind something", () => {
        const { hidden, all } = fight(20, "stone_01");
        expect(all).toBeGreaterThan(30);
        expect(hidden / all).toBeGreaterThan(0.5);
    });
});

describe("where they go", () => {
    test("into the next house, and then into another one", () => {
        const places = [v2.create(30, 0), v2.create(-35, 40)];
        for (const at of places) game.map.genBuilding("house_red_01", v2.add(HOME, at), 0, 0);
        const bot = addBot();
        // (enough others left)
        bot.lateGame = () => false;
        const { houses } = game.botBarn;
        expect(houses.all).toHaveLength(2);
        const been = new Set<number>();
        for (let i = 0; i < 900 && been.size < 2; i++) {
            game.step(0.1);
            const house = houses.at(bot.player.pos);
            if (house) been.add(house);
        }
        expect(been.size).toBe(2);
    });

    test("toward shots, when they are up for it", () => {
        const bot = addBot({ gun: "mp5" });
        bot.aggression = 1;
        bot.lootUntil = 0;
        const foe = enemy(0, 60);
        let near = Infinity;
        for (let i = 0; i < 120 && near > 25; i++) {
            bot.player.health = 100;
            if (i % 5 === 0) game.botBarn.heardShot(foe);
            game.step(0.1);
            near = Math.min(near, v2.distance(bot.player.pos, foe.pos));
        }
        expect(near).toBeLessThan(26);
    });

    test("away from somebody with a gun, when they have none", () => {
        const bot = addBot();
        const foe = enemy(9, 0);
        arm(foe);
        game.step(3);
        expect(v2.distance(bot.player.pos, foe.pos)).toBeGreaterThan(20);
    });
});
