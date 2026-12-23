import * as PIXI from "pixi.js-legacy";
import type { ObstacleDef } from "../../shared/defs/mapObjects/obstacles/obstacleDefs.ts";
import { MapObjectDefs } from "../../shared/defs/register.ts";
import type { AABB } from "../../shared/utils/coldet.ts";
import { collider } from "../../shared/utils/collider.ts";
import { math } from "../../shared/utils/math.ts";
import { util } from "../../shared/utils/util.ts";
import type { Vec2 } from "../../shared/utils/v2.ts";
import type { Camera } from "./camera.ts";
import type { Map as GameMap } from "./map.ts";
import type { Building } from "./objects/building.ts";
import type { HuskyBarn } from "./objects/husky.ts";
import type { Player, PlayerBarn } from "./objects/player.ts";
import type { VehicleBarn } from "./objects/vehicle.ts";
import type { Renderer } from "./renderer.ts";
import { type Blocker, ShadowLight } from "./shadows.ts";
import { Silhouettes } from "./silhouettes.ts";
import { SunShadows } from "./sunShadows.ts";

//
// The time of day on the snow maps. A match starts in daylight, the afternoon
// warms as the zone closes, the third circle burns in a golden hour, and the
// finale is fought at night under the aurora (aurora.ts). At night the world is
// drawn through a light map: a dim blue ambient with light added wherever there
// is a source (each player's lantern, muzzle flashes, explosions, meteors,
// campfires, glowing crystals and lit trees, supply-crate flares and the
// Legendary Drop) and the whole map multiplied by it, so a campfire shows the
// snow round it in its true colour and a gunfight lights up the dark.
// Solid things stop the light (shadows.ts): trees and people throw shadows, and
// the lamps inside houses only get out through windows and open doors.
// Everyone sees the same night: it follows the zone, which every player gets.
//

/** circle sizes (share of the map) where the light changes */
const AFTERNOON = 0.25;
const GOLDEN_HOUR = 0.17;
const NIGHT = 0.08;

/** the sun sinks through the afternoon: long shadows, longest in the golden hour (sunShadows.ts) */
const SUN = {
    day: { length: 0, strength: 0 },
    afternoon: { length: 1.1, strength: 0.5 },
    golden: { length: 2.5, strength: 0.9 },
    night: { length: 3.4, strength: 0 },
};

const DAY: Ambient = { r: 1, g: 1, b: 1, night: 0 };
const AFTERNOON_LIGHT: Ambient = { r: 1, g: 0.96, b: 0.9, night: 0 };
const GOLDEN: Ambient = { r: 1, g: 0.9, b: 0.79, night: 0 };
const NIGHT_LIGHT: Ambient = { r: 0.29, g: 0.35, b: 0.56, night: 1 };
/** at most this many lights throw shadows at once; the rest just glow */
const MAX_SHADOW_LIGHTS = 40;
/** a light is drawn as a few points close together, so its shadows have soft edges */
const SOFT_POINTS = [[0, 0.3], [0.26, -0.15], [-0.26, -0.15]];
/** as long as a world unit has more than this many pixels */
const SOFT_ZOOM = 10;
/** how far off screen something solid still matters: a light can reach in from outside the view */
const SHADOW_MARGIN = 26;

/** without the light map (performance mode, canvas) the night is lighter: there are no lanterns */
const NIGHT_LITE: Ambient = { r: 0.6, g: 0.66, b: 0.82, night: 1 };

/** the F8 menu can hold the light at one time of day, on this screen only */
export const TIMES_OF_DAY = ["auto", "day", "golden", "night"] as const;
export type TimeOfDay = (typeof TIMES_OF_DAY)[number];
export const timeOfDay = { value: "auto" as TimeOfDay };

