//
// How the figures are painted (GLSL for WebGL 2).
//

/** how much a step up moves things up on the screen */
export const TILT = 0.45;

/** how far somebody who stands before you is tipped back: seen from 14.5 degrees up (people/avatar.ts) */
export const UPRIGHT = 0.895;
/** up, for them */
const UP = [0, Math.sin(UPRIGHT), Math.cos(UPRIGHT)] as const;
/** a fire beside them, on the right */
const FIRE = [0.95, 0.27, -0.16] as const;

/** the island's one sun: from the top left of the screen, 48 degrees up (style.py) */
const SUN = [-0.473, 0.473, 0.743] as const;
const glsl = (v: readonly number[]) => `vec${v.length}(${v.map((n) => n.toFixed(5)).join(", ")})`;
// two directions across the sunlight, for its shadows
const ACROSS = [0.70711, 0.70711, 0] as const;
const DOWN = [-0.52538, 0.52538, -0.66892] as const;

/** turns the points of a figure to where its bones are: shared by all of the painting below */
const BODY = `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec3 aAt;
layout(location = 1) in vec2 aSoft;
layout(location = 2) in vec4 aFace;
layout(location = 3) in uvec2 aBone;
layout(location = 4) in uint aPaint;
layout(location = 5) in vec2 aUv;
uniform sampler2D uBones;
uniform int uRow;
uniform float uSize;
vec4 bone(uint b, int k) { return texelFetch(uBones, ivec2(int(b) * 3 + k, uRow), 0); }
vec4 m0, m1, m2;
vec3 place() {
    vec4 p = vec4(aAt / 8192.0, 1.0);
    m0 = bone(aBone.x, 0);
    m1 = bone(aBone.x, 1);
    m2 = bone(aBone.x, 2);
    if (aSoft.y < 0.999) {
        m0 = mix(bone(aBone.y, 0), m0, aSoft.y);
        m1 = mix(bone(aBone.y, 1), m1, aSoft.y);
        m2 = mix(bone(aBone.y, 2), m2, aSoft.y);
    }
    return vec3(dot(m0, p), dot(m1, p), dot(m2, p)) * uSize;
}
const vec3 SUN = ${glsl(SUN)};
const vec3 ACROSS = ${glsl(ACROSS)};
const vec3 DOWN = ${glsl(DOWN)};
const float TILT = ${TILT.toFixed(3)};
`;

/** the figure itself (`close`: as big as on the start screen, where one sees what cloth is woven from) */
export const figureVertex = (close: boolean) =>
    `${BODY}
uniform sampler2D uPaint;
uniform vec4 uView; // units to the cell: scale and offset
uniform float uLevel; // the height that is where the flat plan has it
out vec3 vAt;
out vec3 vNormal;
out vec2 vUv;
out float vLight;
flat out vec4 vA;
flat out vec4 vB;
flat out vec4 vC;
flat out vec4 vD;
flat out float vFlat;
${close ? "out vec3 vRaw;" : ""}
vec4 paint(int k) { return texelFetch(uPaint, ivec2(int(aPaint % 64u) * 4 + k, int(aPaint / 64u)), 0); }
void main() {
    vec3 p = place();
    vAt = p;
    vNormal = vec3(dot(m0.xyz, aFace.xyz), dot(m1.xyz, aFace.xyz), dot(m2.xyz, aFace.xyz));
    vUv = aUv;
    vLight = aSoft.x;
    vA = paint(0);
    vB = paint(1);
    vC = paint(2);
    vD = paint(3);
    vFlat = aFace.w;
    ${close ? "vRaw = aAt / 8192.0;" : ""}
    vec2 s = vec2(p.x, p.y + TILT * (p.z - uLevel * uSize));
    gl_Position = vec4(s * uView.xy + uView.zw, 1.0 - 2.0 * (p.z / uSize + 1.2) / 6.4, 1.0);
}`;

