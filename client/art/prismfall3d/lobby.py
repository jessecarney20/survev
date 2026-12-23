"""
The start screen: a clearing in the winter woods at night, seen at eye level. Your own
character stands on the stone in the middle (drawn live by the game, client/src/lobby/),
a cabin with its lights on behind them, a fire with a husky beside it, a decorated tree,
and far off the mountains and the Heart glowing in the valley.

    python3 -m venv ENV && ENV/bin/pip install bpy          (once; it has the denoiser)
    ENV/bin/python client/art/prismfall3d/lobby.py OUT_DIR [near|far|depth|lights …] [--percent N]
    python3 client/art/prismfall3d/finish_lobby.py OUT_DIR

Two layers with a see-through sky, so the game can move them against each other: `far` with
the mountains, `near` with everything from the forest forward. `depth` is how far away
everything in `near` is: for the haze that finish_lobby.py lays over it, and for the game, where
near things move against far ones. `lights` only writes down where everything shines.

The character stands at (0, 0) on the stone, whose top is at STONE; x is right, y away
from you, z up. The light falls on them as the game's painter lights a character who is
tipped back by TIP (client/src/people/pose.ts), so both match.
"""

import json
import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Matrix, Vector, noise  # noqa: E402

import lib3d as L  # noqa: E402
import northpole  # noqa: E402
import pines  # noqa: E402
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import vehicles as V  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else sys.argv[1:]
PERCENT = 100
if "--percent" in ARGS:
    i = ARGS.index("--percent")
    PERCENT = int(ARGS[i + 1])
    del ARGS[i : i + 2]
OUT = os.path.abspath(ARGS[0]) if ARGS else "/tmp/prismfall3d-renders"
WHAT = ARGS[1:] or ["near", "far", "depth"]

SIZE = (2640, 1200)
STONE = 0.3
EYE = Vector((0.0, -14.8, 3.0))
AIM = Vector((0.0, 0.0, 2.5))
LENS = 34.0  # (36 mm wide)

GLOWS = []  # (x, y, z, reach, colour, kind): the lamps and flames, for the game to bring to life


# ------------------------------------------------------------------ helpers


def group(name, build):
    """what a builder makes, as a collection that can be placed many times"""
    c = bpy.data.collections.get(name)
    if c:
        return c
    scene = bpy.context.scene
    before = set(scene.objects)
    build()
    bpy.context.view_layer.update()
    c = bpy.data.collections.new(name)
    for o in set(scene.objects) - before:
        for old in list(o.users_collection):
            old.objects.unlink(o)
        c.objects.link(o)
    return c


def stand(c, x, y, turn=0.0, size=1.0, z=None, lean=0.0):
    e = bpy.data.objects.new(f"{c.name}_at", None)
    e.instance_type = "COLLECTION"
    e.instance_collection = c
    bpy.context.scene.collection.objects.link(e)
    e.location = (x, y, ground_height(x, y) if z is None else z)
    e.rotation_euler = (lean, 0, turn)
    e.scale = (size,) * 3
    return e


def bring(name):
    """a finished model from blend/"""

    def build():
        with bpy.data.libraries.load(os.path.join(HERE, "blend", name + ".blend")) as (src, dst):
            dst.objects = src.objects
        for o in dst.objects:
            if o is None:
                continue
            if o.type != "MESH" or o.name.startswith("shadow_catcher"):
                bpy.data.objects.remove(o)
            else:
                bpy.context.scene.collection.objects.link(o)

    return group("Model_" + name, build)


def smooth(a, b, v):
    t = max(0.0, min(1.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def lamp(x, y, z, color, power, radius=0.25, reach=None, kind="lamp"):
    data = bpy.data.lights.new("L_Lobby", "POINT")
    data.energy = power
    data.color = S.rgb(color)
    data.shadow_soft_size = radius
    o = bpy.data.objects.new("L_Lobby", data)
    bpy.context.scene.collection.objects.link(o)
    o.location = (x, y, z)
    if reach:
        GLOWS.append((round(x, 2), round(y, 2), round(z, 2), reach, color, kind))
    return o


def sun(name, toward_it, color, energy, soft):
    data = bpy.data.lights.new(name, "SUN")
    data.energy = energy
    data.angle = math.radians(soft)
    data.color = color
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    o.rotation_euler = (-Vector(toward_it)).to_track_quat("-Z", "Y").to_euler()
    return o


def mesh(name, verts, faces, mat, soft=True):
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat)
    if soft:
        S.shade_smooth(o)
    return o


def snow(name="M_Lobby_Snow", rough=0.62, tint="#eef4fb"):
    """snow seen from the side: soft, with a fine grain that glitters a little"""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*S.rgb(tint), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Specular IOR Level"].default_value = 0.35
    b.inputs["Sheen Weight"].default_value = 0.25
    return mat


def snow_row(name, a, b, wide, high, seed=0):
    """snow along a rail or a ridge: one lump after the other"""
    a, b = Vector(a), Vector(b)
    n = max(2, round((b - a).length / (wide * 0.75)))
    rng = random.Random(f"{name}-{seed}")
    for i in range(n + 1):
        p = a.lerp(b, i / n)
        f = rng.uniform(0.85, 1.12) * (0.75 if i in (0, n) else 1)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=1, location=p)
        o = bpy.context.active_object
        o.name = f"{name}_{i}"
        o.scale = (wide * f * 1.1, wide * f * 1.1, high * f)
        o.data.materials.append(snow("M_Lobby_RoofSnow", rough=0.7))
        S.shade_smooth(o)


# ------------------------------------------------------------------ the ground

DOOR = (-5.6, 11.0)  # in front of the cabin's steps


def path_x(y):
    """the trodden way from the stone to the cabin's door"""
    t = smooth(0.0, DOOR[1], y)
    return DOOR[0] * t + 0.55 * math.sin(y * 0.62) * smooth(0, 3, y) * smooth(DOOR[1], DOOR[1] - 3, y)


def ground_height(x, y):
    h = 0.75 * noise.noise(Vector((x * 0.1, y * 0.1, 3.7))) + 0.26 * noise.noise(Vector((x * 0.27, y * 0.27, 9.1)))
    h += 0.045 * noise.noise(Vector((x * 1.1, y * 1.1, 1.3)))
    # the wood lies a little higher than the clearing, and rises further back
    far = smooth(7.0, 17.0, math.hypot(x * 0.8, y - 3.0))
    gap = smooth(0.2, 0.05, abs(x) / (y - EYE.y + 0.01)) if y > 0 else 0.0
    h += 0.75 * far + 0.035 * max(0.0, y - 12.0) - gap * (0.9 * smooth(14, 30, y) + 0.11 * max(0.0, y - 20.0))
    flat = smooth(5.6, 3.0, math.hypot(x, y * 1.05))
    fire = smooth(3.1, 1.7, math.hypot(x - FIRE[0], y - FIRE[1]))
    way = smooth(1.75, 0.8, abs(x - path_x(y))) * smooth(-0.5, 1.0, y) * smooth(DOOR[1] + 2.5, DOOR[1], y)
    t = max(flat, fire, way)
    trodden = 0.02 + 0.06 * noise.noise(Vector((x * 1.6, y * 1.6, 5.5))) + 0.03 * noise.noise(Vector((x * 3.8, y * 3.8, 2.2)))
    rim = 0.2 * math.exp(-(((t - 0.3) / 0.2) ** 2))
    return h * (1 - t) + trodden * t + rim


