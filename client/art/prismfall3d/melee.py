"""
Every melee weapon, modelled with the parts of the gun and gear kits (guns.py, arsenal.py, gear.py).

Each is drawn twice:
  <name>-held   in the hand: exactly in the frame of the flat picture it replaces, so that the hands
                still hold its handle; lit from straight above, because it turns with the player
  <name>-icon   on the ground and in the weapon slot: at an angle, its blade to the upper right

    blender -b --factory-startup -P client/art/prismfall3d/melee.py -- OUT_DIR [names] [--preview|--held|--icon]
    python3 client/art/prismfall3d/finish_gear.py OUT_DIR

Coordinates: pixels of the flat picture from its top left corner; ten of them are one unit.
Everything lies on the plane z = 0, the camera looks down from +z.
"""

import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import arsenal as A  # noqa: E402
import dragon as D  # noqa: E402
import gear as G  # noqa: E402
import guns as K  # noqa: E402
import style as S  # noqa: E402
from gear import chrome, mottled, ribbon, soft_box, standing, stud, turned  # noqa: E402

lacquer, sweep, ball, ring, lathe, curve, Group = K.lacquer, K.sweep, K.ball, K.ring, K.lathe, K.curve, K.Group
UPWARD = Vector((0, 0, 1))
GOLD = "#f5b73c"

SIZE = (128, 128)  # of the picture that is being modelled


def P(x, y, z=0.0):
    return Vector(((x - SIZE[0] / 2) / 10, (SIZE[1] / 2 - y) / 10, z))


# ------------------------------------------------------------------ surfaces


def bright():
    """A ground and polished edge."""
    return A.steel("#e3ebf5", 0.24)


def forged(color="#7d8693"):
    return A.steel(color, 0.36)


def rust(deep="#5a2f18", mid="#96582c", bare="#8b8f96"):
    return mottled(f"M_Rust{mid}", deep, mid, bare, 0.75, 0.62, 0.35, 0.0, 0.35)


def stone():
    return mottled("M_Stone", "#5b6169", "#878e97", "#b3bac3", 0.55, 0.85, 0.0, 0.0, 0.15)


