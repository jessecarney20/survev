"""
Prismfall 3D buildings and bunkers, built in Blender from plans.py.
Rendered by render_all.py like the other assets (registry PLAN_ASSETS below).
"""

import math

import bpy
from mathutils import Vector

import lib3d as L
import plans as P

# ---------------------------------------------------------------- materials


def _nodes(mat):
    return mat.node_tree.nodes, mat.node_tree.links


def mat_textured(name, color_a, color_b, scale=4.0, rough=0.7, bump=0.25, detail=6.0):
    """Two colours mixed by noise, with a matching bump: concrete, rock, dirt."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = _nodes(mat)
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = scale
    noise.inputs["Detail"].default_value = detail
    links.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb(color_a), 1)
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb(color_b), 1)
    links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    bump_node = nodes.new("ShaderNodeBump")
    bump_node.inputs["Strength"].default_value = bump
    links.new(noise.outputs["Fac"], bump_node.inputs["Height"])
    links.new(bump_node.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def mat_brick(name, brick, mortar, scale=1.6, row=0.25, width=0.5, rough=0.8):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = _nodes(mat)
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    coord = nodes.new("ShaderNodeTexCoord")
    tex = nodes.new("ShaderNodeTexBrick")
    tex.inputs["Scale"].default_value = scale
    tex.inputs["Row Height"].default_value = row
    tex.inputs["Brick Width"].default_value = width
    tex.inputs["Mortar Size"].default_value = 0.015
    tex.inputs["Color1"].default_value = (*L.hex_to_rgb(brick), 1)
    c2 = [min(1, c * 0.78) for c in L.hex_to_rgb(brick)]
    tex.inputs["Color2"].default_value = (*c2, 1)
    tex.inputs["Mortar"].default_value = (*L.hex_to_rgb(mortar), 1)
    links.new(coord.outputs["Object"], tex.inputs["Vector"])
    links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    bump_node = nodes.new("ShaderNodeBump")
    bump_node.inputs["Strength"].default_value = 0.3
    links.new(tex.outputs["Fac"], bump_node.inputs["Height"])
    links.new(bump_node.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def mat_roof_snow(name, metal, seam):
    """Red standing-seam metal with crisp-edged patches of snow lying on it."""
    mat = mat_brick(name, metal, seam, scale=0.55, row=0.07, width=3.0, rough=0.4)
    nodes, links = _nodes(mat)
    out = nodes["Material Output"]
    base = out.inputs["Surface"].links[0].from_socket
    snow = nodes.new("ShaderNodeBsdfPrincipled")
    snow.inputs["Base Color"].default_value = (0.93, 0.96, 1.0, 1)
    snow.inputs["Roughness"].default_value = 0.6
    coord = nodes.new("ShaderNodeTexCoord")
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.6
    noise.inputs["Detail"].default_value = 5.0
    links.new(coord.outputs["Object"], noise.inputs["Vector"])
    edge = nodes.new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value = 0.56
    edge.inputs["From Max"].default_value = 0.59
    links.new(noise.outputs["Fac"], edge.inputs["Value"])
    mix = nodes.new("ShaderNodeMixShader")
    links.new(edge.outputs["Result"], mix.inputs["Fac"])
    links.new(base, mix.inputs[1])
    links.new(snow.outputs["BSDF"], mix.inputs[2])
    links.new(mix.outputs["Shader"], out.inputs["Surface"])
    return mat


def mat_planks(name, color, scale=0.9):
    return mat_brick(name, color, "#3a2617", scale=scale, row=0.18, width=1.6, rough=0.65)


def mat_glow(name, color, strength):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = _nodes(mat)
    out = nodes["Material Output"]
    em = nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*L.hex_to_rgb(color), 1)
    em.inputs["Strength"].default_value = strength
    links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat


def underground_lighting(ambient=0.08):
    """No sun below ground: a dim cold fill, lamps do the rest."""
    scene = bpy.context.scene
    bpy.data.objects["sun"].data.energy = 0.0
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = ambient
    scene.render.film_transparent = False
    bpy.data.objects["shadow_catcher"].hide_render = True


def lamp(pos, color="#fff1d6", power=400, radius=0.6):
    data = bpy.data.lights.new("lamp", "POINT")
    data.energy = power
    data.color = L.hex_to_rgb(color)
    data.shadow_soft_size = radius
    obj = bpy.data.objects.new("lamp", data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = pos
    return obj


def walls_from(boxes, mat, height, z0=0.0):
    for i, (x, y, ex, ey) in enumerate(boxes):
        L.box(f"wall{i}", mat, (ex * 2, ey * 2, height), (x, y, z0))


def floor_slab(name, mat, cx, cy, w, h, z=-0.2, depth=0.2):
    return L.box(name, mat, (w, h, depth), (cx, cy, z))


def string_lights(points, z, spacing=1.4, size=0.16):
    colors = ["#ff3b3b", "#3bff6e", "#ffd23b", "#3bb8ff"]
    mats = [mat_glow(f"bulb{i}", c, 9.0) for i, c in enumerate(colors)]
    k = 0
    for (x0, y0), (x1, y1) in zip(points, points[1:]):
        length = math.hypot(x1 - x0, y1 - y0)
        for j in range(int(length / spacing)):
            t = j * spacing / length
            bpy.ops.mesh.primitive_uv_sphere_add(radius=size, segments=8, ring_count=6, location=(x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, z))
            bpy.context.active_object.data.materials.append(mats[k % 4])
            k += 1


def text(body, pos, size, mat, rot=0.0, extrude=0.12):
    curve = bpy.data.curves.new("text", type="FONT")
    curve.body = body
    curve.size = size
    curve.extrude = extrude
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    obj = bpy.data.objects.new("text", curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = pos
    obj.rotation_euler = (0, 0, rot)
    obj.data.materials.append(mat)
    return obj


# ---------------------------------------------------------------- Kringle Works


def workshop_shell(with_roof):
    brick = mat_brick("brick", "#9c3a2c", "#d9cfc2")
    walls_from(P.WORKSHOP["walls"], brick, 3.2)
    if not with_roof:
        return
    # standing-seam red metal; the snow lies in drifts along each valley (added below)
    roof_mat = mat_brick("M_Roof_RedMetal", "#b23a30", "#7e231d", scale=0.55, row=0.07, width=3.0, rough=0.4)
    glass = L.mat_crystal("skylight", "#8fd8ff", glow=0.5, transmission=0.0, rough=0.05)
    # sawtooth roof: a steep skylight facing south, then a long slope down to
    # the north that catches the sun
    import bmesh as _bm

    bays = 4
    y0, y1 = -15.8, 15.8
    bay = (y1 - y0) / bays
    for i in range(bays):
        b0 = y0 + i * bay
        bm = _bm.new()
        pts = [(b0, 3.2), (b0 + 1.3, 5.4), (b0 + bay, 3.2)]
        left = [bm.verts.new((-23.2, y, z)) for y, z in pts]
        right = [bm.verts.new((23.2, y, z)) for y, z in pts]
        sky = bm.faces.new((left[0], right[0], right[1], left[1]))
        slope = bm.faces.new((left[1], right[1], right[2], left[2]))
        bm.faces.new((left[2], left[1], left[0]))
        bm.faces.new((right[0], right[1], right[2]))
        bm.faces.new((left[0], left[2], right[2], right[0]))
        _bm.ops.recalc_face_normals(bm, faces=bm.faces)
        slope.material_index = 0
        sky.material_index = 1
        obj = L.new_object(f"bay{i}", bm)
        obj.data.materials.append(roof_mat)
        obj.data.materials.append(glass)
        obj.data.materials.append(brick)
        for f in obj.data.polygons:
            if f.material_index not in (0, 1):
                f.material_index = 2
        # snow drifted into the valley at the foot of this bay's long slope
        drift_y = b0 + bay - 0.75
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.0, depth=46.0, location=(0, drift_y, 3.25), rotation=(0, math.radians(90), 0))
        drift = bpy.context.active_object
        drift.name = f"Workshop_RoofDrift_{i}"
        drift.scale = (0.32, 1.0, 1.0)
        drift.data.materials.append(L.mat_snowy("roofdrift", "#ffffff", snow_from=-1, snow_to=0))
        for poly in drift.data.polygons:
            poly.use_smooth = True
    # candy-striped chimneys: tapered, so the striped sides show from straight above;
    # the smoke in the game comes out of the same two spots
    soot = L.mat_solid("soot", "#140d0a", rough=1.0)
    stripes = mat_candy_stripes("M_Chimney_CandyStripes")
    for x, y in ((-15, 10.0), (-8.5, 10.0)):
        bpy.ops.mesh.primitive_cone_add(vertices=48, radius1=2.3, radius2=0.85, depth=3.0, location=(x, y, 4.9))
        ch = bpy.context.active_object
        ch.name = f"Workshop_Chimney_{x:+.0f}"
        ch.data.materials.append(stripes)
        for poly in ch.data.polygons:
            poly.use_smooth = True
        bpy.ops.mesh.primitive_torus_add(major_radius=0.82, minor_radius=0.12, major_segments=48, minor_segments=10, location=(x, y, 6.42))
        cap = bpy.context.active_object
        cap.name = f"Workshop_ChimneySnow_{x:+.0f}"
        cap.data.materials.append(L.mat_snowy("cap", "#ffffff", snow_from=0.0, snow_to=0.1))
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.7, depth=0.1, location=(x, y, 6.42))
        hole = bpy.context.active_object
        hole.name = f"Workshop_ChimneyHole_{x:+.0f}"
        hole.data.materials.append(L.mat_solid("M_Chimney_Soot", "#3a1a14", rough=0.9))
    # the brass gear sign: a big cog lying on the roof, readable from far away
    brass_gear(-15.5, -8.6, 5.85)
    sign = mat_glow("sign", "#ffdf6b", 3.0)
    red = L.mat_solid("signboard", "#b3121f", rough=0.4, coat=0.5)
    L.box("signboard", red, (20, 3.2, 0.3), (2, -9.5, 5.6))
    text("KRINGLE WORKS", (2, -9.5, 5.95), 2.1, sign)
    edge = [(-23.3, -16.0), (23.3, -16.0), (23.3, 16.0), (-23.3, 16.0), (-23.3, -16.0)]
    string_lights(edge, 3.45, spacing=1.2, size=0.24)


def mat_candy_stripes(name):
    """Red and white stripes that spiral round a chimney."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.35
    bsdf.inputs["Coat Weight"].default_value = 0.6
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    ang = nt.nodes.new("ShaderNodeMath")
    ang.operation = "ARCTAN2"
    nt.links.new(sep.outputs["Y"], ang.inputs[0])
    nt.links.new(sep.outputs["X"], ang.inputs[1])
    spiral = nt.nodes.new("ShaderNodeMath")
    spiral.operation = "MULTIPLY_ADD"
    spiral.inputs[1].default_value = 3.0 / math.pi  # three turns of stripes round the chimney
    nt.links.new(ang.outputs[0], spiral.inputs[0])
    nt.links.new(sep.outputs["Z"], spiral.inputs[2])
    frac = nt.nodes.new("ShaderNodeMath")
    frac.operation = "PINGPONG"
    frac.inputs[1].default_value = 0.5
    nt.links.new(spiral.outputs[0], frac.inputs[0])
    step = nt.nodes.new("ShaderNodeMapRange")
    step.inputs["From Min"].default_value = 0.22
    step.inputs["From Max"].default_value = 0.28
    nt.links.new(frac.outputs[0], step.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(step.outputs["Result"], mix.inputs["Factor"])
    mix.inputs[6].default_value = (*L.hex_to_rgb("#c41f33"), 1)
    mix.inputs[7].default_value = (*L.hex_to_rgb("#f6f1e7"), 1)
    nt.links.new(mix.outputs[2], bsdf.inputs["Base Color"])
    return mat


def brass_gear(x, y, z, radius=3.0, teeth=14):
    """A brushed-brass cog lying face up, with a red enamel centre and a brass bow."""
    import bmesh as _bm

    brass = L.mat_solid("M_Gear_Brass", "#c99a46", metallic=1.0, rough=0.28)
    bm = _bm.new()
    outline = []
    for k in range(teeth * 4):
        a = math.tau * k / (teeth * 4)
        r = radius if (k % 4) in (1, 2) else radius - 0.55
        outline.append((math.cos(a) * r, math.sin(a) * r))
    top = [bm.verts.new((px, py, 0.18)) for px, py in outline]
    bot = [bm.verts.new((px, py, -0.18)) for px, py in outline]
    bm.faces.new(top)
    bm.faces.new(list(reversed(bot)))
    for k in range(len(outline)):
        k2 = (k + 1) % len(outline)
        bm.faces.new((bot[k], bot[k2], top[k2], top[k]))
    _bm.ops.recalc_face_normals(bm, faces=bm.faces)
    gear = L.new_object("Workshop_GearSign", bm)
    gear.data.materials.append(brass)
    gear.location = (x, y, z)
    m = gear.modifiers.new("Bevel", "BEVEL")
    m.width = 0.06
    m.segments = 2
    m.limit_method = "ANGLE"
    enamel = L.mat_solid("M_Gear_Enamel", "#b3263e", rough=0.3, coat=0.8)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=radius * 0.52, depth=0.12, location=(x, y, z + 0.22))
    c = bpy.context.active_object
    c.name = "Workshop_GearSign_Enamel"
    c.data.materials.append(enamel)
    bpy.ops.mesh.primitive_torus_add(major_radius=radius * 0.56, minor_radius=0.09, major_segments=64, minor_segments=8, location=(x, y, z + 0.26))
    rim = bpy.context.active_object
    rim.name = "Workshop_GearSign_Rim"
    rim.data.materials.append(brass)
    # a brass bow in the middle: two loops and two tails
    for side in (-1, 1):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.42, minor_radius=0.11, major_segments=24, minor_segments=8, location=(x + side * 0.42, y + 0.1, z + 0.36))
        loop = bpy.context.active_object
        loop.name = f"Workshop_GearSign_Bow_{side:+d}"
        loop.scale = (1.0, 0.7, 0.5)
        loop.data.materials.append(brass)
        L.box(f"Workshop_GearSign_Tail_{side:+d}", brass, (0.22, 0.9, 0.08), (x + side * 0.3, y - 0.55, z + 0.32))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.2, location=(x, y + 0.1, z + 0.4))
    knot = bpy.context.active_object
    knot.name = "Workshop_GearSign_Knot"
    knot.data.materials.append(brass)