let beamTexture: PIXI.Texture | null = null;
/** a pair of headlights shining toward +x: two hot streaks that run into one wide beam */
function getBeamTexture() {
    if (!beamTexture) {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const g = canvas.getContext("2d")!;
        const img = g.createImageData(size, size);
        for (let y = 0; y < size; y++) {
            for (let x = 0; x < size; x++) {
                const dx = (x + 0.5) / size * 2 - 1;
                const dy = (y + 0.5) / size * 2 - 1;
                const r = Math.sqrt(dx * dx + dy * dy);
                const a = Math.atan2(dy, dx);
                const wide = Math.exp(-((a / 0.46) ** 4));
                const streaks = Math.exp(-(((Math.abs(a) - 0.13) / 0.15) ** 2));
                // it lights nothing right at the lamp, is brightest a little way out, then fades
                const near = Math.min(1, r / 0.06);
                const far = Math.max(0, 1 - r) ** 1.15;
                const light = near * far * (0.62 * wide + 0.75 * streaks);
                const i = (y * size + x) * 4;
                img.data[i] = img.data[i + 1] = img.data[i + 2] = 255;
                img.data[i + 3] = Math.min(1, light * 1.25) * 255;
            }
        }
        g.putImageData(img, 0, 0);
        beamTexture = PIXI.Texture.from(canvas);
    }
    return beamTexture;
}

interface Ambient {
    r: number;
    g: number;
    b: number;
    /** how much the lights show: 0 by day, 1 at night */
    night: number;
}

interface LightDef {
    rad: number;
    /** what white snow looks like right by the light */
    color: number;
    intensity: number;
    flicker?: boolean;
}

interface Flash {
    id: number;
    pos: Vec2;
    layer: number;
    rad: number;
    color: number;
    intensity: number;
    life: number;
    t: number;
}

function makeGlow(stops: Array<[number, number]>) {
    const size = 128;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
    for (const [at, alpha] of stops) grad.addColorStop(at, `rgba(255,255,255,${alpha})`);
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    return PIXI.Texture.from(canvas);
}

let lightTexture: PIXI.Texture | null = null;
/** a flame or a flash: bright in the middle, falling off fast */
function getLightTexture() {
    return lightTexture ??= makeGlow([[0, 1], [0.2, 0.74], [0.5, 0.3], [0.78, 0.08], [1, 0]]);
}

let lampTexture: PIXI.Texture | null = null;
/** a lamp that fills a room, and still reaches out of its windows */
function getLampTexture() {
    return lampTexture ??= makeGlow([[0, 0.95], [0.3, 0.78], [0.6, 0.42], [0.85, 0.12], [1, 0]]);
}

interface Glow {
    pos: Vec2;
    rad: number;
    color: number;
    intensity: number;
}

/** short-lived lights anything can add: muzzle flashes, explosions */
export const lights = {
    flashes: [] as Flash[],
    /** lights high over the roofs that stay until whoever put them there takes them away: the Ice Dragon's, by 0 to 2, and falling meteors', by 100 + their id */
    glows: new Map<number, Glow>(),
    nextId: 1,
    /** how much lamps are needed: 0 by day, a little at the golden hour, 1 at night */
    dusk: 0,
    flash(pos: Vec2, layer: number, rad: number, color: number, intensity: number, life: number) {
        if (this.flashes.length >= 96) return;
        const id = this.nextId++;
        this.flashes.push({ id, pos: { x: pos.x, y: pos.y }, layer, rad, color, intensity, life, t: 0 });
    },
};

const obstacleLights: Record<string, LightDef | null> = {};
function lightFor(type: string): LightDef | null {
    if (type in obstacleLights) return obstacleLights[type];
    let light: LightDef | null = null;
    const def = MapObjectDefs.typeToDefSafe(type) as ObstacleDef | undefined;
    if (type.includes("campfire")) {
        light = { rad: 17, color: 0xffb568, intensity: 0.98, flicker: true };
    } else if (type === "prism_airdrop_legendary" || type === "prism_crate_legendary") {
        light = { rad: 10, color: 0xffd257, intensity: 0.92 };
    } else if (type.startsWith("airdrop_crate")) {
        light = { rad: 9, color: 0xff6a4a, intensity: 0.8, flicker: true };
    } else if (def?.type === "obstacle" && def.img?.glow) {
        const glow = def.img.glow;
        light = {
            rad: 3 + glow.scale * 4,
            color: util.lerpColor(0.3, glow.tint, 0xffffff),
            intensity: math.clamp(glow.alpha * 2.4, 0.4, 0.9),
        };
    }
    obstacleLights[type] = light;
    return light;
}

/** how far out a tree's branches reach, so its shadow starts past them and not across them */
const covers: Record<string, number> = {};