def footprints():
    rng = random.Random(5)
    out = []

    def walk(points, stride=0.92, side=0.27):
        k = 0
        for (ax, ay), (bx, by) in zip(points, points[1:]):
            d = math.hypot(bx - ax, by - ay)
            dx, dy = (bx - ax) / d, (by - ay) / d
            for i in range(max(1, int(d / stride))):
                s = side if k % 2 else -side
                k += 1
                t = (i + 0.5) * stride
                x, y = ax + dx * t - dy * s + rng.uniform(-0.06, 0.06), ay + dy * t + dx * s + rng.uniform(-0.06, 0.06)
                if math.hypot(x, y) > 2.35:
                    out.append((x, y, dx, dy))

    walk([(path_x(y) + 0.35, float(y)) for y in range(1, 12)])
    walk([(path_x(y) - 0.45, float(y)) for y in range(11, 0, -1)], stride=1.0)
    walk([(1.6, -1.8), (2.6, -0.4), (3.0, 0.4)])
    walk([(-0.6, -2.4), (-1.6, -4.6), (-3.6, -7.0), (-6.4, -9.0)])
    walk([(0.5, -9.4), (0.7, -6.0), (0.1, -2.4)], stride=1.0)
    walk([(-2.2, 0.6), (-3.2, 1.3)])
    return out


