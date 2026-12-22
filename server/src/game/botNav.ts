import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { type AABB, type Circle, coldet, type Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Game } from "./game.ts";
import type { Obstacle } from "./objects/obstacle.ts";
import { GEYSER_THROW } from "./objects/player.ts";

//
// How bots find their way: out of the door, round the fence, down the stairs.
//
// BotNav cuts the map into small cells, on two floors (the ground and the bunkers below
// it). Whether one can stand on a cell is worked out when somebody first asks, and again
// after something near it broke or appeared. Searches for the shortest way (A*) wait in
// line and get a little work done each tick, so the server never stops to think.
// A Frost Geyser is a one-way jump: worth stepping on when it points the right way,
// and otherwise something to walk round.
//
// BotPath is one bot on its way somewhere.
//

const CELL = 1.5;
/** a player's body, and a bit */
const BODY = 1.03;
/** an open door: this close to its leaf there is no squeezing past (further off one slides along it) */
const LEAF = 0.45;
/** steps of a search per tick, and for one search before it settles for the nearest place it got to */
const STEPS_PER_TICK = 260;
const MAX_STEPS = 6000;
/** looking at a cell for the first time takes as long as this many steps */
const LOOK_STEPS = 2;
/** places smaller than this are searched from the other end: a locked room is soon known to be one */
const SMALL = 8;
/** what a door costs extra, in cells: a way round of this length is as good */
const DOOR_COST = 3;
/** the same for squeezing through somewhere narrow, and for being thrown by a geyser */
const TIGHT_COST = 0.6;
const JUMP_COST = 6;

const UNKNOWN = 0;
const FREE = 1;
const DOOR = 2;
/** one can stand there, but only to one side of the middle: next to a wall, in a narrow gap */
const TIGHT = 3;
/** a Frost Geyser: whoever steps on it is off again at once */
const PAD = 4;
const BLOCKED = 5;

/** where to try to stand in a cell: the middle, then ever further from it */
const SPOTS: ReadonlyArray<readonly [number, number]> = [
    [0, 0],
    [0.25, 0],
    [-0.25, 0],
    [0, 0.25],
    [0, -0.25],
    [0.5, 0],
    [-0.5, 0],
    [0, 0.5],
    [0, -0.5],
    [0.4, 0.4],
    [0.4, -0.4],
    [-0.4, 0.4],
    [-0.4, -0.4],
];
/** spots of two cells further apart than this could have a thin wall between them */
const MAX_STEP = 2.3;

const DIRS: ReadonlyArray<readonly [number, number, number]> = [
    [1, 0, 1],
    [-1, 0, 1],
    [0, 1, 1],
    [0, -1, 1],
    [1, 1, Math.SQRT2],
    [1, -1, Math.SQRT2],
    [-1, 1, Math.SQRT2],
    [-1, -1, Math.SQRT2],
];

export interface PathPoint {
    pos: Vec2;
    /** 0: the ground, 1: below it */
    floor: number;
    /** a geyser: the next point is where it throws us */
    jump?: boolean;
}

interface Pad {
    pos: Vec2;
    cells: number[];
    /** the cell where one comes down, -1 when that is nowhere useful */
    landing: number;
}

export interface Destination extends PathPoint {
    /** near enough: this far from it */
    rad: number;
}

export interface Search {
    from: PathPoint;
    to: Destination;
    /** the way, once it is found; without `whole` it ends at the nearest place one can get to */
    path?: PathPoint[];
    whole?: boolean;
    done: boolean;
    cancelled: boolean;
}

export class BotNav {
    private readonly width: number;
    private readonly height: number;
    private readonly floorSize: number;
    private readonly state: Uint8Array;
    /** cells at the ends of stairs -> the cell at the other end */
    private readonly stairs = new Map<number, number>();
    /** the stairs themselves: on each floor half of them belongs to the other one */
    private readonly stairHalves: Array<{ area: AABB; floor: number }> = [];
    /** which of the SPOTS one can stand on */
    private readonly spot: Uint8Array;
    /** the geysers, by the cells they cover and by the cell they throw people to */
    private readonly pads = new Map<number, Pad>();
    private readonly landings = new Map<number, Pad[]>();

