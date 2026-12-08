import { expect, test } from "vitest";
import { TeamMode } from "../../shared/gameConfig.ts";
import { ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { coldet } from "../../shared/utils/coldet.ts";
import { collider } from "../../shared/utils/collider.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";

//
// Prismfall route check: build a walkability grid of the ground layer
// (a cell is blocked if a player-sized circle there hits a solid obstacle),
// then flood-fill from the plaza paths south of the Heart and make sure every
// spawn point and the inside of every landmark can be reached on foot.
//

const STEP = 1.25;
const PLAYER_RAD = 1;

/** the open cell nearest (i, j): a randomly placed prop can sit right on a fixed start point */
function nearestOpen(blocked: Uint8Array, w: number, h: number, i: number, j: number): [number, number] {
    for (let r = 0; r <= 6; r++) {
        for (let di = -r; di <= r; di++) {
            for (let dj = -r; dj <= r; dj++) {
                if (Math.max(Math.abs(di), Math.abs(dj)) !== r) continue;
                const ni = i + di;
                const nj = j + dj;
                if (ni >= 0 && nj >= 0 && ni < w && nj < h && !blocked[ni * h + nj]) return [ni, nj];
            }
        }
    }
    return [i, j];
}

test("Prismfall: every spawn and every landmark has a walkable route", { timeout: 120_000 }, () => {
    const game = createGame(TeamMode.Solo, "prismfall");
    const map = game.map;

    const w = Math.ceil(map.width / STEP);
    const h = Math.ceil(map.height / STEP);
    const blocked = new Uint8Array(w * h);
    for (let i = 0; i < w; i++) {
        for (let j = 0; j < h; j++) {
            const circle = collider.createCircle(v2.create(i * STEP + STEP / 2, j * STEP + STEP / 2), PLAYER_RAD);
            for (const obj of game.grid.intersectCollider(circle)) {
                if (obj.__type !== ObjectType.Obstacle) continue;
                if (!obj.collidable || obj.dead || obj.layer !== 0) continue;
                if (coldet.test(circle, obj.collider)) {
                    blocked[i * h + j] = 1;
                    break;
                }
            }
        }
    }

    const cell = (p: Vec2) => [Math.floor(p.x / STEP), Math.floor(p.y / STEP)] as const;

    const heart = map.buildings.find((b) => b.type === "prism_heart");
    expect(heart, "The Heart spawned").toBeDefined();

    // flood fill from the path south of the Heart
    const reached = new Uint8Array(w * h);
    const [si, sj] = nearestOpen(blocked, w, h, ...cell(v2.add(heart!.pos, v2.create(0, -40))));
    expect(blocked[si * h + sj], "start cell is open").toBe(0);
    const queue: number[] = [si * h + sj];
    reached[si * h + sj] = 1;
    while (queue.length) {
        const idx = queue.pop()!;
        const i = Math.floor(idx / h);
        const j = idx % h;
        for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
            const ni = i + di;
            const nj = j + dj;
            if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
            const n = ni * h + nj;
            if (blocked[n] || reached[n]) continue;
            reached[n] = 1;
            queue.push(n);
        }
    }

    // a point counts as reachable if a reached cell lies within ~2 units
    // (grid cells are coarser than the exact positions the game checks)
    const reachable = (p: Vec2) => {
        const [i, j] = cell(p);
        for (let di = -2; di <= 2; di++) {
            for (let dj = -2; dj <= 2; dj++) {
                const ni = i + di;
                const nj = j + dj;
                if (ni >= 0 && nj >= 0 && ni < w && nj < h && reached[ni * h + nj]) return true;
            }
        }
        return false;
    };

    // every landmark spawned and its inside connects to the paths
    const inside: Array<[string, Vec2]> = [
        ["prism_heart", v2.create(0, -12)],
        ["prism_quarry", v2.create(5.5, -1.5)],
        ["prism_hollows", v2.create(0, -6)],
        ["prism_orrery", v2.create(-8, 0)],
        ["prism_crossing", v2.create(0, 0)],
        ["prism_station", v2.create(0, -3)],
        ["prism_village", v2.create(0, -5)],
        ["prism_workshop", v2.create(0, -10)],
        ["prism_workshop", v2.create(16, 9.5)], // the office
        ["prism_crater", v2.create(0, -8)],
        ["prism_crater", v2.create(0, 17.8)], // top of the Geode Vault stairs
        ["prism_outpost", v2.create(0, 8)], // top of the Frostbite Bunker stairs
    ];
    for (const [type, offset] of inside) {
        const building = map.buildings.find((b) => b.type === type);
        expect(building, `${type} spawned`).toBeDefined();
        expect(reachable(v2.add(building!.pos, offset)), `${type} interior reachable`).toBe(true);
    }

    // bunkers: from the bottom of the stairs every room is reachable on the
    // underground layer, and the walls hold (nothing leaks out of the bunker)
    const bunkers: Array<[string, Vec2, Vec2[], { min: Vec2; max: Vec2 }]> = [
        ["prism_vault", v2.create(0, 12.5), [
            v2.create(-9, -4),
            v2.create(9, -4),
            v2.create(0, -11),
            v2.create(0, 4),
            v2.create(-18, -3),
            v2.create(18, -3),
        ], { min: v2.create(-24, -16), max: v2.create(24, 18) }],
        ["prism_frost", v2.create(0, 2.5), [
            v2.create(-10, -7),
            v2.create(10, -7),
            v2.create(0, -19),
            v2.create(-8, -18),
            v2.create(8, -18),
        ], { min: v2.create(-19, -26), max: v2.create(19, 8) }],
    ];
    for (const [type, start, rooms, bounds] of bunkers) {
        const bunker = map.buildings.find((b) => b.type === type);
        expect(bunker, `${type} spawned`).toBeDefined();
        const origin = bunker!.pos;
        const step = 0.5;
        const bw = Math.ceil((bounds.max.x - bounds.min.x + 8) / step);
        const bh = Math.ceil((bounds.max.y - bounds.min.y + 8) / step);
        const toPos = (i: number, j: number) =>
            v2.create(origin.x + bounds.min.x - 4 + i * step, origin.y + bounds.min.y - 4 + j * step);
        const open = (p: Vec2) => {
            const circle = collider.createCircle(p, PLAYER_RAD);
            for (const obj of game.grid.intersectCollider(circle)) {
                if (obj.__type !== ObjectType.Obstacle) continue;
                if (!obj.collidable || obj.dead || obj.layer !== 1) continue;
                if (coldet.test(circle, obj.collider)) return false;
            }
            return true;
        };
        const seen = new Uint8Array(bw * bh);
        const si0 = Math.round((start.x - bounds.min.x + 4) / step);
        const sj0 = Math.round((start.y - bounds.min.y + 4) / step);
        expect(open(toPos(si0, sj0)), `${type} stairs bottom is open`).toBe(true);
        const q = [si0 * bh + sj0];
        seen[q[0]] = 1;
        let leaked = false;
        while (q.length) {
            const idx = q.pop()!;
            const i = Math.floor(idx / bh);
            const j = idx % bh;
            const p = toPos(i, j);
            const local = v2.sub(p, origin);
            if (local.x < bounds.min.x || local.x > bounds.max.x || local.y < bounds.min.y || local.y > bounds.max.y) {
                leaked = true;
                continue;
            }
            for (const [di, dj] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
                const ni = i + di;
                const nj = j + dj;
                if (ni < 0 || nj < 0 || ni >= bw || nj >= bh) continue;
                const n = ni * bh + nj;
                if (seen[n] || !open(toPos(ni, nj))) continue;
                seen[n] = 1;
                q.push(n);
            }
        }
        expect(leaked, `${type}: walls hold`).toBe(false);
        for (const room of rooms) {
            const i = Math.round((room.x - bounds.min.x + 4) / step);
            const j = Math.round((room.y - bounds.min.y + 4) / step);
            let found = false;
            for (let di = -3; di <= 3 && !found; di++) {
                for (let dj = -3; dj <= 3 && !found; dj++) {
                    found = !!seen[(i + di) * bh + (j + dj)];
                }
            }
            expect(found, `${type}: ${room.x},${room.y} reachable from the stairs`).toBe(true);
        }
    }

    // spawn points all have a way out
    const stuck: Vec2[] = [];
    for (let k = 0; k < 300; k++) {
        const pos = map.getSpawnPos();
        if (!reachable(pos)) stuck.push(pos);
    }
    expect(stuck, `spawns with no route out: ${JSON.stringify(stuck.slice(0, 5))}`).toHaveLength(0);
});
