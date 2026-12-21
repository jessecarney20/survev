"""
Small Prismfall props, rebuilt in 3D to replace their old flat drawings. Each
keeps its collision from prismfallObstacleDefs.ts exactly:

- span-post     Glasswater Bridge end posts (circle r 0.95): timber, brass cap, amethyst lantern
- fence         village fence (7.4 x 0.8): snowy pickets and rails
- cutblock      quarry cut block (3 x 2.4): stone with exposed cyan crystal veins
- orrery-core   the orrery's centre (circle r 2.5): a brass armillary sphere round a glowing amethyst
- orrery-post   orrery lamp posts (circle r 0.7): brass with a crystal lamp
- candy-arch    the arch over the paths (drawn above players): candy stripes, a holly bow, snow
"""

import math
import random


def _bpy():
    import bpy

    import style as S

    return bpy, S


def _paint_gem(bpy, o, mats, key):
    from mathutils import Vector

    for m in mats:
        o.data.materials.append(m)
    bpy.context.view_layer.update()
    mw = o.matrix_world.to_3x3()
    normals = [(mw @ p.normal).normalized() for p in o.data.polygons]
    kv = Vector(key).normalized()
    best = max(range(len(normals)), key=lambda i: normals[i].dot(kv))
    for i, p in enumerate(o.data.polygons):
        p.material_index = 2 if i == best else (1 if normals[i].z > 0.3 else 0)


def _gem(bpy, S, name, loc, radius, height, sides, mats, rot=(0, 0, 0)):
    bpy.ops.mesh.primitive_cone_add(vertices=sides, radius1=radius, radius2=radius * 0.15, depth=height, location=loc, rotation=rot)
    g = bpy.context.active_object
    g.name = name
    S.shade_flat(g)
    _paint_gem(bpy, g, mats, (-0.5, 0.5, 0.7))
    return g


def span_post():
    bpy, S = _bpy()
    wood = S.mat_paint("M_Wood_Dark", "wood_dark", rough=0.8)
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 1.0))
    p = bpy.context.active_object
    p.name = "SpanPost_Timber"
    p.scale = (1.5, 1.5, 2.0)
    p.data.materials.append(wood)
    S.bevel(p, 0.1, segments=2)
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.95, depth=0.3, location=(0, 0, 2.15))
    cap = bpy.context.active_object
    cap.name = "SpanPost_BrassCap"
    cap.data.materials.append(brass)
    S.bevel(cap, 0.05)
    mats = (S.mat_flat("M_Amethyst_Dark", "amethyst_dark"), S.mat_flat("M_Amethyst_Sat", "amethyst"), S.mat_flat("M_Amethyst_Cut", "amethyst_light", 1.2))
    _gem(bpy, S, "SpanPost_Lantern", (0, 0, 2.9), 0.55, 1.3, 6, mats)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1, location=(0.5, -0.45, 0.05))
    d = bpy.context.active_object
    d.name = "SpanPost_Drift"
    d.scale = (1.1, 0.9, 0.35)
    d.data.materials.append(snow)
    S.shade_smooth(d)
    light = bpy.data.lights.new("L_SpanPost", "POINT")
    light.energy = 60
    light.color = S.rgb("amethyst_light")
    lo = bpy.data.objects.new("L_SpanPost", light)
    lo.location = (0, 0, 3.0)
    bpy.context.scene.collection.objects.link(lo)


def fence():
    bpy, S = _bpy()
    rng = random.Random("fence")
    wood = S.mat_paint("M_Fence_Wood", "#8a5c3a", rough=0.8)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    for y in (-0.18, 0.18):
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, y, 0.75 if y > 0 else 0.45))
        r = bpy.context.active_object
        r.name = f"Fence_Rail_{'N' if y > 0 else 'S'}"
        r.scale = (7.2, 0.14, 0.18)
        r.data.materials.append(wood)
        S.bevel(r, 0.03)
    for k in range(10):
        x = -3.3 + k * 0.733
        h = 1.15 + rng.uniform(-0.06, 0.06)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(x, 0, h / 2))
        p = bpy.context.active_object
        p.name = f"Fence_Picket_{k:02d}"
        p.scale = (0.34, 0.2, h)
        p.data.materials.append(wood)
        S.bevel(p, 0.04)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1, location=(x, 0, h + 0.03))
        c = bpy.context.active_object
        c.name = f"Fence_PicketSnow_{k:02d}"
        c.scale = (0.24, 0.16, 0.1)
        c.data.materials.append(snow)
        S.shade_smooth(c)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0.18, 0.86))
    s = bpy.context.active_object
    s.name = "Fence_RailSnow"
    s.scale = (7.0, 0.2, 0.07)
    s.data.materials.append(snow)
    S.bevel(s, 0.03)


