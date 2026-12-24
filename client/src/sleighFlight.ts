import * as PIXI from "pixi.js-legacy";
import type { SleighMsg } from "../../shared/net/sleighMsg.ts";
import { math } from "../../shared/utils/math.ts";
import { DropConfig, DropState, seatPos } from "../../shared/utils/sleighDrop.ts";
import { util } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { AudioManager } from "./audioManager.ts";
import { SEA_TILE, tile } from "./bigPictures.ts";
import type { Camera } from "./camera.ts";
import type { SoundHandle } from "./lib/createJS.ts";
import type { Map } from "./map.ts";
import type { ParticleBarn } from "./objects/particles.ts";
import type { Player, PlayerBarn } from "./objects/player.ts";
import { perfMode } from "./perfMode.ts";
import type { Renderer } from "./renderer.ts";
import type { UiManager } from "./ui/ui.ts";

//
// The flight in, as you see and hear it (what happens is decided in
// server/src/game/sleighDrop.ts). The sleigh and its reindeer fly over the clouds, the
// clouds slide past faster than the land under them, and whoever jumps drops through
// them: smaller and smaller, then hanging under a parachute, down to a puff of snow.
//

/** the world is drawn at 16 pixels to the unit; the pictures have more */
const SLEIGH_SCALE = 16 / 20;
const SOFT_SCALE = 16 / 24;
const SHADOW_SCALE = { sleigh: 16 / 5, deer: 2, chute: 2 };

/** four pairs in front of the sleigh, in its own units */
const TEAM = { pairs: 4, first: 26.5, gap: 9.4, side: 3.5, size: 1.5 };
const GALLOP = 6;

/** where the shadow falls from the height of the sleigh: right and down, like all of them */
const SHADOW = v2.create(19, -14.5);
/** and on the clouds right below it */
const SEA_SHADOW = v2.create(7, -5.6);

/** the clouds are this high. Whoever is lower is under them */
const CLOUDS = 0.7;
/** the piece of sky that repeats, in units */
const SKY = { w: 330, h: 230 };
/** the sea of clouds over the sea (finish_drop.py): one picture that repeats, this many units wide */
/** it stays closed for at least this long after the picture came up */
const SEA_TIME = 2.2;
const SEA = { units: 128, depth: 1.25, hollow: 0x96aedb };

/** everything up here is over the roofs, which are drawn on the layer above both floors */
export const SKY_LAYER = 2;
/** what is in front of what, up there (tree tops go up to 910 or so, supply planes are at 1500) */
const Z = {
    shadow: 1003,
    low: 1004,
    sea: 1005,
    seaShadow: 1006,
    clouds: 1006.5,
    flyer: 1007,
    trail: 1009,
    sleigh: 1011,
    passenger: 1012,
    wisps: 1030,
    wind: 1040,
};
/** after the jump they are still over the side of the sleigh for this long */
const HOP_TIME = 0.42;

const CHUTES = ["red", "blue", "gold", "green", "violet"];
/** the parachute hangs this far up the screen from the one it carries, so one still sees them */
const CHUTE_OFF = 3.9;
const COLLAPSE_TIME = 0.9;

export function sizeInTheAir(player: Player) {
    const grown = DropConfig.size - 1;
    const hop = player.m_netData.m_dropState === DropState.Falling && player.dropTime < HOP_TIME
        ? 0.16 * Math.sin((Math.PI * player.dropTime) / HOP_TIME)
        : 0;
    return 1 + grown * player.dropHeight + hop;
}

export function depthInTheAir(player: Player) {
    if (player.m_netData.m_dropState === DropState.Aboard) return Z.passenger;
    if (player.m_netData.m_dropState === DropState.Falling && player.dropTime < HOP_TIME) return Z.passenger;
    return player.dropHeight > CLOUDS ? Z.flyer : Z.low;
}

function sprite(texture = PIXI.Texture.EMPTY, scale = 1) {
    const s = new PIXI.Sprite(texture);
    s.anchor.set(0.5, 0.5);
    s.scale.set(scale, scale);
    return s;
}

const img = (name: string) => PIXI.Texture.from(`prismfall3d-drop-${name}.img`);

let glowTexture: PIXI.Texture | null = null;
function getGlow() {
    if (!glowTexture) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 64;
        const g = canvas.getContext("2d")!;
        const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
        grad.addColorStop(0, "rgba(255,255,255,1)");
        grad.addColorStop(0.18, "rgba(255,255,255,0.72)");
        grad.addColorStop(0.45, "rgba(255,255,255,0.2)");
        grad.addColorStop(1, "rgba(255,255,255,0)");
        g.fillStyle = grad;
        g.fillRect(0, 0, 64, 64);
        glowTexture = PIXI.Texture.from(canvas);
    }
    return glowTexture;
}

let starTexture: PIXI.Texture | null = null;
/** a four-pointed twinkle, gold at the edge so it shows on snow and white clouds */
function getStar() {
    if (!starTexture) {
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = 48;
        const g = canvas.getContext("2d")!;
        const star = (r: number, waist: number, fill: string) => {
            g.beginPath();
            for (let i = 0; i < 8; i++) {
                const a = (i * Math.PI) / 4;
                const d = i % 2 ? waist : r;
                g.lineTo(24 + Math.cos(a) * d, 24 + Math.sin(a) * d);
            }
            g.closePath();
            g.fillStyle = fill;
            g.fill();
        };
        star(23, 5.6, "#ff9d1c");
        star(17, 4, "#ffd95a");
        star(10, 3, "#fffbe6");
        starTexture = PIXI.Texture.from(canvas);
    }
    return starTexture;
}

