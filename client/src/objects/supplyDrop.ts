import * as PIXI from "pixi.js-legacy";
import { SupplyCanopy } from "../../../shared/defs/mapObjects/decalDefs.ts";
import { PRISM_BANDS } from "../../../shared/defs/mapObjects/obstacles/prismfall3dBands.ts";
import { math } from "../../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { ReindeerTeam } from "./reindeer.ts";

//
// Supply drops on the snow maps. A sleigh full of presents comes over (plane.ts) and lets one
// go; it swings down under a striped parachute (airdrop.ts), which then lies in the snow
// beside it (decal_supply_canopy). The pictures: client/art/prismfall3d/{drop,supply}.py.
//

/** like planes and parachutes everywhere: over the tree tops */
const Z = { shadow: 1499, chute: 1500, sleigh: 1501 };

function sprite(picture?: string, scale = 1) {
    const s = new PIXI.Sprite(picture ? PIXI.Texture.from(picture) : PIXI.Texture.EMPTY);
    s.anchor.set(0.5, 0.5);
    s.scale.set(scale, scale);
    return s;
}

/** the sleigh is 15 units long as it was made (28 pixels to the unit), and flies half as large again */
const SLEIGH = { size: 1.5, scale: 16 / 28, shadow: 16 / 7 };
const TEAM = { pairs: 3, first: 13.4, gap: 6.3, side: 2.3, size: 1, reins: { x: 7, y: 1 } };

export class SupplySleigh {
    private container = new PIXI.Container();
    private shadows = new PIXI.Container();
    private team: ReindeerTeam;
    private time = Math.random() * 10;

    constructor() {
        this.shadows.addChild(sprite("prismfall3d-supply-sleigh-shadow.img", SLEIGH.shadow));
        this.team = new ReindeerTeam(TEAM, [this.shadows]);
        this.container.addChild(this.team.bodies, sprite("prismfall3d-supply-sleigh.img", SLEIGH.scale));
    }

    hide() {
        this.container.visible = this.shadows.visible = false;
    }

    /** `rise`: 0 to 1, once the present is out it flies on higher up */
    draw(
        dt: number,
        camera: Camera,
        renderer: Renderer,
        layer: number,
        id: number,
        pos: Vec2,
        dir: Vec2,
        rise: number,
        alpha: number,
    ) {
        this.time += dt;
        this.team.update(this.time);
        // riding the air: up and down a little
        const size = SLEIGH.size * (1 + 0.25 * rise + 0.012 * Math.sin(this.time * 1.7));
        const scale = camera.m_pixels(1) * size;
        const heading = -Math.atan2(dir.y, dir.x);
        const far = 9 + 5 * rise;
        const parts: Array<[PIXI.Container, Vec2, number, number]> = [
            [this.container, pos, Z.sleigh, alpha],
            [this.shadows, v2.add(pos, v2.create(far, -far)), Z.shadow, alpha * (0.62 - 0.2 * rise)],
        ];
        for (const [part, where, z, a] of parts) {
            const at = camera.m_pointToScreen(where);
            part.position.set(at.x, at.y);
            part.scale.set(scale, scale);
            part.rotation = heading;
            part.alpha = a;
            part.visible = a > 0.01;
            renderer.addPIXIObj(part, layer, z, id);
        }
    }
}

/** how wide the canopy is in its picture, and how wide it is over the crate when that lands, in units */
const CANOPY = { pixels: 482, units: 9.4 };
/** the canopy opens this long after the present is let go, and takes this long to do it */
const OPENS = { after: 0.3, takes: 0.6 };
/** down, it falls over beside the crate; the server takes the drop away a second after it landed */
export const COLLAPSE_TIME = 0.9;
/** by then the one that falls lies over the one that stays (see DecalRender in decal.ts) */
export const COLLAPSED = 0.45;

const CORNERS = [[-1, -1], [1, -1], [1, 1], [-1, 1]];

export class SupplyChute {
    private shadow = sprite("prismfall3d-drop-chute-shadow.img");
    private crate = sprite();
    private cords = new PIXI.Graphics();
    private chute = sprite();
    /** the height of the crate's lid, which is drawn where the crate on the ground will have it */
    private lid = 0;
    private sway = 0;

    init(legendary: boolean) {
        const crate = legendary ? "crate-legendary" : "supply-crate";
        this.crate.texture = PIXI.Texture.from(`prismfall3d-${crate}-1.img`);
        this.chute.texture = PIXI.Texture.from(`prismfall3d-supply-chute${legendary ? "-legendary" : ""}.img`);
        this.lid = PRISM_BANDS[crate][0];
        this.sway = Math.random() * 6;
    }

    hide() {
        this.shadow.visible =
            this.crate.visible =
            this.cords.visible =
            this.chute.visible =
                false;
    }

