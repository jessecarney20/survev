"""
The Snowcat: the tracked battle machine you drive across Prismfall, in Blender.

Like the snowmobiles (vehicles.py, which lends it its tools) it is rendered at 16
headings with the light fixed at the top-left. The turret is a set of its own,
because it turns with the driver's aim, and the cleats on the belts are drawn by the
game, because they move (client/src/objects/snowcat.ts).

- cat-body-00..15    the machine: belts, plough, cab, and the deck the squad rides on
- cat-turret-00..15  the ring on the roof with the snowball cannon
- cat-wreck          what is left after it blows up
- cat-ball           one of its snowballs
- cat-cleat          one bar of a belt: the game lays them along it, and they run
- cat-pad-0          the cleared pad it is parked on
- cat-shadow, cat-turret-shadow, cat-icon   (made by finish_snowcat.py)

    blender -b --factory-startup -P client/art/prismfall3d/snowcat.py -- OUT_DIR [names...] [--preview]
    python3 client/art/prismfall3d/finish_snowcat.py OUT_DIR

Units are game units: 9.8 long over the plough, 5.6 wide, nose toward +x. The turret
turns round x = 0.8 (see `snowcat` in shared/defs/gameObjects/vehicleDefs.ts).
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
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import vehicles as V  # noqa: E402
from vehicles import HEADINGS, OUT, PPU, PREVIEW, ball, drift, loft, painted, shoot, smooth_sections, star, tube, turn, wanted  # noqa: E402

BODY_CANVAS = 13.0
TURRET_CANVAS = 8.8
BALL_CANVAS = 3.0
PAD_CANVAS = (20.0, 14.0)
TURRET_AT = 0.8


# ------------------------------------------------------------------ paint


def hazard(name, a, b, width=0.5, slant=1.0, rough=0.4):
    """diagonal warning stripes, crisp, from the object's own x and y"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    p = nt.nodes["Principled BSDF"]
    p.inputs["Roughness"].default_value = rough
    p.inputs["Coat Weight"].default_value = 0.4
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    along = K._math(nt, "ADD", sep.outputs["Y"], K._math(nt, "MULTIPLY", sep.outputs["X"], slant))
    part = K._math(nt, "FRACT", K._math(nt, "DIVIDE", K._math(nt, "ADD", along, 50), width * 2))
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs[6].default_value = (*S.rgb(a), 1)
    mix.inputs[7].default_value = (*S.rgb(b), 1)
    nt.links.new(K._math(nt, "GREATER_THAN", part, 0.5), mix.inputs[0])
    nt.links.new(mix.outputs[2], p.inputs["Base Color"])
    return mat


def paint():
    return {
        "body": S.mat_paint("M_Cat_Body", "#f0951a", rough=0.26, coat=0.9),
        "body_dark": S.mat_paint("M_Cat_BodyDark", "#c96f0e", rough=0.3, coat=0.8),
        "roof": painted(
            "M_Cat_Roof",
            "#f0951a",
            [
                ("#fff6e4", lambda nt, x, ay: V.between(nt, ay, 1.78, 1.92)),
                ("#2a2e35", lambda nt, x, ay: V.between(nt, ay, 1.96, 2.02)),
            ],
        ),
        "white": S.mat_paint("M_Cat_White", "#fbf4e6", rough=0.35, coat=0.7),
        "frame": S.mat_paint("M_Cat_Frame", "#2a2e35", rough=0.5, coat=0.3),
        "frame_light": S.mat_paint("M_Cat_FrameLight", "#474e5a", rough=0.5, coat=0.2),
        "plate": S.mat_paint("M_Cat_Plate", "#39404b", rough=0.55, coat=0.15),
        "rubber": S.mat_paint("M_Cat_Rubber", "#2b2e35", rough=0.85),
        "steel": S.mat_metal("M_Cat_Steel", "#aab4c2", rough=0.3),
        "gold": S.mat_metal("M_Cat_Gold", "#e6bd63", rough=0.24),
        "chrome": S.mat_metal("M_Cat_Chrome", "#dfe7ef", rough=0.14),
        "black": S.mat_paint("M_Cat_Black", "#0d0e11", rough=0.9),
        "glass": S.mat_paint("M_Cat_Glass", "#1d5d78", rough=0.05, coat=1.0, emit=0.05, emit_color="#5fd6ff"),
        "lamp": S.mat_paint("M_Cat_Lamp", "#fff1c9", rough=0.1, coat=1.0, emit=1.0, emit_color="#ffe3a0"),
        "beacon": S.mat_paint("M_Cat_Beacon", "#ffb020", rough=0.15, coat=1.0, emit=0.7, emit_color="#ff9a10"),
        "tail": S.mat_paint("M_Cat_Tail", "#ff2b3c", rough=0.2, coat=1.0, emit=1.1, emit_color="#ff2030"),
        "hazard": hazard("M_Cat_Hazard", "#f7b52a", "#1b1c20", width=0.42),
        "blade": hazard("M_Cat_Blade", "#f0951a", "#23262c", width=0.62, slant=0.0),
        "barrel": S.mat_paint("M_Cat_Barrel", "#d9eef7", rough=0.22, coat=0.9),
        "ice": S.mat_paint("M_Cat_Ice", "#5fcdf2", rough=0.12, coat=1.0, emit=0.55, emit_color="#48c4ff"),
        "snow": S.mat_snow("M_Cat_Snow"),
    }


