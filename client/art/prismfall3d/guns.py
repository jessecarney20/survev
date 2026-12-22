"""
The six holiday guns.

- candycane_smg     a tube of candy with gumdrops for sights; its magazine is a candy cane
- nutcracker        a toy soldier lying on a pump shotgun, the barrel coming out of his hat
- frostbite_rifle   a sniper rifle that ice has grown over, with fur round its stock
- sleighbell        a machine gun fed from a gift box; its muzzle is a golden bell with a bow
- prism_blaster     a white shell round a glowing crystal
- icicle_dmr        a marksman rifle whose barrel is one long icicle

Each is rendered twice:
  <name>-top    held in the hands: from above, the muzzle at the top of the picture
  <name>-loot   its icon: from the side and a little from above, with stock and grip

    blender -b --factory-startup -P client/art/prismfall3d/guns.py -- OUT_DIR [names] [--preview]
    python3 client/art/prismfall3d/finish_guns.py OUT_DIR

Units: one unit is ten pixels of the held picture (6.4 units are one game unit). The guns point
toward +x, their left side is +y, the middle of the barrel is z = 0 and x = 0 is where the
right hand holds them. The left hand covers some of the right side (x = 7 to 11, moved by
leftHandOffset in shared/defs/gameObjects/prismfallGunDefs.ts). How long each is has to match
its barrelLength there: length = (barrelLength - 0.62) * 6.4.
"""

import math
import os
import random
import sys
import zlib

import bmesh
import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dragon as D  # noqa: E402
import icewall as W  # noqa: E402
import style as S  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["gun-renders"]
OUT = os.path.abspath(ARGS[0])
PREVIEW = "--preview" in ARGS
os.makedirs(OUT, exist_ok=True)

LENGTH = {
    "candycane_smg": 12.6,
    "nutcracker": 16.4,
    "frostbite_rifle": 21.6,
    "sleighbell": 19.8,
    "prism_blaster": 17.2,
    "icicle_dmr": 19.6,
}

RED = "#c8102a"
GREEN = "#15803f"
CREAM = "#f3ede6"

# ------------------------------------------------------------------ surfaces


def steel(color="#3b4658", rough=0.34):
    return S.mat_metal(f"M_Steel{color}", color, rough)


def brass():
    return _bright(S.mat_metal("M_GunBrass", "#f0b545", 0.24))


def silver():
    return _bright(S.mat_metal("M_GunSilver", "#dbe3ee", 0.26))


def _bright(mat):
    """Polished metal is only as bright as what it mirrors; a little paint in it keeps it bright."""
    mat.node_tree.nodes["Principled BSDF"].inputs["Metallic"].default_value = 0.72
    return mat


def lacquer(color, coat=1.0, rough=0.3):
    return S.mat_paint(f"M_Lacquer{color}", color, rough=rough, coat=coat)


def cloth(color):
    return S.mat_paint(f"M_Cloth{color}", color, rough=0.75, spec=0.3)


def satin(color):
    mat = S.mat_paint(f"M_Satin{color}", color, rough=0.38, coat=0.15)
    mat.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = 0.4
    return mat


def leather(color="#4a2b20"):
    return S.mat_paint(f"M_Leather{color}", color, rough=0.6)


def _nodes(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    return mat, mat.node_tree, mat.node_tree.nodes["Principled BSDF"]


def _ramp(nt, stops, constant=False):
    node = nt.nodes.new("ShaderNodeValToRGB")
    e = node.color_ramp.elements
    if constant:
        node.color_ramp.interpolation = "CONSTANT"
    e[0].position, e[0].color = stops[0][0], (*S.rgb(stops[0][1]), 1)
    e[1].position, e[1].color = stops[-1][0], (*S.rgb(stops[-1][1]), 1)
    for at, color in stops[1:-1]:
        e.new(at).color = (*S.rgb(color), 1)
    return node


def stripes(name, pitch, bands, base=CREAM):
    """Candy stripes winding round a `sweep`, one turn every `pitch` units.
    `bands`: (from, to, colour) in parts of a turn."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat, nt, b = _nodes(name)
    uv = nt.nodes.new("ShaderNodeUVMap")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(uv.outputs["UV"], sep.inputs["Vector"])
    along = nt.nodes.new("ShaderNodeMath")
    along.operation = "DIVIDE"
    along.inputs[1].default_value = pitch
    nt.links.new(sep.outputs["X"], along.inputs[0])
    add = nt.nodes.new("ShaderNodeMath")
    nt.links.new(along.outputs[0], add.inputs[0])
    nt.links.new(sep.outputs["Y"], add.inputs[1])
    fract = nt.nodes.new("ShaderNodeMath")
    fract.operation = "FRACT"
    nt.links.new(add.outputs[0], fract.inputs[0])
    soft = 0.02
    stops = [(0.0, base)]
    for a, z, color in bands:
        stops += [(a, base), (a + soft, color), (z - soft, color), (z, base)]
    stops.append((1.0, base))
    ramp = _ramp(nt, stops)
    nt.links.new(fract.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.2
    b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Coat Roughness"].default_value = 0.08
    b.inputs["Subsurface Weight"].default_value = 0.08
    return mat


def glowing(name, deep, mid, pale, strength, scale=0.9):
    """Light inside a crystal: swirls, and every facet a little different."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat, nt, b = _nodes(name)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 4.0
    noise.inputs["Distortion"].default_value = 1.2
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    split = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Normal"], split.inputs["Vector"])
    tilt = nt.nodes.new("ShaderNodeMath")
    tilt.operation = "MULTIPLY_ADD"
    tilt.inputs[1].default_value = 0.14
    tilt.inputs[2].default_value = -0.16
    nt.links.new(split.outputs["Z"], tilt.inputs[0])
    add = nt.nodes.new("ShaderNodeMath")
    nt.links.new(noise.outputs["Fac"], add.inputs[0])
    nt.links.new(tilt.outputs[0], add.inputs[1])
    ramp = _ramp(nt, [(0.32, deep), (0.52, mid), (0.72, pale)])
    nt.links.new(add.outputs[0], ramp.inputs["Fac"])
    b.inputs["Base Color"].default_value = (*S.rgb(deep), 1)
    nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = strength
    b.inputs["Roughness"].default_value = 0.08
    b.inputs["Coat Weight"].default_value = 1.0
    return mat


def glacier(name, deep, mid, pale, glow=0.1):
    """Ice for `crystal`: deep at the root and pale at the tip, and every facet has its own shade."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat, nt, b = _nodes(name)
    at = nt.nodes.new("ShaderNodeVertexColor")
    at.layer_name = "t"
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    dot = nt.nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = Vector((0.45, 0.62, 0.64)).normalized()
    nt.links.new(geo.outputs["True Normal"], dot.inputs[0])
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    add.inputs[1].default_value = 0.42
    half = nt.nodes.new("ShaderNodeMath")
    half.operation = "MULTIPLY_ADD"
    half.inputs[1].default_value = 0.5
    half.inputs[2].default_value = 0.12
    nt.links.new(dot.outputs["Value"], add.inputs[0])
    nt.links.new(at.outputs["Color"], half.inputs[0])
    nt.links.new(half.outputs[0], add.inputs[2])
    ramp = _ramp(nt, [(0.05, deep), (0.46, mid), (0.95, pale)])
    nt.links.new(add.outputs[0], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = glow
    b.inputs["Roughness"].default_value = 0.1
    b.inputs["Coat Weight"].default_value = 0.8
    return mat


def sugar(color):
    """A gumdrop: soft colour under a crust of sugar."""
    name = f"M_Gumdrop{color}"
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat, nt, b = _nodes(name)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    noise.inputs["Detail"].default_value = 2.0
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    ramp = _ramp(nt, [(0.52, "#000000"), (0.66, "#8a8a8a")])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], mix.inputs["Factor"])
    mix.inputs[6].default_value = (*S.rgb(color), 1)
    mix.inputs[7].default_value = (*S.rgb("#ffffff"), 1)
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.35
    b.inputs["Subsurface Weight"].default_value = 0.2
    b.inputs["Emission Color"].default_value = (*S.rgb(color), 1)
    b.inputs["Emission Strength"].default_value = 0.16
    return mat


# ------------------------------------------------------------------ parts


class Group:
    """Everything built inside `with Group() as g:` can be turned as one."""

    def __enter__(self):
        self.before = set(bpy.context.scene.objects)
        self.parts = []
        return self

    def __exit__(self, *_):
        self.parts = [o for o in bpy.context.scene.objects if o not in self.before]
        return False

    def move(self, matrix):
        bpy.context.view_layer.update()
        for o in self.parts:
            o.matrix_world = matrix @ o.matrix_world


def about(pivot, angle, axis):
    p = Vector(pivot)
    return Matrix.Translation(p) @ Matrix.Rotation(math.radians(angle), 4, axis) @ Matrix.Translation(-p)


def _done(name, mat, bev=0.0, smooth=True):
    """The part just made: its own coordinates become the gun's, so textures run through."""
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    o.data.materials.append(mat)
    if smooth:
        S.shade_smooth(o)
    if bev:
        S.bevel(o, bev, 3)
    return o


def tube(mat, x0, x1, r, r2=None, y=0.0, z=0.0, sides=40, bev=0.07, name="Tube"):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=r, radius2=r if r2 is None else r2, depth=x1 - x0,
                                    location=((x0 + x1) / 2, y, z), rotation=(0, math.pi / 2, 0))
    return _done(name, mat, bev)


