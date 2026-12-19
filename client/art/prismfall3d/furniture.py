"""
The furniture inside survev's stock houses, barns and outhouses on Prismfall,
rebuilt in 3D. Each keeps the stock object's footprint (its sprite size) and
facing: the back is at +y, the front (handles, doors, seat) at -y, so the
collision of the stock object it replaces still fits it.

Indoor furniture can be turned by its building's floor plan, so it is lit from
straight above with a soft light (no long shadow that would turn with it).

- drawers   drawers_01 (5 x 2.8): a dresser with a lamp, a photo frame and a candle
- stand     stand_01 (2.5 x 2.8): a nightstand with a lamp and books
- table     table_01x (5 x 4): Santa's table: runner, cookies, a glass of milk, a candle in holly
- toilet    toilet_01 / toilet_02 (4 x 4): white porcelain, lid down, chrome lever
- oven      oven_01 (3.4 x 2.9, explodes): enamel stove, cast-iron burners, a pot on the hob
- fridge    refrigerator_01 (3.4 x 2.9): a rounded retro fridge in cranberry, chrome handle
- bookshelf bookshelf_01 (7 x 2): a tall shelf of books, a plant and a lamp on top
- pot       pot_01 (circle r 1.5): a terracotta pot with a poinsettia
- tree-indoor tree_interior_11 (8 x 8): a decorated tree on a skirt, presents beneath
- couch     couch_01 (9 x 3): a spruce velvet sofa, cushions, a pillow and a knitted throw
- woodpile  woodpile_03 (6.5 x 3.5): stacked logs with staggered ends

Police station and bank:
- locker / locker-gold  locker_01 / locker_02 (3 x 1.2): steel lockers; the gold padlock marks police loot
- toilet-steel / toilet-stash  toilet_03 / toilet_04 (circle 1.18): a cell toilet; the stash one has a taped package
- vending   vending_01 (3.4 x 2.5): a soda machine with a glass top full of cans
- console   control_panel_01 (4.5 x 3.4): monitors, keypad, slider and the big red button
- crate-police  crate_06 (4.5 x 2.2): an olive equipment case on a wooden skid
- extinguisher  fire_ext_01 (circle r 1): a red extinguisher beside its cabinet
- sandbags  sandbags_01 (6.2 x 2.8): two courses of burlap bags with snow on top
- deposit / deposit-gold  deposit_box_01 / deposit_box_02 (5 x 2): walls of safe-deposit boxes, steel or brass
- gold-crate  crate_05 (4 x 4): the vault's crate packed with gold ingots
"""

import math
import random

import stock3d as K


def _indoor():
    """Soft light from straight above: right at any turn of the floor plan."""
    import bpy

    sun = bpy.data.objects.get("sun")
    if sun is not None:
        sun.rotation_euler = (0.0, 0.0, 0.0)
        sun.data.angle = math.radians(38)
        sun.data.energy = 2.8


def _cyl(name, r, depth, loc, mat, verts=32, r2=None, smooth=True):
    bpy, S = K._bpy()
    if r2 is None:
        bpy.ops.mesh.primitive_cylinder_add(vertices=verts, radius=r, depth=depth, location=loc)
    else:
        bpy.ops.mesh.primitive_cone_add(vertices=verts, radius1=r, radius2=r2, depth=depth, location=loc)
    o = K._active()
    o.name = name
    o.data.materials.append(mat)
    if smooth:
        S.shade_smooth(o)
    return o


def _ball(name, scale, loc, mat, segments=24):
    bpy, S = K._bpy()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=segments, ring_count=segments // 2, radius=1, location=loc)
    o = K._active()
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def _mats():
    bpy, S = K._bpy()
    return {
        "wood": K._wood("M_Furn_Walnut", "#7a4b2c", "#4f2e18"),
        "wood_light": K._wood("M_Furn_Oak", "#b07a4a", "#7d5230"),
        "brass": S.mat_metal("M_Brass_Brushed", "brass", rough=0.3),
        "chrome": S.mat_metal("M_Chrome", "silver", rough=0.12),
        "porcelain": S.mat_paint("M_Porcelain", "#e6e4df", rough=0.3, coat=0.3),
        "cream": S.mat_paint("M_Lampshade", "#f1e4c8", rough=0.7, emit=0.6, emit_color="#ffd9a0"),
        "flame": S.mat_paint("M_CandleFlame", "#ffd27a", rough=0.5, emit=3.0, emit_color="#ffcf70"),
        "candle": S.mat_paint("M_CandleWax", "#f3eadb", rough=0.5),
        "red": S.mat_paint("M_Cranberry", "cranberry", rough=0.45, coat=0.3),
        "green": S.mat_paint("M_HollyGreen", "spruce", rough=0.5),
        "dark": S.mat_paint("M_CastIron", "#1c1d21", rough=0.6, metal=0.4),
    }


def _lamp(prefix, x, y, z, m, size=1.0):
    """A small table lamp: brass base, a warm glowing shade."""
    _cyl(f"{prefix}_LampBase", 0.28 * size, 0.12, (x, y, z + 0.06), m["brass"])
    _cyl(f"{prefix}_LampStem", 0.06 * size, 0.6 * size, (x, y, z + 0.4 * size), m["brass"])
    _cyl(f"{prefix}_LampShade", 0.5 * size, 0.45 * size, (x, y, z + 0.85 * size), m["cream"], r2=0.32 * size)


def _candle(prefix, x, y, z, m, h=0.45):
    _cyl(f"{prefix}_Candle", 0.1, h, (x, y, z + h / 2), m["candle"], verts=16)
    _ball(f"{prefix}_Flame", (0.06, 0.06, 0.12), (x, y, z + h + 0.1), m["flame"], segments=12)


# ------------------------------------------------------------------ bedroom


