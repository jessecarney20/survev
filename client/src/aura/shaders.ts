import type { AuraKind } from "../../../shared/defs/gameObjects/auraDefs.ts";

//
// How auras are painted (GLSL for WebGL 1 and 2).
//
// One looks straight down on the players, so what rises round them goes outwards on the
// screen: flames, mist and lightning start at the edge of their circle and lick away from it.
// All of that lies under them. Over them there is only a flash on their edge when it grows:
// one wants to see who it is.
//
// Heights and widths are in game units.
//

export const auraVertex = `
precision highp float;
attribute vec2 aVertexPosition;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
uniform vec4 uBox;
varying vec2 vAt;
void main() {
    vAt = mix(uBox.xy, uBox.zw, aVertexPosition);
    vec3 p = projectionMatrix * translationMatrix * vec3(vAt.x * 16.0, -vAt.y * 16.0, 1.0);
    gl_Position = vec4(p.xy, 0.0, 1.0);
}`;

/** what is a unit higher is so much further out on the screen */
export const REACH = 0.44;

const COMMON = `
precision highp float;
varying vec2 vAt;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uOver;   // 1: the flash on them, 0: what is round them
uniform float uPower;  // 0 to 1: how much of it there is
uniform float uHigh;
uniform float uWide;
uniform float uSeed;
uniform float uDusk;   // by night it shines, on white snow it has to have colour
uniform float uBurst;  // 1 when it has just grown, then back to 0
uniform float uFade;   // to see through all of it
uniform vec2 uLean;    // running: it stays behind the more the higher it is
uniform vec3 uDeep;
uniform vec3 uMain;
uniform vec3 uHot;

const float TAU = 6.2831853;
const float REACH = ${REACH.toFixed(3)};

vec4 noise(vec2 p) { return texture2D(uNoise, p); }
float hash(float n) { return fract(sin(n * 91.3458 + 17.17) * 47453.5453); }
vec3 hash3(vec2 p) {
    vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));
    return fract(sin(q) * 43758.5453);
}

// painted from the top to the bottom; shine: adds its light instead of covering what is below
vec4 sum = vec4(0.0);
void lay(vec3 color, float a, float shine) {
    a = clamp(a, 0.0, 1.0);
    sum += (1.0 - sum.a) * vec4(color * a, a * (1.0 - shine));
}

// what one sees here rose from a ring of radius r: from where on it (0 to 1 round it), how
// high it is by now, and how far from their middle it is on the screen
vec3 rise(float r) {
    // |vAt + uLean * z| = r + REACH * z
    float b = r * REACH - dot(vAt, uLean);
    float c = dot(vAt, vAt) - r * r;
    float z = c / (b + sqrt(max(0.0, b * b + c * (REACH * REACH - dot(uLean, uLean)))));
    vec2 from = vAt + uLean * max(z, 0.0);
    return vec3(atan(from.y, from.x) / TAU, z, length(from));
}

// little lights on their way up
void sparks(float r, float across, float speed, float size, vec3 color, float amount) {
    vec3 w = rise(r);
    if (w.y < 0.0) return;
    float tall = 1.1;
    vec2 g = vec2(w.x * across + 0.3 * sin(w.y * 1.7 + uSeed), w.y / tall - uTime * speed);
    vec2 cell = floor(g);
    vec3 rnd = hash3(vec2(mod(cell.x, across), cell.y) + uSeed);
    if (rnd.z > amount) return;
    // (round on the screen, wherever it is)
    vec2 d = (fract(g) - 0.3 - 0.4 * rnd.xy) * vec2(TAU * w.z / across, tall * REACH);
    float h = w.y / (uHigh * (0.8 + 0.9 * rnd.x) + 0.6);
    float a = smoothstep(size, size * 0.25, length(d)) * smoothstep(1.0, 0.6, h) * smoothstep(0.0, 0.12, h);
    a *= 0.65 + 0.35 * sin(uTime * (6.0 + 9.0 * rnd.y) + rnd.x * TAU);
    lay(color, a, 0.35 + 0.5 * uDusk);
}

// on the ground, under all of it
void ground(vec3 color, float amount) {
    float d = length(vAt) / uWide;
    float a = exp(-pow(max(d - 0.9, 0.0) / (0.5 + 0.35 * uPower), 2.0)) * 0.7;
    // it is let loose in a ring
    a += uBurst * exp(-pow((d - 1.0 - 2.6 * (1.0 - uBurst)) / 0.16, 2.0)) * 1.2;
    lay(color, a * amount, 0.55 * uDusk);
}

// their edge lights up when it has just grown, and that is all: their skin comes first
void flash() {
    float d = length(vAt);
    float way = atan(vAt.y, vAt.x) / TAU;
    float play = noise(vec2(way * 2.0 + uSeed, uTime * 0.21)).r;
    float a = smoothstep(0.9 - 0.4 * uBurst, 1.0, d) * smoothstep(1.06, 1.0, d);
    lay(mix(uMain, uHot, 0.35 * play), a * (0.4 + 0.5 * play) * uBurst, 0.45 + 0.4 * uDusk);
}
`;

