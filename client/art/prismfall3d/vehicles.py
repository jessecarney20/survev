"""
Snowmobiles: the sled you ride across Prismfall, in Blender.

A sled turns every way in the game, but the island's light never moves, so its body
is rendered at 16 headings with the light fixed at the top-left; the game shows the
two nearest pictures blended (client/src/objects/vehicle.ts). The skis are a picture
of their own, because they turn with the steering.

- sled-red-00..15     the everyday sled: cranberry lacquer, a gold star, a present on the rack
- sled-turbo-00..15   the rare fast one: black and violet, gold trim, twin pipes and a tail wing
- sled-ski            one ski, pointing right
- sled-wreck          what is left after it blows up
- sled-shadow         the soft shadow under it (made by finish_vehicles.py)
- sled-stop-0         the wooden deck they park on

    blender -b --factory-startup -P client/art/prismfall3d/vehicles.py -- OUT_DIR [names...] [--preview]
    python3 client/art/prismfall3d/finish_vehicles.py OUT_DIR

Units are game units: the sled is 7 long, 3 wide over its skis, nose toward +x. The
rider's middle sits at x = -0.55 (SEAT in shared/defs/gameObjects/vehicleDefs.ts).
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
import stock3d as K  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["vehicle-renders"]
OUT = os.path.abspath(ARGS[0])
PREVIEW = "--preview" in ARGS
ONLY = [a for a in ARGS[1:] if not a.startswith("--")]
os.makedirs(OUT, exist_ok=True)

HEADINGS = 16
CANVAS = 7.6
PPU = 32


# ------------------------------------------------------------------ shapes


def loft(name, sections, mats, pick=None, points=18, power=2.6, smooth=True):
    """
    A body panel: rounded cross-sections (x, half width, bottom, top) joined along x.
    `pick(x, y, z)` chooses the material of each face from `mats`.
    """
    bm = bmesh.new()
    rings = []
    for x, w, z0, z1 in sections:
        ring = []
        for i in range(points + 1):
            t = math.pi * i / points
            c, s = math.cos(t), math.sin(t)
            y = w * math.copysign(abs(c) ** (2 / power), c)
            z = z0 + (z1 - z0) * abs(s) ** (2 / power)
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(points):
            bm.faces.new((a[i], b[i], b[i + 1], a[i + 1]))
        bm.faces.new((a[0], a[points], b[points], b[0]))
    bm.faces.new(rings[0])
    bm.faces.new(list(reversed(rings[-1])))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object(name, bm, mats[0], smooth=smooth)
    for m in mats[1:]:
        o.data.materials.append(m)
    if pick:
        for p in o.data.polygons:
            p.material_index = pick(p.center.x, p.center.y, p.center.z)
    return o


def smooth_sections(sections, steps=5):
    """Catmull-Rom between the given sections, so a panel curves along its length."""
    out = []
    n = len(sections)
    for i in range(n - 1):
        p0, p1, p2, p3 = (sections[max(0, i - 1)], sections[i], sections[i + 1], sections[min(n - 1, i + 2)])
        for k in range(steps):
            t = k / steps
            out.append(
                tuple(
                    0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t * t * t)
                    for a, b, c, d in zip(p0, p1, p2, p3)
                )
            )
    out.append(sections[-1])
    return out


def tube(name, pts, radius, mat, cyclic=False, nurbs=False):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = radius
    cu.bevel_resolution = 4
    sp = cu.splines.new("NURBS" if nurbs else "POLY")
    sp.points.add(len(pts) - 1)
    for p, c in zip(sp.points, pts):
        p.co = (*c, 1)
    sp.use_cyclic_u = cyclic
    if nurbs:
        sp.use_endpoint_u = True
        sp.order_u = 4
        sp.resolution_u = 12
    o = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(o)
    cu.materials.append(mat)
    # curves are not seen by the mesh-only shadow pass, so turn them into meshes
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    m = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(m)
    bpy.data.objects.remove(o)
    for p in me.polygons:
        p.use_smooth = True
    return m


def ball(name, loc, scale, mat):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1, location=loc)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def star(name, x, y, z, r, mat, height=0.05):
    bm = bmesh.new()
    vs = []
    for k in range(10):
        a = math.pi * k / 5
        q = r if k % 2 == 0 else r * 0.45
        vs.append(bm.verts.new((x + math.cos(a) * q, y + math.sin(a) * q, z)))
    f = bm.faces.new(vs)
    ext = bmesh.ops.extrude_face_region(bm, geom=[f])
    bmesh.ops.translate(bm, verts=[v for v in ext["geom"] if isinstance(v, bmesh.types.BMVert)], vec=(0, 0, height))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return L.new_object(name, bm, mat)


# ------------------------------------------------------------------ the sled


def painted(name, base, lines, rough=0.24, coat=0.9, metal=0.0):
    """
    Lacquer with painted areas. `lines` is a list of (colour, mask): `mask(nt, x, |y|)`
    returns a 0..1 node socket from the sled's own coordinates, so edges stay crisp.
    """
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.1
    b.inputs["Metallic"].default_value = metal
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    ay = K._math(nt, "ABSOLUTE", sep.outputs["Y"])
    col = None
    for color, mask in lines:
        mix = nt.nodes.new("ShaderNodeMix")
        mix.data_type = "RGBA"
        if col is None:
            mix.inputs[6].default_value = (*S.rgb(base), 1)
        else:
            nt.links.new(col, mix.inputs[6])
        mix.inputs[7].default_value = (*S.rgb(color), 1)
        nt.links.new(mask(nt, sep.outputs["X"], ay), mix.inputs[0])
        col = mix.outputs[2]
    nt.links.new(col, b.inputs["Base Color"])
    return mat


def between(nt, v, lo, hi):
    return K._math(nt, "MULTIPLY", K._math(nt, "GREATER_THAN", v, lo), K._math(nt, "LESS_THAN", v, hi))


def hood_stripe(nt, x, ay):
    """two lines that run from the windshield and close in on the nose"""
    centre = K._math(nt, "SUBTRACT", 0.52, K._math(nt, "MULTIPLY", x, 0.075))
    return K._math(nt, "LESS_THAN", K._math(nt, "ABSOLUTE", K._math(nt, "SUBTRACT", ay, centre)), 0.055)


def hood_flank(nt, x, ay):
    """a darker side that sweeps back from the nose"""
    edge = K._math(nt, "SUBTRACT", 0.96, K._math(nt, "MULTIPLY", x, 0.13))
    return K._math(nt, "GREATER_THAN", ay, edge)


def paint(variant):
    turbo = variant == "turbo"
    return {
        "body": S.mat_paint("M_Sled_Body", "#23202c" if turbo else "#c4213a", rough=0.24, coat=0.9, metal=0.15 if turbo else 0.0),
        "hood": painted(
            "M_Sled_Hood",
            "#23202c" if turbo else "#c4213a",
            [
                ("#6b3fd6" if turbo else "#8a1429", hood_flank),
                ("#b08bff" if turbo else "#f4f1ea", hood_stripe),
            ],
            metal=0.15 if turbo else 0.0,
        ),
        "seat_piped": painted(
            "M_Sled_SeatPiped",
            "#17181d",
            [("#8a5cff" if turbo else "#d8324b", lambda nt, x, ay: between(nt, ay, 0.31, 0.355))],
            rough=0.6,
            coat=0.15,
        ),
        "body_dark": S.mat_paint("M_Sled_BodyDark", "#6b3fd6" if turbo else "#7d1226", rough=0.3, coat=0.8),
        "stripe": S.mat_paint("M_Sled_Stripe", "#9a6bff" if turbo else "#f4f1ea", rough=0.3, coat=0.8, emit=0.25 if turbo else 0.0),
        "trim": S.mat_metal("M_Sled_Trim", "#e6bd63", rough=0.22),
        "plastic": S.mat_paint("M_Sled_Plastic", "#22252c", rough=0.5, coat=0.15),
        "plastic_light": S.mat_paint("M_Sled_PlasticLight", "#3a3f49", rough=0.55),
        "metal": S.mat_metal("M_Sled_Metal", "#aeb7c4", rough=0.3),
        "seat": S.mat_paint("M_Sled_Seat", "#17181d", rough=0.7, coat=0.1),
        "piping": S.mat_paint("M_Sled_Piping", "#8a5cff" if turbo else "#d8324b", rough=0.5),
        "track": S.mat_paint("M_Sled_Track", "#121318", rough=0.85),
        "head": S.mat_paint("M_Sled_Headlight", "#fff1c9", rough=0.1, coat=1.0, emit=0.75, emit_color="#ffe3a0"),
        "tail": S.mat_paint("M_Sled_TailLight", "#ff2b3c", rough=0.2, coat=1.0, emit=1.1, emit_color="#ff2030"),
        "glass": S.mat_paint("M_Sled_Glass", "#7fd8f2" if not turbo else "#b79bff", rough=0.08, coat=1.0, emit=0.12),
        "snow": S.mat_snow("M_Sled_Snow"),
    }


def sled(variant):
    m = paint(variant)
    turbo = variant == "turbo"
    parts = []

    # tunnel, belly and the track that drives it
    parts.append(K._box("Tunnel", (3.7, 1.08, 0.42), (-1.25, 0, 0.62), m["plastic_light"], bevel=0.08))
    parts.append(K._box("Track", (2.9, 0.92, 0.42), (-2.0, 0, 0.21), m["track"], bevel=0.12))
    for k in range(4):
        x = -3.52 + k * 0.2
        parts.append(K._box(f"Lug_{k}", (0.07, 0.92, 0.1), (x, 0, 0.36 if k else 0.24), m["plastic_light"], bevel=0.02))
    # running boards with a bright rail and grip bars
    for s in (-1, 1):
        parts.append(K._box(f"Board_{s}", (2.95, 0.62, 0.09), (-0.95, s * 0.77, 0.42), m["plastic"], bevel=0.03))
        parts.append(tube(f"BoardRail_{s}", [(-2.4, s * 1.06, 0.47), (0.45, s * 1.06, 0.47)], 0.045, m["metal"]))
        for k in range(8):
            parts.append(K._box(f"Grip_{s}_{k}", (0.09, 0.44, 0.03), (-2.2 + k * 0.33, s * 0.79, 0.475), m["plastic_light"], bevel=0.01))
        # snow that rides along on the boards
        parts.append(K._snow_pile(f"BoardSnow_{s}", (-2.15, s * 0.84, 0.46), 0.26, 0.16, 0.05, seed=3 + s))

    # hood: one curved lacquered shell with a stripe down each side of the middle
    hood = smooth_sections(
        [
            (0.5, 0.98, 0.34, 0.98),
            (0.95, 1.12, 0.3, 1.22),
            (1.55, 1.12, 0.3, 1.2),
            (2.15, 0.98, 0.3, 1.02),
            (2.65, 0.74, 0.32, 0.8),
            (2.98, 0.5, 0.36, 0.62),
            (3.1, 0.34, 0.4, 0.55),
        ],
        steps=6,
    )

    parts.append(loft("Hood", hood, [m["hood"], m["plastic"]], lambda x, y, z: 1 if z < 0.4 else 0, points=44))
    # the air scoop on top, with a dark mouth, and vents down the sides
    parts.append(
        loft(
            "Scoop",
            smooth_sections([(0.8, 0.3, 1.0, 1.44), (1.3, 0.27, 1.0, 1.42), (1.75, 0.2, 0.9, 1.24), (1.98, 0.12, 0.85, 1.12)], steps=4),
            [m["body_dark"], m["trim"]],
            lambda x, y, z: 0,
            points=24,
        )
    )
    for s in (-1, 1):
        for k in range(3):
            v = K._box(f"Vent_{s}_{k}", (0.34, 0.07, 0.05), (1.35 + k * 0.28, s * (0.78 - k * 0.07), 1.06 - k * 0.07), m["plastic"], bevel=0.015)
            v.rotation_euler = (s * -0.5, 0.18, s * 0.5)
            parts.append(v)
    if turbo:
        # a violet crystal set in the nose
        g = L.crystal("NoseGem", S.mat_gem("M_Sled_Gem", "#a27bff", glow=0.9), 0.2, 0.12, 0.16, random.Random(4))
        g.location = (2.3, 0, 0.92)
        parts.append(g)
    else:
        parts.append(star("Star", 2.28, 0, 0.98, 0.24, m["trim"]))

    # headlights, the nose bumper
    for s in (-1, 1):
        parts.append(ball(f"HeadRing_{s}", (2.72, s * 0.4, 0.68), (0.22, 0.17, 0.16), m["plastic"]))
        parts.append(ball(f"Headlight_{s}", (2.8, s * 0.4, 0.7), (0.175, 0.125, 0.14), m["head"]))
    parts.append(tube("Bumper", [(2.55, -0.82, 0.46), (3.1, -0.62, 0.46), (3.34, -0.25, 0.46), (3.34, 0.25, 0.46), (3.1, 0.62, 0.46), (2.55, 0.82, 0.46)], 0.06, m["metal"], nurbs=True))

    # suspension arms out to the skis
    for s in (-1, 1):
        parts.append(tube(f"ArmFront_{s}", [(2.3, s * 0.7, 0.42), (2.02, s * 1.32, 0.3)], 0.06, m["metal"]))
        parts.append(tube(f"ArmBack_{s}", [(1.4, s * 0.9, 0.42), (1.92, s * 1.32, 0.3)], 0.06, m["metal"]))
        parts.append(ball(f"Shock_{s}", (1.86, s * 1.08, 0.5), (0.13, 0.2, 0.13), m["trim"] if turbo else m["body_dark"]))

    # windshield: a tinted crescent that leans back over the bars
    bm = bmesh.new()
    rows = []
    n = 26
    for i in range(n + 1):
        u = -1 + 2 * i / n
        y = 0.84 * u
        x = 1.02 - 0.42 * u * u
        rows.append((bm.verts.new((x, y, 1.08)), bm.verts.new((x - 0.34, y * 0.94, 1.72 - 0.2 * u * u))))
    for a, b in zip(rows, rows[1:]):
        bm.faces.new((a[0], b[0], b[1], a[1]))
    shield = L.new_object("Windshield", bm, m["glass"], smooth=True)
    sol = shield.modifiers.new("Thickness", "SOLIDIFY")
    sol.thickness = 0.05
    parts.append(shield)
    parts.append(tube("ShieldEdge", [(1.02 - 0.42 * u * u - 0.34, 0.84 * u * 0.94, 1.73 - 0.2 * u * u) for u in [(-1 + 2 * i / 20) for i in range(21)]], 0.03, m["plastic"] if not turbo else m["trim"]))

    # handlebars where the rider's fists are
    parts.append(tube("Column", [(0.8, 0, 1.0), (0.42, 0, 1.42)], 0.08, m["plastic"]))
    parts.append(tube("Bars", [(0.3, -0.98, 1.36), (0.44, -0.5, 1.42), (0.44, 0.5, 1.42), (0.3, 0.98, 1.36)], 0.055, m["metal"]))
    for s in (-1, 1):
        parts.append(tube(f"HandGrip_{s}", [(0.4, s * 0.64, 1.4), (0.29, s * 1.02, 1.355)], 0.085, m["plastic"]))
        parts.append(tube(f"Lever_{s}", [(0.5, s * 0.5, 1.42), (0.46, s * 0.92, 1.38)], 0.03, m["metal"]))
    parts.append(K._box("Dash", (0.24, 0.5, 0.1), (0.62, 0, 1.28), m["plastic"], bevel=0.03))
    parts.append(K._box("DashScreen", (0.12, 0.32, 0.02), (0.6, 0, 1.345), S.mat_paint("M_Sled_Screen", "#69e6ff", emit=0.9), bevel=0.005))

    # seat
    seat = smooth_sections([(-2.25, 0.36, 0.7, 1.04), (-1.8, 0.46, 0.7, 1.16), (-0.9, 0.46, 0.7, 1.1), (-0.1, 0.38, 0.7, 1.08), (0.25, 0.28, 0.7, 1.05)], steps=5)
    parts.append(loft("Seat", seat, [m["seat_piped"]], points=30))
    parts.append(K._box("SeatBand", (0.08, 0.86, 0.06), (-1.72, 0, 1.13), m["piping"], bevel=0.02))

    # rear: rack, tail light, snow flap
    parts.append(tube("Rack", [(-2.2, -0.52, 0.98), (-3.1, -0.52, 0.98), (-3.22, -0.4, 0.98), (-3.22, 0.4, 0.98), (-3.1, 0.52, 0.98), (-2.2, 0.52, 0.98)], 0.05, m["metal"]))
    for k in range(3):
        parts.append(tube(f"RackBar_{k}", [(-2.45 - k * 0.27, -0.52, 0.98), (-2.45 - k * 0.27, 0.52, 0.98)], 0.035, m["metal"]))
    parts.append(K._box("RearDeck", (0.9, 1.06, 0.12), (-2.72, 0, 0.84), m["body"], bevel=0.05))
    parts.append(K._box("TailLight", (0.1, 0.84, 0.13), (-3.24, 0, 0.86), m["tail"], bevel=0.03))
    parts.append(K._box("Flap", (0.08, 1.12, 0.4), (-3.46, 0, 0.42), m["plastic"], bevel=0.02))
    if turbo:
        # twin pipes and a tail wing
        for s in (-1, 1):
            parts.append(tube(f"Pipe_{s}", [(-1.9, s * 0.66, 0.68), (-2.9, s * 0.72, 0.74), (-3.42, s * 0.72, 0.86)], 0.12, m["trim"]))
            parts.append(ball(f"PipeEnd_{s}", (-3.44, s * 0.72, 0.87), (0.05, 0.1, 0.1), m["track"]))
            parts.append(K._box(f"WingPost_{s}", (0.18, 0.07, 0.4), (-2.9, s * 0.42, 1.16), m["plastic"], bevel=0.02))
        wing = K._box("Wing", (0.52, 2.1, 0.07), (-2.98, 0, 1.38), m["body"], bevel=0.03)
        parts.append(wing)
        for s in (-1, 1):
            parts.append(K._box(f"WingTip_{s}", (0.6, 0.08, 0.2), (-2.98, s * 1.06, 1.4), m["trim"], bevel=0.02))
        parts.append(K._box("WingLine", (0.1, 1.94, 0.02), (-3.14, 0, 1.425), m["stripe"], bevel=0.005))
    else:
        # somebody's present, strapped to the rack
        green = S.mat_paint("M_Sled_Paper", "#1f7a4d", rough=0.5, coat=0.3)
        ribbon = S.mat_paint("M_Sled_Ribbon", "#f0cf72", rough=0.35, coat=0.5)
        parts.append(K._present("Present", (-2.74, 0.02, 1.0), 0.62, 0.72, 0.36, green, ribbon, rot=0.1))
    return parts


def ski():
    top = S.mat_paint("M_Ski_Top", "#2b2f38", rough=0.4, coat=0.4)
    edge = S.mat_metal("M_Ski_Edge", "#b9c2ce", rough=0.28)
    red = S.mat_paint("M_Ski_Tip", "#c4213a", rough=0.3, coat=0.7)
    pts = smooth_sections(
        [(-1.25, 0.13, 0.02, 0.1), (-0.9, 0.2, 0.02, 0.12), (0.4, 0.2, 0.02, 0.13), (0.95, 0.18, 0.05, 0.18), (1.35, 0.12, 0.2, 0.32), (1.55, 0.05, 0.36, 0.44)],
        steps=6,
    )
    loft("Ski", pts, [top, edge, red], lambda x, y, z: 2 if x > 0.78 else (1 if abs(y) > 0.15 else 0), points=20, power=4)
    tube("SkiLoop", [(0.5, 0, 0.16), (1.0, 0, 0.42), (1.45, 0, 0.42)], 0.035, edge, nurbs=False)
    K._box("SkiMount", (0.5, 0.2, 0.2), (0, 0, 0.22), S.mat_paint("M_Ski_Mount", "#3a3f49", rough=0.5), bevel=0.05)


def wreck():
    """The same sled, burnt out: charred panels, a torn hood, scattered bits and soot."""
    parts = sled("red")
    rng = random.Random(11)
    char = S.mat_paint("M_Char", "#28262b", rough=0.95)
    char2 = S.mat_paint("M_Char2", "#4a474d", rough=0.9)
    rust = S.mat_paint("M_Rust", "#7a452a", rough=0.9, metal=0.1)
    ember = S.mat_paint("M_Ember", "#ff7a2a", emit=1.4, emit_color="#ff5a14")
    gone = ("Scoop", "Vent", "HeadRing", "Windshield", "ShieldEdge", "Present", "Star", "Headlight", "HandGrip", "Lever", "DashScreen", "BoardSnow", "SeatBand")
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH" or o.name == "shadow_catcher":
            continue
        if o.name.startswith(gone):
            bpy.data.objects.remove(o)
            continue
        mats = o.data.materials
        for i in range(len(mats)):
            mats[i] = char if (i + len(o.name)) % 3 else (rust if len(o.name) % 2 else char2)
        if o.name.startswith("Hood"):
            # the lacquer burnt off in plates; the middle blown out over a glowing engine
            bm = bmesh.new()
            bm.from_mesh(o.data)
            torn = [f for f in bm.faces if math.hypot((f.calc_center_median().x - 1.75) / 0.75, f.calc_center_median().y / 0.6) < 0.8 + 0.35 * rng.random() and f.calc_center_median().z > 0.6]
            bmesh.ops.delete(bm, geom=torn, context="FACES")
            for v in bm.verts:
                d = math.hypot(v.co.x - 1.75, v.co.y)
                if d < 1.05 and v.co.z > 0.6:
                    v.co.z += rng.uniform(-0.05, 0.34)
            bm.to_mesh(o.data)
            bm.free()
            S.shade_flat(o)
            sol = o.modifiers.new("Thick", "SOLIDIFY")
            sol.thickness = 0.05
            mats[0] = char2
            o.location.y += 0.06
            o.rotation_euler = (0.03, 0, 0.07)
        elif rng.random() < 0.4:
            o.location.x += rng.uniform(-0.16, 0.16)
            o.location.y += rng.uniform(-0.2, 0.2)
            o.rotation_euler.z += rng.uniform(-0.25, 0.25)
    K._box("Engine", (0.95, 0.75, 0.3), (1.7, 0, 0.6), rust, bevel=0.05)
    for k in range(4):
        L.cylinder(f"Cylinder_{k}", char, 0.13, 0.22, 0.75, sides=14).location = (1.42 + (k % 2) * 0.46, -0.2 + (k // 2) * 0.4, 0)
    for k in range(16):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(1.2, 3.1)
        b = K._box(f"Bit_{k}", (rng.uniform(0.1, 0.36), rng.uniform(0.08, 0.22), 0.06), (math.cos(a) * r, math.sin(a) * r * 0.75, 0.05), [char, char2, rust][k % 3], bevel=0.01)
        b.rotation_euler = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 3))
    for k in range(26):
        ball(f"Ember_{k}", (rng.uniform(1.15, 2.35), rng.uniform(-0.45, 0.45), rng.uniform(0.76, 0.86)), (0.05, 0.06, 0.05), ember)
    return parts


def grained(name, color, seed):
    """Weathered plank: long streaks of grain and a few knots, frost in the cracks."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.8
    coord = nt.nodes.new("ShaderNodeTexCoord")
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Location"].default_value = (seed, seed * 0.7, 0)
    mapping.inputs["Scale"].default_value = (9.0, 0.7, 1.0)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.6
    noise.inputs["Detail"].default_value = 6
    nt.links.new(mapping.outputs["Vector"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    c = Vector(S.rgb(color))
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.3, (*(c * 0.5), 1)
    els[1].position, els[1].color = 0.72, (*(c * 1.35), 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return mat


def drift(name, x, y, r, seed):
    """a soft heap of snow: a few round lumps, never spiky"""
    rng = random.Random(seed)
    snow = S.mat_snow("M_Deck_Snow")
    for k in range(5):
        a = rng.uniform(0, math.tau)
        d = 0 if k == 0 else r * rng.uniform(0.35, 0.75)
        q = r * (1 if k == 0 else rng.uniform(0.45, 0.7))
        ball(f"{name}_{k}", (x + math.cos(a) * d, y + math.sin(a) * d, 0.16), (q, q * rng.uniform(0.75, 1.0), 0.13 + 0.12 * q), snow)


def stop():
    """A wooden deck to park sleds on: snowy planks, a painted sled sign, orange posts with flags."""
    rng = random.Random(5)
    woods = [grained(f"M_Deck_{i}", c, k) for i, (c, k) in enumerate((("#8b5e3c", 0), ("#7d5335", 7), ("#95683f", 13), ("#835838", 21)))]
    dark = S.mat_paint("M_Deck_Dark", "#4b2f1c", rough=0.9)
    orange = S.mat_paint("M_Deck_Orange", "#ff8a1f", rough=0.45, coat=0.4)
    white = S.mat_paint("M_Deck_White", "#f6f2e8", rough=0.6)
    snow = S.mat_snow("M_Deck_Snow")
    w, h = 13.0, 9.0
    K._box("Frame", (w, h, 0.16), (0, 0, 0.08), dark, bevel=0.04)
    n = 18
    pw = w / n
    for k in range(n):
        x = -w / 2 + pw * (k + 0.5)
        K._box(f"Plank_{k}", (pw - 0.05, h - 0.12 + rng.uniform(-0.1, 0.06), 0.1), (x, rng.uniform(-0.03, 0.03), 0.2 + rng.uniform(-0.01, 0.01)), woods[rng.randrange(4)], bevel=0.025)
    # two parking bays, painted
    for x in (-w / 2 + 0.55, 0, w / 2 - 0.55):
        K._box(f"Line_{x:.1f}", (0.2, h - 1.5, 0.012), (x, 0, 0.262), orange)
    K._box("LineBack", (w - 0.9, 0.2, 0.012), (0, h / 2 - 0.75, 0.276), orange)  # over the ends of the others
    # the sign on the deck: a sled from the side, in white
    def icon(cx):
        def blob(name, pts):
            bm = bmesh.new()
            f = bm.faces.new([bm.verts.new((cx + px * 0.62, -3.42 + py * 0.62, 0.268)) for px, py in pts])
            if f.normal.z < 0:
                f.normal_flip()
            L.new_object(name, bm, white)

        blob("Icon_Body", [(-1.5, 0.35), (0.2, 0.3), (0.55, 0.85), (0.8, 0.85), (1.1, 0.4), (1.75, 0.2), (1.7, -0.05), (-1.5, -0.05)])
        blob("Icon_Ski", [(0.5, -0.4), (2.0, -0.4), (2.3, -0.15), (2.4, -0.25), (2.1, -0.56), (0.5, -0.56)])
        blob("Icon_Track", [(-1.7, -0.25), (0.1, -0.25), (0.25, -0.4), (0.1, -0.56), (-1.7, -0.56), (-1.85, -0.4)])
        blob("Icon_Strut", [(1.1, 0.0), (1.3, 0.0), (1.45, -0.4), (1.25, -0.4)])
    icon(-3.1)
    icon(2.95)
    # snow blown over the corners and along the back
    for k in range(13):
        side = k % 4
        x = rng.uniform(-w / 2, w / 2) if side in (0, 1) else (-w / 2 if side == 2 else w / 2) + rng.uniform(-0.3, 0.3)
        y = (h / 2 if side == 0 else -h / 2) + rng.uniform(-0.25, 0.25) if side in (0, 1) else rng.uniform(-h / 2, h / 2)
        if side == 1 and abs(abs(x) - 3) < 2.4:
            continue  # keep the painted signs and the way out clear
        drift(f"Drift_{k}", x, y, rng.uniform(0.45, 0.85), seed=k)
    # corner posts with orange flags, all blowing the same way
    for k, (x, y) in enumerate(((-w / 2 + 0.3, h / 2 - 0.3), (w / 2 - 0.45, h / 2 - 0.3), (-w / 2 + 0.3, -h / 2 + 0.3), (w / 2 - 0.45, -h / 2 + 0.3))):
        c = L.cylinder(f"Post_{k}", S.mat_paint("M_Deck_Post", "#f3f0ea", rough=0.5), 0.1, 2.4, 0.2, sides=16)
        c.location = (x, y, 0)
        ball(f"PostTop_{k}", (x, y, 2.62), (0.13, 0.13, 0.1), orange)
        bm = bmesh.new()
        rows = []
        for i in range(9):
            t = i / 8
            bend = 0.1 * math.sin(t * 6 + k)
            half = 0.52 * (1 - t * 0.9)
            rows.append((bm.verts.new((x + 0.08 + t * 1.2, y - half + bend - t * 0.3, 2.42)), bm.verts.new((x + 0.08 + t * 1.2, y + half * 0.7 + bend - t * 0.3, 2.2 + 0.1 * math.sin(t * 6)))))
        for a, b in zip(rows, rows[1:]):
            bm.faces.new((a[0], b[0], b[1], a[1]))
        fl = L.new_object(f"Flag_{k}", bm, orange, smooth=True)
        sm = fl.modifiers.new("Thick", "SOLIDIFY")
        sm.thickness = 0.03


# ------------------------------------------------------------------ rendering


def scene(size, ppu=PPU, samples=64):
    L.reset_scene(samples=12 if PREVIEW else samples)
    L.frame(size, ppu)


def turn(angle):
    """Turn everything but the camera, sun and ground by `angle` round the middle."""
    rot = Matrix.Rotation(angle, 4, "Z")
    for o in bpy.context.scene.objects:
        if o.type == "MESH" and o.name != "shadow_catcher":
            o.matrix_world = rot @ o.matrix_world
    bpy.context.view_layer.update()


def shoot(path):
    s = bpy.context.scene
    bpy.data.objects["shadow_catcher"].hide_render = True
    s.camera.data.clip_start = 0.001
    s.camera.data.clip_end = L.CAM_Z + 10
    s.render.filepath = path
    bpy.ops.render.render(write_still=True)
    print("RENDERED", os.path.basename(path), flush=True)


def wanted(name):
    return not ONLY or any(name.startswith(o) for o in ONLY)


def main():
    for variant in ("red", "turbo"):
        if not wanted(f"sled-{variant}"):
            continue
        scene(CANVAS)
        sled(variant)
        bpy.context.view_layer.update()
        if not PREVIEW:
            S.save_blend(os.path.join(HERE, "blend", f"sled-{variant}.blend"))
        shots = (1, 14) if PREVIEW else range(HEADINGS)
        at = 0.0
        for k in range(HEADINGS):
            if k not in shots:
                continue
            a = k * math.tau / HEADINGS
            turn(a - at)
            at = a
            shoot(os.path.join(OUT, f"sled-{variant}-{k:02d}.png"))

    if wanted("sled-ski"):
        scene((3.4, 1.0), ppu=64)
        ski()
        shoot(os.path.join(OUT, "sled-ski.png"))
    if wanted("sled-wreck"):
        scene(CANVAS)
        wreck()
        shoot(os.path.join(OUT, "sled-wreck.png"))
    if wanted("sled-stop"):
        scene((15.0, 11.0), samples=40)
        stop()
        if not PREVIEW:
            S.save_blend(os.path.join(HERE, "blend", "sled-stop.blend"))
        # with its own shadow on the snow, like every floor
        bpy.context.view_layer.update()
        L.render_bands(os.path.join(OUT, "sled-stop"), [-10, 99])
        print("RENDERED sled-stop", flush=True)


# (snowcat.py borrows the shapes above)
if __name__ == "__main__":
    main()
