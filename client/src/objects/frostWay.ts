import { GameConfig } from "../../../shared/gameConfig.ts";
import { coldet, type Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { util } from "../../../shared/utils/util.ts";
import type { Vec2 } from "../../../shared/utils/v2.ts";
import { v2 } from "../../../shared/utils/v2.ts";

//
// The way of a cloud of frozen breath (frostBreath.ts): how it slows down, and where it is stopped.
//

/** the share of its way after which it slows down */
const FREE = 0.6;

/** how far along its way (0 to 1) a cloud is, `u` being where it would be if it never slowed down */
export function cloudWay(u: number) {
    return u < FREE ? u : FREE + (1 - FREE) * (1 - Math.exp(-(u - FREE) / (1 - FREE)));
}

interface Hit {
    point: Vec2;
    normal: Vec2;
}

export interface Meeting extends Hit {
    dist: number;
}

/** all that could be in the way */
interface Around {
    walls: Iterable<{ active: boolean; dead: boolean; height: number; layer: number; collider: Collider }>;
    vehicles: Iterable<{
        active: boolean;
        dead: boolean;
        layer: number;
        carries(id: number): boolean;
        bulletCircles(): Iterable<{ pos: Vec2; rad: number }>;
    }>;
    dragon: { intersect(from: Vec2, to: Vec2): Hit | null | undefined } | null;
}

/** the first thing between two places that would stop a bullet of this player */
export function firstWall(from: Vec2, to: Vec2, layer: number, shooterId: number, around: Around): Meeting | null {
    let first: Meeting | null = null;
    const meet = (hit: Hit | null | undefined) => {
        if (!hit) return;
        const dist = v2.distance(from, hit.point);
        if (!first || dist < first.dist) first = { dist, point: hit.point, normal: hit.normal };
    };
    for (const wall of around.walls) {
        if (!wall.active || wall.dead || wall.height < GameConfig.bullet.height) continue;
        if (util.sameLayer(wall.layer, layer)) meet(collider.intersectSegment(wall.collider, from, to));
    }
    for (const vehicle of around.vehicles) {
        if (!vehicle.active || vehicle.dead || vehicle.carries(shooterId)) continue;
        if (!util.sameLayer(vehicle.layer, layer)) continue;
        for (const at of vehicle.bulletCircles()) meet(coldet.intersectSegmentCircle(from, to, at.pos, at.rad));
    }
    if (!(layer & 1)) meet(around.dragon?.intersect(from, to));
    return first;
}