let streakTexture: PIXI.Texture | null = null;
/** a gust of wind going past: thin at both ends, soft at the sides */
function getStreak() {
    if (!streakTexture) {
        const canvas = document.createElement("canvas");
        canvas.width = 128;
        canvas.height = 16;
        const g = canvas.getContext("2d")!;
        const image = g.createImageData(128, 16);
        for (let y = 0; y < 16; y++) {
            for (let x = 0; x < 128; x++) {
                const along = Math.sin(Math.PI * (x / 127) ** 1.4);
                const across = Math.exp(-(((y - 7.5) / 3) ** 2) / Math.max(0.15, along));
                const i = (y * 128 + x) * 4;
                image.data[i] = image.data[i + 1] = image.data[i + 2] = 255;
                image.data[i + 3] = 255 * along * across;
            }
        }
        g.putImageData(image, 0, 0);
        streakTexture = PIXI.Texture.from(canvas);
    }
    return streakTexture;
}

interface Deer {
    body: PIXI.Sprite;
    /** one on the ground, one on the clouds */
    shadows: PIXI.Sprite[];
    x: number;
    y: number;
    phase: number;
}

interface Cloud {
    sprite: PIXI.Sprite;
    home: Vec2;
    size: number;
    /** how fast it slides by, next to the land */
    depth: number;
    /** 0: always there, 1: only in the sea of clouds at the start */
    rare: number;
    alpha: number;
}

interface Spark {
    sprite: PIXI.Sprite;
    pos: Vec2;
    vel: Vec2;
    t: number;
    life: number;
    size: number;
}

/** what belongs to somebody in the air: a shadow far below, and later a parachute */
interface Rig {
    shadow: PIXI.Sprite;
    chute: PIXI.Sprite;
    cords: PIXI.Graphics;
    /** seconds since the parachute opened, and since the landing */
    open: number;
    landed: number;
    at: Vec2;
    sway: number;
    seen: boolean;
    state: DropState;
}

export class SleighFlight {
    /** its line and its place on the maps (ui.ts) */
    mapContainer = new PIXI.Container();
    private mapLine = new PIXI.Graphics();
    private mapDashes = { length: -1, flown: -1 };
    private mapIcon = sprite();

    /** the last the server said */
    private msg: SleighMsg | null = null;
    private posOld = v2.create(0, 0);
    private interpTicker = 0;
    visualPos = v2.create(0, 0);
    dir = v2.create(1, 0);
    private heading = 0;
    private speed = 0;
    private time = 0;

    private container = new PIXI.Container();
    private body = sprite(PIXI.Texture.EMPTY, SLEIGH_SCALE);
    private reins = new PIXI.Graphics();
    private bulbs: Array<{ sprite: PIXI.Sprite; phase: number }> = [];
    private shadows = new PIXI.Container();
    private seaShadows = new PIXI.Container();
    private deer: Deer[] = [];

    private clouds = new PIXI.Container();
    private wisps = new PIXI.Container();
    private sky: Cloud[] = [];
    /** the sea of clouds at the start: a picture with gaps in it, and what is behind the gaps */
    private sea: PIXI.TilingSprite | null = null;
    private seaFloor = new PIXI.Sprite(PIXI.Texture.WHITE);
    /** how far they have flown while the sleigh was still waiting: only the clouds know */
    private flown = v2.create(0, 0);
    /** 1 in the sea of clouds at the start, less over land */
    private cover = 1;

    private trail = new PIXI.Container();
    private sparks: Spark[] = [];
    private sparkTicker = 0;

    private rigs: Record<number, Rig> = {};
    private wind = new PIXI.Container();
    private haze = new PIXI.Sprite(PIXI.Texture.WHITE);
    private streaks: Array<{ sprite: PIXI.Sprite; angle: number; t: number; speed: number; length: number }> = [];

    private bells: SoundHandle | null = null;
    private rush: SoundHandle | null = null;
    private soundRetry = 0;
    private rushVolume = 0;
    private built = false;
    /** out of the white at the start: seconds since all the pictures are there */
    private opening = 0;
    private waited = 0;
    /** from the one we follow to the middle of the picture */
    private eye = v2.create(0, 0);
    private eyeSet = false;
    private eyeOf = 0;
    private aloft = false;
    private called = false;

    /** `onJumpTime` is when the first of them can jump */
    constructor(private onJumpTime?: () => void) {
        this.mapContainer.addChild(this.mapLine, this.mapIcon);
        this.mapContainer.visible = false;
        this.haze.visible = false;
        this.seaFloor.tint = SEA.hollow;
    }

    /** somebody can jump off it right now */
    get canJump() {
        return !!this.msg?.canJump;
    }

    get flying() {
        return !!this.msg?.flying;
    }

    get aboard() {
        return this.msg?.aboard ?? 0;
    }

    /** there is a sleigh in the sky */
    get here() {
        return !!this.msg && !this.msg.gone;
    }

    /** 0–1: how far along the part where one can jump it is */
    get progress() {
        const msg = this.msg;
        if (!msg) return 0;
        const way = v2.sub(msg.to, msg.from);
        return math.clamp(v2.dot(v2.sub(this.visualPos, msg.from), way) / Math.max(1, v2.lengthSqr(way)), 0, 1);
    }

