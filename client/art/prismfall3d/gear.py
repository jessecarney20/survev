"""
Everything you wear, use, collect or throw, modelled with the parts of the gun kits
(guns.py, arsenal.py):

- helmets, vests and backpacks: their icons, and how they look on a player from above
- ammo, bandages, medkits, soda and pills, scopes: icons
- grenades and other things to throw: icons, and the pictures of the thing in the hand and in
  the air (they lie exactly where the stock pictures had them, so no offset has to change)

    blender -b --factory-startup -P client/art/prismfall3d/gear.py -- OUT_DIR [names] [--preview]
    python3 client/art/prismfall3d/finish_gear.py OUT_DIR

Units: ten are one game unit (a player's body has a radius of ten). Things stand on z = 0 or float
round it; the viewer of an icon stands at -y, a little to the right and above. What is worn faces
+x. What is thrown is drawn in the frame of its stock picture: ten pixels are one unit.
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
import arsenal as A  # noqa: E402
import dragon as D  # noqa: E402
import guns as K  # noqa: E402
import style as S  # noqa: E402

Group = K.Group
tube, ball, box, ring, lathe, slab, rounded, curve, arc, sweep = (
    K.tube, K.ball, K.box, K.ring, K.lathe, K.slab, K.rounded, K.curve, K.arc, K.sweep)
boxes, plate = A.boxes, A.plate
lacquer = K.lacquer

GOLD = "#f5b73c"
INK = "#1b1e25"

# ------------------------------------------------------------------ surfaces


def fabric(color, rough=0.82):
    """Woven stuff: matt, with a soft light edge."""
    name = f"M_Fabric{color}"
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = S.mat_paint(name, color, rough=rough, spec=0.25)
    b = mat.node_tree.nodes["Principled BSDF"]
    b.inputs["Sheen Weight"].default_value = 0.35
    b.inputs["Sheen Roughness"].default_value = 0.4
    nt = mat.node_tree
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 3.2
    noise.inputs["Detail"].default_value = 3.0
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.25
    bump.inputs["Distance"].default_value = 0.12
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return mat


def mottled(name, a, b_, c, scale=0.6, rough=0.55, metal=0.0, coat=0.1, sharp=0.0):
    """Three colours running into each other: potato skin, stone, rust.
    sharp = 0 is soft, 1 has hard borders."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat, nt, b = K._nodes(name)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Distortion"].default_value = 0.6
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    k = 0.16 * (1 - sharp)
    ramp = K._ramp(nt, [(0.5 - k - 0.02, a), (0.5, b_), (0.5 + k + 0.02, c)])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    return mat


def webbing(color="#2c3038"):
    return S.mat_paint(f"M_Web{color}", color, rough=0.7, spec=0.3)


def chrome():
    return K.silver()


def glass(name, deep, mid, pale, light=0.7):
    return K.glowing(f"M_Glass_{name}", deep, mid, pale, light, scale=0.5)


# ------------------------------------------------------------------ parts


def turned(mat, profile, x=0.0, y=0.0, sides=56, squash=(1.0, 1.0), flat=False, name="Turned"):
    """A body turned round the vertical from (z, radius) pairs; squash = its width in x and y."""
    o = lathe(mat, profile, sides=sides, squash=(squash[1], squash[0]), flat=flat, name=name)
    o.matrix_world = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Y")
    return o


def dome(mat, r, h, z=0.0, skirt=0.0, flare=0.0, squash=(1.0, 0.9), name="Dome"):
    """Half an egg, with a skirt below that is `flare` wider than the rest."""
    prof = []
    if skirt:
        prof += [(z - skirt, r + flare), (z - skirt * 0.9, r + flare * 0.96), (z - skirt * 0.5, r + flare * 0.3)]
    prof += [(z + h * math.sin(t), max(r * math.cos(t), 0.01)) for t in (math.pi / 2 * i / 16 for i in range(17))]
    return turned(mat, prof, squash=squash, name=name)


def cut(o, *cutters, mat=None):
    """Takes the cutters out of a part; the walls of the hole get `mat`."""
    if mat is not None:
        if o.type == "CURVE":
            raise ValueError("cut needs a mesh")
        o.data.materials.append(mat)
    for c in cutters:
        if mat is not None:
            c.data.materials.clear()
            c.data.materials.append(o.data.materials[0])
            c.data.materials.append(mat)
            for p in c.data.polygons:
                p.material_index = 1
        m = o.modifiers.new("Cut", "BOOLEAN")
        m.operation = "DIFFERENCE"
        m.solver = "EXACT"
        m.object = c
        c.hide_render = True
        c.hide_set(True)
    return o


def surface(az, el, r, h, squash=(1.0, 0.9), z=0.0, out=0.0):
    """A place on a dome (its azimuth from the front, its height as an angle) and the direction out of it."""
    a, e = math.radians(az), math.radians(el)
    p = Vector((r * squash[0] * math.cos(e) * math.cos(a), r * squash[1] * math.cos(e) * math.sin(a), h * math.sin(e)))
    n = Vector((p.x / (r * squash[0]) ** 2, p.y / (r * squash[1]) ** 2, p.z / h**2)).normalized()
    return p + n * out + Vector((0, 0, z)), n


def stud(mat, at, n, size, along=(1, 0, 0), kind="ball", bev=0.1, name="Stud"):
    """A small part standing on a surface: size = (along it, across it, out of it)."""
    n = Vector(n).normalized()
    x = Vector(along) - n * Vector(along).dot(n)
    x = x.normalized() if x.length > 0.01 else n.orthogonal().normalized()
    y = n.cross(x)
    if kind == "ball":
        o = ball(mat, (0, 0, 0), size, seg=20, name=name)
    elif kind == "disc":
        bpy.ops.mesh.primitive_cylinder_add(vertices=28, radius=1, depth=2)
        o = K._done(name, mat, 0)
        o.data.transform(Matrix.Diagonal((*size, 1)))
        S.bevel(o, bev, 2)
    else:
        o = box(mat, -size[0], size[0], size[1] * 2, -size[2], size[2], bev=bev, name=name)
    o.matrix_world = Matrix.Translation(at) @ Matrix((x, y, n)).transposed().to_4x4() @ o.matrix_world
    return o


def over(mat, pts, r, h, w, thick=0.35, squash=(1.0, 0.9), z=0.0, out=0.1, n=8, name="Band"):
    """A band laid over a dome through the points (azimuth, height); a height above 90 is past
    the top, on the other side."""
    P = [Vector((a, e, 0)) for a, e in pts]
    line = curve(P, n) if len(P) > 2 else [P[0].lerp(P[1], i / 26) for i in range(27)]
    return ribbon(mat, [surface(p.x, p.y, r, h, squash, z, out) for p in line], w, thick, name)


def ribbon(mat, line, w, thick, name="Ribbon"):
    """A flat band along places with their normals, `w` wide (or several widths along it) and `thick`
    thick, with round edges."""
    prof = [(math.cos(a), math.sin(a)) for a in (math.tau * i / 16 for i in range(16))]
    prof = [(math.copysign(abs(c) ** 0.45, c) / 2, math.copysign(abs(s) ** 0.8, s) * thick) for c, s in prof]
    verts, faces = [], []
    m = len(line)

    def wide(i):
        if not isinstance(w, (list, tuple)):
            return w
        t = i / (m - 1) * (len(w) - 1)
        k = min(int(t), len(w) - 2)
        return w[k] + (w[k + 1] - w[k]) * (t - k)

    for i, (p, up) in enumerate(line):
        d = (line[min(i + 1, m - 1)][0] - line[max(i - 1, 0)][0]).normalized()
        side = up.cross(d).normalized()
        k = wide(i)
        for a, b in prof:
            verts.append(tuple(p + side * a * k + up * b))
    k = len(prof)
    for i in range(m - 1):
        for j in range(k):
            t = (j + 1) % k
            faces.append((i * k + j, i * k + t, (i + 1) * k + t, (i + 1) * k + j))
    faces.append(tuple(range(k)))
    faces.append(tuple(range((m - 1) * k, m * k)))
    o = D.mesh_object(name, verts, faces, mat)
    bm = bmesh.new()
    bm.from_mesh(o.data)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(o.data)
    bm.free()
    S.shade_smooth(o)
    return o


def soft_box(mat, x0, x1, y0, y1, z0, z1, r=1.0, name="Block"):
    """A block with well rounded edges, like something padded."""
    r = min(r, abs(x1 - x0) * 0.48, abs(y1 - y0) * 0.48, abs(z1 - z0) * 0.48)
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2), scale=(abs(x1 - x0), abs(y1 - y0), abs(z1 - z0)))
    o = K._done(name, mat, 0, smooth=False)
    m = o.modifiers.new("Round", "BEVEL")
    m.width, m.segments, m.limit_method = r, 6, "NONE"
    S.shade_smooth(o)
    return o


def buckle(at, size=0.7, mat=None, facing=(0, -1, 0)):
    stud(mat or chrome(), at, facing, (size, size * 0.8, 0.22), along=(0, 0, 1), kind="box", bev=0.12, name="Buckle")
    stud(webbing(), Vector(at) + Vector(facing) * 0.12, facing, (size * 0.5, size * 0.42, 0.2), along=(0, 0, 1), kind="box", bev=0.08, name="BuckleGap")


# ------------------------------------------------------------------ helmets (facing +x)

SHELL = (1.0, 0.9)


def helmet01(paint="#1c6dff"):
    """A ski helmet with goggles."""
    r, h = 7.5, 6.5
    s, w, d = lacquer(paint, 1.0, 0.2), lacquer("#f2f6fb", 0.8, 0.25), A.poly("#24272e")
    face = ball(d, (7.4, 0, -4.4), (4.6, 5.6, 4.2))
    cut(dome(s, r, h, skirt=4.2, flare=-0.5, name="Shell"), face, mat=d)
    ball(d, (-0.4, 0, -1.4), (6.6, 6.0, 5.0), name="Foam")
    over(w, [(180, 8), (180, 142)], r, h, 2.1, 0.22, out=0.05, name="Stripe")
    for k in (-1, 1):
        for az, el in ((k * 42, 52), (k * 92, 56), (k * 138, 48)):
            p, n = surface(az, el, r, h, out=-0.05)
            stud(A.bore(), p, n, (1.35, 0.42, 0.3), along=(1, 0, 0.1), name="Vent")
        p, n = surface(k * 96, -14, r, h)
        stud(d, p, n, (2.2, 2.4, 0.7), name="Ear")
    over(webbing("#1f232b"), [(56, 6), (120, 2), (180, 0), (240, 2), (304, 6)], r, h, 1.7, 0.3, out=0.12, name="GoggleStrap")
    line = [surface(a, 4, r, h, out=0.5) for a in range(-58, 59, 8)]
    ribbon(A.poly("#f2f5f9"), line, 4.6, 0.9, name="GoggleFrame")
    line = [surface(a, 4, r, h, out=1.15) for a in range(-50, 51, 6)]
    ribbon(glass("amber", "#7a2a00", "#ff8a1c", "#ffe2a0", 0.9), line, 3.3, 0.55, name="GoggleLens")


