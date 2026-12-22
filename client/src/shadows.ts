import * as PIXI from "pixi.js-legacy";

//
// Real shadows for the night's lights (daylight.ts). Each light sweeps rays round
// itself, stops them at whatever is solid (walls, closed doors, trees, crates,
// people), and is drawn as the star-shaped area they reach. What a ray hits is
// itself lit: its shadow starts at its far side, so a crate by a campfire glows
// and the snow behind it goes dark.
//

/** something solid that stops light: a circle when `rad` is set, otherwise a box */
export interface Blocker {
    id: number;
    layer: number;
    x: number;
    y: number;
    rad: number;
    /** a circle's shadow starts this far out: a tree's trunk throws it, past the branches */
    cover: number;
    /** half the size of a box */
    hw: number;
    hh: number;
}

/** rays sent out evenly, on top of the ones aimed at the edges of things */
const EVEN_RAYS = 48;
const MAX_RAYS = 1100;
const MAX_BLOCKERS = 120;
/** aim just either side of an edge, so shadows have clean borders */
const EDGE = 0.0002;

const angles = new Float64Array(MAX_RAYS);
const near: Blocker[] = [];

function makeFanIndices() {
    const indices = new Uint16Array(MAX_RAYS * 3);
    for (let i = 0; i < MAX_RAYS; i++) {
        indices[i * 3] = 0;
        indices[i * 3 + 1] = i + 1;
        indices[i * 3 + 2] = i + 2;
    }
    return indices;
}
let fanIndices: Uint16Array | null = null;

/** a light that is blocked by solid things: one mesh, redrawn only when something moved */
export class ShadowLight {
    readonly mesh: PIXI.Mesh;
    /** last frame this light was used, so old ones can be handed on */
    frame = 0;
    private verts = new Float32Array((MAX_RAYS + 2) * 2);
    private uvs = new Float32Array((MAX_RAYS + 2) * 2);
    private signature = NaN;

    constructor(texture: PIXI.Texture) {
        fanIndices ??= makeFanIndices();
        const buf = (a: Float32Array | Uint16Array) => a as unknown as PIXI.IArrayBuffer;
        const geometry = new PIXI.MeshGeometry(buf(this.verts), buf(this.uvs), buf(fanIndices));
        this.mesh = new PIXI.Mesh(geometry, new PIXI.MeshMaterial(texture));
    }

    /** forget the shape, for a light that moves to another source */
    clear() {
        this.signature = NaN;
    }