def bolts(name, points, z, r, mat):
    for k, (x, y) in enumerate(points):
        c = L.cylinder(f"{name}_{k}", mat, r, 0.05, z, sides=8)
        c.location.x, c.location.y = x, y


def lying(name, mat, radius, x0, x1, y, z, sides=40):
    """a cylinder along x"""
    c = L.cylinder(name, mat, radius, x1 - x0, 0, sides=sides)
    c.rotation_euler = (0, math.pi / 2, 0)
    c.location = (x0, y, z)
    S.shade_smooth(c)
    S.bevel(c, 0.04)
    return c


# ------------------------------------------------------------------ the machine


def belts(m):
    for s in (-1, 1):
        y = s * 2.2
        secs = smooth_sections(
            [(-4.3, 0.5, 0.6, 0.95), (-4.1, 0.6, 0.22, 1.32), (-3.6, 0.62, 0.0, 1.46), (0, 0.62, 0.0, 1.46), (3.2, 0.62, 0.0, 1.46), (3.7, 0.6, 0.22, 1.32), (3.95, 0.5, 0.6, 0.95)],
            steps=6,
        )
        o = loft(f"Belt_{s}", secs, [m["rubber"]], points=28, power=7)
        o.location.y = y
        # what runs along its edges
        for e in (-1, 1):
            tube(f"BeltEdge_{s}_{e}", [(-4.0, y + e * 0.6, 1.36), (3.65, y + e * 0.6, 1.36)], 0.05, m["frame_light"])


def plough(m):
    """a steel blade across the nose, bowed forward in the middle, leaning back at the top"""
    bm = bmesh.new()
    n, k = 36, 9
    grid = []
    for i in range(n + 1):
        y = -3.15 + 6.3 * i / n
        bow = 0.42 * (1 - (abs(y) / 3.15) ** 2)
        row = []
        for j in range(k + 1):
            t = j / k
            # from the cutting edge up: out in front, hollow in the middle, curling forward at the lip
            x = 4.82 + bow - 0.62 * math.sin(math.pi * min(1, t * 1.02) * 0.62) + 0.34 * t**3
            row.append(bm.verts.new((x, y, 0.08 + 1.55 * t)))
        grid.append(row)
    for a, b in zip(grid, grid[1:]):
        for j in range(k):
            bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object("Blade", bm, m["blade"], smooth=True)
    sol = o.modifiers.new("Thick", "SOLIDIFY")
    sol.thickness = 0.1
    lip = [(4.82 + 0.42 * (1 - (abs(y) / 3.15) ** 2) - 0.62 * math.sin(math.pi * 0.62) + 0.34, y, 1.66) for y in [-3.15 + 6.3 * i / 24 for i in range(25)]]
    tube("BladeLip", lip, 0.075, m["steel"])
    for s in (-1, 1):
        K._box(f"BladeEnd_{s}", (0.95, 0.12, 1.5), (4.72, s * 3.16, 0.85), m["frame"], bevel=0.04)
        tube(f"Arm_{s}", [(3.2, s * 1.25, 0.8), (4.5, s * 1.5, 0.75)], 0.15, m["frame_light"])
        tube(f"Ram_{s}", [(3.4, s * 0.62, 1.2), (4.3, s * 0.72, 1.25)], 0.1, m["chrome"])
        tube(f"RamCase_{s}", [(3.3, s * 0.6, 1.2), (3.85, s * 0.67, 1.225)], 0.15, m["frame"])
    # snow it has pushed along
    rng = random.Random(8)
    for i in range(15):
        y = -2.7 + 5.4 * i / 14 + rng.uniform(-0.12, 0.12)
        r = rng.uniform(0.26, 0.5)
        ball(f"BladeSnow_{i}", (5.02 + 0.36 * (1 - (abs(y) / 3.15) ** 2) + rng.uniform(-0.05, 0.12), y, 0.3), (r * 0.9, r, r * 0.8), m["snow"])


