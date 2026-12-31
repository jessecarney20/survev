import { MapObjectDefs } from "../../../shared/defs/register.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { coldet } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Game } from "./game.ts";
import type { Obstacle } from "./objects/obstacle.ts";

//
// Where a bot goes when there is nobody to fight and nothing to pick up in sight. People go
// from house to house while they still need things, run for a supply drop, go and see who is
// shooting over there, and when the circle gets small they find something to stand behind.
//

/** somewhere worth going into */
interface House {
    id: number;
    /** a place inside to stand, one for each room */
    rooms: Vec2[];
}

/** the houses of a map, and what lies under their roofs */
export class Houses {
    private found: House[] | null = null;
    private readonly roofs = new Map<number, { pos: Vec2; roof: number }>();

    constructor(private readonly game: Game) {}

    get all() {
        return this.found ??= this.game.map.buildings.flatMap((b) => {
            if (!b.hasRoof || b.layer !== 0 || b.parentBuilding) return [];
            const rooms = b.zoomRegions.flatMap(({ zoomIn }) => {
                const spot = zoomIn && this.standIn(zoomIn.min, zoomIn.max);
                return spot ? [spot] : [];
            });
            return rooms.length ? [{ id: b.__id, rooms }] : [];
        });
    }

    /** a free spot in there, as close to the middle as possible */
    private standIn(min: Vec2, max: Vec2): Vec2 | null {
        const { nav } = this.game.botBarn;
        const mid = v2.mul(v2.add(min, max), 0.5);
        let best: Vec2 | null = null;
        let bestDist = Infinity;
        for (let x = 1; x < 8; x++) {
            for (let y = 1; y < 8; y++) {
                const at = v2.create(math.lerp(x / 8, min.x, max.x), math.lerp(y / 8, min.y, max.y));
                const dist = v2.distance(at, mid);
                if (dist >= bestDist || !nav.fits(at, 0)) continue;
                best = at;
                bestDist = dist;
            }
        }
        return best;
    }

    /** the house with its roof over this place (its id), 0 under the open sky */
    at(pos: Vec2): number {
        const circle = collider.createCircle(pos, 0.1);
        for (const obj of this.game.grid.intersectCollider(circle)) {
            if (obj.__type !== ObjectType.Building || !obj.hasRoof || obj.layer !== 0) continue;
            if (obj.zoomRegions.some(({ zoomIn }) => zoomIn && coldet.test(zoomIn, circle))) return obj.__id;
        }
        return 0;
    }

    /** the same for something that lies there (it hardly ever moves) */
    over(thing: { __id: number; pos: Vec2 }): number {
        const known = this.roofs.get(thing.__id);
        if (known && v2.distance(known.pos, thing.pos) < 1) return known.roof;
        const roof = this.at(thing.pos);
        this.roofs.set(thing.__id, { pos: v2.copy(thing.pos), roof });
        return roof;
    }
}

type Why = "house" | "drop" | "shots" | "hold" | "roam";

/** shots this long ago are still worth a look, for whoever is out for people */
const TRAIL = 25;

export class BotTravel {
    why: Why = "roam";
    /** the house they are going to */
    house = 0;
    private readonly been = new Set<number>();
    /** how long they stay where they are, looking round */
    private stay = 0;
    /** shots they went to see already */
    private wentTo = -99;

    constructor(private readonly bot: AiBot) {}

    /** something changed: get going */
    wake() {
        this.stay = 0;
    }

    /** the way to wherever they are going, every tick there is nothing better to do */
    go(dt: number): Vec2 {
        const { bot } = this;
        const { gas, map } = bot.game;
        const outside = v2.distance(bot.wanderPos, gas.posNew) > Math.max(6, gas.radNew);
        bot.doing = this.stay > 0 ? `stay (${this.why})` : `go (${this.why})`;
        if (this.stay > 0) {
            this.stay -= dt;
            if (this.stay > 0 && !outside && !this.tempted()) return bot.fidget(dt, bot.wanderPos);
            bot.pickWanderPos();
        }
        const desired = bot.goTo(bot.wanderPos, 2.5, 0);
        bot.wanderTicker -= dt;
        const noWay = bot.path.noWay(bot.wanderPos);
        if (noWay) bot.breakOpen(bot.findIce());
        if (v2.length(desired) < 3) {
            this.arrive();
        } else if (bot.wanderTicker <= 0 || noWay || (outside && map.width > 200) || this.tempted()) {
            if (this.house && noWay) this.been.add(this.house);
            bot.pickWanderPos();
        }
        return desired;
    }