const SHADOW = `
        float s = 0.0;
        float w = 1.6 / uShadeSize;
        s += texture(uShadow, vec3(at.xy + vec2(-0.6, -0.9) * w, 1.0 - at.z));
        s += texture(uShadow, vec3(at.xy + vec2(0.9, -0.5) * w, 1.0 - at.z));
        s += texture(uShadow, vec3(at.xy + vec2(0.5, 0.8) * w, 1.0 - at.z));
        s += texture(uShadow, vec3(at.xy + vec2(-0.9, 0.6) * w, 1.0 - at.z));
        s += texture(uShadow, vec3(at.xy, 1.0 - at.z));
        shade = s / 5.0;`;
/** with a soft edge: a few looks round about first, and more only where that edge is */
const SOFT_SHADOW = `
        float s = 0.0;
        float w = uShade.z * 0.0105;
        for (int i = 0; i < 6; i++) {
            float a = float(i) * 1.0472;
            s += textureLod(uShadow, vec3(at.xy + vec2(cos(a), sin(a)) * w, 1.0 - at.z), 0.0);
        }
        if (s > 0.01 && s < 5.99) {
            for (int i = 0; i < 18; i++) {
                float a = float(i) * 2.39996;
                float r = sqrt((float(i) + 0.5) / 18.0) * 0.92;
                s += textureLod(uShadow, vec3(at.xy + vec2(cos(a), sin(a)) * r * w, 1.0 - at.z), 0.0);
            }
            s = smoothstep(0.0, 1.0, s / 24.0) * 6.0;
        }
        shade = s / 6.0;`;
/** cloth up close: threads, and small creases where it is sewn */
const THREADS = `
    if (kind == 0.0 && metal < 0.5 && rough > 0.5) {
        float soft = smoothstep(0.5, 0.9, rough);
        vec3 q = vRaw * 85.0;
        float fine = soft * smoothstep(1.1, 0.45, length(fwidth(q)));
        vec3 thread = vec3(noise(q), noise(q + 19.7), noise(q + 41.3)) - 0.5;
        n = normalize(n + thread * (0.13 + 0.55 * fuzz) * fine);
        base *= 1.0 + (thread.x + thread.y) * (0.10 + 0.22 * fuzz) * fine;
        vec3 c = vRaw * vec3(10.0, 10.0, 6.0);
        vec3 crease = vec3(noise(c), noise(c + 7.7), noise(c + 23.1)) - 0.5;
        n = normalize(n + crease * (0.10 + 0.75 * (1.0 - vLight)) * soft);
    }`;

