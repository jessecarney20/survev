import * as PIXI from "pixi.js-legacy";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import { bigPicture } from "../bigPictures.ts";
import type { Camera } from "../camera.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { BITS } from "./bitSheet.ts";

//
// What flies when something is hit or bursts, on the snow maps: boards, splinters, twigs, stones,
// torn gift paper. Each was modelled in 3D and turned over once in the light
// (client/art/prismfall3d/bits.py), so it tumbles through the air, throws a shadow, lands and stays
// there for a moment. The other maps keep the flat drawings of the particles.
//

type Kind = keyof typeof BITS;

export interface Look {
    kinds: Kind[];
    /** how wide a piece of the first kind is, in units */
    size: [number, number];
    /** instead of the color of the flat one */
    color?: () => number;
    /** how high they fly, in units */
    high?: number;
    /** what flies along with them when something bursts, and how much of it: other particles */
    rest?: [string, number][];
}

const between = ([low, high]: [number, number]) => util.random(low, high);
const shade = (hue: number, saturation: number, value: [number, number]) => () =>
    util.rgbToInt(util.hsvToRgb(hue, saturation, between(value)));
const oneOf = (...colors: number[]) => () => util.randomItem(colors);

const oak = shade(0.07, 0.5, [0.55, 0.78]);
const steel = shade(0.6, 0.08, [0.5, 0.68]);
const granite = shade(0.6, 0.06, [0.6, 0.85]);
const china = shade(0.1, 0.03, [0.9, 1]);
const clay = shade(0.05, 0.62, [0.75, 0.9]);
const brick = shade(0.02, 0.5, [0.55, 0.72]);
const gold = shade(0.125, 0.62, [0.85, 1]);
const white = () => 0xffffff;
const boards = (color: () => number, chip = "woodChip"): Look => ({
    kinds: ["plank", "plank", "splinter"],
    size: [1, 1.65],
    color,
    high: 2,
    rest: [[chip, 6], ["woodDust", 3]],
});
const wall = (color: () => number, chip = "woodChip"): Look => ({
    kinds: ["panel", "plank"],
    size: [1.5, 2.6],
    color,
    high: 2.6,
    rest: [[chip, 3], ["woodDust", 1]],
});
const chips = (kind: Kind, size: [number, number], color?: () => number): Look => ({
    kinds: [kind],
    size,
    color,
    high: 0.9,
});
const crystal = (kind: Kind, chip: string): Look => ({
    kinds: [kind],
    size: [0.65, 1.3],
    color: white,
    high: 2,
    rest: [[chip, 7], ["snowDust", 3]],
});
const stones = (color: () => number, chip: string): Look => ({
    kinds: ["stone"],
    size: [0.45, 0.95],
    color,
    high: 1.8,
    rest: [[chip, 6], ["stoneDust", 4]],
});

const candy = oneOf(0xf2434c, 0xf2434c, 0xffffff);

