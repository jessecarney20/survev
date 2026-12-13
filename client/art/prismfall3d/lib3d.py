"""
Prismfall 3D art: shared Blender helpers.

Everything is built from code (no .blend files), so the art is easy to edit and
re-render. Units are game units (a player is 2 units wide). The camera looks
straight down like the game camera; the sun comes from the top-left of the
screen and every shadow falls to the bottom-right, like the rest of Prismfall.

An asset is rendered as height bands: band 0 is everything from the ground up
to the first cut plus the whole object's shadow; each later band is the part
of the object between two heights. The game draws the bands on top of each
other and shifts the higher ones away from the screen centre as you move,
which gives real perspective (see client/src/objects/obstacle.ts).

Run through render_all.py, not directly.
"""

import math
import os
import random

import bmesh
import bpy
from mathutils import Matrix, Vector

CAM_Z = 200.0
# sun: from the top-left of the screen (-x, +y), 48 degrees above the horizon
SUN_ELEVATION = math.radians(48)
SUN_AZIMUTH_FROM = Vector((-1.0, 1.0, 0.0)).normalized()


# ---------------------------------------------------------------- scene


def reset_scene(samples=96):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.015
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 8
    scene.cycles.glossy_bounces = 4
    scene.cycles.transmission_bounces = 8
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.blur_glossy = 1.0
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.view_settings.exposure = 0.0
    scene.render.threads_mode = "AUTO"

    world = bpy.data.worlds.new("sky")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    # cold winter sky fill: soft blue bounce light in the shadows
    bg.inputs["Color"].default_value = (0.62, 0.72, 0.86, 1.0)
    bg.inputs["Strength"].default_value = 0.55

    sun_data = bpy.data.lights.new("sun", "SUN")
    sun_data.energy = 3.0
    sun_data.angle = math.radians(4.0)
    sun_data.color = (1.0, 0.97, 0.92)
    sun = bpy.data.objects.new("sun", sun_data)
    scene.collection.objects.link(sun)
    toward = Vector(
        (
            -SUN_AZIMUTH_FROM.x * math.cos(SUN_ELEVATION),
            -SUN_AZIMUTH_FROM.y * math.cos(SUN_ELEVATION),
            -math.sin(SUN_ELEVATION),
        )
    )
    sun.rotation_euler = toward.to_track_quat("-Z", "Y").to_euler()

    cam_data = bpy.data.cameras.new("cam")
    cam_data.type = "ORTHO"
    cam = bpy.data.objects.new("cam", cam_data)
    scene.collection.objects.link(cam)
    cam.location = (0.0, 0.0, CAM_Z)
    scene.camera = cam

    # invisible ground that only keeps the shadows
    bpy.ops.mesh.primitive_plane_add(size=400, location=(0, 0, 0))
    ground = bpy.context.active_object
    ground.name = "shadow_catcher"
    ground.is_shadow_catcher = True
    return scene


def frame(size_units, px_per_unit=32, center=(0.0, 0.0)):
    """Canvas of size_units (a number for a square, or (w, h)) around `center`, rendered at 2x."""
    scene = bpy.context.scene
    cam = scene.camera
    w, h = (size_units, size_units) if isinstance(size_units, (int, float)) else size_units
    cam.data.ortho_scale = max(w, h)
    cam.data.sensor_fit = "AUTO"
    cam.location = (center[0], center[1], CAM_Z)
    scene.render.resolution_x = int(round(w * px_per_unit * 2))
    scene.render.resolution_y = int(round(h * px_per_unit * 2))
    scene.render.resolution_percentage = 100


