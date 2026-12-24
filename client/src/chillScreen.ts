import * as PIXI from "pixi.js-legacy";
import { FrostConfig } from "../../shared/utils/frost.ts";
import { math } from "../../shared/utils/math.ts";
import { bigPicture } from "./bigPictures.ts";
import { lights } from "./daylight.ts";
import type { Player } from "./objects/player.ts";

//
// Your own cold: frost grows over the screen the way it does over a window, stem by
// stem from the edges, and thaws again as you warm up. The picture
// (client/art/prismfall3d/ferns.py) knows for every place how thick the ice there is
// (its upper half) and when it freezes over (its lower half).
//

const VERTEX = `
precision mediump float;
attribute vec2 aVertexPosition;
uniform mat3 translationMatrix;
uniform mat3 projectionMatrix;
uniform vec2 uScreen;
varying vec2 vAt;
void main() {
    vAt = aVertexPosition;
    vec3 at = projectionMatrix * translationMatrix * vec3(aVertexPosition * uScreen, 1.0);
    gl_Position = vec4(at.xy, 0.0, 1.0);
}`;

const FRAGMENT = `
precision mediump float;
varying vec2 vAt;
uniform sampler2D uFrost;
uniform vec2 uScreen;
uniform float uCold;
uniform float uDusk;

float ice(vec2 p) {
    return texture2D(uFrost, vec2(p.x, clamp(p.y, 0.002, 0.998) * 0.5)).r;
}

void main() {
    // (held upright, the window is turned with the phone)
    bool upright = uScreen.y > uScreen.x;
    vec2 p = upright ? vAt.yx : vAt;
    vec2 px = 1.2 / vec2(1280.0, 720.0);
    float when = texture2D(uFrost, vec2(p.x, 0.5 + clamp(p.y, 0.002, 0.998) * 0.5)).r;
    float come = uCold * 1.12 - when;
    float grown = smoothstep(0.0, 0.1, come) * step(0.01, when);
    float thick = ice(p) * grown;
    // it is glass: bright on the side of the sun, blue on the other
    float slope = ice(p - px) - ice(p + px);
    vec3 colour = mix(vec3(0.56, 0.77, 0.95), vec3(1.0), clamp(0.5 + slope * 1.5, 0.0, 1.0));
    // the tips that are growing right now glitter
    colour += 0.3 * grown * (1.0 - smoothstep(0.04, 0.22, come));
    // and from the rim everything turns pale
    vec2 d = abs(vAt - 0.5) * 2.0;
    float rim = smoothstep(0.55, 1.4, length(d));
    float haze = rim * uCold * 0.62;
    float a = thick + haze * (1.0 - thick);
    vec3 mixed = mix(vec3(0.74, 0.88, 0.98), colour, thick / max(a, 0.001));
    mixed *= 1.0 - 0.45 * uDusk;
    a *= 0.94;
    gl_FragColor = vec4(min(mixed, 1.0) * a, a);
}`;

export const frostProgram = () => PIXI.Program.from(VERTEX, FRAGMENT, "frost-screen");

export class ChillScreen {
    readonly container = new PIXI.Container();
    private mesh: PIXI.Mesh<PIXI.Shader> | null = null;
    private frost: PIXI.BaseTexture | null = null;
    private screen: [number, number] = [1, 1];
    private cold = 0;

    constructor(private enabled: boolean) {
        this.container.interactiveChildren = false;
        this.container.visible = false;
    }

    resize(width: number, height: number) {
        this.screen = [width, height];
    }

    reset() {
        this.cold = 0;
        this.container.visible = false;
    }

    private build() {
        this.frost ??= bigPicture("ferns");
        if (!this.frost.valid) return;
        const geometry = new PIXI.Geometry()
            .addAttribute("aVertexPosition", [0, 0, 1, 0, 1, 1, 0, 1], 2)
            .addIndex([0, 1, 2, 0, 2, 3]);
        const shader = new PIXI.Shader(frostProgram(), {
            uFrost: new PIXI.Texture(this.frost),
            uScreen: this.screen,
            uCold: 0,
            uDusk: 0,
        });
        this.mesh = new PIXI.Mesh(geometry, shader);
        this.container.addChild(this.mesh);
    }

    update(dt: number, player: Player | null) {
        const net = player?.m_netData;
        const target = !this.enabled || !net || net.m_dead
            ? 0
            : net.m_inIce
            ? 1
            : (net.m_chill / FrostConfig.levels) * 0.92;
        // (it comes faster than it goes)
        const rate = target > this.cold ? 5 : 2.2;
        this.cold = Math.abs(target - this.cold) < 0.004
            ? target
            : math.lerp(math.min(1, dt * rate), this.cold, target);
        this.container.visible = this.cold > 0;
        if (this.cold <= 0) return;
        if (!this.mesh) this.build();
        if (!this.mesh) return;
        const { uniforms } = this.mesh.shader;
        uniforms.uCold = this.cold;
        uniforms.uDusk = lights.dusk;
        uniforms.uScreen = this.screen;
    }
}
