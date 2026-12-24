"""
The big pictures the game shows between two matches (client/src/ads/houseAds.ts): the Ice
Dragon over the woods, the Snowcat on its way, a husky by the fire, the market in the snow.
All of them are built from the same models as the game itself, seen at eye level.

    ENV/bin/python client/art/prismfall3d/keyart.py OUT_DIR [dragon snowcat husky market] [--percent N]
    python3 client/art/prismfall3d/finish_keyart.py OUT_DIR

The words stand at the lower left, so what matters is in the middle and on the right. The sky
is painted in by finish_keyart.py.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
HERE = os.path.dirname(os.path.abspath(__file__))
ARGS = [a for a in sys.argv[1:] if a != "--"]
PERCENT = 100
if "--percent" in ARGS:
    i = ARGS.index("--percent")
    PERCENT = int(ARGS[i + 1])
    del ARGS[i : i + 2]
OUT = os.path.abspath(ARGS[0]) if ARGS else "/tmp/prismfall3d-renders"
# (the other scripts read their own words from the command line)
sys.argv = [sys.argv[0], "--", OUT]

import bpy  # noqa: E402
from mathutils import Matrix, Vector, noise  # noqa: E402

import dragon as D  # noqa: E402
import husky as H  # noqa: E402
import lib3d as L  # noqa: E402
import lobby  # noqa: E402
import northpole  # noqa: E402
import pines  # noqa: E402
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import vehicles as V  # noqa: E402

SIZE = (1600, 1000)
smooth, lamp, stand, group, bring = lobby.smooth, lobby.lamp, lobby.stand, lobby.group, lobby.bring


def drifts(flat=(0.0, 0.0, 4.0, 9.0), rough=1.0):
    """makes the ground of a picture: soft drifts, flat round one place (x, y, from, to)"""
    fx, fy, r0, r1 = flat

    def height(x, y):
        h = 0.62 * noise.noise(Vector((x * 0.12, y * 0.12, 4.2))) + 0.2 * noise.noise(Vector((x * 0.42, y * 0.42, 7.7)))
        h += 0.035 * noise.noise(Vector((x * 1.5, y * 1.5, 2.6)))
        near = smooth(r1, r0, math.hypot(x - fx, y - fy))
        return h * rough * (1 - near) + 0.6 * smooth(10, 34, y)

    lobby.ground_height = height
    return height


def ground(x0=-40, x1=40, y0=-16, y1=70, step=0.3, dent=None):
    n, m = int((x1 - x0) / step) + 1, int((y1 - y0) / step) + 1
    h = lobby.ground_height
    verts = []
    for j in range(m):
        for i in range(n):
            x, y = x0 + i * step, y0 + j * step
            verts.append((x, y, h(x, y) - (dent(x, y) if dent else 0)))
    faces = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(m - 1) for i in range(n - 1)]
    return lobby.mesh("Key_Ground", verts, faces, lobby.snow())


def pine_kinds():
    return [
        group(f"KeyPine{k}", lambda k=k, tiers=tiers, bits=bits, shapes=shapes: pines.pine(f"KeyPine{k}", 40 + k, size=1.0, tiers=tiers, snow=bits, shapes=shapes, spread=0.82))
        for k, (tiers, bits, shapes) in enumerate(((7, 0.75, ("narrow", "wide")), (6, 0.9, ("wide", "narrow")), (8, 0.55, ("ragged", "wide")), (7, 0.95, ("wide", "ragged"))))
    ]


def woods(rows, gap, seed, size=1.0, spread=1.0):
    """rows of pines across the back; `gap(y)` is (from, to), where none stand"""
    rng = random.Random(seed)
    kinds = pine_kinds()
    for y in rows:
        half = (16 + y) * spread
        x = -half
        while x < half:
            px, py = x + rng.uniform(-1.2, 1.2), y + rng.uniform(-1.6, 1.6)
            a, b = gap(py)
            if not a < px < b:
                stand(kinds[rng.randrange(4)], px, py, turn=rng.uniform(0, 6.28), size=size * rng.uniform(0.78, 1.18), z=lobby.ground_height(px, py) - 0.45)
            x += rng.uniform(3.4, 5.2)
    return kinds


def rocks(spots, seed=3):
    rng = random.Random(seed)
    rock = L.mat_snowy("M_Key_Rock", "#69717c", snow_from=0.3, snow_to=0.6)
    for k, (x, y, r) in enumerate(spots):
        z = lobby.ground_height(x, y)
        o = L.rock(f"Key_Rock_{k}", rock, r, r * 0.8, rng, subdiv=3, rough=0.16)
        o.location = (x, y, z - 0.1)
        S.shade_smooth(o)
        S.bevel(o, 0.08 * r, segments=3, limit_deg=20)
        K._snow_pile(f"Key_RockSnow_{k}", (x, y + 0.1 * r, z - 0.1 + r * 0.72), r * 0.72, r * 0.6, r * 0.2, seed=k)


def spot(at, to, color, power, angle, soft=0.5, blend=0.6):
    data = bpy.data.lights.new("L_Key", "SPOT")
    data.energy = power
    data.color = S.rgb(color)
    data.spot_size = math.radians(angle)
    data.spot_blend = blend
    data.shadow_soft_size = soft
    o = bpy.data.objects.new("L_Key", data)
    bpy.context.scene.collection.objects.link(o)
    o.location = at
    o.rotation_euler = (Vector(to) - Vector(at)).to_track_quat("-Z", "Y").to_euler()
    return o


# ------------------------------------------------------------------ the Ice Dragon


def made(build):
    """what a builder makes"""
    scene = bpy.context.scene
    before = set(scene.objects)
    build()
    bpy.context.view_layer.update()
    return [o for o in set(scene.objects) - before if o.type == "MESH"]


def model(name):
    """like `bring`, but the objects themselves, to be bent and taken apart"""
    with bpy.data.libraries.load(os.path.join(HERE, "blend", name + ".blend")) as (src, dst):
        dst.objects = src.objects
    out = []
    for o in dst.objects:
        if o is None:
            continue
        if o.type != "MESH" or o.name.startswith("shadow_catcher"):
            bpy.data.objects.remove(o)
            continue
        bpy.context.scene.collection.objects.link(o)
        if o.data.users > 1:
            o.data = o.data.copy()
        out.append(o)
    bpy.context.view_layer.update()
    return out


def line_through(points):
    """a smooth line, as a function of 0..1 -> a place on it and the way it goes there"""

    def at(t):
        t = max(0.0, min(1.0, t)) * (len(points) - 1)
        i = min(len(points) - 2, int(t))
        f = t - i
        p = [Vector(points[max(0, min(len(points) - 1, i + k))]) for k in (-1, 0, 1, 2)]
        b = p[2] - p[0]
        c = 2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]
        d = -p[0] + 3 * p[1] - 3 * p[2] + p[3]
        return 0.5 * (2 * p[1] + b * f + c * f * f + d * f**3), (0.5 * (b + 2 * c * f + 3 * d * f * f)).normalized()

    return at


def basis(p, x, y, z):
    return Matrix(((x.x, y.x, z.x, p.x), (x.y, y.y, z.y, p.y), (x.z, y.z, z.z, p.z), (0, 0, 0, 1)))


def ice_dragon(points, look, back, wings, jaw=0.34):
    """
    The dragon of the game with its body bent along `points` (from the tip of the tail to the back
    of the head), its back towards `back`, looking along `look`. wings: the moment of the beat and
    how much higher it is held, for the left one and the right one. Returns where its mouth is.
    """
    x0, x1 = D.TAIL_X - 0.6, D.PROFILE[-1][0]
    spine = line_through(points)

    def frame(t):
        p, d = spine(t)
        side = Vector(back).cross(d).normalized()
        return p, d, side, d.cross(side).normalized()

    for o in model("dragon-body"):
        m = o.matrix_world.copy()
        for v in o.data.vertices:
            q = m @ v.co
            p, d, side, up = frame((q.x - x0) / (x1 - x0))
            v.co = p + d * max(0, q.x - x1) + side * q.y + up * (q.z - 2.6)
        o.parent = None
        o.matrix_world = Matrix.Identity(4)
        o.data.update()
    p, _, _, _ = frame(1.0)
    look = Vector(look).normalized()
    left = Vector((0, 0, 1)).cross(look).normalized()
    at = basis(p + look * 1.6, look, left, look.cross(left)) @ Matrix.Translation((0, 0, -2.7))
    for o in model("dragon-head"):
        # (the jaw hangs open: it turns about the corners of the mouth)
        drop = Matrix.Identity(4)
        if o.name.startswith(("Jaw", "Throat")):
            drop = Matrix.Translation((0.2, 0, 2.3)) @ Matrix.Rotation(jaw, 4, "Y") @ Matrix.Translation((-0.2, 0, -2.3))
        o.matrix_world = at @ drop @ o.matrix_world
    p, d, side, up = frame((D.SHOULDER_X - x0) / (x1 - x0))
    for s, (phase, lift) in zip((1, -1), wings):
        parts = made(lambda phase=phase: D.wing(phase))
        at_wing = basis(p + side * s * 1.3 + up * 0.9, d, side, up) @ Matrix.Rotation(s * lift, 4, "X")
        at_wing = at_wing @ Matrix.Diagonal((1, s, 1, 1)) @ Matrix.Translation((0, 0, -8.0))
        for o in parts:
            o.matrix_world = at_wing @ o.matrix_world
    return at @ Vector((4.6, 0, 2.3)), look


def _maths(nt, op, a, b=None, clamp=False):
    n = nt.nodes.new("ShaderNodeMath")
    n.operation = op
    n.use_clamp = clamp
    for k, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[k].default_value = v
        else:
            nt.links.new(v, n.inputs[k])
    return n.outputs[0]


def mist_stuff(name, build, colour, light, shine, thick):
    """mist in the air: `build(nt, x, y, z)` says how dense it is at a place of the object, 0..1"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    dense, bright = build(nt, *(sep.outputs[k] for k in "XYZ"))
    scatter = nt.nodes.new("ShaderNodeVolumeScatter")
    scatter.inputs["Color"].default_value = (*S.rgb(colour), 1)
    scatter.inputs["Anisotropy"].default_value = 0.3
    nt.links.new(_maths(nt, "MULTIPLY", dense, thick), scatter.inputs["Density"])
    glow = nt.nodes.new("ShaderNodeEmission")
    glow.inputs["Color"].default_value = (*S.rgb(light), 1)
    nt.links.new(_maths(nt, "MULTIPLY", _maths(nt, "MULTIPLY", dense, bright), shine), glow.inputs["Strength"])
    both = nt.nodes.new("ShaderNodeAddShader")
    end = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(scatter.outputs["Volume"], both.inputs[0])
    nt.links.new(glow.outputs["Emission"], both.inputs[1])
    nt.links.new(both.outputs[0], end.inputs["Volume"])
    return mat


