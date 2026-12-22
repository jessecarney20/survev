import * as PIXI from "pixi.js-legacy";
import { collider } from "../../shared/utils/collider.ts";
import { math } from "../../shared/utils/math.ts";
import type { Camera } from "./camera.ts";
import type { Map as GameMap } from "./map.ts";
import type { HuskyBarn } from "./objects/husky.ts";
import { HUSKY_PPU } from "./objects/huskySheet.ts";
import type { PlayerBarn } from "./objects/player.ts";
import type { VehicleBarn } from "./objects/vehicle.ts";
import type { Renderer } from "./renderer.ts";
import type { Silhouettes } from "./silhouettes.ts";

//
// Long shadows as the sun goes down (daylight.ts). The 3D objects are kept as
// slices at known heights, so a shadow is each slice's outline moved along the
// ground by its height times the sun's angle: a pine throws a pointed shadow, a
// house a broad one. They fall the same way as the shadows painted into the art.
//

/** which way shadows fall on the screen: right and down, like the painted ones */
const DIR = { x: 0.8, y: 0.6 };
/** outlines closer together than this (units) read as one shape */
const MAX_GAP = 1.1;
/** things thinner than this (lamp posts, signs) get a solid bar for their shadow */
const THIN = 1.5;
/** walls and roofs with no slices of their own */
const ROOF_HEIGHT = 3.2;
/** over the ground, floors and most decals, under everything that stands on them */
const Z_ORDER = 9;

let discTexture: PIXI.Texture | null = null;
function getDisc() {
    if (!discTexture) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        const g = canvas.getContext("2d")!;
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(32, 32, 30, 0, Math.PI * 2);
        g.fill();
        discTexture = PIXI.Texture.from(canvas);
    }
    return discTexture;
}

export class SunShadows {
    private sprite = new PIXI.Sprite();
    private stage = new PIXI.Container();
    private fill = new PIXI.Sprite(PIXI.Texture.WHITE);
    private shapes = new PIXI.Container();
    private indoors = new PIXI.Graphics();
    private pool: PIXI.Sprite[] = [];
    private used = 0;
    private texture: PIXI.RenderTexture | null = null;

    constructor(
        private renderer: PIXI.IRenderer,
        private silhouettes: Silhouettes,
    ) {
        this.sprite.blendMode = PIXI.BLEND_MODES.MULTIPLY;
        this.sprite.visible = false;
        this.stage.addChild(this.fill, this.shapes, this.indoors);
    }

    hide() {
        this.sprite.visible = false;
    }

    free() {
        this.sprite.parent?.removeChild(this.sprite);
    }

    private add(
        texture: PIXI.Texture,
        x: number,
        y: number,
        sx: number,
        sy: number,
        rotation: number,
        tint: number,
        alpha: number,
    ) {
        let s = this.pool[this.used];
        if (!s) {
            s = new PIXI.Sprite();
            s.anchor.set(0.5, 0.5);
            this.pool.push(s);
            this.shapes.addChild(s);
        }
        this.used++;
        s.visible = true;
        s.texture = texture;
        s.position.set(x, y);
        s.scale.set(sx, sy);
        s.rotation = rotation;
        s.tint = tint;
        s.alpha = alpha;
    }

    /** a straight shadow from (x, y) */
    private bar(x: number, y: number, length: number, width: number, tint: number) {
        const white = PIXI.Texture.WHITE;
        this.add(
            white,
            x + (DIR.x * length) / 2,
            y + (DIR.y * length) / 2,
            length / white.width,
            width / white.height,
            Math.atan2(DIR.y, DIR.x),
            tint,
            1,
        );
    }

