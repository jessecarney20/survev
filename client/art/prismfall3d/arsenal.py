"""
Every other gun in the game, modelled from one kit of parts: receivers, rails, magazines,
stocks, scopes, muzzles. (The six holiday guns are in guns.py, the Frostmaw in frostmaw.py.)

Each is rendered twice, like those:
  <id>-top    held in the hands: from above, the muzzle at the top of the picture
  <id>-loot   its icon: from the side and a little from above, with stock, grip and magazine

    blender -b --factory-startup -P client/art/prismfall3d/arsenal.py -- OUT_DIR [ids] [--preview|--held|--icon]
    python3 client/art/prismfall3d/finish_guns.py OUT_DIR

Units and axes are those of guns.py: ten pixels of the held picture are one unit, +x is where
it shoots, +y its left side, z = 0 the middle of the barrel, x = 0 where the right hand holds
it. How long a gun is comes from its barrelLength in shared/defs/gameObjects/gunDefs.ts.
"""

import math
import os
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dragon as D  # noqa: E402
import guns as K  # noqa: E402
import style as S  # noqa: E402
from guns import ACROSS, Group, about, ball, box, curve, lathe, ring, rounded, sweep, tube  # noqa: E402

# barrelLength of each (shared/defs/gameObjects/gunDefs.ts)
BARREL = {
    "mp5": 2.625, "mac10": 2.45, "ump9": 2.7, "vector": 2.5, "vector45": 2.45, "scorpion": 3.5, "vss": 3.7, "m1a1": 2.8,
    "famas": 3.1, "hk416": 2.7, "m4a1": 3.3, "mk12": 3.5, "l86": 3.7, "qbb97": 3.1, "scout_elite": 3.65, "imbel": 3.9,
    "ak47": 3.15, "scar": 3.43, "scarssr": 4.3, "an94": 3.4, "groza": 2.7, "grozas": 3.4, "ash12": 2.8, "bar": 3.7,
    "m249": 3.7, "pkp": 3.4, "dp28": 3.8,
    "model94": 3.78, "blr": 3.85, "mkg45": 3.6, "mosin": 3.95, "sv98": 4.1, "sv98_winter": 4.1, "awc": 4.0, "awc_winter": 4.0,
    "m39": 3.5, "svd": 4.2, "svd_winter": 4.2, "garand": 3.8, "barrett": 4.2,
    "m870": 3.15, "m1100": 3.7, "mp220": 2.7, "saiga": 3.75, "spas12": 2.8, "spas16": 3.65, "m1014": 3.3, "usas": 3.7,
    "m9": 2.2, "m9_cursed": 2.2, "m93r": 2.2, "glock": 2.2, "p30l": 2.4, "ot38": 2.05, "ots38": 2.1, "colt45": 2.55, "m1911": 2.1,
    "deagle": 2.5, "sw500": 2.7, "flare_gun": 2.0,
    "potato_cannon": 3.0, "potato_smg": 3.25, "potato_lmg": 5.0, "bugle": 3.0,
}
LENGTH = {k: (v - 0.62) * 6.4 for k, v in BARREL.items()}
# how far some reach back past the hand (gunOffset there: 8 there are 3.2 here)
BACK = {"famas": 3.2, "qbb97": 3.2, "groza": 3.2, "grozas": 3.2, "potato_cannon": 4.0}

# ------------------------------------------------------------------ surfaces


def steel(color="#828790", rough=0.36):
    """Blued or bare steel, with enough paint in it to stay readable at the size of a thumb."""
    return K._bright(K.steel(color, rough))


def dark(color="#474b53"):
    return steel(color, 0.42)


def poly(color="#4b4c51"):
    return S.mat_paint(f"M_Poly{color}", color, rough=0.48, coat=0.18)


def rubber():
    return S.mat_paint("M_Rubber", "#252a33", rough=0.8)


def bore():
    return S.mat_paint("M_Bore", "#0b0d12", rough=0.9)


WOODS = {
    "walnut": ("#4a2813", "#8c5029", "#bb7a40"),
    "honey": ("#8f4a18", "#cd7d33", "#f0ab60"),
    "cherry": ("#5c2110", "#a2481e", "#d67a3e"),
    "ebony": ("#2a1a14", "#4c3127", "#6d4a3a"),
}


def wood(kind="walnut"):
    name = f"M_Wood_{kind}"
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    deep, mid, pale = WOODS[kind]
    mat, nt, b = K._nodes(name)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (0.2, 1.5, 1.5)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 2.1
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Distortion"].default_value = 0.9
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    ramp = K._ramp(nt, [(0.34, deep), (0.5, mid), (0.68, pale)])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.42
    b.inputs["Coat Weight"].default_value = 0.35
    b.inputs["Coat Roughness"].default_value = 0.18
    return mat


