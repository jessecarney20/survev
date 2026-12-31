"""
What is left when something breaks: planks, torn gift paper, ice shards, a heap of snow
with a hat in it. The game draws these under everybody's feet, where the thing stood.

Outside they are lit from the top left like everything on the island; what breaks inside a
house can lie any way the floor plan turns it, so that is lit from straight above
(furniture.py does the same).

    blender -b --factory-startup -P client/art/prismfall3d/render_all.py -- OUT_DIR rubble-crate ...
    python3 client/art/prismfall3d/finish.py OUT_DIR
"""

import math
import random

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

import furniture as F
import lib3d as L
import stock3d as K
import style as S
import supply as P

SNOW = "#f3f8fd"


# ------------------------------------------------------------------ pieces


def _place(o, loc, turn=0.0, tilt=0.0, roll=0.0):
    o.matrix_world = Matrix.Translation(loc) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tilt, 4, "Y") @ Matrix.Rotation(roll, 4, "X")
    return o


def plank(name, long, wide, thick, mat, loc, turn, rng, tilt=0.0, roll=0.0, torn=(True, True), bevel=0.02):
    """A board that broke across: splinters stand out of its torn ends."""
    bm = bmesh.new()
    teeth = 7
    ends = []
    for side in (0, 1):
        sign = -1 if side == 0 else 1
        pts = []
        for i in range(teeth + 1):
            y = wide * (i / teeth - 0.5)
            jag = 0.0
            if torn[side]:
                jag = rng.uniform(0.0, 0.55) * wide * (1.5 if i % 2 else 0.35)
            pts.append((sign * (long / 2 - jag), y))
        ends.append(pts)
    ring = ends[0] + ends[1][::-1]
    low = [bm.verts.new((x, y, 0)) for x, y in ring]
    top = [bm.verts.new((x, y, thick)) for x, y in ring]
    n = len(ring)
    k = teeth + 1
    # (as strips from one end to the other: one big ragged polygon would fold over itself)
    for i in range(teeth):
        a, b = i, i + 1
        c, d = n - 1 - (i + 1), n - 1 - i
        bm.faces.new((top[a], top[d], top[c], top[b]))
        bm.faces.new((low[a], low[b], low[c], low[d]))
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((low[i], top[i], top[j], low[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object(name, bm, mat)
    if bevel:
        S.bevel(o, bevel, segments=2, limit_deg=50)
    # (the grain runs along x of the board: the wood materials use generated or object space)
    return _place(o, loc, turn, tilt, roll)


def splinters(count, reach, mat, rng, size=0.4, z=0.02, prefix="Splinter"):
    for i in range(count):
        a, d = rng.uniform(0, math.tau), reach * math.sqrt(rng.uniform(0.12, 1))
        plank(f"{prefix}_{i}", rng.uniform(0.45, 1.1) * size, rng.uniform(0.12, 0.26) * size, 0.05, mat, (math.cos(a) * d, math.sin(a) * d, z), rng.uniform(0, 3), rng, tilt=rng.uniform(-0.1, 0.1), bevel=0)


def chunk(name, size, mat, loc, rng, turn=0.0, points=11, smooth=False, bevel=0.02):
    """A faceted lump: the hull round a few random points."""
    bm = bmesh.new()
    for i in range(points):
        a, b = rng.uniform(0, math.tau), math.acos(rng.uniform(-1, 1))
        r = rng.uniform(0.75, 1.0)
        bm.verts.new((math.sin(b) * math.cos(a) * r * size[0] / 2, math.sin(b) * math.sin(a) * r * size[1] / 2, math.cos(b) * r * size[2] / 2))
    out = bmesh.ops.convex_hull(bm, input=list(bm.verts))
    loose = {g for g in (*out["geom_interior"], *out["geom_unused"]) if isinstance(g, bmesh.types.BMVert)}
    bmesh.ops.delete(bm, geom=list(loose), context="VERTS")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    low = min(v.co.z for v in bm.verts)
    o = L.new_object(name, bm, mat, smooth=smooth)
    if bevel:
        S.bevel(o, bevel, segments=2, limit_deg=20)
    return _place(o, (loc[0], loc[1], loc[2] - low * 0.9), turn)


def shell(name, rad, size, outside, inside, loc, rng, turn=0.0, cup=False, thick=0.05, corners=6, lean=0.0):
    """A piece of something round and hollow (a glass ball, a flower pot), belly up, or hollow side up with `cup`."""
    bm = bmesh.new()
    shape = [(math.tau * (i + rng.uniform(-0.3, 0.3)) / corners, size * rng.uniform(0.62, 1.05)) for i in range(corners)]
    # the outline between two corners is straight, with a nick here and there
    line = []
    for (a0, r0), (a1, r1) in zip(shape, shape[1:] + [(shape[0][0] + math.tau, shape[0][1])]):
        p, q = Vector((math.cos(a0) * r0, math.sin(a0) * r0)), Vector((math.cos(a1) * r1, math.sin(a1) * r1))
        for i in range(4):
            line.append(p.lerp(q, i / 4) * (1 + (rng.uniform(-0.05, 0.05) if i else 0)))
    rings = 6
    middle = bm.verts.new((0, 0, 0))
    before = None
    for k in range(1, rings + 1):
        row = []
        for p in line:
            v = p * (k / rings)
            drop = rad - math.sqrt(max(0.02, rad * rad - v.length_squared))
            row.append(bm.verts.new((v.x, v.y, drop if cup else -drop)))
        n = len(row)
        for i in range(n):
            j = (i + 1) % n
            if before is None:
                bm.faces.new((middle, row[i], row[j]))
            else:
                bm.faces.new((before[i], row[i], row[j], before[j]))
        before = row
    low = min(v.co.z for v in bm.verts)
    o = L.new_object(name, bm, inside if cup else outside, smooth=True)
    o.data.materials.append(outside if cup else inside)
    wall = o.modifiers.new("Wall", "SOLIDIFY")
    wall.thickness = thick
    wall.offset = -1
    wall.material_offset = 1
    wall.material_offset_rim = 1
    return _place(o, (loc[0], loc[1], loc[2] - low + thick), turn, lean)


def paper(name, wide, deep, front, back, loc, rng, turn=0.0, curl=0.5, flip=False):
    """A torn sheet of gift paper: ragged all round, its corners rolling up to show the back."""
    seed = rng.uniform(0, 50)
    nx, ny = 22, 16
    sheets = []
    for which in (0, 1):
        bm = bmesh.new()
        rows = []
        for j in range(ny + 1):
            row = []
            for i in range(nx + 1):
                u, v = i / nx - 0.5, j / ny - 0.5
                # ragged edges: the outline moves in and out
                edge_x = 1 - 0.16 * abs(noise.noise(Vector((v * 6, seed, 1.0)))) - 0.07 * (j % 2)
                edge_y = 1 - 0.2 * abs(noise.noise(Vector((u * 6, seed, 7.0)))) - 0.07 * (i % 2)
                x = u * wide * (edge_x if abs(u) > 0.45 else 1)
                y = v * deep * (edge_y if abs(v) > 0.45 else 1)
                far = max(0.0, (u * 1.1 + v * 0.7) - 0.3)
                near = max(0.0, (-u * 0.9 + v * 0.8) - 0.42)
                z = 0.05 + 0.06 * noise.noise(Vector((x * 1.8, y * 1.8, seed))) + 0.03 * math.sin(x * 5 + seed)
                # two corners roll over
                z += curl * 1.35 * far + curl * near
                x -= far * far * 2.6 * wide * 0.5 * curl
                y -= far * far * 1.6 * deep * 0.5 * curl
                row.append(bm.verts.new((x, y, max(0.015, z) + (0 if which == 0 else -0.012))))
            rows.append(row)
        for r0, r1 in zip(rows, rows[1:]):
            for i in range(nx):
                bm.faces.new((r0[i], r0[i + 1], r1[i + 1], r1[i]))
        o = L.new_object(f"{name}_{which}", bm, (front, back)[which ^ flip], smooth=True)
        sheets.append(_place(o, loc, turn))
    return sheets


def ribbon(name, points, width, mat, steps=9):
    """A band that runs softly through all of the points."""
    line = []
    pts = [Vector(p) for p in points]
    for i in range(len(pts) - 1):
        a, b, c, d = pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(len(pts) - 1, i + 2)]
        for k in range(steps):
            t = k / steps
            line.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t**3))
    line.append(pts[-1])
    for q in line:
        q.z = max(0.03, q.z)
    return P.strip(name, [tuple(q) for q in line], width, mat)


def curl(name, mat, loc, rng, turns=1.6, r0=0.55, r1=0.12, wide=0.2, turn=0.0):
    """A ribbon that has sprung into a coil, standing on its edge half fallen over."""
    line = []
    n = 34
    for i in range(n):
        t = i / (n - 1)
        a = turn + math.tau * turns * t
        r = r0 + (r1 - r0) * t
        line.append((loc[0] + math.cos(a) * r, loc[1] + math.sin(a) * r, loc[2] + 0.06 + 0.12 * math.sin(math.pi * t) + 0.05 * math.sin(a * 2)))
    P.strip(name, line, [wide * (0.6 + 0.4 * math.sin(math.pi * min(1, 0.15 + i / n))) for i in range(n)], mat)