def fade(name, stops, along, lo, hi, rough=0.24, metal=0.45, coat=0.7, glow=0.0):
    """Colours that follow a direction across the weapon, from `lo` to `hi` pixels along it."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat, nt, b = K._nodes(name)
    geo = nt.nodes.new("ShaderNodeTexCoord")
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    d = Vector((along[0], -along[1], 0)).normalized()
    dot.inputs[1].default_value = d
    nt.links.new(geo.outputs["Object"], dot.inputs[0])
    at = nt.nodes.new("ShaderNodeMapRange")
    o = Vector((-SIZE[0] / 2, SIZE[1] / 2, 0)) / 10
    at.inputs["From Min"].default_value = lo / 10 + o.dot(d)
    at.inputs["From Max"].default_value = hi / 10 + o.dot(d)
    nt.links.new(dot.outputs["Value"], at.inputs["Value"])
    ramp = K._ramp(nt, stops)
    nt.links.new(at.outputs["Result"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    if glow:
        nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
        b.inputs["Emission Strength"].default_value = glow
    return mat


# ------------------------------------------------------------------ parts


def path(*pts, n=10, z=0.0):
    """A smooth line through pixels."""
    return curve([P(x, y, z) for x, y in pts], n)


def _even(pts, n):
    """n + 1 places at equal distances along a smooth line through the pixels."""
    line = path(*pts, n=14)
    run = [0.0]
    for a, b in zip(line, line[1:]):
        run.append(run[-1] + (b - a).length)
    out, k = [], 0
    for i in range(n + 1):
        want = run[-1] * i / n
        while k < len(run) - 2 and run[k + 1] < want:
            k += 1
        t = (want - run[k]) / max(run[k + 1] - run[k], 1e-6)
        out.append(line[k].lerp(line[k + 1], min(max(t, 0), 1)))
    return out


def blade(flat, edge, back, cut, thick=0.62, keel=0.6, spine=0.7, tip=True, both=False, z=0.0, n=56, wave=0.0, name="Blade"):
    """A blade between its back and its cutting edge, both given from the hilt to the point.
    Flat as far as `keel` across, from there it is ground down to the edge. both = two edges."""
    A_, B_ = _even(back, n), _even(cut, n)
    h = thick / 2
    rows = []
    for i, (a, b) in enumerate(zip(A_, B_)):
        f = min(1.0, (1 - i / n) * 5 + 0.12) if tip else 1.0
        k = keel + wave * math.sin(i * 1.7)
        if both:
            rows.append(((a, 0.0), (a.lerp(b, 1 - k), h * f), (a.lerp(b, k), h * f), (b, 0.0)))
        else:
            rows.append(((a, h * spine * f), (a.lerp(b, k), h * f), (b, 0.0)))
    mats = [edge, flat, edge] if both else [flat, edge]
    strips = {m.name: ([], [], m) for m in mats}
    for side in (1, -1):
        for j, m in enumerate(mats):
            verts, faces, _ = strips[m.name]
            at = len(verts)
            for r in rows:
                for p, q in (r[j], r[j + 1]):
                    verts.append((p.x, p.y, z + side * q))
            for i in range(n):
                v = at + i * 2
                f = (v, v + 1, v + 3, v + 2)
                faces.append(f if side < 0 else f[::-1])
    for verts, faces, m in strips.values():
        o = D.mesh_object(name, verts, faces, m)
        S.shade_smooth(o)
    if not both:  # the back has a thickness, and so does an end without a point
        verts, faces = [], []
        for a, q in (r[0] for r in rows):
            verts += [(a.x, a.y, z + q), (a.x, a.y, z - q)]
        for i in range(n):
            faces.append((i * 2, i * 2 + 1, i * 2 + 3, i * 2 + 2))
        S.shade_smooth(D.mesh_object(name + "Back", verts, faces, flat))
    ends = [rows[0]] if tip else [rows[0], rows[-1]]
    for r in ends:
        pts = [(p.x, p.y, z + q) for p, q in r] + [(p.x, p.y, z - q) for p, q in reversed(r)]
        D.mesh_object(name + "End", pts, [tuple(range(len(pts)))], flat, flat=True)


def cutout(mat, pts, thick=0.6, holes=(), z=0.0, bev=0.14, soft=0.24, name="Cutout"):
    """A part cut from a sheet that lies flat: its outline in pixels."""
    def q(ring_):
        return [(P(x, y).x, P(x, y).y) for x, y in ring_]

    o = A.plate(mat, q(pts), thick, holes=[q(h) for h in holes], bev=bev, soft=soft, name=name)
    o.matrix_world = Matrix.Translation((0, 0, z))
    return o


def pillow(mat, pts, thick=1.6, holes=(), r=0.55, z=0.0, soft=0.25, step=0.055, name="Pillow"):
    """A handle: any outline (in pixels), rounded off all the way round like something carved.
    r = how far in from the outline the rounding reaches."""
    rings = []
    for q in (pts, *holes):
        line = [(P(x, y).x, P(x, y).y) for x, y in q]
        rings.append(K.rounded(line, soft) if soft else line)
    edges = [(q[k - 1], q[k]) for q in rings for k in range(len(q))]
    xs, ys = zip(*(p for q in rings for p in q))
    x0, y0 = min(xs) - step, min(ys) - step
    nx, ny = math.ceil((max(xs) + step - x0) / step) + 1, math.ceil((max(ys) + step - y0) / step) + 1

    top, inside = [], []
    for i in range(nx):
        for j in range(ny):
            x, y = x0 + i * step, y0 + j * step
            best, near, within = 1e9, (x, y), False
            for (ax, ay), (bx, by) in edges:
                dx, dy = bx - ax, by - ay
                t = min(max(((x - ax) * dx + (y - ay) * dy) / max(dx * dx + dy * dy, 1e-12), 0), 1)
                cx, cy = ax + t * dx, ay + t * dy
                d = (x - cx) ** 2 + (y - cy) ** 2
                if d < best:
                    best, near = d, (cx, cy)
                if (ay > y) != (by > y) and x < ax + (y - ay) * dx / dy:
                    within = not within
            u = min(math.sqrt(best) / r, 1)
            inside.append(within)
            top.append((x, y, thick / 2 * math.sqrt(1 - (1 - u) ** 2)) if within else (*near, 0.0))
    n = nx * ny
    verts = [(x, y, z + h) for x, y, h in top] + [(x, y, z - h) for x, y, h in top]
    faces = []
    for i in range(nx - 1):
        for j in range(ny - 1):
            f = (i * ny + j, (i + 1) * ny + j, (i + 1) * ny + j + 1, i * ny + j + 1)
            if any(inside[v] for v in f):
                faces += [f, tuple(v + n for v in reversed(f))]
    o = D.mesh_object(name, verts, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    bmesh.ops.dissolve_degenerate(bm, dist=1e-5, edges=bm.edges)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if not v.link_faces], context="VERTS")
    bm.to_mesh(o.data)
    bm.free()
    S.shade_smooth(o)
    return o


def oval(x, y, rx, ry, turn=0.0, n=22):
    c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
    return [(x + rx * math.cos(a) * c - ry * math.sin(a) * s, y + rx * math.cos(a) * s + ry * math.sin(a) * c) for a in (math.tau * i / n for i in range(n))]


def bar(mat, pts, r, squash=None, sides=24, z=0.0, cap=0.6, n=10, name="Bar"):
    """A round bar through pixels; r in pixels (one, or several along it)."""
    line = path(*pts, n=n, z=z)
    return sweep(mat, line, [v / 10 for v in r] if isinstance(r, (list, tuple)) else r / 10, sides=sides, cap=cap, squash=squash, name=name)


def groove(mat, pts, w, z, name="Groove"):
    """A line cut into a blade, or a strap laid over something: it runs out at both ends."""
    line = path(*pts, z=z)
    return sweep(mat, line, [w / 32, w / 20, w / 20, w / 20, w / 32], sides=12, squash=0.12, cap=0.3, name=name)


def rivet(x, y, z, r=2.2, mat=None, h=0.12):
    return stud(mat or chrome(), P(x, y, z), UPWARD, (r / 10, r / 10, h), kind="disc", bev=0.05, name="Rivet")


def turned_on(mat, x, y, profile, turn=90, sides=40, flat=False, squash=(1.0, 1.0), name="Turned"):
    """A turned part whose axis lies in the picture: (pixels along it, radius in pixels).
    turn = the direction of the axis in degrees, 0 to the right and 90 up."""
    o = lathe(mat, [(a / 10, r / 10) for a, r in profile], sides=sides, flat=flat, squash=squash, name=name)
    o.matrix_world = Matrix.Translation(P(x, y)) @ Matrix.Rotation(math.radians(turn), 4, "Z") @ o.matrix_world
    return o


def bands(mat, pts, r, at, w=2.2, squash=None, out=0.5, name="Band"):
    """Rings round a bar at parts (0 to 1) of its length."""
    line = path(*pts, n=20)
    for t in at:
        k = min(max(int(t * (len(line) - 1)), 0), len(line) - 2)
        d = (line[k + 1] - line[k]).normalized() * w / 20
        sweep(mat, [line[k] - d, line[k] + d], (r + out) / 10, sides=28, cap=0.12, squash=squash, name=name)


def wrapping(mat, pts, r, squash, pitch, w, name="Wrap"):
    """Bands of cloth crossing over a handle, with diamonds between them."""
    line = path(*pts, n=24)
    run = [0.0]
    for a, b in zip(line, line[1:]):
        run.append(run[-1] + (b - a).length)

    def at(s):
        s = min(max(s, 0), run[-1])
        k = next((i for i in range(len(run) - 1) if run[i + 1] >= s), len(run) - 2)
        d = (line[k + 1] - line[k]).normalized()
        return line[k].lerp(line[k + 1], (s - run[k]) / max(run[k + 1] - run[k], 1e-6)), d

    R, p = r / 10, pitch / 10
    count = int(run[-1] / p) + 1
    for hand in (1, -1):
        for i in range(-1, count):
            band = []
            for j in range(13):
                t = j / 12
                a = math.radians(-88 + 176 * t)
                s = (i + t) * p
                if s < -0.05 or s > run[-1] + 0.05:
                    continue
                c, d = at(s)
                side = Vector((-d.y, d.x, 0)) * hand
                nrm = (side * math.sin(a) + UPWARD * math.cos(a) / squash).normalized()
                band.append((c + side * math.sin(a) * (R + 0.03) + UPWARD * math.cos(a) * (R * squash + 0.03), nrm))
            if len(band) > 2:
                ribbon(mat, band, w / 10, 0.05, name=name)


# ------------------------------------------------------------------ knives


def bayonet(style="rugged"):
    if style == "rugged":
        flat, edge, grip = forged("#69717d"), bright(), lacquer("#8a7c4c", 0.2, 0.55)
    else:
        flat, edge, grip = A.camo("M_Woodland", "#2f5a24", "#5d9a34", "#a5d256", 0.9), A.steel("#d7f0b8", 0.26), lacquer("#8a4a1e", 0.3, 0.5)
    s = forged("#5a616c")
    blade(flat, edge, [(58.5, 70), (58, 55), (58, 36), (61.5, 21), (67, 5.5)], [(74, 70), (74.6, 55), (74.4, 33), (72.5, 19), (67, 5.5)], 0.7, 0.72, both=True)
    groove(forged("#474e59"), [(66.2, 66), (66.3, 50)], 3.0, 0.36)
    rivet(66.3, 39, 0.3, 4.2, s, 0.09)
    rivet(66.3, 39, 0.34, 2.6, A.bore(), 0.08)
    cutout(s, [(46, 71), (82, 71), (82, 77), (46, 77)], 1.5, bev=0.22, soft=0.3, name="Guard")
    ring(s, P(47, 74, 0), 0.44, 0.17, name="MuzzleRing")
    bar(grip, [(66.3, 78), (66.3, 94), (66.3, 111)], [6.6, 7.0, 6.5], 0.95, cap=0.2, name="Grip")
    bands(A.rubber(), [(66.3, 78), (66.3, 111)], 6.6, [0.1 + 0.16 * i for i in range(6)], 1.7, 0.95, 0.25)
    cutout(s, [(58.5, 111), (74, 111), (74.5, 122), (58, 122)], 1.6, bev=0.3, soft=0.4, name="Pommel")
    rivet(66.3, 116.5, 0.8, 2.4)


def bowie(style="vintage"):
    if style == "vintage":
        flat, edge, w, br = forged("#98a2ae"), bright(), A.wood("walnut"), K.brass()
    else:
        flat = fade("M_Frontier", [(0, "#7a2c1a"), (0.5, "#c0563a"), (1, "#f0a070")], (0, -1), -70, -6)
        edge, w, br = A.steel("#ffd9b8", 0.24), lacquer("#ffb224", 1.0, 0.2), forged("#4f565f")
    blade(flat, edge, [(58.6, 74), (58.2, 56), (58.4, 42), (62.6, 29), (64.6, 17), (63, 5.5)],
          [(73.4, 74), (75.8, 55), (77.6, 38), (76.2, 24), (71, 13), (63, 5.5)], 0.7, 0.6)
    for y in range(45, 69, 4):  # a saw on the back
        cutout(forged("#3c424c"), [(58.2, y), (61.4, y + 0.4), (61.4, y + 1.6), (58.2, y + 2)], 0.66, bev=0.02, soft=0.02, name="Notch")
    groove(forged("#474e59"), [(66, 70), (67, 54), (68.4, 34)], 1.6, 0.35)
    bar(br, [(45, 66.5), (49, 73), (56, 75.6), (65, 75.8), (74, 75.4), (81, 78), (84.5, 83)], [2.4, 3.1, 3.6, 3.7, 3.6, 3.1, 2.4], name="Guard")
    for x, y in ((44.8, 66), (84.7, 83.6)):
        ball(br, P(x, y), 0.36, name="GuardEnd")
    pillow(w, [(59, 78), (71.4, 78), (69.6, 90), (68.6, 103), (73.4, 113.6), (66, 121.6), (60.6, 121), (58.6, 109), (57.8, 94)], 1.7, name="Grip")
    for x, y in ((64.6, 85), (63.6, 97), (65.4, 113)):
        rivet(x, y, 0.84, 2.0, br)


def huntsman(style="rugged"):
    if style == "rugged":
        flat, edge, w = forged("#5b626d"), bright(), A.wood("cherry")
    else:
        flat = fade("M_Burnished", [(0, "#a8501a"), (0.45, "#e8a42a"), (1, "#ffe28a")], (0, -1), -76, -6)
        edge, w = A.steel("#fff0c0", 0.22), lacquer("#8c1526", 0.9, 0.25)
    blade(flat, edge, [(55, 74), (56, 60), (58, 45), (62.4, 33), (64.2, 20), (61, 6)],
          [(69.4, 74), (68.6, 58), (72, 42), (75.2, 28), (72, 16), (61, 6)], 0.7, 0.62)
    groove(forged("#474e59"), [(61.6, 67), (63, 57), (65, 47)], 2.6, 0.36)
    pillow(w, [(54, 72), (68.4, 71), (64.4, 76.5), (69.6, 81), (64.6, 86.4), (66.4, 92), (64.8, 100), (68, 110), (69, 115.4), (65, 120.6), (60, 121.4), (55.4, 108), (53.4, 92)], 1.7, name="Grip")
    cutout(forged("#9aa3b0"), [(53.6, 70), (69.6, 69.4), (68.6, 74), (53.8, 75)], 1.76, bev=0.2, soft=0.2, name="Bolster")
    for x, y in ((59.4, 84), (59.4, 97), (62.8, 111)):
        rivet(x, y, 0.84, 2.0, K.brass())


def karambit(style="rugged"):
    grips = {"rugged": "#2b3563", "borealis": "#242a36", "prismatic": "#23262e", "drowned": "#7c1628"}
    along = (1, -0.4)
    look = {
        "rugged": (forged("#6b7380"), bright()),
        "borealis": (fade("M_Borealis", [(0, "#123a8c"), (0.35, "#1c9bd8"), (0.7, "#2fe0a8"), (1, "#c4ffd0")], along, 40, 82, glow=0.12), A.steel("#dcfff4", 0.2)),
        "prismatic": (fade("M_Prismatic", [(0, "#ff4fae"), (0.28, "#ffc53a"), (0.52, "#58e06a"), (0.76, "#35b8ff"), (1, "#a45cff")], along, 40, 84, glow=0.1), A.steel("#f6efff", 0.2)),
        "drowned": (fade("M_Drowned", [(0, "#08306e"), (0.5, "#0f7fd0"), (1, "#7df0ff")], along, 40, 82, glow=0.1), A.steel("#d2f4ff", 0.2)),
    }
    flat, edge = look[style]
    g, st = lacquer(grips[style], 0.8, 0.3), forged("#8d96a3")
    blade(flat, edge, [(72, 65), (82, 66), (92, 63), (103.5, 55), (114, 43)], [(73, 84), (86, 81.6), (97, 74.4), (106.6, 61), (114, 43)], 0.72, 0.52)
    cutout(st, [(70, 61.5), (74.6, 63), (75, 85.6), (70.4, 84.4)], 1.7, bev=0.2, soft=0.2, name="Bolster")
    pillow(g, [(33, 66), (38, 61.4), (45, 60.6), (50.4, 66), (56.6, 64.6), (61.4, 69.6), (66, 67), (70.6, 61.6), (71.6, 83), (60, 81), (46, 77.6), (35, 71.6)], 1.6, name="Grip")
    ring(st, P(27.5, 59, 0), 0.86, 0.27, name="FingerRing")
    ball(st, P(17.4, 55, 0), (0.34, 0.24, 0.24), name="Spur")
    for x, y in ((44, 69), (56, 73.4), (66.4, 76)):
        rivet(x, y, 0.8, 2.0, K.brass() if style in ("drowned", "rugged") else chrome())


def kukri(style="trad"):
    if style == "trad":
        flat, edge, w, cap = forged("#8f98a4"), bright(), A.wood("walnut"), lacquer("#1c6dff", 0.9, 0.2)
    else:
        flat = fade("M_SniperKukri", [(0, "#24324c"), (0.6, "#5f7fae"), (1, "#a9c8ee")], (0, -1), -100, -4)
        edge, w, cap = A.steel("#dcecff", 0.22), lacquer("#1f53c8", 0.8, 0.28), lacquer(GOLD, 0.9, 0.22)
    blade(flat, edge, [(92, 100), (90.4, 80), (89.6, 58), (82, 42), (71, 22), (60, 2.5)],
          [(79.4, 98), (79.6, 84), (75, 68), (66, 50), (57.2, 32), (55, 18), (60, 2.5)], 0.76, 0.58)
    groove(forged("#474e59"), [(88.6, 96), (87, 78), (85.6, 61)], 2.0, 0.34)
    ball(A.bore(), P(79.6, 94.6), (0.24, 0.24, 0.5), name="Notch")
    cutout(forged("#a8b1bd"), [(78, 98), (93.6, 98), (93.8, 105), (78.6, 105)], 1.76, bev=0.2, soft=0.25, name="Bolster")
    pillow(w, [(79, 104), (93.6, 104), (94.4, 130), (93.6, 148), (78.4, 146), (80.4, 138), (80, 128), (77.6, 117), (80.8, 110)], 1.7, name="Grip")
    pillow(cap, [(78.6, 145), (94, 147), (93.6, 157.6), (75.6, 153.6)], 1.8, r=0.35, name="Cap")
    bands(K.brass(), [(87, 106), (87, 146)], 7.2, [0.3, 0.62], 1.5, 1.12, 0.2)


def machete():
    flat, edge = fade("M_Taiga", [(0, "#6d6a4c"), (0.5, "#9a9676"), (1, "#cfcbb0")], (0, -1), -104, -4), bright()
    st = forged("#565d68")
    blade(flat, edge, [(95, 104), (95.4, 80), (95.4, 60), (95.4, 40), (95.4, 22), (96, 4)],
          [(80, 104), (75.6, 90), (75.4, 68), (70, 50), (62.4, 35), (61.6, 21), (66, 9), (80, 4), (96, 4)], 0.62, 0.66, tip=False)
    for i in range(18):  # the saw on its back
        y = 22 + i * 4.3
        cutout(st, [(94, y), (99.4, y + 2.1), (94, y + 4.2)], 0.5, bev=0.05, soft=0.05, name="Tooth")
    rivet(84, 33, 0.28, 6.4, st, 0.1)
    rivet(84, 33, 0.34, 3.6, A.bore(), 0.08)
    for i in range(6):
        rivet(87.4, 45 + i * 8, 0.29, 1.5, A.bore(), 0.05)
    bar(st, [(74, 109.6), (90, 109.6), (97, 108.8), (103, 105.6)], [2.4, 3.0, 2.8, 2.0], name="Guard")
    pillow(A.wood("cherry"), [(81.4, 112), (94.6, 112), (94.6, 140), (95, 159), (76.4, 159), (80, 150), (81.6, 138)], 1.7, name="Grip")
    bands(A.rubber(), [(88, 114), (87.6, 150)], 7.0, [0.06 + 0.13 * i for i in range(8)], 1.8, 1.18, 0.2)
    pillow(lacquer("#e2262e", 0.9, 0.24), [(77, 157.4), (95.4, 157.4), (94.6, 166), (78.6, 166)], 1.8, r=0.35, name="Cap")


def saw(style="rusted"):
    """The bonesaws; the healer's picture is smaller, but the saw lies the same way round its middle."""
    m = 0 if style == "rusted" else -12
    if style == "rusted":
        flat, rod, g, st = rust(), forged("#8b8f98"), A.wood("cherry"), rust("#4a2a18", "#7a4a2a", "#777c84")
    else:
        flat, rod, g, st = forged("#7b8390"), forged("#b9c2ce"), lacquer("#9c22b4", 0.9, 0.22), forged("#9aa3b0")

    def o(*pts):
        return [(x + m, y + m) for x, y in pts]

    teeth = []
    for i in range(13):
        y = 24 + i * 7.9
        teeth += [(86.4, y), (81.6, y + 0.8), (86.4, y + 6.4)]
    cutout(flat, o((99, 23), (87, 22.6), *teeth, (86.4, 127), (100, 127), (107, 120.6), (113.6, 118), (113.6, 46), (108, 38), (103.6, 28)), 0.42, bev=0.06, soft=0.04, name="SawBlade")
    groove(st, o((90.6, 48), (90.6, 84), (90.6, 122)), 2.4, 0.23)
    for i in range(3):
        rivet(100 + m, 52 + i * 20 + m, 0.2, 2.2, A.bore(), 0.05)
    cutout(rod, o((112.4, 46), (122.4, 46), (122.4, 110), (112.4, 110)), 1.0, bev=0.3, soft=0.45, name="Rod")
    cutout(st, o((111, 107), (124, 107), (124, 116), (111, 116)), 1.3, bev=0.2, soft=0.25, name="Collar")
    pillow(g, o((111.6, 114), (123.6, 114), (129.6, 124), (129, 131), (124.6, 139), (127, 148), (134, 160), (130, 164.6), (123.6, 164.6), (121.6, 155), (118, 152.6), (113, 163), (106, 173), (95, 177), (86, 173), (85, 163),
             (92, 154), (103, 148), (109, 140), (107, 132), (97, 129.6), (97.6, 124), (106, 120.6)), 1.6, holes=[o(*oval(99.6, 161.6, 6.4, 3.6, -36))], name="Grip")
    rivet(116.6 + m, 129 + m, 0.8, 5.2, st)
    rivet(116.6 + m, 129 + m, 0.88, 2.4, A.bore(), 0.08)
    for x, y in ((104, 126.6), (128, 158.4), (110, 148)):
        rivet(x + m, y + m, 0.8, 1.9, K.brass())


