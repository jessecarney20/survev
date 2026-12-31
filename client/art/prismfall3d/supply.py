"""
The supply drops: a present the size of a car, brought by a sleigh and let down on a
striped parachute, and everything that is left of it afterwards.

- supply-crate       airdrop_crate_holiday_01 / _02 (5 x 5): red paper, a gold ribbon, steel corners
- supply-crate-open  while it is being unlocked: the paper is torn open, the cargo crate looks out
- supply-cargo       what stands there then (4.5 x 4.5): planks, steel corners, a green plate with a snowflake
- supply-cargo-gold  the rare one: dark wood, brass corners, a red plate with a gold star

- supply-canopy      the parachute once it is down, thrown over in the snow beside the crate; the
                     one of the Legendary Drop is violet and gold

The canopy pictures have the crate in their middle, so the game only has to draw both in
the same place (client/src/objects/airdrop.ts lets the canopy in the air turn into it).
What a crate leaves when it breaks is in rubble.py; the canopy in the air and the sleigh
that brings it are in drop.py.

Render: bash client/art/prismfall3d/regenerate.sh map supply-crate supply-crate-open ...
"""

import math
import random

import bmesh
import bpy
from mathutils import Vector, noise

import lib3d as L
import stock3d as K
import style as S

RED = "#c8202f"
GREEN = "#1f7a4a"
CREAM = "#f6f1e6"
GOLD = "#f2bd3a"
# the Legendary Drop's parachute: violet and cream with gold
LEGENDARY = ("#5a24a6", CREAM, "#d9a02c", CREAM)


# ------------------------------------------------------------------ materials


def paper(name, color):
    return S.mat_paint(name, color, rough=0.42, coat=0.3)


def satin(name="M_Supply_Ribbon", color=GOLD):
    return S.mat_paint(name, color, rough=0.38, metal=0.15, coat=0.35)


# ------------------------------------------------------------------ shapes