def _clouds(nt, x, y, z, scale, detail=6.0, twist=0.7, seed=0.0):
    at = nt.nodes.new("ShaderNodeCombineXYZ")
    for k, v in zip("XYZ", (x, y, z)):
        nt.links.new(v, at.inputs[k])
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.noise_dimensions = "4D"
    n.inputs["W"].default_value = seed
    n.inputs["Scale"].default_value = scale
    n.inputs["Detail"].default_value = detail
    n.inputs["Roughness"].default_value = 0.62
    n.inputs["Distortion"].default_value = twist
    nt.links.new(at.outputs["Vector"], n.inputs["Vector"])
    return n.outputs["Fac"]


# how thick the mist is and how much it shines, its light, how ragged, how full
MIST = dict(thick=1.6, shine=4.6, light="#9fe4ff", rough=8.0, floor=0.42, cloud_thick=0.9, cloud_shine=0.9)


def breath(mouth, way, length, r0, r1):
    """the frost it breathes: a cone of mist that streams away from the mouth, bright at its heart"""

    def dense(nt, x, y, z):
        m = lambda *a, **k: _maths(nt, *a, **k)
        t = m("DIVIDE", x, length, clamp=True)
        r = m("ADD", m("MULTIPLY", m("POWER", t, 0.85), r1 - r0), r0)
        yy, zz = m("DIVIDE", y, r), m("DIVIDE", z, r)
        q = m("SQRT", m("ADD", m("MULTIPLY", yy, yy), m("MULTIPLY", zz, zz)))
        # long wisps that follow the stream, finer ones over them
        stream = m("MULTIPLY", m("POWER", t, 0.7), 2.3)
        wisps = _clouds(nt, stream, yy, zz, 1.7, seed=2.0)
        fine = _clouds(nt, m("MULTIPLY", stream, 1.6), yy, zz, 4.6, detail=4.0, twist=0.3, seed=7.0)
        body = m("ADD", m("MULTIPLY", m("SUBTRACT", wisps, 0.5), MIST["rough"]), m("MULTIPLY", m("SUBTRACT", fine, 0.5), MIST["rough"] * 0.45))
        body = m("ADD", body, m("SUBTRACT", MIST["floor"], m("MULTIPLY", m("POWER", q, 1.6), 1.25)))
        ends = m("MULTIPLY", m("MULTIPLY", t, 14.0, clamp=True), m("MULTIPLY", m("SUBTRACT", 1.0, t), 5.0, clamp=True))
        out = m("MULTIPLY", m("MULTIPLY", body, 1.0, clamp=True), ends)
        # (as thick to look through at the narrow end as at the wide one)
        out = m("DIVIDE", out, r)
        heart = m("SUBTRACT", 1.15, m("MULTIPLY", q, 0.8), clamp=True)
        return out, m("MULTIPLY", heart, m("SUBTRACT", 1.0, m("MULTIPLY", t, 0.72)))

    mat = mist_stuff("M_KeyBreath", dense, "#eaf8ff", MIST["light"], MIST["shine"], MIST["thick"])
    verts, faces = [], []
    n, m = 14, 28
    for i in range(n + 1):
        t = i / n
        r = (r0 + (r1 - r0) * t**0.85) * 1.25 + 0.02
        for j in range(m):
            a = math.tau * j / m
            verts.append((t * length, math.cos(a) * r, math.sin(a) * r))
    for i in range(n):
        for j in range(m):
            faces.append((i * m + j, i * m + (j + 1) % m, (i + 1) * m + (j + 1) % m, (i + 1) * m + j))
    faces += [tuple(reversed(range(m))), tuple(n * m + j for j in range(m))]
    o = lobby.mesh("KeyMist", verts, faces, mat, soft=False)
    way = Vector(way).normalized()
    left = Vector((0, 0, 1)).cross(way).normalized()
    o.matrix_world = basis(Vector(mouth), way, left, way.cross(left))


