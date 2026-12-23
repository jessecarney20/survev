//
// The clearing of the start screen (GLSL for WebGL 1 and 2): two pictures made in 3D, one in
// front of the other, that come apart where the eye moves, and behind them a sky that lives.
// Places are parts of the picture, from its top left.
//

export const sceneVertex = `
precision highp float;
attribute vec2 aVertexPosition;
uniform mat3 projectionMatrix;
uniform vec2 uScreen;
uniform vec4 uFrame;
varying vec2 vAt;
varying vec2 vScreen;
void main() {
    vec2 p = aVertexPosition * uScreen;
    vAt = (p - uFrame.xy) / uFrame.zw;
    vScreen = aVertexPosition;
    gl_Position = vec4((projectionMatrix * vec3(p, 1.0)).xy, 0.0, 1.0);
}`;

const SKY = `
vec3 night(float y) {
    return mix(vec3(0.028, 0.042, 0.145), vec3(0.24, 0.30, 0.60), pow(clamp(y * 2.0, 0.0, 1.0), 1.25));
}
vec3 hash3(vec2 p) {
    vec3 q = vec3(dot(p, vec2(127.1, 311.7)), dot(p, vec2(269.5, 183.3)), dot(p, vec2(419.2, 371.9)));
    return fract(sin(q) * 43758.5453);
}
float stars(vec2 p, float cells, float rare) {
    vec2 g = p * cells;
    vec3 h = hash3(floor(g));
    vec2 d = fract(g) - 0.2 - 0.6 * h.xy;
    float big = 0.05 + 0.09 * pow(h.z, 9.0);
    float s = smoothstep(big, big * 0.2, length(d)) * step(rare, h.z);
    return s * (0.62 + 0.38 * sin(uTime * (1.2 + 3.5 * h.x) + h.y * 40.0));
}
vec3 sky(vec2 at) {
    vec2 p = vec2(at.x * 2.2, at.y);
    vec3 c = night(at.y);
    float high = smoothstep(0.5, 0.1, at.y);
    c += vec3(0.82, 0.90, 1.0) * (stars(p, 30.0, 0.62) + 0.55 * stars(p + 3.7, 58.0, 0.5)) * high;
    // Curtains of light: a sharp lower edge that wanders, and rays that reach up from it
    for (int i = 0; i < 3; i++) {
        float k = float(i);
        float slow = uTime * (0.011 + 0.004 * k);
        float a = texture2D(uNoise, vec2(p.x * 0.17 + slow + k * 0.41, 0.21 + k * 0.33 - slow * 0.6)).r;
        float b = texture2D(uNoise, vec2(p.x * 0.47 - slow * 1.9 + k * 0.13, 0.67 + k * 0.19)).r;
        float edge = 0.20 + 0.085 * k + (a - 0.5) * 0.34 + (b - 0.5) * 0.10;
        float up = edge - p.y;
        float tall = 0.13 + 0.17 * b;
        float veil = smoothstep(-0.006, 0.022, up) * exp(-max(up, 0.0) / tall * 1.9);
        float ray = texture2D(uNoise, vec2(p.x * 2.3 + a * 1.7 - slow * 2.0, 0.09 + k * 0.37 + uTime * 0.013)).r;
        float fine = texture2D(uNoise, vec2(p.x * 6.1 + a * 3.0 + slow * 4.0, 0.53 + k * 0.21 + uTime * 0.021)).r;
        ray = 0.22 + 1.25 * ray * ray + 0.55 * ray * fine;
        float h = clamp(up / tall, 0.0, 1.0);
        vec3 low = i == 1 ? vec3(0.42, 0.44, 1.0) : vec3(0.16, 0.98, 0.66);
        vec3 top = i == 0 ? vec3(0.18, 0.52, 0.98) : i == 1 ? vec3(0.80, 0.32, 0.95) : vec3(0.48, 0.34, 0.98);
        c += mix(low, top, h) * veil * ray * (0.66 - 0.13 * k) * (0.75 + 0.25 * sin(uTime * 0.21 + k * 2.1 + p.x));
    }
    return c;
}
`;

/**
 * `calm`: for slow computers and performance mode: the pictures lie still, and the sky is empty
 * but for its colour.
 */
export const sceneFragment = (calm: boolean) => `
precision highp float;
varying vec2 vAt;
varying vec2 vScreen;
uniform sampler2D uNear;
uniform sampler2D uFar;
uniform sampler2D uDepth;  // how far away each part of the near picture is: 0 you, 1 endless
uniform sampler2D uNoise;
uniform vec2 uShift;       // how far what is endlessly far away has moved
uniform float uTime;
uniform float uFire;       // how much brighter or darker the fire is than in the picture
uniform vec3 uRing;        // what the stone glows in, and more or less of it
uniform float uPulse;
uniform float uDim;        // the edges of the screen, where menus are
uniform float uShown;
${
    calm
        ? `