def ground():
    prints = {}
    for p in footprints():
        prints.setdefault((int(p[0] // 1), int(p[1] // 1)), []).append(p)
    # fine where you look, coarse at the sides and further back
    ys, y = [], -15.0
    while y < 70:
        ys.append(y)
        y += 0.075 if y < 6 else 0.075 + (y - 6) * 0.02
    xs, x = [], 0.0
    while x < 62:
        xs.append(x)
        x += 0.085 if x < 7 else 0.085 + (x - 7) * 0.028
    xs = [-v for v in reversed(xs[1:])] + xs
    verts = []
    for y in ys:
        for x in xs:
            z = ground_height(x, y)
            if y < 13 and abs(x) < 9:
                cx, cy = int(x // 1), int(y // 1)
                for a in (cx - 1, cx, cx + 1):
                    for b in (cy - 1, cy, cy + 1):
                        for px, py, dx, dy in prints.get((a, b), ()):
                            u = (x - px) * dx + (y - py) * dy
                            v = -(x - px) * dy + (y - py) * dx
                            q = (u / 0.36) ** 2 + (v / 0.2) ** 2
                            if q < 2.2:
                                z += -0.11 * smooth(1.15, 0.5, q) + 0.035 * math.exp(-(((q - 1.5) / 0.35) ** 2))
            verts.append((x, y, z))
    n = len(xs)
    faces = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(len(ys) - 1) for i in range(n - 1)]
    return mesh("Lobby_Ground", verts, faces, snow())


# ------------------------------------------------------------------ the stone you stand on


def stone():
    """A round step of dark stone with a star of brass let into it and a groove of light round it."""
    rock = L.mat_snowy("M_Lobby_Stone", "#5d6672", snow_from=1.5, snow_to=1.6)
    dark = S.mat_paint("M_Lobby_StoneDark", "#39404d", rough=0.55, coat=0.25)
    brass = S.mat_paint("M_Lobby_Inlay", "#ffcf6e", rough=0.35, metal=0.35, coat=0.6, emit=0.35, emit_color="#ffb64a")
    light = S.mat_paint("M_Lobby_Groove", "#aeefff", rough=0.3, emit=2.2, emit_color="#7fe3ff")
    segs = 96

    def disc(name, r0, r1, z0, z1, mat, wob=0.0):
        """a ring (or a disc, r0 = 0) with a flat top"""
        verts, faces = [], []
        for k in range(segs):
            t = math.tau * k / segs
            w = 1 + wob * noise.noise(Vector((math.cos(t) * 2.2, math.sin(t) * 2.2, r1)))
            c, s = math.cos(t), math.sin(t)
            verts += [(c * r0, s * r0, z1), (c * (r1 - 0.05) * w, s * (r1 - 0.05) * w, z1), (c * r1 * w, s * r1 * w, z1 - 0.05), (c * (r1 + 0.02) * w, s * (r1 + 0.02) * w, z0)]
        for k in range(segs):
            a, b = k * 4, ((k + 1) % segs) * 4
            for i in range(3):
                faces.append((a + i, a + i + 1, b + i + 1, b + i))
        return mesh(name, verts, faces, mat, soft=False)

    # eleven blocks round the rim, each a little different
    n = 11
    for k in range(n):
        t0, t1 = math.tau * (k + 0.03) / n, math.tau * (k + 0.97) / n
        rng = random.Random(k)
        up = STONE - 0.02 + rng.uniform(-0.025, 0.025)
        verts, faces = [], []
        m = 8
        for i in range(m + 1):
            t = t0 + (t1 - t0) * i / m
            r1 = 2.42 + 0.05 * noise.noise(Vector((math.cos(t) * 3, math.sin(t) * 3, 4)))
            c, s = math.cos(t), math.sin(t)
            verts += [(c * 1.84, s * 1.84, -0.2), (c * 1.84, s * 1.84, up), (c * r1, s * r1, up), (c * (r1 + 0.05), s * (r1 + 0.05), -0.2)]
        for i in range(m):
            a, b = i * 4, i * 4 + 4
            for j in range(3):
                faces.append((a + j, a + j + 1, b + j + 1, b + j))
        faces += [(0, 3, 2, 1), (m * 4, m * 4 + 1, m * 4 + 2, m * 4 + 3)]
        o = mesh(f"Stone_Rim_{k}", verts, faces, rock, soft=False)
        bpy.context.view_layer.objects.active = o
        o.select_set(True)
        bpy.ops.object.mode_set(mode="EDIT")
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.mesh.normals_make_consistent(inside=False)
        bpy.ops.object.mode_set(mode="OBJECT")
        o.select_set(False)
        S.bevel(o, 0.035, segments=3)
    disc("Stone_Groove", 1.7, 1.86, -0.2, STONE - 0.07, light)
    disc("Stone_Top", 0.0, 1.7, -0.2, STONE, dark)
    disc("Stone_BrassRing", 1.36, 1.42, STONE - 0.1, STONE + 0.012, brass)
    # the star: six long rays and six short ones
    verts, faces = [(0, 0, STONE + 0.03)], []
    for k in range(24):
        t = math.pi / 2 + math.tau * k / 24
        r = {0: 1.26, 1: 0.24, 2: 0.66, 3: 0.24}[k % 4]
        verts.append((math.cos(t) * r, math.sin(t) * r, STONE + 0.008))
    for k in range(24):
        faces.append((0, 1 + k, 1 + (k + 1) % 24))
    mesh("Stone_Star", verts, faces, brass, soft=False)
    # snow blown against it, more at the back
    rng = random.Random(9)
    for k in range(26):
        t = rng.uniform(0, math.tau)
        back = 0.5 + 0.5 * math.sin(t)
        r = 2.55 + rng.uniform(-0.05, 0.2)
        K._snow_pile(f"Stone_Snow_{k}", (math.cos(t) * r, math.sin(t) * r, 0.02), rng.uniform(0.35, 0.6), rng.uniform(0.2, 0.32), 0.12 + 0.16 * back * rng.random(), seed=k)
    for x, y, r in ((-1.1, 2.12, 0.42), (1.35, 1.9, 0.34), (2.1, 0.5, 0.26)):
        K._snow_pile("Stone_TopSnow", (x, y, STONE), r, r * 0.45, 0.1, seed=int(x * 9))
    # small crystals grow out of the snow round it
    gems = [L.mat_crystal("M_Lobby_Gem0", "#7be4ff", glow=1.6, rough=0.12), L.mat_crystal("M_Lobby_Gem1", "#a98bff", glow=1.4, rough=0.12)]
    for k, (x, y, high) in enumerate(((-2.75, 0.75, 0.95), (-2.95, 0.35, 0.6), (-2.5, 1.25, 0.5), (2.72, -0.72, 0.7), (2.95, -0.4, 0.45), (-2.35, -1.75, 0.42), (0.9, 2.75, 0.75), (1.25, 2.85, 0.45))):
        o = L.crystal(f"Lobby_Gem_{k}", gems[k % 2], 0.13 * (high + 0.4), high, high * 0.45, rng)
        L.place(o, (x, y, -0.05), tilt=rng.uniform(0.1, 0.42), toward=math.atan2(y, x) + rng.uniform(-0.5, 0.5))
    lamp(-2.75, 0.5, 0.8, "#8fdcff", 26, radius=0.3, reach=1.6, kind="gem")
    lamp(1.05, 2.7, 0.7, "#a08bff", 18, radius=0.3, reach=1.3, kind="gem")
    lamp(2.8, -0.75, 0.6, "#8fdcff", 14, radius=0.25, reach=1.2, kind="gem")


# ------------------------------------------------------------------ the fire and who sits there

FIRE = (3.75, 1.7)


def fireplace():
    c = group("Fire", K.campfire)
    # (the flame itself burns live in the game, client/src/lobby/)
    for o in list(c.objects):
        if "Flame" in o.name:
            bpy.data.objects.remove(o)
    stand(c, FIRE[0], FIRE[1], size=0.92, z=0.0)
    lamp(FIRE[0] + 0.25, FIRE[1] - 0.45, 1.25, "#ff8a35", 230, radius=0.5, reach=6.0, kind="fire")
    bark = K._wood("M_Lobby_LogBark", "#6d4a30", "#3b2616", grain_scale=4.0)
    cut = S.mat_paint("M_Lobby_LogCut", "#d2a56c", rough=0.8)
    for k, (x, y, turn, long) in enumerate(((4.5, 4.2, 0.12, 3.0), (6.6, 2.6, 1.3, 2.5))):
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.42, depth=long, location=(x, y, ground_height(x, y) + 0.3), rotation=(0, math.pi / 2, turn))
        o = bpy.context.active_object
        o.name = f"Lobby_Log_{k}"
        o.data.materials.append(bark)
        o.data.materials.append(cut)
        for poly in o.data.polygons:
            if abs(poly.normal.z) > 0.9:
                poly.material_index = 1
        S.bevel(o, 0.04)
        c, s, up = math.cos(turn), math.sin(turn), ground_height(x, y) + 0.68
        snow_row(f"Lobby_LogSnow_{k}", (x + c * 0.35, y + s * 0.35, up), (x + c * 1.25, y + s * 1.25, up), 0.27, 0.11, seed=k)
    mug = S.mat_paint("M_Lobby_Mug", "#d9434f", rough=0.25, coat=0.8)
    x, y = 3.75, 4.1
    z = ground_height(x, y) + 0.7
    L.cylinder("Mug", mug, 0.17, 0.32, z, sides=28).location = (x, y, 0)
    V.ball("Marshmallow", (x, y, z + 0.33), (0.1, 0.1, 0.05), S.mat_paint("M_Lobby_Marshmallow", "#fff6ec", rough=0.7))
    # the husky sits by the fire and looks at you
    stand(bring("husky-sit"), 2.2, 3.25, turn=-1.9, size=1.25, z=0.02)


# ------------------------------------------------------------------ the cabin


def cabin():
    """A log cabin with its gable towards you: porch, door with a wreath, warm windows, thick snow."""
    logs = K._wood("M_Lobby_CabinLog", "#7a4e2e", "#442b19", grain_scale=2.2)
    ends = S.mat_paint("M_Lobby_CabinEnd", "#c0905a", rough=0.8)
    trim = K._wood("M_Lobby_CabinTrim", "#4d3120", "#2c1b10", grain_scale=2.0)
    white = S.mat_paint("M_Lobby_White", "#f2efe8", rough=0.5)
    glass = S.mat_paint("M_Lobby_Glass", "#ffc968", rough=0.15, emit=2.7, emit_color="#ffb043")
    curtain = S.mat_paint("M_Lobby_Curtain", "#c23a2e", rough=0.9, emit=1.5, emit_color="#d8421f")
    door = K._wood("M_Lobby_Door", "#8f2f2a", "#5d1a1a", grain_scale=2.0)
    brass = S.mat_metal("M_Lobby_Brass", "brass_light", rough=0.28)
    soft = snow("M_Lobby_RoofSnow", rough=0.7)
    W, D, H, TOP = 4.6, 7.4, 3.7, 7.2  # half the width, the depth, the walls, the ridge
    R = 0.245

    def log(x0, x1, y, z, r=R):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=r, depth=x1 - x0, location=((x0 + x1) / 2, y, z), rotation=(0, math.pi / 2, 0))
        o = bpy.context.active_object
        o.data.materials.append(logs)
        o.data.materials.append(ends)
        for p in o.data.polygons:
            p.use_smooth = abs(p.normal.z) < 0.9
            if abs(p.normal.z) > 0.9:
                p.material_index = 1
        return o

    # the front wall, up into the gable; the side wall that shows on the right
    k, z = 0, R
    while z < TOP - 0.55:
        half = W + 0.42 if z < H else (TOP - z) / (TOP - H) * (W + 0.1) - 0.15
        log(-half, half, 0, z)
        z += R * 1.86
        k += 1
    for k in range(8):
        z = R * 1.86 * (k + 0.5) + R
        for x in (-W, W):
            bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=R, depth=D + 0.8, location=(x, D / 2, z), rotation=(math.pi / 2, 0, 0))
            o = bpy.context.active_object
            o.data.materials.append(logs)
            o.data.materials.append(ends)
            for p in o.data.polygons:
                p.use_smooth = abs(p.normal.z) < 0.9
                if abs(p.normal.z) > 0.9:
                    p.material_index = 1

    def window(x, z, w, h, panes=(2, 2)):
        K._box("Win_Glass", (w, 0.1, h), (x, -R - 0.02, z), glass)
        for sx in (-1, 1):
            K._box("Win_Side", (0.16, 0.26, h + 0.3), (x + sx * (w / 2 + 0.05), -R - 0.05, z), white, bevel=0.03)
        for sz in (-1, 1):
            K._box("Win_Sill", (w + 0.46, 0.34 if sz < 0 else 0.26, 0.16), (x, -R - 0.08, z + sz * (h / 2 + 0.06)), white, bevel=0.03)
        for i in range(1, panes[0]):
            K._box("Win_Bar", (0.07, 0.16, h), (x - w / 2 + w * i / panes[0], -R - 0.06, z), white)
        for i in range(1, panes[1]):
            K._box("Win_Bar", (w, 0.16, 0.07), (x, -R - 0.06, z - h / 2 + h * i / panes[1]), white)
        snow_row("Win_Snow", (x - w / 2 - 0.12, -R - 0.14, z - h / 2 + 0.02), (x + w / 2 + 0.12, -R - 0.14, z - h / 2 + 0.02), 0.13, 0.1, seed=int(x * 10))
        for s in (-1, 1):
            # (drawn aside: wide at the top, narrow where they are tied)
            pts, n = [], 10
            for i in range(n + 1):
                v = i / n
                wide = w * (0.3 - 0.2 * math.sin(math.pi * min(1, v / 0.68) / 2) ** 2 + 0.1 * smooth(0.68, 1.0, v))
                pts.append((x + s * (w / 2 - wide), -R - 0.075, z + h / 2 - h * v))
                pts.append((x + s * w / 2, -R - 0.075, z + h / 2 - h * v))
            mesh("Win_Curtain", pts, [(2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2) for i in range(n)], curtain, soft=False)

    window(-2.35, 2.0, 1.75, 1.45)
    window(3.15, 2.05, 1.1, 1.35)
    # the round window in the gable
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.52, depth=0.1, location=(0, -R - 0.03, 5.15), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(glass)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.56, minor_radius=0.1, major_segments=48, location=(0, -R - 0.06, 5.15), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(white)
    for turn in (0, math.pi / 2):
        o = K._box("Win_Bar", (1.05, 0.12, 0.06), (0, -R - 0.08, 5.15), white)
        o.rotation_euler = (0, turn, 0)
    # the door
    dx = 0.75
    K._box("Door", (1.35, 0.16, 2.5), (dx, -R - 0.02, 1.55), door, bevel=0.03)
    for sx in (-1, 1):
        K._box("Door_Frame", (0.18, 0.3, 2.75), (dx + sx * 0.78, -R - 0.04, 1.62), white, bevel=0.03)
    K._box("Door_Top", (1.95, 0.34, 0.2), (dx, -R - 0.06, 2.98), white, bevel=0.03)
    K._box("Door_Glass", (0.62, 0.2, 0.5), (dx, -R - 0.03, 2.3), glass)
    V.ball("Door_Knob", (dx + 0.5, -R - 0.16, 1.45), (0.07, 0.07, 0.07), brass)
    green = S.mat_paint("M_Lobby_Wreath", "#2f6b45", rough=0.8)
    rng = random.Random(2)
    for i in range(60):
        t = math.tau * i / 60
        r = 0.34 + rng.uniform(-0.05, 0.05)
        o = V.ball("Wreath", (dx + math.cos(t) * r, -R - 0.2 + rng.uniform(-0.03, 0.03), 1.72 + math.sin(t) * r), (0.1, 0.06, 0.06), green)
        o.rotation_euler = (0, rng.uniform(0, 3), 0)
    red = S.mat_paint("M_Lobby_Berry", "#d62b40", rough=0.2, coat=0.8)
    for i in range(9):
        t = math.tau * (i + 0.4) / 9
        V.ball("Berry", (dx + math.cos(t) * 0.34, -R - 0.27, 1.72 + math.sin(t) * 0.34), (0.045,) * 3, red)
    # the porch
    plank = V.grained("M_Lobby_Porch", "#8b5e3c", 3)
    for i in range(5):
        K._box(f"Porch_{i}", (2 * W + 0.6, 0.46, 0.14), (0, -0.55 - i * 0.49, 0.2), plank, bevel=0.03)
    for i, up in enumerate((0.1, -0.06)):
        K._box(f"Porch_Step_{i}", (2.4, 0.44, 0.14), (dx, -3.05 - i * 0.42, up), plank, bevel=0.03)
    for x in (-W, -0.45, 2.0, W):
        K._box("Porch_Post", (0.24, 0.24, 3.0), (x, -2.55, 1.7), trim, bevel=0.04)
    K._box("Porch_Beam", (2 * W + 0.6, 0.26, 0.28), (0, -2.55, 3.25), trim, bevel=0.04)
    for x0, x1 in ((-W, -0.45), (2.0, W)):
        K._box("Porch_Rail", (x1 - x0, 0.14, 0.14), ((x0 + x1) / 2, -2.55, 1.05), trim, bevel=0.03)
        n = int((x1 - x0) / 0.42)
        for i in range(1, n):
            K._box("Porch_Bar", (0.09, 0.09, 0.8), (x0 + (x1 - x0) * i / n, -2.55, 0.65), trim)
        snow_row("Porch_RailSnow", (x0 + 0.2, -2.55, 1.13), (x1 - 0.2, -2.55, 1.13), 0.12, 0.09, seed=int(x0))

    # roofs with thick snow on them
    def blanket(name, p, along, down, thick, seed, over=0.22):
        """a quilt of snow on a slope: `p` its upper corner, `along` the ridge, `down` the slope"""
        along, down, p = Vector(along), Vector(down), Vector(p)
        up = along.cross(down).normalized()
        if up.z < 0:
            up = -up
        nu, nv = 46, 26
        top, bottom = [], []
        for i in range(nu + 1):
            for j in range(nv + 1):
                u, v = i / nu, j / nv
                wave = 0.09 * noise.noise(Vector((u * 7 + seed, 2.0, 0)))
                at = p + along * u + down * (v * (1 + (over + wave) / down.length))
                eu, ev = min(u, 1 - u) * along.length, min(v + 0.4, 1 - v) * down.length
                edge = (1 - (1 - min(1, eu / 0.3)) ** 2.4) * (1 - (1 - min(1, ev / 0.3)) ** 2.4)
                lump = 1 + 0.35 * noise.noise(Vector((at.x * 0.9, at.y * 0.9, seed)))
                top.append(at + up * (thick * lump * max(0.0, edge) ** 0.6 + 0.02))
                bottom.append(at)
        n = nv + 1
        faces = [(i * n + j, (i + 1) * n + j, (i + 1) * n + j + 1, i * n + j + 1) for i in range(nu) for j in range(nv)]
        mesh(name, [tuple(v) for v in top], faces, soft)

    over = 1.0  # how far the roof reaches past the wall
    slope = Vector((W + 0.75, 0, -(TOP - H) * (W + 0.75) / W))
    for s in (-1, 1):
        d = Vector((slope.x * s, 0, slope.z))
        mid = Vector((0, (D - over) / 2, TOP + 0.05)) + d / 2
        o = K._box("Roof", (d.length, D + over, 0.2), mid, trim, bevel=0.03)
        o.rotation_euler = (0, math.atan2(-d.z, d.x), 0) if s > 0 else (0, math.atan2(-d.z, d.x), 0)
        o = K._box("Roof_Barge", (d.length + 0.1, 0.14, 0.42), Vector((0, -over - 0.05, TOP + 0.02)) + d / 2, white, bevel=0.04)
        o.rotation_euler = (0, math.atan2(-d.z, d.x), 0)
        blanket(f"Roof_Snow_{s}", (0, -over - 0.12, TOP + 0.16), (0, D + over + 0.2, 0), d, 0.42, seed=3 + s)
    snow_row("Roof_Ridge", (0, -over + 0.12, TOP + 0.3), (0, D, TOP + 0.3), 0.42, 0.26, seed=4)
    # the porch's own roof leans against the front
    d = Vector((0, -2.75, -0.85))
    mid = Vector((0, -0.25, 4.15)) + d / 2
    o = K._box("PorchRoof", (2 * W + 1.2, d.length, 0.16), mid, trim, bevel=0.03)
    o.rotation_euler = (math.atan2(-d.z, -d.y), 0, 0)
    blanket("PorchRoof_Snow", (-W - 0.62, -0.2, 4.24), (2 * W + 1.24, 0, 0), d, 0.3, seed=8, over=0.12)
    # icicles
    ice = S.mat_ice("M_Lobby_Ice", "#cfeefb", 0.05)
    rng = random.Random(7)
    for i in range(46):
        x = -W - 0.5 + (2 * W + 1.0) * (i + rng.uniform(-0.3, 0.3)) / 45
        n = rng.uniform(0.12, 0.5) * (1.3 if i % 7 == 3 else 1)
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.045, radius2=0.004, depth=n, location=(x, -3.02, 3.26 - n / 2), rotation=(math.pi, 0, 0))
        bpy.context.active_object.data.materials.append(ice)
        S.shade_smooth(bpy.context.active_object)
    # the chimney
    brick = L.mat_snowy("M_Lobby_Chimney", "#6f757f", snow_from=0.8, snow_to=0.95)
    rng = random.Random(4)
    for k in range(6):
        for sx in (-0.28, 0.28):
            K._box("Chimney", (0.56 + rng.uniform(-0.04, 0.05), 1.05, 0.42), (2.7 + sx + (0.1 if k % 2 else 0), 3.4, 5.0 + k * 0.42), brick, bevel=0.06)
    K._box("Chimney_Cap", (1.45, 1.35, 0.18), (2.7, 3.4, 7.5), trim, bevel=0.04)
    K._snow_pile("Chimney_Snow", (2.7, 3.4, 7.6), 0.72, 0.62, 0.22, seed=1)
    # a lantern by the door
    glow = S.mat_paint("M_Lobby_LampGlass", "#ffd58a", rough=0.2, emit=8.0, emit_color="#ffc05c")
    iron = S.mat_paint("M_Lobby_Iron", "#22252c", rough=0.45, metal=0.6)
    L.cylinder("PorchLamp", glow, 0.13, 0.3, 2.35, sides=12).location = (-0.3, -R - 0.32, 0)
    L.cylinder("PorchLampTop", iron, 0.18, 0.07, 2.66, sides=12).location = (-0.3, -R - 0.32, 0)
    L.cylinder("PorchLampFoot", iron, 0.17, 0.06, 2.3, sides=12).location = (-0.3, -R - 0.32, 0)