def cold_cloud(at, wide, high, seed=3.0):
    """where the breath meets the ground: it rolls out to all sides"""

    def dense(nt, x, y, z):
        m = lambda *a, **k: _maths(nt, *a, **k)
        q = m("SQRT", m("ADD", m("MULTIPLY", x, x), m("MULTIPLY", y, y)))
        h = m("MULTIPLY", m("ADD", z, 1.0), 0.5)
        roll = _clouds(nt, x, y, m("MULTIPLY", z, 0.5), 2.1, seed=seed)
        fine = _clouds(nt, x, y, m("MULTIPLY", z, 0.5), 6.0, detail=4.0, twist=0.3, seed=seed + 4)
        body = m("ADD", m("MULTIPLY", m("SUBTRACT", roll, 0.5), 3.6), m("MULTIPLY", m("SUBTRACT", fine, 0.5), 1.4))
        body = m("ADD", body, m("SUBTRACT", 0.95, m("ADD", m("MULTIPLY", m("POWER", q, 2.2), 1.5), m("MULTIPLY", h, 1.7))))
        rim = m("MULTIPLY", m("SUBTRACT", 1.0, q), 6.0, clamp=True)
        return m("MULTIPLY", m("MULTIPLY", body, 1.0, clamp=True), rim), m("SUBTRACT", 1.0, m("MULTIPLY", q, 0.8), clamp=True)

    mat = mist_stuff("M_KeyCloud", dense, "#eaf8ff", "#7ad2ff", MIST["cloud_shine"], MIST["cloud_thick"])
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1.0, depth=2.0)
    o = bpy.context.active_object
    o.name = "KeyMist_Ground"
    o.data.materials.append(mat)
    o.location = (at[0], at[1], at[2] + high / 2)
    o.scale = (wide, wide, high / 2)


def dragon():
    drifts(flat=(8, -4, 4.0, 12.0))
    ground(-60, 60, -14, 120, 0.42)
    # a lane through the woods, along which it came
    woods(range(-6, 112, 5), lambda y: (1.5 - y * 0.30 - 4.5, 15.5 - y * 0.18) if y < 40 else (-13, 2), 5, size=1.06, spread=1.0)
    mouth, way = ice_dragon(
        [(-19, 31, 17), (-14.2, 25, 16.4), (-9.6, 18.4, 15.8), (-5.2, 12.2, 15.4), (-1.6, 6.4, 14.8), (0.8, 2.4, 14.0), (2.4, -0.6, 12.8)],
        (0.66, -0.50, -0.56),
        (0.1, -0.5, 1.0),
        ((0.10, 0.0), (0.10, 0.02)),
    )
    down = (mouth.z - 0.6) / -way.z
    hit = mouth + way * down
    breath(mouth - way * 0.5, way, down + 2.2, 0.34, 4.3)
    cold_cloud((hit.x + way.x * 2.5, hit.y + way.y * 2.5, 0.0), 11.0, 4.2)
    # what it has frozen already
    ice = S.mat_paint("M_Key_Ice", "#8fd6f7", rough=0.12, coat=1.0)
    pale = L.mat_crystal("M_Key_Shard", "#7fe0ff", glow=0.5, rough=0.06)
    rng = random.Random(8)
    for k in range(70):
        a, r = rng.uniform(0, 6.28), rng.uniform(0.35, 1.0) ** 0.7 * 7.2
        x, y = hit.x + math.cos(a) * r, hit.y + math.sin(a) * r
        high = rng.uniform(0.7, 2.6) * (1.3 - r / 8.5)
        o = L.crystal(f"Key_Shard_{k}", pale if k % 3 else ice, high * 0.24, high, high * 0.4, rng)
        L.place(o, (x, y, lobby.ground_height(x, y) - 0.1), tilt=rng.uniform(0.15, 0.7), toward=a)
    # the breath lights everything round it from below
    lamp(hit.x, hit.y, 5.0, "#58d8ff", 1700, radius=2.4)
    middle = mouth + way * down * 0.4
    lamp(middle.x - 2.2, middle.y - 2.2, middle.z, "#7fe6ff", 900, radius=1.2)
    lamp(mouth.x + way.x, mouth.y + way.y - 1.4, mouth.z - 1.2, "#9ff0ff", 200, radius=0.5)
    # splinters of ice that fly with it
    for k in range(230):
        t = rng.uniform(0.05, 1.15)
        a, q = rng.uniform(0, 6.28), rng.uniform(0.1, 1.25) ** 0.6 * (0.4 + 4.2 * t)
        left = Vector((0, 0, 1)).cross(way).normalized()
        p = mouth + way * down * t + left * math.cos(a) * q + way.cross(left) * math.sin(a) * q
        if p.z < 0.4:
            continue
        r = rng.uniform(0.03, 0.12) * (0.6 + t)
        o = L.crystal(f"Key_Chip_{k}", pale if k % 2 else ice, r * 0.45, r * 2.6, r, rng)
        o.location = p
        o.rotation_euler = way.to_track_quat("Z", "Y").to_euler()


# ------------------------------------------------------------------ the Snowcat


def bow_wave():
    """the snow it pushes along: a rolling heap in front of the blade, and lumps that fly off it"""
    rng = random.Random(4)
    white = lobby.snow()
    n, m = 72, 16
    verts, faces = [], []
    for i in range(n + 1):
        y = -3.5 + 7.0 * i / n
        edge = max(0.0, 1 - (abs(y) / 3.5) ** 5)
        front = 5.05 + 0.42 * (1 - (abs(y) / 3.5) ** 2)
        lump = 0.5 + 0.5 * noise.noise(Vector((y * 0.9, 3.1, 0.0)))
        for j in range(m + 1):
            a = math.pi * j / m
            wide, high = (0.75 + 0.5 * lump) * (0.35 + 0.65 * edge), (0.55 + 0.75 * lump) * edge
            p = Vector((front + 0.25 - math.cos(a) * wide, y, math.sin(a) ** 0.8 * high - 0.06))
            p += noise.noise_vector(p * 1.7) * 0.2 * edge + noise.noise_vector(p * 5.0) * 0.06 * edge
            verts.append(p)
    for i in range(n):
        for j in range(m):
            k = i * (m + 1) + j
            faces.append((k, k + m + 1, k + m + 2, k + 1))
    lobby.mesh("KeyWave", verts, faces, white)
    for k in range(150):
        y = rng.uniform(-3.6, 3.6)
        far = rng.uniform(0, 1) ** 1.5
        r = rng.uniform(0.03, 0.15) * (1.1 - 0.6 * far)
        up = rng.uniform(0.0, 1.9) * (1 - far) + 0.05
        o = L.rock(f"KeyLump_{k}", white, r, r * 0.8, rng, subdiv=1, rough=0.2)
        o.location = (5.5 + far * 2.6 + rng.uniform(-0.3, 0.3), y * (1 + 0.35 * far), up)