def flake(name, r, loc, mat, rng, squash=0.6):
    """a lump of snow"""
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=r, location=loc)
    o = bpy.context.active_object
    o.name = name
    for v in o.data.vertices:
        v.co *= 1 + 0.32 * noise.noise(v.co * (1.6 / r) + Vector((rng.uniform(0, 1), loc[0] * 3, loc[1] * 3)))
        v.co.z *= squash
        if v.co.z < -r * 0.25:
            v.co.z = -r * 0.25
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def dust(count, reach, mat, rng, big=0.13, prefix="Dust"):
    """crumbs of snow all round"""
    for i in range(count):
        a, d = rng.uniform(0, math.tau), reach * (0.45 + 0.55 * math.sqrt(rng.random()))
        flake(f"{prefix}_{i}", rng.uniform(0.35, 1) * big, (math.cos(a) * d, math.sin(a) * d, 0.02), mat, rng)


def snow():
    return S.mat_snow("M_Rubble_Snow", rough=0.85)


# ------------------------------------------------------------------ crates


def crate(kind="wood"):
    """A crate shot to pieces: boards across each other, two broken beams, and what was on it."""
    rng = random.Random(f"crate {kind}")
    light, dark = {
        "wood": (("#8f6340", "#5a3b22"), ("#6f492c", "#45291a")),
        "strong": (("#5b3a28", "#3a2217"), ("#452a1d", "#291610")),
        "snowball": (("#2f9d93", "#1f6f69"), ("#7fd6cd", "#4fb0a6")),
        "ammo": (("#5d6b34", "#3e4822"), ("#4b572a", "#2f371a")),
    }[kind]
    board = K._wood(f"M_Rubble_{kind}", *light)
    beam = K._wood(f"M_Rubble_{kind}_Beam", *dark)
    # two beams underneath, boards over them, one standing on another
    plank("Beam_0", 3.1, 0.42, 0.3, beam, (-0.35, 0.95, 0.02), 0.32, rng)
    plank("Beam_1", 2.3, 0.4, 0.3, beam, (0.75, -1.05, 0.02), -0.55, rng, torn=(True, False))
    for i, (x, y, turn, long, z, tilt) in enumerate((
        (-0.95, -0.35, 1.25, 2.3, 0.04, 0.0),
        (0.35, 0.25, -0.22, 2.5, 0.3, -0.06),
        (1.05, 0.75, 1.0, 1.7, 0.1, 0.1),
        (-0.15, -1.15, 0.42, 1.9, 0.18, 0.05),
        (-1.35, 0.95, -0.75, 1.3, 0.06, 0.0),
        (1.65, -0.25, 1.45, 1.35, 0.05, 0.04),
        (0.05, 1.65, 0.05, 1.2, 0.04, 0.0),
    )):
        plank(f"Board_{i}", long, 0.52, 0.13, board, (x, y, z), turn, rng, tilt=tilt)
    splinters(14, 2.35, board, rng, size=0.55)
    white = snow()
    if kind == "snowball":
        ball = S.mat_snow("M_Rubble_Ball", rough=0.8)
        for i, (x, y) in enumerate(((-1.75, -0.9), (-0.4, 0.55), (0.75, 1.55), (1.75, 0.95), (0.65, -0.35), (-0.95, 1.75), (1.45, -1.5), (-0.75, -1.85), (0.1, -0.55), (2.1, -0.4))):
            r = rng.uniform(0.27, 0.35)
            F._ball(f"Ball_{i}", (r, r, r), (x, y, r + (0.35 if i in (1, 4, 8) else 0)), ball)
    if kind == "strong":
        red = S.mat_paint("M_Rubble_Ribbon", "#b3202f", rough=0.5, coat=0.15)
        steel = S.mat_metal("M_Rubble_Steel", "#aab4c2", rough=0.35)
        ribbon("Ribbon", [(-1.9, -0.5, 0.35), (-1.2, -0.1, 0.5), (-0.4, 0.1, 0.55), (0.4, 0.55, 0.52), (1.0, 0.4, 0.36), (1.7, 0.75, 0.12), (2.3, 0.65, 0.08)], 0.34, red)
        curl("RibbonCurl", red, (-1.3, 1.6, 0.0), rng, wide=0.26, r0=0.5)
        for i, (x, y, t) in enumerate(((1.95, -1.25, 0.4), (-1.95, 0.2, 2.1), (0.9, 1.9, 1.0))):
            for w, d, ox, oy, up in ((0.62, 0.2, 0.21, 0.0, 0.0), (0.2, 0.62, 0.0, 0.21, 0.02)):
                c, s = math.cos(t), math.sin(t)
                K._box(f"Corner_{i}{w}", (w, d, 0.09), (x + ox * c - oy * s, y + ox * s + oy * c, 0.09 + up), steel, bevel=0.02, rot_z=t)
    if kind == "ammo":
        brass = S.mat_metal("M_Rubble_Brass", "#e2b548", rough=0.25)
        for i in range(11):
            a, d = rng.uniform(0, math.tau), rng.uniform(0.6, 2.2)
            o = F._cyl(f"Round_{i}", 0.07, 0.3, (0, 0, 0), brass, verts=14)
            _place(o, (math.cos(a) * d, math.sin(a) * d, 0.08 if d > 1.4 else 0.4), rng.uniform(0, 3), math.pi / 2)
    if kind in ("wood", "strong"):
        nail = S.mat_metal("M_Rubble_Nail", "#8d96a3", rough=0.4)
        for i in range(5):
            a, d = rng.uniform(0, math.tau), rng.uniform(1.2, 2.2)
            _place(F._cyl(f"Nail_{i}", 0.03, 0.32, (0, 0, 0), nail, verts=8), (math.cos(a) * d, math.sin(a) * d, 0.04), rng.uniform(0, 3), math.pi / 2)
    dust(12, 2.5, white, rng)
    for i, (x, y, q, z) in enumerate(((-0.75, 0.75, 0.3, 0.3), (0.55, 0.3, 0.24, 0.4), (0.9, -0.95, 0.22, 0.3))):
        flake(f"Drift_{i}", q, (x, y, z), white, rng, squash=0.4)


def cargo(gold=False):
    """A supply crate broken open: heavy boards, its metal corners, the torn strap and the plate from the lid."""
    rng = random.Random(f"cargo {gold}")
    if gold:
        board, beam = K._wood("M_Rubble_CargoGold", "#5b3524", "#331a10"), K._wood("M_Rubble_CargoGold_Beam", "#43251a", "#22110a")
        metal, strap = S.mat_metal("M_Rubble_Brass2", "#efc25a", rough=0.28), S.mat_paint("M_Rubble_StrapBlue", "#23306b", rough=0.7)
        disc, ink = "#a51d30", "#ffd35c"
    else:
        board, beam = K._wood("M_Rubble_Cargo", "#96683f", "#5f3c22"), K._wood("M_Rubble_Cargo_Beam", "#6f4a2d", "#432a17")
        metal, strap = S.mat_metal("M_Rubble_Steel2", "#aab4c2", rough=0.36), S.mat_paint("M_Rubble_StrapRed", "#a81f2e", rough=0.7)
        disc, ink = "#1f6d47", "#f4f7f4"
    plank("Beam_0", 3.9, 0.52, 0.42, beam, (-0.55, 1.35, 0.02), 0.22, rng)
    plank("Beam_1", 3.3, 0.52, 0.42, beam, (0.65, -1.55, 0.02), -0.3, rng)
    plank("Beam_2", 2.4, 0.5, 0.42, beam, (-2.05, -0.35, 0.02), 1.35, rng, torn=(False, True))
    for i, (x, y, turn, long, z, tilt) in enumerate((
        (0.45, 0.2, 0.12, 3.1, 0.42, -0.04),
        (-0.75, -0.55, -0.55, 2.6, 0.3, 0.05),
        (1.65, 0.95, 1.15, 2.3, 0.16, 0.05),
        (-1.25, 0.6, 0.9, 2.1, 0.46, -0.03),
        (1.95, -0.65, 1.5, 1.7, 0.05, 0.0),
        (-0.3, 2.25, 0.05, 1.7, 0.05, 0.0),
        (-0.6, -2.35, 0.3, 1.8, 0.05, 0.03),
        (2.45, 1.95, -0.6, 1.0, 0.04, 0.0),
    )):
        plank(f"Board_{i}", long, 0.62, 0.16, board, (x, y, z), turn, rng, tilt=tilt)
    splinters(18, 3.0, board, rng, size=0.7)
    for i, (x, y, t) in enumerate(((-2.75, 1.75, 0.6), (2.75, -1.55, 2.4), (-2.45, -1.95, 1.2), (1.6, 2.45, 3.6))):
        c, s = math.cos(t), math.sin(t)
        for w, d, ox, oy, up in ((0.95, 0.32, 0.3, 0.0, 0.0), (0.32, 0.95, 0.0, 0.3, 0.03)):
            K._box(f"Guard_{i}{w}", (w, d, 0.13), (x + ox * c - oy * s, y + ox * s + oy * c, 0.12 + up), metal, bevel=0.03, rot_z=t)
        for ox, oy in ((0.55, 0), (0, 0.55)):
            F._ball(f"GuardRivet_{i}{ox}", (0.07, 0.07, 0.05), (x + ox * c - oy * s, y + ox * s + oy * c, 0.22), metal, segments=12)
    # the strap, sprung off
    ribbon("Strap", [(-2.6, 0.75, 0.1), (-1.9, 0.95, 0.5), (-1.1, 0.3, 0.72), (-0.3, 0.45, 0.76), (0.5, -0.2, 0.74), (1.3, -0.25, 0.6), (1.9, -1.2, 0.3), (2.3, -2.1, 0.08)], 0.36, strap)
    # and the round plate, thrown clear of it
    a = 0.5
    for name, rad, z, mat in (("Rim", 0.86, 0.12, metal), ("Disc", 0.74, 0.17, S.mat_paint(f"M_Rubble_Disc_{gold}", disc, rough=0.45, coat=0.3))):
        o = F._cyl(f"Plate_{name}", rad, 0.1, (0, 0, 0), mat, verts=48, smooth=False)
        S.bevel(o, 0.02)
        _place(o, (0.35, -0.35, z + 0.6), a, 0.1)
    before = set(bpy.data.objects)
    mark = S.mat_paint(f"M_Rubble_Ink_{gold}", ink, rough=0.4, metal=0.3 if gold else 0.0, coat=0.3)
    if gold:
        P.flat_star("Mark", 0, 0, 0.23, 0.62, mark, points=5, waist=0.45, height=0.1, turn=math.pi / 2)
    else:
        P.snowflake("Mark", 0.23, 0.62, mark)
    move = Matrix.Translation((0.35, -0.35, 0.6)) @ Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(0.1, 4, "Y")
    bpy.context.view_layer.update()
    for o in set(bpy.data.objects) - before:
        o.matrix_world = move @ o.matrix_world
    dust(14, 3.1, snow(), rng, big=0.16)