def loading_yard():
    """The gift-loading yard outside the east loading bay: a concrete apron, hazard
    stripes along the dock, painted bays and pallet tracks (the presents and crates
    stacked there are real objects placed by the building)."""
    concrete = mat_textured("M_Yard_Concrete", "#9da2a8", "#bfc3c8", scale=2.2)
    floor_slab("Yard_Apron", concrete, 30.0, -4.0, 13.0, 16.0)
    yellow = L.mat_solid("M_Hazard_Yellow", "#f2c230", rough=0.5)
    black = L.mat_solid("M_Hazard_Black", "#1d1d20", rough=0.6)
    for k in range(10):
        L.box(f"Yard_Hazard_{k}", yellow if k % 2 == 0 else black, (0.9, 1.55, 0.03), (24.2 + 0.0, -11.2 + k * 1.6, 0.015))
    paint = L.mat_solid("M_Yard_Paint", "#f4f4f0", rough=0.6)
    for yy in (-10.0, -4.0, 2.0):
        L.box(f"Yard_BayLine_{yy:+.0f}", paint, (10.0, 0.18, 0.02), (30.8, yy, 0.02))
    wood = L.mat_solid("M_Pallet_Wood", "#a87b4f", rough=0.8)
    for py in (-7.0, -1.0):
        for k in range(5):
            L.box(f"Yard_Pallet_{py:+.0f}_{k}", wood, (2.6, 0.32, 0.12), (33.0, py - 1.0 + k * 0.5, 0.06))