def side_tracks():
    """the sides of its belts, which the game never shows: wheels, and the cleats that grip the snow"""
    steel = S.mat_paint("M_KeyCat_Steel", "#7d8796", rough=0.35, metal=0.7)
    dark = S.mat_paint("M_KeyCat_Dark", "#14161b", rough=0.7)
    orange = S.mat_paint("M_KeyCat_Hub", "#f08a1d", rough=0.35, coat=0.6)
    grey = S.mat_paint("M_KeyCat_Cleat", "#3a3f49", rough=0.55)
    for s in (-1, 1):
        y = s * 2.8
        for k, (x, r, z) in enumerate([(-3.55, 0.42, 0.74)] + [(-2.5 + i * 1.12, 0.47, 0.56) for i in range(5)] + [(3.2, 0.42, 0.74)]):
            for name, mat, rr, deep, out in (("Tyre", dark, r, 0.2, 0.02), ("Rim", steel, r * 0.74, 0.22, 0.05), ("Hub", orange, r * 0.42, 0.24, 0.08)):
                o = L.cylinder(f"KeyWheel_{name}_{s}_{k}", mat, rr, deep, -deep / 2, sides=32)
                o.rotation_euler = (math.pi / 2, 0, 0)
                o.location = (x, y + s * out, z)
                S.bevel(o, 0.03, segments=2, limit_deg=40)
            for i in range(6):
                a = math.tau * i / 6
                V.ball(f"KeyBolt_{s}_{k}_{i}", (x + math.cos(a) * r * 0.58, y + s * 0.18, z + math.sin(a) * r * 0.58), (0.035, 0.03, 0.035), steel)
        # once round the belt
        line = [(-4.0 + 0.42 * k, 0.0, 0) for k in range(1, 19)]
        rounds = [(x, 0.02, 0.0) for x, _, _ in line] + [(x, 1.44, 0.0) for x, _, _ in line]
        rounds += [(-4.12, 0.36, 0.9), (-4.3, 0.78, 1.57), (-4.12, 1.18, 2.2), (3.78, 0.36, -0.9), (3.95, 0.78, -1.57), (3.78, 1.18, -2.2)]
        for k, (x, z, turn) in enumerate(rounds):
            o = K._box(f"KeyCleat_{s}_{k}", (0.17, 1.36, 0.13), (x, s * 2.2, z), grey, bevel=0.03)
            o.rotation_euler = (0, turn, 0)


def snowcat():
    drifts(flat=(0, 0, 5.0, 11.0))

    def tracks(x, y):
        # two belts wide, behind the machine
        across, along = tracks.across(x, y)
        if along > -3.0:
            return 0.0
        return 0.2 * max(smooth(1.2, 0.85, abs(abs(across) - 2.05)), 0) * (1 + 0.35 * math.sin(along * 7.5))

    turn = math.radians(-60)
    c, s = math.cos(turn), math.sin(turn)
    at = Vector((2.3, 1.6))
    tracks.across = lambda x, y: (-(x - at.x) * s + (y - at.y) * c, (x - at.x) * c + (y - at.y) * s)
    ground(-40, 40, -16, 64, 0.22, dent=tracks)
    kinds = woods((12, 17, 23, 30, 38, 47), lambda y: (-1.5 - (y - 6) * 0.55 - 5.5, -1.5 - (y - 6) * 0.55 + 5.5), 9, size=1.05, spread=1.15)
    for x, y, size, k in ((-12.4, 3.4, 1.15, 0), (13.4, -0.6, 1.1, 1), (-9.4, 9.2, 1.1, 2), (16.0, 6.0, 1.35, 3)):
        stand(kinds[k], x, y, turn=x, size=size, z=lobby.ground_height(x, y) - 0.4)
    z = lobby.ground_height(at.x, at.y) + 0.02
    body = bring("cat-body")
    # (the snow on its blade is made to be seen from above)
    for o in [o for o in body.objects if o.name.startswith("BladeSnow")]:
        body.objects.unlink(o)
    stand(body, at.x, at.y, turn=turn, size=1.0, z=z)
    stand(group("KeyWave", bow_wave), at.x, at.y, turn=turn, size=1.0, z=z)
    stand(group("KeyTracks", side_tracks), at.x, at.y, turn=turn, size=1.0, z=z)
    ahead = Vector((c, s))
    q = at + ahead * 0.8
    stand(bring("cat-turret"), q.x, q.y, turn=turn - 0.30, size=1.0, z=z + 3.06)
    side = Vector((-s, c))
    # the lamps on its nose and on its roof
    for k in (-1, 1):
        a = at + ahead * 4.3 + side * 1.42 * k
        spot((a.x, a.y, z + 1.5), (a.x + ahead.x * 9, a.y + ahead.y * 9, z - 0.6), "#ffe9b8", 330, 46, soft=0.12)
        b = at + ahead * 3.1 + side * 0.9 * k
        spot((b.x, b.y, z + 3.3), (b.x + ahead.x * 12, b.y + ahead.y * 12, z - 0.3), "#fff2d2", 330, 60, soft=0.15)
        t = at - ahead * 4.7 + side * 1.55 * k
        lamp(t.x, t.y, z + 1.5, "#ff3a2a", 60, radius=0.2)
    lamp(-3.6, -7.0, 6.5, "#a9c6ff", 700, radius=2.5)
    lamp(7.5, -6.5, 5.0, "#ffd9a0", 260, radius=1.5)
    rocks(((11.4, 1.8, 0.9), (-8.2, 2.6, 0.9), (-7.0, 1.8, 0.5)))


# ------------------------------------------------------------------ the husky by the fire


def strands(o, count, length, lean=(0, 0, -0.35), seed=1, thick=0.009):
    """real hairs on a furry shape, lying the way fur lies"""
    m = o.modifiers.new("Hair", "PARTICLE_SYSTEM")
    ps = m.particle_system
    ps.seed = seed
    c = ps.settings
    c.type = "HAIR"
    c.count = count
    c.hair_step = 3
    c.display_step = 3
    c.render_step = 3
    c.child_type = "INTERPOLATED"
    c.rendered_child_count = 12
    c.child_length = 1.0
    c.clump_factor = 0.35
    c.roughness_2 = 0.012
    c.roughness_endpoint = 0.01
    # (Blender keeps the length as a speed: a quarter of it, out along the normal)
    c.hair_length = length * 0.55
    c.object_align_factor = [v * length * 0.32 for v in lean]
    c.factor_random = length * 0.05
    c.radius_scale = thick
    c.root_radius = 1.0
    c.tip_radius = 0.2
    return o


def hairy(name, balls, color, tint, count, length, lean=(0, 0, -0.35), voxel=0.032, shag=0.03):
    return strands(H.fur(name, balls, color, tint, voxel=voxel, shag=shag), count, length, lean, seed=len(name))


def line(a, b, r0, r1, n=6):
    return [(*(a[k] + (b[k] - a[k]) * i / (n - 1) for k in range(3)), *((r0 + (r1 - r0) * i / (n - 1),) * 3)) for i in range(n)]


