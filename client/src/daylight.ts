import * as PIXI from "pixi.js-legacy";
import type { ObstacleDef } from "../../shared/defs/mapObjects/obstacles/obstacleDefs.ts";
import { MapObjectDefs } from "../../shared/defs/register.ts";
import { math } from "../../shared/utils/math.ts";
import { util } from "../../shared/utils/util.ts";
import type { Vec2 } from "../../shared/utils/v2.ts";
import type { Camera } from "./camera.ts";
import type { Map } from "./map.ts";
import type { Player, PlayerBarn } from "./objects/player.ts";

//
// The time of day on the snow maps. A match starts in daylight, the afternoon
// warms as the zone closes, the third circle burns in a golden hour, and the
// finale is fought at night under the aurora (aurora.ts). At night the world is
// drawn through a light map: a dim blue ambient with light added wherever there
// is a source (each player's lantern, muzzle flashes, explosions, meteors,
// campfires, glowing crystals and lit trees, supply-crate flares and the
// Legendary Drop) and the whole map multiplied by it, so a campfire shows the
// snow round it in its true colour and a gunfight lights up the dark.
// Everyone sees the same night: it follows the zone, which every player gets.
//

/** circle sizes (share of the map) where the light changes */
const AFTERNOON = 0.25;
const GOLDEN_HOUR = 0.17;
const NIGHT = 0.08;

const DAY: Ambient = { r: 1, g: 1, b: 1, night: 0 };
const AFTERNOON_LIGHT: Ambient = { r: 1, g: 0.96, b: 0.9, night: 0 };
const GOLDEN: Ambient = { r: 1, g: 0.9, b: 0.79, night: 0 };
const NIGHT_LIGHT: Ambient = { r: 0.36, g: 0.42, b: 0.64, night: 1 };
/** without the light map (performance mode, canvas) the night is lighter: there are no lanterns */
const NIGHT_LITE: Ambient = { r: 0.6, g: 0.66, b: 0.82, night: 1 };

interface Ambient {
    r: number;
    g: number;
    b: number;
    /** how much the lights show: 0 by day, 1 at night */
    night: number;
}

interface LightDef {
    rad: number;
    color: number;
    intensity: number;
    flicker?: boolean;
}

interface Flash {
    pos: Vec2;
    layer: number;
    rad: number;
    color: number;
    intensity: number;
    life: number;
    t: number;
}

let lightTexture: PIXI.Texture | null = null;
function getLightTexture() {
    if (!lightTexture) {
        const size = 128;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const g = canvas.getContext("2d")!;
        const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.22, "rgba(255,255,255,0.62)");
        grad.addColorStop(0.55, "rgba(255,255,255,0.16)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, size, size);
        lightTexture = PIXI.Texture.from(canvas);
    }
    return lightTexture;
}

/** short-lived lights anything can add: muzzle flashes, explosions, meteors */
export const lights = {
    flashes: [] as Flash[],
    flash(pos: Vec2, layer: number, rad: number, color: number, intensity: number, life: number) {
        if (this.flashes.length >= 96) return;
        this.flashes.push({ pos: { x: pos.x, y: pos.y }, layer, rad, color, intensity, life, t: 0 });
    },
};

const obstacleLights: Record<string, LightDef | null> = {};
function lightFor(type: string): LightDef | null {
    if (type in obstacleLights) return obstacleLights[type];
    let light: LightDef | null = null;
    const def = MapObjectDefs.typeToDefSafe(type) as ObstacleDef | undefined;
    if (type.includes("campfire")) {
        light = { rad: 11, color: 0xff9440, intensity: 0.95, flicker: true };
    } else if (type === "prism_airdrop_legendary" || type === "prism_crate_legendary") {
        light = { rad: 8, color: 0xffc94a, intensity: 0.85 };
    } else if (type.startsWith("airdrop_crate")) {
        light = { rad: 7, color: 0xff4a3a, intensity: 0.7, flicker: true };
    } else if (def?.type === "obstacle" && def.img?.glow) {
        const glow = def.img.glow;
        light = { rad: 2 + glow.scale * 3, color: glow.tint, intensity: math.clamp(glow.alpha * 2, 0.3, 0.75) };
    }
    obstacleLights[type] = light;
    return light;
}