def ball(mat, loc, scale, rot=(0, 0, 0), seg=24, name="Ball"):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=max(8, seg // 2), radius=1, location=loc, rotation=rot,
                                         scale=(scale,) * 3 if isinstance(scale, (int, float)) else scale)
    return _done(name, mat)


def box(mat, x0, x1, w, z0, z1, y=0.0, bev=0.1, name="Box"):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, y, (z0 + z1) / 2), scale=(abs(x1 - x0), w, abs(z1 - z0)))
    return _done(name, mat, bev, smooth=False)


def ring(mat, loc, big, small, rot=(0, 0, 0), name="Ring"):
    bpy.ops.mesh.primitive_torus_add(major_radius=big, minor_radius=small, major_segments=48, minor_segments=14, location=loc, rotation=rot)
    return _done(name, mat)


ACROSS = (0, math.pi / 2, 0)  # a ring round the barrel
FLAT_XZ = (math.pi / 2, 0, 0)  # a ring seen from the side


def lathe(mat, profile, sides=48, y=0.0, z=0.0, flat=False, squash=(1.0, 1.0), turn=0.0, name="Lathe"):
    """A body turned round the barrel's axis from (x, radius) pairs."""
    verts, faces, cols = [], [], []
    x0, x1 = profile[0][0], profile[-1][0]
    for x, r in profile:
        for s in range(sides):
            a = math.tau * (s + turn) / sides
            verts.append((x, y + math.cos(a) * r * squash[0], z + math.sin(a) * r * squash[1]))
            cols.append((x - x0) / (x1 - x0) if x1 != x0 else 0.0)
    for i in range(len(profile) - 1):
        for s in range(sides):
            a, b = i * sides + s, i * sides + (s + 1) % sides
            faces.append((a, b, b + sides, a + sides))
    faces.append(tuple(range(sides)))
    faces.append(tuple(range((len(profile) - 1) * sides, len(profile) * sides)))
    return D.mesh_object(name, verts, faces, mat, cols, flat=flat)


def slab(mat, pts, a, b, axis="z", bev=0.12, name="Slab"):
    """A plate cut from a sheet: the outline (x, y) between the heights a and b,
    or with axis "y" the outline (x, z) between y = a and b."""
    n = len(pts)

    def place(p, h):
        return (p[0], p[1], h) if axis == "z" else (p[0], h, p[1])

    verts = [place(p, a) for p in pts] + [place(p, b) for p in pts]
    faces = [tuple(range(n)), tuple(range(n, 2 * n))]
    faces += [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    o = D.mesh_object(name, verts, faces, mat, flat=True)
    if bev:
        S.bevel(o, bev, 3)
    return o


def rounded(pts, r, n=5):
    """The outline with its corners rounded off."""
    out = []
    for i, p in enumerate(pts):
        a, b = Vector(pts[i - 1]), Vector(pts[(i + 1) % len(pts)])
        p = Vector(p)
        da, db = a - p, b - p
        k = min(r, da.length * 0.45, db.length * 0.45)
        s, e = p + da.normalized() * k, p + db.normalized() * k
        for j in range(n + 1):
            t = j / n
            q = s.lerp(p, t).lerp(p.lerp(e, t), t)
            out.append((q.x, q.y))
    return out


def curve(pts, n=8):
    """A smooth line through the points."""
    P = [Vector(p) for p in pts]
    out = []
    for i in range(len(P) - 1):
        a, b, c, d = P[max(0, i - 1)], P[i], P[i + 1], P[min(len(P) - 1, i + 2)]
        for j in range(n):
            t = j / n
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    out.append(P[-1])
    return out


def arc(center, r, a0, a1, n=18, plane="xy", h=0.0):
    out = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        u, v = center[0] + math.cos(a) * r, center[1] + math.sin(a) * r
        out.append(Vector((u, v, h)) if plane == "xy" else Vector((u, h, v)))
    return out


def sweep(mat, pts, radii, sides=24, cap=0.7, squash=None, name="Sweep"):
    """A bar along the points with rounded ends. Its UVs run along it (in units) and round it, for `stripes`.
    `squash`: how thick it is upward compared to its width."""
    P = [Vector(p) for p in pts]
    n = len(P)
    if isinstance(radii, (int, float)):
        R = [float(radii)] * n
    else:
        R = []
        for i in range(n):
            t = i / (n - 1) * (len(radii) - 1)
            k = min(int(t), len(radii) - 2)
            R.append(radii[k] + (radii[k + 1] - radii[k]) * (t - k))
    if cap:
        def end(p, q, r):
            d = (p - q).normalized()
            return [(p + d * r * cap * math.sin(math.radians(v)), r * math.cos(math.radians(v))) for v in (24, 46, 66, 84)]

        head, tail = end(P[0], P[1], R[0])[::-1], end(P[-1], P[-2], R[-1])
        P = [p for p, _ in head] + P + [p for p, _ in tail]
        R = [r for _, r in head] + R + [r for _, r in tail]
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("UVMap")
    rings, at = [], []
    side = None
    run = 0.0
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        if side is None:
            side = d.cross(Vector((0, 0, 1)))
            if side.length < 0.1:
                side = Vector((0, 1, 0))
        side = (side - d * side.dot(d)).normalized()
        up = side.cross(d).normalized()
        if i:
            run += (p - P[i - 1]).length
        ring_ = []
        for s in range(sides):
            a = math.tau * s / sides
            off = side * math.cos(a) * R[i] + up * math.sin(a) * R[i] * (1.0 if squash is None else squash)
            ring_.append(bm.verts.new(p + off))
        rings.append(ring_)
        at.append(run)
    for i in range(len(rings) - 1):
        for s in range(sides):
            t = (s + 1) % sides
            f = bm.faces.new((rings[i][s], rings[i][t], rings[i + 1][t], rings[i + 1][s]))
            f.smooth = True
            for loop, uv in zip(f.loops, ((at[i], s / sides), (at[i], (s + 1) / sides), (at[i + 1], (s + 1) / sides), (at[i + 1], s / sides))):
                loop[layer].uv = uv
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat)
    return o


def crystal(mat, base, tip, r, sides=6, waist=0.6, turn=0.0, flat=0.8, name="Crystal"):
    """A crystal: a prism that comes to a point, one facet lit after the other."""
    a, b = Vector(base), Vector(tip)
    d = (b - a).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 0.1:
        side = Vector((0, 1, 0))
    side.normalize()
    up = side.cross(d).normalized()
    verts, faces, cols = [], [], []
    for t, k in ((0.0, 0.78), (0.12, 1.0), (waist, 0.86), (1.0, 0.0)):
        c = a.lerp(b, t)
        if k == 0.0:
            verts.append(c)
            cols.append(1.0)
            break
        for s in range(sides):
            q = math.tau * (s + turn) / sides
            verts.append(c + side * math.cos(q) * r * k + up * math.sin(q) * r * k * flat)
            cols.append(t)
    for i in range(2):
        for s in range(sides):
            p, q = i * sides + s, i * sides + (s + 1) % sides
            faces.append((p, q, q + sides, p + sides))
    top = len(verts) - 1
    for s in range(sides):
        faces.append((2 * sides + s, 2 * sides + (s + 1) % sides, top))
    faces.append(tuple(range(sides)))
    o = D.mesh_object(name, verts, faces, mat, cols, flat=True)
    S.bevel(o, r * 0.1, 1, limit_deg=20)
    return o