    /** the pictures come with the map, so nothing is made before it is needed */
    private build() {
        if (this.built) return;
        this.built = true;
        this.body.texture = img("sleigh");
        this.mapIcon.texture = img("sleigh");
        this.sea = new PIXI.TilingSprite(new PIXI.Texture(tile(SEA_TILE)), 1, 1);
        const below = [this.shadows, this.seaShadows];
        for (const part of below) part.addChild(sprite(img("sleigh-shadow"), SHADOW_SCALE.sleigh));
        for (let i = 0; i < TEAM.pairs * 2; i++) {
            const side = i % 2 ? -1 : 1;
            const x = TEAM.first + Math.floor(i / 2) * TEAM.gap;
            const deer: Deer = {
                body: sprite(img("deer-0"), SOFT_SCALE * TEAM.size),
                shadows: below.map(() => sprite(img("deer-shadow"), SHADOW_SCALE.deer * TEAM.size)),
                x,
                y: side * TEAM.side,
                phase: Math.floor(i / 2) * 2.3 + (i % 2) * 2.7,
            };
            this.deer.push(deer);
            deer.shadows.forEach((s, k) => below[k].addChild(s));
        }

        // two long reins down the middle, and a strap to each reindeer
        const g = this.reins;
        const px = 16;
        const last = TEAM.first + (TEAM.pairs - 1) * TEAM.gap;
        const line = (width: number, color: number) => {
            g.lineStyle({ width: width * px, color, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND });
            for (const side of [-1, 1]) {
                g.moveTo(18.6 * px, -side * 1.7 * px);
                g.quadraticCurveTo(23 * px, -side * 0.75 * px, 27 * px, -side * 0.8 * px);
                g.lineTo((last + 1.2) * px, -side * 0.8 * px);
                for (let k = 0; k < TEAM.pairs; k++) {
                    const x = TEAM.first + k * TEAM.gap;
                    g.moveTo((x - 3.4) * px, -side * 0.8 * px);
                    g.quadraticCurveTo((x - 1.2) * px, -side * 1 * px, (x + 0.8) * px, -side * (TEAM.side - 1) * px);
                }
            }
        };
        line(0.42, 0x3d2014);
        line(0.2, 0xc98a35);
        g.lineStyle(0);
        for (const side of [-1, 1]) {
            for (let k = 0; k < TEAM.pairs; k++) {
                const x = (TEAM.first + k * TEAM.gap - 3.4) * px;
                g.beginFill(0x7a4a10).drawCircle(x, -side * 0.8 * px, 0.46 * px).endFill();
                g.beginFill(0xffc94a).drawCircle(x, -side * 0.8 * px, 0.34 * px).endFill();
                g.beginFill(0xfff3c4).drawCircle(x - 0.1 * px, (-side * 0.8 - 0.1) * px, 0.12 * px).endFill();
            }
        }

        this.container.addChild(this.reins, ...this.deer.map((d) => d.body), this.body);
        // the lights on the rim blink, and the star at the bow glows
        const lamp = (x: number, y: number, tint: number, size: number) => {
            const s = sprite(getGlow(), size);
            s.position.set(x * px, y * px);
            s.tint = tint;
            s.blendMode = PIXI.BLEND_MODES.ADD;
            this.bulbs.push({ sprite: s, phase: Math.random() * 6 });
            this.container.addChild(s);
        };
        const tints = [0xffd27a, 0xff8a6a, 0x8affc0, 0x8ad0ff];
        for (let i = 0; i < 12; i++) lamp(-17 + (i % 6) * 5, i < 6 ? -7.1 : 7.1, tints[i % 4], 0.7);
        lamp(16.9, 0, 0xffe3a0, 1.7);

        const count = perfMode.enabled ? 9 : 26;
        for (let i = 0; i < count; i++) {
            const high = !perfMode.enabled && i >= 21;
            const s = sprite(img(`cloud-${i % 3}`));
            s.rotation = Math.random() * Math.PI * 2;
            (high ? this.wisps : this.clouds).addChild(s);
            // spread evenly: a loose grid, and a bit of luck
            const col = i % 7;
            const row = Math.floor(i / 7);
            this.sky.push({
                sprite: s,
                home: v2.create(
                    ((col + util.random(0.1, 0.9)) / 7) * SKY.w,
                    ((row + util.random(0.1, 0.9)) / 3) * SKY.h,
                ),
                size: high ? util.random(3.4, 4.6) : util.random(2, 3.3),
                depth: high ? util.random(1.8, 2.3) : util.random(1.2, 1.5),
                rare: high ? util.random(0, 0.7) : (i % 21) / 21,
                alpha: 0,
            });
        }
        for (let i = 0; i < 44; i++) {
            const s = sprite(getStreak());
            // white shows over woods and water, blue-grey over snow
            s.tint = i % 3 === 0 ? 0xffffff : 0x6a8dc2;
            this.wind.addChild(s);
            this.streaks.push({
                sprite: s,
                angle: Math.random() * Math.PI * 2,
                t: Math.random(),
                speed: util.random(1.2, 2.4),
                length: util.random(0.14, 0.34),
            });
        }
    }

    receive(msg: SleighMsg) {
        this.posOld = v2.copy(this.msg ? this.msg.pos : msg.pos);
        if (!this.msg) this.visualPos = v2.copy(msg.pos);
        this.interpTicker = 0;
        this.msg = msg;
        this.heading = msg.heading;
        this.dir = v2.create(Math.cos(msg.heading), Math.sin(msg.heading));
    }

