import * as PIXI from "pixi.js-legacy";
import type { LootDef } from "../../../shared/defs/gameObjectDefs.ts";
import type { AmmoDef } from "../../../shared/defs/gameObjects/gearDefs.ts";
import type { GunDef } from "../../../shared/defs/gameObjects/gunDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";

//
// What loot lies on: a disc of coloured glass in a lacquered rim, drawn once for
// each colour. A gun's rim has the colour of its ammo; other things have the
// colour of what they are for (healing green, boosts orange, scopes teal, armour
// and backpacks by their level), so a glance at the ground says what is there.
// Perks lie on five- and six-sided plates.
//

type Shape = "round" | "hex" | "penta";

/** the size of the stock ring pictures, in their pixels: every scale in the item definitions counts on it */
export const PAD_SIZE = 146;
/** the discs are drawn larger than that, to stay sharp on big screens */
const RESOLUTION = 1.5;
/** room round the disc for its shadow */
const CELL = PAD_SIZE + 14;
const GRID = 7;
const RIM = 66;

const COLOR = {
    heal: 0x2fbf68,
    boost: 0xff8a2b,
    scope: 0x21b3c7,
    throwable: 0xe5503f,
    melee: 0x73839d,
    outfit: 0xd24fb0,
    xp: 0xffcf3f,
    perk: 0xf4b93a,
    // armour and backpacks: plain, good, best, and what only a few get
    level: [0x8c9ab0, 0x8c9ab0, 0x3f8dff, 0xffb521, 0xff4a5a],
};

function padColor(def: LootDef): number {
    const ammo = GameObjectDefs.typeToDefSafe((def as GunDef).ammo) as AmmoDef | undefined;
    if (ammo?.lootImg) return ammo.lootImg.color!;
    switch (def.type) {
        case "helmet":
        case "chest":
        case "backpack":
            return COLOR.level[Math.min(def.level, COLOR.level.length - 1)];
        case "heal":
        case "boost":
        case "scope":
        case "throwable":
        case "melee":
        case "outfit":
        case "xp":
        case "perk":
            return COLOR[def.type];
        default:
            return COLOR.melee;
    }
}

function css(color: number, white: number, alpha: number) {
    const part = (shift: number) => {
        const v = (color >> shift) & 255;
        return Math.round(white >= 0 ? v + (255 - v) * white : v * (1 + white));
    };
    return `rgba(${part(16)}, ${part(8)}, ${part(0)}, ${alpha})`;
}

function outline(g: CanvasRenderingContext2D, shape: Shape, rad: number) {
    g.beginPath();
    if (shape === "round") {
        g.arc(0, 0, rad, 0, Math.PI * 2);
        return;
    }
    const n = shape === "hex" ? 6 : 5;
    // (their corners are cut a little, like the rest of the winter things)
    const corner = 0.13;
    for (let i = 0; i < n; i++) {
        for (const side of [-corner, corner]) {
            const a = ((i + side) / n) * Math.PI * 2 - Math.PI / 2;
            g.lineTo(Math.cos(a) * rad * 1.05, Math.sin(a) * rad * 1.05);
        }
    }
    g.closePath();
}

function drawPad(g: CanvasRenderingContext2D, color: number, shape: Shape, loaded: boolean) {
    g.lineJoin = "round";
    // it stands a little above the ground
    g.save();
    g.shadowColor = "rgba(10, 18, 40, 0.55)";
    g.shadowBlur = 5 * RESOLUTION;
    g.shadowOffsetX = 1.5 * RESOLUTION;
    g.shadowOffsetY = 2.5 * RESOLUTION;
    outline(g, shape, RIM);
    g.lineWidth = 6;
    g.strokeStyle = css(color, -0.25, 1);
    g.stroke();
    g.restore();

    // glass: clear in the middle, coloured towards the rim, brighter where the light comes from
    outline(g, shape, RIM);
    const glass = g.createRadialGradient(-10, -14, 0, 0, 0, RIM);
    glass.addColorStop(0, css(color, 0.92, 0.6));
    glass.addColorStop(0.55, css(color, 0.8, 0.52));
    glass.addColorStop(1, css(color, 0.35, 0.62));
    g.fillStyle = glass;
    g.fill();
    g.save();
    g.clip();
    const sheen = g.createLinearGradient(-RIM, -RIM, RIM * 0.5, RIM * 0.5);
    sheen.addColorStop(0, "rgba(255, 255, 255, 0.55)");
    sheen.addColorStop(0.42, "rgba(255, 255, 255, 0.1)");
    sheen.addColorStop(0.43, "rgba(255, 255, 255, 0)");
    g.fillStyle = sheen;
    g.fillRect(-RIM * 1.2, -RIM * 1.2, RIM * 2.4, RIM * 2.4);
    g.restore();

    // the rim: lacquer with a light edge above and a dark one below
    const rim = g.createLinearGradient(-RIM, -RIM, RIM, RIM);
    rim.addColorStop(0, css(color, 0.5, 1));
    rim.addColorStop(0.4, css(color, 0.05, 1));
    rim.addColorStop(1, css(color, -0.38, 1));
    outline(g, shape, RIM);
    g.lineWidth = 6.5;
    g.strokeStyle = rim;
    g.stroke();
    outline(g, shape, RIM - 3.6);
    g.lineWidth = 1.3;
    g.strokeStyle = "rgba(255, 255, 255, 0.6)";
    g.stroke();

    if (loaded) {
        // it comes with its ammo inside: cartridge heads round the rim
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            g.beginPath();
            g.arc(Math.cos(a) * RIM, Math.sin(a) * RIM, 2.7, 0, Math.PI * 2);
            g.fillStyle = "#ffe9a8";
            g.fill();
            g.lineWidth = 1;
            g.strokeStyle = "rgba(60, 36, 0, 0.75)";
            g.stroke();
        }
    }
}