def helmet02(cloth=("#6c727c", "#858c97", "#9aa1ab"), rail="#3b3f47"):
    """A combat helmet under a cover, with rails and a mount on the brow."""
    r, h = 7.4, 6.4
    c, m, w = A.camo(f"M_Cover{cloth[0]}", *cloth, scale=0.38), A.steel(rail), webbing("#2b2f36")
    d = A.poly("#24272e")
    face = ball(d, (8.4, 0, -4.6), (4.6, 6.4, 3.4))
    cut(dome(c, r, h, skirt=3.8, flare=0.5, name="Shell"), face, mat=d)
    ball(d, (-0.4, 0, -1.4), (6.6, 6.0, 4.6), name="Foam")
    rim_ = [surface(a, -2, r, h, out=0.3) for a in range(0, 361, 10)]
    ribbon(w, rim_, 1.3, 0.28, name="Band")
    over(w, [(180, 4), (180, 164)], r, h, 1.0, 0.24, out=0.1, name="Seam")
    over(w, [(90, 10), (90, 170)], r, h, 0.8, 0.2, out=0.08, name="Seam")
    p, n = surface(0, 20, r, h, out=0.35)
    stud(m, p, n, (1.5, 1.35, 0.55), along=(0, 0, 1), kind="box", name="Mount")
    stud(K.brass(), p + n * 0.5, n, (0.45, 0.45, 0.3), kind="disc", bev=0.08, name="Bolt")
    for k in (-1, 1):
        line = [surface(k * a, 10, r, h, out=0.45) for a in range(62, 125, 8)]
        ribbon(m, line, 1.5, 0.5, name="Rail")
        for a in (70, 92, 114):
            p, n = surface(k * a, 10, r, h, out=0.95)
            stud(A.bore(), p, n, (0.5, 0.3, 0.16), along=(0, 0, 1), kind="box", bev=0.05, name="Slot")
        for az, el in ((k * 45, 50), (k * 140, 46)):
            p, n = surface(az, el, r, h, out=0.02)
            stud(w, p, n, (1.25, 1.0, 0.16), kind="box", bev=0.1, name="Patch")


def helmet03(paint="#1d2026", trim=GOLD, eye=("#0c2a66", "#3fa9ff", "#d6f2ff")):
    """A heavy helmet with a steel visor."""
    r, h = 8.0, 7.0
    s, g, d = lacquer(paint, 1.0, 0.24), lacquer(trim, 0.8, 0.25), A.poly("#24272e")
    dome(s, r, h, skirt=5.0, flare=-0.7, name="Shell")
    over(g, [(180, 0), (180, 146)], r, h, 1.5, 0.26, out=0.06, name="Crest")
    for k in (-1, 1):
        over(g, [(k * 164, 6), (k * 128, 50), (k * 46, 58), (k * 30, 34)], r, h, 0.62, 0.2, out=0.04, name="Line")
        p, n = surface(k * 88, -10, r, h, out=0.15)
        stud(A.steel("#4a4f59"), p, n, (2.6, 2.6, 0.9), kind="disc", bev=0.3, name="Ear")
        stud(g, p + n * 0.9, n, (1.3, 1.3, 0.35), kind="disc", bev=0.15, name="EarCap")
    line = [surface(a, -6, r, h, out=0.75) for a in range(-66, 67, 6)]
    ribbon(A.steel("#31353e", 0.3), line, 7.2, 1.0, name="Visor")
    line = [surface(a, 2, r, h, out=1.55) for a in range(-46, 47, 6)]
    ribbon(A.bore(), line, 2.7, 0.35, name="SlitFrame")
    line = [surface(a, 2, r, h, out=1.8) for a in range(-42, 43, 6)]
    ribbon(glass(f"visor{eye[1]}", *eye, 1.6), line, 1.7, 0.3, name="Slit")
    for k in (-1, 1):
        p, n = surface(k * 58, 2, r, h, out=1.6)
        stud(g, p, n, (0.6, 0.6, 0.35), kind="disc", bev=0.1, name="Bolt")


def helmet04():
    """The best there is: black and crimson, with fins."""
    helmet03("#16181d", "#d81f3d", ("#5c0010", "#ff2b45", "#ffd0c8"))
    r, h = 8.0, 7.0
    fin = lacquer("#d81f3d", 1.0, 0.22)
    for k in (-1, 0, 1):
        with Group() as g:
            plate(fin, [(-7.2, 3.2), (-2.4, 6.6), (1.6, 6.9), (-1.8, 9.4 - abs(k)), (-8.4, 8.2 - abs(k) * 1.4)], 0.8, bev=0.22, name="Fin")
        g.move(Matrix.Rotation(math.radians(k * 38), 4, "X"))


# ------------------------------------------------------------------ backpacks
# modelled with what you see of them on the back toward -y


def straps(web, xs, z0, z1, y, gold=None, at=0.35):
    for x in xs:
        soft_box(web, x - 0.6, x + 0.6, y - 0.32, y + 0.3, z0, z1, 0.25, name="Strap")
        buckle((x, y - 0.34, z0 + (z1 - z0) * at), 0.72, gold)


def pack00(cloth="#b98d58"):
    """A pouch tied with a string."""
    c = fabric(cloth)
    prof = curve([(-4.75, 0.05), (-4.7, 2.6), (-4.0, 4.5), (-1.6, 5.2), (1.0, 4.5), (3.2, 2.6), (4.2, 1.35), (4.8, 1.5), (5.8, 2.4), (6.6, 3.1), (6.4, 2.4), (5.6, 0.5)], 5)
    turned(c, [(p.x, max(p.y, 0.02)) for p in prof], squash=(1.0, 0.85), name="Sack")
    sweep(fabric("#e9d9b8"), arc((0, 0), 1.75, 0, 360, 30, h=4.3), 0.42, sides=12, cap=0, name="String")
    sweep(fabric("#e9d9b8"), curve([(0.4, -1.7, 4.3), (1.2, -2.8, 3.2), (1.0, -3.9, 1.2)], 6), 0.36, sides=12, name="End")
    sweep(fabric("#e9d9b8"), curve([(-0.4, -1.7, 4.3), (-1.3, -2.9, 3.4), (-1.7, -3.8, 2.0)], 6), 0.36, sides=12, name="End")
    soft_box(fabric("#8a6234"), -1.8, 1.8, -5.0, -3.9, -3.0, 0.2, 0.4, name="Patch")


def pack01(cloth="#8a4f22", web="#4b2a14"):
    """A canvas satchel."""
    c, w = fabric(cloth), webbing(web)
    soft_box(c, -5.0, 5.0, -2.8, 2.8, -5.4, 4.2, 1.5, name="Body")
    soft_box(c, -5.3, 5.3, -3.3, 3.0, 0.4, 4.9, 1.6, name="Flap")
    for x in (-3.6, 3.6):
        stud(K.brass(), (x, -3.3, 1.1), (0, -1, 0), (0.4, 0.4, 0.18), kind="disc", bev=0.08, name="Rivet")
    straps(w, (0,), -2.6, 4.4, -3.4, K.brass(), 0.2)
    sweep(w, curve([(-1.6, 0.6, 4.8), (-1.3, 0.6, 6.3), (1.3, 0.6, 6.3), (1.6, 0.6, 4.8)], 8), 0.42, sides=12, name="Handle")


def pack02(cloth="#2f7d32", web="#1d4420", light="#4fa552"):
    """A day pack with two pockets."""
    c, w, p = fabric(cloth), webbing(web), fabric(light)
    soft_box(c, -5.6, 5.6, -3.4, 3.4, -6.4, 6.0, 2.8, name="Body")
    soft_box(p, -5.9, 5.9, -4.0, 3.0, 1.6, 6.6, 2.6, name="Flap")
    for x in (-2.9, 2.9):
        soft_box(p, x - 2.3, x + 2.3, -5.4, -3.0, -5.8, -0.8, 0.9, name="Pocket")
        soft_box(c, x - 2.4, x + 2.4, -5.65, -3.0, -2.2, -0.5, 0.6, name="PocketFlap")
        stud(K.brass(), (x, -5.7, -1.7), (0, -1, 0), (0.42, 0.42, 0.2), kind="disc", bev=0.08, name="Button")
    straps(w, (-2.9, 2.9), 0.0, 5.6, -4.1, None, 0.16)
    sweep(w, curve([(-1.8, 0.4, 6.3), (-1.4, 0.4, 7.9), (1.4, 0.4, 7.9), (1.8, 0.4, 6.3)], 8), 0.46, sides=12, name="Handle")


def _roll(mat, end, y, z, half, r, web):
    with Group() as g:
        tube(mat, -half, half, r, bev=0.5, name="Bedroll")
        for k in (-1, 1):
            for q, rr in ((0.02, r * 0.72), (0.05, r * 0.42), (0.08, r * 0.16)):
                tube(end if rr != r * 0.42 else mat, *sorted((k * (half - 0.1), k * (half + q))), rr, bev=0, name="RollEnd")
        for x in (-half * 0.52, half * 0.52):
            tube(web, x - 0.55, x + 0.55, r + 0.16, bev=0.12, name="RollStrap")
    g.move(Matrix.Translation((0, y, z)))


def pack03(cloth="#8b8350", web="#3a3622", light="#a59c66", roll="#5f6b3c"):
    """The big one, with a bedroll."""
    c, w, p = fabric(cloth), webbing(web), fabric(light)
    soft_box(c, -6.0, 6.0, -3.8, 3.8, -7.4, 5.4, 2.2, name="Body")
    soft_box(p, -6.3, 6.3, -4.4, 3.4, 0.8, 6.0, 2.2, name="Flap")
    for k in (-1, 1):
        soft_box(p, *sorted((k * 5.4, k * 8.2)), -2.8, 2.6, -6.6, -0.4, 1.1, name="SidePocket")
        soft_box(c, *sorted((k * 5.4, k * 8.45)), -3.0, 2.8, -1.9, 0.1, 0.7, name="SideFlap")
        buckle((k * 7.0, -3.1, -1.6), 0.5)
    soft_box(p, -3.9, 3.9, -6.2, -3.4, -6.8, -0.9, 1.1, name="Pocket")
    soft_box(c, -4.1, 4.1, -6.5, -3.4, -2.6, -0.4, 0.7, name="PocketFlap")
    straps(w, (-2.4, 2.4), -4.2, 5.2, -4.6, None, 0.55)
    straps(w, (-2.0, 2.0), -4.0, -0.6, -6.6, None, 0.18)
    _roll(fabric(roll), fabric("#c9c08c"), -0.4, 8.1, 7.2, 2.4, w)