def bow(mat, at, size, along="y", knot=None, tails=True):
    """A ribbon tied in a bow, lying flat (seen from above): its loops reach out along x or y."""
    s = size
    with Group() as g:
        for k in (-1, 1):
            # out, round, and back over itself
            loop = curve([(0.0, k * 0.08, 0.0), (0.02, k * 0.62, -0.08), (0.0, k * 1.2, -0.02), (0.0, k * 1.5, 0.2), (0.0, k * 1.26, 0.5), (0.0, k * 0.66, 0.46), (0.0, k * 0.1, 0.16)], 7)
            sweep(mat, [Vector(p) * s for p in loop], [0.17 * s, 0.42 * s, 0.6 * s, 0.64 * s, 0.6 * s, 0.42 * s, 0.17 * s], sides=16, squash=0.13, cap=0.1, name="BowLoop")
            for y, w in ((-0.09, 0.5), (0.1, 0.42)):
                # folds running out from the knot
                fold = curve([(y * 0.6, k * 0.16, 0.26), (y * 1.3, k * 0.46, 0.44), (y * 1.9, k * (0.46 + w), 0.5)], 5)
                sweep(mat, [Vector(p) * s for p in fold], [0.07 * s, 0.06 * s, 0.01 * s], sides=8, name="Fold")
            if tails:
                tail = curve([(-0.05, k * 0.06, 0.02), (-0.7, k * 0.5, 0.1), (-1.3, k * 0.66, -0.04), (-1.75, k * 1.0, -0.1)], 6)
                sweep(mat, [Vector(p) * s for p in tail], [0.14 * s, 0.3 * s, 0.38 * s, 0.4 * s], sides=12, squash=0.14, cap=0.05, name="BowTail")
        ball(knot or mat, (0, 0, 0.2 * s), (0.3 * s, 0.27 * s, 0.25 * s), name="BowKnot")
    m = Matrix.Translation(Vector(at))
    if along == "x":
        m = m @ Matrix.Rotation(math.pi / 2, 4, "Z")
    g.move(m)
    return g


def bell(at, r, up=(0, 0, 1)):
    """A sleigh bell: two halves with a rim between them, and the cross cut into it."""
    dark = S.mat_paint("M_BellSlit", "#2a1a08", rough=0.8)
    with Group() as g:
        ball(brass(), (0, 0, 0), r, seg=28, name="Bell")
        ring(brass(), (0, 0, 0), r * 0.98, r * 0.12, name="BellRim")
        for k in (0, 1):
            pts = [Vector((math.sin(a) * r * 1.0, 0, math.cos(a) * r * 1.0)) for a in [math.radians(v) for v in range(-46, 47, 8)]]
            o = sweep(dark, pts, r * 0.1, sides=8, name="Slit")
            if k:
                o.matrix_world = Matrix.Rotation(math.pi / 2, 4, "Z")
        for k in range(4):
            a = math.tau * k / 4
            ball(dark, (math.cos(a) * r * 0.72, math.sin(a) * r * 0.72, r * 0.7), r * 0.17, seg=10, name="SlitEnd")
    g.move(Matrix.Translation(Vector(at)) @ Vector((0, 0, 1)).rotation_difference(Vector(up)).to_matrix().to_4x4())
    return g


def grip(mat, x, length=4.0, wide=1.15, slant=16, z=-0.7):
    """A pistol grip below the back of the gun."""
    o = slab(mat, rounded([(-0.95, 0.2), (0.95, 0.2), (0.8, -length * 0.55), (1.0, -length), (-0.9, -length), (-1.1, -length * 0.5)], 0.45),
             -wide / 2, wide / 2, "y", bev=0.22, name="Grip")
    o.matrix_world = Matrix.Translation((x, 0, z)) @ Matrix.Rotation(math.radians(slant), 4, "Y")
    return o


def trigger(x, z=-1.6, mat=None):
    ring(mat or brass(), (x, 0, z), 0.95, 0.17, FLAT_XZ, name="Guard")
    sweep(mat or brass(), curve([(x + 0.1, 0, z + 0.9), (x + 0.15, 0, z + 0.2), (x - 0.15, 0, z - 0.35)], 5), 0.15, sides=10, name="Trigger")


# ------------------------------------------------------------------ the guns
# `held`: seen from above in somebody's hands, without stock and grip; otherwise the icon.


def candycane_smg(held):
    big = stripes("M_CaneBig", 2.5, [(0.0, 0.42, RED), (0.62, 0.7, RED)])
    small = stripes("M_CaneSmall", 1.5, [(0.0, 0.46, RED)])
    dark, gold = steel("#454a55"), brass()
    choc = lacquer("#5b2c17", 0.9, 0.34)
    ginger = S.mat_paint("M_Gingerbread", "#9a5426", rough=0.7)
    icing = S.mat_paint("M_Icing", "#fff8ef", rough=0.35, coat=0.6)
    bow_green = satin("#138a45")

    # the receiver, and the tube of candy it holds
    tube(choc, -0.2, 4.4, 1.22)
    box(choc, 0.4, 3.9, 1.5, 0.6, 1.34, bev=0.2)
    box(dark, 0.9, 3.3, 0.62, 1.28, 1.42, bev=0.08)
    # icing runs down over the chocolate
    for k in range(9):
        a = math.radians(-100 + k * 25)
        ln = (0.9, 0.55, 1.25, 0.7, 0.95, 0.5, 1.2, 0.65, 0.9)[k]
        c = Vector((0, math.sin(a) * 1.22, math.cos(a) * (1.24 if abs(a) > 0.9 else 1.36)))
        sweep(icing, [c + Vector((4.1, 0, 0)), c + Vector((4.1 - ln * 0.6, 0, 0)), c + Vector((4.1 - ln, 0, 0))], [0.33, 0.27, 0.24], sides=14, squash=0.45, name="Drip")
    for x in (0.1, 4.3, 9.9):
        tube(gold, x - 0.24, x + 0.24, 1.42, bev=0.12)
    sweep(big, [(x, 0, 0) for x in (4.2, 5.6, 7.0, 8.4, 9.9)], 1.24, sides=48, cap=0)
    # a dark barrel with a brass mouth
    tube(dark, 9.9, 12.0, 0.6)
    tube(gold, 11.5, 12.6, 0.72, 0.92, bev=0.1)
    tube(S.mat_paint("M_Bore", "#0b0d12", rough=0.9), 12.55, 12.63, 0.52, bev=0)
    # gumdrops to aim along, sitting in icing
    for x, color in ((5.5, "#e0202c"), (7.0, "#f5b400"), (8.5, "#1f9d4d")):
        ball(icing, (x, 0, 1.08), (0.6, 0.6, 0.26))
        ball(sugar(color), (x, 0, 1.36), (0.44, 0.44, 0.46))
    if held:
        # its magazine sticks out to the left
        hook = [Vector((6.1, 0.9, 0)), Vector((6.1, 2.2, 0)), Vector((6.1, 3.5, 0))] + arc((7.15, 3.5), 1.05, 172, -28, 16)
        sweep(small, hook, 0.66, sides=28)
        bow(bow_green, (6.1, 1.75, 0.5), 1.02, along="x", knot=gold, tails=False)
        return
    # icon: the magazine below, and a cane's hook to put against the shoulder
    hook = [Vector((6.2, 0, -0.8)), Vector((6.2, 0, -2.6)), Vector((6.2, 0, -4.0))] + arc((7.35, -4.0), 1.15, 188, 388, 16, "xz")
    sweep(small, hook, 0.72, sides=28)
    with Group() as g:
        bow(bow_green, (0, 0, 0), 1.25, along="y", knot=gold)
    g.move(Matrix.Translation((6.2, -1.05, -1.5)) @ Matrix.Rotation(math.radians(90), 4, "X") @ Matrix.Rotation(math.radians(90), 4, "Z"))
    stock = [Vector((0.2, 0, 0)), Vector((-1.4, 0, 0))] + arc((-2.2, -2.5), 2.5, 90, 262, 24, "xz")
    sweep(big, stock, 1.0, sides=36)
    grip(ginger, 1.5, 4.2, 1.5)
    zig = [(0.75 + (0.55 if k % 2 else -0.45) - k * 0.14, -0.84, -1.9 - k * 0.52) for k in range(6)]
    sweep(icing, curve(zig, 4), 0.13, sides=10)
    trigger(3.4, -1.75, gold)