    // the search that is running
    private readonly cost: Float32Array;
    private readonly parent: Int32Array;
    /** 2 x the search's number when a cell is in line, + 1 when it is done with */
    private readonly mark: Uint32Array;
    private readonly heap = new CellHeap();
    private searchId = 0;
    private steps = 0;
    private closest = -1;
    private closestDist = Infinity;
    /** where the running search is headed, and whether it began at the bot's destination */
    private aim: Destination = { pos: v2.create(0, 0), floor: 0, rad: 0 };
    private backwards = false;
    private looked = 0;
    private readonly line: Search[] = [];
    private running: Search | null = null;

    /** for the match simulator (botSim.ts) */
    stats = { searches: 0, steps: 0, partial: 0, ms: 0, worst: 0 };

    constructor(private readonly game: Game) {
        const { map } = game;
        this.width = Math.ceil(map.width / CELL);
        this.height = Math.ceil(map.height / CELL);
        this.floorSize = this.width * this.height;
        const cells = this.floorSize * 2;
        this.state = new Uint8Array(cells);
        this.spot = new Uint8Array(cells);
        this.cost = new Float32Array(cells);
        this.parent = new Int32Array(cells);
        this.mark = new Uint32Array(cells);

        for (const structure of map.structures) {
            for (const stair of structure.stairs) {
                if (stair.lootOnly) continue;
                this.stairHalves.push({ area: stair.downAabb, floor: 0 }, { area: stair.upAabb, floor: 1 });
            }
        }
        for (const structure of map.structures) {
            for (const stair of structure.stairs) {
                if (stair.lootOnly) continue;
                const { min, max } = stair.collision;
                const middle = (a: { min: Vec2; max: Vec2 }) => v2.mul(v2.add(a.min, a.max), 0.5);
                const down = v2.normalizeSafe(v2.sub(middle(stair.downAabb), middle(stair.upAabb)));
                const half = (Math.abs(down.x) * (max.x - min.x) + Math.abs(down.y) * (max.y - min.y)) / 2;
                const top = this.cellNear(v2.sub(stair.center, v2.mul(down, half + 1)), 0);
                const bottom = this.cellNear(v2.add(stair.center, v2.mul(down, half + 1)), 1);
                if (top < 0 || bottom < 0) continue;
                this.stairs.set(top, bottom);
                this.stairs.set(bottom, top);
            }
        }
        for (const geyser of map.geysers) this.addPad(geyser);
    }

    private addPad({ colliders, dir, layer }: Game["map"]["geysers"][number]) {
        const floor = layer & 1;
        const { min, max } = collider.toAabb(colliders[0]);
        const pad: Pad = { pos: v2.mul(v2.add(min, max), 0.5), cells: [], landing: -1 };
        for (let x = min.x - CELL; x <= max.x + CELL; x += CELL) {
            for (let y = min.y - CELL; y <= max.y + CELL; y += CELL) {
                const cell = this.cellAt(v2.create(x, y), floor);
                if (cell < 0 || pad.cells.includes(cell)) continue;
                // (a bit more than the pad: nobody walks along its very edge)
                const near = collider.createCircle(this.middleOf(cell).pos, 0.5);
                if (!colliders.some((c) => coldet.test(near, c))) continue;
                pad.cells.push(cell);
                this.pads.set(cell, pad);
            }
        }
        // over rocks and trees, but not through walls
        let far = 2;
        for (; far < GEYSER_THROW; far++) {
            const body = collider.createCircle(v2.add(pad.pos, v2.mul(dir, far)), 1);
            const wall = this.game.grid.intersectCollider(body).some((obj) =>
                obj.__type === ObjectType.Obstacle && !obj.dead && obj.collidable && util.sameLayer(obj.layer, floor)
                && (obj.isWall || obj.isDoor || obj.isWindow) && coldet.test(body, obj.collider)
            );
            if (wall) break;
        }
        if (far < GEYSER_THROW / 2) return;
        pad.landing = this.cellNear(v2.add(pad.pos, v2.mul(dir, far - 1)), floor);
        if (pad.landing < 0) return;
        const others = this.landings.get(pad.landing);
        if (others) others.push(pad);
        else this.landings.set(pad.landing, [pad]);
    }