def workshop_floor():
    planks = mat_planks("planks", "#a8774a")
    floor_slab("floor", planks, 0, 0, 44, 30)
    concrete = mat_textured("dock", "#8d9096", "#b4b7bd", scale=3)
    floor_slab("dock", concrete, 23.5, -4, 3, 8)
    workshop_shell(False)
    loading_yard()
    belt = L.mat_solid("belt", "#262a30", rough=0.5)
    rail = L.mat_solid("rail", "#c7ccd4", metallic=0.9, rough=0.3)
    for y in (3, -5):
        L.box("belt", rail, (22.6, 2.6, 0.9), (-6, y, 0))
        L.box("belt_top", belt, (22, 2.0, 0.08), (-6, y, 0.9))
        # presents and toys riding the belts
        colors = ["#d62839", "#2a9d4b", "#f2c14e", "#3a7bd5", "#e86fb5"]
        for k in range(9):
            x = -15.5 + k * 2.4
            c = colors[(k + (0 if y > 0 else 2)) % 5]
            gift = L.mat_solid(f"gift{k}", c, rough=0.45, coat=0.4)
            L.box("gift", gift, (1.1, 1.1, 0.9), (x, y, 0.98))
            ribbon = L.mat_solid("ribbon", "#fff3c4" if k % 2 else "#ffd23b", rough=0.3)
            L.box("ribbon", ribbon, (1.14, 0.2, 0.95), (x, y, 0.98))
    wood = L.mat_solid("bench", "#6b4426", rough=0.7)
    for x, y, ex, ey in P.WORKSHOP["solids"][2:]:
        L.box("solid", wood, (ex * 2, ey * 2, 1.0), (x, y, 0))
    # tools and toy parts on the benches
    for x, y in ((11, -11), (14.5, -11.4), (-18.6, -10.5), (-18.4, -7.4)):
        L.box("toy", L.mat_solid("toy", "#e63946", rough=0.4), (0.8, 0.8, 0.5), (x, y, 1.0))
    rug = L.mat_solid("rug", "#8e1b24", rough=0.9)
    floor_slab("rug", rug, 16, 10.5, 8, 6, z=0.0, depth=0.04)
    tree_mat = L.mat_snowy("officetree", "#1f4a36", snow_from=0.95, snow_to=1.0)
    L.cone_layer("tree", tree_mat, 1.4, 2.6, 0.0, L.rng_for("officetree", 1))
    bpy.data.objects["tree"].location = (20.3, 13.2, 0)
    for i in range(6):
        lamp((-18 + i * 7.2, 0, 5.5), power=260, radius=1.0)