def camo(name, a, b_, c, scale=0.42):
    """Three colours in soft patches."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat, nt, b = K._nodes(name)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = 2.5
    noise.inputs["Distortion"].default_value = 1.4
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = K._ramp(nt, [(0.0, a), (0.45, b_), (0.56, c)], constant=True)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.5
    b.inputs["Coat Weight"].default_value = 0.15
    return mat


def lens():
    return K.glowing("M_Lens", "#23309c", "#5f8dff", "#dbe8ff", 1.1, scale=0.6)


def dot(color="#ff3b30"):
    return S.mat_paint(f"M_Dot{color}", color, rough=0.3, emit=2.4)


# ------------------------------------------------------------------ parts


def plate(mat, outline, w, holes=(), y=0.0, bev=0.14, soft=0.24, name="Plate"):
    """A part cut from a sheet that stands on edge: the outline (x, z), `w` thick, with holes in it."""
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "2D"
    cu.fill_mode = "BOTH"
    bev = min(bev, w * 0.45)
    cu.extrude = w / 2 - bev
    cu.bevel_depth = bev
    cu.bevel_resolution = 2
    cu.offset = -bev
    for pts in (outline, *holes):
        pts = rounded(pts, soft) if soft else pts
        sp = cu.splines.new("POLY")
        sp.points.add(len(pts) - 1)
        sp.use_cyclic_u = True
        sp.use_smooth = True
        for q, p in zip(sp.points, pts):
            q.co = (p[0], p[1], 0, 1)
    o = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = Matrix.Translation((0, y, 0)) @ Matrix.Rotation(math.pi / 2, 4, "X")
    cu.materials.append(mat)
    return o


def boxes(mat, items, bev=0.0, name="Boxes"):
    """Many small blocks in one part: (x0, x1, y0, y1, z0, z1) each."""
    verts, faces = [], []
    for x0, x1, y0, y1, z0, z1 in items:
        n = len(verts)
        verts += [(x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1)]
        faces += [(n, n + 3, n + 2, n + 1), (n + 4, n + 5, n + 6, n + 7), (n, n + 1, n + 5, n + 4),
                  (n + 1, n + 2, n + 6, n + 5), (n + 2, n + 3, n + 7, n + 6), (n + 3, n, n + 4, n + 7)]
    o = D.mesh_object(name, verts, faces, mat, flat=True)
    if bev:
        S.bevel(o, bev, 2)
    return o


def _pillar(mat, loc, rot, r, r2, depth, bev, name):
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=r, radius2=r if r2 is None else r2, depth=depth, location=loc, rotation=rot)
    return K._done(name, mat, bev)


def across(mat, x, z, y0, y1, r, bev=0.05, name="Pin"):
    """A round bar from side to side."""
    return _pillar(mat, (x, (y0 + y1) / 2, z), (math.pi / 2, 0, 0), r, None, abs(y1 - y0), bev, name)


def upright(mat, x, z0, z1, r, r2=None, y=0.0, bev=0.06, name="Post"):
    return _pillar(mat, (x, y, (z0 + z1) / 2), (0, 0, 0), r, r2, z1 - z0, bev, name)


def pins(at, w, r=0.17, mat=None):
    for x, z in at:
        across(mat or steel("#9aa5b5"), x, z, -w / 2 - 0.05, w / 2 + 0.05, r)


def rail(x0, x1, z, w=0.96, mat=None, side=0, pitch=0.62):
    """A Picatinny rail on top, or on the sides (side = its distance from the middle)."""
    m = mat or dark()
    n = max(2, round((x1 - x0) / pitch))
    step = (x1 - x0) / n
    teeth = [(x0 + step * i, x0 + step * (i + 0.56)) for i in range(n)]
    if not side:
        boxes(m, [(x0, x1, -w * 0.36, w * 0.36, z - 0.05, z + 0.14)] + [(a, b, -w / 2, w / 2, z + 0.12, z + 0.32) for a, b in teeth], 0.03, "Rail")
        return
    items = []
    for k in (-1, 1):
        s = sorted((k * (side - 0.05), k * (side + 0.14)))
        t = sorted((k * (side + 0.12), k * (side + 0.3)))
        items.append((x0, x1, *s, z - w * 0.36, z + w * 0.36))
        items += [(a, b, *t, z - w / 2, z + w / 2) for a, b in teeth]
    boxes(m, items, 0.03, "SideRail")


def slots(x0, x1, n, w, z=0.0, h=0.42, fill=0.66, mat=None):
    """A row of dark openings along both sides of a part that is `w` wide."""
    step = (x1 - x0) / n
    items = []
    for i in range(n):
        a, b = x0 + step * (i + (1 - fill) / 2), x0 + step * (i + (1 + fill) / 2)
        for k in (-1, 1):
            items.append((a, b, *sorted((k * (w / 2 - 0.1), k * (w / 2 + 0.03))), z - h / 2, z + h / 2))
    boxes(mat or bore(), items, 0.04, "Slots")


def vents(x0, x1, n, w, z, fill=0.6, mat=None):
    """The same on top."""
    step = (x1 - x0) / n
    boxes(mat or bore(), [(x0 + step * (i + (1 - fill) / 2), x0 + step * (i + (1 + fill) / 2), -w / 2, w / 2, z - 0.1, z + 0.03) for i in range(n)], 0.04, "Vents")


def port(x0, x1, w, z0, z1):
    """The ejection port on the right side, with the bolt in it."""
    y = -w / 2
    boxes(bore(), [(x0, x1, y - 0.03, y + 0.1, z0, z1)], 0.03, "Port")
    boxes(steel("#c3ccd8", 0.26), [(x0 + 0.2, x1 - 0.15, y - 0.07, y + 0.1, z0 + 0.12, z1 - 0.14)], 0.05, "Bolt")


def muzzle_hole(x, r, y=0.0, z=0.0):
    tube(bore(), x - 0.1, x + 0.03, r, y=y, z=z, sides=24, bev=0, name="Bore")


def flash(x0, x1, r=0.6, mat=None, z=0.0):
    """A flash hider with slots round it."""
    m = mat or dark()
    tube(m, x0, x1, r * 0.86, r, z=z, bev=0.06, name="FlashHider")
    n = x1 - x0
    for a in (90, 30, 150):
        c = Vector((0, math.cos(math.radians(a)), math.sin(math.radians(a)))) * r * 0.86
        for k in (1, -1):
            if a == 90 and k == -1:
                continue
            sweep(bore(), [(x0 + n * 0.28, c.y * k, z + c.z * k), (x1 - n * 0.2, c.y * k, z + c.z * k)], 0.15, sides=8, name="Slot")
    muzzle_hole(x1, r * 0.6, z=z)


def can(x0, x1, r=0.95, mat=None, z=0.0, rings=2):
    """A silencer."""
    m = mat or dark("#41444b")
    tube(m, x0, x1, r, z=z, bev=0.16, name="Silencer")
    n = x1 - x0
    for k in range(rings):
        tube(steel("#686c75"), x0 + n * (0.1 + 0.08 * k), x0 + n * (0.1 + 0.08 * k) + 0.22, r * 1.04, z=z, bev=0.05, name="SilencerRing")
    tube(steel("#686c75"), x1 - n * 0.09, x1 - 0.05, r * 1.03, z=z, bev=0.08, name="Cap")
    muzzle_hole(x1, r * 0.42, z=z)


def brake(x0, x1, r=0.8, mat=None, z=0.0, n=3, wide=1.0):
    """A muzzle brake: fins with gaps between them."""
    m = mat or dark()
    tube(m, x0, x1, r * 0.62, z=z, bev=0.05, name="BrakeCore")
    step = (x1 - x0) / n
    for i in range(n):
        box(m, x0 + step * i, x0 + step * (i + 0.6), r * 2 * wide, z - r * 0.8, z + r * 0.8, bev=0.12, name="Fin")
    muzzle_hole(x1, r * 0.42, z=z)


def post(x, z0, z1, w=0.3, ln=0.5, mat=None):
    box(mat or dark(), x - ln / 2, x + ln / 2, w, z0, z1, bev=0.06, name="Post")


def hooded(x, z0, z1, r=0.42, mat=None):
    """A front sight in a ring."""
    m = mat or dark()
    box(m, x - 0.3, x + 0.3, 0.5, z0, z1 - r, bev=0.08, name="SightBase")
    ring(m, (x, 0, z1), r, 0.13, ACROSS, name="Hood")
    post(x, z1 - r, z1 + r * 0.2, 0.12, 0.16, m)


def ghost(x, z, mat=None):
    """A small folding rear sight."""
    m = mat or dark()
    box(m, x - 0.5, x + 0.5, 0.9, z, z + 0.24, bev=0.06, name="SightBase")
    ring(m, (x, 0, z + 0.62), 0.32, 0.12, ACROSS, name="Aperture")


def scope(x0, x1, z, r=0.56, bell=0.96, eye=0.8, base=0.6, mat=None, y=0.0, turret=True):
    m = mat or poly("#393b40")
    n = x1 - x0
    tube(m, x0 + n * 0.16, x1 - n * 0.28, r, y=y, z=z, name="ScopeTube")
    tube(m, x0, x0 + n * 0.17, eye, y=y, z=z, bev=0.12, name="Eyepiece")
    tube(m, x0 + n * 0.17, x0 + n * 0.25, eye, r, y=y, z=z, name="Neck")
    tube(m, x1 - n * 0.36, x1 - n * 0.24, r, bell, y=y, z=z, name="Neck")
    tube(m, x1 - n * 0.25, x1, bell, y=y, z=z, bev=0.12, name="Bell")
    tube(lens(), x1 - 0.1, x1 + 0.05, bell * 0.84, y=y, z=z, bev=0, name="Lens")
    tube(lens(), x0 - 0.05, x0 + 0.1, eye * 0.78, y=y, z=z, bev=0, name="Lens")
    mid = x0 + n * 0.46
    if turret:
        upright(m, mid, z + r * 0.7, z + r + 0.5, 0.46, y=y, bev=0.08, name="Turret")
        across(m, mid, z, y - r - 0.5, y, 0.42, bev=0.08, name="TurretSide")
    for x in (x0 + n * 0.33, x1 - n * 0.42):
        box(steel("#686c75"), x - 0.24, x + 0.24, r * 2.35, base, z + r * 0.5, y=y, bev=0.12, name="Mount")


def reflex(x, z, color="#ff3b30"):
    """A small red dot sight: a window with the dot in it."""
    m = poly("#393b40")
    box(m, x - 0.9, x + 0.9, 1.1, z, z + 0.4, bev=0.1, name="SightBase")
    plate(m, [(x - 0.75, z + 0.3), (x + 0.85, z + 0.3), (x + 0.6, z + 1.65), (x - 0.35, z + 1.65)], 1.2, bev=0.1, name="Window")
    tube(K.glowing("M_Dotglass", "#3a0f18", "#c21d2c", "#ff8a72", 1.4, scale=1.4), x + 0.5, x + 0.86, 0.46, z=z + 0.98, bev=0, name="Glass")
    boxes(dot(color), [(x - 0.3, x + 0.42, -0.14, 0.14, z + 1.58, z + 1.72)], 0.04, "Fibre")


def acog(x0, x1, z, color="#ff4a3a"):
    """A short battle scope with a glowing strip on it."""
    m = poly("#393b40")
    n = x1 - x0
    tube(m, x0, x1 - n * 0.3, 0.62, z=z, bev=0.12, name="AcogTube")
    tube(m, x1 - n * 0.42, x1 - n * 0.28, 0.62, 0.86, z=z, name="Neck")
    tube(m, x1 - n * 0.3, x1, 0.86, z=z, bev=0.12, name="Bell")
    tube(lens(), x1 - 0.1, x1 + 0.05, 0.7, z=z, bev=0, name="Lens")
    box(m, x0 + n * 0.2, x1 - n * 0.24, 0.8, z - 1.1, z, bev=0.12, name="Mount")
    sweep(dot(color), [(x0 + n * 0.3, 0, z + 0.62), (x1 - n * 0.36, 0, z + 0.62)], 0.15, sides=10, name="Fibre")


def mag(mat, x, z, deep, length, lean=6.0, bend=0.0, wide=1.0, ribs=0, foot=None):
    """A magazine from (x, z) down: `lean` degrees forward, bowed by `bend` more on the way."""
    n = 12
    a, k = math.radians(lean), math.radians(bend) / n
    p = Vector((x, z))
    front, back, mid = [], [], []
    for i in range(n + 1):
        d = Vector((math.sin(a), -math.cos(a)))
        s = Vector((math.cos(a), math.sin(a))) * deep / 2
        front.append((p + s)[:])
        back.append((p - s)[:])
        mid.append((p.copy(), s.copy(), d.copy()))
        p = p + d * length / n
        a += k
    plate(mat, back + front[::-1], wide, soft=0.1, name="Magazine")
    for j in range(ribs):
        u = (j + 1) / (ribs + 1) * 2 - 1
        for side in (-1, 1):
            sweep(mat, [((q + s * u).x, side * wide / 2, (q + s * u).y) for q, s, _ in mid[1:-1]], 0.13, sides=8, name="Rib")
    q, s, d = mid[-1]
    s = s * 1.14
    e = d * 0.42
    plate(foot or dark(), [(q - s)[:], (q + s)[:], (q + s + e)[:], (q - s + e)[:]], wide * 1.16, soft=0.08, bev=0.08, name="Foot")


def grip(mat, x, length=3.6, wide=1.2, slant=18, z=-1.2):
    """A pistol grip: swelling into the palm, its foot a little wider."""
    k = length / 3.6
    outline = [(-0.95, 0.35), (0.85, 0.35), (0.62, -0.7), (0.78, -1.3), (0.56, -2.0), (0.7, -2.7), (0.86, -3.45), (-0.7, -3.7), (-1.0, -2.6), (-1.08, -1.7), (-0.78, -0.7)]
    o = plate(mat, [(u, v * k) for u, v in outline], wide, bev=0.32, soft=0.4, name="Grip")
    o.matrix_world = Matrix.Translation((x, 0, z)) @ Matrix.Rotation(math.radians(slant), 4, "Y") @ o.matrix_world
    return o


def loop(mat, x0, x1, top, deep, t=0.3, w=0.46):
    """A trigger guard."""
    low = top - deep
    out = [(x0, top), (x1, top), (x1, low + deep * 0.42), (x1 - 0.5, low), (x0 + 0.42, low), (x0, low + deep * 0.36)]
    hole = [(x0 + t, top - 0.05), (x1 - t, top - 0.05), (x1 - t, low + deep * 0.44), (x1 - 0.6, low + t), (x0 + 0.58, low + t), (x0 + t, low + deep * 0.4)]
    return plate(mat, out, w, holes=[hole], bev=0.08, soft=0.35, name="Guard")


def trigger(x, z=-2.0, mat=None):
    m = mat or dark()
    loop(m, x - 1.15, x + 1.2, z + 0.9, 1.9)
    sweep(steel("#a6acb5", 0.3), curve([(x + 0.2, 0, z + 0.8), (x + 0.28, 0, z + 0.1), (x - 0.1, 0, z - 0.42)], 5), 0.17, sides=10, name="Trigger")


def m4_stock(mat, x0=-0.4, end=-7.8):
    """The sliding stock on its tube."""
    tube(dark(), end + 1.0, x0, 0.52, z=0.1, name="BufferTube")
    plate(mat, [(end + 5.0, 0.78), (end + 0.2, 0.82), (end, 0.5), (end - 0.1, -3.0), (end + 0.8, -3.1), (end + 1.9, -1.3), (end + 4.7, -0.7)], 1.2, name="Stock")
    plate(rubber(), [(end + 0.12, 0.8), (end - 0.4, 0.7), (end - 0.45, -3.0), (end, -3.1)], 1.24, soft=0.12, name="Pad")


def butt(mat, x0, end, top=0.5, neck=-0.9, toe=-3.7, heel=-0.6, w=1.5, pad=True, soft=0.6):
    """A classic wooden stock: from the receiver down to the shoulder."""
    n = x0 - end
    plate(mat, [(x0 + 0.5, top), (x0 + 0.5, neck), (x0 - n * 0.2, neck - 0.45), (x0 - n * 0.42, neck - 0.75), (end + 0.35, toe), (end, toe + 0.2),
                (end + 0.05, heel), (x0 - n * 0.5, heel + 0.55), (x0 - n * 0.24, top - 0.45)], w, bev=0.34, soft=soft, name="Stock")
    if pad:
        plate(rubber(), [(end + 0.15, heel + 0.02), (end - 0.32, heel - 0.04), (end - 0.28, toe + 0.1), (end + 0.3, toe - 0.06)], w * 1.02, soft=0.14, bev=0.12, name="Pad")


def bipod(x, w, ln=5.0, z=-0.55, mat=None, back=True):
    """Folded along the barrel."""
    m = mat or dark()
    box(m, x - 0.35, x + 0.35, w + 0.5, z - 0.3, z + 0.3, bev=0.1, name="BipodHead")
    k = -1 if back else 1
    for y in (-1, 1):
        sweep(m, [(x, y * (w / 2 + 0.12), z), (x + k * ln, y * (w / 2 + 0.3), z - 0.12)], 0.2, sides=12, name="Leg")
        sweep(rubber(), [(x + k * ln, y * (w / 2 + 0.3), z - 0.12), (x + k * (ln + 0.45), y * (w / 2 + 0.3), z - 0.14)], 0.27, sides=12, name="Shoe")


def bolt_handle(x, z=0.35, y=-0.6, reach=1.7, drop=0.5, mat=None, knob=0.36):
    m = mat or steel("#b9c3d0", 0.26)
    sweep(m, curve([(x, y, z), (x - 0.05, y - reach * 0.5, z - drop * 0.35), (x - 0.15, y - reach, z - drop)], 5), 0.19, sides=12, name="BoltHandle")
    ball(m, (x - 0.17, y - reach - 0.16, z - drop - 0.04), knob, name="BoltKnob")


def band(x, w, z0, z1, mat=None, ln=0.5):
    box(mat or dark(), x - ln / 2, x + ln / 2, w, z0, z1, bev=min(0.3, w * 0.2), name="Band")


def carry(mat, x0, x1, z, h, w=0.8, back=0.9, front=0.9, y=0.0):
    """A carrying handle: an arch over the gun."""
    plate(mat, [(x0, z), (x1, z), (x1 - front * 0.6, z + h), (x0 + back * 0.6, z + h)], w,
          holes=[[(x0 + 1.0, z + 0.05), (x1 - 1.0, z + 0.05), (x1 - 0.9 - front * 0.6, z + h - 0.62), (x0 + 0.9 + back * 0.6, z + h - 0.62)]],
          y=y, name="Handle")


# ------------------------------------------------------------------ submachine guns


def mp5(held):
    end = LENGTH["mp5"]
    m, p = dark("#54575e"), poly("#46474c")
    tube(m, -0.6, 7.2, 0.86, z=0.1, bev=0.1, name="Receiver")
    box(m, -0.6, 7.0, 1.55, -0.7, 0.35, bev=0.2)
    port(3.4, 5.4, 1.62, -0.1, 0.42)
    plate(p, [(-0.5, -0.45), (5.2, -0.45), (4.9, -1.5), (0.3, -1.5), (-0.5, -1.1)], 1.4)
    tube(m, 6.6, 11.6, 0.42, z=0.66)
    box(p, 6.9, 11.0, 1.9, -1.2, 0.12, bev=0.42, name="Handguard")
    slots(7.2, 10.8, 3, 1.9, z=-0.55, h=0.26)
    sweep(steel("#b9c3d0"), [(8.1, 0.2, 0.86), (8.3, 1.15, 1.0)], 0.2, sides=12, name="Cocking")
    hooded(11.25, 0.5, 1.32, 0.44, m)
    ball(m, (0.7, 0, 1.0), (0.55, 0.42, 0.42))
    across(m, 0.7, 1.15, -0.42, 0.42, 0.3)
    tube(dark(), 11.0, end, 0.42)
    tube(dark(), end - 0.9, end, 0.5)
    muzzle_hole(end, 0.3)
    if held:
        return
    mag(steel("#767b84"), 5.9, -0.8, 1.15, 5.4, 9, 24, 0.85, ribs=1)
    grip(p, 1.6, 3.8, 1.25, 16)
    trigger(3.2, -2.1)
    plate(p, [(-0.4, 0.75), (-0.4, -0.7), (-2.2, -1.1), (-5.9, -3.0), (-6.5, -2.8), (-6.4, 0.72)], 1.25, bev=0.3, name="Stock")
    plate(rubber(), [(-6.3, 0.75), (-6.8, 0.65), (-6.9, -2.9), (-6.4, -2.95)], 1.3, soft=0.12)


def mac10(held):
    end = LENGTH["mac10"]
    m, w = steel("#6c778a", 0.42), S.mat_paint("M_Wrap", "#6d7550", rough=0.85)
    box(m, -1.2, 6.4, 2.0, -1.0, 1.15, bev=0.16, name="Receiver")
    box(m, -1.0, 6.2, 1.5, 1.05, 1.32, bev=0.12)
    boxes(bore(), [(1.6, 5.0, -0.2, 0.2, 1.28, 1.35)], 0.03)
    upright(steel("#b9c3d0"), 3.6, 1.2, 1.75, 0.42)
    boxes(bore(), [(3.5, 3.7, -0.4, 0.4, 1.72, 1.8)])
    port(2.2, 4.6, 2.0, 0.0, 0.8)
    post(5.9, 1.3, 1.75)
    tube(dark(), 6.2, 7.2, 0.62)
    # a silencer wrapped in cloth
    tube(dark(), 6.9, end, 0.86, bev=0.14)
    for k in range(5):
        tube(w, 7.35 + k * 0.66, 7.35 + k * 0.66 + 0.7, 1.0, 0.95, bev=0.14, name="Wrap")
    muzzle_hole(end, 0.42)
    if held:
        return
    plate(m, [(1.1, -0.8), (3.5, -0.8), (3.3, -4.0), (1.2, -4.0)], 1.35)
    plate(rubber(), [(1.1, -1.3), (1.75, -1.3), (1.6, -3.9), (0.95, -3.9)], 1.42, soft=0.15)
    mag(dark(), 2.25, -3.9, 1.5, 3.4, 0, 0, 0.95)
    trigger(4.4, -1.75)
    for y in (-0.75, 0.75):
        sweep(dark(), curve([(-1.0, y, 0.5), (-3.4, y, 0.5), (-5.0, y, 0.2)], 5), 0.2, sides=10, name="Wire")
        sweep(dark(), [(-5.0, y, 0.2), (-5.2, y, -2.4)], 0.2, sides=10, name="Wire")
    across(rubber(), -5.2, -2.4, -0.95, 0.95, 0.3)
    across(dark(), -5.0, 0.2, -0.75, 0.75, 0.2)


def ump9(held):
    end = LENGTH["ump9"]
    p, d = poly("#5a5f55"), poly("#3c3d42")
    plate(p, [(-0.5, 0.7), (0.2, 1.05), (8.4, 1.05), (8.8, 0.7), (8.8, -0.7), (6.9, -1.1), (6.6, -1.9), (5.1, -1.9), (4.8, -1.4), (0.2, -1.4), (-0.5, -1.0)], 1.75, bev=0.2)
    rail(0.8, 7.0, 1.02)
    box(d, 8.6, 11.2, 1.55, -0.85, 0.8, bev=0.3, name="Handguard")
    slots(8.8, 11.0, 2, 1.55, z=-0.1)
    port(3.4, 5.4, 1.75, 0.0, 0.6)
    boxes(bore(), [(1.0, 7.8, -0.92, 0.92, -0.42, -0.3)], 0.02)
    sweep(steel("#b9c3d0"), [(7.4, 0.8, 0.5), (7.5, 1.4, 0.6)], 0.2, sides=12)
    hooded(10.7, 0.7, 1.5, 0.38)
    ghost(0.5, 1.3)
    tube(dark(), 11.0, end, 0.46)
    muzzle_hole(end, 0.3)
    if held:
        return
    mag(p, 5.9, -1.6, 1.3, 5.2, 13, 6, 0.95, ribs=1)
    grip(d, 1.7, 3.8, 1.25, 16)
    trigger(3.35, -2.2)
    plate(d, [(-0.4, 0.8), (-0.4, -0.6), (-2.0, -0.8), (-6.4, -3.3), (-7.1, -3.1), (-6.9, 0.8)], 1.1,
          holes=[[(-2.4, 0.0), (-6.0, 0.05), (-6.1, -2.1), (-3.0, -0.6)]], bev=0.2, name="Stock")
    plate(rubber(), [(-6.8, 0.82), (-7.3, 0.7), (-7.5, -3.1), (-7.0, -3.2)], 1.2, soft=0.12)


def _vector(held, end, low, name):
    p, d = poly(low), poly("#3c3d42")
    box(d, -0.6, 8.4, 1.6, -0.15, 1.05, bev=0.18, name="Upper")
    rail(-0.4, 8.2, 1.02)
    port(3.0, 5.0, 1.6, 0.15, 0.75)
    sweep(steel("#b9c3d0"), [(7.0, 0.7, 0.4), (7.1, 1.35, 0.45)], 0.2, sides=12)
    post(7.9, 1.3, 1.95)
    ghost(0.2, 1.3)
    tube(d, 8.2, 9.4, 0.78, bev=0.12)
    tube(dark(), 9.2, end, 0.6, bev=0.1)
    for k in range(3):
        tube(dark(), 9.7 + k * 0.6, 9.95 + k * 0.6, 0.7, bev=0.05)
    muzzle_hole(end, 0.36)
    # the tall lower part with the action going down into it
    plate(p, [(-0.5, 0.0), (8.3, 0.0), (8.3, -1.4), (7.3, -4.6), (4.6, -4.6), (3.3, -1.7), (2.3, -1.4), (-0.5, -1.2)], 1.5,
          holes=[], bev=0.2, name="Lower")
    if held:
        return
    boxes(bore(), [(5.6, 6.1, -0.8, 0.8, -3.6, -1.2)], 0.06)
    boxes(d, [(6.75, 7.05, -0.82, 0.82, -3.2, -0.6)], 0.06)
    mag(d, 5.75, -4.4, 1.15, 4.2, 10, 0, 0.95)
    grip(p, 0.9, 3.7, 1.25, 14, z=-0.9)
    plate(p, [(-0.2, -3.9), (3.9, -3.5), (4.4, -4.3), (-0.2, -4.6)], 0.8, bev=0.14)
    trigger(2.7, -1.9)
    plate(d, [(-0.5, 0.9), (-0.5, 0.0), (-2.0, -0.3), (-2.6, -1.0), (-6.8, -1.9), (-7.2, -1.7), (-7.0, 0.9)], 1.1, bev=0.2, name="Stock")
    plate(rubber(), [(-6.9, 0.92), (-7.4, 0.8), (-7.6, -2.6), (-7.1, -2.7)], 1.2, soft=0.12)


def vector(held):
    _vector(held, LENGTH["vector"], "#b59468", "vector")


def vector45(held):
    _vector(held, LENGTH["vector45"], "#6b5f86", "vector45")


def scorpion(held):
    end = LENGTH["scorpion"]
    p, d = poly("#74787f"), poly("#3c3d42")
    plate(p, [(-0.5, 0.8), (0.0, 1.0), (7.4, 1.0), (7.4, -0.8), (6.0, -1.1), (5.9, -1.9), (4.2, -1.9), (3.9, -1.4), (0.0, -1.4), (-0.5, -1.0)], 1.6, bev=0.18)
    box(p, 7.4, 13.0, 1.6, -0.75, 1.0, bev=0.24, name="Handguard")
    slots(7.8, 12.8, 4, 1.6, z=0.05)
    rail(-0.3, 12.8, 0.98)
    port(3.0, 5.2, 1.6, 0.0, 0.6)
    sweep(steel("#b9c3d0"), [(8.2, 0.7, 0.45), (8.3, 1.35, 0.5)], 0.2, sides=12)
    hooded(12.2, 1.2, 1.95, 0.36)
    ghost(0.6, 1.3)
    can(12.8, end, 0.86)
    if held:
        return
    mag(S.mat_paint("M_Smoke", "#8a7f6c", rough=0.3, coat=0.6), 5.05, -1.6, 1.2, 5.0, 10, 16, 0.9, ribs=2)
    grip(d, 1.6, 3.7, 1.25, 16)
    trigger(3.0, -2.1)
    plate(d, [(-0.4, 0.8), (-0.4, -0.4), (-6.2, -2.8), (-6.8, -2.6), (-6.7, 0.8)], 1.0,
          holes=[[(-1.8, 0.1), (-5.9, 0.1), (-5.9, -1.8)]], bev=0.18, name="Stock")
    plate(rubber(), [(-6.6, 0.82), (-7.1, 0.7), (-7.2, -2.7), (-6.7, -2.8)], 1.1, soft=0.12)


def vss(held):
    end = LENGTH["vss"]
    m, w = dark("#54575e"), wood("cherry")
    box(m, -0.5, 6.0, 1.6, -1.05, 0.75, bev=0.2, name="Receiver")
    tube(m, -0.3, 5.8, 0.8, z=0.35, bev=0.12)
    port(2.8, 4.8, 1.62, -0.1, 0.5)
    sweep(steel("#b9c3d0"), [(4.2, -0.7, 0.35), (4.3, -1.35, 0.4)], 0.19, sides=12)
    box(w, 5.9, 9.2, 2.0, -1.15, 0.3, bev=0.45, name="Handguard")
    # the barrel is one long silencer
    tube(dark("#41444b"), 5.9, end, 1.02, bev=0.18, name="Silencer")
    for x in (9.4, 10.0, end - 1.0):
        tube(steel("#686c75"), x, x + 0.26, 1.08, bev=0.06)
    post(end - 2.6, 0.9, 1.55, 0.3, 0.7)
    muzzle_hole(end, 0.4)
    scope(-0.2, 7.0, 2.25, 0.5, 0.82, 0.7, base=1.0)
    if held:
        return
    mag(m, 4.7, -0.9, 1.6, 2.6, 8, 14, 1.0, ribs=1)
    trigger(2.6, -1.9)
    plate(w, [(0.3, 0.3), (0.3, -1.0), (0.5, -4.6), (-0.9, -4.7), (-2.4, -3.0), (-7.4, -3.6), (-7.8, -3.4), (-7.6, 0.1), (-3.0, 0.5)], 1.3,
          holes=[[(-1.0, -0.8), (-1.7, -2.2), (-6.4, -2.4), (-6.3, -0.8)]], bev=0.26, soft=0.4, name="Stock")
    plate(rubber(), [(-7.4, 0.15), (-8.0, 0.1), (-8.1, -3.5), (-7.6, -3.6)], 1.36, soft=0.12)


def m1a1(held):
    end = LENGTH["m1a1"]
    m, w = dark("#61656d"), wood("honey")
    box(m, -0.6, 7.4, 1.6, -0.9, 0.85, bev=0.2, name="Receiver")
    tube(m, -0.5, 7.2, 0.76, z=0.3, bev=0.1)
    port(3.6, 5.8, 1.6, 0.0, 0.6)
    boxes(bore(), [(1.0, 5.2, -0.86, -0.7, 0.05, 0.2)])
    ball(steel("#b9c3d0"), (4.4, -1.15, 0.35), 0.32)
    # a barrel with cooling rings and the slotted end
    tube(dark(), 7.2, end - 1.2, 0.46)
    for k in range(9):
        tube(dark(), 7.5 + k * 0.48, 7.72 + k * 0.48, 0.74, bev=0.05, name="Ring")
    tube(m, end - 1.7, end, 0.62, bev=0.1)
    boxes(bore(), [(end - 1.45 + k * 0.38, end - 1.24 + k * 0.38, -0.5, 0.5, 0.5, 0.66) for k in range(3)])
    muzzle_hole(end, 0.34)
    post(end - 0.7, 0.55, 1.35, 0.24, 0.5)
    post(0.4, 0.95, 1.6, 0.9, 0.5)
    box(w, 7.6, 11.4, 1.7, -1.75, -0.42, bev=0.42, name="Foregrip")
    if held:
        return
    mag(dark(), 6.1, -0.8, 1.35, 5.6, 0, 0, 0.9, ribs=1)
    grip(w, 1.4, 3.7, 1.25, 20, z=-0.9)
    trigger(3.3, -1.7)
    butt(w, -0.5, -8.2, top=0.2, neck=-0.8, toe=-4.2, heel=-1.4, w=1.45)


# ------------------------------------------------------------------ assault rifles


def ar15(held, end, body, guard, g1, muzzle="flash", optic=None, mag_mat=None, mag_len=4.4, front=False, fore=False, furniture=None, g_mat=None, low=None):
    m, d, f = poly(body), dark(), furniture or poly("#404247")
    h = g_mat or m
    box(m, -0.5, 5.4, 1.7, -0.5, 0.92, bev=0.2, name="Upper")
    plate(low or m, [(-0.5, -0.3), (5.5, -0.3), (5.5, -2.4), (3.5, -2.4), (3.2, -1.6), (0.0, -1.6), (-0.5, -1.2)], 1.45, bev=0.18, name="Lower")
    rail(-0.4, 5.3, 0.9)
    port(2.4, 4.6, 1.7, 0.0, 0.6)
    pins([(0.5, -1.05), (3.1, -0.9)], 1.45)
    boxes(d, [(-0.9, -0.3, -0.7, 0.7, 0.5, 0.9)], 0.08, "Cocking")
    if guard == "ribs":
        prof = [(5.4, 0.86)]
        n = 9
        for k in range(n):
            a = 5.5 + (g1 - 5.7) * k / n
            b = 5.5 + (g1 - 5.7) * (k + 0.62) / n
            prof += [(a, 1.04), (b, 1.04), (b + 0.02, 0.92), (a + (g1 - 5.7) / n - 0.02, 0.92)]
        prof += [(g1 - 0.2, 1.04), (g1, 0.7)]
        lathe(h, prof, squash=(1.0, 1.05), name="Handguard")
    elif guard == "quad":
        box(h, 5.4, g1, 1.6, -0.8, 0.88, bev=0.16, name="Handguard")
        rail(5.5, g1, 0.9, mat=h)
        rail(5.6, g1, 0.0, side=0.8, mat=h)
        vents(5.7, g1 - 0.1, 3, 0.0, 0.9)
    else:
        box(h, 5.4, g1, 1.62, -0.85, 0.92, bev=0.34, name="Handguard")
        slots(5.8, g1 - 0.2, max(3, round((g1 - 6) / 1.5)), 1.62, z=0.0)
        rail(5.5, g1 - 0.1, 0.9)
    tube(d, g1 - 0.3, end - 0.4, 0.42, name="Barrel")
    if front:
        x = g1 + 0.7
        plate(d, [(x - 0.9, 0.2), (x + 0.6, 0.2), (x + 0.35, 1.9), (x + 0.05, 1.9)], 0.45, bev=0.1, name="FrontSight")
        tube(d, x - 0.5, x + 0.5, 0.6)
        ghost(0.5, 1.22)
    if muzzle == "can":
        can(end - 5.0, end, 0.9)
    elif muzzle == "brake":
        brake(end - 1.9, end, 0.72, n=3)
    else:
        flash(end - 1.7, end, 0.6)
    if optic == "reflex":
        reflex(2.4, 1.2)
    elif optic == "acog":
        acog(0.6, 4.6, 2.2)
    elif optic == "scope":
        scope(-0.4, 7.4, 2.25, 0.56, 0.98, 0.8, base=1.1)
    if held:
        return
    mag(mag_mat or f, 4.5, -2.1, 1.55, mag_len, 8, 14, 1.0, ribs=2)
    grip(f, 1.0, 3.6, 1.25, 20, z=-1.4)
    trigger(2.4, -2.3)
    m4_stock(f)
    if fore:
        upright(f, g1 - 1.4, -3.8, -0.8, 0.46, 0.5, bev=0.12, name="Foregrip")


def hk416(held):
    ar15(held, LENGTH["hk416"], "#c7a672", "quad", 10.6, optic="reflex", furniture=poly("#8f7850"), mag_mat=poly("#4c4d53"))


def m4a1(held):
    ar15(held, LENGTH["m4a1"], "#4b4c51", "ribs", 10.4, muzzle="can", front=True, fore=True, furniture=poly("#3c3d42"), g_mat=poly("#404247"))


def mk12(held):
    ar15(held, LENGTH["mk12"], "#8f8b7e", "mlok", 13.2, optic="scope", furniture=poly("#6d6a60"), mag_mat=dark(), mag_len=3.0)


def mkg45(held):
    ar15(held, LENGTH["mkg45"], "#4a4760", "mlok", 14.4, muzzle="brake", optic="acog", furniture=poly("#37354a"), mag_mat=dark(), mag_len=3.0)


def _ak(held, end, furn, mag_mat, metal=None, g0=6.7, g1=11.2, straight=False, stock="wood", muzzle="slant", rails=False):
    m, d = metal or dark("#54575e"), dark()
    plate(m, [(-0.5, 0.3), (6.4, 0.3), (6.4, -1.3), (-0.5, -1.3)], 1.55, bev=0.12, name="Receiver")
    tube(m, -0.4, 5.6, 0.84, z=0.32, bev=0.14, name="Cover")
    for x in (1.0, 2.0, 3.0, 4.0):
        tube(m, x, x + 0.2, 0.9, z=0.32, bev=0.05, name="CoverRib")
    port(3.0, 5.0, 1.58, -0.05, 0.4)
    sweep(steel("#b9c3d0"), [(4.4, -0.7, 0.25), (4.5, -1.45, 0.3)], 0.2, sides=12, name="Handle")
    box(d, 5.4, 7.0, 1.2, 0.0, 1.3, bev=0.14, name="RearSight")
    post(5.7, 1.2, 1.55, 0.7, 0.4)
    box(furn, g0, g1, 1.95, -1.15, 0.15, bev=0.45, name="Handguard")
    tube(furn, g0 + 0.4, g1 - 0.5, 0.74, z=0.74, bev=0.2, name="UpperGuard")
    if rails:
        slots(g0 + 0.3, g1 - 0.2, 3, 1.95, z=-0.45, h=0.3)
    tube(d, g1 - 0.6, 13.2, 0.42, z=0.74, name="GasTube")
    box(d, 12.7, 13.6, 0.9, -0.4, 1.1, bev=0.14, name="GasBlock")
    tube(d, g1 - 0.2, end - 1.2, 0.44, name="Barrel")
    x = end - 2.4
    box(d, x - 0.35, x + 0.35, 0.8, -0.5, 0.7, bev=0.12)
    hooded(x, 0.6, 1.45, 0.4, d)
    if muzzle == "slant":
        tube(d, end - 1.3, end, 0.56, bev=0.12, name="Muzzle")
        muzzle_hole(end, 0.32)
    elif muzzle == "eight":
        for z in (-0.32, 0.34):
            tube(d, end - 1.7, end, 0.5, z=z, bev=0.12, name="Muzzle")
        muzzle_hole(end, 0.3, z=0.34)
        muzzle_hole(end, 0.3, z=-0.32)
    else:
        flash(end - 1.6, end, 0.66)
    if held:
        return
    if straight:
        mag(mag_mat, 4.6, -1.0, 1.9, 4.6, 6, 10, 1.15, ribs=2)
    else:
        mag(mag_mat, 4.6, -1.0, 1.75, 5.6, 6, 44, 1.0, ribs=2)
    grip(furn, 1.3, 3.4, 1.15, 16)
    trigger(2.9, -2.1)
    if stock == "wood":
        plate(furn, [(-0.3, 0.15), (-0.3, -1.1), (-2.6, -1.5), (-7.9, -4.0), (-8.4, -3.8), (-8.2, -1.0), (-3.2, -0.2)], 1.4, bev=0.32, soft=0.45, name="Stock")
        plate(d, [(-8.1, -1.0), (-8.55, -1.1), (-8.75, -3.9), (-8.25, -4.05)], 1.45, soft=0.12)
    else:
        plate(furn, [(-0.3, 0.2), (-0.3, -1.1), (-2.4, -1.4), (-7.6, -3.4), (-8.1, -3.2), (-7.9, -0.2), (-3.0, 0.1)], 1.2, bev=0.24,
              holes=[[(-2.6, -0.5), (-6.9, -0.8), (-7.0, -2.3), (-3.0, -1.0)]] if stock == "hole" else (), name="Stock")
        plate(rubber(), [(-7.8, -0.2), (-8.3, -0.3), (-8.45, -3.3), (-7.95, -3.45)], 1.26, soft=0.12)


def ak47(held):
    _ak(held, LENGTH["ak47"], wood("honey"), S.mat_paint("M_Bakelite", "#b0502a", rough=0.35, coat=0.5))


def an94(held):
    _ak(held, LENGTH["an94"], poly("#6b3f49"), poly("#5a343e"), g1=11.8, stock="hole", muzzle="eight", rails=True)


def saiga(held):
    _ak(held, LENGTH["saiga"], poly("#494a50"), poly("#a5322f"), g1=13.0, straight=True, stock="solid", muzzle="flash", rails=True)


def _scar(held, end, body, trim, sniper=False):
    m, d, t = poly(body), dark(), poly(trim)
    top = 14.0 if sniper else 11.8
    box(m, -0.5, top, 1.66, -0.4, 1.2, bev=0.16, name="Upper")
    rail(-0.3, top - 0.2, 1.18)
    rail(7.6, top - 0.2, 0.25, side=0.83)
    slots(2.0, 7.4, 4, 1.66, z=0.75, h=0.24)
    port(3.0, 5.2, 1.66, -0.1, 0.45)
    sweep(steel("#b9c3d0"), [(6.2, 0.7, 0.35), (6.3, 1.4, 0.4)], 0.2, sides=12)
    plate(t, [(-0.4, -0.2), (6.0, -0.2), (6.0, -2.3), (4.0, -2.3), (3.7, -1.6), (-0.1, -1.6), (-0.4, -1.2)], 1.45, bev=0.18, name="Lower")
    box(t, 6.0, top - 0.3, 1.5, -0.9, -0.3, bev=0.16, name="Under")
    tube(d, top - 0.3, end - 0.6, 0.46, name="Barrel")
    box(d, top + 0.3, top + 1.2, 0.95, -0.4, 0.95, bev=0.14, name="GasBlock")
    if sniper:
        can(end - 5.2, end, 0.92)
        scope(0.2, 9.0, 2.6, 0.6, 1.08, 0.86, base=1.4)
        bipod(top - 0.8, 1.6, 5.0, z=-1.05)
    else:
        flash(end - 1.9, end, 0.64)
        hooded(top + 0.75, 0.9, 1.9, 0.38)
        ghost(0.4, 1.5)
        acog(2.0, 5.8, 2.45)
    if held:
        return
    mag(d if sniper else t, 5.0, -2.0, 1.75, 3.4 if sniper else 4.0, 6, 4, 1.1, ribs=2)
    grip(t, 1.2, 3.6, 1.25, 20, z=-1.4)
    trigger(2.7, -2.3)
    plate(t, [(-0.4, 1.0), (-0.4, -1.0), (-2.4, -1.3), (-4.0, -2.3), (-6.8, -3.3), (-7.6, -3.2), (-7.6, 0.6), (-6.4, 1.1)], 1.3,
          holes=[[(-2.4, -0.1), (-5.6, -0.1), (-5.6, -1.6), (-4.2, -1.5)]], bev=0.24, name="Stock")
    plate(rubber(), [(-7.4, 0.6), (-7.95, 0.5), (-8.0, -3.2), (-7.5, -3.3)], 1.36, soft=0.12)


def scar(held):
    _scar(held, LENGTH["scar"], "#c49f66", "#a9885a")


def scarssr(held):
    _scar(held, LENGTH["scarssr"], "#59634f", "#48513f", sniper=True)


def imbel(held):
    end = LENGTH["imbel"]
    m, p, d = steel("#696e77", 0.4), poly("#5c6a4c"), dark()
    box(m, -0.5, 6.6, 1.65, -0.6, 0.95, bev=0.18, name="Receiver")
    plate(m, [(-0.5, -0.4), (6.0, -0.4), (6.0, -2.0), (3.9, -2.0), (3.6, -1.5), (-0.1, -1.5), (-0.5, -1.1)], 1.45)
    port(3.0, 5.2, 1.65, 0.0, 0.6)
    box(p, 6.6, 13.2, 1.8, -0.95, 0.85, bev=0.4, name="Handguard")
    slots(7.0, 13.0, 5, 1.8, z=0.2, h=0.3)
    vents(7.0, 13.0, 5, 0.5, 0.86)
    rail(0.6, 6.4, 0.92)
    ghost(0.0, 1.0)
    tube(d, 13.0, end - 1.6, 0.44)
    box(d, 14.0, 14.9, 0.85, -0.35, 0.9, bev=0.12)
    hooded(14.45, 0.8, 1.7, 0.38)
    flash(end - 2.0, end, 0.6)
    if held:
        return
    mag(m, 5.0, -1.8, 1.6, 4.2, 6, 12, 1.0, ribs=2)
    grip(p, 1.2, 3.6, 1.25, 18, z=-1.3)
    trigger(2.7, -2.2)
    plate(p, [(-0.4, 0.8), (-0.4, -0.9), (-2.4, -1.1), (-7.6, -3.2), (-8.2, -3.0), (-8.0, 0.4), (-3.0, 0.7)], 1.35, bev=0.28, soft=0.4, name="Stock")
    plate(rubber(), [(-7.9, 0.4), (-8.4, 0.3), (-8.6, -3.1), (-8.1, -3.25)], 1.4, soft=0.12)


def bar(held):
    end = LENGTH["bar"]
    m, w, d = dark("#61656d"), wood("walnut"), dark()
    plate(m, [(-0.6, 0.6), (0.4, 1.0), (7.0, 1.0), (7.4, 0.6), (7.4, -1.2), (5.8, -1.5), (0.2, -1.5), (-0.6, -1.0)], 1.7, bev=0.16, name="Receiver")
    port(3.6, 5.8, 1.7, 0.0, 0.6)
    sweep(steel("#b9c3d0"), [(4.4, 0.8, 0.2), (4.5, 1.45, 0.25)], 0.22, sides=12)
    box(w, 7.4, 12.4, 1.9, -1.25, 0.3, bev=0.44, name="Forearm")
    for k in range(4):
        box(w, 8.2 + k * 0.9, 8.5 + k * 0.9, 1.98, -1.05, 0.1, bev=0.1, name="Groove")
    tube(d, 7.2, end - 1.6, 0.52, z=0.35)
    tube(d, 12.2, 15.6, 0.42, z=-0.5, name="Gas")
    box(d, 15.2, 16.1, 0.9, -0.95, 0.8, bev=0.14)
    tube(d, end - 2.2, end, 0.68, z=0.35, bev=0.12)
    muzzle_hole(end, 0.38, z=0.35)
    hooded(end - 2.6, 0.7, 1.7, 0.36)
    box(d, 0.2, 1.6, 0.9, 0.95, 1.35, bev=0.12)
    ghost(0.9, 1.3)
    bipod(end - 3.4, 1.0, 5.0, z=-0.2)
    if held:
        return
    mag(m, 5.0, -1.3, 1.9, 3.8, 4, 0, 1.1, ribs=1)
    trigger(2.6, -2.2)
    plate(w, [(0.2, 0.6), (0.6, -1.3), (0.4, -3.4), (-0.9, -3.7), (-1.9, -1.8), (-8.0, -4.0), (-8.5, -3.8), (-8.3, -0.8), (-2.6, 0.2)], 1.45, bev=0.32, soft=0.5, name="Stock")
    plate(d, [(-8.2, -0.8), (-8.65, -0.9), (-8.85, -3.9), (-8.35, -4.05)], 1.5, soft=0.12)


def m39(held):
    end = LENGTH["m39"]
    m, d = poly("#565d63"), dark()
    box(m, -0.5, 11.8, 1.7, -0.95, 0.35, bev=0.2, name="Chassis")
    tube(d, 0.2, 7.0, 0.74, z=0.45, bev=0.14, name="Receiver")
    port(2.6, 5.0, 1.5, 0.2, 0.7)
    sweep(steel("#b9c3d0"), [(4.6, -0.6, 0.45), (4.6, -1.5, 0.4)], 0.22, sides=12)
    box(m, 6.8, 11.8, 1.5, 0.2, 1.05, bev=0.18, name="Handguard")
    rail(1.4, 11.6, 1.05)
    rail(7.2, 11.6, -0.2, side=0.85)
    slots(7.2, 11.6, 3, 1.5, z=0.62, h=0.22)
    tube(d, 11.6, end - 2.4, 0.46)
    box(d, 12.4, 13.2, 0.8, -0.7, 0.7, bev=0.12)
    flash(end - 3.0, end, 0.56)
    hooded(end - 3.4, 0.4, 1.35, 0.34)
    ghost(0.2, 1.0)
    if held:
        return
    mag(d, 5.0, -0.8, 1.8, 3.6, 4, 2, 1.1, ribs=1)
    grip(m, 1.3, 3.6, 1.25, 18, z=-0.9)
    trigger(2.9, -1.8)
    m4_stock(m)


# ------------------------------------------------------------------ bullpups


def famas(held):
    end = LENGTH["famas"]
    p, d = poly("#56604f"), dark()
    k = poly("#3e4539")
    plate(p, [(-6.6, 0.8), (3.0, 0.9), (11.0, 0.9), (11.4, 0.4), (11.4, -0.7), (6.4, -1.1), (3.4, -1.3), (-0.6, -1.4), (-3.8, -1.9), (-6.6, -2.9), (-7.2, -2.7), (-7.0, 0.5)], 1.9, bev=0.24, soft=0.4, name="Body")
    carry(p, 0.6, 11.2, 0.75, 2.3, 0.95, back=1.6, front=0.6)
    boxes(bore(), [(2.4, 9.6, -0.16, 0.16, 3.02, 3.1)], 0.02)
    sweep(steel("#b9c3d0"), [(5.6, 0, 2.2), (5.9, 0, 2.6)], 0.22, sides=12)
    boxes(k, [(-5.6, -1.6, -1.0, 1.0, -0.5, 0.35)], 0.12, "Cheek")
    tube(d, 11.0, end - 1.6, 0.5)
    for x in (12.0, 12.6):
        tube(d, x, x + 0.24, 0.66, bev=0.05)
    flash(end - 1.7, end, 0.62)
    # legs folded along the handle
    for y in (-0.72, 0.72):
        sweep(d, [(10.6, y, 1.3), (3.4, y, 1.35)], 0.17, sides=10, name="Leg")
    if held:
        return
    pins([(-0.2, -0.6), (2.4, -0.5)], 1.9)
    mag(d, -2.6, -1.5, 1.6, 3.9, 4, 6, 1.0, ribs=1)
    grip(k, 2.6, 3.5, 1.25, 14, z=-1.0)
    trigger(4.3, -1.95)
    plate(rubber(), [(-6.8, 0.6), (-7.4, 0.4), (-7.55, -2.8), (-7.0, -2.95)], 1.95, soft=0.14)


def l86(held):
    end = LENGTH["l86"]
    p, m, d = poly("#6f7c4f"), dark("#61656d"), dark()
    plate(m, [(-6.6, 0.7), (6.4, 0.9), (6.4, -0.9), (3.4, -1.1), (-0.8, -1.4), (-6.6, -1.6)], 1.6, bev=0.16, soft=0.3, name="Body")
    plate(p, [(-7.0, 0.75), (-4.6, 0.75), (-4.4, -1.9), (-6.8, -2.6), (-7.4, -2.4)], 1.75, bev=0.24, name="Butt")
    box(p, 6.2, 10.6, 1.9, -1.0, 0.75, bev=0.38, name="Handguard")
    slots(6.6, 10.4, 3, 1.9, z=0.2, h=0.3)
    box(p, -1.6, 1.6, 1.68, 0.2, 0.95, bev=0.2, name="Cheek")
    acog(1.6, 5.6, 2.25, "#6dff8a")
    box(d, 10.4, 15.4, 0.95, -0.75, 0.3, bev=0.16, name="Trunnion")
    slots(10.8, 15.0, 4, 0.95, z=-0.22, h=0.32)
    tube(d, 10.4, end - 1.6, 0.46, z=0.1)
    flash(end - 1.8, end, 0.6, z=0.1)
    bipod(14.6, 0.9, 4.2, z=-0.5)
    if held:
        return
    mag(m, -2.6, -1.3, 1.6, 4.0, 4, 14, 1.0, ribs=2)
    grip(p, 2.0, 3.6, 1.25, 12, z=-0.9)
    trigger(3.8, -1.8)
    plate(rubber(), [(-7.2, 0.8), (-7.8, 0.6), (-7.9, -2.4), (-7.3, -2.6)], 1.8, soft=0.14)


def qbb97(held):
    end = LENGTH["qbb97"]
    p, d = poly("#5b6352"), dark()
    k = poly("#434a3d")
    plate(p, [(-7.0, 0.9), (2.0, 0.95), (9.8, 0.8), (9.8, -0.9), (5.0, -1.2), (-4.4, -1.5), (-6.6, -2.7), (-7.4, -2.5)], 1.9, bev=0.26, soft=0.4, name="Body")
    carry(p, -1.4, 8.4, 0.8, 2.1, 1.0, back=1.4, front=1.6)
    boxes(bore(), [(0.6, 6.0, -0.16, 0.16, 2.87, 2.95)], 0.02)
    for j in range(5):
        box(k, 5.9 + j * 0.72, 6.25 + j * 0.72, 1.98, -0.8, 0.6, bev=0.08, name="Groove")
    post(9.3, 0.7, 2.2, 0.4, 0.6)
    tube(d, 9.6, end - 1.4, 0.5)
    tube(d, 10.6, 10.9, 0.7, bev=0.05)
    flash(end - 1.6, end, 0.62)
    bipod(11.4, 1.0, 3.8, z=-0.35)
    # the drum hangs out on both sides
    across(k, -2.4, -3.0, -1.5, 1.5, 2.1, bev=0.24, name="Drum")
    if held:
        return
    across(d, -2.4, -3.0, -1.62, 1.62, 0.7, bev=0.1)
    for j in range(8):
        a = math.tau * j / 8
        across(d, -2.4 + math.cos(a) * 1.45, -3.0 + math.sin(a) * 1.45, -1.56, 1.56, 0.2, bev=0.04)
    plate(k, [(-3.4, -1.0), (-1.4, -1.0), (-1.3, -2.4), (-3.5, -2.4)], 1.1)
    grip(k, 2.4, 3.6, 1.25, 12, z=-0.95)
    trigger(4.1, -1.9)
    plate(rubber(), [(-7.1, 0.9), (-7.7, 0.7), (-7.8, -2.5), (-7.2, -2.7)], 1.95, soft=0.14)


def _groza(held, end, silent):
    m, w, d = dark("#54575e"), wood("ebony"), dark()
    plate(m, [(-6.6, 0.55), (6.6, 0.75), (6.6, -1.1), (-6.6, -1.2)], 1.6, bev=0.14, name="Receiver")
    tube(m, -5.6, 2.4, 0.84, z=0.32, bev=0.14, name="Cover")
    port(-3.4, -1.2, 1.62, -0.05, 0.42)
    sweep(steel("#b9c3d0"), [(-2.0, -0.7, 0.25), (-1.9, -1.45, 0.3)], 0.2, sides=12)
    box(w, 5.0, 9.6 if silent else 9.0, 2.0, -1.2, 0.5, bev=0.46, name="Handguard")
    slots(5.4, 8.8, 3, 2.0, z=0.05, h=0.26)
    # the handle holds the sights
    plate(d, [(0.4, 0.6), (1.4, 0.6), (1.7, 2.1), (7.0, 2.3), (7.6, 0.6), (8.4, 0.6), (7.9, 2.95), (1.0, 2.75)], 0.75, bev=0.12, name="Handle")
    if silent:
        can(9.2, end, 1.02)
    else:
        tube(d, 8.8, end - 1.4, 0.46)
        box(d, 9.6, 10.4, 0.85, -0.35, 0.9, bev=0.12)
        tube(d, end - 1.7, end, 0.62, bev=0.12)
        muzzle_hole(end, 0.36)
    if held:
        return
    mag(S.mat_paint("M_Bakelite", "#b0502a", rough=0.35, coat=0.5), -2.2, -1.0, 1.75, 5.2, 6, 44, 1.0, ribs=2)
    grip(w, 2.4, 3.5, 1.2, 12, z=-0.9)
    trigger(4.1, -1.8)
    plate(rubber(), [(-6.4, 0.7), (-7.2, 0.6), (-7.4, -2.4), (-6.7, -2.6), (-6.4, -1.0)], 1.7, soft=0.16)


def groza(held):
    _groza(held, LENGTH["groza"], False)


def grozas(held):
    _groza(held, LENGTH["grozas"], True)


def ash12(held):
    end = LENGTH["ash12"]
    p, d = poly("#54555b"), dark()
    t = poly("#b08e5f")
    plate(p, [(-7.0, 1.0), (8.6, 1.0), (8.6, -0.9), (4.6, -1.3), (-0.6, -1.4), (-1.2, -2.2), (-4.4, -2.2), (-6.8, -2.9), (-7.4, -2.6)], 2.0, bev=0.22, soft=0.36, name="Body")
    rail(-0.6, 8.4, 0.98)
    boxes(t, [(-6.0, -2.0, -1.06, 1.06, -0.6, 0.6)], 0.14, "Cheek")
    box(t, 5.2, 8.7, 2.1, -0.75, 0.5, bev=0.2, name="Handguard")
    slots(5.5, 8.5, 3, 2.1, z=-0.1, h=0.32)
    plate(p, [(0.2, 1.1), (1.0, 1.1), (1.5, 2.6), (6.0, 2.6), (6.4, 1.1), (7.1, 1.1), (6.8, 3.3), (0.8, 3.3)], 0.8, bev=0.12, name="Handle")
    rail(1.0, 6.6, 3.25, w=0.9)
    reflex(2.4, 3.5)
    tube(d, 8.4, end - 2.4, 0.62)
    brake(end - 2.8, end, 0.95, n=4)
    if held:
        return
    port(-3.6, -1.0, 2.0, 0.1, 0.75)
    mag(d, -2.8, -1.9, 2.3, 3.6, 4, 2, 1.35, ribs=2)
    grip(p, 2.4, 3.7, 1.35, 14, z=-1.0)
    trigger(4.2, -2.0)
    upright(p, 7.4, -3.8, -0.7, 0.5, 0.56, bev=0.12, name="Foregrip")
    plate(rubber(), [(-7.1, 1.0), (-7.7, 0.8), (-7.8, -2.6), (-7.2, -2.8)], 2.06, soft=0.14)


# ------------------------------------------------------------------ machine guns


def cartridges(path, r=0.24, ln=1.7, turn=(0, 1, 0)):
    """A belt: cartridges lying side by side along the path, pointing along `turn`."""
    brass, tip = K.brass(), steel("#c9794f", 0.3)
    d = Vector(turn).normalized()
    for p in path:
        p = Vector(p)
        sweep(brass, [p - d * ln * 0.5, p + d * ln * 0.18], r, sides=12, cap=0.1, name="Case")
        sweep(tip, [p + d * ln * 0.18, p + d * ln * 0.5], [r * 0.82, r * 0.3], sides=12, cap=0.2, name="Bullet")


def m249(held):
    end = LENGTH["m249"]
    m, p, d = dark("#61656d"), poly("#4c4d53"), dark()
    box(m, -0.6, 7.4, 2.0, -0.95, 0.75, bev=0.18, name="Receiver")
    plate(m, [(1.6, 0.6), (7.2, 0.6), (7.0, 1.3), (6.4, 1.55), (2.4, 1.55), (1.8, 1.3)], 1.75, bev=0.16, name="FeedCover")
    rail(2.6, 6.4, 1.52)
    box(p, 7.4, 12.0, 1.95, -1.1, 0.15, bev=0.36, name="Handguard")
    box(d, 7.4, 13.4, 1.25, 0.2, 0.95, bev=0.24, name="HeatShield")
    vents(7.8, 13.2, 6, 0.7, 0.96)
    tube(d, 13.0, end - 1.8, 0.52, z=0.35)
    tube(d, 12.0, 14.6, 0.42, z=-0.5)
    box(d, 14.0, 15.0, 0.95, -0.9, 0.95, bev=0.14)
    hooded(14.5, 0.8, 1.8, 0.38)
    flash(end - 2.0, end, 0.66, z=0.35)
    bipod(12.8, 1.4, 4.6, z=-0.75)
    # the handle, folded to the right
    sweep(d, curve([(8.6, 0, 1.0), (8.8, -0.2, 1.9), (9.6, -0.5, 2.1)], 5), 0.2, sides=12)
    sweep(p, [(9.6, -0.5, 2.1), (12.2, -0.6, 2.1)], 0.42, sides=16, name="CarryGrip")
    # the belt comes up from its box on the left
    box(poly("#6f7c4f"), 3.2, 7.2, 2.3, -4.6 if not held else -3.0, -1.2, y=1.0, bev=0.26, name="Box")
    cartridges([(3.6 + k * 0.52, 1.35, 0.62) for k in range(6)], 0.23, 1.5, (0.0, -1, 0.1))
    cartridges([(3.6 + k * 0.52, 1.95, -0.15) for k in range(6)], 0.23, 1.4, (0.0, -0.4, 0.92))
    if held:
        return
    boxes(poly("#5a663f"), [(3.6, 6.8, -0.24, -0.14, -4.2, -1.7)], 0.06)
    grip(p, 1.0, 3.6, 1.25, 18, z=-0.8)
    trigger(2.5, -1.8)
    plate(p, [(-0.5, 0.6), (-0.5, -0.8), (-2.6, -0.9), (-7.4, -3.2), (-8.0, -3.0), (-7.8, 0.6)], 1.35,
          holes=[[(-2.6, -0.1), (-6.6, -0.1), (-6.6, -1.9)]], bev=0.24, name="Stock")
    plate(rubber(), [(-7.7, 0.62), (-8.2, 0.5), (-8.4, -3.1), (-7.9, -3.25)], 1.42, soft=0.12)


def pkp(held):
    end = LENGTH["pkp"]
    m, d = dark("#54575e"), dark()
    p = poly("#46474c")
    box(m, -0.6, 7.6, 2.05, -1.1, 0.7, bev=0.18, name="Receiver")
    plate(m, [(0.4, 0.6), (7.4, 0.6), (7.2, 1.25), (6.0, 1.55), (1.6, 1.5), (0.6, 1.2)], 1.8, bev=0.18, name="FeedCover")
    boxes(m, [(1.6 + k * 0.9, 1.9 + k * 0.9, -0.85, 0.85, 1.46, 1.64) for k in range(5)], 0.05)
    # a barrel in a finned jacket
    tube(d, 7.4, 12.6, 0.62, z=0.3)
    for k in range(9):
        tube(d, 7.8 + k * 0.54, 8.05 + k * 0.54, 0.9, z=0.3, bev=0.05, name="Fin")
    tube(d, 12.4, end - 1.4, 0.5, z=0.3)
    tube(d, 7.4, 13.0, 0.46, z=-0.75, name="Gas")
    box(d, 12.6, 13.5, 1.0, -1.1, 0.95, bev=0.14)
    hooded(end - 2.6, 0.6, 1.6, 0.36)
    tube(d, end - 1.9, end, 0.5, 0.74, z=0.3, bev=0.08, name="Cone")
    muzzle_hole(end, 0.5, z=0.3)
    sweep(d, curve([(8.2, 0, 0.9), (8.2, 0.1, 1.8), (9.0, 0.2, 2.05)], 5), 0.2, sides=12)
    sweep(p, [(9.0, 0.2, 2.05), (11.6, 0.2, 2.05)], 0.44, sides=16, name="CarryGrip")
    bipod(12.0, 1.5, 4.0, z=-0.9)
    # belt and box on the right
    box(poly("#5d6841"), 3.0, 7.4, 2.4, -4.8 if not held else -3.0, -1.3, y=-1.35, bev=0.26, name="Box")
    cartridges([(3.4 + k * 0.56, -1.6, 0.55) for k in range(7)], 0.26, 1.7, (0.0, 1, 0.1))
    cartridges([(3.4 + k * 0.56, -2.25, -0.3) for k in range(7)], 0.26, 1.6, (0.0, 0.4, 0.92))
    if held:
        return
    boxes(poly("#4a5433"), [(3.4, 7.0, -2.62, -2.5, -4.4, -1.8)], 0.06)
    grip(p, 1.0, 3.6, 1.25, 16, z=-0.9)
    trigger(2.5, -1.9)
    plate(p, [(-0.5, 0.5), (-0.5, -0.9), (-2.4, -1.0), (-7.4, -3.4), (-8.0, -3.2), (-7.8, 0.3), (-3.0, 0.5)], 1.35,
          holes=[[(-2.8, -0.2), (-6.4, -0.3), (-6.4, -2.0)]], bev=0.26, name="Stock")
    plate(rubber(), [(-7.7, 0.32), (-8.2, 0.2), (-8.4, -3.3), (-7.9, -3.45)], 1.42, soft=0.12)


def dp28(held):
    end = LENGTH["dp28"]
    m, w, d = dark("#61656d"), wood("honey"), dark()
    box(m, -0.6, 11.0, 1.6, -0.9, 0.7, bev=0.18, name="Receiver")
    tube(d, 11.0, 17.0, 0.86, z=0.0, bev=0.1, name="Shroud")
    slots(11.4, 16.6, 5, 1.72, z=0.05, h=0.42)
    vents(11.4, 16.6, 5, 0.42, 0.86)
    tube(d, 16.8, end - 1.6, 0.44)
    tube(d, end - 2.0, end, 0.46, 0.92, bev=0.06, name="Cone")
    muzzle_hole(end, 0.72)
    hooded(16.4, 0.7, 1.7, 0.38)
    bipod(15.6, 1.7, 5.4, z=-0.7)
    # the pan of cartridges on top
    pan = 7.6
    upright(m, pan, 0.75, 1.5, 3.3, bev=0.22, name="Pan")
    upright(steel("#767b84"), pan, 1.45, 1.66, 2.5, bev=0.08, name="PanRing")
    upright(m, pan, 1.6, 1.8, 2.1, bev=0.08)
    upright(steel("#969ba4"), pan, 1.7, 2.05, 0.7, bev=0.08)
    for k in range(20):
        a = math.tau * k / 20
        c = Vector((math.cos(a), math.sin(a), 0))
        sweep(steel("#767b84"), [Vector((pan, 0, 1.52)) + c * 2.6, Vector((pan, 0, 1.4)) + c * 3.2], 0.13, sides=8, name="PanRib")
    if held:
        return
    trigger(2.7, -1.8)
    plate(w, [(0.6, 0.4), (0.9, -1.0), (0.5, -3.0), (-0.8, -3.3), (-1.8, -1.6), (-7.6, -4.2), (-8.2, -4.0), (-8.0, -0.9), (-2.8, 0.0)], 1.45, bev=0.34, soft=0.5, name="Stock")
    plate(d, [(-7.9, -0.9), (-8.35, -1.0), (-8.55, -4.1), (-8.05, -4.25)], 1.5, soft=0.12)


# ------------------------------------------------------------------ rifles


def mosin(held):
    end = LENGTH["mosin"]
    m, w, d = steel("#828790"), wood("cherry"), dark()
    box(w, -0.4, 17.2, 1.55, -1.1, 0.2, bev=0.46, name="Stock")
    tube(w, 7.2, 16.9, 0.68, z=0.36, bev=0.2, name="UpperGuard")
    tube(m, -0.4, 6.4, 0.74, z=0.42, bev=0.12, name="Receiver")
    tube(steel("#c3ccd8", 0.26), -1.4, 3.0, 0.4, z=0.55, name="Bolt")
    bolt_handle(3.6, 0.6, -0.4, 1.9, 0.25)
    boxes(bore(), [(2.6, 5.0, -0.5, 0.35, 1.05, 1.17)], 0.04)
    box(d, 6.9, 9.0, 1.0, 0.6, 1.3, bev=0.14, name="RearSight")
    for x in (10.6, 16.0):
        band(x, 1.75, -1.2, 1.1)
    tube(d, 16.8, end, 0.46, z=0.3)
    muzzle_hole(end, 0.28, z=0.3)
    hooded(end - 1.0, 0.6, 1.5, 0.34)
    if held:
        return
    sweep(d, [(17.0, 0, -0.75), (end - 0.6, 0, -0.75)], 0.17, sides=10, name="Rod")
    plate(d, [(2.6, -0.8), (6.2, -0.8), (5.6, -2.1), (3.6, -2.2)], 0.85, soft=0.3, name="Magazine")
    trigger(1.8, -1.6)
    butt(w, -0.3, -8.8, top=0.2, neck=-1.0, toe=-4.1, heel=-1.1, w=1.5, pad=False)
    plate(d, [(-8.7, -1.05), (-9.1, -1.15), (-9.05, -4.1), (-8.5, -4.2)], 1.56, soft=0.12)


def _sv98(held, end, stock, metal, ident):
    s, m, d = stock, metal, dark()
    box(s, -0.4, 13.0, 1.75, -1.25, 0.15, bev=0.42, name="Stock")
    tube(m, -0.4, 7.4, 0.78, z=0.35, bev=0.12, name="Receiver")
    port(2.6, 5.4, 1.5, 0.2, 0.8)
    tube(steel("#c3ccd8", 0.26), -1.8, 2.4, 0.42, z=0.45, name="Bolt")
    bolt_handle(3.4, 0.45, -0.5, 1.9, 0.35, knob=0.42)
    rail(0.0, 7.2, 1.08)
    scope(-1.2, 8.4, 2.5, 0.62, 1.12, 0.86, base=1.3)
    slots(8.2, 12.8, 3, 1.75, z=-0.5, h=0.3)
    tube(d, 7.2, end - 2.4, 0.6, 0.5, z=0.2, name="Barrel")
    brake(end - 2.6, end, 0.74, n=3, z=0.2)
    bipod(12.4, 1.5, 4.6, z=-1.0, back=False)
    if held:
        return
    mag(d, 4.8, -1.1, 2.0, 2.0, 2, 0, 1.1)
    trigger(2.3, -1.9)
    plate(s, [(0.5, -0.2), (0.8, -1.2), (1.4, -4.4), (-0.2, -4.9), (-1.8, -3.2), (-7.6, -4.1), (-8.2, -3.9), (-8.2, -0.2), (-2.4, 0.1)], 1.55,
          holes=[[(-1.0, -1.1), (-1.8, -2.4), (-4.6, -2.6), (-4.6, -1.1)]], bev=0.3, soft=0.45, name="Butt")
    plate(s, [(-3.0, -0.2), (-7.4, -0.3), (-7.4, 0.6), (-3.4, 0.6)], 1.3, bev=0.24, name="Cheek")
    plate(rubber(), [(-8.0, -0.2), (-8.6, -0.3), (-8.6, -3.9), (-8.0, -4.0)], 1.6, soft=0.14)


def sv98(held):
    _sv98(held, LENGTH["sv98"], wood("honey"), dark("#61656d"), "sv98")


def winter():
    return camo("M_WinterCamo", "#8ea6c4", "#c9d8ea", "#f4f8fd")


def sv98_winter(held):
    _sv98(held, LENGTH["sv98_winter"], winter(), steel("#98a0ac"), "sv98_winter")


def _awc(held, end, skin, can_mat):
    s, d = skin, dark()
    plate(s, [(-0.4, 0.4), (12.2, 0.3), (12.2, -0.9), (9.0, -1.3), (-0.4, -1.4)], 1.85, bev=0.3, soft=0.3, name="Chassis")
    tube(d, -0.4, 7.4, 0.8, z=0.4, bev=0.12, name="Receiver")
    port(2.6, 5.4, 1.56, 0.25, 0.85)
    tube(steel("#c3ccd8", 0.26), -1.8, 2.4, 0.42, z=0.5, name="Bolt")
    bolt_handle(3.4, 0.5, -0.5, 1.9, 0.35, knob=0.42)
    rail(0.0, 7.2, 1.14)
    scope(-1.4, 8.8, 2.65, 0.64, 1.2, 0.9, base=1.4)
    slots(8.0, 12.0, 3, 1.85, z=-0.35, h=0.3)
    tube(d, 7.2, 14.6, 0.62, z=0.2, name="Barrel")
    can(13.8, end, 1.02, mat=can_mat, z=0.2, rings=2)
    if held:
        return
    mag(d, 4.8, -1.2, 2.0, 1.9, 2, 0, 1.1)
    trigger(2.3, -2.0)
    plate(s, [(0.5, 0.2), (0.9, -1.2), (1.5, -4.6), (-0.1, -5.1), (-1.6, -3.4), (-7.8, -4.2), (-8.4, -4.0), (-8.4, 0.2), (-2.6, 0.5)], 1.6,
          holes=[[(-0.9, -1.0), (-1.7, -2.5), (-3.9, -2.7), (-4.0, -1.0)]], bev=0.3, soft=0.45, name="Butt")
    plate(rubber(), [(-8.2, 0.2), (-8.8, 0.1), (-8.8, -4.0), (-8.2, -4.15)], 1.66, soft=0.14)


def awc(held):
    _awc(held, LENGTH["awc"], poly("#6e7b52"), dark("#41444b"))


def awc_winter(held):
    _awc(held, LENGTH["awc_winter"], winter(), poly("#dfe7f1"))


def scout_elite(held):
    end = LENGTH["scout_elite"]
    p, d = poly("#7d8794"), dark()
    plate(p, [(-0.4, 0.3), (12.4, 0.1), (12.4, -0.6), (8.0, -1.3), (-0.4, -1.4)], 1.5, bev=0.3, soft=0.3, name="Stock")
    tube(d, -0.4, 6.6, 0.7, z=0.35, bev=0.12, name="Receiver")
    port(2.6, 5.0, 1.36, 0.2, 0.75)
    tube(steel("#c3ccd8", 0.26), -1.6, 2.4, 0.4, z=0.45, name="Bolt")
    bolt_handle(3.4, 0.45, -0.45, 1.8, 0.35)
    tube(d, 6.4, end - 1.4, 0.46, 0.4, z=0.2, name="Barrel")
    flash(end - 1.6, end, 0.52, z=0.2)
    # the scope sits far forward, over the barrel
    rail(4.8, 11.4, 1.0)
    scope(5.0, 11.4, 2.1, 0.5, 0.78, 0.68, base=1.2)
    boxes(poly("#5e6774"), [(8.4, 11.8, -0.78, 0.78, -0.75, -0.35)], 0.08)
    if held:
        return
    mag(p, 4.4, -1.1, 1.7, 1.5, 2, 0, 1.0)
    trigger(2.2, -1.9)
    plate(p, [(0.4, 0.1), (0.4, -1.2), (-1.4, -1.8), (-2.0, -3.0), (-7.9, -4.0), (-8.4, -3.8), (-8.3, -0.5), (-3.2, -0.1)], 1.4,
          holes=[[(-3.6, -1.2), (-6.8, -1.5), (-6.8, -2.9), (-3.4, -2.3)]], bev=0.3, soft=0.45, name="Butt")
    plate(rubber(), [(-8.1, -0.5), (-8.7, -0.6), (-8.7, -3.8), (-8.1, -3.95)], 1.46, soft=0.14)


def model94(held):
    end = LENGTH["model94"]
    b, w, d = K.brass(), wood("walnut"), dark()
    plate(b, [(-0.6, 0.3), (0.2, 0.95), (5.0, 0.95), (5.4, 0.6), (5.4, -1.3), (-0.2, -1.3), (-0.6, -0.9)], 1.4, bev=0.14, name="Receiver")
    boxes(dark(), [(1.4, 4.4, -0.42, 0.42, 0.9, 1.05)], 0.06, "Bolt")
    port(2.6, 4.6, 1.4, -0.1, 0.5)
    lathe(d, [(5.2, 0.6), (end - 0.05, 0.56)], sides=8, z=0.3, flat=True, turn=0.5, name="Barrel")
    muzzle_hole(end, 0.32, z=0.3)
    tube(d, 5.2, end - 2.0, 0.42, z=-0.62, name="TubeMagazine")
    tube(b, end - 2.3, end - 1.9, 0.48, z=-0.62)
    box(w, 5.4, 11.4, 1.55, -1.25, 0.25, bev=0.46, name="Forearm")
    band(11.2, 1.7, -1.3, 0.95, b, 0.6)
    band(end - 3.4, 1.35, -1.15, 1.0, b, 0.5)
    post(end - 0.7, 0.8, 1.45, 0.24, 0.6)
    box(d, 6.4, 7.6, 0.7, 0.85, 1.25, bev=0.1)
    if held:
        return
    # the lever
    sweep(b, curve([(3.2, 0, -1.3), (3.4, 0, -2.6), (2.0, 0, -2.9), (0.6, 0, -2.8), (-2.4, 0, -4.1), (-3.0, 0, -3.5), (-1.6, 0, -2.4), (0.4, 0, -1.6)], 6), 0.24, sides=12, name="Lever")
    sweep(d, curve([(2.2, 0, -1.2), (2.3, 0, -1.9), (2.0, 0, -2.3)], 4), 0.16, sides=10)
    sweep(d, curve([(-0.4, 0, 0.7), (-0.9, 0, 1.3), (-1.3, 0, 1.5)], 4), 0.26, sides=10, name="Hammer")
    butt(w, -0.4, -8.6, top=0.3, neck=-0.9, toe=-4.0, heel=-1.3, w=1.4, pad=False)
    plate(b, [(-8.5, -1.25), (-8.9, -1.35), (-8.85, -4.0), (-8.3, -4.1)], 1.46, soft=0.12)


def blr(held):
    end = LENGTH["blr"]
    m, w, d = steel("#969ba4", 0.3), wood("walnut"), dark()
    plate(m, [(-0.6, 0.4), (0.2, 0.95), (5.8, 0.95), (6.2, 0.6), (6.2, -1.3), (-0.2, -1.3), (-0.6, -0.9)], 1.5, bev=0.14, name="Receiver")
    port(2.6, 5.0, 1.5, 0.0, 0.62)
    box(w, 6.2, 13.0, 1.7, -1.25, 0.2, bev=0.46, name="Forearm")
    slots(7.6, 11.8, 6, 1.7, z=-0.55, h=0.12, fill=0.5, mat=wood("ebony"))
    band(12.8, 1.8, -1.3, 0.75, d, 0.5)
    tube(d, 6.0, end, 0.52, 0.46, z=0.25, name="Barrel")
    muzzle_hole(end, 0.28, z=0.25)
    hooded(end - 0.9, 0.6, 1.4, 0.32)
    scope(-0.4, 7.4, 2.2, 0.52, 0.86, 0.74, base=1.0)
    if held:
        return
    mag(d, 4.8, -1.1, 1.8, 1.6, 2, 0, 1.0)
    sweep(m, curve([(3.2, 0, -1.3), (3.4, 0, -2.6), (2.0, 0, -2.9), (0.6, 0, -2.8), (-2.2, 0, -3.8), (-2.8, 0, -3.2), (-1.5, 0, -2.3), (0.4, 0, -1.6)], 6), 0.24, sides=12, name="Lever")
    sweep(d, curve([(2.2, 0, -1.2), (2.3, 0, -1.9), (2.0, 0, -2.3)], 4), 0.16, sides=10)
    butt(w, -0.4, -8.8, top=0.4, neck=-0.9, toe=-3.8, heel=-0.8, w=1.45)


def _svd(held, end, furn, metal):
    w, m, d = furn, metal, dark()
    plate(m, [(-0.5, 0.35), (6.4, 0.35), (6.4, -1.1), (-0.5, -1.1)], 1.55, bev=0.12, name="Receiver")
    tube(m, -0.4, 5.8, 0.82, z=0.32, bev=0.14, name="Cover")
    port(3.0, 5.0, 1.58, -0.05, 0.4)
    sweep(steel("#b9c3d0"), [(4.4, -0.7, 0.25), (4.5, -1.45, 0.3)], 0.2, sides=12)
    box(d, 5.6, 6.9, 1.1, 0.0, 1.2, bev=0.14)
    box(w, 6.8, 13.0, 1.9, -0.95, 0.85, bev=0.44, name="Handguard")
    slots(7.2, 12.8, 4, 1.9, z=0.15, h=0.34)
    vents(7.2, 12.8, 4, 0.5, 0.86)
    tube(d, 12.8, 14.8, 0.4, z=0.66)
    box(d, 14.2, 15.2, 0.85, -0.35, 1.0, bev=0.12)
    tube(d, 12.8, end - 2.2, 0.42, name="Barrel")
    hooded(end - 3.4, 0.3, 1.25, 0.34)
    flash(end - 2.8, end, 0.52)
    scope(-0.4, 7.0, 2.35, 0.54, 0.84, 0.76, base=1.0, y=0.25)
    if held:
        return
    mag(m, 4.8, -0.9, 1.8, 2.6, 6, 14, 1.05, ribs=2)
    trigger(2.4, -1.9)
    plate(w, [(0.4, 0.2), (0.6, -1.0), (0.9, -4.5), (-0.6, -4.8), (-2.2, -3.0), (-7.8, -4.1), (-8.4, -3.9), (-8.3, -0.4), (-3.0, 0.1)], 1.35,
          holes=[[(-0.8, -1.0), (-1.7, -2.3), (-6.6, -2.8), (-6.6, -1.2)]], bev=0.28, soft=0.42, name="Stock")
    plate(rubber(), [(-8.1, -0.4), (-8.7, -0.5), (-8.7, -3.9), (-8.1, -4.05)], 1.42, soft=0.14)


def svd(held):
    _svd(held, LENGTH["svd"], wood("cherry"), dark("#61656d"))


def svd_winter(held):
    _svd(held, LENGTH["svd_winter"], winter(), steel("#98a0ac"))


def garand(held):
    end = LENGTH["garand"]
    m, w, d = steel("#767b84"), wood("walnut"), dark()
    box(w, -0.4, 10.6, 1.8, -1.15, 0.15, bev=0.44, name="Stock")
    plate(m, [(-0.4, 0.0), (6.4, 0.0), (6.4, 0.75), (0.2, 1.0), (-0.4, 0.8)], 1.55, bev=0.16, name="Receiver")
    boxes(bore(), [(2.8, 5.8, -0.5, 0.5, 0.74, 0.92)], 0.06)
    boxes(steel("#c3ccd8", 0.26), [(3.0, 4.2, -0.4, 0.4, 0.8, 0.98)], 0.08)
    sweep(d, curve([(4.6, -0.95, 0.4), (7.4, -1.0, 0.1), (13.6, -0.45, -0.5)], 5), 0.2, sides=10, name="OpRod")
    box(d, 0.2, 1.8, 0.9, 0.85, 1.4, bev=0.14)
    ghost(0.8, 1.3)
    across(d, 0.9, 1.15, -1.0, 1.0, 0.36, name="SightKnob")
    box(w, 6.5, 10.4, 1.5, 0.0, 0.9, bev=0.4, name="RearGuard")
    band(10.6, 1.75, -1.1, 0.95, d, 0.5)
    box(w, 10.8, 15.4, 1.45, -1.0, 0.85, bev=0.42, name="FrontGuard")
    band(15.4, 1.55, -1.05, 0.95, d, 0.4)
    tube(d, 15.4, end, 0.46, z=0.25, name="Barrel")
    tube(d, 15.4, end - 1.6, 0.44, z=-0.5, name="GasCylinder")
    muzzle_hole(end, 0.28, z=0.25)
    hooded(end - 1.4, 0.5, 1.5, 0.36)
    if held:
        return
    trigger(2.2, -1.8)
    butt(w, -0.3, -8.8, top=0.2, neck=-1.0, toe=-4.0, heel=-0.9, w=1.5, pad=False)
    plate(d, [(-8.7, -0.85), (-9.1, -0.95), (-9.05, -4.0), (-8.5, -4.1)], 1.56, soft=0.12)
    sling = S.mat_paint("M_Sling", "#8f8a5c", rough=0.85)
    sweep(sling, curve([(10.6, -0.2, -1.2), (8.0, -0.4, -3.2), (2.0, -0.5, -5.2), (-3.4, -0.5, -5.0), (-7.0, -0.2, -3.7)], 8), 0.42, sides=12, squash=0.35, name="Sling")


def barrett(held):
    end = LENGTH["barrett"]
    t, d, m = poly("#b6986a"), dark(), dark("#61656d")
    box(t, -1.6, 9.8, 1.8, -0.35, 1.05, bev=0.18, name="Upper")
    plate(t, [(-1.6, -0.1), (9.6, -0.1), (9.2, -1.2), (7.2, -1.6), (4.0, -1.7), (-1.2, -1.5), (-1.6, -1.1)], 1.65, bev=0.18, name="Lower")
    rail(-1.0, 9.6, 1.02)
    slots(5.6, 9.6, 4, 1.8, z=0.35, h=0.4)
    port(1.8, 4.8, 1.8, -0.05, 0.7)
    sweep(steel("#b9c3d0"), [(3.0, -0.8, 0.2), (3.0, -1.6, 0.2)], 0.24, sides=12)
    tube(m, 9.6, end - 2.6, 0.62, 0.54, z=0.1, name="Barrel")
    for a in (20, 90, 160):
        c = Vector((0, math.cos(math.radians(a)), math.sin(math.radians(a)))) * 0.56
        sweep(d, [(11.0, c.y, 0.1 + c.z), (18.6, c.y * 0.96, 0.1 + c.z * 0.96)], 0.1, sides=8, name="Flute")
    # the arrow-shaped brake
    K.slab(d, rounded([(end - 3.0, -0.6), (end - 2.4, -1.5), (end - 1.7, -1.5), (end - 1.5, -0.95), (end - 1.3, -1.5), (end - 0.5, -1.4), (end, -0.75),
                       (end, 0.75), (end - 0.5, 1.4), (end - 1.3, 1.5), (end - 1.5, 0.95), (end - 1.7, 1.5), (end - 2.4, 1.5), (end - 3.0, 0.6)], 0.12),
           -0.5, 0.72, bev=0.12, name="Brake")
    muzzle_hole(end, 0.42, z=0.1)
    scope(-1.2, 8.6, 2.6, 0.66, 1.2, 0.92, base=1.3)
    bipod(9.4, 1.8, 5.2, z=-0.75, back=False)
    if held:
        return
    mag(d, 5.4, -1.3, 2.7, 3.4, 4, 0, 1.4, ribs=2)
    grip(d, 1.4, 3.6, 1.3, 18, z=-1.4)
    trigger(2.9, -2.3)
    plate(t, [(-1.4, 0.9), (-1.4, -1.2), (-3.4, -1.5), (-7.4, -2.2), (-8.0, -2.0), (-8.0, 0.9)], 1.5, bev=0.24, name="Stock")
    upright(d, -5.6, -4.0, -1.6, 0.42, bev=0.1, name="Monopod")
    plate(rubber(), [(-7.8, 1.0), (-8.5, 0.8), (-8.5, -2.7), (-7.8, -2.9)], 1.7, soft=0.16)


# ------------------------------------------------------------------ shotguns


def m870(held):
    end = LENGTH["m870"]
    m, w, d = steel("#696e77", 0.34), wood("honey"), dark()
    plate(m, [(-0.6, 0.4), (0.3, 1.0), (5.0, 1.0), (5.0, -1.15), (0.0, -1.2), (-0.6, -0.9)], 1.5, bev=0.18, name="Receiver")
    port(2.2, 4.4, 1.5, 0.05, 0.7)
    tube(m, 4.9, end, 0.62, z=0.42, bev=0.08, name="Barrel")
    muzzle_hole(end, 0.44, z=0.42)
    tube(d, 4.9, 14.0, 0.52, z=-0.62, name="TubeMagazine")
    tube(d, 13.6, 14.3, 0.6, z=-0.62, bev=0.12)
    tube(w, 7.4, 12.4, 0.98, z=-0.62, bev=0.24, name="Pump")
    for k in range(6):
        tube(wood("walnut"), 8.0 + k * 0.7, 8.24 + k * 0.7, 1.03, z=-0.62, bev=0.06, name="Groove")
    ball(K.brass(), (end - 0.5, 0, 1.12), 0.17)
    if held:
        return
    trigger(1.9, -1.9)
    butt(w, -0.4, -8.4, top=0.3, neck=-0.9, toe=-4.0, heel=-1.0, w=1.45)


def m1100(held):
    end = LENGTH["m1100"]
    m, w, d = steel("#9aa7b8", 0.28), wood("walnut"), dark()
    plate(m, [(-0.6, 0.4), (0.3, 1.0), (5.4, 1.0), (5.4, -1.15), (0.0, -1.2), (-0.6, -0.9)], 1.5, bev=0.18, name="Receiver")
    for k, (x, z) in enumerate(((0.8, -0.5), (1.6, -0.35), (2.4, -0.55), (3.2, -0.4), (4.0, -0.55))):
        ring(d, (x, -0.76, z), 0.24, 0.05, K.FLAT_XZ, name="Engraving")
    port(2.6, 4.9, 1.5, 0.1, 0.72)
    tube(d, 5.2, end, 0.58, z=0.42, bev=0.08, name="Barrel")
    muzzle_hole(end, 0.42, z=0.42)
    # a rib on little posts runs along the barrel
    boxes(d, [(5.2, end - 0.1, -0.2, 0.2, 1.16, 1.28)] + [(5.6 + k * 1.2, 5.9 + k * 1.2, -0.14, 0.14, 0.9, 1.2) for k in range(11)], 0.03, "Rib")
    plate(w, [(5.4, 0.1), (5.4, -1.35), (11.6, -1.35), (13.2, -0.95), (13.4, -0.1)], 1.75, bev=0.4, soft=0.4, name="Forearm")
    tube(d, 13.2, 14.4, 0.5, z=-0.5, bev=0.12)
    ball(K.brass(), (end - 0.3, 0, 1.38), 0.17)
    if held:
        return
    trigger(1.9, -1.9)
    butt(w, -0.4, -8.6, top=0.3, neck=-0.9, toe=-4.0, heel=-1.0, w=1.45)


def mp220(held):
    end = LENGTH["mp220"]
    m, w, d = steel("#aab6c6", 0.26), wood("cherry"), dark()
    plate(m, [(-0.8, 0.1), (0.2, 0.8), (4.4, 0.8), (4.4, -1.2), (0.0, -1.2), (-0.8, -0.8)], 2.2, bev=0.24, name="Receiver")
    for y in (-0.62, 0.62):
        tube(d, 4.2, end, 0.62, y=y, z=0.2, bev=0.08, name="Barrel")
        muzzle_hole(end, 0.46, y=y, z=0.2)
    boxes(d, [(4.4, end - 0.1, -0.2, 0.2, 0.6, 0.82)], 0.05, "Rib")
    box(w, 4.8, 9.8, 2.3, -1.15, 0.05, bev=0.42, name="Forearm")
    sweep(m, [(0.6, 0, 0.8), (-0.4, 0.05, 1.05)], 0.24, sides=10, name="TopLever")
    for y in (-0.55, 0.55):
        sweep(d, curve([(-0.2, y, 0.5), (-0.8, y, 1.1), (-1.3, y, 1.2)], 4), 0.24, sides=10, name="Hammer")
    ball(K.brass(), (end - 0.35, 0, 0.98), 0.18)
    if held:
        return
    trigger(1.7, -1.9)
    sweep(d, curve([(1.1, 0, -1.2), (1.15, 0, -1.9), (0.9, 0, -2.3)], 4), 0.15, sides=10)
    butt(w, -0.6, -8.6, top=0.0, neck=-0.95, toe=-4.2, heel=-1.4, w=1.5)


def spas12(held):
    end = LENGTH["spas12"]
    m, p, d = dark("#54575e"), poly("#494a50"), dark()
    plate(m, [(-0.6, 0.6), (0.2, 1.1), (5.8, 1.1), (5.8, -1.3), (-0.6, -1.3)], 1.75, bev=0.18, name="Receiver")
    port(2.4, 4.6, 1.75, 0.1, 0.8)
    box(d, 5.6, 11.2, 1.35, 0.35, 1.2, bev=0.26, name="HeatShield")
    for k in range(6):
        upright(bore(), 6.2 + k * 0.86, 1.16, 1.24, 0.27, bev=0)
    tube(d, 5.6, end, 0.6, z=0.42, name="Barrel")
    muzzle_hole(end, 0.42, z=0.42)
    tube(d, 5.6, end - 1.0, 0.54, z=-0.68, name="TubeMagazine")
    tube(d, end - 1.5, end - 0.8, 0.64, z=-0.68, bev=0.12)
    box(p, 5.9, 10.8, 1.95, -1.6, -0.05, bev=0.3, name="Pump")
    for k in range(6):
        box(poly("#393b40"), 6.4 + k * 0.74, 6.68 + k * 0.74, 2.03, -1.45, -0.2, bev=0.06, name="Groove")
    post(end - 0.9, 0.9, 1.6, 0.26, 0.6)
    ghost(0.6, 1.1)
    # its steel stock folds over the top
    for y in (-0.72, 0.72):
        sweep(steel("#828790"), [(-0.4, y, 1.0), (4.8, y, 1.36)], 0.17, sides=10, name="Strut")
    if held:
        return
    grip(p, 1.0, 3.7, 1.3, 14, z=-1.1)
    trigger(2.7, -2.0)
    for y in (-0.6, 0.6):
        sweep(steel("#828790"), curve([(-0.4, y, 0.7), (-4.0, y, 0.5), (-7.6, y, 0.3)], 5), 0.22, sides=10, name="StockArm")
    plate(steel("#828790"), [(-7.2, 0.8), (-7.8, 0.8), (-8.0, -2.6), (-7.4, -2.7)], 1.6, soft=0.14, name="Butt")
    sweep(steel("#828790"), curve([(-7.5, 0, -1.6), (-6.4, 0, -2.4), (-5.4, 0, -1.8)], 5), 0.2, sides=10, name="Hook")


def m1014(held):
    end = LENGTH["m1014"]
    m, p, d = dark("#54575e"), poly("#46474c"), dark()
    plate(m, [(-0.6, 0.5), (0.2, 1.0), (6.2, 1.0), (6.2, -1.15), (0.0, -1.25), (-0.6, -0.9)], 1.55, bev=0.18, name="Receiver")
    rail(1.0, 5.8, 0.98)
    port(2.8, 5.2, 1.55, 0.05, 0.7)
    sweep(steel("#b9c3d0"), [(4.9, -0.7, 0.4), (5.0, -1.4, 0.42)], 0.22, sides=12)
    tube(d, 6.0, end, 0.62, z=0.42, bev=0.08, name="Barrel")
    muzzle_hole(end, 0.44, z=0.42)
    tube(d, 6.0, end - 1.4, 0.54, z=-0.6, name="TubeMagazine")
    band(end - 2.0, 1.25, -1.15, 1.05, d, 0.7)
    box(p, 6.2, 11.4, 1.95, -1.35, 0.3, bev=0.4, name="Forearm")
    for k in range(5):
        box(poly("#393b40"), 7.0 + k * 0.8, 7.3 + k * 0.8, 2.02, -1.0, 0.0, bev=0.06, name="Groove")
    post(end - 0.7, 0.95, 1.6, 0.26, 0.6, K.brass())
    ghost(0.6, 1.0)
    if held:
        return
    grip(p, 1.0, 3.7, 1.3, 16, z=-1.0)
    trigger(2.7, -1.95)
    m4_stock(p, end=-8.0)


def usas(held):
    end = LENGTH["usas"]
    p, d = poly("#4c4d53"), dark()
    plate(p, [(-0.6, 0.6), (0.2, 1.0), (9.4, 1.0), (9.4, -1.0), (6.6, -1.3), (6.3, -2.1), (4.2, -2.1), (3.9, -1.5), (-0.1, -1.5), (-0.6, -1.1)], 1.95, bev=0.2, name="Body")
    port(3.2, 5.8, 1.95, 0.0, 0.7)
    carry(p, 0.6, 7.4, 0.9, 1.7, 0.85, back=1.0, front=1.2)
    box(p, 9.4, 14.6, 1.9, -0.95, 0.9, bev=0.36, name="Handguard")
    slots(9.8, 14.4, 4, 1.9, z=0.1, h=0.34)
    vents(9.8, 14.4, 4, 0.5, 0.91)
    tube(d, 14.4, end, 0.6, name="Barrel")
    tube(d, end - 1.0, end, 0.72, bev=0.1)
    muzzle_hole(end, 0.46)
    hooded(15.6, 0.4, 1.8, 0.4)
    if held:
        return
    mag(S.mat_paint("M_ShellMag", "#a5322f", rough=0.4, coat=0.4), 5.3, -1.8, 1.9, 5.6, 6, 26, 1.2, ribs=2)
    grip(p, 1.1, 3.7, 1.3, 18, z=-1.3)
    trigger(2.6, -2.2)
    plate(p, [(-0.5, 0.8), (-0.5, -1.0), (-2.6, -1.2), (-7.6, -3.3), (-8.2, -3.1), (-8.0, 0.7)], 1.5, bev=0.28, soft=0.4, name="Stock")
    plate(rubber(), [(-7.9, 0.72), (-8.4, 0.6), (-8.6, -3.2), (-8.1, -3.35)], 1.56, soft=0.12)


def spas16(held):
    end = LENGTH["spas16"]
    p, m, d = poly("#6b7466"), dark("#61656d"), dark()
    plate(m, [(-0.6, 0.6), (0.2, 1.0), (7.0, 1.0), (7.0, -1.0), (6.4, -1.3), (6.3, -2.1), (4.0, -2.1), (3.7, -1.5), (-0.1, -1.5), (-0.6, -1.1)], 1.75, bev=0.18, name="Receiver")
    port(3.0, 5.6, 1.75, 0.0, 0.7)
    carry(m, 0.2, 6.8, 0.9, 1.8, 0.85, back=0.8, front=0.8)
    box(p, 7.0, 12.6, 1.95, -1.2, 0.75, bev=0.36, name="Pump")
    for k in range(6):
        box(poly("#4c5448"), 7.8 + k * 0.78, 8.1 + k * 0.78, 2.03, -0.9, 0.5, bev=0.06, name="Groove")
    tube(d, 12.4, end, 0.6, z=0.1, name="Barrel")
    tube(d, 12.4, 14.6, 0.46, z=-0.7)
    muzzle_hole(end, 0.44, z=0.1)
    brake(end - 1.9, end, 0.74, n=3, z=0.1)
    hooded(13.8, 0.5, 1.9, 0.38)
    if held:
        return
    mag(d, 5.2, -1.8, 2.1, 4.0, 4, 8, 1.3, ribs=1)
    grip(p, 1.1, 3.7, 1.3, 18, z=-1.3)
    trigger(2.6, -2.2)
    plate(p, [(-0.5, 0.7), (-0.5, -1.0), (-2.6, -1.2), (-7.8, -3.4), (-8.4, -3.2), (-8.2, 0.2), (-3.2, 0.5)], 1.45, bev=0.28, soft=0.4, name="Stock")
    plate(rubber(), [(-8.1, 0.22), (-8.6, 0.1), (-8.8, -3.3), (-8.3, -3.45)], 1.52, soft=0.12)


# ------------------------------------------------------------------ pistols


def pistol(held, end, slide, frame, panels, open_top=False, comp=None, nose=0.0, hammer=True, tail=0.0, light=False, ribs=5, wide=1.95, grip_len=4.7, sight=None, trim=None):
    z = 0.5  # the barrel
    d = dark()
    tip = end - (2.3 if comp else 0.35) - nose
    s = trim or d
    if open_top:
        # the barrel shows through the top
        box(slide, -1.4, 3.4, wide, -0.2, 1.3, bev=0.22, name="SlideBack")
        box(slide, tip - 1.4, tip, wide, -0.2, 1.3, bev=0.22, name="SlideFront")
        for k in (-1, 1):
            box(slide, 3.2, tip - 1.2, 0.42, -0.2, 0.95, y=k * (wide / 2 - 0.22), bev=0.1, name="SlideSide")
        tube(steel("#aab6c6", 0.24), 3.0, end, 0.52, z=z, name="Barrel")
    else:
        box(slide, -1.4, tip, wide, -0.2, 1.3, bev=0.24, name="Slide")
        port(3.6, 5.8, wide, 0.4, 1.1)
        boxes(steel("#aab6c6", 0.24), [(3.7, 5.7, -wide * 0.42, wide * 0.1, 1.22, 1.36)], 0.06, "Chamber")
        tube(steel("#aab6c6", 0.24), tip - 0.4, end - (2.2 if comp else 0), 0.5, z=z, name="Barrel")
    if comp:
        box(comp, end - 2.35, end, wide * 1.04, -0.95, 1.36, bev=0.18, name="Compensator")
        boxes(bore(), [(end - 1.8 + k * 0.62, end - 1.45 + k * 0.62, -0.55, 0.55, 1.28, 1.4) for k in range(2)], 0.03)
    muzzle_hole(end, 0.32, z=z)
    for k in range(ribs):
        x = -1.05 + k * 0.42
        boxes(bore(), [(x, x + 0.17, -wide / 2 - 0.02, wide / 2 + 0.02, 0.05, 1.1)], 0.02, "Serration")
    c = sight or dot("#ffffff")
    box(d, -1.1, -0.5, 1.0, 1.25, 1.62, bev=0.06, name="RearSight")
    box(d, tip - 0.9, tip - 0.35, 0.32, 1.25, 1.62, bev=0.05, name="FrontSight")
    boxes(c, [(tip - 0.92, tip - 0.86, -0.1, 0.1, 1.38, 1.58)], 0)
    plate(frame, [(-1.5, 0.0), (tip - 0.5, 0.0), (tip - 0.6, -0.85), (5.4, -1.05), (4.9, -1.25), (-1.0, -1.25), (-2.0, -0.5)], wide * 0.86, bev=0.16, name="Frame")
    if light:
        box(poly("#393b40"), 5.8, tip - 0.6, 1.3, -1.7, -0.8, bev=0.14, name="Light")
        tube(lens(), tip - 0.7, tip - 0.5, 0.36, z=-1.25, bev=0)
    if hammer:
        sweep(s, curve([(-1.3, 0, 0.3), (-1.9, 0, 0.9), (-2.1, 0, 1.4)], 4), 0.26, sides=12, name="Hammer")
    if held:
        return
    k = grip_len / 4.7
    lean = math.tan(math.radians(15))

    def g(u, v):
        return (u - v * k * lean, -0.85 - v * k)

    plate(frame, [(-2.3, -0.25), (2.5, -0.6), g(2.15, 0.7), g(1.8, 1.6), g(1.72, 2.6), g(1.9, 3.6), g(2.1, 4.6), g(-1.5, 4.6), g(-1.55, 3.7), g(-1.9, 2.5), g(-1.78, 1.5), g(-1.35, 0.6)],
          wide * 0.84, bev=0.26, soft=0.4, name="GripFrame")
    plate(panels, [g(-1.05, 0.7), g(1.35, 0.8), g(1.2, 1.8), g(1.2, 2.8), g(1.4, 4.0), g(-1.1, 4.0), g(-1.4, 2.5), g(-1.25, 1.6)], wide * 1.0, bev=0.16, soft=0.35, name="Panels")
    pins([g(0.1, 1.3), g(0.15, 3.5)], wide * 0.98, 0.17)
    plate(d, [g(-1.55, 4.5), g(2.15, 4.5), (g(2.2, 4.9)[0], g(0, 4.9)[1] - tail), (g(-1.5, 4.9)[0], g(0, 4.9)[1] - tail)], wide * 0.8, bev=0.08, soft=0.1, name="Foot")
    loop(frame, 1.95, 4.95, -0.9, 2.2, t=0.32, w=0.6)
    sweep(d, curve([(3.5, 0, -1.1), (3.6, 0, -1.8), (3.2, 0, -2.4)], 5), 0.19, sides=10, name="Trigger")


def m9(held):
    pistol(held, LENGTH["m9"], dark("#61656d"), dark("#54575e"), poly("#393b40"), open_top=True)


def m9_cursed(held):
    glow = K.glowing("M_Cursed", "#3a0f6b", "#9a4bff", "#f0d8ff", 1.6, scale=0.9)
    pistol(held, LENGTH["m9_cursed"], steel("#5b4a86"), steel("#41356a"), glow, open_top=True, sight=dot("#c78bff"))


def m93r(held):
    end = LENGTH["m93r"]
    pistol(held, end, steel("#65704f", 0.4), steel("#56603f", 0.42), poly("#3a412c"), open_top=True, comp=dark(), tail=1.5)
    if not held:
        sweep(dark(), [(7.4, 0, -0.9), (8.3, 0, -3.6)], 0.3, sides=12, name="Foregrip")


def glock(held):
    pistol(held, LENGTH["glock"], dark("#55585f"), poly("#404247"), poly("#393b40"), hammer=False, light=False, wide=2.05)


def p30l(held):
    pistol(held, LENGTH["p30l"], dark("#54575e"), poly("#404247"), poly("#34363b"), comp=steel("#969ba4", 0.3), light=True)


def m1911(held):
    pistol(held, LENGTH["m1911"], steel("#8f949d", 0.28), steel("#858a93", 0.3), wood("honey"), trim=dark())


def deagle(held):
    end = LENGTH["deagle"]
    chrome = K.silver()
    pistol(held, end, chrome, chrome, rubber(), wide=2.3, grip_len=5.1, ribs=6, trim=chrome)
    # the heavy ribbed barrel
    boxes(steel("#969ba4", 0.24), [(6.6 + k * 0.9, 7.0 + k * 0.9, -1.19, 1.19, 0.55, 1.05) for k in range(4)], 0.05, "Cut")
    box(chrome, 5.9, end - 0.3, 1.2, 1.25, 1.5, bev=0.1, name="TopRib")


def revolver(held, end, metal, grips, r=0.58, cyl=1.32, shroud=0.0, vent=False, ports=0, grip_len=4.6, laser=False, trim=None):
    z = 0.45
    d = trim or dark()
    plate(metal, [(-1.3, 0.6), (-0.7, 1.05), (4.2, 1.15), (4.2, -1.35), (0.4, -1.5), (-0.8, -1.3), (-1.8, -0.4)], 1.25, bev=0.16, soft=0.3, name="Frame")
    # the cylinder bulges out on both sides
    lathe(metal, [(0.6, cyl * 0.86), (0.75, cyl), (3.2, cyl), (3.4, cyl * 0.86)], z=-0.1, name="Cylinder")
    for k in range(6):
        a = math.tau * (k + 0.5) / 6
        y, h = math.cos(a) * cyl * 0.98, -0.1 + math.sin(a) * cyl * 0.98
        sweep(dark("#3f434b"), [(1.7, y, h), (3.3, y, h)], 0.24, sides=10, cap=0.9, name="Flute")
    tube(metal, 4.0, end, r, z=z, bev=0.08, name="Barrel")
    if shroud:
        plate(metal, [(4.0, z + 0.2), (end - shroud, z + 0.2), (end - shroud, -0.75), (4.0, -0.95)], r * 1.7, bev=0.16, name="Shroud")
        boxes(metal, [(4.0, end - 0.3, -0.34, 0.34, z + r * 0.7, z + r + 0.34)], 0.08, "Rib")
        if vent:
            boxes(bore(), [(4.8 + k * 1.3, 5.6 + k * 1.3, -0.36, 0.36, z + r * 0.86, z + r + 0.12) for k in range(max(1, int((end - 5.6) / 1.3)))], 0.03)
    else:
        tube(metal, 4.0, end - 1.6, 0.34, z=-0.45, name="Ejector")
    for k in range(ports):
        boxes(bore(), [(end - 1.9 + k * 0.6, end - 1.55 + k * 0.6, -r * 1.0, r * 1.0, z + r * 0.4, z + r + 0.36)], 0.03)
    muzzle_hole(end, r * 0.6, z=z)
    post(end - 0.6, z + r * 0.8, z + r + 0.6, 0.24, 0.7, dot("#ff7a3a") if shroud else d)
    sweep(d, curve([(-0.9, 0, 0.6), (-1.6, 0, 1.2), (-2.3, 0, 1.4)], 5), 0.28, sides=12, name="Hammer")
    if laser:
        tube(poly("#393b40"), 4.4, 8.0, 0.44, z=-1.1, bev=0.1)
        tube(dot("#ff2a2a"), 7.9, 8.06, 0.26, z=-1.1, bev=0)
    if held:
        return
    plate(grips, [(-0.9, -0.5), (0.7, -1.2), (0.6, -2.4), (-0.1, -3.4), (-0.6, -grip_len), (-2.0, -grip_len - 0.7), (-3.2, -grip_len - 0.3), (-2.9, -2.8), (-2.2, -1.2)], 1.45, bev=0.34, soft=0.6, name="Grips")
    loop(d if trim else metal, 1.2, 3.8, -1.2, 2.0, t=0.28, w=0.5)
    sweep(d, curve([(2.3, 0, -1.3), (2.4, 0, -2.0), (2.0, 0, -2.6)], 5), 0.18, sides=10, name="Trigger")


def ot38(held):
    revolver(held, LENGTH["ot38"], steel("#9aa7b8", 0.28), wood("cherry"), r=0.6)


def ots38(held):
    revolver(held, LENGTH["ots38"], dark("#54575e"), wood("ebony"), r=0.62, shroud=0.2, laser=True)


def colt45(held):
    revolver(held, LENGTH["colt45"], steel("#8a94a4", 0.24), S.mat_paint("M_Ivory", "#eadfc6", rough=0.4, coat=0.5), r=0.54, trim=K.brass())


def sw500(held):
    revolver(held, LENGTH["sw500"], K.silver(), rubber(), r=0.72, cyl=1.5, shroud=1.2, vent=False, ports=2, grip_len=5.0)


def flare_gun(held):
    end = LENGTH["flare_gun"]
    o, k = K.lacquer("#ff6a1f", 0.8, 0.32), poly("#404247")
    tube(o, 1.4, end, 1.12, z=0.3, bev=0.16, name="Barrel")
    for x in (1.9, end - 0.7):
        tube(k, x, x + 0.4, 1.2, z=0.3, bev=0.08)
    muzzle_hole(end, 0.84, z=0.3)
    plate(o, [(-1.6, 0.9), (-0.6, 1.4), (1.8, 1.3), (1.8, -1.2), (4.8, -1.0), (4.8, -1.6), (-0.4, -1.7), (-1.8, -0.8)], 1.7, bev=0.2, name="Frame")
    sweep(k, curve([(-1.1, 0, 0.9), (-1.8, 0, 1.6), (-2.4, 0, 1.8)], 5), 0.3, sides=12, name="Hammer")
    boxes(dot("#fff0a8"), [(3.6, 6.2, -0.14, 0.14, 1.4, 1.5)], 0.03, "Stripe")
    if held:
        return
    plate(k, [(-1.4, -0.7), (0.8, -1.4), (0.5, -2.6), (0.1, -3.7), (-0.3, -5.3), (-2.5, -5.5), (-2.9, -3.8), (-2.7, -2.6), (-2.2, -1.4)], 1.6, bev=0.34, soft=0.5, name="Grips")
    loop(o, 1.0, 3.7, -1.35, 2.1, t=0.32, w=0.6)
    sweep(k, curve([(2.2, 0, -1.5), (2.3, 0, -2.2), (1.9, 0, -2.8)], 5), 0.19, sides=10, name="Trigger")


# ------------------------------------------------------------------ the odd ones


def spud():
    """A potato's skin."""
    return camo("M_Spud", "#9a6a35", "#b98546", "#cfa062", 0.9)