def pack04(cloth="#2d3540", web="#12161c", light="#3d4754", roll="#232a33"):
    """A tactical pack: rows of loops, a patch, a radio."""
    pack03(cloth, web, light, roll)
    w = webbing("#566274")
    for z in (-5.9, -5.0, -4.1):
        boxes(w, [(-3.6, 3.6, -6.42, -6.1, z - 0.2, z + 0.2)], 0.08, "Loops")
    hexa = [(math.cos(math.tau * i / 6) * 1.75, 3.4 + math.sin(math.tau * i / 6) * 1.75) for i in range(6)]
    plate(lacquer("#27c4e8", 0.6, 0.35), hexa, 0.5, y=-4.75, bev=0.1, soft=0.1, name="Patch")
    plate(webbing("#0f1318"), [(x * 0.62, 3.4 + (z - 3.4) * 0.62) for x, z in hexa], 0.6, y=-4.85, bev=0.08, soft=0.05, name="PatchMiddle")
    soft_box(A.poly("#1a1d23"), 5.6, 7.9, -2.0, 0.8, 0.4, 5.4, 0.4, name="Radio")
    sweep(A.poly("#1a1d23"), [(7.3, -0.4, 5.0), (7.6, -0.4, 11.6)], [0.32, 0.18], sides=12, name="Antenna")
    ball(A.dot("#ff3b30"), (6.2, -1.9, 4.9), 0.34, name="Lamp")


PACKS = {0: pack00, 1: pack01, 2: pack02, 3: pack03, 4: pack04}

# ------------------------------------------------------------------ vests: the icon


def _torso(mat, inside, half=7.0, deep=3.9, low=-7.6, top=6.6, arms=(3.4, 3.5), neck=3.7):
    """A vest without a body in it: open at the neck, the arms and below."""
    prof = [(low, 0.94), (low + 0.5, 0.97), (low * 0.3, 0.93), (top * 0.3, 1.0), (top * 0.72, 0.94), (top * 0.93, 0.78), (top, 0.5), (top + 0.1, 0.1)]
    o = turned(mat, [(z, r) for z, r in prof], squash=(half, deep), sides=72, name="Vest")
    a = []
    for k in (-1, 1):
        c = ball(inside, (k * (half + 0.9), 0, arms[0]), (arms[1], deep * 1.7, 4.3))
        a.append(c)
    a.append(ball(inside, (0, -0.8, top + 1.9), (neck, deep * 1.8, 3.9)))
    cut(o, *a, mat=inside)
    return o


def _front(x, z, half=7.0, deep=3.9, out=0.0):
    """A place on the front of the vest, and the way out of it."""
    c = max(-0.98, min(0.98, x / half))
    y = -deep * math.sqrt(1 - c * c)
    n = Vector((x / half**2, y / deep**2, 0)).normalized()
    return Vector((x, y, z)) + n * out, n


def _panel(mat, x, z, w, h, thick=0.7, bev=0.3, out=0.2, name="Panel"):
    p, n = _front(x, z, out=out)
    return stud(mat, p, n, (h / 2, w / 2, thick), along=(0, 0, 1), kind="box", bev=bev, name=name)


def chest01():
    """A quilted vest."""
    c, d = fabric("#aab4c3"), fabric("#59657a")
    _torso(c, d)
    for z in (-5.6, -3.3, -1.0, 1.3):
        ribbon(d, [_front(x * (0.62 if z < 0 else 0.4), z, out=0.02) for x in range(-10, 11)], 0.22, 0.16, name="Quilting")
    _panel(lacquer("#1c6dff", 0.4, 0.4), 0, -2.2, 1.0, 10.4, 0.22, 0.1, name="Zip")
    for x in (-3.9, 3.9):
        _panel(d, x, -4.6, 3.0, 2.8, 0.5, 0.25, name="Pocket")
        _panel(lacquer("#1c6dff", 0.4, 0.4), x, -3.4, 3.1, 0.6, 0.62, 0.15, name="PocketEdge")
    for x in (-3.75, 3.75):
        _panel(webbing("#39445a"), x, 4.2, 0.9, 2.4, 0.24, 0.12, name="ShoulderTape")


def chest02():
    """Steel plates on straps."""
    c, m, w = fabric("#565c67"), A.steel("#8b939f", 0.32), webbing("#262a31")
    _torso(c, fabric("#22252b"))
    _panel(m, 0, 0.7, 7.4, 6.4, 0.9, 0.5, 0.35, name="Plate")
    _panel(m, 0, -4.9, 8.0, 3.2, 0.8, 0.4, 0.35, name="LowerPlate")
    for x, z in ((-3.0, 3.1), (3.0, 3.1), (-3.0, -1.6), (3.0, -1.6), (-3.4, -4.9), (3.4, -4.9)):
        p, n = _front(x, z, out=1.25)
        stud(chrome(), p, n, (0.42, 0.42, 0.2), kind="disc", bev=0.08, name="Rivet")
    for k in (-1, 1):
        for z in (-1.9, -5.0):
            ribbon(w, [_front(k * x, z, out=0.12) for x in (3.6, 4.3, 5.0, 5.5, 5.9, 6.2)], 1.2, 0.26, name="SideStrap")
            p, n = _front(k * 5.0, z, out=0.5)
            buckle(p, 0.6, facing=n)
        _panel(w, k * 3.75, 4.3, 0.95, 2.4, 0.3, 0.12, name="ShoulderStrap")


def chest03(cloth="#1c1f25", trim=GOLD, pouch="#2c3038"):
    """A plate carrier with magazines."""
    c, g, w, p_ = fabric(cloth), lacquer(trim, 0.8, 0.28), webbing("#3b414c"), fabric(pouch)
    _torso(c, fabric("#0e1014"))
    _panel(p_, 0, 2.0, 7.8, 5.4, 0.9, 0.5, 0.3, name="Plate")
    boxes_ = [(-0.4, 3.4), (-0.4, 2.2), (-0.4, 1.0)]
    for _, z in boxes_:
        ribbon(w, [_front(x * 0.7, z, out=1.3) for x in range(-5, 6)], 0.5, 0.14, name="Loops")
    for x in (-3.2, 0, 3.2):
        _panel(p_, x, -4.0, 2.7, 4.6, 1.1, 0.35, 0.7, name="Pouch")
        _panel(c, x, -2.4, 2.85, 1.7, 1.3, 0.3, 0.7, name="PouchFlap")
        p, n = _front(x, -2.7, out=2.05)
        stud(g, p, n, (0.5, 0.75, 0.16), along=(0, 0, 1), kind="box", bev=0.06, name="Clip")
    star = [(math.cos(math.radians(90 + 36 * i)) * (1.25 if i % 2 == 0 else 0.55), 0 + math.sin(math.radians(90 + 36 * i)) * (1.25 if i % 2 == 0 else 0.55)) for i in range(10)]
    plate(g, [(x + 2.2, z + 3.4) for x, z in star], 0.4, y=-5.35, bev=0.08, soft=0.02, name="Star")
    for k in (-1, 1):
        ribbon(g, [_front(k * x, -7.0, out=-0.05) for x in (0.0, 1.5, 3.0, 4.2, 5.1, 5.8, 6.3)], 0.5, 0.2, name="Trim")
        soft_box(p_, *sorted((k * 3.0, k * 5.8)), -2.2, 2.4, 4.6, 7.2, 0.9, name="ShoulderPad")
        ribbon(g, [(Vector((k * x, -2.3, 5.9)), Vector((0, -1, 0))) for x in (3.4, 4.4, 5.4)], 0.4, 0.14, name="Trim")
        ribbon(w, [_front(k * x, -2.0, out=0.12) for x in (3.9, 4.5, 5.1, 5.6, 6.0, 6.3)], 1.3, 0.26, name="SideStrap")


def chest04():
    """Heavy armour with shoulder guards."""
    chest03("#343d22", "#d81f3d", "#4a5530")
    o = lacquer("#4a5530", 0.5, 0.4)
    for k in (-1, 1):
        for i in range(3):
            with Group() as g:
                turned(o, [(0.0, 3.5 - i * 0.12), (1.5, 3.1), (2.4, 2.0), (2.7, 0.1)], squash=(0.8, 1.0), name="ShoulderGuard")
            g.move(Matrix.Translation((k * (6.6 + i * 0.9), 0, 5.0 - i * 1.7)) @ Matrix.Rotation(math.radians(k * (28 + i * 14)), 4, "Y"))
    with Group() as g:
        plate(o, [(-3.0, -7.0), (3.0, -7.0), (2.6, -10.4), (0, -11.8), (-2.6, -10.4)], 1.0, y=-3.6, bev=0.3, soft=0.8, name="Skirt")


CHESTS = {1: chest01, 2: chest02, 3: chest03, 4: chest04}

# ------------------------------------------------------------------ vests: worn, from above


def _arc_plate(mat, a0, a1, r, w, h, z=0.0, thick=0.9, name="Plate"):
    """A padded piece bent round the body."""
    n = max(4, int(abs(a1 - a0) / 6))
    line = []
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        out = Vector((math.cos(a), math.sin(a), 0))
        line.append((out * r + Vector((0, 0, z)), (out * 0.55 + Vector((0, 0, 0.84))).normalized()))
    return ribbon(mat, line, w, thick, name)


def _strap_over(mat, y, w=1.7, r=10.6, thick=0.4):
    """A strap from the chest over the shoulder to the back, following the round body."""
    line = []
    for i in range(17):
        x = -9.0 + 18.0 * i / 16
        z = math.sqrt(max(r * r - x * x - y * y, 0.0)) if r * r > x * x + y * y else 0.0
        p = Vector((x, y, z))
        line.append((p, p.normalized()))
    return ribbon(mat, line, w, thick, "Shoulder")


WORN = {
    # cloth, straps, trim, pouches
    1: ("#aab4c3", "#59657a", "#1c6dff", 0),
    2: ("#5d6470", "#2a2e36", "#aeb7c4", 2),
    3: ("#1f2229", "#343a45", GOLD, 3),
    4: ("#3d4726", "#23291a", "#d81f3d", 3),
}


def worn_chest(level):
    cloth, web, trim, pouches = WORN[level]
    c, w = fabric(cloth), webbing(web)
    t = lacquer(trim, 0.7, 0.3)
    _arc_plate(c, 0, 360, 10.0, 2.7, 0, thick=1.0, name="Vest")
    for a0, a1 in ((-40, 40), (140, 220)):
        _arc_plate(c, a0, a1, 10.1, 3.4, 0, z=0.5, thick=1.1, name="Plate")
        for a in (a0, a1):
            _arc_plate(w, a - 1.6, a + 1.6, 10.1, 3.6, 0, z=0.7, thick=1.15, name="Seam")
    for k in (-1, 1):
        _strap_over(w, k * 5.6)
        _strap_over(t, k * 5.6, 0.5, 10.75, 0.4)
        for a in (72, 108):
            _arc_plate(w, k * a - 4, k * a + 4, 10.05, 3.0, 0, z=0.3, thick=1.05, name="SideStrap")
        o = Vector((0, k * 10.6, 1.1))
        stud(chrome() if level != 3 else t, o, (0, k * 0.5, 1), (0.8, 0.6, 0.2), kind="box", bev=0.1, name="Buckle")
    if level >= 2:
        _arc_plate(t, -36, 36, 11.0, 0.5, 0, z=0.6, thick=0.6, name="Trim")
        _arc_plate(t, 144, 216, 11.0, 0.5, 0, z=0.6, thick=0.6, name="Trim")
    for i in range(pouches):
        a = math.radians((i - (pouches - 1) / 2) * 23)
        with Group() as g:
            soft_box(fabric(web), -1.3, 1.5, -1.75, 1.75, -1.5, 1.9, 0.6, name="Pouch")
            soft_box(c, -1.35, 0.4, -1.85, 1.85, 0.6, 2.1, 0.5, name="PouchFlap")
            stud(t, (0.4, 0, 2.05), (0.2, 0, 1), (0.34, 0.6, 0.16), kind="box", bev=0.06, name="Clip")
        g.move(Matrix.Rotation(a, 4, "Z") @ Matrix.Translation((11.0, 0, 0)))
    if level == 4:
        for k in (-1, 1):
            for i in range(3):
                with Group() as g:
                    ball(lacquer("#4a5530", 0.5, 0.4), (0, 0, 0), (3.6 - i * 0.3, 1.9, 1.5), name="ShoulderGuard")
                g.move(Matrix.Translation((0, k * (8.9 + i * 1.5), 1.9 - i * 0.7)) @ Matrix.Rotation(math.radians(-k * 24), 4, "X"))