# ---------------------------------------------------------------- Starfall Crater + Geode Vault


def crater_mesh(radius=30.0):
    """A blast crater: a bowl with a raised rim, scorched inside, snow outside."""
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=220, y_subdivisions=220, size=radius * 2)
    obj = bpy.context.active_object
    rng = L.rng_for("crater", 3)
    bumps = [(rng.uniform(0, math.tau), rng.uniform(0.6, 1.4), rng.randint(5, 13)) for _ in range(6)]
    for v in obj.data.vertices:
        x, y = v.co.x, v.co.y
        r = math.hypot(x, y)
        a = math.atan2(y, x)
        wobble = sum(math.sin(a * n + ph) * amp * 0.5 for ph, amp, n in bumps)
        rr = r / (20.0 + wobble)
        if rr < 1:
            z = -2.6 * (1 - rr**2) + 1.0 * rr**6
        else:
            z = 1.0 * math.exp(-((rr - 1) ** 2) / 0.05) * (1.0 + 0.2 * math.sin(a * 9))
        v.co.z = z
    for p in obj.data.polygons:
        p.use_smooth = True
    # scorched where it is low, snow where it is high, dirt between
    mat = bpy.data.materials.new("crater")
    mat.use_nodes = True
    nodes, links = _nodes(mat)
    bsdf = nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.85
    geo = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geo.outputs["Position"], sep.inputs["Vector"])
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.35
    noise.inputs["Detail"].default_value = 8
    add = nodes.new("ShaderNodeMath")
    links.new(sep.outputs["Z"], add.inputs[0])
    links.new(noise.outputs["Fac"], add.inputs[1])
    ramp = nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position = 0.0
    els[0].color = (*L.hex_to_rgb("#16121c"), 1)
    els[1].position = 0.75
    els[1].color = (*L.hex_to_rgb("#4a3a33"), 1)
    e = els.new(1.15)
    e.color = (*L.hex_to_rgb("#8a8f9a"), 1)
    e = els.new(1.45)
    e.color = (*L.hex_to_rgb("#d6dde8"), 1)
    map_range = nodes.new("ShaderNodeMapRange")
    map_range.inputs["From Min"].default_value = -2.6
    map_range.inputs["From Max"].default_value = 2.0
    map_range.inputs["To Min"].default_value = 0.0
    map_range.inputs["To Max"].default_value = 1.6
    map_range.clamp = False
    links.new(add.outputs[0], map_range.inputs["Value"])
    links.new(map_range.outputs["Result"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    # glowing cracks in the scorched floor
    cracks = nodes.new("ShaderNodeTexVoronoi")
    cracks.feature = "DISTANCE_TO_EDGE"
    cracks.inputs["Scale"].default_value = 0.55
    links.new(geo.outputs["Position"], cracks.inputs["Vector"])
    edge = nodes.new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value = 0.06
    edge.inputs["From Max"].default_value = 0.0
    links.new(cracks.outputs["Distance"], edge.inputs["Value"])
    low = nodes.new("ShaderNodeMapRange")
    low.inputs["From Min"].default_value = -0.6
    low.inputs["From Max"].default_value = -2.2
    links.new(sep.outputs["Z"], low.inputs["Value"])
    mul = nodes.new("ShaderNodeMath")
    mul.operation = "MULTIPLY"
    links.new(edge.outputs["Result"], mul.inputs[0])
    links.new(low.outputs["Result"], mul.inputs[1])
    bsdf.inputs["Emission Color"].default_value = (*L.hex_to_rgb("#8f6bff"), 1)
    links.new(mul.outputs[0], bsdf.inputs["Emission Strength"])
    # fade out toward the edge of the canvas so it sits on the game's snow
    dist = nodes.new("ShaderNodeVectorMath")
    dist.operation = "LENGTH"
    links.new(geo.outputs["Position"], dist.inputs[0])
    fade = nodes.new("ShaderNodeMapRange")
    fade.inputs["From Min"].default_value = radius * 0.97
    fade.inputs["From Max"].default_value = radius * 0.8
    links.new(dist.outputs["Value"], fade.inputs["Value"])
    links.new(fade.outputs["Result"], bsdf.inputs["Alpha"])
    mat.blend_method = "BLEND"
    obj.data.materials.append(mat)
    return obj


def crater_floor():
    crater_mesh()
    rng = L.rng_for("shards", 5)
    # glass shards thrown out by the impact
    for i in range(26):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(9, 24)
        kind = ("violet", "cyan", "obsidian")[i % 3]
        gem = L.mat_crystal(f"shard{i}", "#8a4cf0" if kind == "violet" else "#3fcfef", glow=0.25) if kind != "obsidian" else L.mat_solid("obs", "#17161d", rough=0.08, coat=1)
        c = L.crystal(f"shard{i}", gem, rng.uniform(0.18, 0.35), rng.uniform(0.3, 0.9), 0.4, rng)
        z = -2.0 if d < 18 else 0.6
        L.place(c, (math.cos(a) * d, math.sin(a) * d, z), tilt=math.radians(rng.uniform(50, 80)), toward=a)
    # stairway down to the Geode Vault, cut into the north slope
    sx, sy = P.CRATER_STAIRS
    stone = mat_textured("stairstone", "#3b3646", "#5c5668", scale=2.5)
    for k in range(9):
        L.box(f"step{k}", stone, (4.0, 0.62, 0.6), (sx, sy + 2.6 - k * 0.6, 0.4 - k * 0.32))
    frame = L.mat_snowy("frame", "#2f2b38", snow_from=0.7, snow_to=0.9)
    for x, y, ex, ey in P.CRATER["walls"]:
        L.box("stairwall", frame, (ex * 2, ey * 2, 1.6), (x, y, -0.4))
    lantern = mat_glow("lantern", "#b9f3ff", 12)
    for x in (-3.4, 3.4):
        L.box("post", frame, (0.6, 0.6, 2.0), (sx + x, sy + 3.4, 0))
        bpy.ops.mesh.primitive_ico_sphere_add(radius=0.35, location=(sx + x, sy + 3.4, 2.25))
        bpy.context.active_object.data.materials.append(lantern)
        lamp((sx + x, sy + 2.5, 2.4), "#a8eaff", 60, 0.3)
    dark = mat_glow("abyss", "#05040a", 0.0)
    L.box("abyss", dark, (4.0, 2.0, 0.05), (sx, sy - 2.4, -2.6))


def meteor():
    rng = L.rng_for("meteor", 11)
    rock = mat_textured("meteorrock", "#1a1620", "#3a3044", scale=1.6, rough=0.45, bump=0.6)
    vein = mat_glow("vein", "#a98bff", 7)
    body = L.rock("meteor", rock, 3.0, 2.4, rng, subdiv=3, rough=0.2)
    body.location.z = -0.2
    for i in range(7):
        a = i * math.tau / 7 + rng.uniform(-0.3, 0.3)
        gem = L.crystal(f"mc{i}", L.mat_crystal(f"mcm{i}", "#7f5cff" if i % 2 else "#3fcfef", glow=0.5), rng.uniform(0.35, 0.6), rng.uniform(1.4, 3.0), 0.9, rng)
        L.place(gem, (math.cos(a) * 1.6, math.sin(a) * 1.6, 1.0), tilt=math.radians(rng.uniform(25, 50)), toward=a)
    for i in range(5):
        a = rng.uniform(0, math.tau)
        bpy.ops.mesh.primitive_ico_sphere_add(radius=0.22, location=(math.cos(a) * 2.6, math.sin(a) * 2.6, 1.3))
        bpy.context.active_object.data.materials.append(vein)
    lamp((0, 0, 4.5), "#b69cff", 220, 1.0)


def vault_floor():
    underground_lighting(0.3)
    cx, cy = P.VAULT_CENTER
    rx, ry = P.VAULT_RADII
    rock = mat_textured("caverock", "#120f17", "#262130", scale=0.8, bump=0.5)
    floor_slab("bedrock", rock, 0, 2, 60, 46, z=0.6, depth=0.4)
    # the cave: an elliptical hollow in the rock
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=1, depth=2, location=(cx, cy, 0.6))
    hole = bpy.context.active_object
    hole.scale = (rx, ry, 1)
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 13, 0.6))
    tunnel = bpy.context.active_object
    tunnel.scale = (6.0, 12.0, 2)
    for cutter in (hole, tunnel):
        mod = bpy.data.objects["bedrock"].modifiers.new("cut", "BOOLEAN")
        mod.object = cutter
        mod.operation = "DIFFERENCE"
        cutter.hide_render = True
    ground = mat_textured("cavefloor", "#5a5068", "#8a7d9e", scale=1.2, bump=0.3)
    floor_slab("cavefloor", ground, 0, 2, 60, 46, z=-0.1, depth=0.1)
    sx, sy = P.CRATER_STAIRS
    stone = mat_textured("stairstone", "#3b3646", "#5c5668", scale=2.5)
    for k in range(9):
        L.box(f"step{k}", stone, (4.0, 0.62, 0.25), (sx, sy + 2.6 - k * 0.6, 0.0))
    for x, y, ex, ey in P.VAULT["walls"]:
        L.box("stairwall", rock, (ex * 2, ey * 2, 1.4), (x, y, 0))
    # glowing geodes lining the cave wall
    rng = L.rng_for("geode", 2)
    for i in range(34):
        a = i * math.tau / 34 + rng.uniform(-0.05, 0.05)
        x, y = cx + math.cos(a) * (rx - 0.4), cy + math.sin(a) * (ry - 0.4)
        if abs(x) < 4.5 and y > 0:
            continue
        kind = "#8a4cf0" if i % 3 else "#3fcfef"
        gem = L.mat_crystal(f"geode{i}", kind, glow=0.9)
        for k in range(3):
            c = L.crystal(f"g{i}{k}", gem, rng.uniform(0.25, 0.45), rng.uniform(0.6, 1.6), 0.5, rng)
            L.place(c, (x + rng.uniform(-0.4, 0.4), y + rng.uniform(-0.4, 0.4), 0.0), tilt=math.radians(rng.uniform(30, 60)), toward=a + math.pi + rng.uniform(-0.6, 0.6))
        if i % 2 == 0:
            lamp((x * 0.9, y * 0.9, 1.8), "#b48cff" if i % 4 else "#8cefff", 140, 0.6)
    # an underground pool in the middle, lit from below
    water = L.mat_crystal("pool", "#2e7fa8", glow=1.2, transmission=0.0, rough=0.02)
    bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1, depth=0.05, location=(cx, cy - 1.5, 0.02))
    pool = bpy.context.active_object
    pool.scale = (5.5, 3.2, 1)
    pool.data.materials.append(water)
    lamp((cx, cy - 1.5, 3.0), "#9fe8ff", 300, 2.0)
    lamp((0, 10, 3.5), "#d6e9ff", 120, 1.0)