/** the particles (particles.ts) that are made of something solid, and what stands in for them */
export const LOOKS: Record<string, Look> = {
    woodPlank: boards(oak),
    whitePlank: boards(shade(0.1, 0.06, [0.85, 0.97]), "whiteChip"),
    redPlank: boards(shade(0, 0.68, [0.6, 0.72]), "redChip"),
    greenPlank: boards(shade(0.4, 0.45, [0.42, 0.56]), "greenChip"),
    barrelPlank: boards(oak),
    outhousePlank: boards(shade(0.09, 0.5, [0.5, 0.62]), "outhouseChip"),
    woodChip: chips("splinter", [0.35, 0.65], oak),
    tanChip: chips("splinter", [0.32, 0.6], shade(0.09, 0.38, [0.72, 0.86])),
    outhouseChip: chips("splinter", [0.35, 0.6], shade(0.09, 0.5, [0.5, 0.62])),
    blackChip: chips("crumb", [0.24, 0.38], shade(0.62, 0.2, [0.24, 0.34])),
    ltgreenChip: chips("splinter", [0.3, 0.55], shade(0.33, 0.3, [0.6, 0.75])),
    woodLog: {
        kinds: ["twig"],
        size: [0.95, 1.55],
        color: oneOf(0xffffff, 0xf2e6da, 0xe6d8cc),
        high: 1.8,
        // (the snow comes down with the tree)
        rest: [["woodChip", 5], ["snowDust", 6]],
    },
    hutBreak: wall(shade(0.095, 0.6, [0.68, 0.8])),
    shackBreak: wall(shade(0.07, 0.42, [0.5, 0.62])),
    shackGreenBreak: wall(shade(0.4, 0.4, [0.42, 0.55])),
    teahouseBreak: wall(shade(0.02, 0.6, [0.5, 0.62])),
    outhouseBreak: wall(shade(0.09, 0.5, [0.5, 0.62]), "outhouseChip"),
    greenhouseBreak: {
        kinds: ["glass", "glass", "sheet"],
        size: [0.8, 1.5],
        color: oneOf(0xbfeaff, 0xe3f7ff),
        high: 2.4,
        rest: [["glassChip", 3]],
    },

    barrelChip: chips("scrap", [0.3, 0.45], steel),
    barrelBreak: {
        kinds: ["sheet", "scrap", "scrap"],
        size: [0.9, 1.3],
        color: steel,
        high: 2.6,
        rest: [["barrelChip", 4]],
    },
    lockerBreak: {
        kinds: ["sheet", "scrap"],
        size: [0.95, 1.35],
        color: shade(0.1, 0.16, [0.62, 0.74]),
        high: 1.8,
        rest: [["barrelChip", 3]],
    },
    depositBoxGreyBreak: {
        kinds: ["sheet", "scrap"],
        size: [0.8, 1.15],
        color: steel,
        high: 1.6,
        rest: [["barrelChip", 3]],
    },
    depositBoxGoldBreak: {
        kinds: ["sheet", "scrap"],
        size: [0.8, 1.15],
        color: gold,
        high: 1.6,
        rest: [["goldChip", 5]],
    },
    toiletMetalBreak: {
        kinds: ["sheet", "scrap", "scrap"],
        size: [0.75, 1.1],
        color: steel,
        high: 1.6,
        rest: [["barrelChip", 3]],
    },
    goldChip: chips("crumb", [0.24, 0.38], gold),
    redChip: chips("scrap", [0.3, 0.45], shade(0.985, 0.78, [0.72, 0.85])),
    redBreak: {
        kinds: ["shard", "scrap"],
        size: [0.55, 0.85],
        color: shade(0.985, 0.78, [0.72, 0.85]),
        high: 2,
        rest: [["redChip", 4]],
    },
    blueChip: chips("crumb", [0.24, 0.38], shade(0.6, 0.6, [0.65, 0.8])),
    greenChip: chips("crumb", [0.24, 0.38], shade(0.36, 0.55, [0.5, 0.65])),

    potChip: chips("shard", [0.3, 0.45], clay),
    potBreak: { kinds: ["shard"], size: [0.55, 0.9], color: clay, high: 1.6, rest: [["potChip", 5], ["stoneDust", 2]] },
    whiteChip: chips("crumb", [0.24, 0.4], china),
    toiletBreak: {
        kinds: ["shard", "shard", "crumb"],
        size: [0.6, 0.95],
        color: china,
        high: 1.7,
        rest: [["whiteChip", 5], ["stoneDust", 3]],
    },
    brickChip: chips("crumb", [0.26, 0.42], brick),
    rockChip: chips("stone", [0.24, 0.4], granite),
    rockBreak: stones(granite, "rockChip"),
    rockEyeChip: chips("stone", [0.24, 0.4], shade(0.6, 0.16, [0.4, 0.55])),
    rockEyeBreak: stones(shade(0.6, 0.16, [0.4, 0.55]), "rockEyeChip"),

    iceChip: chips("ice", [0.26, 0.45], white),
    iceShard: { kinds: ["ice"], size: [0.6, 1.2], color: white, high: 1.6, rest: [["iceChip", 5], ["snowDust", 3]] },
    violetChip: chips("violet", [0.28, 0.48], white),
    violetBreak: crystal("violet", "violetChip"),
    cyanChip: chips("cyan", [0.28, 0.48], white),
    cyanBreak: crystal("cyan", "cyanChip"),
    turquoiseChip: chips("turquoise", [0.28, 0.48], white),
    turquoiseBreak: crystal("turquoise", "turquoiseChip"),
    obsidianChip: chips("obsidian", [0.28, 0.48], white),
    obsidianBreak: crystal("obsidian", "obsidianChip"),

    candyChip: chips("shard", [0.26, 0.42], candy),
    candyBreak: { kinds: ["shard"], size: [0.5, 0.95], color: candy, high: 2.4, rest: [["candyChip", 6]] },
    ornamentRedChip: chips("shard", [0.26, 0.42], shade(0.985, 0.72, [0.82, 0.95])),
    ornamentRedBreak: {
        kinds: ["shard"],
        size: [0.5, 0.9],
        color: shade(0.985, 0.72, [0.82, 0.95]),
        high: 1.8,
        rest: [["ornamentRedChip", 6]],
    },
    ornamentGoldChip: chips("shard", [0.26, 0.42], gold),
    ornamentGoldBreak: { kinds: ["shard"], size: [0.5, 0.9], color: gold, high: 1.8, rest: [["ornamentGoldChip", 6]] },

    glassChip: chips("glass", [0.3, 0.5], oneOf(0x9fdcff, 0xc9efff)),
    glassPlank: {
        kinds: ["glass"],
        size: [0.6, 1.15],
        color: oneOf(0x9fdcff, 0xc9efff),
        high: 1.8,
        rest: [["glassChip", 5]],
    },
    windowBreak: {
        kinds: ["glass"],
        size: [0.5, 1],
        color: oneOf(0x9fdcff, 0xc9efff),
        high: 1.5,
        rest: [["glassChip", 4]],
    },
    bottleWhiteChip: chips("glass", [0.3, 0.45], white),
    bottleWhiteBreak: { kinds: ["glass"], size: [0.45, 0.8], color: white, high: 1.5, rest: [["bottleWhiteChip", 4]] },

    giftBreak: {
        kinds: ["shred"],
        size: [0.5, 0.95],
        color: oneOf(0xe2434a, 0xf2c14b, 0x4fae6c, 0x4b8fe0, 0xffffff),
        high: 2.2,
        rest: [["giftRibbon", 2], ["snowDust", 2]],
    },
    giftRibbon: { kinds: ["ribbon"], size: [0.85, 1.35], color: white, high: 2.6 },
    // the Legendary Drop: violet lacquer and gold
    airdropCrate02x: {
        kinds: ["plank", "plank", "splinter"],
        size: [1, 1.7],
        color: oneOf(0x9a63f0, 0x9a63f0, 0xffcf5c),
        high: 2.6,
        rest: [["goldChip", 8], ["violetChip", 5], ["woodDust", 2]],
    },
    // (a supply crate is wrapped like a present)
    airdropCrate01x: {
        kinds: ["paper"],
        size: [1.9, 2.6],
        color: white,
        high: 3,
        rest: [["giftBreak", 7], ["giftRibbon", 4], ["snowDust", 4]],
    },
    clothHit: chips("cloth", [0.35, 0.55]),
    clothBreak: { kinds: ["cloth"], size: [0.6, 1.05], high: 1.8, rest: [["clothHit", 3]] },
    book: { kinds: ["book"], size: [0.8, 1.05], color: white, high: 2.2 },
    leaf: {
        kinds: ["leaf"],
        size: [0.4, 0.75],
        color: shade(0.3, 0.55, [0.45, 0.68]),
        high: 1.4,
        rest: [["snowDust", 3]],
    },
    leafRiver: { kinds: ["leaf"], size: [0.4, 0.75], color: shade(0.22, 0.5, [0.55, 0.75]), high: 1.4 },
    snowball_impact: { kinds: ["snow"], size: [0.25, 0.5], color: white, high: 0.7 },
    snowmanBreak: {
        kinds: ["snow"],
        size: [0.6, 1.25],
        color: white,
        high: 1.6,
        rest: [["snowball_impact", 9], ["snowDust", 6]],
    },
};

