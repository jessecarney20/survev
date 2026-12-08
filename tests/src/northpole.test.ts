import { expect, test } from "vitest";
import { TeamMode } from "../../shared/gameConfig.ts";
import { ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { coldet } from "../../shared/utils/coldet.ts";
import { collider } from "../../shared/utils/collider.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";

//
// North Pole: only new objects on the map, and every landmark and spawn has a
// walkable route (same grid flood fill as the Prismfall test).
//

const STEP = 1.25;
const PLAYER_RAD = 1;
const NEW = /^(np_|prism_|loot_)/;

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

test("North Pole: only new objects, every landmark reachable", { timeout: 120_000 }, () => {
    const game = createGame(TeamMode.Solo, "northpole");
    const map = game.map;

    // nothing from the original game is placed on this map
    const stock = new Set<string>();
    for (const o of map.obstacles) if (!NEW.test(o.type)) stock.add(o.type);
    for (const b of map.buildings) if (!NEW.test(b.type)) stock.add(b.type);
    for (const s of map.structures) if (!NEW.test(s.type)) stock.add(s.type);
    expect([...stock], "original game objects on the map").toEqual([]);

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
    const cell = (q: Vec2) => [Math.floor(q.x / STEP), Math.floor(q.y / STEP)] as const;
    const plaza = map.buildings.find((b) => b.type === "np_plaza");
    expect(plaza, "Santa's Plaza spawned").toBeDefined();
    const reached = new Uint8Array(w * h);
    const [si, sj] = nearestOpen(blocked, w, h, ...cell(v2.add(plaza!.pos, v2.create(0, -26))));
    expect(blocked[si * h + sj], "start cell is open").toBe(0);
    const queue = [si * h + sj];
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
    const reachable = (q: Vec2) => {
        const [i, j] = cell(q);
        for (let di = -2; di <= 2; di++) {
            for (let dj = -2; dj <= 2; dj++) {
                const ni = i + di;
                const nj = j + dj;
                if (ni >= 0 && nj >= 0 && ni < w && nj < h && reached[ni * h + nj]) return true;
            }
        }
        return false;
    };

    const inside: Array<[string, Vec2]> = [
        ["np_plaza", v2.create(0, -10)],
        ["np_post", v2.create(0, 3)],
        ["np_stable", v2.create(0, -3)],
        ["np_pond", v2.create(0, -8)],
        ["prism_workshop", v2.create(0, -10)],
        ["prism_outpost", v2.create(0, 8)],
        ["prism_crater", v2.create(0, 17.8)],
    ];
    for (const [type, offset] of inside) {
        const building = map.buildings.find((b) => b.type === type);
        expect(building, `${type} spawned`).toBeDefined();
        expect(reachable(v2.add(building!.pos, offset)), `${type} interior reachable`).toBe(true);
    }
    for (const ginger of map.buildings.filter((b) => b.type === "np_ginger")) {
        expect(reachable(v2.add(ginger.pos, v2.create(-2, 1.5))), "gingerbread house reachable").toBe(true);
    }
    expect(map.buildings.filter((b) => b.type === "np_ginger").length, "gingerbread houses").toBeGreaterThanOrEqual(6);

    const stuck: Vec2[] = [];
    for (let k = 0; k < 300; k++) {
        const pos = map.getSpawnPos();
        if (!reachable(pos)) stuck.push(pos);
    }
    expect(stuck, `spawns with no route out: ${JSON.stringify(stuck.slice(0, 5))}`).toHaveLength(0);
});