def worn_pack(level):
    """In light greys: the game gives it the colours of the outfit."""
    with Group() as g:
        cloth, web, light, roll = "#c9c9c9", "#4a4a4a", "#e6e6e6", "#9a9a9a"
        if level == 1:
            pack01(cloth, web)
        elif level == 2:
            pack02(cloth, web, light)
        elif level == 3:
            pack03(cloth, web, light, roll)
        else:
            pack04(cloth, web, light, roll)
    k = {1: 1.22, 2: 1.3, 3: 1.18, 4: 1.18}[level]
    # its back (-y) becomes the player's back (-x); pressed against the body, whose edge is at -10
    near = {1: 2.8, 2: 3.4, 3: 3.8, 4: 3.8}[level]
    g.move(Matrix.Translation((-8.2, 0, 0)) @ Matrix.Rotation(-math.pi / 2, 4, "Z") @ Matrix.Scale(k, 4) @ Matrix.Translation((0, -near, 0)))


# ------------------------------------------------------------------ ammo


def _round(case, tip, at, r, h, nose, blunt=0.5, x=0.0, y=0.0):
    """A cartridge standing up: its case to `h`, then the bullet."""
    turned(case, [(at, r * 0.92), (at + 0.12, r), (at + h * 0.82, r), (at + h, r * (0.99 if blunt > 0.4 else 0.72))], x, y, sides=24, name="Case")
    b = r * (0.92 if blunt > 0.4 else 0.68)
    prof = [(at + h - 0.05, b), (at + h + nose * 0.3, b)]
    prof += [(at + h + nose * (0.3 + 0.7 * t), max(b * (1 - t ** (1.4 + 1.6 * blunt)) ** 0.62, 0.02)) for t in (i / 8 for i in range(1, 9))]
    turned(tip, prof, x, y, sides=24, name="Bullet")


def _tin(paint, w=6.4, d=4.6, h=4.4, rim_="#2a2f38", mark=None):
    """An open tin in the colour of the calibre."""
    p, m = lacquer(paint, 0.7, 0.32), A.steel(rim_)
    t = 0.45
    soft_box(p, -w, w, -d, d, -h, -h + 0.6, 0.25, name="Bottom")
    for k in (-1, 1):
        soft_box(p, -w, w, *sorted((k * (d - t), k * d)), -h, h * 0.2, 0.2, name="Wall")
        soft_box(p, *sorted((k * (w - t), k * w)), -d, d, -h, h * 0.2, 0.2, name="Wall")
        soft_box(m, -w - 0.3, w + 0.3, *sorted((k * (d - t - 0.15), k * (d + 0.3))), h * 0.1, h * 0.36, 0.22, name="Rim")
        soft_box(m, *sorted((k * (w - t - 0.15), k * (w + 0.3))), -d - 0.3, d + 0.3, h * 0.1, h * 0.36, 0.22, name="Rim")
        for q in (-1, 1):
            soft_box(m, *sorted((k * (w - 1.3), k * (w + 0.22))), *sorted((q * (d - 1.3), q * (d + 0.22))), -h - 0.1, -h + 1.0, 0.2, name="Corner")
    boxes(A.bore(), [(-w + 0.4, w - 0.4, -d + 0.4, d - 0.4, -h + 0.6, -h * 0.35)], 0, "Inside")
    if mark:
        boxes(lacquer(mark, 0.4, 0.4), [(-w - 0.03, w + 0.03, -d - 0.04, d + 0.04, -h * 0.42, -h * 0.12)], 0.02, "Stripe")
    return -h * 0.4


def _rounds(z, w, d, nx, ny, **kw):
    for j in range(ny):
        for i in range(nx):
            _round(x=(i - (nx - 1) / 2) * w, y=(j - (ny - 1) / 2) * d, at=z, **kw)


def ammo_9mm():
    z = _tin("#ffae00", mark="#fff1c4")
    _rounds(z, 2.75, 2.75, 4, 3, case=K.brass(), tip=lacquer("#d98a3a", 0.8, 0.22), r=1.12, h=3.7, nose=1.9, blunt=0.85)


def ammo_45acp():
    z = _tin("#7a20ff", mark="#e3ccff")
    _rounds(z, 3.5, 3.8, 3, 2, case=K.brass(), tip=lacquer("#b06cff", 0.9, 0.2), r=1.5, h=3.8, nose=2.0, blunt=1.0)


def ammo_762mm():
    z = _tin("#0c66ff", mark="#cfe2ff")
    _rounds(z, 2.75, 3.6, 4, 2, case=K.brass(), tip=lacquer("#4aa0ff", 0.9, 0.2), r=1.16, h=5.0, nose=3.2, blunt=0.2)


def ammo_556mm():
    z = _tin("#2f9e06", mark="#dcffc4")
    _rounds(z, 2.3, 2.7, 5, 3, case=K.brass(), tip=lacquer("#55d322", 0.9, 0.2), r=0.92, h=4.9, nose=2.8, blunt=0.1)


def ammo_308sub():
    z = _tin("#4d5a0c", mark="#e8edb0")
    _rounds(z, 3.5, 3.8, 3, 2, case=K.brass(), tip=lacquer("#23262b", 0.9, 0.24), r=1.42, h=5.4, nose=3.7, blunt=0.25)


def ammo_50ae():
    z = _tin("#26282d", rim_="#d8a336", mark=GOLD)
    _rounds(z, 3.8, 3.9, 3, 2, case=K.brass(), tip=lacquer("#e8b04a", 1.0, 0.16), r=1.72, h=4.4, nose=2.4, blunt=0.9)


def ammo_12gauge():
    z = _tin("#e21616", mark="#ffd9d2")
    red = lacquer("#ff3b2e", 0.7, 0.3)
    for j in range(2):
        for i in range(3):
            x, y = (i - 1) * 3.7, (j - 0.5) * 4.0
            turned(K.brass(), [(z + 5.0, 1.72), (z + 5.1, 1.78), (z + 6.3, 1.72), (z + 6.34, 2.0), (z + 6.8, 2.0), (z + 6.9, 1.9), (z + 6.9, 0.02)], x, y, sides=28, name="Head")
            turned(red, [(z, 1.66), (z + 5.1, 1.66)], x, y, sides=28, name="Hull")
            turned(chrome(), [(z + 6.88, 0.7), (z + 6.98, 0.66), (z + 6.98, 0.02)], x, y, sides=20, name="Primer")


def ammo_flare():
    z = _tin("#e65500", mark="#ffe3cc")
    o = lacquer("#ff7a1c", 0.7, 0.3)
    for j in range(1):
        for i in range(3):
            x = (i - 1) * 4.0
            turned(o, [(z, 1.86), (z + 5.4, 1.86), (z + 5.7, 1.7)], x, 0, sides=28, name="Hull")
            turned(glass("flare", "#8a1200", "#ff4a1c", "#ffd29a", 2.2), [(z + 5.5, 1.66), (z + 6.3, 1.5), (z + 6.8, 0.9), (z + 6.95, 0.02)], x, 0, sides=28, name="Star")
            turned(A.poly("#2b2e35"), [(z + 3.9, 1.95), (z + 4.7, 1.95)], x, 0, sides=28, name="Band")


def ammo_frost():
    """A canister of dragon's breath."""
    m, g = A.steel("#7f8fa6", 0.3), glass("frost", "#0b4fae", "#3fd0ff", "#e6fbff", 1.5)
    turned(g, [(-3.6, 3.2), (3.6, 3.2)], sides=48, name="Glass")
    for z0, z1 in ((-5.4, -3.5), (3.5, 5.0)):
        turned(m, [(z0, 3.3), (z0 + 0.3, 3.9), (z1 - 0.3, 3.9), (z1, 3.3)], sides=48, name="Cap")
    for i in range(6):
        a = math.tau * (i + 0.5) / 6
        soft_box(m, math.cos(a) * 3.55 - 0.42, math.cos(a) * 3.55 + 0.42, math.sin(a) * 3.55 - 0.42, math.sin(a) * 3.55 + 0.42, -3.8, 3.8, 0.2, name="Bar")
    turned(m, [(5.0, 1.5), (6.6, 1.5), (6.8, 1.2)], sides=32, name="Neck")
    ring(lacquer("#1c6dff", 0.8, 0.3), (0, 0, 7.2), 1.9, 0.46, (0, 0, 0), name="Valve")
    sweep(lacquer("#1c6dff", 0.8, 0.3), [(-1.9, 0, 7.2), (1.9, 0, 7.2)], 0.36, sides=10, name="Spoke")


def _spud(mat, r, seed, at=(0, 0, 0), stretch=(1.25, 1.0, 1.0), spots=None):
    """A potato: a lump with eyes."""
    rng = random.Random(seed)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=30, radius=1)
    o = K._done("Potato", mat, 0)
    waves = [(Vector([rng.gauss(0, 1) for _ in range(3)]).normalized(), rng.uniform(0, 6), rng.uniform(1.4, 2.6)) for _ in range(5)]
    dips = [Vector([rng.gauss(0, 1) for _ in range(3)]).normalized() for _ in range(9)]
    for v in o.data.vertices:
        n = v.co.normalized()
        k = 1 + sum(0.045 * math.sin(d.dot(n) * f * 2 + p) for d, p, f in waves)
        for d in dips:
            q = math.acos(max(-1, min(1, n.dot(d))))
            k -= 0.085 * math.exp(-((q / 0.13) ** 2))
        v.co = n * k
    o.matrix_world = Matrix.Translation(at) @ Matrix.Rotation(rng.uniform(0, 6), 4, "Z") @ Matrix.Diagonal((r * stretch[0], r * stretch[1], r * stretch[2], 1))
    return o


def potato_skin(color="#c08d4c", dark="#9a6a34", light="#dcb573"):
    return mottled(f"M_Spud{color}", dark, color, light, 0.55)


