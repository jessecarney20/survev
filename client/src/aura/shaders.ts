import type { AuraKind } from "../../../shared/defs/gameObjects/auraDefs.ts";

//
// How auras are painted (GLSL for WebGL 1 and 2).
//
// An aura is not a picture under somebody's feet: it is a wall of fire, mist or lightning
// that stands round them in the same space as the 3D people (people/shaders.ts). For every
// pixel the painter works out where the line of sight goes through that wall, once at the
// back and once at the front. The back half is drawn behind them and the front half before
// them, so they stand in the middle of it.
//
// Heights and widths are in game units, up is up on the screen.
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

const COMMON = `
precision highp float;
varying vec2 vAt;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uHalf;   // 1 the half behind them, -1 the half before them
uniform float uPower;  // 0 to 1: how much of it there is
uniform float uHigh;
uniform float uWide;
uniform float uSeed;
uniform float uDusk;   // by night it shines, on white snow it has to have colour
uniform float uBurst;  // 1 when it has just grown, then back to 0
uniform float uFade;   // to see through all of it
uniform vec2 uAxes;    // how far a step away from you, and one up, are up on the screen
uniform float uLevel;  // this height is where the plan has it
uniform vec2 uLean;    // running: it stays behind the more the higher it is
uniform vec3 uDeep;
uniform vec3 uMain;
uniform vec3 uHot;

const float TAU = 6.2831853;

vec4 noise(vec2 p) { return texture2D(uNoise, p); }
float hash(float n) { return fract(sin(n * 91.3458 + 17.17) * 47453.5453); }
vec3 hash3(vec2 p) {
    vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));
    return fract(sin(q) * 43758.5453);
}

// painted from the front to the back; shine: adds its light instead of covering what is behind
vec4 sum = vec4(0.0);
void lay(vec3 color, float a, float shine) {
    a = clamp(a, 0.0, 1.0);
    sum += (1.0 - sum.a) * vec4(color * a, a * (1.0 - shine));
}

// where the line of sight meets the wall of radius r, which gets narrower (or wider) upwards:
// how far round it (0 to 1), how high, and how much the wall there faces you
vec3 cone(float r, float narrow) {
    float z = uLevel + vAt.y / uAxes.y - uHalf * r * uAxes.x * 0.7 / uAxes.y;
    vec3 hit = vec3(0.0);
    for (int i = 0; i < 3; i++) {
        float up = clamp(z / uHigh, 0.0, 1.3);
        float rr = r * (1.0 + 0.1 * sin(3.1416 * min(up * 1.6, 1.0)) - narrow * up * up);
        vec2 q = vAt + uLean * clamp(z, 0.0, 6.0);
        float x = q.x / rr;
        float c = sqrt(max(0.0, 1.0 - x * x));
        z = (q.y - uHalf * c * rr * uAxes.x) / uAxes.y + uLevel;
        hit = vec3(atan(uHalf * c, x) / TAU, z, c);
    }
    return hit;
}
vec3 wall(float r) { return cone(r, 0.0); }

// thinner where one looks along it: no hard edges left and right
float side(float c) { return smoothstep(0.05, 0.75, c); }

// little lights on their way up
void sparks(float r, float across, float speed, float size, vec3 color, float amount) {
    vec3 w = wall(r);
    if (w.z <= 0.0 || w.y < 0.0) return;
    float tall = TAU * r / across;
    vec2 g = vec2(w.x * across + 0.35 * sin(w.y * 1.7 + uSeed), w.y / tall - uTime * speed);
    vec2 cell = floor(g);
    vec3 rnd = hash3(vec2(mod(cell.x, across), cell.y) + uSeed);
    if (rnd.z > amount) return;
    vec2 d = (fract(g) - 0.3 - 0.4 * rnd.xy) * tall;
    // (round on the screen, wherever on the wall it is)
    d.x *= max(w.z, 0.2);
    d.y *= uAxes.y;
    float h = w.y / (uHigh * (0.7 + 0.8 * rnd.x));
    float a = smoothstep(size, size * 0.25, length(d)) * smoothstep(1.0, 0.6, h) * smoothstep(0.0, 0.12, h);
    a *= 0.65 + 0.35 * sin(uTime * (6.0 + 9.0 * rnd.y) + rnd.x * TAU);
    lay(color, a * smoothstep(0.35, 0.6, w.z), 0.35 + 0.5 * uDusk);
}

// on the ground, under all of it
void ground(vec3 color, float amount) {
    if (uHalf < 0.0) return;
    vec2 p = vec2(vAt.x, (vAt.y + uAxes.y * uLevel) / uAxes.x) / uWide;
    float d = length(p);
    float a = exp(-d * d * 0.75) * 0.75 + exp(-pow((d - 1.05) / 0.2, 2.0)) * 0.3;
    // it is let loose in a ring
    a += uBurst * exp(-pow((d - 1.0 - 2.2 * (1.0 - uBurst)) / 0.16, 2.0)) * 1.2;
    lay(color, a * amount * smoothstep(2.6, 1.6, d * step(uBurst, 0.001) + 0.4), 0.55 * uDusk);
}
`;

