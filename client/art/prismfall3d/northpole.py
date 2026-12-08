"""
North Pole: every object of the map, modeled in Blender. Rendered by
render_all.py like the Prismfall art (registries NP_ASSETS and NP_PLAN_ASSETS).
"""

import math

import bmesh
import bpy

import build_plans as B
import lib3d as L
import plans as P

# ---------------------------------------------------------------- materials


def stripes(name, a, b, scale=6.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["Coat Weight"].default_value = 0.8
    coord = nt.nodes.new("ShaderNodeTexCoord")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.bands_direction = "DIAGONAL"
    wave.inputs["Scale"].default_value = scale
    nt.links.new(coord.outputs["Object"], wave.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb(a), 1)
    ramp.color_ramp.elements[1].position = 0.5
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb(b), 1)
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    L.solid_inside(mat, L.hex_to_rgb(b), 0.4)
    return mat


def glossy(color, rough=0.12):
    return L.mat_solid(f"glossy{color}", color, rough=rough, coat=1.0)


def snow_mat():
    return L.mat_snowy("snow", "#ffffff", snow_from=-1, snow_to=0)


def checker(name, a, b, scale=4.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.5
    coord = nt.nodes.new("ShaderNodeTexCoord")
    tex = nt.nodes.new("ShaderNodeTexChecker")
    tex.inputs["Scale"].default_value = scale
    tex.inputs["Color1"].default_value = (*L.hex_to_rgb(a), 1)
    tex.inputs["Color2"].default_value = (*L.hex_to_rgb(b), 1)
    nt.links.new(coord.outputs["Object"], tex.inputs["Vector"])
    nt.links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def sphere(mat, pos, r, squash=1.0, segments=24):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=r, segments=segments, ring_count=segments // 2, location=pos)
    obj = bpy.context.active_object
    obj.scale = (1, 1, squash)
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def tube(mat, pos, r, depth, rot=(0, 0, 0), sides=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=r, depth=depth, location=pos, rotation=rot)
    obj = bpy.context.active_object
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def gable(name, mat, x0, x1, y0, y1, z0, z1, axis="x"):
    """A pitched roof with its ridge along `axis`."""
    bm = bmesh.new()
    if axis == "x":
        ym = (y0 + y1) / 2
        v = [bm.verts.new(c) for c in ((x0, y0, z0), (x1, y0, z0), (x1, ym, z1), (x0, ym, z1), (x0, y1, z0), (x1, y1, z0))]
        faces = [(0, 1, 2, 3), (3, 2, 5, 4), (0, 3, 4), (1, 5, 2), (0, 4, 5, 1)]
    else:
        xm = (x0 + x1) / 2
        v = [bm.verts.new(c) for c in ((x0, y0, z0), (x0, y1, z0), (xm, y1, z1), (xm, y0, z1), (x1, y0, z0), (x1, y1, z0))]
        faces = [(0, 3, 2, 1), (3, 4, 5, 2), (0, 4, 3), (1, 2, 5), (0, 1, 5, 4)]
    for f in faces:
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return L.new_object(name, bm, mat)


def hip(name, mat, x0, x1, y0, y1, z0, z1, inset):
    """A hip roof: four slopes up to a short ridge along x."""
    bm = bmesh.new()
    ym = (y0 + y1) / 2
    v = [bm.verts.new(c) for c in ((x0, y0, z0), (x1, y0, z0), (x1, y1, z0), (x0, y1, z0), (x0 + inset, ym, z1), (x1 - inset, ym, z1))]
    for f in ((0, 1, 5, 4), (2, 3, 4, 5), (1, 2, 5), (3, 0, 4), (0, 3, 2, 1)):
        bm.faces.new([v[i] for i in f])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return L.new_object(name, bm, mat)


def roof_material(name, a, b, scale, row, width):
    mat = B.mat_roof_snow(name, a, b)
    tex = [n for n in mat.node_tree.nodes if n.type == "TEX_BRICK"][0]
    tex.inputs["Scale"].default_value = scale
    tex.inputs["Row Height"].default_value = row
    tex.inputs["Brick Width"].default_value = width
    return mat


# ---------------------------------------------------------------- obstacles


def candycane(seed=1):
    cane = stripes("cane", "#f7f7f7", "#d3192a", 7)
    tube(cane, (0, 0, 1.6), 0.3, 3.2)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.55, minor_radius=0.3, location=(0.55, 0, 3.2), rotation=(math.pi / 2, 0, 0))
    hook = bpy.context.active_object
    hook.data.materials.append(cane)
    # keep the top half of the ring: the crook of the cane
    bm = bmesh.new()
    bm.from_mesh(hook.data)
    bmesh.ops.delete(bm, geom=[v for v in bm.verts if v.co.y > 0.05], context="VERTS")
    bm.to_mesh(hook.data)
    bm.free()
    for o in (hook,):
        o.rotation_euler = (math.pi / 2, 0, math.radians(35))
    bow = glossy("#1d7a3e", 0.3)
    sphere(bow, (0, 0, 2.3), 0.38, 0.6)


