"""
The pine kit: the tree that repeats across Prismfall, and its decorated version
for destinations.

A pine is tiers of branches around a trunk. Every branch is one of three
shared meshes (narrow, wide, ragged), so a whole forest uses three mesh
datablocks and two materials. Each branch is a long kite with a raised ridge:
one side catches the island's top-left key light, the other falls into shade,
which is what makes the tree read as 3D from straight above.

Snow is geometry: a rounded snow cap that sits on a branch's ridge (one shared
cap mesh per branch shape). How much snow a tree carries (`snow`, 0 bare .. 1
heavy) decides how many branches get a cap and how big the caps are, so trees
that share every mesh still look different.

Variants (all rendered in height bands, like every tall Prismfall obstacle):
- pine-01: the standard pine, medium snow
- pine-02: a smaller pine, heavy snow
- pine-03: a ragged, lightly dusted pine
- pine-deco: pine-01's shape with cranberry, brass and ice ornaments, warm
  lights and a brass star, for clusters at destinations
"""

import math
import random

import bmesh
import bpy
from mathutils import Vector

import style as S

BRANCH_SHAPES = {
    # stem half-width, ridge height, droop, tufts per side, tuft length, tuft angle (deg)
    "narrow": (0.06, 0.16, 0.38, 6, 0.27, 38),
    "wide": (0.07, 0.18, 0.44, 7, 0.33, 46),
    "ragged": (0.07, 0.17, 0.52, 7, 0.31, 56),
}


def _stem_z(shape, t):
    _, ridge_h, droop, *_ = BRANCH_SHAPES[shape]
    return ridge_h * (1 - t) - droop * t**1.4


def branch_mesh(shape):
    """One branch along +x from the trunk, seen from above like a fern frond: a ridged
    stem with peaked needle tufts angled forward on both sides, shorter toward the tip."""
    name = f"ME_PineBranch_{shape.capitalize()}"
    me = bpy.data.meshes.get(name)
    if me:
        return me
    stem_w, _, _, per_side, tuft_len, tuft_deg = BRANCH_SHAPES[shape]
    bm = bmesh.new()
    # stem: a narrow peaked strip
    steps = 12
    ridge, left, right = [], [], []
    for k in range(steps + 1):
        t = k / steps
        z = _stem_z(shape, t)
        w = stem_w * (1 - 0.6 * t) + 0.004
        ridge.append(bm.verts.new((t, 0, z + 0.02)))
        left.append(bm.verts.new((t, w, z - 0.03)))
        right.append(bm.verts.new((t, -w, z - 0.03)))
    for k in range(steps):
        bm.faces.new((ridge[k], ridge[k + 1], left[k + 1], left[k]))
        bm.faces.new((ridge[k], right[k], right[k + 1], ridge[k + 1]))
    tip = bm.verts.new((1.06, 0, _stem_z(shape, 1.0) - 0.04))
    bm.faces.new((ridge[-1], left[-1], tip))
    bm.faces.new((ridge[-1], tip, right[-1]))
    # tufts: pairs along the stem
    ang = math.radians(tuft_deg)
    for k in range(per_side):
        t = 0.1 + 0.84 * (k + 0.5) / per_side
        length = tuft_len * (1.0 - 0.55 * t) * (1.0 if k % 2 == 0 else 0.86)
        width = 0.068 * (length / 0.3) + 0.012
        z0 = _stem_z(shape, t)
        for side in (-1, 1):
            a = ang * (1.0 + 0.12 * ((k + (side > 0)) % 2))
            d = Vector((math.cos(a), side * math.sin(a), 0))
            n = Vector((-d.y, d.x, 0))
            base = Vector((t, side * 0.02, z0))
            end = base + d * length + Vector((0, 0, -0.05 - 0.22 * length))
            mid = base + d * (length * 0.45) + Vector((0, 0, 0.035 - 0.08 * length))
            b = bm.verts.new(base + Vector((0, 0, 0.015)))
            m = bm.verts.new(mid)
            lft = bm.verts.new(base + d * (length * 0.35) + n * width + Vector((0, 0, -0.03)))
            rgt = bm.verts.new(base + d * (length * 0.35) - n * width + Vector((0, 0, -0.03)))
            e = bm.verts.new(end)
            for face in ((b, m, lft), (b, rgt, m), (lft, m, e), (m, rgt, e)):
                try:
                    bm.faces.new(face)
                except ValueError:
                    pass
    for f in bm.faces:
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = False
    return me


