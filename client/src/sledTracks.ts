import * as PIXI from "pixi.js-legacy";
import type { Vec2 } from "../../shared/utils/v2.ts";
import type { Camera } from "./camera.ts";
import type { Renderer } from "./renderer.ts";

//
// The marks a snowmobile leaves in the snow: a thin groove under each ski and the
// wide ladder of its track. The Snowcat leaves two ladders and the flat lane of its
// plough between them. One mesh for each of them, a strip for each of the three, with
// a new cross-section every so often. The grooves are lit like the rest of the map:
// from the top-left, so one wall is in shade and the other catches the light.
//

/** cross-sections kept for each sled */
const POINTS = 300;
/** units between them */
const GAP = 0.9;
/** seconds until the snow has filled them in */
const LIFE = 15;
/** over the ground and paths, under the footprints */
const Z_ORDER = 8;

/** what touches the snow: how far forward, how far to the left, half its width, how deep */
interface Runner {
    x: number;
    y: number;
    half: number;
    depth: number;
}
const STRIPS = 3;
const SLED: Runner[] = [
    { x: 1.9, y: 1.32, half: 0.15, depth: 1 },
    { x: -1.4, y: 0, half: 0.6, depth: 1 },
    { x: 1.9, y: -1.32, half: 0.15, depth: 1 },
];
const SNOWCAT: Runner[] = [
    // (the lane goes down first, the belts run over it)
    { x: -3, y: 0, half: 3.2, depth: 0.42 },
    { x: -3.4, y: 2.2, half: 0.62, depth: 1 },
    { x: -3.4, y: -2.2, half: 0.62, depth: 1 },
];
const VERTS = STRIPS * 2;
/** x, y, across (-1 to 1), along, half width, born, strength, and which way the side faces the light */
const FLOATS = 8;

const VERTEX = `
attribute vec2 aPos;
attribute vec3 aStrip;
attribute vec3 aLook;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform float uTime;
varying vec3 vStrip;
varying vec2 vLook;
void main() {
    gl_Position = vec4((projectionMatrix * translationMatrix * vec3(aPos, 1.0)).xy, 0.0, 1.0);
    vStrip = aStrip;
    float age = clamp((uTime - aLook.x) / ${LIFE.toFixed(1)}, 0.0, 1.0);
    vLook = vec2(aLook.y * (1.0 - age * age), aLook.z);
}`;

const FRAGMENT = `
#ifdef GL_FRAGMENT_PRECISION_HIGH
precision highp float;
#else
precision mediump float;
#endif
varying vec3 vStrip;
varying vec2 vLook;
void main() {
    float across = vStrip.x;
    float off = abs(across);
    // the plough's lane is many times wider than a belt, its walls just as narrow
    float lane = step(2.0, vStrip.z);
    float inside = 1.0 - smoothstep(mix(0.7, 0.94, lane), 1.0, off);
    // the walls: one faces the light, the other is in shade
    float wall = smoothstep(mix(0.4, 0.9, lane), mix(0.8, 0.96, lane), off) * sign(across) * vLook.y;
    // the track's lugs press a ladder into the snow
    float belt = step(0.3, vStrip.z) * (1.0 - lane);
    float rung = belt * smoothstep(0.12, 0.3, abs(fract(vStrip.y / 0.62) - 0.5)) * (1.0 - smoothstep(0.62, 0.8, off));
    float dark = inside * (mix(0.26, 0.2, lane) + 0.2 * rung + 0.34 * max(-wall, 0.0));
    float light = inside * 0.75 * max(wall, 0.0);
    float a = clamp(dark + light, 0.0, 1.0) * vLook.x;
    vec3 color = mix(vec3(0.42, 0.52, 0.68), vec3(1.0), light / max(dark + light, 0.001));
    gl_FragColor = vec4(color * a, a);
}`;

let indices: Uint16Array | null = null;
function getIndices() {
    if (!indices) {
        indices = new Uint16Array((POINTS - 1) * STRIPS * 6);
        let n = 0;
        for (let p = 0; p < POINTS - 1; p++) {
            for (let r = 0; r < STRIPS; r++) {
                const a = p * VERTS + r * 2;
                const b = a + VERTS;
                indices.set([a, a + 1, b, a + 1, b + 1, b], n);
                n += 6;
            }
        }
    }
    return indices;
}

export const trackProgram = () => PIXI.Program.from(VERTEX, FRAGMENT, "sled-tracks");

/** one sled's marks. When the sled is gone they stay until the snow has filled them in. */
export class SledTracks {
    readonly mesh: PIXI.Mesh<PIXI.Shader>;
    /** the vehicle that is making them */
    owner = 0;
    runners = SLED;
    private data = new Float32Array(POINTS * VERTS * FLOATS);
    private buffer: PIXI.Buffer;
    /** finished cross-sections; the one after them moves with the sled */
    private count = 0;
    private along = 0;
    private last: Vec2 = { x: 0, y: 0 };
    private lastStrength = 0;
    /** when the newest one was made */
    private newest = 0;

    constructor(shader: PIXI.Shader) {
        this.buffer = new PIXI.Buffer(this.data as unknown as PIXI.IArrayBuffer, false);
        const stride = FLOATS * 4;
        const geometry = new PIXI.Geometry()
            .addAttribute("aPos", this.buffer, 2, false, PIXI.TYPES.FLOAT, stride, 0)
            .addAttribute("aStrip", this.buffer, 3, false, PIXI.TYPES.FLOAT, stride, 8)
            .addAttribute("aLook", this.buffer, 3, false, PIXI.TYPES.FLOAT, stride, 20)
            .addIndex(getIndices() as unknown as PIXI.IArrayBuffer);
        this.mesh = new PIXI.Mesh(geometry, shader);
        this.mesh.visible = false;
    }