const sun = v2.create(0.66, -0.66);
const cut: Partial<Record<Kind, PIXI.Texture[][]>> = {};
let blob: PIXI.Texture | null = null;

/** all versions of a piece, picture by picture, or null while the sheet is on its way */
function pictures(kind: Kind) {
    const sheet = bigPicture("bits");
    if (!sheet.valid) return null;
    return (cut[kind] ??= BITS[kind].map(({ x, y, w, h, count }) =>
        Array.from({ length: count }, (_, i) => new PIXI.Texture(sheet, new PIXI.Rectangle(x + i * w, y, w, h)))
    ));
}

/** a soft dark spot, drawn once */
function shadowPicture() {
    if (blob) return blob;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 32;
    const g = canvas.getContext("2d")!;
    const fade = g.createRadialGradient(16, 16, 0, 16, 16, 16);
    fade.addColorStop(0, "rgba(255,255,255,1)");
    fade.addColorStop(0.5, "rgba(255,255,255,0.72)");
    fade.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = fade;
    g.fillRect(0, 0, 32, 32);
    return (blob = PIXI.Texture.from(canvas));
}

/** when they touch the ground, and when they have come to rest after one last hop; of the time they have */
const DOWN = 0.46;
const REST = 0.66;

/** The flight of one piece. It belongs to a particle, which knows where it is and how fast. */
export class Flight {
    private shadow = new PIXI.Sprite();
    private film: PIXI.Texture[] = [];
    private whole = false;
    /** how often it turns over on its way down */
    private turns = 0;
    private high = 0;
    private units = 1;
    /** puts it down on the ground, where people walk over it; once */
    private land: (() => void) | null = null;
    active = false;

