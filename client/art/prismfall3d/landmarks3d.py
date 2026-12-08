"""
The first Prismfall landmarks, rebuilt in 3D. Each matches the layout of its
building in shared/defs/mapObjects/buildings/prismfallBuildingDefs.ts (walls,
pool, river, posts), so the collision stays where it was.
Rendered by render_all.py (registry LANDMARK_ASSETS).
"""

import math

import bpy
from mathutils import Vector

import build_plans as B
import lib3d as L
import northpole as N


def ring(name, mat, cx, cy, outer, inner, top, bottom=-8.0):
    """A rectangular frame (outer/inner half sizes) whose top is at `top`."""
    (ax, ay), (bx, by) = outer, inner
    h = top - bottom
    L.box(f"{name}n", mat, (2 * ax, ay - by, h), (cx, cy + (ay + by) / 2, bottom))
    L.box(f"{name}s", mat, (2 * ax, ay - by, h), (cx, cy - (ay + by) / 2, bottom))
    L.box(f"{name}e", mat, (ax - bx, 2 * by, h), (cx + (ax + bx) / 2, cy, bottom))
    L.box(f"{name}w", mat, (ax - bx, 2 * by, h), (cx - (ax + bx) / 2, cy, bottom))


def fade_edge(radius):
    """Transparent ground beyond the art, so it sits on the game's snow."""
    bpy.data.objects["shadow_catcher"].hide_render = False


# ---------------------------------------------------------------- Mirror Quarry