def cutblock():
    bpy, S = _bpy()
    rng = random.Random("cutblock")
    stone = S.mat_paint("M_Cut_Stone", "#9fb2bf", rough=0.7)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0.06, 0.25, 0.8))
    b = bpy.context.active_object
    b.name = "Cutblock_Stone"
    b.scale = (3.0, 2.4, 1.6)
    b.data.materials.append(stone)
    S.bevel(b, 0.06, segments=1)
    mats = (S.mat_flat("M_QuarryCut_Dark", "cyan_deep"), S.mat_flat("M_QuarryCut_Saturated", "cyan"), S.mat_flat("M_QuarryCut_Bright", "cyan_bright", 1.1))
    for k in range(4):
        x = rng.uniform(-1.1, 1.1)
        y = rng.uniform(-0.6, 1.1)
        _gem(bpy, S, f"Cutblock_Vein_{k}", (x, y, 1.6), rng.uniform(0.25, 0.4), rng.uniform(0.5, 0.9), rng.choice((4, 5)), mats, rot=(rng.uniform(-0.4, 0.4), rng.uniform(-0.4, 0.4), rng.uniform(0, 3)))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1, location=(-0.9, 0.95, 1.6))
    s = bpy.context.active_object
    s.name = "Cutblock_Snow"
    s.scale = (0.55, 0.32, 0.08)
    s.data.materials.append(snow)
    S.shade_smooth(s)


def orrery_core():
    bpy, S = _bpy()
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    stone = S.mat_paint("M_Orrery_Plinth", "#2a2f45", rough=0.5, coat=0.4)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=2.45, depth=0.8, location=(0, 0, 0.4))
    p = bpy.context.active_object
    p.name = "Orrery_Plinth"
    p.data.materials.append(stone)
    S.bevel(p, 0.08)
    S.shade_flat(p)
    bpy.ops.mesh.primitive_torus_add(major_radius=2.25, minor_radius=0.09, major_segments=96, minor_segments=8, location=(0, 0, 0.82))
    rim = bpy.context.active_object
    rim.name = "Orrery_PlinthBrass"
    rim.data.materials.append(brass)
    mats = (S.mat_flat("M_Amethyst_Dark", "amethyst_dark"), S.mat_flat("M_Amethyst_Sat", "amethyst"), S.mat_flat("M_Amethyst_Cut", "amethyst_light", 1.3))
    _gem(bpy, S, "Orrery_Crystal", (0, 0, 2.0), 0.85, 2.2, 6, mats)
    for k, (tilt, spin) in enumerate(((65, 0), (65, 90), (80, 45))):
        bpy.ops.mesh.primitive_torus_add(major_radius=1.85, minor_radius=0.07, major_segments=96, minor_segments=8, location=(0, 0, 1.9), rotation=(math.radians(tilt), 0, math.radians(spin)))
        r = bpy.context.active_object
        r.name = f"Orrery_ArmillaryRing_{k + 1}"
        r.data.materials.append(brass)
    light = bpy.data.lights.new("L_OrreryCore", "POINT")
    light.energy = 140
    light.color = S.rgb("amethyst_light")
    lo = bpy.data.objects.new("L_OrreryCore", light)
    lo.location = (0, 0, 2.4)
    bpy.context.scene.collection.objects.link(lo)


