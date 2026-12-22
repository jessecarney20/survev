"""
The winter camp behind your character on the Loadout screen (client/src/ui/loadoutScene.ts):
one picture from straight above, at dusk. You stand on a knitted rug by the campfire;
round it a decorated tree with presents, a snowman, a parked snowmobile, a cabin with
its lights on, lanterns and lit pines.

    blender -b --factory-startup -P client/art/prismfall3d/camp.py -- OUT_DIR
    python3 client/art/prismfall3d/render_camp.py OUT_DIR [PERCENT]
    python3 client/art/prismfall3d/finish_camp.py OUT_DIR

The first step builds the scene and saves it (blend/camp.blend). Rendering is a step of its
own because night pictures need a denoiser, which Ubuntu's Blender comes without: the
official module from PyPI (pip install bpy) has one.

The middle of the rug is (0, 0), where the game draws the character. Everything within
4 units of it is seen on every screen; the menu covers x -14..-4 or so, and only wide
monitors see the outer parts. The lamps' places go into camp-lights.json: the game lets
them twinkle.
"""

import json
import math
import os
import random
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Matrix, Vector, noise  # noqa: E402

import lib3d as L  # noqa: E402
import northpole  # noqa: E402
import pines  # noqa: E402
import roofs  # noqa: E402
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import vehicles as V  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
OUT = ARGS[0] if ARGS else "/tmp/prismfall3d-renders"

# what the picture shows, in units: x from -29 to 23, y from -13 to 14
X0, X1, Y0, Y1 = -29.0, 23.0, -13.0, 14.0
PPU = 56

LIGHTS = []  # (x, y, reach in units, colour, kind) for the game


# ------------------------------------------------------------------ helpers


def put(build, x, y, turn=0.0, size=1.0, z=0.0):
    """Run a builder of the kit, which works at the origin, and move what it made to its place."""
    before = set(bpy.context.scene.objects)
    build()
    bpy.context.view_layer.update()
    made = [o for o in bpy.context.scene.objects if o not in before]
    m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Scale(size, 4)
    for o in made:
        if o.parent is None:
            o.matrix_world = m @ o.matrix_world
    bpy.context.view_layer.update()
    return made


def lamp(x, y, z, color, power, radius=0.25, reach=None, kind="lamp"):
    """a light that shines on the scene, and its place for the game"""
    data = bpy.data.lights.new("L_Camp", "POINT")
    data.energy = power
    data.color = S.rgb(color)
    data.shadow_soft_size = radius
    o = bpy.data.objects.new("L_Camp", data)
    bpy.context.scene.collection.objects.link(o)
    o.location = (x, y, z)
    if reach:
        LIGHTS.append((round(x, 2), round(y, 2), reach, color, kind))
    return o


def path_y(x):
    """the path: from the camp to the left past the cabin's door, and off to the right"""
    return -0.6 + 1.1 * math.sin(x * 0.21) - 0.05 * x


def ground_height(x, y):
    """Soft drifts, trodden down round the rug and along the path to the cabin."""
    h = 0.55 * noise.noise(Vector((x * 0.09, y * 0.09, 3.7))) + 0.24 * noise.noise(Vector((x * 0.23, y * 0.23, 9.1)))
    h += 0.05 * noise.noise(Vector((x * 0.9, y * 0.9, 1.3)))
    d = math.hypot(x, y + 0.4)
    flat = smooth(6.6, 4.0, d)
    path = smooth(2.3, 1.2, abs(y - path_y(x))) * (0.85 if x > 0 else 1.0)
    t = max(flat, path)
    trodden = -0.16 + 0.07 * noise.noise(Vector((x * 1.5, y * 1.5, 5.5))) + 0.035 * noise.noise(Vector((x * 3.6, y * 3.6, 2.2)))
    rim = 0.16 * math.exp(-(((t - 0.35) / 0.2) ** 2))
    return h * (1 - t) + trodden * t + rim


def smooth(a, b, v):
    t = max(0.0, min(1.0, (v - a) / (b - a)))
    return t * t * (3 - 2 * t)