    /** before the players: where it is, and everybody's seat on it */
    place(dt: number, camera: Camera, playerBarn: PlayerBarn) {
        this.time += dt;
        const before = this.visualPos;
        if (this.msg) {
            this.interpTicker += dt;
            const t = camera.m_interpEnabled ? math.clamp(this.interpTicker / camera.m_interpInterval, 0, 1) : 1;
            this.visualPos = v2.lerp(t, this.posOld, this.msg.pos);
            const speed = v2.distance(before, this.visualPos) / Math.max(dt, 0.001);
            this.speed = math.lerp(math.clamp(dt * 3, 0, 1), this.speed, speed);
        }
        for (const player of playerBarn.playerPool.m_getPool()) {
            player.dropSeatPos = player.active && this.msg && player.m_netData.m_dropState === DropState.Aboard
                ? seatPos(player.m_netData.m_dropSeat, this.visualPos, this.dir)
                : null;
        }
    }

    /** while they sit on it the picture is of the whole sleigh; after the jump it glides over to them */
    eyeOffset(dt: number, player: Player) {
        if (player.__id !== this.eyeOf) {
            this.eyeOf = player.__id;
            this.eye = v2.create(0, 0);
            this.eyeSet = false;
        }
        if (player.m_netData.m_dropState === DropState.Aboard && this.msg) {
            // (there is more room for the team in front of it sideways than up and down)
            const middle = v2.add(this.visualPos, v2.mul(this.dir, 14 + 9 * Math.abs(this.dir.x)));
            this.eye = v2.sub(middle, player.m_visualPos);
            this.eyeSet = true;
        } else if (this.eyeSet) {
            this.eye = v2.mul(this.eye, Math.exp(-dt * 2.6));
            if (v2.length(this.eye) < 0.05) {
                this.eye = v2.create(0, 0);
                this.eyeSet = false;
            }
        }
        return this.eye;
    }

    /** once a frame, after the camera moved */
    update(
        dt: number,
        camera: Camera,
        map: Map,
        activePlayer: Player,
        playerBarn: PlayerBarn,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        renderer: Renderer,
    ) {
        const height = activePlayer.dropHeight;
        if (!map.mapLoaded) return;
        // (on the other maps nobody is ever in the air)
        if (!this.built && !this.here && !playerBarn.playerPool.m_getPool().some((p) => p.active && p.aloft)) return;
        this.build();
        if (activePlayer.aloft !== this.aloft) {
            // (game.css clears the screen for the flight)
            this.aloft = activePlayer.aloft;
            document.body.classList.toggle("in-the-air", this.aloft);
        }
        if (this.canJump && !this.called && this.opening > SEA_TIME) {
            this.called = true;
            this.onJumpTime?.();
        }
        // the clouds: a closed cover out at sea, gaps over the coast, and a few to the end
        // (and everybody gets to see it, also those who came in late because their pictures did)
        const arriving = this.opening < SEA_TIME && activePlayer.m_netData.m_dropState === DropState.Aboard;
        let cover = 1;
        if (this.msg && this.flying && !arriving) {
            const out = v2.dot(v2.sub(this.visualPos, this.msg.from), this.dir);
            cover = math.clamp(math.remap(out, -46, 26, 1, 0.34), 0.34, 1);
        }
        this.cover = math.lerp(math.clamp(dt * 3, 0, 1), this.cover, cover);

        this.drawSleigh(dt, camera, renderer);
        this.drawSky(dt, camera, height, renderer);
        this.drawSparks(dt, camera, renderer);
        this.drawRigs(dt, camera, map, activePlayer, playerBarn, particleBarn, audioManager, renderer);
        this.drawFall(dt, camera, activePlayer, height, renderer);
        this.drawOpening(dt, camera, height, renderer);
        this.sound(dt, audioManager, activePlayer, height);
    }

    private drawSleigh(dt: number, camera: Camera, renderer: Renderer) {
        const show = this.here;
        this.container.visible = show;
        this.shadows.visible = show;
        this.seaShadows.visible = false;
        if (!show) return;
        renderer.addPIXIObj(this.shadows, SKY_LAYER, Z.shadow, 0);
        renderer.addPIXIObj(this.container, SKY_LAYER, Z.sleigh, 0);
        // riding the air: up and down a little
        const heave = 1 + 0.012 * Math.sin(this.time * 1.7);
        const at = camera.m_pointToScreen(this.visualPos);
        const scale = camera.m_pixels(1) * DropConfig.size * heave;
        this.container.position.set(at.x, at.y);
        this.container.scale.set(scale, scale);
        this.container.rotation = -this.heading;
        // its shadow: on the clouds as long as they are closed, on the island after that
        const closed = this.seaAlpha;
        for (
            const [part, offset, alpha] of [
                [this.shadows, SHADOW, 0.75 * (1 - closed)],
                [this.seaShadows, SEA_SHADOW, 0.7 * closed],
            ] as const
        ) {
            const p = camera.m_pointToScreen(v2.add(this.visualPos, offset));
            part.position.set(p.x, p.y);
            part.scale.set(camera.m_pixels(1), camera.m_pixels(1));
            part.rotation = -this.heading;
            part.alpha = alpha;
            part.visible = alpha > 0.01;
        }
        renderer.addPIXIObj(this.seaShadows, SKY_LAYER, Z.seaShadow, 0);

        for (const deer of this.deer) {
            const beat = this.time * 11 + deer.phase;
            deer.body.texture = img(`deer-${Math.floor(beat) % GALLOP}`);
            const leap = Math.sin((beat / GALLOP) * Math.PI * 2);
            const x = (deer.x + 0.28 * leap) * 16;
            const y = -(deer.y + 0.1 * Math.sin(this.time * 2.3 + deer.phase)) * 16;
            deer.body.position.set(x, y);
            const size = SOFT_SCALE * TEAM.size * (1 + 0.035 * leap);
            deer.body.scale.set(size, size);
            for (const s of deer.shadows) s.position.set(x, y);
        }
        for (const bulb of this.bulbs) {
            bulb.sprite.alpha = 0.42 + 0.34 * Math.sin(this.time * 3.4 + bulb.phase);
        }
    }