def nutcracker(held):
    red, gold = lacquer("#c01526"), brass()
    black = lacquer("#15161d", rough=0.28)
    felt = S.mat_paint("M_Shako", "#191b24", rough=0.55, coat=0.3)
    white = lacquer("#ece8e2", rough=0.4)
    skin = lacquer("#efb283", coat=0.6, rough=0.42)
    wool = S.mat_paint("M_Beard", "#f4f3f1", rough=0.9)
    walnut = _walnut()
    dark = steel("#343d4e")
    bore = S.mat_paint("M_Bore", "#0b0d12", rough=0.9)
    end = LENGTH["nutcracker"]

    # the shotgun under him: magazine, pump, barrel
    tube(walnut, -0.2, 4.0, 1.05, z=-0.55)
    tube(dark, 1.0, end - 0.8, 0.72, z=-0.95)
    tube(walnut, 12.0, 15.0, 1.12, z=-0.95, bev=0.2)
    for x in (12.5, 13.1, 13.7, 14.3):
        tube(steel("#5b3a22", 0.6), x, x + 0.16, 1.17, z=-0.95, bev=0.05)
    for x in (12.0, 14.95):
        tube(gold, x - 0.14, x + 0.14, 1.22, z=-0.95)
    tube(dark, 12.0, end, 0.7, z=0.35)
    tube(gold, end - 0.7, end + 0.04, 0.9, z=0.35, bev=0.14)
    tube(bore, end + 0.02, end + 0.08, 0.5, z=0.35, bev=0)

    lie = 0.55  # the middle of the soldier's body
    with Group() as soldier:
        # boots and trousers
        for k in (-1, 1):
            sweep(black, [(0.2, k * 0.82, lie), (1.2, k * 0.82, lie), (2.3, k * 0.8, lie)], [0.78, 0.7, 0.74], name="Boot")
            tube(gold, 2.2, 2.42, 0.8, y=k * 0.8, z=lie)
            sweep(white, [(2.4, k * 0.8, lie), (4.0, k * 0.78, lie)], [0.7, 0.78], cap=0, name="Trouser")
        # the coat, with its tails, a belt and gold cords across the chest
        coat = [(3.0, 1.62), (3.2, 1.78), (4.2, 1.52), (5.4, 1.58), (6.7, 1.86), (7.5, 1.84), (8.0, 1.45), (8.25, 0.9)]
        lathe(red, coat, squash=(1.0, 0.8), z=lie, name="Coat")
        lathe(gold, [(3.0, 1.66), (3.02, 1.8), (3.2, 1.84), (3.34, 1.8)], squash=(1.0, 0.8), z=lie, name="Hem")
        lathe(black, [(4.0, 1.5), (4.05, 1.62), (4.55, 1.6), (4.6, 1.5)], squash=(1.0, 0.8), z=lie, name="Belt")
        box(gold, 3.98, 4.62, 0.8, lie + 1.2, lie + 1.38, bev=0.08)
        box(black, 4.16, 4.44, 0.4, lie + 1.3, lie + 1.42, bev=0.03)
        for i, x in enumerate((5.2, 5.95, 6.7)):
            r = 1.5 + i * 0.1
            cord = [(x + 0.08 * abs(a) / 40, math.sin(math.radians(a)) * r, lie + math.cos(math.radians(a)) * r * 0.8 + 0.05) for a in range(-44, 45, 8)]
            sweep(gold, cord, 0.13, sides=10, name="Cord")
            for a in (-44, 0, 44):
                ball(gold, (x + 0.08, math.sin(math.radians(a)) * r, lie + math.cos(math.radians(a)) * r * 0.8 + 0.12), 0.22, seg=14, name="Button")
        # arms along his sides, epaulettes on his shoulders
        for k in (-1, 1):
            sweep(red, curve([(7.1, k * 1.95, lie + 0.1), (6.0, k * 2.3, lie), (4.9, k * 2.15, lie + 0.1)], 6), [0.62, 0.58, 0.5], name="Sleeve")
            sweep(gold, [(4.95, k * 2.15, lie + 0.1), (4.6, k * 2.1, lie + 0.1)], 0.58, cap=0.2, name="Cuff")
            ball(white, (4.15, k * 2.02, lie + 0.12), (0.52, 0.42, 0.42), name="Glove")
            ball(gold, (7.2, k * 1.95, lie + 0.52), (0.82, 0.74, 0.34), name="Epaulette")
            for j in range(7):
                a = math.radians(-70 + j * 23)
                p = Vector((7.2 + math.sin(a) * 0.72, k * (1.95 + math.cos(a) * 0.62), lie + 0.45))
                sweep(gold, [p, p + Vector((math.sin(a) * 0.34, k * math.cos(a) * 0.36, -0.22))], [0.13, 0.1], sides=8, name="Fringe")
        lathe(gold, [(7.95, 1.2), (8.0, 1.3), (8.3, 1.25), (8.35, 1.1)], squash=(1.0, 0.85), z=lie, name="Collar")
        # his head: painted wood
        ball(skin, (9.75, 0, lie), (1.6, 1.46, 1.36), name="Head")
        top = lie + 1.3
        # the jaw with all its teeth
        box(S.mat_paint("M_Mouth", "#4a0d12", rough=0.6), 8.72, 9.3, 1.5, top - 0.5, top - 0.02, bev=0.1)
        for j in range(5):
            for x in (8.8, 9.05):
                box(white, x, x + 0.21, 0.25, top - 0.2, top + 0.07, y=(j - 2) * 0.28, bev=0.04)
        # moustache, nose, cheeks, eyes and brows
        for k in (-1, 1):
            sweep(black, curve([(9.42, k * 0.08, top + 0.1), (9.36, k * 0.6, top + 0.05), (9.42, k * 1.05, top - 0.12), (9.72, k * 1.28, top - 0.2)], 6),
                  [0.2, 0.24, 0.15, 0.06], sides=12, name="Moustache")
            ball(lacquer("#e2604f", 0.4, 0.5), (9.98, k * 0.94, top - 0.38), (0.3, 0.3, 0.2), name="Cheek")
            ball(white, (10.32, k * 0.5, top - 0.2), (0.34, 0.3, 0.2), name="Eye")
            ball(lacquer("#1b4fa0"), (10.3, k * 0.47, top - 0.06), (0.2, 0.18, 0.12), name="Iris")
            ball(black, (10.3, k * 0.47, top + 0.03), (0.11, 0.1, 0.07), name="Pupil")
            sweep(black, curve([(10.72, k * 0.18, top - 0.26), (10.82, k * 0.5, top - 0.3), (10.7, k * 0.86, top - 0.42)], 5), 0.11, sides=8, name="Brow")
        ball(lacquer("#e88f6a"), (9.82, 0, top + 0.02), (0.3, 0.23, 0.26), name="Nose")
        # a white beard down over his collar, and hair at the sides
        for y, ln, r in ((0.0, 2.3, 0.52), (-0.55, 1.95, 0.48), (0.55, 1.95, 0.48), (-1.02, 1.45, 0.42), (1.02, 1.45, 0.42)):
            sweep(wool, curve([(8.78, y * 0.9, top - 0.32), (8.78 - ln * 0.5, y * 1.12, top + 0.02), (8.78 - ln, y * 0.86, top - 0.08)], 6),
                  [r * 0.9, r, 0.08], sides=14, squash=0.7, name="Beard")
        for k in (-1, 1):
            for x, r in ((8.9, 0.42), (9.5, 0.46), (10.1, 0.42)):
                ball(wool, (x, k * 1.38, lie + 0.35), (r, r * 0.8, r), name="Hair")
        # a tall hat with a gold band, a star and a red plume
        lathe(black, [(11.0, 1.2), (11.02, 1.75), (11.14, 1.86), (11.24, 1.75), (11.24, 1.2)], squash=(1.0, 0.86), z=lie, name="Visor")
        lathe(felt, [(11.1, 1.5), (11.3, 1.52), (13.5, 1.82), (13.75, 1.76), (13.85, 1.5), (13.86, 0.2)], squash=(1.0, 0.86), z=lie, name="Hat")
        lathe(gold, [(11.25, 1.52), (11.28, 1.62), (11.74, 1.68), (11.78, 1.56)], squash=(1.0, 0.86), z=lie, name="Band")
        lathe(gold, [(13.36, 1.8), (13.38, 1.9), (13.64, 1.92), (13.68, 1.76)], squash=(1.0, 0.86), z=lie, name="BandTop")
        star = [(12.55 + math.cos(math.pi * j / 5) * (0.72 if j % 2 == 0 else 0.33), math.sin(math.pi * j / 5) * (0.72 if j % 2 == 0 else 0.33)) for j in range(10)]
        slab(gold, star, lie + 1.32, lie + 1.58, bev=0.07, name="Star")
        for j in range(4):
            t = j / 3
            sweep(satin("#d8182b"), curve([(11.7, 1.42, lie + 0.5), (12.7 + t * 0.4, 2.05 + t * 0.12, lie + 0.75), (13.9 + t * 0.75, 2.3 - t * 0.5, lie + 0.55)], 6),
                  [0.14, 0.36, 0.08], sides=12, squash=0.7, name="Plume")
    if held:
        return
    # icon: he turns his face to us, and the shotgun gets its stock
    soldier.move(about((0, 0, lie - 0.4), 58, "X"))
    stock = [(0.8, 0.45), (0.8, -1.6), (-0.8, -1.8), (-2.2, -2.5), (-5.2, -4.2), (-5.6, -0.7), (-2.6, 0.0), (-1.0, 0.35)]
    slab(walnut, rounded(stock, 0.7), -0.85, 0.85, "y", bev=0.4, name="Stock")
    slab(gold, rounded([(-5.0, -0.55), (-5.5, -0.5), (-5.85, -0.7), (-5.5, -4.4), (-5.0, -4.2)], 0.2), -0.92, 0.92, "y", bev=0.16, name="ButtPlate")
    trigger(2.3, -2.3, gold)