CABIN = (-6.7, 14.6, 0.05)


def place_cabin():
    x, y, turn = CABIN
    stand(group("Cabin", cabin), x, y, turn=turn, z=0.85)
    m = Matrix.Translation((x, y, 0.85)) @ Matrix.Rotation(turn, 4, "Z")

    def at(px, py, pz):
        return m @ Vector((px, py, pz))

    # light falls out of the windows and the door onto the porch and the snow
    for px, py, pz, power, r in ((-0.3, -0.7, 2.4, 95, 0.12), (-2.35, -1.0, 2.0, 60, 0.5), (3.15, -1.0, 2.0, 45, 0.4)):
        p = at(px, py, pz)
        lamp(p.x, p.y, p.z, "#ffb95e", power, radius=r)
    for px, pz, reach, kind in ((-2.35, 2.0, 1.9, "window"), (3.15, 2.05, 1.4, "window"), (0, 5.15, 1.0, "window"), (-0.3, 2.5, 1.2, "lamp")):
        p = at(px, -0.35, pz)
        GLOWS.append((round(p.x, 2), round(p.y, 2), round(p.z, 2), reach, "#ffb45a", kind))
    p = at(0.4, -5.2, 1.6)
    lamp(p.x, p.y, p.z, "#ffb95e", 120, radius=1.2)
    p = at(2.7, 3.4, 7.8)
    GLOWS.append((round(p.x, 2), round(p.y, 2), round(p.z, 2), 0, "#ffffff", "smoke"))
    # bulbs along the edges of the gable
    for s in (-1, 1):
        a, b = at(0, -1.2, 7.05), at(s * 5.3, -1.2, 2.95)
        bulbs(a, b, 17, sag=0.0, wire=False)
    return at


