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
import { OVERLAP, pieces, ShadowSweep, STEPS, stepsTint } from "./shadowSweep.ts";
import type { Silhouettes } from "./silhouettes.ts";

//
// Long shadows as the sun goes down (daylight.ts). The 3D objects are kept as
// slices at known heights, so a shadow is each slice's outline swept along the
// ground (shadowSweep.ts) from its lower end to its upper one, times the sun's
// angle: a pine throws a pointed shadow, a house a broad one. They fall the same
// way as the shadows painted into the art.
//

/** which way shadows fall on the screen: right and down, like the painted ones */
const DIR = { x: 0.8, y: 0.6 };
/** round things thinner than this (units) are posts: a thin line, and what is up there at its end */
const POST = 1.2;
/** and that is as high as this */
const POST_TOP = 0.5;
/** walls and roofs with no slices of their own */
const ROOF_HEIGHT = 3.2;
/** over the ground, floors and most decals, under everything that stands on them */
const Z_ORDER = 9;
/** the picture of the shadows has about this many pixels, so big screens cost no more than small ones */
const PIXELS = 6e5;

/** an outline, and where it stands */
class Stamp {
    texture = PIXI.Texture.EMPTY;
    x = 0;
    y = 0;
    sx = 1;
    sy = 1;
    rotation = 0;
}

/** its radius, in a picture of 64 pixels */
const DISC = 30;
let discTexture: PIXI.Texture | null = null;
function getDisc() {
    if (!discTexture) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        const g = canvas.getContext("2d")!;
        g.fillStyle = "#fff";
        g.beginPath();
        g.arc(32, 32, DISC, 0, Math.PI * 2);
        g.fill();
        discTexture = PIXI.Texture.from(canvas);
    }
    return discTexture;
}

export class SunShadows {
    private sprite = new PIXI.Sprite();
    private stage = new PIXI.Container();
    private sweep: ShadowSweep | undefined;
    private outlines = new PIXI.Container();
    private indoors = new PIXI.Graphics();
    private pool: PIXI.Sprite[] = [];
    /** the outlines of this frame, by the steps their shadows go on from there */
    private stamps: Stamp[][] = Array.from({ length: STEPS + 1 }, () => []);
    private spare: Stamp[] = [];
    private texture: PIXI.RenderTexture | null = null;

    constructor(
        private renderer: PIXI.IRenderer,
        private silhouettes: Silhouettes,
    ) {
        this.sprite.blendMode = PIXI.BLEND_MODES.MULTIPLY;
        this.sprite.visible = false;
    }

    hide() {
        this.sprite.visible = false;
    }

    free() {
        this.sprite.parent?.removeChild(this.sprite);
    }

    /** `texture` standing at (x, y) in the picture, whose shadow reaches `from` one place `to` another (in pixels) */
    private add(
        texture: PIXI.Texture,
        x: number,
        y: number,
        sx: number,
        sy: number,
        rotation: number,
        from: number,
        to: number,
    ) {
        if (texture === PIXI.Texture.EMPTY) return;
        const long = Math.max(0, to - from);
        const count = pieces(long);
        const same = this.stamps[Math.min(STEPS, Math.ceil(long / count + OVERLAP))];
        for (let i = 0; i < count; i++) {
            const at = from + (long * i) / count;
            const stamp = this.spare.pop() ?? new Stamp();
            stamp.texture = texture;
            stamp.x = x + DIR.x * at;
            stamp.y = y + DIR.y * at;
            stamp.sx = sx;
            stamp.sy = sy;
            stamp.rotation = rotation;
            same.push(stamp);
        }
    }