def snowcap_mesh(shape):
    """Rounded snow lying along a branch's stem and the roots of its tufts."""
    name = f"ME_SnowCap_{shape.capitalize()}"
    me = bpy.data.meshes.get(name)
    if me:
        return me
    t0, t1 = 0.08, 0.86
    rings, across = 20, 8
    bm = bmesh.new()
    grid = []
    for i in range(rings + 1):
        t = t0 + (t1 - t0) * i / rings
        env = math.sin(math.pi * i / rings) ** 0.6
        cap_w = 0.25 * env * (1 - 0.3 * t)
        z = _stem_z(shape, t)
        row = []
        for j in range(across + 1):
            u = -1 + 2 * j / across
            lift = 0.09 * env * (1 - u * u) ** 0.6 + 0.035 - 0.07 * abs(u)
            row.append(bm.verts.new((t, u * cap_w, z + lift)))
        grid.append(row)
    for i in range(rings):
        for j in range(across):
            bm.faces.new((grid[i][j], grid[i][j + 1], grid[i + 1][j + 1], grid[i + 1][j]))
    for f in bm.faces:
        f.normal_update()
        if f.normal.z < 0:
            f.normal_flip()
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    return me


def needle_material():
    """Spruce needles that darken toward the trunk, with snow on faces that look up."""
    name = "M_Pine_Needles"
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.78
    bsdf.inputs["Specular IOR Level"].default_value = 0.35
    L = nt.links.new

    # trunk-to-tip gradient along the branch (object x runs 0 at the trunk to 1 at the tip)
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    L(coord.outputs["Object"], sep.inputs["Vector"])
    grad = nt.nodes.new("ShaderNodeValToRGB")
    grad.color_ramp.elements[0].position = 0.1
    grad.color_ramp.elements[0].color = (*S.rgb("#16302a"), 1)
    grad.color_ramp.elements[1].position = 1.0
    grad.color_ramp.elements[1].color = (*S.rgb("#5c9f78"), 1)
    mid = grad.color_ramp.elements.new(0.55)
    mid.color = (*S.rgb("spruce"), 1)
    L(sep.outputs["X"], grad.inputs["Fac"])

    # a gentle world-space variation so neighbouring branches are not identical
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.6
    noise.inputs["Detail"].default_value = 2.0
    L(geo.outputs["Position"], noise.inputs["Vector"])
    vary = nt.nodes.new("ShaderNodeMix")
    vary.data_type = "RGBA"
    vary.blend_type = "MULTIPLY"
    vary.inputs["Factor"].default_value = 0.35
    L(grad.outputs["Color"], vary.inputs[6])
    L(noise.outputs["Color"], vary.inputs[7])
    hue = nt.nodes.new("ShaderNodeMix")
    hue.data_type = "RGBA"
    hue.inputs["Factor"].default_value = 0.45
    L(grad.outputs["Color"], hue.inputs[6])
    L(vary.outputs[2], hue.inputs[7])
    L(hue.outputs[2], bsdf.inputs["Base Color"])
    mat.diffuse_color = (*S.rgb("spruce"), 1)
    return mat


def bark_material():
    return S.mat_paint("M_Pine_Bark", "wood_dark", rough=0.85)