    /** there: a look round, and what comes next */
    private arrive() {
        const { bot } = this;
        const { patience } = bot.manner;
        this.stay = {
            house: util.random(0.2, 1.4),
            drop: util.random(0.5, 2),
            shots: util.random(0.8, 3),
            hold: util.random(3, 7) + patience * 2.5,
            roam: util.random(-0.8, 0.8),
        }[this.why];
        if (this.house) this.been.add(this.house);
        this.house = 0;
        if (this.stay <= 0) bot.pickWanderPos();
    }

    /** somebody is shooting over there, and we feel like joining in */
    private tempted(): boolean {
        const { bot } = this;
        const { noise } = bot.senses;
        if (!noise || bot.clock - noise.at > 1 || bot.clock - this.wentTo < 14) return false;
        if (this.why === "drop" || !this.hunting()) return false;
        // (once for every racket: go, or let them)
        this.wentTo = bot.clock;
        return Math.random() < bot.aggression * bot.game.botBarn.pace;
    }

    /** armed, healthy and done with looting, or just that kind of person */
    private hunting(): boolean {
        const { bot } = this;
        const { pace } = bot.game.botBarn;
        return bot.guns().length > 0 && bot.player.health > 60 && pace > 0.75
            && (bot.clock > bot.lootUntil || bot.geared() || bot.hunter);
    }

    /** where to next */
    next() {
        const { bot } = this;
        const { gas } = bot.game;
        this.stay = 0;
        this.house = 0;
        const far = (at: Vec2) => v2.distance(at, bot.player.pos);
        const go = (why: Why, pos: Vec2) => {
            this.why = why;
            bot.wanderPos = v2.copy(pos);
            bot.wanderTicker = 5 + far(pos) / 5;
        };

        // the Ice Dragon came down not far from here
        const { wreck } = bot.dragon;
        if (wreck) return go("drop", wreck);
        const { noise } = bot.senses;
        if (noise && bot.clock - noise.at < 3 && this.wentTo === bot.clock) return go("shots", noise.pos);
        const drop = this.supplyDrop();
        if (drop) return go("drop", drop);
        // whoever is out for people goes where the last shots came from
        const trail = noise && noise.at > this.wentTo && bot.clock - noise.at < TRAIL;
        if (trail && bot.hunter && this.hunting() && v2.distance(noise.pos, gas.posNew) < gas.radNew) {
            this.wentTo = bot.clock;
            return go("shots", noise.pos);
        }

        // the last few minutes: something to stand behind, not far from the middle. The bold ones
        // go looking for whoever is left (without a gun they go on looking for one instead)
        const small = gas.radNew < (bot.guns().length ? 60 : 30);
        if (small || (bot.lateGame() && bot.guns().length)) {
            const hold = Math.random() < 0.85 - bot.aggression * 0.6 ? this.corner() : null;
            if (hold) return go("hold", hold);
            return go("roam", v2.add(gas.posNew, v2.randomUnit(gas.radNew * 0.75 * Math.sqrt(Math.random()))));
        }
        const house = this.nextHouse();
        if (house) {
            go("house", util.randomItem(house.rooms));
            this.house = house.id;
            return;
        }
        go("roam", this.somewhere());
    }

    /** somebody with a gun is there and we have none: a house on the other side */
    flee(from: Vec2) {
        const { bot } = this;
        const away = v2.normalizeSafe(v2.sub(bot.player.pos, from), v2.randomUnit());
        const house = this.nextHouse(away);
        this.stay = 0;
        this.why = "house";
        this.house = house?.id ?? 0;
        bot.wanderPos = house ? v2.copy(util.randomItem(house.rooms)) : v2.add(bot.player.pos, v2.mul(away, 30));
        bot.wanderTicker = 12;
    }

