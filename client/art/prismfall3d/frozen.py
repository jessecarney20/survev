"""
What the Frostmaw's breath leaves behind:

- block-1, -2   the ice somebody freezes into, in two layers: "-crown" the splinters that shoot
                up all round them, "-dome" the clear ice over them (finish_breath.py makes it
                see-through and puts the crown on top)
- floe-K-rim    a plate of ice on the water: its crushed, wet rim ...
- floe-K-top    ... and what lies inside of it, with frost on it
- shard-1 to -6 what flies when ice bursts

    blender -b --factory-startup -P client/art/prismfall3d/frozen.py -- OUT_DIR [--preview]
"""

import math
import os
import random
import sys

import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import icewall as W  # noqa: E402
import style as S  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["frozen-renders"]
OUT = os.path.abspath(ARGS[0])
PREVIEW = "--preview" in ARGS
os.makedirs(OUT, exist_ok=True)

# units from side to side, and pixels per unit (finish_breath.py knows them too)
BLOCK, FLOE, SHARD = (5.4, 44), (5.4, 40), (2.2, 48)
SHARDS = ((1, 0.3), (3, 0.26), (4, 0.34), (7, 0.16), (9, 0.36), (12, 0.32))


def tones():
    return (
        W.ice("M_IceWall_Lit", "#8fd8f8", "#d2f4ff", veins=0.35),
        W.ice("M_IceWall_Half", "#3f9fd8", "#7fd0f3", veins=0.5),
        W.ice("M_IceWall_Deep", "#15609f", "#3d9ad3", veins=0.3),
        W.frost(),
    )


def crown(seed):
    rng = random.Random(f"burst:{seed}")
    mats = tones()
    count = 11
    turn = rng.uniform(0, math.tau)
    for i in range(count):
        a = turn + i * math.tau / count + rng.uniform(-0.16, 0.16)
        big = i % 2 == 0
        r = rng.uniform(0.3, 0.4) if big else rng.uniform(0.18, 0.26)
        h = rng.uniform(1.8, 2.3) if big else rng.uniform(1.2, 1.6)
        s = W.pillar(
            f"Splinter_{i}", mats, r, h, rng,
            ((a, 1.18, 0.0), (a + 2.3, 1.1, 0.0), (a - 1.9, 1.16, 0.16)), sides=6 if big else 5, rim=0.035, ridge=0.7,
        )
        d = rng.uniform(0.98, 1.12)
        W.lean(s, (math.cos(a) * d, math.sin(a) * d, 0), math.radians(rng.uniform(36, 50)), a)


def dome(seed):
    rng = random.Random(f"dome:{seed}")
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1)
    o = bpy.context.active_object
    o.name = "Dome"
    for v in o.data.vertices:
        d = v.co.normalized()
        v.co = Vector((d.x * 1.42, d.y * 1.42, d.z * 1.1)) * rng.uniform(0.9, 1.07)
    o.data.materials.append(W.ice("M_Dome", "#2f8fd0", "#dff7ff", veins=1.0))
    S.shade_flat(o)