    // ------------------------------------------------------------ the cells

    private cellAt(pos: Vec2, floor: number) {
        const x = Math.floor(pos.x / CELL);
        const y = Math.floor(pos.y / CELL);
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) return -1;
        return floor * this.floorSize + y * this.width + x;
    }

    private middleOf(cell: number): PathPoint {
        const floor = cell >= this.floorSize ? 1 : 0;
        const rest = cell - floor * this.floorSize;
        const x = rest % this.width;
        return { pos: v2.create((x + 0.5) * CELL, ((rest - x) / this.width + 0.5) * CELL), floor };
    }

    /** where one stands in a cell */
    private pointOf(cell: number): PathPoint {
        const pad = this.pads.get(cell);
        const point = this.middleOf(cell);
        if (pad) return { pos: v2.copy(pad.pos), floor: point.floor, jump: true };
        const [dx, dy] = SPOTS[this.spot[cell]];
        point.pos.x += dx;
        point.pos.y += dy;
        return point;
    }

    /** a cell one can stand on at `pos` or right next to it, -1 if there is none */
    private cellNear(pos: Vec2, floor: number): number {
        let best = -1;
        let bestDist = Infinity;
        for (let dx = -2; dx <= 2; dx++) {
            for (let dy = -2; dy <= 2; dy++) {
                const cell = this.cellAt(v2.create(pos.x + dx * CELL, pos.y + dy * CELL), floor);
                if (cell < 0 || this.look(cell) >= PAD) continue;
                const dist = v2.distance(this.pointOf(cell).pos, pos);
                if (dist < bestDist) {
                    best = cell;
                    bestDist = dist;
                }
            }
        }
        return best;
    }

    private look(cell: number): number {
        const known = this.state[cell];
        if (known !== UNKNOWN) return known;
        this.looked++;
        return this.state[cell] = this.examine(cell);
    }

    private examine(cell: number): number {
        const { map } = this.game;
        const { pos, floor } = this.middleOf(cell);
        if (pos.x < 1.5 || pos.y < 1.5 || pos.x > map.width - 1.5 || pos.y > map.height - 1.5) return BLOCKED;
        if (this.pads.has(cell)) return PAD;
        const { solids, stairs } = this.solidsNear(pos, BODY + 0.6, floor);
        for (let i = 0; i < SPOTS.length; i++) {
            const at = v2.create(pos.x + SPOTS[i][0], pos.y + SPOTS[i][1]);
            const state = this.stand(collider.createCircle(at, i ? BODY - 0.02 : BODY), solids, stairs);
            if (state === BLOCKED) continue;
            this.spot[cell] = i;
            return i ? TIGHT : state;
        }
        return BLOCKED;
    }

    private solidsNear(pos: Vec2, rad: number, floor: number) {
        const reach = collider.createCircle(pos, rad);
        const solids = this.game.grid.intersectCollider(reach).filter((obj): obj is Obstacle =>
            obj.__type === ObjectType.Obstacle && !obj.dead && obj.collidable
            && !!util.sameLayer(obj.layer, floor) && coldet.test(reach, obj.collider)
        );
        const stairs = this.stairHalves.filter(({ area, floor: on }) =>
            on === floor && coldet.testCircleAabb(pos, rad, area.min, area.max)
        );
        return { solids, stairs };
    }

    private stand(body: Circle, solids: Obstacle[], stairs: Array<{ area: AABB }>): number {
        for (const { area } of stairs) {
            if (coldet.testCircleAabb(body.pos, body.rad, area.min, area.max)) return BLOCKED;
        }
        let state = FREE;
        for (const obj of solids) {
            if (!coldet.test(body, obj.collider)) continue;
            if (!opens(obj)) return BLOCKED;
            // an open one stands in the way itself: past it, not through it
            if (obj.door!.open && coldet.test(collider.createCircle(body.pos, LEAF), obj.collider)) return BLOCKED;
            state = DOOR;
        }
        return state;
    }

    /** something broke, appeared, opened or grew: look again */
    changed(area: Collider, layer: number) {
        const { min, max } = collider.toAabb(area);
        const floor = layer & 1;
        // (the spots reach a bit further than the cell itself, one more cell covers that)
        for (let x = min.x - BODY - CELL; x <= max.x + BODY + CELL; x += CELL) {
            for (let y = min.y - BODY - CELL; y <= max.y + BODY + CELL; y += CELL) {
                const cell = this.cellAt(v2.create(x, y), floor);
                if (cell >= 0) this.state[cell] = UNKNOWN;
            }
        }
    }

    /** one can stand there */
    canStand(pos: Vec2, floor: number) {
        const cell = this.cellAt(pos, floor);
        return cell >= 0 && this.look(cell) <= DOOR;
    }

    /** the same, for exactly this spot: the cell round it may be mostly wall */
    fits(pos: Vec2, floor: number) {
        const { solids, stairs } = this.solidsNear(pos, BODY, floor);
        return this.stand(collider.createCircle(pos, BODY - 0.02), solids, stairs) === FREE;
    }

    /** nothing in the way between two places on the same floor */
    straight(a: Vec2, b: Vec2, floor: number): boolean {
        const way = v2.sub(b, a);
        const length = v2.length(way);
        const count = Math.max(1, Math.ceil(length / (CELL * 0.5)));
        for (let i = 1; i <= count; i++) {
            const x = (a.x + (way.x * i) / count) / CELL;
            const y = (a.y + (way.y * i) / count) / CELL;
            const cx = Math.floor(x);
            const cy = Math.floor(y);
            // close to the edge of a cell the one next to it counts as well
            const nx = x - cx > 0.78 ? cx + 1 : x - cx < 0.22 ? cx - 1 : cx;
            const ny = y - cy > 0.78 ? cy + 1 : y - cy < 0.22 ? cy - 1 : cy;
            if (
                !this.open(cx, cy, floor) || (nx !== cx && !this.open(nx, cy, floor))
                || (ny !== cy && !this.open(cx, ny, floor))
            ) return false;
        }
        return true;
    }

    private open(x: number, y: number, floor: number) {
        if (x < 0 || y < 0 || x >= this.width || y >= this.height) return false;
        return this.look(floor * this.floorSize + y * this.width + x) <= DOOR;
    }

    // ------------------------------------------------------------ the searches

    ask(from: PathPoint, to: Destination): Search {
        const search: Search = { from, to, done: false, cancelled: false };
        this.line.push(search);
        return search;
    }

    /** every tick: a bit of searching */
    update() {
        if (!this.running && !this.line.length) return;
        const start = performance.now();
        let budget = STEPS_PER_TICK;
        while (budget > 0) {
            if (!this.running) {
                const next = this.line.shift();
                if (!next) break;
                if (next.cancelled) continue;
                this.begin(next);
                budget -= 10;
            }
            budget -= this.work(budget);
        }
        const took = performance.now() - start;
        this.stats.ms += took;
        this.stats.worst = Math.max(this.stats.worst, took);
    }

    private begin(search: Search) {
        this.running = search;
        this.searchId++;
        this.steps = 0;
        this.closest = -1;
        this.closestDist = Infinity;
        this.heap.clear();
        this.stats.searches++;
        this.backwards = search.to.rad < SMALL;
        const start = this.backwards
            ? this.cellNear(search.to.pos, search.to.floor)
            : this.cellNear(search.from.pos, search.from.floor);
        this.aim = this.backwards ? { ...search.from, rad: CELL } : search.to;
        if (start < 0) {
            this.finish(-1, false);
            return;
        }
        this.cost[start] = 0;
        this.parent[start] = -1;
        this.mark[start] = this.searchId * 2;
        this.heap.push(start, this.guess(start));
    }

    /** at least this many cells to go */
    private guess(cell: number) {
        const to = this.aim;
        const floor = cell >= this.floorSize ? 1 : 0;
        const rest = cell - floor * this.floorSize;
        const x = rest % this.width;
        const dx = (x + 0.5) * CELL - to.pos.x;
        const dy = ((rest - x) / this.width + 0.5) * CELL - to.pos.y;
        const dist = Math.max(0, Math.sqrt(dx * dx + dy * dy) - to.rad) / CELL;
        // the way to another floor is by the stairs, wherever they are
        return floor === to.floor ? dist : dist + 6;
    }

    /** does at most `budget` steps, returns how many it did */
    private work(budget: number): number {
        const search = this.running;
        if (!search) return 0;
        const { mark, heap, width, height, floorSize } = this;
        const inLine = this.searchId * 2;
        let done = 0;
        while (done < budget) {
            const cell = heap.pop();
            if (cell < 0 || search.cancelled || this.steps >= MAX_STEPS) {
                this.finish(this.closest, false);
                return done + 1;
            }
            if (mark[cell] === inLine + 1) continue;
            mark[cell] = inLine + 1;
            done += 1 + this.looked * LOOK_STEPS;
            this.looked = 0;
            this.steps++;
            this.stats.steps++;

            const togo = this.guess(cell);
            if (togo < this.closestDist) {
                this.closestDist = togo;
                this.closest = cell;
                if (togo <= 0) {
                    this.finish(cell, true);
                    return done;
                }
            }

            // a geyser lets nobody walk off it: forward it only leads to where it throws us,
            // backward it is only reached from there
            const pad = this.pads.get(cell);
            if (pad && !this.backwards) {
                if (pad.landing >= 0) this.reach(pad.landing, cell, JUMP_COST);
                continue;
            }
            const floor = cell >= floorSize ? 1 : 0;
            const x = (cell - floor * floorSize) % width;
            const y = (cell - floor * floorSize - x) / width;
            const here = this.look(cell);
            for (let i = 0; i < DIRS.length; i++) {
                const [dx, dy, length] = DIRS[i];
                const nx = x + dx;
                const ny = y + dy;
                if (nx < 0 || ny < 0 || nx >= width || ny >= height) continue;
                const next = cell + dy * width + dx;
                if (mark[next] === inLine + 1) continue;
                const state = this.look(next);
                if (state === BLOCKED || (state === PAD && (this.backwards || here === PAD))) continue;
                if (dx && dy) {
                    // no cutting corners, and no squeezing round them either
                    if (here === TIGHT || state === TIGHT) continue;
                    if (this.look(cell + dx) > DOOR || this.look(cell + dy * width) > DOOR) continue;
                } else if (here === TIGHT || state === TIGHT) {
                    const [ax, ay] = SPOTS[this.spot[cell]];
                    const [bx, by] = SPOTS[this.spot[next]];
                    if (Math.abs(dx * CELL + bx - ax) + Math.abs(dy * CELL + by - ay) > MAX_STEP) continue;
                }
                this.reach(next, cell, length + (state === DOOR ? DOOR_COST : state === TIGHT ? TIGHT_COST : 0));
            }
            const other = this.stairs.get(cell);
            if (other !== undefined) {
                this.reach(other, cell, v2.distance(this.middleOf(cell).pos, this.middleOf(other).pos) / CELL);
            }
            if (this.backwards) {
                for (const from of this.landings.get(cell) ?? []) {
                    for (const next of from.cells) this.reach(next, cell, JUMP_COST);
                }
            }
        }
        return done;
    }

    /** one can get from one cell to another for this much more: in line with it, unless we know a better way */
    private reach(next: number, from: number, more: number) {
        const { mark, cost } = this;
        const inLine = this.searchId * 2;
        const total = cost[from] + more;
        if (mark[next] === inLine + 1 || (mark[next] === inLine && cost[next] <= total)) return;
        cost[next] = total;
        this.parent[next] = from;
        mark[next] = inLine;
        this.heap.push(next, total + this.guess(next) * 1.15);
    }

    private finish(cell: number, whole: boolean) {
        const search = this.running!;
        this.running = null;
        search.done = true;
        search.whole = whole;
        if (!whole) this.stats.partial++;
        const path: PathPoint[] = [];
        // (searched from its end, the nearest it got to us is no use)
        if (whole || !this.backwards) {
            for (let at = cell; at >= 0; at = this.parent[at]) path.push(this.pointOf(at));
        }
        search.path = this.backwards ? path : path.reverse();
    }
}

