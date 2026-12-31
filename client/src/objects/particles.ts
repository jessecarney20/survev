import * as PIXI from "pixi.js-legacy";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { SDK } from "../sdk/sdk.ts";
import { Flight, LOOKS } from "./bits.ts";
import { ICE_SHARDS, nameShards } from "./frostArt.ts";

class Range {
    constructor(
        public min: number,
        public max: number,
    ) {}

    getRandom() {
        return util.random(this.min, this.max);
    }
}

function getRangeValue(val: number | Range) {
    if (val instanceof Range) {
        return val.getRandom();
    }
    return val;
}

function getColorValue(val: (() => number) | number) {
    return val instanceof Function ? val() : val;
}

export class Particle {
    active = false;
    ticker = 0;
    def = {} as ParticleDef;
    sprite = new PIXI.Sprite();
    hasParent = false;

    pos!: Vec2;
    vel!: Vec2;
    rot!: number;
    delay!: number;
    life!: number;
    drag!: number;
    rotVel!: number;
    rotDrag!: number;
    scaleUseExp!: boolean;
    scale!: number;
    scaleEnd!: number;
    scaleExp!: number;

    alphaUseExp!: boolean;
    alpha!: number;
    alphaEnd!: number;
    alphaExp!: number;

    alphaIn!: boolean;
    alphaInStart!: number;
    alphaInEnd!: number;

    emitterIdx!: number;
    valueAdjust!: number;

    /** something solid that flies, turns over and lands (bits.ts) */
    flight: Flight | null = null;

    constructor() {
        this.sprite.anchor.set(0.5, 0.5);
        this.sprite.scale.set(1, 1);
        this.sprite.visible = false;
    }

    init(
        renderer: Renderer,
        type: string,
        layer: number,
        pos: Vec2,
        vel: Vec2,
        scale: number,
        rot: number,
        parent: PIXI.Container | null,
        zOrd: number,
        valueAdjust: number,
        solid: boolean,
    ) {
        const def = ParticleDefs[type];
        this.active = true;
        this.ticker = 0;
        if (parent) {
            this.hasParent = true;
            parent.addChild(this.sprite);
        } else {
            this.hasParent = false;
            renderer.addPIXIObj(this.sprite, layer, zOrd);
        }
        this.pos = v2.copy(pos);
        this.vel = v2.copy(vel);
        this.rot = rot;
        this.def = def;
        this.delay = 0;
        this.life = getRangeValue(def.life);
        this.drag = getRangeValue(def.drag);
        this.rotVel = getRangeValue(def.rotVel) * (Math.random() < 0.5 ? -1 : 1);
        this.rotDrag = getRangeValue(def.drag) / 2;
        this.scaleUseExp = def.scale.exp !== undefined;
        this.scale = getRangeValue(def.scale.start) * scale;
        this.scaleEnd = this.scaleUseExp ? 0 : getRangeValue(def.scale.end!) * scale;
        this.scaleExp = this.scaleUseExp ? def.scale.exp! : 0;
        this.alphaUseExp = def.alpha.exp !== undefined;
        this.alpha = getRangeValue(def.alpha.start);
        this.alphaEnd = this.alphaUseExp ? 0 : getRangeValue(def.alpha.end!);
        this.alphaExp = this.alphaUseExp ? def.alpha.exp! : 0;
        this.alphaIn = def.alphaIn !== undefined;
        this.alphaInStart = this.alphaIn ? getRangeValue(def.alphaIn!.start!) : 0;
        this.alphaInEnd = this.alphaIn ? getRangeValue(def.alphaIn!.end!) : 0;
        this.emitterIdx = -1;
        const tex = Array.isArray(def.image)
            ? util.randomItem(def.image)
            : def.image;
        this.sprite.texture = PIXI.Texture.from(tex);
        this.sprite.visible = false;
        this.valueAdjust = def.ignoreValueAdjust ? 1 : valueAdjust;
        this.setColor(getColorValue(def.color ?? 0xffffff));

        if (SDK.disableBloodParticles() && type == "bloodSplat") {
            this.sprite.renderable = false;
        } else {
            this.sprite.renderable = true;
        }

        const look = solid && !parent ? LOOKS[type] : undefined;
        if (!look) return;
        this.flight ??= new Flight();
        if (!this.flight.start(look, scale, this.sprite, renderer, layer)) return;
        if (look.color) this.setColor(look.color());
        // it has to get down, and to lie there for a moment
        this.life = this.life * 1.35 + 0.2;
        this.drag = math.min(this.drag, 3.5);
        this.rotVel = util.random(1.5, 7) * (Math.random() < 0.5 ? 1 : -1);
        this.rotDrag = 0.8;
    }

    free() {
        this.active = false;
        this.sprite.visible = false;
        this.flight?.stop();
    }

    setDelay(delay: number) {
        this.delay = delay;
    }

    setColor(color: number) {
        if (this.valueAdjust < 1) {
            color = util.adjustValue(color, this.valueAdjust);
        }
        this.sprite.tint = color;
    }
}

export interface EmitterOptions {
    pos?: Vec2;
    dir?: Vec2;
    scale?: number;
    layer?: number;
    duration?: number;
    radius?: number;
    rateMult?: number;
    parent?: PIXI.Container | null;
    color?: number | (() => number);
}

export class Emitter {
    active = false;
    enabled!: boolean;
    type!: string;
    pos!: Vec2;
    dir!: Vec2;
    scale!: number;
    layer!: number;
    duration!: number;
    radius!: number;
    ticker!: number;
    nextSpawn!: number;
    spawnCount!: number;
    parent!: PIXI.Container | null;
    alpha!: number;
    rateMult!: number;
    zOrd!: number;
    color?: number | (() => number);

    init(type: string, options = {} as EmitterOptions) {
        const def = EmitterDefs[type];
        this.active = true;
        this.enabled = true;
        this.type = type;
        this.pos = options.pos ? v2.copy(options.pos) : v2.create(0, 0);
        this.dir = options.dir ? v2.copy(options.dir) : v2.create(0, 1);
        this.scale = options.scale !== undefined ? options.scale : 1;
        this.layer = options.layer || 0;
        this.duration = options.duration !== undefined ? options.duration : Number.MAX_VALUE;
        this.radius = options.radius !== undefined ? options.radius : def.radius;
        this.ticker = 0;
        this.nextSpawn = 0;
        this.spawnCount = 0;
        this.parent = options.parent || null;
        this.alpha = 1;
        this.rateMult = options.rateMult !== undefined ? options.rateMult : 1;
        this.color = options.color;
        const partDef = ParticleDefs[def.particle];
        this.zOrd = def.zOrd !== undefined
            ? def.zOrd
            : partDef.zOrd !== undefined
            ? partDef.zOrd
            : 20;
    }

    free() {
        this.active = false;
    }

    stop() {
        this.duration = this.ticker;
    }
}

// ---------------------------------------------------------------------------
// Soft smoke for the snow maps. The stock smoke puff is a flat, hard-edged blob:
// on grass it reads as smoke, on snow as a grey disk. These are billowy puffs
// with soft edges, drawn once at runtime and cached under their own names.
// ---------------------------------------------------------------------------
const SOFT_SMOKE = ["part-smoke-soft-01.img", "part-smoke-soft-02.img"];
/** the splinters of ice are blue already: some paler, some deeper */
const ICE_TINTS = () => [0xffffff, 0xffffff, 0xd9f2ff, 0xb4dcf5][Math.floor(Math.random() * 4)];