def portrait():
    """
    The husky, made to be looked in the face: sitting, nose toward +x, about 2.7 high. The one in
    the game (husky.py) is made for a view from above.
    """
    grey, dark, saddle, saddle_dark = H.GREY, H.GREY_DARK, H.SADDLE, H.SADDLE_DARK
    white, cream = "#fffdf8", "#f4f0e8"
    # the back and the haunches, a pale chest, white legs
    hairy("Key_Back", [(-0.12, 0, 1.12, 0.46, 0.46, 0.5), (-0.34, 0, 0.78, 0.5, 0.5, 0.52), (-0.5, 0, 0.5, 0.5, 0.54, 0.46), (0.02, 0, 1.42, 0.36, 0.38, 0.32)], saddle, saddle_dark, 9000, 0.12, (-0.3, 0, -0.5))
    for s in (-1, 1):
        hairy(f"Key_Haunch{s}", [(-0.3, s * 0.44, 0.42, 0.42, 0.25, 0.4), (-0.12, s * 0.48, 0.3, 0.34, 0.2, 0.26)], grey, dark, 4200, 0.1, (0.1, 0, -0.5))
        hairy(f"Key_Shoulder{s}", [(0.12, s * 0.3, 1.02, 0.28, 0.2, 0.36), (0.16, s * 0.3, 0.76, 0.22, 0.17, 0.26)], grey, dark, 3600, 0.1, (0, 0, -0.6))
        hairy(f"Key_Leg{s}", line((0.24, s * 0.25, 0.78), (0.34, s * 0.24, 0.16), 0.175, 0.13), white, cream, 3400, 0.06, (0, 0, -0.6))
        hairy(f"Key_Paw{s}", [(0.42, s * 0.24, 0.1, 0.19, 0.145, 0.11), (0.52, s * (0.24 + 0.07), 0.08, 0.1, 0.06, 0.08), (0.545, s * 0.24, 0.08, 0.1, 0.055, 0.08), (0.52, s * (0.24 - 0.07), 0.08, 0.1, 0.06, 0.08)], white, cream, 2200, 0.035, (0, 0, -0.2), voxel=0.022, shag=0.01)
        hairy(f"Key_Foot{s}", [(0.12, s * 0.54, 0.1, 0.28, 0.14, 0.11)], white, cream, 1600, 0.04, (0, 0, -0.2), voxel=0.024, shag=0.012)
    hairy("Key_Chest", [(0.24, 0, 1.14, 0.3, 0.32, 0.4), (0.3, 0, 0.86, 0.22, 0.26, 0.3), (0.2, 0, 1.4, 0.3, 0.36, 0.26)], white, cream, 7800, 0.16, (0.12, 0, -0.75))
    # the tail comes round the side
    hairy("Key_Tail", [(-0.86, 0.1, 0.3, 0.2, 0.2, 0.2), (-0.98, 0.36, 0.4, 0.22, 0.22, 0.22), (-0.9, 0.68, 0.56, 0.23, 0.23, 0.23), (-0.72, 0.92, 0.76, 0.22, 0.22, 0.22)], saddle, saddle_dark, 4200, 0.17, (0.1, 0.3, 0.2))
    hairy("Key_TailTip", [(-0.6, 1.02, 0.92, 0.19, 0.19, 0.19), (-0.5, 1.06, 1.06, 0.13, 0.13, 0.13)], white, cream, 2200, 0.16, (0.2, 0.2, 0.4))

    # the head: a dark cap with a point between the eyes, white cheeks, and a big friendly muzzle
    cx, cz = 0.24, 1.98
    hairy("Key_Cap", [(cx - 0.06, 0, cz + 0.06, 0.4, 0.43, 0.36), (cx + 0.12, 0, cz + 0.2, 0.26, 0.3, 0.17), (cx + 0.26, 0, cz + 0.12, 0.15, 0.085, 0.17)], saddle, saddle_dark, 7200, 0.075, (-0.7, 0, 0.1))
    mask = [(cx + 0.14, s * 0.24, cz - 0.1, 0.27, 0.2, 0.23) for s in (-1, 1)] + [(cx + 0.02, s * 0.36, cz - 0.16, 0.2, 0.15, 0.24) for s in (-1, 1)]
    hairy("Key_Cheeks", mask, white, cream, 6800, 0.11, (-0.45, 0, -0.45))
    hairy("Key_Muzzle", [(cx + 0.36, 0, cz - 0.1, 0.24, 0.165, 0.13), (cx + 0.5, 0, cz - 0.12, 0.16, 0.15, 0.115), (cx + 0.5, 0.075, cz - 0.17, 0.13, 0.095, 0.09), (cx + 0.5, -0.075, cz - 0.17, 0.13, 0.095, 0.09), (cx + 0.3, 0, cz + 0.02, 0.18, 0.1, 0.1)], white, cream, 5200, 0.03, (-0.8, 0, -0.1), voxel=0.02, shag=0.008)
    hairy("Key_Brows", [(cx + 0.31, s * 0.15, cz + 0.225, 0.06, 0.065, 0.045) for s in (-1, 1)], white, cream, 900, 0.045, (-0.2, 0, 0.5), voxel=0.018, shag=0.006)
    black = S.mat_paint("M_Key_Nose", "#101116", rough=0.22, coat=1.0)
    V.ball("Key_Nose", (cx + 0.655, 0, cz - 0.045), (0.07, 0.092, 0.066), black)
    for s in (-1, 1):
        V.ball(f"Key_Nostril{s}", (cx + 0.705, s * 0.042, cz - 0.055), (0.022, 0.024, 0.018), S.mat_paint("M_Key_Nostril", "#000000", rough=0.9))
    # an open, laughing mouth with the tongue out
    V.ball("Key_Mouth", (cx + 0.4, 0, cz - 0.25), (0.2, 0.12, 0.075), S.mat_paint("M_Key_Mouth", "#3a0d18", rough=0.6))
    hairy("Key_Jaw", [(cx + 0.32, 0, cz - 0.33, 0.2, 0.115, 0.055), (cx + 0.44, 0, cz - 0.335, 0.12, 0.09, 0.045)], white, cream, 1800, 0.03, (-0.5, 0, -0.3), voxel=0.018, shag=0.006)
    pink = S.mat_paint("M_Key_Tongue", "#f2768a", rough=0.3, coat=0.8)
    V.ball("Key_Tongue", (cx + 0.47, 0, cz - 0.285), (0.17, 0.075, 0.03), pink)
    tip = V.ball("Key_TongueTip", (cx + 0.62, 0, cz - 0.355), (0.045, 0.072, 0.095), pink)
    tip.rotation_euler = (0, -0.35, 0)
    # big eyes, blue as ice
    for s in (-1, 1):
        x, y, z = cx + 0.325, s * 0.165, cz + 0.105
        V.ball(f"Key_EyeRim{s}", (x - 0.012, y, z), (0.062, 0.088, 0.09), black)
        V.ball(f"Key_Eye{s}", (x + 0.012, y, z), (0.056, 0.072, 0.075), S.mat_paint("M_Key_Eye", "#4fb9ff", rough=0.1, coat=1.0, emit=0.25, emit_color="#2f9dff"))
        V.ball(f"Key_Pupil{s}", (x + 0.049, y - s * 0.004, z - 0.008), (0.022, 0.038, 0.041), black)
        # the lid over it, so that it does not stare
        lid = V.ball(f"Key_Lid{s}", (x - 0.006, y + s * 0.004, z + 0.056), (0.072, 0.098, 0.056), S.mat_paint("M_Key_Lid", "#2b303a", rough=0.8))
        lid.rotation_euler = (s * -0.12, 0.25, 0)
        V.ball(f"Key_Glint{s}", (x + 0.07, y + 0.018, z + 0.006), (0.006, 0.011, 0.011), S.mat_paint("M_Key_Glint", "#ffffff", rough=0.1, emit=1.2, emit_color="#ffffff"))
    # ears: furry triangles that stand up
    for s in (-1, 1):
        for name, color, tint, wide, tall, fwd, count in (("Out", saddle, saddle_dark, 0.165, 0.44, 0.0, 2600), ("In", "#e9b9a9", "#c98f80", 0.095, 0.3, 0.052, 900)):
            balls = []
            for i in range(8):
                t = i / 7
                r = wide * (1 - t) ** 0.8 + 0.018
                balls.append((cx - 0.08 + fwd - 0.05 * t, s * (0.25 + 0.075 * t), cz + 0.3 + tall * t, 0.05 * (1 - 0.6 * t) + 0.014, r, 0.06))
            hairy(f"Key_Ear{name}{s}", balls, color, tint, count, 0.05, (0, 0, 0.7), voxel=0.02, shag=0.008)
    # its scarf: three stripes of wool round the neck, an end that hangs down in front
    for k, (dz, color) in enumerate(((0.09, "#cf2740"), (0.0, "#f6ecd9"), (-0.09, "#cf2740"))):
        wool = S.mat_paint(f"M_Key_Wool{k % 2}", color, rough=0.95)
        pts = []
        for i in range(28):
            a = math.tau * i / 28
            pts.append((0.1 + math.cos(a) * 0.45, math.sin(a) * 0.47, 1.56 + dz - 0.1 * math.cos(a) + 0.012 * math.sin(a * 5)))
        V.tube(f"Key_Scarf{k}", pts, 0.062, wool, cyclic=True)
    for k, color in enumerate(("#cf2740", "#f6ecd9", "#cf2740")):
        wool = S.mat_paint(f"M_Key_Wool{k % 2}", color, rough=0.95)
        y = 0.3 + (k - 1) * 0.1
        V.tube(f"Key_ScarfEnd{k}", [(0.45, y, 1.44), (0.56, y + 0.01, 1.28), (0.575, y + 0.02, 1.02), (0.56, y + 0.03, 0.84)], 0.054, wool)
        for i in range(4):
            V.tube(f"Key_Fringe{k}_{i}", [(0.56, y + 0.005 + i * 0.022, 0.84), (0.565, y + i * 0.024, 0.72)], 0.012, wool)