# ------------------------------------------------------------------ tools


def crowbar(style="red"):
    paint = {"red": lacquer("#d11a22", 0.9, 0.25), "scout": lacquer("#2f9a3c", 0.9, 0.25), "recon": lacquer("#e07a14", 0.9, 0.25)}[style]
    st = forged("#8a93a0") if style != "recon" else forged("#5b626d")
    bar(st, [(54.6, 23), (59, 15.6), (66, 10.6), (73.4, 11.6), (78.6, 17), (80.6, 26), (80.6, 42)], [1.4, 3.0, 4.2, 4.6, 4.6, 4.6, 4.6], 0.95, 6, name="Hook")
    bar(paint, [(80.6, 40), (80.6, 80), (80.6, 122)], 4.9, 0.95, 6, cap=0.1, name="Shaft")
    bar(st, [(80.6, 120), (80.6, 131), (83.6, 138), (90.6, 145)], [4.6, 4.6, 4.0, 1.4], 0.9, 6, name="Claw")
    bands(A.rubber(), [(80.6, 60), (80.6, 118)], 4.8, [0.0, 0.08, 0.16, 0.76, 0.84, 0.92], 2.4, 0.95, 0.5)
    groove(forged("#474e59"), [(57.6, 19.6), (62, 14.6), (66.6, 12.6)], 1.2, 0.34)
    groove(forged("#474e59"), [(83.4, 138.6), (89.6, 144.6)], 1.2, 0.28)