def quarry_floor():
    cx, cy = 5.5, -1.5
    rock = L.mat_snowy("quarryrock", "#8fa3b0", rough=0.7, snow_from=0.9, snow_to=1.05, noise_scale=0.8, patch=0.8)
    cut = B.mat_brick("cutstone", "#a9c3cf", "#7d93a0", scale=0.45, row=0.3, width=0.9, rough=0.6)
    gravel = B.mat_textured("road", "#8a8173", "#a89f90", scale=4.0, bump=0.3)
    ice = B.mat_textured("poolice", "#bdf3ff", "#7fd3ea", scale=0.6, rough=0.05, bump=0.05)
    # the service road loop on the rim
    ring("road", gravel, cx, cy, (28.5, 22.5), (24.5, 18.5), 0.0)
    # terraces stepping down to the frozen pool
    levels = [((24.5, 18.5), (19.5, 14.5), -1.3), ((19.5, 14.5), (14.5, 10.5), -2.6), ((14.5, 10.5), (9.8, 5.9), -3.9)]
    for i, (outer, inner, top) in enumerate(levels):
        ring(f"terrace{i}", cut if i % 2 else rock, cx, cy, outer, inner, top)
    L.box("pool", ice, (19.6, 11.8, 0.3), (cx, cy, -4.6))
    # mine-cart rails on the first terrace, cut blocks waiting on the second
    rail = L.mat_solid("rail", "#4a4f57", metallic=0.8, rough=0.35)
    for dy in (-0.45, 0.45):
        L.box("rail", rail, (34, 0.12, 0.1), (cx, cy + 16.5 + dy, -1.3))
    rng = L.rng_for("blocks", 3)
    for k in range(9):
        a = k * math.tau / 9
        x, y = cx + math.cos(a) * 16.5, cy + math.sin(a) * 12.2
        b = L.box("block", cut, (1.4, 1.1, 0.9), (0, 0, 0), bevel=0.05)
        b.location = (x, y, -2.6)
        b.rotation_euler = (0, 0, rng.uniform(0, 1.5))
    # lights along the road
    glow = B.mat_glow("roadlamp", "#ffe2a8", 10)
    post = L.mat_solid("lamppost", "#2a2d33", metallic=0.6)
    for k in range(16):
        t = k / 16
        per = 2 * (53 + 41)
        d = t * per
        if d < 53:
            x, y = cx - 26.5 + d, cy + 20.5
        elif d < 94:
            x, y = cx + 26.5, cy + 20.5 - (d - 53)
        elif d < 147:
            x, y = cx + 26.5 - (d - 94), cy - 20.5
        else:
            x, y = cx - 26.5, cy - 20.5 + (d - 147)
        L.box("post", post, (0.25, 0.25, 2.0), (x * 1.04 - cx * 0.04, y * 1.05 - cy * 0.05, 0))
        L.box("bulb", glow, (0.45, 0.45, 0.3), (x * 1.04 - cx * 0.04, y * 1.05 - cy * 0.05, 2.0))
    # the lower path behind the big formation in the north-west
    L.box("lowerpath", gravel, (16, 3.2, 0.1), (-31, 24, -0.05))
    # angular cyan cuts: crystal exposed along every terrace wall, cut into flat facets
    import style as S

    dark = S.mat_flat("M_QuarryCut_Dark", "cyan_deep")
    sat = S.mat_flat("M_QuarryCut_Saturated", "cyan")
    bright = S.mat_flat("M_QuarryCut_Bright", "cyan_bright", 1.1)
    for i, (outer, inner, top) in enumerate(levels):
        ax, ay = inner
        per = 4 * (ax + ay)
        n = int(per / 2.3)
        for k in range(n):
            d = (k + rng.uniform(0.2, 0.8)) / n * per
            # walk the rectangle of the terrace's inner edge
            if d < 2 * ax:
                x, y, nx, ny = cx - ax + d, cy + ay, 0, -1
            elif d < 2 * ax + 2 * ay:
                x, y, nx, ny = cx + ax, cy + ay - (d - 2 * ax), -1, 0
            elif d < 4 * ax + 2 * ay:
                x, y, nx, ny = cx + ax - (d - 2 * ax - 2 * ay), cy - ay, 0, 1
            else:
                x, y, nx, ny = cx - ax, cy - ay + (d - 4 * ax - 2 * ay), 1, 0
            bpy.ops.mesh.primitive_cylinder_add(vertices=rng.choice((4, 5, 6)), radius=rng.uniform(0.35, 0.75), depth=rng.uniform(1.0, 2.4), location=(x + nx * 0.4, y + ny * 0.4, top - 0.9))
            cut_gem = bpy.context.active_object
            cut_gem.name = f"Quarry_CyanCut_{i}_{k:02d}"
            heading = math.atan2(ny, nx)
            cut_gem.rotation_euler = (math.radians(rng.uniform(55, 80)) * (1 if nx or ny else 1), 0, heading + math.pi / 2 + rng.uniform(-0.3, 0.3))
            S.shade_flat(cut_gem)
            bpy.context.view_layer.update()
            for m in (dark, sat, bright):
                cut_gem.data.materials.append(m)
            mw = cut_gem.matrix_world.to_3x3()
            normals = [(mw @ poly.normal).normalized() for poly in cut_gem.data.polygons]
            key = Vector((-0.5, 0.5, 0.7)).normalized()
            best = max(range(len(normals)), key=lambda j: normals[j].dot(key))
            for j, poly in enumerate(cut_gem.data.polygons):
                poly.material_index = 2 if j == best else (1 if normals[j].z > 0.3 else 0)
    # snow piled at the foot of each terrace wall
    snow = N.snow_mat()
    for i, (outer, inner, top) in enumerate(levels):
        ax, ay = inner
        L.box(f"drift{i}", snow, (2 * ax - 2, 0.6, 0.25), (cx, cy + ay + 0.3, top - 1.3 - 0.05))


# ---------------------------------------------------------------- Violet Hollows

# where the cave's entrances are (gaps in HOLLOWS_WALLS): south and west
CAVE_MOUTHS = [(0.0, -20.6), (-26.6, 0.0)]