def orrery_post():
    bpy, S = _bpy()
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    dark = S.mat_paint("M_Iron_Dark", "charcoal", rough=0.5, metal=0.5)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.66, depth=0.3, location=(0, 0, 0.15))
    base = bpy.context.active_object
    base.name = "OrreryPost_Base"
    base.data.materials.append(dark)
    S.bevel(base, 0.05)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.18, depth=2.6, location=(0, 0, 1.6))
    pole = bpy.context.active_object
    pole.name = "OrreryPost_Pole"
    pole.data.materials.append(brass)
    mats = (S.mat_flat("M_Cyan_Dark", "cyan_deep"), S.mat_flat("M_Cyan_Sat", "cyan"), S.mat_flat("M_Cyan_Cut", "cyan_bright", 1.2))
    _gem(bpy, S, "OrreryPost_Lamp", (0, 0, 3.2), 0.4, 0.9, 6, mats)


def candy_arch(vertical=False):
    """The arch is seen from straight above: a striped bar across the path between two
    posts 15.4 apart, with a holly bow in the middle and snow along its top."""
    bpy, S = _bpy()
    stripes = S.mat_paint("M_CandyRed", "cranberry", rough=0.3, coat=0.6)
    white = S.mat_paint("M_CandyWhite", "#f6f1e7", rough=0.3, coat=0.6)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    holly = S.mat_paint("M_Holly", "spruce", rough=0.5, coat=0.3)
    berry = S.mat_paint("M_HollyBerry", "cranberry", rough=0.2, coat=1.0)
    n = 22
    for k in range(n):
        t = -1 + 2 * (k + 0.5) / n
        x = t * 7.7
        z = 3.6 + 1.6 * (1 - t * t)
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.45, depth=15.4 / n * 1.04, location=(x, 0, z), rotation=(0, math.radians(90), 0))
        seg = bpy.context.active_object
        seg.name = f"Arch_Segment_{k:02d}"
        seg.rotation_euler = (0, math.radians(90) - math.atan(-2 * 1.6 * t / 7.7), 0)
        seg.data.materials.append(stripes if k % 2 == 0 else white)
        S.shade_smooth(seg)
        if k % 3 == 1:
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1, location=(x, 0, z + 0.38))
            s = bpy.context.active_object
            s.name = f"Arch_Snow_{k:02d}"
            s.scale = (0.5, 0.36, 0.14)
            s.data.materials.append(snow)
            S.shade_smooth(s)
    for side in (-1, 1):
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.62, depth=4.2, location=(side * 7.7, 0, 2.1))
        p = bpy.context.active_object
        p.name = f"Arch_Post_{'W' if side < 0 else 'E'}"
        p.data.materials.append(white)
        bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.66, depth=0.5, location=(side * 7.7, 0, 3.9))
        b = bpy.context.active_object
        b.name = f"Arch_PostBand_{'W' if side < 0 else 'E'}"
        b.data.materials.append(stripes)
    for k, (dx, dy) in enumerate(((-0.6, 0.3), (0.6, 0.3), (-0.5, -0.35), (0.5, -0.35))):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=1, location=(dx, dy, 5.4))
        leaf = bpy.context.active_object
        leaf.name = f"Arch_HollyLeaf_{k}"
        leaf.scale = (0.7, 0.35, 0.12)
        leaf.rotation_euler = (0, 0, math.atan2(dy, dx))
        leaf.data.materials.append(holly)
    for k, (dx, dy) in enumerate(((0, 0.1), (0.22, -0.12), (-0.22, -0.12))):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.2, location=(dx, dy, 5.55))
        bb = bpy.context.active_object
        bb.name = f"Arch_Berry_{k}"
        bb.data.materials.append(berry)
    if vertical:
        for o in list(bpy.context.scene.objects):
            if o.type == "MESH" and o.name.startswith("Arch_"):
                o.location = (-o.location.y, o.location.x, o.location.z)
                o.rotation_euler.z += math.pi / 2


# name: (builder, canvas size in units, band cuts in units, final pixels per unit)
PROP_ASSETS = {
    "span-post": (span_post, 5, [0, 1.4, 99], 32),
    "fence": (fence, 9, [0, 99], 32),
    "cutblock": (cutblock, 5, [0, 99], 32),
    "orrery-core": (orrery_core, 7, [0, 1.2, 2.4, 99], 32),
    "orrery-post": (orrery_post, 3, [0, 1.6, 99], 32),
}
# drawn above players as a building ceiling: (builder, canvas (w, h), centre, pixels per unit)
PROP_PICTURES = {
    "candy-arch": (lambda: candy_arch(False), (19, 5), (0, 0), 32),
    "candy-arch-v": (lambda: candy_arch(True), (5, 19), (0, 0), 32),
}