/** each kind's own part: paints with lay() */
const KINDS: Record<AuraKind, string> = {
    // light threads that rise and fade
    wisps: `
void paint() {
    sparks(uWide, 11.0, 0.5, 0.085, uHot, 0.25 + 0.4 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.92 + 0.1 * k));
        if (w.y < -0.2) continue;
        float h = w.y / uHigh;
        float sway = (noise(vec2(w.y * 0.11 + k * 0.3, uTime * 0.05 + uSeed)).r - 0.5) * 0.3;
        float n = noise(vec2(w.x * 3.0 + sway + k * 0.37, h * 0.12 - uTime * (0.07 + 0.02 * k) + uSeed)).g;
        float a = pow(smoothstep(0.42, 0.8, n), 1.3) * smoothstep(1.0, 0.2, h) * smoothstep(-0.2, 0.15, w.y);
        a *= 0.35 + 0.65 * uPower;
        vec3 c = mix(uDeep, uMain, smoothstep(0.05, 0.45, a));
        lay(mix(c, uHot, smoothstep(0.45, 0.95, a)), a * 0.95, 0.15 + 0.55 * uDusk);
    }
    ground(uMain, 0.5 * uPower + 0.15);
}`,
    fire: `
void paint() {
    sparks(uWide, 12.0, 0.95, 0.075, uHot, 0.2 + 0.45 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.9 + 0.09 * k));
        if (w.y < -0.4) continue;
        float h = w.y / (uHigh * (0.86 + 0.1 * k));
        float t = uTime * (0.42 + 0.05 * k);
        vec2 warp = noise(vec2(w.x * 2.0 + k * 0.31, w.y * 0.08 - t * 0.4)).rg - 0.5;
        float n = noise(vec2(w.x * 4.0 + warp.x * 0.3 + k * 0.23 + uSeed, w.y * 0.075 - t * 0.7 + warp.y * 0.1)).r * 0.62
            + noise(vec2(w.x * 8.0 + warp.y * 0.4 - uSeed, w.y * 0.13 - t * 1.1)).g * 0.38;
        // (tongues: where it is high it is higher)
        float tongue = noise(vec2(w.x * 5.0 + warp.x * 0.2 + k * 0.19 + uSeed, uTime * 0.17)).r - 0.5;
        float f = n + 0.24 + 0.12 * uPower + 0.75 * tongue * h - h * (0.86 + 0.2 * n);
        float a = smoothstep(0.2, 0.42, f) * smoothstep(-0.4, 0.1, w.y);
        vec3 c = mix(uDeep, uMain, smoothstep(0.24, 0.46, f));
        c = mix(c, uHot, smoothstep(0.46, 0.74, f));
        lay(c * (1.0 + 0.25 * uDusk), a * (0.45 + 0.5 * uPower), (0.12 + 0.5 * uDusk) * smoothstep(0.35, 0.7, f));
    }
    ground(mix(uDeep, uMain, 0.6), 0.6 * uPower + 0.15);
}`,
    // it rolls over the ground, with flakes in it
    mist: `
void paint() {
    sparks(uWide, 10.0, 0.22, 0.1, uHot, 0.25 + 0.45 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.86 + 0.12 * k));
        if (w.y < -0.4) continue;
        float turn = uTime * (0.028 + 0.012 * k) * (mod(k, 2.0) < 0.5 ? 1.0 : -1.0);
        vec2 warp = noise(vec2(w.x * 2.0 - turn, w.y * 0.2 - uTime * 0.05 + k * 0.4)).rg - 0.5;
        float n = noise(vec2(w.x * 2.0 + turn + warp.x * 0.3 + uSeed, w.y * 0.24 - uTime * 0.075 + warp.y * 0.2)).r;
        float h = w.y / (uHigh * 0.95);
        float f = n * 1.15 - 0.04 - h * 0.62;
        float a = smoothstep(0.05, 0.55, f) * smoothstep(-0.4, 0.1, w.y);
        vec3 c = mix(uDeep, uMain, smoothstep(0.0, 0.32, f));
        c = mix(c, uHot, smoothstep(0.3, 0.62, f));
        lay(c, a * (0.35 + 0.42 * uPower), 0.1 + 0.4 * uDusk);
    }
    ground(uMain, 0.5 * uPower + 0.15);
}`,
    storm: `
float zigzag(float y, float s) {
    float i = floor(y);
    return mix(hash(i + s), hash(i + 1.0 + s), y - i) - 0.5;
}
void bolt(float k) {
    // each one strikes somewhere else, for a moment
    float beat = uTime * (2.3 + 0.7 * k) + hash(k + uSeed) * 7.0;
    float nr = floor(beat);
    float age = fract(beat);
    float rnd = hash(nr + k * 13.0 + uSeed);
    if (rnd > 0.35 + 0.6 * uPower) return;
    vec3 w = rise(uWide * 0.94);
    if (w.y < 0.0) return;
    float high = uHigh * (0.65 + 0.5 * hash(nr * 1.7 + k));
    float h = w.y / high;
    float jag = zigzag(w.y * 1.15, nr * 7.3 + k * 31.0) * 0.17
        + zigzag(w.y * 3.6, nr * 3.7 + k * 17.0 + floor(age * 4.0) * 5.0) * 0.055;
    float d = abs(fract(w.x - hash(nr * 3.1 + k * 5.0) - jag + 0.5) - 0.5) * TAU * w.z;
    float on = smoothstep(1.0, 0.35, age) * (0.6 + 0.4 * step(0.5, fract(age * 5.0 + rnd))) * smoothstep(1.0, 0.85, h);
    lay(uHot, smoothstep(0.085, 0.03, d) * on, 0.15 + 0.5 * uDusk);
    lay(mix(uDeep, uMain, 0.25 + 0.75 * uDusk), smoothstep(0.17, 0.07, d) * on, 0.5 * uDusk);
    lay(uMain, exp(-d * 5.0) * on * 0.8, 0.1 + 0.6 * uDusk);
}
void paint() {
    for (int i = 0; i < 6; i++) bolt(float(i));
    sparks(uWide, 12.0, 0.7, 0.06, uHot, 0.15 + 0.4 * uPower);
    for (int i = 0; i < 2; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.88 + 0.12 * k));
        if (w.y < -0.4) continue;
        float h = w.y / (uHigh * 0.9);
        float n = noise(vec2(w.x * 3.0 + uTime * (0.09 - 0.15 * k), w.y * 0.2 - uTime * 0.12 + uSeed + k * 0.4)).r;
        float f = n * 1.1 - 0.06 - h * 0.7;
        float a = smoothstep(0.05, 0.5, f) * smoothstep(-0.4, 0.1, w.y);
        lay(mix(uDeep, uMain, smoothstep(0.1, 0.5, f)), a * (0.35 + 0.4 * uPower), 0.05 + 0.4 * uDusk);
    }
    ground(uMain, 0.55 * uPower + 0.15);
}`,
    // dark smoke, and the light that gets round it
    shade: `
void paint() {
    sparks(uWide, 11.0, 0.5, 0.07, uHot, 0.2 + 0.4 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.88 + 0.1 * k));
        if (w.y < -0.4) continue;
        float h = w.y / (uHigh * (0.85 + 0.12 * k));
        float t = uTime * (0.2 + 0.03 * k);
        vec2 warp = noise(vec2(w.x * 2.0 - t * 0.2 + k * 0.4, w.y * 0.07 - t * 0.5)).rg - 0.5;
        float n = noise(vec2(w.x * 3.0 + warp.x * 0.5 + k * 0.29 + uSeed, w.y * 0.08 - t * 0.7 + warp.y * 0.24)).r;
        float tongue = noise(vec2(w.x * 4.0 + warp.y * 0.3 + k * 0.23 + uSeed, uTime * 0.1)).r - 0.5;
        float f = n + 0.22 + 0.1 * uPower + 0.9 * tongue * h - h * 1.02;
        float low = smoothstep(-0.4, 0.05, w.y);
        float edge = smoothstep(0.17, 0.24, f) * smoothstep(0.38, 0.26, f);
        lay(mix(uMain, uHot, 0.7), edge * low * (0.45 + 0.5 * uPower), 0.35 + 0.4 * uDusk);
        lay(mix(uMain, uDeep, smoothstep(0.24, 0.5, f)), smoothstep(0.2, 0.36, f) * low * (0.5 + 0.42 * uPower), 0.0);
    }
    ground(uDeep, 0.75 * uPower + 0.2);
}`,
    // northern lights: bright within, rays without
    curtain: `
void paint() {
    sparks(uWide, 12.0, 0.35, 0.07, uHot, 0.2 + 0.4 * uPower);
    for (int i = 0; i < 2; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.9 + 0.12 * k));
        if (w.y < -0.3) continue;
        float t = uTime * (k < 0.5 ? 0.05 : -0.04);
        float wave = noise(vec2(w.x * 2.0 + t, uTime * 0.03 + k * 0.5 + uSeed)).r;
        float low = (0.1 + 1.1 * wave) * (0.45 + 0.35 * k);
        float high = uHigh * (0.5 + 0.75 * wave);
        float h = (w.y - low) / high;
        float rays = noise(vec2(w.x * 7.0 + t * 2.0 + 0.04 * wave, uTime * 0.045 + k * 0.3)).g;
        rays = 0.35 + 0.9 * smoothstep(0.3, 0.75, rays);
        float a = smoothstep(-0.06, 0.05, h) * exp(-max(h, 0.0) * 2.1) * smoothstep(1.15, 0.6, h) * rays;
        a *= 0.5 + 0.75 * uPower;
        vec3 c = mix(uHot, uMain, smoothstep(0.0, 0.12, h));
        c = mix(c, uDeep, smoothstep(0.22, 0.75, h));
        lay(c, a, 0.15 + 0.55 * uDusk);
    }
    ground(uMain, 0.5 * uPower + 0.15);
}`,
    // beams of light, and gold dust
    rays: `
void paint() {
    sparks(uWide, 12.0, 0.42, 0.085, uHot, 0.3 + 0.45 * uPower);
    // a turning ring on the ground, like the dial of a clock
    float d = length(vAt) / uWide;
    float turn = atan(vAt.y, vAt.x) / TAU + uTime * 0.02;
    float line = exp(-pow((d - 1.42) / 0.028, 2.0)) + exp(-pow((d - 1.74) / 0.02, 2.0)) * 0.7;
    float tick = smoothstep(0.36, 0.44, abs(fract(turn * 24.0) - 0.5)) * smoothstep(0.1, 0.07, abs(d - 1.58));
    lay(uHot, (line + tick) * uPower * 0.85, 0.2 + 0.5 * uDusk);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.9 + 0.06 * k));
        if (w.y < -0.3) continue;
        float t = uTime * (mod(k, 2.0) < 0.5 ? 0.03 : -0.022);
        float n = noise(vec2(w.x * 5.0 + t + k * 0.27, uTime * 0.05 + uSeed)).g;
        float beam = pow(smoothstep(0.42, 0.86, n), 1.3) + 0.14;
        float h = w.y / (uHigh * (0.55 + 0.75 * n));
        float a = beam * smoothstep(1.0, 0.0, h) * smoothstep(-0.3, 0.1, w.y);
        vec3 c = mix(uHot, uMain, smoothstep(0.0, 0.5, h + 0.25 - 0.4 * beam));
        c = mix(c, uDeep, smoothstep(0.7, 1.0, h) * 0.6);
        lay(c, a * (0.5 + 0.6 * uPower), 0.2 + 0.55 * uDusk);
    }
    ground(uMain, 0.65 * uPower + 0.18);
}`,
    petals: `
void petal(float k) {
    // they wind outwards, each at its own pace, and begin again within
    float rnd = hash(k * 1.7 + uSeed);
    float go = uTime * (0.13 + 0.09 * rnd) + k * 0.381;
    float up = fract(go);
    float turn = hash(floor(go) + k * 7.0);
    if (turn > 0.45 + 0.6 * uPower) return;
    float way = TAU * (turn + up * (0.75 + 0.5 * rnd)) - uTime * 0.25;
    float z = uHigh * 1.05 * up;
    float r = uWide * (1.02 + 0.3 * hash(k + 3.0) + 0.1 * sin(up * 9.0)) + z * REACH;
    vec2 d = vAt - (vec2(cos(way), sin(way)) * r - uLean * z);
    // (the higher, the nearer to you)
    float size = (0.25 + 0.1 * rnd) * (0.9 + 0.3 * up);
    if (dot(d, d) > size * size * 1.4) return;
    float s = uTime * (0.8 + 1.4 * rnd) * (rnd > 0.5 ? 1.0 : -1.0) + k * 2.0;
    d = mat2(cos(s), sin(s), -sin(s), cos(s)) * d;
    // it tumbles: now one sees its face, now its edge
    float flip = sin(uTime * (1.7 + rnd) + k);
    d.y /= 0.42 + 0.3 * abs(flip);
    float e = length(d) / size;
    float across = d.x / size;
    float edge = 0.78 + 0.24 * across - 0.34 * smoothstep(0.3, 0.0, abs(d.y) / size) * smoothstep(0.3, 0.95, across);
    float a = smoothstep(edge, edge - 0.18, e) * smoothstep(0.0, 0.08, up) * smoothstep(1.0, 0.8, up);
    vec3 c = mix(uMain, uHot, smoothstep(-0.4, 0.8, across) * 0.8);
    c = mix(c, uDeep, 0.45 * smoothstep(edge - 0.4, edge - 0.1, e) + 0.25 * step(flip, 0.0));
    lay(c, a, 0.0);
}
void paint() {
    for (int i = 0; i < 18; i++) petal(float(i));
    vec3 w = rise(uWide * 0.94);
    if (w.y > -0.3) {
        float h = w.y / uHigh;
        float band = noise(vec2(w.x * 2.0 + w.y * 0.16 - uTime * 0.1, w.y * 0.05 + uSeed)).r;
        float a = smoothstep(0.35, 0.75, band) * smoothstep(1.0, 0.2, h) * smoothstep(-0.3, 0.1, w.y);
        lay(uMain, a * (0.25 + 0.4 * uPower), 0.3 + 0.4 * uDusk);
    }
    sparks(uWide, 11.0, 0.3, 0.06, uHot, 0.15 + 0.3 * uPower);
    ground(uMain, 0.5 * uPower + 0.15);
}`,
    // pieces of the Heart that circle round them
    shards: `
void shard(float k, float n) {
    float way = (uTime * 0.085 + k / n) * TAU;
    float z = uHigh * (0.42 + 0.16 * sin(k * 1.9 + 1.0)) + 0.16 * sin(uTime * 1.7 + k * 2.1);
    float r = uWide * 1.16 + z * REACH;
    vec2 d = vAt - (vec2(cos(way), sin(way)) * r - uLean * z);
    float big = (0.3 + 0.08 * sin(k * 3.7)) * (0.55 + 0.45 * uPower);
    // its long side points away from them
    float lean = way - TAU * 0.25 + 0.18 * sin(uTime + k);
    d = mat2(cos(lean), -sin(lean), sin(lean), cos(lean)) * d;
    vec2 q = abs(d) / vec2(big * 0.5, big * 1.3);
    float e = q.x + q.y;
    float a = smoothstep(1.04, 0.94, e);
    // four faces that turn in the light
    float side = d.x > (0.18 * sin(uTime * 1.3 + k)) * big ? 0.0 : 1.0;
    float upper = step(0.0, d.y);
    vec3 hue = mix(uMain, uDeep, 0.5 + 0.5 * sin(k * 2.0 + uTime * 0.35));
    vec3 c = mix(hue, uHot, 0.12 + 0.42 * side + 0.22 * upper);
    c = mix(c, uHot, smoothstep(0.8, 0.98, e) * 0.6);
    lay(c, a, 0.0);
    lay(hue, exp(-dot(d, d) / (big * big * 0.9)) * 0.55, 0.35 + 0.5 * uDusk);
}
void paint() {
    for (int i = 0; i < 9; i++) shard(float(i), 9.0);
    vec3 w = rise(uWide * 0.94);
    if (w.y > -0.3) {
        float h = w.y / uHigh;
        float n = noise(vec2(w.x * 4.0 + uTime * 0.03, h * 0.16 - uTime * 0.06 + uSeed)).g;
        float a = pow(smoothstep(0.38, 0.8, n), 1.3) * smoothstep(1.0, 0.15, h) * smoothstep(-0.3, 0.1, w.y);
        vec3 rainbow = 0.62 + 0.38 * cos(TAU * (w.x * 2.0 + h * 0.5 - uTime * 0.12 + vec3(0.0, 0.33, 0.67)));
        lay(mix(rainbow, uMain, 0.35), a * (0.45 + 0.5 * uPower), 0.25 + 0.5 * uDusk);
    }
    sparks(uWide, 12.0, 0.4, 0.07, uHot, 0.2 + 0.4 * uPower);
    ground(mix(uMain, uDeep, 0.35), 0.55 * uPower + 0.16);
}`,
    // bands that wind outwards
    swirl: `
void paint() {
    sparks(uWide, 11.0, 0.5, 0.07, uHot, 0.2 + 0.4 * uPower);
    for (int i = 0; i < 2; i++) {
        float k = float(i);
        vec3 w = rise(uWide * (0.92 + 0.1 * k));
        if (w.y < -0.2) continue;
        float h = w.y / (uHigh * 1.05);
        float n = noise(vec2(w.x * 3.0 - uTime * 0.12, w.y * 0.18 + k * 0.4 + uSeed)).r - 0.5;
        // (whole numbers round it, or there would be a seam)
        float s = w.x * 3.0 + w.y * 0.36 - uTime * 0.42 + n * 0.3 + k * 0.25;
        float band = abs(fract(s) - 0.5) * 2.0;
        float thick = 0.42 * smoothstep(1.0, 0.2, h) + 0.06;
        float a = smoothstep(1.0 - thick, 1.0 - thick * 0.55, band);
        float stripe = smoothstep(0.25, 0.4, abs(fract(s * 4.0 + 0.25) - 0.5));
        vec3 c = mix(uMain, uHot, max(stripe * 0.75, smoothstep(0.9, 1.0, band)));
        c = mix(c, uDeep, smoothstep(1.0 - thick * 0.4, 1.0 - thick, band) * 0.75);
        a *= smoothstep(1.0, 0.75, h) * smoothstep(-0.2, 0.08, w.y);
        lay(c, a * (0.5 + 0.45 * uPower), 0.05 + 0.4 * uDusk);
    }
    ground(uMain, 0.5 * uPower + 0.15);
}`,
};