    /** the sea of clouds goes from closed (1) to gone (0) at the coast */
    private get seaAlpha() {
        return math.clamp((this.cover - 0.42) / 0.3, 0, 1);
    }

    private drawSea(camera: Camera, down: number, renderer: Renderer) {
        const sea = this.sea!;
        const alpha = this.seaAlpha * math.clamp(1.2 - down * 1.4, 0, 1);
        sea.visible = this.seaFloor.visible = alpha > 0.01;
        if (!sea.visible) return;
        for (const part of [this.seaFloor, sea]) {
            part.width = camera.m_screenWidth;
            part.height = camera.m_screenHeight;
        }
        // (behind the gaps it closes a moment later, so they open first)
        this.seaFloor.alpha = alpha * math.clamp((this.cover - 0.72) / 0.22, 0, 1);
        sea.alpha = alpha;
        const unit = camera.m_scaleToScreen(1) * (1 + down * 1.6);
        const scale = (SEA.units * unit) / Math.max(1, sea.texture.width);
        sea.tileScale.set(scale, scale);
        const size = SEA.units * unit;
        const x = (camera.m_pos.x + this.flown.x) * SEA.depth * unit;
        const y = (camera.m_pos.y + this.flown.y) * SEA.depth * unit;
        sea.tilePosition.set((camera.m_screenWidth / 2 - x) % size, (camera.m_screenHeight / 2 + y) % size);
        renderer.addPIXIObj(this.seaFloor, SKY_LAYER, Z.sea, 0);
        renderer.addPIXIObj(sea, SKY_LAYER, Z.sea, 1);
    }

    private drawSky(dt: number, camera: Camera, height: number, renderer: Renderer) {
        // down through the clouds: they rush up and open
        const down = math.clamp((1 - height) / (1 - CLOUDS), 0, 1);
        const show = height > CLOUDS;
        this.clouds.visible = show;
        this.wisps.visible = show && down < 0.4;
        if (this.here && !this.flying) {
            // still out at sea, but the clouds are going by already
            this.flown = v2.add(this.flown, v2.mul(this.dir, DropConfig.speed * dt));
        } else if (this.here && this.speed < DropConfig.speed) {
            this.flown = v2.add(this.flown, v2.mul(this.dir, (DropConfig.speed - this.speed) * dt));
        }
        if (!show) {
            this.sea!.visible = this.seaFloor.visible = false;
            return;
        }
        this.drawSea(camera, down, renderer);
        renderer.addPIXIObj(this.clouds, SKY_LAYER, Z.clouds, 0);
        renderer.addPIXIObj(this.wisps, SKY_LAYER, Z.wisps, 0);

        const spread = 1 / (1 - 0.72 * down);
        const wrap = (x: number, size: number) => ((x % size) + size * 1.5) % size - size / 2;
        const px = camera.m_pixels(1);
        for (const cloud of this.sky) {
            const high = cloud.sprite.parent === this.wisps;
            const x = wrap(cloud.home.x - (camera.m_pos.x + this.flown.x) * cloud.depth, SKY.w) * spread;
            const y = wrap(cloud.home.y - (camera.m_pos.y + this.flown.y) * cloud.depth, SKY.h) * spread;
            const at = camera.m_pointToScreen(v2.create(camera.m_pos.x + x, camera.m_pos.y + y));
            cloud.sprite.position.set(at.x, at.y);
            const size = px * cloud.size * spread;
            cloud.sprite.scale.set(size, size);
            // (over the closed clouds there is no need for them)
            const there = math.clamp((this.cover - cloud.rare) / 0.12, 0, 1) * (high ? 1 : 1 - this.seaAlpha);
            // (they fade out before they jump back to the other side of the sky)
            const edge = Math.min(
                1,
                (SKY.w / 2 - Math.abs(x) / spread) / 24,
                (SKY.h / 2 - Math.abs(y) / spread) / 24,
            );
            const alpha = high
                ? 0.3 * (1 - down / 0.4)
                : math.clamp(1.25 - down * 1.25, 0, 1) * 0.96;
            cloud.sprite.alpha = Math.max(0, there * edge * alpha);
            cloud.sprite.visible = cloud.sprite.alpha > 0.01;
        }
    }