function mix(a: Ambient, b: Ambient, t: number): Ambient {
    return {
        r: math.lerp(t, a.r, b.r),
        g: math.lerp(t, a.g, b.g),
        b: math.lerp(t, a.b, b.b),
        night: math.lerp(t, a.night, b.night),
    };
}

function toTint(a: Ambient) {
    return (Math.round(a.r * 255) << 16) | (Math.round(a.g * 255) << 8) | Math.round(a.b * 255);
}

export class DayCycle {
    container = new PIXI.Container();
    private ambient: Ambient = { ...DAY };
    /** the plain colour grade, by day and when there is no light map */
    private grade = new PIXI.Sprite(PIXI.Texture.WHITE);
    /** the light map, drawn over the world with a multiply */
    private lightStage = new PIXI.Container();
    private lightFill = new PIXI.Sprite(PIXI.Texture.WHITE);
    private lightSprites: PIXI.Sprite[] = [];
    private lightMap: PIXI.RenderTexture | null = null;
    private lightMapSprite = new PIXI.Sprite();
    private time = 0;

    constructor(
        private renderer: PIXI.IRenderer,
        /** performance mode or the canvas renderer: a colour grade, no light map */
        private lite: boolean,
    ) {
        this.container.interactiveChildren = false;
        this.grade.blendMode = PIXI.BLEND_MODES.MULTIPLY;
        this.grade.visible = false;
        this.container.addChild(this.grade);
        this.lightMapSprite.blendMode = PIXI.BLEND_MODES.MULTIPLY;
        this.lightMapSprite.visible = false;
        this.container.addChild(this.lightMapSprite);
        this.lightStage.addChild(this.lightFill);
    }

    private target(share: number): Ambient {
        if (share <= NIGHT) return this.lite ? NIGHT_LITE : NIGHT_LIGHT;
        if (share <= GOLDEN_HOUR) return GOLDEN;
        if (share <= AFTERNOON) return AFTERNOON_LIGHT;
        return DAY;
    }

    update(
        dt: number,
        gas: { circleNew: { rad: number } },
        map: Map,
        camera: Camera,
        activePlayer: Player | null,
        playerBarn: PlayerBarn,
    ) {
        this.time += dt;
        const snowy = map.mapLoaded && !!map.getMapDef().biome.particles.camera?.includes("snow");
        const share = gas.circleNew.rad / ((map.width + map.height) / 2);
        let target = snowy ? this.target(share) : DAY;
        // underground the night is kinder: bunkers have their own lights
        if (activePlayer && activePlayer.layer === 1) target = mix(target, DAY, 0.65);
        // the light turns over about twelve seconds
        this.ambient = mix(this.ambient, target, math.clamp(dt / 4, 0, 1));
        const a = this.ambient;
        const isDay = a.r > 0.995 && a.g > 0.995 && a.b > 0.995;
        const w = camera.m_screenWidth;
        const h = camera.m_screenHeight;

        if (isDay) {
            this.grade.visible = false;
            this.lightMapSprite.visible = false;
        } else if (this.lite || a.night < 0.02) {
            // a colour grade: the afternoon, the golden hour, or a night without lights
            this.lightMapSprite.visible = false;
            this.grade.visible = true;
            this.grade.tint = toTint(a);
            this.grade.width = w;
            this.grade.height = h;
        } else {
            this.drawLightMap(a, w, h, map, camera, activePlayer, playerBarn);
        }

        // the flashes age after they are drawn, so even a short one shows for a frame
        for (let i = lights.flashes.length - 1; i >= 0; i--) {
            const f = lights.flashes[i];
            f.t += dt;
            if (f.t >= f.life) lights.flashes.splice(i, 1);
        }
    }