def potato(at, size, turn=0.0):
    x, y, z = at
    ball(spud(), at, (size * 1.3, size, size * 0.92), (0.2, 0.1, turn), name="Potato")
    eye = S.mat_paint("M_SpudEye", "#6f4a22", rough=0.8)
    for a, b in ((0.4, 0.6), (-0.7, 0.9), (0.1, -0.8), (1.5, 0.3)):
        ball(eye, (x + math.cos(a) * size * 0.8, y - size * 0.62 * math.cos(b), z + math.sin(b) * size * 0.72), size * 0.1, seg=10)


def potato_cannon(held):
    end = LENGTH["potato_cannon"]
    o, d, w = K.lacquer("#d9722a", 0.6, 0.36), dark(), wood("walnut")
    tube(steel("#828790"), -6.0, 5.4, 1.65, bev=0.2, name="Chamber")
    for x in (-5.6, -1.2, 4.6):
        tube(o, x, x + 0.7, 1.82, bev=0.14)
    tube(steel("#969ba4", 0.3), 5.0, end, 1.32, bev=0.14, name="Barrel")
    tube(o, end - 1.2, end, 1.5, bev=0.16)
    muzzle_hole(end, 1.05)
    potato((1.7, 0, 2.2), 1.2)
    ring(d, (1.7, 0, 1.7), 1.0, 0.18)
    if held:
        return
    grip(w, 1.4, 4.0, 1.3, 14, z=-1.5)
    trigger(3.0, -2.5)
    upright(w, 7.6, -4.6, -1.2, 0.5, 0.6, bev=0.14)