def pine(prefix, seed, size=1.0, tiers=5, snow=0.55, shapes=("narrow", "wide"), spread=1.0, caps=True):
    """Build one pine at the origin. Returns its objects."""
    rng = random.Random(f"pine-{seed}")
    needles = needle_material()
    objs = []
    # trunk (mostly hidden; shows between the lowest branches)
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.42 * size, depth=2.2 * size, location=(0, 0, 1.1 * size))
    trunk = bpy.context.active_object
    trunk.name = f"{prefix}_Trunk"
    trunk.data.materials.append(bark_material())
    S.bevel(trunk, 0.06, segments=2)
    objs.append(trunk)
    for i in range(tiers):
        t = i / (tiers - 1)
        radius = (4.5 - 3.3 * t) * size * spread
        z = (1.2 + i * 1.1) * size
        count = int(round(15 - 7 * t))
        turn = rng.uniform(0, math.tau)
        for b in range(count):
            shape = shapes[(b + i) % len(shapes)] if rng.random() > 0.25 else rng.choice(shapes)
            me = branch_mesh(shape)
            if not me.materials:
                me.materials.append(needles)
            o = bpy.data.objects.new(f"{prefix}_Tier{i + 1}_Branch{b + 1:02d}", me)
            bpy.context.scene.collection.objects.link(o)
            a = turn + b * math.tau / count + rng.uniform(-0.09, 0.09)
            length = radius * rng.uniform(0.88, 1.08)
            o.location = (0, 0, z + rng.uniform(-0.08, 0.08))
            o.rotation_euler = (rng.uniform(-0.05, 0.05), rng.uniform(-0.04, 0.06), a)
            o.scale = (length, length * rng.uniform(0.9, 1.1), size * rng.uniform(1.7, 2.1))
            objs.append(o)
            # snow: more branches get a cap, and bigger caps, the snowier the tree;
            # the upper tiers hold a little more
            amount = max(0.0, min(1.0, snow + 0.12 * t + rng.uniform(-0.1, 0.1)))
            if caps and rng.random() < 0.3 + 0.7 * amount:
                cm = snowcap_mesh(shape)
                if not cm.materials:
                    cm.materials.append(S.mat_snow("M_Snow_Soft", rough=0.75))
                cap = bpy.data.objects.new(f"{prefix}_Tier{i + 1}_Snow{b + 1:02d}", cm)
                bpy.context.scene.collection.objects.link(cap)
                cap.parent = o
                f = 0.55 + 0.55 * amount
                cap.scale = (1.0, f, 1.0)
                cap.location = (rng.uniform(-0.04, 0.06) * (1 - amount), 0, 0)
                objs.append(cap)
    # the leader at the top
    bpy.ops.mesh.primitive_cone_add(vertices=7, radius1=0.55 * size, radius2=0.0, depth=1.1 * size, location=(0, 0, (1.0 + tiers * 1.1) * size))
    top = bpy.context.active_object
    top.name = f"{prefix}_Leader"
    # the very top: snow-capped on snowy trees, fresh green on the others
    top.data.materials.append(
        S.mat_snow("M_Snow_Soft", rough=0.75) if snow > 0.35 else S.mat_paint("M_Pine_Leader", "spruce_light", rough=0.75)
    )
    S.shade_flat(top)
    objs.append(top)
    return objs