def station_roof():
    """The Research Station seen from outside: a snowy flat roof inside low walls, a gold
    geodesic dome (panels on brass struts) and a satellite dish aimed at the sky."""
    bpy, S = _bpy()
    import bmesh

    rng = random.Random("station")
    concrete = S.mat_paint("M_Station_Roof", "#6d7682", rough=0.8)
    wall = S.mat_paint("M_Station_Wall", "#4a525d", rough=0.7)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    gold = S.mat_metal("M_Dome_Gold", "#d9a93a", rough=0.25)
    gold2 = S.mat_metal("M_Dome_GoldDark", "#b8862a", rough=0.32)
    strut = S.mat_metal("M_Dome_Strut", "brass_light", rough=0.3)
    white = S.mat_paint("M_Dish_White", "#eef1f4", rough=0.35, coat=0.5)
    # roof slab and parapet walls (the building is 16 x 12)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 2.8))
    slab = bpy.context.active_object
    slab.name = "Station_RoofSlab"
    slab.scale = (16, 12, 0.4)
    slab.data.materials.append(concrete)
    for name, size, loc in (
        ("N", (16.4, 0.45, 0.6), (0, 6.0, 3.25)),
        ("S", (16.4, 0.45, 0.6), (0, -6.0, 3.25)),
        ("E", (0.45, 12.4, 0.6), (8.0, 0, 3.25)),
        ("W", (0.45, 12.4, 0.6), (-8.0, 0, 3.25)),
    ):
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
        w = bpy.context.active_object
        w.name = f"Station_Parapet_{name}"
        w.scale = size
        w.data.materials.append(wall)
        S.bevel(w, 0.05)
    # snow lying on the roof in soft drifts along the walls
    for k in range(9):
        x, y = rng.uniform(-7, 7), rng.choice((rng.uniform(4.3, 5.4), rng.uniform(-5.4, -4.3)))
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1, location=(x, y, 3.0))
        d = bpy.context.active_object
        d.name = f"Station_RoofSnow_{k}"
        d.scale = (rng.uniform(1.2, 2.2), 0.7, 0.22)
        d.data.materials.append(snow)
        S.shade_smooth(d)
    # geodesic dome: the top half of a subdivided icosahedron, panel by panel
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=5.0, location=(-2.0, 0, 3.0))
    dome = bpy.context.active_object
    dome.name = "Station_GeodesicDome"
    bm = bmesh.new()
    bm.from_mesh(dome.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z < -0.3], context="VERTS")
    bm.to_mesh(dome.data)
    bm.free()
    dome.data.materials.append(gold)
    dome.data.materials.append(gold2)
    for p in dome.data.polygons:
        p.material_index = 1 if rng.random() < 0.35 else 0
    S.shade_flat(dome)
    struts = dome.copy()
    struts.data = dome.data.copy()
    struts.name = "Station_DomeStruts"
    bpy.context.scene.collection.objects.link(struts)
    struts.data.materials.clear()
    struts.data.materials.append(strut)
    wf = struts.modifiers.new("Struts", "WIREFRAME")
    wf.thickness = 0.12
    wf.use_replace = True
    struts.scale = (1.01, 1.01, 1.01)
    # satellite dish on the east side, tilted toward the top-left sky
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1.9, location=(4.6, 0.5, 4.2))
    dish = bpy.context.active_object
    dish.name = "Station_Dish"
    bm = bmesh.new()
    bm.from_mesh(dish.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.z > -0.4], context="VERTS")
    bm.to_mesh(dish.data)
    bm.free()
    dish.scale = (1, 1, 0.55)
    dish.rotation_euler = (math.radians(35), math.radians(-35), 0)
    dish.data.materials.append(white)
    S.shade_smooth(dish)
    bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.08, depth=1.6, location=(4.6, 0.5, 4.5), rotation=(math.radians(-25), math.radians(25), 0))
    arm = bpy.context.active_object
    arm.name = "Station_DishFeed"
    arm.data.materials.append(wall)
    # two roof vents
    for k, (x, y) in enumerate(((5.6, -3.8), (6.4, 3.6))):
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.45, depth=0.8, location=(x, y, 3.4))
        v = bpy.context.active_object
        v.name = f"Station_Vent_{k}"
        v.data.materials.append(wall)