def floe(seed, part):
    """
    A plate of ice in two pictures. The game draws the rims of all the floes first and their
    tops over them, so floes that touch grow together into one sheet with one outline.
    """
    import bmesh

    rng = random.Random(f"floe:{seed}")

    def outline(rad, sides, wobble):
        turn = rng.uniform(0, math.tau)
        return [
            (turn + (i + rng.uniform(-0.3, 0.3)) * math.tau / sides, rad * rng.uniform(1 - wobble, 1 + wobble))
            for i in range(sides)
        ]

    def plate(name, ring, wider, low, high, mat, bevel):
        bm = bmesh.new()
        top = bm.faces.new([bm.verts.new((math.cos(a) * r * wider, math.sin(a) * r * wider, high)) for a, r in ring])
        side = bmesh.ops.extrude_face_region(bm, geom=[top])
        for v in side["geom"]:
            if isinstance(v, bmesh.types.BMVert):
                v.co.z = low
                v.co.x *= 1.05
                v.co.y *= 1.05
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        mesh = bpy.data.meshes.new(name)
        bm.to_mesh(mesh)
        bm.free()
        o = bpy.data.objects.new(name, mesh)
        bpy.context.scene.collection.objects.link(o)
        o.data.materials.append(mat)
        S.shade_flat(o)
        if bevel:
            mod = o.modifiers.new("Edge", "BEVEL")
            mod.width = bevel
            mod.segments = 2
        return o

    ring = outline(2.12, 13, 0.13)
    clear = W.ice("M_Floe", "#59b1e0", "#c9eefc", veins=0.9)
    if part == "rim":
        wet = W.ice("M_Floe_Wet", "#2f7fb4", "#8fcdec", veins=0.4)
        plate("Floe_Wet", ring, 1.1, -0.3, 0.02, wet, 0.05)
        plate("Floe", ring, 1, -0.2, 0.2, clear, 0.1)
        # crumbs that broke off when it froze
        for i in range(22):
            a = rng.uniform(0, math.tau)
            near = min(ring, key=lambda q: abs(math.remainder(q[0] - a, math.tau)))[1]
            c = plate(f"Crumb_{i}", outline(rng.uniform(0.04, 0.1), 5, 0.25), 1, 0, 0.1, W.frost(), 0.012)
            c.location = (math.cos(a) * near * rng.uniform(0.86, 1.06), math.sin(a) * near * rng.uniform(0.86, 1.06), 0.16)
        return
    # (flat right to its edge: finish_breath.py lets it thin out there)
    plate("Floe", ring, 1, -0.2, 0.2, clear, 0)
    rime = W.ice("M_Floe_Rime", "#a9dcf3", "#eefaff", veins=0.25)
    # thinner, frosted plates grown onto it
    turn = rng.uniform(0, math.tau)
    for i in range(3):
        a = turn + i * math.tau / 3 + rng.uniform(-0.5, 0.5)
        d = rng.uniform(0.45, 1.05)
        p = plate(f"Rime_{i}", outline(rng.uniform(0.3, 0.75), rng.choice((5, 6, 7, 9)), 0.24), 1, 0.1, 0.225 + 0.02 * i, rime, 0.03)
        p.location = (math.cos(a) * d, math.sin(a) * d, 0)


def shard(seed, wide):
    """a splinter of the block, flying: long, pointed at both ends, turned some way"""
    from mathutils import Euler

    rng = random.Random(f"shard:{seed}")
    long = rng.uniform(0.55, 0.95)
    o = W.pillar(
        "Shard", tones(), wide, long, rng,
        ((0.3, 1.2, 0.0), (2.4, 1.15, 0.0), (4.4, 1.2, 0.1)), sides=rng.choice((4, 5)), rim=0.03, ridge=0.7,
    )
    # (its foot broken off just as pointed)
    top = max(v.co.z for v in o.data.vertices)
    for v in o.data.vertices:
        if v.co.z < 0:
            v.co.x *= 0.25
            v.co.y *= 0.25
            v.co.z = -long * 0.75
        elif v.co.z > top * 0.8:
            v.co.x *= 0.35
            v.co.y *= 0.35
    o.rotation_euler = Euler((math.radians(rng.uniform(64, 84)), rng.uniform(-0.5, 0.5), 0))


def render(name, build, view):
    size, ppu = view
    S.new_scene(name, samples=16 if PREVIEW else 96)
    S.key_light()
    S.game_camera("CAM", (size, size), ppu)
    build()
    bpy.context.scene.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


if __name__ == "__main__":
    for k, (seed, wide) in enumerate(SHARDS) if "--floes" not in ARGS else ():
        render(f"shard-{k + 1}", lambda: shard(seed, wide), SHARD)
    for k in (1, 2) if not {"--shards", "--floes"} & set(ARGS) else ():
        render(f"block-{k}-crown", lambda: crown(k), BLOCK)
        if k == 1 and not PREVIEW:
            dome(k)
            S.save_blend(os.path.join(HERE, "blend", "frozen-block.blend"))
        render(f"block-{k}-dome", lambda: dome(k), BLOCK)
    for k in (1, 2, 3) if "--shards" not in ARGS else ():
        for part in ("rim", "top"):
            render(f"floe-{k}-{part}", lambda: floe(k, part), FLOE)
            if k == 1 and part == "top" and not PREVIEW:
                S.save_blend(os.path.join(HERE, "blend", "ice-floe.blend"))