const MAIN = `
void main() {
    if (uOver > 0.5) flash();
    else paint();
    gl_FragColor = sum * uFade;
}`;

export const auraKinds = Object.keys(KINDS) as AuraKind[];

export function auraFragment(kind: AuraKind) {
    return COMMON + KINDS[kind] + MAIN;
}

/** the size of the picture auras are woven from */
export const NOISE_SIZE = 128;

/**
 * Two kinds of clouds that fit on to themselves on all sides: soft ones in red, streaky ones
 * in green.
 */
export function weaveNoise(size = NOISE_SIZE): Uint8Array {
    const out = new Uint8Array(size * size * 4);
    const layer = (cells: number, seed: number) => {
        const grid = new Float32Array(cells * cells);
        let s = seed * 7919 + 13;
        for (let i = 0; i < grid.length; i++) {
            s = Math.imul(s ^ (s >>> 15), 2246822519) + 3266489917 | 0;
            grid[i] = ((s ^ (s >>> 13)) >>> 0) / 4294967295;
        }
        const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);
        return (x: number, y: number) => {
            const gx = (x / size) * cells;
            const gy = (y / size) * cells;
            const ix = Math.floor(gx);
            const iy = Math.floor(gy);
            const fx = ease(gx - ix);
            const fy = ease(gy - iy);
            const at = (a: number, b: number) => grid[((b + cells) % cells) * cells + ((a + cells) % cells)];
            const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * fx;
            const low = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * fx;
            return top + (low - top) * fy;
        };
    };
    const paint = (channel: number, seed: number, octaves: Array<[number, number]>) => {
        const layers = octaves.map(([cells, weight], i) => ({ of: layer(cells, seed + i), weight }));
        const values = new Float32Array(size * size);
        let least = Infinity;
        let most = -Infinity;
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                let v = 0;
                for (const { of, weight } of layers) v += of(x, y) * weight;
                values[y * size + x] = v;
                least = Math.min(least, v);
                most = Math.max(most, v);
            }
        }
        // (all of the range is used, however the dice fall)
        for (let i = 0; i < values.length; i++) {
            out[i * 4 + channel] = Math.round(((values[i] - least) / (most - least)) * 255);
        }
    };
    paint(0, 11, [[4, 1], [8, 0.6], [16, 0.32], [32, 0.15]]);
    paint(1, 47, [[8, 1], [16, 0.7], [32, 0.35]]);
    paint(2, 83, [[16, 1], [32, 0.8], [64, 0.4]]);
    for (let i = 3; i < out.length; i += 4) out[i] = 255;
    return out;
}