def legendary():
    """The Legendary Drop, emptied: lacquered panels with gold edges, and chips of the prism from its lid."""
    rng = random.Random("legendary rubble")
    lacquer = S.mat_paint("M_Rubble_Lacquer", "#5a24a6", rough=0.3, coat=0.5)
    deep = S.mat_paint("M_Rubble_LacquerDeep", "#34125f", rough=0.5, coat=0.2)
    gold = S.mat_metal("M_Rubble_Gold", "#f0c050", rough=0.24)
    for i, (x, y, turn, long, wide, z, tilt) in enumerate((
        (-0.4, 0.55, 0.2, 3.0, 1.15, 0.12, 0.0),
        (0.75, -0.85, -0.45, 2.5, 1.0, 0.34, -0.08),
        (-1.55, -0.95, 1.1, 2.0, 0.9, 0.08, 0.04),
        (1.75, 0.95, 1.35, 1.9, 0.9, 0.08, 0.0),
        (-0.35, 2.05, -0.1, 1.7, 0.7, 0.05, 0.0),
        (0.4, -2.25, 0.25, 1.5, 0.65, 0.05, 0.0),
    )):
        plank(f"Panel_{i}", long, wide, 0.16, lacquer if i % 2 == 0 else deep, (x, y, z), turn, rng, tilt=tilt)
        c, s = math.cos(turn), math.sin(turn)
        for q in (-1, 1):
            off = q * wide / 2
            plank(f"Trim_{i}{q}", long * rng.uniform(0.55, 0.85), 0.15, 0.13, gold, (x - s * off, y + c * off, z + 0.08), turn, rng, tilt=tilt, bevel=0.03)
    for i, (x, y, t) in enumerate(((2.55, -1.35, 0.4), (-2.6, 1.3, 2.2), (1.5, 2.4, 3.9), (-1.9, -2.3, 5.2))):
        c, s = math.cos(t), math.sin(t)
        for w, d, ox, oy, up in ((0.9, 0.34, 0.28, 0.0, 0.0), (0.34, 0.9, 0.0, 0.28, 0.03)):
            K._box(f"Guard_{i}{w}", (w, d, 0.15), (x + ox * c - oy * s, y + ox * s + oy * c, 0.12 + up), gold, bevel=0.04, rot_z=t)
    gems = [S.mat_gem(f"M_Rubble_Prism_{i}", c, 0.35, 0.12) for i, c in enumerate(("#7be9ff", "#c18bff", "#ff9adf"))]
    for i in range(12):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.3, 2.4)
        chunk(f"Prism_{i}", (rng.uniform(0.2, 0.5), rng.uniform(0.14, 0.3), rng.uniform(0.15, 0.3)), gems[i % 3], (math.cos(a) * d, math.sin(a) * d, 0.02 if d > 1.8 else 0.3), rng, turn=rng.uniform(0, 3), points=8)
    dust(10, 3.0, snow(), rng, big=0.14)


def chest():
    """The pirate chest: boards, its iron bands, and the coins nobody picked up."""
    rng = random.Random("chest rubble")
    board = K._wood("M_Rubble_Chest", "#7f4d2c", "#4f2c17")
    iron = S.mat_paint("M_Rubble_Iron", "#23262d", rough=0.5, metal=0.6)
    coin = S.mat_metal("M_Rubble_Coin", "#f3c44c", rough=0.22)
    for i, (x, y, turn, long, z, tilt) in enumerate((
        (-0.5, 0.95, 0.1, 3.3, 0.04, 0.0), (0.6, -0.15, -0.2, 3.0, 0.3, -0.05), (-1.1, -0.9, 0.4, 2.5, 0.12, 0.05),
        (1.55, 1.15, 0.95, 1.9, 0.12, 0.04), (0.75, -1.7, 0.08, 2.0, 0.05, 0.0), (-2.2, 0.35, 1.3, 1.5, 0.05, 0.0),
    )):
        plank(f"Board_{i}", long, 0.62, 0.17, board, (x, y, z), turn, rng, tilt=tilt)
    for i, (x, y, turn) in enumerate(((-1.6, 1.8, 0.5), (1.9, -0.7, 1.9), (0.1, 0.4, 1.2))):
        line = [(x + math.cos(turn) * t, y + math.sin(turn) * t, 0.1 + 0.42 * math.sin(math.pi * (t + 1.1) / 2.2) + (0.35 if i == 2 else 0)) for t in (-1.1, -0.7, -0.3, 0.1, 0.5, 0.8, 1.1)]
        o = P.strip(f"Band_{i}", line, [0.3] * 7, iron)
    for i in range(16):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.4, 2.5)
        o = F._cyl(f"Coin_{i}", 0.17, 0.05, (0, 0, 0), coin, verts=24, smooth=False)
        S.bevel(o, 0.012)
        _place(o, (math.cos(a) * d, math.sin(a) * d * 0.8, 0.05 if d > 1.7 else 0.42), rng.uniform(0, 3), rng.uniform(-0.35, 0.35))
    splinters(12, 2.7, board, rng, size=0.6)
    dust(9, 2.8, snow(), rng)


# ------------------------------------------------------------------ presents and glass


def gift(paper_color, ribbon_color, dots=None):
    """A present, unwrapped in a hurry: the box squashed flat, paper everywhere, the ribbon in curls."""
    rng = random.Random(f"gift {paper_color}")
    front = S.mat_paint(f"M_Rubble_Paper_{paper_color}", paper_color, rough=0.42, coat=0.2)
    back = S.mat_paint("M_Rubble_PaperBack", "#f4ece6", rough=0.85)
    tie = S.mat_paint(f"M_Rubble_Ribbon_{ribbon_color}", ribbon_color, rough=0.35, metal=0.2, coat=0.35)
    card = S.mat_paint("M_Rubble_Card", "#b98f63", rough=0.85)
    card_in = S.mat_paint("M_Rubble_CardIn", "#8d6a45", rough=0.9)
    # the box: its floor, and four sides that fell outward
    K._box("Card_Floor", (1.5, 1.5, 0.05), (0.05, 0.0, 0.05), card_in, bevel=0.0, rot_z=0.3)
    for k in range(4):
        a = 0.3 + math.pi / 2 * k
        d = 1.12 if k != 1 else 0.98
        o = K._box(f"Card_Side_{k}", (0.72, 1.45, 0.045), (0, 0, 0), card if k % 2 else card_in, bevel=0.0)
        _place(o, (0.05 + math.cos(a) * d, math.sin(a) * d, (0.05, 0.36, 0.07, 0.16)[k]), a, (0.0, -0.55, 0.0, -0.2)[k])
    for i, (x, y, w, d, turn, c, flip) in enumerate((
        (-1.15, 0.75, 1.9, 1.35, 0.5, 0.75, False),
        (0.95, 1.05, 1.6, 1.2, -0.6, 0.8, False),
        (0.75, -1.05, 2.0, 1.3, 0.25, 0.7, False),
        (-0.95, -0.95, 1.4, 1.1, 1.9, 0.9, True),
        (0.15, 0.1, 1.25, 0.95, 1.0, 0.8, False),
    )):
        paper(f"Paper_{i}", w, d, front, back, (x, y, 0.06 + (0.12 if i == 4 else 0.02 * i)), rng, turn, c, flip)
    for i in range(9):
        a, d = rng.uniform(0, math.tau), rng.uniform(1.4, 2.15)
        o = K._box(f"Scrap_{i}", (rng.uniform(0.16, 0.36), rng.uniform(0.1, 0.24), 0.02), (0, 0, 0), front if i % 3 else back, bevel=0.0)
        _place(o, (math.cos(a) * d, math.sin(a) * d, 0.05), rng.uniform(0, 3), rng.uniform(-0.25, 0.25))
    curl("Curl_0", tie, (-1.55, -0.35, 0.05), rng, r0=0.5, turn=0.4)
    curl("Curl_1", tie, (1.55, -0.1, 0.05), rng, r0=0.42, turns=1.3, turn=2.2)
    ribbon("Ribbon", [(-0.75, 1.75, 0.08), (-0.35, 1.2, 0.3), (0.2, 0.9, 0.42), (0.35, 0.35, 0.4), (0.9, 0.0, 0.4), (1.0, -0.6, 0.36), (1.7, -1.15, 0.14), (1.9, -1.6, 0.06)], 0.19, tie)
    P.bow(0.16, tie, size=0.44, turn=0.5, seed=4, at=(-0.3, -0.3), tails=False)