def spade():
    flat, edge, y = forged("#8d96a2"), bright(), lacquer("#ffc81e", 0.8, 0.3)
    d = forged("#4d545f")
    for k in (-1, 1):
        def m(*pts):
            return [(80 + k * a, b) for a, b in pts]
        blade(flat, edge, m((0, 63), (0, 44), (0, 24), (0, 4.6)), m((20.4, 63), (23.6, 45), (26.8, 27), (13.4, 15.6), (0, 4.6)), 0.8, 0.84, tip=False)
    for x, a, b in ((68.6, 24, 58), (91.4, 24, 58)):
        bar(d, [(x, a), (x, b)], [0.8, 1.9], 0.7, 12, z=0.3, name="Rib")
    bar(flat, [(80, 14), (80, 60)], [1.4, 4.2], 0.8, 16, z=0.2, name="Ridge")
    turned_on(d, 80, 58, [(0, 4), (-1, 6.8), (-6, 7.0), (-7, 6.0)], name="Socket")
    turned_on(y, 80, 65, [(0, 6.0), (-0.6, 6.9), (-11, 6.9), (-12, 5.6)], name="Collar")
    turned_on(d, 80, 76, [(0, 5.2), (-10, 4.6), (-18, 6.0), (-27, 6.0)], name="Shaft")
    turned_on(y, 80, 102, [(0, 4.4), (-1, 5.0), (-38, 5.0), (-40, 4.4)], name="Grip")
    bands(A.rubber(), [(80, 104), (80, 140)], 5.0, [0.05, 0.2, 0.35, 0.5, 0.65, 0.8, 0.95], 1.8, 1.0, 0.35)
    ball(d, P(80, 148), 0.74, name="Knob")
    rivet(80, 148, 0.68, 2.6, y, 0.12)


def fireaxe():
    red, h = lacquer("#dc1c24", 1.0, 0.2), A.wood("honey")
    bar(h, [(72, 38.6), (90, 37.4), (108, 37.6), (126, 38.8)], [6.0, 6.2, 6.4, 6.6], 0.85, name="Handle")
    line = [(7, 37), (20, 40.6), (40, 41.2), (60, 39.4), (77, 38.4)]
    bar(A.rubber(), line, [7.0, 6.4, 6.2, 6.4, 6.8], 0.9, name="Grip")
    bands(A.poly("#3c4048"), line, 6.4, [0.12 + 0.1 * i for i in range(9)], 1.6, 0.9, 0.4)
    cutout(red, [(121.4, 49.4), (121.4, 27), (119, 16), (145.6, 16), (144.6, 28), (144, 50), (140.6, 61), (136.4, 68), (132.4, 58), (132.4, 49.6)], 1.7, bev=0.3, soft=0.25, name="Head")
    blade(forged("#a4adb9"), bright(), [(118.4, 17), (132, 16.4), (146, 17)], [(112.4, 6.4), (121, 2.8), (132, 1.2), (142.6, 2.8), (151, 6.4)], 1.5, 0.45, 0.95, tip=False, name="Edge")
    blade(forged("#a4adb9"), bright(), [(133, 56), (132.6, 66), (131.6, 75.4)], [(142.6, 56), (138.6, 66), (131.6, 75.4)], 1.3, 0.5, name="Pick")
    cutout(forged("#8d96a3"), [(123.6, 32), (141.8, 32), (141.8, 45), (123.6, 45)], 1.95, bev=0.2, soft=0.3, name="Eye")
    for x in (127.6, 137.8):
        rivet(x, 38.6, 0.96, 2.2, K.brass())


