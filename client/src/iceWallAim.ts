import * as PIXI from "pixi.js-legacy";
import { PerkProperties } from "../../shared/defs/gameObjects/perkDefs.ts";
import { GameConfig } from "../../shared/gameConfig.ts";
import { collider } from "../../shared/utils/collider.ts";
import { iceWallCentre, IceWallConfig, iceWallSpots, iceWallThrow } from "../../shared/utils/iceWall.ts";
import { util } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { Camera } from "./camera.ts";
import type { Map } from "./map.ts";
import type { Obstacle } from "./objects/obstacle.ts";
import type { Player } from "./objects/player.ts";
import type { Renderer } from "./renderer.ts";

//
// With an Ice Wall in the hand one sees where it would stand: a ghost of its blocks on
// the ground, and a dotted line to it. Works out the throw the same way as the server
// (shared/utils/iceWall.ts), so the wall comes up exactly there.
//

/** over loot and low things, under the players */
const Z_ORDER = 14;
/** the core flies about this high, over anything lower */
const FLIGHT_HEIGHT = 0.6;
const DOTS = 14;

export class IceWallAim {
    private container = new PIXI.Container();
    private ground = new PIXI.Graphics();
    private blocks: PIXI.Sprite[] = [];
    private fade = 0;
    private time = 0;

    constructor() {
        this.container.addChild(this.ground);
        for (let i = 0; i < IceWallConfig.blocks; i++) {
            const block = new PIXI.Sprite();
            block.anchor.set(0.5, 0.5);
            this.container.addChild(block);
            this.blocks.push(block);
        }
        this.container.visible = false;
    }

    free() {
        this.container.parent?.removeChild(this.container);
        this.container.destroy({ children: true });
    }

    /** `player`: the one playing here, or null when there is nothing to aim */
    update(
        dt: number,
        player: Player | null,
        toMouseDir: Vec2,
        toMouseLen: number,
        map: Map,
        camera: Camera,
        renderer: Renderer,
    ) {
        const shown = !!player
            && player.m_netData.m_activeWeapon === "ice_wall"
            && !player.m_netData.m_dead
            && !player.m_netData.m_downed
            && !player.aloft
            && !player.vehicle;
        this.fade = Math.max(0, Math.min(1, this.fade + (shown ? dt : -dt) * 7));
        this.container.visible = this.fade > 0;
        if (!this.container.visible) return;
        if (shown) this.place(player, toMouseDir, toMouseLen, map, camera);
        this.time += dt;
        this.container.alpha = this.fade * (0.88 + 0.12 * Math.sin(this.time * 5));
        if (player) renderer.addPIXIObj(this.container, player.layer, Z_ORDER, 0);
    }

    private place(player: Player, dir: Vec2, len: number, map: Map, camera: Camera) {
        const amped = player.m_hasPerk("amped_explosives") ? PerkProperties.amped_explosives : null;
        const maxLen = GameConfig.player.throwableMaxMouseDist * (amped?.throwableRangeMult ?? 1);
        const pos = player.m_visualPos;
        const { from, way, to } = iceWallThrow(pos, dir, len, maxLen, amped?.throwableSpeedMult);
        const solid = map.m_obstaclePool.m_getPool().filter((o) =>
            o.active && !o.dead && o.collidable && util.sameLayer(o.layer, player.layer)
            && Math.abs(o.pos.x - pos.x) < 40 && Math.abs(o.pos.y - pos.y) < 40
        );

        // it goes off at the first thing in its way
        let land = to;
        let far = v2.distance(from, to);
        for (const o of solid) {
            if (o.height <= FLIGHT_HEIGHT) continue;
            const hit = collider.intersectSegment(o.collider, from, to);
            if (!hit) continue;
            const dist = v2.distance(from, hit.point);
            if (dist < far) {
                far = dist;
                land = v2.add(hit.point, v2.mul(hit.normal, 0.35));
            }
        }

        const centre = iceWallCentre(land, way, pos);
        const unit = camera.m_scaleToScreen(1);
        const g = this.ground;
        g.clear();
        // the way it flies
        const line = v2.sub(centre, from);
        for (let i = 1; i < DOTS; i++) {
            const t = ((i + ((this.time * 1.6) % 1)) / DOTS) ** 0.9;
            if (t >= 0.94) continue;
            const p = camera.m_pointToScreen(v2.add(from, v2.mul(line, t)));
            g.beginFill(0x2c86c4, 0.75 * Math.min(1, t * 5));
            g.drawCircle(p.x, p.y, unit * 0.14);
            g.endFill();
        }
        const spots = iceWallSpots(centre, way);
        for (let i = 0; i < spots.length; i++) {
            const spot = spots[i];
            const block = this.blocks[i];
            block.visible = this.hasRoom(spot.pos, solid);
            if (!block.visible) continue;
            const p = camera.m_pointToScreen(spot.pos);
            g.lineStyle(unit * 0.09, 0x2c86c4, 0.8);
            g.beginFill(0x57b6ea, 0.22);
            g.drawCircle(p.x, p.y, unit * IceWallConfig.rad);
            g.endFill();
            g.lineStyle(0);
            block.texture = PIXI.Texture.from(`prismfall3d-ice-wall-${spot.shape}-1.img`);
            block.position.set(p.x, p.y);
            block.scale.set(unit / 32);
            block.alpha = 0.55;
        }
    }

    /** (the same rule as the server's, server/src/game/iceWall.ts) */
    private hasRoom(pos: Vec2, solid: Obstacle[]) {
        return !solid.some((o) => collider.intersectCircle(o.collider, pos, IceWallConfig.rad * 0.7));
    }
}