# ---------------------------------------------------------------- Frostbite Outpost + Bunker


def sandbag_wall(x0, y0, x1, y1, rows=2):
    """Burlap sandbags in staggered rows, a dusting of snow on top."""
    bag = L.mat_snowy("sandbag", "#8a7350", rough=0.95, snow_from=0.93, snow_to=1.05, patch=0.5)
    length = math.hypot(x1 - x0, y1 - y0)
    ang = math.atan2(y1 - y0, x1 - x0)
    n = int(length / 1.05) + 1
    for r in range(rows):
        for k in range(n - (r % 2)):
            t = (k + 0.5 * (r % 2)) / max(1, n - 1)
            # build each bag at the origin, then move and turn it in place
            b = L.box("bag", bag, (1.0, 0.62, 0.36), (0, 0, 0), bevel=0.14)
            b.location = (x0 + (x1 - x0) * t, y0 + (y1 - y0) * t, r * 0.34)
            b.rotation_euler = (0, 0, ang + (0.08 if (k + r) % 2 else -0.08))


def outpost_floor():
    concrete = mat_textured("pad", "#878d96", "#a9afb8", scale=1.4, bump=0.2)
    pad = floor_slab("pad", concrete, 0, 2, 18, 16, z=-0.05, depth=0.06)
    # a hole in the pad where the stairs go down
    bpy.ops.mesh.primitive_cube_add(size=1, location=(P.FROST_STAIRS[0], P.FROST_STAIRS[1] - 0.4, 0))
    hole = bpy.context.active_object
    hole.scale = (5.0, 6.4, 1)
    cut = pad.modifiers.new("stairs", "BOOLEAN")
    cut.object = hole
    cut.operation = "DIFFERENCE"
    hole.hide_render = True
    joint = L.mat_solid("joint", "#4c5058", rough=0.9)
    for x in (-6, 6):
        L.box("joint", joint, (0.12, 16, 0.02), (x, 2, 0.0))
    for y in (-3, 3.5):
        L.box("joint", joint, (18, 0.12, 0.02), (0, y, 0.0))
    stain = L.mat_solid("stain", "#5a5d63", rough=0.95)
    for x, y, r in ((-6.5, -1.5, 1.3), (5.5, 7.5, 0.9), (7.0, -2.5, 1.1)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=r, depth=0.01, location=(x, y, 0.01))
        bpy.context.active_object.scale = (1, 0.7, 1)
        bpy.context.active_object.data.materials.append(stain)
    # painted landing circle and lines
    yellow = L.mat_solid("paint", "#e6b422", rough=0.6)
    bpy.ops.mesh.primitive_torus_add(major_radius=2.6, minor_radius=0.12, location=(-6.5, 4.5, 0.03))
    bpy.context.active_object.scale = (1, 1, 0.05)
    bpy.context.active_object.data.materials.append(yellow)
    text("H", (-6.5, 4.5, 0.03), 2.6, yellow, extrude=0.01)
    # dashed guide line from the south gate around to the bunker door
    for k in range(6):
        L.box("lane", yellow, (0.22, 0.9, 0.02), (4.6, -4.8 + k * 1.7, 0.0))
    sx, sy = P.FROST_STAIRS
    steel = L.mat_solid("steps", "#4b5058", metallic=0.7, rough=0.35)
    lip = L.mat_solid("lip", "#d9a21b", rough=0.5)
    for k in range(9):
        L.box(f"step{k}", steel, (4.6, 0.62, 0.3), (sx, sy + 2.6 - k * 0.6, -k * 0.35))
        L.box(f"lip{k}", lip, (4.6, 0.08, 0.31), (sx, sy + 2.6 - k * 0.6 + 0.27, -k * 0.35))
    dark = mat_glow("abyss", "#05060a", 0.0)
    L.box("abyss", dark, (4.6, 1.6, 0.05), (sx, sy - 2.2, -3.0))
    lamp((sx, sy - 0.5, 2.2), "#ffe2b0", 60, 0.3)
    wall = mat_textured("concrete", "#7c8189", "#a3a8b0", scale=3.0, bump=0.2)
    walls_from(P.OUTPOST["walls"], wall, 2.6)
    # hazard stripes at the top of the stairs
    for k in range(6):
        stripe = L.mat_solid("stripe", "#f2c230" if k % 2 == 0 else "#222222", rough=0.6)
        L.box("stripe", stripe, (0.8, 0.5, 0.04), (sx - 2.0 + k * 0.8, sy + 3.2, 0.0))
    sandbag_wall(-12, -6, -12, 6.5)
    sandbag_wall(12, -6, 12, 6.5)
    sandbag_wall(-12, -6, -5.6, -6)
    sandbag_wall(5.6, -6, 12, -6)