    /**
     * `time` is the time since it was let go and `fallT` how far down it is, 0 to 1.
     * `landed`: the time since it touched down, less than 0 while it is in the air.
     */
    draw(
        camera: Camera,
        renderer: Renderer,
        layer: number,
        id: number,
        pos: Vec2,
        time: number,
        fallT: number,
        landed: number,
    ) {
        if (landed >= 0) {
            this.collapse(camera, renderer, layer, id, pos, landed);
            return;
        }
        const high = (1 - fallT) ** 1.1;
        // from above, what is high up looks larger and further out from the middle of the screen
        const out = v2.sub(pos, camera.m_pos);
        const far = 0.3 * high;
        const wide = 1 + 1.2 * high;

        const opening = math.clamp((time - OPENS.after) / OPENS.takes, 0, 1);
        const snap = opening < 1 ? math.easeOutElastic(opening, 0.5) : 1;
        // it swings, and hangs still by the time it touches down
        const calm = math.smoothstep(1 - fallT, 0.02, 0.22) * opening;
        const swing = v2.mul(
            v2.create(2.6 * Math.sin(time * 1.7 + this.sway), 1.7 * Math.cos(time * 1.25 + this.sway)),
            calm * wide,
        );

        // the crate comes out of the sleigh small, among the other presents
        const loose = math.easeOutExpo(math.clamp(time / 0.55, 0, 1));
        const size = (1 + 0.8 * high) * math.lerp(loose, 0.55, 1);
        const lid = this.lid / (100 - this.lid);
        const crateAt = v2.add(v2.add(pos, v2.mul(out, far + lid)), v2.mul(swing, 0.62));
        const turn = 0.14 * Math.sin(time * 1.1 + this.sway) * calm;
        const at = camera.m_pointToScreen(crateAt);
        const px = camera.m_pixels(1);
        this.crate.visible = true;
        this.crate.position.set(at.x, at.y);
        this.crate.scale.set(px * 0.5 * size, px * 0.5 * size);
        this.crate.rotation = turn;
        renderer.addPIXIObj(this.crate, layer, Z.chute, id * 4);

        const breathe = 1 + 0.018 * Math.sin(time * 4.2 + this.sway) * calm;
        const width = CANOPY.units * wide * Math.max(0, snap) * breathe;
        const chuteAt = v2.add(v2.add(pos, v2.mul(out, far + 0.075 + 0.1 * high)), v2.mul(swing, -0.45));
        const top = camera.m_pointToScreen(chuteAt);
        this.chute.visible = opening > 0;
        this.chute.position.set(top.x, top.y);
        this.chute.scale.set((px * 16 * width) / CANOPY.pixels, (px * 16 * width) / CANOPY.pixels);
        this.chute.rotation = 0.1 * Math.sin(time * 0.9 + this.sway) * calm;
        this.chute.alpha = 1;
        if (this.chute.visible) renderer.addPIXIObj(this.chute, layer, Z.chute, id * 4 + 2);

        // three cords from each corner of the crate to the rim of the canopy
        const g = this.cords;
        g.visible = opening > 0 && !perfMode.enabled;
        if (g.visible) {
            g.clear();
            g.lineStyle(Math.max(1, px * 1.5), 0x8f6d44, 0.95);
            const rim = px * 16 * width * 0.47;
            const half = px * 16 * 2 * size;
            for (const [x, y] of CORNERS) {
                const corner = Math.atan2(y, x);
                const c = v2.rotate(v2.create(x * half, y * half), turn);
                for (const spread of [-0.5, 0, 0.5]) {
                    const a = corner + spread;
                    g.moveTo(at.x + c.x, at.y + c.y);
                    g.lineTo(top.x + Math.cos(a) * rim, top.y + Math.sin(a) * rim);
                }
            }
            renderer.addPIXIObj(g, layer, Z.chute, id * 4 + 1);
        }

        // its shadow is far off to the right while it is high up, comes closer and gets darker
        const away = 1.4 + 10 * high;
        const ground = camera.m_pointToScreen(v2.add(pos, v2.create(away, -0.86 * away)));
        const shade = (px * 16 * (CANOPY.units * 0.92) * (1 + 0.45 * high)) / 57;
        this.shadow.visible = true;
        this.shadow.position.set(ground.x, ground.y);
        this.shadow.scale.set(shade, shade);
        this.shadow.alpha = math.lerp(high, 1, 0.6) * snap * opening;
        renderer.addPIXIObj(this.shadow, layer, Z.shadow, id * 4);
    }

    /** the cloth falls over beside the crate and stays there */
    private collapse(camera: Camera, renderer: Renderer, layer: number, id: number, pos: Vec2, landed: number) {
        this.crate.visible = this.cords.visible = this.shadow.visible = false;
        const t = math.clamp(landed / COLLAPSE_TIME, 0, 1);
        this.chute.visible = t < 1;
        if (!this.chute.visible) return;
        const down = 1 - (1 - math.clamp(landed / COLLAPSED, 0, 1)) ** 2;
        const above = v2.add(pos, v2.mul(v2.sub(pos, camera.m_pos), 0.075));
        const beside = v2.add(pos, v2.create(SupplyCanopy.x, SupplyCanopy.y));
        const at = camera.m_pointToScreen(v2.lerp(down, above, beside));
        const ripple = 0.06 * Math.sin(landed * 26) * (1 - down);
        const size = (camera.m_pixels(1) * 16 * CANOPY.units) / CANOPY.pixels;
        this.chute.position.set(at.x, at.y);
        this.chute.scale.set(size * (1 - 0.27 * down + ripple), size * (1 - 0.27 * down - ripple));
        this.chute.rotation = 0.7 * down;
        this.chute.alpha = 1 - math.smoothstep(landed, COLLAPSED, COLLAPSE_TIME);
        renderer.addPIXIObj(this.chute, layer, Z.chute, id * 4 + 2);
    }
}