def flat_star(name, x, y, z, r, mat, points=6, waist=0.32, height=0.05, turn=0.0):
    """A star (or a snowflake, with six thin points) printed a little raised on a lid."""
    bm = bmesh.new()
    rim, low = [], []
    for k in range(points * 2):
        a = turn + math.pi * k / points
        q = r if k % 2 == 0 else r * waist
        rim.append(bm.verts.new((x + math.cos(a) * q, y + math.sin(a) * q, z + height * 0.35)))
        low.append(bm.verts.new((x + math.cos(a) * q, y + math.sin(a) * q, z - 0.02)))
    top = bm.verts.new((x, y, z + height))
    n = len(rim)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((rim[i], rim[j], top))
        bm.faces.new((low[i], low[j], rim[j], rim[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return L.new_object(name, bm, mat)


def strip(name, line, width, mat):
    """
    A band of ribbon along a line of points. `width` is one number or one for each point;
    it lies across the line, level with the ground. (One sheet without thickness: smooth
    shading would round off a thin slab until it looks like a pipe.)
    """
    bm = bmesh.new()
    rows = []
    n = len(line)
    for i, p in enumerate(line):
        a, b = Vector(line[max(0, i - 1)]), Vector(line[min(n - 1, i + 1)])
        along = b - a
        across = Vector((-along.y, along.x, 0))
        if across.length < 1e-5:
            across = rows[-1][2] if rows else Vector((0, 1, 0))
        across = across.normalized()
        w = (width if isinstance(width, (int, float)) else width[i]) / 2
        p = Vector(p)
        rows.append((bm.verts.new(p + across * w), bm.verts.new(p - across * w), across))
    for (a, b, _), (c, d, _) in zip(rows, rows[1:]):
        bm.faces.new((a, b, d, c))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return L.new_object(name, bm, mat, smooth=True)


def bow(z, mat, size=1.0, turn=0.2, seed=3, at=(0.0, 0.0), tails=True):
    """
    A gift bow: three rounds of satin loops standing round a knot, wide in the middle
    and narrow at the ends like petals, and two tails with a swallow's cut.
    """
    rng = random.Random(seed)
    ox, oy = at
    for ring, (count, reach, high, wide, lift) in enumerate(((8, 1.42, 0.5, 0.78, 0.0), (7, 1.0, 0.56, 0.66, 0.2), (4, 0.56, 0.5, 0.46, 0.44))):
        for k in range(count):
            a = turn + ring * 0.42 + math.tau * k / count + rng.uniform(-0.05, 0.05)
            out = reach * size * rng.uniform(0.95, 1.05)
            up = high * size
            line, widths = [], []
            for i in range(29):
                t = math.tau * i / 28
                r = out / 2 * (1 - math.cos(t))
                # (out along the bottom, back over the top)
                h = z + lift * size + up / 2 * (1 - math.sin(t) * 0.95)
                line.append((ox + math.cos(a) * r, oy + math.sin(a) * r, h))
                u = r / out
                widths.append(wide * size * (0.22 + 0.95 * math.sin(math.pi * min(1, u * 0.93 + 0.02)) ** 0.75 * (1 - 0.18 * u)))
            line[0] = (ox + math.cos(a) * -0.02, oy + math.sin(a) * -0.02, line[0][2])
            line[-1] = (ox + math.cos(a) * -0.02, oy + math.sin(a) * -0.02, line[-1][2])
            strip(f"Bow_{ring}_{k}", line, widths, mat)
    for k, a in enumerate((-0.62 + turn - 0.2, 2.3 + turn - 0.2) if tails else ()):
        tail(f"BowTail_{k}", [(ox + math.cos(a + bend) * r * size, oy + math.sin(a + bend) * r * size, z + h * size) for r, h, bend in ((0.2, 0.2, 0), (0.7, 0.2, 0.05), (1.2, 0.1, 0.02), (1.7, 0.13, -0.05), (2.15, 0.06, -0.03))], 0.46 * size, mat)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=0.24 * size, location=(ox, oy, z + 0.86 * size))
    knot = bpy.context.active_object
    knot.name = "BowKnot"
    knot.scale = (1.15, 1, 0.6)
    knot.data.materials.append(mat)
    S.shade_smooth(knot)


def tail(name, line, width, mat):
    """The loose end of a ribbon: a band with a notch cut into its end."""
    fine = []
    for (p, q) in zip(line, line[1:]):
        fine += [tuple(Vector(p).lerp(Vector(q), i / 4)) for i in range(4)]
    fine.append(line[-1])
    o = strip(name, fine, [width * (0.7 + 0.3 * min(1, i / 6)) for i in range(len(fine))], mat)
    # two points beyond the end
    n = len(fine)
    along = (Vector(fine[-1]) - Vector(fine[-2])).normalized()
    across = Vector((-along.y, along.x, 0)).normalized()
    e = Vector(fine[-1])
    bm = bmesh.new()
    for q in (-1, 1):
        edge = bm.verts.new(e + across * q * width / 2)
        mid = bm.verts.new(e)
        tip = bm.verts.new(e + across * q * width / 2 + along * width * 0.55)
        bm.faces.new((edge, mid, tip))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    L.new_object(name + "_End", bm, mat)
    return o


def corner_guards(size, z, mat, rivet, reach=0.95, wide=0.34, post=None):
    """Metal on the four corners of a lid, with a post down each edge."""
    half = size / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            tag = f"{sx}{sy}"
            for k, (dx, dy, w, d) in enumerate(((reach / 2, wide / 2, reach, wide), (wide / 2, reach / 2, wide, reach))):
                K._box(f"Guard_{tag}_{k}", (w, d, 0.1), (sx * (half - dx + 0.04), sy * (half - dy + 0.04), z + 0.03), mat, bevel=0.03)
            K._box(f"GuardCap_{tag}", (wide + 0.18, wide + 0.18, 0.16), (sx * (half - wide / 2 + 0.02), sy * (half - wide / 2 + 0.02), z + 0.05), mat, bevel=0.05)
            for dx, dy in ((reach - 0.16, wide / 2), (wide / 2, reach - 0.16), (wide / 2, wide / 2)):
                bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.075, location=(sx * (half - dx + 0.04), sy * (half - dy + 0.04), z + 0.12))
                o = bpy.context.active_object
                o.name = f"GuardRivet_{tag}"
                o.data.materials.append(rivet)
                S.shade_smooth(o)
            if post:
                K._box(f"GuardPost_{tag}", (wide, wide, post), (sx * (half - wide / 2 + 0.05), sy * (half - wide / 2 + 0.05), post / 2), mat, bevel=0.05)


# ------------------------------------------------------------------ the parachute on the ground


def fallen_canopy(at=(4.3, -3.6), turn=-0.7, rad=3.7, gores=16, seed=11, colors=(RED, CREAM, GREEN, CREAM)):
    """
    The canopy after it has come down: a heap of striped cloth, thrown into long folds
    across the wind, its hem spread out in the snow. Red, cream, green, cream, like the
    one in the air (drop.py).
    """
    mats = [S.mat_paint(f"M_Fallen_{i}", c, rough=0.72, coat=0.05) for i, c in enumerate(colors)]
    bm = bmesh.new()
    around, up = 12, 26
    n = gores * around
    ca, sa = math.cos(turn), math.sin(turn)
    grid = []
    for i in range(n):
        a = math.tau * i / n
        g = (i % around) / around
        puff = math.sin(math.pi * g)
        col = []
        for j in range(up + 1):
            t = j / up
            r = rad * t * (1 + 0.09 * puff * t)
            px, py = math.cos(a) * r, math.sin(a) * r
            lump = noise.noise(Vector((px * 0.55, py * 0.55, seed)))
            fine = noise.noise(Vector((px * 1.6, py * 1.6, seed + 7.3)))
            # the wind pushed it together along x: folds stand across it, closer where it is pushed most
            phase = 3.1 * px + 1.5 * math.sin(0.8 * py + 1.2) + 1.6 * lump
            fold = 0.5 + 0.5 * math.sin(phase)
            edge = 1 - t**5
            x = px * (0.66 + 0.1 * math.sin(0.7 * py)) + 0.2 * math.cos(phase) * edge + 0.35 * lump
            y = py * (0.92 + 0.06 * lump) + 0.25 * fine
            z = 0.05 + (0.62 * fold**1.4 * (0.45 + 0.55 * (1 - t))) * edge + 0.2 * max(0, lump) * edge + 0.05 * fine * edge
            col.append(bm.verts.new((at[0] + x * ca - y * sa, at[1] + x * sa + y * ca, max(0.03, z))))
        grid.append(col)
    for i in range(n):
        k = (i + 1) % n
        for j in range(up):
            if j == 0:
                continue
            f = bm.faces.new((grid[i][j], grid[i][j + 1], grid[k][j + 1], grid[k][j]))
            f.material_index = (i // around) % 4
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object("FallenCanopy", bm, mats[0], smooth=True)
    for m in mats[1:]:
        o.data.materials.append(m)
    thick = o.modifiers.new("Thick", "SOLIDIFY")
    thick.thickness = 0.03
    # the lines run from the hem back to the crate, slack in the snow
    rng = random.Random(seed)
    cord = S.mat_paint("M_Fallen_Cord", "#d9ccb0", rough=0.9)
    for k in range(7):
        a = turn + math.pi + (k - 3) * 0.27
        start = Vector((at[0] + math.cos(a) * rad * 0.78, at[1] + math.sin(a) * rad * 0.86, 0.06))
        end = Vector((2.1 + rng.uniform(-0.6, 0.5), -2.2 + rng.uniform(-0.5, 0.6), 0.06))
        mid = (start + end) / 2 + Vector((rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), 0.0))
        cu = bpy.data.curves.new(f"Line_{k}", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.028
        sp = cu.splines.new("NURBS")
        sp.points.add(4)
        q = (start + mid) / 2 + Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0))
        r = (end + mid) / 2 + Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0))
        for p, c in zip(sp.points, (start, q, mid, r, end)):
            p.co = (*c, 1)
        sp.use_endpoint_u = True
        sp.order_u = 4
        line = bpy.data.objects.new(f"Line_{k}", cu)
        bpy.context.scene.collection.objects.link(line)
        cu.materials.append(cord)


