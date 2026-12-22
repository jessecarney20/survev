import type { Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { FrostConfig } from "../../../shared/utils/frost.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Game } from "./game.ts";
import type { Decal } from "./objects/decal.ts";

interface Floe {
    pos: Vec2;
    age: number;
    decal: Decal;
    surface: { layer: number; colliders: Collider[] };
}

/** Ice on the water where frost was breathed over it: one can walk there until it melts */
export class IceFloes {
    floes: Floe[] = [];

    constructor(readonly game: Game) {}

    /** frost passes over this place. True if there is a new floe */
    freeze(pos: Vec2) {
        const { every, time, rad, most } = FrostConfig.floe;
        const { map, decalBarn } = this.game;
        let close: Floe | undefined;
        for (const floe of this.floes) {
            if (v2.distance(floe.pos, pos) < every) close = floe;
        }
        if (close) {
            // it stays for as long as somebody keeps it cold
            close.decal.lifeTime = Math.max(close.decal.lifeTime, time);
            return false;
        }
        if (pos.x < 3 || pos.y < 3 || pos.x > map.width - 3 || pos.y > map.height - 3) return false;
        if (!map.isOnWater(pos, 0)) return false;
        if (this.floes.length >= most) this.floes[0].decal.lifeTime = 0;
        const at = v2.copy(pos);
        const decal = decalBarn.addDecal(
            "decal_ice_floe",
            at,
            0,
            util.randomInt(0, 3),
            util.random(0.92, 1.1),
        );
        decal.lifeTime = time;
        const surface = { layer: 0, colliders: [collider.createCircle(at, rad * decal.scale)] };
        map.iceSurfaces.push(surface);
        this.floes.push({ pos: at, age: 0, decal, surface });
        return true;
    }

    /** (the decals count down by themselves) */
    update(dt: number) {
        for (let i = this.floes.length - 1; i >= 0; i--) {
            const floe = this.floes[i];
            const young = floe.age < 1;
            floe.age += dt;
            if (floe.decal.lifeTime > 0 && !floe.decal.destroyed) {
                if (young && floe.age >= 1) {
                    // whoever sees it from now on sees it as it is: they don't watch it freeze
                    floe.decal.goreKills = 1;
                    floe.decal.setDirty();
                }
                continue;
            }
            util.removeFrom(this.game.map.iceSurfaces, floe.surface);
            this.floes.splice(i, 1);
        }
    }

    /** the map is being made again (map.ts) */
    clear() {
        this.floes = [];
    }
}
