import { DamageType } from "../../../shared/gameConfig.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { coldet } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { iceWallCentre, IceWallConfig, iceWallSpots } from "../../../shared/utils/iceWall.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Game } from "./game.ts";
import type { Obstacle } from "./objects/obstacle.ts";
import type { Projectile } from "./objects/projectile.ts";

//
// Ice Walls (shared/utils/iceWall.ts): thrown up in a moment, cover for twenty seconds.
// Every block is an ordinary obstacle that can be shot to pieces; this makes them grow
// out of the ground, melt, and disappear.
//

/** a block's size when it breaks through the ground */
const START = 0.35;
/** how often a melting block gets smaller */
const MELT_STEP = 0.1;
/** seconds a broken block is kept, so everyone hears about it */
const KEEP = 1;

interface Block {
    obstacle: Obstacle;
    age: number;
    /** when its size changes next */
    next: number;
    /** seconds since it broke */
    broken: number;
}

export class IceWallBarn {
    private coming: Array<{ type: string; pos: Vec2; layer: number; wait: number }> = [];
    private blocks: Block[] = [];
    /** for the match simulator (botSim.ts) */
    stats = { walls: 0, blocks: 0, broken: 0 };

    constructor(private readonly game: Game) {}

    /** a core has hit the ground */
    raise(core: Projectile) {
        const layer = util.toGroundLayer(core.layer);
        const thrower = this.game.objectRegister.getById(core.playerId);
        const dir = v2.normalizeSafe(core.throwDir, v2.create(1, 0));
        const near = thrower?.__type === ObjectType.Player && !thrower.dead && util.sameLayer(thrower.layer, layer);
        const centre = iceWallCentre(core.pos, dir, near ? thrower.pos : undefined);
        this.stats.walls++;
        if (thrower?.__type === ObjectType.Player) thrower.questManager.deed("ice_wall");
        for (const spot of iceWallSpots(centre, dir)) {
            if (!this.hasRoom(spot.pos, layer)) continue;
            this.coming.push({ type: `ice_wall_${spot.shape}`, pos: spot.pos, layer, wait: spot.delay });
        }
        return centre;
    }

    /** no ice inside walls, trees and crates, on stairs, or off the map */
    private hasRoom(pos: Vec2, layer: number) {
        const { map, grid } = this.game;
        if (pos.x < 2 || pos.y < 2 || pos.x > map.width - 2 || pos.y > map.height - 2) return false;
        const spot = collider.createCircle(pos, IceWallConfig.rad * 0.7);
        for (const obj of grid.intersectCollider(spot)) {
            if (obj.__type === ObjectType.Obstacle) {
                if (obj.dead || !obj.collidable || !util.sameLayer(obj.layer, layer)) continue;
                if (coldet.test(obj.collider, spot)) return false;
            } else if (obj.__type === ObjectType.Structure) {
                for (const stair of obj.stairs) {
                    if (coldet.test(stair.collision, spot)) return false;
                }
            }
        }
        return true;
    }

    update(dt: number) {
        for (let i = 0; i < this.coming.length; i++) {
            const next = this.coming[i];
            next.wait -= dt;
            if (next.wait > 0) continue;
            this.coming.splice(i--, 1);
            const obstacle = this.game.map.genObstacle(next.type, next.pos, next.layer, 0, START);
            this.blocks.push({ obstacle, age: 0, next: 0, broken: 0 });
            this.stats.blocks++;
        }

        const { grow, life, melt, meltTo } = IceWallConfig;
        for (let i = 0; i < this.blocks.length; i++) {
            const block = this.blocks[i];
            const { obstacle } = block;
            if (obstacle.dead) {
                if (!block.broken && block.age < life) this.stats.broken++;
                block.broken += dt;
                if (block.broken < KEEP) continue;
                this.blocks.splice(i--, 1);
                util.removeFrom(this.game.map.obstacles, obstacle);
                if (!obstacle.destroyed) obstacle.destroy();
                continue;
            }
            block.age += dt;
            if (block.age < block.next) continue;
            if (block.age < grow) {
                this.resize(obstacle, math.lerp(block.age / grow, START, 1));
            } else if (block.age < life - melt) {
                this.resize(obstacle, 1);
                this.game.botBarn.solidsChanged(obstacle.collider, obstacle.layer);
                block.next = life - melt;
            } else if (block.age < life) {
                this.resize(obstacle, math.lerp((block.age - life + melt) / melt, 1, meltTo));
                block.next = block.age + MELT_STEP;
            } else {
                // nothing but a puddle
                obstacle.kill({ damageType: DamageType.Gas, dir: v2.create(0, 0) });
            }
        }
    }

    private resize(obstacle: Obstacle, scale: number) {
        obstacle.scale = obstacle.minScale = obstacle.maxScale = scale;
        obstacle.updateCollider();
        obstacle.setPartDirty();
        // what lies here is pushed aside
        this.game.lootBarn.forceLootUpdates(obstacle.collider, obstacle.layer);
    }
}