    /** the closest house they have not been to, one that is not full of others */
    private nextHouse(way?: Vec2): House | null {
        const { bot } = this;
        const { botBarn, gas } = bot.game;
        const p = bot.player;
        const needs = !bot.geared() || bot.guns().length < 2;
        if (!needs && Math.random() < 0.35) return null;
        let best: House | null = null;
        let bestCost = Infinity;
        for (const house of botBarn.houses.all) {
            const [at] = house.rooms;
            const dist = v2.distance(at, p.pos);
            if (dist > 130 || this.been.has(house.id) || house.id === botBarn.houses.over(p)) continue;
            if (v2.distance(at, gas.posNew) > gas.radNew * 0.95) continue;
            if (way && v2.dot(v2.normalizeSafe(v2.sub(at, p.pos)), way) < 0.3) continue;
            const others = botBarn.bots.filter((b) => b !== bot && !b.player.dead && b.travel.house === house.id);
            const cost = dist * util.random(0.7, 1.4) + others.length * 35;
            if (cost >= bestCost) continue;
            best = house;
            bestCost = cost;
        }
        return best;
    }

    /** how far they go for a supply drop. Everybody wants the legendary one */
    private worthTheRun(type: string, pos: Vec2) {
        const { bot } = this;
        const { game, player: p } = bot;
        const dist = v2.distance(pos, p.pos);
        if (type === "prism_airdrop_legendary") return dist < 90 + bot.aggression * 60;
        return dist < 40 + bot.aggression * 50 && p.health > 50 && bot.guns().length > 0
            && v2.distance(pos, game.gas.posNew) < game.gas.radNew;
    }

    /** a supply drop on its way down: be there when it lands */
    private supplyDrop(): Vec2 | null {
        for (const { obstacleType, pos } of this.bot.game.airdropBarn.airdrops) {
            // (next to it, not underneath)
            if (this.worthTheRun(obstacleType, pos)) return v2.add(pos, v2.randomUnit(6));
        }
        return null;
    }

    /** one that is down and still closed */
    closedDrop(): Obstacle | null {
        const { game, player: p } = this.bot;
        for (const crate of game.airdropBarn.crates) {
            if (crate.dead || !crate.button?.canUse || !util.sameLayer(crate.layer, p.layer)) continue;
            if (this.worthTheRun(crate.type, crate.pos)) return crate;
        }
        return null;
    }

    /** something to stand behind in the next circle, with a view of the rest of it */
    private corner(): Vec2 | null {
        const { bot } = this;
        const { game, player: p } = bot;
        const { gas } = game;
        const rad = Math.min(gas.radNew * 0.8, 45);
        // (whatever is around the way to the middle)
        const way = v2.sub(gas.posNew, p.pos);
        const inside = v2.length(way) < gas.radNew * 0.8;
        const around = inside ? p.pos : v2.add(p.pos, v2.mul(way, 1 - (gas.radNew * 0.6) / v2.length(way)));
        let best: Vec2 | null = null;
        let bestScore = -Infinity;
        for (const obj of game.grid.intersectCollider(collider.createCircle(around, rad))) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !obj.collidable || obj.layer !== 0) continue;
            if (obj.isDoor || obj.isWall || MapObjectDefs.typeToDef(obj.type, "obstacle").explosion) continue;
            const box = collider.toAabb(obj.collider);
            const size = v2.mul(v2.sub(box.max, box.min), 0.5);
            if (Math.max(size.x, size.y) < 1) continue;
            const mid = v2.add(box.min, size);
            // on the side away from the middle, where the others come from
            const out = v2.normalizeSafe(v2.sub(mid, gas.posNew), v2.randomUnit());
            const at = v2.add(mid, v2.mul(out, Math.abs(out.x) * size.x + Math.abs(out.y) * size.y + 1.4));
            const off = v2.distance(at, gas.posNew);
            if (off > gas.radNew * 0.9) continue;
            const score = util.random(0, 12) + Math.min(size.x + size.y, 6) - v2.distance(at, p.pos) * 0.35;
            if (score <= bestScore || !game.botBarn.nav.canStand(at, 0)) continue;
            best = at;
            bestScore = score;
        }
        return best;
    }

    /** anywhere around here, inside the next circle */
    private somewhere(): Vec2 {
        const { game, player: p } = this.bot;
        const { gas, map } = game;
        for (let i = 0; i < 8; i++) {
            const pos = v2.add(p.pos, v2.randomUnit(util.random(20, 60)));
            const onMap = pos.x > map.shoreInset && pos.y > map.shoreInset && pos.x < map.width - map.shoreInset
                && pos.y < map.height - map.shoreInset && game.botBarn.nav.canStand(pos, 0);
            if (onMap && v2.distance(pos, gas.posNew) < gas.radNew * 0.8) return pos;
        }
        return v2.add(gas.posNew, v2.randomUnit(gas.radNew * 0.5 * Math.sqrt(Math.random())));
    }
}