def _walnut():
    mat = bpy.data.materials.get("M_Walnut")
    if mat:
        return mat
    mat, nt, b = _nodes("M_Walnut")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (0.22, 1.6, 1.6)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.2
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Distortion"].default_value = 0.8
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    ramp = _ramp(nt, [(0.34, "#3b2010"), (0.5, "#7a4522"), (0.68, "#a86a35")])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.42
    b.inputs["Coat Weight"].default_value = 0.5
    return mat


def frostbite_rifle(held):
    rng = random.Random(zlib.crc32(b"frostbite"))
    navy, pale = steel("#2b4470", 0.36), silver()
    ice = glacier("M_Frostbite_Ice", "#0a3f8f", "#2f9fe8", "#d8f7ff", 0.14)
    lens = glowing("M_Frostbite_Lens", "#0a6fc0", "#38d6ff", "#e6ffff", 2.2)
    hide = steel("#1d2c4a", 0.45)
    end = LENGTH["frostbite_rifle"]
    # in the icon the barrel is shorter, so that the rest can be larger
    far = (lambda x: x) if held else (lambda x: x if x < 12 else 12 + (x - 12) * 0.62)

    # stock, receiver and fore-end
    tube(hide, -0.2, 4.2, 1.0)
    slab(navy, rounded([(3.6, -1.0), (4.2, -1.32), (9.6, -1.32), (10.4, -1.0), (10.4, 1.0), (9.6, 1.32), (4.2, 1.32), (3.6, 1.0)], 0.3), -1.1, 0.75, bev=0.2, name="Receiver")
    for k in (-1, 1):
        slab(pale, [(4.4, k * 1.02), (9.4, k * 1.02), (9.4, k * 1.16), (4.4, k * 1.16)], 0.72, 0.8, bev=0.02, name="Inlay")
    slab(hide, rounded([(10.0, -1.05), (13.4, -0.92), (far(14.4), -0.62), (far(14.4), 0.62), (13.4, 0.92), (10.0, 1.05)], 0.2), -1.1, 0.3, bev=0.2, name="ForeEnd")
    for x in (11.0, 13.3):
        tube(pale, x - 0.16, x + 0.16, 1.02 if x < 12 else 0.96, bev=0.08)
    # barrel and brake
    tube(navy, 9.6, far(end) - 0.6, 0.46)
    tube(hide, far(end) - 1.7, far(end), 0.78, bev=0.14)
    for j in range(2):
        x = far(end) - 1.3 + j * 0.55
        box(S.mat_paint("M_Bore", "#0b0d12", rough=0.9), x, x + 0.24, 1.62, -0.24, 0.24, bev=0.04)
    tube(pale, far(end) - 1.82, far(end) - 1.6, 0.86, bev=0.08)
    # the scope
    z = 1.55
    tube(hide, 4.6, 8.9, 0.66, z=z)
    tube(hide, 3.7, 5.0, 0.9, z=z, bev=0.14)
    tube(hide, 8.4, 9.7, 0.68, 1.12, z=z)
    tube(hide, 9.65, 10.8, 1.12, z=z, bev=0.12)
    tube(lens, 10.62, 10.86, 1.2, z=z, bev=0.06)
    tube(lens, 3.62, 3.8, 0.94, z=z, bev=0.05)
    for x in (5.5, 8.1):
        tube(pale, x - 0.2, x + 0.2, 0.8, z=z, bev=0.08)
    ball(pale, (6.8, 0, z + 0.66), (0.5, 0.5, 0.3))
    tube(pale, 6.5, 7.1, 0.34, y=-0.85, z=z)
    # a snowflake let into the top of the turret
    for k in range(3):
        o = box(lens, 6.42, 7.18, 0.1, z + 0.94, z + 1.0, bev=0)
        o.matrix_world = about((6.8, 0, 0), 60 * k, "Z")
    # the bolt, with a crystal for a knob
    sweep(pale, curve([(6.4, -1.2, 0.4), (6.1, -2.0, 0.5), (5.6, -2.6, 0.3)], 5), 0.2, sides=12)
    crystal(ice, (5.75, -2.4, 0.3), (5.2, -3.35, 0.3), 0.46)
    # ice has grown along the barrel, pointing where it shoots
    x = 13.9
    i = 0
    while x < end - 3.4:
        t = (x - 13.9) / (end - 17.3)
        for k in (-1, 1):
            size = (1.15 - 0.55 * t) * rng.uniform(0.85, 1.15)
            base = (far(x + rng.uniform(-0.15, 0.15)), k * 0.15, rng.uniform(-0.1, 0.25))
            tip = (base[0] + 1.9 * size, k * (1.75 * size + 0.2), base[2] + rng.uniform(-0.1, 0.5))
            crystal(ice, base, tip, 0.62 * size, sides=5, waist=0.52, turn=rng.random())
            if not held:
                # and below it, where it dripped
                crystal(ice, (base[0], 0, -0.2), (base[0] + 0.5 * size, k * 0.35, -2.3 * size * rng.uniform(0.7, 1.15)), 0.36 * size, turn=rng.random())
        if i % 2 == 0:
            crystal(ice, (far(x + 0.35), 0, 0.2), (far(x + 0.35) + 1.7, 0.1 * (1 if i % 4 else -1), 0.95), 0.44 * (1 - 0.4 * t), turn=rng.random())
        x += 1.25
        i += 1
    # fur against the cold
    _fur([(2.5 + j * 0.42, math.cos(a) * 0.95, math.sin(a) * 0.95, 0.62, 0.56, 0.56) for j in range(3) for a in [math.tau * q / 9 + j * 0.3 for q in range(9)]])
    if held:
        for k in (-1, 1):
            for bx, ln, out, r in ((1.7, 2.5, 2.2, 0.72), (0.6, 1.6, 1.6, 0.6)):
                crystal(ice, (bx, k * 0.6, 0.1), (bx - ln * 0.55, k * (0.6 + out), 0.35), r, sides=5, turn=rng.random())
        return
    # icon: a stock of glacier ice in a dark frame
    for tip, r in (((-8.0, 0, -1.7), 1.5), ((-6.6, 0.25, -4.3), 1.35), ((-5.4, 0.3, 0.9), 1.0), ((-3.6, -0.5, -4.2), 0.8), ((-3.4, -0.6, 0.6), 0.62)):
        crystal(ice, (0.7, tip[1], -0.45 + tip[2] * 0.12), tip, r, sides=5, turn=0.3, waist=0.7)
    sweep(hide, curve([(0.6, 0, -1.2), (-2.4, 0, -2.6), (-5.6, 0, -4.3)], 6), [0.55, 0.5, 0.4], squash=1.0)
    grip(hide, 2.0, 3.9, 1.3)
    trigger(4.3, -1.95, pale)
    box(navy, 6.4, 8.8, 1.2, -2.7, -0.9, bev=0.2)