    /** `length`: how far a shadow reaches for each unit of height; `strength`: 0 none to 1 full */
    update(
        length: number,
        strength: number,
        map: GameMap,
        camera: Camera,
        renderer: Renderer,
        playerBarn: PlayerBarn,
        vehicleBarn: VehicleBarn,
        huskyBarn: HuskyBarn,
    ) {
        const w = camera.m_screenWidth;
        const h = camera.m_screenHeight;
        const scale = 0.5;
        const lw = Math.max(1, Math.ceil(w * scale));
        const lh = Math.max(1, Math.ceil(h * scale));
        if (!this.texture || this.texture.width !== lw || this.texture.height !== lh) {
            this.texture?.destroy(true);
            this.texture = PIXI.RenderTexture.create({ width: lw, height: lh });
            this.sprite.texture = this.texture;
        }
        this.fill.width = lw;
        this.fill.height = lh;
        // cool shade against the warm evening light
        const shade = (c: number) => Math.round(math.lerp(strength, 1, c) * 255);
        const tint = (shade(0.52) << 16) | (shade(0.58) << 8) | shade(0.8);

        this.used = 0;
        const z = camera.m_z() * scale;
        const reach = 24 * length * camera.m_z();
        const visible = (x: number, y: number, size: number) =>
            x < w + size && y < h + size && x > -size - reach && y > -size - reach;

        // houses first: a roof's outline swept along the ground
        const rooms: Array<{ minX: number; minY: number; maxX: number; maxY: number; open: number }> = [];
        const buildings = map.m_buildingPool.m_getPool();
        for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (!b.active || b.layer !== 0 || b.ceilingDead) continue;
            const roof = b.imgs.filter((img) => img.isCeiling && img.sprite.texture.width > 1);
            if (!roof.length) continue;
            for (const region of b.ceiling.zoomRegions) {
                if (!region.zoomIn) continue;
                const box = collider.toAabb(region.zoomIn);
                rooms.push({
                    minX: box.min.x,
                    minY: box.min.y,
                    maxX: box.max.x,
                    maxY: box.max.y,
                    open: 1 - b.ceiling.fadeAlpha,
                });
            }
            for (const img of roof) {
                const s = img.sprite;
                if (!visible(s.x, s.y, Math.max(Math.abs(s.width), Math.abs(s.height)))) continue;
                const outline = this.silhouettes.get(s.texture);
                const k = scale / this.silhouettes.scale;
                const steps = math.clamp(Math.ceil((ROOF_HEIGHT * length) / 0.6), 1, 14);
                for (let n = 0; n <= steps; n++) {
                    const d = ((ROOF_HEIGHT * length * n) / steps) * z;
                    this.add(
                        outline,
                        s.x * scale + DIR.x * d,
                        s.y * scale + DIR.y * d,
                        s.scale.x * k,
                        s.scale.y * k,
                        s.rotation,
                        tint,
                        1,
                    );
                }
            }
        }

        const inRoom = (x: number, y: number) =>
            rooms.some((r) => x > r.minX - 0.6 && x < r.maxX + 0.6 && y > r.minY - 0.6 && y < r.maxY + 0.6);

        // trees, rocks, crates: each slice where the sun puts it
        const obstacles = map.m_obstaclePool.m_getPool();
        for (let i = 0; i < obstacles.length; i++) {
            const o = obstacles[i];
            if (!o.active || o.dead || o.layer !== 0 || o.isWall || o.isDoor || o.isWindow || o.height < 0.5) continue;
            if (!o.sprite.visible || !o.collidable || o.sprite.texture.width <= 1) continue;
            const p = camera.m_pointToScreen(o.pos);
            if (!visible(p.x, p.y, 160) || inRoom(o.pos.x, o.pos.y)) continue;
            const sx = (o.sprite.scale.x * scale) / this.silhouettes.scale;
            const sy = (o.sprite.scale.y * scale) / this.silhouettes.scale;
            const slices = o.bandSprites.filter((band) => band.visible);
            const c = o.collider;
            const width = c.type === collider.Type.Circle
                ? c.rad * 2
                : Math.min(c.max.x - c.min.x, c.max.y - c.min.y);
            if (width < THIN) {
                const top = slices.length ? o.bandHeights[slices.length - 1] * o.scale : o.height >= 5 ? 3 : 1;
                this.bar(p.x * scale, p.y * scale, top * length * z, width * 0.6 * z, tint);
                if (slices.length) {
                    const outline = this.silhouettes.get(slices[slices.length - 1].texture);
                    const d = top * length * z;
                    this.add(
                        outline,
                        p.x * scale + DIR.x * d,
                        p.y * scale + DIR.y * d,
                        sx,
                        sy,
                        o.sprite.rotation,
                        tint,
                        1,
                    );
                }
                continue;
            }
            if (!slices.length) {
                // a flat picture: stand it up a little
                const tall = (o.height >= 5 ? 2 : 1) * o.scale;
                const steps = Math.max(1, Math.ceil((tall * length) / MAX_GAP));
                for (let n = 1; n <= steps; n++) {
                    const d = ((tall * length * n) / steps) * z;
                    const outline = this.silhouettes.get(o.sprite.texture);
                    this.add(
                        outline,
                        p.x * scale + DIR.x * d,
                        p.y * scale + DIR.y * d,
                        sx,
                        sy,
                        o.sprite.rotation,
                        tint,
                        1,
                    );
                }
                continue;
            }
            let from = 0;
            for (let b = 0; b < slices.length; b++) {
                const to = o.bandHeights[b] * o.scale;
                // the slices of a tree get smaller towards its top, so they go closer together
                const gap = MAX_GAP * (1 - (0.65 * b) / slices.length);
                const steps = Math.min(8, Math.max(1, Math.ceil(((to - from) * length) / gap)));
                const outline = this.silhouettes.get(slices[b].texture);
                for (let n = 1; n <= steps; n++) {
                    const d = (from + ((to - from) * n) / steps) * length * z;
                    this.add(
                        outline,
                        p.x * scale + DIR.x * d,
                        p.y * scale + DIR.y * d,
                        sx,
                        sy,
                        o.sprite.rotation,
                        tint,
                        1,
                    );
                }
                from = to;
            }
        }