def drawers():
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    h = 2.5
    K._box("Drawers_Body", (4.8, 2.3, h), (0, 0.15, h / 2), m["wood"], bevel=0.05)
    K._box("Drawers_Top", (5.0, 2.55, 0.12), (0, 0.15, h + 0.06), m["wood"], bevel=0.04)
    for row in range(3):
        for col in (-1, 1):
            z = 0.45 + row * 0.75
            K._box(f"Drawers_Front_{row}{col}", (2.25, 0.06, 0.62), (col * 1.18, -1.03, z), m["wood_light"], bevel=0.02)
            _ball(f"Drawers_Knob_{row}{col}", (0.08, 0.06, 0.08), (col * 1.18, -1.08, z), m["brass"], segments=10)
    doily = S.mat_paint("M_Doily", "#f5f0e6", rough=0.8)
    _cyl("Drawers_Doily", 0.6, 0.02, (-1.5, 0.4, h + 0.13), doily, verts=24)
    _lamp("Drawers", -1.5, 0.4, h + 0.12, m)
    frame = K._box("Drawers_Photo", (0.8, 0.1, 0.65), (0.35, 0.75, h + 0.45), m["brass"], bevel=0.02)
    frame.rotation_euler = (math.radians(-12), 0, math.radians(8))
    holder = _cyl("Drawers_CandleHolder", 0.2, 0.06, (1.6, 0.15, h + 0.15), m["brass"])
    holder.name = "Drawers_CandleHolder"
    _candle("Drawers", 1.6, 0.15, h + 0.18, m)


def stand():
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    h = 2.2
    K._box("Stand_Body", (2.3, 2.3, h), (0, 0.15, h / 2), m["wood"], bevel=0.05)
    K._box("Stand_Top", (2.5, 2.55, 0.1), (0, 0.15, h + 0.05), m["wood"], bevel=0.04)
    K._box("Stand_Drawer", (1.9, 0.06, 0.6), (0, -1.03, h - 0.5), m["wood_light"], bevel=0.02)
    _ball("Stand_Knob", (0.08, 0.06, 0.08), (0, -1.08, h - 0.5), m["brass"], segments=10)
    _lamp("Stand", -0.35, 0.45, h + 0.1, m, size=0.85)
    for k, (c, t) in enumerate((("#2e5b48", 0.16), ("#771528", 0.14), ("#c49a4c", 0.12))):
        b = K._box(f"Stand_Book_{k}", (0.9, 0.62, t), (0.45, -0.35, h + 0.1 + t / 2 + 0.15 * k), S.mat_paint(f"M_Book_{k}", c, rough=0.6), bevel=0.02)
        b.rotation_euler = (0, 0, math.radians(-10 + 9 * k))


# ------------------------------------------------------------------ kitchen


def table():
    """Santa's table: a red runner, a plate of cookies, a glass of milk, a candle in holly."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    h = 2.4
    top = K._box("Table_Top", (4.9, 3.9, 0.16), (0, 0, h), m["wood_light"], bevel=0.25, segments=4)
    top.name = "Table_Top"
    for x in (-2.1, 2.1):
        for y in (-1.6, 1.6):
            K._box("Table_Leg", (0.3, 0.3, h), (x, y, h / 2), m["wood"], bevel=0.04)
    runner = S.mat_paint("M_TableRunner", "cranberry", rough=0.75)
    K._box("Table_Runner", (4.95, 1.25, 0.03), (0, 0, h + 0.09), runner, bevel=0.01)
    K._box("Table_RunnerTrimN", (4.95, 0.08, 0.035), (0, 0.6, h + 0.09), S.mat_paint("M_RunnerTrim", "brass_light", rough=0.5))
    K._box("Table_RunnerTrimS", (4.95, 0.08, 0.035), (0, -0.6, h + 0.09), S.mat_paint("M_RunnerTrim", "brass_light", rough=0.5))
    # cookies on a plate (where the stock table has them: top right) and the milk below
    _cyl("Table_Plate", 0.72, 0.06, (1.35, 1.05, h + 0.12), m["porcelain"], verts=40)
    cookie = S.mat_paint("M_Cookie", "#b97a3e", rough=0.7)
    chip = S.mat_paint("M_Chip", "#3b2416", rough=0.6)
    rng = random.Random("cookies")
    for k, (x, y) in enumerate(((1.15, 1.2), (1.55, 1.15), (1.35, 0.8), (1.6, 0.85))):
        c = _cyl(f"Table_Cookie_{k}", 0.26, 0.07, (x, y, h + 0.19 + 0.05 * (k % 2)), cookie, verts=20)
        K._bpy()[1].bevel(c, 0.03)
        for j in range(3):
            a = rng.uniform(0, math.tau)
            _ball(f"Table_Chip_{k}{j}", (0.045, 0.045, 0.02), (x + math.cos(a) * 0.13, y + math.sin(a) * 0.13, h + 0.24 + 0.05 * (k % 2)), chip, segments=8)
    glass = S.mat_paint("M_GlassMilk", "#fbfaf6", rough=0.08, coat=1.0)
    _cyl("Table_Milk", 0.27, 0.6, (1.55, -0.45, h + 0.38), glass)
    # a candle in a ring of holly in the middle
    holly = m["green"]
    bpy.ops.mesh.primitive_torus_add(major_radius=0.42, minor_radius=0.12, major_segments=24, minor_segments=8, location=(-0.6, 0.0, h + 0.17))
    K._active().name = "Table_HollyRing"
    K._active().data.materials.append(holly)
    for k in range(5):
        a = k * math.tau / 5 + 0.3
        _ball(f"Table_Berry_{k}", (0.07, 0.07, 0.07), (-0.6 + math.cos(a) * 0.42, math.sin(a) * 0.42, h + 0.27), m["red"], segments=10)
    _cyl("Table_CandleRed", 0.13, 0.7, (-0.6, 0.0, h + 0.47), m["red"], verts=16)
    _ball("Table_Flame", (0.07, 0.07, 0.14), (-0.6, 0.0, h + 0.92), m["flame"], segments=12)


def table_round():
    """The round kitchen table (table_03x): a lace cloth, two mugs of cocoa and
    a plate of gingerbread men."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    h = 2.4
    _cyl("RoundTable_Top", 2.45, 0.16, (0, 0, h), m["wood_light"], verts=64)
    _cyl("RoundTable_Pedestal", 0.35, h, (0, 0, h / 2), m["wood"])
    lace = S.mat_paint("M_Lace", "#f5f0e6", rough=0.8)
    _cyl("RoundTable_Cloth", 1.5, 0.03, (0, 0, h + 0.09), lace, verts=48)
    bpy.ops.mesh.primitive_torus_add(major_radius=1.5, minor_radius=0.05, major_segments=48, minor_segments=6, location=(0, 0, h + 0.1))
    K._active().data.materials.append(m["red"])
    mug = S.mat_paint("M_Mug", "cranberry", rough=0.3, coat=0.6)
    cocoa = S.mat_paint("M_Cocoa", "#5a3420", rough=0.3)
    for k, (x, y) in enumerate(((1.0, 0.9), (-1.1, -0.8))):
        _cyl(f"RoundTable_Mug_{k}", 0.3, 0.55, (x, y, h + 0.36), mug)
        _cyl(f"RoundTable_Cocoa_{k}", 0.25, 0.02, (x, y, h + 0.62), cocoa)
        _ball(f"RoundTable_Marshmallow_{k}", (0.09, 0.09, 0.06), (x + 0.06, y - 0.04, h + 0.64), m["porcelain"], segments=8)
    _cyl("RoundTable_Plate", 0.7, 0.06, (0.1, -0.05, h + 0.12), m["porcelain"], verts=40)
    ginger = S.mat_paint("M_Gingerbread", "#a5642f", rough=0.7)
    icing = S.mat_paint("M_Icing", "#fbf7f0", rough=0.4)
    for k, (x, y, a) in enumerate(((-0.15, 0.15, 0.4), (0.35, -0.25, -0.5))):
        _ball(f"RoundTable_GingerHead_{k}", (0.16, 0.16, 0.04), (x + math.cos(a + 1.57) * 0.32, y + math.sin(a + 1.57) * 0.32, h + 0.18), ginger, segments=12)
        body = K._box(f"RoundTable_GingerBody_{k}", (0.34, 0.42, 0.06), (x, y, h + 0.18), ginger, bevel=0.08, rot_z=a)
        body.name = f"RoundTable_GingerBody_{k}"
        K._box(f"RoundTable_GingerArms_{k}", (0.62, 0.12, 0.06), (x + math.cos(a + 1.57) * 0.08, y + math.sin(a + 1.57) * 0.08, h + 0.18), ginger, bevel=0.05, rot_z=a)
        for j in (-1, 1):
            _ball(f"RoundTable_Button_{k}{j}", (0.035, 0.035, 0.02), (x + math.cos(a + 1.57) * j * 0.08, y + math.sin(a + 1.57) * j * 0.08, h + 0.22), icing, segments=8)


