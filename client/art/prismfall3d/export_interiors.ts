// Writes interiors.json: for each stock building that gets a lit 3D floor on
// Prismfall, its floor drawing, the walls (as boxes) and the windows, read from
// the game's own definitions so the Blender lighting matches the real layout.
//
//   npx tsx client/art/prismfall3d/export_interiors.ts
import { writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { RawMapObjectDefs } from "../../../shared/defs/mapObjectDefs.ts";

const BUILDINGS = [
    "house_red_01x",
    "house_red_02x",
    "barn_01x",
    "outhouse_01x",
    "shack_01x",
    "hut_01x",
    "container_01x",
    "container_02",
    "container_03",
    "container_04",
];

type Box = { type: string; x0: number; x1: number; y0: number; y1: number };

function rotate(p: { x: number; y: number }, ori: number) {
    let { x, y } = p;
    for (let i = 0; i < ori; i++) [x, y] = [-y, x];
    return { x, y };
}

const defs = RawMapObjectDefs as Record<string, any>;
const out: Record<string, unknown> = {};
for (const name of BUILDINGS) {
    const def = defs[name];
    const walls: Box[] = [];
    const windows: Box[] = [];
    for (const o of def.mapObjects ?? []) {
        if (typeof o.type !== "string") continue;
        const od = defs[o.type];
        const c = od?.type === "obstacle" ? od.collision : undefined;
        if (!c || c.type !== 1) continue;
        const a = rotate(c.min, o.ori ?? 0);
        const b = rotate(c.max, o.ori ?? 0);
        const box = {
            type: o.type,
            x0: Math.min(a.x, b.x) + o.pos.x,
            x1: Math.max(a.x, b.x) + o.pos.x,
            y0: Math.min(a.y, b.y) + o.pos.y,
            y1: Math.max(a.y, b.y) + o.pos.y,
        };
        if (/window/.test(o.type)) windows.push(box);
        else if (od.isWall || /wall|column/.test(o.type)) walls.push(box);
    }
    const floor = def.floor.imgs[0];
    out[name] = {
        sprite: floor.sprite.replace(/\.img$/, ""),
        scale: floor.scale,
        pos: floor.pos ?? { x: 0, y: 0 },
        tint: floor.tint ?? 0xffffff,
        walls,
        windows,
    };
}
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, "interiors.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log("wrote interiors.json for", Object.keys(out).join(", "));