# ------------------------------------------------------------------ lights on strings

BULB = ("#ff5a5a", "#ffcf70", "#63e08a", "#58c4ff")
count = 0


def bulbs(a, b, n, sag=0.8, wire=True):
    global count
    mats = [S.mat_paint(f"M_Lobby_Bulb_{i}", c, rough=0.2, emit=5.5, emit_color=c) for i, c in enumerate(BULB)]
    pts = []
    for i in range(n + 1):
        t = i / n
        pts.append(Vector(a).lerp(Vector(b), t) - Vector((0, 0, sag * 4 * t * (1 - t))))
    if wire:
        V.tube("Wire", [tuple(p) for p in pts], 0.018, S.mat_paint("M_Lobby_Wire", "#141a1c", rough=0.7))
    for p in pts[:-1] if wire else pts:
        i = count % 4
        count += 1
        V.ball("Bulb", (p.x, p.y, p.z - 0.09), (0.075, 0.075, 0.105), mats[i])
        GLOWS.append((round(p.x, 2), round(p.y, 2), round(p.z - 0.09, 2), 0.55, BULB[i], "bulb"))


def lantern(x, y, turn=0.0, power=70):
    """an iron storm lantern on a post"""
    iron = S.mat_paint("M_Lobby_Iron", "#22252c", rough=0.45, metal=0.6)
    wood = K._wood("M_Lobby_Post", "#7a5233", "#4a2f1b", grain_scale=3.0)
    glow = S.mat_paint("M_Lobby_LampGlass", "#ffd58a", rough=0.2, emit=8.0, emit_color="#ffc05c")
    z = ground_height(x, y)
    L.cylinder("Post", wood, 0.11, 2.5, z - 0.3, sides=16).location = (x, y, 0)
    ox, oy = x + math.cos(turn) * 0.5, y + math.sin(turn) * 0.5
    V.tube("Arm", [(x, y, z + 1.95), (x + math.cos(turn) * 0.28, y + math.sin(turn) * 0.28, z + 2.16), (ox, oy, z + 2.1)], 0.035, iron)
    V.tube("Hook", [(ox, oy, z + 2.1), (ox, oy, z + 1.98)], 0.018, iron)
    for zz, rad, high in ((1.42, 0.17, 0.07), (1.8, 0.18, 0.06)):
        L.cylinder("LanternRing", iron, rad, high, z + zz, sides=8).location = (ox, oy, 0)
    L.cylinder("LanternGlass", glow, 0.125, 0.33, z + 1.48, sides=16).location = (ox, oy, 0)
    for k in range(4):
        t = math.tau * (k + 0.5) / 4
        V.tube("LanternBar", [(ox + math.cos(t) * 0.155, oy + math.sin(t) * 0.155, z + 1.45), (ox + math.cos(t) * 0.155, oy + math.sin(t) * 0.155, z + 1.83)], 0.014, iron)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.21, radius2=0.05, depth=0.17, location=(ox, oy, z + 1.94))
    bpy.context.active_object.data.materials.append(iron)
    K._snow_pile("PostSnow", (x, y, z + 2.2), 0.13, 0.13, 0.09, seed=int(x * 7 + y))
    lamp(ox, oy, z + 1.62, "#ffb45a", power, radius=0.14, reach=2.4)


