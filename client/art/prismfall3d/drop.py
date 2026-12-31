"""
The flight in: everyone arrives on one enormous sleigh and jumps off where they like.

- drop-sleigh       the sleigh (39 x 15): benches for 52, string lights round the rim, a hold full of presents
- drop-deer-0..5    one of the reindeer pulling it, six pictures of its gallop
- drop-chute-NAME   the parachutes: candy stripes in five colours
- supply-chute      the big canopy of a supply drop: red, cream and green, a gold star on top
                    (-legendary: violet, cream and gold, for the Legendary Drop)
- supply-sleigh     the smaller sleigh (15 x 8.4) that flies over and lets the crate go
- shadows of all three, and the clouds the sleigh flies over (made by finish_drop.py)

    blender -b --factory-startup -P client/art/prismfall3d/drop.py -- OUT_DIR [names...] [--preview]
    python3 client/art/prismfall3d/finish_drop.py OUT_DIR

Units are game units, everything points toward +x. The game turns these sprites any
way it likes, so the light comes from straight above (style.top_light). Where the
passengers sit is SEATS in shared/utils/sleighDrop.ts, and the benches here have to
match it.
"""

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lib3d as L  # noqa: E402
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import supply as P  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["drop-renders"]
OUT = os.path.abspath(ARGS[0])
PREVIEW = "--preview" in ARGS
ONLY = [a for a in ARGS[1:] if not a.startswith("--")]
os.makedirs(OUT, exist_ok=True)

# the seats: rows along the sleigh, columns across it (sleighDrop.ts has the same numbers)
ROWS = 13
ROW_FIRST = 12.6
ROW_STEP = 2.2
COLUMNS = (-4.05, -1.85, 1.85, 4.05)

DEER_FRAMES = 6
CHUTES = {"red": "#d3263c", "green": "#1f8f55", "blue": "#2b6fd0", "gold": "#e9a920", "violet": "#7b3fd0"}


# ------------------------------------------------------------------ shapes