def render_bands(path_prefix, cuts):
    """
    cuts: band heights, e.g. [0, 2.5, 5, 99]. Writes <prefix>-0.png (ground band
    and the whole object's shadow) and <prefix>-1.png ... for the higher bands.
    """
    scene = bpy.context.scene
    cam = scene.camera
    ground = bpy.data.objects["shadow_catcher"]
    out = []
    # the whole object's shadow on its own, so finish.py can set its strength
    # (not below ground, where there is no sun and the picture is opaque)
    shadow_path = f"{path_prefix}-shadow.png"
    if scene.render.film_transparent:
        objects = [o for o in scene.objects if o.type in ("MESH", "FONT") and o is not ground]
        # objects hidden from the camera on purpose (walls that only cast light and
        # shade) must stay hidden afterwards
        seen = {o.name: o.visible_camera for o in objects}
        for o in objects:
            o.visible_camera = False
        # only the sun's shadow is kept, so lamps and glowing parts sit this pass out
        lamps = [o for o in scene.objects if o.type == "LIGHT" and o.data.type != "SUN" and not o.hide_render]
        for o in lamps:
            o.hide_render = True
        glow_off = []
        for o in objects:
            if o.visible_shadow is False:
                continue
            for slot in o.material_slots:
                m = slot.material
                if m and m.use_nodes and m not in glow_off:
                    b = m.node_tree.nodes.get("Principled BSDF")
                    if b and b.inputs["Emission Strength"].default_value > 0 and not b.inputs["Emission Strength"].is_linked:
                        glow_off.append((m, b.inputs["Emission Strength"].default_value))
                        b.inputs["Emission Strength"].default_value = 0.0
        samples = scene.cycles.samples
        scene.cycles.samples = max(8, samples // 3)
        cam.data.clip_start = 0.001
        cam.data.clip_end = CAM_Z + 10.0
        scene.render.filepath = shadow_path
        bpy.ops.render.render(write_still=True)
        scene.cycles.samples = samples
        for o in objects:
            o.visible_camera = seen[o.name]
        for o in lamps:
            o.hide_render = False
        for m, strength in glow_off:
            m.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = strength
    elif os.path.exists(shadow_path):
        os.remove(shadow_path)
    ground.hide_render = True
    for i in range(len(cuts) - 1):
        lo, hi = cuts[i], cuts[i + 1]
        # the camera sees only what lies between the two heights
        cam.data.clip_start = max(0.001, CAM_Z - hi)
        cam.data.clip_end = CAM_Z - lo + (6.0 if i == 0 else 0.0)
        scene.render.filepath = f"{path_prefix}-{i}.png"
        bpy.ops.render.render(write_still=True)
        out.append(scene.render.filepath)
    ground.hide_render = False
    return out


def write_manifest(path_prefix, cuts):
    """The band cuts and the real top of the model, for finish.py."""
    import json

    top = 0.0
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and obj.name != "shadow_catcher" and not obj.hide_render:
            for corner in obj.bound_box:
                top = max(top, (obj.matrix_world @ Vector(corner)).z)
    with open(f"{path_prefix}.json", "w") as f:
        json.dump({"cuts": cuts, "top": round(top, 3)}, f)


def render_flat(path):
    """One image of the whole object with its shadow."""
    scene = bpy.context.scene
    cam = scene.camera
    cam.data.clip_start = 0.001
    cam.data.clip_end = CAM_Z + 1.0
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    return path


# ---------------------------------------------------------------- materials


def _principled(name):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    bsdf = nodes["Principled BSDF"]
    return mat, nodes, bsdf


def hex_to_rgb(h):
    h = h.lstrip("#")
    srgb = [int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4)]
    # sRGB to linear
    return tuple((c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in srgb)


def facet_variation(mat, bsdf, color, low=0.62, high=1.25):
    """Each flat facet gets its own brightness, like light caught in a cut gem."""
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    geo = nodes.new("ShaderNodeNewGeometry")
    noise = nodes.new("ShaderNodeTexWhiteNoise")
    noise.noise_dimensions = "3D"
    links.new(geo.outputs["Normal"], noise.inputs["Vector"])
    rng = nodes.new("ShaderNodeMapRange")
    rng.inputs["To Min"].default_value = low
    rng.inputs["To Max"].default_value = high
    links.new(noise.outputs["Value"], rng.inputs["Value"])
    mul = nodes.new("ShaderNodeVectorMath")
    mul.operation = "SCALE"
    mul.inputs[0].default_value = color
    links.new(rng.outputs["Result"], mul.inputs["Scale"])
    links.new(mul.outputs["Vector"], bsdf.inputs["Base Color"])


def mat_crystal(name, color, glow=0.1, transmission=0.2, rough=0.1):
    mat, nodes, bsdf = _principled(name)
    c = hex_to_rgb(color)
    bsdf.inputs["Base Color"].default_value = (*c, 1)
    facet_variation(mat, bsdf, c)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["IOR"].default_value = 1.6
    bsdf.inputs["Transmission Weight"].default_value = transmission
    bsdf.inputs["Coat Weight"].default_value = 1.0
    bsdf.inputs["Coat Roughness"].default_value = 0.02
    bsdf.inputs["Emission Color"].default_value = (*c, 1)
    bsdf.inputs["Emission Strength"].default_value = glow
    solid_inside(mat, c, 0.6)
    return mat


def mat_solid(name, color, rough=0.6, metallic=0.0, glow=0.0, glow_color=None, coat=0.0):
    mat, nodes, bsdf = _principled(name)
    c = hex_to_rgb(color)
    bsdf.inputs["Base Color"].default_value = (*c, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["Coat Weight"].default_value = coat
    if glow > 0:
        gc = hex_to_rgb(glow_color or color)
        bsdf.inputs["Emission Color"].default_value = (*gc, 1)
        bsdf.inputs["Emission Strength"].default_value = glow
    solid_inside(mat, c, 0.35)
    return mat


def mat_snowy(name, base_color, rough=0.75, snow_from=0.45, snow_to=0.7, noise_scale=2.5, patch=0.35):
    """A surface that is white with snow where it faces up, base_color elsewhere."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes, links = nt.nodes, nt.links
    out = nodes["Material Output"]
    base = nodes["Principled BSDF"]
    c = hex_to_rgb(base_color)
    base.inputs["Base Color"].default_value = (*c, 1)
    base.inputs["Roughness"].default_value = rough

    snow = nodes.new("ShaderNodeBsdfPrincipled")
    snow.inputs["Base Color"].default_value = (0.93, 0.96, 1.0, 1)
    snow.inputs["Roughness"].default_value = 0.55
    snow.inputs["Subsurface Weight"].default_value = 0.15
    snow.inputs["Subsurface Radius"].default_value = (0.4, 0.5, 0.7)
    snow.inputs["Coat Weight"].default_value = 0.15

    geo = nodes.new("ShaderNodeNewGeometry")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(geo.outputs["Normal"], sep.inputs["Vector"])

    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 3.0
    add = nodes.new("ShaderNodeMath")
    add.operation = "ADD"
    links.new(sep.outputs["Z"], add.inputs[0])
    sub = nodes.new("ShaderNodeMath")
    sub.operation = "SUBTRACT"
    links.new(noise.outputs["Fac"], sub.inputs[0])
    sub.inputs[1].default_value = 0.5
    scale = nodes.new("ShaderNodeMath")
    scale.operation = "MULTIPLY"
    links.new(sub.outputs[0], scale.inputs[0])
    scale.inputs[1].default_value = patch
    links.new(scale.outputs[0], add.inputs[1])

    ramp = nodes.new("ShaderNodeMapRange")
    ramp.inputs["From Min"].default_value = snow_from
    ramp.inputs["From Max"].default_value = snow_to
    links.new(add.outputs[0], ramp.inputs["Value"])

    mix = nodes.new("ShaderNodeMixShader")
    links.new(ramp.outputs["Result"], mix.inputs["Fac"])
    links.new(base.outputs["BSDF"], mix.inputs[1])
    links.new(snow.outputs["BSDF"], mix.inputs[2])
    links.new(mix.outputs["Shader"], out.inputs["Surface"])
    solid_inside(mat, c, 0.3)
    return mat


# ---------------------------------------------------------------- geometry


def solid_inside(mat, color, strength=0.35):
    """
    When a height band cuts through a model, the camera looks into it and sees
    its inside faces. Render those as a flat glowing cross-section in the
    material's colour, so a cut pine looks like foliage and a cut rock like rock,
    not a black hole.
    """
    nt = mat.node_tree
    out = nt.nodes["Material Output"]
    link = out.inputs["Surface"].links[0] if out.inputs["Surface"].links else None
    if not link:
        return
    surface = link.from_socket
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*color, 1)
    em.inputs["Strength"].default_value = strength
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(geo.outputs["Backfacing"], mix.inputs["Fac"])
    nt.links.new(surface, mix.inputs[1])
    nt.links.new(em.outputs["Emission"], mix.inputs[2])
    nt.links.new(mix.outputs["Shader"], out.inputs["Surface"])


def new_object(name, bm, mat=None, smooth=False):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    if mat:
        obj.data.materials.append(mat)
    for poly in obj.data.polygons:
        poly.use_smooth = smooth
    return obj


def crystal(name, mat, radius, length, tip, rng, sides=6, irregular=0.12):
    """A hexagonal crystal standing on the origin, pointing up (+z)."""
    bm = bmesh.new()
    rot = rng.uniform(0, math.tau)
    bottom, top = [], []
    for i in range(sides):
        a = rot + i * math.tau / sides
        r = radius * (1 + rng.uniform(-irregular, irregular))
        x, y = math.cos(a) * r, math.sin(a) * r
        bottom.append(bm.verts.new((x, y, -radius)))
        k = 1 + rng.uniform(-irregular, irregular) * 0.5
        top.append(bm.verts.new((x * k, y * k, length)))
    off = Vector((rng.uniform(-0.15, 0.15), rng.uniform(-0.15, 0.15))) * radius
    apex = bm.verts.new((off.x, off.y, length + tip))
    bm.faces.new(list(reversed(bottom)))
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
        bm.faces.new((top[i], top[j], apex))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, mat)


def place(obj, pos=(0, 0, 0), tilt=0.0, toward=0.0, spin=0.0):
    """Tilt an upright object by `tilt` radians, leaning toward azimuth `toward`."""
    axis = Vector((-math.sin(toward), math.cos(toward), 0))
    m = Matrix.Translation(Vector(pos)) @ Matrix.Rotation(tilt, 4, axis) @ Matrix.Rotation(spin, 4, "Z")
    obj.matrix_world = m
    return obj


def rock(name, mat, radius, height, rng, subdiv=2, rough=0.22, squash_x=1.0, squash_y=1.0):
    """A faceted low-poly boulder sitting on the ground."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    for v in bm.verts:
        n = v.co.normalized()
        k = 1 + rng.uniform(-rough, rough)
        v.co = Vector((n.x * radius * squash_x * k, n.y * radius * squash_y * k, n.z * height * k))
        if v.co.z < -0.3 * height:
            v.co.z = -0.3 * height
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, mat)


def cone_layer(name, mat, radius, height, z, rng, sides=12, jag=0.26):
    """One bough layer of a pine: a jagged low cone, twisted at random."""
    bm = bmesh.new()
    ring = []
    twist = rng.uniform(0, math.tau)
    for i in range(sides):
        a = twist + i * math.tau / sides + rng.uniform(-0.08, 0.08)
        r = radius * (1 + (jag if i % 2 == 0 else -jag) * rng.uniform(0.5, 1.0))
        ring.append(bm.verts.new((math.cos(a) * r, math.sin(a) * r, z + rng.uniform(-0.1, 0.1) * height)))
    apex = bm.verts.new((rng.uniform(-0.05, 0.05), rng.uniform(-0.05, 0.05), z + height))
    center = bm.verts.new((0, 0, z + height * 0.12))
    # a shelf halfway up each bough holds the snow
    shelf = []
    for i in range(sides):
        v = ring[i].co
        shelf.append(bm.verts.new((v.x * 0.55, v.y * 0.55, z + height * 0.5 + rng.uniform(-0.05, 0.05) * height)))
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((ring[i], ring[j], shelf[j], shelf[i]))
        bm.faces.new((shelf[i], shelf[j], apex))
        bm.faces.new((ring[j], ring[i], center))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return new_object(name, bm, mat)


def cylinder(name, mat, radius, depth, z0=0.0, sides=10):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=radius, radius2=radius, depth=depth)
    bmesh.ops.translate(bm, verts=bm.verts, vec=(0, 0, z0 + depth / 2))
    return new_object(name, bm, mat)


def box(name, mat, size, pos=(0, 0, 0), bevel=0.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    bmesh.ops.translate(bm, vec=(pos[0], pos[1], pos[2] + size[2] / 2), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect="EDGES")
    return new_object(name, bm, mat)


def rng_for(name, seed):
    return random.Random(f"{name}:{seed}")