/** a door one can open (or that opens by itself) */
function opens(obj: Obstacle) {
    const { door } = obj;
    if (!obj.isDoor || !door) return false;
    return door.open || (!door.locked && door.canUse);
}

/** the cells in line, the most promising one first */
class CellHeap {
    private cells: number[] = [];
    private keys: number[] = [];

    clear() {
        this.cells.length = this.keys.length = 0;
    }

    push(cell: number, key: number) {
        const { cells, keys } = this;
        let i = cells.length;
        cells.push(cell);
        keys.push(key);
        while (i > 0) {
            const up = (i - 1) >> 1;
            if (keys[up] <= key) break;
            cells[i] = cells[up];
            keys[i] = keys[up];
            i = up;
        }
        cells[i] = cell;
        keys[i] = key;
    }

    /** -1 when there are none left */
    pop(): number {
        const { cells, keys } = this;
        if (!cells.length) return -1;
        const top = cells[0];
        const cell = cells.pop()!;
        const key = keys.pop()!;
        const count = cells.length;
        if (count) {
            let i = 0;
            while (true) {
                let next = i * 2 + 1;
                if (next >= count) break;
                if (next + 1 < count && keys[next + 1] < keys[next]) next++;
                if (keys[next] >= key) break;
                cells[i] = cells[next];
                keys[i] = keys[next];
                i = next;
            }
            cells[i] = cell;
            keys[i] = key;
        }
        return top;
    }
}