def potato_smg(held):
    end = LENGTH["potato_smg"]
    o, d, w = K.lacquer("#d9722a", 0.6, 0.36), dark(), wood("walnut")
    box(steel("#828790"), -0.6, 8.0, 1.9, -0.9, 0.9, bev=0.24)
    tube(steel("#969ba4", 0.3), 7.8, end, 0.72, bev=0.1)
    tube(o, end - 1.0, end, 0.9, bev=0.12)
    muzzle_hole(end, 0.5)
    box(w, 8.4, 12.4, 1.9, -1.4, 0.1, bev=0.4)
    upright(o, 6.0, 0.7, 1.4, 1.5, 2.1, bev=0.1, name="Hopper")
    for x, y, s in ((5.2, -0.7, 1.0), (6.7, 0.6, 1.05), (5.5, 0.9, 0.9), (6.6, -0.9, 0.9)):
        potato((x, y, 1.9), s, x)
    if held:
        return
    grip(w, 1.4, 3.8, 1.25, 16, z=-0.8)
    trigger(3.0, -1.8)
    butt(w, -0.4, -7.6, top=0.4, neck=-0.8, toe=-3.6, heel=-0.6)


def potato_lmg(held):
    end = LENGTH["potato_lmg"]
    o, d = K.lacquer("#d9722a", 0.6, 0.36), dark()
    m = steel("#828790")
    tube(m, -1.0, 9.0, 1.9, bev=0.3, name="Motor")
    for k in range(6):
        a = math.tau * k / 6
        tube(steel("#969ba4", 0.3), 9.0, end, 0.42, y=math.cos(a) * 1.05, z=math.sin(a) * 1.05, name="Barrel")
    for x in (10.0, 17.6, end - 1.4):
        tube(o, x, x + 0.6, 1.62, bev=0.12)
    tube(d, 9.0, end - 0.6, 0.45)
    box(o, 2.0, 8.0, 3.0, -4.2 if not held else -2.6, -1.4, bev=0.4, name="Bin")
    potato((4.2, -0.5, 2.0), 1.1)
    potato((6.0, 0.4, 2.0), 1.0, 1.0)
    if held:
        return
    upright(d, -0.2, 1.4, 3.6, 0.4)
    sweep(d, [(-0.2, 0, 3.4), (3.6, 0, 3.4)], 0.42, sides=14)