def ground():
    step = 0.16
    nx, ny = int((X1 - X0 + 4) / step), int((Y1 - Y0 + 4) / step)
    x0, y0 = X0 - 2, Y0 - 2
    prints = footprints()
    cells = {}
    for p in prints:
        cells.setdefault((int(p[0] // 1), int(p[1] // 1)), []).append(p)
    verts = []
    for j in range(ny + 1):
        for i in range(nx + 1):
            x, y = x0 + i * step, y0 + j * step
            z = ground_height(x, y)
            cx, cy = int(x // 1), int(y // 1)
            for a in range(cx - 1, cx + 2):
                for b in range(cy - 1, cy + 2):
                    for px, py, dx, dy in cells.get((a, b), ()):
                        u = (x - px) * dx + (y - py) * dy
                        v = -(x - px) * dy + (y - py) * dx
                        q = (u / 0.42) ** 2 + (v / 0.24) ** 2
                        if q < 2.2:
                            z += -0.13 * smooth(1.15, 0.5, q) + 0.04 * math.exp(-(((q - 1.5) / 0.35) ** 2))
            verts.append((x, y, z))
    faces = [
        (j * (nx + 1) + i, j * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i + 1, (j + 1) * (nx + 1) + i)
        for j in range(ny)
        for i in range(nx)
    ]
    me = bpy.data.meshes.new("Camp_Snow")
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new("Camp_Snow", me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(S.mat_snow("M_Camp_Ground", rough=0.8))
    S.shade_smooth(o)
    return o


def footprints():
    """(x, y, direction) of every step: along the path, and a few round the fire and the tree"""
    rng = random.Random(12)
    out = []

    def walk(points, stride=0.95, side=0.3):
        k = 0
        for (ax, ay), (bx, by) in zip(points, points[1:]):
            d = math.hypot(bx - ax, by - ay)
            dx, dy = (bx - ax) / d, (by - ay) / d
            for i in range(int(d / stride)):
                s = side if k % 2 else -side
                k += 1
                t = (i + 0.5) * stride
                x = ax + dx * t - dy * s + rng.uniform(-0.07, 0.07)
                y = ay + dy * t + dx * s + rng.uniform(-0.07, 0.07)
                if math.hypot(x, y) < 3.0:
                    continue  # (the rug lies there)
                out.append((x, y, dx, dy))

    way = [(x, path_y(x)) for x in range(-28, 23, 2)]
    walk(way)
    walk([(x, y + 0.75) for x, y in reversed(way)], stride=1.05)
    walk([(-0.4, -2.2), (0.6, -4.6), (3.4, -6.4), (6.2, -5.6), (6.4, -2.6), (3.2, -0.6)])
    walk([(0.8, 2.4), (0.4, 4.0), (1.4, 6.6), (4.2, 7.8), (6.6, 6.2)])
    walk([(-2.0, 2.0), (-3.4, 5.4), (-6.0, 8.6), (-8.4, 12.8)])
    walk([(-2.2, -1.8), (-4.0, -7.2), (-3.0, -12.5)])
    return out


# ------------------------------------------------------------------ the rug


def rug(radius=2.75):
    path = os.path.join(OUT, "camp-rug.png")
    # (the pattern is painted outside Blender, whose Python has no Pillow)
    subprocess.run(["python3", os.path.join(HERE, "camp_rug.py"), path], check=True)
    mat = bpy.data.materials.new("M_Camp_Rug")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.95
    b.inputs["Sheen Weight"].default_value = 0.3
    pic = nt.nodes.new("ShaderNodeTexImage")
    pic.image = bpy.data.images.load(path)
    nt.links.new(pic.outputs["Color"], b.inputs["Base Color"])
    high = nt.nodes.new("ShaderNodeTexImage")
    high.image = bpy.data.images.load(path.replace(".png", "-h.png"))
    high.image.colorspace_settings.name = "Non-Color"
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.5
    bump.inputs["Distance"].default_value = 0.05
    nt.links.new(high.outputs["Color"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    # a soft disc, a little wavy at the rim where it lies on the snow
    rings, segs = 26, 140
    verts, faces, uv = [(0, 0, 0.14)], [], [(0.5, 0.5)]
    for i in range(1, rings + 1):
        q = i / rings
        for k in range(segs):
            t = math.tau * k / segs
            wob = 1 + 0.012 * q * math.sin(t * 5 + 1) + 0.008 * q * math.sin(t * 9)
            rr = radius * q * wob
            z = 0.14 + 0.03 * noise.noise(Vector((math.cos(t) * rr * 0.9, math.sin(t) * rr * 0.9, 2))) + 0.025 * q * math.sin(t * 7) - 0.12 * max(0, (q - 0.965) / 0.035) ** 2
            verts.append((math.cos(t) * rr, math.sin(t) * rr, z))
            uv.append((0.5 + math.cos(t) * q * 0.5, 0.5 + math.sin(t) * q * 0.5))
    for k in range(segs):
        faces.append((0, 1 + k, 1 + (k + 1) % segs))
    for i in range(1, rings):
        for k in range(segs):
            a, c = 1 + (i - 1) * segs + k, 1 + (i - 1) * segs + (k + 1) % segs
            faces.append((a, a + segs, c + segs, c))
    me = bpy.data.meshes.new("Rug")
    me.from_pydata(verts, [], faces)
    layer = me.uv_layers.new(name="UV")
    for loop in me.loops:
        layer.data[loop.index].uv = uv[loop.vertex_index]
    me.update()
    o = bpy.data.objects.new("Rug", me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat)
    S.shade_smooth(o)
    # tassels
    wool = S.mat_paint("M_Rug_Tassel", "#f0e4cd", rough=0.95)
    rng = random.Random(3)
    for k in range(44):
        t = math.tau * (k + 0.5) / 44
        c, s = math.cos(t), math.sin(t)
        bend = rng.uniform(-0.12, 0.12)
        for j in (-1, 0, 1):
            w = t + j * 0.014
            V.tube(
                f"Tassel_{k}_{j}",
                [
                    (c * radius * 0.985, s * radius * 0.985, 0.1),
                    (math.cos(w + bend * 0.2) * (radius + 0.12), math.sin(w + bend * 0.2) * (radius + 0.12), 0.06),
                    (math.cos(w + j * 0.02 + bend * 0.4) * (radius + 0.27), math.sin(w + j * 0.02 + bend * 0.4) * (radius + 0.27), 0.0),
                ],
                0.026,
                wool,
            )


# ------------------------------------------------------------------ things round it


def presents():
    paper = {
        "red": S.mat_paint("M_Camp_PaperRed", "cranberry", rough=0.4, coat=0.4),
        "green": S.mat_paint("M_Camp_PaperGreen", "#2f7a55", rough=0.4, coat=0.4),
        "blue": S.mat_paint("M_Camp_PaperBlue", "#2f5fb5", rough=0.4, coat=0.4),
        "cream": S.mat_paint("M_Camp_PaperCream", "#f1e6d0", rough=0.5, coat=0.3),
        "violet": S.mat_paint("M_Camp_PaperViolet", "#7a4fd0", rough=0.4, coat=0.4),
    }
    gold = S.mat_paint("M_Camp_RibbonGold", "brass_light", rough=0.3, metal=0.3, coat=0.6)
    red = S.mat_paint("M_Camp_RibbonRed", "#d02b45", rough=0.35, coat=0.6)
    white = S.mat_paint("M_Camp_RibbonWhite", "#f7f3ea", rough=0.4, coat=0.4)
    for i, (x, y, w, d, h, p, r, t) in enumerate(
        (
            (2.35, 3.95, 1.2, 1.0, 0.85, "blue", gold, 0.3),
            (3.65, 3.05, 1.05, 1.05, 1.0, "green", red, -0.35),
            (5.0, 2.95, 1.4, 1.0, 0.7, "cream", red, 0.12),
            (1.45, 5.0, 0.8, 0.8, 0.7, "violet", white, 0.7),
            (6.2, 3.65, 0.95, 0.95, 0.85, "blue", white, 0.5),
            (3.7, 3.12, 0.55, 0.55, 0.5, "cream", red, 0.5),
        )
    ):
        z = 0.9 if i == 5 else -0.1
        K._present(f"Camp_Gift_{i}", (x, y, z), w, d, h, paper[p], r, rot=t)


def tree():
    """the decorated tree by the rug"""

    def build():
        pines.pine("CampTree", 1, size=0.66, tiers=6, snow=0.35, shapes=("narrow", "wide"))
        pines.ornaments("CampTree", 1, size=0.66, tiers=6, count=30, lights=54)

    for o in put(build, 4.3, 6.5):
        if "_Light" in o.name:
            p = o.matrix_world.translation
            LIGHTS.append((round(p.x, 2), round(p.y, 2), 0.5, "#ffcf70", "bulb"))
    lamp(4.3, 6.5, 9.5, "#ffd27a", 70, radius=0.6)
    lamp(3.2, 2.3, 2.8, "#ffc46a", 45, radius=0.5)


def fire():
    put(K.campfire, 3.0, -4.0)
    LIGHTS.append((3.0, -4.0, 6.5, "#ff9a45", "fire"))
    lamp(3.0, -4.0, 1.5, "#ff8a35", 420, radius=0.45)
    # logs to sit on
    bark = K._wood("M_Camp_LogBark", "#6d4a30", "#3b2616", grain_scale=4.0)
    cut = S.mat_paint("M_Camp_LogCut", "#d2a56c", rough=0.8)
    for k, (x, y, turn, long) in enumerate(((5.75, -4.6, 1.42, 2.9), (3.6, -6.75, 0.2, 3.1))):
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=0.46, depth=long, location=(x, y, 0.32), rotation=(0, math.pi / 2, turn))
        o = bpy.context.active_object
        o.name = f"Camp_Log_{k}"
        o.data.materials.append(bark)
        o.data.materials.append(cut)
        for poly in o.data.polygons:
            if abs(poly.normal.z) > 0.9:
                poly.material_index = 1
        S.bevel(o, 0.04)
        K._snow_pile(f"Camp_LogSnow_{k}", (x + math.cos(turn) * 0.7, y + math.sin(turn) * 0.7, 0.72), 0.55, 0.26, 0.09, seed=k)
    # a mug of cocoa stands on one of them
    mug = S.mat_paint("M_Camp_Mug", "#e9e4da", rough=0.25, coat=0.8)
    cocoa = S.mat_paint("M_Camp_Cocoa", "#4a2616", rough=0.3)
    x, y = 5.62, -5.5
    L.cylinder("Mug", mug, 0.21, 0.36, 0.76, sides=28).location = (x, y, 0)
    L.cylinder("Cocoa", cocoa, 0.17, 0.02, 1.11, sides=24).location = (x, y, 0)
    V.ball("Marshmallow", (x + 0.05, y + 0.04, 1.14), (0.06, 0.06, 0.04), S.mat_paint("M_Camp_Marshmallow", "#fff6ec", rough=0.7))


def lantern(x, y, turn=0.0, power=95):
    """an iron storm lantern on a short post"""
    iron = S.mat_paint("M_Camp_Iron", "#22252c", rough=0.45, metal=0.6)
    wood = K._wood("M_Camp_Post", "#7a5233", "#4a2f1b", grain_scale=3.0)
    glow = S.mat_paint("M_Camp_LampGlass", "#ffd58a", rough=0.2, emit=7.0, emit_color="#ffc05c")
    z = ground_height(x, y)
    L.cylinder("Post", wood, 0.17, 1.9, z - 0.3, sides=16).location = (x, y, 0)
    ox, oy = x + math.cos(turn) * 0.62, y + math.sin(turn) * 0.62
    V.tube("Arm", [(x, y, z + 1.5), (x + math.cos(turn) * 0.35, y + math.sin(turn) * 0.35, z + 1.72), (ox, oy, z + 1.66)], 0.05, iron)
    for zz, rad, high in ((0.72, 0.27, 0.1), (1.36, 0.29, 0.08)):
        L.cylinder("LanternRing", iron, rad, high, z + zz, sides=8).location = (ox, oy, 0)
    L.cylinder("LanternGlass", glow, 0.2, 0.56, z + 0.81, sides=16).location = (ox, oy, 0)
    bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.33, radius2=0.09, depth=0.26, location=(ox, oy, z + 1.56))
    bpy.context.active_object.data.materials.append(iron)
    K._snow_pile("PostSnow", (x, y, z + 1.6), 0.17, 0.17, 0.09, seed=int(x * 7 + y))
    lamp(ox, oy, z + 1.05, "#ffb45a", power, radius=0.3, reach=3.4)


def string_of_lights(points, sag=0.5, every=0.62):
    """bulbs on a wire between two poles, seen from above as a bow"""
    wire = S.mat_paint("M_Camp_Wire", "#1d2420", rough=0.7)
    colors = ("#ff5a5a", "#ffcf70", "#63e08a", "#58c4ff")
    mats = [S.mat_paint(f"M_Camp_Bulb_{i}", c, rough=0.2, emit=5.0, emit_color=c) for i, c in enumerate(colors)]
    k = 0
    for (x0, y0, z0), (x1, y1, z1) in zip(points, points[1:]):
        d = math.hypot(x1 - x0, y1 - y0)
        n = max(3, int(d / every))
        pts = []
        for i in range(n + 1):
            t = i / n
            drop = sag * 4 * t * (1 - t)
            pts.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t - drop * 0.7, z0 + (z1 - z0) * t - drop))
        V.tube("Wire", pts, 0.022, wire)
        for p in pts[:-1]:
            V.ball(f"Bulb_{k}", (p[0], p[1], p[2] - 0.08), (0.095, 0.095, 0.12), mats[k % 4])
            LIGHTS.append((round(p[0], 2), round(p[1], 2), 0.55, colors[k % 4], "bulb"))
            k += 1


def cabin():
    """the corner of a log cabin with its lights on, up at the left"""
    dark = K._wood("M_Camp_CabinLog", "#6a4327", "#3c2415", grain_scale=2.0)
    W, D, H = 6.6, 5.4, 3.4

    def build():
        roof = roofs.shingles("M_Camp_Shingles", "#8d3528", "#a4442f", 0.0, H, line=0.6, row=0.5, width=0.9)
        roofs.slope("Cabin_N", (W, D), (-W, D), (W, 0, H), (-W, 0, H), 0.0, roof)
        roofs.slope("Cabin_S", (-W, -D), (W, -D), (-W, 0, H), (W, 0, H), 0.0, roof)
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.34, depth=2 * W + 0.1, location=(0, 0, H), rotation=(0, math.pi / 2, 0))
        cap = bpy.context.active_object
        cap.scale = (0.7, 1, 1)
        cap.data.materials.append(S.mat_snow("M_Snow_Soft", rough=0.75))
        S.shade_smooth(cap)
        for x in (-W, W):
            for s in (-1, 1):
                b = K._box("Cabin_Barge", (0.24, math.hypot(D, H) + 0.1, 0.24), (x, s * D / 2, H / 2 + 0.02), dark, bevel=0.04)
                b.rotation_euler = (-s * math.atan2(H, D), 0, 0)
        # the roof window, lit from inside
        frame = S.mat_paint("M_Camp_WindowFrame", "wood_dark", rough=0.6)
        glass = S.mat_paint("M_Camp_Window", "#ffc968", rough=0.15, emit=2.6, emit_color="#ffb649")
        tilt = math.atan2(H, D)
        for sx in (-2.6, 2.4):
            for name, size, up, mat in (("Frame", (2.3, 1.9, 0.2), 0.08, frame), ("Glass", (1.95, 1.55, 0.1), 0.17, glass), ("BarX", (0.1, 1.55, 0.14), 0.19, frame), ("BarY", (1.95, 0.1, 0.14), 0.19, frame)):
                y = -D * 0.52
                z = H * (1 + y / D)
                b = K._box(f"Cabin_Window{name}", size, (sx, y - math.sin(tilt) * up, z + math.cos(tilt) * up), mat, bevel=0.02)
                b.rotation_euler = (tilt, 0, 0)
        brick = bpy.data.materials.get("M_Chimney_Brick") or roofs._brick_material("M_Chimney_Brick")
        K._box("Cabin_Chimney", (1.5, 1.5, 3.4), (4.2, 1.6, 3.0), brick, bevel=0.04)
        K._box("Cabin_ChimneyCap", (1.85, 1.85, 0.22), (4.2, 1.6, 4.75), S.mat_paint("M_Chimney_Cap", "stone", rough=0.7), bevel=0.05)
        K._box("Cabin_Flue", (0.75, 0.75, 0.1), (4.2, 1.6, 4.88), S.mat_paint("M_Soot", "#141210", rough=0.9))
        K._snow_pile("Cabin_ChimneySnow", (3.75, 2.1, 4.9), 0.6, 0.35, 0.14, seed=2)
        roofs.eave_lights("Cabin", [(W - 0.2, -D + 0.1), (-W + 0.2, -D + 0.1)], 0.2, spacing=0.7)
        # the porch: planks, a door mat of light
        plank = V.grained("M_Camp_Porch", "#8b5e3c", 3)
        for k in range(5):
            K._box(f"Cabin_Porch_{k}", (5.2, 0.5, 0.12), (0.2, -D - 0.3 - k * 0.56, 0.12), plank, bevel=0.03)

    for o in put(build, -20.6, 6.6, turn=-0.05):
        if "_Light" in o.name:
            p = o.matrix_world.translation
            LIGHTS.append((round(p.x, 2), round(p.y, 2), 0.6, "#ffcf70", "bulb"))
    # light from the windows and the door falls on the snow in front of it
    lamp(-20.4, -0.7, 1.7, "#ffb95e", 260, radius=0.7, reach=5.0)
    LIGHTS.append((-16.3, 8.1, 0, "#ffffff", "smoke"))


def snowman():
    """From straight above a snowman is a black hat with two arms: it leans far back, and looks up at you."""

    def build():
        before = set(bpy.context.scene.objects)
        northpole.snowman()
        bpy.context.view_layer.update()
        lean = Matrix.Translation((0, 0, 0.9)) @ Matrix.Rotation(math.radians(-58), 4, "X") @ Matrix.Translation((0, 0, -0.9))
        for o in set(bpy.context.scene.objects) - before:
            o.matrix_world = lean @ o.matrix_world

    put(build, -3.5, 3.5, turn=0.22, size=1.0)


def fur(name, balls, color, tint, seed, voxel=0.028, shag=0.05):
    """A furry shape: overlapping balls (x, y, z, rx, ry, rz) melted into one, with a shaggy surface."""
    made = []
    for x, y, z, rx, ry, rz in balls:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=14, radius=1, location=(x, y, z))
        o = bpy.context.active_object
        o.scale = (rx, ry, rz)
        made.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in made:
        o.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
    m = o.modifiers.new("Melt", "REMESH")
    m.mode = "VOXEL"
    m.voxel_size = voxel
    m = o.modifiers.new("Soft", "SMOOTH")
    m.iterations = 6
    tex = bpy.data.textures.get("T_Fur") or bpy.data.textures.new("T_Fur", "CLOUDS")
    tex.noise_scale = 0.07
    m = o.modifiers.new("Shag", "DISPLACE")
    m.texture = tex
    m.texture_coords = "GLOBAL"
    m.strength = shag
    for mod in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    mat = bpy.data.materials.new(f"M_{name}")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.95
    b.inputs["Sheen Weight"].default_value = 0.35
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 26.0
    n.inputs["Detail"].default_value = 6
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.3, (*S.rgb(tint), 1)
    els[1].position, els[1].color = 0.6, (*S.rgb(color), 1)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    o.data.materials.clear()
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def husky():
    """Fast asleep by the fire, curled up with its nose under its tail."""

    def arc(a0, a1, n, rad, size, z=0.3, flat=0.85):
        out = []
        for i in range(n):
            t = i / (n - 1)
            a = math.radians(a0 + (a1 - a0) * t)
            q = size(t)
            out.append((math.cos(a) * rad, math.sin(a) * rad, z, q, q, q * flat))
        return out

    # the back, from the hips (at the bottom) round the right side up to the shoulders and the neck
    fur("Husky_Back", arc(-120, 122, 15, 0.47, lambda t: 0.35 + 0.06 * math.sin(math.pi * min(1, t * 1.25))), "#a3adba", "#6d7785", 1)
    # a dark saddle along the spine, pale fur on the inside of the curl
    fur("Husky_Saddle", arc(-100, 104, 13, 0.6, lambda t: 0.2 + 0.05 * math.sin(math.pi * t), z=0.45, flat=0.75), "#59626f", "#3a414d", 2)
    fur("Husky_Belly", arc(-95, 95, 9, 0.17, lambda t: 0.19, z=0.3), "#cfd3d8", "#a9b0b9", 3)
    # the head lies on the paws at the left and looks down along the tail: a white mask with a
    # dark cap that comes to a point between the eyes
    hx, hy = -0.56, 0.2
    fur("Husky_Head", [(hx, hy + 0.17, 0.5, 0.33, 0.29, 0.27), (hx + 0.24, hy + 0.3, 0.42, 0.27, 0.25, 0.25), (hx, hy, 0.55, 0.13, 0.2, 0.2)], "#5d6775", "#3c434f", 4)
    mask = [
        (hx - 0.17, hy - 0.02, 0.55, 0.15, 0.17, 0.19),
        (hx + 0.17, hy - 0.02, 0.55, 0.15, 0.17, 0.19),
        (hx, hy - 0.2, 0.52, 0.14, 0.2, 0.17),
        (hx - 0.1, hy + 0.17, 0.74, 0.055, 0.045, 0.045),
        (hx + 0.1, hy + 0.17, 0.74, 0.055, 0.045, 0.045),
    ]
    fur("Husky_Mask", mask, "#fbf8f1", "#e3ded3", 5, shag=0.03)
    dark = S.mat_paint("M_Husky_Dark", "#17181c", rough=0.35, coat=0.6)
    V.ball("Husky_Nose", (hx, hy - 0.37, 0.62), (0.075, 0.055, 0.06), dark)
    for side in (-1, 1):
        pts = [(hx + side * 0.155 + d, hy + 0.05 - side * d * 0.2 - 0.045 * (1 - (d / 0.075) ** 2), 0.76) for d in (-0.075, -0.04, 0, 0.04, 0.075)]
        V.tube("Husky_Eye", pts, 0.019, dark)
    outer = S.mat_paint("M_Husky_Ear", "#3a414c", rough=0.95)
    inner = S.mat_paint("M_Husky_EarIn", "#e7b3a4", rough=0.95)
    for side in (-1, 1):
        turn = math.pi / 2 - side * 0.5
        for mat, wide, long, z in ((outer, 0.155, 0.34, 0.7), (inner, 0.085, 0.24, 0.75)):
            x, y = hx + side * 0.2 + math.cos(turn) * 0.13, hy + 0.36 + math.sin(turn) * 0.13
            bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=wide, radius2=0.012, depth=long, location=(x, y, z))
            e = bpy.context.active_object
            e.name = "Husky_Ear"
            e.scale = (0.45, 1, 1)
            e.rotation_euler = (0, math.radians(66), turn)
            e.data.materials.append(mat)
            S.shade_smooth(e)
    # the tail comes round from the hips and covers the paws and the tip of the nose
    fur("Husky_Tail", arc(-112, -176, 8, 0.63, lambda t: 0.17 + 0.09 * math.sin(math.pi * t * 0.9), z=0.38), "#8c96a4", "#59626f", 6, shag=0.08)
    fur("Husky_TailTip", [(-0.66, -0.2, 0.42, 0.2, 0.2, 0.17), (-0.52, -0.15, 0.42, 0.14, 0.12, 0.12)], "#fbf8f1", "#e0dbd0", 7, shag=0.07)
    # a knitted scarf round the neck
    a = math.radians(110)
    for shift, wide, name, color in ((-0.07, 0.07, "Red", "#c9283f"), (0.02, 0.05, "Cream", "#f3e9d6"), (0.1, 0.07, "Red2", "#c9283f")):
        wool = S.mat_paint(f"M_Husky_Scarf{name}", color, rough=0.95)
        pts = []
        for k in range(9):
            t = k / 8
            out = 0.14 + 0.66 * t
            pts.append((math.cos(a) * out - math.sin(a) * shift, math.sin(a) * out + math.cos(a) * shift, 0.34 + 0.42 * math.sin(math.pi * t) ** 0.7))
        V.tube(f"Husky_Scarf{name}", pts, wide, wool)