/** a bot forgets a way this many seconds after it was worked out */
const STALE = 12;
/** how many points ahead it looks for a short cut */
const LOOK_AHEAD = 14;

export class BotPath {
    private search: Search | null = null;
    private path: PathPoint[] = [];
    private at = 0;
    private found = -99;
    private to: Destination | null = null;
    private lost = 0;
    private doorTicker = 0;
    /** places there is no way to, until when */
    private hopeless: Array<{ pos: Vec2; until: number }> = [];

    constructor(private readonly bot: AiBot) {}

    /** how far there is still to walk */
    get left() {
        let length = 0;
        for (let i = this.at + 1; i < this.path.length; i++) {
            length += v2.distance(this.path[i - 1].pos, this.path[i].pos);
        }
        return length;
    }

    /** we know that we can't get there */
    noWay(pos: Vec2) {
        this.hopeless = this.hopeless.filter((h) => h.until > this.bot.clock);
        return this.hopeless.some((h) => v2.distance(h.pos, pos) < 1);
    }

    /** ran into something: think again */
    stuck() {
        this.lost++;
        if (this.lost >= 2) this.found = -99;
    }

    /** which way to walk to get to `to`, or null when we don't know (yet) */
    toward(to: Destination): Vec2 | null {
        const way = this.wayTo(to);
        return way && this.aroundSleds(way);
    }