    /** gold dust off the runners and the hooves */
    private drawSparks(dt: number, camera: Camera, renderer: Renderer) {
        if (this.here && !perfMode.enabled) {
            renderer.addPIXIObj(this.trail, SKY_LAYER, Z.trail, 0);
            this.sparkTicker -= dt;
            const drift = Math.max(0, DropConfig.speed - this.speed);
            while (this.sparkTicker <= 0) {
                this.sparkTicker += 0.016;
                let spark = this.sparks.find((s) => s.t >= s.life);
                if (!spark) {
                    if (this.sparks.length >= 110) break;
                    const s = sprite(getStar());
                    this.trail.addChild(s);
                    spark = { sprite: s, pos: v2.create(0, 0), vel: v2.create(0, 0), t: 0, life: 0, size: 1 };
                    this.sparks.push(spark);
                }
                const hoof = Math.random() < 0.35;
                const deer = util.randomItem(this.deer);
                const x = hoof ? deer.x - 2.5 : util.random(-21, -12);
                const y = hoof ? deer.y + util.random(-1, 1) : (Math.random() < 0.5 ? -1 : 1) * util.random(5.4, 7.6);
                const off = v2.mul(v2.create(x, y), DropConfig.size);
                spark.pos = v2.add(this.visualPos, v2.rotate(off, this.heading));
                spark.vel = v2.add(
                    v2.mul(this.dir, util.random(1, 7) - drift),
                    v2.mul(v2.randomUnit(), util.random(0, 2.4)),
                );
                spark.t = 0;
                spark.life = util.random(0.7, 1.9);
                spark.size = util.random(0.35, 1) * (hoof ? 0.75 : 1);
                spark.sprite.rotation = Math.random() * 1.5;
            }
        }
        if (dt > 0.2) this.sparkTicker = 0;
        for (const spark of this.sparks) {
            spark.t += dt;
            const show = spark.t < spark.life;
            spark.sprite.visible = show;
            if (!show) continue;
            spark.pos = v2.add(spark.pos, v2.mul(spark.vel, dt));
            const at = camera.m_pointToScreen(spark.pos);
            const t = spark.t / spark.life;
            const size = camera.m_pixels(1) * 0.6 * spark.size * Math.min(1, t * 8) * (1 - t * t)
                * (0.75 + 0.25 * Math.sin(this.time * 14 + spark.life * 40));
            spark.sprite.position.set(at.x, at.y);
            spark.sprite.scale.set(size, size);
        }
    }

    private makeRig(playerId: number): Rig {
        const shadow = sprite(img("chute-shadow"));
        const chute = sprite(img(`chute-${CHUTES[playerId % CHUTES.length]}`));
        chute.visible = false;
        return {
            shadow,
            chute,
            cords: new PIXI.Graphics(),
            open: 0,
            landed: -1,
            at: v2.create(0, 0),
            sway: Math.random() * 6,
            seen: true,
            state: DropState.Falling,
        };
    }

    private drawRigs(
        dt: number,
        camera: Camera,
        map: Map,
        activePlayer: Player,
        playerBarn: PlayerBarn,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        renderer: Renderer,
    ) {
        for (const id in this.rigs) this.rigs[id].seen = false;
        const px = camera.m_pixels(1);

        for (const player of playerBarn.playerPool.m_getPool()) {
            if (!player.active) continue;
            const state = player.m_netData.m_dropState;
            let rig = this.rigs[player.__id];
            if (state !== DropState.Falling && state !== DropState.Chute) {
                if (rig) rig.seen = true;
                if (rig && rig.landed < 0) {
                    // down
                    rig.landed = 0;
                    rig.at = v2.copy(player.m_visualPos);
                    if (state === DropState.None && !player.m_netData.m_dead) {
                        this.touchDown(player, player === activePlayer, map, camera, particleBarn, audioManager);
                    }
                }
                continue;
            }
            if (!rig || rig.landed >= 0) {
                if (rig) this.freeRig(player.__id);
                rig = this.rigs[player.__id] = this.makeRig(player.__id);
                rig.state = state;
                // (it was open already when they came into view)
                if (state === DropState.Chute) rig.open = 1;
                else if (player.dropTime < 0.4) this.sfx(audioManager, "drop_jump_01", player, player === activePlayer);
            }
            rig.seen = true;
            const h = player.dropHeight;
            const at = v2.copy(player.m_visualPos);
            rig.at = at;

            // the shadow comes up to meet them
            const far = v2.add(at, v2.mul(SHADOW, h));
            const ground = camera.m_pointToScreen(far);
            const opened = state === DropState.Chute ? math.clamp(player.dropTime / 0.4, 0, 1) : 0;
            const width = math.lerp(opened, 0.42, 1) * (1 + 0.35 * h);
            rig.shadow.position.set(ground.x, ground.y);
            rig.shadow.scale.set(px * SHADOW_SCALE.chute * width, px * SHADOW_SCALE.chute * width);
            rig.shadow.alpha = math.lerp(h, 0.95, 0.4);
            // (from over the clouds one does not see it)
            rig.shadow.visible = activePlayer.dropHeight <= CLOUDS || this.cover < 0.6;
            renderer.addPIXIObj(rig.shadow, SKY_LAYER, Z.shadow, 1);

            if (state === DropState.Chute) {
                if (rig.state === DropState.Falling) {
                    rig.open = 0;
                    this.sfx(audioManager, "chute_open_01", player, player === activePlayer);
                    if (player === activePlayer) camera.m_addShake(at, 0.7);
                }
                rig.open += dt;
                this.drawChute(rig, player, camera, h, renderer);
            }
            rig.state = state;
        }

        for (const key in this.rigs) {
            const id = Number(key);
            const rig = this.rigs[id];
            if (rig.landed >= 0) {
                // the parachute falls over beside them and is gone
                rig.landed += dt;
                const t = math.clamp(rig.landed / COLLAPSE_TIME, 0, 1);
                rig.cords.visible = false;
                const fall = 1 - (1 - t) ** 3;
                const p = camera.m_pointToScreen(v2.add(rig.at, v2.create(1.6 * fall, CHUTE_OFF - 0.6 * fall)));
                rig.chute.position.set(p.x, p.y);
                rig.chute.scale.set(px * SOFT_SCALE * (1 - 0.1 * fall), px * SOFT_SCALE * (1 - 0.66 * fall));
                rig.chute.rotation = 0.5 * fall;
                rig.chute.alpha = 1 - math.clamp((t - 0.45) / 0.55, 0, 1);
                rig.shadow.visible = false;
                if (t >= 1) this.freeRig(id);
            } else if (!rig.seen) {
                this.freeRig(id);
            }
        }
    }