def ornament(color, inside="#e9edf2"):
    """A glass ball off a giant's tree, burst: thin curved shards, silver on the inside, and the cap it hung by."""
    rng = random.Random(f"ornament {color}")
    glass = S.mat_paint(f"M_Rubble_Glass_{color}", color, rough=0.12, metal=0.35, coat=0.9)
    silver = S.mat_metal("M_Rubble_Silver", inside, rough=0.16)
    gold = S.mat_metal("M_Rubble_Cap", "#e9b93f", rough=0.25)
    for i, (x, y, size, cup, corners) in enumerate((
        (-0.75, 0.35, 0.82, True, 6), (0.7, 0.6, 0.72, False, 5), (0.35, -0.75, 0.78, True, 6), (-0.6, -0.95, 0.5, False, 5),
        (1.45, -0.25, 0.42, True, 5), (-1.6, -0.2, 0.38, False, 4), (0.1, 1.5, 0.4, True, 5), (1.2, -1.35, 0.32, False, 4), (-1.35, 1.25, 0.34, True, 4),
    )):
        shell(f"Shard_{i}", 1.05, size, glass, silver, (x, y, 0.0), rng, turn=rng.uniform(0, 6), cup=cup, thick=0.035, corners=corners, lean=rng.uniform(-0.14, 0.14))
    for i in range(16):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.5, 1.95)
        chunk(f"Bit_{i}", (rng.uniform(0.08, 0.2), rng.uniform(0.06, 0.14), 0.04), glass if i % 2 else silver, (math.cos(a) * d, math.sin(a) * d, 0.02), rng, turn=rng.uniform(0, 3), points=7, bevel=0)
    cap = F._cyl("Cap", 0.3, 0.3, (0, 0, 0), gold, verts=28)
    S.bevel(cap, 0.04)
    _place(cap, (1.5, 0.95, 0.27), 0.7, 1.35)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.04, location=(1.78, 1.2, 0.1), rotation=(0.3, 0.2, 0))
    bpy.context.active_object.data.materials.append(gold)
    S.shade_smooth(bpy.context.active_object)


def ice():
    """A block of ice in pieces."""
    rng = random.Random("ice rubble")
    clear = S.mat_ice("M_Rubble_Ice", "#8fdcf0", 0.12)
    pale = S.mat_ice("M_Rubble_IcePale", "#c9f1fa", 0.2)
    for i, (x, y, w, d, h) in enumerate((
        (-0.55, 0.35, 1.9, 1.4, 0.9), (0.9, 0.25, 1.55, 1.2, 0.75), (0.1, -1.0, 1.6, 1.1, 0.65), (-1.45, -0.7, 1.1, 0.9, 0.5),
        (0.35, 1.4, 1.15, 0.8, 0.5), (1.65, -0.85, 0.95, 0.7, 0.42), (-1.45, 1.2, 0.8, 0.65, 0.4), (1.75, 1.15, 0.65, 0.5, 0.32),
    )):
        chunk(f"Ice_{i}", (w, d, h), clear if i % 3 else pale, (x, y, 0.0), rng, turn=rng.uniform(0, 3), points=10)
    for i in range(18):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.7, 2.15)
        chunk(f"Sliver_{i}", (rng.uniform(0.14, 0.34), rng.uniform(0.08, 0.16), 0.1), pale if i % 2 else clear, (math.cos(a) * d, math.sin(a) * d, 0.0), rng, turn=rng.uniform(0, 3), points=7, bevel=0)
    dust(14, 2.0, snow(), rng, big=0.12)


def crystal(kind, throw=""):
    """One of the island's crystals: the rock it stood on in lumps, low enough to walk over, a few stumps
    still in it, and what was on top of them all around. (Another `throw` lies differently.)"""
    import assets as A

    rng = random.Random(f"crystal rubble {kind}{throw}")
    gem, stone = A.crystal_material(kind), A.stone_material()
    for i in range(9):
        a, d = math.tau * i / 8 + rng.uniform(-0.3, 0.3), rng.uniform(0.75, 1.25) if i < 8 else 0
        big = rng.uniform(0.6, 1.05) if i < 8 else 1.1
        chunk(f"Rock_{i}", (big, big * rng.uniform(0.65, 0.9), rng.uniform(0.26, 0.42)), stone, (math.cos(a) * d, math.sin(a) * d, 0.0), rng, turn=rng.uniform(0, 3), points=9)

    def broken(name, r, length, tip):
        """a crystal that ends in a rough break at its foot"""
        o = L.crystal(name, gem, r, length, tip, rng)
        for v in o.data.vertices:
            if v.co.z < 0:
                v.co.z += rng.uniform(-0.9, 0.9) * r
        return o

    for i in range(5):
        a, d, r = math.tau * i / 5 + rng.uniform(-0.4, 0.4), rng.uniform(0.3, 0.85), rng.uniform(0.22, 0.36)
        o = L.crystal(f"Stump_{i}", gem, r, 0.5, 0.0, rng)
        for v in o.data.vertices:
            if v.co.z > 0:
                v.co.z = rng.uniform(0.3, 0.56)
        L.place(o, (math.cos(a) * d, math.sin(a) * d, 0.08), tilt=math.radians(rng.uniform(15, 45)), toward=a)
    for i in range(6):
        a, d, r = math.tau * i / 6 + rng.uniform(-0.45, 0.45), rng.uniform(1.45, 2.6), rng.uniform(0.14, 0.33)
        L.place(broken(f"Lost_{i}", r, r * rng.uniform(1.0, 3.0), r * rng.uniform(1.1, 1.9)), (math.cos(a) * d, math.sin(a) * d, r * 0.75), tilt=math.radians(rng.uniform(80, 95)), toward=rng.uniform(0, math.tau))
    for i in range(30):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.8, 3.0)
        chunk(f"Sliver_{i}", (rng.uniform(0.16, 0.42), rng.uniform(0.09, 0.2), 0.12), gem if i % 4 else stone, (math.cos(a) * d, math.sin(a) * d, 0.0), rng, turn=rng.uniform(0, 3), points=7, bevel=0)


# ------------------------------------------------------------------ out in the snow


def snowman():
    """Bowled over: lumps of him, his hat, his nose, his buttons."""
    rng = random.Random("snowman rubble")
    white = snow()
    coal = S.mat_paint("M_Rubble_Coal", "#23252d", rough=0.7)
    felt = S.mat_paint("M_Rubble_Hat", "#262a35", rough=0.75)
    band = S.mat_paint("M_Rubble_HatBand", "#b3202f", rough=0.6)
    carrot = S.mat_paint("M_Rubble_Carrot", "#ec7a1f", rough=0.55)
    twig = S.mat_paint("M_Rubble_Twig", "#5a3b27", rough=0.85)
    for i, (x, y, r, q) in enumerate((
        (-0.35, 0.05, 1.05, 0.55), (0.75, -0.25, 0.75, 0.62), (0.15, 0.95, 0.62, 0.62), (-1.35, -0.55, 0.55, 0.62), (0.1, -1.15, 0.58, 0.6),
        (-1.25, 0.95, 0.42, 0.7), (1.6, 0.45, 0.38, 0.7), (1.25, -1.15, 0.36, 0.7), (-0.75, -1.45, 0.3, 0.7), (0.95, 1.55, 0.28, 0.7), (-1.95, 0.2, 0.26, 0.7),
    )):
        flake(f"Lump_{i}", r, (x, y, r * 0.2), white, rng, squash=q)
    dust(26, 2.25, white, rng, big=0.2)
    # the hat, on its side
    turn = 0.55
    tip = 1.15
    base = Vector((0.95, 0.35, 0.62))
    for name, r, d, up, mat in (("Brim", 0.62, 0.08, 0.0, felt), ("Top", 0.4, 0.58, 0.32, felt), ("Band", 0.425, 0.14, 0.1, band)):
        o = F._cyl(f"Hat_{name}", r, d, (0, 0, 0), mat, verts=36)
        S.bevel(o, 0.03)
        o.matrix_world = Matrix.Translation(base) @ Matrix.Rotation(turn, 4, "Z") @ Matrix.Rotation(tip, 4, "Y") @ Matrix.Translation((0, 0, up))
    _place(F._cyl("Carrot", 0.13, 0.78, (0, 0, 0), carrot, verts=20, r2=0.015), (-0.45, -0.75, 0.62), -0.9, math.pi / 2 - 0.12)
    for i, (x, y, z) in enumerate(((-0.95, 0.35, 0.62), (-0.25, 0.5, 0.68), (1.55, -0.35, 0.1), (-1.65, -1.05, 0.1), (0.45, -1.75, 0.1))):
        chunk(f"Coal_{i}", (0.24, 0.22, 0.2), coal, (x, y, z), rng, points=9)
    for i, (x, y, z, t) in enumerate(((-1.35, 0.35, 0.4, 2.5), (0.7, -0.85, 0.5, -0.5))):
        c, s = math.cos(t), math.sin(t)
        for k, (a0, b0, a1, b1, r) in enumerate(((0, 0, 1.25, 0.1, 0.055), (0.8, 0.05, 1.2, 0.45, 0.04), (0.85, 0.06, 1.3, -0.3, 0.035))):
            p, q = Vector((x + a0 * c - b0 * s, y + a0 * s + b0 * c, z)), Vector((x + a1 * c - b1 * s, y + a1 * s + b1 * c, z - 0.12))
            cu = bpy.data.curves.new(f"Arm_{i}{k}", "CURVE")
            cu.dimensions = "3D"
            cu.bevel_depth = r
            sp = cu.splines.new("POLY")
            sp.points.add(1)
            sp.points[0].co, sp.points[1].co = (*p, 1), (*q, 1)
            cu.materials.append(twig)
            bpy.context.scene.collection.objects.link(bpy.data.objects.new(f"Arm_{i}{k}", cu))


