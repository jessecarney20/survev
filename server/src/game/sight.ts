import { MapObjectDefs } from "../../../shared/defs/register.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { coldet } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Game } from "./game.ts";
import type { Player } from "./objects/player.ts";

//
// What somebody has on their screen. The game is seen from above: a rock or a tree hides
// nobody, what does is the edge of the screen, a roof, a bush and smoke.
//

/** in the picture, as far as it goes on a wide screen with the scope they have on */
export function onScreen(who: Player, at: Vec2, more = 0) {
    return Math.abs(at.x - who.pos.x) <= who.zoom + more && Math.abs(at.y - who.pos.y) <= (who.zoom * 9) / 16 + more;
}

/** nothing solid between two places: a bullet gets through */
export function clearShot(game: Game, a: Vec2, b: Vec2, layer: number): boolean {
    for (const obj of game.grid.intersectLineSegment(a, b)) {
        if (obj.__type !== ObjectType.Obstacle) continue;
        if (!obj.collidable || obj.dead || !util.sameLayer(obj.layer, layer)) continue;
        if (collider.intersectSegment(obj.collider, a, b)) return false;
    }
    return true;
}

/** under something one can't see through from above */
export function covered(game: Game, who: Player, other: Player): boolean {
    if (other.roofed) {
        // the roof lifts for whoever is in there too, or looks in at the door
        const dist = v2.distance(who.pos, other.pos);
        if (who.roofed ? dist > 14 : dist > 11 || !clearShot(game, who.pos, other.pos, who.layer)) return true;
    }
    const circle = collider.createCircle(other.pos, 0.4);
    for (const obj of game.grid.intersectCollider(circle)) {
        if (obj.__type === ObjectType.Smoke) {
            if (util.sameLayer(obj.layer, other.layer) && v2.distance(obj.pos, other.pos) < obj.rad) return true;
            continue;
        }
        if (obj.__type !== ObjectType.Obstacle || obj.dead || !util.sameLayer(obj.layer, other.layer)) continue;
        if (!MapObjectDefs.typeToDef(obj.type, "obstacle").isBush) continue;
        if (coldet.test(circle, obj.collider)) return true;
    }
    return false;
}