let sheet: ReturnType<typeof makeSheet> | null = null;
const pads = new Map<string, PIXI.Texture>();

function makeSheet() {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = GRID * CELL * RESOLUTION;
    const base = new PIXI.BaseTexture(canvas, { resolution: RESOLUTION, mipmap: PIXI.MIPMAP_MODES.ON });
    return { base, g: canvas.getContext("2d")!, used: 0 };
}

/** the picture that has all of them */
export const padSheet = () => (sheet ??= makeSheet()).base;

/** Draws up to `most` of the discs that are missing, ahead of the first match. Says whether that was all. */
export function drawPads(most: number) {
    const before = pads.size;
    for (const type of GameObjectDefs.getAllTypes()) {
        const def = GameObjectDefs.typeToDef(type) as LootDef;
        if (!def.lootImg) continue;
        for (const loaded of def.type === "gun" ? [false, true] : [false]) getLootPad(def, loaded);
        if (pads.size - before >= most) return false;
    }
    return true;
}

/** The disc for one kind of loot (nothing for ammo, which stands on its own). */
export function getLootPad(def: LootDef, loaded: boolean): PIXI.Texture {
    if (def.type === "ammo") return PIXI.Texture.EMPTY;
    const color = padColor(def);
    const shape: Shape = def.type !== "perk" ? "round" : def.lootImg.border?.includes("04") ? "penta" : "hex";
    const key = `${color}:${shape}:${loaded}`;
    const known = pads.get(key);
    if (known) return known;

    const { base, g } = (sheet ??= makeSheet());
    const i = sheet.used++ % (GRID * GRID);
    const x = (i % GRID) * CELL;
    const y = Math.floor(i / GRID) * CELL;
    g.save();
    g.scale(RESOLUTION, RESOLUTION);
    g.translate(x + CELL / 2, y + CELL / 2);
    drawPad(g, color, shape, loaded);
    g.restore();
    base.update();
    const pad = new PIXI.Texture(base, new PIXI.Rectangle(x, y, CELL, CELL));
    pads.set(key, pad);
    return pad;
}

let rays: PIXI.Texture | null = null;

/** The light under a rare find: a halo with long and short rays, which turns slowly. */
export function getRays(): PIXI.Texture {
    if (rays) return rays;
    const size = 256;
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = size;
    const g = canvas.getContext("2d")!;
    g.translate(size / 2, size / 2);
    const halo = g.createRadialGradient(0, 0, 0, 0, 0, size * 0.4);
    halo.addColorStop(0, "rgba(255, 255, 255, 0.95)");
    halo.addColorStop(0.5, "rgba(255, 255, 255, 0.5)");
    halo.addColorStop(1, "rgba(255, 255, 255, 0)");
    g.fillStyle = halo;
    g.fillRect(-size / 2, -size / 2, size, size);
    const count = 14;
    for (let i = 0; i < count; i++) {
        const long = i % 2 === 0;
        const reach = size * (long ? 0.5 : 0.41);
        const a = (i / count) * Math.PI * 2;
        const half = long ? 0.105 : 0.06;
        const ray = g.createRadialGradient(0, 0, size * 0.16, 0, 0, reach);
        ray.addColorStop(0, `rgba(255, 255, 255, ${long ? 0.75 : 0.55})`);
        ray.addColorStop(1, "rgba(255, 255, 255, 0)");
        g.fillStyle = ray;
        g.beginPath();
        g.moveTo(0, 0);
        g.arc(0, 0, reach, a - half, a + half);
        g.closePath();
        g.fill();
    }
    rays = PIXI.Texture.from(canvas);
    return rays;
}