def oven():
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    enamel = S.mat_paint("M_Oven_Enamel", "#eef0ee", rough=0.2, coat=0.6)
    h = 2.3
    K._box("Oven_Body", (3.3, 2.6, h), (0, 0.1, h / 2), enamel, bevel=0.08)
    K._box("Oven_Backsplash", (3.3, 0.4, 0.6), (0, 1.25, h + 0.3), enamel, bevel=0.06)
    for k, x in enumerate((-1.1, -0.37, 0.37, 1.1)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.12, depth=0.12, location=(x, 1.04, h + 0.35), rotation=(math.pi / 2, 0, 0))
        K._active().name = f"Oven_Knob_{k}"
        K._active().data.materials.append(m["dark"])
    for k, (x, y) in enumerate(((-0.8, 0.45), (0.8, 0.45), (-0.8, -0.6), (0.8, -0.6))):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.38, minor_radius=0.06, major_segments=28, minor_segments=6, location=(x, y, h + 0.03))
        K._active().name = f"Oven_Burner_{k}"
        K._active().data.materials.append(m["dark"])
        for a in (0, math.pi / 2):
            g = K._box(f"Oven_Grate_{k}{a:.0f}", (0.9, 0.06, 0.05), (x, y, h + 0.06), m["dark"])
            g.rotation_euler = (0, 0, a + math.pi / 4)
    # a red pot simmering on the back-left burner
    _cyl("Oven_Pot", 0.42, 0.5, (-0.8, 0.45, h + 0.33), m["red"], verts=32)
    _cyl("Oven_PotLid", 0.4, 0.06, (-0.8, 0.45, h + 0.6), m["chrome"], verts=32)
    _ball("Oven_PotKnob", (0.07, 0.07, 0.05), (-0.8, 0.45, h + 0.66), m["dark"], segments=10)
    bar = K._box("Oven_Handle", (2.6, 0.1, 0.1), (0, -1.28, h - 0.35), m["chrome"], bevel=0.03)
    bar.name = "Oven_Handle"


def fridge():
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    enamel = S.mat_paint("M_Fridge_Enamel", "#9a1d2b", rough=0.45, coat=0.15)
    h = 4.0
    K._box("Fridge_Body", (3.2, 2.6, h), (0, 0.12, h / 2), enamel, bevel=0.38, segments=5)
    K._box("Fridge_Handle", (0.14, 0.14, 1.2), (1.2, -1.24, h - 1.1), m["chrome"], bevel=0.05)
    K._box("Fridge_Badge", (0.5, 0.04, 0.12), (0, -1.19, h - 0.5), m["chrome"], bevel=0.01)
    jar = S.mat_paint("M_CookieJar", "#f2ede4", rough=0.2, coat=0.8)
    _cyl("Fridge_CookieJar", 0.36, 0.55, (-0.7, 0.4, h + 0.27), jar)
    _cyl("Fridge_JarLid", 0.3, 0.12, (-0.7, 0.4, h + 0.6), m["brass"])
    _ball("Fridge_Orange_0", (0.2, 0.2, 0.2), (0.6, 0.55, h + 0.2), S.mat_paint("M_Orange", "#e8902a", rough=0.6), segments=14)
    _ball("Fridge_Orange_1", (0.2, 0.2, 0.2), (0.95, 0.3, h + 0.2), S.mat_paint("M_Orange", "#e8902a", rough=0.6), segments=14)


def toilet():
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    p = m["porcelain"]
    K._box("Toilet_Tank", (2.6, 0.95, 1.6), (0, 1.45, 0.8 + 0.5), p, bevel=0.15, segments=3)
    K._box("Toilet_TankLid", (2.75, 1.05, 0.14), (0, 1.45, 2.17), p, bevel=0.06)
    K._box("Toilet_Lever", (0.4, 0.08, 0.08), (-1.05, 0.95, 1.9), m["chrome"], bevel=0.02)
    bowl = _ball("Toilet_Bowl", (1.1, 1.35, 0.6), (0, -0.25, 0.6), p, segments=32)
    bowl.name = "Toilet_Bowl"
    _ball("Toilet_Lid", (1.05, 1.3, 0.08), (0, -0.25, 1.18), p, segments=32)
    _ball("Toilet_Hinge", (0.5, 0.12, 0.08), (0, 0.85, 1.2), m["chrome"], segments=12)