def ammo_potato():
    """A small crate of potatoes."""
    wd = A.wood("honey")
    for z in (-3.9, -1.7):
        for k in (-1, 1):
            soft_box(wd, -6.6, 6.6, *sorted((k * 4.3, k * 4.9)), z, z + 1.8, 0.15, name="Board")
            soft_box(wd, *sorted((k * 6.2, k * 6.8)), -4.6, 4.6, z, z + 1.8, 0.15, name="Board")
    for i in (-1, 1):
        for k in (-1, 1):
            soft_box(A.wood("walnut"), i * 6.2 - 0.6, i * 6.2 + 0.6, k * 4.4 - 0.6, k * 4.4 + 0.6, -4.3, 0.6, 0.15, name="Post")
    boxes(A.bore(), [(-6.2, 6.2, -4.3, 4.3, -4.0, -1.4)], 0, "Inside")
    s = potato_skin()
    rng = random.Random(4)
    for i, (x, y, z) in enumerate(((-4.1, -2.2, 0), (0, -2.4, 0.3), (4.1, -2.2, 0), (-4.0, 2.2, 0.1), (0.2, 2.2, 0.2), (4.0, 2.2, 0), (-2.1, 0, 2.4), (2.2, 0.2, 2.5))):
        _spud(s, 2.0 + rng.uniform(-0.1, 0.25), i, (x, y, z))


# ------------------------------------------------------------------ what heals you


def bandage():
    """A roll of gauze with its end hanging down."""
    w, d = fabric("#f6f3ea"), fabric("#b9ad97")
    r, half = 5.0, 3.3
    A.across(w, 0, 0, -half, half, r, 0.35, "Roll")
    # the windings: a spiral on the side you see
    pts = [((0.9 + a / math.tau * 0.82), a) for a in (math.tau * i / 48 for i in range(48 * 5))]
    sweep(d, [(q * math.cos(a), -half - 0.02, q * math.sin(a)) for q, a in pts if q < r - 0.25], 0.13, sides=8, name="Winding")
    A.across(d, 0, 0, -half - 0.1, -half + 0.3, 0.8, 0.05, "Core")
    # the loose end leaves the roll on the right and falls to the ground
    tail = curve([(r - 0.1, 0, 1.0), (r + 0.25, 0, -1.2), (r + 0.7, 0, -3.4), (r + 2.0, 0, -4.8), (r + 4.4, 0, -4.9)], 8)
    line = []
    for i, p in enumerate(tail):
        q = (tail[min(i + 1, len(tail) - 1)] - tail[max(i - 1, 0)]).normalized()
        line.append((p, Vector((-q.z, 0, q.x))))
    ribbon(w, line, half * 2 - 0.1, 0.2, name="End")
    red = lacquer("#e2262e", 0.3, 0.45)

    def on(a, y):
        a = math.radians(a)
        return (Vector(((r + 0.03) * math.cos(a), y, (r + 0.03) * math.sin(a))), Vector((math.cos(a), 0, math.sin(a))))

    ribbon(red, [on(a, 0) for a in range(58, 107, 4)], 1.5, 0.16, name="Cross")
    ribbon(red, [on(82, y) for y in (-2.1, -1.0, 0, 1.0, 2.1)], 1.5, 0.17, name="Cross")


def healthkit():
    """A red case with a white cross."""
    r, w, m = lacquer("#e2232c", 0.9, 0.24), lacquer("#ffffff", 0.6, 0.3), A.steel("#8d97a6", 0.3)
    soft_box(r, -7.4, 7.4, -3.4, 3.4, -5.2, 0.6, 1.5, name="Case")
    soft_box(r, -7.4, 7.4, -3.4, 3.4, 0.9, 5.0, 1.5, name="Lid")
    soft_box(A.poly("#2b2e35"), -7.2, 7.2, -3.2, 3.2, 0.3, 1.2, 0.3, name="Gap")
    a, b = 3.3, 1.12
    plate(w, [(-a, -b), (-b, -b), (-b, -a), (b, -a), (b, -b), (a, -b), (a, b), (b, b), (b, a), (-b, a), (-b, b), (-a, b)], 1.2, y=-3.5, bev=0.2, soft=0.25, name="Cross").location.z -= 0.35
    for x in (-5.4, 5.4):
        soft_box(m, x - 0.85, x + 0.85, -3.85, -3.2, -0.6, 2.2, 0.2, name="Latch")
    sweep(A.poly("#2b2e35"), curve([(-3.0, 0, 4.8), (-2.7, 0, 6.9), (-1.6, 0, 7.4), (1.6, 0, 7.4), (2.7, 0, 6.9), (3.0, 0, 4.8)], 6), 0.62, sides=14, name="Handle")
    for x in (-6.9, 6.9):
        for z in (-4.7, 4.5):
            ball(m, (x * 0.97, -2.9, z), (0.8, 0.8, 0.8), name="Corner")


def soda():
    """A cold can."""
    al = chrome()
    turned(lacquer("#1770ff", 1.0, 0.18), [(-5.6, 3.55), (-5.2, 3.95), (4.6, 3.95), (5.3, 3.6)], sides=64, name="Can")
    turned(al, [(-6.6, 2.7), (-6.6, 3.0), (-5.5, 3.6)], sides=64, name="Bottom")
    turned(al, [(5.2, 3.62), (5.9, 3.2), (6.2, 3.28), (6.25, 3.0), (5.95, 2.9), (5.9, 0.02)], sides=64, name="Top")
    with Group() as g:
        soft_box(al, -0.65, 0.65, -1.4, 1.0, -0.12, 0.14, 0.12, name="Tab")
    g.move(Matrix.Translation((0, -0.3, 6.15)))
    w = lacquer("#ffffff", 0.5, 0.35)
    r = 3.98

    def on(u, v):
        a = -math.pi / 2 + u / r
        return (Vector((r * math.cos(a), r * math.sin(a), v)), Vector((math.cos(a), math.sin(a), 0)))

    for i in range(6):  # a snowflake on the label
        a = math.radians(30 + 60 * i)
        c, s = math.cos(a), math.sin(a)
        ribbon(w, [on(c * t, 0.2 + s * t) for t in (0.0, 0.7, 1.4, 2.1, 2.7)], 0.5, 0.12, name="Flake")
        for k in (-1, 1):
            b = a + k * math.radians(48)
            ribbon(w, [on(c * 1.5 + math.cos(b) * t, 0.2 + s * 1.5 + math.sin(b) * t) for t in (0.0, 0.5, 1.05)], 0.36, 0.12, name="Flake")
    for z, wd in ((-3.9, 0.7), (4.0, 0.5)):
        ribbon(lacquer("#7fe3ff", 0.6, 0.3), [on(math.radians(q) * r, z) for q in range(-180, 181, 10)], wd, 0.1, name="Ring")
    rng = random.Random(2)
    for _ in range(26):  # cold drops
        u, v = rng.uniform(-3.4, 3.4), rng.uniform(-4.8, 4.2)
        p, n = on(u, v)
        s_ = rng.uniform(0.12, 0.27)
        stud(lacquer("#c9efff", 1.0, 0.08), p, n, (s_, s_, s_ * 0.6), name="Drop")


def painkiller():
    """A bottle of pills and two that fell out."""
    amber, cap = lacquer("#ff8a12", 1.0, 0.12), lacquer("#fbfdff", 0.6, 0.3)
    turned(amber, [(-6.0, 0.02), (-6.0, 3.5), (-5.6, 3.9), (2.6, 3.9), (3.2, 3.5), (3.4, 2.9)], sides=56, name="Bottle")
    turned(cap, [(3.3, 3.55), (3.4, 3.7), (6.4, 3.7), (6.8, 3.3), (6.8, 0.02)], sides=56, name="Cap")
    for i in range(28):
        a = math.tau * i / 28
        soft_box(cap, 3.68 * math.cos(a) - 0.2, 3.68 * math.cos(a) + 0.2, 3.68 * math.sin(a) - 0.2, 3.68 * math.sin(a) + 0.2, 3.6, 6.2, 0.12, name="Grip")
    r = 3.95

    def on(u, v):
        a = -math.pi / 2 + u / r
        return (Vector((r * math.cos(a), r * math.sin(a), v)), Vector((math.cos(a), math.sin(a), 0)))

    ribbon(lacquer("#fdfdfd", 0.2, 0.5), [on(math.radians(q) * r, -1.6) for q in range(-180, 181, 10)], 5.4, 0.08, name="Label")
    red = lacquer("#e2262e", 0.4, 0.4)
    ribbon(red, [on(u, -1.6) for u in (-1.5, -0.7, 0, 0.7, 1.5)], 1.05, 0.2, name="Cross")
    ribbon(red, [on(0, -1.6 + u) for u in (-1.5, -0.7, 0, 0.7, 1.5)], 1.05, 0.2, name="Cross")
    for at, turn, a, b in (((6.4, -3.0, -4.9), 24, "#e2262e", "#fbfdff"), ((3.4, -6.6, -4.9), -38, "#1473ff", "#fbfdff")):
        with Group() as g:
            lathe(lacquer(a, 1.0, 0.14), [(-2.4, 0.02), (-2.3, 0.6), (-1.9, 0.98), (-1.3, 1.12), (0.0, 1.12)], sides=28, name="Pill")
            lathe(lacquer(b, 1.0, 0.14), [(0.0, 1.05), (1.3, 1.05), (1.9, 0.92), (2.3, 0.56), (2.4, 0.02)], sides=28, name="Pill")
        g.move(Matrix.Translation(at) @ Matrix.Rotation(math.radians(turn), 4, "Z"))


# ------------------------------------------------------------------ scopes (looking toward the lower right)


def _aim(o, yaw=-38, pitch=-4):
    o.move(Matrix.Rotation(math.radians(yaw), 4, "Z") @ Matrix.Rotation(math.radians(-pitch), 4, "Y"))


def _big_lens(x, r, col=("#1a2f9c", "#4f8bff", "#e6f1ff")):
    lathe(glass(f"lens{col[1]}", *col, 1.0), [(x - 0.4, r), (x + 0.05, r * 0.92), (x + 0.34, r * 0.6), (x + 0.42, 0.02)], sides=48, name="Lens")


def scope1():
    """A red dot sight."""
    d = A.poly("#2f323a")
    with Group() as g:
        soft_box(A.steel("#5a616d"), -4.0, 4.0, -1.9, 1.9, -4.6, -3.0, 0.4, name="Mount")
        soft_box(d, -3.6, 3.6, -2.5, 2.5, -3.2, -1.4, 0.6, name="Base")
        plate(d, [(-3.4, -2.0), (3.6, -2.0), (3.0, 4.4), (1.4, 5.4), (-1.0, 5.0), (-3.0, 0.4)], 5.6, holes=[], bev=0.4, soft=0.7, name="Hood")
        for x in (3.3,):
            lathe(A.bore(), [(x - 0.5, 2.5), (x + 0.1, 2.5)], z=1.6, sides=40, name="Window")
            lathe(glass("red", "#3a0814", "#c81a32", "#ff9a8c", 1.1), [(x - 0.2, 2.2), (x + 0.12, 2.15), (x + 0.2, 0.02)], z=1.6, sides=40, name="Glass")
            ball(A.dot("#ffe1d6"), (x + 0.3, 0, 1.6), 0.42, name="Dot")
        A.across(A.steel("#5a616d"), 0.4, 0.8, -3.4, 3.4, 1.0, 0.15, "Knob")
    _aim(g)