def ornaments(prefix, seed, size=1.0, tiers=5, count=26, lights=48):
    """Glass ornaments, warm lights and a brass star on a pine built by pine()."""
    rng = random.Random(f"deco-{seed}")
    colors = [
        S.mat_paint("M_Ornament_Cranberry", "cranberry", rough=0.15, coat=1.0, metal=0.3),
        S.mat_metal("M_Ornament_Brass", "brass_light", rough=0.2),
        S.mat_gem("M_Ornament_Ice", "#7fd8ef", glow=0.15),
    ]
    bulb = S.mat_paint("M_Light_Warm", "#ffcf70", emit=2.4)
    ball = bpy.data.meshes.get("ME_Ornament")
    if ball is None:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1)
        tmp = bpy.context.active_object
        ball = tmp.data
        ball.name = "ME_Ornament"
        for p in ball.polygons:
            p.use_smooth = True
        bpy.data.objects.remove(tmp)
    if not ball.materials:
        ball.materials.append(colors[0])
    for k in range(count):
        i = rng.randrange(tiers - 1)
        t = i / (tiers - 1)
        radius = (4.5 - 3.3 * t) * size
        a = rng.uniform(0, math.tau)
        d = radius * rng.uniform(0.5, 0.82)
        z = (1.2 + i * 1.1) * size + 0.1
        o = bpy.data.objects.new(f"{prefix}_Ornament{k + 1:02d}", ball)
        bpy.context.scene.collection.objects.link(o)
        o.location = (math.cos(a) * d, math.sin(a) * d, z)
        o.scale = (0.27 * size,) * 3
        o.material_slots[0].link = "OBJECT"
        o.material_slots[0].material = colors[k % len(colors)]
    # a spiral string of warm lights
    for k in range(lights):
        f = 0.85 * k / lights
        z = (1.3 + f * (tiers - 1) * 1.1) * size
        radius = (4.0 - 3.0 * f) * size
        a = f * math.tau * 3.2
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=4, radius=0.12 * size, location=(math.cos(a) * radius, math.sin(a) * radius, z))
        light = bpy.context.active_object
        light.name = f"{prefix}_Light{k + 1:02d}"
        light.data.materials.append(bulb)
    # brass star on the leader: five points, faceted so it catches the light,
    # one point straight up the screen
    star = star_object(f"{prefix}_Star", 0.85 * size, 0.36 * size, 0.2 * size)
    star.location = (0, 0, (1.0 + tiers * 1.1 + 1.0) * size)
    star.data.materials.append(S.mat_paint("M_Star_Brass", "brass_light", metal=0.6, rough=0.3, emit=0.35, emit_color="brass_light"))


def star_object(name, r_outer, r_inner, depth, points=5):
    """A five-pointed star with a raised centre (a low pyramid on each face)."""
    n = points * 2
    verts = []
    for z in (-depth / 2, depth / 2):
        for i in range(n):
            a = math.pi / 2 + i * math.tau / n
            r = r_outer if i % 2 == 0 else r_inner
            verts.append((math.cos(a) * r, math.sin(a) * r, z))
    verts += [(0, 0, -depth * 1.4), (0, 0, depth * 1.4)]
    bottom, top = 2 * n, 2 * n + 1
    faces = []
    for i in range(n):
        j = (i + 1) % n
        faces += [(bottom, j, i), (top, n + i, n + j), (i, j, n + j, n + i)]
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def build_pine_01():
    pine("Pine01", 1, size=1.0, tiers=6, snow=0.55, shapes=("narrow", "wide"))


def build_pine_02():
    pine("Pine02", 2, size=0.85, tiers=5, snow=0.85, shapes=("wide",))


def build_pine_03():
    pine("Pine03", 3, size=0.95, tiers=6, snow=0.3, shapes=("ragged", "narrow"), spread=1.05)


def build_pine_deco():
    pine("PineDeco", 1, size=1.0, tiers=6, snow=0.4, shapes=("narrow", "wide"))
    ornaments("PineDeco", 1, tiers=6)