    /** a parked sled is solid too, but not on the map: step round it */
    private aroundSleds(way: Vec2): Vec2 {
        const { game, player: p, rider } = this.bot;
        if (p.layer !== 0) return way;
        for (const sled of game.vehicleBarn.vehicles) {
            if (sled.dead || sled.speed > 4 || sled === rider.sled) continue;
            const to = v2.sub(sled.pos, p.pos);
            const dist = v2.length(to);
            const side = v2.perp(way);
            const off = v2.dot(to, side);
            // (a Snowcat is a good deal bigger)
            const more = sled.def.tracked ? 2.4 : 0;
            if (dist > 5.5 + more || v2.dot(to, way) < 0 || Math.abs(off) > 2.8 + more) continue;
            const past = v2.mul(side, off > 0 ? -1 : 1);
            return v2.normalizeSafe(v2.add(past, v2.mul(way, Math.max(0.1, (dist - 2.8 - more) / 2.5))), way);
        }
        return way;
    }

    private wayTo(to: Destination): Vec2 | null {
        const { bot } = this;
        const p = bot.player;
        const { nav } = bot.game.botBarn;
        const floor = p.layer & 1;
        const off = v2.sub(to.pos, p.pos);
        const dist = v2.length(off);

        // nothing in the way: straight there (the last bit of the way always is)
        if (floor === to.floor && dist < 60) {
            const until = dist > to.rad ? v2.sub(to.pos, v2.mul(off, to.rad / dist)) : p.pos;
            if (nav.straight(p.pos, until, floor)) {
                this.forget();
                return v2.normalizeSafe(off, bot.steerDir);
            }
        }

        const same = !!this.to && this.to.floor === to.floor
            && v2.distance(this.to.pos, to.pos) < Math.max(2, dist * 0.12);
        if (!same) {
            this.forget();
            this.to = { ...to, pos: v2.copy(to.pos) };
        }
        if (this.search?.done) {
            this.path = this.search.path!;
            this.at = 0;
            this.lost = 0;
            this.found = bot.clock;
            if (!this.search.whole) this.hopeless.push({ pos: v2.copy(to.pos), until: bot.clock + 20 });
            this.search = null;
        }
        if (!this.search && bot.clock - this.found > STALE) {
            this.search = nav.ask({ pos: v2.copy(p.pos), floor }, this.to!);
            // (keep to the old way until the new one is there)
            if (bot.clock - this.found > STALE + 3) this.path = [];
        }
        return this.follow(floor);
    }

