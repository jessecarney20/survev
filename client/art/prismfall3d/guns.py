"""
New guns, modeled and rendered in Blender.

Each gun is rendered twice:
  - a side view for its loot icon (128 x 128, barrel to the right)
  - a top view for the sprite held in the hands (28 px wide, barrel up,
    the back of the gun at the bottom edge), like the game's own gun sprites

    blender -b --factory-startup -P client/art/prismfall3d/guns.py -- OUT_DIR [names]
    python3 client/art/prismfall3d/finish_guns.py OUT_DIR
"""

import math
import os
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib3d as L  # noqa: E402

# ---------------------------------------------------------------- materials


def stripes(name, a, b, scale=6.0):
    """Candy-cane stripes running diagonally around the part."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = 0.25
    bsdf.inputs["Coat Weight"].default_value = 0.8
    coord = nt.nodes.new("ShaderNodeTexCoord")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "DIAGONAL"
    wave.inputs["Scale"].default_value = scale
    wave.inputs["Distortion"].default_value = 0
    nt.links.new(coord.outputs["Object"], wave.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "CONSTANT"
    ramp.color_ramp.elements[0].color = (*L.hex_to_rgb(a), 1)
    ramp.color_ramp.elements[1].position = 0.5
    ramp.color_ramp.elements[1].color = (*L.hex_to_rgb(b), 1)
    nt.links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def metal(color, rough=0.35):
    return L.mat_solid(f"metal{color}", color, rough=rough, metallic=0.85)


def matte(color, rough=0.6, glow=0.0):
    return L.mat_solid(f"matte{color}{glow}", color, rough=rough, glow=glow)


# ---------------------------------------------------------------- parts (gun points along +x)


def part_box(mat, x0, x1, z0, z1, w=0.32, y=0.0, bevel=0.03):
    return L.box("part", mat, (x1 - x0, w, z1 - z0), ((x0 + x1) / 2, y, z0), bevel=bevel)


def part_tube(mat, x0, x1, z, r, sides=16):
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=r, depth=x1 - x0, location=((x0 + x1) / 2, 0, z), rotation=(0, math.pi / 2, 0))
    obj = bpy.context.active_object
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def part_slant(mat, x, z_top, length, angle, w=0.28, t=0.3):
    """A grip or magazine hanging down at an angle."""
    obj = L.box("slant", mat, (t, w, length), (0, 0, -length))
    obj.location = (x, 0, z_top)
    obj.rotation_euler = (0, math.radians(angle), 0)
    return obj


def gem(mat, x, z, r=0.16):
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=r, location=(x, 0, z))
    bpy.context.active_object.data.materials.append(mat)


# ---------------------------------------------------------------- the guns
# lengths: short 1.9, medium 2.6, long 3.8 (top sprites 96 / 124 / 184 px tall)


def candycane_smg():
    cane = stripes("cane", "#f4f4f4", "#d01c28", 9)
    dark = metal("#2b2f36")
    part_box(cane, -1.1, 0.7, 0.0, 0.42)
    part_tube(dark, 0.7, 1.5, 0.26, 0.09)
    part_box(dark, 0.62, 0.95, 0.38, 0.5, w=0.18)  # front sight
    part_slant(cane, 0.15, 0.05, 0.75, 8, w=0.24, t=0.24)  # magazine
    part_slant(dark, -0.55, 0.05, 0.55, -14)  # grip
    # the stock curls like the hook of a candy cane
    bpy.ops.mesh.primitive_torus_add(major_radius=0.32, minor_radius=0.1, location=(-1.25, 0, 0.18), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(cane)
    return "med"


def nutcracker():
    red = L.mat_solid("lacquer", "#b3121f", rough=0.25, coat=1.0)
    gold = metal("#e2b23c", 0.25)
    wood = L.mat_solid("walnut", "#5a3720", rough=0.55)
    part_box(red, -0.8, 0.5, 0.0, 0.42)
    part_tube(metal("#30343b"), 0.5, 2.0, 0.3, 0.1)
    part_tube(wood, 0.6, 1.5, 0.12, 0.13)  # pump
    for x in (0.75, 1.3):
        part_tube(gold, x, x + 0.08, 0.12, 0.15)
    part_box(wood, -1.9, -0.8, -0.1, 0.36, w=0.26)  # stock
    part_slant(wood, -0.55, 0.05, 0.55, -14)
    part_box(gold, -0.6, 0.4, 0.42, 0.48, w=0.2)  # gold trim like the soldier's braid
    return "long"


def frostbite_rifle():
    ice = L.mat_crystal("ice", "#8fdcff", glow=0.35, transmission=0.35, rough=0.06)
    steel = metal("#c9d2dc", 0.25)
    dark = metal("#2b3440")
    part_box(dark, -0.5, 0.9, 0.0, 0.38)
    part_tube(steel, 0.9, 2.6, 0.25, 0.08)
    part_tube(dark, -0.3, 0.8, 0.62, 0.13)  # scope
    part_tube(ice, -0.38, -0.26, 0.62, 0.17)
    part_tube(ice, 0.72, 0.84, 0.62, 0.17)
    part_box(ice, -1.5, -0.5, -0.05, 0.34, w=0.26)  # crystal stock
    part_slant(dark, -0.35, 0.05, 0.5, -14)
    for k in range(4):
        c = L.crystal(f"icicle{k}", ice, 0.07, 0.25, 0.15, L.rng_for("ice", k))
        L.place(c, (1.1 + k * 0.38, 0, 0.18), tilt=math.radians(180), toward=0)
    return "long"


def sleighbell():
    green = L.mat_solid("pine", "#1f6b3a", rough=0.4, coat=0.6)
    gold = metal("#e8b93a", 0.22)
    dark = metal("#262a31")
    part_box(green, -1.0, 0.8, 0.0, 0.5, w=0.38)
    part_tube(dark, 0.8, 2.1, 0.3, 0.11)
    part_tube(dark, 1.7, 1.85, 0.3, 0.16)
    # a drum of sleigh bells for a magazine
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=0.36, depth=0.3, location=(0.1, 0, -0.25), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(gold)
    for k in range(5):
        gem(gold, -0.2 + k * 0.17, -0.62, 0.09)
    part_box(green, -1.9, -1.0, -0.05, 0.42, w=0.3)
    part_slant(dark, -0.6, 0.05, 0.55, -14)
    part_box(L.mat_solid("ribbon", "#c8102e", rough=0.4), -0.2, 0.0, 0.0, 0.52, w=0.42)
    return "long"


def prism_blaster():
    violet = L.mat_crystal("prismcore", "#9a5cff", glow=1.2, transmission=0.2, rough=0.05)
    white = L.mat_solid("shellwhite", "#e9ecf2", rough=0.3, coat=0.7)
    dark = metal("#23202b")
    part_box(white, -0.9, 0.7, 0.0, 0.44, w=0.36)
    part_box(violet, -0.55, 0.45, 0.14, 0.32, w=0.4)  # glowing core window
    part_tube(dark, 0.7, 1.6, 0.25, 0.1)
    for k in range(3):
        part_tube(violet, 0.85 + k * 0.22, 0.93 + k * 0.22, 0.25, 0.14)
    part_slant(white, 0.15, 0.05, 0.6, 10, w=0.26)
    part_slant(dark, -0.5, 0.05, 0.5, -14)
    part_box(white, -1.6, -0.9, 0.02, 0.4, w=0.28)
    return "med"


def icicle_dmr():
    ice = L.mat_crystal("dmrice", "#a6ecff", glow=0.4, transmission=0.3, rough=0.05)
    steel = metal("#aeb9c6", 0.28)
    dark = metal("#2a313b")
    part_box(steel, -0.7, 0.9, 0.0, 0.4)
    part_tube(dark, 0.9, 2.3, 0.26, 0.085)
    part_tube(dark, -0.2, 0.7, 0.6, 0.11)  # scope
    part_slant(ice, 0.25, 0.05, 0.6, 6, w=0.26)
    part_slant(dark, -0.45, 0.05, 0.5, -14)
    part_box(ice, -1.5, -0.7, 0.0, 0.36, w=0.26)
    # an icicle bayonet
    c = L.crystal("bayonet", ice, 0.07, 0.5, 0.25, L.rng_for("bayonet", 1))
    L.place(c, (2.2, 0, 0.12), tilt=math.radians(90), toward=0)
    return "long"


GUNS = {
    "candycane_smg": candycane_smg,
    "nutcracker": nutcracker,
    "frostbite_rifle": frostbite_rifle,
    "sleighbell": sleighbell,
    "prism_blaster": prism_blaster,
    "icicle_dmr": icicle_dmr,
}
# top sprite height in px (28 px wide) and the length of gun it covers, in model units
SIZES = {"short": (96, 2.0), "med": (124, 2.7), "long": (184, 4.1)}


def model_bounds():
    xs = []
    for obj in bpy.context.scene.objects:
        if obj.type == "MESH" and obj.name != "shadow_catcher":
            for c in obj.bound_box:
                xs.append((obj.matrix_world @ Vector(c)).x)
    return min(xs), max(xs)


def render(out_dir, name):
    L.reset_scene(samples=48)
    scene = bpy.context.scene
    bpy.data.objects["shadow_catcher"].hide_render = True
    size = GUNS[name]()
    x0, x1 = model_bounds()
    cam = scene.camera
    sun = bpy.data.objects["sun"]

    # side view (loot icon): camera on the -y side looking at the gun's side
    span = (x1 - x0) * 1.12
    cam.data.ortho_scale = span
    cam.location = ((x0 + x1) / 2, -50, 0.05)
    cam.rotation_euler = (math.radians(90), 0, 0)
    cam.data.clip_start = 0.1
    cam.data.clip_end = 200
    sun.rotation_euler = Vector((0.45, 0.8, -0.6)).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = scene.render.resolution_y = 256
    scene.render.filepath = os.path.join(out_dir, f"{name}-loot.png")
    bpy.ops.render.render(write_still=True)

    # top view (held in the hands): barrel up, the back of the gun on the bottom edge
    px, length = SIZES[size]
    for obj in scene.objects:
        if obj.type == "MESH" and obj.name != "shadow_catcher":
            obj.matrix_world = __import__("mathutils").Matrix.Rotation(math.pi / 2, 4, "Z") @ obj.matrix_world
    cam.rotation_euler = (0, 0, 0)
    cam.location = (0, x0 + length / 2, 50)
    cam.data.ortho_scale = length
    sun.rotation_euler = Vector((0.6, -0.5, -0.8)).to_track_quat("-Z", "Y").to_euler()
    scene.render.resolution_x = 28 * 2
    scene.render.resolution_y = px * 2
    scene.render.filepath = os.path.join(out_dir, f"{name}-top.png")
    bpy.ops.render.render(write_still=True)
    print(f"RENDERED gun {name} ({size})", flush=True)


if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    out = os.path.abspath(args[0] if args else "gun-renders")
    os.makedirs(out, exist_ok=True)
    for name in args[1:] or list(GUNS):
        render(out, name)