    /** all outlines in one picture: where two of them meet, the one with the longer shadow counts */
    private drawOutlines() {
        const { margin } = this.sweep!;
        let used = 0;
        for (let steps = 0; steps <= STEPS; steps++) {
            const tint = stepsTint(steps);
            for (const stamp of this.stamps[steps]) {
                let s = this.pool[used];
                if (!s) {
                    s = this.pool[used] = new PIXI.Sprite();
                    s.anchor.set(0.5, 0.5);
                    this.outlines.addChild(s);
                }
                used++;
                s.visible = true;
                s.texture = stamp.texture;
                s.position.set(margin.x + stamp.x, margin.y + stamp.y);
                s.scale.set(stamp.sx, stamp.sy);
                s.rotation = stamp.rotation;
                s.tint = tint;
                this.spare.push(stamp);
            }
            this.stamps[steps].length = 0;
        }
        for (let i = used; i < this.pool.length; i++) this.pool[i].visible = false;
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
        const scale = Math.min(1, Math.sqrt(PIXELS / Math.max(1, w * h)));
        const lw = Math.max(1, Math.ceil(w * scale));
        const lh = Math.max(1, Math.ceil(h * scale));
        if (!this.texture || this.texture.width !== lw || this.texture.height !== lh) {
            this.texture?.destroy(true);
            this.texture = PIXI.RenderTexture.create({ width: lw, height: lh, resolution: 1 });
            this.sprite.texture = this.texture;
        }
        if (!this.sweep) {
            this.sweep = new ShadowSweep(this.renderer, DIR);
            this.stage.addChild(this.sweep.shade, this.indoors);
        }
        // cool shade against the warm evening light
        const shade = (c: number) => math.lerp(strength, 1, c);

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
                const high = ROOF_HEIGHT * length * z;
                this.add(outline, s.x * scale, s.y * scale, s.scale.x * k, s.scale.y * k, s.rotation, 0, high);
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
            const x = p.x * scale;
            const y = p.y * scale;
            const slice = (texture: PIXI.Texture, from: number, to: number) => {
                const outline = this.silhouettes.get(texture);
                this.add(outline, x, y, sx, sy, o.sprite.rotation, from * length * z, to * length * z);
            };
            if (c.type === collider.Type.Circle && c.rad * 2 < POST) {
                const top = slices.length ? o.bandHeights[slices.length - 1] * o.scale : o.height >= 5 ? 3 : 1;
                const size = (c.rad * 0.6 * z) / DISC;
                this.add(getDisc(), x, y, size, size, 0, 0, top * length * z);
                if (slices.length) slice(slices[slices.length - 1].texture, Math.max(0, top - POST_TOP), top);
                continue;
            }
            if (!slices.length) {
                // a flat picture: stand it up a little
                slice(o.sprite.texture, 0, (o.height >= 5 ? 2 : 1) * o.scale);
                continue;
            }
            let from = 0;
            slices.forEach((band, i) => {
                const to = o.bandHeights[i] * o.scale;
                slice(band.texture, from, to);
                from = to;
            });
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
                const from = (lift + part.from) * length * z;
                const to = (lift + part.to) * length * z;
                this.add(outline, at.x * scale, at.y * scale, size, size, part.rotation, from, to);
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
            this.add(outline, at.x * scale, at.y * scale, size, size, part.rotation, 0, part.to * length * z);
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
            const part = (rad: number, from: number, to: number) => {
                const size = (p.m_rad * rad * z) / DISC;
                const reach = (t: number) => (foot + tall * t) * length * z;
                this.add(getDisc(), at.x * scale, at.y * scale, size, size, 0, reach(from), reach(to));
            };
            part(0.85, 0, 0.72);
            part(0.6, 0.72, 1);
        }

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

        this.drawOutlines();
        this.sweep.run(this.outlines, lw, lh, [shade(0.52), shade(0.58), shade(0.8)]);
        this.renderer.render(this.stage, { renderTexture: this.texture, clear: true });
        this.sprite.visible = true;
        this.sprite.position.set(0, 0);
        this.sprite.width = w;
        this.sprite.height = h;
        renderer.addPIXIObj(this.sprite, 0, Z_ORDER, 0);
    }
}
