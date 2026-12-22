"""
The flight in: everyone arrives on one enormous sleigh and jumps off where they like.

- drop-sleigh       the sleigh (39 x 15): benches for 52, string lights round the rim, a hold full of presents
- drop-deer-0..5    one of the reindeer pulling it, six pictures of its gallop
- drop-chute-NAME   the parachutes: candy stripes in five colours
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


def chute(color, gores=12, rad=3.3):
    """From above: a dome of stripes, puffed out between its seams, with a vent at the top."""
    stripe = S.mat_paint("M_Chute_Stripe", color, rough=0.62, coat=0.12)
    white = S.mat_paint("M_Chute_White", "#f7f3ea", rough=0.65, coat=0.1)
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
    for i in range(n):
        for j in range(up):
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[(i + 1) % n][j + 1], grid[(i + 1) % n][j]))
            f.material_index = (i // around) % 2
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object("Canopy", bm, stripe, smooth=True)
    o.data.materials.append(white)
    # the vent, and a seam between the stripes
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


def scene(size, ppu, samples=64):
    s = S.new_scene("drop", samples=12 if PREVIEW else samples)
    S.game_camera("CAM", size, ppu)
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
