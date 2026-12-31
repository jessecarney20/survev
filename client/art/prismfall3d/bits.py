"""
The pieces that fly when something is hit or bursts: splinters, boards, twigs, stones, torn
gift paper, books. Each of them is turned over once in the light, picture by picture, so that in
the game it tumbles through the air and comes to rest flat on the ground (client/src/objects/bits.ts).

Most are nearly white: the game gives them the color of what broke. In the air they also turn
like the hands of a clock, so the light comes from straight above.

    blender -b --factory-startup -P client/art/prismfall3d/bits.py -- OUT_DIR [names ...] [--preview]
    python3 client/art/prismfall3d/finish_bits.py OUT_DIR

writes one strip of pictures for each piece, bits-<name>.png, and what is on them, bits.json.
"""

import json
import math
import os
import random
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector, noise

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)

import lib3d as L  # noqa: E402
import rubble as R  # noqa: E402
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import supply as P  # noqa: E402
from assets import crystal_material  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["bits-renders"]
PREVIEW = "--preview" in ARGS
ARGS = [a for a in ARGS if not a.startswith("--")]
OUT = os.path.abspath(ARGS[0])
ONLY = ARGS[1:]
os.makedirs(OUT, exist_ok=True)

# pixels to the unit on the sheet (the finish script halves what is rendered)
PX = 52

# ------------------------------------------------------------------ what they are made of


def wood():
    return K._wood("M_Bit_Wood", "#fbf7f0", "#b3a493", grain_scale=2.6)


def enamel(name="M_Bit_Enamel", color="#eef1f4", rough=0.4, coat=0.35):
    return S.mat_paint(name, color, rough=rough, coat=coat)


def stone_mat():
    mat = S.mat_paint("M_Bit_Stone", "#f0f1f4", rough=0.8)
    nt, nodes, links = K._nodes(mat)
    tex = nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = 5.0
    tex.inputs["Detail"].default_value = 4.0
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*S.rgb("#b9bec9"), 1)
    ramp.color_ramp.elements[1].color = (*S.rgb("#fbfcfd"), 1)
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.32, 0.62
    links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], nodes["Principled BSDF"].inputs["Base Color"])
    return mat


# ------------------------------------------------------------------ the pieces, each round the origin, the long way along x


def plank(seed, long, wide, thick):
    rng = random.Random(f"plank {seed}")
    R.plank("Plank", long, wide, thick, wood(), (0, 0, 0), 0, rng, bevel=0.018)