def _fur(balls):
    """White fur, a little ragged."""
    for x, y, z, rx, ry, rz in balls:
        ball(S.mat_snow(), (x, y, z), (rx, ry, rz), seg=14, name="FurBall")
    parts = [o for o in bpy.context.scene.objects if o.name.startswith("FurBall")]
    bpy.ops.object.select_all(action="DESELECT")
    for o in parts:
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = "Fur"
    m = o.modifiers.new("Melt", "REMESH")
    m.mode = "VOXEL"
    m.voxel_size = 0.09
    tex = bpy.data.textures.get("T_GunFur") or bpy.data.textures.new("T_GunFur", "CLOUDS")
    tex.noise_scale = 0.24
    m = o.modifiers.new("Shag", "DISPLACE")
    m.texture = tex
    m.texture_coords = "LOCAL"
    m.strength = 0.42
    for mod in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    mat = bpy.data.materials.get("M_GunFur")
    if not mat:
        mat, nt, b = _nodes("M_GunFur")
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = 6.0
        n.inputs["Detail"].default_value = 5
        ramp = _ramp(nt, [(0.34, "#a9b4c6"), (0.58, "#f3f2ee")])
        nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
        b.inputs["Roughness"].default_value = 0.95
    o.data.materials.clear()
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def sleighbell(held):
    green, gold = lacquer("#146b3a"), brass()
    deep = lacquer("#0c4526")
    dark = steel("#333c4c")
    red = satin("#d2142a")
    bore = S.mat_paint("M_Bore", "#0b0d12", rough=0.9)
    end = LENGTH["sleighbell"]
    far = (lambda x: x) if held else (lambda x: x if x < 10 else 10 + (x - 10) * 0.72)

    # the receiver, with golden scrolls on its lid
    tube(dark, -0.2, 1.6, 1.0)
    slab(green, rounded([(1.0, -1.2), (1.8, -1.62), (9.0, -1.62), (9.8, -1.2), (9.8, 1.2), (9.0, 1.62), (1.8, 1.62), (1.0, 1.2)], 0.35), -1.5, 1.0, bev=0.26, name="Receiver")
    slab(deep, rounded([(2.4, -1.15), (8.9, -1.15), (8.9, 1.15), (2.4, 1.15)], 0.4), 0.95, 1.3, bev=0.14, name="Lid")
    for k in (-1, 1):
        for x, turn in ((4.0, 1), (7.4, -1)):
            pts = []
            for j in range(34):
                a = j / 33 * math.tau * 1.35
                r = 0.1 + 0.44 * j / 33
                pts.append((x + turn * math.cos(a) * r, k * (0.52 + math.sin(a) * r * 0.86), 1.36))
            pts.append((5.7, k * 0.12, 1.36))
            sweep(gold, pts, 0.09, sides=8, name="Scroll")
    for x in (1.7, 9.3):
        slab(gold, [(x - 0.17, -1.7), (x + 0.17, -1.7), (x + 0.17, 1.7), (x - 0.17, 1.7)], -1.56, 1.08, bev=0.07, name="Band")
    # the barrel in its green jacket
    tube(green, 9.6, far(14.8), 1.0, bev=0.16)
    for j in range(4):
        x = far(10.6 + j * 1.05)
        ball(bore, (x, 0, 0.86), (0.34, 0.22, 0.2), seg=16)
        for k in (-1, 1):
            ball(bore, (x + 0.05, k * 0.72, 0.62), (0.3, 0.16, 0.2), seg=16)
    for x in (9.9, 14.7):
        tube(gold, far(x) - 0.2, far(x) + 0.2, 1.16, bev=0.12)
    tube(dark, far(14.6), far(17.4), 0.56)
    # its mouth is a bell, tied with a bow
    b0 = far(end) - 3.1
    lathe(gold, [(b0, 0.5), (b0 + 0.1, 0.72), (b0 + 0.45, 0.86), (b0 + 1.3, 1.0), (b0 + 2.1, 1.24), (b0 + 2.6, 1.62), (b0 + 2.86, 1.92), (b0 + 3.02, 1.98), (b0 + 3.1, 1.9), (b0 + 3.0, 1.7)], sides=64, name="BellMouth")
    for x, r in ((b0 + 0.6, 0.95), (b0 + 2.3, 1.43)):
        ring(gold, (x, 0, 0), r, 0.1, ACROSS)
    ball(bore, (b0 + 3.0, 0, 0), (0.12, 1.7, 1.7))
    if held:
        bow(red, (b0 - 0.35, 0, 0.75), 1.75, along="y", knot=red)
    else:
        with Group() as g:
            bow(red, (0, 0, 0), 1.7, along="y", knot=red)
        g.move(Matrix.Translation((b0 - 0.35, -0.6, 0.7)) @ Matrix.Rotation(math.radians(40), 4, "X"))
    # the gift it is fed from, and the belt of bells that runs into it
    paper, ribbon = lacquer("#c8122a", 0.5, 0.45), satin("#eab53c")
    if held:
        cx, cy, z0, z1 = 5.7, 4.0, -1.7, 0.9
        box(paper, cx - 2.0, cx + 2.0, 3.3, z0, z1, y=cy, bev=0.16, name="Gift")
        box(paper, cx - 2.12, cx + 2.12, 3.5, z1 - 0.62, z1 + 0.1, y=cy, bev=0.12, name="GiftLid")
        box(ribbon, cx - 0.38, cx + 0.38, 3.56, z1 - 0.6, z1 + 0.17, y=cy, bev=0.05)
        box(ribbon, cx - 2.18, cx + 2.18, 0.72, z1 - 0.6, z1 + 0.17, y=cy + 0.35, bev=0.05)
        bow(ribbon, (cx, cy + 0.5, z1 + 0.3), 1.05, along="x", tails=False)
        strap = curve([(cx, 3.1, z1 + 0.1), (cx, 2.3, 1.55), (cx, 1.3, 1.5), (cx, 0.7, 1.3)], 6)
        sweep(red, strap, 0.62, sides=16, squash=0.2, cap=0.2, name="Belt")
        for y, z in ((2.7, 1.45), (1.72, 1.78), (0.78, 1.62)):
            bell((cx, y, z), 0.55, up=(0, 0.15 * (y - 1.7), 1))
        for k, x in ((1, 10.8), (1, 12.0), (-1, 10.8)):
            bell((x, k * 1.28, 0.25), 0.46, up=(0, k * 0.5, 1))
        return
    cx, z0, z1 = 5.6, -6.1, -2.3
    box(paper, cx - 2.1, cx + 2.1, 3.4, z0, z1, bev=0.16, name="Gift")
    box(paper, cx - 2.25, cx + 2.25, 3.6, z1 - 0.75, z1 + 0.05, bev=0.12, name="GiftLid")
    box(ribbon, cx - 0.4, cx + 0.4, 3.7, z0 - 0.05, z1 + 0.1, bev=0.05)
    box(ribbon, cx - 2.32, cx + 2.32, 3.66, -4.75, -4.05, bev=0.05)
    strap = curve([(cx, -1.75, z1 - 0.1), (cx, -2.35, -1.5), (cx, -2.2, -0.3), (cx, -1.75, 0.5)], 6)
    sweep(red, strap, 0.6, sides=16, squash=0.25, cap=0.2, name="Belt")
    for y, z in ((-2.35, -2.0), (-2.75, -0.95), (-2.45, 0.1)):
        bell((cx, y, z), 0.62, up=(0, -1, 0.2))
    for x in (10.7, 11.75, 12.8):
        bell((x, -0.75, -1.25), 0.5, up=(0, -1, -0.2))
    # icon: a stock on a sleigh's runner
    slab(green, rounded([(1.4, 0.7), (1.4, -1.4), (-1.0, -1.7), (-4.6, -3.2), (-5.0, 0.3), (-2.0, 0.7)], 0.6), -0.95, 0.95, "y", bev=0.34, name="Stock")
    slab(gold, rounded([(-4.4, 0.4), (-5.1, 0.4), (-5.35, 0.1), (-4.95, -3.5), (-4.3, -3.3)], 0.2), -1.02, 1.02, "y", bev=0.14, name="ButtPlate")
    runner = [Vector((3.6, -0.6, -1.6))] + [Vector((x, -0.6, z)) for x, z in ((1.5, -3.0), (-1.6, -4.5), (-4.2, -5.0))] + arc((-4.7, -3.7), 1.3, -80, -330, 18, "xz", h=-0.6)
    sweep(gold, curve(runner[:4], 5) + runner[4:], 0.26, sides=14, name="Runner")
    grip(leather(), 2.6, 3.7, 1.3, z=-1.2)
    trigger(4.0, -2.4, gold)


