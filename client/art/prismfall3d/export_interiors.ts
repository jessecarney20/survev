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
    // (round 11) bigger buildings: one picture per floor drawing, lit room by room
    "police_01x",
    "bank_01x",
];

/** buildings lit room by room (their roof-hiding regions are the rooms); the rest use one room */
const BY_ROOM = new Set(["police_01x", "bank_01x"]);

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
    // walls and windows, also those of buildings inside it (the bank's vault)
    const collect = (d: any, ox: number, oy: number, depth: number) => {
        for (const o of d.mapObjects ?? []) {
            if (typeof o.type !== "string") continue;
            const od = defs[o.type];
            if (!od) continue;
            if (od.type !== "obstacle") {
                if (depth < 2 && BY_ROOM.has(name)) collect(od, ox + o.pos.x, oy + o.pos.y, depth + 1);
                continue;
            }
            const c = od.collision;
            if (!c || c.type !== 1) continue;
            const a = rotate(c.min, o.ori ?? 0);
            const b = rotate(c.max, o.ori ?? 0);
            const box = {
                type: o.type,
                x0: Math.min(a.x, b.x) + o.pos.x + ox,
                x1: Math.max(a.x, b.x) + o.pos.x + ox,
                y0: Math.min(a.y, b.y) + o.pos.y + oy,
                y1: Math.max(a.y, b.y) + o.pos.y + oy,
            };
            if (/window/.test(o.type)) windows.push(box);
            else if (od.isWall || /wall|column/.test(o.type)) walls.push(box);
        }
    };
    collect(def, 0, 0, 0);
    const rooms = BY_ROOM.has(name)
        ? (def.ceiling?.zoomRegions ?? [])
            .filter((z: any) => z.zoomIn)
            .map((z: any) => ({ x0: z.zoomIn.min.x, x1: z.zoomIn.max.x, y0: z.zoomIn.min.y, y1: z.zoomIn.max.y }))
        : undefined;
    const floors = BY_ROOM.has(name) ? def.floor.imgs : def.floor.imgs.slice(0, 1);
    floors.forEach((floor: any, k: number) => {
        out[k === 0 ? name : `${name}-${k + 1}`] = {
            sprite: floor.sprite.replace(/\.img$/, ""),
            scale: floor.scale,
            pos: floor.pos ?? { x: 0, y: 0 },
            tint: floor.tint ?? 0xffffff,
            walls,
            windows,
            ...(rooms ? { rooms } : {}),
        };
    });
}
const here = dirname(fileURLToPath(import.meta.url));
writeFileSync(join(here, "interiors.json"), `${JSON.stringify(out, null, 2)}\n`);
console.log("wrote interiors.json for", Object.keys(out).join(", "));