# ------------------------------------------------------------------ the wood


def upright_star(size):
    star = pines.star_object("Lobby_Star", 0.85 * size, 0.36 * size, 0.2 * size)
    star.rotation_euler = (math.pi / 2, 0, 0)
    star.data.materials.append(S.mat_paint("M_Lobby_StarGlow", "brass_light", metal=0.2, rough=0.3, emit=2.2, emit_color="#ffd67a"))
    return star


def christmas_tree():
    x, y = 4.7, 9.8

    def build():
        pines.pine("LobbyTree", 1, size=1.0, tiers=7, snow=0.35, shapes=("narrow", "wide"))
        pines.ornaments("LobbyTree", 1, size=1.0, tiers=7, count=64, lights=110)
        old = next(o for o in bpy.context.scene.objects if o.name.startswith("LobbyTree_Star"))
        at = old.location.copy()
        bpy.data.objects.remove(old)
        upright_star(1.0).location = at - Vector((0, 0, 0.25))

    c = group("LobbyTree", build)
    z = ground_height(x, y) - 0.4
    e = stand(c, x, y, turn=0.4, size=0.755, z=z)
    bpy.context.view_layer.update()
    for o in c.objects:
        if "_Light" in o.name:
            p = e.matrix_world @ o.location
            if p.y < y + 0.6:
                GLOWS.append((round(p.x, 2), round(p.y, 2), round(p.z, 2), 0.45, "#ffcf70", "bulb"))
        if o.name.startswith("Lobby_Star"):
            p = e.matrix_world @ o.location
            GLOWS.append((round(p.x, 2), round(p.y, 2), round(p.z, 2), 1.7, "#ffe09a", "star"))
    lamp(x, y - 3.2, 3.0, "#ffd27a", 150, radius=1.0)
    lamp(x, y - 0.4, 7.9, "#ffd27a", 60, radius=0.6)
    paper = {
        "red": S.mat_paint("M_Lobby_PaperRed", "cranberry", rough=0.4, coat=0.4),
        "green": S.mat_paint("M_Lobby_PaperGreen", "#2f7a55", rough=0.4, coat=0.4),
        "blue": S.mat_paint("M_Lobby_PaperBlue", "#2f5fb5", rough=0.4, coat=0.4),
        "cream": S.mat_paint("M_Lobby_PaperCream", "#f1e6d0", rough=0.5, coat=0.3),
        "violet": S.mat_paint("M_Lobby_PaperViolet", "#7a4fd0", rough=0.4, coat=0.4),
    }
    gold = S.mat_paint("M_Lobby_RibbonGold", "brass_light", rough=0.3, metal=0.3, coat=0.6)
    red = S.mat_paint("M_Lobby_RibbonRed", "#d02b45", rough=0.35, coat=0.6)
    white = S.mat_paint("M_Lobby_RibbonWhite", "#f7f3ea", rough=0.4, coat=0.4)
    for i, (px, py, w, d, h, p, r, t) in enumerate((
        (2.75, 7.3, 1.25, 1.05, 1.0, "blue", gold, 0.35),
        (4.15, 6.6, 1.0, 1.0, 0.75, "green", red, -0.3),
        (5.45, 6.8, 1.45, 1.0, 1.15, "red", gold, 0.15),
        (1.9, 8.3, 0.8, 0.8, 1.2, "violet", white, 0.7),
        (6.75, 7.3, 0.95, 0.95, 0.8, "cream", red, 0.5),
        (3.4, 7.9, 0.9, 0.9, 1.5, "cream", red, -0.2),
    )):
        K._present(f"Lobby_Gift_{i}", (px, py, ground_height(px, py) - 0.06), w, d, h, paper[p], r, rot=t)


def forest():
    """pines all round, close ones first; every fifth has lights"""
    kinds = []
    for k, (tiers, bits, shapes) in enumerate(((7, 0.75, ("narrow", "wide")), (6, 0.9, ("wide", "narrow")), (8, 0.55, ("ragged", "wide")), (7, 0.95, ("wide", "ragged")))):
        kinds.append((tiers, group(f"Pine{k}", lambda k=k, tiers=tiers, bits=bits, shapes=shapes: pines.pine(f"LobbyPine{k}", 40 + k, size=1.0, tiers=tiers, snow=bits, shapes=shapes, spread=0.82))))

    def lit():
        pines.pine("LobbyLit", 4, size=1.0, tiers=7, snow=0.7, shapes=("wide", "narrow"), spread=0.82)
        pines.fairy_lights("LobbyLit", 4, size=0.86, tiers=7)

    lit = group("PineLit", lit)
    rng = random.Random(21)
    spots = [
        # by hand, where they frame the clearing
        (-12.0, 5.6, 1.0, 0), (-14.0, 9.5, 1.2, 2), (11.8, 6.8, 0.95, 1), (14.6, 2.4, 1.1, 3), (12.8, 13.0, 1.1, 0), (-14.8, 1.0, 1.1, 3),
        (8.4, 18.6, 0.92, 3), (-14.4, 19.5, 1.2, 1), (17.6, 8.6, 1.4, 2), (-18.6, 6.0, 1.4, 0), (-12.2, 14.6, 1.0, 2), (12.6, 21.0, 1.0, 0),
    ]
    for x, y, size, k in spots:
        stand(kinds[k][1], x, y, turn=rng.uniform(0, 6.28), size=size, z=ground_height(x, y) - 0.5)
    for x, y, size in ((8.6, 12.4, 0.72), (-11.0, 10.6, 0.85), (17.0, 14.0, 1.2), (-17.4, 13.0, 1.2)):
        e = stand(lit, x, y, turn=rng.uniform(0, 6.28), size=size, z=ground_height(x, y) - 0.4)
        bpy.context.view_layer.update()
        for o in lit.objects:
            if "_Light" in o.name:
                p = e.matrix_world @ o.location
                if p.y < y + 0.4:
                    GLOWS.append((round(p.x, 2), round(p.y, 2), round(p.z, 2), 0.4, "#ffcf70", "bulb"))
        lamp(x, y - 3.0 * size, 3.2, "#ffd27a", 70, radius=1.0)
    y = 24.0
    while y < 66:
        x = -y * 1.15 - 6
        while x < y * 1.15 + 6:
            px, py = x + rng.uniform(-1.4, 1.4), y + rng.uniform(-1.8, 1.8)
            # open in the middle, where you look down into the valley
            side = abs(px) / (py - EYE.y)
            if side > 0.115 and not (abs(px - CABIN[0]) < 6 and py < 24):
                tiers, c = kinds[rng.randrange(4)]
                size = rng.uniform(0.62, 0.86) + 0.55 * smooth(0.18, 0.55, side) + 0.006 * (py - 24)
                stand(c, px, py, turn=rng.uniform(0, 6.28), size=size * smooth(0.09, 0.2, side) ** 0.35, z=ground_height(px, py) - 0.5)
            x += rng.uniform(3.4, 5.2)
        y += 4.6
    # bushes and rocks at the edge of the clearing
    shrub = group("Shrub", pines.build_shrub)
    for x, y, size in ((-7.6, 4.6, 0.8), (8.8, 4.6, 0.75), (10.6, 0.4, 0.9), (-10.4, -0.6, 0.9), (0.9, 12.6, 0.8), (-1.6, 14.8, 0.9)):
        stand(shrub, x, y, turn=x, size=size, z=ground_height(x, y) - 0.1)
    rock = L.mat_snowy("M_Lobby_Rock", "#69717c", snow_from=0.3, snow_to=0.6)
    for k, (x, y, r) in enumerate(((-7.2, 1.2, 0.8), (-8.2, 1.9, 0.5), (8.6, 0.2, 0.9), (9.6, -1.4, 0.6), (-8.8, -4.6, 0.9), (7.4, -5.6, 0.7))):
        o = L.rock(f"Lobby_Rock_{k}", rock, r, r * 0.8, rng, subdiv=3, rough=0.16)
        o.location = (x, y, ground_height(x, y) - 0.1)
        S.shade_smooth(o)
        S.bevel(o, 0.08 * r, segments=3, limit_deg=20)
        K._snow_pile(f"Lobby_RockSnow_{k}", (x, y + 0.1 * r, ground_height(x, y) - 0.1 + r * 0.72), r * 0.72, r * 0.6, r * 0.2, seed=k)