def snowman():
    snow = L.mat_snowy("snowball", "#ffffff", snow_from=-1, snow_to=0)
    sphere(snow, (0, 0, 0.9), 1.15)
    sphere(snow, (0, 0, 2.35), 0.85)
    sphere(snow, (0, 0, 3.4), 0.6)
    coal = L.mat_solid("coal", "#151515", rough=0.7)
    for k in range(3):
        sphere(coal, (0, -0.78, 2.6 - k * 0.32), 0.08)
    carrot = L.mat_solid("carrot", "#ef7b1a", rough=0.5)
    bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=0.12, depth=0.7, location=(0, -0.85, 3.4), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(carrot)
    hat = L.mat_solid("hat", "#1b1b22", rough=0.5)
    tube(hat, (0, 0, 3.95), 0.55, 0.12)
    tube(hat, (0, 0, 4.3), 0.38, 0.65)
    tube(L.mat_solid("band", "#c0182b", rough=0.4), (0, 0, 4.05), 0.4, 0.14)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.55, minor_radius=0.16, location=(0, 0, 2.95))
    bpy.context.active_object.data.materials.append(stripes("scarf", "#c0182b", "#f2f2f2", 9))
    stick = L.mat_solid("stick", "#5a3a22", rough=0.9)
    for side in (-1, 1):
        tube(stick, (side * 1.4, 0, 2.6), 0.06, 1.5, rot=(0, math.radians(90 + side * 25), 0), sides=6)


def present(color, ribbon, seed=1):
    rng = L.rng_for("present", seed)
    box = L.mat_solid(f"wrap{color}", color, rough=0.35, coat=0.6)
    rib = L.mat_solid(f"rib{ribbon}", ribbon, rough=0.25, metallic=0.4)
    w, d, h = 2.2, 2.2, 1.5
    L.box("box", box, (w, d, h), (0, 0, 0), bevel=0.05)
    L.box("ribx", rib, (w + 0.04, 0.32, h + 0.04), (0, 0, 0))
    L.box("riby", rib, (0.32, d + 0.04, h + 0.04), (0, 0, 0))
    for a in (45, -45):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.32, minor_radius=0.09, location=(0, 0, h + 0.18), rotation=(math.radians(70), 0, math.radians(a)))
        bpy.context.active_object.data.materials.append(rib)
    # a smaller box stacked on some of them
    if seed % 2 == 0:
        L.box("box2", L.mat_solid("wrap2", "#2a7de1", rough=0.35), (1.1, 1.1, 0.9), (0.45, -0.35, h), bevel=0.04)


def supply_crate():
    """An olive army supply crate with rope handles and snow on the lid."""
    olive = B.mat_planks("cratewood", "#5d6b3a", scale=1.6)
    L.box("crate", olive, (2.3, 2.3, 1.7), (0, 0, 0), bevel=0.06)
    frame = L.mat_solid("crateframe", "#3f4a26", rough=0.7)
    for x in (-1.08, 1.08):
        L.box("frame", frame, (0.18, 2.36, 1.74), (x, 0, 0))
    stencil = L.mat_solid("stencil", "#e9e2c4", rough=0.6)
    L.box("stencil", stencil, (1.2, 0.5, 0.02), (0, -0.4, 1.7))
    L.box("lidsnow", L.mat_snowy("lidsnow", "#ffffff", snow_from=-1, snow_to=0), (1.7, 1.3, 0.1), (0.15, 0.3, 1.7), bevel=0.05)
    rope = L.mat_solid("rope", "#b59a62", rough=0.9)
    for y in (-1.2, 1.2):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.3, minor_radius=0.05, location=(0, y, 1.0), rotation=(0, math.pi / 2, 0))
        bpy.context.active_object.data.materials.append(rope)