def bugle(held):
    end = LENGTH["bugle"]
    b = K.brass()
    lathe(b, [(8.6, 0.46), (10.6, 0.6), (12.2, 0.95), (13.4, 1.6), (14.4, 2.5), (end - 0.02, 3.0), (end, 2.9)], z=0.9, name="BellOfBugle")
    path = curve([(9.0, 0, 0.9), (3.0, 0, 0.9), (0.6, 0, 0.6), (0.0, 0, -0.8), (0.8, 0, -2.2), (3.0, 0, -2.5), (9.4, 0, -2.5), (11.0, 0, -1.8), (11.2, 0, -0.9), (10.0, 0, -0.2), (4.0, 0, -0.3), (-3.6, 0, 0.0)], 8)
    sweep(b, path, 0.46, sides=20, name="Pipe")
    tube(K.silver(), -5.0, -3.4, 0.72, 0.4, z=0.02, bev=0.1, name="Mouthpiece")
    red = K.satin("#c8102a")
    sweep(red, curve([(4.6, -0.5, 0.6), (4.8, -0.75, -2.0), (5.6, -0.8, -4.2)], 6), [0.5, 0.42, 0.5], sides=12, squash=0.4, name="Cord")


GUNS = {k: globals()[k] for k in BARREL}

# two of a kind, crossed on one icon
DUAL = {f"{k}_dual": k for k in ("m9", "m93r", "glock", "p30l", "ot38", "ots38", "colt45", "m1911", "deagle", "flare_gun")}