def icepick():
    red, st = lacquer("#dc1c24", 1.0, 0.2), forged("#8d96a3")
    line = [(10, 33), (24, 38.6), (44, 42.6), (56, 44.6)]
    bar(red, [(54, 44.6), (74, 47), (92, 47.6), (110, 44), (124, 38), (130, 32)], [5.4, 5.0, 5.4, 5.0, 5.6, 6.0], 0.9, name="Shaft")
    bar(A.rubber(), line, [5.0, 6.2, 5.8, 6.2], 0.95, name="Grip")
    bands(A.poly("#3c4048"), line, 5.9, [0.3 + 0.11 * i for i in range(6)], 1.6, 0.95, 0.4)
    blade(st, bright(), [(18, 28), (9, 26.6), (0.6, 28.4)], [(14, 38), (7, 34), (0.6, 28.4)], 0.8, 0.5, name="Spike")
    for x, y, a, b in ((30, 34.6, 39, 24.6), (51, 38.4, 60, 32.8)):
        cutout(A.rubber(), [(x - 5, y + 2), (a, b), (x + 6, y + 4)], 1.1, bev=0.25, soft=0.3, name="Rest")
    # the pick with its teeth, and the adze behind it
    blade(st, bright(), [(137, 32), (125, 17), (111, 6), (96, 0.4)], [(122.6, 36), (117.6, 26), (108, 14.6), (96, 0.4)], 0.9, 0.55, name="Pick")
    for t in range(6):
        x, y = 119.6 - t * 2.7, 29.6 - t * 3.6
        cutout(bright(), [(x, y), (x - 3.4, y + 0.6), (x - 1.8, y - 3)], 0.55, bev=0.05, soft=0.05, name="Tooth")
    blade(st, bright(), [(139.4, 38), (137.4, 52), (131.6, 65.4)], [(127.4, 44), (126.6, 55), (131.6, 65.4)], 0.9, 0.5, name="Adze")
    cutout(st, [(121, 32), (134, 24), (140.6, 32), (139.4, 44), (127, 47.6)], 1.5, bev=0.25, soft=0.4, name="Head")
    rivet(131, 36.4, 0.76, 3.4, K.brass())
    rivet(91, 47.4, 0.46, 2.4, A.bore(), 0.08)


def woodaxe(style="plain"):
    h, st = A.wood("honey"), forged("#626a76")
    bar(h, [(3.6, 42), (26, 41.4), (60, 43), (94, 42.6), (146, 42)], [7.4, 6.4, 6.6, 6.8, 6.8], 0.85, cap=0.4, name="Handle")
    if style != "plain":
        st = A.camo("M_BloodyAxe", "#5e0e12", "#626a76", "#4f9a2a", 0.62)
    cutout(st, [(117, 53.4), (117, 34), (113.4, 21), (109.6, 13), (126, 9), (142.6, 13), (138.8, 21), (135.4, 34), (135.4, 53.4)], 1.9, bev=0.25, soft=0.2, name="Head")
    blade(st, bright() if style == "plain" else A.steel("#ff6a5c", 0.24), [(110.4, 17.4), (118, 14.6), (126, 13.8), (134, 14.6), (141.6, 17.4)], [(104, 6), (114.6, 1.8), (126, 0.6), (137.4, 1.8), (148, 6)], 1.86, 0.36, 0.98, tip=False, name="Edge")
    for y in (36.6, 49.4):
        cutout(forged("#8d96a3"), [(116.4, y - 1), (136, y - 1), (136, y + 1), (116.4, y + 1)], 1.98, bev=0.08, soft=0.08, name="Band")
    bands(K.leather("#3a2015"), [(12, 41.8), (34, 41.6)], 6.8, [0.0, 0.16, 0.32, 0.48, 0.64, 0.8, 0.96], 2.6, 0.86, 0.4)
    cutout(K.brass(), [(144.6, 37), (147.6, 38), (147.6, 46), (144.6, 47)], 1.0, bev=0.1, soft=0.1, name="Wedge")


def stonehammer():
    h, s, l = A.wood("walnut"), stone(), K.leather("#7a4a2a")
    bar(h, [(3.6, 34.4), (40, 33.6), (90, 34.4), (145.6, 34)], [7.6, 6.6, 7.0, 7.0], 0.9, cap=0.4, name="Handle")
    o = cutout(s, [(110.6, 5.4), (134, 4.8), (135.6, 20), (134.6, 50), (122, 60), (109, 51), (108.6, 26)], 3.0, bev=0.7, soft=0.6, name="Head")
    o.data.bevel_resolution = 4
    up = 1.54
    for a, b in (((108.6, 24), (135.4, 45)), ((135.4, 24), (108.6, 45))):
        ribbon(l, [(p, UPWARD) for p in path(a, b, z=up)], 0.5, 0.05, name="Strap")
    rivet(122, 34.5, up + 0.02, 4.0, K.brass(), 0.14)
    glow = K.glowing("M_Rune", "#0b4fae", "#3fd0ff", "#e6fbff", 1.6)
    for pts in ([(118, 11), (122, 17), (126, 11)], [(122, 17), (122, 8.6)], [(118.6, 52), (122, 47.6), (125.4, 52)]):
        for a, b in zip(pts, pts[1:]):
            groove(glow, [a, b], 1.5, up, name="Rune")
    bands(l, [(10, 34.2), (30, 34)], 7.0, [0.0, 0.18, 0.36, 0.54, 0.72, 0.9], 2.8, 0.9, 0.4)


def sledgehammer():
    h, st, d = A.wood("honey"), forged("#7c8592"), forged("#4d545f")
    bar(h, [(3.6, 29), (50, 29), (104, 29)], [7.6, 7.0, 7.2], 0.9, cap=0.4, name="Handle")
    bands(A.rubber(), [(8, 29), (44, 29)], 7.2, [0.05 + 0.1 * i for i in range(10)], 2.2, 0.9, 0.35)
    turned_on(d, 100, 29, [(0, 7.6), (0.6, 9.0), (17, 9.4), (18, 9.4)], 0, name="Collar")
    turned_on(st, 132.6, 29, [(-28.4, 0.2), (-28.2, 12.6), (-25, 14.4), (-11, 14.4), (-9, 12.2), (9, 12.2), (11, 14.4), (25, 14.4), (28.2, 12.6), (28.4, 0.2)], 90, sides=8, flat=True, name="Head")
    for y in (13.6, 44.4):
        turned_on(lacquer("#ffc81e", 0.8, 0.3), 132.6, y, [(-2.6, 14.5), (-2.4, 15.0), (2.4, 15.0), (2.6, 14.5)], 90, sides=8, flat=True, name="Band")
    cutout(d, [(122, 21), (143, 21), (143, 37), (122, 37)], 2.5, bev=0.25, soft=0.35, name="Eye")
    rivet(132.6, 29, 1.28, 3.4)