def ball(name, loc, scale, mat, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def tube(name, pts, radii, mat, resolution=10):
    """A smooth tube through the points; `radii` is one number or one for each point."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 1.0
    cu.bevel_resolution = 5
    cu.use_fill_caps = True
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for i, (p, c) in enumerate(zip(sp.points, pts)):
        p.co = (*c, 1)
        p.radius = radii if isinstance(radii, (int, float)) else radii[i]
    sp.use_endpoint_u = True
    sp.order_u = min(4, len(pts))
    sp.resolution_u = resolution
    o = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(o)
    cu.materials.append(mat)
    return o


def outline(x0, x1, hw, nose, tail, steps=16):
    """a boat shape: `nose` and `tail` are how long the rounding is at each end"""
    pts = []
    for i in range(steps + 1):
        a = -math.pi / 2 + math.pi * i / steps
        pts.append((x1 - nose + math.cos(a) * nose, math.sin(a) * hw))
    for i in range(steps + 1):
        a = math.pi / 2 + math.pi * i / steps
        # squarer at the back
        c, s = math.cos(a), math.sin(a)
        pts.append((x0 + tail + math.copysign(abs(c) ** 0.6, c) * tail, math.copysign(abs(s) ** 0.6, s) * hw))
    return pts


def plate(name, pts, z0, z1, mat, bevel=0.0):
    bm = bmesh.new()
    f = bm.faces.new([bm.verts.new((x, y, z0)) for x, y in pts])
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, z1 - z0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object(name, bm, mat)
    if bevel:
        S.bevel(o, bevel, segments=3)
    return o


def ring(name, outer, inner, z0, z1, mat, bevel=0.0):
    """the wall between two outlines with the same number of points"""
    bm = bmesh.new()
    n = len(outer)
    rows = [[bm.verts.new((x, y, z)) for x, y in pts] for pts, z in ((outer, z0), (outer, z1), (inner, z1), (inner, z0))]
    for a, b in zip(rows, rows[1:] + rows[:1]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object(name, bm, mat, smooth=True)
    if bevel:
        S.bevel(o, bevel, segments=3)
    return o


def star(name, x, y, z, r, mat, height=0.2, points=5, waist=0.45, turn=0.0):
    bm = bmesh.new()
    vs = []
    for k in range(points * 2):
        a = turn + math.pi * k / points
        q = r if k % 2 == 0 else r * waist
        vs.append(bm.verts.new((x + math.cos(a) * q, y + math.sin(a) * q, z)))
    top = bm.verts.new((x, y, z + height))
    for a, b in zip(vs, vs[1:] + vs[:1]):
        bm.faces.new((a, b, top))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return L.new_object(name, bm, mat)


# ------------------------------------------------------------------ the sleigh


def sleigh():
    rng = random.Random(24)
    # (matte, all of it: with the light straight above, anything flat and glossy turns white)
    lacquer = S.mat_paint("M_Drop_Lacquer", "#b3182e", rough=0.62, coat=0.08)
    lacquer_dark = S.mat_paint("M_Drop_LacquerDark", "#6d0f21", rough=0.8, coat=0.0)
    velvet = S.mat_paint("M_Drop_Velvet", "#1e5a43", rough=0.9)
    velvet_dark = S.mat_paint("M_Drop_VelvetDark", "#143f30", rough=0.95)
    carpet = S.mat_paint("M_Drop_Carpet", "#8e1a2c", rough=0.95)
    gold = S.mat_metal("M_Drop_Gold", "#e6bd63", rough=0.22)
    gilt = S.mat_paint("M_Drop_Gilt", "#d59f35", rough=0.6, coat=0.05)
    pine = S.mat_paint("M_Drop_Garland", "#2d6a44", rough=0.95)
    snow = S.mat_snow("M_Drop_Snow")
    woods = [K._wood(f"M_Drop_Wood_{i}", c, d) for i, (c, d) in enumerate((("#8f6440", "#5b3b22"), ("#845a38", "#54361f")))]

    x0, x1, hw = -19.0, 18.6, 6.5
    outer = outline(x0, x1, hw, 6.0, 2.4)
    mid = outline(x0 + 0.5, x1 - 0.55, hw - 0.45, 5.75, 2.2)
    inner = outline(x0 + 0.95, x1 - 1.1, hw - 0.9, 5.5, 2.0)
    # the floor: planks across, and a carpet down the aisle
    plate("Hull", outline(x0 + 0.3, x1 - 0.3, hw - 0.3, 5.9, 2.3), 0.6, 1.0, lacquer_dark)
    n = 34
    length = x1 - x0 - 2.4
    for k in range(n):
        x = x0 + 1.2 + length * (k + 0.5) / n
        # (narrower toward the nose, inside the rim)
        nose = max(0.0, (x - (x1 - 6.4)) / 5.4)
        half = (hw - 0.7) * math.sqrt(max(0.05, 1 - nose * nose))
        K._box(f"Plank_{k}", (length / n - 0.05, half * 2, 0.12), (x, 0, 1.06), woods[k % 2], bevel=0.03)
    K._box("Carpet", (31.5, 1.25, 0.05), (-1.2, 0, 1.16), carpet, bevel=0.02)
    for side in (-1, 1):
        K._box(f"CarpetEdge_{side}", (31.5, 0.12, 0.06), (-1.2, side * 0.56, 1.17), gilt, bevel=0.01)

    # the walls: red outside, a gilt rail, and a garland along the inside
    ring("Wall", outer, inner, 0.5, 2.3, lacquer, bevel=0.12)
    ring("Rim", outline(x0 + 0.12, x1 - 0.12, hw - 0.12, 5.95, 2.35), mid, 2.25, 2.5, gilt, bevel=0.1)
    ring("RimIn", mid, inner, 2.2, 2.42, lacquer, bevel=0.06)

    # a garland with string lights along the rim
    colors = ("#ff3b4e", "#ffd24a", "#3ddc84", "#4fb7ff", "#ff8ad8")
    bulbs = [S.mat_paint(f"M_Drop_Bulb_{i}", c, rough=0.15, coat=1.0, emit=1.5, emit_color=c) for i, c in enumerate(colors)]
    line = outline(x0 + 0.72, x1 - 0.8, hw - 0.66, 5.6, 2.1, steps=40)
    dists = [0.0]
    for a, b in zip(line, line[1:] + line[:1]):
        dists.append(dists[-1] + math.dist(a, b))
    needles = 420
    j = 0
    for k in range(needles):
        want = dists[-1] * k / needles
        while dists[j + 1] < want:
            j += 1
        a, b = line[j], line[(j + 1) % len(line)]
        t = (want - dists[j]) / max(1e-6, dists[j + 1] - dists[j])
        turn = math.atan2(b[1] - a[1], b[0] - a[0]) + rng.uniform(-0.75, 0.75)
        at = (a[0] + (b[0] - a[0]) * t + rng.uniform(-0.1, 0.1), a[1] + (b[1] - a[1]) * t + rng.uniform(-0.1, 0.1), 2.42)
        ball(f"Needle_{k}", at, (rng.uniform(0.2, 0.3), 0.07, 0.09), pine, rot=(0, 0, turn))
    count = 72
    j = 0
    for k in range(count):
        want = dists[-1] * k / count
        while dists[j + 1] < want:
            j += 1
        a, b = line[j], line[(j + 1) % len(line)]
        t = (want - dists[j]) / max(1e-6, dists[j + 1] - dists[j])
        ball(f"Bulb_{k}", (a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, 2.55), (0.17, 0.17, 0.2), bulbs[k % 5])

    # the benches: a seat and a back rest for two on each side of the aisle
    for row in range(ROWS):
        x = ROW_FIRST - row * ROW_STEP
        for side in (-1, 1):
            y = side * (COLUMNS[2] + COLUMNS[3]) / 2
            w = 4.3
            # the front rows are cut to the curve of the nose
            if row == 0:
                w, y = 3.7, side * 2.65
            K._box(f"Seat_{row}_{side}", (1.55, w, 0.35), (x + 0.1, y, 1.35), velvet, bevel=0.14, segments=4)
            K._box(f"Back_{row}_{side}", (0.4, w + 0.1, 0.95), (x - 0.9, y, 1.7), velvet_dark, bevel=0.14, segments=4)
            K._box(f"BackTrim_{row}_{side}", (0.2, w + 0.16, 0.1), (x - 0.9, y, 2.2), gilt, bevel=0.03)

    # the driver's box up front: a step with a brass lantern on it
    K._box("Box", (1.3, 5.0, 0.9), (15.0, 0, 1.5), lacquer_dark, bevel=0.2, segments=4)
    K._box("BoxTrim", (0.22, 5.1, 0.12), (15.62, 0, 1.96), gilt, bevel=0.03)
    lamp = S.mat_paint("M_Drop_Lantern", "#fff0c4", rough=0.1, coat=1.0, emit=1.6, emit_color="#ffd98a")
    for side in (-1, 1):
        L.cylinder(f"LanternBase_{side}", gold, 0.42, 0.25, 1.95, sides=16).location = (15.0, side * 1.9, 0)
        ball(f"Lantern_{side}", (15.0, side * 1.9, 2.4), (0.34, 0.34, 0.32), lamp)
        ball(f"LanternTop_{side}", (15.0, side * 1.9, 2.72), (0.17, 0.17, 0.12), gold)
    # the crest on the nose
    star("Crest", 16.9, 0, 1.6, 1.15, gilt, height=0.45, points=8, waist=0.55)
    ball("CrestGem", (16.9, 0, 2.05), (0.42, 0.42, 0.25), S.mat_gem("M_Drop_Gem", "#8fe3ff", glow=0.6))

    # the hold at the back: a heap of presents under a net of snow
    papers = [("#2f7a4a", "#e9c46a"), ("#e8e2d6", "#c0263a"), ("#2c4fa8", "#e9edf2"), ("#e2b33c", "#b3263e"), ("#7b3fb0", "#e9c46a"), ("#1f6b6b", "#f2e3c2"), ("#d8d8e2", "#2c4fa8")]
    spots = []
    for k in range(17):
        for _ in range(60):
            x, y = rng.uniform(-17.2, -15.6), rng.uniform(-4.7, 4.7)
            if all(math.dist((x, y), q) > 0.95 for q in spots):
                spots.append((x, y))
                break
    for k, (x, y) in enumerate(spots):
        pc, rc = papers[k % len(papers)]
        paper = S.mat_paint(f"M_Drop_Paper_{k % len(papers)}", pc, rough=0.9, coat=0.0)
        ribbon = S.mat_paint(f"M_Drop_Ribbon_{k % len(papers)}", rc, rough=0.8, coat=0.0)
        s = rng.uniform(0.95, 1.35)
        K._present(f"Present_{k}", (x, y, 1.1 + rng.uniform(0, 0.5)), s, s * rng.uniform(0.8, 1.1), s * 0.8, paper, ribbon, rot=rng.uniform(-0.5, 0.5))

    # gold runners down both sides, curling up in front
    for side in (-1, 1):
        y = side * (hw + 0.62)
        tube(f"Runner_{side}", [(-19.6, y, 0.2), (-12, y, 0.15), (0, y, 0.15), (10, y, 0.15), (16.0, y * 0.98, 0.2), (19.6, y * 0.9, 0.8), (20.6, y * 0.82, 2.0), (19.6, y * 0.76, 2.9), (18.6, y * 0.75, 2.4), (19.0, y * 0.77, 2.0)], 0.27, gold, resolution=16)
        for k, x in enumerate((-15.5, -9, -2.5, 4, 10.5)):
            K._box(f"Strut_{side}_{k}", (0.3, 1.0, 0.24), (x, side * (hw + 0.2), 0.8), gilt, bevel=0.05)
    # snow that settled on the bow and the rail
    for k in range(9):
        a = rng.uniform(-1.2, 1.2)
        x, y = x1 - 6.0 + math.cos(a) * 5.6, math.sin(a) * (hw - 0.5)
        ball(f"Snow_{k}", (x, y, 2.46), (rng.uniform(0.4, 0.8), rng.uniform(0.25, 0.42), 0.16), snow, rot=(0, 0, a + math.pi / 2))


# ------------------------------------------------------------------ the sleigh of the supply drops


def along(line, count):
    """`count` spots at even distances along a closed line: (x, y, the way it runs there)"""
    dists = [0.0]
    for a, b in zip(line, line[1:] + line[:1]):
        dists.append(dists[-1] + math.dist(a, b))
    j = 0
    for k in range(count):
        want = dists[-1] * k / count
        while dists[j + 1] < want:
            j += 1
        a, b = line[j], line[(j + 1) % len(line)]
        t = (want - dists[j]) / max(1e-6, dists[j + 1] - dists[j])
        yield a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, math.atan2(b[1] - a[1], b[0] - a[0])


def supply_sleigh():
    """
    From above, 15 long, nose toward +x: a red freight sleigh full of supply crates and
    presents, with a rolled-up parachute at the back, and a snowman at the reins.
    """
    rng = random.Random(77)
    lacquer = S.mat_paint("M_Freight_Lacquer", "#b3182e", rough=0.62, coat=0.08)
    lacquer_dark = S.mat_paint("M_Freight_LacquerDark", "#6d0f21", rough=0.8)
    gilt = S.mat_paint("M_Freight_Gilt", "#dda73a", rough=0.6, coat=0.05)
    gold = S.mat_metal("M_Freight_Gold", "#e6bd63", rough=0.22)
    pine = S.mat_paint("M_Freight_Garland", "#2d6a44", rough=0.95)
    velvet = S.mat_paint("M_Freight_Velvet", "#1e5a43", rough=0.9)
    snow = S.mat_paint("M_Freight_Snow", "#f4f8fd", rough=0.9)
    coal = S.mat_paint("M_Freight_Coal", "#20222b", rough=0.75)
    carrot = S.mat_paint("M_Freight_Carrot", "#ec7a1f", rough=0.6)
    scarf = S.mat_paint("M_Freight_Scarf", "#d2263a", rough=0.85)
    twig = S.mat_paint("M_Freight_Twig", "#5a3b27", rough=0.85)
    cream = S.mat_paint("M_Freight_Cream", "#f6f1e6", rough=0.8)
    green = S.mat_paint("M_Freight_Green", "#1f7a4a", rough=0.8)
    woods = [K._wood(f"M_Freight_Wood_{i}", c, d) for i, (c, d) in enumerate((("#8f6440", "#5b3b22"), ("#845a38", "#54361f")))]

    x0, x1, hw = -7.2, 7.0, 3.55
    outer = outline(x0, x1, hw, 3.4, 1.3)
    mid = outline(x0 + 0.34, x1 - 0.36, hw - 0.3, 3.25, 1.18)
    inner = outline(x0 + 0.62, x1 - 0.7, hw - 0.58, 3.05, 1.05)
    plate("Hull", outline(x0 + 0.2, x1 - 0.2, hw - 0.2, 3.3, 1.25), 0.5, 0.85, lacquer_dark)
    n = 15
    length = x1 - x0 - 1.6
    for k in range(n):
        x = x0 + 0.8 + length * (k + 0.5) / n
        nose = max(0.0, (x - (x1 - 3.7)) / 3.1)
        K._box(f"Plank_{k}", (length / n - 0.05, (hw - 0.45) * math.sqrt(max(0.05, 1 - nose * nose)) * 2, 0.12), (x, 0, 0.9), woods[k % 2], bevel=0.03)
    ring("Wall", outer, inner, 0.4, 2.0, lacquer, bevel=0.09)
    ring("Rim", outline(x0 + 0.08, x1 - 0.08, hw - 0.08, 3.36, 1.28), mid, 1.95, 2.18, gilt, bevel=0.07)
    # a garland with lights along the rim
    line = outline(x0 + 0.48, x1 - 0.52, hw - 0.43, 3.15, 1.1, steps=30)
    for k, (x, y, turn) in enumerate(along(line, 190)):
        ball(f"Needle_{k}", (x + rng.uniform(-0.07, 0.07), y + rng.uniform(-0.07, 0.07), 2.1), (rng.uniform(0.16, 0.24), 0.055, 0.07), pine, rot=(0, 0, turn + rng.uniform(-0.75, 0.75)))
    colors = ("#ff3b4e", "#ffd24a", "#3ddc84", "#4fb7ff", "#ff8ad8")
    bulbs = [S.mat_paint(f"M_Freight_Bulb_{i}", c, rough=0.15, coat=1.0, emit=1.5, emit_color=c) for i, c in enumerate(colors)]
    for k, (x, y, _) in enumerate(along(line, 36)):
        ball(f"Bulb_{k}", (x, y, 2.22), (0.13, 0.13, 0.16), bulbs[k % 5])

    # the load: supply crates like the one that comes down, and presents in between
    def gift(name, x, y, z, s, high, paper, ribbon, turn, guards=False):
        mat = S.mat_paint(f"M_Freight_Paper_{paper}", paper, rough=0.8)
        tie = S.mat_paint(f"M_Freight_Tie_{ribbon}", ribbon, rough=0.6, coat=0.1)
        K._box(f"{name}_Box", (s, s, high), (x, y, z + high / 2), mat, bevel=0.05, rot_z=turn)
        K._box(f"{name}_RibbonX", (s + 0.02, s * 0.2, high + 0.03), (x, y, z + high / 2), tie, bevel=0.01, rot_z=turn)
        K._box(f"{name}_RibbonY", (s * 0.2, s + 0.02, high + 0.045), (x, y, z + high / 2), tie, bevel=0.01, rot_z=turn)
        P.bow(z + high + 0.02, tie, size=s * 0.235, turn=turn + 0.2, seed=int(x * 100), at=(x, y), tails=guards)
        if guards:
            steel = S.mat_paint("M_Freight_Steel", "#aeb8c6", rough=0.7)
            c, q = math.cos(turn), math.sin(turn)
            for sx in (-1, 1):
                for sy in (-1, 1):
                    # (one arm a little higher than the other: faces in the same place turn black)
                    for w, d, ox, oy, up in ((0.5, 0.2, 0.25, 0.1, 0.0), (0.2, 0.5, 0.1, 0.25, 0.03)):
                        dx, dy = sx * (s / 2 - ox + 0.02), sy * (s / 2 - oy + 0.02)
                        K._box(f"{name}_Guard_{sx}{sy}", (w, d, 0.1), (x + dx * c - dy * q, y + dx * q + dy * c, z + high + 0.02 + up), steel, bevel=0.02, rot_z=turn)

    gift("Crate_A", 1.5, 1.32, 0.95, 2.35, 1.3, "#c8202f", "#f2bd3a", 0.06, guards=True)
    gift("Crate_B", 1.25, -1.36, 0.95, 2.25, 1.3, "#1f7a4a", "#f2bd3a", -0.1, guards=True)
    gift("Crate_C", -1.55, 1.0, 0.95, 2.35, 1.3, "#2c4fa8", "#e9edf2", -0.05, guards=True)
    papers = [("#e8e2d6", "#c0263a"), ("#e2b33c", "#b3263e"), ("#7b3fb0", "#e9c46a"), ("#2f7a4a", "#e9c46a"), ("#c8202f", "#f6f1e6"), ("#1f6b6b", "#f2e3c2"), ("#d86a9a", "#fbeef0")]
    small = ((-1.35, -1.25, 0.95, 1.2), (-2.3, -2.25, 0.95, 1.0), (-0.45, -2.5, 0.95, 0.9), (-3.45, 2.3, 0.95, 1.1), (-3.6, 0.85, 0.95, 1.1), (-3.3, -1.1, 0.95, 1.25), (-0.1, 2.68, 0.95, 0.8), (3.05, 0.0, 0.95, 0.75), (-2.2, -0.5, 1.45, 0.85), (-3.95, -2.25, 0.95, 0.95), (-1.5, 2.65, 0.95, 0.7), (-3.35, -0.1, 0.95, 0.8), (-4.25, 0.05, 0.95, 0.7), (2.9, 2.2, 0.95, 0.65), (2.85, -2.3, 0.95, 0.7), (-0.05, 0.0, 0.95, 0.6))
    for k, (x, y, z, s) in enumerate(small):
        pc, rc = papers[k % len(papers)]
        gift(f"Present_{k}", x, y, z, s, s * 0.8, pc, rc, rng.uniform(-0.5, 0.5))
    # the next parachute, rolled up across the back, held by two straps
    for k in range(9):
        y = (k - 4) * 0.56
        bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.66 - 0.006 * (k - 4) ** 2, depth=0.6, location=(-5.45, y, 1.5), rotation=(math.pi / 2, 0, 0))
        o = bpy.context.active_object
        o.name = f"Roll_{k}"
        o.data.materials.append((scarf, cream, green, cream)[k % 4])
        S.bevel(o, 0.07, segments=3)
        S.shade_smooth(o)
    for y in (-1.4, 1.4):
        K._box(f"RollStrap_{y}", (1.36, 0.16, 0.08), (-5.45, y, 2.17), gilt, bevel=0.02)

    # the bench up front, and who sits on it
    K._box("Bench", (0.95, 3.6, 0.5), (4.15, 0, 1.25), velvet, bevel=0.16, segments=4)
    K._box("BenchBack", (0.32, 3.7, 1.0), (3.6, 0, 1.6), velvet, bevel=0.12, segments=4)
    K._box("BenchTrim", (0.16, 3.74, 0.1), (3.6, 0, 2.12), gilt, bevel=0.03)
    ball("Snowman_Body", (4.25, 0, 1.95), (0.98, 0.98, 0.8), snow)
    ball("Snowman_Head", (4.42, 0, 2.95), (0.64, 0.64, 0.6), snow)
    for k in range(3):
        ball(f"Snowman_Button_{k}", (5.02 + 0.07 * k, 0, 2.42 - 0.26 * k), (0.09, 0.09, 0.09), coal)
    L.cylinder("Snowman_Brim", coal, 0.6, 0.08, 3.6, sides=40).location = (4.2, 0, 0)
    L.cylinder("Snowman_Hat", S.mat_paint("M_Freight_HatTop", "#343846", rough=0.8), 0.38, 0.6, 3.66, sides=40).location = (4.16, 0, 0)
    L.cylinder("Snowman_Band", scarf, 0.41, 0.16, 3.67, sides=40).location = (4.16, 0, 0)
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.12, radius2=0.01, depth=0.62, location=(5.3, 0, 2.95), rotation=(0, math.pi / 2, 0))
    bpy.context.active_object.name = "Snowman_Nose"
    bpy.context.active_object.data.materials.append(carrot)
    tube("Snowman_Scarf", [(4.42 + math.cos(a) * 0.66, math.sin(a) * 0.66, 2.5) for a in [math.tau * i / 14 for i in range(15)]], 0.17, scarf)
    # (its end flies behind)
    P.strip("Snowman_ScarfEnd", [(4.05 - 0.13 * i, 0.55 + 0.22 * math.sin(i * 0.55) + 0.028 * i, 2.62 + 0.1 * math.sin(i * 0.9)) for i in range(15)], [0.36] * 15, scarf)
    for side in (-1, 1):
        tube(f"Snowman_Arm_{side}", [(4.3, side * 0.85, 2.15), (4.85, side * 1.25, 2.3), (5.6, side * 0.95, 2.3)], [0.08, 0.07, 0.05], twig)
        ball(f"Snowman_Mitten_{side}", (5.65, side * 0.93, 2.32), (0.2, 0.17, 0.15), scarf)
    # lanterns on the nose, and a star
    lamp = S.mat_paint("M_Freight_Lantern", "#fff0c4", rough=0.1, coat=1.0, emit=1.6, emit_color="#ffd98a")
    for side in (-1, 1):
        ball(f"Lantern_{side}", (5.35, side * 2.05, 2.35), (0.27, 0.27, 0.26), lamp)
        ball(f"LanternTop_{side}", (5.35, side * 2.05, 2.62), (0.14, 0.14, 0.1), gold)
    star("Crest", 6.35, 0, 1.75, 0.62, gilt, height=0.3, points=8, waist=0.55)
    # gold runners that curl up in front
    for side in (-1, 1):
        y = side * (hw + 0.36)
        tube(f"Runner_{side}", [(-7.7, y, 0.2), (-4, y, 0.12), (1, y, 0.12), (5.6, y * 0.98, 0.16), (7.6, y * 0.9, 0.7), (8.15, y * 0.8, 1.6), (7.5, y * 0.74, 2.2), (6.9, y * 0.73, 1.8), (7.15, y * 0.75, 1.5)], 0.17, gold, resolution=16)
        for k, x in enumerate((-5.4, -1.8, 1.8)):
            K._box(f"Strut_{side}_{k}", (0.2, 0.6, 0.16), (x, side * (hw + 0.1), 0.6), gilt, bevel=0.04)


# ------------------------------------------------------------------ a reindeer


def deer(phase):
    """
    From above, 5.4 long, nose toward +x, galloping: `phase` 0..1 round the stride.
    Antlers of ice, a red blanket with a gold edge, and bells on the harness.
    """
    fur = S.mat_paint("M_Deer_Fur", "#8d5c37", rough=0.95)
    fur_dark = S.mat_paint("M_Deer_FurDark", "#5f3b22", rough=0.95)
    cream = S.mat_paint("M_Deer_Cream", "#e9d9bd", rough=0.95)
    hoof = S.mat_paint("M_Deer_Hoof", "#2b2320", rough=0.6)
    red = S.mat_paint("M_Deer_Blanket", "#c4213a", rough=0.75)
    gold = S.mat_metal("M_Deer_Gold", "#e6bd63", rough=0.22)
    gilt = S.mat_paint("M_Deer_Gilt", "#dda73a", rough=0.6, coat=0.05)
    strap = S.mat_paint("M_Deer_Strap", "#5a1420", rough=0.6, coat=0.3)
    ice = S.mat_paint("M_Deer_Ice", "#a9ecff", rough=0.08, coat=1.0, emit=0.35, emit_color="#6fd8ff")
    a = phase * math.tau
    stretch = math.cos(a)
    bob = 0.12 * math.sin(a)

    # legs first (they are lowest): the front pair reaches out while the back pair pushes off
    for side in (-1, 1):
        lag = 0.35 * side
        reach = math.cos(a + lag)
        fx = 0.95 + 0.95 * reach
        tube(f"LegF_{side}", [(0.95, side * 0.46, 1.5), (0.95 + 0.5 * reach, side * 0.62, 1.05), (fx, side * 0.6, 0.45 + 0.3 * max(0, -math.sin(a + lag)))], [0.2, 0.14, 0.1], fur_dark)
        ball(f"HoofF_{side}", (fx + 0.08, side * 0.6, 0.42), (0.17, 0.12, 0.12), hoof)
        push = math.cos(a + math.pi + lag)
        hx = -1.25 + 1.0 * push
        tube(f"LegB_{side}", [(-1.15, side * 0.5, 1.5), (-1.2 + 0.45 * push, side * 0.72, 1.0), (hx, side * 0.64, 0.45 + 0.3 * max(0, math.sin(a + lag)))], [0.25, 0.15, 0.1], fur_dark)
        ball(f"HoofB_{side}", (hx + 0.08, side * 0.64, 0.42), (0.17, 0.12, 0.12), hoof)

    # body, rump and chest
    z = 1.9 + bob
    ball("Body", (-0.1, 0, z), (1.5 + 0.08 * stretch, 0.68, 0.66), fur)
    ball("Rump", (-1.05, 0, z + 0.02), (0.72, 0.66, 0.62), fur)
    ball("Chest", (0.95, 0, z + 0.05), (0.7, 0.6, 0.62), fur)
    ball("Tail", (-1.78, 0, z + 0.2), (0.26, 0.15, 0.16), cream)
    # neck and ruff
    hx = 2.12 + 0.12 * stretch
    tube("Neck", [(1.1, 0, z + 0.15), (1.6, 0, z + 0.4), (hx - 0.1, 0, z + 0.55)], [0.5, 0.4, 0.32], cream)
    # head
    hz = z + 0.72
    ball("Head", (hx + 0.12, 0, hz), (0.42, 0.3, 0.3), fur)
    ball("Muzzle", (hx + 0.55, 0, hz - 0.1), (0.3, 0.19, 0.2), cream)
    ball("Nose", (hx + 0.8, 0, hz - 0.02), (0.11, 0.12, 0.1), hoof)
    for side in (-1, 1):
        ball(f"Ear_{side}", (hx - 0.12, side * 0.42, hz + 0.05), (0.13, 0.26, 0.08), fur, rot=(0, 0, side * 0.35))
        # antlers: a beam that sweeps out and back, with tines
        beam = [(hx - 0.05, side * 0.16, hz + 0.25), (hx - 0.35, side * 0.55, hz + 0.6), (hx - 0.3, side * 1.05, hz + 0.95), (hx + 0.2, side * 1.42, hz + 1.2)]
        tube(f"Antler_{side}", beam, [0.1, 0.09, 0.08, 0.03], ice)
        for k, (p, q) in enumerate((((hx - 0.3, side * 0.62, hz + 0.65), (hx + 0.28, side * 0.72, hz + 0.95)), ((hx - 0.33, side * 0.9, hz + 0.85), (hx - 0.72, side * 1.22, hz + 1.05)), ((hx - 0.18, side * 1.15, hz + 1.02), (hx + 0.1, side * 0.98, hz + 1.25)))):
            tube(f"Tine_{side}_{k}", [p, tuple((u + v) / 2 for u, v in zip(p, q)), q], [0.075, 0.06, 0.02], ice)

    # blanket and harness
    def wrap(name, x, w, r, mat, lift=0.0):
        """a band over the back, from one flank to the other"""
        bm = bmesh.new()
        rows = []
        for i in range(15):
            t = math.radians(-78 + 156 * i / 14)
            rows.append([bm.verts.new((x + dx, math.sin(t) * (r + lift), z + math.cos(t) * (r * 0.97 + lift))) for dx in (-w / 2, w / 2)])
        for p, q in zip(rows, rows[1:]):
            bm.faces.new((p[0], p[1], q[1], q[0]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        return L.new_object(name, bm, mat, smooth=True)

    wrap("Blanket", -0.28, 1.3, 0.7, red, 0.03)
    for x in (-0.95, 0.4):
        wrap(f"BlanketEdge_{x}", x, 0.13, 0.7, gilt, 0.045)
    wrap("Collar", 1.12, 0.2, 0.66, strap, 0.04)
    star("BlanketStar", -0.28, 0, z + 0.73, 0.38, gilt, height=0.08)
    for side in (-1, 1):
        for k in range(3):
            t = math.radians(side * (24 + 24 * k))
            ball(f"Bell_{side}_{k}", (1.12, math.sin(t) * 0.76, z + math.cos(t) * 0.74), (0.11, 0.11, 0.11), gold)


# ------------------------------------------------------------------ a parachute


def chute(color, gores=12, rad=3.3, third=None):
    """
    From above: a dome of stripes, puffed out between its seams, with a vent at the top.
    With a `third` colour it is a supply drop's: that colour takes turns with the first,
    the hem is gilt, and a star sits on the vent.
    """
    stripe = S.mat_paint("M_Chute_Stripe", color, rough=0.62, coat=0.12)
    white = S.mat_paint("M_Chute_White", "#f7f3ea", rough=0.65, coat=0.1)
    kinds = [stripe, white]
    if third:
        kinds += [S.mat_paint("M_Chute_Third", third, rough=0.62, coat=0.12), white]
    cord = S.mat_paint("M_Chute_Cord", "#e9dcc0", rough=0.8)
    dark = S.mat_paint("M_Chute_Vent", "#2a3346", rough=0.9)
    bm = bmesh.new()
    around, up = 10, 14
    height = 2.3
    grid = []
    for i in range(gores * around):
        a = math.tau * i / (gores * around)
        g = (i % around) / around
        puff = math.sin(math.pi * g)
        col = []
        for j in range(up + 1):
            t = 0.09 + 0.91 * j / up
            r = rad * math.sin(t * math.pi / 2)
            h = height * math.cos(t * math.pi / 2)
            # the seams are pulled in, more toward the hem, and the hem swings between them
            r *= 1 + 0.075 * puff * t * t - 0.02 * t
            h += 0.22 * puff * t
            if j == up:
                h += 0.16 * puff
            col.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, h)))
        grid.append(col)
    n = len(grid)
    hem = [tuple(col[up].co) for col in grid]
    for i in range(n):
        for j in range(up):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[(i + 1) % n][j + 1], grid[(i + 1) % n][j]))
            f.material_index = (i // around) % len(kinds)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object("Canopy", bm, stripe, smooth=True)
    for m in kinds[1:]:
        o.data.materials.append(m)
    # the vent, and a seam between the stripes
    if third:
        gilt = S.mat_paint("M_Chute_Gilt", "#f2bd3a", rough=0.45, metal=0.1, coat=0.25)
        ring("Cap", [(math.cos(a) * 0.62, math.sin(a) * 0.62) for a in [math.tau * i / 48 for i in range(48)]], [(math.cos(a) * 0.5, math.sin(a) * 0.5) for a in [math.tau * i / 48 for i in range(48)]], height - 0.1, height + 0.06, gilt)
        star("Star", 0, 0, height + 0.02, 0.92, gilt, height=0.42, turn=math.pi / 2)
        # a gilt band round the hem
        cu = bpy.data.curves.new("Hem", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.055
        sp = cu.splines.new("POLY")
        sp.points.add(len(hem) - 1)
        for point, at in zip(sp.points, hem):
            point.co = (*at, 1)
        sp.use_cyclic_u = True
        cu.materials.append(gilt)
        bpy.context.scene.collection.objects.link(bpy.data.objects.new("Hem", cu))
    else:
        ball("Vent", (0, 0, height - 0.12), (0.34, 0.34, 0.1), dark)
    for k in range(gores):
        a = math.tau * k / gores
        pts = []
        for j in range(8):
            t = 0.1 + 0.9 * j / 7
            r = rad * math.sin(t * math.pi / 2) * (1 - 0.02 * t)
            pts.append((math.cos(a) * r, math.sin(a) * r, height * math.cos(t * math.pi / 2) + 0.02))
        tube(f"Seam_{k}", pts, 0.028, cord)


# ------------------------------------------------------------------ rendering


def scene(size, ppu, samples=64, key=False):
    """`key`: lit from the top left of the screen, like everything that the game never turns"""
    s = S.new_scene("drop", samples=12 if PREVIEW else samples)
    S.game_camera("CAM", size, ppu)
    if key:
        S.key_light()
    else:
        S.top_light()
    return s


def shoot(name):
    s = bpy.context.scene
    s.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


def wanted(name):
    return not ONLY or any(name.startswith(o) for o in ONLY)


def keep(name):
    if not PREVIEW:
        bpy.context.view_layer.update()
        S.save_blend(os.path.join(HERE, "blend", f"{name}.blend"))


if wanted("drop-sleigh"):
    scene((42.0, 16.0), 20)
    sleigh()
    keep("drop-sleigh")
    shoot("drop-sleigh")
if wanted("drop-deer"):
    for k in range(DEER_FRAMES):
        if PREVIEW and k not in (0, 3):
            continue
        scene((6.6, 3.8), 24)
        deer(k / DEER_FRAMES)
        if k == 0:
            keep("drop-deer")
        shoot(f"drop-deer-{k}")
for name, color in CHUTES.items():
    if not wanted(f"drop-chute-{name}") or (PREVIEW and name != "red"):
        continue
    scene(7.4, 24)
    chute(color)
    if name == "red":
        keep("drop-chute")
    shoot(f"drop-chute-{name}")
if wanted("supply-sleigh"):
    scene((17.4, 9.4), 28)
    supply_sleigh()
    keep("supply-sleigh")
    shoot("supply-sleigh")
# (they hardly turn on their way down, so they are lit from the top left like the land)
for name, first, third in (("supply-chute", P.RED, P.GREEN), ("supply-chute-legendary", P.LEGENDARY[0], P.LEGENDARY[2])):
    if wanted(name):
        scene(7.4, 30 if PREVIEW else 69.2, key=True)
        chute(first, gores=16, third=third)
        keep(name)
        shoot(name)