# ------------------------------------------------------------------ the crates


def wrapped(torn=False):
    """The present: 4.8 wide, 2.7 high, a lid that stands out a little."""
    red = paper("M_Supply_Paper", RED)
    red_lid = paper("M_Supply_PaperLid", "#d42a37")
    gold = satin()
    gold_dark = S.mat_paint("M_Supply_RibbonEdge", "#b8811f", rough=0.4, metal=0.25, coat=0.3)
    steel = S.mat_metal("M_Supply_Steel", "#aab4c2", rough=0.36)
    rivet = S.mat_metal("M_Supply_Rivet", "#dfe6ee", rough=0.25)
    print_white = S.mat_paint("M_Supply_Print", "#fbeef0", rough=0.6)
    s, h = 4.8, 2.7
    if torn:
        inside = S.mat_paint("M_Supply_PaperBack", "#f3e6df", rough=0.85)
        # the walls, still wrapped, and the cargo crate standing in them
        t = 0.16
        for i, (x, y, w, d) in enumerate(((0, s / 2 - t / 2, s, t), (0, -s / 2 + t / 2, s, t), (s / 2 - t / 2, 0, t, s - 2 * t), (-s / 2 + t / 2, 0, t, s - 2 * t))):
            K._box(f"Wall_{i}", (w, d, h - 0.35), (x, y, (h - 0.35) / 2), red, bevel=0.03)
        cargo_box(4.36, 2.12, gold=False, plate=True)
        flaps(s, h - 0.36, red, inside)
        # the ribbon has sprung open: its ends lie over the edges
        rng = random.Random(8)
        for k in range(4):
            a = math.pi / 2 * k
            c, q = math.cos(a), math.sin(a)
            line = []
            sway = rng.uniform(0.25, 0.45) * (1 if k % 2 else -1)
            for i in range(9):
                u = i / 8
                r = 1.95 + u * 2.3
                # over the edge, down to the snow, and one lazy wave on it
                z = h - 0.25 + 0.3 * math.sin(math.pi * min(1, u * 2.2)) if u < 0.45 else max(0.1, (h - 0.25) * (1 - (u - 0.45) / 0.35)) + 0.12 * math.sin(math.pi * max(0, (u - 0.8) / 0.2))
                side = sway * u * u * 2.0 + 0.08 * math.sin(u * 6 + k)
                line.append((c * r - q * side, q * r + c * side, z))
            tail(f"RibbonEnd_{k}", line, 0.76, gold)
        corner_posts(s, h - 0.35, steel)
        return
    K._box("Box", (s, s, h - 0.4), (0, 0, (h - 0.4) / 2), red, bevel=0.06)
    K._box("Lid", (s + 0.16, s + 0.16, 0.62), (0, 0, h - 0.31), red_lid, bevel=0.09, segments=3)
    # printed snowflakes, in rows like wrapping paper
    k = 0
    for row in range(-4, 5):
        for col in range(-4, 5):
            x, y = col * 0.66 + (0.33 if row % 2 else 0), row * 0.56
            if max(abs(x), abs(y)) > 2.2 or abs(x) < 0.58 or abs(y) < 0.58 or (abs(x) > 1.3 and abs(y) > 1.3):
                continue
            flat_star(f"Flake_{k}", x, y, h + 0.005, 0.17 if (row + col) % 2 else 0.11, print_white, points=6, waist=0.3, height=0.02, turn=0.26 * k)
            k += 1
    # the ribbon, with a darker hem on each side
    for name, w, d in (("X", s + 0.24, 0.84), ("Y", 0.84, s + 0.24)):
        K._box(f"Ribbon_{name}", (w, d, 0.1), (0, 0, h + 0.03), gold, bevel=0.025)
        K._box(f"RibbonSide_{name}", (w if name == "X" else d, d if name == "X" else w, 0.01), (0, 0, h), gold)
        for q in (-1, 1):
            off = q * 0.34
            K._box(f"RibbonHem_{name}{q}", (w + 0.01, 0.07, 0.03) if name == "X" else (0.07, d + 0.01, 0.03), (0, off, h + 0.085) if name == "X" else (off, 0, h + 0.085), gold_dark, bevel=0.01)
    for a in range(4):
        c, q = math.cos(a * math.pi / 2), math.sin(a * math.pi / 2)
        K._box(f"RibbonDown_{a}", (0.08 if a % 2 == 0 else 0.84, 0.84 if a % 2 == 0 else 0.08, h - 0.1), (c * (s / 2 + 0.1), q * (s / 2 + 0.1), (h - 0.1) / 2), gold, bevel=0.02)
    bow(h + 0.06, gold, size=0.98)
    corner_guards(s + 0.16, h, steel, rivet, post=h - 0.2)
    # snow that fell on it on the way down
    K._snow_pile("Supply_Snow", (-1.75, -1.1, h + 0.0), 0.4, 0.55, 0.12, 5)
    K._snow_pile("Supply_SnowEdge", (1.35, -1.95, h + 0.0), 0.42, 0.22, 0.09, 6)