def hill_material():
    """Snow on the gentle tops, dark violet rock on the steep sides, a soft blend between."""
    mat = bpy.data.materials.new("M_Hollows_Hill")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.8
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Normal"], sep.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.18
    noise.inputs["Detail"].default_value = 1.0
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    add.inputs[1].default_value = 0.12
    nt.links.new(noise.outputs["Fac"], add.inputs[0])
    nt.links.new(sep.outputs["Z"], add.inputs[2])
    snow = nt.nodes.new("ShaderNodeMapRange")
    snow.inputs["From Min"].default_value = 0.6
    snow.inputs["From Max"].default_value = 0.78
    snow.interpolation_type = "SMOOTHSTEP"
    nt.links.new(add.outputs["Value"], snow.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(snow.outputs["Result"], mix.inputs["Factor"])
    mix.inputs[6].default_value = (*L.hex_to_rgb("#6a6784"), 1)
    mix.inputs[7].default_value = (*L.hex_to_rgb("#eef3f9"), 1)
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    return mat


def violet_well(name, radius):
    """Looking down into the glowing cave: near-black violet in the middle, bright violet at the rim."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.1
    coord = nt.nodes.new("ShaderNodeTexCoord")
    length = nt.nodes.new("ShaderNodeVectorMath")
    length.operation = "LENGTH"
    nt.links.new(coord.outputs["Object"], length.inputs[0])
    # 0 at the centre, 1 at the rim of a disc of this radius
    norm = nt.nodes.new("ShaderNodeMath")
    norm.operation = "DIVIDE"
    norm.inputs[1].default_value = radius
    nt.links.new(length.outputs["Value"], norm.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb("#1e0a40"), 1)
    mid = ramp.color_ramp.elements.new(0.7)
    mid.color = (*L.hex_to_rgb("#3a1a78"), 1)
    rim = ramp.color_ramp.elements.new(0.92)
    rim.color = (*L.hex_to_rgb("#8a5cf6"), 1)
    ramp.color_ramp.elements[-1].color = (*L.hex_to_rgb("#c9b0ff"), 1)
    nt.links.new(norm.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    return mat


HOLLOWS_WALLS = [(0, 21.25, 28.5, 1.25), (-16.25, -21.25, 12.25, 1.25), (16.25, -21.25, 12.25, 1.25), (27.25, 0, 1.25, 20), (-27.25, -12, 1.25, 8), (-27.25, 12, 1.25, 8)]


def hollows_floor():
    B.underground_lighting(0.35)
    bpy.data.objects["shadow_catcher"].hide_render = True
    bpy.context.scene.render.film_transparent = True
    floor = B.mat_textured("hollowfloor", "#3b3150", "#5e5278", scale=1.0, bump=0.4)
    B.floor_slab("floor", floor, 0, 0, 56, 44, z=-0.1, depth=0.1)
    rock = B.mat_textured("hollowrock", "#26222e", "#3e3848", scale=0.7, bump=0.6)
    B.walls_from(HOLLOWS_WALLS, rock, 2.6)
    rng = L.rng_for("hollowgems", 8)
    for i in range(30):
        side = i % 4
        t = rng.uniform(-0.9, 0.9)
        x, y = [(t * 25, 19), (t * 25, -19), (25.5, t * 18), (-25.5, t * 18)][side]
        if side == 3 and abs(y) < 4.5 or side == 1 and abs(x) < 4.5:
            continue
        gem = L.mat_crystal(f"hg{i}", "#9a5cff" if i % 3 else "#3fcfef", glow=1.0)
        for k in range(3):
            c = L.crystal(f"hc{i}{k}", gem, rng.uniform(0.25, 0.5), rng.uniform(0.8, 2.0), 0.5, rng)
            L.place(c, (x + rng.uniform(-0.6, 0.6), y + rng.uniform(-0.6, 0.6), 0), tilt=math.radians(rng.uniform(25, 55)), toward=math.atan2(-y, -x) + rng.uniform(-0.6, 0.6))
        if i % 2 == 0:
            B.lamp((x * 0.9, y * 0.9, 1.6), "#b48cff" if i % 4 else "#8cefff", 120, 0.6)
    # daylight falling through the skylight: a real light from above (a soft
    # pool on the stone) on a low drift of snow that blew in, its rim thinning
    # out into the cave floor
    data = bpy.data.lights.new("skylight_daylight", "AREA")
    data.shape = "DISK"
    data.size = 6.0
    data.energy = SKYLIGHT_POWER
    data.spread = math.radians(80)
    data.color = L.hex_to_rgb("#eef3ff")
    day = bpy.data.objects.new("Skylight_Daylight", data)
    bpy.context.scene.collection.objects.link(day)
    # from the north-west like the sun outside, so the drift's lumps get shading
    day.location = (-2.6, 2.6, 7.5)
    day.rotation_euler = (Vector((2.6, -2.6, -7.5)).to_track_quat("-Z", "Y")).to_euler()
    skylight_drift(rng)


SKYLIGHT_POWER = 150


def drift_material():
    mat = bpy.data.materials.new("M_Skylight_Drift")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Base Color"].default_value = (*L.hex_to_rgb("#e8edf8"), 1)
    b.inputs["Roughness"].default_value = 0.6
    coord = nt.nodes.new("ShaderNodeTexCoord")
    # wind-packed lumps
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.6
    noise.inputs["Detail"].default_value = 6
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.3
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    # a few ice glints catching the daylight
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 9.0
    nt.links.new(coord.outputs["Object"], vor.inputs["Vector"])
    spark = nt.nodes.new("ShaderNodeMapRange")
    spark.inputs["From Min"].default_value = 0.0
    spark.inputs["From Max"].default_value = 0.03
    spark.inputs["To Min"].default_value = 1.2
    spark.inputs["To Max"].default_value = 0.0
    nt.links.new(vor.outputs["Distance"], spark.inputs["Value"])
    b.inputs["Emission Color"].default_value = (*L.hex_to_rgb("#e9fbff"), 1)
    nt.links.new(spark.outputs["Result"], b.inputs["Emission Strength"])
    # the rim thins out, patchily, into the floor
    rim = nt.nodes.new("ShaderNodeAttribute")
    rim.attribute_type = "GEOMETRY"
    rim.attribute_name = "drift_rim"
    patchy = nt.nodes.new("ShaderNodeMath")
    patchy.operation = "MULTIPLY_ADD"
    patchy.inputs[1].default_value = 0.22
    nt.links.new(noise.outputs["Fac"], patchy.inputs[0])
    nt.links.new(rim.outputs["Fac"], patchy.inputs[2])
    fade = nt.nodes.new("ShaderNodeMapRange")
    fade.interpolation_type = "SMOOTHSTEP"
    fade.inputs["From Min"].default_value = 1.0
    fade.inputs["From Max"].default_value = 1.1
    fade.inputs["To Min"].default_value = 1.0
    fade.inputs["To Max"].default_value = 0.0
    nt.links.new(patchy.outputs["Value"], fade.inputs["Value"])
    clear = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(fade.outputs["Result"], mix.inputs["Fac"])
    nt.links.new(clear.outputs[0], mix.inputs[1])
    nt.links.new(b.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
    mat.diffuse_color = (*L.hex_to_rgb("#f2f5ff"), 1)
    return mat


def skylight_drift(rng, radius=4.9, height=0.6, rings=22, segs=112):
    """A low, lumpy, uneven-edged mound of snow under the skylight."""
    import bmesh

    ph = [rng.uniform(0, math.tau) for _ in range(4)]

    def rim(a):
        return radius * (1 + 0.1 * math.sin(3 * a + ph[0]) + 0.06 * math.sin(5 * a + ph[1]) + 0.035 * math.sin(11 * a + ph[2]))

    bm = bmesh.new()
    layer = bm.verts.layers.float.new("drift_rim")
    centre = bm.verts.new((0, 0, height + 0.01))
    centre[layer] = 0.0
    grid = []
    for i in range(1, rings + 1):
        f = i / rings
        row = []
        for j in range(segs):
            a = j / segs * math.tau
            r = rim(a) * f
            x, y = r * math.cos(a), r * math.sin(a)
            lump = 1 + 0.4 * math.sin(1.3 * x + ph[3]) * math.sin(1.1 * y - ph[3]) + 0.12 * math.sin(3.1 * x - 2.3 * y + ph[0])
            v = bm.verts.new((x, y, height * (1 - f * f) ** 1.3 * lump + 0.01))
            v[layer] = f
            row.append(v)
        grid.append(row)
    for j in range(segs):
        bm.faces.new((centre, grid[0][j], grid[0][(j + 1) % segs]))
    for i in range(rings - 1):
        for j in range(segs):
            k = (j + 1) % segs
            bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][k], grid[i][k]))
    me = bpy.data.meshes.new("Skylight_Drift")
    bm.to_mesh(me)
    bm.free()
    for p in me.polygons:
        p.use_smooth = True
    o = bpy.data.objects.new("Skylight_Drift", me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(drift_material())
    return o


def hollows_roof():
    """A snowy rock mountain over the cave, open at the skylight."""
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=120, y_subdivisions=100, size=1)
    hill = bpy.context.active_object
    hill.scale = (60, 48, 1)
    bpy.ops.object.transform_apply(scale=True)
    rng = L.rng_for("mountain", 4)
    bumps = [(rng.uniform(-22, 22), rng.uniform(-16, 16), rng.uniform(2.5, 6), rng.uniform(2.0, 4.5)) for _ in range(26)]
    for v in hill.data.vertices:
        x, y = v.co.x, v.co.y
        ex = max(0.0, 1 - (abs(x) / 28.6) ** 6 - (abs(y) / 22.6) ** 6)
        h = 3.4 * ex ** 0.4 + rng.uniform(-0.25, 0.25) * ex
        for bx, by, r, a in bumps:
            h += a * math.exp(-((x - bx) ** 2 + (y - by) ** 2) / (r * r)) * ex
        if x * x + y * y < 4.2**2:
            h = -0.5  # the skylight
        for mx, my in CAVE_MOUTHS:
            d = math.hypot(x - mx, y - my)
            if d < 6.0:
                h = min(h, -0.6 + 0.6 * (d / 6.0) ** 2 + h * (d / 6.0) ** 2)  # the hill dips into each mouth
        v.co.z = h if ex > 0 else -0.5
    for p in hill.data.polygons:
        p.use_smooth = True
    hill.name = "Hollows_Hill"
    hill.data.materials.append(hill_material())
    # the skylight: a deep violet well glowing up out of the cave, ringed with ice
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=4.2, depth=0.05, location=(0, 0, -0.4))
    well = bpy.context.active_object
    well.name = "Hollows_SkylightWell"
    well.data.materials.append(violet_well("M_Hollows_Well", 4.2))
    # the cave mouths: the same deep violet glow where the hill dips into each opening
    for k, (mx, my) in enumerate(CAVE_MOUTHS):
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=2.7, depth=0.05, location=(mx, my, 0.05))
        mouth = bpy.context.active_object
        mouth.name = f"Hollows_CaveMouth_{k + 1}"
        mouth.scale = (1.0, 0.75, 1.0) if abs(my) > abs(mx) else (0.75, 1.0, 1.0)
        mouth.data.materials.append(violet_well(f"M_Hollows_Mouth_{k + 1}", 2.7))
    glow = B.mat_glow("skyglow", "#8a5cf6", 1.3)
    bpy.ops.mesh.primitive_torus_add(major_radius=3.6, minor_radius=0.35, location=(0, 0, -0.3))
    bpy.context.active_object.data.materials.append(glow)
    ice = L.mat_crystal("skyice", "#bfefff", glow=0.4)
    for k in range(14):
        a = k * math.tau / 14
        c = L.crystal(f"si{k}", ice, 0.25, rng.uniform(0.8, 1.6), 0.5, rng)
        L.place(c, (math.cos(a) * 4.6, math.sin(a) * 4.6, 3.0), tilt=math.radians(rng.uniform(30, 60)), toward=a)


# ---------------------------------------------------------------- Astral Orrery


def brass_band(name, mat, radius, width, height):
    """A flat brass band (rectangular section) with a narrow bevel that catches the light."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=160, radius=radius + width / 2, depth=height, location=(0, 0, height / 2))
    outer = bpy.context.active_object
    outer.name = name
    bpy.ops.mesh.primitive_cylinder_add(vertices=160, radius=radius - width / 2, depth=height * 3, location=(0, 0, height / 2))
    inner = bpy.context.active_object
    mod = outer.modifiers.new("Hollow", "BOOLEAN")
    mod.operation = "DIFFERENCE"
    mod.object = inner
    bpy.context.view_layer.objects.active = outer
    bpy.ops.object.modifier_apply(modifier="Hollow")
    bpy.data.objects.remove(inner)
    bev = outer.modifiers.new("Bevel", "BEVEL")
    bev.width = min(0.05, height * 0.3)
    bev.segments = 2
    bev.limit_method = "ANGLE"
    outer.data.materials.append(mat)
    return outer


def orrery_floor():
    slate = L.mat_solid("slate", "#1d2233", rough=0.25, coat=0.8)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=16, depth=0.4, location=(0, 0, -0.2))
    bpy.context.active_object.data.materials.append(slate)
    gold = L.mat_solid("orrerygold", "#d4a43c", metallic=0.95, rough=0.22)
    for r, w in ((12.5, 0.6), (15.6, 0.45), (10.5, 0.3)):
        brass_band(f"Orrery_Band_{r:.0f}", gold, r, w, 0.16)
    # tick marks round the outer band, a longer one every quarter
    for k in range(48):
        a = k * math.tau / 48
        long = k % 12 == 0
        length = 1.0 if long else 0.5
        rr = 14.2 if long else 14.45
        bpy.ops.mesh.primitive_cube_add(size=1, location=(math.cos(a) * rr, math.sin(a) * rr, 0.08))
        tick = bpy.context.active_object
        tick.name = f"Orrery_Tick_{k:02d}"
        tick.scale = (length, 0.12 if long else 0.08, 0.06)
        tick.rotation_euler = (0, 0, a)
        tick.data.materials.append(gold)
    enamel = L.mat_solid("enamel", "#16245a", rough=0.15, coat=1.0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=10.3, depth=0.1, location=(0, 0, 0.02))
    bpy.context.active_object.data.materials.append(enamel)
    # stars and constellation lines inlaid in the enamel
    rng = L.rng_for("stars", 2)
    star = B.mat_glow("star", "#eaf2ff", 6)
    pts = []
    for k in range(60):
        a = rng.uniform(0, math.tau)
        r = 10 * math.sqrt(rng.random())
        p = (math.cos(a) * r, math.sin(a) * r)
        pts.append(p)
        bpy.ops.mesh.primitive_uv_sphere_add(radius=rng.uniform(0.05, 0.14), segments=6, ring_count=4, location=(p[0], p[1], 0.1))
        bpy.context.active_object.data.materials.append(star)
    line = B.mat_glow("constellation", "#8fb8ff", 2.0)
    for k in range(0, 40, 2):
        (x0, y0), (x1, y1) = pts[k], pts[k + 1]
        if math.hypot(x1 - x0, y1 - y0) > 5:
            continue
        seg = L.box("line", line, (math.hypot(x1 - x0, y1 - y0), 0.05, 0.02), (0, 0, 0))
        seg.location = ((x0 + x1) / 2, (y0 + y1) / 2, 0.08)
        seg.rotation_euler = (0, 0, math.atan2(y1 - y0, x1 - x0))
    # brass armillary rings, tilted so they read as 3D from above
    brass = L.mat_solid("brass", "#b8893a", metallic=0.9, rough=0.3)
    for tilt, spin in ((60, 0), (60, 90), (75, 45)):
        bpy.ops.mesh.primitive_torus_add(major_radius=5.2, minor_radius=0.09, major_segments=96, minor_segments=8, location=(0, 0, 1.2), rotation=(math.radians(tilt), 0, math.radians(spin)))
        bpy.context.active_object.data.materials.append(brass)
    snow = N.snow_mat()
    for k in range(24):
        a = k * math.tau / 24 + rng.uniform(-0.1, 0.1)
        L.rock("rimsnow", snow, rng.uniform(0.6, 1.2), 0.25, rng, subdiv=2, rough=0.1).location = (math.cos(a) * 16.2, math.sin(a) * 16.2, 0)