def husky():
    drifts(flat=(1.5, 0, 3.6, 8.0), rough=0.8)
    ground(-26, 26, -9, 50, 0.16)
    # (nothing in front of the cabin)
    kinds = woods((11, 15, 20, 26, 33), lambda y: (-10.5, 2.4) if y < 19 else (0, 0), 14, size=1.0, spread=1.0)
    for x, y, size, k in ((-12.4, 5.0, 1.0, 0), (10.8, 3.6, 1.0, 1)):
        stand(kinds[k], x, y, turn=x, size=size, z=lobby.ground_height(x, y) - 0.4)
    stand(group("KeyCabin", lobby.cabin), -4.6, 12.6, turn=0.32, size=0.9, z=0.3)
    lamp(-3.0, 7.6, 2.4, "#ffb95e", 420, radius=1.0)
    stand(group("KeyHusky", portrait), 2.7, -2.7, turn=math.radians(-108), size=1.28, z=lobby.ground_height(2.7, -2.7))
    stand(bring("campfire"), 6.2, 1.4, size=0.72, z=lobby.ground_height(6.2, 1.4) + 0.02)
    lamp(6.1, 1.0, 1.1, "#ff9a3c", 260, radius=0.35)
    # a soft warm light on its face
    lamp(0.2, -6.6, 3.4, "#ffe0ba", 260, radius=0.9)
    lamp(5.6, -5.4, 3.0, "#bcd4ff", 150, radius=0.9)
    stand(bring("stump"), 8.2, 2.8, size=0.6, z=lobby.ground_height(8.2, 2.8))
    lobby.bulbs((-7.6, 8.2, 3.9), (0.9, 6.0, 4.9), 13, sag=0.6)
    lobby.bulbs((0.9, 6.0, 4.9), (9.4, 5.4, 4.6), 14, sag=0.7)
    pole = K._wood("M_Key_Pole", "#6d4a30", "#3b2616", grain_scale=3.0)
    for x, y, z in ((0.9, 6.0, 5.1), (9.4, 5.4, 4.8)):
        L.cylinder("KeyPole", pole, 0.1, z + 0.4, -0.4, sides=14).location = (x, y, 0)
        K._snow_pile("KeyPoleSnow", (x, y, z + 0.02), 0.14, 0.14, 0.1, seed=int(x * 3))
    # its way through the snow
    rocks(((-2.6, 1.6, 0.45), (9.6, -0.8, 0.6)))


# ------------------------------------------------------------------ the market in the snow


def jar(name, x, y, z, color, size=1.0):
    """an aura in a jar"""
    glass = S.mat_paint("M_Key_Glass", "#dff3ff", rough=0.03)
    b = glass.node_tree.nodes["Principled BSDF"]
    b.inputs["Transmission Weight"].default_value = 1.0
    b.inputs["IOR"].default_value = 1.12
    L.cylinder(f"{name}_Jar", glass, 0.26 * size, 0.62 * size, z, sides=36).location = (x, y, 0)
    cork = K._wood("M_Key_Cork", "#a9794e", "#7a5232", grain_scale=5.0)
    L.cylinder(f"{name}_Cork", cork, 0.19 * size, 0.15 * size, z + 0.6 * size, sides=24).location = (x, y, 0)
    fire = L.mat_crystal(f"M_Key_Aura_{color}", color, glow=2.4, rough=0.3)
    for k, (dz, r) in enumerate(((0.2, 0.13), (0.33, 0.105), (0.45, 0.06))):
        V.ball(f"{name}_Fire{k}", (x + 0.02 * (k - 1), y, z + dz * size), (r * size, r * size, r * 1.35 * size), fire)
    lamp(x, y - 0.34 * size, z + 0.4 * size, color, 7, radius=0.12)


def coin_mats():
    gold = S.mat_paint("M_Key_Coin", "#f6b93b", rough=0.22, metal=0.85, coat=0.8, emit=0.08, emit_color="#ffb52e")
    rim = S.mat_paint("M_Key_CoinRim", "#ffdf8a", rough=0.25, metal=0.8, coat=0.8, emit=0.1, emit_color="#ffd070")
    return gold, rim


def coin(name, at, r=0.17, tilt=(0, 0, 0)):
    """the game's coin: a rim, and a little house of an arrow on it"""
    gold, rim = coin_mats()
    parts = [L.cylinder(f"{name}_Disc", gold, r, r * 0.22, 0, sides=40)]
    bpy.ops.mesh.primitive_torus_add(major_segments=40, minor_segments=8, major_radius=r * 0.9, minor_radius=r * 0.12, location=(0, 0, r * 0.2))
    ring = bpy.context.active_object
    ring.data.materials.append(rim)
    S.shade_smooth(ring)
    parts.append(ring)
    turn = Matrix.Translation(at) @ Matrix.Rotation(tilt[2], 4, "Z") @ Matrix.Rotation(tilt[1], 4, "Y") @ Matrix.Rotation(tilt[0], 4, "X")
    bpy.context.view_layer.update()
    for o in parts:
        o.matrix_world = turn @ o.matrix_world