def near():
    ground()
    stone()
    fireplace()
    at = place_cabin()
    christmas_tree()
    forest()
    stand(bring("sled-red"), -4.5, 3.4, turn=-0.7, size=0.92, z=ground_height(-4.5, 3.4) + 0.02)
    stand(group("Snowman", northpole.snowman), -7.7, 7.4, turn=0.45, size=0.8)
    lantern(-2.95, 2.35, turn=-0.5, power=70)
    lantern(7.3, 5.2, turn=2.6, power=60)
    lantern(-1.75, 7.4, turn=2.4, power=60)
    # strings of lights over the clearing
    pole = K._wood("M_Lobby_Pole", "#6d4a30", "#3b2616", grain_scale=3.0)
    a, b = (2.05, 11.2), (9.4, 5.4)
    for x, y in (a, b):
        L.cylinder("LightPole", pole, 0.1, 5.4, -0.4, sides=14).location = (x, y, 0)
        K._snow_pile("PoleSnow", (x, y, 5.0), 0.14, 0.14, 0.1, seed=int(x * 3))
    corner = at(4.9, -2.9, 3.35)
    bulbs(corner, (a[0], a[1], 4.85), 13, sag=0.55)
    bulbs((a[0], a[1], 4.85), (b[0], b[1], 4.85), 20, sag=0.75)
    bulbs(at(-4.9, -2.9, 3.35), (-13.0, 8.6, 5.0), 12, sag=0.6)


# ------------------------------------------------------------------ far away


def far():
    """the valley with the Heart, hills full of trees, and the mountains"""
    white = snow("M_Lobby_FarSnow", tint="#cfdcf2")
    rock = L.mat_snowy("M_Lobby_Mountain", "#4a5a86", snow_from=0.42, snow_to=0.62, noise_scale=0.05)

    def ridge(name, y, x0, x1, base, tops, rough, seed, mat, deep):
        """a chain of peaks; `tops` = (x, height, width)"""
        nx, ny = 260, 34
        verts = []
        for j in range(ny + 1):
            v = j / ny
            for i in range(nx + 1):
                x = x0 + (x1 - x0) * i / nx
                h = 0.0
                for px, top, w in tops:
                    d = abs(x - px) / w
                    h = max(h, top * max(0.0, 1 - d) ** 1.15)
                n = Vector((x * 0.035, v * 2.2, seed))
                h *= 0.8 + 0.42 * abs(noise.noise(n)) + 0.16 * noise.noise(n * 2.7)
                fold = math.sin(math.pi * min(1.0, v)) ** 0.9
                h = h * fold + rough * noise.noise(Vector((x * 0.13, v * 9, seed + 5))) * fold * (0.3 + h * 0.03)
                verts.append((x, y + deep * (v - 0.5), base + h))
        n = nx + 1
        mesh(name, verts, [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(ny) for i in range(nx)], mat, soft=False)

    ridge("Peaks_Back", 330, -380, 380, -6, [(-250, 44, 90), (-168, 34, 70), (-96, 55, 90), (-30, 40, 64), (40, 36, 60), (100, 53, 84), (168, 38, 64), (232, 56, 100), (310, 40, 90)], 2.0, 1.0, rock, 120)
    ridge("Peaks_Front", 215, -260, 260, -6, [(-196, 25, 70), (-120, 18, 56), (-62, 22, 46), (74, 19, 46), (130, 16, 56), (182, 26, 66), (240, 20, 60)], 1.4, 7.0, rock, 80)
    # the hills in front of them
    def hill(x, y):
        return 7.5 * noise.noise(Vector((x * 0.021, y * 0.021, 3))) + 3.0 * noise.noise(Vector((x * 0.06, y * 0.06, 8))) - 1.5 + max(0, (y - 120)) * 0.03 - 4.5 * math.exp(-((x / 30) ** 2))

    xs = [x * 2.4 for x in range(-80, 81)]
    ys = [60 + 2.4 * k for k in range(52)]
    verts = [(x, y, hill(x, y)) for y in ys for x in xs]
    n = len(xs)
    mesh("Hills", verts, [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(len(ys) - 1) for i in range(n - 1)], white)
    tree = group("FarPine", lambda: pines.pine("FarPine", 60, size=1.0, tiers=6, snow=0.8, spread=0.75))
    rng = random.Random(77)
    for _ in range(720):
        x, y = rng.uniform(-170, 170), rng.uniform(70, 180)
        if abs(x) < 17 and y > 104:
            continue
        if noise.noise(Vector((x * 0.03, y * 0.03, 30))) < -0.12:
            continue
        stand(tree, x, y, turn=rng.uniform(0, 6), size=rng.uniform(0.9, 1.5), z=hill(x, y) - 0.4)
    # the Heart: a crown of crystals with the light inside
    core = L.mat_crystal("M_Lobby_Heart", "#8a5cff", glow=0.75, rough=0.1)
    pale = L.mat_crystal("M_Lobby_HeartPale", "#62cdf5", glow=0.95, rough=0.1)
    x, y = 0.0, 138.0
    z = hill(x, y) - 1.0
    rng = random.Random(3)
    for k, (dx, dy, high, wide, lean, mat) in enumerate((
        (0, 0, 25, 2.9, 0.03, core), (-4.2, -1, 17, 2.2, 0.2, pale), (4.6, -0.5, 18.5, 2.3, 0.2, core), (-7.4, 0.8, 11, 1.8, 0.36, core), (7.8, 0.6, 12, 1.8, 0.34, pale),
        (2.0, -3.4, 12.5, 1.7, 0.14, pale), (-2.0, -3.6, 9.5, 1.6, 0.2, core), (10.6, 0.5, 6.5, 1.3, 0.5, core), (-10.2, 0.2, 6, 1.3, 0.5, pale), (5.2, -4.0, 6.5, 1.2, 0.34, core), (-5.4, -4.2, 5.6, 1.2, 0.36, pale),
    )):
        o = L.crystal(f"Heart_{k}", mat, wide, high, high * 0.34, rng)
        L.place(o, (x + dx, y + dy, z), tilt=lean, toward=0.0 if dx > 0 else math.pi)
    lamp(x, y - 14, z + 7, "#9b8bff", 16000, radius=4)
    lamp(x - 16, y - 6, z + 20, "#8fe6ff", 9000, radius=3)
    GLOWS.append((x, y, round(z + 11, 2), 17.0, "#9d86ff", "heart"))