/** each kind's own part: paints with lay() */
const KINDS: Record<AuraKind, string> = {
    // light threads that rise and fade
    wisps: `
void paint() {
    if (uHalf < 0.0) sparks(1.25 * uWide, 14.0, 0.55, 0.075, uHot, 0.25 + 0.4 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        vec3 w = cone(uWide * (0.95 + 0.2 * k), 0.4);
        if (w.y < 0.0) continue;
        float h = w.y / uHigh;
        float sway = (noise(vec2(w.y * 0.11 + k * 0.3, uTime * 0.05 + uSeed)).r - 0.5) * 0.22;
        float n = noise(vec2(w.x * 3.0 + sway + k * 0.37, h * 0.12 - uTime * (0.07 + 0.02 * k) + uSeed)).g;
        float a = pow(smoothstep(0.5, 0.82, n), 1.5) * smoothstep(1.0, 0.25, h) * smoothstep(0.0, 0.18, h);
        a *= side(w.z) * (0.35 + 0.65 * uPower);
        vec3 c = mix(uDeep, uMain, smoothstep(0.05, 0.45, a));
        lay(mix(c, uHot, smoothstep(0.45, 0.95, a)), a * 0.9, 0.15 + 0.55 * uDusk);
    }
    if (uHalf > 0.0) sparks(1.35 * uWide, 12.0, 0.45, 0.07, uHot, 0.2 + 0.4 * uPower);
    ground(uMain, 0.32 * uPower + 0.1);
}`,
    fire: `
void paint() {
    if (uHalf < 0.0) sparks(1.3 * uWide, 13.0, 0.95, 0.065, uHot, 0.2 + 0.45 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        float r = uWide * (uHalf < 0.0 ? 1.2 - 0.13 * k : 0.94 + 0.13 * k);
        vec3 w = cone(r, 0.3);
        if (w.y < -0.12) continue;
        // before them it stays low: one wants to see who it is
        float high = uHigh * (uHalf < 0.0 ? 0.62 : 1.0) * (0.86 + 0.1 * k);
        float h = w.y / high;
        float t = uTime * (0.42 + 0.05 * k);
        vec2 warp = noise(vec2(w.x * 2.0 + k * 0.31, w.y * 0.13 - t * 0.55)).rg - 0.5;
        float n = noise(vec2(w.x * 3.0 + warp.x * 0.16 + k * 0.23 + uSeed, w.y * 0.16 - t + warp.y * 0.1)).r * 0.62
            + noise(vec2(w.x * 6.0 + warp.y * 0.2 - uSeed, w.y * 0.3 - t * 1.7)).g * 0.38;
        // (tongues: where it is high it is higher)
        float tongue = noise(vec2(w.x * 4.0 + k * 0.19 + uSeed, uTime * 0.13)).r - 0.5;
        float f = n + 0.2 + 0.12 * uPower + 0.3 * tongue * h - h * (0.78 + 0.2 * n) - 0.3 * (1.0 - side(w.z));
        float a = smoothstep(0.2, 0.42, f) * smoothstep(-0.12, 0.22, w.y) * side(w.z);
        vec3 c = mix(uDeep, uMain, smoothstep(0.24, 0.46, f));
        c = mix(c, uHot, smoothstep(0.46, 0.74, f));
        lay(c * (1.0 + 0.25 * uDusk), a * (0.4 + 0.5 * uPower), (0.12 + 0.5 * uDusk) * smoothstep(0.35, 0.7, f));
    }
    if (uHalf > 0.0) sparks(1.4 * uWide, 11.0, 0.8, 0.065, uHot, 0.15 + 0.45 * uPower);
    ground(mix(uDeep, uMain, 0.6), 0.5 * uPower + 0.12);
}`,
    // it rolls over the ground, with flakes in it
    mist: `
void paint() {
    if (uHalf < 0.0) sparks(1.35 * uWide, 12.0, 0.24, 0.085, uHot, 0.25 + 0.45 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        float r = uWide * (uHalf < 0.0 ? 1.42 - 0.2 * k : 1.02 + 0.2 * k);
        vec3 w = cone(r, 0.25);
        if (w.y < -0.35) continue;
        float turn = uTime * (0.028 + 0.012 * k) * (mod(k, 2.0) < 0.5 ? 1.0 : -1.0);
        vec2 warp = noise(vec2(w.x * 2.0 - turn, w.y * 0.2 - uTime * 0.05 + k * 0.4)).rg - 0.5;
        float n = noise(vec2(w.x * 2.0 + turn + warp.x * 0.25 + uSeed, w.y * 0.24 - uTime * 0.075 + warp.y * 0.2)).r;
        float h = w.y / (uHigh * (uHalf < 0.0 ? 0.6 : 0.85));
        float f = n * 1.15 - 0.1 - h * 0.62;
        float a = smoothstep(0.05, 0.55, f) * smoothstep(-0.35, 0.1, w.y) * side(w.z);
        vec3 c = mix(uDeep, uMain, smoothstep(0.0, 0.32, f));
        c = mix(c, uHot, smoothstep(0.3, 0.62, f));
        lay(c, a * (0.3 + 0.42 * uPower), 0.1 + 0.4 * uDusk);
    }
    if (uHalf > 0.0) sparks(1.5 * uWide, 10.0, 0.2, 0.085, uHot, 0.2 + 0.45 * uPower);
    ground(uMain, 0.42 * uPower + 0.12);
}`,
    storm: `
float zigzag(float y, float s) {
    float i = floor(y);
    return mix(hash(i + s), hash(i + 1.0 + s), y - i) - 0.5;
}
void bolt(float k, float r) {
    // each one strikes somewhere else, for a moment
    float beat = uTime * (2.3 + 0.7 * k) + hash(k + uSeed) * 7.0;
    float nr = floor(beat);
    float age = fract(beat);
    float rnd = hash(nr + k * 13.0 + uSeed);
    if (rnd > 0.35 + 0.6 * uPower) return;
    vec3 w = wall(r);
    if (w.y < 0.0) return;
    float high = uHigh * (0.65 + 0.5 * hash(nr * 1.7 + k)) * (uHalf < 0.0 ? 0.75 : 1.0);
    float h = w.y / high;
    float jag = zigzag(w.y * 1.15, nr * 7.3 + k * 31.0) * 0.24
        + zigzag(w.y * 3.6, nr * 3.7 + k * 17.0 + floor(age * 4.0) * 5.0) * 0.075;
    float d = abs(fract(w.x - hash(nr * 3.1 + k * 5.0) - jag + 0.5) - 0.5) * TAU * r * max(w.z, 0.2);
    float on = smoothstep(1.0, 0.35, age) * (0.6 + 0.4 * step(0.5, fract(age * 5.0 + rnd))) * smoothstep(1.0, 0.85, h);
    on *= smoothstep(0.0, 0.25, w.z);
    lay(uHot, smoothstep(0.085, 0.03, d) * on, 0.15 + 0.5 * uDusk);
    lay(mix(uDeep, uMain, 0.25 + 0.75 * uDusk), smoothstep(0.17, 0.07, d) * on, 0.5 * uDusk);
    lay(uMain, exp(-d * 5.0) * on * 0.8, 0.1 + 0.6 * uDusk);
}
void paint() {
    for (int i = 0; i < 4; i++) bolt(float(i) + (uHalf < 0.0 ? 9.0 : 0.0), uWide * (1.0 + 0.12 * float(i)));
    vec3 w = cone(1.12 * uWide, 0.3);
    if (w.y > -0.3) {
        float h = w.y / (uHigh * (uHalf < 0.0 ? 0.5 : 0.9));
        float n = noise(vec2(w.x * 3.0 + uTime * 0.09, w.y * 0.2 - uTime * 0.12 + uSeed)).r;
        float f = n * 1.1 - 0.12 - h * 0.7;
        float a = smoothstep(0.05, 0.5, f) * smoothstep(-0.3, 0.1, w.y) * side(w.z);
        lay(mix(uDeep, uMain, smoothstep(0.1, 0.5, f)), a * (0.35 + 0.45 * uPower), 0.05 + 0.4 * uDusk);
    }
    sparks(1.3 * uWide, 12.0, 0.7, 0.055, uHot, 0.15 + 0.4 * uPower);
    ground(uMain, 0.45 * uPower + 0.12);
}`,
    // dark smoke, and the light that gets round it
    shade: `
void paint() {
    if (uHalf < 0.0) sparks(1.3 * uWide, 12.0, 0.5, 0.06, uHot, 0.2 + 0.4 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        float r = uWide * (uHalf < 0.0 ? 1.28 - 0.14 * k : 1.0 + 0.14 * k);
        vec3 w = cone(r, 0.28);
        if (w.y < -0.15) continue;
        float high = uHigh * (uHalf < 0.0 ? 0.55 : 1.0) * (0.85 + 0.12 * k);
        float h = w.y / high;
        float t = uTime * (0.2 + 0.03 * k);
        vec2 warp = noise(vec2(w.x * 2.0 - t * 0.2 + k * 0.4, w.y * 0.11 - t * 0.6)).rg - 0.5;
        float n = noise(vec2(w.x * 2.0 + warp.x * 0.34 + k * 0.29 + uSeed, w.y * 0.17 - t + warp.y * 0.24)).r;
        float tongue = noise(vec2(w.x * 3.0 + k * 0.23 + uSeed, uTime * 0.09)).r - 0.5;
        float f = n + 0.22 + 0.1 * uPower + 0.35 * tongue * h - h * 0.95 - 0.35 * (1.0 - side(w.z));
        float round = smoothstep(-0.15, 0.2, w.y) * side(w.z);
        float rim = smoothstep(0.17, 0.24, f) * smoothstep(0.38, 0.26, f);
        lay(mix(uMain, uHot, 0.7), rim * round * (0.45 + 0.5 * uPower), 0.35 + 0.4 * uDusk);
        lay(mix(uMain, uDeep, smoothstep(0.24, 0.5, f)), smoothstep(0.2, 0.36, f) * round * (0.5 + 0.42 * uPower), 0.0);
    }
    if (uHalf > 0.0) sparks(1.4 * uWide, 10.0, 0.4, 0.06, uHot, 0.15 + 0.4 * uPower);
    ground(uDeep, 0.75 * uPower + 0.2);
}`,
    // northern lights: bright below, rays above
    curtain: `
void paint() {
    if (uHalf < 0.0) sparks(1.35 * uWide, 13.0, 0.35, 0.06, uHot, 0.2 + 0.4 * uPower);
    for (int i = 0; i < 2; i++) {
        float k = float(i);
        float r = uWide * (uHalf < 0.0 ? 1.4 - 0.32 * k : 1.08 + 0.32 * k);
        vec3 w = wall(r);
        if (w.y < -0.1) continue;
        float t = uTime * (k < 0.5 ? 0.05 : -0.04);
        float wave = noise(vec2(w.x * 2.0 + t, uTime * 0.03 + k * 0.5 + uSeed)).r;
        float low = 0.1 + 0.9 * wave * (0.4 + 0.3 * k) * (uHalf < 0.0 ? 0.3 : 1.0);
        float high = uHigh * (0.45 + 0.75 * wave) * (uHalf < 0.0 ? 0.62 : 1.0);
        float h = (w.y - low) / high;
        float rays = noise(vec2(w.x * 7.0 + t * 2.0 + 0.04 * wave, uTime * 0.045 + k * 0.3)).g;
        rays = 0.35 + 0.9 * smoothstep(0.3, 0.75, rays);
        float a = smoothstep(-0.05, 0.05, h) * exp(-max(h, 0.0) * 2.3) * smoothstep(1.15, 0.6, h) * rays;
        a *= side(w.z) * (0.45 + 0.75 * uPower);
        vec3 c = mix(uHot, uMain, smoothstep(0.0, 0.12, h));
        c = mix(c, uDeep, smoothstep(0.22, 0.75, h));
        lay(c, a, 0.15 + 0.55 * uDusk);
    }
    if (uHalf > 0.0) sparks(1.5 * uWide, 11.0, 0.3, 0.06, uHot, 0.15 + 0.4 * uPower);
    ground(uMain, 0.4 * uPower + 0.12);
}`,
    // beams of light out of the ground, and gold dust
    rays: `
void paint() {
    if (uHalf < 0.0) sparks(1.25 * uWide, 15.0, 0.42, 0.075, uHot, 0.3 + 0.45 * uPower);
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        float r = uWide * (uHalf < 0.0 ? 1.34 - 0.18 * k : 0.98 + 0.18 * k);
        vec3 w = wall(r);
        if (w.y < -0.05) continue;
        float t = uTime * (mod(k, 2.0) < 0.5 ? 0.03 : -0.022);
        float n = noise(vec2(w.x * 5.0 + t + k * 0.27, uTime * 0.05 + uSeed)).g;
        float beam = pow(smoothstep(0.42, 0.86, n), 1.3) + 0.14;
        float high = uHigh * (0.55 + 0.75 * n) * (uHalf < 0.0 ? 0.6 : 1.0);
        float h = w.y / high;
        float a = beam * smoothstep(1.0, 0.0, h) * smoothstep(-0.05, 0.16, w.y) * side(w.z);
        vec3 c = mix(uHot, uMain, smoothstep(0.0, 0.5, h + 0.25 - 0.4 * beam));
        c = mix(c, uDeep, smoothstep(0.7, 1.0, h) * 0.6);
        lay(c, a * (0.45 + 0.6 * uPower), 0.2 + 0.55 * uDusk);
    }
    if (uHalf > 0.0) {
        sparks(1.4 * uWide, 13.0, 0.36, 0.075, uHot, 0.3 + 0.45 * uPower);
        // a turning ring on the ground, like the dial of a clock
        vec2 p = vec2(vAt.x, (vAt.y + uAxes.y * uLevel) / uAxes.x) / uWide;
        float d = length(p);
        float turn = atan(p.y, p.x) / TAU + uTime * 0.02;
        float line = exp(-pow((d - 1.32) / 0.028, 2.0)) + exp(-pow((d - 1.62) / 0.02, 2.0)) * 0.7;
        float tick = smoothstep(0.36, 0.44, abs(fract(turn * 24.0) - 0.5)) * smoothstep(0.1, 0.07, abs(d - 1.47));
        lay(uHot, (line + tick) * uPower * 0.8, 0.2 + 0.5 * uDusk);
    }
    ground(uMain, 0.55 * uPower + 0.15);
}`,
    petals: `
void petal(float k) {
    // they wind upwards, each at its own pace, and begin again below
    float rnd = hash(k * 1.7 + uSeed);
    float go = uTime * (0.13 + 0.09 * rnd) + k * 0.381;
    float up = fract(go);
    float turn = hash(floor(go) + k * 7.0);
    if (turn > 0.45 + 0.6 * uPower) return;
    float way = TAU * (turn + up * (0.75 + 0.5 * rnd)) - uTime * 0.25;
    if (sin(way) * uHalf < 0.0) return;
    float r = uWide * (1.0 + 0.5 * hash(k + 3.0) + 0.12 * sin(up * 9.0));
    float z = uHigh * 1.05 * up;
    vec2 at = vec2(cos(way) * r, sin(way) * r * uAxes.x + (z - uLevel) * uAxes.y) - uLean * z;
    vec2 d = vAt - at;
    float size = 0.21 + 0.09 * rnd;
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
    vec3 w = wall(1.2 * uWide);
    if (w.y > 0.0) {
        float h = w.y / (uHigh * (uHalf < 0.0 ? 0.6 : 1.0));
        float band = noise(vec2(w.x * 2.0 + w.y * 0.16 - uTime * 0.1, w.y * 0.05 + uSeed)).r;
        float a = smoothstep(0.45, 0.75, band) * smoothstep(1.0, 0.3, h) * smoothstep(0.0, 0.2, h) * side(w.z);
        lay(uMain, a * (0.2 + 0.35 * uPower), 0.3 + 0.4 * uDusk);
    }
    sparks(1.3 * uWide, 12.0, 0.3, 0.05, uHot, 0.15 + 0.3 * uPower);
    ground(uMain, 0.42 * uPower + 0.12);
}`,
    // pieces of the Heart that circle round them
    shards: `
void shard(float k, float n) {
    float t = uTime * 0.085 + k / n;
    float way = t * TAU;
    float r = uWide * (1.42 + 0.12 * sin(k * 2.4));
    if (sin(way) * uHalf < 0.0) return;
    float z = uHigh * (0.42 + 0.22 * sin(k * 1.9 + 1.0)) + 0.16 * sin(uTime * 1.7 + k * 2.1);
    vec2 at = vec2(cos(way) * r, sin(way) * r * uAxes.x + (z - uLevel) * uAxes.y) - uLean * z;
    vec2 d = vAt - at;
    float big = (0.3 + 0.1 * sin(k * 3.7)) * (0.55 + 0.45 * uPower);
    float lean = 0.32 * cos(way) + 0.1 * sin(uTime + k);
    d = mat2(cos(lean), sin(lean), -sin(lean), cos(lean)) * d;
    vec2 q = abs(d) / vec2(big * 0.46, big * 1.25);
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
    // (the near ones first)
    for (int i = 0; i < 9; i++) shard(float(i), 9.0);
    vec3 w = wall(1.15 * uWide);
    if (w.y > 0.0) {
        float h = w.y / (uHigh * (uHalf < 0.0 ? 0.55 : 1.0));
        float n = noise(vec2(w.x * 4.0 + uTime * 0.03, h * 0.16 - uTime * 0.06 + uSeed)).g;
        float a = pow(smoothstep(0.42, 0.8, n), 1.4) * smoothstep(1.0, 0.2, h) * smoothstep(0.0, 0.15, h) * side(w.z);
        vec3 rainbow = 0.62 + 0.38 * cos(TAU * (w.x * 2.0 + h * 0.5 - uTime * 0.12 + vec3(0.0, 0.33, 0.67)));
        lay(mix(rainbow, uMain, 0.35), a * (0.4 + 0.5 * uPower), 0.25 + 0.5 * uDusk);
    }
    sparks(1.3 * uWide, 13.0, 0.4, 0.06, uHot, 0.2 + 0.4 * uPower);
    ground(mix(uMain, uDeep, 0.35), 0.5 * uPower + 0.14);
}`,
    // bands that wind upwards
    swirl: `
void paint() {
    if (uHalf < 0.0) sparks(1.35 * uWide, 12.0, 0.5, 0.06, uHot, 0.2 + 0.4 * uPower);
    for (int i = 0; i < 2; i++) {
        float k = float(i);
        float r = uWide * (uHalf < 0.0 ? 1.34 - 0.26 * k : 1.08 + 0.26 * k);
        vec3 w = cone(r, 0.3);
        if (w.y < 0.0) continue;
        float h = w.y / (uHigh * (uHalf < 0.0 ? 0.62 : 1.05));
        float n = noise(vec2(w.x * 3.0 - uTime * 0.12, w.y * 0.18 + k * 0.4 + uSeed)).r - 0.5;
        // (whole numbers round it, or there would be a seam)
        float s = w.x * 2.0 + w.y * 0.36 - uTime * 0.42 + n * 0.3 + k * 0.25;
        float band = abs(fract(s) - 0.5) * 2.0;
        float thick = 0.42 * smoothstep(1.0, 0.2, h) + 0.06;
        float a = smoothstep(1.0 - thick, 1.0 - thick * 0.55, band);
        float stripe = smoothstep(0.25, 0.4, abs(fract(s * 4.0 + 0.25) - 0.5));
        vec3 c = mix(uMain, uHot, max(stripe * 0.75, smoothstep(0.9, 1.0, band)));
        c = mix(c, uDeep, smoothstep(1.0 - thick * 0.4, 1.0 - thick, band) * 0.75);
        a *= smoothstep(1.0, 0.75, h) * smoothstep(0.0, 0.08, h) * smoothstep(0.0, 0.4, w.z);
        lay(c, a * (0.45 + 0.45 * uPower), 0.05 + 0.4 * uDusk);
    }
    if (uHalf > 0.0) sparks(1.5 * uWide, 10.0, 0.45, 0.06, uHot, 0.15 + 0.4 * uPower);
    ground(uMain, 0.45 * uPower + 0.12);
}`,
};

const MAIN = `
void main() {
    paint();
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