def outpost_roof():
    wall = mat_textured("concrete", "#7c8189", "#a3a8b0", scale=3.0, bump=0.2)
    walls_from(P.OUTPOST["walls"], wall, 2.6)
    roof = L.mat_snowy("bunkerroof", "#737983", rough=0.8, snow_from=0.95, snow_to=1.15, noise_scale=0.7, patch=0.9)
    L.box("roof", roof, (7.6, 10.4, 0.6), (0, 4.6, 2.6), bevel=0.1)
    for x, y, w, h in ((0, -0.5, 7.6, 0.4), (0, 9.7, 7.6, 0.4), (-3.6, 4.6, 0.4, 10.4), (3.6, 4.6, 0.4, 10.4)):
        L.box("parapet", roof, (w, h, 0.45), (x, y, 3.2))
    metal = L.mat_solid("vent", "#5b616b", metallic=0.8, rough=0.35)
    for x, y in ((-1.8, 7.6), (-1.8, 6.2)):
        L.box("ventbox", metal, (1.0, 1.0, 0.7), (x, y, 3.2), bevel=0.06)
        L.box("ventgrill", L.mat_solid("grill", "#2a2e34"), (0.7, 0.7, 0.05), (x, y, 3.92))
    pipe = L.mat_solid("pipe", "#9aa0a8", metallic=0.8, rough=0.3)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.14, depth=6.0, location=(2.4, 5.6, 3.45), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(pipe)
    # camouflage net over the north half
    net = mat_textured("camonet", "#3d4a2c", "#6a6a44", scale=1.1, rough=0.95, bump=0.4)
    bpy.ops.mesh.primitive_plane_add(size=1, location=(-0.3, 1.8, 3.42))
    camo = bpy.context.active_object
    camo.scale = (6.2, 3.6, 1)
    camo.data.materials.append(net)
    # a small radar dish and a red beacon
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1.25, location=(1.2, 7.4, 4.0))
    dish = bpy.context.active_object
    dish.scale = (1, 1, 0.35)
    dish.data.materials.append(L.mat_solid("dish", "#e7ebf0", rough=0.35))
    L.box("dishpost", metal, (0.3, 0.3, 0.8), (1.2, 7.4, 3.2))
    red = mat_glow("beacon", "#ff3030", 10)
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.25, location=(-2.9, 0.0, 3.8))
    bpy.context.active_object.data.materials.append(red)
    crate = L.mat_solid("roofcrate", "#4f5a3a", rough=0.8)
    L.box("roofcrate", crate, (1.4, 0.9, 0.7), (2.2, 1.0, 3.2), bevel=0.05)