# ------------------------------------------------------------------ rendering


def shines(mat):
    b = mat.node_tree.nodes.get("Principled BSDF")
    if b is None:
        return any(n.type == "EMISSION" for n in mat.node_tree.nodes)
    s = b.inputs["Emission Strength"]
    return s.is_linked or s.default_value > 1.3


def only_glow():
    """The bulbs and flames are seen, but the lamps do the lighting (see camp.py)."""
    for o in bpy.data.objects:
        if o.type == "MESH" and any(m.material and m.material.use_nodes and shines(m.material) for m in o.material_slots):
            o.visible_diffuse = False
            o.visible_glossy = False
            o.visible_shadow = False


def screen(cam, scene):
    """where a place in the scene is in the picture, 0..1 from the left and from the top"""
    from bpy_extras.object_utils import world_to_camera_view

    def at(x, y, z):
        p = world_to_camera_view(scene, cam, Vector((x, y, z)))
        return round(p.x, 4), round(1 - p.y, 4), p.z

    return at


def far_away(depth):
    """0 where you stand, 1 endlessly far away: how much something moves when the eye does"""
    return 1 - (Vector((0, 0, STONE)) - EYE).dot((AIM - EYE).normalized()) / depth


def shoot(name, build):
    GLOWS.clear()
    scene = S.new_scene(f"Prismfall_Lobby_{name}", samples=40)
    scene.cycles.max_bounces = 4
    scene.cycles.sample_clamp_indirect = 2.5
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    scene.cycles.denoising_prefilter = "ACCURATE"
    r = scene.render
    r.film_transparent = True
    r.resolution_x, r.resolution_y = SIZE
    r.resolution_percentage = PERCENT
    if PERCENT < 100:
        scene.cycles.samples = 16
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*S.rgb("#4468b8"), 1.0)
    bg.inputs["Strength"].default_value = 0.42
    # the moon, as the game lights the character: from the top left, a little towards you
    sun("L_Moon", (-0.47, -0.37, 0.80), (0.62, 0.76, 1.0), 1.25, 4.0)
    # the aurora behind everything touches the edges
    sun("L_Aurora", (0.25, 0.9, 0.42), (0.45, 1.0, 0.86), 0.55, 30.0)
    data = bpy.data.cameras.new("CAM_Lobby")
    data.lens = LENS
    data.clip_end = 900
    cam = bpy.data.objects.new("CAM_Lobby", data)
    scene.collection.objects.link(cam)
    cam.location = EYE
    cam.rotation_euler = (AIM - EYE).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    build()
    if name != "far":
        # the light you stand in
        data = bpy.data.lights.new("L_You", "SPOT")
        data.energy = 950
        data.color = S.rgb("#ffe6c4")
        data.spot_size = math.radians(30)
        data.spot_blend = 1.0
        data.shadow_soft_size = 0.9
        o = bpy.data.objects.new("L_You", data)
        scene.collection.objects.link(o)
        o.location = (-3.2, -4.6, 9.5)
        o.rotation_euler = (Vector((0, 0, 0.3)) - o.location).to_track_quat("-Z", "Y").to_euler()
    only_glow()
    bpy.context.view_layer.update()
    at = screen(cam, scene)
    lights = []
    for x, y, z, reach, color, kind in GLOWS:
        px, py, depth = at(x, y, z)
        qx, _, _ = at(x + reach, y, z)
        if -0.05 < px < 1.05 and -0.05 < py < 1.05 and depth > 0:
            lights.append([px, py, round(qx - px, 4), color, kind, round(far_away(depth), 3)])
    print("BUILT", name, len(bpy.data.objects), "objects", len(lights), "lights", flush=True)
    return scene, at, lights


def render(scene, name):
    scene.render.filepath = os.path.join(OUT, f"lobby-{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


def depth(scene):
    """the same picture with nothing but the distance: 0 at 14 units, 1 at 90"""
    mat = bpy.data.materials.new("M_Depth")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    cam = nt.nodes.new("ShaderNodeCameraData")
    span = nt.nodes.new("ShaderNodeMapRange")
    span.inputs["From Min"].default_value, span.inputs["From Max"].default_value = 14, 90
    glow = nt.nodes.new("ShaderNodeEmission")
    end = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(cam.outputs["View Z Depth"], span.inputs["Value"])
    nt.links.new(span.outputs["Result"], glow.inputs["Color"])
    nt.links.new(glow.outputs["Emission"], end.inputs["Surface"])
    scene.view_layers[0].material_override = mat
    for o in scene.objects:
        if o.type == "LIGHT":
            o.hide_render = True
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = "Raw"
    render(scene, "depth")


def main():
    os.makedirs(OUT, exist_ok=True)
    info = {}
    path = os.path.join(OUT, "lobby.json")
    if os.path.exists(path):
        info = json.load(open(path))
    if "far" in WHAT or "lights" in WHAT:
        scene, _, lights = shoot("far", far)
        info["far"] = lights
        if "far" in WHAT:
            render(scene, "far")
    if {"near", "depth", "lights"} & set(WHAT):
        scene, at, lights = shoot("near", near)
        info["near"] = lights
        feet, head = at(0, 0, STONE), at(0, 0, STONE + 1)
        info["stand"] = {"x": feet[0], "y": feet[1], "unit": round(feet[1] - head[1], 5)}
        info["size"] = SIZE
        info["camera"] = {"eye": list(EYE), "aim": list(AIM), "lens": LENS}
        info["fire"] = [*FIRE, 0.0]
        if "near" in WHAT:
            render(scene, "near")
        if "depth" in WHAT:
            depth(scene)
    json.dump(info, open(path, "w"))


if __name__ == "__main__":
    main()