def warhammer():
    st, d, g = forged("#aab3bf"), forged("#444b56"), lacquer(GOLD, 1.0, 0.18)
    turned_on(d, 22, 76, [(0, 5.6), (0.8, 7.0), (156, 7.0), (157, 5.6)], 0, name="Shaft")
    bands(K.leather("#5a1a1e"), [(28, 76), (92, 76)], 7.0, [0.02 + 0.075 * i for i in range(14)], 3.2, 1.0, 0.4)
    turned_on(g, 22, 76, [(-17, 0.2), (-13, 4.4), (-9, 5.4), (-8, 7.6), (-1, 7.6), (0, 5)], 0, name="Pommel")
    turned_on(g, 176, 76, [(0, 7.2), (1, 9.4), (22, 9.8), (26, 9.8)], 0, name="Collar")
    # the head: a waist between two eight-sided faces
    turned_on(d, 215.6, 76, [(37, 24.6), (41, 25.2), (57, 16.6), (58, 0.2)], 90, sides=8, flat=True, name="Top")
    turned_on(st, 215.6, 76, [(-31, 18.6), (-20, 15.4), (-6, 13.0), (4, 12.8), (18, 16.0), (30, 20.6), (38, 24.0)], 90, sides=48, name="Waist")
    turned_on(d, 215.6, 76, [(-41, 0.2), (-40, 12), (-33, 18.8), (-30, 18.4)], 90, sides=8, flat=True, name="Bottom")
    for y in (39, 107):
        turned_on(g, 215.6, y, [(-1.6, 24.0 if y < 76 else 18.6), (-1.4, 25.0 if y < 76 else 19.6), (1.4, 25.4 if y < 76 else 19.6), (1.6, 24.2 if y < 76 else 18.6)], 90, sides=48, name="Ring")
    # a snake of light winds round it
    glow = K.glowing("M_Warlight", "#7a1a00", "#ff7a1c", "#ffe9a0", 2.0)
    pts = []
    for i in range(25):
        t = i / 24
        y = 44 + 58 * t
        r = 1.36 + 0.9 * abs(t - 0.52) ** 1.6
        u = math.sin(t * math.tau * 0.95 + 0.6) * 0.62
        pts.append(P(215.6, y) + Vector((math.sin(u) * r, 0, math.cos(u) * r + 0.02)))
    sweep(glow, pts, 0.2, sides=10, name="Snake")
    turned_on(g, 236, 76, [(-8, 5.0), (0, 6.4), (4, 5.2), (24, 0.2)], 0, name="Spike")
    turned_on(g, 215.6, 117, [(4, 5.0), (0, 6.8), (-6, 5.0), (-30, 0.2)], 90, name="Spike")


# ------------------------------------------------------------------ swords


def katana(style="plain"):
    look = {
        "plain": (forged("#9aa4b1"), bright(), "#23262e", "#efe8d8", forged("#33383f")),
        "rusted": (rust("#6a3a1c", "#a5683a", "#8f949b"), A.steel("#d8b48a", 0.4), "#4b3a2c", "#b59a70", rust("#4a2a18", "#7a4a2a", "#777c84")),
        "orchid": (fade("M_Orchid", [(0, "#5a1aa8"), (0.45, "#b04af0"), (1, "#ffb8f6")], (1, 0), 84, 226, glow=0.12), A.steel("#ffe6ff", 0.2), "#7a2fc0", "#ffe3fb", lacquer("#3c1470", 0.9, 0.22)),
        "demo": (fade("M_Ember", [(0, "#2a0d10"), (0.6, "#5c1016"), (1, "#c02a20")], (1, 0), 84, 226), A.steel("#ffb09a", 0.22), "#7c1015", "#1f1c20", K.brass()),
    }
    flat, edge, cloth, skin, metal = look[style]
    line = [(8, 31.6), (28, 27), (52, 22.6), (76, 19.2)]
    bar(lacquer(skin, 0.2, 0.6), line, [6.0, 5.8, 5.8, 6.0], 0.8, cap=0.1, name="Core")
    wrapping(S.mat_paint(f"M_Wrap{cloth}", cloth, rough=0.7, spec=0.3), line, 5.9, 0.8, 9.5, 5.2)
    bands(metal, line, 6.1, [0.0, 0.97], 4.6, 0.86, 0.4)
    with Group() as g:
        cutout(metal, [(78, 2), (83.4, 2), (83.4, 36.6), (78, 36.6)], 2.6, bev=0.16, soft=0.24, name="Tsuba")
    g.move(K.about(P(80.6, 19), 5, "Z"))
    cutout(K.brass(), [(84, 11), (90, 10.4), (90, 25.6), (84, 26)], 0.9, bev=0.1, soft=0.1, name="Habaki")
    blade(flat, edge, [(88, 25.4), (110, 22.8), (150, 21.6), (190, 23.6), (212, 25.4), (228, 27.4)],
          [(88, 11.2), (110, 9.4), (150, 8.6), (186, 10.4), (212, 14), (221, 19.4), (228, 27.4)], 0.66, 0.6, wave=0.035, n=90)


def naginata():
    d, g = lacquer("#2b2f38", 0.9, 0.25), K.brass()
    turned_on(d, 12, 29.5, [(0, 6.0), (0.6, 7.2), (196, 7.2), (197, 6.0)], 0, name="Shaft")
    turned_on(g, 3, 29.5, [(0, 3.0), (1.4, 6.8), (8, 8.0), (10, 8.0), (11, 6)], 0, name="Butt")
    bands(lacquer("#c8202a", 0.8, 0.3), [(60, 29.5), (196, 29.5)], 7.2, [0.0, 0.03, 0.06, 0.62, 0.65, 0.68], 2.4, 1.0, 0.3)
    bands(g, [(60, 29.5), (208, 29.5)], 7.2, [0.12, 0.55, 0.99], 3.0, 1.0, 0.45)
    cutout(forged("#33383f"), [(215, 14), (222.6, 14), (222.6, 45), (215, 45)], 2.2, bev=0.2, soft=0.3, name="Guard")
    turned_on(g, 208, 29.5, [(0, 7.0), (0.6, 8.0), (6, 8.0), (7, 7.0)], 0, name="Collar")
    turned_on(g, 222, 29.5, [(0, 7.4), (8, 6.6), (9, 5.6)], 0, name="Habaki")
    blade(forged("#9aa4b1"), bright(), [(228, 37), (260, 38), (290, 39.6), (320, 43.4), (347, 51)],
          [(228, 22), (260, 22.4), (290, 23.8), (316, 29.4), (335, 39.6), (347, 51)], 0.7, 0.6, wave=0.03, n=90)
    cloth = S.mat_paint("M_Tassel", "#d8232e", rough=0.75, spec=0.25)
    for a, b in ((-1, 0.0), (1, 2.0)):
        bar(cloth, [(212, 37 + b), (207 + a * 3, 44), (203 + a * 5, 52)], [1.0, 1.7, 0.8], 0.6, 12, z=0.3, name="Tassel")