# ------------------------------------------------------------------ living room


def bookshelf():
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    h, w, d = 4.4, 6.9, 1.9
    wood = m["wood"]
    K._box("Shelf_Back", (w, 0.12, h), (0, d / 2 - 0.06, h / 2), wood)
    for x in (-w / 2 + 0.08, w / 2 - 0.08):
        K._box("Shelf_Side", (0.16, d, h), (x, 0, h / 2), wood, bevel=0.03)
    for z in (0.08, 1.5, 2.95, h - 0.06):
        K._box("Shelf_Board", (w, d, 0.12), (0, 0, z), wood, bevel=0.03)
    rng = random.Random("books")
    colours = ["#771528", "#2e5b48", "#22346e", "#c49a4c", "#56361f", "#b3263e", "#43237f"]
    for z0 in (0.14, 1.56, 3.01):
        x = -w / 2 + 0.25
        while x < w / 2 - 0.45:
            t = rng.uniform(0.18, 0.32)
            bh = rng.uniform(0.9, 1.25)
            b = K._box("Shelf_Book", (t, d * 0.8, bh), (x + t / 2, -0.05, z0 + bh / 2), S.mat_paint(f"M_Book_{rng.randrange(7)}", rng.choice(colours), rough=0.6))
            if rng.random() < 0.12:
                b.rotation_euler = (0, math.radians(14), 0)
            x += t + 0.03
    # on top, what you see from above: a row of books between brass bookends,
    # a little plant and a brass globe
    x = -1.6
    for k in range(11):
        t = rng.uniform(0.2, 0.3)
        bh = rng.uniform(0.85, 1.1)
        K._box(f"Shelf_TopBook_{k}", (t, 1.3, bh), (x + t / 2, 0.0, h + bh / 2), S.mat_paint(f"M_Book_{k % 7}", colours[k % 7], rough=0.6), bevel=0.02)
        x += t + 0.02
    for bx in (-1.7, x + 0.08):
        K._box("Shelf_Bookend", (0.08, 1.2, 0.9), (bx, 0.0, h + 0.45), m["brass"], bevel=0.02)
    pot = S.mat_paint("M_Terracotta", "#b5603a", rough=0.75)
    _cyl("Shelf_PlantPot", 0.32, 0.4, (-2.6, 0.1, h + 0.2), pot, r2=0.4)
    leaf = m["green"]
    for k in range(7):
        a = k * math.tau / 7
        lf = _ball(f"Shelf_Leaf_{k}", (0.45, 0.14, 0.05), (-2.6 + math.cos(a) * 0.3, 0.1 + math.sin(a) * 0.3, h + 0.5), leaf, segments=10)
        lf.rotation_euler = (0, math.radians(-20), a)
    _ball("Shelf_Globe", (0.42, 0.42, 0.42), (2.55, 0.1, h + 0.55), S.mat_paint("M_Globe", "#2b4fa3", rough=0.3, coat=0.6))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.5, minor_radius=0.03, location=(2.55, 0.1, h + 0.55), rotation=(math.radians(66), 0, 0))
    K._active().data.materials.append(m["brass"])
    _cyl("Shelf_GlobeFoot", 0.25, 0.1, (2.55, 0.1, h + 0.08), m["brass"])


def couch():
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    velvet = S.mat_paint("M_Velvet_Spruce", "#2f5d47", rough=0.85)
    velvet.node_tree.nodes["Principled BSDF"].inputs["Sheen Weight"].default_value = 0.8
    K._box("Couch_Base", (8.8, 2.8, 1.0), (0, 0, 0.5), velvet, bevel=0.15, segments=3)
    K._box("Couch_Back", (8.6, 0.8, 2.4), (0, 1.0, 1.2), velvet, bevel=0.3, segments=4)
    for x in (-4.05, 4.05):
        K._box("Couch_Arm", (0.75, 2.8, 1.7), (x, 0, 0.85), velvet, bevel=0.3, segments=4)
    for x in (-1.85, 1.85):
        K._box("Couch_Seat", (3.6, 1.95, 0.45), (x, -0.35, 1.2), velvet, bevel=0.2, segments=4)
    pillow = K._box("Couch_Pillow", (1.3, 0.45, 1.1), (-2.7, 0.45, 1.75), m["red"], bevel=0.2, segments=4)
    pillow.rotation_euler = (math.radians(-20), 0, math.radians(12))
    throw = S.mat_paint("M_KnitThrow", "#efe6d6", rough=0.95)
    t = K._box("Couch_Throw", (2.1, 2.6, 0.12), (2.6, -0.1, 1.5), throw, bevel=0.05)
    t.rotation_euler = (0, math.radians(8), math.radians(-6))