def lamp():
    """The lamp post: its foot still stands, the rest lies in the snow with the lantern smashed."""
    rng = random.Random("lamp rubble")
    iron = S.mat_paint("M_Rubble_Post", "#3a414e", rough=0.45, metal=0.7)
    glass = S.mat_paint("M_Rubble_Pane", "#ffd98a", rough=0.12, coat=0.9)
    white = snow()
    foot = F._cyl("Foot", 0.36, 0.34, (0, 0, 0.17), iron, verts=8, r2=0.22, smooth=False)
    S.bevel(foot, 0.03)
    plank("Stub", 0.4, 0.2, 0.2, iron, (0.0, 0.0, 0.3), 0.8, rng, tilt=-0.9, bevel=0.01)
    turn = -0.62
    c, s = math.cos(turn), math.sin(turn)
    _place(F._cyl("Post", 0.13, 2.3, (0, 0, 0), iron, verts=12), (c * 1.45, s * 1.45, 0.16), turn, math.pi / 2 + 0.02)
    for d in (0.7, 1.6):
        _place(F._cyl(f"PostRing_{d}", 0.19, 0.14, (0, 0, 0), iron, verts=16), (c * d, s * d, 0.17), turn, math.pi / 2)
    # the lantern: a bent frame, its little roof, panes all over
    x, y = c * 2.75, s * 2.75
    for i, (a, b) in enumerate(((-0.26, -0.24), (-0.26, 0.24), (0.3, -0.2), (0.3, 0.26))):
        plank(f"Frame_{i}", 0.62, 0.07, 0.07, iron, (x + a * 0.4 - b * s, y + a * s + b * c, 0.06 + 0.08 * i), turn + 0.2 * (i - 1.5), rng, bevel=0.01, torn=(False, False))
    roof = F._cyl("Roof", 0.46, 0.34, (0, 0, 0), iron, verts=4, r2=0.06, smooth=False)
    S.bevel(roof, 0.02)
    _place(roof, (x + 0.55, y + 0.35, 0.24), 0.4, 0.5)
    for i in range(14):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.15, 0.95)
        chunk(f"Pane_{i}", (rng.uniform(0.12, 0.34), rng.uniform(0.1, 0.22), 0.04), glass, (x + math.cos(a) * d, y + math.sin(a) * d, 0.02), rng, turn=rng.uniform(0, 3), points=7, bevel=0)
    for i in range(7):
        a = rng.uniform(0, math.tau)
        flake(f"Heap_{i}", rng.uniform(0.12, 0.26), (math.cos(a) * 0.45, math.sin(a) * 0.45, 0.04), white, rng)
    dust(8, 1.4, white, rng)


def candycane():
    """The candy cane, snapped: a stub in the snow, its crook, pieces of the stick, crumbs and the bow."""
    rng = random.Random("candy cane rubble")
    white, red = S.mat_paint("M_Rubble_Candy", "#fbf4f2", rough=0.2, coat=1.0), S.mat_paint("M_Rubble_CandyRed", "#d3192a", rough=0.2, coat=1.0)
    r = 0.3

    def stick(name, long, loc, turn, tilt=math.pi / 2, bend=0.0):
        """a piece of it: the stripes run round it like a screw, both ends broken off rough"""
        bm = bmesh.new()
        sides, steps = 28, max(6, int(long * 22))
        ends = [[rng.uniform(-0.09, 0.09) for _ in range(sides)] for _ in range(2)]
        rows = []
        for k in range(steps + 1):
            t = k / steps
            ring = []
            for a in range(sides):
                w = math.tau * a / sides
                z = long * (t - 0.5) + (ends[0][a] * max(0, 1 - 6 * t) + ends[1][a] * max(0, 6 * t - 5))
                p = Vector((math.cos(w) * r, math.sin(w) * r, z))
                if bend:
                    # wound round a circle in the x-z plane
                    turned = z * bend
                    p = Vector((1 / bend - (1 / bend - p.x) * math.cos(turned), p.y, (1 / bend - p.x) * math.sin(turned)))
                ring.append(bm.verts.new(p))
            rows.append(ring)
        for k, (r0, r1) in enumerate(zip(rows, rows[1:])):
            for a in range(sides):
                f = bm.faces.new((r0[a], r0[(a + 1) % sides], r1[(a + 1) % sides], r1[a]))
                f.material_index = 1 if (a / sides + long * k / steps * 1.05) % 0.5 < 0.24 else 0
                f.smooth = True
        for ring, back in ((rows[0], True), (rows[-1], False)):
            middle = bm.verts.new(sum((v.co for v in ring), Vector()) / sides)
            for a in range(sides):
                f = bm.faces.new((ring[a], ring[(a + 1) % sides], middle) if not back else (ring[(a + 1) % sides], ring[a], middle))
                f.material_index = 0
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        o = L.new_object(name, bm, white)
        o.data.materials.append(red)
        return _place(o, loc, turn, tilt)

    stick("Stub", 0.42, (0.0, 0.0, 0.16), 0.4, 0.12)
    # (the crook lies flat on its side)
    _place(stick("Crook", 1.75, (0, 0, 0), 0.0, 0.0, bend=1.75), (1.05, 0.95, r), 0.7, 0.0, math.pi / 2)
    stick("Stick_0", 1.35, (0.95, -0.85, r), -0.75)
    stick("Stick_1", 0.85, (-1.15, -0.55, r), 0.5)
    stick("Stick_2", 0.6, (-0.6, 1.1, r), 2.1)
    for i in range(16):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.4, 1.9)
        chunk(f"Crumb_{i}", (rng.uniform(0.1, 0.26), rng.uniform(0.08, 0.18), 0.12), red if i % 3 == 0 else white, (math.cos(a) * d, math.sin(a) * d, 0.0), rng, turn=rng.uniform(0, 3), points=8, bevel=0.01)
    green = S.mat_paint("M_Rubble_CandyBow", "#1d7a3e", rough=0.4, coat=0.3)
    for k in range(2):
        a = 2.4 + k * 0.7
        ribbon(f"Bow_{k}", [(0.1 + math.cos(a + 0.5 * j) * 0.22 * j, -1.2 + math.sin(a + 0.5 * j) * 0.2 * j, 0.05 + 0.03 * (j % 2)) for j in range(4)], 0.16, green)
    dust(9, 1.5, snow(), rng)


def fence():
    """The village fence, trampled: rails and pickets across each other, their snow beside them."""
    rng = random.Random("fence rubble")
    wood = S.mat_paint("M_Fence_Wood", "#8a5c3a", rough=0.8)
    white = snow()
    for i, (x, long, turn) in enumerate(((-2.35, 2.3, 0.09), (0.15, 2.0, -0.13), (2.45, 1.9, 0.06), (-0.9, 1.7, -0.3))):
        plank(f"Rail_{i}", long, 0.2, 0.13, wood, (x, rng.uniform(-0.28, 0.28), 0.08), turn, rng)
    for i in range(10):
        x = -3.3 + i * 0.733 + rng.uniform(-0.2, 0.2)
        stands = i in (0, 5, 9)
        if stands:
            plank(f"Stub_{i}", 0.34, 0.34, 0.2, wood, (x, 0, 0.1), 0.0, rng, tilt=-math.pi / 2 + 0.1, torn=(False, True))
        else:
            plank(f"Picket_{i}", rng.uniform(0.7, 1.15), 0.32, 0.14, wood, (x, rng.uniform(-0.5, 0.5), 0.2), math.pi / 2 + rng.uniform(-0.9, 0.9), rng, tilt=rng.uniform(-0.08, 0.08), torn=(True, False))
        flake(f"Cap_{i}", rng.uniform(0.12, 0.22), (x + rng.uniform(-0.3, 0.3), rng.uniform(-0.75, 0.75), 0.03), white, rng)
    for i in range(14):
        plank(f"Splinter_{i}", rng.uniform(0.18, 0.44), rng.uniform(0.05, 0.1), 0.05, wood, (rng.uniform(-3.6, 3.6), rng.uniform(-0.9, 0.9), 0.02), rng.uniform(0, 3), rng, bevel=0)


