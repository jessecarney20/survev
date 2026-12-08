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


def pine(prefix, seed, size=1.0, tiers=5, snow=0.55, shapes=("narrow", "wide"), spread=1.0):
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
            if rng.random() < 0.3 + 0.7 * amount:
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


def ornaments(prefix, seed, size=1.0, tiers=5, count=26):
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
    for k in range(48):
        f = k / 48
        z = (1.3 + f * (tiers - 1) * 1.1) * size
        radius = (4.0 - 3.0 * f) * size
        a = f * math.tau * 3.2
        bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=4, radius=0.12 * size, location=(math.cos(a) * radius, math.sin(a) * radius, z))
        light = bpy.context.active_object
        light.name = f"{prefix}_Light{k + 1:02d}"
        light.data.materials.append(bulb)
    # brass star on the leader
    bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.78 * size, depth=0.14 * size, location=(0, 0, (1.0 + tiers * 1.1 + 1.0) * size))
    star = bpy.context.active_object
    star.name = f"{prefix}_Star"
    for v in star.data.vertices:
        ang = math.atan2(v.co.y, v.co.x)
        k = round(ang / (math.tau / 10))
        if k % 2:
            v.co.x *= 0.38
            v.co.y *= 0.38
    star.rotation_euler = (0, 0, math.radians(90))  # one point straight up the screen
    star.data.materials.append(S.mat_paint("M_Star_Brass", "brass_light", metal=0.6, rough=0.3, emit=0.35, emit_color="brass_light"))
    S.shade_flat(star)


def build_pine_01():
    pine("Pine01", 1, size=1.0, tiers=6, snow=0.55, shapes=("narrow", "wide"))


def build_pine_02():
    pine("Pine02", 2, size=0.85, tiers=5, snow=0.85, shapes=("wide",))


def build_pine_03():
    pine("Pine03", 3, size=0.95, tiers=6, snow=0.3, shapes=("ragged", "narrow"), spread=1.05)


def build_pine_deco():
    pine("PineDeco", 1, size=1.0, tiers=6, snow=0.4, shapes=("narrow", "wide"))
    ornaments("PineDeco", 1, tiers=6)


# name: (builder, canvas size in units, band cuts in units, final pixels per unit)
PINE_ASSETS = {
    "pine-01": (build_pine_01, 18, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 32),
    "pine-02": (build_pine_02, 16, [0, 2.0, 3.2, 4.4, 5.6, 99], 32),
    "pine-03": (build_pine_03, 18, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 32),
    "pine-deco": (build_pine_deco, 18, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 32),
}