export const figureFragment = (close: boolean) =>
    `#version 300 es
precision highp float;
precision highp sampler2DArray;
precision highp sampler2DShadow;
in vec3 vAt;
in vec3 vNormal;
in vec2 vUv;
in float vLight;
flat in vec4 vA; // colour, roughness
flat in vec4 vB; // the pattern's second colour, metal
flat in vec4 vC; // its third colour, fuzz
flat in vec4 vD; // pattern (-1 none), clear coat, its own light, kind
flat in float vFlat;
${close ? "in vec3 vRaw;" : ""}
uniform sampler2DArray uPatterns;
uniform sampler2DShadow uShadow;
uniform vec4 uShade; // where this figure's shadow map is
uniform float uShadeSize; // its texels
uniform float uSize;
uniform vec4 uWater; // colour, height of the water (below 0: none)
uniform vec4 uCold; // how much frost, how frozen, a flash of light, time
uniform vec3 uLight[4]; // what is left of the sun and of the sky; a fire on the right; what shines from the ground
out vec4 oColor;
const vec3 SUN = ${glsl(SUN)};
const vec3 FIRE = ${glsl(FIRE)};
const vec3 UP = ${glsl(UP)};
const vec3 ACROSS = ${glsl(ACROSS)};
const vec3 DOWN = ${glsl(DOWN)};
const float TILT = ${TILT.toFixed(3)};

float hash(vec3 p) {
    p = fract(p * 0.3183099 + 0.1);
    p *= 17.0;
    return fract(p.x * p.y * p.z * (p.x + p.y + p.z));
}
float noise(vec3 x) {
    vec3 i = floor(x), f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
        mix(mix(hash(i), hash(i + vec3(1, 0, 0)), f.x), mix(hash(i + vec3(0, 1, 0)), hash(i + vec3(1, 1, 0)), f.x), f.y),
        mix(mix(hash(i + vec3(0, 0, 1)), hash(i + vec3(1, 0, 1)), f.x), mix(hash(i + vec3(0, 1, 1)), hash(i + vec3(1, 1, 1)), f.x), f.y),
        f.z
    );
}

/** what shines back in metal and glass: snow below, a bright horizon, the sky, and a soft sun */
vec3 around(vec3 r, float rough) {
    float up = r.z;
    vec3 sky = mix(vec3(0.80, 0.90, 1.05), vec3(0.24, 0.40, 0.72), smoothstep(-0.05, 0.75 + rough * 0.3, up));
    vec3 snow = mix(vec3(0.62, 0.68, 0.80), vec3(0.22, 0.25, 0.34), smoothstep(0.0, -0.9, up));
    vec3 c = mix(snow, sky, smoothstep(-0.12 - rough, 0.12 + rough, up));
    float sun = max(dot(r, SUN), 0.0);
    c += vec3(1.0, 0.94, 0.84) * (pow(sun, mix(180.0, 6.0, sqrt(rough))) * mix(5.0, 0.7, sqrt(rough)));
    // a long soft window of light from the right, so that round things get a second edge
    c += vec3(0.55, 0.66, 0.85) * smoothstep(0.72, 0.95, dot(r, normalize(vec3(0.85, 0.1, 0.35)))) * (1.0 - rough);
    c *= uLight[1];
    c += uLight[2] * pow(max(dot(r, FIRE), 0.0), mix(26.0, 3.0, sqrt(rough))) * mix(1.5, 0.6, sqrt(rough));
    c += uLight[3] * smoothstep(0.1, 0.9, dot(r, -UP)) * 0.8;
    return c;
}

void main() {
    vec3 n = normalize(vNormal);
    if (vFlat > 0.5) n = normalize(cross(dFdx(vAt), dFdy(vAt)));
    vec3 v = normalize(vec3(0.0, -TILT, 1.0));
    float kind = vD.w;
    float rough = vA.w;
    float metal = vB.w;
    float fuzz = vC.w;

    // ---- colour
    vec3 base = vA.rgb;
    float grain = 0.5;
    if (vD.x >= 0.0) {
        vec3 t = texture(uPatterns, vec3(vUv, vD.x)).rgb;
        base = mix(mix(base, vB.rgb, t.r), vC.rgb, t.g) * (0.25 + 1.5 * t.b);
        // what is lighter in it stands out: stitches, scales, curls
        vec3 px = dFdx(vAt), py = dFdy(vAt);
        vec3 r1 = cross(py, n), r2 = cross(n, px);
        float det = dot(px, r1);
        // (from the pattern itself: from one pixel to the next it would come in blocks when it is big)
        vec2 ux = dFdx(vUv), uy = dFdy(vUv);
        vec2 gap = max((abs(ux) + abs(uy)) * 0.5, 1.0 / vec2(textureSize(uPatterns, 0).xy));
        vec2 slope = vec2(
            texture(uPatterns, vec3(vUv + vec2(gap.x, 0.0), vD.x)).b - texture(uPatterns, vec3(vUv - vec2(gap.x, 0.0), vD.x)).b,
            texture(uPatterns, vec3(vUv + vec2(0.0, gap.y), vD.x)).b - texture(uPatterns, vec3(vUv - vec2(0.0, gap.y), vD.x)).b
        ) / (2.0 * gap);
        vec2 dh = vec2(dot(slope, ux), dot(slope, uy)) * (kind == 2.0 ? 0.03 : 0.075) * uSize;
        n = normalize(abs(det) * n - sign(det) * (dh.x * r1 + dh.y * r2));
        grain = t.b;
    }
    ${close ? THREADS : ""}
    // frost creeps down from above and out of the folds
    float frost = 0.0;
    if (uCold.x > 0.0 || uCold.y > 0.0) {
        float grain = noise(vAt / uSize * 7.0) * 0.6 + noise(vAt / uSize * 19.0) * 0.4;
        frost = smoothstep(0.75, 1.15, uCold.x * 1.1 + n.z * 0.35 * uCold.x + grain * 0.6 - 0.1);
        frost = max(frost, uCold.y * (0.55 + 0.45 * grain));
        base = mix(base, vec3(0.74, 0.88, 1.0), frost * 0.85);
        rough = mix(rough, 0.35, frost);
        metal *= 1.0 - frost;
    }

    // ---- light
    float facing = dot(n, SUN);
    float shade = 1.0;
    if (uShadeSize > 0.0) {
        vec3 q = (vAt + ${close ? "normalize(vNormal) * 0.05" : "n * 0.035"} * uSize) / uSize - vec3(0.0, 0.0, 1.4);
        vec3 at = vec3(dot(q, ACROSS), dot(q, DOWN), dot(q, SUN)) / 2.9 * 0.5 + 0.5;
        at.xy = uShade.xy + at.xy * uShade.zw;${close ? SOFT_SHADOW : SHADOW}
    }
    // soft things let the light round their edge
    float round = kind == 1.0 ? 0.42 : 0.22 + 0.2 * fuzz;
    float d = clamp((facing + round) / (1.0 + round), 0.0, 1.0);
    d = d * d * (3.0 - 2.0 * d) * 0.55 + d * 0.45;
    // (a face never gets lost in the shadow of a hat)
    float lit = d * mix(shade, 1.0, kind == 1.0 ? 0.36 : 0.08);
    vec3 sun = vec3(1.0, 0.955, 0.88) * 1.62 * uLight[0];
    vec3 light = sun * lit;
    // through skin the edge of the shadow glows red
    if (kind == 1.0) light += vec3(0.30, 0.07, 0.03) * smoothstep(0.0, 0.35, lit) * smoothstep(0.75, 0.3, lit) * uLight[0];
    float open = vLight * vLight * 0.35 + vLight * 0.65;
    // the snow throws light into faces, also when the sun is behind them
    if (kind == 1.0) {
        open = mix(open, 1.0, 0.45);
        light += vec3(0.80, 0.72, 0.66) * uLight[1] * smoothstep(0.1, 0.95, dot(n, v)) * open * (1.0 - 0.6 * lit);
    }
    float up = n.z * 0.5 + 0.5;
    vec3 sky = mix(vec3(0.52, 0.55, 0.66) * 0.62, vec3(0.52, 0.66, 0.95) * 0.74, up);
    light += sky * open * uLight[1];
    light += vec3(0.14, 0.13, 0.12) * uLight[1] * max(dot(n, v), 0.0) * open;
    float warm = clamp((dot(n, FIRE) + 0.3) / 1.3, 0.0, 1.0);
    light += uLight[2] * warm * sqrt(warm) * (0.3 + 0.7 * open);
    // (it is strong at their feet and does not reach their head)
    float glow = clamp((0.45 - dot(n, UP)) / 1.45, 0.0, 1.0) * exp(-max(dot(vAt / uSize, UP) + 0.54, 0.0) * 0.85);
    light += uLight[3] * glow * (0.3 + 0.7 * open);

    float nv = clamp(dot(n, v), 0.0, 1.0);
    float edge = 1.0 - nv;
    vec3 color = base * light * (1.0 - metal * 0.85);

    // ---- shine
    vec3 h = normalize(SUN + v);
    float nh = max(dot(n, h), 0.0);
    float gloss = mix(220.0, 5.0, sqrt(clamp(rough, 0.0, 1.0)));
    float strength = mix(0.55, 0.012, smoothstep(0.1, 0.95, rough));
    if (kind == 2.0) {
        // hair: light runs across the strands in a band (v goes along them)
        vec3 along = dFdy(vAt) * dFdx(vUv.x) - dFdx(vAt) * dFdy(vUv.x);
        along = normalize(along - n * dot(along, n) + 1e-6);
        float a1 = dot(along, h) + (grain - 0.5) * 0.7;
        float a2 = a1 + 0.22;
        float band = pow(sqrt(max(0.0, 1.0 - a1 * a1)), 70.0) * 0.55 + pow(sqrt(max(0.0, 1.0 - a2 * a2)), 26.0) * 0.4;
        color += mix(base * 2.4, vec3(1.0, 0.95, 0.86), 0.22) * band * smoothstep(0.1, 0.8, nh) * mix(0.35, 1.0, shade) * open;
    } else {
        vec3 tint = mix(vec3(1.0), base, metal);
        color += tint * sun * pow(nh, gloss) * strength * shade * step(0.0, facing);
    }
    vec3 r = reflect(-v, n);
    float fresnel = 0.04 + 0.96 * pow(edge, 5.0);
    if (metal > 0.0) color += around(r, rough) * base * metal * (0.42 + 0.58 * open) * mix(0.72, 1.0, shade);
    if (vD.y > 0.0) color += around(r, 0.06) * vD.y * (fresnel * 0.9 + 0.05) * open;
    // wool and fleece catch the light at their edge
    color += (base * 0.7 + 0.12) * fuzz * pow(edge, 2.4) * (light * 0.55 + 0.1);
    // gems: light goes in at the top left and comes out at the other side
    if (kind == 3.0) {
        float through = pow(clamp(dot(-n, SUN) * 0.5 + 0.5, 0.0, 1.0), 1.5);
        color += base * (through * 1.1 + 0.25) + vec3(0.9) * pow(edge, 3.0) * 0.35;
    }
    color += base * vD.z;
    // a cool edge of light from behind, away from the ground, and a darker one below
    color += vec3(0.50, 0.66, 0.95) * uLight[1] * pow(edge, 3.0) * smoothstep(0.1, 0.9, n.y * 0.8 + n.z * 0.3) * 0.32 * open;
    color += (base * 0.8 + 0.2) * uLight[2] * pow(edge, 2.6) * smoothstep(0.1, 0.8, dot(n, FIRE)) * 0.5;
    color *= 1.0 - 0.38 * smoothstep(0.62, 1.0, edge) * smoothstep(0.35, -0.5, n.y - n.x * 0.6);

    if (uCold.y > 0.0) color = mix(color, vec3(0.62, 0.84, 1.0) * (0.55 + 0.6 * nv), uCold.y * 0.4);
    color += uCold.z * vec3(1.0, 0.95, 0.9) * 0.55;

    // ---- out of the water, and what is under it
    float alpha = 1.0;
    if (uWater.w > -0.5) {
        float under = uWater.w - vAt.z / uSize;
        float ripple = 0.02 * sin(vAt.x * 9.0 / uSize + uCold.w * 4.0) + 0.02 * sin(vAt.y * 11.0 / uSize - uCold.w * 3.0);
        under += ripple;
        float in_ = smoothstep(0.0, 0.03, under);
        color = mix(color, mix(color * uWater.rgb * 0.9, uWater.rgb, clamp(0.5 + under * 0.9, 0.0, 1.0)), in_);
        color = mix(color, vec3(0.92, 0.97, 1.0), smoothstep(0.075, 0.03, abs(under - 0.02)) * 0.75);
        alpha = 1.0 - in_ * clamp(0.35 + under * 0.75, 0.0, 0.95);
    }

    // bright parts roll off instead of burning out
    color = max(color, 0.0);
    ${
        close
            ? `float most = max(color.r, max(color.g, color.b)) + 1e-5;
    color *= (most < 0.6 ? most : 0.6 + 0.43 * (1.0 - exp((0.6 - most) / 0.62))) / most;`
            : "color = color / (1.0 + 0.16 * max(color.r, max(color.g, color.b))) * 1.08;"
    }
    color = pow(color, vec3(1.0 / 2.2));
    oColor = vec4(clamp(color, 0.0, 1.0) * alpha, alpha);
}`;