def daemon():
    d, m = lacquer("#3c0c12", 0.9, 0.24), forged("#3a3e47")
    glow = K.glowing("M_Daemon", "#5a0008", "#ff2a34", "#ffc0a0", 2.0)
    bar(d, [(14, 31), (90, 31), (196, 31.6)], [4.6, 5.4, 6.4], 1.0, cap=0.2, n=16, name="Shaft")
    turned_on(m, 4, 31, [(0, 5.0), (1, 7.6), (6, 7.4), (14, 5.0), (15, 4.4)], 0, name="Butt")
    bands(m, [(20, 31), (196, 31.6)], 6.0, [0.12, 0.3, 0.48, 0.66, 0.84], 4.0, 1.0, 0.5)
    for x in (164, 175, 186):
        rivet(x, 31.4, 0.62, 2.0, glow, 0.1)
    outline = [(196, 24), (212, 16.4), (225, 21), (240, 14.6), (243.6, 21.4), (250, 24), (255.6, 21), (256.6, 13.4), (285, 16), (311, 22.6), (331, 35.6), (347, 53), (325, 43.4), (302, 39.4), (284, 41), (276.4, 45.6), (272, 38.4), (262, 37), (250, 45), (236, 38), (219, 38), (203, 42.6), (196, 38)]
    cutout(m, outline, 1.0, bev=0.42, soft=0.12, name="Blade")
    for pts in ([(259, 16.6), (285, 19), (309, 25), (328, 37), (340, 48.4)], [(204, 23.6), (214, 20), (226, 24), (238, 18.4)]):
        bar(glow, pts, 0.9, 0.8, 10, z=0.44, name="Vein")
    for x, y in ((218, 29.5), (248, 31), (278, 29)):
        rivet(x, y, 0.46, 3.0, glow, 0.12)
    turned_on(m, 190, 31.6, [(0, 6.6), (1, 8.6), (10, 9.0), (12, 7.4)], 0, name="Collar")


def cutlass(style="steel"):
    if style == "steel":
        flat, edge, br, w, m = forged("#98a2ae"), bright(), K.brass(), K.leather("#33383f"), (0, 0)
    else:
        flat = fade("M_GoldCutlass", [(0, "#c07a1a"), (0.5, "#f5b73c"), (1, "#fff0b0")], (0, -1), -140, 0)
        edge, br, w, m = A.steel("#fff3c8", 0.2), K.brass(), lacquer("#b0121e", 0.8, 0.3), (-5.5, -6.5)

    def o(*pts):
        return [(x + m[0], y + m[1]) for x, y in pts]

    blade(flat, edge, o((29.6, 142), (28, 110), (23.4, 80), (17, 50), (10.6, 30), (6.6, 22.6), (8, 14), (7, 6.4)),
          o((45.6, 142), (42.6, 110), (37, 80), (30, 50), (21, 25), (7, 6.4)), 0.7, 0.6, n=70)
    groove(forged("#474e59"), o((36.4, 134), (33.6, 104), (28.6, 74), (22.4, 50)), 1.8, 0.33)
    bar(w, o((39.4, 148), (38, 160), (42.4, 175)), [6.2, 6.0, 6.8], 0.85, name="Grip")
    bands(br, o((39.4, 148), (38, 160), (42.4, 175)), 6.2, [0.18, 0.36, 0.54, 0.72], 1.2, 0.85, 0.25)
    with Group() as g:
        ball(br, P(*o((36.4, 143))[0]), (2.5, 0.72, 0.95), seg=36, name="Shell")
        ball(br, P(*o((13, 145.6))[0]), 0.36, name="ShellEnd")
    g.move(K.about(P(*o((36.4, 143))[0]), 7, "Z"))
    bar(br, o((56, 145), (63, 152), (65, 162), (60, 171.4), (47, 176)), [2.6, 3.0, 3.0, 2.8, 2.8], 0.9, name="KnuckleBow")
    bar(br, o((47, 149), (55, 153), (58.4, 160), (54, 168)), [1.6, 2.0, 2.0, 1.6], 0.9, name="InnerBow")
    ball(lacquer("#1c6dff" if style == "steel" else "#ff2a3c", 1.0, 0.1), P(*o((36.6, 142.4))[0], 0.86), (0.5, 0.42, 0.3), name="Gem")


# ------------------------------------------------------------------ the rest


def hook():
    s, d = forged("#aeb8c5"), K.leather("#4a2b20")
    turned_on(forged("#8d96a3"), 64, 64, [(-37, 18.6), (-36, 19.4), (-14, 18.4), (-8, 15), (-5, 9.6), (-4, 9)], 90, name="Cup")
    turned_on(K.brass(), 64, 64, [(-39, 19.4), (-38.4, 21), (-34, 21), (-33.4, 19)], 90, name="Rim")
    turned_on(d, 64, 64, [(-31, 19.2), (-30.6, 19.9), (-22, 19.4), (-21.6, 18.6)], 90, name="Belt")
    turned_on(K.brass(), 64, 64, [(-5.4, 9.4), (-5, 10.4), (-1, 10.4), (-0.6, 8)], 90, name="Neck")
    a = [math.radians(v) for v in range(-84, 176, 12)]
    pts = [(65, 62)] + [(64 + 15 * math.cos(q), 43 - 15 * math.sin(q)) for q in a] + [(47, 43.4)]
    line = [P(x, y) for x, y in pts]
    sweep(s, line, [0.42, 0.44, 0.44, 0.42, 0.34, 0.08], sides=24, name="Hook")
    rivet(64, 90, 1.93, 2.4, K.brass(), 0.1)


def knuckles(style="heroic"):
    m = K._bright(S.mat_metal("M_Heroic", "#ffc02e", 0.2)) if style == "heroic" else rust("#4f2e1c", "#8a5530", "#7b8087")
    for x, y in ((34, 60), (52.4, 49), (75.6, 49), (94, 60)):
        ring(m, P(x, y), 0.98, 0.33, name="Ring")
    for k in (-1, 1):
        bar(m, [(64 + k * 23, 69), (64 + k * 17, 77), (64 + k * 14, 86)], [3.2, 3.8, 4.4], 0.9, name="Arm")
        bar(m, [(64 + k * 20, 86), (64 + k * 28, 83.4), (64 + k * 34.6, 76.4)], [4.4, 3.4, 0.9], 0.9, name="Horn")
    bar(m, [(40, 85), (50, 87.6), (64, 89), (78, 87.6), (88, 85)], [4.2, 4.8, 5.2, 4.8, 4.2], 0.9, name="Palm")


def pan():
    """The frying pan, seen from above."""
    iron, inner = mottled("M_Iron", "#33363c", "#3d4047", "#474b53", 0.9, 0.5, 0.2, 0.25), lacquer("#26282d", 0.5, 0.34)
    c = P(74.6, 64)
    o = turned(iron, [(-1.0, 0.02), (-1.0, 3.0), (0.6, 3.72), (0.95, 3.9), (1.05, 3.84), (1.02, 3.62), (0.7, 3.46), (-0.6, 2.84), (-0.7, 2.72)], c.x, c.y, sides=72, name="Pan")
    del o
    turned(inner, [(-0.68, 2.76), (-0.72, 2.4), (-0.7, 0.02)], c.x, c.y, sides=72, name="Bottom")
    for k in (-1, 1):
        ball(iron, c + Vector((0, k * 3.95, 0.78)), (0.72, 0.42, 0.22), name="Spout")
    cutout(iron, [(41, 58), (31, 60.6), (15, 58), (7.6, 60.4), (6, 64), (7.6, 67.6), (15, 70), (31, 67.4), (41, 70)], 0.72, holes=[[(11, 63.2), (18, 61.8), (21, 64), (18, 66.2), (11, 64.8)]], z=0.5, bev=0.26, soft=0.25, name="Handle")
    cutout(iron, [(109, 50), (121.6, 57), (121.6, 71), (109, 78)], 0.6, holes=[[(112.6, 57), (117.6, 60), (117.6, 68), (112.6, 71)]], z=0.5, bev=0.2, soft=0.25, name="Helper")