def pot():
    """A terracotta pot with a poinsettia: festive, and still a pot you can break for loot."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    clay = S.mat_paint("M_Terracotta", "#b5603a", rough=0.75)
    _cyl("Pot_Body", 1.1, 1.5, (0, 0, 0.75), clay, verts=40, r2=1.38)
    bpy.ops.mesh.primitive_torus_add(major_radius=1.36, minor_radius=0.12, major_segments=40, minor_segments=8, location=(0, 0, 1.5))
    K._active().name = "Pot_Rim"
    K._active().data.materials.append(clay)
    _cyl("Pot_Soil", 1.28, 0.05, (0, 0, 1.38), S.mat_paint("M_Soil", "#2b1d14", rough=0.95), verts=40)
    leaf = m["green"]
    red = m["red"]
    gold = S.mat_paint("M_Poinsettia_Centre", "brass_light", rough=0.4, emit=0.3, emit_color="brass_light")
    for k in range(8):
        a = k * math.tau / 8 + 0.2
        lf = _ball(f"Pot_Leaf_{k}", (0.72, 0.26, 0.06), (math.cos(a) * 0.62, math.sin(a) * 0.62, 1.62), leaf, segments=12)
        lf.rotation_euler = (0, math.radians(-12), a)
    for k in range(7):
        a = k * math.tau / 7
        br = _ball(f"Pot_Bract_{k}", (0.55, 0.2, 0.05), (math.cos(a) * 0.42, math.sin(a) * 0.42, 1.82), red, segments=12)
        br.rotation_euler = (0, math.radians(-15), a)
    for k in range(5):
        a = k * math.tau / 5 + 0.4
        _ball(f"Pot_Bud_{k}", (0.06, 0.06, 0.06), (math.cos(a) * 0.08, math.sin(a) * 0.08, 1.95), gold, segments=8)


def tree_indoor():
    """The living-room Christmas tree: no snow, ornaments and lights, a red tree
    skirt and presents peeking out from under the branches."""
    bpy, S = K._bpy()
    import pines as P

    _indoor()
    P.pine("PineIndoor", 6, size=0.78, tiers=5, snow=0.0, shapes=("narrow", "wide"), caps=False)
    P.ornaments("PineIndoor", 6, size=0.78, tiers=5, count=20, lights=40)
    skirt = S.mat_paint("M_TreeSkirt", "cranberry", rough=0.8)
    _cyl("PineIndoor_Skirt", 2.6, 0.06, (0, 0, 0.04), skirt, verts=48)
    bpy.ops.mesh.primitive_torus_add(major_radius=2.6, minor_radius=0.09, major_segments=48, minor_segments=8, location=(0, 0, 0.06))
    K._active().name = "PineIndoor_SkirtTrim"
    K._active().data.materials.append(S.mat_paint("M_SkirtTrim", "#f5f0e6", rough=0.8))
    papers = [("#2b4fa3", "brass_light"), ("cranberry", "#f5f0e6"), ("spruce", "brass_light"), ("#c49a4c", "cranberry")]
    for k, (a, (paper, band)) in enumerate(zip((0.6, 2.2, 3.7, 5.1), papers)):
        r = 3.3
        x, y = math.cos(a) * r, math.sin(a) * r
        s = 0.9 + 0.2 * (k % 2)
        box = K._box(f"PineIndoor_Present_{k}", (s, s, 0.8), (x, y, 0.4), S.mat_paint(f"M_Present_{k}", paper, rough=0.45), bevel=0.04)
        box.rotation_euler = (0, 0, a)
        rib = S.mat_paint(f"M_PresentRibbon_{k}", band, rough=0.35, coat=0.4)
        for rot in (0, math.pi / 2):
            rb = K._box(f"PineIndoor_Ribbon_{k}", (s + 0.03, 0.16, 0.83), (x, y, 0.4), rib)
            rb.rotation_euler = (0, 0, a + rot)


def woodpile():
    """Split logs stacked three rows high, the ends staggered."""
    bpy, S = K._bpy()
    _indoor()

    bark = K._wood("M_LogBark", "#6a4630", "#3a2416", grain_scale=4.0)
    end = S.mat_paint("M_LogEnd", "#c79a64", rough=0.8)
    rng = random.Random("woodpile")
    for row, (n, z) in enumerate(((4, 0.42), (3, 1.15), (2, 1.85))):
        for k in range(n):
            y = (k - (n - 1) / 2) * 0.82
            r = rng.uniform(0.36, 0.42)
            bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=r, depth=5.6 + rng.uniform(-0.4, 0.4), location=(rng.uniform(-0.25, 0.25), y, z), rotation=(0, math.pi / 2, 0))
            log = K._active()
            log.name = f"Woodpile_Log_{row}{k}"
            log.data.materials.append(bark)
            log.data.materials.append(end)
            for poly in log.data.polygons:
                if abs(poly.normal.z) > 0.9:  # the cut ends (the cylinder axis is local Z)
                    poly.material_index = 1



# name: (builder, canvas size in units, band cuts in units, final pixels per unit)
# ------------------------------------------------------------------ police station and bank
# (round 10) Where two stock variants differ in loot, the 3D ones keep the cue:
# the gold padlock (police loot), the taped package in the cell toilet, the
# brass deposit wall.


def _locker(lock_color):
    """A bank of three steel police lockers, louvred doors, a padlock on the left
    that hangs out in front, big enough to see from above (its colour tells the loot)."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    steel = S.mat_paint("M_Locker_Steel", "#958c76", rough=0.5)
    seam = S.mat_paint("M_Locker_Seam", "#4a463e", rough=0.6)
    h, y0, y1 = 3.0, -0.45, 0.75
    K._box("Locker_Back", (3.0, y1 - y0, h - 0.3), (0, (y0 + y1) / 2, (h - 0.3) / 2), seam)
    for k, x in enumerate((-1.0, 0.0, 1.0)):
        K._box(f"Locker_Unit_{k}", (0.95, y1 - y0 - 0.04, h - 0.02), (x, (y0 + y1) / 2, h / 2), steel, bevel=0.04)
        for j in range(3):
            K._box(f"Locker_Vent_{k}_{j}", (0.07, 0.62, 0.03), (x + 0.18 + j * 0.13, 0.2, h + 0.005), seam)
        K._box(f"Locker_Handle_{k}", (0.1, 0.16, 0.5), (x + 0.3, y0 - 0.06, h - 0.45), m["chrome"], bevel=0.02)
    lock = S.mat_metal(f"M_Padlock_{lock_color}", lock_color, rough=0.22)
    px, py, pz = -1.15, y0 - 0.3, h - 0.55
    bpy.ops.mesh.primitive_torus_add(major_radius=0.17, minor_radius=0.05, location=(px, py + 0.12, pz + 0.22))
    K._active().name = "Locker_Shackle"
    K._active().data.materials.append(m["chrome"])
    K._box("Locker_Hasp", (0.14, 0.34, 0.1), (px, y0 - 0.1, pz + 0.22), m["chrome"], bevel=0.02)
    K._box("Locker_Padlock", (0.5, 0.26, 0.46), (px, py, pz), lock, bevel=0.07)
    _ball("Locker_PadlockFace", (0.25, 0.14, 0.24), (px, py, pz + 0.1), lock, segments=18)


def locker():
    _locker("#9aa1ab")


def locker_gold():
    _locker("#e3b341")