def scope2():
    """A short one."""
    d, m = A.poly("#2f323a"), A.steel("#5a616d")
    with Group() as g:
        tube(d, -4.6, 1.8, 2.1, bev=0.2, name="Tube")
        tube(d, 1.4, 2.6, 2.1, 3.0, name="Neck")
        tube(d, 2.4, 5.4, 3.0, bev=0.35, name="Bell")
        tube(d, -6.0, -3.8, 2.6, bev=0.35, name="Eyepiece")
        _big_lens(5.3, 2.5)
        A.upright(m, -1.2, 1.6, 3.4, 1.25, bev=0.2, name="Turret")
        A.across(m, -1.2, 0, -3.4, 0, 1.15, 0.2, "TurretSide")
        soft_box(m, -2.9, 0.9, -1.8, 1.8, -4.4, -1.4, 0.4, name="Mount")
        ring(lacquer("#27c4e8", 0.6, 0.3), (2.9, 0, 0), 3.0, 0.24, A.ACROSS, name="Mark")
    _aim(g)


def scope4():
    """The battle scope with a glowing strip."""
    d, m = A.poly("#2f323a"), A.steel("#5a616d")
    with Group() as g:
        soft_box(d, -5.6, 2.6, -2.2, 2.2, -2.3, 2.3, 1.1, name="Body")
        tube(d, 2.0, 3.4, 2.4, 3.2, name="Neck")
        tube(d, 3.2, 6.4, 3.2, bev=0.35, name="Bell")
        tube(d, -7.2, -5.0, 2.3, bev=0.3, name="Eyepiece")
        _big_lens(6.3, 2.7, ("#6a2a00", "#ff9a2c", "#fff0c4"))
        sweep(A.dot("#ff3b30"), [(-4.2, 0, 2.36), (1.8, 0, 2.36)], 0.5, sides=12, name="Fibre")
        soft_box(m, -4.4, 1.0, -1.9, 1.9, -4.6, -2.0, 0.4, name="Mount")
        A.across(m, -2.8, -3.3, -2.9, 2.9, 0.8, 0.15, "Screw")
        A.across(m, -1.6, 0.6, -3.1, 0, 1.0, 0.18, "Knob")
    _aim(g)


def scope8():
    """A hunting scope."""
    d, m = A.poly("#2f323a"), A.steel("#5a616d")
    with Group() as g:
        tube(d, -6.6, 5.0, 1.75, bev=0.2, name="Tube")
        tube(d, 3.4, 5.6, 1.75, 3.2, name="Neck")
        tube(d, 5.4, 9.2, 3.2, bev=0.35, name="Bell")
        tube(d, -9.4, -6.4, 2.6, bev=0.35, name="Eyepiece")
        tube(d, -6.6, -5.2, 2.6, 1.75, name="Neck")
        _big_lens(9.1, 2.72)
        A.upright(m, -0.4, 1.4, 3.8, 1.3, bev=0.22, name="Turret")
        A.across(m, -0.4, 0, -3.6, 0, 1.2, 0.2, "TurretSide")
        for x in (-3.6, 2.6):
            tube(m, x - 0.8, x + 0.8, 2.15, bev=0.2, name="Ring")
            soft_box(m, x - 0.8, x + 0.8, -1.3, 1.3, -4.2, -1.4, 0.3, name="Mount")
        soft_box(m, -5.0, 4.0, -1.5, 1.5, -5.0, -4.0, 0.3, name="Rail")
        ring(lacquer("#7ed957", 0.6, 0.3), (6.0, 0, 0), 3.2, 0.24, A.ACROSS, name="Mark")
    _aim(g)


def scope15():
    """The longest: gold rings, a sunshade and an enormous front lens."""
    d, m, au = lacquer("#23262d", 0.8, 0.28), A.steel("#5a616d"), lacquer(GOLD, 0.9, 0.22)
    with Group() as g:
        tube(d, -7.4, 5.0, 1.9, bev=0.2, name="Tube")
        tube(d, 3.0, 6.0, 1.9, 3.9, name="Neck")
        tube(d, 5.8, 12.0, 3.9, bev=0.4, name="Bell")
        tube(d, -11.0, -7.4, 2.9, bev=0.35, name="Eyepiece")
        tube(d, -7.6, -5.8, 2.9, 1.9, name="Neck")
        for x, r in ((6.5, 3.95), (11.5, 3.95), (-10.6, 2.95), (-7.8, 2.95)):
            tube(au, x - 0.28, x + 0.28, r + 0.14, bev=0.12, name="GoldRing")
        _big_lens(11.95, 3.4, ("#4a1a9c", "#9a5cff", "#f3e6ff"))
        A.upright(m, -0.6, 1.5, 4.4, 1.5, bev=0.22, name="Turret")
        A.upright(au, -0.6, 4.2, 4.8, 1.2, bev=0.2, name="TurretCap")
        A.across(m, -0.6, 0, -4.4, 0, 1.4, 0.2, "TurretSide")
        for x in (-4.2, 2.4):
            tube(m, x - 0.8, x + 0.8, 2.35, bev=0.2, name="Ring")
            soft_box(m, x - 0.8, x + 0.8, -1.4, 1.4, -4.6, -1.6, 0.3, name="Mount")
        soft_box(m, -5.6, 4.0, -1.6, 1.6, -5.4, -4.4, 0.3, name="Rail")
    _aim(g)


# ------------------------------------------------------------------ what you throw
# lying in the frame of its stock picture: +y is up in the picture, the camera looks down from +z


def _at(w, h):
    return lambda px, py: ((px - w / 2) / 10, (h / 2 - py) / 10)


def standing(mat, profile, x=0.0, y=0.0, z=0.0, sides=48, flat=False, name="Body"):
    """A turned body whose axis runs up the picture: (y, radius) pairs."""
    o = lathe(mat, profile, sides=sides, flat=flat, name=name)
    o.matrix_world = Matrix.Translation((x, y, z)) @ Matrix.Rotation(math.pi / 2, 4, "Z")
    return o


def pull_ring(x, y, z, r=2.1, k=0.42):
    ring(chrome(), (x, y, z), r, k, (math.radians(10), math.radians(-14), 0), name="Ring")


def lever(mat, side, top, z=1.4, w=1.5, reach=5.2, drop=3.0):
    """The safety lever: out of the head to one side and then down."""
    x0 = side * 1.0
    line = [(Vector((x0 + side * reach * t, top - drop * max(0, t - 0.35) ** 1.3, z - 0.6 * t)), Vector((0.0, 0.25, 1)).normalized()) for t in (i / 12 for i in range(13))]
    ribbon(mat, line, w, 0.3, name="Lever")


def frag(state="pin", shell=("#5d6a26", "#87963c"), head="#4a4f59"):
    """The classic: an iron pineapple. state: pin, nopin or thrown."""
    P = _at(128, 128)
    cx, cy = P(64, 85)
    m, deep = lacquer(shell[1], 0.55, 0.42), lacquer(shell[0], 0.3, 0.55)
    st = A.steel(head, 0.34)
    ball(deep, (cx, cy, 0), (3.72, 3.72, 3.4), seg=48, name="Core")
    # the segments, in rows round the ball
    for j in range(5):
        el = math.radians(-58 + 29 * j)
        r = 3.82
        n = [7, 10, 12, 10, 7][j]
        for i in range(n):
            az = math.tau * (i + 0.5 * (j % 2)) / n
            nrm = Vector((math.cos(el) * math.cos(az), math.sin(el), math.cos(el) * math.sin(az)))
            half = (math.pi * r * math.cos(el) / n * 0.8, r * math.radians(29) / 2 * 0.8)
            o = stud(m, Vector((cx, cy, 0)) + Vector((nrm.x * r, nrm.y * r, nrm.z * r * 0.92)), nrm, (half[1], half[0], 0.42), along=(0, 1, 0), kind="box", bev=0.3, name="Segment")
    standing(st, [(cy + 3.0, 2.0), (cy + 3.9, 2.0), (cy + 4.0, 1.6), (cy + 7.0, 1.6), (cy + 7.2, 1.3)], cx, name="Fuse")
    soft_box(st, cx - 2.0, cx + 2.0, cy + 5.4, cy + 7.6, -1.2, 1.7, 0.4, name="Head")
    if state != "thrown":
        side = -1 if state == "pin" else 1
        lever(st, side, cy + 6.9)
    if state == "pin":
        pull_ring(cx - 2.7, cy + 3.9, 2.9)


def cryo(state="pin"):
    """A sphere of frozen gas in a steel frame."""
    P = _at(128, 128)
    cx, cy = P(64, 85)
    st = A.steel("#7f8fa6", 0.28)
    ball(glass("cryo", "#0b4fae", "#35c6ff", "#eafcff", 1.3), (cx, cy, 0), (3.7, 3.7, 3.4), seg=48, name="Core")
    ring(st, (cx, cy, 0), 3.72, 0.55, (math.pi / 2, 0, 0), name="Hoop")
    ring(st, (cx, cy, 0), 3.72, 0.5, (0, math.radians(90), 0), name="Hoop")
    ring(st, (cx, cy, 0), 3.8, 0.42, (0, 0, 0), name="Hoop")
    for a in (45, 135, 225, 315):
        p = Vector((cx + 2.65 * math.cos(math.radians(a)), cy + 2.65 * math.sin(math.radians(a)), 2.2))
        K.crystal(K.glacier("M_CryoSpike", "#1c6fd6", "#6fd0ff", "#f2fdff"), tuple(p), tuple(p + Vector((math.cos(math.radians(a)) * 1.5, math.sin(math.radians(a)) * 1.5, 1.4))), 0.62, turn=a)
    standing(st, [(cy + 3.0, 2.0), (cy + 3.9, 2.0), (cy + 4.0, 1.6), (cy + 7.0, 1.6), (cy + 7.2, 1.3)], cx, name="Fuse")
    soft_box(lacquer("#1c6dff", 0.8, 0.3), cx - 2.0, cx + 2.0, cy + 5.4, cy + 7.6, -1.2, 1.7, 0.4, name="Head")
    if state != "thrown":
        lever(st, -1 if state == "pin" else 1, cy + 6.9)
    if state == "pin":
        pull_ring(cx - 2.7, cy + 3.9, 2.9)