let puffsDrawn = false;
export function drawPuffs() {
    if (puffsDrawn || typeof document === "undefined") return;
    puffsDrawn = true;
    nameShards();
    SOFT_SMOKE.forEach((name, k) => {
        const size = 256;
        const canvas = document.createElement("canvas");
        canvas.width = canvas.height = size;
        const g = canvas.getContext("2d")!;
        // a fixed seed per puff, so every match looks the same
        let seed = 7 + k * 101;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        const lump = (x: number, y: number, r: number, a: number) => {
            const grad = g.createRadialGradient(x, y, 0, x, y, r);
            grad.addColorStop(0, `rgba(255,255,255,${a})`);
            grad.addColorStop(0.55, `rgba(255,255,255,${a * 0.55})`);
            grad.addColorStop(1, "rgba(255,255,255,0)");
            g.fillStyle = grad;
            g.fillRect(x - r, y - r, r * 2, r * 2);
        };
        lump(size / 2, size / 2, size * 0.42, 0.5);
        for (let i = 0; i < 9; i++) {
            const a = rand() * Math.PI * 2;
            const d = size * (0.08 + rand() * 0.16);
            lump(
                size / 2 + Math.cos(a) * d,
                size / 2 + Math.sin(a) * d,
                size * (0.16 + rand() * 0.14),
                0.32 + rand() * 0.2,
            );
        }
        PIXI.Texture.addToCache(PIXI.Texture.from(canvas), name);
    });
    // thrown-up snow, lit from the top-left like the map, so it shows on more snow (never turn these)
    for (let v = 1; v <= 2; v++) {
        const puff = document.createElement("canvas");
        puff.width = puff.height = 256;
        const pg = puff.getContext("2d")!;
        let seed = 31 * v;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        const lumps = Array.from({ length: 13 }, () => {
            const a = rand() * Math.PI * 2;
            const d = 14 + rand() * 52;
            return { x: 128 + Math.cos(a) * d, y: 128 + Math.sin(a) * d * 0.9, r: 34 + rand() * 24 };
        });
        // the cloud's own shade first, off to the far side of the light, then its lumps from there to the near one
        const shade = pg.createRadialGradient(142, 144, 10, 142, 144, 108);
        shade.addColorStop(0, "rgba(140,165,208,0.8)");
        shade.addColorStop(0.55, "rgba(150,174,214,0.5)");
        shade.addColorStop(1, "rgba(160,184,220,0)");
        pg.fillStyle = shade;
        pg.fillRect(0, 0, 256, 256);
        lumps.sort((a, b) => b.x + b.y - a.x - a.y);
        for (const { x, y, r } of lumps) {
            const grad = pg.createRadialGradient(x - r * 0.3, y - r * 0.34, 0, x - r * 0.12, y - r * 0.14, r);
            grad.addColorStop(0, "rgba(255,255,255,0.92)");
            grad.addColorStop(0.4, "rgba(250,252,255,0.66)");
            grad.addColorStop(1, "rgba(226,236,250,0)");
            pg.fillStyle = grad;
            pg.fillRect(x - r * 1.2, y - r * 1.2, r * 2.4, r * 2.4);
        }
        PIXI.Texture.addToCache(PIXI.Texture.from(puff), `part-snowpuff-0${v}.img`);
    }
    // a jet of snow thrown outward: it points to the right, dense at the foot, torn at the tip
    // (its shade runs along both edges, so it may be turned any way)
    for (let v = 1; v <= 2; v++) {
        const jet = document.createElement("canvas");
        jet.width = 256;
        jet.height = 96;
        const jg = jet.getContext("2d")!;
        let seed = 977 * v;
        const rand = () => {
            seed = (seed * 16807) % 2147483647;
            return seed / 2147483647;
        };
        const lumps = Array.from({ length: 34 }, (_, i) => {
            const t = i / 33;
            const wide = 25 * (1 - t) ** 0.8 + 2;
            return { x: 24 + t * 216, y: 48 + (rand() - 0.5) * wide * 1.5, r: wide * (0.55 + rand() * 0.4) + 3 };
        });
        for (const [grow, colour, strength] of [[1.5, "118,150,206", 0.42], [1, "255,255,255", 0.85]] as const) {
            for (const { x, y, r } of lumps) {
                const rad = r * grow;
                const grad = jg.createRadialGradient(x, y, 0, x, y, rad);
                grad.addColorStop(0, `rgba(${colour},${strength})`);
                grad.addColorStop(0.5, `rgba(${colour},${strength * 0.6})`);
                grad.addColorStop(1, `rgba(${colour},0)`);
                jg.fillStyle = grad;
                jg.fillRect(x - rad, y - rad, rad * 2, rad * 2);
            }
        }
        PIXI.Texture.addToCache(PIXI.Texture.from(jet), `part-snowjet-0${v}.img`);
    }
    // and a lump of it: a small ball with a lit and a shaded side
    const lump = document.createElement("canvas");
    lump.width = lump.height = 64;
    const lg = lump.getContext("2d")!;
    const ball = lg.createRadialGradient(23, 21, 1, 32, 32, 28);
    ball.addColorStop(0, "rgb(255,255,255)");
    ball.addColorStop(0.45, "rgb(232,241,252)");
    ball.addColorStop(0.85, "rgb(140,168,216)");
    ball.addColorStop(1, "rgb(118,146,198)");
    lg.fillStyle = ball;
    lg.beginPath();
    lg.arc(32, 32, 28, 0, Math.PI * 2);
    lg.fill();
    PIXI.Texture.addToCache(PIXI.Texture.from(lump), "part-snowlump.img");
    // a boot's scratch in the ice: a thin bright line with a dark lower edge, fading at both ends
    const skate = document.createElement("canvas");
    skate.width = 96;
    skate.height = 12;
    const kg = skate.getContext("2d")!;
    for (
        const [y, wide, colour, strength] of [[7.2, 3.4, "18,70,118", 0.5], [5.6, 2.6, "255,255,255", 0.95]] as const
    ) {
        const line = kg.createLinearGradient(0, 0, 96, 0);
        for (const [at, a] of [[0, 0], [0.22, 1], [0.5, 0.8], [0.78, 1], [1, 0]]) {
            line.addColorStop(at, `rgba(${colour},${a * strength})`);
        }
        kg.fillStyle = line;
        kg.fillRect(0, y - wide / 2, 96, wide);
    }
    PIXI.Texture.addToCache(PIXI.Texture.from(skate), "part-skate-01.img");
    // a spark: a white-hot head on a thin orange tail, pointing right
    const spark = document.createElement("canvas");
    spark.width = 96;
    spark.height = 16;
    const hg = spark.getContext("2d")!;
    for (
        const [tall, colour, from] of [[6.5, "255,122,24", 0], [4, "255,190,70", 0.25], [
            2,
            "255,250,225",
            0.55,
        ]] as const
    ) {
        const line = hg.createLinearGradient(96 * from, 0, 96, 0);
        line.addColorStop(0, `rgba(${colour},0)`);
        line.addColorStop(0.75, `rgba(${colour},0.95)`);
        line.addColorStop(1, `rgba(${colour},0.95)`);
        hg.fillStyle = line;
        hg.beginPath();
        hg.moveTo(96 * from, 8);
        hg.quadraticCurveTo(70, 8 - tall, 90, 8 - tall * 0.8);
        hg.arc(89, 8, tall * 0.8, -Math.PI / 2, Math.PI / 2);
        hg.quadraticCurveTo(70, 8 + tall, 96 * from, 8);
        hg.fill();
    }
    PIXI.Texture.addToCache(PIXI.Texture.from(spark), "part-spark-hot-01.img");
    // a husky's paw print, toes to the right: white, so it takes any colour
    const paw = document.createElement("canvas");
    paw.width = paw.height = 64;
    const wg = paw.getContext("2d")!;
    wg.fillStyle = "#fff";
    for (
        const [x, y, rx, ry, turn] of [
            [38, 17, 8.4, 5.2, -0.32],
            [38, 47, 8.4, 5.2, 0.32],
            [52, 25.6, 8.2, 5, -0.1],
            [52, 38.4, 8.2, 5, 0.1],
        ]
    ) {
        wg.beginPath();
        wg.ellipse(x, y, rx, ry, turn, 0, Math.PI * 2);
        wg.fill();
    }
    wg.beginPath();
    wg.moveTo(34, 32);
    wg.bezierCurveTo(33, 22, 23, 17, 15, 19);
    wg.bezierCurveTo(8, 21, 7, 28, 11, 32);
    wg.bezierCurveTo(7, 36, 8, 43, 15, 45);
    wg.bezierCurveTo(23, 47, 33, 42, 34, 32);
    wg.fill();
    PIXI.Texture.addToCache(PIXI.Texture.from(paw), "part-paw-01.img");
    // where one dug: a hollow in the snow, dark on the side of the light and lit on the other
    const hollow = document.createElement("canvas");
    hollow.width = hollow.height = 128;
    const dg = hollow.getContext("2d")!;
    for (
        const [x, y, r, colour, strength] of [
            [68, 68, 50, "255,255,255", 0.95],
            [60, 60, 48, "96,126,176", 0.75],
            [69, 69, 36, "206,222,243", 0.95],
        ] as const
    ) {
        const grad = dg.createRadialGradient(x, y, r * 0.35, x, y, r);
        grad.addColorStop(0, `rgba(${colour},${strength})`);
        grad.addColorStop(0.7, `rgba(${colour},${strength * 0.75})`);
        grad.addColorStop(1, `rgba(${colour},0)`);
        dg.fillStyle = grad;
        dg.fillRect(0, 0, 128, 128);
    }
    PIXI.Texture.addToCache(PIXI.Texture.from(hollow), "part-hollow-01.img");
    // a heart, lit from the top-left
    const heart = document.createElement("canvas");
    heart.width = heart.height = 64;
    const eg = heart.getContext("2d")!;
    const heartShape = () => {
        eg.beginPath();
        eg.moveTo(32, 54);
        eg.bezierCurveTo(8, 38, 6, 24, 10, 17);
        eg.bezierCurveTo(16, 7, 28, 9, 32, 20);
        eg.bezierCurveTo(36, 9, 48, 7, 54, 17);
        eg.bezierCurveTo(58, 24, 56, 38, 32, 54);
    };
    heartShape();
    eg.lineWidth = 7;
    eg.lineJoin = "round";
    eg.strokeStyle = "#fff";
    eg.stroke();
    const red = eg.createLinearGradient(12, 10, 46, 52);
    red.addColorStop(0, "#ff7d92");
    red.addColorStop(0.5, "#ff3d5e");
    red.addColorStop(1, "#c81d44");
    eg.fillStyle = red;
    eg.fill();
    eg.fillStyle = "rgba(255,255,255,0.75)";
    eg.beginPath();
    eg.ellipse(20, 20, 5.5, 3.6, -0.7, 0, Math.PI * 2);
    eg.fill();
    PIXI.Texture.addToCache(PIXI.Texture.from(heart), "part-heart-01.img");
    // and a snore
    const snore = document.createElement("canvas");
    snore.width = snore.height = 64;
    const ng = snore.getContext("2d")!;
    ng.lineJoin = ng.lineCap = "round";
    for (const [wide, colour] of [[15, "rgba(44,66,104,0.85)"], [7.5, "#fff"]] as const) {
        ng.lineWidth = wide;
        ng.strokeStyle = colour;
        ng.beginPath();
        ng.moveTo(17, 17);
        ng.lineTo(46, 17);
        ng.lineTo(18, 47);
        ng.lineTo(47, 47);
        ng.stroke();
    }
    PIXI.Texture.addToCache(PIXI.Texture.from(snore), "part-snore-01.img");
    // firelight on the ground
    const glow = document.createElement("canvas");
    glow.width = glow.height = 128;
    const gg = glow.getContext("2d")!;
    const warm = gg.createRadialGradient(64, 64, 0, 64, 64, 64);
    for (const [at, a] of [[0, 0.95], [0.3, 0.62], [0.6, 0.24], [0.85, 0.05], [1, 0]]) {
        warm.addColorStop(at, `rgba(255,255,255,${a})`);
    }
    gg.fillStyle = warm;
    gg.fillRect(0, 0, 128, 128);
    PIXI.Texture.addToCache(PIXI.Texture.from(glow), "part-glow-01.img");
    // the shockwave ring of an explosion: a bright band that fades in and out
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    const grad = g.createRadialGradient(size / 2, size / 2, size * 0.3, size / 2, size / 2, size * 0.5);
    grad.addColorStop(0, "rgba(255,255,255,0)");
    grad.addColorStop(0.55, "rgba(255,255,255,0.9)");
    grad.addColorStop(0.75, "rgba(255,255,255,0.35)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, size, size);
    PIXI.Texture.addToCache(PIXI.Texture.from(canvas), "part-shockwave-01.img");
    // a meteor: a white-hot core in an orange fireball
    const fire = document.createElement("canvas");
    fire.width = fire.height = 128;
    const fg = fire.getContext("2d")!;
    const fgrad = fg.createRadialGradient(64, 64, 0, 64, 64, 64);
    fgrad.addColorStop(0, "rgba(255,255,255,1)");
    fgrad.addColorStop(0.22, "rgba(255,244,190,1)");
    fgrad.addColorStop(0.45, "rgba(255,170,60,0.95)");
    fgrad.addColorStop(0.72, "rgba(255,80,20,0.5)");
    fgrad.addColorStop(1, "rgba(255,60,10,0)");
    fg.fillStyle = fgrad;
    fg.fillRect(0, 0, 128, 128);
    PIXI.Texture.addToCache(PIXI.Texture.from(fire), "part-meteor-01.img");
    // tongues of flame: white-hot at the foot, orange up the middle, red at the ragged tip
    for (let v = 1; v <= 3; v++) {
        const flame = document.createElement("canvas");
        flame.width = 96;
        flame.height = 144;
        const lg = flame.getContext("2d")!;
        lg.globalCompositeOperation = "lighter";
        for (
            const [size, color, reach] of [[1, "255,70,14", 1], [0.68, "255,140,30", 0.78], [
                0.4,
                "255,226,150",
                0.5,
            ]] as const
        ) {
            for (let i = 0; i <= 14; i++) {
                const t = i / 14;
                const y = 108 - t * 92 * reach;
                const x = 48 + Math.sin(t * 5 + v * 2.1) * 9 * t * (v === 2 ? -1 : 1);
                const r = Math.max(2, 34 * size * (1 - t) ** 0.75 * (0.8 + 0.2 * Math.sin(t * 9 + v)));
                const blob = lg.createRadialGradient(x, y, 0, x, y, r);
                blob.addColorStop(0, `rgba(${color},0.42)`);
                blob.addColorStop(1, `rgba(${color},0)`);
                lg.fillStyle = blob;
                lg.fillRect(0, 0, 96, 144);
            }
        }
        PIXI.Texture.addToCache(PIXI.Texture.from(flame), `part-flame-0${v}.img`);
    }
    // a glint of light on ice: a star with four points
    const glint = document.createElement("canvas");
    glint.width = glint.height = 64;
    const ig = glint.getContext("2d")!;
    const shine = ig.createRadialGradient(32, 32, 0, 32, 32, 20);
    shine.addColorStop(0, "rgba(255,255,255,0.95)");
    shine.addColorStop(0.3, "rgba(190,240,255,0.45)");
    shine.addColorStop(1, "rgba(120,215,255,0)");
    ig.fillStyle = shine;
    ig.fillRect(0, 0, 64, 64);
    ig.fillStyle = "#ffffff";
    ig.beginPath();
    for (let k = 0; k < 8; k++) {
        const r = k % 2 ? 3 : 31;
        ig.lineTo(32 + Math.cos((k * Math.PI) / 4) * r, 32 + Math.sin((k * Math.PI) / 4) * r);
    }
    ig.fill();
    PIXI.Texture.addToCache(PIXI.Texture.from(glint), "part-glint-01.img");
    // a player caught by a Cryo Grenade: a block of ice over the body (two cuts)
    for (let v = 0; v < 2; v++) {
        const ice = document.createElement("canvas");
        ice.width = ice.height = 160;
        const ig = ice.getContext("2d")!;
        ig.translate(80, 80);
        ig.rotate(v * 0.6);
        const sides = 7 + v;
        ig.beginPath();
        for (let k = 0; k < sides; k++) {
            const a = (k / sides) * Math.PI * 2;
            const r = 64 + ((k * 37 + v * 11) % 9);
            if (k === 0) ig.moveTo(Math.cos(a) * r, Math.sin(a) * r);
            else ig.lineTo(Math.cos(a) * r, Math.sin(a) * r);
        }
        ig.closePath();
        const ifill = ig.createLinearGradient(-60, -60, 60, 60);
        ifill.addColorStop(0, "rgba(225,247,255,0.88)");
        ifill.addColorStop(0.5, "rgba(140,215,248,0.74)");
        ifill.addColorStop(1, "rgba(80,175,235,0.86)");
        ig.fillStyle = ifill;
        ig.fill();
        ig.strokeStyle = "rgba(30,95,160,0.95)";
        ig.lineWidth = 6;
        ig.stroke();
        // facets and a highlight
        ig.strokeStyle = "rgba(255,255,255,0.75)";
        ig.lineWidth = 2.5;
        ig.beginPath();
        ig.moveTo(-40, -18);
        ig.lineTo(-6, -44);
        ig.moveTo(-28, 10);
        ig.lineTo(30, -30);
        ig.moveTo(-10, 40);
        ig.lineTo(36, 12);
        ig.stroke();
        PIXI.Texture.addToCache(PIXI.Texture.from(ice), `player-ice-0${v + 1}.img`);
    }
}

export class ParticleBarn {
    particles: Particle[] = [];
    emitters: Emitter[] = [];
    valueAdjust = 1;
    /** the snow maps have real pieces (bits.ts) in place of the flat ones */
    solid = false;

    constructor(public renderer: Renderer) {
        drawPuffs();
        for (let i = 0; i < 256; i++) {
            this.particles[i] = new Particle();
        }
    }

    onMapLoad(map: Map) {
        const { biome } = map.getMapDef();
        this.valueAdjust = biome.valueAdjust;
        this.solid = !!biome.snowFx;
    }

    m_free() {
        for (let i = 0; i < this.particles.length; i++) {
            this.particles[i].flight?.free();
            const sprite = this.particles[i].sprite;
            sprite.parent?.removeChild(sprite);
            sprite.destroy({
                children: true,
            });
        }
    }

    addParticle(
        type: string,
        layer: number,
        pos: Vec2,
        vel: Vec2,
        scale?: number,
        rot?: number,
        parent?: PIXI.Container | null,
        zOrd?: number,
    ) {
        let particle = null;
        for (let i = 0; i < this.particles.length; i++) {
            if (!this.particles[i].active) {
                particle = this.particles[i];
                break;
            }
        }
        if (!particle) {
            particle = new Particle();
            this.particles.push(particle);
        }
        scale = scale !== undefined ? scale : 1;
        rot = ParticleDefs[type].upright ? 0 : rot !== undefined ? rot : Math.random() * Math.PI * 2;
        zOrd = zOrd !== undefined ? zOrd : ParticleDefs[type].zOrd || 20;

        particle.init(
            this.renderer,
            type,
            layer,
            pos,
            vel,
            scale,
            rot,
            parent!,
            zOrd,
            this.valueAdjust,
            this.solid,
        );
        return particle;
    }

    /** the large pieces of something that bursts come from all over it, not from its middle */
    startOf(center: Vec2, extent: Vec2, vel: Vec2) {
        if (!this.solid) return center;
        const way = v2.mul(v2.normalizeSafe(vel, v2.create(1, 0)), 0.7 * Math.random());
        return v2.add(center, v2.create(way.x * extent.x, way.y * extent.y));
    }

    /** and what flies along with them: crumbs, shreds of paper, a cloud of dust */
    addRest(type: string, layer: number, center: Vec2, extent: Vec2) {
        for (const [rest, count] of (this.solid && LOOKS[type]?.rest) || []) {
            for (let i = 0; i < (perfMode.enabled ? count / 3 : count); i++) {
                const vel = v2.randomUnit(rest.endsWith("Dust") ? util.random(1, 5) : util.random(4, 13));
                this.addParticle(rest, layer, this.startOf(center, extent, vel), vel);
            }
        }
    }

    /** a blast clears the air around it: what hangs there (`light` in its def) is swept outward and gone */
    blowAway(pos: Vec2, rad: number) {
        for (const p of this.particles) {
            if (!p.active || !p.def.light) continue;
            const away = v2.sub(p.pos, pos);
            const dist = v2.length(away);
            if (dist > rad) continue;
            p.vel = v2.mul(v2.normalizeSafe(away, v2.create(0, 1)), (rad - dist) * 5 + 4);
            p.life = Math.min(p.life, p.ticker + 0.12);
        }
    }

    addRippleParticle(pos: Vec2, layer: number, color: number) {
        const particle = this.addParticle(
            "waterRipple",
            layer,
            pos,
            v2.create(0, 0),
            1,
            0,
            null,
        );
        particle.setColor(color);
        return particle;
    }

    addEmitter(type: string, options = {} as Partial<EmitterOptions>) {
        let emitter = null;

        for (let i = 0; i < this.emitters.length; i++) {
            if (!this.emitters[i].active) {
                emitter = this.emitters[i];
                break;
            }
        }

        if (!emitter) {
            emitter = new Emitter();
            this.emitters.push(emitter);
        }

        emitter.init(type, options);
        return emitter;
    }

    m_update(dt: number, camera: Camera) {
        // Update emitters
        for (let i = 0; i < this.emitters.length; i++) {
            const e = this.emitters[i];
            if (e.active && e.enabled) {
                e.ticker += dt;
                e.nextSpawn -= dt;
                const def = EmitterDefs[e.type];
                while (e.nextSpawn <= 0 && e.spawnCount < def.maxCount) {
                    const rad = e.scale * e.radius;
                    const pos = v2.add(e.pos, util.randomPointInCircle(rad));
                    const dir = v2.rotate(e.dir, (Math.random() - 0.5) * def.angle);
                    const vel = v2.mul(dir, getRangeValue(def.speed));
                    const rot = getRangeValue(def.rot!);
                    const particle = this.addParticle(
                        def.particle,
                        e.layer,
                        pos,
                        vel,
                        e.scale,
                        rot,
                        e.parent,
                        e.zOrd,
                    );
                    if (e.color !== undefined) {
                        particle.setColor(
                            e.color instanceof Function ? e.color() : e.color,
                        );
                    }
                    particle.emitterIdx = i;
                    let rate = getRangeValue(def.rate);
                    if (def.maxRate) {
                        const w = math.easeInExpo(
                            math.min(1, e.ticker / def.maxElapsed!),
                        );
                        const maxRate = getRangeValue(def.maxRate);
                        rate = math.lerp(w, rate, maxRate);
                    }
                    e.nextSpawn += rate * e.rateMult;
                    e.spawnCount++;
                }
                if (e.ticker >= e.duration) {
                    e.free();
                }
            }
        }

        // Update particles
        for (let i = 0; i < this.particles.length; i++) {
            const p = this.particles[i];
            if (p.active && ((p.ticker += dt), p.ticker >= p.delay)) {
                const t = math.min((p.ticker - p.delay) / p.life, 1);
                p.vel = v2.mul(p.vel, 1 / (1 + dt * p.drag));
                p.pos = v2.add(p.pos, v2.mul(p.vel, dt));
                p.rotVel *= 1 / (1 + dt * p.rotDrag);
                p.rot += p.rotVel * dt;
                if (p.scaleUseExp) {
                    p.scale += dt * p.scaleExp;
                }
                if (p.alphaUseExp) {
                    p.alpha = math.max(p.alpha + dt * p.alphaExp, 0);
                }
                const pos = p.hasParent ? p.pos : camera.m_pointToScreen(p.pos);
                let scale = p.scaleUseExp
                    ? p.scale
                    : math.remap(
                        t,
                        (p.def.scale.lerp as Range)?.min,
                        (p.def.scale.lerp as Range)?.max,
                        p.scale,
                        p.scaleEnd,
                    );
                let alpha = p.alphaUseExp
                    ? p.alpha
                    : math.remap(
                        t,
                        p.def.alpha.lerp!.min,
                        p.def.alpha.lerp!.max,
                        p.alpha,
                        p.alphaEnd,
                    );
                if (p.alphaIn && t < p.def.alphaIn!.lerp!.max) {
                    alpha = math.remap(
                        t,
                        p.def.alphaIn!.lerp!.min,
                        p.def.alphaIn!.lerp!.max,
                        p.alphaInStart,
                        p.alphaInEnd,
                    );
                }

                // @HACK
                if (p.emitterIdx >= 0) {
                    alpha *= this.emitters[p.emitterIdx].alpha;
                }
                if (p.flight?.active) {
                    // it slides a little way when it is down
                    const rub = 1 / (1 + dt * 14 * (1 - Flight.slides(t)));
                    p.vel = v2.mul(p.vel, rub);
                    p.rotVel *= rub;
                    p.flight.draw(t, alpha, p.pos, p.rot, p.sprite, camera);
                    if (t >= 1) p.free();
                    continue;
                }
                if (!p.hasParent) {
                    scale = camera.m_pixels(scale);
                }
                p.sprite.position.set(pos.x, pos.y);
                p.sprite.scale.set(scale, scale);
                p.sprite.rotation = p.rot;
                p.sprite.alpha = alpha;
                p.sprite.visible = true;

                // Die if it's time
                if (t >= 1) {
                    p.free();
                }
            }
        }
    }
}

/** pieces that only the snow maps have (bits.ts); this is what flies while their pictures are on the way */
const piece = (color: number, large = false): ParticleDef => ({
    image: [large ? "part-plate-01.img" : "part-woodchip-01.img"],
    life: large ? new Range(0.9, 1.4) : new Range(0.5, 0.9),
    drag: new Range(1, 4),
    rotVel: new Range(Math.PI, Math.PI * 3),
    scale: {
        start: large ? new Range(0.08, 0.14) : new Range(0.04, 0.08),
        end: large ? new Range(0.06, 0.1) : 0.02,
        lerp: new Range(0, 1),
    },
    alpha: { start: 1, end: 0, lerp: new Range(0.88, 1) },
    color,
});

/** what rises where something burst, under everybody's feet */
const dust = (...colors: number[]): ParticleDef => ({
    image: SOFT_SMOKE,
    zOrd: 9.7,
    life: new Range(0.6, 1.2),
    drag: new Range(2, 4),
    rotVel: new Range(-0.8, 0.8),
    scale: { start: new Range(0.1, 0.16), end: new Range(0.26, 0.42), lerp: new Range(0, 1) },
    alpha: { start: 0.42, end: 0, lerp: new Range(0.15, 1) },
    color: () => util.randomItem(colors),
});

const ParticleDefs: Record<string, ParticleDef> = {
    // --- the snow maps' own (their looks are in bits.ts) ---
    violetChip: piece(0x8a55e6),
    violetBreak: piece(0x8a55e6, true),
    cyanChip: piece(0x8fe6f7),
    cyanBreak: piece(0x8fe6f7, true),
    turquoiseChip: piece(0x5fe0cf),
    turquoiseBreak: piece(0x5fe0cf, true),
    obsidianChip: piece(0x3a3c50),
    obsidianBreak: piece(0x3a3c50, true),
    candyChip: piece(0xe8343f),
    candyBreak: piece(0xe8343f, true),
    ornamentRedChip: piece(0xd8343c),
    ornamentRedBreak: piece(0xd8343c, true),
    ornamentGoldChip: piece(0xf0b93c),
    ornamentGoldBreak: piece(0xf0b93c, true),
    snowmanBreak: piece(0xf4f8ff, true),
    giftRibbon: piece(0xf2bd3a, true),
    woodDust: dust(0xd9c3a6, 0xcab193, 0xe6d6c0),
    stoneDust: dust(0xc9cfda, 0xb9c0cf, 0xdde2ea),
    snowDust: dust(0xffffff, 0xeaf2fb, 0xdce8f5),

    archwayBreak: {
        image: ["part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.2, 0.35),
            end: new Range(0.08, 0.12),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.06, 0.84, util.random(0.46, 0.48)));
        },
    },
    bloodSplat: {
        image: ["part-splat-01.img", "part-splat-02.img", "part-splat-03.img"],
        life: 0.5,
        drag: 1,
        rotVel: 0,
        scale: {
            start: 0.04,
            end: new Range(0.15, 0.2),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0xff0000, 1, util.random(0.45, 0.8)));
        },
    },
    barrelPlank: {
        image: ["part-plank-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(3, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.08, 0.18),
            end: new Range(0.07, 0.17),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.09, 0.8, util.random(0.66, 0.68)));
        },
    },
    barrelChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.01, 0.02, util.random(0.38, 0.41)));
        },
    },
    barrelBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.01, 0.02, util.random(0.38, 0.41)));
        },
    },
    blackChip: {
        image: ["part-woodchip-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0.08, util.random(0.16, 0.18)));
        },
    },
    blueChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.64, 1, util.random(0.83, 0.85)));
        },
    },
    book: {
        image: ["part-book-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(3, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.09, 0.19),
            end: new Range(0.07, 0.17),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.08, 0.42, util.random(0.72, 0.74)));
        },
    },
    bottleBrownChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.02, 0.04),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: 0x783808,
    },
    bottleBrownBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.4, 0.8),
        drag: new Range(1, 4),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.03, 0.06),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.8,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 0x783808,
    },
    bottleBlueChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.02, 0.04),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: 0x4c58,
    },
    bottleWhiteBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.4, 0.8),
        drag: new Range(1, 4),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.03, 0.06),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.75,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 0xffffff,
    },
    bottleWhiteChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.02, 0.04),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.75,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: 0xffffff,
    },
    bottleBlueBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.4, 0.8),
        drag: new Range(1, 4),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.03, 0.06),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.8,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 0x4c58,
    },
    brickChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0.71, util.random(0.32, 0.34)));
        },
    },
    clothBreak: {
        image: ["part-cloth-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.95, 1)));
        },
    },
    clothHit: {
        image: ["part-cloth-01.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.95, 1)));
        },
    },
    depositBoxGreyBreak: {
        image: ["part-plate-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(7, 8),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.15, 0.25),
            end: new Range(0.12, 0.2),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.36, 0.38)));
        },
    },
    depositBoxGoldBreak: {
        image: ["part-plate-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(6, 8),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.2, 0.35),
            end: new Range(0.18, 0.25),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.11, 0.84, util.random(0.64, 0.66)));
        },
    },
    depositBoxSilverBreak: {
        image: ["part-plate-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(6, 8),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.2, 0.35),
            end: new Range(0.18, 0.25),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.68, 0.72)));
        },
    },
    glassChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: 0x80d9ff,
    },
    glassPlank: {
        image: ["part-plank-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.1, 0.2),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0x80d9ff,
    },
    goldChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.11, 0.84, util.random(0.88, 0.9)));
        },
    },
    pinkChip: {
        image: ["part-spark-02.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0.52, util.random(0.98, 1)));
        },
    },
    ltblueChip: {
        image: ["part-spark-02.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.5, 0.65, util.random(0.98, 1)));
        },
    },
    yellowChip: {
        image: ["part-spark-02.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.16, 0.73, util.random(0.98, 1)));
        },
    },
    greenChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.4, 0.18, util.random(0.5, 0.62)));
        },
    },
    greenPlank: {
        image: ["part-plank-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.08, 0.16),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0x3b452f,
    },
    greenhouseBreak: {
        image: ["part-spark-02.img", "part-plate-01.img", "part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.25, 0.55),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.8,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 0x80d9ff,
    },
    hutBreak: {
        image: ["part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.25, 0.55),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.1, 0.81, util.random(0.78, 0.82)));
        },
    },
    leaf: {
        image: ["part-leaf-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.29, 1, util.random(0.5, 0.75)));
        },
    },
    leafSynthetic: {
        image: ["part-leaf-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.44, 0.8, util.random(0.2, 0.3)));
        },
    },
    leafPrickly: {
        image: ["part-leaf-01sv.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.8, 0.85)));
        },
    },
    leafRiver: {
        image: ["part-leaf-02.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.5, 0.75)));
        },
    },
    lockerBreak: {
        image: ["part-plate-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(7, 8),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.15, 0.2),
            end: new Range(0.12, 0.15),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.1, 0.23, util.random(0.51, 0.53)));
        },
    },
    ltgreenChip: {
        image: ["part-woodchip-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.2, 0.42, util.random(0.38, 0.42)));
        },
    },
    outhouseChip: {
        image: ["part-woodchip-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.08, 0.57, util.random(0.4, 0.46)));
        },
    },
    outhouseBreak: {
        image: ["part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.25, 0.55),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.08, 0.79, util.random(0.52, 0.54)));
        },
    },
    outhousePlank: {
        image: ["part-plank-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.1, 0.2),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.08, 0.57, util.random(0.4, 0.46)));
        },
    },
    potChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.06, 0.84, util.random(0.73, 0.77)));
        },
    },
    potBreak: {
        image: ["part-pot-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.06, 0.84, util.random(0.73, 0.77)));
        },
    },
    potatoChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.075, 0.43, util.random(0.48, 0.5)));
        },
    },
    potatoBreak: {
        image: ["part-pumpkin-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.075, 0.43, util.random(0.48, 0.5)));
        },
    },
    tomatoChip_01: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, util.random(0.43, 0.64), 0.7));
        },
    },
    tomatoChip_02: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.26, util.random(0.53, 0.63), 0.55));
        },
    },
    tomatoBreak_01: {
        image: ["part-pumpkin-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, util.random(0.43, 0.64), 0.7));
        },
    },
    tomatoBreak_02: {
        image: ["part-pumpkin-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.26, util.random(0.53, 0.63), 0.55));
        },
    },
    pumpkinChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.07, 1, util.random(0.98, 1)));
        },
    },
    pumpkinBreak: {
        image: ["part-pumpkin-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.08, 1, util.random(0.95, 0.97)));
        },
    },
    squashChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.31, 0.86, util.random(0.35, 0.36)));
        },
    },
    squashBreak: {
        image: ["part-pumpkin-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.31, 0.86, util.random(0.35, 0.36)));
        },
    },
    redChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.98, 1, util.random(0.52, 0.54)));
        },
    },
    redBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.98, 1, util.random(0.52, 0.54)));
        },
    },
    redPlank: {
        image: ["part-plank-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.1, 0.2),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.02, 1, util.random(0.26, 0.28)));
        },
    },
    rockChip: {
        image: ["map-stone-01.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.5, 0.75)));
        },
    },
    rockBreak: {
        image: ["map-stone-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.5, 0.75)));
        },
    },
    rockEyeChip: {
        image: ["map-stone-01.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.03, 0.06),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: 0x292421,
    },
    rockEyeBreak: {
        image: ["map-stone-01.img"],
        life: new Range(0.8, 1),
        drag: new Range(4, 12),
        rotVel: 0,
        scale: {
            start: new Range(0.05, 0.1),
            end: new Range(0.03, 0.06),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0x292421,
    },
    shackBreak: {
        image: ["part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.25, 0.55),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.1, 0.24, util.random(0.38, 0.41)));
        },
    },
    shackGreenBreak: {
        image: ["part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.25, 0.55),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0x577066,
    },
    tanChip: {
        image: ["part-woodchip-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.1, 0.35, util.random(0.48, 0.52)));
        },
    },
    teahouseBreak: {
        image: ["part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.25, 0.55),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.6, 0.31, util.random(0.42, 0.45)));
        },
    },
    teapavilionBreak: {
        image: ["part-panel-01.img"],
        life: new Range(0.5, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.25, 0.55),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0.8, util.random(0.6, 0.62)));
        },
    },
    toiletBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.8, 1),
        drag: new Range(1, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.97, 0, util.random(0.95, 0.97)));
        },
    },
    toiletGoldChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.14, util.random(0.72, 0.86), util.random(0.71, 0.85)));
        },
    },
    toiletGoldBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.8, 1),
        drag: new Range(4, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.14, util.random(0.72, 0.86), util.random(0.71, 0.85)));
        },
    },
    toiletMetalBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.8, 1),
        drag: new Range(4, 5),
        rotVel: 0,
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.01, 0.02, util.random(0.38, 0.41)));
        },
    },
    turkeyFeathersHit: {
        image: ["part-feather-01.img", "part-feather-02.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 10),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.1, 0.2),
            end: new Range(0.08, 0.12),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return 0xffffff;
        },
    },
    turkeyFeathersDeath: {
        image: ["part-feather-01.img", "part-feather-02.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 10),
        rotVel: new Range(0, Math.PI * 3),
        scale: {
            start: new Range(0.15, 0.25),
            end: new Range(0.12, 0.2),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return 0xffffff;
        },
    },
    whiteChip: {
        image: ["part-spark-02.img"],
        life: 0.5,
        drag: new Range(1, 10),
        rotVel: 0,
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.97, 0, util.random(0.95, 0.97)));
        },
    },
    whitePlank: {
        image: ["part-plank-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.1, 0.2),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.97, 0, util.random(0.95, 0.97)));
        },
    },
    windowBreak: {
        image: ["part-spark-02.img"],
        life: new Range(0.4, 0.8),
        drag: new Range(1, 4),
        rotVel: new Range(Math.PI * 1, Math.PI * 6),
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.8,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 8444415,
    },
    woodChip: {
        image: ["part-woodchip-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.04, 0.08),
            end: new Range(0.01, 0.02),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.05, 1, util.random(0.35, 0.45)));
        },
    },
    woodLog: {
        image: ["part-log-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.1, 0.2),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.05, 1, util.random(0.35, 0.45)));
        },
    },
    woodPlank: {
        image: ["part-plank-01.img"],
        life: new Range(1, 1.5),
        drag: new Range(1, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.1, 0.2),
            end: new Range(0.08, 0.18),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.05, 1, util.random(0.25, 0.35)));
        },
    },
    woodShard: {
        image: ["part-spark-02.img"],
        life: new Range(1, 1.5),
        drag: new Range(3, 5),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: new Range(0.06, 0.15),
            end: new Range(0.02, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.05, 1, util.random(0.25, 0.35)));
        },
    },
    "9mm": {
        image: ["part-shell-01.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.0625,
            end: 0.0325,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "9mm_cursed": {
        image: ["part-shell-01.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.0625,
            end: 0.0325,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "762mm": {
        image: ["part-shell-02.img"],
        life: new Range(0.75, 1),
        drag: new Range(1.5, 2.5),
        rotVel: new Range(Math.PI * 2.5, Math.PI * 2.5),
        scale: {
            start: 0.075,
            end: 0.045,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.925, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "556mm": {
        image: ["part-shell-04.img"],
        life: new Range(0.75, 1),
        drag: new Range(1.5, 2.5),
        rotVel: new Range(Math.PI * 2.5, Math.PI * 2.5),
        scale: {
            start: 0.075,
            end: 0.045,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.925, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "12gauge": {
        image: ["part-shell-03.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(1, 2),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.1,
            end: 0.05,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "50AE": {
        image: ["part-shell-01.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.0625,
            end: 0.0325,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "50cal": {
        image: ["part-shell-06.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.0625,
            end: 0.0325,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "308sub": {
        image: ["part-shell-05.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.0625,
            end: 0.0325,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    flare: {
        image: ["part-shell-03.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(1, 2),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.1,
            end: 0.05,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    "45acp": {
        image: ["part-shell-01.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.07,
            end: 0.04,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    potato_ammo: {
        image: ["part-wedge-01.img"],
        life: new Range(0.5, 0.75),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 3, Math.PI * 3),
        scale: {
            start: 0.07,
            end: 0.04,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.95, 1),
        },
        color: 0xffffff,
    },
    bugle_ammo: {
        image: ["part-note-02.img"],
        life: new Range(1.25, 1.3),
        drag: new Range(3, 4),
        rotVel: new Range(Math.PI * 1, Math.PI * 1),
        scale: {
            start: 0.1,
            end: 0.14,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.5, 1),
        },
        color: 0xffda00,
    },
    fragPin: {
        image: ["part-frag-pin-01.img"],
        life: new Range(0.5, 0.5),
        drag: new Range(0.9, 1),
        rotVel: 0,
        scale: {
            start: 0.18,
            end: 0.14,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.5, 1),
        },
        color: 0xffffff,
    },
    fragLever: {
        image: ["part-frag-lever-01.img"],
        life: new Range(0.5, 0.5),
        drag: new Range(0.9, 1),
        rotVel: Math.PI * 9,
        scale: {
            start: 0.18,
            end: 0.14,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.5, 1),
        },
        color: 0xffffff,
    },
    explosionBurst: {
        image: ["part-frag-burst-01.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 1,
            end: 4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.065, 1, util.random(0.98, 0.99)));
        },
    },
    explosionMIRV: {
        image: ["part-frag-burst-01.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 1,
            end: 4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.82, 0.84)));
        },
    },
    explosionSmoke: {
        image: ["part-smoke-01.img"],
        life: new Range(2, 3),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    explosionUSAS: {
        image: ["part-frag-burst-01.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 1,
            end: 4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.08, 1, util.random(0.98, 0.99)));
        },
    },
    explosionRounds: {
        image: ["part-frag-burst-03.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 1,
            end: 4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.08, 0.7, util.random(0.75, 0.8)));
        },
    },
    explosionBomb: {
        image: ["part-frag-burst-02.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 1,
            end: 4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 0xffffff,
    },
    explosionPotato: {
        image: ["part-frag-burst-01.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 1,
            end: 4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 0xad661a,
    },
    explosionPotatoSMG: {
        image: ["part-frag-burst-01.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 1,
            end: 4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.75, 1),
        },
        color: 0xc4a80a,
    },
    airdropSmoke: {
        image: ["part-smoke-02.img", "part-smoke-03.img"],
        zOrd: 499,
        life: new Range(1, 1.5),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.67, 0.72),
            end: new Range(0.55, 0.61),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    airdropCrate01: {
        image: ["part-airdrop-01.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(2, 2.25),
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    airdropCrate01h: {
        image: ["part-airdrop-01h.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(2, 2.25),
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    airdropCrate01x: {
        image: ["part-airdrop-01x.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(2, 2.25),
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    airdropCrate02: {
        image: ["part-airdrop-02.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(0, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    airdropCrate02h: {
        image: ["part-airdrop-02h.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(0, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    airdropCrate02x: {
        image: ["part-airdrop-02x.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(0, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    airdropCrate03: {
        image: ["part-airdrop-03.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(2, 2.25),
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    airdropCrate04: {
        image: ["part-airdrop-04.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(0, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    classShell01a: {
        image: ["part-class-shell-01a.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(2, 2.25),
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    classShell01b: {
        image: ["part-class-shell-01b.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(0, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    classShell02a: {
        image: ["part-class-shell-02a.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(2, 2.25),
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    classShell02b: {
        image: ["part-class-shell-02b.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(0, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    classShell03a: {
        image: ["part-class-shell-03a.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(2, 2.25),
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    classShell03b: {
        image: ["part-class-shell-03b.img"],
        life: new Range(0.85, 1.15),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(0, Math.PI * 2),
        scale: {
            start: 0.5,
            end: 0.4,
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 0xffffff,
    },
    cabinSmoke: {
        image: ["part-smoke-02.img", "part-smoke-03.img"],
        life: new Range(3, 3.25),
        drag: new Range(0.2, 0.22),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.2, 0.25),
            end: new Range(0.6, 0.65),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.7,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 0.7,
            lerp: new Range(0, 0.1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.69, 0.695)));
        },
    },
    // chimney, campfire and crater smoke on the snow maps (soft puffs, see drawPuffs)
    snowSmoke: {
        image: SOFT_SMOKE,
        life: new Range(3.2, 3.6),
        drag: new Range(0.2, 0.22),
        rotVel: new Range(Math.PI * 0.15, Math.PI * 0.3),
        scale: {
            start: new Range(0.24, 0.3),
            end: new Range(0.8, 0.9),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.62,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 0.62,
            lerp: new Range(0, 0.12),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.6, 0.05, util.random(0.58, 0.64)));
        },
    },
    bathhouseSteam: {
        image: ["part-smoke-02.img", "part-smoke-03.img"],
        life: new Range(10, 12),
        drag: new Range(0.04, 0.06),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.2, 0.25),
            end: new Range(0.9, 0.95),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.5,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 0.5,
            lerp: new Range(0, 0.1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.99, 0.995)));
        },
    },
    bunkerBubbles: {
        image: ["player-ripple-01.img"],
        zOrd: 10,
        life: new Range(2.25, 2.5),
        drag: new Range(1.85, 2.15),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.2, 0.25),
            end: new Range(0.65, 0.7),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 0.25,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.95, 1)));
        },
    },
    waterRipple: {
        image: ["player-ripple-01.img"],
        zOrd: 10,
        life: 1.75,
        drag: 0,
        rotVel: 0,
        scale: {
            start: 0.15,
            exp: 0.5,
        },
        alpha: {
            start: 1,
            exp: -1,
        },
        color: 0xb3f0ff,
    },
    leafAutumn: {
        image: [
            "part-leaf-03.img",
            "part-leaf-04.img",
            "part-leaf-05.img",
            "part-leaf-06.img",
        ],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.15),
            end: new Range(0.08, 0.11),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    leafHalloween: {
        image: [
            "part-leaf-03.img",
            "part-leaf-04.img",
            "part-leaf-05.img",
            "part-leaf-06.img",
        ],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.15),
            end: new Range(0.08, 0.11),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.5, 0.55)));
        },
        ignoreValueAdjust: true,
    },
    leafSpring: {
        image: [
            "part-blossom-01.img",
            "part-blossom-02.img",
            "part-blossom-03.img",
            "part-blossom-04.img",
        ],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.15),
            end: new Range(0.08, 0.11),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    leafSummer: {
        image: ["part-leaf-06.img"],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.15),
            end: new Range(0.08, 0.11),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.7, 0.95)));
        },
        ignoreValueAdjust: true,
    },
    leafPotato: {
        image: [
            "part-blossom-01.img",
            "part-blossom-02.img",
            "part-blossom-03.img",
            "part-blossom-04.img",
            "part-potato-02.img",
        ],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.15),
            end: new Range(0.08, 0.11),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    potato: {
        image: ["part-potato-02.img"],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.15),
            end: new Range(0.08, 0.11),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    potato_factions: {
        image: ["part-potato-02.img", "part-tomato-02.img"],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.15),
            end: new Range(0.08, 0.11),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    snow: {
        image: ["part-snow-01.img"],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.07, 0.12),
            end: new Range(0.05, 0.1),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    snowball_impact: {
        image: ["part-snow-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.23),
            end: new Range(0.07, 0.14),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    // Holiday map
    footprint: {
        image: ["part-footprint-01.img"],
        zOrd: 9,
        life: new Range(7, 9),
        drag: new Range(0, 0),
        rotVel: new Range(0, 0),
        scale: { start: 0.32, end: 0.32 },
        alpha: { start: 0.7, end: 0, lerp: new Range(0.6, 0.7) },
        color: 0x7a8ea3,
        ignoreValueAdjust: true,
    },
    // the huskies (husky.ts)
    pawPrint: {
        image: ["part-paw-01.img"],
        zOrd: 9,
        life: new Range(6, 8),
        drag: 0,
        rotVel: 0,
        scale: { start: 0.155, end: 0.155 },
        alpha: { start: 0.72, end: 0, lerp: new Range(0.6, 0.95) },
        color: 0x7287a1,
        ignoreValueAdjust: true,
    },
    dugHole: {
        image: ["part-hollow-01.img"],
        zOrd: 8,
        life: 26,
        drag: 0,
        rotVel: 0,
        upright: true,
        scale: { start: 0.23, end: 0.23 },
        alpha: { start: 0.95, end: 0, lerp: new Range(0.75, 1) },
        ignoreValueAdjust: true,
    },
    dugSnow: {
        image: ["part-snowpuff-01.img", "part-snowpuff-02.img"],
        zOrd: 19,
        life: new Range(0.35, 0.6),
        drag: new Range(2.5, 4),
        rotVel: 0,
        upright: true,
        scale: { start: new Range(0.035, 0.06), end: new Range(0.1, 0.15), lerp: new Range(0, 1) },
        alpha: { start: 0.9, end: 0, lerp: new Range(0.2, 1) },
        ignoreValueAdjust: true,
    },
    dugLump: {
        image: ["part-snowlump.img"],
        zOrd: 19,
        life: new Range(0.35, 0.6),
        drag: new Range(1.2, 2.4),
        rotVel: 0,
        upright: true,
        scale: { start: new Range(0.05, 0.1), end: new Range(0.03, 0.05), lerp: new Range(0.4, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.75, 1) },
        ignoreValueAdjust: true,
    },
    dogBreath: {
        image: SOFT_SMOKE,
        zOrd: 20,
        life: new Range(0.5, 0.8),
        drag: new Range(1.5, 2.5),
        rotVel: new Range(-0.6, 0.6),
        scale: { start: 0.025, end: new Range(0.07, 0.1), lerp: new Range(0, 1) },
        alpha: { start: 0.42, end: 0, lerp: new Range(0, 1) },
        color: 0xc9d8ee,
        ignoreValueAdjust: true,
    },
    dogHeart: {
        image: ["part-heart-01.img"],
        zOrd: 21,
        life: new Range(0.9, 1.3),
        drag: new Range(1.1, 1.6),
        rotVel: 0,
        upright: true,
        scale: { start: new Range(0.1, 0.14), end: new Range(0.17, 0.23), lerp: new Range(0, 0.4) },
        alpha: { start: 1, end: 0, lerp: new Range(0.65, 1) },
        ignoreValueAdjust: true,
    },
    dogSnore: {
        image: ["part-snore-01.img"],
        zOrd: 21,
        life: 2.1,
        drag: 0.25,
        rotVel: new Range(-0.12, 0.12),
        upright: true,
        scale: { start: 0.07, end: new Range(0.16, 0.2), lerp: new Range(0, 1) },
        alpha: { start: 0.95, end: 0, lerp: new Range(0.5, 1) },
        ignoreValueAdjust: true,
    },
    snowPuff: {
        image: SOFT_SMOKE,
        life: new Range(0.4, 0.8),
        drag: new Range(3, 6),
        rotVel: new Range(Math.PI * 0.5, Math.PI),
        scale: {
            start: new Range(0.06, 0.1),
            end: new Range(0.15, 0.24),
            lerp: new Range(0, 1),
        },
        alpha: { start: 0.9, end: 0, lerp: new Range(0, 1) },
        color: 0xf2f6fa,
    },
    // sliding over a frozen pond (player.ts): the boots' scratches, and fine ice flying off them
    skateMark: {
        image: ["part-skate-01.img"],
        zOrd: 9,
        life: new Range(3.6, 4.6),
        drag: 0,
        rotVel: 0,
        scale: { start: 0.21, end: 0.21, lerp: new Range(0, 1) },
        alpha: { start: 0.62, end: 0, lerp: new Range(0.4, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    iceGrit: {
        image: ["part-snowlump.img"],
        upright: true,
        zOrd: 17,
        life: new Range(0.3, 0.6),
        drag: new Range(2.2, 3.6),
        rotVel: 0,
        scale: { start: new Range(0.03, 0.075), end: new Range(0.01, 0.02), lerp: new Range(0.2, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.7, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    // a meteor's burning trail (projectile.ts)
    meteorFlame: {
        image: SOFT_SMOKE,
        life: new Range(0.35, 0.55),
        drag: new Range(0.5, 1),
        rotVel: new Range(Math.PI, Math.PI * 2),
        scale: {
            start: new Range(0.16, 0.22),
            end: new Range(0.32, 0.45),
            lerp: new Range(0, 1),
        },
        alpha: { start: 0.95, end: 0, lerp: new Range(0, 1) },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(util.random(0.03, 0.12), util.random(0.6, 0.9), 1));
        },
        ignoreValueAdjust: true,
    },
    // a supply crate's flare (airdrop.ts): bright red smoke, soft-edged so it reads on snow
    // a Frost Geyser's steam, and the jet when it throws someone (player.ts)
    geyserSteam: {
        image: SOFT_SMOKE,
        zOrd: 20,
        life: new Range(1.4, 2),
        drag: new Range(0.4, 0.7),
        rotVel: new Range(-Math.PI * 0.3, Math.PI * 0.3),
        scale: { start: new Range(0.12, 0.18), end: new Range(0.5, 0.7), lerp: new Range(0, 1) },
        alpha: { start: 0.5, end: 0, lerp: new Range(0.3, 1) },
        alphaIn: { start: 0, end: 0.5, lerp: new Range(0, 0.12) },
        color: function() {
            return [0xf2fbff, 0xdff6ff, 0xc8f0ff][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    // a supply drop lands: the powder rolls out from under it (airdrop.ts), below the crate itself
    supplyPowder: {
        image: SOFT_SMOKE,
        zOrd: 9.4,
        life: new Range(0.8, 1.5),
        drag: new Range(2.2, 3.4),
        rotVel: new Range(-Math.PI * 0.35, Math.PI * 0.35),
        scale: { start: new Range(0.16, 0.26), end: new Range(0.42, 0.66), lerp: new Range(0, 1) },
        alpha: { start: 0.9, end: 0, lerp: new Range(0.1, 1) },
        color: function() {
            return [0xffffff, 0xf1f6fd, 0xd9e5f4, 0xbccde6][Math.floor(Math.random() * 4)];
        },
        ignoreValueAdjust: true,
    },
    // the Cryo Grenade's burst and the frost mist it leaves (explosion.ts)
    cryoBurst: {
        image: ["part-frag-burst-01.img"],
        life: 0.5,
        drag: 0,
        rotVel: 0,
        scale: { start: 1, end: 4, lerp: new Range(0, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.6, 1) },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(util.random(0.52, 0.55), util.random(0.35, 0.55), 1));
        },
    },
    // the cold that trails the Frost Golem (player.ts): low and thin, under the players
    golemFrost: {
        image: SOFT_SMOKE,
        zOrd: 9,
        life: new Range(1.2, 1.8),
        drag: new Range(0.6, 1),
        rotVel: new Range(-Math.PI * 0.3, Math.PI * 0.3),
        scale: { start: new Range(0.25, 0.35), end: new Range(0.7, 0.9), lerp: new Range(0, 1) },
        alpha: { start: 0.28, end: 0, lerp: new Range(0.3, 1) },
        alphaIn: { start: 0, end: 0.28, lerp: new Range(0, 0.15) },
        color: function() {
            return [0xdff6ff, 0xc8eeff][Math.floor(Math.random() * 2)];
        },
        ignoreValueAdjust: true,
    },
    cryoMist: {
        image: SOFT_SMOKE,
        zOrd: 25,
        life: new Range(2.2, 3.2),
        drag: new Range(0.6, 1),
        rotVel: new Range(-Math.PI * 0.3, Math.PI * 0.3),
        scale: { start: new Range(0.4, 0.6), end: new Range(1.3, 1.8), lerp: new Range(0, 1) },
        alpha: { start: 0.55, end: 0, lerp: new Range(0.35, 1) },
        alphaIn: { start: 0, end: 0.55, lerp: new Range(0, 0.1) },
        color: function() {
            return [0xe6f8ff, 0xd2f2ff, 0xbfeaff][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    // chipped off an Ice Wall by a bullet
    iceChip: {
        image: ICE_SHARDS,
        zOrd: 20,
        life: new Range(0.35, 0.6),
        drag: new Range(1, 4),
        rotVel: new Range(-Math.PI * 6, Math.PI * 6),
        scale: { start: new Range(0.08, 0.16), end: 0.03, lerp: new Range(0.3, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.75, 1) },
        color: ICE_TINTS,
        ignoreValueAdjust: true,
    },
    // a player shattering into ice on the snow maps (game.ts, on a kill)
    iceShard: {
        image: ICE_SHARDS,
        zOrd: 20,
        life: new Range(0.7, 1.3),
        drag: new Range(2.5, 4),
        rotVel: new Range(-Math.PI * 3, Math.PI * 3),
        scale: { start: new Range(0.2, 0.42), end: new Range(0.1, 0.2), lerp: new Range(0.45, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.7, 1) },
        color: ICE_TINTS,
        ignoreValueAdjust: true,
    },
    // the Frostmaw: crystals flying in its breath (frostBreath.ts) ...
    frostGlint: {
        image: [...ICE_SHARDS, "part-glint-01.img", "part-glint-01.img", "part-glint-01.img"],
        zOrd: 23,
        life: new Range(0.3, 0.55),
        drag: new Range(1.6, 3),
        rotVel: new Range(-Math.PI * 6, Math.PI * 6),
        scale: { start: new Range(0.09, 0.19), end: 0.04, lerp: new Range(0.4, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.6, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    // ... and those it makes cold (coldLook.ts): frost falling off them, the cloud at their mouth
    frostFlake: {
        image: ICE_SHARDS,
        zOrd: 20,
        life: new Range(0.5, 0.9),
        drag: new Range(1, 2),
        rotVel: new Range(-Math.PI * 3, Math.PI * 3),
        scale: { start: new Range(0.06, 0.12), end: 0.03, lerp: new Range(0.4, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.6, 1) },
        color: ICE_TINTS,
        ignoreValueAdjust: true,
    },
    coldBreath: {
        image: SOFT_SMOKE,
        zOrd: 21,
        life: new Range(0.7, 1),
        drag: new Range(1.2, 2),
        rotVel: new Range(-Math.PI * 0.3, Math.PI * 0.3),
        scale: { start: new Range(0.05, 0.08), end: new Range(0.2, 0.28), lerp: new Range(0, 1) },
        alpha: { start: 0.6, end: 0, lerp: new Range(0.25, 1) },
        alphaIn: { start: 0, end: 0.6, lerp: new Range(0, 0.12) },
        color: 0xdff4ff,
        ignoreValueAdjust: true,
    },
    // somebody freezes solid, and the ice around them bursts
    frostMist: {
        image: SOFT_SMOKE,
        zOrd: 20,
        life: new Range(0.6, 1),
        drag: new Range(2.4, 3.6),
        rotVel: new Range(-Math.PI * 0.5, Math.PI * 0.5),
        scale: { start: new Range(0.12, 0.18), end: new Range(0.38, 0.52), lerp: new Range(0, 1) },
        alpha: { start: 0.8, end: 0, lerp: new Range(0.2, 1) },
        color: function() {
            return [0xe4f8ff, 0xb9e7ff, 0x8ed2fa][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    frostRing: {
        image: ["part-shockwave-01.img"],
        zOrd: 17,
        life: new Range(0.34, 0.38),
        drag: new Range(0, 0),
        rotVel: new Range(0, 0),
        scale: { start: new Range(0.2, 0.22), end: new Range(1.5, 1.6), lerp: new Range(0, 1) },
        alpha: { start: 0.85, end: 0, lerp: new Range(0, 1) },
        color: 0x4fb4ee,
        ignoreValueAdjust: true,
    },
    // (the big ones: they slide a little further, and lie there for a moment)
    iceSplinter: {
        image: ICE_SHARDS,
        zOrd: 21,
        life: new Range(1.3, 2),
        drag: new Range(3, 4.6),
        rotVel: new Range(-Math.PI * 2, Math.PI * 2),
        scale: { start: new Range(0.4, 0.62), end: new Range(0.3, 0.42), lerp: new Range(0, 0.3) },
        alpha: { start: 1, end: 0, lerp: new Range(0.75, 1) },
        color: ICE_TINTS,
        ignoreValueAdjust: true,
    },
    // the Ice Dragon (iceDragon.ts): its breath, the ice in it, and what is left of it at the end
    dragonShard: {
        image: ICE_SHARDS,
        life: new Range(0.4, 0.75),
        drag: new Range(1.8, 3),
        rotVel: new Range(-Math.PI * 4, Math.PI * 4),
        scale: { start: new Range(0.16, 0.34), end: 0.06, lerp: new Range(0.4, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.65, 1) },
        color: ICE_TINTS,
        ignoreValueAdjust: true,
    },
    // snow thrown up by the ton where it comes down (its light must not turn: no rotation)
    dragonDust: {
        image: ["part-snowpuff-01.img", "part-snowpuff-02.img"],
        upright: true,
        zOrd: 21,
        life: new Range(0.9, 1.7),
        drag: new Range(2.2, 3.4),
        rotVel: 0,
        scale: { start: new Range(0.1, 0.17), end: new Range(0.36, 0.6), lerp: new Range(0, 1) },
        alpha: { start: 0.95, end: 0, lerp: new Range(0.25, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    dragonChunk: {
        image: ICE_SHARDS,
        zOrd: 20,
        life: new Range(1.1, 2.2),
        drag: new Range(2.4, 4),
        rotVel: new Range(-Math.PI * 2, Math.PI * 2),
        scale: { start: new Range(0.4, 0.95), end: new Range(0.16, 0.3), lerp: new Range(0.5, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.7, 1) },
        color: ICE_TINTS,
        ignoreValueAdjust: true,
    },
    // the Snowcat (snowcat.ts): the wave at its plough, what the cannon blows out, its two stacks,
    // and the heap of snow one of its balls throws up (explosion.ts). All shaded, so never turned.
    catWave: {
        image: ["part-snowpuff-01.img", "part-snowpuff-02.img"],
        upright: true,
        zOrd: 17,
        life: new Range(0.45, 0.8),
        drag: new Range(2.4, 3.6),
        rotVel: 0,
        scale: { start: new Range(0.1, 0.16), end: new Range(0.2, 0.32), lerp: new Range(0, 1) },
        alpha: { start: 0.95, end: 0, lerp: new Range(0.35, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    catBlast: {
        image: ["part-snowpuff-01.img", "part-snowpuff-02.img"],
        upright: true,
        zOrd: 22,
        life: new Range(0.35, 0.8),
        drag: new Range(4, 7),
        rotVel: 0,
        scale: { start: new Range(0.08, 0.13), end: new Range(0.28, 0.5), lerp: new Range(0, 1) },
        alpha: { start: 0.95, end: 0, lerp: new Range(0.2, 1) },
        color: function() {
            return [0xffffff, 0xeafaff, 0xc9efff][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    catExhaust: {
        image: SOFT_SMOKE,
        zOrd: 21,
        life: new Range(0.8, 1.4),
        drag: new Range(0.6, 1.2),
        rotVel: new Range(-Math.PI * 0.4, Math.PI * 0.4),
        scale: { start: new Range(0.05, 0.08), end: new Range(0.2, 0.32), lerp: new Range(0, 1) },
        alpha: { start: 0.42, end: 0, lerp: new Range(0.05, 1) },
        color: function() {
            return [0x5a606c, 0x474c57, 0x70767f][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    blastSnow: {
        image: ["part-snowpuff-01.img", "part-snowpuff-02.img"],
        upright: true,
        zOrd: 21,
        life: new Range(0.5, 1.15),
        drag: new Range(3, 5),
        rotVel: 0,
        scale: { start: new Range(0.1, 0.18), end: new Range(0.3, 0.55), lerp: new Range(0, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.3, 1) },
        color: function() {
            return [0xffffff, 0xf0f8ff, 0xd6ecfb][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    snowJet: {
        image: ["part-snowjet-01.img", "part-snowjet-02.img"],
        zOrd: 22,
        life: new Range(0.4, 0.62),
        drag: new Range(6, 8),
        rotVel: 0,
        scale: { start: new Range(0.1, 0.16), end: new Range(0.3, 0.46), lerp: new Range(0, 0.7) },
        alpha: { start: 1, end: 0, lerp: new Range(0.35, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    snowLump: {
        image: ["part-snowlump.img"],
        upright: true,
        zOrd: 23,
        life: new Range(0.45, 0.85),
        drag: new Range(1.6, 2.8),
        rotVel: 0,
        // (they fly up, towards the eye, and come down again small)
        scale: { start: new Range(0.16, 0.38), end: new Range(0.05, 0.12), lerp: new Range(0.35, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.85, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    // the Legendary Drop's flare: gold smoke, and sparks of gold rising off the crate
    legendarySmoke: {
        image: SOFT_SMOKE,
        life: new Range(2.4, 2.9),
        drag: new Range(0.15, 0.2),
        rotVel: new Range(Math.PI * 0.2, Math.PI * 0.4),
        scale: {
            start: new Range(0.12, 0.16),
            end: new Range(0.5, 0.65),
            lerp: new Range(0, 1),
        },
        alpha: { start: 0.62, end: 0, lerp: new Range(0.45, 1) },
        alphaIn: { start: 0, end: 0.62, lerp: new Range(0, 0.08) },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(util.random(0.11, 0.13), 0.75, util.random(0.92, 1)));
        },
        ignoreValueAdjust: true,
    },
    legendarySpark: {
        image: ["part-spark-02.img"],
        life: new Range(0.9, 1.6),
        drag: new Range(0.4, 0.8),
        rotVel: new Range(-Math.PI, Math.PI),
        scale: { start: new Range(0.1, 0.18), end: 0.02, lerp: new Range(0, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.5, 1) },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(util.random(0.1, 0.15), util.random(0.35, 0.7), 1));
        },
        ignoreValueAdjust: true,
    },
    // the snowmobiles (vehicle.ts): snow off the track, bits of snow, exhaust, smoke, fire, sparks
    sledSpray: {
        image: SOFT_SMOKE,
        zOrd: 19,
        life: new Range(0.45, 0.85),
        drag: new Range(2.5, 4),
        rotVel: new Range(-Math.PI * 0.5, Math.PI * 0.5),
        scale: { start: new Range(0.08, 0.14), end: new Range(0.24, 0.42), lerp: new Range(0, 1) },
        alpha: { start: 0.85, end: 0, lerp: new Range(0.15, 1) },
        // some of it in its own shade, or it would not show against the snow
        color: function() {
            return [0xffffff, 0xffffff, 0xd3e0f3, 0xaec3e2][Math.floor(Math.random() * 4)];
        },
        ignoreValueAdjust: true,
    },
    sledClod: {
        image: ["part-snow-01.img"],
        zOrd: 19,
        life: new Range(0.35, 0.65),
        drag: new Range(1.5, 3),
        rotVel: new Range(-Math.PI * 3, Math.PI * 3),
        scale: { start: new Range(0.05, 0.12), end: new Range(0.02, 0.04), lerp: new Range(0.3, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.7, 1) },
        color: function() {
            return [0xffffff, 0xd9e6f7, 0xa9bfdf][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    sledExhaust: {
        image: SOFT_SMOKE,
        zOrd: 19,
        life: new Range(0.7, 1.2),
        drag: new Range(0.8, 1.4),
        rotVel: new Range(-Math.PI * 0.4, Math.PI * 0.4),
        scale: { start: new Range(0.04, 0.07), end: new Range(0.16, 0.24), lerp: new Range(0, 1) },
        alpha: { start: 0.32, end: 0, lerp: new Range(0, 1) },
        color: 0x8d96a6,
        ignoreValueAdjust: true,
    },
    sledSmoke: {
        image: SOFT_SMOKE,
        zOrd: 21,
        life: new Range(1.1, 1.9),
        drag: new Range(0.3, 0.6),
        rotVel: new Range(-Math.PI * 0.4, Math.PI * 0.4),
        scale: { start: new Range(0.1, 0.16), end: new Range(0.42, 0.62), lerp: new Range(0, 1) },
        alpha: { start: 0.62, end: 0, lerp: new Range(0.1, 1) },
        color: function() {
            return [0x3a3d46, 0x4b4f5a, 0x2b2d34][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    sledFire: {
        image: ["part-flame-01.img", "part-flame-02.img", "part-flame-03.img"],
        zOrd: 22,
        life: new Range(0.28, 0.55),
        drag: new Range(0.5, 1),
        rotVel: new Range(0, 0.6),
        scale: { start: new Range(0.34, 0.6), end: new Range(0.1, 0.2), lerp: new Range(0.15, 1) },
        alpha: { start: 0.95, end: 0, lerp: new Range(0.35, 1) },
        color: function() {
            return [0xffffff, 0xfff0d0, 0xffd9a0][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    sledEmber: {
        image: ["part-spark-02.img"],
        zOrd: 22,
        life: new Range(0.7, 1.4),
        drag: new Range(0.2, 0.5),
        rotVel: new Range(-Math.PI, Math.PI),
        scale: { start: new Range(0.03, 0.06), end: 0.01, lerp: new Range(0.4, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.5, 1) },
        color: function() {
            return [0xffd070, 0xff9a3a, 0xff6a2a][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    sledSpark: {
        image: ["part-spark-02.img"],
        zOrd: 21,
        life: new Range(0.25, 0.5),
        drag: new Range(1.5, 4),
        rotVel: new Range(-Math.PI * 4, Math.PI * 4),
        scale: { start: new Range(0.05, 0.1), end: 0.01, lerp: new Range(0.2, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.7, 1) },
        color: function() {
            return [0xffe9a0, 0xffc04a, 0xff8a2a][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    // a modelled explosion's extras (blast.ts): sparks racing out, burning bits with smoke behind
    // them, and the light of the fire on the ground
    blastSpark: {
        image: ["part-spark-hot-01.img"],
        zOrd: 23,
        life: new Range(0.22, 0.55),
        drag: new Range(3, 6),
        rotVel: 0,
        scale: { start: new Range(0.16, 0.34), end: 0.04, lerp: new Range(0.1, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.6, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    blastTrail: {
        image: SOFT_SMOKE,
        zOrd: 22,
        life: new Range(0.45, 0.85),
        drag: 1,
        rotVel: new Range(-Math.PI * 0.4, Math.PI * 0.4),
        scale: { start: new Range(0.07, 0.1), end: new Range(0.16, 0.24), lerp: new Range(0, 1) },
        alpha: { start: 0.42, end: 0, lerp: new Range(0.1, 1) },
        color: function() {
            return [0x5a5658, 0x6d696c, 0x4a4749][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    blastFlame: {
        image: ["part-flame-01.img", "part-flame-02.img", "part-flame-03.img"],
        zOrd: 23,
        life: new Range(0.1, 0.2),
        drag: 1,
        rotVel: new Range(0, 2),
        scale: { start: new Range(0.13, 0.2), end: 0.03, lerp: new Range(0, 1) },
        alpha: { start: 1, end: 0, lerp: new Range(0.4, 1) },
        color: 0xffffff,
        ignoreValueAdjust: true,
    },
    blastGlow: {
        image: ["part-glow-01.img"],
        zOrd: 9,
        life: 0.55,
        drag: 0,
        rotVel: 0,
        // (128 pixels: 8 units across at scale 1)
        scale: { start: 0.2, end: 0.34, lerp: new Range(0, 0.3) },
        alpha: { start: 0.85, end: 0, lerp: new Range(0.15, 1) },
        color: 0xff8a2a,
        ignoreValueAdjust: true,
    },
    // the smoke a meteor leaves across the sky (projectile.ts)
    meteorSmoke: {
        image: SOFT_SMOKE,
        light: true,
        zOrd: 1000,
        life: new Range(0.7, 1.2),
        drag: 0,
        rotVel: new Range(-Math.PI * 0.3, Math.PI * 0.3),
        scale: { start: new Range(0.12, 0.18), end: new Range(0.32, 0.48), lerp: new Range(0, 1) },
        alpha: { start: 0.26, end: 0, lerp: new Range(0, 1) },
        color: function() {
            return [0x7d797c, 0x959195, 0x68656a][Math.floor(Math.random() * 3)];
        },
        ignoreValueAdjust: true,
    },
    flareSmoke: {
        image: SOFT_SMOKE,
        life: new Range(2.4, 2.9),
        drag: new Range(0.15, 0.2),
        rotVel: new Range(Math.PI * 0.2, Math.PI * 0.4),
        scale: {
            start: new Range(0.12, 0.16),
            end: new Range(0.5, 0.65),
            lerp: new Range(0, 1),
        },
        alpha: { start: 0.62, end: 0, lerp: new Range(0.45, 1) },
        alphaIn: { start: 0, end: 0.62, lerp: new Range(0, 0.08) },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(util.random(0.98, 1.02) % 1, 0.78, util.random(0.86, 0.95)));
        },
        ignoreValueAdjust: true,
    },
    // an explosion's shockwave: a ring of snow and dust racing outward (explosion.ts)
    explosionShockwave: {
        image: ["part-shockwave-01.img"],
        life: new Range(0.32, 0.36),
        drag: new Range(0, 0),
        rotVel: new Range(0, 0),
        scale: {
            start: new Range(0.25, 0.3),
            end: new Range(2.6, 2.9),
            lerp: new Range(0, 1),
        },
        alpha: { start: 0.6, end: 0, lerp: new Range(0, 1) },
        // slate: a ring of kicked-up snow and dust that reads on bright ground
        color: 0x5b6474,
        ignoreValueAdjust: true,
    },
    // a blizzard's driving snow (blizzard.ts): fast, wind-blown, short-lived
    blizzardFlake: {
        image: ["part-snow-01.img"],
        life: new Range(1.1, 1.7),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.5, Math.PI),
        scale: {
            start: new Range(0.06, 0.15),
            end: new Range(0.05, 0.12),
            lerp: new Range(0, 1),
        },
        alpha: { start: 0.95, end: 0, lerp: new Range(0.75, 1) },
        alphaIn: { start: 0, end: 0.95, lerp: new Range(0, 0.08) },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.58, util.random(0, 0.06), util.random(0.94, 1)));
        },
        ignoreValueAdjust: true,
    },
    snowHoliday: {
        image: ["part-snow-01.img"],
        life: new Range(10, 15),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.05, 0.16),
            end: new Range(0.04, 0.12),
            lerp: new Range(0, 1),
        },
        alpha: { start: 1, end: 0, lerp: new Range(0.9, 1) },
        alphaIn: { start: 0, end: 1, lerp: new Range(0, 0.05) },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.58, util.random(0, 0.08), util.random(0.92, 1)));
        },
        ignoreValueAdjust: true,
    },
    giftBreak: {
        image: ["part-sparkle-01.img", "part-woodchip-01.img"],
        life: new Range(0.8, 1.4),
        drag: new Range(2, 4),
        rotVel: new Range(Math.PI * 1, Math.PI * 3),
        scale: {
            start: new Range(0.08, 0.16),
            end: new Range(0.02, 0.05),
            lerp: new Range(0, 1),
        },
        alpha: { start: 1, end: 0, lerp: new Range(0.6, 1) },
        color: function() {
            const cols = [0xffd34d, 0xff5a4e, 0x7dff8a, 0x5ad1ff, 0xffffff];
            return cols[Math.floor(Math.random() * cols.length)];
        },
        ignoreValueAdjust: true,
    },
    potato_impact: {
        image: ["part-potato-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.23),
            end: new Range(0.07, 0.14),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    potato_smg_impact: {
        image: ["part-potato-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.23),
            end: new Range(0.07, 0.14),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: 16770437,
    },
    coconut_impact: {
        image: ["part-coconut-01.img", "part-coconut-02.img", "part-coconut-03.img"],
        life: new Range(0.5, 1),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.23),
            end: new Range(0.07, 0.14),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },
    tomato_impact: {
        image: ["part-tomato-01.img"],
        life: new Range(0.5, 1),
        drag: new Range(0, 0),
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.13, 0.23),
            end: new Range(0.07, 0.14),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.9, 1),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 0, util.random(0.9, 0.95)));
        },
    },

    //
    // Healing Particles
    //

    heal_basic: {
        image: ["part-heal-basic.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: 0,
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },

    // Pass 1

    heal_heart: {
        image: ["part-heal-heart.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: 0,
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    heal_moon: {
        image: ["part-heal-moon.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    heal_tomoe: {
        image: ["part-heal-tomoe.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: new Range(Math.PI * 0.5, Math.PI * 1),
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },

    // Pass 2

    heal_diamond: {
        image: ["part-heal-diamond.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: 0,
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    heal_ankh: {
        image: ["part-heal-ankh.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: new Range(Math.PI * 0.5, Math.PI * 1),
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    heal_menacing: {
        image: ["part-heal-menacing.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: 0,
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },

    //
    // Boost Particles
    //

    boost_basic: {
        image: ["part-boost-basic.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },

    // Pass 1

    boost_star: {
        image: ["part-boost-star.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    boost_naturalize: {
        image: ["part-boost-naturalize.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.35, Math.PI * 0.7),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    boost_shuriken: {
        image: ["part-boost-shuriken.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 1, Math.PI * 2),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },

    // Pass 2

    boost_club: {
        image: ["part-boost-club.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    boost_lightning: {
        image: ["part-boost-lightning.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    boost_hermes: {
        image: ["part-boost-hermes.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    boost_gearshift_01: {
        image: ["part-boost-gearshift-01.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: 0,
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    boost_gearshift_02: {
        image: ["part-boost-gearshift-02.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI, Math.PI * 2),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.3, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },

    revive_basic: {
        image: ["part-heal-basic.img"],
        life: new Range(0.75, 1),
        drag: 0.25,
        rotVel: 0,
        scale: {
            start: new Range(0.1, 0.12),
            end: new Range(0.05, 0.07),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.83, 1, util.random(0.7, 1)));
        },
        ignoreValueAdjust: true,
    },
    leafStim: {
        image: [
            "part-blossom-01.img",
            "part-blossom-02.img",
            "part-blossom-03.img",
            "part-blossom-04.img",
        ],
        life: new Range(4, 5),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.37, 1, util.random(0.95, 1)));
        },
    },
    takedownStim: {
        image: ["part-takedown-01.img"],
        life: new Range(4, 5),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: 13107200,
    },
    inspireStim: {
        image: ["part-note-01.img"],
        life: new Range(4, 5),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            return util.rgbToInt(util.hsvToRgb(0.13, 1, util.random(0.98, 1)));
        },
    },
    xp_common: {
        image: ["part-boost-basic.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            if (Math.random() > 0.5) {
                return util.rgbToInt(util.hsvToRgb(0.12, 0.97, util.random(0.95, 1)));
            }
            return util.rgbToInt(util.hsvToRgb(0.16, 1, util.random(0.95, 1)));
        },
        ignoreValueAdjust: true,
    },
    xp_rare: {
        image: ["part-boost-basic.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            if (Math.random() > 0.5) {
                return util.rgbToInt(util.hsvToRgb(0.05, 0.94, util.random(0.85, 0.88)));
            }
            return util.rgbToInt(util.hsvToRgb(0.06, 0.95, util.random(0.95, 1)));
        },
        ignoreValueAdjust: true,
    },
    xp_mythic: {
        image: ["part-boost-basic.img"],
        life: new Range(0.75, 1),
        drag: 0,
        rotVel: new Range(Math.PI * 0.25, Math.PI * 0.5),
        scale: {
            start: new Range(0.12, 0.14),
            end: new Range(0.06, 0.08),
            lerp: new Range(0, 1),
        },
        alpha: {
            start: 1,
            end: 0,
            lerp: new Range(0.7, 1),
        },
        alphaIn: {
            start: 0,
            end: 1,
            lerp: new Range(0, 0.05),
        },
        color: function() {
            if (Math.random() > 0.5) {
                return util.rgbToInt(util.hsvToRgb(0, 0.96, util.random(0.91, 0.94)));
            }
            return util.rgbToInt(util.hsvToRgb(0.03, 0.95, util.random(0.92, 0.95)));
        },
        ignoreValueAdjust: true,
    },
};
const EmitterDefs: Record<string, EmitterDef> = {
    smoke_barrel: {
        particle: "explosionSmoke",
        rate: new Range(0.2, 0.3),
        radius: 0,
        speed: new Range(2, 3),
        angle: Math.PI * 0.1,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    cabin_smoke_parent: {
        particle: "cabinSmoke",
        rate: new Range(0.72, 0.83),
        radius: 0,
        speed: new Range(64, 96),
        angle: Math.PI * 0.1,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    campfire_smoke: {
        particle: "cabinSmoke",
        rate: new Range(2, 4),
        radius: 0,
        speed: new Range(1, 1.5),
        angle: Math.PI * 0.1,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    // the same, with soft puffs that read as smoke on snow
    snow_chimney_smoke: {
        particle: "snowSmoke",
        rate: new Range(0.72, 0.83),
        radius: 0,
        speed: new Range(64, 96),
        angle: Math.PI * 0.1,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    snow_campfire_smoke: {
        particle: "snowSmoke",
        rate: new Range(0.9, 1.3),
        radius: 0,
        speed: new Range(2.2, 3),
        angle: Math.PI * 0.1,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    bathhouse_steam: {
        particle: "bathhouseSteam",
        rate: new Range(2, 3),
        radius: 1,
        speed: new Range(1.5, 2),
        angle: Math.PI * 0.1,
        maxCount: Number.MAX_VALUE,
    },
    bunker_bubbles_01: {
        particle: "bunkerBubbles",
        rate: new Range(0.3, 0.325),
        radius: 0,
        speed: new Range(1.6, 1.8),
        angle: Math.PI * -2.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    bunker_bubbles_02: {
        particle: "bunkerBubbles",
        rate: new Range(0.4, 0.425),
        radius: 0,
        speed: new Range(1.6, 1.8),
        angle: Math.PI * -2.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    falling_leaf: {
        particle: "leafAutumn",
        rate: new Range(0.08, 0.12),
        radius: 120,
        speed: new Range(2, 3),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_leaf_halloween: {
        particle: "leafHalloween",
        rate: new Range(0.08, 0.12),
        radius: 120,
        speed: new Range(2, 3),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_leaf_spring: {
        particle: "leafSpring",
        rate: new Range(0.1, 0.14),
        radius: 120,
        speed: new Range(2, 3),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_leaf_summer: {
        particle: "leafSummer",
        rate: new Range(0.18, 0.24),
        radius: 120,
        speed: new Range(1.4, 2.4),
        angle: Math.PI * 0.2,
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_leaf_potato: {
        particle: "leafPotato",
        rate: new Range(0.1, 0.14),
        radius: 120,
        speed: new Range(2, 3),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_potato: {
        particle: "potato",
        rate: new Range(0.2, 0.24),
        radius: 120,
        speed: new Range(2, 3),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_pvt: {
        particle: "potato_factions",
        rate: new Range(0.2, 0.24),
        radius: 120,
        speed: new Range(2, 3),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_snow_fast: {
        particle: "snow",
        rate: new Range(0.12, 0.17),
        maxRate: new Range(0.05, 0.07),
        maxElapsed: 240,
        radius: 70,
        speed: new Range(1, 1.5),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_snow_holiday: {
        particle: "snowHoliday",
        rate: new Range(0.06, 0.09),
        maxRate: new Range(0.03, 0.045),
        maxElapsed: 240,
        radius: 70,
        speed: new Range(0.8, 1.8),
        angle: Math.PI * 0.25,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    // a meteor's trail (projectile.ts)
    meteor_trail: {
        particle: "meteorFlame",
        rate: new Range(0.012, 0.018),
        radius: 0.25,
        speed: new Range(0.5, 1.5),
        angle: Math.PI,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 998,
    },
    // the same without the flames, behind the modelled one
    meteor_smoke: {
        particle: "meteorSmoke",
        rate: new Range(0.012, 0.018),
        radius: 0.25,
        speed: new Range(0.5, 1.5),
        angle: Math.PI,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 998,
    },
    // the flare by a landed supply crate (airdrop.ts)
    geyser_steam: {
        particle: "geyserSteam",
        rate: new Range(0.25, 0.4),
        radius: 0.8,
        speed: new Range(0.6, 1.4),
        angle: Math.PI,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    legendary_flare: {
        particle: "legendarySmoke",
        rate: new Range(0.15, 0.2),
        radius: 0.2,
        speed: new Range(2.8, 3.6),
        angle: Math.PI * 0.12,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    legendary_sparks: {
        particle: "legendarySpark",
        rate: new Range(0.04, 0.07),
        radius: 2.4,
        speed: new Range(1.5, 3.2),
        angle: Math.PI,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    airdrop_flare: {
        particle: "flareSmoke",
        rate: new Range(0.15, 0.2),
        radius: 0.2,
        speed: new Range(2.8, 3.6),
        angle: Math.PI * 0.12,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    // the blizzard (blizzard.ts sets the spawn rate from the storm's strength)
    blizzard_snow: {
        particle: "blizzardFlake",
        rate: new Range(0.004, 0.006),
        radius: 60,
        speed: new Range(30, 44),
        angle: Math.PI * 0.12,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },
    falling_snow_slow: {
        particle: "snow",
        rate: new Range(0.08, 0.12),
        radius: 70,
        speed: new Range(1, 1.5),
        angle: Math.PI * 0.2,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
        zOrd: 999,
    },

    // Healing Particles

    heal_basic: {
        particle: "heal_basic",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    heal_heart: {
        particle: "heal_heart",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    heal_moon: {
        particle: "heal_moon",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    heal_tomoe: {
        particle: "heal_tomoe",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    heal_diamond: {
        particle: "heal_diamond",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    heal_ankh: {
        particle: "heal_ankh",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    heal_menacing: {
        particle: "heal_menacing",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },

    // Boost Particles

    boost_basic: {
        particle: "boost_basic",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    boost_star: {
        particle: "boost_star",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    boost_naturalize: {
        particle: "boost_naturalize",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    boost_shuriken: {
        particle: "boost_shuriken",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    boost_club: {
        particle: "boost_club",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    boost_lightning: {
        particle: "boost_lightning",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    boost_hermes: {
        particle: "boost_hermes",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    boost_gearshift_01: {
        particle: "boost_gearshift_01",
        rate: new Range(0.99, 1),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: -(Math.PI * 0.25),
        maxCount: Number.MAX_VALUE,
    },
    boost_gearshift_02: {
        particle: "boost_gearshift_02",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: new Range(0, Math.PI * 2),
        maxCount: Number.MAX_VALUE,
    },
    revive_basic: {
        particle: "revive_basic",
        rate: new Range(0.5, 0.55),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    windwalk: {
        particle: "leafStim",
        rate: new Range(0.1, 0.12),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    takedown: {
        particle: "takedownStim",
        rate: new Range(0.1, 0.12),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    inspire: {
        particle: "inspireStim",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    xp_common: {
        particle: "xp_common",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    xp_rare: {
        particle: "xp_rare",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
    xp_mythic: {
        particle: "xp_mythic",
        rate: new Range(0.3, 0.35),
        radius: 1.5,
        speed: new Range(1, 1.5),
        angle: 0,
        rot: 0,
        maxCount: Number.MAX_VALUE,
    },
};

export interface ParticleDef {
    image: string[];
    zOrd?: number;
    life: RangeNumber;
    drag: RangeNumber;
    rotVel: RangeNumber;
    scale: {
        start: RangeNumber;
        end?: RangeNumber;
        lerp?: RangeNumber;
        exp?: number;
    };
    alpha: {
        start: number;
        end?: number;
        lerp?: Range;
        exp?: number;
    };
    alphaIn?: {
        start: number;
        end?: number;
        lerp?: Range;
        exp?: number;
    };
    color?: number | (() => number);
    ignoreValueAdjust?: boolean;
    /** a picture lit from the top-left like the map: it is never turned */
    upright?: boolean;
    /** hangs in the air: a blast sweeps it away (ParticleBarn.blowAway) */
    light?: boolean;
}
type RangeNumber = Range | number;

export interface EmitterDef {
    particle: string;
    rate: Range;
    radius: number;
    speed: Range;
    angle: number;
    rot?: RangeNumber;
    maxCount: number;
    maxRate?: Range;
    maxElapsed?: number;
    zOrd?: number;
}