def ornament(color):
    sphere(glossy(color, 0.06), (0, 0, 1.05), 1.05)
    gold = L.mat_solid("cap", "#d9a93a", rough=0.25, metallic=0.9)
    tube(gold, (0, 0.98, 1.55), 0.24, 0.35, rot=(math.radians(-60), 0, 0))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.14, minor_radius=0.04, location=(0, 1.2, 1.78), rotation=(math.radians(30), 0, 0))
    bpy.context.active_object.data.materials.append(gold)
    band = L.mat_solid("band", "#f4e6b0", rough=0.3, metallic=0.6)
    bpy.ops.mesh.primitive_torus_add(major_radius=1.04, minor_radius=0.05, location=(0, 0, 1.05))
    bpy.context.active_object.data.materials.append(band)


def ice_block(seed=1):
    rng = L.rng_for("ice", seed)
    ice = L.mat_crystal("iceblock", "#bfefff", glow=0.15, transmission=0.6, rough=0.08)
    for k, (x, y, s) in enumerate(((0, 0, 1.4), (1.1, -0.7, 0.9), (-0.9, 0.8, 0.8))):
        b = L.box(f"ice{k}", ice, (s * 1.3, s * 1.3, s), (0, 0, 0), bevel=0.08)
        b.location = (x, y, 0)
        b.rotation_euler = (rng.uniform(-0.1, 0.1), rng.uniform(-0.1, 0.1), rng.uniform(0, 1.5))


def lamp():
    iron = L.mat_solid("iron", "#1c1d22", rough=0.35, metallic=0.7)
    tube(iron, (0, 0, 2.2), 0.13, 4.4)
    L.box("base", iron, (0.7, 0.7, 0.4), (0, 0, 0), bevel=0.05)
    L.box("lantern", iron, (0.9, 0.9, 0.12), (0, 0, 4.3), bevel=0.03)
    glass = B.mat_glow("lanternglass", "#ffd58a", 9)
    L.box("glass", glass, (0.7, 0.7, 0.75), (0, 0, 4.42))
    roof = L.mat_snowy("lanternroof", "#1c1d22", snow_from=0.6, snow_to=0.8)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.7, depth=0.5, location=(0, 0, 5.42), rotation=(0, 0, math.pi / 4))
    bpy.context.active_object.data.materials.append(roof)
    bow = L.mat_solid("lampbow", "#c0182b", rough=0.4)
    sphere(bow, (0.18, -0.12, 3.6), 0.22, 0.5)
    B.lamp((0, 0, 4.0), "#ffcf86", 40, 0.3)


def bench():
    wood = L.mat_solid("benchwood", "#7a4a26", rough=0.7)
    iron = L.mat_solid("benchiron", "#1c1d22", rough=0.4, metallic=0.7)
    for k in range(3):
        L.box("slat", wood, (3.6, 0.28, 0.1), (0, -0.35 + k * 0.35, 0.75), bevel=0.02)
    L.box("back", wood, (3.6, 0.12, 0.7), (0, 0.55, 0.9), bevel=0.02)
    for x in (-1.5, 1.5):
        L.box("leg", iron, (0.12, 1.1, 0.85), (x, 0, 0))
    L.box("snow", snow_mat(), (3.2, 0.7, 0.08), (0.1, -0.1, 0.86), bevel=0.04)