    private drawChute(rig: Rig, player: Player, camera: Camera, h: number, renderer: Renderer) {
        const px = camera.m_pixels(1);
        const lift = sizeInTheAir(player);
        // it snaps open a bit too far, then breathes and swings
        const t = rig.open;
        const snap = t < 0.5 ? math.easeOutElastic(t / 0.5, 0.5) : 1;
        const breathe = 1 + 0.025 * Math.sin(t * 5 + rig.sway);
        const swing = v2.create(0.55 * Math.sin(t * 1.9 + rig.sway), 0.2 * Math.cos(t * 2.6 + rig.sway));
        const at = v2.add(player.m_visualPos, v2.add(v2.create(0, CHUTE_OFF * lift), swing));
        const p = camera.m_pointToScreen(at);
        const size = px * SOFT_SCALE * lift * breathe * Math.max(0.05, snap);
        rig.chute.visible = true;
        rig.chute.position.set(p.x, p.y);
        rig.chute.scale.set(size, size);
        rig.chute.rotation = 0.1 * Math.sin(t * 1.3 + rig.sway);
        const z = depthInTheAir(player);
        renderer.addPIXIObj(rig.chute, SKY_LAYER, z + 0.6, player.__id);

        // the cords, from the rim to the shoulders
        const g = rig.cords;
        g.visible = true;
        g.clear();
        const body = camera.m_pointToScreen(player.m_visualPos);
        const rad = px * 16 * 3 * lift * breathe * Math.max(0.05, snap);
        g.lineStyle(Math.max(1, px * 1.5), 0xf4f7ff, 0.8);
        for (const [a, side] of [[0.25, 1], [0.95, 1], [Math.PI - 0.95, -1], [Math.PI - 0.25, -1]]) {
            g.moveTo(p.x + Math.cos(a) * rad, p.y + Math.sin(a) * rad * 0.8);
            g.lineTo(body.x + side * px * 11 * lift, body.y);
        }
        renderer.addPIXIObj(g, SKY_LAYER, z + 0.5, player.__id);
    }

    private touchDown(
        player: Player,
        mine: boolean,
        map: Map,
        camera: Camera,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
    ) {
        const pos = v2.copy(player.m_visualPos);
        const surface = map.getGroundSurface(pos, 0);
        if (surface.type === "water") {
            for (let i = 0; i < 3; i++) {
                particleBarn.addRippleParticle(v2.add(pos, v2.randomUnit(0.6)), 0, surface.data.rippleColor!);
            }
            audioManager.playGroup("footstep_water", { soundPos: pos, layer: 0, fallOff: 1 });
        } else if (!perfMode.enabled) {
            // a ring of snow thrown up all round
            for (let i = 0; i < 26; i++) {
                const dir = v2.rotate(v2.create(1, 0), (i / 26) * Math.PI * 2 + util.random(-0.2, 0.2));
                const type = i % 3 === 0 ? "sledClod" : i % 3 === 1 ? "sledSpray" : "snowPuff";
                const speed = type === "sledClod" ? util.random(5, 11) : util.random(3, 8);
                particleBarn.addParticle(type, 0, v2.add(pos, v2.mul(dir, 0.6)), v2.mul(dir, speed));
            }
        }
        this.sfx(audioManager, "drop_land_01", player, mine);
        if (mine) camera.m_addShake(pos, 1.1);
    }

    private sfx(audioManager: AudioManager, name: string, player: Player, mine: boolean) {
        audioManager.playSound(name, {
            channel: "sfx",
            soundPos: player.m_visualPos,
            layer: 0,
            fallOff: 1.5,
            volumeScale: mine ? 1 : 0.45,
        });
    }

    /** what it feels like: wind tearing past, and white for a moment in the clouds */
    private drawFall(dt: number, camera: Camera, activePlayer: Player, height: number, renderer: Renderer) {
        const falling = activePlayer.m_netData.m_dropState === DropState.Falling;
        const rushing = falling
            ? math.clamp((activePlayer.dropTime - 0.35) / 0.7, 0, 1)
            : 0;
        this.wind.visible = rushing > 0 && !perfMode.enabled;
        if (this.wind.visible) {
            renderer.addPIXIObj(this.wind, SKY_LAYER, Z.wind, 0);
            const cx = camera.m_screenWidth / 2;
            const cy = camera.m_screenHeight / 2;
            const reach = Math.hypot(cx, cy);
            for (const streak of this.streaks) {
                streak.t += dt * streak.speed;
                if (streak.t > 1) {
                    streak.t = 0;
                    streak.angle = Math.random() * Math.PI * 2;
                }
                // out from the middle, faster and longer the further it gets
                const r = 0.26 + 0.85 * streak.t * streak.t;
                const length = streak.length * (0.35 + streak.t);
                const s = streak.sprite;
                s.position.set(
                    cx + Math.cos(streak.angle) * reach * (r + length / 2),
                    cy + Math.sin(streak.angle) * reach * (r + length / 2),
                );
                s.rotation = streak.angle;
                s.scale.set((reach * length) / 128, (0.35 + 0.75 * streak.t) * (reach / 900));
                s.alpha = rushing * 0.62 * Math.sin(Math.PI * streak.t);
            }
        }
        this.white = falling ? 0.72 * Math.exp(-(((height - CLOUDS - 0.05) / 0.06) ** 2)) : 0;
    }

