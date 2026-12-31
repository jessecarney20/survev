import { SupplyCanopy } from "../../../../shared/defs/mapObjects/decalDefs.ts";
import { MapObjectDefs } from "../../../../shared/defs/register.ts";
import { GameConfig } from "../../../../shared/gameConfig.ts";
import { ObjectType } from "../../../../shared/net/objectSerializeFns.ts";
import { coldet, type Collider } from "../../../../shared/utils/coldet.ts";
import { collider } from "../../../../shared/utils/collider.ts";
import { math } from "../../../../shared/utils/math.ts";
import { util } from "../../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../../shared/utils/v2.ts";
import type { Game } from "../game.ts";
import { BaseGameObject } from "./gameObject.ts";
import type { Obstacle } from "./obstacle.ts";

export class AirdropBarn {
    airdrops: Airdrop[] = [];
    /** the ones that are down (opened or not) */
    readonly crates: Obstacle[] = [];

    constructor(readonly game: Game) {}

    addAirdrop(pos: Vec2, type: string) {
        const airdrop = new Airdrop(this.game, pos, type);
        this.airdrops.push(airdrop);
        // the Legendary Drop has its own gold marker (and callout) on every player's map
        this.game.playerBarn.addMapPing(airdrop.legendary ? "ping_legendary" : "ping_airdrop", pos);
        this.game.objectRegister.register(airdrop);
    }

    update(dt: number) {
        for (let i = 0; i < this.airdrops.length; i++) {
            const airdrop = this.airdrops[i];
            airdrop.update(dt);

            if (airdrop.landed) {
                airdrop.fallTime -= dt;
                if (airdrop.fallTime <= -1.0) {
                    this.airdrops.splice(i, 1);
                    i--;
                    airdrop.destroy();
                }
            }
        }
    }
}

export class Airdrop extends BaseGameObject {
    override readonly __type = ObjectType.Airdrop;
    bounds = collider.createAabbExtents(v2.create(0, 0), v2.create(5, 5));

    layer = 0;

    fallTime = GameConfig.airdrop.fallTime;
    fallT = 0;
    landed = false;

    obstacleType: string;
    readonly legendary: boolean;
    crateCollision: Collider;

    constructor(game: Game, pos: Vec2, obstacleType: string) {
        super(game, pos);
        this.obstacleType = obstacleType;
        this.legendary = obstacleType === "prism_airdrop_legendary";
        const def = MapObjectDefs.typeToDef(this.obstacleType, "obstacle");
        this.crateCollision = collider.transform(def.collision, this.pos, 0, 1);
    }

    update(dt: number) {
        if (this.landed) return;
        this.fallTime -= dt;
        this.fallT = math.remap(this.fallTime, 0, GameConfig.airdrop.fallTime, 1, 0);

        this.fallT = math.clamp(this.fallT, 0, 1);

        if (this.fallT === 1) {
            this.landed = true;
            this.setDirty();

            const objs = this.game.grid.intersectCollider(this.crateCollision);
            for (const obj of objs) {
                if (!util.sameLayer(obj.layer, this.layer)) continue;

                if (
                    obj.__type === ObjectType.Player
                    || obj.__type === ObjectType.Obstacle
                ) {
                    let collider: Collider;
                    if (obj.__type === ObjectType.Player) {
                        collider = obj.collider;
                    } else {
                        collider = obj.obstacleAABB || obj.collider;
                    }
                    if (coldet.test(collider, this.crateCollision)) {
                        obj.damage({
                            amount: 1e10,
                            damageType: GameConfig.DamageType.Airdrop,
                            dir: "dir" in obj ? obj.dir : v2.create(0, 0),
                        });
                    }
                } else if (
                    obj.__type === ObjectType.Building
                    && !obj.ceilingDead
                    && obj.wallsToDestroy < Infinity
                ) {
                    for (const zoomRegion of obj.zoomRegions) {
                        if (!zoomRegion.zoomIn) continue;
                        if (coldet.test(zoomRegion.zoomIn, this.crateCollision)) {
                            obj.ceilingDead = true;
                            obj.setPartDirty();
                            break;
                        }
                    }
                }
            }

            const crate = this.game.map.genObstacle(this.obstacleType, this.pos, 0);
            // the bots head for them, and most of all for the Legendary Drop (botTravel.ts)
            if (crate) this.game.airdropBarn.crates.push(crate);
            if (this.legendary) this.game.map.legendaryCrate = crate;
            this.game.lootBarn.forceLootUpdates(this.crateCollision, this.layer);
            this.layCanopy();
        } else {
            // airdrops parachute fallT only needs to be sent once to clients
            // but still need to be serialized for new clients that will get them into their FOV
            // so just serialize instead of setting to dirty
            this.serializePartial();
        }
    }

    /** on the snow maps the parachute stays in the snow beside the crate, unless it sank or came down on a house */
    private layCanopy() {
        const map = this.game.map;
        if (!map.mapDef.biome.airdrop.sleigh) return;
        const at = v2.add(this.pos, v2.create(SupplyCanopy.x, SupplyCanopy.y));
        const cloth = collider.createCircle(at, SupplyCanopy.rad);
        if (map.isOnWater(this.pos, 0) || map.isOnWater(at, 0)) return;
        for (const obj of this.game.grid.intersectCollider(cloth)) {
            if (obj.__type !== ObjectType.Building || obj.layer === 1) continue;
            if (obj.zoomRegions.some((r) => r.zoomIn && coldet.test(r.zoomIn, cloth))) return;
        }
        this.game.decalBarn.addDecal(
            this.legendary ? "decal_supply_canopy_legendary" : "decal_supply_canopy",
            this.pos,
            0,
        );
    }
}