interface Lamp {
    pos: Vec2;
    rad: number;
}

/** the lamps in a house: one a room, or so. Two houses in ten have nobody home. */
function lampsOf(building: Building): Lamp[] {
    const lamps: Lamp[] = [];
    // open camps have no roof, and nobody lives in a shipping container
    if (!building.imgs.some((i) => i.isCeiling) || building.type.includes("container")) return lamps;
    if (((building.__id * 2654435761) >>> 0) % 10 >= 8) return lamps;
    for (const region of building.ceiling.zoomRegions) {
        if (!region.zoomIn) continue;
        const box = collider.toAabb(region.zoomIn);
        const w = box.max.x - box.min.x;
        const h = box.max.y - box.min.y;
        if (w * h < 30) continue;
        const nx = Math.max(1, Math.round(w / 17));
        const ny = Math.max(1, Math.round(h / 17));
        const rad = math.clamp(Math.hypot(w / nx, h / ny) * 0.5 + 12, 14, 27);
        for (let i = 0; i < nx * ny; i++) {
            lamps.push({
                pos: {
                    x: box.min.x + (w * ((i % nx) + 0.5)) / nx,
                    y: box.min.y + (h * (Math.floor(i / nx) + 0.5)) / ny,
                },
                rad,
            });
        }
    }
    return lamps;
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
    /** lights under a closed roof: drawn first, then the roofs are painted dark again over them */
    private inside = new PIXI.Container();
    private roofs = new PIXI.Container();
    private roofSprites: PIXI.Sprite[] = [];
    private outside = new PIXI.Container();
    /** lights without shadows */
    private lightSprites: PIXI.Sprite[] = [];
    /** lights with shadows, by what gives the light */
    private shadowLights = new Map<number, ShadowLight>();
    private spareLights: ShadowLight[] = [];
    private frame = 0;
    /** what stops the light this frame */
    private blockers: Blocker[] = [];
    private blockerCount = 0;
    private closedRoofs: Array<{ box: AABB; layer: number; alpha: number; building: Building }> = [];
    private lamps = new Map<number, { type: string; lamps: Lamp[] }>();
    private silhouettes: Silhouettes;
    private sunShadows: SunShadows;
    /** how long the sun's shadows are, and how dark */
    private sun = { length: 0, strength: 0 };
    private lightMap: PIXI.RenderTexture | null = null;
    private lightMapSprite = new PIXI.Sprite();
    private time = 0;

    constructor(
        private renderer: PIXI.IRenderer,
        /** performance mode or the canvas renderer: a colour grade, no light map */
        private lite: boolean,
    ) {
        this.silhouettes = new Silhouettes(renderer);
        this.sunShadows = new SunShadows(renderer, this.silhouettes);
        this.container.interactiveChildren = false;
        this.grade.blendMode = PIXI.BLEND_MODES.MULTIPLY;
        this.grade.visible = false;
        this.container.addChild(this.grade);
        this.lightMapSprite.blendMode = PIXI.BLEND_MODES.MULTIPLY;
        this.lightMapSprite.visible = false;
        this.container.addChild(this.lightMapSprite);
        this.lightStage.addChild(this.lightFill, this.inside, this.roofs, this.outside);
    }

    private target(share: number): Ambient {
        if (timeOfDay.value === "day") return DAY;
        if (timeOfDay.value === "golden") return GOLDEN;
        if (share <= NIGHT || timeOfDay.value === "night") return this.lite ? NIGHT_LITE : NIGHT_LIGHT;
        if (share <= GOLDEN_HOUR) return GOLDEN;
        if (share <= AFTERNOON) return AFTERNOON_LIGHT;
        return DAY;
    }

    update(
        dt: number,
        gas: { circleNew: { rad: number } },
        map: GameMap,
        camera: Camera,
        activePlayer: Player | null,
        playerBarn: PlayerBarn,
        vehicleBarn: VehicleBarn,
        huskyBarn: HuskyBarn,
        renderer: Renderer,
    ) {
        this.time += dt;
        const snowy = map.mapLoaded && !!map.getMapDef().biome.particles.camera?.includes("snow");
        const share = gas.circleNew.rad / ((map.width + map.height) / 2);
        let target = snowy ? this.target(share) : DAY;
        const sun = target === DAY
            ? SUN.day
            : target === AFTERNOON_LIGHT
            ? SUN.afternoon
            : target === GOLDEN
            ? SUN.golden
            : SUN.night;
        // underground the night is kinder: bunkers have their own lights
        if (activePlayer && activePlayer.layer === 1) target = mix(target, DAY, 0.65);
        // the light turns over about twelve seconds
        const turn = math.clamp(dt / 4, 0, 1);
        this.ambient = mix(this.ambient, target, turn);
        this.sun.length = math.lerp(turn, this.sun.length, sun.length);
        this.sun.strength = math.lerp(turn, this.sun.strength, sun.strength);
        const a = this.ambient;
        lights.dusk = math.clamp((1 - a.g) * 4, 0, 1);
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
            this.drawLightMap(a, w, h, map, camera, activePlayer, playerBarn, vehicleBarn, huskyBarn);
        }

        const outdoors = !activePlayer || (activePlayer.layer & 1) === 0;
        if (!this.lite && this.sun.strength > 0.03 && outdoors) {
            this.sunShadows.update(
                this.sun.length,
                this.sun.strength,
                map,
                camera,
                renderer,
                playerBarn,
                vehicleBarn,
                huskyBarn,
            );
        } else {
            this.sunShadows.hide();
        }

        // the flashes age after they are drawn, so even a short one shows for a frame
        for (let i = lights.flashes.length - 1; i >= 0; i--) {
            const f = lights.flashes[i];
            f.t += dt;
            if (f.t >= f.life) lights.flashes.splice(i, 1);
        }
    }

    /** gather everything solid near the view, and the roofs that hide what is under them */
    private collectBlockers(
        map: GameMap,
        camera: Camera,
        playerBarn: PlayerBarn,
        vehicleBarn: VehicleBarn,
        huskyBarn: HuskyBarn,
    ) {
        this.blockerCount = 0;
        const halfW = camera.m_screenWidth / 2 / camera.m_z() + SHADOW_MARGIN;
        const halfH = camera.m_screenHeight / 2 / camera.m_z() + SHADOW_MARGIN;
        const add = (id: number, layer: number) => {
            let b = this.blockers[this.blockerCount];
            if (!b) {
                b = { id: 0, layer: 0, x: 0, y: 0, rad: 0, cover: 0, hw: 0, hh: 0 };
                this.blockers.push(b);
            }
            this.blockerCount++;
            b.id = id;
            b.layer = layer;
            return b;
        };
        const obstacles = map.m_obstaclePool.m_getPool();
        for (let i = 0; i < obstacles.length; i++) {
            const o = obstacles[i];
            if (!o.active || o.dead || !o.collidable || o.isWindow || o.height < 0.5) continue;
            if (Math.abs(o.pos.x - camera.m_pos.x) > halfW || Math.abs(o.pos.y - camera.m_pos.y) > halfH) continue;
            const c = o.collider;
            const b = add(o.__id, o.layer);
            if (c.type === collider.Type.Circle) {
                b.x = c.pos.x;
                b.y = c.pos.y;
                b.rad = c.rad;
                b.cover = c.rad;
                if (/tree|pine/.test(o.type)) {
                    covers[o.type] ??= (o.sprite.texture.width * o.imgScale * 0.4) / 16;
                    b.cover = Math.max(c.rad, covers[o.type] * o.scale);
                }
            } else {
                b.rad = 0;
                b.x = (c.min.x + c.max.x) / 2;
                b.y = (c.min.y + c.max.y) / 2;
                b.hw = (c.max.x - c.min.x) / 2;
                b.hh = (c.max.y - c.min.y) / 2;
            }
        }
        const players = playerBarn.playerPool.m_getPool();
        for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (!p.active || p.m_netData.m_dead || p.aloft) continue;
            const b = add(p.__id, p.layer);
            b.x = p.m_visualPos.x;
            b.y = p.m_visualPos.y;
            b.rad = b.cover = p.m_rad * 0.85;
        }
        for (const v of vehicleBarn.vehiclePool.m_getPool()) {
            if (!v.active || v.dead) continue;
            for (const c of v.visualCircles()) {
                // it counts as part of whoever drives it: neither blocks the other's lights
                const b = add(v.driverId || v.__id, v.layer);
                b.x = c.pos.x;
                b.y = c.pos.y;
                b.rad = b.cover = c.rad * 0.72;
            }
        }
        for (const dog of huskyBarn.huskyPool.m_getPool()) {
            if (!dog.active) continue;
            // (its owner's lamp shines past it)
            const b = add(dog.ownerId || dog.__id, dog.layer);
            b.x = dog.visualPos.x;
            b.y = dog.visualPos.y;
            b.rad = b.cover = 0.5;
        }

        this.closedRoofs.length = 0;
        const buildings = map.m_buildingPool.m_getPool();
        for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (!b.active || b.ceilingDead || b.ceiling.fadeAlpha <= 0 || !b.imgs.some((i) => i.isCeiling)) continue;
            for (const region of b.ceiling.zoomRegions) {
                if (!region.zoomIn) continue;
                this.closedRoofs.push({
                    box: collider.toAabb(region.zoomIn),
                    layer: b.layer,
                    alpha: b.ceiling.fadeAlpha,
                    building: b,
                });
            }
        }
    }

    private underRoof(pos: Vec2, layer: number) {
        for (const roof of this.closedRoofs) {
            if (
                roof.alpha > 0.5 && (roof.layer & 1) === (layer & 1)
                && pos.x > roof.box.min.x && pos.x < roof.box.max.x && pos.y > roof.box.min.y && pos.y < roof.box.max.y
            ) return true;
        }
        return false;
    }

    private drawLightMap(
        a: Ambient,
        w: number,
        h: number,
        map: GameMap,
        camera: Camera,
        activePlayer: Player | null,
        playerBarn: PlayerBarn,
        vehicleBarn: VehicleBarn,
        huskyBarn: HuskyBarn,
    ) {
        // the night: build the light map at half the screen's size (the lights are soft)
        this.grade.visible = false;
        const scale = 0.5;
        const lw = Math.max(1, Math.ceil(w * scale));
        const lh = Math.max(1, Math.ceil(h * scale));
        if (!this.lightMap || this.lightMap.width !== lw || this.lightMap.height !== lh) {
            this.lightMap?.destroy(true);
            // (smoothed: the borders of the shadows are sharp lines)
            this.lightMap = PIXI.RenderTexture.create({
                width: lw,
                height: lh,
                multisample: PIXI.MSAA_QUALITY.MEDIUM,
            });
            this.lightMapSprite.texture = this.lightMap;
        }
        const ambientTint = toTint(a);
        this.lightFill.tint = ambientTint;
        this.lightFill.width = lw;
        this.lightFill.height = lh;

        this.frame++;
        this.collectBlockers(map, camera, playerBarn, vehicleBarn, huskyBarn);
        const blockers = this.blockers.slice(0, this.blockerCount);

        let sprites = 0;
        let shadowed = 0;
        const layer = activePlayer ? activePlayer.layer : 0;
        // (far enough away the soft edges are thinner than a pixel of the light map)
        const soft = camera.m_z() > SOFT_ZOOM;
        /** `key` names what gives the light, so its shape can be kept from frame to frame */
        const add = (
            key: number,
            owner: number,
            pos: Vec2,
            lightLayer: number,
            rad: number,
            color: number,
            intensity: number,
            texture = getLightTexture(),
            turn = 0,
            above = false,
        ) => {
            if ((lightLayer & 1) !== (layer & 1) && !(lightLayer & 2)) return;
            const p = camera.m_pointToScreen(pos);
            const r = camera.m_scaleToScreen(rad);
            if (p.x < -r || p.y < -r || p.x > w + r || p.y > h + r) return;
            const alpha = math.clamp(intensity * a.night, 0, 1);
            if (alpha < 0.004) return;
            const parent = !above && this.underRoof(pos, lightLayer) ? this.inside : this.outside;
            if (!above && shadowed < MAX_SHADOW_LIGHTS) {
                shadowed++;
                const z = camera.m_z() * scale;
                // steady lights pull the night towards their own colour, so a lamp's glow is golden
                // and two lamps never add up to daylight; flashes are added on top
                const steady = key < 1e8;
                const points = steady && soft ? SOFT_POINTS.length : 1;
                for (let i = 0; i < points; i++) {
                    let light = this.shadowLights.get(key + i * 0.25);
                    if (!light) {
                        light = this.spareLights.pop() ?? new ShadowLight(texture);
                        light.clear();
                        this.shadowLights.set(key + i * 0.25, light);
                    }
                    light.frame = this.frame;
                    const dx = points > 1 ? SOFT_POINTS[i][0] : 0;
                    const dy = points > 1 ? SOFT_POINTS[i][1] : 0;
                    light.shape(pos.x + dx, pos.y + dy, rad, lightLayer, blockers, owner, turn);
                    const mesh = light.mesh;
                    if (mesh.parent !== parent) parent.addChild(mesh);
                    mesh.texture = texture;
                    mesh.position.set(p.x * scale + dx * z, p.y * scale - dy * z);
                    mesh.scale.set(z, -z);
                    mesh.tint = color;
                    mesh.alpha = 1 - Math.pow(1 - alpha, 1 / points);
                    mesh.blendMode = steady ? PIXI.BLEND_MODES.NORMAL : PIXI.BLEND_MODES.ADD;
                }
                return;
            }
            let s = this.lightSprites[sprites];
            if (!s) {
                s = new PIXI.Sprite(texture);
                s.anchor.set(0.5, 0.5);
                this.lightSprites.push(s);
            }
            if (s.parent !== parent) parent.addChild(s);
            s.visible = true;
            s.texture = texture;
            s.position.set(p.x * scale, p.y * scale);
            s.width = s.height = r * 2 * scale;
            s.tint = color;
            s.alpha = alpha;
            s.blendMode = key < 1e8 ? PIXI.BLEND_MODES.NORMAL : PIXI.BLEND_MODES.ADD;
            sprites++;
        };

        // every player carries a lantern; yours lights the most
        const players = playerBarn.playerPool.m_getPool();
        for (let i = 0; i < players.length; i++) {
            const p = players[i];
            if (!p.active || p.m_netData.m_dead) continue;
            const mine = !!activePlayer && p.__id === activePlayer.__id;
            if (p.m_netData.m_role === "frost_golem") {
                // the Frost Golem glows with its own cold light
                add(p.__id, p.__id, p.m_visualPos, p.layer, 14, 0xa4f0ff, 0.85);
                continue;
            }
            // (somebody riding along shines over the machine, not through it)
            const owner = p.vehicle ? p.vehicle.driverId || p.vehicle.__id : p.__id;
            add(p.__id, owner, p.m_visualPos, p.layer, mine ? 15 : 9.5, 0xffeccc, mine ? 0.84 : 0.66);
        }
        // what one rides: headlights far ahead and a red tail light; a parked one glows a little
        for (const v of vehicleBarn.vehiclePool.m_getPool()) {
            if (!v.active) continue;
            const owner = v.driverId || v.__id;
            if (v.heat > 0) {
                const flicker = 0.84 + 0.1 * Math.sin(this.time * 17 + v.__id) + 0.06 * Math.sin(this.time * 29);
                add(
                    4e6 + v.__id,
                    owner,
                    v.visualPos,
                    v.layer,
                    9 + 7 * v.heat,
                    0xff9a48,
                    flicker * math.lerp(v.heat, 0.4, 1),
                );
            }
            if (v.dead) continue;
            if (v.driverId) {
                const [front, back, far] = v.def.tracked ? [4.2, -4.6, 42] : [2.4, -3.1, 34];
                add(2e6 + v.__id, owner, v.at(front, 0), v.layer, far, 0xfff3d8, 1, getBeamTexture(), v.visualHeading);
                add(3e6 + v.__id, owner, v.at(back, 0), v.layer, 5, 0xff5a4a, 0.7);
                // the Snowcat's beacons sweep amber over the snow
                if (v.beacon) add(6e6 + v.__id, owner, v.visualPos, v.layer, 13, 0xffa52e, 0.75 * v.beacon);
            } else {
                add(2e6 + v.__id, owner, v.visualPos, v.layer, 6, util.lerpColor(0.45, v.def.color, 0xffffff), 0.6);
            }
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
            add(o.__id, o.__id, o.pos, o.layer, light.rad, light.color, light.intensity * flicker);
        }
        const buildings = map.m_buildingPool.m_getPool();
        for (let i = 0; i < buildings.length; i++) {
            const b = buildings[i];
            if (!b.active) continue;
            // the Frost Geysers' vents glow ice-blue
            if (b.type === "prism_geyser") add(b.__id, 0, b.pos, b.layer, 8, 0x9df8ff, 0.7);
            // and people left the lamps on: light spills from the windows and any open door
            if (b.layer !== 0 || b.ceilingDead || !b.ceiling.zoomRegions.length) continue;
            let rooms = this.lamps.get(b.__id);
            if (!rooms || rooms.type !== b.type) {
                rooms = { type: b.type, lamps: lampsOf(b) };
                this.lamps.set(b.__id, rooms);
            }
            for (let k = 0; k < rooms.lamps.length; k++) {
                const lamp = rooms.lamps[k];
                add(1e6 + b.__id * 16 + k, 0, lamp.pos, b.layer, lamp.rad, 0xffc673, 0.95, getLampTexture());
            }
        }
        // whoever wears an aura shines in its colour
        for (const p of players) {
            if (!p.active || p.glow.light < 0.05) continue;
            const shine = Math.min(1.2, p.glow.light);
            const flicker = 0.92 + 0.08 * Math.sin(this.time * 11 + p.__id * 2.3);
            add(7e6 + p.__id, p.__id, p.m_visualPos, p.layer, 4 + 5 * shine, p.glow.color, 0.75 * shine * flicker);
        }
        // from high up: no roof in the way, and nothing to throw a shadow
        for (const [id, g] of lights.glows) {
            add(5e6 + id, 0, g.pos, 0, g.rad, g.color, g.intensity, getLightTexture(), 0, true);
        }
        // muzzle flashes, explosions
        for (const f of lights.flashes) {
            const k = 1 - f.t / f.life;
            add(1e8 + f.id, 0, f.pos, f.layer, f.rad, f.color, f.intensity * k);
        }
        for (let i = sprites; i < this.lightSprites.length; i++) this.lightSprites[i].visible = false;
        for (const [key, light] of this.shadowLights) {
            if (light.frame === this.frame) continue;
            this.shadowLights.delete(key);
            light.mesh.parent?.removeChild(light.mesh);
            this.spareLights.push(light);
        }

        // a closed roof is not lit from below: paint its outline dark again
        let roofs = 0;
        let last: Building | null = null;
        for (const { building, layer: roofLayer, alpha } of this.closedRoofs) {
            if (building === last || (roofLayer & 1) !== (layer & 1)) continue;
            last = building;
            for (const img of building.imgs) {
                if (!img.isCeiling || !img.sprite.visible) continue;
                let s = this.roofSprites[roofs];
                if (!s) {
                    s = new PIXI.Sprite();
                    s.anchor.set(0.5, 0.5);
                    this.roofSprites.push(s);
                    this.roofs.addChild(s);
                }
                s.visible = true;
                s.texture = this.silhouettes.get(img.sprite.texture);
                s.position.set(img.sprite.x * scale, img.sprite.y * scale);
                s.rotation = img.sprite.rotation;
                const size = scale / this.silhouettes.scale;
                s.scale.set(img.sprite.scale.x * size, img.sprite.scale.y * size);
                s.tint = ambientTint;
                s.alpha = alpha;
                roofs++;
            }
        }
        for (let i = roofs; i < this.roofSprites.length; i++) this.roofSprites[i].visible = false;

        this.renderer.render(this.lightStage, { renderTexture: this.lightMap, clear: true, blit: true });
        this.lightMapSprite.visible = true;
        this.lightMapSprite.width = w;
        this.lightMapSprite.height = h;
    }

    reset() {
        this.ambient = { ...DAY };
        this.grade.visible = false;
        this.lightMapSprite.visible = false;
        this.sun = { length: 0, strength: 0 };
        this.sunShadows.hide();
        this.sunShadows.free();
        lights.flashes.length = 0;
        lights.glows.clear();
        this.lamps.clear();
    }
}

/** a muzzle flash's light, a little ahead of the shooter (game.ts) */
export function muzzleFlash(pos: Vec2, dir: Vec2, layer: number) {
    lights.flash({ x: pos.x + dir.x * 2, y: pos.y + dir.y * 2 }, layer, util.random(10, 12), 0xffc870, 0.95, 0.09);
}