    private drawLightMap(
        a: Ambient,
        w: number,
        h: number,
        map: Map,
        camera: Camera,
        activePlayer: Player | null,
        playerBarn: PlayerBarn,
    ) {
        // the night: build the light map at half the screen's size (the lights are soft)
        this.grade.visible = false;
        const scale = 0.5;
        const lw = Math.max(1, Math.ceil(w * scale));
        const lh = Math.max(1, Math.ceil(h * scale));
        if (!this.lightMap || this.lightMap.width !== lw || this.lightMap.height !== lh) {
            this.lightMap?.destroy(true);
            this.lightMap = PIXI.RenderTexture.create({ width: lw, height: lh });
            this.lightMapSprite.texture = this.lightMap;
        }
        this.lightFill.tint = toTint(a);
        this.lightFill.width = lw;
        this.lightFill.height = lh;

        let n = 0;
        const layer = activePlayer ? activePlayer.layer : 0;
        const add = (pos: Vec2, lightLayer: number, rad: number, color: number, intensity: number) => {
            if ((lightLayer & 1) !== (layer & 1) && !(lightLayer & 2)) return;
            const p = camera.m_pointToScreen(pos);
            const r = camera.m_scaleToScreen(rad);
            if (p.x < -r || p.y < -r || p.x > w + r || p.y > h + r) return;
            let s = this.lightSprites[n];
            if (!s) {
                s = new PIXI.Sprite(getLightTexture());
                s.anchor.set(0.5, 0.5);
                s.blendMode = PIXI.BLEND_MODES.ADD;
                this.lightSprites.push(s);
                this.lightStage.addChild(s);
            }
            s.visible = true;
            s.position.set(p.x * scale, p.y * scale);
            s.width = s.height = r * 2 * scale;
            s.tint = color;
            s.alpha = math.clamp(intensity * a.night, 0, 1);
            n++;
        };

        // every player carries a lantern; yours lights the most
        const players = playerBarn.playerPool.m_getPool();
        for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (!p.active || p.m_netData.m_dead) continue;
            const mine = !!activePlayer && p.__id === activePlayer.__id;
            if (p.m_netData.m_role === "frost_golem") {
                // the Frost Golem glows with its own cold light
                add(p.m_visualPos, p.layer, 11, 0x8fe6ff, 0.75);
                continue;
            }
            add(p.m_visualPos, p.layer, mine ? 9 : 5.5, 0xfff0d8, mine ? 0.62 : 0.38);
        }
        // campfires, crystals, lit trees, crate flares
        const obstacles = map.m_obstaclePool.m_getPool();
        for (let i = 0; i < obstacles.length; i++) {
            const o = obstacles[i];
            if (!o.active || o.dead) continue;
            const light = lightFor(o.type);
            if (!light) continue;
            const flicker = light.flicker
                ? 0.82 + 0.1 * Math.sin(this.time * 13 + o.__id) + 0.08 * Math.sin(this.time * 23 + o.__id * 3)
                : 1;
            add(
                o.pos,
                o.layer,
                light.rad * (light.flicker ? 0.95 + 0.05 * flicker : 1),
                light.color,
                light.intensity * flicker,
            );
        }
        // the Frost Geysers' vents glow ice-blue
        const buildings = map.m_buildingPool.m_getPool();
        for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (b.active && b.type === "prism_geyser") add(b.pos, b.layer, 6, 0x7ff6ff, 0.6);
        }
        // muzzle flashes, explosions, meteors
        for (const f of lights.flashes) {
            const k = 1 - f.t / f.life;
            add(f.pos, f.layer, f.rad * (0.7 + 0.3 * k), f.color, f.intensity * k);
        }
        for (let i = n; i < this.lightSprites.length; i++) this.lightSprites[i].visible = false;

        this.renderer.render(this.lightStage, { renderTexture: this.lightMap, clear: true });
        this.lightMapSprite.visible = true;
        this.lightMapSprite.width = w;
        this.lightMapSprite.height = h;
    }

    reset() {
        this.ambient = { ...DAY };
        this.grade.visible = false;
        this.lightMapSprite.visible = false;
        lights.flashes.length = 0;
    }
}

/** a muzzle flash's light, a little ahead of the shooter (game.ts) */
export function muzzleFlash(pos: Vec2, dir: Vec2, layer: number) {
    lights.flash({ x: pos.x + dir.x * 2, y: pos.y + dir.y * 2 }, layer, util.random(7.5, 9), 0xffd690, 0.95, 0.09);
}
