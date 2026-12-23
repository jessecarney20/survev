"""
People: the characters themselves, as real 3D models that the game draws live.

    blender -b --factory-startup -P client/art/prismfall3d/people.py -- export OUT.bin [name ...]
    blender -b --factory-startup -P client/art/prismfall3d/people.py -- blend OUT.blend name

`export` writes every figure (or the named ones) into one file for the game: the skins as rings of
points, how much light reaches each point, what everything is made of, and which bone it hangs on.
client/src/people/ reads it, moves the bones and paints the figures.

What they are put together from is in people_body.py, the clothes are in people_outfits.py,
helmets, vests and backpacks in people_gear.py.
"""

import json
import math
import os
import struct
import sys

import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people_kit as P  # noqa: E402
import style as S  # noqa: E402
from people_body import AT_EASE, BONES, pose  # noqa: E402
from people_gear import GEAR  # noqa: E402
from people_outfits import OUTFITS  # noqa: E402

FIGURES = {**OUTFITS, **GEAR}

# ------------------------------------------------------------------ into the game

GRID = 8192  # steps to a unit
GAME_DETAIL = 0.8
RAYS = 56
REACH = 0.9  # how far away something may be and still take light away
COVERED = 0.09  # something as near as this lies on it: a pocket, a buckle


def _rays():
    """Directions over a half ball, more of them near its top, spread evenly."""
    out = []
    for i in range(RAYS):
        u, a = (i + 0.5) / RAYS, i * math.pi * (3 - math.sqrt(5))
        r = math.sqrt(u)
        out.append((r * math.cos(a), r * math.sin(a), math.sqrt(1 - u)))
    return out


def evened(me, light, covered):
    """What lies under a pocket or a buckle gets the light of the places around it: a skin has few points, and a
    dark one there would show as a stain beside the pocket. And all of it a little smoother."""
    near = [set() for _ in light]
    for poly in me.polygons:
        for a, b in poly.edge_keys:
            near[a].add(b)
            near[b].add(a)
    todo = {i for i, under in enumerate(covered) if under}
    while todo:
        got = {}
        for i in todo:
            there = [light[j] for j in near[i] if j not in todo]
            if there:
                got[i] = sum(there) / len(there)
        if not got:
            break
        for i, x in got.items():
            light[i] = x
        todo -= got.keys()
    return [0.7 * x + 0.3 * sum(light[j] for j in near[i]) / len(near[i]) if near[i] else x for i, x in enumerate(light)]


def light_reaching(parts, around):
    """For each point of each part: how much of the sky it sees, 0 to 255."""
    verts, faces = [], []
    for part in around:
        base, m = len(verts), part.obj.matrix_world
        verts.extend(m @ v.co for v in part.obj.data.vertices)
        faces.extend(tuple(base + i for i in poly.vertices) for poly in part.obj.data.polygons)
    tree = BVHTree.FromPolygons(verts, faces)
    rays, got = _rays(), []
    for part in parts:
        m = part.obj.matrix_world
        turn = m.to_3x3().inverted().transposed()
        light, covered = [], []
        for v in part.obj.data.vertices:
            n = (turn @ v.normal).normalized()
            p = m @ v.co + n * 0.014
            side = n.cross(Vector((0, 0, 1)) if abs(n.z) < 0.9 else Vector((1, 0, 0))).normalized()
            up = side.cross(n)
            dark, close = 0.0, 0
            for x, y, z in rays:
                hit = tree.ray_cast(p, side * x + up * y + n * z, REACH)[3]
                if hit is not None:
                    dark += 1.0 - 0.75 * hit / REACH
                    close += hit < COVERED
            light.append(max(0.0, 1.0 - dark / RAYS))
            covered.append(close > 0.6 * RAYS)
        got.append(bytes(int(round(255 * x)) for x in evened(part.obj.data, light, covered)))
    return got


def span(parts):
    """How far a figure reaches without its arms: from its middle, how high on the screen (which is
    TILT and HAND_Z of client/src/people), and how far its shadow does."""
    far = top = shade = 0.0
    for part in parts:
        if part.bone.startswith(("arm", "fore", "wrist", "hand")):
            continue
        for v in part.obj.data.vertices:
            p = part.obj.matrix_world @ v.co
            r = math.hypot(p.x, p.y)
            far, top, shade = max(far, r), max(top, r + 0.45 * (p.z - 1.45)), max(shade, r + 0.35 * p.z)
    return [round(far, 2), round(top, 2), round(shade, 2)]


def export(path, names):
    P.DETAIL = GAME_DETAIL
    nets, net_of, points = [], {}, bytearray()
    lights, light_of, soft = bytearray(), {}, bytearray()
    materials, material_of, figures = [], {}, {}
    for name in names:
        S.new_scene(name, 1)
        fig = FIGURES[name]()
        pose(fig, **AT_EASE)
        bpy.context.view_layer.update()
        around = fig.parts + (wearer() if name in GEAR else [])
        bpy.context.view_layer.update()
        reached = light_reaching(fig.parts, around)
        rows, tris = [], 0
        for part, ao in zip(fig.parts, reached):
            me = part.obj.data
            raw = b"".join(struct.pack("<3h", *(max(-32768, min(32767, round(c * GRID))) for c in v.co)) for v in me.vertices)
            shape = tuple(part.obj["net"])
            key = (shape, raw)
            if key not in net_of:
                net_of[key] = len(nets)
                nets.append([*shape, len(points) // 6, len(me.vertices)])
                points += raw
            if ao not in light_of:
                light_of[ao] = len(lights)
                lights += ao
            rt = me.materials[0]["rt"]
            if rt not in material_of:
                material_of[rt] = len(materials)
                materials.append(json.loads(rt))
            follow = -1
            if part.weight:
                follow = len(soft)
                soft += bytes(int(round(255 * max(0.0, min(1.0, part.weight(v.co))))) for v in me.vertices)
            tris += sum(len(p.vertices) - 2 for p in me.polygons)
            rows.append([net_of[key], BONES.index(part.bone), BONES.index(part.other or part.bone), material_of[rt], part.layer, part.group, light_of[ao], follow])
        figures[name] = {**fig.about, "span": span(fig.parts), "parts": rows}
        print("FIGURE", name, "parts", len(rows), "triangles", tris, flush=True)
    head = {"bones": BONES, "grid": GRID, "materials": materials, "nets": nets, "figures": figures, "lights": len(points), "soft": len(points) + len(lights)}
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(path, "wb") as f:
        f.write(b"PPL1" + struct.pack("<I", len(text)) + text + bytes(points) + bytes(lights) + bytes(soft))
    print("FILE", path, os.path.getsize(path), "bytes, head", len(text), "points", len(points) // 6, "nets", len(nets), flush=True)


def wearer():
    """Someone to wear a helmet or a vest while the light on it is worked out."""
    body = OUTFITS["outfitBase"]()
    pose(body, **AT_EASE)
    return [p for p in body.parts if p.group not in ("hair", "hat")]


if __name__ == "__main__":
    ARGS = sys.argv[sys.argv.index("--") + 1 :]
    if ARGS[0] == "export":
        export(os.path.abspath(ARGS[1]), ARGS[2:] or list(FIGURES))
    elif ARGS[0] == "blend":
        S.new_scene(ARGS[2], 64)
        pose(FIGURES[ARGS[2]]())
        S.save_blend(os.path.abspath(ARGS[1]))

