import * as PIXI from "pixi.js-legacy";
import { ballHeight, type VehicleTurret } from "../../shared/defs/gameObjects/vehicleDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { collider } from "../../shared/utils/collider.ts";
import { math } from "../../shared/utils/math.ts";
import { util } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { Camera } from "./camera.ts";
import type { Map } from "./map.ts";
import type { Obstacle } from "./objects/obstacle.ts";
import type { Player } from "./objects/player.ts";
import type { Renderer } from "./renderer.ts";

//
// At the Snowcat's cannon one sees where the next ball would land: a ring on the ground
// that fills up while the cannon loads, the circle the snow reaches, and a dotted line
// there. It follows the turret, not the mouse, and stops at the first wall the ball would
// not clear (server/src/game/objects/vehicle.ts flies it the same way).
//

/** over crates and low things, under the vehicles and the people */
const Z_ORDER = 16;
const DOTS = 16;
/** how finely the flight is searched for walls */
const STEPS = 22;
const COLOR = 0xf0761a;
const DARK = 0x3a1c08;

export class CannonAim {
    private ground = new PIXI.Graphics();
    private fade = 0;
    private time = 0;
    /** how long it has been loaded */
    private ready = 0;

    constructor() {
        this.ground.visible = false;
    }

    free() {
        this.ground.parent?.removeChild(this.ground);
        this.ground.destroy();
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
        const cat = player?.atCannon && !player.m_netData.m_dead ? player.vehicle : null;
        const gun = cat?.def.turret;
        this.fade = math.clamp(this.fade + (gun ? dt : -dt) * 6, 0, 1);
        this.ground.visible = this.fade > 0;
        this.ground.alpha = this.fade;
        if (!player || !cat || !gun) return;
        this.time += dt;
        this.ready = cat.reload > 0 ? 0 : this.ready + dt;

        const way = v2.create(Math.cos(cat.visualTurret), Math.sin(cat.visualTurret));
        const pivot = cat.turretRing;
        const wanted = v2.add(player.m_visualPos, v2.mul(toMouseDir, toMouseLen));
        const reach = math.clamp(v2.dot(v2.sub(wanted, pivot), way), gun.range.min, gun.range.max);
        const from = v2.add(pivot, v2.mul(way, gun.muzzle));
        const dist = reach - gun.muzzle;
        const flown = this.flight(from, way, dist, gun, map);
        this.draw(from, way, dist, flown, gun, 1 - math.clamp(cat.reload / gun.reload, 0, 1), camera);
        renderer.addPIXIObj(this.ground, 0, Z_ORDER, 0);
    }

    /** how much of its way the ball gets before something stops it (0 to 1) */
    private flight(from: Vec2, way: Vec2, dist: number, gun: VehicleTurret, map: Map) {
        const near: Obstacle[] = [];
        for (const o of map.m_obstaclePool.m_getPool()) {
            if (!o.active || o.dead || !o.collidable || !util.sameLayer(o.layer, 0)) continue;
            if (Math.abs(o.pos.x - from.x) < dist + 12 && Math.abs(o.pos.y - from.y) < dist + 12) near.push(o);
        }
        for (let i = 1; i <= STEPS; i++) {
            const t = i / STEPS;
            const at = v2.add(from, v2.mul(way, dist * t));
            const height = ballHeight(gun, dist, t);
            if (near.some((o) => o.height > height && collider.intersectCircle(o.collider, at, 0.6))) return t;
        }
        return 1;
    }

    private draw(
        from: Vec2,
        way: Vec2,
        dist: number,
        flown: number,
        gun: VehicleTurret,
        loaded: number,
        camera: Camera,
    ) {
        const { explosionType } = GameObjectDefs.typeToDef(gun.ball, "throwable");
        const { rad } = GameObjectDefs.typeToDef(explosionType, "explosion");
        const unit = camera.m_scaleToScreen(1);
        const land = v2.add(from, v2.mul(way, dist * flown));
        const at = camera.m_pointToScreen(land);
        const g = this.ground;
        g.clear();

        for (let i = 1; i < DOTS; i++) {
            const t = (i + ((this.time * 2) % 1)) / DOTS;
            const p = v2.add(from, v2.mul(way, dist * flown * t));
            if (v2.distance(p, land) < rad.min) break;
            const s = camera.m_pointToScreen(p);
            g.beginFill(COLOR, 0.8 * Math.min(1, t * 6));
            g.drawCircle(s.x, s.y, unit * 0.17);
            g.endFill();
        }

        // how far the snow reaches
        g.lineStyle(unit * 0.07, COLOR, 0.4);
        g.beginFill(COLOR, 0.06);
        g.drawCircle(at.x, at.y, unit * rad.max);
        g.endFill();
        // the ring that fills as it loads
        const inner = unit * rad.min;
        g.lineStyle(unit * 0.42, DARK, 0.28);
        g.drawCircle(at.x, at.y, inner);
        const start = -Math.PI / 2;
        g.lineStyle(unit * 0.28, COLOR, loaded >= 1 ? 1 : 0.85);
        if (loaded >= 1) {
            // (a little jump the moment it is ready)
            const jump = 1 + 0.35 * Math.max(0, 1 - this.ready / 0.22);
            g.drawCircle(at.x, at.y, inner * jump);
        } else if (loaded > 0.01) {
            g.moveTo(at.x + Math.cos(start) * inner, at.y + Math.sin(start) * inner);
            g.arc(at.x, at.y, inner, start, start + loaded * Math.PI * 2);
        }
        // and a cross in the middle
        g.lineStyle(unit * 0.16, COLOR, 0.95);
        for (let k = 0; k < 4; k++) {
            const x = Math.cos((k * Math.PI) / 2);
            const y = Math.sin((k * Math.PI) / 2);
            g.moveTo(at.x + x * unit * 0.45, at.y + y * unit * 0.45);
            g.lineTo(at.x + x * unit * 1.1, at.y + y * unit * 1.1);
        }
        g.lineStyle(0);
    }
}