def corner_posts(size, high, mat, wide=0.34):
    half = size / 2
    for sx in (-1, 1):
        for sy in (-1, 1):
            K._box(f"Post_{sx}{sy}", (wide, wide, high + 0.1), (sx * (half - wide / 2 + 0.05), sy * (half - wide / 2 + 0.05), (high + 0.1) / 2), mat, bevel=0.05)


def flaps(size, z, outside, inside):
    """The torn edge: tongues of paper folded back over the walls, white on the inside."""
    rng = random.Random(21)
    half = size / 2
    for side in range(4):
        a = math.pi / 2 * side
        c, s = math.cos(a), math.sin(a)
        at = -half + 0.42
        k = 0
        while at < half - 0.5:
            w = min(rng.uniform(0.62, 1.15), half - 0.36 - at)
            reach = rng.uniform(0.55, 1.15)
            # a ragged tongue: hinge on the wall, out over it and down a little
            bm = bmesh.new()
            rows = []
            steps, across = 7, 7
            tip = [0.55 + 0.45 * rng.random() for _ in range(across + 1)]
            tip = [t * (0.75 + 0.25 * math.sin(math.pi * i / across)) for i, t in enumerate(tip)]
            bend = rng.uniform(1.5, 2.3)
            for i in range(steps + 1):
                u = i / steps
                row = []
                for j in range(across + 1):
                    v = j / across
                    d = u * reach * tip[j]
                    # it leaves the wall going up, bends over, and hangs outward
                    ang = math.pi / 2 - bend * u
                    out = d * (1 - max(0, math.sin(ang)) * 0.75)
                    up = 0.3 * math.sin(math.pi * u * 0.9) - 0.32 * u * u + 0.04 * math.sin(v * 9 + k)
                    y = at + w * v + 0.06 * math.sin(u * 5 + j)
                    row.append(bm.verts.new((half - 0.06 + out, y, z + up)))
                rows.append(row)
            for r0, r1 in zip(rows, rows[1:]):
                for j in range(across):
                    bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
            bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
            o = L.new_object(f"Flap_{side}_{k}", bm, inside, smooth=True)
            o.rotation_euler = (0, 0, a)
            at += w * rng.uniform(0.78, 0.98)
            k += 1
    # scraps that flew off
    for k in range(9):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(3.0, 3.9)
        scrap = K._box(f"Scrap_{k}", (rng.uniform(0.25, 0.6), rng.uniform(0.18, 0.4), 0.03), (math.cos(a) * d, math.sin(a) * d, 0.05), outside if k % 2 else inside, bevel=0.01, rot_z=rng.uniform(0, 3))
        scrap.rotation_euler = (rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), rng.uniform(0, 3))