def _toilet_steel(stash):
    """A prison-cell toilet in brushed steel: one piece, no lid, a push button."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    steel = S.mat_metal("M_CellSteel", "#b9bec6", rough=0.35)
    water = S.mat_paint("M_ToiletWater", "#8fb6c7", rough=0.05, coat=0.8)
    K._box("CellToilet_Back", (2.4, 1.0, 1.7), (0, 1.0, 0.85), steel, bevel=0.12, segments=3)
    _cyl("CellToilet_Button", 0.14, 0.08, (0.7, 1.0, 1.73), m["chrome"], verts=20)
    bowl = _ball("CellToilet_Bowl", (1.05, 1.25, 0.55), (0, -0.05, 0.5), steel, segments=32)
    bowl.name = "CellToilet_Bowl"
    bpy.ops.mesh.primitive_torus_add(major_radius=1.0, minor_radius=0.12, major_segments=40, minor_segments=10, location=(0, -0.05, 1.0))
    rim = K._active()
    rim.name = "CellToilet_Rim"
    rim.scale = (1.0, 1.2, 1.0)
    rim.data.materials.append(steel)
    S.shade_smooth(rim)
    _ball("CellToilet_Water", (0.62, 0.78, 0.04), (0, -0.12, 0.92), water, segments=28)
    if stash:
        # someone's stash: a package in brown tape, half in the water
        tape = S.mat_paint("M_StashTape", "#8a5a2b", rough=0.45, coat=0.4)
        pk = K._box("CellToilet_Stash", (0.55, 0.36, 0.22), (0.12, -0.2, 0.98), tape, bevel=0.06)
        pk.rotation_euler = (0, 0, math.radians(28))
        band = K._box("CellToilet_StashBand", (0.1, 0.38, 0.24), (0.12, -0.2, 0.98), S.mat_paint("M_StashBand", "#d9c9a4", rough=0.6))
        band.rotation_euler = (0, 0, math.radians(28))


def toilet_steel():
    _toilet_steel(False)


def toilet_stash():
    _toilet_steel(True)


def vending():
    """A soda machine: a blue cabinet with a window on top full of cans lying in
    rows (their colours show from above), the coin panel and the delivery flap."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    blue = S.mat_paint("M_Vend_Blue", "#1f47c4", rough=0.35, coat=0.5)
    trim = S.mat_paint("M_Vend_Trim", "#e9edf2", rough=0.4)
    back = S.mat_paint("M_Vend_Back", "#dfe9ff", rough=0.5, emit=0.8, emit_color="#cfe3ff")
    h, y0, y1 = 3.3, -1.1, 1.4
    lo = h - 0.5
    K._box("Vend_Body", (3.4, y1 - y0, lo), (0, (y0 + y1) / 2, lo / 2), blue, bevel=0.08)
    # the window: an open top round a lit back panel, cans lying in rows on it
    for e, (x0, x1, yy0, yy1) in enumerate(((-1.7, 1.7, 1.1, 1.4), (-1.7, 1.7, y0, -0.8), (1.45, 1.7, -0.8, 1.1), (-1.7, -1.45, -0.8, 1.1))):
        K._box(f"Vend_Rim_{e}", (x1 - x0, yy1 - yy0, 0.5), ((x0 + x1) / 2, (yy0 + yy1) / 2, lo + 0.25), blue, bevel=0.04)
    K._box("Vend_Lightbox", (2.9, 1.9, 0.05), (0, 0.15, lo + 0.02), back)
    for e, (x, y, sx, sy) in enumerate(((0, 1.15, 3.1, 0.2), (0, -0.85, 3.1, 0.2), (1.5, 0.15, 0.2, 2.2), (-1.5, 0.15, 0.2, 2.2))):
        K._box(f"Vend_Frame_{e}", (sx, sy, 0.14), (x, y, h + 0.04), trim, bevel=0.03)
    cans = ["#d6202f", "#1d9a4a", "#f2b705", "#5a2ca0", "#ff6a13", "#16a3d9"]
    for r in range(4):
        col = cans[r % len(cans)]
        mat = S.mat_paint(f"M_Can_{col}", col, rough=0.3, metal=0.4, coat=0.6)
        for c in range(3):
            x = -0.95 + c * 0.95
            y = -0.5 + r * 0.45
            o = _cyl(f"Vend_Can_{r}_{c}", 0.19, 0.78, (x, y, h - 0.2), mat, verts=24)
            o.rotation_euler = (0, math.pi / 2, 0)
            for e in (-1, 1):
                cap = _cyl(f"Vend_CanEnd_{r}_{c}_{e}", 0.18, 0.03, (x + e * 0.39, y, h - 0.2), m["chrome"], verts=24)
                cap.rotation_euler = (0, math.pi / 2, 0)
    K._box("Vend_Flap", (2.0, 0.08, 0.5), (0, y0 - 0.02, 0.55), m["dark"], bevel=0.03)
    K._box("Vend_CoinPanel", (0.5, 0.08, 0.8), (1.25, y0 - 0.02, 2.2), m["chrome"], bevel=0.02)