def stall():
    """a booth of dark wood with a striped roof, 6 wide, its counter toward -y"""
    rng = random.Random(12)
    wood = K._wood("M_Key_Stall", "#7a5233", "#452c19", grain_scale=2.6)
    light = K._wood("M_Key_StallLight", "#a87647", "#6d4526", grain_scale=2.6)
    red = S.mat_paint("M_Key_Awning", "#c22f45", rough=0.85)
    cream = S.mat_paint("M_Key_AwningCream", "#f5ead6", rough=0.85)
    iron = S.mat_paint("M_Key_Iron", "#2a2d36", rough=0.4, metal=0.6)
    w, d = 6.0, 2.6
    for x in (-w / 2, w / 2):
        for y, high in ((-d / 2, 3.3), (d / 2, 3.95)):
            K._box("Post", (0.2, 0.2, high), (x, y, high / 2), wood, bevel=0.03)
    # the counter with its boards
    for k in range(11):
        K._box(f"Board_{k}", (w / 11 - 0.03, 0.09, 1.08), (-w / 2 + (k + 0.5) * w / 11, -d / 2 - 0.04, 0.6), wood if k % 2 else light, bevel=0.018)
    K._box("Counter", (w + 0.5, 0.95, 0.11), (0, -d / 2 - 0.02, 1.2), light, bevel=0.035)
    # the back wall with a shelf
    for k in range(9):
        K._box(f"Back_{k}", (w, 0.07, 0.37), (0, d / 2 - 0.05, 0.3 + k * 0.4), wood if k % 3 else light, bevel=0.015)
    K._box("Shelf", (w - 0.3, 0.55, 0.08), (0, d / 2 - 0.36, 1.92), light, bevel=0.02)
    # the roof: stripes of cloth that hang over the front in scallops, snow on top
    n = 12
    for k in range(n):
        x0, x1 = -w / 2 - 0.45 + (w + 0.9) * k / n, -w / 2 - 0.45 + (w + 0.9) * (k + 1) / n
        mat = cream if k % 2 else red
        verts, faces = [], []
        rows = [(d / 2 + 0.35, 4.12), (0.4, 3.86), (-0.7, 3.6), (-d / 2 - 0.75, 3.22)]
        for y, z in rows:
            for i in range(9):
                t = i / 8
                verts.append((x0 + (x1 - x0) * t, y, z - 0.05 * math.sin(math.pi * t)))
        # the scallop
        for low in (0.16, 0.34):
            for i in range(9):
                t = i / 8
                verts.append((x0 + (x1 - x0) * t, -d / 2 - 0.79, 3.22 - low * (0.55 + 0.45 * math.sin(math.pi * t))))
        for j in range(len(rows) + 1):
            for i in range(8):
                q = j * 9 + i
                faces.append((q, q + 1, q + 10, q + 9))
        o = lobby.mesh(f"Awning_{k}", verts, faces, mat)
        sol = o.modifiers.new("Thick", "SOLIDIFY")
        sol.thickness = 0.035
    white = lobby.snow()
    verts, faces = [], []
    nx, ny = 60, 22
    for j in range(ny + 1):
        for i in range(nx + 1):
            u, v = i / nx, j / ny
            x, y = -w / 2 - 0.35 + (w + 0.7) * u, d / 2 + 0.25 - (d + 0.75) * v
            z = 4.1 - (y - d / 2 - 0.25) * -0.29
            edge = min(1, 7 * min(u, 1 - u)) * min(1, 5 * min(v + 0.12, 1 - v)) ** 0.7
            rag = 0.5 + 0.5 * noise.noise(Vector((x * 1.1, y * 1.1, 2)))
            verts.append((x, y, z + max(-0.06, (0.2 + 0.16 * rag) * max(0, edge) ** 0.5 - 0.05)))
    for j in range(ny):
        for i in range(nx):
            q = j * (nx + 1) + i
            faces.append((q, q + 1, q + nx + 2, q + nx + 1))
    lobby.mesh("StallSnow", verts, faces, white)
    # the sign over it, a big coin on a board
    K._box("Sign", (2.5, 0.14, 0.86), (0, -d / 2 - 0.86, 3.86), light, bevel=0.06)
    K._box("SignEdge", (2.66, 0.1, 1.0), (0, -d / 2 - 0.8, 3.86), wood, bevel=0.06)
    coin("SignCoin", (0, -d / 2 - 0.98, 3.86), r=0.36, tilt=(math.pi / 2, 0, 0))
    for s in (-1, 1):
        coin(f"SignCoin{s}", (s * 0.82, -d / 2 - 0.96, 3.86), r=0.2, tilt=(math.pi / 2, 0, 0))
    K._snow_pile("SignSnow", (0.1, -d / 2 - 0.84, 4.36), 1.2, 0.16, 0.14, seed=5)
    # lanterns under the roof
    for x in (-2.3, 2.3):
        V.tube(f"LampCord{x}", [(x, -d / 2 - 0.3, 3.36), (x, -d / 2 - 0.3, 2.98)], 0.015, iron)
        V.ball(f"LampGlow{x}", (x, -d / 2 - 0.3, 2.74), (0.13, 0.13, 0.17), L.mat_crystal("M_Key_Lantern", "#ffc766", glow=3.4, rough=0.3))
        for z, r in ((2.95, 0.17), (2.52, 0.17)):
            L.cylinder(f"LampCap{x}{z}", iron, r, 0.05, z, sides=24).location = (x, -d / 2 - 0.3, 0)
        for k in range(4):
            a = math.tau * (k + 0.5) / 4
            V.tube(f"LampBar{x}{k}", [(x + 0.15 * math.cos(a), -d / 2 - 0.3 + 0.15 * math.sin(a), 2.54), (x + 0.15 * math.cos(a), -d / 2 - 0.3 + 0.15 * math.sin(a), 2.96)], 0.014, iron)
    # on the shelf: auras in jars
    for k, color in enumerate(("#ff7a2e", "#59d6ff", "#a86bff", "#6dff9a", "#ff5c9a", "#ffd34d")):
        jar(f"Jar{k}", -2.3 + k * 0.92, d / 2 - 0.4, 1.96, color)
    # on the counter: presents, piles of coins, one more jar, hats
    paper = {n: S.mat_paint(f"M_Key_Paper_{n}", c, rough=0.4, coat=0.4) for n, c in (("red", "#c8334a"), ("green", "#2f8a5a"), ("blue", "#2f6fd0"), ("violet", "#7a4fd0"))}
    ribbon = S.mat_paint("M_Key_Ribbon", "brass_light", rough=0.3, metal=0.3, coat=0.6)
    K._present("Gift0", (2.35, -d / 2 - 0.02, 1.25), 0.62, 0.56, 0.5, paper["blue"], ribbon, rot=0.25)
    K._present("Gift1", (1.72, -d / 2 + 0.08, 1.25), 0.46, 0.44, 0.38, paper["red"], ribbon, rot=-0.3)
    jar("JarBig", -2.5, -d / 2 - 0.02, 1.26, "#59d6ff", size=1.25)
    for px, high in ((-0.4, 7), (-0.02, 4), (0.36, 9), (0.74, 3)):
        for i in range(high):
            coin(f"Pile{px}_{i}", (px + rng.uniform(-0.015, 0.015), -d / 2 - 0.2 + rng.uniform(-0.02, 0.02), 1.27 + i * 0.045), r=0.165, tilt=(0, 0, rng.uniform(0, 6)))
    for px, py, t in ((-0.72, -0.34, 0.0), (0.08, -0.42, 0.1), (1.08, -0.3, 0.05)):
        coin(f"Loose{px}", (px, -d / 2 + py + 0.1, 1.27), r=0.165, tilt=(t, 0, px))
    # warm hats on pegs, the colours of the season
    for k, (x, a, b) in enumerate(((-1.75, "#2f8a5a", "#f5ead6"), (-1.12, "#7a4fd0", "#ffd86b"))):
        knit = S.mat_paint(f"M_Key_Hat{k}", a, rough=0.95)
        band = S.mat_paint(f"M_Key_HatBand{k}", b, rough=0.95)
        V.ball(f"Hat{k}", (x, -d / 2 - 0.05, 1.42), (0.27, 0.27, 0.3), knit)
        V.tube(f"HatBand{k}", [(x + 0.265 * math.cos(math.tau * i / 24), -d / 2 - 0.05 + 0.265 * math.sin(math.tau * i / 24), 1.36) for i in range(24)], 0.075, band, cyclic=True)
        V.ball(f"HatBall{k}", (x, -d / 2 - 0.05, 1.78), (0.1, 0.1, 0.1), band)