def giant_tree():
    rng = L.rng_for("bigtree", 3)
    needles = L.mat_snowy("bigneedles", "#17402c", rough=0.85, snow_from=0.85, snow_to=0.95, noise_scale=1.5)
    bark = L.mat_solid("bigbark", "#4a2f1e", rough=0.9)
    tube(bark, (0, 0, 1.0), 1.0, 2.0)
    layers = 7
    for i in range(layers):
        t = i / (layers - 1)
        r = 8.0 - 6.2 * t
        L.cone_layer(f"big{i}", needles, r, 3.6 - 1.2 * t, 1.6 + i * 1.95, rng, sides=16, jag=0.18)
    colors = ["#d3192a", "#e8b923", "#2a7de1", "#c13bd1", "#f2f2f2", "#1fa35b"]
    for k in range(70):
        layer = rng.randint(0, layers - 1)
        t = layer / (layers - 1)
        r = (8.0 - 6.2 * t) * rng.uniform(0.75, 0.98)
        a = rng.uniform(0, math.tau)
        z = 1.6 + layer * 1.95 + rng.uniform(0.2, 0.9)
        sphere(glossy(colors[k % len(colors)], 0.08), (math.cos(a) * r, math.sin(a) * r, z), rng.uniform(0.28, 0.42), segments=12)
    bulbs = [B.mat_glow(f"tl{i}", c, 10) for i, c in enumerate(("#ffcf5a", "#ff5a5a", "#5affa0", "#5ab4ff"))]
    for k in range(150):
        f = k / 150
        a = f * math.tau * 6
        z = 2.0 + f * 12.5
        r = (8.0 - 6.4 * f) * 0.92
        bpy.ops.mesh.primitive_uv_sphere_add(radius=0.12, segments=8, ring_count=4, location=(math.cos(a) * r, math.sin(a) * r, z))
        bpy.context.active_object.data.materials.append(bulbs[k % 4])
    # the star on top
    bm = bmesh.new()
    pts = []
    for i in range(10):
        a = math.pi / 2 + i * math.pi / 5
        r = 1.5 if i % 2 == 0 else 0.62
        pts.append(bm.verts.new((math.cos(a) * r, 0, math.sin(a) * r)))
    bm.faces.new(pts)
    bmesh.ops.extrude_face_region(bm, geom=list(bm.faces))
    bmesh.ops.translate(bm, verts=[v for v in bm.verts if v not in pts], vec=(0, 0.35, 0))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    star = L.new_object("star", bm, B.mat_glow("star", "#ffd84d", 6))
    star.location = (0, 0, 16.4)
    star.rotation_euler = (math.radians(-55), 0, 0)
    B.lamp((0, 0, 17.5), "#ffe08a", 600, 1.0)


# ---------------------------------------------------------------- buildings


def ginger_walls():
    walls = B.mat_brick("gingerwall", "#a8632f", "#f6f1e6", scale=1.4, row=0.22, width=0.7)
    B.walls_from(P.GINGER["walls"], walls, 3.0)
    return walls


def ginger_floor():
    B.floor_slab("floor", checker("cookietiles", "#e9d3a8", "#c79a64", 6), 0, 0, 16, 12)
    ginger_walls()
    brick = B.mat_brick("hearth", "#8c2f23", "#d8cbbb")
    x, y, ex, ey = P.GINGER["solids"][0]
    L.box("fireplace", brick, (ex * 2, ey * 2, 1.6), (x, y, 0))
    L.box("fire", B.mat_glow("fire", "#ff8a2a", 8), (1.6, 0.6, 0.1), (x, y - 0.1, 1.62))
    B.lamp((x, y - 1.6, 1.2), "#ff9a4a", 160, 0.4)
    x, y, ex, ey = P.GINGER["solids"][1]
    L.box("table", L.mat_solid("tablewood", "#6b4426", rough=0.6), (ex * 2, ey * 2, 1.0), (x, y, 0))
    for k, c in enumerate(("#d3192a", "#f2f2f2", "#1fa35b")):
        sphere(glossy(c, 0.3), (x - 0.6 + k * 0.6, y, 1.12), 0.18, 0.5, segments=12)
    x, y, ex, ey = P.GINGER["solids"][2]
    L.box("bed", L.mat_solid("bedframe", "#5a3720"), (ex * 2, ey * 2, 0.7), (x, y, 0))
    L.box("quilt", checker("quilt", "#c0182b", "#f2f2f2", 3), (ex * 2 - 0.1, ey * 1.4, 0.12), (x, y - 0.3, 0.7))
    L.box("pillow", L.mat_solid("pillow", "#f5f5f5"), (ex * 1.5, 0.6, 0.18), (x, y + 0.95, 0.72))
    B.floor_slab("rug", L.mat_solid("rug", "#1f6b3a", rough=0.9), -1.5, 0, 5, 3.5, z=0.0, depth=0.03)
    B.lamp((0, 0, 4.0), "#fff0d0", 200, 1.0)