PROP_PICTURES["station-roof"] = (station_roof, (20, 16), (0, 0), 32)


def geyser_pad():
    """A Frost Geyser seen from above: a stone ring with a steel rim round a dark vent,
    a glowing grate in it and three bright chevrons showing which way it throws you
    (along +x; the building's orientation turns it). Frost and little crystals round
    the back."""
    bpy, S = _bpy()
    stone = S.mat_paint("M_Geyser_Stone", "#6c7c8e", rough=0.8)
    steel = S.mat_metal("M_Geyser_Steel", "#c3ced9", rough=0.3)
    vent = S.mat_paint("M_Geyser_Vent", "#142130", rough=0.6)
    grate = S.mat_paint("M_Geyser_Grate", "#5fd8f0", rough=0.4, emit=1.6, emit_color="#7ff6ff")
    chevron = S.mat_paint("M_Geyser_Chevron", "#e9fbff", rough=0.3, emit=2.2, emit_color="#a8f4ff")
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    gem = S.mat_gem("M_Geyser_Gem", "#9ff2ff", glow=0.8)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=2.6, depth=0.3, location=(0, 0, 0.15))
    o = bpy.context.active_object
    o.name = "Geyser_Base"
    o.data.materials.append(stone)
    bpy.ops.mesh.primitive_torus_add(major_radius=2.3, minor_radius=0.13, major_segments=64, minor_segments=12, location=(0, 0, 0.32))
    o = bpy.context.active_object
    o.name = "Geyser_Rim"
    o.data.materials.append(steel)
    S.shade_smooth(o)
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=1.75, depth=0.1, location=(0, 0, 0.33))
    o = bpy.context.active_object
    o.name = "Geyser_Vent"
    o.data.materials.append(vent)
    # the grate: thin glowing bars across the vent
    for k in range(-3, 4):
        half = math.sqrt(max(0.0, 1.62 ** 2 - (k * 0.42) ** 2))
        bpy.ops.mesh.primitive_cube_add(size=1, location=(0, k * 0.42, 0.4))
        o = bpy.context.active_object
        o.name = f"Geyser_Bar_{k}"
        o.scale = (half * 2, 0.07, 0.05)
        o.data.materials.append(grate)
    # three chevrons pointing along +x
    for k, x in enumerate((-0.75, 0.05, 0.85)):
        for side in (-1, 1):
            bpy.ops.mesh.primitive_cube_add(size=1, location=(x - 0.18, side * 0.26, 0.48))
            o = bpy.context.active_object
            o.name = f"Geyser_Chevron_{k}_{side}"
            o.scale = (0.72, 0.16, 0.06)
            o.rotation_euler = (0, 0, math.radians(-38 * side))
            o.data.materials.append(chevron)
    # frost and a few crystals round the back of the ring
    rng = random.Random("geyser")
    for k in range(9):
        a = math.radians(110 + k * 16 + rng.uniform(-5, 5))
        r = 2.55 + rng.uniform(-0.05, 0.2)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=rng.uniform(0.25, 0.42), location=(math.cos(a) * r, math.sin(a) * r, 0.2))
        o = bpy.context.active_object
        o.name = f"Geyser_Frost_{k}"
        o.scale = (1.3, 1.0, 0.45)
        o.data.materials.append(snow)
        S.shade_smooth(o)
    for k, a in enumerate((150, 205)):
        ang = math.radians(a)
        bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.22, radius2=0.0, depth=0.7, location=(math.cos(ang) * 2.75, math.sin(ang) * 2.75, 0.4))
        o = bpy.context.active_object
        o.name = f"Geyser_Crystal_{k}"
        o.rotation_euler = (math.radians(18), 0, ang)
        o.data.materials.append(gem)


PROP_PICTURES["geyser-pad"] = (geyser_pad, (7, 7), (0, 0), 32)