        // what one rides: its outlines, from the ground up
        for (const v of vehicleBarn.vehiclePool.m_getPool()) {
            if (!v.active || inRoom(v.visualPos.x, v.visualPos.y)) continue;
            // the pictures are drawn at half size (vehicleArt.ts)
            const size = (camera.m_pixels(0.5) * scale) / this.silhouettes.scale;
            const lift = (v.lift - 1) * 9;
            for (const part of v.outlines()) {
                const at = camera.m_pointToScreen(part.at);
                if (!visible(at.x, at.y, 200)) break;
                const outline = this.silhouettes.get(part.texture);
                const tall = part.to - part.from;
                const steps = Math.max(2, Math.ceil((tall * length) / 0.7));
                for (let n = 0; n <= steps; n++) {
                    const d = (lift + part.from + (tall * n) / steps) * length * z;
                    this.add(
                        outline,
                        at.x * scale + DIR.x * d,
                        at.y * scale + DIR.y * d,
                        size,
                        size,
                        part.rotation,
                        tint,
                        1,
                    );
                }
            }
        }

        // the dogs: their outline as high as their back
        for (const dog of huskyBarn.huskyPool.m_getPool()) {
            const part = dog.active ? dog.outline() : null;
            if (!part || inRoom(part.at.x, part.at.y)) continue;
            const at = camera.m_pointToScreen(part.at);
            if (!visible(at.x, at.y, 60)) continue;
            const outline = this.silhouettes.get(part.texture);
            const size = (camera.m_pixels(16 / HUSKY_PPU) * dog.build * scale) / this.silhouettes.scale;
            const steps = Math.max(2, Math.ceil((part.to * length) / 0.6));
            for (let n = 0; n <= steps; n++) {
                const d = ((part.to * n) / steps) * length * z;
                this.add(
                    outline,
                    at.x * scale + DIR.x * d,
                    at.y * scale + DIR.y * d,
                    size,
                    size,
                    part.rotation,
                    tint,
                    1,
                );
            }
        }

        // people: shoulders, then a head
        const players = playerBarn.playerPool.m_getPool();
        for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (!p.active || p.m_netData.m_dead || p.aloft || p.layer !== 0) continue;
            const at = camera.m_pointToScreen(p.m_visualPos);
            if (!visible(at.x, at.y, 60) || inRoom(p.m_visualPos.x, p.m_visualPos.y)) continue;
            // (on the Snowcat they stand as high as its deck)
            const foot = p.vehicle?.def.tracked ? 1.6 : 0;
            const tall = 1.7 * p.m_rad;
            const steps = Math.max(3, Math.ceil((tall * length) / 0.7));
            for (let n = 1; n <= steps; n++) {
                const t = n / steps;
                const rad = p.m_rad * (t < 0.72 ? 0.85 : 0.6);
                const d = (foot + tall * t) * length * z;
                const size = (rad * z) / 30;
                this.add(getDisc(), at.x * scale + DIR.x * d, at.y * scale + DIR.y * d, size, size, 0, tint, 1);
            }
        }
        for (let i = this.used; i < this.pool.length; i++) this.pool[i].visible = false;

        // looking into a room: no sun in there
        this.indoors.clear();
        for (const r of rooms) {
            if (r.open <= 0) continue;
            const min = camera.m_pointToScreen({ x: r.minX, y: r.maxY });
            const max = camera.m_pointToScreen({ x: r.maxX, y: r.minY });
            this.indoors.beginFill(0xffffff, r.open);
            this.indoors.drawRect(
                min.x * scale,
                min.y * scale,
                (max.x - min.x) * scale,
                (max.y - min.y) * scale,
            );
            this.indoors.endFill();
        }

        this.renderer.render(this.stage, { renderTexture: this.texture, clear: true });
        this.sprite.visible = true;
        this.sprite.position.set(0, 0);
        this.sprite.width = w;
        this.sprite.height = h;
        renderer.addPIXIObj(this.sprite, 0, Z_ORDER, 0);
    }
}