def only_glow():
    """The bulbs and flames are seen, but the lamps do the lighting: hundreds of tiny
    lights would only fill the snow with sparks of noise."""
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and any(m.material and m.material.use_nodes and shines(m.material) for m in o.material_slots):
            o.visible_diffuse = False
            o.visible_glossy = False
            o.visible_shadow = False


def shines(mat):
    b = mat.node_tree.nodes.get("Principled BSDF")
    if b is None:
        return any(n.type == "EMISSION" for n in mat.node_tree.nodes)
    s = b.inputs["Emission Strength"]
    return s.is_linked or s.default_value > 1.5


def spot():
    """the light you stand in: a warm pool on the rug"""
    data = bpy.data.lights.new("L_Camp_You", "SPOT")
    data.energy = 1500
    data.color = S.rgb("#ffd9a6")
    data.spot_size = math.radians(33)
    data.spot_blend = 1.0
    data.shadow_soft_size = 1.2
    o = bpy.data.objects.new("L_Camp_You", data)
    bpy.context.scene.collection.objects.link(o)
    o.location = (-2.6, 2.6, 12.0)
    o.rotation_euler = (Vector((0, -0.2, 0)) - o.location).to_track_quat("-Z", "Y").to_euler()


def forest():
    """pines round the clearing: some snowy, some with strings of lights"""
    lit = [(8.6, 8.6, 0.86, 4), (-9.6, 9.4, 0.95, 6), (12.4, -6.4, 0.9, 8), (-8.6, -9.4, 0.85, 9), (19.0, 4.0, 1.0, 11), (-25.6, -7.6, 0.9, 12)]
    for x, y, size, seed in lit:

        def build(size=size, seed=seed):
            pines.pine(f"CampLit{seed}", seed, size=size, tiers=6, snow=0.6, shapes=("wide", "narrow"))
            pines.fairy_lights(f"CampLit{seed}", seed, size=size, tiers=6)

        for o in put(build, x, y):
            if "_Light" in o.name:
                p = o.matrix_world.translation
                LIGHTS.append((round(p.x, 2), round(p.y, 2), 0.5, "#ffcf70", "bulb"))
        lamp(x, y, 8.4 * size, "#ffd27a", 70 * size, radius=0.8)
    plain = [
        (13.6, 11.6, 1.05, 21, 0.75), (0.2, 13.4, 0.9, 22, 0.7), (-3.4, 12.0, 0.7, 23, 0.9), (17.6, 10.8, 0.95, 24, 0.6), (21.6, -2.4, 0.95, 25, 0.8),
        (17.8, -8.6, 1.1, 26, 0.7), (8.6, -11.6, 0.95, 27, 0.8), (2.2, -12.6, 0.75, 28, 0.6), (-13.6, 13.4, 1.0, 30, 0.8), (-14.2, -12.2, 1.05, 31, 0.7),
        (-21.0, -11.4, 1.1, 32, 0.8), (-28.6, 0.6, 1.0, 33, 0.7), (21.8, -11.4, 0.9, 34, 0.9), (-28.4, 13.6, 1.0, 35, 0.8), (13.0, 5.6, 0.6, 36, 0.9), (-2.8, -11.2, 0.55, 37, 0.8),
    ]
    for x, y, size, seed, snow in plain:
        put(lambda size=size, seed=seed, snow=snow: pines.pine(f"CampPine{seed}", seed, size=size, tiers=6 if size > 0.7 else 5, snow=snow, shapes=("wide", "narrow") if seed % 2 else ("ragged", "wide")), x, y)
    for x, y, size, seed in ((7.2, 0.6, 0.55, 1), (-6.6, 6.0, 0.6, 2), (10.6, -1.8, 0.7, 3), (-12.4, -5.6, 0.6, 4), (14.8, 0.6, 0.6, 5), (-15.8, -7.6, 0.75, 6), (-6.4, -6.9, 0.45, 7)):
        put(lambda: pines.build_shrub(), x, y, turn=seed * 1.3, size=size)