    /** how white the screen is right now */
    private white = 0;

    /** the picture starts white, and clears once everything in it is there */
    private drawOpening(dt: number, camera: Camera, height: number, renderer: Renderer) {
        const loaded = [this.body.texture, this.deer[0].body.texture, this.sea!.texture].every((t) =>
            t.baseTexture.valid
        );
        this.waited += dt;
        if (loaded || this.waited > 5) this.opening += dt;
        const clearing = this.waited < 8 && height > 0.95 ? 1 - math.smoothstep(this.opening, 0.25, 1.5) : 0;
        const white = Math.max(this.white, clearing);
        this.haze.visible = white > 0.02;
        if (!this.haze.visible) return;
        renderer.addPIXIObj(this.haze, SKY_LAYER, Z.wind, 1);
        this.haze.width = camera.m_screenWidth;
        this.haze.height = camera.m_screenHeight;
        this.haze.alpha = white;
    }

    private sound(dt: number, audioManager: AudioManager, activePlayer: Player, height: number) {
        this.soundRetry -= dt;
        const loop = (name: string) =>
            audioManager.playSound(name, {
                channel: "sfx",
                loop: true,
                startSilent: true,
                ignoreMinAllowable: true,
            });
        // the bells, as long as the sleigh is anywhere near
        const near = this.here
            ? 1 - math.clamp((v2.distance(this.visualPos, activePlayer.m_visualPos) - 20) / 90, 0, 1)
            : 0;
        const state = activePlayer.m_netData.m_dropState;
        const rush = state === DropState.Falling
            ? 0.9
            : state === DropState.Chute
            ? 0.3
            : state === DropState.Aboard
            ? 0.22
            : 0;
        this.rushVolume = math.lerp(math.clamp(dt * 4, 0, 1), this.rushVolume, rush);
        if ((near > 0 || height > 0) && this.soundRetry <= 0) {
            if (near > 0 && (!this.bells || !audioManager.isSoundPlaying(this.bells))) {
                this.soundRetry = 1;
                this.bells = loop("sleigh_bells_01");
            }
            if (height > 0 && (!this.rush || !audioManager.isSoundPlaying(this.rush))) {
                this.soundRetry = 1;
                this.rush = loop("drop_wind_01");
            }
        }
        const set = (handle: SoundHandle | null, volume: number) => {
            if (!handle) return;
            audioManager.updateSound(handle, "sfx", activePlayer.m_visualPos, {
                layer: 0,
                fallOff: 0,
                ignoreMinAllowable: true,
                volumeScale: Math.max(0.001, volume),
            });
        };
        set(this.bells, near * 0.55);
        set(this.rush, this.rushVolume);
        if (near <= 0 && this.bells) {
            this.bells.stop();
            this.bells = null;
        }
        if (height <= 0 && this.rushVolume < 0.02 && this.rush) {
            this.rush.stop();
            this.rush = null;
        }
    }

    /** its line across the island, and where it is now */
    renderMap(ui: UiManager, map: Map) {
        const msg = this.msg;
        const show = this.here && this.built && map.mapLoaded;
        this.mapContainer.visible = show;
        if (!show || !msg) return;
        const from = ui.getMapPosFromWorldPos(msg.from, map);
        const to = ui.getMapPosFromWorldPos(msg.to, map);
        const at = ui.getMapPosFromWorldPos(this.visualPos, map);
        const g = this.mapLine;
        const way = v2.sub(to, from);
        const length = Math.round(v2.length(way));
        const dir = v2.normalizeSafe(way, v2.create(1, 0));
        g.position.set(from.x, from.y);
        g.rotation = Math.atan2(dir.y, dir.x);
        const dash = 7;
        const step = dash * 1.6;
        const flown = Math.ceil(v2.dot(v2.sub(at, from), dir) / step);
        // (the dashes themselves only change when it has passed another one)
        if (this.mapDashes.length !== length || this.mapDashes.flown !== flown) {
            this.mapDashes = { length, flown };
            g.clear();
            for (let i = 0; i * step < length; i++) {
                const past = i < flown;
                for (
                    const [width, color, alpha] of [[4.5, 0x101a2c, past ? 0.2 : 0.65], [2.2, 0xffd257, past ? 0.3 : 1]]
                ) {
                    g.lineStyle({ width, color, alpha, cap: PIXI.LINE_CAP.ROUND });
                    g.moveTo(i * step, 0);
                    g.lineTo(Math.min(i * step + dash, length), 0);
                }
            }
        }
        this.mapIcon.position.set(at.x, at.y);
        const size = 34 / 840;
        this.mapIcon.scale.set(size, size * 1.25);
        this.mapIcon.rotation = -this.heading;
    }

    private freeRig(id: number) {
        const rig = this.rigs[id];
        if (!rig) return;
        rig.shadow.destroy();
        rig.chute.destroy();
        rig.cords.destroy();
        delete this.rigs[id];
    }

    free() {
        for (const id in this.rigs) this.freeRig(Number(id));
        this.bells?.stop();
        this.rush?.stop();
        this.bells = this.rush = null;
        document.body.classList.remove("in-the-air");
        for (
            const part of [
                this.container,
                this.shadows,
                this.seaShadows,
                this.sea,
                this.seaFloor,
                this.clouds,
                this.wisps,
                this.trail,
                this.wind,
                this.haze,
            ]
        ) {
            part?.parent?.removeChild(part);
        }
        this.mapContainer.parent?.removeChild(this.mapContainer);
    }
}