# ---------------------------------------------------------------- Emberglass Village


def village_floor():
    cobbles = bpy.data.materials.new("villagecobbles")
    cobbles.use_nodes = True
    nt = cobbles.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.7
    coord = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 1.6
    nt.links.new(coord.outputs["Object"], vor.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb("#5a4f48"), 1)
    ramp.color_ramp.elements[1].position = 0.07
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb("#b3a594"), 1)
    nt.links.new(vor.outputs["Distance"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    L.solid_inside(cobbles, L.hex_to_rgb("#8f8273"), 0.5)
    # the square
    bpy.ops.mesh.primitive_cylinder_add(vertices=64, radius=10.5, depth=0.1, location=(0, -5, -0.05))
    bpy.context.active_object.data.materials.append(cobbles)
    # the crooked main street, and lanes up to the houses
    street = [(-48, -10), (-36, -9), (-22, -1), (-8, -6), (8, -4), (22, -6), (36, 2), (48, 3)]
    lanes = [[(-24, -2), (-26, 10)], [(24, -5), (25, 10)], [(-14, -6), (-26, -14)], [(14, -5), (28, -14)]]
    snow = N.snow_mat()
    for path, w in [(street, 5.0)] + [(lane, 3.4) for lane in lanes]:
        for x, y in path:
            bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=w / 2, depth=0.1, location=(x, y, -0.06))
            bpy.context.active_object.data.materials.append(cobbles)
        for (x0, y0), (x1, y1) in zip(path, path[1:]):
            seg = L.box("street", cobbles, (math.hypot(x1 - x0, y1 - y0) + w * 0.6, w, 0.1), (0, 0, 0))
            seg.location = ((x0 + x1) / 2, (y0 + y1) / 2, -0.06)
            seg.rotation_euler = (0, 0, math.atan2(y1 - y0, x1 - x0))
            for side in (-1, 1):
                bank = L.box("bank", snow, (math.hypot(x1 - x0, y1 - y0), 0.7, 0.35), (0, 0, 0), bevel=0.15)
                n = (-(y1 - y0), x1 - x0)
                ln = math.hypot(*n)
                bank.location = ((x0 + x1) / 2 + side * n[0] / ln * w / 2, (y0 + y1) / 2 + side * n[1] / ln * w / 2, -0.05)
                bank.rotation_euler = (0, 0, math.atan2(y1 - y0, x1 - x0))
    # warm light pooled under the lamps
    pool = B.mat_glow("lamplight", "#ffbf6b", 0.6)
    for x, y in ((39, 2.8), (21, -5.8), (6, 1.3), (-7, -7.3), (-22, -0.7), (-40, -9.1)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=2.6, depth=0.01, location=(x, y, 0.01))
        bpy.context.active_object.data.materials.append(pool)


# ---------------------------------------------------------------- Glasswater Crossing


def crossing_floor():
    """The river: dark cold water, ice along the banks, snowy banks, the ford."""
    water = bpy.data.materials.new("river")
    water.use_nodes = True
    nt = water.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.06
    bsdf.inputs["Coat Weight"].default_value = 1.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.inputs["Scale"].default_value = 0.25
    wave.inputs["Distortion"].default_value = 6
    nt.links.new(coord.outputs["Object"], wave.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb("#123f49"), 1)
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb("#2b6f7a"), 1)
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    L.box("water", water, (272, 10.4, 0.2), (0, 0, -0.9))
    bank = L.mat_snowy("riverbank", "#4d5560", snow_from=0.75, snow_to=0.9, noise_scale=0.9, patch=0.6)
    rng = L.rng_for("banks", 2)
    for side in (-1, 1):
        L.box("bank", bank, (276, 1.6, 0.9), (0, side * 5.8, -0.9), bevel=0.3)
        for k in range(70):
            x = rng.uniform(-134, 134)
            L.rock("bankrock", bank, rng.uniform(0.5, 1.1), rng.uniform(0.3, 0.6), rng, subdiv=1, rough=0.25).location = (x, side * rng.uniform(5.4, 6.6), -0.2)
    # ice floes along the banks
    ice = L.mat_crystal("floe", "#dff6ff", glow=0.05, transmission=0.2, rough=0.12)
    for k in range(60):
        x = rng.uniform(-130, 130)
        if abs(x) < 9 or abs(x + 70) < 8:
            continue
        side = rng.choice((-1, 1))
        f = L.box("floe", ice, (rng.uniform(1.2, 3.4), rng.uniform(0.9, 2.2), 0.18), (0, 0, 0), bevel=0.08)
        f.location = (x, side * rng.uniform(2.6, 4.4), -0.75)
        f.rotation_euler = (0, 0, rng.uniform(0, math.pi))
    # the ford upstream: flat stepping stones
    stone = B.mat_textured("fordstone", "#7d8794", "#a3adb8", scale=2.5, bump=0.3)
    for k in range(18):
        x = -70 + rng.uniform(-5, 5)
        y = rng.uniform(-4.6, 4.6)
        L.rock("ford", stone, rng.uniform(0.9, 1.5), 0.35, rng, subdiv=1, rough=0.15).location = (x, y, -0.7)


# name: (builder, canvas (w, h), centre, pixels per unit)
LANDMARK_ASSETS = {
    "quarry-floor": (quarry_floor, (76, 64), (2, 0), 24),
    "hollows-floor": (hollows_floor, (60, 48), (0, 0), 24),
    "hollows-roof": (hollows_roof, (66, 54), (2, -2), 24),
    "orrery-floor": (orrery_floor, (36, 36), (0, 0), 32),
    "village-floor": (village_floor, (100, 84), (0, 0), 12),
    "crossing-floor": (crossing_floor, (280, 18), (0, 0), 10),
}