def radio_mast():
    steel = L.mat_solid("mast", "#c7ccd4", metallic=0.9, rough=0.3)
    red = L.mat_solid("mastred", "#c62828", rough=0.5)
    # a three-legged lattice mast with red and white bands and a red light on top
    for i in range(3):
        a = i * math.tau / 3
        bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.09, depth=12.4, location=(math.cos(a) * 0.45, math.sin(a) * 0.45, 6.2))
        bpy.context.active_object.data.materials.append(steel)
    for k in range(10):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.48, minor_radius=0.06, location=(0, 0, 0.6 + k * 1.2))
        bpy.context.active_object.data.materials.append(red if k % 2 else steel)
    L.box("base", L.mat_snowy("mastbase", "#7c8189"), (2.2, 2.2, 0.5), (0, 0, 0))
    light = mat_glow("mastlight", "#ff2a2a", 14)
    bpy.ops.mesh.primitive_ico_sphere_add(radius=0.32, location=(0, 0, 12.6))
    bpy.context.active_object.data.materials.append(light)
    # guy wires
    wire = L.mat_solid("wire", "#2a2a2a", rough=0.6)
    for i in range(3):
        a = i * math.tau / 3 + 0.5
        end = Vector((math.cos(a) * 5.5, math.sin(a) * 5.5, 0.05))
        top = Vector((0, 0, 11.0))
        mid = (end + top) / 2
        d = top - end
        bpy.ops.mesh.primitive_cylinder_add(vertices=5, radius=0.03, depth=d.length, location=mid)
        bpy.context.active_object.rotation_euler = d.to_track_quat("Z", "Y").to_euler()
        bpy.context.active_object.data.materials.append(wire)


def frost_floor():
    underground_lighting()
    rock = mat_textured("frostrock", "#1d2129", "#353b46", scale=0.9, bump=0.4)
    floor_slab("bedrock", rock, 0, -8, 44, 40, z=-0.3, depth=0.3)
    concrete = mat_textured("bunkerfloor", "#5d636c", "#7a8089", scale=2.2, bump=0.15)
    for cx, cy, w, h in ((0, 2.6, 6, 9.6), (0, -8.2, 6, 13.4), (-10.5, -7, 15, 11), (10.5, -7, 15, 11), (0, -19.5, 24, 10)):
        floor_slab("room", concrete, cx, cy, w, h, z=-0.05, depth=0.06)
    wall = mat_textured("bunkerwall", "#6b717a", "#8c929b", scale=3.0, bump=0.2)
    walls_from(P.FROST["walls"], wall, 3.0)
    sx, sy = P.FROST_STAIRS
    steel = L.mat_solid("steps", "#4b5058", metallic=0.7, rough=0.35)
    for k in range(9):
        L.box(f"step{k}", steel, (5.6, 0.62, 0.25), (sx, sy + 2.6 - k * 0.6, 0.0))
    # painted floor markings
    yellow = L.mat_solid("paint", "#e8b923", rough=0.6)
    for y in range(-14, -2, 2):
        L.box("mark", yellow, (0.25, 1.0, 0.02), (0, y, 0.0))
    # armory racks, bunks, radio desk
    metal = L.mat_solid("rack", "#4a5058", metallic=0.6, rough=0.4)
    olive = L.mat_solid("olive", "#4f5a3a", rough=0.8)
    blanket = L.mat_solid("blanket", "#2f4a6b", rough=0.9)
    for x, y, ex, ey in P.FROST["solids"]:
        L.box("solid", metal, (ex * 2, ey * 2, 1.4), (x, y, 0))
    for y in (-9.5, -4.4):
        L.box("blanket", blanket, (2.8, 3.6, 0.12), (15.3, y, 1.4))
        L.box("pillow", L.mat_solid("pillow", "#e6e6e6"), (2.0, 0.9, 0.2), (15.3, y + 1.6, 1.45))
    for k in range(4):
        L.box("gun", olive, (0.5, 1.6, 0.2), (-15.4, -9.6 + k * 1.75, 1.4))
    screen = mat_glow("screen", "#58f5a2", 2.5)
    for x in (-3.5, 0, 3.5):
        L.box("screen", screen, (2.0, 0.3, 0.9), (x, -22.9, 1.4))
    # cold strip lights along the ceiling
    for x, y in ((0, 1.0), (0, -6.0), (0, -12.0), (-10.5, -7), (10.5, -7), (-6, -19.5), (6, -19.5)):
        lamp((x, y, 3.6), "#dfeaff", 220, 0.8)
    alarm = mat_glow("alarm", "#ff3b30", 6)
    for x, y in ((-11.5, -15), (11.5, -15)):
        bpy.ops.mesh.primitive_ico_sphere_add(radius=0.3, location=(x, y, 2.6))
        bpy.context.active_object.data.materials.append(alarm)


# ---------------------------------------------------------------- The Heart

HEART_EXITS = [45, 135, 270]  # must match shared/defs/mapObjects/buildings/prismfallBuildingDefs.ts
HEART_GAP = 12  # degrees each side of an exit


