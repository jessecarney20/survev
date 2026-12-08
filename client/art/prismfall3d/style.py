"""
Prismfall art style: the shared palette, materials, lights and the game camera.

Every Blender script in this folder builds its scene from these, so the whole
island shares one look:

- One palette: charcoal, spruce green, cranberry red, brushed brass, amethyst
  and glacier cyan, plus snow, ice, wood and stone. The brightest values are
  kept for ice edges, lit windows and the Heart Geode's core.
- One key light from the top-left of the screen (shadows fall to the
  bottom-right), like the rest of the game's art. Things that turn with the
  player (bodies, fists) are lit from straight above instead, because the game
  rotates their sprites; the world-fixed shading overlay drawn on players adds
  the top-left key in the game.
- One camera: orthographic, looking straight down, framed in game units. The
  render is twice the sprite size and halved when finishing, for clean edges.

Edges: crystals use broad flat facets, metal gets a narrow bevel that catches
light at game size, wood gets soft rounded edges and stone gets chipped ones.
"""

import math
import os

import bpy
from mathutils import Vector

CAM_Z = 200.0
KEY_ELEVATION = math.radians(48)
KEY_FROM = Vector((-1.0, 1.0, 0.0)).normalized()  # top-left of the screen

# ------------------------------------------------------------------ palette (sRGB)
PALETTE = {
    # core six
    "charcoal": "#2a2e35",
    "charcoal_dark": "#1a1c22",
    "spruce": "#2e5b48",
    "spruce_dark": "#1d3a30",
    "spruce_light": "#4c8667",
    "cranberry": "#b3263e",
    "cranberry_dark": "#771528",
    "brass": "#c49a4c",
    "brass_light": "#e8c97f",
    "amethyst": "#8758f0",
    "amethyst_dark": "#43237f",
    "amethyst_light": "#bb9dff",
    "cyan": "#38c8ef",
    "cyan_deep": "#0f7fa6",
    "cyan_bright": "#d4fbff",  # reserved: ice edges, the Heart's core
    # surfaces
    "snow": "#eef3f8",
    "snow_shade": "#c5d1e2",
    "ice": "#a9def0",
    "ice_deep": "#5fb3d3",
    "stone": "#7f8790",
    "stone_dark": "#4d535b",
    "wood": "#8a5a39",
    "wood_dark": "#56361f",
    "window": "#ffd27a",  # reserved: lit windows
    # the Prism Warden
    "midnight": "#22346e",
    "midnight_deep": "#121a3c",
    "silver": "#d7dee8",
    "silver_dark": "#8b96a6",
    "outline": "#0d1020",
}


def srgb_to_linear(c):
    return (c / 12.92) if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def rgb(name_or_hex):
    h = PALETTE.get(name_or_hex, name_or_hex).lstrip("#")
    return tuple(srgb_to_linear(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))


# ------------------------------------------------------------------ scene


def new_scene(name, samples=64):
    """An empty scene set up like every Prismfall render (Cycles, transparent film)."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.name = name
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.02
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 6
    scene.cycles.transparent_max_bounces = 8
    scene.cycles.caustics_reflective = False
    scene.cycles.caustics_refractive = False
    scene.cycles.blur_glossy = 1.0
    scene.cycles.filter_width = 1.2
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.render.image_settings.color_depth = "8"
    scene.view_settings.view_transform = "Standard"
    scene.view_settings.look = "None"
    scene.render.threads_mode = "AUTO"

    world = bpy.data.worlds.new("W_WinterSky")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*rgb("#9fb4d4"), 1.0)  # cool bounce from the sky
    bg.inputs["Strength"].default_value = 0.5
    return scene


def key_light(energy=3.2, softness_deg=6.0):
    """The island's one key light: from the top-left of the screen, 48 degrees up."""
    data = bpy.data.lights.new("L_Key_TopLeft", "SUN")
    data.energy = energy
    data.angle = math.radians(softness_deg)
    data.color = (1.0, 0.965, 0.92)
    obj = bpy.data.objects.new("L_Key_TopLeft", data)
    bpy.context.scene.collection.objects.link(obj)
    toward = Vector(
        (
            -KEY_FROM.x * math.cos(KEY_ELEVATION),
            -KEY_FROM.y * math.cos(KEY_ELEVATION),
            -math.sin(KEY_ELEVATION),
        )
    )
    obj.rotation_euler = toward.to_track_quat("-Z", "Y").to_euler()
    return obj


def top_light(energy=3.4, softness_deg=28.0):
    """For sprites the game rotates (players): light from straight above."""
    data = bpy.data.lights.new("L_Key_Overhead", "SUN")
    data.energy = energy
    data.angle = math.radians(softness_deg)
    data.color = (1.0, 0.98, 0.95)
    obj = bpy.data.objects.new("L_Key_Overhead", data)
    bpy.context.scene.collection.objects.link(obj)
    obj.rotation_euler = (0, 0, 0)
    return obj


def game_camera(name, size_units, px_per_unit, center=(0.0, 0.0), oversample=2):
    """
    The gameplay camera: orthographic, straight down, `size_units` wide (a number
    or (w, h)), rendered at `oversample` times the sprite resolution.
    """
    scene = bpy.context.scene
    data = bpy.data.cameras.new(name)
    data.type = "ORTHO"
    w, h = (size_units, size_units) if isinstance(size_units, (int, float)) else size_units
    data.ortho_scale = max(w, h)
    data.clip_start = 0.01
    data.clip_end = CAM_Z + 20
    cam = bpy.data.objects.new(name, data)
    scene.collection.objects.link(cam)
    cam.location = (center[0], center[1], CAM_Z)
    scene.camera = cam
    scene.render.resolution_x = int(round(w * px_per_unit * oversample))
    scene.render.resolution_y = int(round(h * px_per_unit * oversample))
    scene.render.resolution_percentage = 100
    # export settings travel with the camera, so the .blend says how it was rendered
    cam["px_per_unit"] = px_per_unit
    cam["oversample"] = oversample
    cam["size_units"] = [w, h]
    return cam