def machine():
    m = paint()
    belts(m)
    plough(m)

    # between the belts
    K._box("Chassis", (7.9, 3.0, 0.8), (-0.2, 0, 0.95), m["frame"], bevel=0.1)

    # the cab: a broad shell with the glass leaning back over the nose
    cab = smooth_sections(
        [(-1.1, 2.1, 1.2, 2.7), (-0.8, 2.16, 1.1, 2.94), (0.8, 2.16, 1.0, 3.0), (2.5, 2.14, 1.0, 2.96), (2.95, 2.1, 1.0, 2.82)],
        steps=5,
    )
    loft("Cab", cab, [m["roof"], m["frame"]], lambda x, y, z: 1 if z < 1.35 else 0, points=48, power=5.5)
    bm = bmesh.new()
    rows = []
    for i in range(25):
        u = -1 + 2 * i / 24
        rows.append((bm.verts.new((2.9 - 0.06 * u * u, 2.0 * u, 2.82)), bm.verts.new((3.62 - 0.16 * u * u, 2.02 * u, 1.72))))
    for a, b in zip(rows, rows[1:]):
        bm.faces.new((a[0], a[1], b[1], b[0]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    glass = L.new_object("Windshield", bm, m["glass"], smooth=True)
    sol = glass.modifiers.new("Thick", "SOLIDIFY")
    sol.thickness = 0.08
    for u in (-1, -0.34, 0.34, 1):
        tube(f"Pillar_{u}", [(2.88 - 0.06 * u * u, 2.0 * u, 2.86), (3.64 - 0.16 * u * u, 2.02 * u, 1.75)], 0.07, m["body"])
    # a wiper each side
    for s in (-1, 1):
        tube(f"Wiper_{s}", [(3.5, s * 1.1, 1.95), (3.05, s * 0.5, 2.66)], 0.03, m["black"])

    # the nose: a short bonnet, the grille, big lamps, and somebody's wreath
    nose = smooth_sections([(3.3, 2.02, 0.8, 1.78), (3.7, 1.98, 0.8, 1.7), (4.0, 1.86, 0.85, 1.5), (4.12, 1.7, 0.95, 1.3)], steps=4)
    loft("Nose", nose, [m["body"], m["frame"]], lambda x, y, z: 1 if z < 1.05 else 0, points=36, power=5)
    for s in (-1, 1):
        ball(f"HeadRing_{s}", (4.0, s * 1.42, 1.42), (0.2, 0.3, 0.22), m["frame"])
        ball(f"Headlight_{s}", (4.06, s * 1.42, 1.45), (0.17, 0.24, 0.18), m["lamp"])
    green = S.mat_paint("M_Cat_Wreath", "#2f6b45", rough=0.7)
    berry = S.mat_paint("M_Cat_Berry", "#d8324b", rough=0.25, coat=0.8)
    for k in range(18):
        a = math.tau * k / 18
        ball(f"Wreath_{k}", (3.86 + 0.2 * math.cos(a), 0.4 * math.sin(a), 1.66), (0.12, 0.12, 0.09), green)
        if k % 5 == 0:
            ball(f"Berry_{k}", (3.86 + 0.2 * math.cos(a), 0.4 * math.sin(a), 1.76), (0.06, 0.06, 0.05), berry)

    # on the roof: a bar of floodlights in front of the turret, beacons behind it
    K._box("LightBar", (0.26, 3.3, 0.16), (2.74, 0, 3.06), m["frame"], bevel=0.05)
    for k in range(5):
        y = -1.32 + k * 0.66
        ball(f"FloodRing_{k}", (2.82, y, 3.14), (0.2, 0.25, 0.16), m["steel"])
        ball(f"Flood_{k}", (2.86, y, 3.17), (0.15, 0.2, 0.14), m["lamp"])
    for s in (-1, 1):
        L.cylinder(f"BeaconFoot_{s}", m["frame"], 0.2, 0.1, 2.9, sides=20).location = (-0.72, s * 1.72, 0)
        ball(f"Beacon_{s}", (-0.72, s * 1.72, 3.08), (0.16, 0.16, 0.16), m["beacon"])
    # the seat of the turret's ring
    ring = L.cylinder("RingSeat", m["frame"], 1.82, 0.1, 2.96, sides=64)
    ring.location.x = TURRET_AT

    # the deck: tread plate, a hazard edge at the back step, rails all round
    K._box("Deck", (3.3, 4.3, 0.24), (-2.75, 0, 1.5), m["body"], bevel=0.06)
    K._box("DeckFloor", (3.0, 3.94, 0.06), (-2.74, 0, 1.63), m["plate"], bevel=0.02)
    rng = random.Random(3)
    for i in range(9):
        for j in range(12):
            t = K._box(f"Tread_{i}_{j}", (0.2, 0.045, 0.025), (-4.02 + i * 0.32, -1.74 + j * 0.316, 1.668), m["frame_light"], bevel=0.008)
            t.rotation_euler.z = math.radians(45 if (i + j) % 2 else -45)
    K._box("DeckStep", (0.34, 4.2, 0.1), (-4.34, 0, 1.6), m["hazard"], bevel=0.02)
    rail = [(-1.3, 2.04, 2.3), (-4.1, 2.04, 2.3), (-4.3, 1.84, 2.3), (-4.3, 0.85, 2.3)]
    for s in (-1, 1):
        pts = [(x, s * y, z) for x, y, z in rail]
        tube(f"Rail_{s}", pts, 0.075, m["white"])
        tube(f"RailLow_{s}", [(x, y, 1.95) for x, y, z in pts], 0.045, m["steel"])
        for x, y in ((-1.4, 2.04), (-2.7, 2.04), (-4.05, 2.04), (-4.3, 0.88)):
            tube(f"RailPost_{s}_{x}", [(x, s * y, 1.6), (x, s * y, 2.3)], 0.06, m["steel"])
        # stacks by the cab, a lamp at each back corner
        L.cylinder(f"Stack_{s}", m["chrome"], 0.2, 1.7, 1.6, sides=28).location = (-1.36, s * 1.62, 0)
        L.cylinder(f"StackHole_{s}", m["black"], 0.145, 0.03, 3.3, sides=28).location = (-1.36, s * 1.62, 0)
        K._box(f"TailLight_{s}", (0.12, 0.7, 0.2), (-4.5, s * 1.55, 1.5), m["tail"], bevel=0.03)
    # fairy lights along the rails
    bulbs = [S.mat_paint(f"M_Cat_Bulb{i}", c, rough=0.2, coat=1.0, emit=1.2, emit_color=c) for i, c in enumerate(("#ff3347", "#ffd257", "#43d17a", "#52c7ff"))]
    k = 0
    for s in (-1, 1):
        for x in [-1.5 - i * 0.4 for i in range(7)]:
            ball(f"Bulb_{k}", (x, s * 2.1, 2.4), (0.085, 0.085, 0.085), bulbs[k % 4])
            k += 1
        for y in (1.7, 1.3, 0.95):
            ball(f"Bulb_{k}", (-4.36, s * y, 2.4), (0.085, 0.085, 0.085), bulbs[k % 4])
            k += 1
    # the tow hook
    tube("Hook", [(-4.4, -0.2, 1.2), (-4.85, -0.2, 1.2), (-4.95, 0, 1.2), (-4.85, 0.2, 1.2), (-4.4, 0.2, 1.2)], 0.08, m["steel"], nurbs=True)

    # snow that rides along
    for k, (x, y, z, rx, ry, h) in enumerate(
        ((2.2, 1.72, 2.96, 0.42, 0.3, 0.14), (-0.2, -1.86, 2.92, 0.5, 0.22, 0.12), (3.5, 1.5, 1.76, 0.3, 0.4, 0.12), (3.55, -1.0, 1.76, 0.26, 0.42, 0.1), (-3.9, 1.6, 1.64, 0.36, 0.4, 0.16), (-1.65, -1.0, 1.64, 0.3, 0.4, 0.12))
    ):
        K._snow_pile(f"Snow_{k}", (x, y, z), rx, ry, h, seed=20 + k)
    return m


def turret(m=None, at=0.0, z=0.0):
    """built round its own middle; `at` and `z` put it on the machine (for the wreck)"""
    m = m or paint()
    before = set(bpy.context.scene.objects)
    # the ring it turns on: teeth, a dark plate, bolts
    L.cylinder("Ring", m["steel"], 1.66, 0.16, 0.0, sides=72)
    for k in range(36):
        a = math.tau * k / 36
        t = K._box(f"Tooth_{k}", (0.14, 0.12, 0.13), (math.cos(a) * 1.7, math.sin(a) * 1.7, 0.08), m["steel"], bevel=0.02)
        t.rotation_euler.z = a
    L.cylinder("Plate", m["plate"], 1.5, 0.12, 0.12, sides=64)
    bolts("PlateBolt", [(math.cos(math.tau * k / 16) * 1.38, math.sin(math.tau * k / 16) * 1.38) for k in range(16)], 0.24, 0.05, m["steel"])
    # a warm lip round the hatch where the driver stands
    tube("Hatch", [(-1.0 + 0.62 * math.cos(math.tau * k / 28), 0.62 * math.sin(math.tau * k / 28), 0.3) for k in range(28)], 0.07, m["body"], cyclic=True)
    L.cylinder("HatchHole", m["black"], 0.6, 0.02, 0.245, sides=40).location.x = -1.0

    # the cradle, and the barrel in it: white lacquer, steel bands, a coil that keeps it cold
    for s in (-1, 1):
        K._box(f"Cradle_{s}", (1.5, 0.2, 0.95), (0.55, s * 0.68, 0.7), m["body"], bevel=0.05)
        c = L.cylinder(f"Trunnion_{s}", m["gold"], 0.2, 0.12, 0, sides=24)
        c.rotation_euler = (math.pi / 2, 0, 0)
        c.location = (0.75, s * 0.8 + 0.06, 0.95)
    lying("Barrel", m["barrel"], 0.5, 0.2, 3.5, 0, 1.05)
    for k, x in enumerate((1.5, 2.55, 3.05)):
        lying(f"Band_{k}", m["steel"] if k else m["gold"], 0.57, x, x + 0.16, 0, 1.05)
    coil = []
    for i in range(241):
        t = i / 240
        a = t * math.tau * 7
        coil.append((1.78 + t * 0.7, 0.55 * math.sin(a), 1.05 + 0.55 * math.cos(a)))
    tube("Coil", coil, 0.045, m["ice"])
    lying("Muzzle", m["body"], 0.68, 3.4, 3.78, 0, 1.05)
    lying("MuzzleLip", m["steel"], 0.72, 3.72, 3.88, 0, 1.05)
    lying("Bore", m["black"], 0.46, 3.86, 3.9, 0, 1.05)
    # the breech, a blue eye on top to aim by, the grips
    K._box("Breech", (0.75, 1.1, 0.95), (0.05, 0, 0.95), m["frame"], bevel=0.12)
    K._box("BreechPlate", (0.5, 0.74, 0.06), (0.05, 0, 1.45), m["body_dark"], bevel=0.02)
    g = L.crystal("Sight", S.mat_gem("M_Cat_Sight", "#5fd6ff", glow=0.9), 0.17, 0.1, 0.16, random.Random(2))
    g.location = (0.05, 0, 1.5)
    for s in (-1, 1):
        tube(f"Grip_{s}", [(-0.3, s * 0.3, 1.0), (-0.52, s * 0.42, 1.1), (-0.52, s * 0.66, 1.1)], 0.07, m["black"])
    # a hopper of snowballs on one side, the pressure tank on the other
    hop = L.cylinder("Hopper", m["body_dark"], 0.56, 0.62, 0.3, sides=36)
    hop.location = (0.35, 1.18, 0)
    L.cylinder("HopperLip", m["white"], 0.6, 0.08, 0.9, sides=36).location = (0.35, 1.18, 0)
    L.cylinder("HopperIn", m["frame"], 0.5, 0.02, 0.975, sides=36).location = (0.35, 1.18, 0)
    for k, (x, y, q) in enumerate(((0, 0, 0.26), (0.26, 0.1, 0.2), (-0.24, 0.14, 0.21), (0.06, -0.28, 0.2), (-0.12, 0.32, 0.17), (0.2, 0.32, 0.16), (-0.2, -0.2, 0.17))):
        ball(f"Load_{k}", (0.35 + x, 1.18 + y, 1.0 + q * 0.3), (q, q, q), m["snow"])
    K._box("Chute", (0.4, 0.5, 0.3), (0.2, 0.68, 0.98), m["frame_light"], bevel=0.06)
    ball("TankA", (0.95, -1.16, 0.68), (0.36, 0.36, 0.36), m["chrome"])
    ball("TankB", (-0.15, -1.16, 0.68), (0.36, 0.36, 0.36), m["chrome"])
    lying("Tank", m["chrome"], 0.36, -0.15, 0.95, -1.16, 0.68)
    lying("TankBand", m["ice"], 0.38, 0.26, 0.56, -1.16, 0.68)
    tube("Hose", [(0.95, -1.16, 0.95), (1.2, -0.95, 1.25), (0.6, -0.6, 1.5), (0.2, -0.35, 1.42)], 0.07, m["black"], nurbs=True)
    # shields either side of the barrel
    for s in (-1, 1):
        bm = bmesh.new()
        lo = [(1.55, s * 0.62, 0.2), (1.2, s * 1.62, 0.2)]
        hi = [(1.2, s * 0.62, 1.5), (0.88, s * 1.5, 1.4)]
        vs = [bm.verts.new(p) for p in (lo[0], lo[1], hi[1], hi[0])]
        bm.faces.new(vs)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        sh = L.new_object(f"Shield_{s}", bm, m["hazard"])
        sol = sh.modifiers.new("Thick", "SOLIDIFY")
        sol.thickness = 0.12
        S.bevel(sh, 0.03)
        tube(f"ShieldEdge_{s}", [hi[0], hi[1], lo[1]], 0.06, m["white"])
        bolts(f"ShieldBolt_{s}", [(1.28, s * 0.8), (1.14, s * 1.3)], 1.0, 0.05, m["steel"])
    K._snow_pile("RingSnow", (-0.55, 1.12, 0.24), 0.3, 0.2, 0.1, seed=31)
    for o in set(bpy.context.scene.objects) - before:
        o.location.x += at
        o.location.z += z
    return m


def wreck():
    """Burnt out: the belts thrown, the cab torn open over a glowing engine, the barrel bent aside."""
    m = machine()
    turret(m, TURRET_AT, 2.9)
    rng = random.Random(17)
    char = S.mat_paint("M_CatChar", "#26242a", rough=0.95)
    char2 = S.mat_paint("M_CatChar2", "#4b484f", rough=0.9)
    rust = S.mat_paint("M_CatRust", "#84502c", rough=0.9, metal=0.1)
    scorched = S.mat_paint("M_CatScorched", "#a8671c", rough=0.7)
    ember = S.mat_paint("M_CatEmber", "#ff7a2a", emit=1.4, emit_color="#ff5a14")
    gone = ("Windshield", "Wiper", "Flood", "Beacon", "Headlight", "Bulb", "Wreath", "Berry", "Snow", "BladeSnow", "RingSnow", "Load", "Sight", "Bore", "TailLight", "Hose", "Tread_", "ShieldBolt", "PlateBolt", "Coil", "Grip")
    for o in list(bpy.context.scene.objects):
        if o.type != "MESH" or o.name == "shadow_catcher":
            continue
        if o.name.startswith(gone):
            bpy.data.objects.remove(o)
            continue
        mats = o.data.materials
        for i in range(len(mats)):
            pick = (i + len(o.name) + ord(o.name[0])) % 5
            mats[i] = [char, char2, char, rust, scorched][pick]
        if o.name.startswith(("Cab", "Nose", "Deck")):
            bm = bmesh.new()
            bm.from_mesh(o.data)
            cx = 1.4 if o.name.startswith("Cab") else 3.6
            torn = [f for f in bm.faces if f.calc_center_median().z > 2.2 and math.hypot((f.calc_center_median().x - cx) / 1.5, f.calc_center_median().y / 1.5) < 0.75 + 0.35 * rng.random()]
            bmesh.ops.delete(bm, geom=torn, context="FACES")
            for v in bm.verts:
                if v.co.z > 1.4:
                    v.co.z += rng.uniform(-0.1, 0.25)
                    v.co.x += rng.uniform(-0.06, 0.06)
            bm.to_mesh(o.data)
            bm.free()
            S.shade_flat(o)
            sol = o.modifiers.new("Torn", "SOLIDIFY")
            sol.thickness = 0.07
        elif o.name.startswith(("Barrel", "Band", "Muzzle", "Breech")):
            # knocked off its mount, across the deck
            rot = Matrix.Rotation(2.5, 4, "Z")
            o.matrix_world = Matrix.Translation((-1.2, 0.5, 2.0)) @ rot @ Matrix.Translation((-1.6 - TURRET_AT, 0, -3.95)) @ o.matrix_world
            mats[0] = char2 if len(o.name) % 2 else rust
        elif o.name.startswith("Belt_1"):
            o.rotation_euler.z += 0.09
            o.location.y += 0.25
        elif rng.random() < 0.35 and not o.name.startswith(("Chassis", "Belt", "Blade")):
            o.location.x += rng.uniform(-0.25, 0.25)
            o.location.y += rng.uniform(-0.3, 0.3)
            o.rotation_euler.z += rng.uniform(-0.3, 0.3)
    K._box("Engine", (1.9, 1.5, 0.6), (1.5, 0, 1.9), rust, bevel=0.08)
    for k in range(6):
        L.cylinder(f"Cylinder_{k}", char, 0.2, 0.3, 2.1, sides=14).location = (0.9 + (k % 3) * 0.55, -0.35 + (k // 3) * 0.7, 0)
    for k in range(30):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(2.4, 5.0)
        b = K._box(f"Bit_{k}", (rng.uniform(0.15, 0.55), rng.uniform(0.1, 0.34), 0.08), (math.cos(a) * r, math.sin(a) * r * 0.72, 0.06), [char, char2, rust, scorched][k % 4], bevel=0.01)
        b.rotation_euler = (rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3), rng.uniform(0, 3))
    for k in range(60):
        ball(f"Ember_{k}", (rng.uniform(0.4, 2.6), rng.uniform(-0.95, 0.95), rng.uniform(2.18, 2.34)), (0.07, 0.08, 0.06), ember)


def snowball():
    """packed hard, not quite round, lit like the rest"""
    snow = S.mat_snow("M_Ball_Snow", rough=0.9)
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=5, radius=1.0, location=(0, 0, 1.0))
    o = bpy.context.active_object
    tex = bpy.data.textures.new("Lumps", "CLOUDS")
    tex.noise_scale = 0.55
    d = o.modifiers.new("Lumps", "DISPLACE")
    d.texture = tex
    d.strength = 0.22
    fine = bpy.data.textures.new("Fine", "CLOUDS")
    fine.noise_scale = 0.14
    d2 = o.modifiers.new("Fine", "DISPLACE")
    d2.texture = fine
    d2.strength = 0.07
    o.data.materials.append(snow)
    S.shade_smooth(o)
    rng = random.Random(6)
    for k in range(9):
        a = rng.uniform(0, math.tau)
        r = rng.uniform(0.2, 0.85)
        q = rng.uniform(0.12, 0.24)
        ball(f"Clod_{k}", (math.cos(a) * r, math.sin(a) * r, 1.0 + math.sqrt(max(0, 1 - r * r)) * 0.96), (q, q, q * 0.7), snow)


def cleat():
    """across the belt: a rubber bar with a steel grouser on it, seen from above"""
    rubber = S.mat_paint("M_Cleat_Rubber", "#3a3e47", rough=0.8)
    steel = S.mat_metal("M_Cleat_Steel", "#98a2b0", rough=0.35)
    K._box("Bar", (0.3, 0.98, 0.12), (0, 0, 0.06), rubber, bevel=0.03)
    K._box("Grouser", (0.12, 0.86, 0.1), (0, 0, 0.16), steel, bevel=0.03)
    for s in (-1, 1):
        c = L.cylinder(f"Pin_{s}", steel, 0.045, 0.04, 0.12, sides=12)
        c.location.x, c.location.y = 0.1, s * 0.4


def worn_concrete(name, color, seed):
    """poured slabs: fine grain, big pale and dark patches, frost here and there"""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.92
    coord = nt.nodes.new("ShaderNodeNewGeometry")

    def noise(scale, detail):
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        mapping = nt.nodes.new("ShaderNodeMapping")
        mapping.inputs["Location"].default_value = (seed * 3.1, seed * 1.7, 0)
        nt.links.new(coord.outputs["Position"], mapping.inputs["Vector"])
        nt.links.new(mapping.outputs["Vector"], n.inputs["Vector"])
        return n.outputs["Fac"]

    both = K._math(nt, "ADD", K._math(nt, "MULTIPLY", noise(0.35, 4), 0.7), K._math(nt, "MULTIPLY", noise(7.0, 3), 0.3))
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    c = Vector(S.rgb(color))
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.36, (*(c * 0.66), 1)
    els[1].position, els[1].color = 0.62, (*(c * 1.16), 1)
    frost = els.new(0.74)
    frost.color = (*S.rgb("#d5dfec"), 1)
    nt.links.new(both, ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return mat


def pad():
    """Where it is parked: a concrete pad kept clear of snow, hazard lines, lamps at the corners."""
    rng = random.Random(9)
    w, h = 17.0, 11.0
    concrete = worn_concrete("M_Pad_Concrete", "#8d949e", 4)
    seam = S.mat_paint("M_Pad_Seam", "#565d68", rough=0.95)
    line = hazard("M_Pad_Line", "#f7b52a", "#2a2d33", width=0.5)
    white = S.mat_paint("M_Pad_White", "#f3efe4", rough=0.7)
    dark = S.mat_paint("M_Pad_Mark", "#3d424b", rough=0.95)
    snow = S.mat_snow("M_Pad_Snow")
    K._box("Edge", (w, h, 0.16), (0, 0, 0.08), seam, bevel=0.05)
    for i in range(4):
        for j in range(3):
            K._box(f"Slab_{i}_{j}", (w / 4 - 0.1, h / 3 - 0.1, 0.12), (-w / 2 + w / 4 * (i + 0.5), -h / 2 + h / 3 * (j + 0.5), 0.17 + rng.uniform(-0.008, 0.008)), concrete, bevel=0.03)
    # a warning border, open at the front
    for y in (-1, 1):
        K._box(f"LineY_{y}", (w - 1.1, 0.42, 0.012), (0, y * (h / 2 - 0.62), 0.245), line)
    K._box("LineX", (0.42, h - 1.24, 0.012), (-w / 2 + 0.76, 0, 0.247), line)
    # two dark lanes where the belts have run
    for s in (-1, 1):
        for k in range(19):
            K._box(f"Lane_{s}_{k}", (0.24, 1.15 + rng.uniform(-0.12, 0.1), 0.006), (-3.4 + k * 0.62, s * 2.2, 0.236), dark)
    # a snowflake, and an arrow the way out
    for k in range(6):
        a = math.tau * k / 6
        arm = K._box(f"Flake_{k}", (1.5, 0.16, 0.01), (math.cos(a) * 0.75, math.sin(a) * 0.75, 0.244 + k * 0.002), white)
        arm.rotation_euler.z = a
        for e in (-1, 1):
            t = K._box(f"Barb_{k}_{e}", (0.55, 0.13, 0.01), (math.cos(a) * 1.05 + math.cos(a + e * 0.8) * 0.24, math.sin(a) * 1.05 + math.sin(a + e * 0.8) * 0.24, 0.258 + e * 0.001), white)
            t.rotation_euler.z = a + e * 0.8
    for k in range(3):
        for e in (-1, 1):
            c = K._box(f"Arrow_{k}_{e}", (0.95, 0.26, 0.01), (5.2 + k * 0.85, e * 0.3, 0.244 + e * 0.001), white)
            c.rotation_euler.z = -e * 0.75
    for k in range(20):
        side = k % 4
        x = rng.uniform(-w / 2, w / 2) if side in (0, 1) else -w / 2 if side == 2 else w / 2
        y = (h / 2 if side == 0 else -h / 2) if side in (0, 1) else rng.uniform(-h / 2, h / 2)
        if side == 3 and abs(y) < 3.6:
            continue  # the way out stays clear
        drift(f"Drift_{k}", x + rng.uniform(-0.2, 0.2), y + rng.uniform(-0.2, 0.2), rng.uniform(0.5, 1.0), seed=40 + k)
    amber = S.mat_paint("M_Pad_Amber", "#ffb020", rough=0.15, coat=1.0, emit=0.8, emit_color="#ff9a10")
    post = S.mat_paint("M_Pad_Post", "#2a2e35", rough=0.5)
    for k, (x, y) in enumerate(((-1, 1), (1, 1), (-1, -1), (1, -1))):
        px, py = x * (w / 2 - 0.35), y * (h / 2 - 0.35)
        L.cylinder(f"Post_{k}", post, 0.2, 1.5, 0.2, sides=18).location = (px, py, 0)
        ball(f"PostLamp_{k}", (px, py, 1.8), (0.2, 0.2, 0.18), amber)
    ball("SnowLump", (-w / 2 + 1.9, h / 2 - 1.9, 0.2), (0.7, 0.5, 0.22), snow)


# ------------------------------------------------------------------ rendering


def scene(size, ppu=PPU, samples=64):
    L.reset_scene(samples=12 if PREVIEW else samples)
    L.frame(size, ppu)


def spin(name, canvas, build):
    """16 headings of something, the light where it is"""
    if not wanted(name):
        return
    scene(canvas)
    build()
    bpy.context.view_layer.update()
    if not PREVIEW:
        S.save_blend(os.path.join(HERE, "blend", f"{name}.blend"))
    at = 0.0
    for k in range(HEADINGS):
        if PREVIEW and k not in (1, 10):
            continue
        a = k * math.tau / HEADINGS
        turn(a - at)
        at = a
        shoot(os.path.join(OUT, f"{name}-{k:02d}.png"))


spin("cat-body", BODY_CANVAS, machine)
spin("cat-turret", TURRET_CANVAS, turret)
if wanted("cat-wreck"):
    scene(BODY_CANVAS)
    wreck()
    shoot(os.path.join(OUT, "cat-wreck.png"))
if wanted("cat-ball"):
    scene(BALL_CANVAS, ppu=48)
    snowball()
    shoot(os.path.join(OUT, "cat-ball.png"))
if wanted("cat-cleat"):
    # lit from right above: it turns with the machine
    scene(1.2, ppu=PPU * 2)
    cleat()
    for o in bpy.data.objects:
        if o.type == "LIGHT":
            o.rotation_euler = (0, 0, 0)
    shoot(os.path.join(OUT, "cat-cleat.png"))
if wanted("cat-pad"):
    scene(PAD_CANVAS, samples=40)
    pad()
    if not PREVIEW:
        S.save_blend(os.path.join(HERE, "blend", "cat-pad.blend"))
    # with its own shadow on the snow, like every floor
    bpy.context.view_layer.update()
    L.render_bands(os.path.join(OUT, "cat-pad"), [-10, 99])
    print("RENDERED cat-pad", flush=True)
