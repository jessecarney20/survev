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
    const [si, sj] = cell(v2.add(heart!.pos, v2.create(0, -40)));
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
    ];
    for (const [type, offset] of inside) {
        const building = map.buildings.find((b) => b.type === type);
        expect(building, `${type} spawned`).toBeDefined();
        expect(reachable(v2.add(building!.pos, offset)), `${type} interior reachable`).toBe(true);
    }

    // spawn points all have a way out
    const stuck: Vec2[] = [];
    for (let k = 0; k < 300; k++) {
        const pos = map.getSpawnPos();
        if (!reachable(pos)) stuck.push(pos);
    }
    expect(stuck, `spawns with no route out: ${JSON.stringify(stuck.slice(0, 5))}`).toHaveLength(0);
});