def fairy_lights(prefix, seed, size=1.0, tiers=5, per_tier=14):
    """Strings of small warm lights draped along the tips of each tier: the
    festive trees out in the open (ornaments and a star are for destinations)."""
    rng = random.Random(f"lights-{seed}")
    warm = S.mat_paint("M_Light_Warm", "#ffcf70", emit=2.4)
    white = S.mat_paint("M_Light_WarmWhite", "#fff1c9", emit=2.2)
    bulb = bpy.data.meshes.get("ME_FairyBulb")
    if bulb is None:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=4, radius=1)
        tmp = bpy.context.active_object
        bulb = tmp.data
        bulb.name = "ME_FairyBulb"
        for p in bulb.polygons:
            p.use_smooth = True
        bpy.data.objects.remove(tmp)
        bulb.materials.append(warm)
    for i in range(tiers - 1):
        t = i / (tiers - 1)
        radius = (4.5 - 3.3 * t) * size
        z = (1.2 + i * 1.1) * size
        n = max(6, int(round(per_tier * (1 - 0.5 * t))))
        turn = rng.uniform(0, math.tau)
        for k in range(n):
            a = turn + k / n * math.tau + rng.uniform(-0.12, 0.12)
            d = radius * rng.uniform(0.7, 0.88)
            o = bpy.data.objects.new(f"{prefix}_Tier{i + 1}_Light{k + 1:02d}", bulb)
            bpy.context.scene.collection.objects.link(o)
            # the string sags a little between branches
            o.location = (math.cos(a) * d, math.sin(a) * d, z + 0.12 * size - 0.1 * size * abs(math.sin(k * 1.7)))
            o.scale = (0.14 * size,) * 3
            o.material_slots[0].link = "OBJECT"
            o.material_slots[0].material = warm if k % 3 else white


def build_pine_lit():
    pine("PineLit", 4, size=0.95, tiers=6, snow=0.6, shapes=("wide", "narrow"))
    fairy_lights("PineLit", 4, size=0.95, tiers=6)


def build_pine_giant():
    """The giant gift tree: the pine kit at landmark size, fully decorated."""
    pine("PineGiant", 5, size=2.3, tiers=7, snow=0.45, shapes=("narrow", "wide", "ragged"))
    ornaments("PineGiant", 5, size=2.3, tiers=7, count=70, lights=120)


def build_shrub_indoor():
    """The juniper as a potted plant indoors: no snow on it, lit from above."""
    import furniture

    furniture._indoor()
    build_shrub(snow=False)


def build_shrub(snow=True):
    """A snowy juniper shrub with a few cranberry berries: the bush players hide in.
    Round from above so its edge is easy to read; many small leafy clumps so it
    reads as foliage, with snow lying only on the flattest tops."""
    rng = random.Random("shrub")
    leaf = shrub_material(snow)
    berry = S.mat_paint("M_Berry_Cranberry", "cranberry", rough=0.25, coat=0.8)
    clumps = [(0.0, 0.0, 0.95, 1.25)]
    for k in range(6):
        a = k / 6 * math.tau + rng.uniform(-0.2, 0.2)
        clumps.append((math.cos(a) * 0.75, math.sin(a) * 0.75, rng.uniform(0.62, 0.75), 1.0))
    for k in range(11):
        # an uneven outer ring, so the bush is round but not a rosette
        a = k / 11 * math.tau + rng.uniform(-0.28, 0.28)
        d = rng.uniform(1.3, 1.8)
        clumps.append((math.cos(a) * d, math.sin(a) * d, rng.uniform(0.44, 0.7), 0.7))
    tex = bpy.data.textures.new("T_Shrub_Leaves", "VORONOI")
    tex.noise_scale = 0.16
    tex.distance_metric = "DISTANCE"
    for i, (x, y, r, z) in enumerate(clumps):
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=4, radius=r, location=(x, y, z))
        o = bpy.context.active_object
        o.name = f"Shrub_Clump{i + 1:02d}"
        o.scale = (1, 1, 0.8)
        o.rotation_euler = (0, 0, rng.uniform(0, math.tau))
        disp = o.modifiers.new("Leaves", "DISPLACE")
        disp.texture = tex
        disp.texture_coords = "OBJECT"
        disp.strength = 0.22
        disp.mid_level = 0.6
        o.data.materials.append(leaf)
        for p in o.data.polygons:
            p.use_smooth = True
    # berries in small bunches on the outer clumps
    for k in range(7):
        x, y, r, z = clumps[7 + (k * 3) % 11]
        a = math.atan2(y, x) + rng.uniform(-0.4, 0.4)
        for j in range(3):
            bx = x + math.cos(a) * r * 0.45 + rng.uniform(-0.1, 0.1)
            by = y + math.sin(a) * r * 0.45 + rng.uniform(-0.1, 0.1)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.09, location=(bx, by, z + r * 0.75))
            b = bpy.context.active_object
            b.name = f"Shrub_Berry{k + 1}_{j + 1}"
            b.data.materials.append(berry)
            for p in b.data.polygons:
                p.use_smooth = True