def smoke(state="pin"):
    """A smoke canister."""
    g, st, w = lacquer("#5f8a4a", 0.5, 0.4), A.steel("#6d7480", 0.34), lacquer("#eef2ea", 0.4, 0.45)
    with Group() as grp:
        standing(g, [(-4.6, 2.2), (-4.3, 2.65), (3.5, 2.65), (4.0, 2.2)], name="Can")
        standing(st, [(-4.9, 2.1), (-4.7, 2.8), (-4.2, 2.8), (-4.0, 2.66)], name="Rim")
        standing(st, [(3.3, 2.66), (3.5, 2.8), (3.9, 2.8), (4.2, 2.1)], name="Rim")
        standing(w, [(-2.9, 2.68), (-2.88, 2.74), (-1.42, 2.74), (-1.4, 2.68)], name="Stripe")
        standing(lacquer("#3f6130", 0.4, 0.5), [(-1.0, 2.68), (-0.98, 2.71), (-0.62, 2.71), (-0.6, 2.68)], name="Stripe")
        standing(st, [(4.0, 1.3), (6.6, 1.3), (6.8, 1.0)], name="Fuse")
        soft_box(st, -1.7, 1.7, 5.4, 7.2, -1.0, 1.5, 0.35, name="Head")
        for a in range(4):
            A.upright(A.bore(), -1.35 + 0.9 * a, 2.0, 2.5, 0.24, y=2.7, bev=0, name="Hole")
        if state != "thrown":
            lever(st, -1, 6.7, reach=4.4, drop=2.6)
        if state == "pin":
            pull_ring(-2.6, 3.9, 2.5, 1.9)
    if state != "thrown":
        grp.move(Matrix.Rotation(math.radians(30), 4, "Z") @ Matrix.Translation((0, -0.4, 0)))
    else:
        grp.move(Matrix.Translation((0, -0.6, 0)))


def mirv(state="pin"):
    """Three charges in one."""
    P = _at(128, 148)
    cx = P(64, 0)[0]
    r, d, st = lacquer("#c81f28", 0.7, 0.32), lacquer("#5e1014", 0.5, 0.42), A.steel("#4a4f59", 0.32)
    g = lacquer(GOLD, 0.8, 0.28)
    standing(d, [(-6.4, 0.02), (-6.4, 2.0), (-5.6, 3.1), (-2.6, 3.3), (-2.4, 2.4)], cx, name="Bottom")
    standing(d, [(1.6, 2.4), (1.8, 3.3), (4.6, 3.1), (5.4, 2.0), (5.5, 0.02)], cx, name="Top")
    standing(r, [(-2.6, 2.3), (1.8, 2.3)], cx, name="Middle")
    for y in (-3.4, 2.5):
        standing(g, [(y - 0.36, 3.2), (y - 0.3, 3.46), (y + 0.3, 3.46), (y + 0.36, 3.2)], cx, name="Band")
    for i in range(3):
        x = cx + (i - 1) * 1.75
        ball(glass("mirv", "#7a0008", "#ff3a2c", "#ffd9b0", 1.5), (x, -0.4, 1.6 if i != 1 else 2.05), (0.62, 1.5, 0.62), name="Lamp")
    standing(st, [(5.2, 1.5), (7.0, 1.5), (7.2, 1.2)], cx, name="Fuse")
    soft_box(st, cx - 1.8, cx + 1.8, 5.8, 7.35, -1.0, 1.6, 0.35, name="Head")
    if state != "thrown":
        lever(st, -1 if state == "pin" else 1, 6.9, reach=4.6, drop=2.8)
    if state == "pin":
        pull_ring(cx - 2.5, 4.4, 2.9, 1.95)


def mirv_mini():
    """One of the charges that fly out of it."""
    r, st = lacquer("#e2262e", 0.8, 0.28), A.steel("#4a4f59", 0.32)
    for i in range(3):
        a = math.radians(90 + 120 * i)
        with Group() as g:
            plate(st, [(1.4, -1.3), (4.1, -0.5), (4.1, 0.5), (1.4, 1.3)], 0.7, bev=0.15, soft=0.2, name="Fin")
        g.move(Matrix.Rotation(a, 4, "Z") @ Matrix.Rotation(-math.pi / 2, 4, "X"))
    ball(r, (0, 0, 0), (2.7, 2.7, 2.5), seg=40, name="Charge")
    ring(st, (0, 0, 0), 2.72, 0.36, (0, 0, 0), name="Hoop")
    ball(glass("mirv", "#7a0008", "#ff3a2c", "#ffd9b0", 1.5), (0, 0, 2.2), (1.0, 1.0, 0.6), name="Lamp")


def martyrdom():
    """What falls out of a martyr: four charges taped together."""
    g, st = lacquer("#4b8a24", 0.6, 0.38), A.steel("#3a3f48", 0.34)
    for i in range(4):
        with Group() as grp:
            standing(g, [(2.4, 2.0), (2.9, 2.35), (4.6, 1.9), (5.4, 0.9), (5.5, 0.02)], sides=6, flat=True, name="Charge")
        grp.move(Matrix.Rotation(math.pi / 2 * i, 4, "Z"))
    hexa = [(math.cos(math.radians(60 * i + 30)) * 3.4, math.sin(math.radians(60 * i + 30)) * 3.4) for i in range(6)]
    with Group() as grp:
        plate(st, hexa, 3.6, bev=0.5, soft=0.2, name="Hub")
        plate(g, [(x * 0.72, z * 0.72) for x, z in hexa], 4.6, bev=0.3, soft=0.2, name="Lid")
    grp.move(Matrix.Rotation(-math.pi / 2, 4, "X"))
    ball(A.dot("#ff4a2a"), (0, 0, 2.4), (0.8, 0.8, 0.5), name="Lamp")


def strobe(state="armed"):
    """The marker for an air strike: three lamps on three legs."""
    g, st = lacquer("#6c7a12", 0.6, 0.38), A.steel("#4a4f59", 0.32)
    spread = {"unarmed": 0.0, "arming": -0.25, "armed": -0.4}[state]
    for i in range(3):
        a = math.radians(-90 + 120 * i)
        with Group() as grp:
            soft_box(st, 2.8, 5.4 + spread, -1.6, 1.6, -1.2, 1.0, 0.35, name="Leg")
            soft_box(g, 4.0 + spread, 5.0 + spread, -1.75, 1.75, -1.3, 1.15, 0.25, name="LegBand")
        grp.move(Matrix.Rotation(a, 4, "Z"))
    ball(g, (0, 0, 0), (3.7, 3.7, 2.6), seg=48, name="Shell")
    ring(st, (0, 0, 0), 3.72, 0.42, (0, 0, 0), name="Hoop")
    light = {"unarmed": ("#2c3300", "#5d6c08", "#93a51c", 0.0), "arming": ("#4a5a00", "#a5c010", "#e2ff5a", 0.5), "armed": ("#7a9a00", "#d6ff1c", "#ffffd0", 2.2)}[state]
    lamp = glass(f"strobe-{state}", *light[:3], light[3])
    for i in range(3):
        a = math.radians(90 + 120 * i)
        x, y = 1.65 * math.cos(a), 1.65 * math.sin(a)
        ring(st, (x, y, 2.05), 1.12, 0.3, (0, 0, 0), name="LampRing")
        ball(lamp, (x, y, 2.05), (1.05, 1.05, 0.7), name="Lamp")


def _lump(mat, r, seed, squash=1.0, waves=7, rough=0.05, flat=False):
    rng = random.Random(seed)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=56, ring_count=36, radius=1)
    o = K._done("Lump", mat, 0)
    ws = [(Vector([rng.gauss(0, 1) for _ in range(3)]).normalized(), rng.uniform(0, 6), rng.uniform(1.5, 5.5)) for _ in range(waves)]
    for v in o.data.vertices:
        n = v.co.normalized()
        v.co = n * (1 + sum(rough * math.sin(d.dot(n) * f * 2 + p) / (1 + f * 0.25) for d, p, f in ws))
    o.matrix_world = Matrix.Diagonal((r, r, r * squash, 1))
    return o


def snowball(heavy=False):
    if heavy:
        _lump(glass("iceball", "#3a8fdc", "#8fd0fa", "#eafaff", 0.16), 4.9, 5, 0.94, 6, 0.045)
        _crumbs(20, 8, 4.72, 0.35, 1.25)
        return
    _lump(S.mat_snow("M_Snowball"), 4.7, 3, 0.96, 9, 0.05)
    _crumbs(26, 6, 4.45, 0.4, 1.0)


def _crumbs(count, seed, r, small, large):
    """Snow that sticks to a ball, pressed flat, all the way round."""
    rng = random.Random(seed)
    for _ in range(count):
        n = Vector([rng.gauss(0, 1) for _ in range(3)]).normalized()
        with Group() as g:
            ball(S.mat_snow("M_Snowball"), (0, 0, 0), (rng.uniform(small, large), rng.uniform(small, large), 0.26), name="Snow")
        g.move(Matrix.Translation(n * r) @ n.to_track_quat("Z", "Y").to_matrix().to_4x4())


def potato(kind=1):
    skins = {1: ("#c39a55", "#9c7437", "#dcb878"), 2: ("#93613c", "#6e4425", "#b17f55"), 3: ("#a35f28", "#7a4218", "#c4834a")}
    c, d, l = skins[kind]
    _spud(potato_skin(c, d, l), {1: 4.6, 2: 4.6, 3: 4.2}[kind], 10 + kind, stretch=(1.02, 1.15, 0.9))


def wedge():
    """A potato wedge."""
    y, s = S.mat_paint("M_Wedge", "#ffc62e", rough=0.45, coat=0.3), S.mat_paint("M_WedgeSkin", "#a8641c", rough=0.6)
    with Group() as g:
        pts = [(2.2, 8.2), (1.6, 4.4), (1.4, 0), (1.6, -4.4), (2.2, -8.2), (-0.6, -6.2), (-2.1, -3.2), (-2.5, 0), (-2.1, 3.2), (-0.6, 6.2)]
        plate(y, pts, 2.6, bev=0.5, soft=0.9, name="Wedge")
        plate(s, [(x - 0.35, z) for x, z in pts[4:]] + [(-0.2, 5.6), (-1.5, 3.0), (-1.9, 0), (-1.5, -3.0), (-0.2, -5.6)], 2.9, bev=0.3, soft=0.2, name="Skin")
    g.move(Matrix.Rotation(-math.pi / 2, 4, "X"))


def coconut():
    husk = A.camo("M_Coconut", "#5f3c1f", "#7d5330", "#966a42", scale=1.3)
    _lump(husk, 5.1, 9, 0.95, 9, 0.02)
    rng = random.Random(12)
    f = S.mat_paint("M_Fibre", "#b08555", rough=0.9)
    for _ in range(70):
        n = Vector([rng.gauss(0, 1) for _ in range(3)]).normalized()
        n.z = abs(n.z)
        t = Vector((rng.gauss(0, 0.25), 1, rng.gauss(0, 0.25)))
        t = (t - n * n.dot(t)).normalized()
        p = [(n * 5.12 + t * (k * rng.uniform(0.5, 1.0))) for k in (-1, 0, 1)]
        p = [q.normalized() * 5.16 for q in p]
        sweep(f, [Vector((q.x, q.y, q.z * 0.95)) for q in p], [0.03, 0.09, 0.03], sides=6, name="Fibre")
    for x, y in ((-0.6, 2.6), (1.5, 2.1), (0.1, 0.7)):
        z = math.sqrt(max(5.05**2 - x * x - y * y, 0)) * 0.95
        ball(A.bore(), (x, y, z), (0.74, 0.74, 0.4), name="Eye")