def bench():
    rng = random.Random("bench rubble")
    board = K._wood("M_Rubble_Bench", "#6b4128", "#432515")
    iron = S.mat_paint("M_Rubble_BenchIron", "#20232a", rough=0.5, metal=0.6)
    for i, (x, y, turn, long, z, tilt) in enumerate(((-0.85, 0.35, 0.18, 2.1, 0.1, 0.0), (0.95, 0.15, -0.35, 1.8, 0.2, -0.08), (-0.3, -0.45, -0.1, 2.3, 0.05, 0.0), (1.2, -0.75, 0.55, 1.3, 0.05, 0.0), (-1.5, -0.65, 1.0, 1.1, 0.12, 0.05))):
        plank(f"Slat_{i}", long, 0.34, 0.12, board, (x, y, z), turn, rng, tilt=tilt)
    for i, (x, y, t) in enumerate(((-1.75, 0.55, 0.5), (1.85, 0.55, 2.0))):
        line = [(x + math.cos(t) * a - math.sin(t) * b, y + math.sin(t) * a + math.cos(t) * b, 0.08) for a, b in ((-0.45, 0.0), (0.0, 0.05), (0.4, 0.0), (0.45, 0.45), (0.35, 0.8))]
        cu = bpy.data.curves.new(f"Leg_{i}", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.065
        sp = cu.splines.new("POLY")
        sp.points.add(len(line) - 1)
        for p, q in zip(sp.points, line):
            p.co = (*q, 1)
        cu.materials.append(iron)
        bpy.context.scene.collection.objects.link(bpy.data.objects.new(f"Leg_{i}", cu))
    splinters(10, 1.9, board, rng, size=0.5)
    white = snow()
    for i, (x, y, r) in enumerate(((-0.4, 0.05, 0.42), (0.45, 0.3, 0.32), (0.3, -0.75, 0.26))):
        flake(f"Heap_{i}", r, (x, y, 0.22), white, rng, squash=0.45)
    dust(9, 2.0, white, rng)


# ------------------------------------------------------------------ inside the houses


def furniture():
    """Drawers, a table, a bookcase: boards, a drawer front with its knob, a sheet of paper."""
    F._indoor()
    rng = random.Random("furniture rubble")
    board, light = K._wood("M_Rubble_Walnut", "#7a4b2c", "#4f2e18"), K._wood("M_Rubble_Oak", "#a06c40", "#71482b")
    brass = S.mat_metal("M_Rubble_Knob", "#e2b548", rough=0.28)
    for i, (x, y, turn, long, wide, z, tilt, mat) in enumerate((
        (-0.45, 0.35, 0.3, 2.3, 0.62, 0.04, 0.0, board), (0.65, -0.3, -0.5, 2.1, 0.55, 0.22, -0.06, board), (-0.85, -0.75, 1.2, 1.5, 0.45, 0.06, 0.04, light),
        (1.15, 0.85, 0.9, 1.4, 0.5, 0.06, 0.0, board), (0.1, 1.25, -0.05, 1.3, 0.4, 0.05, 0.0, light), (0.35, -1.35, 0.15, 1.4, 0.4, 0.05, 0.0, board),
    )):
        plank(f"Board_{i}", long, wide, 0.12, mat, (x, y, z), turn, rng, tilt=tilt)
    K._box("Front", (1.15, 0.52, 0.12), (-1.25, 0.75, 0.14), light, bevel=0.04, rot_z=-0.35)
    F._ball("Knob", (0.09, 0.09, 0.09), (-1.25, 0.75, 0.27), brass, segments=16)
    sheet = S.mat_paint("M_Rubble_Letter", "#efe6d2", rough=0.8)
    for i, (x, y, t) in enumerate(((1.35, -0.95, 0.4), (-1.55, -0.2, 1.1))):
        K._box(f"Letter_{i}", (0.42, 0.56, 0.015), (x, y, 0.03), sheet, bevel=0.0, rot_z=t)
    splinters(14, 1.75, board, rng, size=0.45)


def china(steel=False):
    """The toilet: curved shards, half of the seat, a puddle."""
    F._indoor()
    rng = random.Random(f"china {steel}")
    white = S.mat_metal("M_Rubble_ToiletSteel", "#aeb9c6", rough=0.25) if steel else S.mat_paint("M_Rubble_China", "#ecebe7", rough=0.22, coat=0.6)
    inner = S.mat_metal("M_Rubble_ToiletSteelIn", "#8592a2", rough=0.35) if steel else S.mat_paint("M_Rubble_ChinaIn", "#cfd6dc", rough=0.35, coat=0.3)
    water = S.mat_paint("M_Rubble_Puddle", "#9fc6de", rough=0.05, coat=1.0)
    water.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.4
    bm = bmesh.new()
    n = 60
    ring = [bm.verts.new((math.cos(math.tau * i / n) * 1.5 * (1 + 0.28 * noise.noise(Vector((math.cos(math.tau * i / n) * 1.3, math.sin(math.tau * i / n) * 1.3, 4.2)))), math.sin(math.tau * i / n) * 1.25 * (1 + 0.3 * noise.noise(Vector((math.cos(math.tau * i / n) * 1.3, math.sin(math.tau * i / n) * 1.3, 9.1)))), 0.015)) for i in range(n)]
    bm.faces.new(ring)
    L.new_object("Puddle", bm, water)
    for i, (x, y, size, cup, corners) in enumerate((
        (-0.55, 0.3, 0.78, True, 6), (0.65, 0.25, 0.68, False, 5), (0.05, -0.75, 0.62, True, 5), (-1.15, -0.55, 0.42, False, 5), (1.2, -0.55, 0.4, True, 4), (0.35, 1.15, 0.45, False, 5), (-0.95, 1.1, 0.34, True, 4),
    )):
        shell(f"Shard_{i}", 0.95, size, white, inner, (x, y, 0.02), rng, turn=rng.uniform(0, 6), cup=cup, thick=0.09, corners=corners, lean=rng.uniform(-0.1, 0.1))
    # half of the seat
    line = [(1.0 + math.cos(a) * 0.55, 0.95 + math.sin(a) * 0.7, 0.1) for a in [0.4 + math.pi * 1.05 * i / 16 for i in range(17)]]
    cu = bpy.data.curves.new("Seat", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.11
    sp = cu.splines.new("POLY")
    sp.points.add(len(line) - 1)
    for p, q in zip(sp.points, line):
        p.co = (*q, 1)
    cu.materials.append(white)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("Seat", cu))
    for i in range(14):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.6, 1.8)
        chunk(f"Bit_{i}", (rng.uniform(0.1, 0.24), rng.uniform(0.08, 0.16), 0.07), white, (math.cos(a) * d, math.sin(a) * d, 0.02), rng, turn=rng.uniform(0, 3), points=7, bevel=0)


def pot():
    """The flower pot: clay, soil, and what is left of the poinsettia."""
    F._indoor()
    rng = random.Random("pot rubble")
    clay, clay_in = S.mat_paint("M_Rubble_Clay", "#b8643c", rough=0.7), S.mat_paint("M_Rubble_ClayIn", "#8a4527", rough=0.8)
    soil = S.mat_paint("M_Rubble_Soil", "#3b2619", rough=0.95)
    leaf, petal = S.mat_paint("M_Rubble_Leaf", "#2f6b45", rough=0.6), S.mat_paint("M_Rubble_Petal", "#c3243a", rough=0.5)
    flake("Soil", 0.78, (0.05, -0.05, 0.05), soil, rng, squash=0.42)
    for i in range(24):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.6, 1.35)
        flake(f"Crumb_{i}", rng.uniform(0.05, 0.13), (math.cos(a) * d, math.sin(a) * d, 0.02), soil, rng)
    for i, (x, y, size, cup, corners) in enumerate(((-0.95, 0.45, 0.55, True, 5), (0.95, 0.35, 0.5, False, 5), (0.35, -1.05, 0.5, True, 5), (-0.7, -0.85, 0.42, False, 4), (0.25, 1.15, 0.36, True, 4))):
        shell(f"Clay_{i}", 0.85, size, clay, clay_in, (x, y, 0.02), rng, turn=rng.uniform(0, 6), cup=cup, thick=0.1, corners=corners)

    def blade(name, long, wide, mat, x, y, z, turn):
        bm = bmesh.new()
        steps = 8
        rows = []
        for i in range(steps + 1):
            t = i / steps
            w = wide * math.sin(math.pi * min(1, t * 0.92 + 0.06)) ** 0.8 / 2
            zz = 0.12 * math.sin(math.pi * t)
            rows.append([bm.verts.new((t * long, q * w, zz + (0.05 if q == 0 else 0.0) * -1 + 0.03)) for q in (-1, 0, 1)])
        for r0, r1 in zip(rows, rows[1:]):
            for j in range(2):
                bm.faces.new((r0[j], r0[j + 1], r1[j + 1], r1[j]))
        _place(L.new_object(name, bm, mat, smooth=True), (x, y, z), turn)

    for i in range(7):
        a = 0.6 + math.tau * i / 7 + rng.uniform(-0.25, 0.25)
        blade(f"Leaf_{i}", rng.uniform(0.6, 0.85), 0.34, leaf, 0.15 + math.cos(a) * 0.12, 0.05 + math.sin(a) * 0.12, 0.3, a)
    for i in range(5):
        a = math.tau * i / 5 + rng.uniform(-0.3, 0.3)
        blade(f"Petal_{i}", rng.uniform(0.45, 0.6), 0.27, petal, 0.15 + math.cos(a) * 0.05, 0.05 + math.sin(a) * 0.05, 0.4, a)
    for i in range(6):
        a, d = rng.uniform(0, math.tau), rng.uniform(1.0, 1.55)
        blade(f"Fallen_{i}", 0.4, 0.2, petal if i % 2 else leaf, math.cos(a) * d, math.sin(a) * d, 0.02, rng.uniform(0, 6))


def logs():
    """The wood pile, rolled apart."""
    F._indoor()
    rng = random.Random("logs rubble")
    bark, cut = K._wood("M_Rubble_Bark", "#5d3b27", "#352015"), S.mat_paint("M_Rubble_Cut", "#c79a63", rough=0.8)
    for i, (x, y, turn, long, r) in enumerate(((-0.4, 0.75, 0.15, 2.9, 0.27), (0.35, -0.15, -0.28, 2.7, 0.3), (-0.75, -0.95, 0.42, 2.2, 0.25), (1.45, 0.85, 1.05, 1.7, 0.24), (1.15, -1.15, 0.05, 1.8, 0.23))):
        _place(F._cyl(f"Log_{i}", r, long, (0, 0, 0), bark, verts=18), (x, y, r), turn, math.pi / 2)
        for q in (-1, 1):
            _place(F._cyl(f"Cut_{i}{q}", r * 0.86, 0.04, (0, 0, 0), cut, verts=18), (x + math.cos(turn) * q * long / 2, y + math.sin(turn) * q * long / 2, r), turn, math.pi / 2)
    splinters(16, 2.1, cut, rng, size=0.4)