def build_shrub_poinsettia():
    """The leaf-pile bush (it hides loot): the juniper with red poinsettias on
    top, so players can tell it from an ordinary bush, as with the stock one."""
    build_shrub()
    rng = random.Random("poinsettia")
    red = S.mat_paint("M_Poinsettia_Red", "cranberry", rough=0.45)
    gold = S.mat_paint("M_Poinsettia_Centre", "brass_light", rough=0.4, emit=0.3, emit_color="brass_light")
    spots = [(0.15, -0.1, 2.12)] + [(math.cos(a) * 1.35, math.sin(a) * 1.35, 1.22) for a in (0.5, 1.9, 3.1, 4.4, 5.6)]
    for k, (x, y, z) in enumerate(spots):
        turn = rng.uniform(0, math.tau)
        for i in range(6):
            a = turn + i * math.tau / 6
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=1, location=(x + math.cos(a) * 0.22, y + math.sin(a) * 0.22, z))
            petal = bpy.context.active_object
            petal.name = f"Poinsettia{k}_Petal{i}"
            petal.scale = (0.24, 0.1, 0.04)
            petal.rotation_euler = (0, 0, a)
            petal.data.materials.append(red)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.08, location=(x, y, z + 0.04))
        bpy.context.active_object.name = f"Poinsettia{k}_Centre"
        bpy.context.active_object.data.materials.append(gold)


def shrub_material(snow=True):
    """Juniper green, darker in the hollows, with snow only on the flattest tops."""
    import lib3d as L

    if snow:
        mat = L.mat_snowy("M_Shrub_SnowyJuniper", S.PALETTE["spruce"], rough=0.8, snow_from=0.86, snow_to=0.96, noise_scale=2.2, patch=0.5)
    else:
        mat = L.mat_snowy("M_Shrub_Juniper", S.PALETTE["spruce"], rough=0.8, snow_from=5.0, snow_to=6.0, noise_scale=2.2, patch=0.0)
    nt = mat.node_tree
    base = nt.nodes["Principled BSDF"]
    # leaf texture on the green: light and dark needles
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 14.0
    noise.inputs["Detail"].default_value = 4.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*S.rgb("#1f4434"), 1)
    ramp.color_ramp.elements[1].color = (*S.rgb("#4f8a5e"), 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], base.inputs["Base Color"])
    return mat


# name: (builder, canvas size in units, band cuts in units, final pixels per unit)
PINE_ASSETS = {
    "pine-01": (build_pine_01, 18, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 32),
    "pine-02": (build_pine_02, 16, [0, 2.0, 3.2, 4.4, 5.6, 99], 32),
    "pine-03": (build_pine_03, 18, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 32),
    "pine-deco": (build_pine_deco, 18, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 32),
    "pine-lit": (build_pine_lit, 18, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 32),
    "pine-giant": (build_pine_giant, 34, [0, 3.0, 5.5, 8.0, 10.5, 13.0, 15.5, 18.0, 99], 24),
    "shrub": (build_shrub, 8, [0, 99], 32),
    "shrub-poinsettia": (build_shrub_poinsettia, 8, [0, 99], 32),
    "shrub-indoor": (build_shrub_indoor, 8, [0, 99], 32),
}