/** how far each point is from the sun, for the shadows a figure throws on itself */
export const shadeVertex = `${BODY}
uniform vec4 uView;
void main() {
    vec3 q = place() / uSize - vec3(0.0, 0.0, 1.4);
    vec3 at = vec3(dot(q, ACROSS), dot(q, DOWN), dot(q, SUN)) / 2.9;
    gl_Position = vec4(at.xy * uView.xy + uView.zw, -at.z, 1.0);
}`;

export const shadeFragment = `#version 300 es
precision mediump float;
void main() {}`;

/** the shadow on the ground: the whole figure pressed flat along the light */
export const groundVertex = `${BODY}
uniform vec4 uView;
uniform float uLevel;
uniform float uReach; // how long the shadow is
void main() {
    vec3 p = place();
    float z = max(p.z, 0.0);
    vec2 s = p.xy - SUN.xy / SUN.z * z * uReach;
    s.y -= TILT * uLevel * uSize;
    gl_Position = vec4(s * uView.xy + uView.zw, 0.0, 1.0);
}`;

export const groundFragment = `#version 300 es
precision mediump float;
out vec4 oColor;
void main() { oColor = vec4(1.0); }`;

/** from the painted figures to the sheet that the game's sprites show */
export const finishVertex = `#version 300 es
precision highp float;
layout(location = 0) in vec2 aCorner;
uniform vec4 uTo; // the cell in the sheet, from -1 to 1
uniform vec4 uFrom; // the cell in the painting, in texels
out vec2 vTexel;
void main() {
    vTexel = uFrom.xy + aCorner * uFrom.zw;
    gl_Position = vec4(uTo.xy + aCorner * uTo.zw, 0.0, 1.0);
}`;

