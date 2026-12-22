import * as PIXI from "pixi.js-legacy";
import { math } from "../../shared/utils/math.ts";
import { util } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { Camera } from "./camera.ts";
import { perfMode } from "./perfMode.ts";
import type { Renderer } from "./renderer.ts";

//
// Where the Ice Dragon came down (iceDragon.ts): a trench ploughed through the snow
// with what it threw up heaped along both sides, and cracked ice at the bottom. The
// heaps are lit from the top-left like everything on the map, so they are never turned.
//

const PPU = 16;
/** seconds it lasts, and the last ones of those, in which it fills in */
const LIFE = 40;
const FILL = 8;
/** with the sled tracks: over the ground, under the footprints */
const Z_ORDER = 8;
/** half as wide as its belly */
const HALF = 2.9;
/** one bit of trench for every so many units */
const STEP = 1.15;

let hollowTexture: PIXI.Texture | null = null;
let heapTextures: PIXI.Texture[] = [];

function makeTextures() {
    if (hollowTexture) return;
    // the bottom of the trench: snow in its own shade
    const hollow = document.createElement("canvas");
    hollow.width = hollow.height = 128;
    const g = hollow.getContext("2d")!;
    const grad = g.createRadialGradient(64, 64, 8, 64, 64, 64);
    grad.addColorStop(0, "rgba(92,122,176,0.5)");
    grad.addColorStop(0.6, "rgba(104,134,186,0.36)");
    grad.addColorStop(1, "rgba(120,150,200,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
    hollowTexture = PIXI.Texture.from(hollow);

    // a heap: a few lumps, bright towards the light, and its shadow on the other side
    let seed = 5;
    const rand = () => {
        seed = (seed * 16807) % 2147483647;
        return seed / 2147483647;
    };
    heapTextures = [0, 1, 2, 3].map(() => {
        const heap = document.createElement("canvas");
        heap.width = heap.height = 96;
        const h = heap.getContext("2d")!;
        const lumps = Array.from({ length: 5 }, () => ({
            x: 42 + (rand() - 0.5) * 34,
            y: 42 + (rand() - 0.5) * 30,
            r: 12 + rand() * 12,
        }));
        lumps.sort((a, b) => b.x + b.y - a.x - a.y);
        for (const { x, y, r } of lumps) {
            const shade = h.createRadialGradient(
                x + r * 0.55,
                y + r * 0.6,
                r * 0.3,
                x + r * 0.55,
                y + r * 0.6,
                r * 1.15,
            );
            shade.addColorStop(0, "rgba(70,96,146,0.42)");
            shade.addColorStop(1, "rgba(70,96,146,0)");
            h.fillStyle = shade;
            h.fillRect(0, 0, 96, 96);
        }
        for (const { x, y, r } of lumps) {
            const light = h.createRadialGradient(x - r * 0.35, y - r * 0.4, r * 0.1, x, y, r);
            light.addColorStop(0, "rgba(255,255,255,1)");
            light.addColorStop(0.5, "rgba(240,246,254,1)");
            light.addColorStop(0.86, "rgba(176,196,228,1)");
            light.addColorStop(1, "rgba(150,174,214,0)");
            h.fillStyle = light;
            h.beginPath();
            h.arc(x, y, r, 0, Math.PI * 2);
            h.fill();
        }
        return PIXI.Texture.from(heap);
    });
}

export class DragonFurrow {
    private root = new PIXI.Container();
    /** (added in this order: the ice lies on the trench, the heaps over both) */
    private floor = new PIXI.Container();
    private heaps = new PIXI.Container();
    private last: Vec2 | null = null;
    private age = Infinity;

    constructor() {
        this.root.addChild(this.floor, this.heaps);
        this.root.visible = false;
    }

    get here() {
        return this.age < LIFE;
    }

    /** a new one: forget the last */
    start() {
        makeTextures();
        this.clear();
        this.age = 0;
    }

    private clear() {
        for (const part of [this.floor, this.heaps]) {
            for (const child of part.removeChildren()) child.destroy();
        }
        this.last = null;
        this.age = Infinity;
    }

    /** its belly went through here, that wide and in this direction */
    plough(pos: Vec2, dir: Vec2, wide = 1) {
        if (!this.here || (this.last && v2.distance(this.last, pos) < STEP)) return;
        this.last = v2.copy(pos);
        this.hollow(pos, wide);
        if (perfMode.enabled) return;
        const side = v2.perp(dir);
        for (const s of [-1, 1]) {
            for (let i = 0; i < 2; i++) {
                const off = s * (HALF * wide + util.random(-0.25, 0.5) + i * 0.7);
                this.heap(
                    v2.add(v2.add(pos, v2.mul(side, off)), v2.mul(dir, util.random(-0.6, 0.6))),
                    util.random(0.5, 0.85) * (i ? 0.7 : 1) * (0.6 + 0.4 * wide),
                );
            }
        }
    }

    /** what it pushed along in front of it, where it came to rest */
    bow(pos: Vec2, dir: Vec2) {
        if (!this.here || perfMode.enabled) return;
        for (let i = -4; i <= 4; i++) {
            const a = i * 0.32;
            const out = v2.rotate(dir, a);
            this.heap(v2.add(pos, v2.mul(out, util.random(2.6, 4))), util.random(0.7, 1.15) * (1 - Math.abs(i) * 0.06));
        }
    }

    /** what is left of it once it has gone to pieces */
    ice(pos: Vec2, size: number) {
        if (!this.here) return;
        const s = new PIXI.Sprite(PIXI.Texture.from("prismfall3d-dragon-frost.img"));
        s.anchor.set(0.5);
        s.position.set(pos.x * PPU, -pos.y * PPU);
        s.rotation = Math.random() * Math.PI * 2;
        s.scale.set(size);
        s.alpha = 0.9;
        this.floor.addChild(s);
    }

    private hollow(pos: Vec2, wide: number) {
        const s = new PIXI.Sprite(hollowTexture!);
        s.anchor.set(0.5);
        s.position.set(pos.x * PPU, -pos.y * PPU);
        s.scale.set((HALF * wide * 2.5 * PPU) / 128);
        this.floor.addChildAt(s, 0);
    }

    private heap(pos: Vec2, size: number) {
        const s = new PIXI.Sprite(heapTextures[Math.floor(Math.random() * heapTextures.length)]);
        s.anchor.set(0.44);
        s.position.set(pos.x * PPU, -pos.y * PPU);
        s.scale.set(size * 0.62);
        this.heaps.addChild(s);
    }

    update(dt: number, camera: Camera, renderer: Renderer) {
        if (!this.here) return;
        this.age += dt;
        if (!this.here) {
            this.clear();
            this.root.visible = false;
            return;
        }
        const origin = camera.m_pointToScreen(v2.create(0, 0));
        this.root.position.set(origin.x, origin.y);
        this.root.scale.set(camera.m_pixels(1));
        this.root.alpha = math.clamp((LIFE - this.age) / FILL, 0, 1);
        this.root.visible = true;
        renderer.addPIXIObj(this.root, 0, Z_ORDER, 1e6);
    }

    free() {
        this.clear();
        this.root.parent?.removeChild(this.root);
        this.root.destroy({ children: true });
    }
}