def tomato():
    r = lacquer("#e2231f", 1.0, 0.12)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=64, ring_count=36, radius=1)
    o = K._done("Tomato", r, 0)
    for v in o.data.vertices:
        n = v.co.normalized()
        a = math.atan2(n.x, n.z)
        side = math.sqrt(max(0.0, 1 - n.y * n.y))
        k = 1 + 0.035 * math.cos(a * 6) * side - 0.16 * math.exp(-(((1 - n.y) / 0.09) ** 2))
        v.co = Vector((n.x * k, n.y * k * 0.88, n.z * k))
    o.matrix_world = Matrix.Translation((0, -0.6, 0)) @ Matrix.Rotation(math.radians(-24), 4, "X").inverted() @ Matrix.Diagonal((5.0, 5.0, 4.8, 1))
    leaf = lacquer("#2f9a1e", 0.4, 0.45)
    for i in range(6):
        a = math.tau * i / 6 + 0.3
        line = []
        for t in (j / 8 for j in range(9)):
            q = 0.25 + t * 0.62
            n = Vector((math.sin(q) * math.cos(a), math.cos(q), math.sin(q) * math.sin(a)))
            n = Matrix.Rotation(math.radians(24), 3, "X") @ n
            line.append((Vector((0, -0.6, 0)) + Vector((n.x * 5.0, n.y * 4.6, n.z * 4.9)) * (1.03 + 0.07 * t), n))
        prof = [0.7, 1.1, 1.2, 0.85, 0.05]
        ribbon(leaf, line, [1.9 * w for w in prof], 0.2, name="Leaf")
    n = Matrix.Rotation(math.radians(24), 3, "X") @ Vector((0, 1, 0))
    sweep(lacquer("#2a7a1a", 0.3, 0.5), [Vector((0, -0.6, 0)) + n * 3.4, Vector((0, -0.6, 0)) + n * 5.0, Vector((0.7, -0.2, 0)) + n * 5.8], [0.75, 0.55, 0.65], sides=12, name="Stem")


def bomb_iron():
    """A bomb of the air strike, falling toward -y in its picture."""
    y, st = lacquer("#ffc21c", 0.8, 0.28), A.steel("#4a4f59", 0.32)
    standing(y, [(-6.0, 0.02), (-5.7, 0.8), (-4.4, 1.9), (-2.0, 2.6), (0.4, 2.6), (3.0, 1.9), (4.4, 1.3)], name="Bomb")
    standing(st, [(-2.6, 2.56), (-2.55, 2.68), (-1.65, 2.68), (-1.6, 2.6)], name="Band")
    standing(lacquer("#e2262e", 0.8, 0.28), [(-6.05, 0.02), (-5.75, 0.84), (-4.9, 1.62), (-4.8, 1.55)], name="Nose")
    for i in range(4):
        with Group() as g:
            plate(st, [(0.6, 3.0), (2.8, 5.4), (2.8, 7.4), (0.6, 6.4)], 0.5, bev=0.12, soft=0.2, name="Fin")
        g.move(Matrix.Rotation(math.pi / 2 * i + math.pi / 4, 4, "Y") @ Matrix.Rotation(-math.pi / 2, 4, "X"))
    ring(st, (0, 6.6, 0), 2.4, 0.3, (math.pi / 2, 0, 0), name="TailRing")


# ------------------------------------------------------------------ the list

ICONS = {
    "9mm": ammo_9mm, "762mm": ammo_762mm, "556mm": ammo_556mm, "12gauge": ammo_12gauge, "50AE": ammo_50ae,
    "308sub": ammo_308sub, "flare": ammo_flare, "45acp": ammo_45acp, "frost_breath": ammo_frost, "potato_ammo": ammo_potato,
    "bandage": bandage, "healthkit": healthkit, "soda": soda, "painkiller": painkiller,
    "1xscope": scope1, "2xscope": scope2, "4xscope": scope4, "8xscope": scope8, "15xscope": scope15,
    "backpack00": pack00, "backpack01": pack01, "backpack02": pack02, "backpack03": pack03, "backpack04": pack04,
    "chest01": chest01, "chest02": chest02, "chest03": chest03, "chest04": chest04,
}
# helmets are modelled facing +x; in their icon they look toward the lower right
HELMETS = {
    "helmet01": helmet01, "helmet02": helmet02, "helmet03": helmet03, "helmet04": helmet04,
    "helmet01_red": lambda: helmet01("#e2262e"), "helmet01_blue": lambda: helmet01("#1c9dff"),
    "helmet02_red": lambda: helmet02(("#7d1d1f", "#a32b2c", "#c4494a"), "#4a2a2c"), "helmet02_blue": lambda: helmet02(("#1d4d8a", "#2b68b0", "#4c8cd4"), "#24364d"),
    "helmet03_red": lambda: helmet03("#3a0c12", "#ff4a4a", ("#5c0010", "#ff2b45", "#ffd0c8")), "helmet03_blue": lambda: helmet03("#0c1c3a", "#4a9cff", ("#0c2a66", "#3fa9ff", "#d6f2ff")),
}
THROWN = {
    # name: (how it is made, the size of its stock picture)
    "frag-pin": (lambda: frag("pin"), (128, 128)), "frag-nopin": (lambda: frag("nopin"), (128, 128)), "frag-thrown": (lambda: frag("thrown"), (128, 128)),
    "cryo-pin": (lambda: cryo("pin"), (128, 128)), "cryo-nopin": (lambda: cryo("nopin"), (128, 128)), "cryo-thrown": (lambda: cryo("thrown"), (128, 128)),
    "smoke-pin": (lambda: smoke("pin"), (160, 160)), "smoke-nopin": (lambda: smoke("nopin"), (160, 160)), "smoke-thrown": (lambda: smoke("thrown"), (160, 160)),
    "mirv-pin": (lambda: mirv("pin"), (128, 148)), "mirv-nopin": (lambda: mirv("nopin"), (128, 148)), "mirv-thrown": (lambda: mirv("thrown"), (128, 148)),
    "mirv-mini": (mirv_mini, (96, 96)), "martyrdom": (martyrdom, (128, 128)),
    "strobe-unarmed": (lambda: strobe("unarmed"), (160, 160)), "strobe-arming": (lambda: strobe("arming"), (160, 160)), "strobe-armed": (lambda: strobe("armed"), (160, 160)),
    "ring": (lambda: pull_ring(0, 0, 0, 2.2, 0.46), (128, 128)),
    "snowball": (snowball, (128, 128)), "snowball-heavy": (lambda: snowball(True), (128, 128)),
    "potato": (lambda: potato(1), (128, 128)), "potato-heavy": (lambda: potato(2), (128, 128)), "potato-small": (lambda: potato(3), (128, 128)),
    "wedge": (wedge, (63, 180)), "coconut": (coconut, (110, 110)), "tomato": (tomato, (128, 128)), "bomb": (bomb_iron, (160, 160)),
}
# the icons of what is thrown: the same thing, standing up and turned a little
THROWN_ICONS = {
    "frag": "frag-pin", "cryo_grenade": "cryo-pin", "smoke": "smoke-pin", "mirv": "mirv-pin", "mirv_mini": "mirv-mini", "martyr_nade": "martyrdom",
    "strobe": "strobe-armed", "snowball": "snowball", "snowball_heavy": "snowball-heavy", "potato": "potato", "potato_heavy": "potato-heavy",
    "coconut": "coconut", "tomato": "tomato", "bomb_iron": "bomb",
}

# ------------------------------------------------------------------ pictures

EYE, UP = Vector((0.36, -1.0, 0.6)).normalized(), Vector((0.0, 0.0, 1.0))


def icon(name, build):
    """Seen from the front right and a little above, cut close."""
    S.new_scene(f"{name}-icon", samples=64)
    key = S.key_light(3.5)
    key.rotation_euler = Vector((0.5, 0.62, -0.74)).to_track_quat("-Z", "Y").to_euler()
    K.rim(0.6)
    world = bpy.context.scene.world
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*S.rgb("#b4c1d6")[:3], 1)
    bg.inputs["Strength"].default_value = 0.75
    build()
    pts = [p for p in _seen()]
    x = UP.cross(EYE).normalized()
    y = EYE.cross(x)
    us, vs = [p.dot(x) for p in pts], [p.dot(y) for p in pts]
    w, h = (max(us) - min(us)) * 1.03, (max(vs) - min(vs)) * 1.03
    center = x * (max(us) + min(us)) / 2 + y * (max(vs) + min(vs)) / 2
    K.shot(f"{name}-icon", w, h, 520 / max(w, h), EYE, UP, center, 96)


def _seen():
    """Every point of what is drawn (the bounding boxes of turned parts would be too large)."""
    bpy.context.view_layer.update()
    deps = bpy.context.evaluated_depsgraph_get()
    for o in bpy.context.scene.objects:
        if o.type in ("MESH", "CURVE") and not o.hide_render:
            e = o.evaluated_get(deps)
            me = e.to_mesh()
            for v in me.vertices:
                yield e.matrix_world @ v.co
            e.to_mesh_clear()


def above(name, build, w, h, unit_px=40):
    """From straight above; ten units are one unit of the game."""
    S.new_scene(f"{name}", samples=64)
    K.overhead()
    K.rim(0.7)
    build()
    K.shot(name, w, h, unit_px, (0, 0, 1), (0, 1, 0), (0, 0, 0), 96)


def tilted_icon(build):
    """What lies in its frame stands up for the icon, turned toward the viewer."""
    def make():
        with Group() as g:
            build()
        g.move(Matrix.Rotation(math.radians(-14), 4, "Y") @ Matrix.Rotation(math.pi / 2, 4, "X"))
    return make


def helmet_icon(build):
    def make():
        with Group() as g:
            build()
        g.move(Matrix.Rotation(math.radians(-34), 4, "Z"))
    return make


JOBS = {}
for _n, _f in ICONS.items():
    JOBS[f"icon:{_n}"] = lambda n=_n, f=_f: icon(n, f)
for _n, _f in HELMETS.items():
    if "_" not in _n:
        JOBS[f"icon:{_n}"] = lambda n=_n, f=_f: icon(n, helmet_icon(f))
    JOBS[f"worn:{_n}"] = lambda n=_n, f=_f: above(f"{n}-worn", f, 20, 20)
for _i in WORN:
    JOBS[f"worn:chest0{_i}"] = lambda i=_i: above(f"chest0{i}-worn", lambda: worn_chest(i), 30, 30)
for _i in (1, 2, 3, 4):
    JOBS[f"worn:backpack0{_i}"] = lambda i=_i: above(f"backpack0{i}-worn", lambda: worn_pack(i), 44, 30)
for _n, (_f, _size) in THROWN.items():
    # (6 px of room on every side for the dark edge: finish_gear.py)
    JOBS[f"thrown:{_n}"] = lambda n=_n, f=_f, s=_size: above(f"{n}-thrown", f, (s[0] + 12) / 10, (s[1] + 12) / 10)
for _n, _of in THROWN_ICONS.items():
    JOBS[f"icon:{_n}"] = lambda n=_n, f=THROWN[_of][0]: icon(n, tilted_icon(f))

if __name__ == "__main__":
    want = [a for a in K.ARGS[1:] if not a.startswith("--")]
    for job, draw in JOBS.items():
        if not want or any(job == w or job.startswith(w) or job.split(":")[1] == w for w in want):
            draw()
