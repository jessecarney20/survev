"""
The PRISMFALL title: letters cut from ice with snow on top, and a tall crystal
for the I. Seen from the front, a little from above.

  blender -b --factory-startup -P client/art/prismfall3d/logo.py -- OUT.png [--preview]
"""

import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import style as S  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :]
OUT = os.path.abspath(ARGS[0])
PREVIEW = "--preview" in ARGS
FONT = "/usr/share/fonts/opentype/inter/InterDisplay-Black.otf"

DEEP = 0.17  # half the letters' thickness
random.seed(12)

scene = S.new_scene("PrismfallLogo", 24 if PREVIEW else 220)
scene.cycles.max_bounces = 8
scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (*S.rgb("#7f98cc"), 1)
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.42


def ice(name, stops, rough=0.12, glow=0.16):
    """Coloured by height (z), a little lit from inside, glossy."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    coord = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Position"], sep.inputs[0])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.7
    noise.inputs["Detail"].default_value = 3
    nt.links.new(coord.outputs["Position"], noise.inputs["Vector"])
    add = nt.nodes.new("ShaderNodeMath")
    add.operation = "MULTIPLY_ADD"
    nt.links.new(noise.outputs["Fac"], add.inputs[0])
    add.inputs[1].default_value = 0.34
    nt.links.new(sep.outputs["Z"], add.inputs[2])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements.remove(ramp.color_ramp.elements[1])
    for i, (at, color) in enumerate(stops):
        e = ramp.color_ramp.elements[0] if i == 0 else ramp.color_ramp.elements.new(at)
        e.position = at
        e.color = (*S.rgb(color), 1)
    nt.links.new(add.outputs[0], ramp.inputs[0])
    nt.links.new(ramp.outputs[0], b.inputs["Base Color"])
    nt.links.new(ramp.outputs[0], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = glow
    b.inputs["Roughness"].default_value = rough
    b.inputs["Coat Weight"].default_value = 1.0
    b.inputs["Coat Roughness"].default_value = 0.05
    b.inputs["Specular IOR Level"].default_value = 0.7
    return mat


FACE = ice("M_IceFace", [(0.0, "#4326b8"), (0.3, "#5a55ea"), (0.62, "#2fb4f2"), (0.92, "#a8f3ff")])
EDGE = ice("M_IceEdge", [(0.0, "#7a63f5"), (0.4, "#7fb0ff"), (0.95, "#f2fdff")], rough=0.2, glow=0.24)
GEM = ice("M_Gem", [(0.0, "#a02be0"), (0.35, "#6a48f5"), (0.72, "#22c3f5"), (1.0, "#c9fbff")], rough=0.05, glow=0.2)
BACK = S.mat_paint("M_Plate", "#141a44", rough=0.5)
SNOW = S.mat_snow("M_LogoSnow")

font = bpy.data.fonts.load(FONT)
letters = []


def letter(ch, x, mat, edge, grow=0.0, depth=DEEP, y=0.0, bevel=0.055):
    data = bpy.data.curves.new(f"L_{ch}", "FONT")
    data.body = ch
    data.font = font
    data.size = 1.42
    data.align_x = "LEFT"
    data.extrude = depth - bevel
    data.bevel_depth = bevel
    data.bevel_resolution = 0
    data.offset = grow - bevel * 0.35
    data.resolution_u = 10
    obj = bpy.data.objects.new(f"L_{ch}", data)
    scene.collection.objects.link(obj)
    obj.matrix_world = Matrix.Translation((x, y, 0)) @ Matrix.Rotation(math.radians(90), 4, "X")
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mesh.transform(obj.matrix_world)
    scene.collection.objects.unlink(obj)
    solid = bpy.data.objects.new(f"M_{ch}", mesh)
    scene.collection.objects.link(solid)
    mesh.materials.clear()
    mesh.materials.append(mat)
    mesh.materials.append(edge)
    for p in mesh.polygons:
        p.use_smooth = False
        p.material_index = 0 if abs(p.normal.y) > 0.95 else 1
    return solid


def crystal(x, z0, z1, r):
    """The I: a six-sided crystal, taller than the letters."""
    rings = [(z0, 0.0), (z0 + 0.24, r), (z1 - 0.46, r * 1.06), (z1, 0.0)]
    verts, faces = [], []
    # (turned so that one edge faces you: a bright side and a dark one)
    turn = math.radians(-90 + 11)
    for z, rad in rings:
        if rad == 0:
            verts.append((x, 0, z))
            continue
        for i in range(6):
            a = turn + i * math.pi / 3
            verts.append((x + math.cos(a) * rad, math.sin(a) * rad, z + 0.05 * math.sin(a * 2 + z)))
    lo, a0, b0, hi = 0, 1, 7, 13
    for i in range(6):
        j = (i + 1) % 6
        faces += [(lo, a0 + j, a0 + i), (a0 + i, a0 + j, b0 + j, b0 + i), (b0 + i, b0 + j, hi)]
    mesh = bpy.data.meshes.new("Crystal")
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    mesh.materials.append(GEM)
    obj = bpy.data.objects.new("Crystal", mesh)
    scene.collection.objects.link(obj)
    S.bevel(obj, 0.018, 1, 20)
    return obj


def width_of(obj):
    xs = [v.co.x for v in obj.data.vertices]
    return min(xs), max(xs)


# set the letters one after the other, with even gaps
GAP = 0.075
x = 0.0
tops = []
for ch in "PRISMFALL":
    if ch == "I":
        r = 0.2
        crystal(x + r + 0.02, -0.26, 1.42, r)
        x += 2 * r + 0.04 + GAP
        continue
    obj = letter(ch, 0.0, FACE, EDGE)
    lo, hi = width_of(obj)
    # (an A leans away from its neighbours, an L leaves room above its foot)
    tuck = {"A": 0.10, "F": 0.0}.get(ch, 0.0)
    obj.data.transform(Matrix.Translation((x - lo - tuck, 0, 0)))
    back = letter(ch, 0.0, BACK, BACK, grow=0.075, depth=0.10, y=0.17, bevel=0.03)
    back.data.transform(Matrix.Translation((x - lo - tuck, 0, 0)))
    # (sharp corners grow into long thorns: they end where the plate ends)
    for v in back.data.vertices:
        v.co.z = min(max(v.co.z, -0.1), 1.16)
    letters.append(obj)
    x += hi - lo - tuck + GAP - (0.12 if ch == "A" else 0) - (0.02 if ch == "F" else 0)
total = x - GAP

# the same dark plate behind the crystal
ball = bpy.data.meshes.new("GemBack")
for obj in list(scene.collection.objects):
    if obj.name.startswith("Crystal"):
        dark = obj.copy()
        dark.data = obj.data.copy()
        dark.data.materials.clear()
        dark.data.materials.append(BACK)
        cx = sum(v.co.x for v in dark.data.vertices) / len(dark.data.vertices)
        dark.data.transform(
            Matrix.Translation((cx, 0.17, 0.58)) @ Matrix.Diagonal((1.42, 0.5, 1.09, 1)) @ Matrix.Translation((-cx, 0, -0.58))
        )
        scene.collection.objects.link(dark)

#
# Snow lies on everything that faces up
#
meta = bpy.data.metaballs.new("Snow")
meta.resolution = 0.05 if PREVIEW else 0.022
meta.render_resolution = meta.resolution
meta.threshold = 0.35
snow = bpy.data.objects.new("Snow", meta)
scene.collection.objects.link(snow)


def flake(x, y, z, r, sx=1.0, sy=1.0, sz=0.62):
    e = meta.elements.new(type="ELLIPSOID")
    e.co = (x, y, z)
    e.radius = r
    e.size_x, e.size_y, e.size_z = sx, sy, sz


for obj in letters:
    mesh = obj.data
    spots = []
    for p in mesh.polygons:
        if p.normal.z < 0.8 or p.area < 1e-5:
            continue
        xs = [mesh.vertices[i].co.x for i in p.vertices]
        zs = [mesh.vertices[i].co.z for i in p.vertices]
        spots.append((min(xs), max(xs), sum(zs) / len(zs)))
    # join the little pieces of a curve
    spots.sort(key=lambda s: (round(s[2], 1), s[0]))
    top = max(z for _, _, z in spots)
    for lo, hi, z in spots:
        high = z > top - 0.12
        n = max(1, int((hi - lo) / 0.07))
        for i in range(n + 1):
            u = i / n
            px = lo + (hi - lo) * u
            edge = min(u, 1 - u) * (hi - lo)
            r = (0.17 if high else 0.105) * random.uniform(0.86, 1.14) * (0.82 if edge < 0.05 else 1.0)
            flake(px, -0.015, z + r * 0.18, r, 1.0, 1.28 if high else 1.15)
            # it hangs over the front here and there
            if high and random.random() < 0.3:
                flake(px, -DEEP * 0.92, z - random.uniform(0.0, 0.07), r * 0.62, 0.9, 0.7, 1.2)

bpy.context.view_layer.update()
solid = bpy.data.meshes.new_from_object(snow.evaluated_get(bpy.context.evaluated_depsgraph_get()))
scene.collection.objects.unlink(snow)
drift = bpy.data.objects.new("SnowMesh", solid)
solid.materials.clear()
solid.materials.append(SNOW)
for p in solid.polygons:
    p.use_smooth = True
scene.collection.objects.link(drift)


def sun(name, energy, color, from_, soft):
    data = bpy.data.lights.new(name, "SUN")
    data.energy, data.color, data.angle = energy, S.rgb(color), math.radians(soft)
    obj = bpy.data.objects.new(name, data)
    obj.rotation_euler = (-Vector(from_)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(obj)


def panel(energy, color, loc, size, at):
    data = bpy.data.lights.new("Panel", "AREA")
    data.energy, data.color, data.shape = energy, S.rgb(color), "RECTANGLE"
    data.size, data.size_y = size
    obj = bpy.data.objects.new("Panel", data)
    obj.location = loc
    obj.rotation_euler = (Vector(at) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(obj)


mid = total / 2
sun("Key", 2.6, "#fff4e2", (-0.7, -1.0, 1.25), 7)
sun("Rim", 1.5, "#8fd8ff", (0.9, -0.5, 0.35), 12)
panel(55, "#ffffff", (mid - 1.5, -3.4, 2.7), (5.0, 0.5), (mid, 0, 0.5))
panel(26, "#d48bff", (mid + 3.0, -2.6, -1.0), (3.0, 1.2), (mid, 0, 0.4))

cam_data = bpy.data.cameras.new("Cam")
cam_data.type = "PERSP"
cam_data.lens = 85
cam = bpy.data.objects.new("Cam", cam_data)
scene.collection.objects.link(cam)
target = Vector((mid, 0, 0.57))
cam.location = target + Vector((0, -18.0, 3.4))
cam.rotation_euler = (target - cam.location).to_track_quat("-Z", "Y").to_euler()
W, H = 1400, 440
scene.render.resolution_x, scene.render.resolution_y = (W // 2, H // 2) if PREVIEW else (W, H)
dist = (target - cam.location).length
cam_data.sensor_width = 36
cam_data.lens = 36 * dist / (total + 0.5)
scene.camera = cam
scene.render.filepath = OUT
bpy.ops.render.render(write_still=True)
print("LOGO", total)