def cargo_box(size, height, gold=False, plate=True):
    """The crate inside: planks in a heavy frame, metal corners, two straps and a round plate on the lid."""
    if gold:
        wood = K._wood("M_CargoGold_Plank", "#5b3524", "#331a10")
        frame = K._wood("M_CargoGold_Frame", "#43251a", "#22110a")
        metal = S.mat_metal("M_CargoGold_Brass", "#efc25a", rough=0.28)
        rivet = S.mat_metal("M_CargoGold_Rivet", "#ffe6a0", rough=0.2)
        strap = S.mat_paint("M_CargoGold_Strap", "#23306b", rough=0.7)
        disc, ink = "#a51d30", "#ffd35c"
    else:
        wood = K._wood("M_Cargo_Plank", "#96683f", "#5f3c22")
        frame = K._wood("M_Cargo_Frame", "#6f4a2d", "#432a17")
        metal = S.mat_metal("M_Cargo_Steel", "#aab4c2", rough=0.36)
        rivet = S.mat_metal("M_Cargo_Rivet", "#dfe6ee", rough=0.25)
        strap = S.mat_paint("M_Cargo_Strap", "#a81f2e", rough=0.7)
        disc, ink = "#1f6d47", "#f4f7f4"
    K._crate("Cargo", size, height, wood, frame, brace=False, brackets=None, snow=False, seed=2)
    corner_guards(size, height + 0.1, metal, rivet, reach=1.05, wide=0.36, post=height)
    # webbing straps with buckles
    top = height + 0.13
    for k, x in enumerate((-1.32, 1.32)):
        x *= size / 4.5
        K._box(f"Strap_{k}", (0.36, size + 0.1, 0.05), (x, 0, top), strap, bevel=0.015)
        for side in (-1, 1):
            K._box(f"StrapDown_{k}{side}", (0.36, 0.05, height), (x, side * (size / 2 + 0.03), height / 2), strap, bevel=0.015)
        K._box(f"Buckle_{k}", (0.54, 0.4, 0.08), (x, size * 0.29, top + 0.03), metal, bevel=0.03)
        K._box(f"BuckleHole_{k}", (0.34, 0.16, 0.09), (x, size * 0.29, top + 0.035), strap, bevel=0.015)
    if plate:
        r = 0.98 * size / 4.5
        for name, rad, z, mat in (("Rim", r + 0.12, top - 0.01, metal), ("Disc", r, top + 0.03, S.mat_paint(f"M_Cargo_Disc_{gold}", disc, rough=0.45, coat=0.3))):
            bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=rad, depth=0.12, location=(0, 0, z))
            o = bpy.context.active_object
            o.name = f"Plate_{name}"
            o.data.materials.append(mat)
            S.bevel(o, 0.02)
        mark = S.mat_paint(f"M_Cargo_Ink_{gold}", ink, rough=0.4, metal=0.3 if gold else 0.0, coat=0.3)
        z = top + 0.095
        if gold:
            flat_star("Mark", 0, 0, z, r * 0.82, mark, points=5, waist=0.45, height=0.14, turn=math.pi / 2)
        else:
            snowflake("Mark", z, r * 0.84, mark)