    /**
     * work out what the light at (x, y) reaches; `owner` never blocks its own lantern.
     * `turn`: which way a beam points (its texture shines toward +x)
     */
    shape(x: number, y: number, rad: number, layer: number, blockers: Blocker[], owner: number, turn = 0) {
        near.length = 0;
        // a cheap fingerprint of everything that matters: unchanged means the shape still holds
        let sig = x * 7.31 + y * 13.17 + rad * 3.7 + turn * 5.13;
        for (let i = 0; i < blockers.length; i++) {
            const b = blockers[i];
            if (b.id === owner || ((b.layer & 1) !== (layer & 1) && !(b.layer & 2) && !(layer & 2))) continue;
            const dx = b.x - x;
            const dy = b.y - y;
            if (b.rad > 0) {
                const d2 = dx * dx + dy * dy;
                const reach = rad + b.rad;
                // a light inside something (a lamp post's own bulb) is not blocked by it
                if (d2 > reach * reach || d2 < (b.rad + 0.15) * (b.rad + 0.15)) continue;
            } else {
                const ox = Math.abs(dx) - b.hw;
                const oy = Math.abs(dy) - b.hh;
                if (ox > rad || oy > rad || (ox < 0.05 && oy < 0.05)) continue;
            }
            near.push(b);
            sig = sig * 1.000013 + b.x * 1.37 + b.y * 2.71 + b.id * 0.011 + b.rad * 3.31;
            if (near.length >= MAX_BLOCKERS) break;
        }
        if (sig === this.signature) return;
        this.signature = sig;

        // where to look: evenly all round, and just either side of every edge
        let n = 0;
        for (let i = 0; i < EVEN_RAYS; i++) angles[n++] = -Math.PI + (i / EVEN_RAYS) * Math.PI * 2;
        const aim = (a: number) => {
            if (n >= MAX_RAYS - 1) return;
            angles[n++] = a > Math.PI ? a - Math.PI * 2 : a < -Math.PI ? a + Math.PI * 2 : a;
        };
        for (let i = 0; i < near.length; i++) {
            const b = near[i];
            const dx = b.x - x;
            const dy = b.y - y;
            if (b.rad > 0) {
                const a = Math.atan2(dy, dx);
                const w = Math.asin(Math.min(1, b.rad / Math.sqrt(dx * dx + dy * dy)));
                aim(a - w - EDGE);
                aim(a - w + EDGE);
                aim(a - w * 0.6);
                aim(a);
                aim(a + w * 0.6);
                aim(a + w - EDGE);
                aim(a + w + EDGE);
            } else {
                for (let c = 0; c < 4; c++) {
                    const a = Math.atan2(dy + (c & 1 ? b.hh : -b.hh), dx + (c & 2 ? b.hw : -b.hw));
                    aim(a - EDGE);
                    aim(a + EDGE);
                }
            }
        }
        angles.subarray(0, n).sort();

        const verts = this.verts;
        const uvs = this.uvs;
        verts[0] = verts[1] = 0;
        uvs[0] = uvs[1] = 0.5;
        const half = 0.5 / rad;
        const tx = Math.cos(turn) * half;
        const ty = Math.sin(turn) * half;
        for (let r = 0; r < n; r++) {
            const ux = Math.cos(angles[r]);
            const uy = Math.sin(angles[r]);
            let dist = rad;
            for (let i = 0; i < near.length; i++) {
                const b = near[i];
                const dx = b.x - x;
                const dy = b.y - y;
                if (b.rad > 0) {
                    const along = dx * ux + dy * uy;
                    if (along <= 0) continue;
                    const off = dx * dx + dy * dy - along * along;
                    if (off >= b.rad * b.rad) continue;
                    // under the branches yourself, the shadow starts at the trunk
                    const cover = Math.max(b.rad, Math.min(b.cover, along));
                    const out = along + Math.sqrt(Math.max(0, cover * cover - off));
                    if (out < dist) dist = out;
                } else {
                    let t0 = -Infinity;
                    let t1 = Infinity;
                    if (Math.abs(ux) > 1e-9) {
                        const a = (dx - b.hw) / ux;
                        const c = (dx + b.hw) / ux;
                        t0 = Math.min(a, c);
                        t1 = Math.max(a, c);
                    } else if (Math.abs(dx) > b.hw) continue;
                    if (Math.abs(uy) > 1e-9) {
                        const a = (dy - b.hh) / uy;
                        const c = (dy + b.hh) / uy;
                        t0 = Math.max(t0, Math.min(a, c));
                        t1 = Math.min(t1, Math.max(a, c));
                    } else if (Math.abs(dy) > b.hh) continue;
                    if (t0 > 0 && t1 > t0 && t1 < dist) dist = t1;
                }
            }
            const o = (r + 1) * 2;
            verts[o] = ux * dist;
            verts[o + 1] = uy * dist;
            uvs[o] = 0.5 + verts[o] * tx + verts[o + 1] * ty;
            uvs[o + 1] = 0.5 - verts[o] * ty + verts[o + 1] * tx;
        }
        // close the fan
        const last = (n + 1) * 2;
        verts[last] = verts[2];
        verts[last + 1] = verts[3];
        uvs[last] = uvs[2];
        uvs[last + 1] = uvs[3];
        this.mesh.size = n * 3;
        const geometry = this.mesh.geometry;
        geometry.getBuffer("aVertexPosition").update();
        geometry.getBuffer("aTextureCoord").update();
    }
}