def shadow_catcher(size=400):
    bpy.ops.mesh.primitive_plane_add(size=size, location=(0, 0, 0))
    g = bpy.context.active_object
    g.name = "ShadowCatcher_Ground"
    g.is_shadow_catcher = True
    return g


def collection(name, parent=None):
    coll = bpy.data.collections.new(name)
    (parent or bpy.context.scene.collection).children.link(coll)
    return coll


def link(obj, coll):
    for c in obj.users_collection:
        c.objects.unlink(obj)
    coll.objects.link(obj)
    return obj


def save_blend(path):
    """Save the editable source (compressed, nothing packed)."""
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    bpy.ops.wm.save_as_mainfile(filepath=path, compress=True, check_existing=False)
    print("SAVED", path, flush=True)


def note(text, name="README_export"):
    """A text block inside the .blend that explains how to export it."""
    t = bpy.data.texts.get(name) or bpy.data.texts.new(name)
    t.clear()
    t.write(text)


# ------------------------------------------------------------------ materials


def _mat(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat, None
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    return mat, mat.node_tree.nodes["Principled BSDF"]


def mat_paint(name, color, rough=0.55, metal=0.0, coat=0.0, emit=0.0, emit_color=None, spec=0.5):
    """A plain painted surface: plastic, cloth, lacquer or metal."""
    mat, b = _mat(name)
    if b is None:
        return mat
    b.inputs["Base Color"].default_value = (*rgb(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Metallic"].default_value = metal
    b.inputs["Coat Weight"].default_value = coat
    b.inputs["Coat Roughness"].default_value = 0.12
    b.inputs["Specular IOR Level"].default_value = spec
    if emit > 0:
        b.inputs["Emission Color"].default_value = (*rgb(emit_color or color), 1)
        b.inputs["Emission Strength"].default_value = emit
    mat.diffuse_color = (*rgb(color), 1)
    return mat


def mat_metal(name, color, rough=0.32):
    """Brushed metal (brass, silver, iron): anisotropic sheen reads as brushing."""
    mat, b = _mat(name)
    if b is None:
        return mat
    b.inputs["Base Color"].default_value = (*rgb(color), 1)
    b.inputs["Metallic"].default_value = 1.0
    b.inputs["Roughness"].default_value = rough
    b.inputs["Anisotropic"].default_value = 0.6
    mat.diffuse_color = (*rgb(color), 1)
    return mat


def mat_flat(name, color, strength=1.0):
    """Colour that ignores the light: painted gem faces that read the same at any angle."""
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Color"].default_value = (*rgb(color), 1)
    em.inputs["Strength"].default_value = strength
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    mat.diffuse_color = (*rgb(color), 1)
    return mat


def mat_gem(name, color, glow=0.0, rough=0.08):
    """Crystal: glossy, a little see-through, with an optional inner glow."""
    mat, b = _mat(name)
    if b is None:
        return mat
    b.inputs["Base Color"].default_value = (*rgb(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = 0.8
    b.inputs["Transmission Weight"].default_value = 0.25
    b.inputs["IOR"].default_value = 1.6
    if glow > 0:
        b.inputs["Emission Color"].default_value = (*rgb(color), 1)
        b.inputs["Emission Strength"].default_value = glow
    mat.diffuse_color = (*rgb(color), 1)
    return mat


def mat_snow(name="M_Snow", rough=0.85):
    """Clean, slightly cool snow with a faint sparkle; no photo texture."""
    mat, b = _mat(name)
    if b is None:
        return mat
    nt = mat.node_tree
    b.inputs["Base Color"].default_value = (*rgb("snow"), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Subsurface Weight"].default_value = 0.15
    b.inputs["Subsurface Radius"].default_value = (0.4, 0.6, 1.0)
    # very soft, large-scale value drift so drifts do not look flat
    tex = nt.nodes.new("ShaderNodeTexNoise")
    tex.inputs["Scale"].default_value = 0.35
    tex.inputs["Detail"].default_value = 1.0
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*rgb("#e3eaf3"), 1)
    ramp.color_ramp.elements[1].color = (*rgb("#f6f9fc"), 1)
    nt.links.new(tex.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    mat.diffuse_color = (*rgb("snow"), 1)
    return mat


def mat_ice(name="M_Ice", color="ice", rough=0.06):
    mat, b = _mat(name)
    if b is None:
        return mat
    b.inputs["Base Color"].default_value = (*rgb(color), 1)
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Transmission Weight"].default_value = 0.2
    mat.diffuse_color = (*rgb(color), 1)
    return mat


# ------------------------------------------------------------------ edges


def bevel(obj, width, segments=2, limit_deg=40, harden=True):
    """Narrow bevel (metal), wider rounded bevel (wood): catches light at game size."""
    m = obj.modifiers.new("Bevel", "BEVEL")
    m.width = width
    m.segments = segments
    m.limit_method = "ANGLE"
    m.angle_limit = math.radians(limit_deg)
    m.harden_normals = harden
    if harden and hasattr(obj.data, "use_auto_smooth"):
        obj.data.use_auto_smooth = True
    return m


def shade_flat(obj):
    for p in obj.data.polygons:
        p.use_smooth = False


def shade_smooth(obj):
    for p in obj.data.polygons:
        p.use_smooth = True