def splinter(seed):
    """a sliver: both ends run out into a point"""
    rng = random.Random(f"splinter {seed}")
    bm = bmesh.new()
    n, long, wide = 9, 0.98, 0.17
    rows = []
    for i in range(n + 1):
        t = i / n
        w = wide * (math.sin(math.pi * min(1, max(0.0, t * 0.92 + 0.02))) ** 0.6) * rng.uniform(0.72, 1.05)
        y = 0.05 * math.sin(t * 4 + seed) + rng.uniform(-0.012, 0.012)
        x = long * (t - 0.5)
        h = 0.07 * (0.35 + 0.65 * math.sin(math.pi * t))
        rows.append([bm.verts.new((x, y + a * w / 2, b * h)) for a, b in ((-1, -0.5), (-0.55, 0.7), (0.5, 0.9), (1, -0.35))])
    for a, b in zip(rows, rows[1:]):
        for k in range(4):
            bm.faces.new((a[k], b[k], b[(k + 1) % 4], a[(k + 1) % 4]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    L.new_object("Splinter", bm, wood())


def twig(seed, long, thick, stubs):
    """a branch that broke off: bark, pale torn ends, and where smaller ones grew"""
    rng = random.Random(f"twig {seed}")
    bark = K._wood("M_Bit_Bark", "#8a6446", "#4a3222", grain_scale=4.5)
    pale = S.mat_paint("M_Bit_Pale", "#e2bf8c", rough=0.8)

    def limb(name, a, b, r0, r1, bend, sides=12, rings=9):
        bm = bmesh.new()
        a, b = Vector(a), Vector(b)
        along = (b - a).normalized()
        side = along.cross(Vector((0, 0, 1))).normalized()
        up = side.cross(along)
        rows = []
        for i in range(rings + 1):
            t = i / rings
            mid = a.lerp(b, t) + side * bend * math.sin(math.pi * t) + up * 0.4 * bend * math.sin(2.2 * math.pi * t)
            r = r0 + (r1 - r0) * t
            row = []
            for k in range(sides):
                w = math.tau * k / sides
                knob = 1 + 0.2 * noise.noise(Vector((math.cos(w) * 1.4, math.sin(w) * 1.4, t * 5 + seed * 3)))
                # the ends are torn
                jag = rng.uniform(-0.05, 0.09) if i in (0, rings) else 0
                row.append(bm.verts.new(mid + (side * math.cos(w) + up * math.sin(w)) * r * knob + along * jag * (1 if i else -1)))
            rows.append(row)
        for p, q in zip(rows, rows[1:]):
            for k in range(sides):
                bm.faces.new((p[k], q[k], q[(k + 1) % sides], p[(k + 1) % sides]))
        o = L.new_object(name, bm, bark, smooth=True)
        o.data.materials.append(pale)
        for row, sign in ((0, -1), (-1, 1)):
            cap = bmesh.new()
            ring = [cap.verts.new(v) for v in [(a if row == 0 else b) + (side * math.cos(math.tau * k / sides) + up * math.sin(math.tau * k / sides)) * (r0 if row == 0 else r1) * 0.86 + along * sign * rng.uniform(0.0, 0.05) for k in range(sides)]]
            tip = cap.verts.new((a if row == 0 else b) + along * sign * 0.07)
            for k in range(sides):
                cap.faces.new((tip, ring[k], ring[(k + 1) % sides]))
            bmesh.ops.recalc_face_normals(cap, faces=cap.faces)
            L.new_object(f"{name}_End{row}", cap, pale)

    limb("Limb", (-long / 2, 0, 0), (long / 2, 0, 0), thick, thick * 0.68, 0.09)
    for i in range(stubs):
        t = rng.uniform(-0.3, 0.32) * long
        a = rng.choice((-1, 1)) * rng.uniform(0.7, 1.1)
        r = rng.uniform(0.24, 0.42)
        limb(f"Stub_{i}", (t, 0.05 * (1 if a > 0 else -1), 0), (t + math.cos(a) * r, math.sin(a) * r, rng.uniform(-0.04, 0.12)), thick * 0.5, thick * 0.34, 0.02, sides=8, rings=4)


def panel():
    """a piece of a wall or a roof: three boards on a crossbar"""
    rng = random.Random("panel 4")
    mat = wood()
    for i, (y, long, x) in enumerate(((-0.4, 1.42, -0.06), (0.0, 1.62, 0.04), (0.4, 1.3, 0.1))):
        R.plank(f"Board_{i}", long, 0.385, 0.09, mat, (x, y, 0), 0, rng, bevel=0.014)
    dark = K._wood("M_Bit_WoodDark", "#d5cbbd", "#8f8272", grain_scale=2.6)
    R.plank("Bar", 1.05, 0.2, 0.09, dark, (-0.22, 0, -0.09), math.pi / 2, rng, bevel=0.014, torn=(False, True))
    steel = S.mat_metal("M_Bit_Nail", "#8d97a6", rough=0.35)
    for y in (-0.4, 0.0, 0.4):
        for q in (-0.05, 0.05):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.028, location=(-0.22 + q, y + q, 0.094))
            bpy.context.active_object.data.materials.append(steel)


def bent_plate(name, wide, deep, thick, mat, seed, bulge, fold=0.0, ragged=0.0, cells=(16, 12)):
    """sheet metal that was torn off: dented, one corner folded over"""
    rng = random.Random(f"{name} {seed}")
    bm = bmesh.new()
    nx, ny = cells
    rows = []
    edge = {k: [rng.uniform(0, 1) for _ in range(40)] for k in "lrtb"}
    for j in range(ny + 1):
        row = []
        for i in range(nx + 1):
            u, v = i / nx - 0.5, j / ny - 0.5
            x = u * wide * (1 - ragged * (edge["l" if u < 0 else "r"][j] if abs(u) > 0.46 else 0))
            y = v * deep * (1 - ragged * (edge["b" if v < 0 else "t"][i] if abs(v) > 0.46 else 0))
            z = bulge * noise.noise(Vector((x * 1.9, y * 1.9, seed * 7.3))) + 0.35 * bulge * math.sin(3 * u + seed)
            far = max(0.0, u + v * 0.8 - 0.42)
            z += fold * far * 2.2
            x -= fold * far * far * 2.6
            y -= fold * far * far * 1.8
            row.append(bm.verts.new((x, y, z)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(nx):
            bm.faces.new((a[i], a[i + 1], b[i + 1], b[i]))
    o = L.new_object(name, bm, mat, smooth=True)
    wall = o.modifiers.new("Wall", "SOLIDIFY")
    wall.thickness, wall.offset = thick, 0
    return o


def sheet():
    bent_plate("Sheet", 1.25, 0.86, 0.05, enamel("M_Bit_Steel", "#f1f4f8", 0.36, 0.5), 3, 0.15, fold=0.5)
    dark = S.mat_paint("M_Bit_Slot", "#565d69", rough=0.6)
    for i in range(3):
        K._box(f"Slot_{i}", (0.34, 0.04, 0.07), (-0.24, -0.14 + i * 0.12, 0.05), dark, bevel=0.01)


def scrap(seed):
    bent_plate("Scrap", (0.5, 0.42)[seed], (0.32, 0.36)[seed], 0.045, enamel("M_Bit_Steel", "#f1f4f8", 0.36, 0.5), 5 + seed, 0.2, fold=(0.5, 0.2)[seed], ragged=0.4, cells=(10, 8))


def shard(seed):
    """a piece of a pot: round outside, hollow and duller inside"""
    rng = random.Random(f"shard {seed}")
    out, inside = enamel("M_Bit_Glaze", "#fbfaf8", 0.3, 0.6), S.mat_paint("M_Bit_Clay", "#cfc8bf", rough=0.85)
    R.shell("Shard", (0.36, 0.42)[seed], (0.31, 0.25)[seed], out, inside, (0, 0, 0), rng, thick=0.07, corners=(5, 4)[seed])


def crumb(seed):
    rng = random.Random(f"crumb {seed}")
    R.chunk("Crumb", ((0.36, 0.28, 0.2), (0.28, 0.27, 0.22))[seed], enamel("M_Bit_Crumb", "#f4f5f7", 0.6, 0.0), (0, 0, 0), rng, points=(11, 9)[seed], bevel=0.012)


def stone(seed):
    rng = random.Random(f"stone {seed}")
    R.chunk("Stone", ((0.62, 0.5, 0.4), (0.5, 0.48, 0.36))[seed], stone_mat(), (0, 0, 0), rng, points=(15, 12)[seed], bevel=0.02)


def gift_paper():
    """torn off a supply drop: red with white flakes, pale on the back"""
    rng = random.Random("bit paper")
    red, back = S.mat_paint("M_Bit_Red", P.RED, rough=0.42, coat=0.2), S.mat_paint("M_Bit_Back", "#f6ebe6", rough=0.85)
    R.paper("Paper", 1.55, 1.1, red, back, (0, 0, 0), rng, curl=0.55)
    white = S.mat_paint("M_Bit_Print", "#fdf3f3", rough=0.6)
    front = bpy.data.objects["Paper_0"]
    tree = [front.matrix_world @ v.co for v in front.data.vertices]
    for k, (x, y, r) in enumerate(((-0.5, -0.24, 0.12), (-0.18, 0.12, 0.09), (0.12, -0.26, 0.12), (-0.48, 0.28, 0.08), (0.34, 0.02, 0.09), (-0.1, -0.42, 0.06))):
        z = min(tree, key=lambda v: (v.x - x) ** 2 + (v.y - y) ** 2).z
        P.flat_star(f"Flake_{k}", x, y, z + 0.012, r, white, points=6, waist=0.32, height=0.008, turn=0.4 * k)


def shred(seed):
    """a strip of paper, rolling up"""
    mat = S.mat_paint("M_Bit_Shred", "#fbfbfb", rough=0.5, coat=0.15)
    line = []
    n = 16
    for i in range(n):
        t = i / (n - 1)
        a = (1.5, 2.6)[seed] * (t - 0.5)
        r = (0.36, 0.2)[seed]
        line.append((math.sin(a) * r, 0.05 * math.sin(t * 5 + seed), r * (1 - math.cos(a)) * 0.9))
    P.strip("Shred", line, [(0.19, 0.15)[seed] * (0.65 + 0.35 * math.sin(math.pi * (0.1 + 0.85 * i / n))) for i in range(n)], mat)


def gold_ribbon():
    line = [(-0.72, 0.1, 0.02), (-0.42, -0.1, 0.24), (-0.1, 0.02, 0.06), (0.22, 0.12, -0.16), (0.5, -0.04, 0.05), (0.72, -0.12, 0.26)]
    mat = P.satin("M_Bit_Gold")
    # (`strip` keeps everything above the ground, so it is lifted first)
    R.ribbon("Ribbon", [(x, y, z + 0.3) for x, y, z in line], 0.27, mat)


def book(seed):
    cover = S.mat_paint(f"M_Bit_Cover_{seed}", ("#a3302f", "#2c5f8f")[seed], rough=0.5, coat=0.2)
    pages = S.mat_paint("M_Bit_Pages", "#f3ead6", rough=0.9)
    gold = S.mat_paint("M_Bit_Title", "#e8bd55", rough=0.4, metal=0.3)
    w, d, h = 0.92, 0.66, 0.2
    K._box("Pages", (w - 0.07, d - 0.09, h - 0.05), (0.015, 0, 0), pages, bevel=0.01)
    for q in (-1, 1):
        K._box(f"Cover_{q}", (w, d, 0.035), (0, 0, q * h / 2), cover, bevel=0.012)
    K._box("Spine", (0.05, d, h + 0.035), (-w / 2 + 0.01, 0, 0), cover, bevel=0.015)
    for q in (-1, 1):
        K._box(f"Title_{q}", (0.07, 0.36, 0.012), (0.1, 0, q * (h / 2 + 0.02)), gold, bevel=0.003)
        K._box(f"Line_{q}", (0.035, 0.24, 0.012), (0.24, 0, q * (h / 2 + 0.02)), gold, bevel=0.003)


def cloth():
    rng = random.Random("bit cloth")
    front, back = S.mat_paint("M_Bit_Cloth", "#f7f6f4", rough=0.95), S.mat_paint("M_Bit_ClothBack", "#d9d6d1", rough=0.95)
    R.paper("Cloth", 0.72, 0.56, front, back, (0, 0, 0), rng, curl=0.42)


def leaf():
    """curved, with a rib down its middle"""
    mat = S.mat_paint("M_Bit_Leaf", "#f2f6ea", rough=0.5, coat=0.2)
    bm = bmesh.new()
    n, m = 14, 6
    rows = []
    for i in range(n + 1):
        t = i / n
        w = 0.2 * math.sin(math.pi * t ** 0.8) ** 0.9 + 0.004
        rows.append([bm.verts.new((0.7 * (t - 0.5), w * (j / m * 2 - 1), 0.1 * math.sin(math.pi * t) - 0.1 * abs(j / m * 2 - 1) ** 1.4 * -1 * w / 0.2)) for j in range(m + 1)])
    for a, b in zip(rows, rows[1:]):
        for j in range(m):
            bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
    L.new_object("Leaf", bm, mat, smooth=True)
    rib = S.mat_paint("M_Bit_Rib", "#c3cfa8", rough=0.6)
    P.strip("Rib", [(0.78 * (i / 9 - 0.5), 0, 0.1 * math.sin(math.pi * min(1, i / 8.6)) + 0.012) for i in range(10)], 0.028, rib)


def glass(seed):
    """a splinter of a window: one can see through it, but not through its edges"""
    rng = random.Random(f"glass {seed}")
    pane = S.mat_paint("M_Bit_Pane", "#e8f6ff", rough=0.08, coat=1.0)
    pane.node_tree.nodes["Principled BSDF"].inputs["Alpha"].default_value = 0.5
    rim = S.mat_paint("M_Bit_Rim", "#ffffff", rough=0.2, coat=1.0, emit=0.12)
    corners = ((-0.34, -0.1), (0.05, -0.2), (0.38, 0.06), (-0.08, 0.19)) if seed == 0 else ((-0.27, -0.16), (0.3, -0.05), (0.02, 0.2))
    bm = bmesh.new()
    bm.faces.new([bm.verts.new((x + rng.uniform(-0.03, 0.03), y, 0)) for x, y in corners])
    o = L.new_object("Glass", bm, pane)
    o.data.materials.append(rim)
    wall = o.modifiers.new("Wall", "SOLIDIFY")
    wall.thickness, wall.offset, wall.material_offset_rim = 0.045, 0, 1
    # (its edges shine from above too)
    line = [(x, y, 0.026) for x, y in corners] + [(*corners[0], 0.026), (*corners[1], 0.026)]
    for i in range(len(corners)):
        P.strip(f"Edge_{i}", [line[i], line[i + 1]], 0.03, rim)


# the edges of each kind of crystal, which catch the light
EDGE = {"violet": "#d9bcff", "cyan": "#d3f7ff", "turquoise": "#bff7e6", "obsidian": "#9aa1bd"}


def gem(kind, seed):
    """the end of one of the island's crystals, broken off: six smooth sides, a point, and a rough stump"""
    rng = random.Random(f"gem {seed}")
    mat = crystal_material(kind)
    long, r = (0.98, 0.72)[seed], (0.19, 0.22)[seed]
    bm = bmesh.new()
    turn = rng.uniform(0, 1)
    rows = []
    for x, q, jag in ((-long / 2, 0.86, 0.13), (-long / 2 + 0.16, 1.0, 0.0), (long / 2 - 0.34, 0.93, 0.06)):
        rows.append([bm.verts.new((x + rng.uniform(-jag, jag), math.cos(turn + math.tau * k / 6) * r * q, math.sin(turn + math.tau * k / 6) * r * q)) for k in range(6)])
    tip = bm.verts.new((long / 2, rng.uniform(-0.05, 0.05), rng.uniform(-0.03, 0.03)))
    stump = bm.verts.new((-long / 2 + 0.1, 0.03, 0.02))
    for a, b in zip(rows, rows[1:]):
        for k in range(6):
            bm.faces.new((a[k], b[k], b[(k + 1) % 6], a[(k + 1) % 6]))
    for k in range(6):
        bm.faces.new((rows[-1][k], tip, rows[-1][(k + 1) % 6]))
        bm.faces.new((stump, rows[0][k], rows[0][(k + 1) % 6]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    o = L.new_object("Gem", bm, mat)
    o.data.materials.append(S.mat_paint(f"M_Bit_Edge_{kind}", EDGE[kind], rough=0.2, coat=1.0, emit=0.2 if kind != "obsidian" else 0))
    edge = o.modifiers.new("Edge", "BEVEL")
    edge.width, edge.segments, edge.limit_method, edge.angle_limit, edge.material = 0.013, 1, "ANGLE", math.radians(25), 1


def ice(seed):
    """a sharp lump of ice: clear blue inside, white where it cracked and along its edges"""
    rng = random.Random(f"ice {seed}")
    mat = S.mat_paint("M_Bit_Ice", "#cfeeff", rough=0.12, coat=1.0, emit=0.05, emit_color="#7fd4ff")
    nt, nodes, links = K._nodes(mat)
    # milky here and clear there, with one or two fine cracks through it
    milk = nodes.new("ShaderNodeTexNoise")
    milk.inputs["Scale"].default_value, milk.inputs["Detail"].default_value = 1.7, 3.0
    tone = nodes.new("ShaderNodeValToRGB")
    tone.color_ramp.elements[0].color = (*S.rgb("#8fd0f2"), 1)
    tone.color_ramp.elements[1].color = (*S.rgb("#e6f7ff"), 1)
    tone.color_ramp.elements[0].position, tone.color_ramp.elements[1].position = 0.36, 0.66
    links.new(milk.outputs["Fac"], tone.inputs["Fac"])
    crack = nodes.new("ShaderNodeTexVoronoi")
    crack.feature = "DISTANCE_TO_EDGE"
    crack.inputs["Scale"].default_value = 1.5
    line = nodes.new("ShaderNodeValToRGB")
    line.color_ramp.elements[0].color, line.color_ramp.elements[1].color = (0.7, 0.7, 0.7, 1), (0, 0, 0, 1)
    line.color_ramp.elements[0].position, line.color_ramp.elements[1].position = 0.0, 0.028
    links.new(crack.outputs["Distance"], line.inputs["Fac"])
    both = nodes.new("ShaderNodeMix")
    both.data_type = "RGBA"
    links.new(line.outputs["Color"], both.inputs["Factor"])
    links.new(tone.outputs["Color"], both.inputs[6])
    both.inputs[7].default_value = (1, 1, 1, 1)
    links.new(both.outputs[2], nodes["Principled BSDF"].inputs["Base Color"])
    R.chunk("Ice", ((0.95, 0.52, 0.4), (0.74, 0.6, 0.42))[seed], mat, (0, 0, 0), rng, points=(9, 10)[seed], bevel=0)
    for o in [o for o in bpy.data.objects if o.name.startswith("Ice")]:
        o.data.materials.append(S.mat_paint("M_Bit_IceEdge", "#ffffff", rough=0.25, coat=1.0, emit=0.2))
        edge = o.modifiers.new("Edge", "BEVEL")
        edge.width, edge.segments, edge.limit_method, edge.angle_limit, edge.material = 0.014, 1, "ANGLE", math.radians(20), 1


def snow():
    R.flake("Snow", 0.24, (0, 0, 0.1), S.mat_snow("M_Bit_Snow"), random.Random("bit snow"), squash=0.8)


# name: what makes it, how many pictures, whether they go all the way round (what looks the same
# from both sides needs only half of it), how far it nods meanwhile
PIECES = {
    "plank-0": (lambda: plank(0, 1.62, 0.4, 0.12), 8, False, 0.3),
    "plank-1": (lambda: plank(1, 1.18, 0.46, 0.12), 8, False, 0.35),
    "splinter-0": (lambda: splinter(0), 6, False, 0.5),
    "splinter-1": (lambda: splinter(1), 6, False, 0.5),
    "twig-0": (lambda: twig(0, 1.5, 0.12, 2), 8, False, 0.3),
    "twig-1": (lambda: twig(1, 1.05, 0.15, 1), 8, False, 0.4),
    "panel-0": (panel, 12, True, 0.25),
    "sheet-0": (sheet, 10, True, 0.3),
    "scrap-0": (lambda: scrap(0), 8, True, 0.6),
    "scrap-1": (lambda: scrap(1), 8, True, 0.6),
    "shard-0": (lambda: shard(0), 10, True, 0.5),
    "shard-1": (lambda: shard(1), 10, True, 0.5),
    "crumb-0": (lambda: crumb(0), 8, True, 0.7),
    "crumb-1": (lambda: crumb(1), 8, True, 0.7),
    "stone-0": (lambda: stone(0), 8, True, 0.6),
    "stone-1": (lambda: stone(1), 8, True, 0.6),
    "paper-0": (gift_paper, 12, True, 0.4),
    "shred-0": (lambda: shred(0), 8, True, 0.6),
    "shred-1": (lambda: shred(1), 8, True, 0.6),
    "ribbon-0": (gold_ribbon, 10, True, 0.45),
    "book-0": (lambda: book(0), 10, True, 0.35),
    "book-1": (lambda: book(1), 10, True, 0.35),
    "cloth-0": (cloth, 8, True, 0.5),
    "leaf-0": (leaf, 8, True, 0.6),
    "glass-0": (lambda: glass(0), 8, False, 0.5),
    "glass-1": (lambda: glass(1), 8, False, 0.5),
    "violet-0": (lambda: gem("violet", 0), 10, True, 0.45),
    "violet-1": (lambda: gem("violet", 1), 10, True, 0.5),
    "cyan-0": (lambda: gem("cyan", 0), 10, True, 0.45),
    "cyan-1": (lambda: gem("cyan", 1), 10, True, 0.5),
    "turquoise-0": (lambda: gem("turquoise", 0), 10, True, 0.45),
    "turquoise-1": (lambda: gem("turquoise", 1), 10, True, 0.5),
    "obsidian-0": (lambda: gem("obsidian", 0), 10, True, 0.45),
    "obsidian-1": (lambda: gem("obsidian", 1), 10, True, 0.5),
    "ice-0": (lambda: ice(0), 10, True, 0.5),
    "ice-1": (lambda: ice(1), 10, True, 0.6),
    "snow-0": (snow, 4, True, 0.8),
}


# ------------------------------------------------------------------ the pictures


def light():
    """Straight from above; what shines gets its light from the side, or it would only glare."""
    S.top_light(3.0, softness_deg=24).visible_glossy = False
    data = bpy.data.lights.new("L_Shine", "SUN")
    data.energy, data.angle, data.color = 1.3, math.radians(18), (1.0, 0.98, 0.95)
    o = bpy.data.objects.new("L_Shine", data)
    bpy.context.scene.collection.objects.link(o)
    o.visible_diffuse = False
    o.rotation_euler = Vector((-0.62, -0.42, -0.66)).to_track_quat("-Z", "Y").to_euler()


def film(name, build, count, whole, nod):
    S.new_scene(f"bits-{name}", samples=24 if PREVIEW else 96)
    light()
    build()
    view = bpy.context.view_layer
    view.update()
    deps = bpy.context.evaluated_depsgraph_get()
    made = [o for o in bpy.context.scene.objects if o.type in ("MESH", "CURVE")]
    corners = [o.matrix_world @ Vector(c) for o in made for c in o.evaluated_get(deps).bound_box]
    mid = Vector([(min(c[k] for c in corners) + max(c[k] for c in corners)) / 2 for k in range(3)])
    solid = [(bpy.data.meshes.new_from_object(o.evaluated_get(deps)), Matrix.Translation(-mid) @ o.matrix_world) for o in made]
    # the piece itself stays in the file as it was made; its pictures are linked copies
    for o in made:
        o.hide_render = True
    poses = []
    for k in range(count):
        t = k / count * (math.tau if whole else math.pi)
        poses.append(Matrix.Rotation(nod * math.sin(t * (1 if whole else 2)), 4, "Y") @ Matrix.Rotation(t, 4, "X"))
    # each picture has room for it in every pose, and a little air round it
    points = [own @ v.co for mesh, own in solid for v in mesh.vertices]
    seen = [pose @ q for pose in poses for q in points]
    wide, high = (2 * max(abs(q[axis]) for q in seen) + 0.07 for axis in (0, 1))
    for k, pose in enumerate(poses):
        pose = Matrix.Translation(((k - (count - 1) / 2) * wide, 0, 0)) @ pose
        for i, (mesh, own) in enumerate(solid):
            o = bpy.data.objects.new(f"Turn_{k}_{i}", mesh)
            o.matrix_world = pose @ own
            bpy.context.scene.collection.objects.link(o)
    S.game_camera(f"C_{name}", (count * wide, high), PX, oversample=1 if PREVIEW else 2)
    bpy.context.scene.render.filepath = os.path.join(OUT, f"bits-{name}.png")
    bpy.ops.render.render(write_still=True)
    if not PREVIEW:
        for o in [o for o in bpy.context.scene.objects if o.name.startswith("Turn_")]:
            bpy.data.objects.remove(o)
        for o in made:
            o.hide_render = False
        S.save_blend(os.path.join(HERE, "blend", f"bits-{name}.blend"))
    print("piece", name, flush=True)
    return {"units": [round(wide, 4), round(high, 4)], "count": count, "whole": whole}


# (what was rendered before stays on the list)
index = os.path.join(OUT, "bits.json")
known = json.load(open(index)) if os.path.exists(index) else {}
for piece, (build, count, whole, nod) in PIECES.items():
    if ONLY and not any(piece.startswith(o) for o in ONLY):
        continue
    known[piece] = film(piece, build, count, whole, nod)
json.dump({n: known[n] for n in PIECES if n in known}, open(index, "w"), indent=1)
print("DONE")