def snowflake(name, z, r, mat):
    """Six arms with two pairs of twigs each."""
    for k in range(6):
        a = math.pi / 6 + math.pi / 3 * k
        c, s = math.cos(a), math.sin(a)
        K._box(f"{name}_Arm_{k}", (r, 0.13, 0.06), (c * r / 2, s * r / 2, z + 0.004 * k), mat, bevel=0.015, rot_z=a)
        for at, long in ((0.5, 0.3), (0.76, 0.2)):
            for q in (-1, 1):
                b = a + q * math.radians(52)
                x, y = c * r * at + math.cos(b) * long * r / 2, s * r * at + math.sin(b) * long * r / 2
                K._box(f"{name}_Twig_{k}{at}{q}", (long * r, 0.1, 0.06), (x, y, z - 0.004 * (k + 1) - 0.02 * (at > 0.6)), mat, bevel=0.015, rot_z=b)
    bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=r * 0.2, depth=0.08, location=(0, 0, z + 0.04))
    o = bpy.context.active_object
    o.name = f"{name}_Middle"
    o.data.materials.append(mat)


# name: (build, canvas in units, band cuts, px per unit)
SUPPLY_ASSETS = {
    "supply-crate": (wrapped, 13, [0, 1.6, 99], 32),
    "supply-crate-open": (lambda: wrapped(torn=True), 13, [0, 1.6, 99], 32),
    "supply-cargo": (lambda: cargo_box(4.5, 2.5), 13, [0, 1.6, 99], 32),
    "supply-cargo-gold": (lambda: cargo_box(4.5, 2.5, gold=True), 13, [0, 1.6, 99], 32),
    # the parachute in the snow beside it (a decal in the game: whoever comes by later finds it too)
    "supply-canopy": (fallen_canopy, 18, [0, 99], 32),
    "supply-canopy-legendary": (lambda: fallen_canopy(colors=LEGENDARY), 18, [0, 99], 32),
}