export const finishFragment = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vTexel;
uniform sampler2D uPainting;
uniform vec2 uTexel; // the size of one of its texels
uniform vec4 uFrom;
uniform vec4 uEdge; // how wide and how dark the outline is; how soft and how dark the ground shadow is
out vec4 oColor;
vec4 look(vec2 p) {
    // never into the neighbour's cell
    p = clamp(p, uFrom.xy + 0.5, uFrom.xy + uFrom.zw - 0.5);
    return texture(uPainting, p * uTexel);
}
void main() {
    if (uEdge.w > 0.0) {
        // the shadow on the ground: only how much of it there is, blurred
        float s = 0.0;
        float sum = 0.0;
        for (int y = -2; y <= 2; y++) {
            for (int x = -2; x <= 2; x++) {
                float w = exp(-float(x * x + y * y) * 0.28);
                s += look(vTexel + vec2(x, y) * uEdge.z).a * w;
                sum += w;
            }
        }
        s = s / sum * uEdge.w;
        oColor = vec4(vec3(0.055, 0.085, 0.19) * s, s);
        return;
    }
    vec4 c = look(vTexel);
    vec4 sum = vec4(0.0);
    float most = 0.0;
    for (int i = 0; i < 12; i++) {
        float a = float(i) * 0.5235988;
        vec4 s = look(vTexel + vec2(cos(a), sin(a)) * uEdge.x);
        sum += s;
        most = max(most, s.a);
    }
    float o = most * uEdge.y;
    vec3 dark = sum.rgb / max(sum.a, 0.001);
    dark = dark * dark * 0.34;
    vec4 line = vec4(dark * o, o);
    oColor = c + line * (1.0 - c.a);
}`;