def couch():
    """Cushions burst open, stuffing all over."""
    F._indoor()
    rng = random.Random("couch rubble")
    cloth, seam = S.mat_paint("M_Rubble_Couch", "#2f6a4f", rough=0.85), S.mat_paint("M_Rubble_CouchDark", "#1e4635", rough=0.9)
    cotton = S.mat_paint("M_Rubble_Cotton", "#f1ede4", rough=0.95)
    board = K._wood("M_Rubble_CouchWood", "#7a4b2c", "#4f2e18")
    red = S.mat_paint("M_Rubble_Cushion", "#a82a38", rough=0.85)
    for i, (x, y, turn, long, z) in enumerate(((-1.4, 0.75, 0.25, 2.0, 0.04), (1.35, -0.7, -0.4, 1.9, 0.04), (0.2, 1.1, 0.05, 1.7, 0.05), (1.9, 0.85, 1.1, 1.2, 0.04))):
        plank(f"Board_{i}", long, 0.34, 0.14, board, (x, y, z), turn, rng)
    for i, (x, y, w, d, t, mat) in enumerate(((-0.95, -0.35, 1.45, 1.15, 0.2, cloth), (0.75, 0.25, 1.4, 1.1, -0.3, cloth), (-2.15, -0.35, 0.8, 0.8, 0.7, red))):
        o = K._box(f"Cushion_{i}", (w, d, 0.42), (x, y, 0.26), mat, bevel=0.17, segments=5, rot_z=t)
        S.shade_smooth(o)
        K._box(f"Seam_{i}", (w + 0.03, d + 0.03, 0.05), (x, y, 0.26), seam, bevel=0.02, rot_z=t)
    for i, (x, y, r) in enumerate(((-0.15, -0.55, 0.36), (0.1, 0.0, 0.3), (1.45, 0.0, 0.32), (0.45, -0.95, 0.26), (-1.55, 0.3, 0.24), (-0.25, 0.55, 0.22), (1.05, 1.05, 0.2), (-1.35, -1.25, 0.2))):
        flake(f"Cotton_{i}", r, (x, y, r * 0.4 + 0.1), cotton, rng, squash=0.75)
    for i in range(14):
        a, d = rng.uniform(0, math.tau), rng.uniform(1.0, 2.4)
        flake(f"Fluff_{i}", rng.uniform(0.06, 0.14), (math.cos(a) * d, math.sin(a) * d * 0.65, 0.04), cotton, rng)


def dented(name, wide, deep, outside, inside, loc, rng, turn=0.0, tilt=0.0, deepness=0.17):
    """A panel of sheet metal that has been hit: it bulges, and its edge shows the bare inside."""
    bm = bmesh.new()
    nx, ny = 14, 10
    seed = rng.uniform(0, 30)
    rows = [[bm.verts.new((wide * (a / nx - 0.5), deep * (b / ny - 0.5), deepness * noise.noise(Vector((a * 0.3, b * 0.3, seed))))) for a in range(nx + 1)] for b in range(ny + 1)]
    for r0, r1 in zip(rows, rows[1:]):
        for a in range(nx):
            bm.faces.new((r0[a], r0[a + 1], r1[a + 1], r1[a]))
    o = L.new_object(name, bm, outside, smooth=True)
    o.data.materials.append(inside)
    wall = o.modifiers.new("Wall", "SOLIDIFY")
    wall.thickness, wall.material_offset_rim = 0.08, 1
    return _place(o, loc, turn, tilt)


def folded(name, wide, deep, outside, inside, loc, rng, turn=0.0, tilt=0.0, corners=2):
    """A steel door or wall, bent for good: a sharp crease across it, some of its corners folded up, and the
    rim that was turned down all round."""
    a = rng.uniform(-0.5, 0.5) + (0 if wide > deep else math.pi / 2)
    crease = (math.cos(a), math.sin(a), rng.uniform(-0.2, 0.2) * wide, rng.uniform(0.28, 0.5))
    folds = []
    for sx, sy in rng.sample([(-1, -1), (-1, 1), (1, -1), (1, 1)], corners):
        # the line runs across that corner; what is beyond it stands up by `up`
        n = Vector((sx * rng.uniform(0.5, 1.0), sy * rng.uniform(0.5, 1.0), 0)).normalized()
        corner = Vector((sx * wide / 2, sy * deep / 2, 0))
        folds.append((n, corner.dot(n) - rng.uniform(0.3, 0.5) * deep, rng.uniform(0.6, 1.25)))

    def bent(x, y, down):
        p = Vector((x, y, -down))
        for n, d, up in folds:
            if x * n.x + y * n.y > d:
                p = Matrix.Rotation(-up, 4, n.cross(Vector((0, 0, 1)))) @ (p - n * d) + n * d
        c, s, d, k = crease
        p.z += k * abs(p.x * c + p.y * s - d)
        return p

    nx, ny = max(6, round(wide * 22)), max(6, round(deep * 22))
    bm = bmesh.new()
    rows = []
    for b in range(-1, ny + 2):
        row = []
        for a in range(-1, nx + 2):
            # (the outermost ring of points is the lower edge of the rim)
            x, y = wide * (min(max(a, 0), nx) / nx - 0.5), deep * (min(max(b, 0), ny) / ny - 0.5)
            rim = a in (-1, nx + 1) or b in (-1, ny + 1)
            row.append(bm.verts.new(bent(x * (1.012 if rim else 1), y * (1.012 if rim else 1), 0.1 if rim else 0)))
        rows.append(row)
    for r0, r1 in zip(rows, rows[1:]):
        for a in range(len(r0) - 1):
            bm.faces.new((r0[a], r0[a + 1], r1[a + 1], r1[a]))
    low = min(v.co.z for v in bm.verts)
    o = L.new_object(name, bm, outside)
    for p in o.data.polygons:
        p.use_smooth = False
    o.data.materials.append(inside)
    wall = o.modifiers.new("Wall", "SOLIDIFY")
    wall.thickness, wall.material_offset, wall.material_offset_rim = 0.035, 1, 0
    return _place(o, (loc[0], loc[1], loc[2] - low), turn, tilt)


def steelwork(kind):
    """Lockers, a deposit box, an oven or a console: doors and walls bent apart, screws, and what was in it."""
    F._indoor()
    rng = random.Random(f"steelwork {kind}")
    paint, dark, extra = {
        "locker": ("#958c76", "#4a463e", "#c0392f"),
        "deposit": ("#8b939d", "#3d434b", "#d9c9a4"),
        "oven": ("#cfd5db", "#454b54", "#2b2f36"),
        "console": ("#59646f", "#272d35", "#4fd07a"),
    }[kind]
    outside, inside = S.mat_paint(f"M_Rubble_{kind}", paint, rough=0.62), S.mat_paint(f"M_Rubble_{kind}_In", dark, rough=0.7)
    chrome = S.mat_paint("M_Rubble_Bolt", "#79828e", rough=0.4)
    for i, (x, y, w, d, t, tilt, z) in enumerate(((-0.75, 0.25, 1.7, 0.95, 0.35, 0.04, 0.1), (0.7, -0.3, 1.6, 0.9, -0.5, -0.12, 0.22), (0.35, 0.95, 1.25, 0.7, 0.85, 0.0, 0.06), (-0.55, -0.95, 1.1, 0.6, 1.25, 0.09, 0.08), (1.35, 0.75, 0.8, 0.55, -1.1, 0.0, 0.05))):
        panel = folded(f"Panel_{i}", w, d, outside if i != 3 else inside, inside, (x, y, z - 0.05), rng, t, tilt)
        if kind == "locker" and i < 3:
            # the slits in a door, following its folds
            for j in range(3):
                at = (0.3 + 0.15 * j) * w / 1.7
                line = [v.co for v in panel.data.vertices if abs(v.co.x - at) < 0.045 and abs(v.co.y) < 0.26]
                strip = [Vector((at, y, max(c.z for c in line if abs(c.y - y) < 0.05) + 0.012)) for y in (-0.2, -0.1, 0.0, 0.1, 0.2)]
                slit = ribbon(f"Slit_{i}{j}", strip, 0.07, inside, steps=3)
                slit.matrix_world = panel.matrix_world.copy()
    rest = S.mat_paint(f"M_Rubble_{kind}_Rest", extra, rough=0.6)
    for i in range(5):
        a, d = rng.uniform(0, math.tau), rng.uniform(1.4, 1.95)
        at = (math.cos(a) * d, math.sin(a) * d, 0.03)
        if kind in ("locker", "deposit"):
            white = S.mat_paint("M_Rubble_Sheet", "#eef1f4", rough=0.8)
            paper(f"Sheet_{i}", rng.uniform(0.3, 0.5), rng.uniform(0.25, 0.4), white if i % 2 else rest, white, at, rng, turn=rng.uniform(0, 3))
        else:
            chunk(f"Bit_{i}", (rng.uniform(0.2, 0.42), rng.uniform(0.14, 0.26), 0.12), rest if i % 2 else inside, at, rng, turn=rng.uniform(0, 3), points=8)
    for i in range(12):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.5, 1.95)
        _place(F._cyl(f"Bolt_{i}", 0.055, 0.05, (0, 0, 0), chrome, verts=6, smooth=False), (math.cos(a) * d, math.sin(a) * d, 0.03 if d > 1.2 else 0.3), rng.uniform(0, 3))