def console(used=False):
    """The cell-block control console: two glowing monitors, a keypad, a slider,
    a speaker grille and the big red button that opens the cells (dark once
    it has been pressed)."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    body = S.mat_paint("M_Console_Body", "#4a4f57", rough=0.5, metal=0.3)
    panel = S.mat_paint("M_Console_Panel", "#2a2e34", rough=0.6)
    screen = S.mat_paint("M_Console_Screen", "#1c3a3a", rough=0.2, emit=1.6, emit_color="#3fe0c8")
    red = (S.mat_paint("M_Console_RedOff", "#4a2a2a", rough=0.4, coat=0.4) if used
           else S.mat_paint("M_Console_Red", "#e01b24", rough=0.3, coat=0.6, emit=0.4, emit_color="#ff3030"))
    h = 1.6
    K._box("Console_Body", (4.5, 3.3, h), (0, 0, h / 2), body, bevel=0.08)
    K._box("Console_Deck", (4.2, 1.6, 0.06), (0, -0.7, h + 0.02), panel)
    K._box("Console_Hood", (4.2, 1.25, 0.6), (0, 0.95, h + 0.3), body, bevel=0.06)
    for k, x in enumerate((-0.6, 0.85)):
        K._box(f"Console_Monitor_{k}", (1.3, 1.0, 0.05), (x, 0.95, h + 0.62), screen)
        # a little star of a crack on each, like the stock drawing's
        for a in range(3):
            g = K._box(f"Console_Glint_{k}_{a}", (0.5, 0.03, 0.01), (x, 0.95, h + 0.65), S.mat_paint("M_Console_Glint", "#bff7ef", rough=0.3, emit=2.0, emit_color="#bff7ef"))
            g.rotation_euler = (0, 0, a * math.pi / 3)
    for r in range(2):
        for c in range(2):
            K._box(f"Console_Key_{r}{c}", (0.32, 0.32, 0.08), (-1.75 + c * 0.38, 1.05 - r * 0.38, h + 0.64), panel, bevel=0.02)
    _cyl("Console_RedButton", 0.32, 0.22, (0.35, -0.7, h + 0.13), red, verts=32)
    _cyl("Console_RedRing", 0.42, 0.06, (0.35, -0.7, h + 0.05), m["chrome"], verts=32)
    K._box("Console_SliderTrack", (0.12, 1.1, 0.04), (-1.1, -0.7, h + 0.06), m["dark"])
    K._box("Console_Slider", (0.32, 0.18, 0.18), (-1.1, -0.85, h + 0.14), m["dark"], bevel=0.03)
    for j in range(6):
        K._box(f"Console_Grille_{j}", (0.7, 0.05, 0.02), (1.45, -0.35 - j * 0.12, h + 0.06), m["dark"])
    for x in (1.25, 1.65):
        _cyl(f"Console_Knob_{x:.2f}", 0.13, 0.14, (x, -1.25, h + 0.1), m["dark"], verts=16)


def crate_police():
    """The police equipment case: an olive steel box with four ribs, on a wooden skid."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    olive = S.mat_paint("M_PoliceCase", "#5c7a5c", rough=0.5, metal=0.25)
    rib = S.mat_paint("M_PoliceCaseRib", "#8fb08f", rough=0.45, metal=0.25)
    skid = K._wood("M_PoliceSkid", "#7a4b23", "#4b2c12")
    K._box("PoliceCase_Skid", (4.6, 2.3, 0.35), (0, 0, 0.18), skid, bevel=0.03)
    K._box("PoliceCase_Box", (4.0, 1.8, 1.4), (0, 0, 0.35 + 0.7), olive, bevel=0.18, segments=3)
    for k, x in enumerate((-1.2, -0.4, 0.4, 1.2)):
        K._box(f"PoliceCase_Rib_{k}", (0.16, 1.2, 0.12), (x, 0, 1.79), rib, bevel=0.05)
    for x in (-1.75, 1.75):
        K._box(f"PoliceCase_Latch_{x:+.0f}", (0.3, 0.1, 0.3), (x, -0.92, 1.3), m["chrome"], bevel=0.02)