    clear() {
        this.owner = 0;
        this.count = 0;
        this.along = 0;
        this.lastStrength = 0;
        this.mesh.size = 0;
        this.mesh.visible = false;
    }

    /** all filled in, so the mesh can go to another sled */
    done(time: number) {
        return this.owner === 0 && (this.count === 0 || time - this.newest > LIFE);
    }

    private write(at: number, pos: Vec2, heading: number, time: number, strength: number) {
        const cos = Math.cos(heading);
        const sin = Math.sin(heading);
        // the sled's left, and how much a wall on that side faces the light (which comes from the top-left)
        const lit = -sin * 0.8 - cos * 0.6;
        let o = at * VERTS * FLOATS;
        const d = this.data;
        for (const r of this.runners) {
            for (let side = 1; side >= -1; side -= 2) {
                const y = r.y + side * r.half;
                d[o] = pos.x + cos * r.x - sin * y;
                d[o + 1] = pos.y + sin * r.x + cos * y;
                d[o + 2] = side;
                d[o + 3] = this.along;
                d[o + 4] = r.half;
                d[o + 5] = time;
                d[o + 6] = strength * r.depth;
                d[o + 7] = lit;
                o += FLOATS;
            }
        }
    }

    /** the sled is here now; `strength` 0 leaves no mark (a road, a bridge, the air) */
    add(pos: Vec2, heading: number, time: number, strength: number) {
        const dx = pos.x - this.last.x;
        const dy = pos.y - this.last.y;
        const dist = Math.sqrt(dx * dx + dy * dy);
        // somewhere else altogether: start again, with nothing in between
        if (this.count === 0 || dist > 8) {
            if (this.count > 0) this.push(this.last, heading, time, 0);
            this.push(pos, heading, time, 0);
            this.push(pos, heading, time, strength);
            this.last = { x: pos.x, y: pos.y };
            this.lastStrength = strength;
        } else if (dist >= GAP) {
            this.along += dist;
            // a clean edge where the snow starts and stops
            if (this.lastStrength === 0 && strength > 0) this.push(this.last, heading, time, 0);
            this.push(pos, heading, time, strength);
            this.last = { x: pos.x, y: pos.y };
            this.lastStrength = strength;
        }
        // the newest end is always right under the sled
        const live = this.along;
        this.along += dist >= GAP ? 0 : dist;
        this.write(this.count, pos, heading, time, strength);
        this.along = live;
        if (strength > 0) this.newest = time;
        this.mesh.size = this.count * STRIPS * 6;
        this.buffer.update();
    }

    private push(pos: Vec2, heading: number, time: number, strength: number) {
        if (this.count >= POINTS - 3) {
            // full: let go of the oldest quarter, long filled in by now
            const drop = Math.floor(POINTS / 4);
            this.data.copyWithin(0, drop * VERTS * FLOATS, this.count * VERTS * FLOATS);
            this.count -= drop;
        }
        this.write(this.count, pos, heading, time, strength);
        this.count++;
        this.newest = time;
    }

    render(camera: Camera, renderer: Renderer) {
        this.mesh.visible = this.count > 1;
        if (!this.mesh.visible) return;
        const origin = camera.m_pointToScreen({ x: 0, y: 0 });
        const z = camera.m_z();
        this.mesh.position.set(origin.x, origin.y);
        this.mesh.scale.set(z, -z);
        renderer.addPIXIObj(this.mesh, 0, Z_ORDER, this.owner);
    }
}

/** every sled's marks (objects/vehicle.ts) */
export class SledTrackBarn {
    private all: SledTracks[] = [];
    private spare: SledTracks[] = [];
    private shader: PIXI.Shader | null = null;
    private time = 0;

    /** `off`: performance mode or the canvas renderer, which cannot draw them */
    constructor(private off: boolean) {}

    /** `belts`: the Snowcat's marks */
    add(owner: number, pos: Vec2, heading: number, strength: number, belts = false) {
        if (this.off) return;
        let tracks = this.all.find((t) => t.owner === owner);
        if (!tracks) {
            if (strength === 0) return;
            this.shader ??= new PIXI.Shader(trackProgram(), { uTime: 0 });
            tracks = this.spare.pop() ?? new SledTracks(this.shader);
            tracks.clear();
            tracks.owner = owner;
            tracks.runners = belts ? SNOWCAT : SLED;
            this.all.push(tracks);
        }
        tracks.add(pos, heading, this.time, strength);
    }

    /** the sled is gone, or parked: its marks stay where they are */
    release(owner: number) {
        const tracks = this.all.find((t) => t.owner === owner);
        if (tracks) tracks.owner = 0;
    }

    update(dt: number) {
        this.time += dt;
        for (let i = this.all.length - 1; i >= 0; i--) {
            const tracks = this.all[i];
            if (!tracks.done(this.time)) continue;
            tracks.clear();
            this.all.splice(i, 1);
            this.spare.push(tracks);
        }
    }

    render(camera: Camera, renderer: Renderer) {
        if (this.shader) this.shader.uniforms.uTime = this.time;
        for (const tracks of this.all) tracks.render(camera, renderer);
    }
}