def ginger_roof():
    """A steep gingerbread roof: the two slopes catch the light differently so it reads
    as a roof from straight above, with a soft snow blanket and icing along the eaves."""
    ginger_walls()
    x0, x1, y0, y1, z0, z1 = -8.9, 8.9, -6.9, 6.9, 3.0, 7.6
    gable("roof", gingerbread_tiles("M_Gingerbread_Tiles"), x0, x1, y0, y1, z0, z1, axis="x")
    snow_blanket("roof_snow", snow_mat(), x0, x1, y0, y1, z0, z1)
    icing = glossy("#fbfaf5", 0.3)
    for y in (-6.95, 6.95):
        L.box("icing", icing, (17.9, 0.4, 0.26), (0, y, 2.92), bevel=0.1)
    colors = ["#d3192a", "#1fa35b", "#e8b923", "#9a3bd1", "#2a7de1"]
    for k in range(9):
        sphere(glossy(colors[k % 5], 0.2), (-7.6 + k * 1.9, 0, z1 + 0.05), 0.4, 0.65, segments=14)
    cane = stripes("roofcane", "#f7f7f7", "#d3192a", 7)
    for x in (-8.6, 8.6):
        for y in (-6.6, 6.6):
            tube(cane, (x, y, 2.1), 0.32, 4.2)
    brick = B.mat_brick("chim", "#8c2f23", "#d8cbbb")
    L.box("chimney", brick, (1.4, 1.4, 4.4), (-5.4, 3.6, 4.2))
    L.box("chimcap", snow_mat(), (1.75, 1.75, 0.24), (-5.4, 3.6, 8.6))
    L.box("chimhole", L.mat_solid("soot", "#120c0a"), (0.9, 0.9, 0.1), (-5.4, 3.6, 8.8))
    B.string_lights([(-8.9, -7.1), (8.9, -7.1)], 3.1, spacing=0.9, size=0.17)


