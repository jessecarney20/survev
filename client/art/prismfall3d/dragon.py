"""
The Ice Dragon of Prismfall, seen from above.

- dragon-body     neck, trunk and tail in one long strip (the game bends it along the way it flew)
- dragon-head     the head, horns and all
- dragon-wing-0..7  the right wing, eight pictures of one beat (the game mirrors it for the left)
- dragon-glow, dragon-headglow   only what glows on them: veins, eyes, throat
- soft shadows of all of it (made by finish_dragon.py)

    blender -b --factory-startup -P client/art/prismfall3d/dragon.py -- OUT_DIR [names...] [--preview]
    python3 client/art/prismfall3d/finish_dragon.py OUT_DIR

Units are game units, everything points toward +x. The game turns these sprites any
way it likes, so the light comes from straight above (style.top_light). Where the wings
and the head are fixed to the body is DRAGON in shared/defs/gameObjects/dragonDefs.ts,
and has to match SHOULDER_X, NECK_X and TAIL_X here.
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
import lib3d as L  # noqa: E402
import style as S  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["dragon-renders"]
OUT = os.path.abspath(ARGS[0])
PREVIEW = "--preview" in ARGS
ONLY = [a for a in ARGS[1:] if not a.startswith("--")]
os.makedirs(OUT, exist_ok=True)

PPU = 24
WING_FRAMES = 8
# along the body: the tip of the tail, the wings' shoulders and where the head sits
TAIL_X = -20.0
SHOULDER_X = 4.2
NECK_X = 12.0

# how thick it is (half its width) along the body
PROFILE = [
    (-20.0, 0.10), (-17.0, 0.34), (-13.0, 0.62), (-9.0, 0.98), (-6.0, 1.36), (-3.8, 1.78), (-1.6, 2.02),
    (0.6, 1.92), (2.6, 2.22), (4.4, 2.42), (6.0, 2.05), (7.6, 1.45), (9.4, 1.16), (11.0, 1.06), (12.0, 1.02), (12.8, 0.95),
]

NIGHT = "#081630"
DEEP = "#123560"
STEEL = "#2d6f9f"
FROST = "#86cdea"
PALE = "#dcf5ff"
GLOW = "#5ff0ff"


def lerp(a, b, t):
    return a + (b - a) * t


def smooth(t):
    t = max(0.0, min(1.0, t))
    return t * t * (3 - 2 * t)


def width_at(x):
    if x <= PROFILE[0][0]:
        return PROFILE[0][1]
    for (x0, r0), (x1, r1) in zip(PROFILE, PROFILE[1:]):
        if x <= x1:
            t = (x - x0) / (x1 - x0)
            return lerp(r0, r1, t * t * (3 - 2 * t) * 0.5 + t * 0.5)
    return PROFILE[-1][1]


# ------------------------------------------------------------------ surfaces


def hide(name, dark, mid, edge, scale=1.0, rough=0.42, ao=0.9):
    """Dragon hide: dark in the grooves, bright along every edge that catches the light."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.6 * scale
    noise.inputs["Detail"].default_value = 4.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.45, (*S.rgb(dark), 1)
    e[1].position, e[1].color = 0.6, (*S.rgb(edge), 1)
    m = e.new(0.53)
    m.color = (*S.rgb(mid), 1)
    # worn edges are pale, hollows are dark
    mix = nt.nodes.new("ShaderNodeMath")
    mix.operation = "MULTIPLY_ADD"
    mix.inputs[1].default_value = 0.16
    mix.inputs[2].default_value = -0.08
    add = nt.nodes.new("ShaderNodeMath")
    nt.links.new(noise.outputs["Fac"], mix.inputs[0])
    nt.links.new(geo.outputs["Pointiness"], add.inputs[0])
    nt.links.new(mix.outputs[0], add.inputs[1])
    nt.links.new(add.outputs[0], ramp.inputs["Fac"])
    occ = nt.nodes.new("ShaderNodeAmbientOcclusion")
    occ.inputs["Distance"].default_value = 0.5
    occ.samples = 8
    mul = nt.nodes.new("ShaderNodeMixRGB")
    mul.blend_type = "MULTIPLY"
    mul.inputs["Fac"].default_value = ao
    nt.links.new(ramp.outputs["Color"], mul.inputs["Color1"])
    nt.links.new(occ.outputs["Color"], mul.inputs["Color2"])
    nt.links.new(mul.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = 0.35
    b.inputs["Coat Roughness"].default_value = 0.25
    mat.diffuse_color = (*S.rgb(mid), 1)
    return mat


def icy(name, deep, pale, glow=0.12):
    """Horns and spikes: deep blue at the root, nearly white at the tip (vertex colour "t")."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    at = nt.nodes.new("ShaderNodeVertexColor")
    at.layer_name = "t"
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*S.rgb(deep), 1)
    ramp.color_ramp.elements[1].color = (*S.rgb(pale), 1)
    ramp.color_ramp.elements[1].position = 0.8
    nt.links.new(at.outputs["Color"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = glow
    b.inputs["Roughness"].default_value = 0.18
    b.inputs["Coat Weight"].default_value = 0.8
    mat.diffuse_color = (*S.rgb(pale), 1)
    return mat


def glowing(name, strength=2.4):
    mat = S.mat_flat(name, GLOW, strength)
    mat["glows"] = True
    return mat


def membrane(name):
    """Wing skin: deep violet-blue by the bones, aurora green and ice toward the edge, with veins."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    at = nt.nodes.new("ShaderNodeVertexColor")
    at.layer_name = "t"  # r: how far out along the ribs, g: across, between two ribs
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(at.outputs["Color"], sep.inputs["Color"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.0, (*S.rgb("#101d45"), 1)
    e[1].position, e[1].color = 1.0, (*S.rgb("#0b2f5c"), 1)
    for p, c in ((0.3, "#2a2f86"), (0.5, "#3560b4"), (0.7, "#2f9fce"), (0.86, "#58dcea"), (0.93, "#2b8fc0")):
        x = e.new(p)
        x.color = (*S.rgb(c), 1)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    wob = nt.nodes.new("ShaderNodeTexNoise")
    wob.inputs["Scale"].default_value = 0.55
    wob.inputs["Detail"].default_value = 3.0
    nt.links.new(coord.outputs["Object"], wob.inputs["Vector"])
    shift = nt.nodes.new("ShaderNodeMath")
    shift.operation = "MULTIPLY_ADD"
    shift.inputs[1].default_value = 0.34
    shift.inputs[2].default_value = -0.17
    nt.links.new(wob.outputs["Fac"], shift.inputs[0])
    calm = nt.nodes.new("ShaderNodeMapRange")
    calm.inputs["From Min"].default_value = 0.55
    calm.inputs["From Max"].default_value = 0.92
    calm.inputs["To Min"].default_value = 1.0
    calm.inputs["To Max"].default_value = 0.0
    nt.links.new(sep.outputs["Red"], calm.inputs["Value"])
    less = nt.nodes.new("ShaderNodeMath")
    less.operation = "MULTIPLY"
    nt.links.new(shift.outputs[0], less.inputs[0])
    nt.links.new(calm.outputs["Result"], less.inputs[1])
    plus = nt.nodes.new("ShaderNodeMath")
    nt.links.new(sep.outputs["Red"], plus.inputs[0])
    nt.links.new(less.outputs[0], plus.inputs[1])
    nt.links.new(plus.outputs[0], ramp.inputs["Fac"])
    # veins: thin lines of a cell pattern
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 1.0
    bent = nt.nodes.new("ShaderNodeMixRGB")
    bent.blend_type = "ADD"
    bent.inputs["Fac"].default_value = 1.0
    crook = nt.nodes.new("ShaderNodeTexNoise")
    crook.inputs["Scale"].default_value = 1.3
    crook.inputs["Detail"].default_value = 3.0
    nt.links.new(coord.outputs["Object"], crook.inputs["Vector"])
    nt.links.new(coord.outputs["Object"], bent.inputs["Color1"])
    nt.links.new(crook.outputs["Color"], bent.inputs["Color2"])
    nt.links.new(bent.outputs["Color"], vor.inputs["Vector"])
    line = nt.nodes.new("ShaderNodeMapRange")
    line.inputs["From Min"].default_value = 0.0
    line.inputs["From Max"].default_value = 0.045
    line.inputs["To Min"].default_value = 0.3
    line.inputs["To Max"].default_value = 0.0
    nt.links.new(vor.outputs["Distance"], line.inputs["Value"])
    vein = nt.nodes.new("ShaderNodeMixRGB")
    vein.inputs["Color2"].default_value = (*S.rgb("#8fe9ff"), 1)
    nt.links.new(line.outputs["Result"], vein.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], vein.inputs["Color1"])
    nt.links.new(vein.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(vein.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = 0.1
    b.inputs["Roughness"].default_value = 0.38
    b.inputs["Coat Weight"].default_value = 0.4
    b.inputs["Coat Roughness"].default_value = 0.3
    mat.diffuse_color = (*S.rgb("#3a7fc4"), 1)
    return mat


# ------------------------------------------------------------------ shapes


def mesh_object(name, verts, faces, mat, colors=None, flat=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    if colors:
        layer = me.color_attributes.new("t", "FLOAT_COLOR", "POINT")
        for i, c in enumerate(colors):
            layer.data[i].color = c if isinstance(c, tuple) else (c, c, c, 1)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    me.materials.append(mat)
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = not flat
    return o


def spike(name, base, tip, radius, mat, sides=6, bend=(0, 0, 0), steps=7, flat=1.0, sharp=1.0):
    """A horn: from `base` to `tip`, bowed by `bend`, `flat` squashes it sideways."""
    a, b, k = Vector(base), Vector(tip), Vector(bend)
    verts, faces, cols = [], [], []
    prev = None
    for i in range(steps + 1):
        t = i / steps
        c = a.lerp(b, t) + k * math.sin(math.pi * t)
        d = (b - a) / steps + k * (math.pi / steps) * math.cos(math.pi * t)
        d.normalize()
        side = d.cross(Vector((0, 0, 1)))
        if side.length < 1e-3:
            side = Vector((0, 1, 0))
        side.normalize()
        up = side.cross(d).normalized()
        r = radius * (1 - t) ** sharp
        ring = []
        for s in range(sides):
            q = math.tau * s / sides
            v = c + side * math.cos(q) * r * flat + up * math.sin(q) * r
            ring.append(len(verts))
            verts.append(v)
            cols.append(t)
        if prev:
            for s in range(sides):
                faces.append((prev[s], prev[(s + 1) % sides], ring[(s + 1) % sides], ring[s]))
        prev = ring
    faces.append(tuple(range(sides)))
    return mesh_object(name, verts, faces, mat, cols)


def scale_mesh():
    """One scale: a shield with a ridge, its point toward -x."""
    me = bpy.data.meshes.get("scale")
    if me:
        return me
    verts, faces = [], []
    nx, ny = 8, 6
    for i in range(nx + 1):
        t = i / nx  # 0 at the root, 1 at the point
        w = 0.52 * math.sin(math.pi * min(1.0, 0.02 + 0.98 * t ** 0.62)) ** 0.62
        for j in range(ny + 1):
            v = -1 + 2 * j / ny
            z = (0.17 * (1 - v * v) + 0.1 * max(0.0, 1 - abs(v) * 2.2) * smooth(t * 1.4)) * smooth(t * 5) + 0.16 * t
            verts.append((0.55 - 1.2 * t, w * v, z))
    for i in range(nx):
        for j in range(ny):
            a = i * (ny + 1) + j
            faces.append((a, a + 1, a + ny + 2, a + ny + 1))
    me = bpy.data.meshes.new("scale")
    me.from_pydata(verts, [], faces)
    for p in me.polygons:
        p.use_smooth = True
    return me


def put_scale(x, y, z, normal, size, mat, stretch=1.0, back=Vector((-1, 0, 0))):
    me = scale_mesh()
    key = "scale_" + mat.name
    m = bpy.data.meshes.get(key)
    if not m:
        m = me.copy()
        m.name = key
        m.materials.append(mat)
    o = bpy.data.objects.new("Scale", m)
    bpy.context.scene.collection.objects.link(o)
    n = normal.normalized()
    t = (-back - n * (-back).dot(n)).normalized()
    s = n.cross(t).normalized()
    rot = Matrix((t, s, n)).transposed().to_4x4()
    o.matrix_world = Matrix.Translation((x, y, z)) @ rot @ Matrix.Diagonal((size * stretch, size, size, 1))
    return o


# ------------------------------------------------------------------ neck, trunk and tail


def body():
    rng = random.Random(7)
    under = hide("M_Dragon_Under", "#050f22", "#0f2b4d", STEEL)
    plates = hide("M_Dragon_Scales", NIGHT, "#17467a", FROST)
    dark = hide("M_Dragon_ScalesDark", "#060f24", "#10335d", "#58a8d0")
    pale = hide("M_Dragon_ScalesPale", "#1c4f7c", "#5aaed4", PALE, rough=0.35)
    horn = icy("M_Dragon_Spikes", "#2f86b4", "#f3fdff", 0.16)
    vein = glowing("M_Dragon_Vein", 2.0)

    # the body itself, a tube a little flatter than round
    verts, faces = [], []
    n, m = 150, 28
    for i in range(n + 1):
        x = lerp(TAIL_X, PROFILE[-1][0], i / n)
        r = width_at(x)
        for j in range(m):
            a = math.tau * j / m
            verts.append((x, math.cos(a) * r, 2.6 + math.sin(a) * r * 0.8))
    for i in range(n):
        for j in range(m):
            a, b = i * m + j, i * m + (j + 1) % m
            faces.append((a, b, b + m, a + m))
    faces.append(tuple(range(m)))
    faces.append(tuple(n * m + j for j in range(m)))
    mesh_object("Trunk", verts, faces, under)

    # muscles: shoulders, haunches and the folded hind legs
    def ball(name, loc, scale, mat, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=36, ring_count=18, radius=1, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.name = name
        o.scale = scale
        o.data.materials.append(mat)
        S.shade_smooth(o)
        return o

    for side in (-1, 1):
        ball(f"Shoulder_{side}", (SHOULDER_X + 0.1, side * 1.85, 3.3), (1.75, 0.95, 0.85), dark, rot=(0, 0, side * 0.25))
        ball(f"Haunch_{side}", (-2.6, side * 1.75, 2.7), (1.75, 0.85, 0.95), dark, rot=(0, 0, side * -0.2))
        ball(f"Shin_{side}", (-4.6, side * 2.3, 2.3), (1.35, 0.42, 0.45), under, rot=(0, 0, side * -0.12))
        for k, y in enumerate((-0.32, 0.0, 0.32)):
            spike(f"Claw_{side}_{k}", (-5.8, side * (2.4 + y), 2.35), (-7.2, side * (2.42 + y * 1.6), 2.2), 0.17, horn, sides=6, bend=(0, 0, 0.12))

    # rows of overlapping scales, from the tail forward so that each covers the root of the one before
    x = TAIL_X + 1.4
    row = 0
    while x < NECK_X + 0.3:
        r = width_at(x)
        step = 0.3 + 0.24 * r
        count = 7 if r > 0.5 else 5
        size = r * (0.62 if count == 7 else 0.86) + 0.12
        for j in range(count):
            # the odd rows sit between the even ones
            u = (j - (count - 1) / 2 + (0.5 if row % 2 else 0)) / (count / 2)
            if abs(u) > 1.04:
                continue
            a = math.pi / 2 - u * 1.42
            nrm = Vector((0, math.cos(a) * 0.8, math.sin(a)))
            mat = pale if abs(u) > 0.92 and rng.random() < 0.8 else (dark if rng.random() < 0.3 else plates)
            put_scale(x, math.cos(a) * r, 2.6 + math.sin(a) * r * 0.8, nrm, size * rng.uniform(0.94, 1.08), mat, stretch=1.25)
        x += step
        row += 1

    # cracks of cold light down both sides of the spine: a jagged main one, small ones off it
    def crack(name, pts, w):
        vs, fs = [], []
        n = len(pts)
        for i, p in enumerate(pts):
            d = (Vector(pts[min(n - 1, i + 1)]) - Vector(pts[max(0, i - 1)])).normalized()
            q = Vector((-d.y, d.x, 0)) * w * (math.sin(math.pi * (0.06 + 0.88 * i / (n - 1))) ** 0.7)
            vs += [Vector(p) + q, Vector(p) - q]
        for i in range(n - 1):
            fs.append((2 * i, 2 * i + 1, 2 * i + 3, 2 * i + 2))
        mesh_object(name, vs, fs, vein)

    def on_back(x, u, lift=0.4):
        r = width_at(x)
        a = math.pi / 2 - u
        return (x, math.cos(a) * r * 1.02, 2.6 + math.sin(a) * r * 0.8 + lift * r + 0.12)

    for side in (-1, 1):
        x = -15.5
        while x < 10.4:
            r = width_at(x)
            ln = 0.75 + 0.55 * r
            u = 0.6 + rng.uniform(-0.07, 0.07)
            pts = [on_back(x + ln * i / 6, side * (u + (0.13 if i % 2 else -0.1) * rng.uniform(0.5, 1.2))) for i in range(7)]
            crack("Vein", pts, 0.028 + 0.03 * r)
            for i in (2, 4):
                q = pts[i]
                out = [q, on_back(q[0] - 0.18 * r - 0.08, side * (u + 0.26)), on_back(q[0] - 0.4 * r - 0.1, side * (u + 0.42))]
                crack("VeinTwig", out, 0.018 + 0.018 * r)
            x += ln * 1.22

    # the ridge: blades of ice down the middle, tallest over the shoulders
    x = TAIL_X + 1.0
    while x < NECK_X - 0.2:
        r = width_at(x)
        tall = 0.55 + 0.75 * r + 0.55 * math.exp(-((x - 4.5) / 3.2) ** 2)
        top = 2.6 + r * 0.8
        spike("Blade", (x + 0.35, 0, top - 0.1), (x - tall * 1.15, rng.uniform(-0.06, 0.06), top + tall * 0.95), 0.2 + 0.13 * r, horn, sides=4, bend=(0.12, 0, 0.16), flat=0.62)
        x += 0.62 + 0.36 * r
    # and shorter ones along the shoulders and hips
    for side in (-1, 1):
        for x, y, s in ((5.6, 1.25, 1.0), (4.2, 1.6, 1.25), (2.7, 1.5, 1.0), (1.2, 1.2, 0.8), (-0.8, 1.3, 0.85), (-2.2, 1.45, 1.0), (-3.6, 1.2, 0.8)):
            spike("SideSpike", (x, side * y, 3.9), (x - 1.5 * s, side * (y + 0.72 * s), 4.3 + 0.5 * s), 0.26 * s, horn, sides=5, bend=(0.1, side * 0.12, 0.2))

    # the end of the tail: a fan of crystal blades
    for ang, ln, w in ((0.0, 2.3, 0.3), (0.42, 2.0, 0.26), (-0.42, 2.0, 0.26), (0.86, 1.45, 0.22), (-0.86, 1.45, 0.22)):
        x0 = TAIL_X + 1.9
        spike("TailBlade", (x0, 0, 2.66), (x0 - math.cos(ang) * ln, math.sin(ang) * ln, 2.7), w, horn, sides=4, flat=1.35)


# ------------------------------------------------------------------ the head


def head():
    rng = random.Random(3)
    plates = hide("M_Dragon_Scales", NIGHT, "#17467a", FROST)
    dark = hide("M_Dragon_ScalesDark", "#060f24", "#10335d", "#58a8d0")
    pale = hide("M_Dragon_ScalesPale", "#1c4f7c", "#5aaed4", PALE, rough=0.35)
    horn = icy("M_Dragon_Spikes", "#2f86b4", "#f3fdff", 0.16)
    tooth = S.mat_paint("M_Dragon_Tooth", "#f2fbff", rough=0.3, coat=0.5)
    eye = glowing("M_Dragon_Eye", 3.2)
    throat = glowing("M_Dragon_Throat", 1.6)

    # sections along the skull: x, half width, height of the top, half height
    sections = [
        (-2.3, 0.3, 2.75, 0.3), (-1.8, 0.72, 3.0, 0.62), (-1.1, 0.95, 3.25, 0.82), (-0.3, 1.18, 3.55, 0.95), (0.5, 1.42, 3.75, 1.0), (1.2, 1.36, 3.72, 0.95), (1.9, 1.02, 3.45, 0.8),
        (2.7, 0.78, 3.2, 0.68), (3.5, 0.72, 3.08, 0.6), (4.1, 0.7, 3.02, 0.55), (4.55, 0.5, 2.85, 0.42), (4.78, 0.22, 2.7, 0.25),
    ]
    dense = []
    for (a, b) in zip(sections, sections[1:]):
        for i in range(4):
            t = i / 4
            dense.append(tuple(lerp(p, q, t * 0.5 + smooth(t) * 0.5) for p, q in zip(a, b)))
    dense.append(sections[-1])
    verts, faces = [], []
    m = 32
    for x, w, top, h in dense:
        for j in range(m):
            a = math.tau * j / m
            c, s = math.cos(a), math.sin(a)
            verts.append((x, math.copysign(abs(c) ** 0.86, c) * w, top - h + math.copysign(abs(s) ** 0.9, s) * h))
    for i in range(len(dense) - 1):
        for j in range(m):
            a, b = i * m + j, i * m + (j + 1) % m
            faces.append((a, b, b + m, a + m))
    faces.append(tuple(range(m)))
    faces.append(tuple((len(dense) - 1) * m + j for j in range(m)))
    mesh_object("Skull", verts, faces, plates)

    # the lower jaw sticks out a little all round, dropped open, with the cold light of the throat between
    jaw = []
    for i in range(41):
        a = -math.pi / 2 + math.pi * i / 40
        jaw.append((2.6 + math.cos(a) * 2.35, math.sin(a) * 0.96))
    jaw += [(0.2, 1.3), (0.2, -1.3)]
    vs = [(x, y, 1.9) for x, y in jaw] + [(x * 0.99, y * 0.95, 2.3) for x, y in jaw]
    k = len(jaw)
    mesh_object("Jaw", vs, [tuple(range(k)), tuple(range(k, 2 * k))] + [(i, (i + 1) % k, k + (i + 1) % k, k + i) for i in range(k)], dark)
    vs = [(2.6 + (x - 2.6) * 0.9, y * 0.88, 2.34) for x, y in jaw]
    mesh_object("Throat", vs, [tuple(range(k))], throat)
    for side in (-1, 1):
        for x, ln in ((4.35, 0.5), (3.85, 0.34), (3.3, 0.38), (2.75, 0.3), (2.2, 0.34)):
            y = 0.8 if x < 3.9 else 0.62
            spike("Fang", (x, side * y * 0.98, 2.6), (x + 0.1, side * (y + ln * 0.62), 2.45), 0.13, tooth, sides=6)

    def ball(name, loc, scale, mat, rot=(0, 0, 0)):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=30, ring_count=16, radius=1, location=loc, rotation=rot)
        o = bpy.context.active_object
        o.name = name
        o.scale = scale
        o.data.materials.append(mat)
        S.shade_smooth(o)
        return o

    for side in (-1, 1):
        # brows, with the eyes burning out from under them
        ball(f"Eye_{side}", (1.8, side * 0.98, 3.4), (0.34, 0.15, 0.17), eye, rot=(0, 0, side * -0.42))
        ball(f"Pupil_{side}", (1.84, side * 1.04, 3.5), (0.07, 0.12, 0.1), S.mat_paint("M_Dragon_Nostril", "#04101f", rough=0.8), rot=(0, 0, side * -0.42))
        ball(f"Brow_{side}", (1.5, side * 0.8, 3.76), (0.86, 0.27, 0.27), dark, rot=(0, 0.1, side * -0.42))
        spike(f"BrowHorn_{side}", (1.0, side * 1.02, 3.8), (-0.6, side * 1.75, 4.35), 0.2, horn, sides=6, bend=(0.1, side * 0.15, 0.1))
        # nostrils
        ball(f"Nostril_{side}", (4.22, side * 0.3, 3.02), (0.2, 0.1, 0.1), S.mat_paint("M_Dragon_Nostril", "#04101f", rough=0.8), rot=(0, 0, side * 0.5))
        # the great horns, back and out in a long bow
        spike(f"Horn_{side}", (0.2, side * 0.72, 3.9), (-4.6, side * 2.05, 5.0), 0.4, horn, sides=8, bend=(0, side * 0.72, 0.5), steps=14, sharp=0.8)
        for x, y, ln in ((0.35, 1.38, 1.25), (-0.35, 1.25, 1.5), (1.05, 1.36, 0.85)):
            spike("Cheek", (x, side * y, 3.0), (x - ln, side * (y + ln * 0.55), 3.0), 0.19, horn, sides=6, bend=(0, side * 0.1, 0))
        # plates on the snout
        for x, y, s in ((2.35, 0.36, 0.62), (3.0, 0.32, 0.56), (3.6, 0.28, 0.5)):
            put_scale(x, side * y, 3.18 + (3.0 - x) * 0.12 + 0.12, Vector((0.1, side * 0.5, 1)), s, pale if x > 3.3 else plates, stretch=1.2)
    for x, s in ((0.1, 0.95), (0.8, 0.9), (1.5, 0.8), (2.1, 0.66)):
        put_scale(x, 0, 3.72 - max(0, x - 1.0) * 0.32, Vector((max(0, x - 0.8) * 0.4, 0, 1)), s, plates, stretch=1.15)
        for side in (-1, 1):
            put_scale(x - 0.35, side * 0.55, 3.66 - max(0, x - 1.0) * 0.32, Vector((max(0, x - 0.8) * 0.3, side * 0.45, 1)), s * 0.85, dark, stretch=1.15)
    for x, w, z in ((-0.75, 0.95, 3.5), (-1.45, 0.85, 3.2), (-2.0, 0.55, 2.95)):
        for j in range(-2, 3):
            put_scale(x + abs(j) * 0.1, j * w * 0.44, z - abs(j) * 0.16, Vector((-0.12, j * 0.32, 1)), 0.85 - 0.06 * abs(j), pale if abs(j) == 2 else (dark if (j + round(x * 3)) % 2 else plates), stretch=1.25)
    for x, t in ((-0.9, 0.9), (-0.1, 1.1), (0.7, 0.85)):
        spike("Crest", (x + 0.3, 0, 3.6), (x - t * 1.2, 0, 3.8 + t), 0.24, horn, sides=4, bend=(0.1, 0, 0.15), flat=0.6)
    _ = rng


# ------------------------------------------------------------------ a wing

# the ribs, from the shoulder, when the wing is spread flat: x along the body, y out
ARM = [(0.0, 0.0), (-1.9, 5.0), (2.0, 9.6)]
FINGERS = [(-1.4, 20.0), (-7.4, 17.4), (-10.6, 12.6)]
ELBOW_FINGER = (-10.2, 7.0)
FLANK = [(0.0, 0.0), (-3.6, 0.35), (-8.2, 0.5)]


def beat(phase):
    """how a wing bends at this moment: the angle at the shoulder, and how much more at the tip"""
    a = math.tau * phase
    up = math.sin(a)
    # the tip lags behind the arm
    lag = math.sin(a - 1.15)
    root = math.radians(6 + 34 * up)
    tip = math.radians(4 + 40 * lag)
    # the wing folds a little on its way up
    fold = 0.5 - 0.5 * math.cos(a + 0.35)
    fold = max(0.0, math.cos(a)) * 0.16
    return root, tip, fold, fold


def bender(phase):
    root, tip, fold, _ = beat(phase)
    span = 20.0
    steps = 60
    ys, zs = [0.0], [0.0]
    for i in range(steps):
        s = (i + 0.5) / steps
        a = lerp(root, tip, smooth(s * 1.1))
        ys.append(ys[-1] + math.cos(a) * span / steps)
        zs.append(zs[-1] + math.sin(a) * span / steps)

    def bend(x, y, z=0.0):
        t = max(0.0, y) / span * steps
        i = min(steps - 1, int(t))
        f = t - i
        yy, zz = lerp(ys[i], ys[i + 1], f), lerp(zs[i], zs[i + 1], f)
        a = lerp(root, tip, smooth(max(0.0, y) / span * 1.1))
        if y < 0:
            yy, zz = y, 0.0
        # folding: everything comes in a little and sweeps back
        yy *= 1 - fold * 0.8
        x = x - fold * max(0.0, y) * 0.42
        return Vector((x, yy - math.sin(a) * z, 8.0 + zz + math.cos(a) * z))

    return bend


def along(pts, t):
    """a point at `t` (0..1) of the length of a polyline, rounded at its corners"""
    d = [0.0]
    for a, b in zip(pts, pts[1:]):
        d.append(d[-1] + math.dist(a, b))
    want = t * d[-1]
    for i in range(len(pts) - 1):
        if want <= d[i + 1] + 1e-9:
            f = (want - d[i]) / max(1e-6, d[i + 1] - d[i])
            return tuple(lerp(p, q, f) for p, q in zip(pts[i], pts[i + 1]))
    return pts[-1]


def curved(a, b, bow, n=16):
    """from a to b, bowed forward"""
    out = []
    for i in range(n + 1):
        t = i / n
        out.append((lerp(a[0], b[0], t) + bow * math.sin(math.pi * t), lerp(a[1], b[1], t)))
    return out


def wing(phase):
    bend = bender(phase)
    skin = membrane("M_Dragon_Wing")
    bone = hide("M_Dragon_Bone", "#0b1c38", "#1f5588", FROST, rough=0.35)
    horn = icy("M_Dragon_Spikes", "#2f86b4", "#f3fdff", 0.16)

    shoulder, elbow, wrist = ARM
    upper = curved(shoulder, elbow, 0.35)
    fore = curved(elbow, wrist, 0.5)
    fingers = [curved(wrist, tip, bow, 22) for tip, bow in zip(FINGERS, (1.5, 1.2, 0.7))]
    last = curved(elbow, ELBOW_FINGER, 0.4, 18)
    flank = FLANK

    def patch(name, rib_a, rib_b, scallop, sag, near, far):
        """skin between two ribs; `near`/`far`: how far out (0..1, for the colour) it starts and ends"""
        nu, nv = 26, 14
        verts, cols, faces = [], [], []
        for i in range(nu + 1):
            for j in range(nv + 1):
                v = j / nv
                u = i / nu * (1 - scallop * math.sin(math.pi * v) ** 0.9)
                pa, pb = along(rib_a, u), along(rib_b, u)
                x, y = lerp(pa[0], pb[0], v), lerp(pa[1], pb[1], v)
                z = -sag * math.sin(math.pi * v) * smooth(u * 1.3)
                verts.append(bend(x, y, z))
                e = i / nu
                cols.append((lerp(near, far, e), v, e, 1.0))
        for i in range(nu):
            for j in range(nv):
                a = i * (nv + 1) + j
                faces.append((a, a + 1, a + nv + 2, a + nv + 1))
        mesh_object(name, verts, faces, skin, cols)

    patch("Skin_0", fingers[0], fingers[1], 0.24, 0.8, 0.12, 1.0)
    patch("Skin_1", fingers[1], fingers[2], 0.22, 0.7, 0.12, 1.0)
    patch("Skin_2", fore[:] + fingers[2][1:], last, 0.2, 0.75, 0.0, 1.0)
    patch("Skin_3", upper[:] + last[1:], flank, 0.16, 0.6, 0.0, 1.0)
    # the little sail in front of the arm
    patch("Skin_4", [shoulder, (0.4, 4.4), (2.0, 9.6)], upper[:] + fore[1:], 0.0, 0.15, 0.1, 0.35)

    def rib(name, pts, r0, r1, mat=bone, lift=0.16):
        n = len(pts)
        ring = 10
        vs, fs = [], []
        ps = [bend(x, y, lift) for x, y in pts]
        for i, p in enumerate(ps):
            d = (ps[min(n - 1, i + 1)] - ps[max(0, i - 1)]).normalized()
            s = d.cross(Vector((0, 0, 1))).normalized()
            q = s.cross(d).normalized()
            r = lerp(r0, r1, i / (n - 1))
            for k in range(ring):
                a = math.tau * k / ring
                vs.append(p + s * math.cos(a) * r + q * math.sin(a) * r)
        for i in range(n - 1):
            for k in range(ring):
                a, b = i * ring + k, i * ring + (k + 1) % ring
                fs.append((a, b, b + ring, a + ring))
        fs.append(tuple(range(ring)))
        fs.append(tuple((n - 1) * ring + k for k in range(ring)))
        mesh_object(name, vs, fs, mat)

    rib("Upper", upper, 0.72, 0.5)
    rib("Fore", fore, 0.5, 0.4)
    for i, (f, r) in enumerate(zip(fingers, (0.3, 0.26, 0.24))):
        rib(f"Finger_{i}", f, r, 0.05)
    rib("Finger_3", last, 0.26, 0.05)
    # a hooked claw at the wrist, small ones at the elbow and at the tips
    def claw(at, to, r, bow=0.3):
        a, b = bend(*at, 0.3), bend(*to, 0.5)
        spike("WingClaw", a, b, r, horn, sides=7, bend=(bow, 0, 0.3))

    claw(wrist, (4.9, 10.6), 0.34)
    claw((wrist[0] + 0.2, wrist[1] - 0.7), (3.9, 8.9), 0.22)
    claw(elbow, (-0.6, 4.2), 0.2)
    for tip in FINGERS:
        claw((tip[0] + 0.15, tip[1] - 0.2), (tip[0] - 0.9, tip[1] + 0.35), 0.1, 0.0)
    # scales along the arm
    rng = random.Random(11)
    plates = hide("M_Dragon_Scales", NIGHT, "#17467a", FROST)
    for pts, r in ((upper, 0.62), (fore, 0.46)):
        for i in range(1, len(pts) - 1, 2):
            p, q = bend(*pts[i], 0.16 + r * 0.72), bend(*pts[i + 1], 0.16 + r * 0.72)
            back = (p - q).normalized()
            put_scale(p.x, p.y, p.z, Vector((0, 0, 1)), r * 1.7 * rng.uniform(0.92, 1.08), plates, stretch=1.15, back=back)


# ------------------------------------------------------------------ rendering


def scene(name, size, center=(0.0, 0.0), samples=56):
    s = S.new_scene(name, samples=14 if PREVIEW else samples)
    S.game_camera("CAM", size, PPU, center)
    S.top_light()
    # a cool rim from both sides, so that the flanks do not go black
    for side in (-1, 1):
        data = bpy.data.lights.new(f"L_Rim_{side}", "SUN")
        data.energy = 0.7
        data.angle = math.radians(20)
        data.color = (0.62, 0.86, 1.0)
        o = bpy.data.objects.new(f"L_Rim_{side}", data)
        s.collection.objects.link(o)
        o.rotation_euler = (side * math.radians(64), 0, 0)
    return s


def shoot(name):
    s = bpy.context.scene
    s.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


def only_glow():
    """everything black except what glows"""
    for m in bpy.data.materials:
        if m.get("glows") or not m.use_nodes:
            continue
        nt = m.node_tree
        out = next(n for n in nt.nodes if n.type == "OUTPUT_MATERIAL")
        em = nt.nodes.new("ShaderNodeEmission")
        em.inputs["Color"].default_value = (0, 0, 0, 1)
        nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    bpy.context.scene.cycles.samples = 24


def wanted(name):
    return not ONLY or any(name.startswith(o) or o.startswith(name) for o in ONLY)


def keep(name):
    if not PREVIEW:
        bpy.context.view_layer.update()
        S.save_blend(os.path.join(HERE, "blend", f"{name}.blend"))


BODY_SIZE = (34.0, 8.0)
BODY_AT = ((TAIL_X - 0.6 + PROFILE[-1][0] + 0.6) / 2, 0.0)
HEAD_SIZE = (11.0, 7.2)
HEAD_AT = (0.2, 0.0)
WING_SIZE = (18.0, 22.4)
WING_AT = (-3.4, 10.3)

if __name__ == "__main__":
    if wanted("dragon-body"):
        scene("dragon-body", BODY_SIZE, BODY_AT)
        body()
        keep("dragon-body")
        shoot("dragon-body")
        only_glow()
        shoot("dragon-body-glow")
    if wanted("dragon-head"):
        scene("dragon-head", HEAD_SIZE, HEAD_AT)
        head()
        keep("dragon-head")
        shoot("dragon-head")
        only_glow()
        shoot("dragon-head-glow")
    if wanted("dragon-wing"):
        for k in range(WING_FRAMES):
            if ONLY and f"dragon-wing-{k}" not in ONLY and "dragon-wing" not in ONLY:
                continue
            scene(f"dragon-wing-{k}", WING_SIZE, WING_AT)
            wing(k / WING_FRAMES)
            if k == 0:
                keep("dragon-wing")
            shoot(f"dragon-wing-{k}")