def market():
    """a stall in the snow, with what people trade"""
    drifts(flat=(2.0, 1.0, 6.5, 11.5), rough=0.8)
    ground(-28, 28, -10, 54, 0.18)
    kinds = woods((10, 14, 19, 25, 32), lambda y: (0, 0), 23, size=1.0, spread=1.0)
    for x, y, size, k in ((-10.6, 3.4, 1.0, 0), (10.4, 2.6, 1.0, 1)):
        stand(kinds[k], x, y, turn=x, size=size, z=lobby.ground_height(x, y) - 0.4)
    stand(group("KeyStall", stall), 2.7, 0.6, turn=-0.24, size=1.0, z=lobby.ground_height(2.7, 0.6))
    # inside it is warm
    lamp(1.4, -0.9, 2.7, "#ffbe6a", 95, radius=0.2)
    lamp(4.7, -1.6, 2.7, "#ffbe6a", 95, radius=0.2)
    lamp(3.0, 0.7, 3.1, "#ffc57a", 70, radius=0.5)
    lamp(1.0, -5.6, 2.6, "#ffd9a8", 90, radius=1.0)
    # goods on their way
    stand(bring("sled-red"), -4.4, 5.6, turn=-0.75, size=0.9, z=lobby.ground_height(-4.4, 5.6) + 0.02)
    lamp(-3.6, 2.4, 3.2, "#ffd9a8", 120, radius=0.8)
    paper = {n: S.mat_paint(f"M_Key_Paper_{n}", c, rough=0.4, coat=0.4) for n, c in (("red", "#c8334a"), ("green", "#2f8a5a"), ("violet", "#7a4fd0"))}
    ribbon = S.mat_paint("M_Key_Ribbon", "brass_light", rough=0.3, metal=0.3, coat=0.6)
    for k, (x, y, w, h, p, t) in enumerate(((6.0, -2.3, 1.05, 0.85, "green", 0.4), (5.3, -3.3, 0.8, 0.7, "violet", -0.3), (-1.0, 0.6, 0.9, 0.75, "red", 0.5))):
        K._present(f"Key_Gift{k}", (x, y, lobby.ground_height(x, y) - 0.05), w, w, h, paper[p], ribbon, rot=t)
    lobby.bulbs((-8.0, 4.6, 4.7), (-0.6, 2.4, 4.4), 13, sag=0.6)
    lobby.bulbs((6.2, 0.6, 4.2), (10.6, 3.2, 5.0), 9, sag=0.4)
    rocks(((-6.2, -1.4, 0.6), (9.0, -1.0, 0.5)))


KEYS = {
    # name: (what builds it, eye, aim, lens, moon, light of the sky, how strong)
    "dragon": (dragon, (0.8, -21, 26), (2.2, 4.2, 6.8), 21, 0.85, "#3c5cc0", 0.3),
    "snowcat": (snowcat, (-0.6, -14.2, 6.6), (0.5, 0, 2.5), 27, 1.5, "#4468b8", 0.55),
    "husky": (husky, (0.7, -9.4, 1.75), (0.8, 0, 2.0), 32, 0.9, "#4468b8", 0.46),
    "market": (market, (-0.4, -11.4, 2.5), (0.7, 0, 2.35), 32, 0.9, "#4468b8", 0.46),
}


def depth(scene, name, near, far):
    """the same picture with nothing but the distance: 0 at `near`, 1 at `far`"""
    mat = bpy.data.materials.new("M_KeyDepth")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    cam = nt.nodes.new("ShaderNodeCameraData")
    span = nt.nodes.new("ShaderNodeMapRange")
    span.inputs["From Min"].default_value, span.inputs["From Max"].default_value = near, far
    glow = nt.nodes.new("ShaderNodeEmission")
    end = nt.nodes.new("ShaderNodeOutputMaterial")
    nt.links.new(cam.outputs["View Distance"], span.inputs["Value"])
    nt.links.new(span.outputs["Result"], glow.inputs["Color"])
    nt.links.new(glow.outputs["Emission"], end.inputs["Surface"])
    scene.view_layers[0].material_override = mat
    for o in scene.objects:
        # (a cloud is no wall)
        if o.type == "LIGHT" or o.name.startswith("KeyMist"):
            o.hide_render = True
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0
    scene.cycles.samples = 8
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = "Raw"
    scene.render.filepath = os.path.join(OUT, f"key-{name}-depth.png")
    bpy.ops.render.render(write_still=True)


def shoot(name):
    build, eye, aim, lens, moon, sky, strength = KEYS[name]
    lobby.GLOWS.clear()
    scene = S.new_scene(f"Prismfall_Key_{name}", samples=56)
    c = scene.cycles
    c.max_bounces = 5
    c.sample_clamp_indirect = 2.5
    c.use_denoising = True
    c.denoiser = "OPENIMAGEDENOISE"
    c.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    c.denoising_prefilter = "ACCURATE"
    r = scene.render
    r.film_transparent = True
    r.resolution_x, r.resolution_y = SIZE
    r.resolution_percentage = PERCENT
    if PERCENT < 100:
        c.samples = 20
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*S.rgb(sky), 1.0)
    bg.inputs["Strength"].default_value = strength
    lobby.sun("L_Moon", (-0.47, -0.37, 0.80), (0.62, 0.76, 1.0), moon, 4.0)
    lobby.sun("L_Aurora", (0.25, 0.9, 0.42), (0.45, 1.0, 0.86), 0.8, 30.0)
    data = bpy.data.cameras.new("CAM_Key")
    data.lens = lens
    data.clip_end = 600
    cam = bpy.data.objects.new("CAM_Key", data)
    scene.collection.objects.link(cam)
    cam.location = eye
    cam.rotation_euler = (Vector(aim) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    build()
    lobby.only_glow()
    print("BUILT", name, len(bpy.data.objects), "objects", flush=True)
    r.filepath = os.path.join(OUT, f"key-{name}.png")
    bpy.ops.render.render(write_still=True)
    depth(scene, name, 8, 128)
    print("RENDERED", name, flush=True)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name in ARGS[1:] or list(KEYS):
        shoot(name)