def gingerbread_tiles(name):
    """Rows of gingerbread tiles with darker seams, no snow (the snow is real geometry)."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.6
    coord = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Scale"].default_value = 1.1
    brick.inputs["Mortar Size"].default_value = 0.03
    brick.inputs["Brick Width"].default_value = 0.9
    brick.inputs["Row Height"].default_value = 0.42
    brick.inputs["Color1"].default_value = (*L.hex_to_rgb("#a7652f"), 1)
    brick.inputs["Color2"].default_value = (*L.hex_to_rgb("#93552a"), 1)
    brick.inputs["Mortar"].default_value = (*L.hex_to_rgb("#5b3216"), 1)
    nt.links.new(coord.outputs["Object"], brick.inputs["Vector"])
    nt.links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.4
    nt.links.new(brick.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def snow_blanket(name, mat, x0, x1, y0, y1, z0, z1):
    """Snow over the top of both slopes of a gable (ridge along x), with a soft,
    scalloped lower edge like icing."""
    ym, half = (y0 + y1) / 2, (y1 - y0) / 2
    nx, nt = 60, 12
    for side in (-1, 1):
        bm = bmesh.new()
        grid = []
        for i in range(nx + 1):
            x = x0 + 0.15 + (x1 - x0 - 0.3) * i / nx
            edge = 0.56 + 0.07 * math.sin(x * 1.3) + 0.05 * math.sin(x * 3.4 + side)
            row = []
            for j in range(nt + 1):
                t = edge * j / nt
                y = ym + side * t * half
                roof_z = z1 - (z1 - z0) * t
                lift = 0.2 * (1 - (j / nt) ** 4) + 0.03
                row.append(bm.verts.new((x, y, roof_z + lift)))
            grid.append(row)
        for i in range(nx):
            for j in range(nt):
                bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        for f in bm.faces:
            if f.normal.z < 0:
                f.normal_flip()
        L.new_object(f"{name}_{'N' if side > 0 else 'S'}", bm, mat, smooth=True)


def post_walls():
    wall = B.mat_planks("postwall", "#2f7d78", scale=1.2)
    B.walls_from(P.POST["walls"], wall, 3.2)


def post_floor():
    B.floor_slab("floor", B.mat_planks("postfloor", "#b08454"), 0, 0, 24, 18)
    post_walls()
    wood = L.mat_solid("counter", "#6b4426", rough=0.6)
    x, y, ex, ey = P.POST["solids"][0]
    L.box("counter", wood, (ex * 2, ey * 2, 1.1), (x, y, 0))
    rng = L.rng_for("letters", 2)
    for k in range(18):
        L.box("letter", L.mat_solid("paper", "#f4efe2", rough=0.8), (0.5, 0.35, 0.02), (x - 5 + rng.uniform(0, 10), y + rng.uniform(-0.5, 0.5), 1.12))
    shelf = B.mat_brick("pigeonholes", "#5a3a22", "#2a1a10", scale=2.2, row=0.5, width=0.5)
    for x, y, ex, ey in P.POST["solids"][1:]:
        L.box("shelf", shelf, (ex * 2, ey * 2, 2.6), (x, y, 0))
    sack = L.mat_snowy("sack", "#c9b48a", snow_from=2, snow_to=3)
    for k, (x, y) in enumerate(((-9, -6.5), (-7.6, -7.2), (8.5, 3), (9.5, 1.6), (-9.5, 5.5))):
        s = sphere(sack, (x, y, 0.55), 0.75, 0.75, segments=16)
        s.scale = (1.0, 0.8, 0.7)
    colors = ["#d3192a", "#1fa35b", "#2a7de1", "#e8b923"]
    for k in range(10):
        L.box("parcel", L.mat_solid(f"parcel{k}", colors[k % 4], rough=0.4), (0.8, 0.6, 0.5), (5 + (k % 5) * 1.0, -6.8 + (k // 5) * 0.8, 0), bevel=0.03)
    for x in (-8, 0, 8):
        B.lamp((x, 0, 4.2), "#fff0d0", 220, 1.0)


def post_roof():
    post_walls()
    roof = roof_material("posttiles", "#2a6f6a", "#1a4643", 2.4, 0.2, 0.45)
    hip("roof", roof, -12.8, 12.8, -9.8, 9.8, 3.2, 6.6, 6.5)
    sign = L.mat_solid("signred", "#b3121f", rough=0.4, coat=0.5)
    L.box("signboard", sign, (13, 2.4, 0.3), (0, -6.2, 5.3))
    B.text("NORTH POLE POST", (0, -6.2, 5.62), 1.55, B.mat_glow("signgold", "#ffdf6b", 3.0))
    L.box("cupola", B.mat_planks("cupola", "#2f7d78"), (2.6, 2.6, 1.6), (0, 2.5, 6.0))
    L.box("cupolaroof", snow_mat(), (3.0, 3.0, 0.25), (0, 2.5, 7.6))
    L.box("clock", L.mat_solid("clock", "#f4efe2"), (1.4, 0.1, 1.0), (0, 1.16, 6.3))
    B.string_lights([(-12.8, -10.0), (12.8, -10.0)], 3.25, spacing=0.9, size=0.17)


def stable_walls():
    wall = B.mat_planks("barnwall", "#8e2a24", scale=1.1)
    B.walls_from(P.STABLE["walls"][:9], wall, 3.2)
    B.walls_from(P.STABLE["walls"][9:], L.mat_solid("stall", "#6b4426", rough=0.7), 1.6)


def stable_floor():
    hay = B.mat_textured("hayfloor", "#b8913f", "#d9b862", scale=6.0, bump=0.4)
    B.floor_slab("floor", hay, 0, 0, 28, 14)
    stable_walls()
    bale = B.mat_textured("bale", "#c9a24a", "#e6c873", scale=9.0, bump=0.5)
    for x, y, ex, ey in P.STABLE["solids"]:
        L.box("bale", bale, (ex * 2, ey * 2, 1.0), (x, y, 0), bevel=0.08)
    trough = L.mat_solid("trough", "#5a3a22", rough=0.7)
    for x in (-3.5, 3.5):
        L.box("trough", trough, (2.2, 0.8, 0.6), (x, 6.0, 0))
    harness = L.mat_solid("harness", "#c0182b", rough=0.4)
    for x in (-10.5, -3.5, 3.5, 10.5):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.45, minor_radius=0.08, location=(x, 6.7, 2.0), rotation=(math.pi / 2, 0, 0))
        bpy.context.active_object.data.materials.append(harness)
    for x in (-9, 0, 9):
        B.lamp((x, 0, 4.0), "#ffe3b0", 200, 1.0)


def stable_roof():
    stable_walls()
    roof = roof_material("barnroof", "#9c2b25", "#651a16", 0.55, 0.07, 3.0)
    gable("roof", roof, -14.8, 14.8, -7.8, 7.8, 3.2, 6.4, axis="x")
    L.box("cupola", B.mat_planks("barncup", "#8e2a24"), (2.0, 2.0, 1.4), (0, 0, 6.0))
    L.box("cupolaroof", snow_mat(), (2.4, 2.4, 0.3), (0, 0, 7.4))
    iron = L.mat_solid("vane", "#1c1d22", metallic=0.7, rough=0.4)
    tube(iron, (0, 0, 8.2), 0.05, 1.4, sides=6)
    L.box("vanearrow", iron, (1.6, 0.08, 0.2), (0, 0, 8.6))
    wreath = L.mat_snowy("wreath", "#1f5a34", snow_from=0.9, snow_to=1.0)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.9, minor_radius=0.28, location=(0, -7.9, 4.0), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(wreath)


def plaza_floor():
    """Cobblestones around the giant tree, strings of lights and benches."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=22, depth=0.1, location=(0, 0, -0.05))
    disc = bpy.context.active_object
    stone = bpy.data.materials.new("cobbles")
    stone.use_nodes = True
    nt = stone.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.7
    coord = nt.nodes.new("ShaderNodeTexCoord")
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 1.4
    nt.links.new(coord.outputs["Object"], vor.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb("#3d3a40"), 1)
    ramp.color_ramp.elements[1].position = 0.08
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb("#8d8790"), 1)
    nt.links.new(vor.outputs["Distance"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    disc.data.materials.append(stone)
    gold = L.mat_solid("plazagold", "#d9a93a", metallic=0.9, rough=0.3)
    bpy.ops.mesh.primitive_torus_add(major_radius=21.6, minor_radius=0.25, location=(0, 0, 0.0))
    bpy.context.active_object.scale = (1, 1, 0.3)
    bpy.context.active_object.data.materials.append(gold)
    bpy.ops.mesh.primitive_torus_add(major_radius=4.2, minor_radius=0.4, location=(0, 0, 0.05))
    bpy.context.active_object.scale = (1, 1, 0.4)
    bpy.context.active_object.data.materials.append(L.mat_snowy("bed", "#2d2a25", snow_from=0.5, snow_to=0.7))
    # strings of lights from the tree out to the edge
    for k in range(8):
        a = k * math.tau / 8 + math.pi / 8
        B.string_lights([(math.cos(a) * 6, math.sin(a) * 6), (math.cos(a) * 21, math.sin(a) * 21)], 3.0, spacing=1.1, size=0.16)
    wood = L.mat_solid("benchwood", "#7a4a26", rough=0.7)
    for x, y, ex, ey in P.PLAZA["solids"]:
        L.box("bench", wood, (ex * 2, ey * 2, 0.8), (x, y, 0), bevel=0.05)
        L.box("benchsnow", snow_mat(), (ex * 1.7, ey * 1.7, 0.06), (x, y, 0.8), bevel=0.03)


def pond_floor():
    """The frozen pond as a skating rink: smooth, glossy pale-blue ice with a figure
    eight worn into it by skates, inside its snow banks."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=17.5, depth=0.1, location=(0, 0, -0.05))
    ice = bpy.context.active_object
    ice.name = "Rink_Ice"
    mat = bpy.data.materials.new("M_Rink_Ice")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.05
    bsdf.inputs["Coat Weight"].default_value = 1.0
    coord = nt.nodes.new("ShaderNodeTexCoord")
    length = nt.nodes.new("ShaderNodeVectorMath")
    length.operation = "LENGTH"
    nt.links.new(coord.outputs["Object"], length.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb("#d7f2fb"), 1)
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb("#a9dcef"), 1)
    nt.links.new(length.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    ice.data.materials.append(mat)
    # the worn figure eight: many fine skate lines along a lemniscate
    rng = L.rng_for("rink", 6)
    worn = L.mat_solid("M_Rink_SkateMarks", "#f4fbff", rough=0.45)
    a = 11.5
    for line in range(14):
        offset = rng.uniform(-0.75, 0.75)
        pts = []
        n = 220
        for k in range(n + 1):
            t = k / n * math.tau
            d = 1 + math.sin(t) ** 2
            x, y = a * math.cos(t) / d, a * math.sin(t) * math.cos(t) / d
            pts.append((x, y))
        bm = bmesh.new()
        verts = []
        for k, (x, y) in enumerate(pts):
            x2, y2 = pts[(k + 1) % len(pts)]
            nx, ny = -(y2 - y), x2 - x
            ln = math.hypot(nx, ny) or 1
            ox, oy = nx / ln * offset, ny / ln * offset
            w = 0.035 + 0.02 * rng.random()
            verts.append((bm.verts.new((x + ox + nx / ln * w, y + oy + ny / ln * w, 0.006)), bm.verts.new((x + ox - nx / ln * w, y + oy - ny / ln * w, 0.006))))
        for k in range(len(verts) - 1):
            bm.faces.new((verts[k][0], verts[k + 1][0], verts[k + 1][1], verts[k][1]))
        L.new_object(f"Rink_SkateLine_{line:02d}", bm, worn)
    snow = L.mat_snowy("bank", "#ffffff", snow_from=-1, snow_to=0)
    for k in range(46):
        ang = k * math.tau / 46
        r = 18.2 + rng.uniform(-0.3, 0.4)
        L.rock("bank", snow, rng.uniform(1.0, 1.7), rng.uniform(0.35, 0.7), rng, subdiv=2, rough=0.12).location = (math.cos(ang) * r, math.sin(ang) * r, 0)


# name: (builder, canvas, cuts, final pixels per unit)
NP_ASSETS = {
    "np-candycane": (candycane, 8, [0, 1.2, 2.4, 99], 32),
    "np-snowman": (snowman, 9, [0, 1.2, 2.4, 3.6, 99], 32),
    "np-present-01": (lambda: present("#c8102e", "#e8b923", 1), 6, [0, 99], 32),
    "np-present-02": (lambda: present("#1f7a3e", "#e6e6e6", 2), 6, [0, 99], 32),
    "np-present-03": (lambda: present("#3a5fd5", "#d9d9e6", 3), 6, [0, 99], 32),
    "np-ornament-01": (lambda: ornament("#c8102e"), 6, [0, 99], 32),
    "np-ornament-02": (lambda: ornament("#d9a93a"), 6, [0, 99], 32),
    "np-ice": (ice_block, 7, [0, 99], 32),
    "np-crate": (supply_crate, 6, [0, 99], 32),
    "np-lamp": (lamp, 10, [0, 1.6, 3.2, 99], 32),
    "np-bench": (bench, 6, [0, 99], 32),
    "np-tree": (giant_tree, 46, [0, 2, 4, 6, 8, 10, 12, 14, 16, 99], 16),
}

# floors and roofs: (builder, canvas (w, h), centre, pixels per unit)
NP_PLAN_ASSETS = {
    "np-ginger-floor": (ginger_floor, (20, 16), (0, 0), 24),
    "np-ginger-roof": (ginger_roof, (24, 20), (1.5, -1.5), 32),
    "np-post-floor": (post_floor, (28, 22), (0, 0), 20),
    "np-post-roof": (post_roof, (32, 26), (2, -2), 20),
    "np-stable-floor": (stable_floor, (32, 18), (0, 0), 20),
    "np-stable-roof": (stable_roof, (36, 24), (2, -2.5), 20),
    "np-plaza-floor": (plaza_floor, (48, 48), (0, 0), 16),
    "np-pond-floor": (pond_floor, (44, 44), (0, 0), 32),
}