def heart_floor():
    """The shattered geode: obsidian shell, crystal-lined rim, glass floor over the core."""
    import bmesh as _bm

    rng = L.rng_for("heart", 5)
    # cobbled snow apron outside the shell
    apron = mat_textured("apron", "#b9c3d0", "#dfe6ee", scale=1.6, bump=0.25)
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=33.5, depth=0.1, location=(0, 0, -0.06))
    bpy.context.active_object.data.materials.append(apron)
    # violet glass chamber floor, cut into cells
    glass = bpy.data.materials.new("chamberglass")
    glass.use_nodes = True
    nt = glass.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.08
    bsdf.inputs["Coat Weight"].default_value = 1.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 0.42
    nt.links.new(coord.outputs["Object"], vor.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb("#c9a6ff"), 1)
    ramp.color_ramp.elements[1].position = 0.04
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb("#3a2468"), 1)
    nt.links.new(vor.outputs["Distance"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    edge = nt.nodes.new("ShaderNodeMapRange")
    edge.inputs["From Min"].default_value = 0.05
    edge.inputs["From Max"].default_value = 0.0
    edge.inputs["To Max"].default_value = 1.6
    nt.links.new(vor.outputs["Distance"], edge.inputs["Value"])
    bsdf.inputs["Emission Color"].default_value = (*L.hex_to_rgb("#a77bff"), 1)
    nt.links.new(edge.outputs["Result"], bsdf.inputs["Emission Strength"])
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=20.5, depth=0.1, location=(0, 0, 0.0))
    bpy.context.active_object.data.materials.append(glass)
    # the white-hot core under a glass lens, in a gold ring
    core = mat_glow("heartcore", "#f2fdff", 9.0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=6.2, depth=0.05, location=(0, 0, 0.06))
    bpy.context.active_object.data.materials.append(core)
    halo = mat_glow("heartrim", "#8ff0ff", 3.5)
    bpy.ops.mesh.primitive_torus_add(major_radius=7.6, minor_radius=0.5, location=(0, 0, 0.08))
    bpy.context.active_object.scale = (1, 1, 0.2)
    bpy.context.active_object.data.materials.append(halo)
    gold = L.mat_solid("heartgold", "#d9a93a", metallic=0.9, rough=0.25)
    bpy.ops.mesh.primitive_torus_add(major_radius=9.5, minor_radius=0.28, location=(0, 0, 0.1))
    bpy.context.active_object.scale = (1, 1, 0.4)
    bpy.context.active_object.data.materials.append(gold)
    # the obsidian shell: jagged arcs between the exits
    shell = L.mat_solid("obsidianshell", "#141219", rough=0.18, coat=1.0)
    exits = sorted(HEART_EXITS)
    for i, e in enumerate(exits):
        start = e + HEART_GAP
        end = (exits[(i + 1) % len(exits)] + (360 if i == len(exits) - 1 else 0)) - HEART_GAP
        steps = int((end - start) / 4)
        bm = _bm.new()
        rows = []
        for k in range(steps + 1):
            a = math.radians(start + (end - start) * k / steps)
            c, sn = math.cos(a), math.sin(a)
            h = rng.uniform(2.2, 3.6)
            ri = 20.0 + rng.uniform(-0.3, 0.3)
            ro = 28.0 + rng.uniform(-0.3, 0.2)
            rows.append([
                bm.verts.new((c * ri, sn * ri, 0)),
                bm.verts.new((c * (ri + 1.2), sn * (ri + 1.2), h * 0.85)),
                bm.verts.new((c * 24.0, sn * 24.0, h)),
                bm.verts.new((c * (ro - 1.4), sn * (ro - 1.4), h * 0.7)),
                bm.verts.new((c * ro, sn * ro, 0)),
            ])
        for k in range(steps):
            for j in range(4):
                bm.faces.new((rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1]))
        bm.faces.new(list(reversed(rows[0])))
        bm.faces.new(rows[-1])
        _bm.ops.recalc_face_normals(bm, faces=bm.faces)
        L.new_object(f"shell{i}", bm, shell)
        # crystals growing inward from the rim, and lights along the top
        gems = [L.mat_crystal(f"rimgem{i}{n}", c, glow=0.6) for n, c in enumerate(("#9a5cff", "#3fcfef", "#3fe0c2"))]
        a = start + 3
        while a < end - 3:
            r = math.radians(a)
            for n in range(rng.randint(1, 3)):
                cr = L.crystal(f"rim{i}{a}{n}", gems[rng.randint(0, 2)], rng.uniform(0.3, 0.55), rng.uniform(1.0, 2.6), 0.6, rng)
                L.place(cr, (math.cos(r) * 20.6, math.sin(r) * 20.6, 0.2), tilt=math.radians(rng.uniform(40, 70)), toward=r + math.pi + rng.uniform(-0.4, 0.4))
            a += rng.uniform(5, 9)
        pts = [(math.cos(math.radians(start + (end - start) * k / 24)) * 26.6, math.sin(math.radians(start + (end - start) * k / 24)) * 26.6) for k in range(25)]
        string_lights(pts, 3.0, spacing=1.0, size=0.2)
    lamp((0, 0, 3.0), "#d8f6ff", 900, 3.0)


# name: (builder, canvas (w, h) in units, centre, pixels per unit, flat render?)
PLAN_ASSETS = {
    "heart-floor": (heart_floor, (70, 70), (0, 0), 16),
    "workshop-floor": (workshop_floor, (64, 36), (7.5, 0), 32),
    "workshop-roof": (lambda: workshop_shell(True), (56, 44), (2.5, -3.0), 32),
    "crater-floor": (crater_floor, (60, 60), (0, 0), 16),
    "vault-floor": (vault_floor, (50, 40), (0, 0.5), 20),
    "outpost-floor": (outpost_floor, (28, 22), (0, 2), 20),
    "outpost-roof": (outpost_roof, (14, 18), (1.5, 3.0), 24),
    "frost-floor": (frost_floor, (40, 36), (0, -8), 20),
}