def extinguisher():
    """A red fire extinguisher standing beside its wall cabinet."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    red = S.mat_paint("M_Ext_Red", "#d4171f", rough=0.3, coat=0.7)
    dark_red = S.mat_paint("M_Ext_Cabinet", "#6b1015", rough=0.5)
    K._box("Ext_Cabinet", (1.0, 1.4, 2.6), (-0.72, 0.1, 1.3), dark_red, bevel=0.05)
    K._box("Ext_CabinetGlass", (0.82, 1.2, 0.04), (-0.72, 0.1, 2.62), S.mat_paint("M_Ext_Glass", "#f0d6d6", rough=0.1, coat=1.0))
    _cyl("Ext_Body", 0.55, 2.0, (0.35, 0, 1.0), red, verts=36)
    _ball("Ext_Shoulder", (0.55, 0.55, 0.3), (0.35, 0, 2.0), red, segments=28)
    _cyl("Ext_Valve", 0.18, 0.35, (0.35, 0, 2.38), m["chrome"], verts=20)
    K._box("Ext_Lever", (0.9, 0.14, 0.1), (0.62, 0, 2.55), m["dark"], bevel=0.03)
    K._box("Ext_Grip", (0.8, 0.14, 0.1), (0.58, 0, 2.42), m["dark"], bevel=0.03)
    _ball("Ext_Gauge", (0.12, 0.12, 0.05), (0.35, -0.2, 2.45), S.mat_paint("M_Ext_Gauge", "#f4f4f4", rough=0.3), segments=14)
    hose = K._box("Ext_Hose", (0.12, 0.9, 0.12), (0.05, -0.35, 1.6), m["dark"], bevel=0.05)
    hose.rotation_euler = (0, 0, math.radians(-25))


def sandbags():
    """A sandbag wall: two courses of plump burlap bags, ties at the ends, snow on top."""
    bpy, S = K._bpy()
    _indoor()
    burlap = K._wood("M_Burlap", "#b88a50", "#7a5730", grain_scale=9.0)
    tie = S.mat_paint("M_BurlapTie", "#5e4020", rough=0.8)
    rng = random.Random("sandbags")
    tex = bpy.data.textures.get("T_Sandbag") or bpy.data.textures.new("T_Sandbag", "CLOUDS")
    tex.noise_scale = 0.35
    def bag(name, x, y, z, rot):
        o = K._box(name, (1.5, 1.08, 0.56), (x, y, z), burlap, bevel=0.24, segments=4, rot_z=rot)
        d = o.modifiers.new("Lumpy", "DISPLACE")
        d.texture = tex
        d.strength = 0.07
        S.shade_smooth(o)
        for e in (-1, 1):
            _ball(f"{name}_Tie{e}", (0.12, 0.2, 0.14), (x + math.cos(rot) * 0.78 * e, y + math.sin(rot) * 0.78 * e, z), tie, segments=10)
    for row, y in enumerate((-0.62, 0.62)):
        for k in range(4):
            bag(f"Sandbag_Low_{row}_{k}", -2.35 + k * 1.56 + (0.3 if row else 0), y, 0.3, rng.uniform(-0.06, 0.06))
    for k in range(3):
        bag(f"Sandbag_High_{k}", -1.55 + k * 1.56 + 0.15, rng.uniform(-0.1, 0.1), 0.85, rng.uniform(-0.06, 0.06))
    K._snow_pile("Sandbag_Snow", (-0.7, 0.1, 1.15), 0.7, 0.4, 0.12, 3)
    K._snow_pile("Sandbag_Snow2", (1.5, -0.12, 1.13), 0.42, 0.3, 0.1, 4)


def _deposit(brass):
    """A wall of safe-deposit boxes: rows of small numbered doors with keyholes,
    and the big combination dial; the brass wall is the one worth opening."""
    bpy, S = K._bpy()
    _indoor()
    m = _mats()
    face = S.mat_metal("M_Deposit_Brass", "#c79a3a", rough=0.28) if brass else S.mat_metal("M_Deposit_Steel", "#8a9099", rough=0.32)
    frame = S.mat_paint("M_Deposit_Frame", "#3a3d43", rough=0.5, metal=0.4)
    h, y0, y1 = 1.6, -0.85, 1.15
    K._box("Deposit_Cabinet", (5.0, y1 - y0, h), (0, (y0 + y1) / 2, h / 2), frame, bevel=0.05)
    cols, rows = 8, 3
    for r in range(rows):
        for c in range(cols):
            x = -2.1 + c * 0.6
            y = -0.45 + r * 0.55
            if c >= 6 and r <= 1:
                continue  # room for the dial
            K._box(f"Deposit_Door_{r}_{c}", (0.52, 0.47, 0.06), (x, y, h + 0.02), face, bevel=0.015)
            _cyl(f"Deposit_Key_{r}_{c}", 0.05, 0.03, (x + 0.15, y, h + 0.06), m["dark"], verts=10)
    dials = [(1.8, -0.17)] if not brass else [(1.55, -0.17), (2.05, -0.17)]
    for k, (x, y) in enumerate(dials):
        _cyl(f"Deposit_Dial_{k}", 0.26 if not brass else 0.2, 0.12, (x, y, h + 0.07), m["chrome"], verts=32)
        _cyl(f"Deposit_DialHub_{k}", 0.1, 0.08, (x, y, h + 0.17), m["dark"], verts=16)


def deposit():
    _deposit(False)


def deposit_gold():
    _deposit(True)


def gold_crate():
    """The vault's crate of gold: a low wooden crate packed with ingots, a few
    stacked crosswise on top."""
    bpy, S = K._bpy()
    _indoor()
    import bmesh

    import lib3d as L

    gold = S.mat_metal("M_GoldBar", "#f2b62c", rough=0.18)
    wood = K._wood("M_GoldCrate", "#8a5a2c", "#56361a")
    s, h, t = 3.9, 0.8, 0.22
    K._box("GoldCrate_Floor", (s, s, 0.2), (0, 0, 0.1), wood)
    for i, (x, y, sx, sy) in enumerate(((0, s / 2 - t / 2, s, t), (0, -s / 2 + t / 2, s, t), (s / 2 - t / 2, 0, t, s - 2 * t), (-s / 2 + t / 2, 0, t, s - 2 * t))):
        K._box(f"GoldCrate_Wall_{i}", (sx, sy, h), (x, y, h / 2), wood, bevel=0.03)
    def ingot(name, x, y, z, rot):
        # a trapezoid bar: wider at the base
        bm = bmesh.new()
        lx, ly, lz, top = 0.42, 0.17, 0.2, 0.75
        pts = [(-lx, -ly, 0), (lx, -ly, 0), (lx, ly, 0), (-lx, ly, 0), (-lx * top, -ly * top, lz), (lx * top, -ly * top, lz), (lx * top, ly * top, lz), (-lx * top, ly * top, lz)]
        v = [bm.verts.new(p) for p in pts]
        for f in ((0, 1, 2, 3), (4, 7, 6, 5), (0, 4, 5, 1), (1, 5, 6, 2), (2, 6, 7, 3), (3, 7, 4, 0)):
            bm.faces.new([v[i] for i in f])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        o = L.new_object(name, bm, gold)
        o.location = (x, y, z)
        o.rotation_euler = (0, 0, rot)
        S.bevel(o, 0.02)
        return o
    k = 0
    for r in range(8):
        for c in range(3):
            ingot(f"GoldCrate_Bar_{k}", -1.05 + c * 1.05, -1.48 + r * 0.42, 0.2, 0.0)
            k += 1
    for j, (x, y) in enumerate(((-0.5, -0.8), (0.55, -0.8), (-0.5, 0.1), (0.55, 0.1), (0.0, 0.95))):
        ingot(f"GoldCrate_Top_{j}", x, y, 0.42, math.pi / 2)


FURNITURE_ASSETS = {
    "furn-drawers": (drawers, 8, [0, 1.6, 99], 32),
    "furn-stand": (stand, 6, [0, 1.4, 99], 32),
    "furn-table": (table, 8, [0, 99], 32),
    "furn-table-round": (table_round, 7, [0, 99], 32),
    "furn-toilet": (toilet, 6, [0, 1.2, 99], 32),
    "furn-oven": (oven, 6, [0, 1.5, 99], 32),
    "furn-fridge": (fridge, 7, [0, 2.0, 99], 32),
    "furn-bookshelf": (bookshelf, 10, [0, 2.2, 99], 32),
    "furn-couch": (couch, 12, [0, 1.2, 99], 32),
    "furn-pot": (pot, 5, [0, 1.0, 99], 32),
    "furn-tree-indoor": (tree_indoor, 12, [0, 1.6, 2.6, 3.5, 4.4, 99], 32),
    "furn-woodpile": (woodpile, 9, [0, 1.2, 99], 32),
    "furn-locker": (locker, 4.5, [0, 1.6, 99], 32),
    "furn-locker-gold": (locker_gold, 4.5, [0, 1.6, 99], 32),
    "furn-toilet-steel": (toilet_steel, 4, [0, 1.0, 99], 32),
    "furn-toilet-stash": (toilet_stash, 4, [0, 1.0, 99], 32),
    "furn-vending": (vending, 5, [0, 1.8, 99], 32),
    "furn-console": (console, 6, [0, 1.2, 99], 32),
    "furn-console-used": (lambda: console(used=True), 6, [0, 1.2, 99], 32),
    "furn-crate-police": (crate_police, 6, [0, 99], 32),
    "furn-extinguisher": (extinguisher, 4, [0, 1.3, 99], 32),
    "furn-sandbags": (sandbags, 9, [0, 99], 32),
    "furn-deposit": (deposit, 6, [0, 99], 32),
    "furn-deposit-gold": (deposit_gold, 6, [0, 99], 32),
    "furn-gold-crate": (gold_crate, 5, [0, 99], 32),
}