def machine():
    """The vending machine: dented panels, the glass, and the cans that were in it."""
    F._indoor()
    rng = random.Random("machine vending")
    body, dark = S.mat_paint("M_Rubble_Vending", "#5b63d8", rough=0.4, coat=0.3), S.mat_paint("M_Rubble_VendingIn", "#23264a", rough=0.6)
    glass = S.mat_paint("M_Rubble_Window", "#bfe6f5", rough=0.08, coat=1.0)
    for i, (x, y, w, d, t, tilt, z) in enumerate(((-0.55, 0.3, 2.0, 1.35, 0.25, 0.05, 0.1), (0.85, -0.35, 1.5, 1.1, -0.4, -0.14, 0.24), (0.55, 1.15, 1.2, 0.6, 0.9, 0.0, 0.05), (-1.25, -0.95, 0.9, 0.6, 1.3, 0.08, 0.08))):
        dented(f"Panel_{i}", w, d, body if i != 3 else dark, dark, (x, y, z + 0.1), rng, t, tilt)
    for i in range(12):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.3, 1.7)
        chunk(f"Glass_{i}", (rng.uniform(0.1, 0.3), rng.uniform(0.08, 0.18), 0.04), glass, (math.cos(a) * d, math.sin(a) * d, 0.03 if d > 1 else 0.32), rng, turn=rng.uniform(0, 3), points=7, bevel=0)
    colors = ("#6f3fb8", "#e0a526", "#2f9a58", "#cc2f3c")
    chrome = S.mat_metal("M_Rubble_CanTop", "#c9d1da", rough=0.2)
    for i in range(9):
        a, d = math.tau * i / 9 + rng.uniform(-0.3, 0.3), rng.uniform(1.15, 1.85)
        x, y, t = math.cos(a) * d, math.sin(a) * d, rng.uniform(0, 3)
        _place(F._cyl(f"Can_{i}", 0.14, 0.42, (0, 0, 0), S.mat_paint(f"M_Rubble_Can_{i % 4}", colors[i % 4], rough=0.3, coat=0.5), verts=18), (x, y, 0.15), t, math.pi / 2)
        for q in (-1, 1):
            _place(F._cyl(f"CanEnd_{i}{q}", 0.125, 0.03, (0, 0, 0), chrome, verts=18), (x + math.cos(t) * 0.215 * q, y + math.sin(t) * 0.215 * q, 0.15), t, math.pi / 2)


def extinguisher():
    """Burst: red metal, its hose, and white powder over the floor."""
    F._indoor()
    rng = random.Random("extinguisher rubble")
    red, inner = S.mat_paint("M_Rubble_Red", "#c4212e", rough=0.3, coat=0.5), S.mat_paint("M_Rubble_RedIn", "#4a5058", rough=0.6, metal=0.4)
    black = S.mat_paint("M_Rubble_Hose", "#1d1f25", rough=0.6)
    powder = S.mat_paint("M_Rubble_Powder", "#f3f4f1", rough=0.98)
    powder.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.75
    for i in range(26):
        a, d = rng.uniform(0, math.tau), 1.35 * math.sqrt(rng.random())
        flake(f"Powder_{i}", rng.uniform(0.12, 0.4) * (1.2 - 0.5 * d / 1.35), (math.cos(a) * d, math.sin(a) * d, 0.0), powder, rng, squash=0.16)
    for i, (x, y, size, cup) in enumerate(((-0.4, 0.2, 0.5, True), (0.5, 0.35, 0.42, False), (0.15, -0.55, 0.4, True), (-0.85, -0.55, 0.26, False))):
        shell(f"Red_{i}", 0.42 + size * 0.3, size, red, inner, (x, y, 0.04), rng, turn=rng.uniform(0, 6), cup=cup, thick=0.05, corners=5)
    line = [(-0.2, -0.9, 0.08), (0.35, -1.1, 0.1), (0.85, -0.8, 0.1), (1.05, -0.2, 0.08), (0.8, 0.15, 0.1)]
    cu = bpy.data.curves.new("Hose", "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = 0.06
    sp = cu.splines.new("NURBS")
    sp.points.add(len(line) - 1)
    for p, q in zip(sp.points, line):
        p.co = (*q, 1)
    sp.use_endpoint_u = True
    sp.order_u = 3
    cu.materials.append(black)
    bpy.context.scene.collection.objects.link(bpy.data.objects.new("Hose", cu))


def tree_indoor():
    """The tree in the living room: a stump in its tub, broken twigs, a few baubles that survived."""
    F._indoor()
    rng = random.Random("tree rubble")
    needle = [S.mat_paint(f"M_Rubble_Needle_{i}", c, rough=0.9) for i, c in enumerate(("#1f5a3c", "#2d7350", "#174630"))]
    wood, cut = K._wood("M_Rubble_Trunk", "#5d3b27", "#352015"), S.mat_paint("M_Rubble_TrunkCut", "#c79a63", rough=0.8)
    F._cyl("Trunk", 0.34, 0.5, (0, 0, 0.25), wood, verts=18)
    F._cyl("TrunkCut", 0.29, 0.04, (0, 0, 0.5), cut, verts=18)
    for b in range(15):
        a = math.tau * b / 15 + rng.uniform(-0.2, 0.2)
        d = rng.uniform(0.75, 1.75)
        x, y, t = math.cos(a) * d, math.sin(a) * d, a + rng.uniform(-1.1, 1.1)
        long = rng.uniform(0.7, 1.15)
        for k in range(17):
            u = k / 16
            side = -1 if k % 2 else 1
            w = 0.34 * (1 - u * 0.75)
            o = F._ball(f"Needle_{b}_{k}", (w * 0.62, 0.075, 0.055), (0, 0, 0), needle[(b + k) % 3], segments=8)
            cx, cy = (u - 0.4) * long, side * w * 0.42
            _place(o, (x + math.cos(t) * cx - math.sin(t) * cy, y + math.sin(t) * cx + math.cos(t) * cy, 0.09 + 0.05 * (b % 3)), t + side * 0.75)
            o.scale = (w * 0.62, 0.075, 0.055)
    colors = ("#d02a38", "#e8b53a", "#3f7be0", "#d9dee6")
    for i in range(9):
        a, d = rng.uniform(0, math.tau), rng.uniform(0.55, 1.9)
        r = rng.uniform(0.11, 0.16)
        F._ball(f"Bauble_{i}", (r, r, r), (math.cos(a) * d, math.sin(a) * d, r + 0.05), S.mat_paint(f"M_Rubble_Bauble_{i % 4}", colors[i % 4], rough=0.12, metal=0.3, coat=0.9), segments=18)


# name: (build, canvas in units, band cuts, px per unit). All of it lies on the ground: one picture each
RUBBLE_ASSETS = {
    "rubble-crate": (crate, 7, [0, 99], 32),
    "rubble-crate-strong": (lambda: crate("strong"), 7, [0, 99], 32),
    "rubble-crate-snowball": (lambda: crate("snowball"), 7, [0, 99], 32),
    "rubble-crate-ammo": (lambda: crate("ammo"), 7, [0, 99], 32),
    "rubble-gift-red": (lambda: gift("#c4202f", "#f0b93a"), 6, [0, 99], 32),
    "rubble-gift-green": (lambda: gift("#1f7a4a", "#dfe5ec"), 6, [0, 99], 32),
    "rubble-gift-blue": (lambda: gift("#3552c4", "#dfe5ec"), 6, [0, 99], 32),
    "rubble-ornament-red": (lambda: ornament("#c81f34"), 6, [0, 99], 32),
    "rubble-ornament-gold": (lambda: ornament("#e2a62c"), 6, [0, 99], 32),
    "rubble-ice": (ice, 6, [0, 99], 32),
    "rubble-crystal-cyan": (lambda: crystal("cyan"), 9, [0, 99], 32),
    "rubble-crystal-violet": (lambda: crystal("violet", "b"), 9, [0, 99], 32),
    "rubble-crystal-turquoise": (lambda: crystal("turquoise"), 9, [0, 99], 32),
    "rubble-crystal-obsidian": (lambda: crystal("obsidian"), 9, [0, 99], 32),
    "rubble-snowman": (snowman, 6, [0, 99], 32),
    "rubble-candycane": (candycane, 6, [0, 99], 32),
    "rubble-fence": (fence, 9, [0, 99], 32),
    "rubble-lamp": (lamp, 9, [0, 99], 32),
    "rubble-bench": (bench, 6, [0, 99], 32),
    "rubble-chest": (chest, 8, [0, 99], 32),
    "rubble-furniture": (furniture, 6, [0, 99], 32),
    "rubble-china": (china, 5, [0, 99], 32),
    "rubble-china-steel": (lambda: china(steel=True), 5, [0, 99], 32),
    "rubble-pot": (pot, 5, [0, 99], 32),
    "rubble-logs": (logs, 6, [0, 99], 32),
    "rubble-couch": (couch, 7, [0, 99], 32),
    "rubble-vending": (machine, 6, [0, 99], 32),
    "rubble-locker": (lambda: steelwork("locker"), 6, [0, 99], 32),
    "rubble-deposit": (lambda: steelwork("deposit"), 6, [0, 99], 32),
    "rubble-oven": (lambda: steelwork("oven"), 6, [0, 99], 32),
    "rubble-console": (lambda: steelwork("console"), 6, [0, 99], 32),
    "rubble-extinguisher": (extinguisher, 5, [0, 99], 32),
    "rubble-tree-indoor": (tree_indoor, 6, [0, 99], 32),
    "supply-rubble": (cargo, 9, [0, 99], 32),
    "supply-rubble-gold": (lambda: cargo(gold=True), 9, [0, 99], 32),
    "rubble-legendary": (legendary, 9, [0, 99], 32),
}