def prism_blaster(held):
    white = lacquer("#d3d9e8", rough=0.32)
    grey = lacquer("#8d98b4", rough=0.35)
    dark = steel("#2a2d40", 0.38)
    core = glowing("M_Prism_Core", "#3a0fb0", "#8a3dff", "#e3c4ff", 0.95)
    hot = glowing("M_Prism_Hot", "#8f3dff", "#c084ff", "#f3e2ff", 1.5)
    cyan = glowing("M_Prism_Cyan", "#0aa5d8", "#4fe6ff", "#eaffff", 2.0)
    end = LENGTH["prism_blaster"]

    # what the shell is bolted to
    slab(dark, rounded([(-0.2, -1.05), (3.0, -1.35), (8.8, -1.35), (12.4, -0.8), (12.4, 0.8), (8.8, 1.35), (3.0, 1.35), (-0.2, 1.05)], 0.3), -1.15, 0.45, bev=0.16, name="Frame")
    # the crystal lies open along its back
    lathe(core, [(0.9, 0.05), (2.0, 0.86), (10.6, 0.86), (12.6, 0.05)], sides=6, z=0.5, flat=True, squash=(0.92, 0.85), turn=0.5, name="Core")
    # three pairs of white plates round it
    cuts = [
        [(0.1, 0.8), (0.1, 1.5), (1.6, 1.98), (4.3, 2.06), (4.75, 0.8)],
        [(5.1, 0.8), (4.66, 2.08), (8.0, 1.98), (8.75, 0.8)],
        [(9.1, 0.8), (8.38, 1.94), (10.9, 1.44), (12.9, 0.92), (13.3, 0.62), (11.4, 0.72)],
    ]
    for k in (-1, 1):
        for i, cut in enumerate(cuts):
            slab(white, [(x, k * y) for x, y in cut], -0.75, 0.86 - i * 0.08, bev=0.2, name="Plate")
        slab(cyan, [(5.55, k * 1.62), (7.35, k * 1.56), (7.15, k * 1.36), (5.65, k * 1.4)], 0.72, 0.82, bev=0.02, name="Light")
        slab(dark, [(1.7, k * 1.66), (3.7, k * 1.72), (3.7, k * 1.48), (1.7, k * 1.44)], 0.84, 0.9, bev=0.02, name="Vent")
        # a swept fin on either side
        slab(grey, rounded([(1.4, k * 1.9), (4.4, k * 1.95), (3.0, k * 2.75), (0.4, k * 2.95)], 0.2), -0.35, 0.1, bev=0.1, name="Fin")
    # claws hold rings of light round the beam
    for a in ((0, 180) if held else (0, 180, 90, 270)):
        c, s = math.cos(math.radians(a)), math.sin(math.radians(a))
        pts = curve([(11.8, c * 0.95, s * 0.95), (13.4, c * 1.62, s * 1.62), (15.2, c * 1.5, s * 1.5), (16.7, c * 0.62, s * 0.62)], 7)
        sweep(white, pts, [0.42, 0.44, 0.34, 0.1], sides=14, squash=0.8, name="Claw")
        sweep(dark, [p + Vector((-0.2, c * -0.18, s * -0.18)) for p in pts[:14]], [0.36, 0.3], sides=12, name="ClawInner")
    for x, r in ((13.0, 1.0), (14.2, 1.02), (15.3, 0.84)):
        ring(hot, (x, 0, 0), r, 0.15, ACROSS, name="LightRing")
    tube(hot, 11.9, 16.2, 0.2, bev=0)
    lathe(hot, [(15.7, 0.02), (16.35, 0.52), (end, 0.02)], sides=6, flat=True, name="Tip")
    if held:
        return
    # icon: grip, a cell of light for a magazine, and a stock with a window
    grip(dark, 2.4, 4.0, 1.35)
    trigger(4.6, -1.95, silver())
    slab(white, rounded([(6.2, -0.9), (8.7, -0.9), (9.3, -4.6), (6.9, -4.9)], 0.35), -0.75, 0.75, "y", bev=0.22, name="Cell")
    slab(core, [(6.95, -1.7), (8.2, -1.7), (8.55, -3.9), (7.35, -4.05)], -0.82, 0.82, "y", bev=0.05, name="CellLight")
    slab(white, rounded([(0.6, 0.85), (0.6, 0.1), (-3.2, -0.1), (-3.6, -3.2), (-5.0, -3.5), (-5.3, 0.9)], 0.4), -0.7, 0.7, "y", bev=0.26, name="Stock")
    slab(white, rounded([(0.4, -0.7), (0.4, -1.4), (-3.8, -3.5), (-4.2, -2.7)], 0.25), -0.6, 0.6, "y", bev=0.2, name="Strut")
    slab(core, [(-0.4, -0.35), (-3.0, -0.45), (-3.3, -2.1)], -0.16, 0.16, "y", bev=0.05, name="Window")
    slab(dark, rounded([(-4.8, 0.95), (-5.5, 0.95), (-5.3, -3.6), (-4.7, -3.5)], 0.2), -0.82, 0.82, "y", bev=0.14, name="ButtPad")