vec3 sky(vec2 at) {
    return mix(vec3(0.028, 0.042, 0.145), vec3(0.24, 0.30, 0.60), pow(clamp(at.y * 2.0, 0.0, 1.0), 1.25));
}`
        : SKY
}
const vec3 SNOW = vec3(0.533, 0.612, 0.757);
void main() {
    vec2 q = vAt;
    vec2 behind = vAt;
    ${
    calm ? "" : `
    float far = texture2D(uDepth, q).r;
    far = texture2D(uDepth, vAt - uShift * far).r;
    q = vAt - uShift * far;
    behind = vAt - uShift;`
}
    vec4 near = texture2D(uNear, clamp(q, 0.002, 0.998));
    vec3 c = near.rgb;
    if (near.a < 0.997) {
        vec4 hills = texture2D(uFar, clamp(behind, 0.002, 0.998));
        c += (hills.rgb + sky(behind) * (1.0 - hills.a)) * (1.0 - near.a);
    }
    ${
    calm ? "" : `
    // the fire lights the snow, the logs and the dog
    vec2 f = (q - vec2(0.727, 0.775)) * vec2(2.2, 1.35);
    c *= 1.0 + vec3(1.0, 0.72, 0.42) * uFire * exp(-dot(f, f) * 7.0);`
}
    // the glow round the stone, in the colour of what you wear
    vec2 r = (q - vec2(0.5, 0.815)) * vec2(2.2, 4.6);
    float ring = smoothstep(0.62, 0.40, length(r)) * smoothstep(0.03, 0.30, (c.g + c.b) * 0.5 - c.r) * near.a;
    float bright = max(c.g, c.b);
    c = mix(c, uRing * bright * 1.08 + (1.0 - uRing) * bright * bright * 0.35, ring * 0.9);
    c *= 1.0 + ring * uPulse;
    // the snow goes on below the picture
    float down = smoothstep(0.93, 1.02, vAt.y);
    c = mix(c, SNOW * (1.0 - 0.32 * clamp((vAt.y - 0.95) * 1.6, 0.0, 1.0)), down);
    // menus stay easy to read: the corners are darker
    vec2 e = abs(vScreen - 0.5) * 2.0;
    c *= 1.0 - uDim * (0.30 * e.x * e.x * e.x + 0.34 * pow(1.0 - vScreen.y, 5.0) + 0.22 * pow(vScreen.y, 6.0));
    gl_FragColor = vec4(c * uShown, 1.0);
}`;

/** the campfire: from the middle of its foot, 1 wide to both sides and 1 high */
export const flameVertex = `
precision highp float;
attribute vec2 aVertexPosition;
uniform mat3 projectionMatrix;
uniform mat3 translationMatrix;
varying vec2 vAt;
void main() {
    vAt = vec2(aVertexPosition.x * 2.0 - 1.0, 1.0 - aVertexPosition.y);
    vec3 p = projectionMatrix * translationMatrix * vec3(vAt.x, -vAt.y, 1.0);
    gl_Position = vec4(p.xy, 0.0, 1.0);
}`;

export const flameFragment = `
precision highp float;
varying vec2 vAt;
uniform sampler2D uNoise;
uniform float uTime;
uniform float uShown;
void main() {
    float y = vAt.y;
    float t = uTime;
    // it bends more the higher it is
    float sway = (texture2D(uNoise, vec2(0.17, t * 0.11)).r - 0.5) * 0.9 * y * y;
    float x = vAt.x - sway;
    float n = texture2D(uNoise, vec2(x * 0.42 + 0.3, y * 0.36 - t * 0.62)).r;
    float m = texture2D(uNoise, vec2(x * 0.95 - 0.2, y * 0.62 - t * 1.05)).r;
    float rough = n * 0.62 + m * 0.38;
    // three tongues that grow into one
    float wide = 0.62 * pow(1.0 - y, 0.72) * smoothstep(-0.02, 0.10, y);
    float body = 1.0 - abs(x) / max(wide, 0.001);
    float tongues = 0.10 * cos(x * 9.0 + sin(t * 2.3) * 1.4) * (1.0 - y);
    float heat = body * 0.62 + (rough - 0.5) * (0.75 + 1.5 * y) + tongues - y * 0.34 + 0.12;
    float a = smoothstep(0.04, 0.34, heat);
    vec3 c = mix(vec3(0.92, 0.16, 0.02), vec3(1.0, 0.50, 0.06), smoothstep(0.08, 0.36, heat));
    c = mix(c, vec3(1.0, 0.86, 0.36), smoothstep(0.30, 0.62, heat));
    c = mix(c, vec3(1.0, 0.98, 0.84), smoothstep(0.58, 0.95, heat) * (1.0 - y));
    a *= smoothstep(1.0, 0.72, y) * uShown;
    // (mostly its own light, but it covers what is behind it a little)
    gl_FragColor = vec4(c * a, a * 0.55);
}`;

/** the character once more, upside down, in the polished stone */
export const mirrorVertex = `
precision highp float;
attribute vec2 aVertexPosition;
uniform mat3 projectionMatrix;
uniform vec4 uTo;   // on the screen: left, top (at the feet), width, height
uniform vec4 uFrom; // in the sheet: left, bottom (at the feet), width, height
varying vec2 vUv;
varying float vDeep;
void main() {
    vec2 p = uTo.xy + aVertexPosition * uTo.zw;
    vUv = vec2(uFrom.x + aVertexPosition.x * uFrom.z, uFrom.y - aVertexPosition.y * uFrom.w);
    vDeep = aVertexPosition.y;
    gl_Position = vec4((projectionMatrix * vec3(p, 1.0)).xy, 0.0, 1.0);
}`;

export const mirrorFragment = `
precision highp float;
varying vec2 vUv;
varying float vDeep;
uniform sampler2D uSheet;
uniform float uShown;
uniform float uBlur;
void main() {
    // (polished, but not a mirror: it gets softer with the distance)
    vec4 c = texture2D(uSheet, vUv) * 0.34;
    float w = uBlur * (0.3 + vDeep);
    c += texture2D(uSheet, vUv + vec2(w, w * 0.4)) * 0.165;
    c += texture2D(uSheet, vUv + vec2(-w, -w * 0.4)) * 0.165;
    c += texture2D(uSheet, vUv + vec2(w * 0.4, -w)) * 0.165;
    c += texture2D(uSheet, vUv + vec2(-w * 0.4, w)) * 0.165;
    float a = (1.0 - vDeep) * (1.0 - vDeep) * uShown;
    gl_FragColor = c * vec4(0.72, 0.80, 0.95, 1.0) * a;
}`;