    constructor() {
        this.shadow.anchor.set(0.5, 0.5);
        this.shadow.visible = false;
        this.shadow.tint = 0x101a38;
    }

    /** false: there are no pictures yet, the flat one has to do */
    start(look: Look, scale: number, sprite: PIXI.Sprite, renderer: Renderer, layer: number) {
        const kind = util.randomItem(look.kinds);
        const versions = pictures(kind);
        this.active = !!versions;
        if (!versions) return false;
        const version = Math.floor(Math.random() * versions.length);
        this.film = versions[version];
        const { units, whole } = BITS[kind][version];
        this.whole = whole;
        // (every kind keeps its size next to the first one, which `size` is for)
        this.units = between(look.size) * scale * (units / BITS[look.kinds[0]][0].units);
        this.turns = Math.floor(util.random(1, whole ? 2.99 : 4.99)) * (Math.random() < 0.5 ? 1 : -1);
        this.high = (look.high ?? 1) * util.random(0.6, 1.2);
        sprite.texture = this.film[0];
        this.land = () => renderer.addPIXIObj(sprite, layer, 12.9);
        if (!perfMode.enabled) {
            this.shadow.texture = shadowPicture();
            renderer.addPIXIObj(this.shadow, layer, 9.55);
        }
        return true;
    }

    /** `t`: from 0 to 1 in its life */
    draw(t: number, alpha: number, pos: Vec2, rot: number, sprite: PIXI.Sprite, camera: Camera) {
        const n = this.film.length;
        const air = math.min(t / DOWN, 1);
        const hop = math.clamp((t - DOWN) / (REST - DOWN), 0, 1);
        if (hop > 0) {
            this.land?.();
            this.land = null;
        }
        const lift = this.high * (4 * air * (1 - air) + 0.16 * 4 * hop * (1 - hop));
        // it turns fast at first, and lies flat when it comes down
        const over = this.turns * (1 - air) ** 1.4;
        const frame = Math.round(over * n);
        sprite.texture = this.film[((frame % n) + n) % n];
        // (what goes only half the way round is upside down after an odd number of them: it looks the same)
        const scale = camera.m_pixels(((this.units * 16) / sprite.texture.orig.width) * (1 + 0.055 * lift));
        const at = camera.m_pointToScreen(pos);
        sprite.position.set(at.x, at.y);
        sprite.scale.set(scale, scale);
        sprite.rotation = rot;
        sprite.alpha = alpha;
        sprite.visible = true;

        const { shadow } = this;
        shadow.visible = !perfMode.enabled && !!shadow.parent;
        if (!shadow.visible) return;
        const under = camera.m_pointToScreen(v2.add(pos, v2.mul(sun, 0.07 + lift * 0.9)));
        const { width, height } = sprite.texture.orig;
        // the higher it is, the softer and the paler
        const soft = 1 + 0.16 * lift;
        const tall = this.whole ? 0.85 : 1;
        shadow.position.set(under.x, under.y);
        shadow.rotation = rot;
        shadow.scale.set(
            camera.m_pixels(((this.units * 16) / 32) * 1.02 * soft),
            camera.m_pixels(((this.units * 16 * height) / width / 32) * 1.05 * soft * tall),
        );
        shadow.alpha = (0.42 / soft ** 2) * alpha;
    }

    stop() {
        this.active = false;
        this.land = null;
        this.shadow.visible = false;
    }

    free() {
        this.shadow.parent?.removeChild(this.shadow);
        this.shadow.destroy();
    }

    /** how much of its speed is left on the ground, at `t` of its life */
    static slides(t: number) {
        return t < DOWN ? 1 : math.max(0, 1 - (t - DOWN) / (REST - DOWN));
    }
}