def pan_side():
    """The same from its edge: this is how it is swung."""
    iron = mottled("M_Iron", "#33363c", "#3d4047", "#474b53", 0.9, 0.5, 0.2, 0.25)
    o = lathe(iron, [(0.02, 3.42), (0.06, 3.55), (0.2, 3.55), (0.5, 3.36), (1.55, 2.86), (1.6, 0.02)], sides=72, name="Pan")
    o.matrix_world = Matrix.Translation(P(57, 52)) @ o.matrix_world
    lathe(lacquer("#26282d", 0.5, 0.34), [(0.03, 3.5), (0.02, 0.02)], sides=72, name="Inside").matrix_world = Matrix.Translation(P(57, 52))
    bar(iron, [(58, 86), (57.6, 98), (58.4, 110), (60, 118)], [2.4, 2.4, 2.8, 2.6], 2.2, name="Handle")
    bar(iron, [(58, 18), (58, 9)], [2.2, 2.0], 1.6, name="Helper")


def fists():
    """A gloved fist (the weapon slot shows it while you hold nothing)."""
    w, c = G.fabric("#fbf6ea"), G.fabric("#d8232e")
    fur = S.mat_snow("M_Fur")
    with Group() as g:
        soft_box(w, -2.7, 2.7, -2.6, 1.2, -1.5, 1.3, 1.1, name="Hand")
        for i in range(4):
            x = -2.05 + i * 1.38
            y = [2.1, 2.55, 2.5, 2.0][i]
            soft_box(w, x - 0.72, x + 0.72, -0.6, y, -0.5, 2.1, 0.66, name="Finger")
            soft_box(w, x - 0.7, x + 0.7, -1.4, 0.2, 0.4, 2.25, 0.6, name="Knuckle")
        with Group() as t:
            soft_box(w, -1.9, 1.7, -0.75, 0.75, -0.7, 0.75, 0.7, name="Thumb")
        t.move(Matrix.Translation((-1.0, -1.7, 2.1)) @ Matrix.Rotation(math.radians(24), 4, "Z"))
        turned_on(fur, 64, 64, [(-49, 0.2), (-48, 21), (-44, 25), (-36, 25), (-30, 21), (-29, 0.2)], 90, squash=(1.0, 0.75), name="Fur")
        turned_on(c, 64, 64, [(-64, 0.2), (-63, 19), (-60, 21), (-46, 20), (-45, 0.2)], 90, squash=(1.0, 0.75), name="Cuff")
    g.move(Matrix.Rotation(math.radians(-14), 4, "Y") @ Matrix.Rotation(math.radians(6), 4, "X"))


# ------------------------------------------------------------------ the list: how it is made, the size of
# its flat picture, and which way it points there (0 = right, 90 = up)

MELEE = {
    "bayonet-rugged": (bayonet, (128, 128), 90), "bayonet-woodland": (lambda: bayonet("woodland"), (128, 128), 90),
    "bowie-vintage": (bowie, (128, 128), 90), "bowie-frontier": (lambda: bowie("frontier"), (128, 128), 90),
    "huntsman-rugged": (huntsman, (128, 128), 90), "huntsman-burnished": (lambda: huntsman("burnished"), (128, 128), 90),
    "karambit-rugged": (karambit, (128, 128), 8), "karambit-borealis": (lambda: karambit("borealis"), (128, 128), 8),
    "karambit-prismatic": (lambda: karambit("prismatic"), (128, 128), 8), "karambit-drowned": (lambda: karambit("drowned"), (128, 128), 8),
    "kukri-trad": (kukri, (160, 160), 100), "kukri-sniper": (lambda: kukri("sniper"), (160, 160), 100),
    "machete-taiga": (machete, (168, 168), 92),
    "bonesaw-rusted": (saw, (192, 192), 92), "bonesaw-healer": (lambda: saw("healer"), (168, 168), 92),
    "crowbar": (crowbar, (160, 160), 92), "crowbar-scout": (lambda: crowbar("scout"), (160, 160), 92), "crowbar-recon": (lambda: crowbar("recon"), (160, 160), 92),
    "spade-assault": (spade, (160, 160), 90),
    "fireaxe": (fireaxe, (152, 76), 0), "ice_pick": (icepick, (141, 66), 4),
    "woodaxe": (woodaxe, (148, 54), 0), "woodaxe-bloody": (lambda: woodaxe("bloody"), (148, 54), 0),
    "stonehammer": (stonehammer, (148, 60), 0), "sledgehammer": (sledgehammer, (148, 58), 0), "warhammer-tank": (warhammer, (264, 152), 0),
    "katana": (katana, (230, 40), 0), "katana-rusted": (lambda: katana("rusted"), (230, 40), 0),
    "katana-orchid": (lambda: katana("orchid"), (230, 40), 0), "katana-demo": (lambda: katana("demo"), (230, 40), 0),
    "naginata": (naginata, (350, 54), -2), "naginata-daemon": (daemon, (350, 54), -2),
    "cutlass": (cutlass, (70, 185), 98), "cutlass-gold": (lambda: cutlass("gold"), (59, 172), 98),
    "hook-silver": (hook, (128, 128), 80), "knuckles-heroic": (knuckles, (128, 128), 45), "knuckles-rusted": (lambda: knuckles("rusted"), (128, 128), 45),
    "pan-black": (pan, (128, 128), 180 + 30), "pan-black-side": (pan_side, (128, 128), None),
    "fists": (fists, (128, 128), 62),
}
# in the icon the long thin ones are drawn thicker than they are
FAT = {"naginata": 1.75, "naginata-daemon": 1.5, "katana": 1.3, "cutlass": 1.15, "crowbar": 1.3, "warhammer-tank": 1.1}
MARGIN = 6  # pixels round the old frame, room for the dark edge (finish_gear.py knows it too)


def held(name):
    global SIZE
    build, SIZE, _ = MELEE[name]
    S.new_scene(f"{name}-held", samples=64)
    K.overhead()
    K.rim(0.7)
    build()
    K.shot(f"{name}-held", (SIZE[0] + 2 * MARGIN) / 10, (SIZE[1] + 2 * MARGIN) / 10, 40, (0, 0, 1), (0, 1, 0), (0, 0, 0), 96)


def icon(name):
    global SIZE
    build, SIZE, points = MELEE[name]
    S.new_scene(f"{name}-icon", samples=64)
    key = S.key_light(3.4)
    key.rotation_euler = Vector((0.5, -0.5, -0.78)).to_track_quat("-Z", "Y").to_euler()
    K.rim(0.5)
    bg = bpy.context.scene.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*S.rgb("#b4c1d6")[:3], 1)
    bg.inputs["Strength"].default_value = 0.75
    with Group() as g:
        build()
    k = next((v for n, v in FAT.items() if name == n or name.startswith(n + "-")), 1)
    k = FAT.get(name, k)
    a = math.radians(points)
    along = Matrix.Rotation(a, 4, "Z") @ Matrix.Diagonal((1, k, k, 1)) @ Matrix.Rotation(-a, 4, "Z")
    g.move(Matrix.Rotation(math.radians(45 - points), 4, "Z") @ along)
    eye, up = Vector((0.2, -0.62, 1.0)).normalized(), Vector((0, 1, 0))
    x = up.cross(eye).normalized()
    y = eye.cross(x)
    pts = list(G._seen())
    us, vs = [p.dot(x) for p in pts], [p.dot(y) for p in pts]
    w, h = (max(us) - min(us)) * 1.03, (max(vs) - min(vs)) * 1.03
    center = x * (max(us) + min(us)) / 2 + y * (max(vs) + min(vs)) / 2
    K.shot(f"{name}-icon", w, h, 620 / max(w, h), eye, up, center, 96)


if __name__ == "__main__":
    want = [a for a in K.ARGS[1:] if not a.startswith("--")] or list(MELEE)
    for weapon in want:
        if "--icon" not in K.ARGS and weapon != "fists":
            held(weapon)
        if "--held" not in K.ARGS and weapon != "pan-black-side":
            icon(weapon)