def rocks():
    rng = random.Random(8)
    mat = L.mat_snowy("M_Camp_Rock", "#69717c", snow_from=0.3, snow_to=0.6)
    for k, (x, y, r) in enumerate(((9.4, 3.4, 1.0), (10.6, 2.8, 0.6), (-10.8, 3.8, 0.8), (6.9, -8.6, 0.8), (16.2, -3.4, 1.1), (-18.6, -9.0, 0.9))):
        o = L.rock(f"Camp_Rock_{k}", mat, r, r * 0.8, rng, subdiv=3, rough=0.16)
        o.location = (x, y, ground_height(x, y) - 0.1)


def camp():
    ground()
    rug()
    fire()
    tree()
    presents()
    snowman()
    put(lambda: V.sled("red"), -4.7, -4.6, turn=0.75)
    forest()
    rocks()
    cabin()
    lantern(-7.0, -3.0, turn=-0.6, power=95)
    lantern(6.6, 1.55, turn=2.6, power=95)
    lantern(-7.6, 2.2, turn=-1.2, power=95)
    lantern(-12.0, -2.4, turn=1.2, power=95)
    lantern(12.4, -3.4, turn=1.9, power=95)
    lantern(-1.3, 8.2, turn=-1.0, power=95)
    # poles with strings of coloured lights over the back of the clearing
    pole = K._wood("M_Camp_Pole", "#6d4a30", "#3b2616", grain_scale=3.0)
    poles = [(-7.2, 5.8, 4.4), (-0.4, 7.4, 4.6), (8.2, 3.4, 4.4)]
    for x, y, z in poles:
        L.cylinder("LightPole", pole, 0.14, z + 0.4, -0.3, sides=14).location = (x, y, 0)
        K._snow_pile("PoleSnow", (x, y, z + 0.1), 0.15, 0.15, 0.08, seed=int(x * 3))
    string_of_lights([(x, y, z) for x, y, z in poles], sag=1.0)
    put(husky, 0.35, -4.75, turn=0.25, size=1.12, z=-0.12)
    spot()
    only_glow()


def main():
    os.makedirs(OUT, exist_ok=True)
    scene = S.new_scene("Prismfall_Camp", samples=96)
    scene.render.film_transparent = False
    scene.cycles.max_bounces = 4
    scene.cycles.sample_clamp_indirect = 3.0
    # dusk: the last blue light of the sky, a pale moon from the top left, lamps do the rest
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*S.rgb("#5f83c9"), 1.0)
    bg.inputs["Strength"].default_value = 0.5
    moon = S.key_light(energy=1.05, softness_deg=5.0)
    moon.data.color = (0.66, 0.78, 1.0)
    S.game_camera("CAM_Camp_TopDown", (X1 - X0, Y1 - Y0), PPU, center=((X0 + X1) / 2, (Y0 + Y1) / 2), oversample=1)
    camp()
    json.dump(
        {"view": [X0, Y0, X1, Y1], "lights": LIGHTS},
        open(os.path.join(OUT, "camp-lights.json"), "w"),
    )
    S.note("The Loadout screen's winter camp, built by camp.py. Render it with render_camp.py, then run finish_camp.py.")
    S.save_blend(os.path.join(HERE, "blend", "camp.blend"))
    print("BUILT", len(scene.objects), "objects", flush=True)


if __name__ == "__main__":
    main()