    private follow(floor: number): Vec2 | null {
        const { path } = this;
        if (this.at >= path.length) return null;
        const p = this.bot.player;
        const { nav } = this.bot.game.botBarn;

        // the geyser did its job: on to where it throws us
        if (path[this.at].jump && p.airborne > 0 && this.at + 1 < path.length) this.at++;

        // the furthest point we can walk straight to
        let next = -1;
        for (let i = this.at; i < path.length && i <= this.at + LOOK_AHEAD; i++) {
            if (path[i].jump) {
                // onto the geyser, from the last step before it
                if (i === this.at || v2.distance(path[i - 1].pos, p.pos) < 1.2) next = i;
                break;
            }
            if (i > this.at && path[i].floor !== path[i - 1].floor) {
                // the stairs: all the way to their foot, then straight on to the other end
                if (v2.distance(path[i - 1].pos, p.pos) < 1.1) next = i;
                break;
            }
            if (path[i].floor !== floor) {
                // (on them)
                next = i;
                break;
            }
            if (nav.straight(p.pos, path[i].pos, floor)) next = i;
        }
        // squeezing through somewhere: step by step
        const step = v2.distance(path[this.at].pos, p.pos);
        if (next <= this.at && step < 0.4 && path[this.at + 1]?.floor === floor) next = this.at + 1;
        else if (next < 0 && step < CELL * 1.5) next = this.at;
        if (next < 0) {
            // pushed off the way
            if (++this.lost > 12) this.found = -99;
            next = this.at;
        } else {
            this.at = next;
            if (next === path.length - 1 && v2.distance(path[next].pos, p.pos) < 1) this.found = -99;
        }
        return v2.normalizeSafe(v2.sub(path[next].pos, p.pos), this.bot.steerDir);
    }

    private forget() {
        if (this.search) this.search.cancelled = true;
        this.search = null;
        this.to = null;
        this.path = [];
        this.at = 0;
        this.lost = 0;
        this.found = -99;
    }

    /** a closed door right ahead: open it */
    door(dt: number, way: Vec2): boolean {
        this.doorTicker -= dt;
        if (this.doorTicker > 0) return false;
        this.doorTicker = 0.12;
        const p = this.bot.player;
        const ahead = collider.createCircle(v2.add(p.pos, v2.mul(way, 1.4)), 0.7);
        for (const obj of this.bot.game.grid.intersectCollider(ahead)) {
            if (obj.__type !== ObjectType.Obstacle || !obj.isDoor || obj.dead) continue;
            const door = obj.door!;
            if (door.open || door.autoOpen || !door.canUse || door.locked) continue;
            if (!util.sameLayer(obj.layer, p.layer) || !coldet.test(ahead, obj.collider)) continue;
            this.doorTicker = 0.6;
            return true;
        }
        return false;
    }
}