def icicle_dmr(held):
    rng = random.Random(zlib.crc32(b"icicle"))
    shine, navy = silver(), lacquer("#1f3768", rough=0.34)
    pale = lacquer("#ccd6e6", 0.8, 0.3)
    dark = steel("#27324a", 0.4)
    ice = D.icy("M_Icicle", "#0f78c8", "#c8f3ff", 0.34)
    block = W.ice("M_Icicle_Block", "#1b78c6", "#c4f0ff", 0.8)
    lens = glowing("M_Frostbite_Lens", "#0a6fc0", "#38d6ff", "#e6ffff", 2.2)
    end = LENGTH["icicle_dmr"]
    if not held:
        end -= 1.4

    # the receiver: dark blue between silver rails
    slab(pale, rounded([(-0.2, -0.9), (1.0, -1.3), (8.8, -1.3), (9.4, -1.0), (9.4, 1.0), (8.8, 1.3), (1.0, 1.3), (-0.2, 0.9)], 0.25), -1.1, 0.35, bev=0.18, name="Receiver")
    slab(navy, rounded([(0.6, -0.85), (9.0, -0.85), (9.0, 0.85), (0.6, 0.85)], 0.25), 0.3, 0.78, bev=0.14, name="Top")
    for j in range(8):
        box(shine, 1.6 + j * 0.9, 1.95 + j * 0.9, 1.05, 0.74, 0.98, bev=0.05)
    # its scope
    z = 1.62
    tube(shine, 3.4, 7.8, 0.6, z=z)
    tube(navy, 2.5, 3.8, 0.82, z=z, bev=0.14)
    tube(navy, 7.4, 8.4, 0.62, 0.98, z=z)
    tube(navy, 8.35, 9.3, 0.98, z=z, bev=0.12)
    tube(lens, 9.18, 9.36, 1.05, z=z, bev=0.05)
    for x in (4.3, 7.0):
        box(dark, x - 0.26, x + 0.26, 1.5, 0.7, z + 0.1, bev=0.1)
    ball(shine, (5.7, 0, z + 0.55), (0.44, 0.44, 0.3))
    # a snowflake for a guard, leaning forward
    with Group() as flake:
        for j in range(6):
            a = math.radians(60 * j)
            d = Vector((0, math.cos(a), math.sin(a)))
            n = Vector((0, -math.sin(a), math.cos(a)))
            sweep(shine, [d * 0.7, d * 2.75], [0.2, 0.15], sides=12, name="Arm")
            for at, ln in ((1.35, 0.72), (2.0, 0.55)):
                for k in (-1, 1):
                    sweep(shine, [d * at, d * (at + ln * 0.7) + n * k * ln * 0.75], [0.13, 0.09], sides=10, name="Branch")
            ball(shine, d * 2.8, 0.22, seg=12)
        ring(shine, (0, 0, 0), 1.15, 0.24, ACROSS)
    flake.move(Matrix.Translation((9.7, 0, 0)) @ Matrix.Rotation(math.radians(-56 if held else -8), 4, "Y"))
    # the barrel is one long icicle, with younger ones round its root
    n = 40
    prof = []
    for j in range(n + 1):
        t = j / n
        r = 1.02 * (1 - t) ** 0.74 + 0.075 * math.sin(t * 34) * (1 - t) ** 0.6
        prof.append((9.3 + (end - 9.3) * t, max(0.02, r)))
    lathe(ice, prof, sides=20, name="Icicle")
    for j in range(7):
        a = math.tau * (j + 0.25) / 7
        ln = rng.uniform(2.4, 4.6)
        base = Vector((9.6, math.cos(a) * 0.8, math.sin(a) * 0.8))
        D.spike("Young", base, base + Vector((ln, math.cos(a) * ln * 0.1, math.sin(a) * ln * 0.1)), rng.uniform(0.34, 0.5), ice, sides=9)
    for x, r in ((11.2, 1.02), (13.9 if held else 13.0, 0.82)):
        tube(shine, x - 0.2, x + 0.2, r, bev=0.1)
    if held:
        return
    # icon: a frame of silver filled with ice, a block of ice for a magazine
    sweep(shine, curve([(0.6, 0, 0.1), (-3.0, 0, 0.0), (-6.4, 0, -0.1)], 6), 0.42, sides=16)
    sweep(shine, curve([(0.6, 0, -1.2), (-2.6, 0, -2.4), (-6.2, 0, -3.7)], 6), 0.36, sides=16)
    slab(navy, rounded([(-6.0, 0.5), (-7.0, 0.5), (-6.8, -4.3), (-5.8, -4.1)], 0.3), -0.8, 0.8, "y", bev=0.24, name="Butt")
    slab(block, [(-0.6, -0.4), (-5.7, -0.5), (-5.6, -3.2)], -0.3, 0.3, "y", bev=0.1, name="Pane")
    slab(block, rounded([(5.6, -1.0), (8.2, -1.0), (8.5, -4.3), (6.1, -4.3)], 0.3), -0.72, 0.72, "y", bev=0.2, name="IceBlock")
    slab(shine, rounded([(6.0, -4.1), (8.6, -4.1), (8.7, -4.7), (6.0, -4.7)], 0.15), -0.82, 0.82, "y", bev=0.12, name="Base")
    grip(dark, 2.2, 3.9, 1.3)
    trigger(4.2, -1.95, shine)


GUNS = {
    "candycane_smg": candycane_smg,
    "nutcracker": nutcracker,
    "frostbite_rifle": frostbite_rifle,
    "sleighbell": sleighbell,
    "prism_blaster": prism_blaster,
    "icicle_dmr": icicle_dmr,
}

# ------------------------------------------------------------------ pictures


def rim(energy):
    """A cold light from either side, so that dark guns keep their edges."""
    for side in (-1, 1):
        data = bpy.data.lights.new(f"L_Rim_{side}", "SUN")
        data.energy = energy
        data.angle = math.radians(20)
        data.color = (0.7, 0.88, 1.0)
        o = bpy.data.objects.new(f"L_Rim_{side}", data)
        bpy.context.scene.collection.objects.link(o)
        o.rotation_euler = (side * math.radians(62), 0, 0)


def overhead():
    """Light from straight above. What it makes shine is lit from the front instead:
    polished flat tops would only throw a white glare back at the camera."""
    S.top_light(3.1).visible_glossy = False
    data = bpy.data.lights.new("L_Shine", "SUN")
    data.energy = 1.3
    data.angle = math.radians(16)
    data.color = (1.0, 0.98, 0.95)
    o = bpy.data.objects.new("L_Shine", data)
    bpy.context.scene.collection.objects.link(o)
    o.visible_diffuse = False
    o.rotation_euler = Vector((-0.62, -0.42, -0.66)).to_track_quat("-Z", "Y").to_euler()


def bounds():
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    pts = []
    for o in bpy.context.scene.objects:
        if o.type in ("MESH", "CURVE"):
            e = o.evaluated_get(deps)
            pts += [e.matrix_world @ Vector(c) for c in e.bound_box]
    return pts


def shot(name, w, h, unit_px, eye, up, center, samples):
    """One picture: `w` x `h` units round `center`, seen from the direction `eye`."""
    s = bpy.context.scene
    data = bpy.data.cameras.new("CAM")
    data.type = "ORTHO"
    data.ortho_scale = max(w, h)
    data.clip_end = 400
    cam = bpy.data.objects.new("CAM", data)
    s.collection.objects.link(cam)
    d = Vector(eye).normalized()
    x = Vector(up).cross(d).normalized()
    y = d.cross(x)
    cam.matrix_world = Matrix.Translation(Vector(center) + d * 100) @ Matrix((x, y, d)).transposed().to_4x4()
    s.camera = cam
    s.render.resolution_x, s.render.resolution_y = round(w * unit_px), round(h * unit_px)
    s.cycles.samples = 16 if PREVIEW else samples
    s.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


def held_picture(name):
    """From above, the muzzle toward the top; exactly from the hand (x = 0) to the muzzle."""
    S.new_scene(f"{name}-top", samples=64)
    overhead()
    rim(0.7)
    GUNS[name](True)
    length = LENGTH[name]
    shot(f"{name}-top", 13.0, length, 40, (0, 0, 1), (1, 0, 0), (length / 2, 0, 0), 96)


def icon(name):
    S.new_scene(f"{name}-loot", samples=64)
    key = S.key_light(3.3)
    key.rotation_euler = Vector((0.5, 0.62, -0.74)).to_track_quat("-Z", "Y").to_euler()
    rim(0.45)
    GUNS[name](False)
    if not PREVIEW:
        S.save_blend(os.path.join(HERE, "blend", f"gun-{name.replace('_', '-')}.blend"))
    eye, up = Vector((0.3, -1.0, 0.42)).normalized(), Vector((0.14, 0, 1))
    x = up.cross(eye).normalized()
    y = eye.cross(x)
    pts = bounds()
    us, vs = [p.dot(x) for p in pts], [p.dot(y) for p in pts]
    size = max(max(us) - min(us), max(vs) - min(vs)) * 1.02
    center = x * (max(us) + min(us)) / 2 + y * (max(vs) + min(vs)) / 2
    shot(f"{name}-loot", size, size, 620 / size, eye, up, center, 96)


if __name__ == "__main__":
    names = [a for a in ARGS[1:] if not a.startswith("--")] or list(GUNS)
    for gun in names:
        if "--icon" not in ARGS:
            held_picture(gun)
        if "--held" not in ARGS:
            icon(gun)