def held_picture(name):
    """From above, the muzzle toward the top; from the hand (or what reaches back past it) to the muzzle."""
    S.new_scene(f"{name}-top", samples=64)
    K.overhead()
    K.rim(0.7)
    GUNS[name](True)
    a, b = -BACK.get(name, 0.0), LENGTH[name]
    K.shot(f"{name}-top", 13.0, b - a, 40, (0, 0, 1), (1, 0, 0), ((a + b) / 2, 0, 0), 96)


def icon(name):
    S.new_scene(f"{name}-loot", samples=64)
    key = S.key_light(3.5)
    key.rotation_euler = Vector((0.5, 0.62, -0.74)).to_track_quat("-Z", "Y").to_euler()
    K.rim(0.6)
    sky = bpy.context.scene.world.node_tree.nodes["Background"]
    sky.inputs["Color"].default_value = (*S.rgb("#b4c1d6"), 1)
    sky.inputs["Strength"].default_value = 0.75
    if name in DUAL:
        one = DUAL[name]
        with Group() as back:
            GUNS[one](False)
        back.move(Matrix.Translation((LENGTH[one] * 0.72, 2.4, 0)) @ Matrix.Rotation(math.pi, 4, "Z") @ about((0, 0, 0), -34, "Y"))
        with Group() as front:
            GUNS[one](False)
        front.move(about((0, 0, 0), -34, "Y"))
    else:
        GUNS[name](False)
    if not K.PREVIEW and "--blend" in K.ARGS:
        S.save_blend(os.path.join(HERE, "blend", f"gun-{name.replace('_', '-')}.blend"))
    eye, up = Vector((0.3, -1.0, 0.42)).normalized(), Vector((0.14, 0, 1))
    x = up.cross(eye).normalized()
    y = eye.cross(x)
    pts = K.bounds()
    us, vs = [p.dot(x) for p in pts], [p.dot(y) for p in pts]
    w, h = (max(us) - min(us)) * 1.02, (max(vs) - min(vs)) * 1.04
    center = x * (max(us) + min(us)) / 2 + y * (max(vs) + min(vs)) / 2
    K.shot(f"{name}-loot", w, h, 620 / max(w, h), eye, up, center, 96)


if __name__ == "__main__":
    names = [a for a in K.ARGS[1:] if not a.startswith("--")] or [*GUNS, *DUAL]
    for gun in names:
        if "--icon" not in K.ARGS and gun in GUNS:
            held_picture(gun)
        if "--held" not in K.ARGS:
            icon(gun)
