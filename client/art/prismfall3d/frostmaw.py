"""
The Frostmaw: a cannon with the head of the Ice Dragon for a muzzle. What the dragon
leaves behind when it is shot down, and the one gun that breathes instead of shooting.

- frostmaw-top    held in the hands: seen from above, the head at the top of the picture
- frostmaw-loot   its loot icon: from the side and a little from above

    blender -b --factory-startup -P client/art/prismfall3d/frostmaw.py -- OUT_DIR [--preview]
    python3 client/art/prismfall3d/finish_frostmaw.py OUT_DIR

Built in the dragon's own units (dragon.py: its head is 7 units long), pointing toward +x.
"""

import math
import os
import random
import sys

import bpy
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import dragon as D  # noqa: E402
import style as S  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["frostmaw-renders"]
OUT = os.path.abspath(ARGS[0])
PREVIEW = "--preview" in ARGS
os.makedirs(OUT, exist_ok=True)

# the middle of the barrel
AXIS = 2.45


def ball(name, loc, scale, mat, rot=(0, 0, 0), seg=26):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=seg, ring_count=14, radius=1, location=loc, rotation=rot)
    o = bpy.context.active_object
    o.name = name
    o.scale = scale
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def ring(name, x, r, width, mat, y=0.0, z=AXIS, sides=40, bev=0.06):
    """A band around the barrel."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=sides, radius=r, depth=width, location=(x, y, z), rotation=(0, math.pi / 2, 0))
    o = bpy.context.active_object
    o.name = name
    o.data.materials.append(mat)
    S.shade_smooth(o)
    S.bevel(o, bev, 3)
    return o


def block(name, x0, x1, w, z0, z1, mat, y=0.0, bev=0.1):
    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, y, (z0 + z1) / 2))
    o = bpy.context.active_object
    o.name = name
    o.scale = (abs(x1 - x0), w, z1 - z0)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.data.materials.append(mat)
    S.bevel(o, bev, 3)
    return o


def hose(name, pts, r, mat):
    cu = bpy.data.curves.new(name, "CURVE")
    cu.dimensions = "3D"
    cu.bevel_depth = r
    cu.bevel_resolution = 6
    sp = cu.splines.new("NURBS")
    sp.points.add(len(pts) - 1)
    for p, q in zip(sp.points, pts):
        p.co = (*q, 1)
    sp.use_endpoint_u = True
    sp.order_u = 4
    o = bpy.data.objects.new(name, cu)
    bpy.context.scene.collection.objects.link(o)
    cu.materials.append(mat)
    return o


def cold(name, strength):
    """The frost in the tanks: swirls of light, brighter toward the middle."""
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.5
    noise.inputs["Detail"].default_value = 5.0
    noise.inputs["Distortion"].default_value = 1.6
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    e = ramp.color_ramp.elements
    e[0].position, e[0].color = 0.36, (*S.rgb("#0c5f9c"), 1)
    e[1].position, e[1].color = 0.68, (*S.rgb("#f2ffff"), 1)
    m = e.new(0.52)
    m.color = (*S.rgb("#46d8ff"), 1)
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Emission Color"])
    b.inputs["Emission Strength"].default_value = strength
    b.inputs["Roughness"].default_value = 0.08
    b.inputs["Coat Weight"].default_value = 1.0
    mat["glows"] = True
    return mat


def jaws(open_deg):
    """The dragon's head with its lower jaw dropped (dragon.py only shows it from above)."""
    before = set(bpy.context.scene.objects)
    D.head()
    new = [o for o in bpy.context.scene.objects if o not in before]
    low = [o for o in new if o.name.split(".")[0] in ("Jaw", "Throat")]
    hinge = Vector((0.5, 0, 2.25))
    turn = Matrix.Translation(hinge) @ Matrix.Rotation(math.radians(open_deg), 4, "Y") @ Matrix.Translation(-hinge)
    bpy.context.view_layer.update()
    for o in low:
        o.matrix_world = turn @ o.matrix_world
    tooth = bpy.data.materials["M_Dragon_Tooth"]
    dark = bpy.data.materials["M_Dragon_ScalesDark"]
    for o in new:
        if o.name.startswith("Fang"):
            bpy.data.objects.remove(o)
    # teeth down from the upper jaw and up from the lower one
    for side in (-1, 1):
        for x, ln in ((4.4, 1.0), (3.75, 0.6), (3.15, 0.72), (2.55, 0.5), (1.95, 0.42)):
            y = side * (0.5 if x > 4 else 0.66)
            D.spike("Fang", (x, y, 2.55), (x - 0.12, y * 1.12, 2.55 - ln), 0.15, tooth, sides=7, bend=(0.06, 0, 0))
            a = turn @ Vector((x - 0.2, y * 1.05, 2.28))
            b = turn @ Vector((x - 0.05, y * 1.18, 2.28 + ln * 0.8))
            D.spike("Fang", a, b, 0.13, tooth, sides=7)
    # the chin, and a beard of icicles under it
    chin = ball("Chin", (0, 0, 0), (2.3, 0.86, 0.34), dark)
    chin.matrix_world = turn @ Matrix.Translation((2.55, 0, 1.86)) @ Matrix.Diagonal((2.3, 0.86, 0.34, 1))
    horn = bpy.data.materials["M_Dragon_Spikes"]
    for x, ln in ((3.9, 0.7), (3.1, 1.0), (2.2, 0.85), (1.4, 0.6)):
        a = turn @ Vector((x, 0, 1.7))
        D.spike("Beard", a, a + Vector((-0.55, 0, -ln)), 0.17, horn, sides=6)
    # what glows deep in its throat
    ball("Gullet", (1.7, 0, 2.18), (1.25, 0.62, 0.42), cold("M_Maw_Gullet", 3.2))


def frostmaw(open_deg, tail=True):
    rng = random.Random(11)
    jaws(open_deg)
    steel = S.mat_metal("M_Maw_Steel", "#4b5a70", 0.34)
    dark = S.mat_metal("M_Maw_Dark", "#232c3d", 0.4)
    brass = S.mat_metal("M_Maw_Brass", "#d9a441", 0.26)
    grip = S.mat_paint("M_Maw_Leather", "#4a2b20", rough=0.62)
    rubber = S.mat_paint("M_Maw_Hose", "#161c28", rough=0.5, coat=0.3)
    horn = bpy.data.materials["M_Dragon_Spikes"]
    plates = bpy.data.materials["M_Dragon_Scales"]
    darker = bpy.data.materials["M_Dragon_ScalesDark"]
    pale = bpy.data.materials["M_Dragon_ScalesPale"]
    frost = cold("M_Maw_Frost", 2.0)

    # the barrel, from the neck to the breech
    ring("Barrel", -4.9, 1.12, 6.2, steel)
    for x, r, w in ((-2.15, 1.34, 0.5), (-2.75, 1.2, 0.22), (-7.0, 1.3, 0.5), (-7.55, 1.42, 0.3)):
        ring("Band", x, r, w, brass)
    for k in range(14):
        a = math.tau * k / 14
        ball("Rivet", (-2.15, math.cos(a) * 1.34, AXIS + math.sin(a) * 1.34), (0.1, 0.1, 0.1), brass, seg=12)

    # scales grown over it, a spine of ice along the top
    for i in range(5):
        x = -3.45 - i * 0.74
        for j in range(-2, 3):
            a = j * 0.44
            n = Vector((0, math.sin(a), math.cos(a)))
            mat = pale if abs(j) == 2 else (darker if (i + j) % 2 else plates)
            D.put_scale(x - (j % 2) * 0.36, n.y * 1.14, AXIS + n.z * 1.14, n + Vector((-0.1, 0, 0)), 0.86, mat, stretch=1.2)
    for i in range(5):
        x = -3.0 - i * 0.9
        t = 0.75 + 0.3 * math.sin((i + 0.6) / 5 * math.pi)
        D.spike("Spine", (x, 0, AXIS + 1.0), (x - 0.95 * t, 0, AXIS + 1.2 + t), 0.25, horn, sides=5, bend=(0.12, 0, 0.12), flat=0.7)

    # a tank of frost on either side, held by brass
    for side in (-1, 1):
        y = side * 1.72
        ring(f"Tank_{side}", -5.0, 0.62, 3.0, frost, y=y, z=2.3, bev=0.3)
        for x in (-3.35, -6.65):
            ring("TankCap", x, 0.73, 0.46, brass, y=y, z=2.3, bev=0.16)
            ball("TankEnd", (x + (0.3 if x > -5 else -0.3), y, 2.3), (0.34, 0.55, 0.55), brass)
        ring("Strap", -5.0, 0.69, 0.2, dark, y=y, z=2.3, bev=0.04)
        hose(f"Hose_{side}", [(-3.0, y, 2.3), (-2.4, side * 2.05, 2.5), (-1.8, side * 1.9, 2.5), (-1.3, side * 1.1, 2.3)], 0.2, rubber)
        hose(f"HoseBack_{side}", [(-6.9, y, 2.3), (-7.6, side * 2.0, 2.2), (-8.3, side * 1.6, 2.2), (-8.8, side * 0.7, 2.3)], 0.2, rubber)

    # the breech with its dial, and (held in the hands) a stock like the end of the dragon's tail
    block("Breech", -10.1, -7.6, 1.9, 1.4, 3.4, dark, bev=0.22)
    block("BreechTop", -9.65, -8.05, 1.25, 3.35, 3.6, brass, bev=0.1)
    ball("Dial", (-8.85, 0, 3.6), (0.46, 0.46, 0.16), cold("M_Maw_Dial", 1.6))
    if tail:
        block("Stock", -12.0, -10.0, 1.05, 1.7, 3.0, plates, bev=0.3)
        for i in range(3):
            D.put_scale(-10.5 - i * 0.62, 0, 3.05, Vector((-0.05, 0, 1)), 1.25 - i * 0.1, darker if i % 2 else plates, stretch=1.2)
        for ang, ln in ((0.0, 1.7), (0.6, 1.4), (-0.6, 1.4)):
            D.spike("TailBlade", (-11.7, 0, 2.4), (-11.7 - math.cos(ang) * ln, math.sin(ang) * ln, 2.4), 0.36, horn, sides=4, flat=1.3)

    # (seen from the side:) grip, trigger and the pump under the barrel
    g = block("Grip", -0.55, 0.55, 0.8, -2.6, 0.0, grip, bev=0.2)
    g.matrix_world = Matrix.Translation((-8.9, 0, 1.6)) @ Matrix.Rotation(math.radians(16), 4, "Y")
    bpy.ops.mesh.primitive_torus_add(major_radius=0.68, minor_radius=0.13, location=(-7.45, 0, 0.85), rotation=(math.pi / 2, 0, 0))
    bpy.context.active_object.data.materials.append(brass)
    D.spike("Trigger", (-7.45, 0, 1.5), (-7.25, 0, 0.7), 0.14, brass, sides=6)
    ring("Pump", -4.9, 0.72, 2.3, grip, z=0.85, bev=0.2)
    for x in (-6.0, -3.8):
        ring("PumpBand", x, 0.82, 0.24, brass, z=0.85)
    # frost creeping over the metal
    for _ in range(14):
        x, a = rng.uniform(-6.6, -3.0), rng.uniform(-1.1, 1.1)
        ball("Rime", (x, math.sin(a) * 1.2, AXIS + math.cos(a) * 1.2), (rng.uniform(0.1, 0.3), rng.uniform(0.1, 0.22), 0.05), S.mat_snow(), seg=10)


def shot(name, w, h, unit_px, eye, up, center, samples=64):
    """One picture: `w` x `h` units round `center`, seen from the direction `eye`."""
    s = bpy.context.scene
    data = bpy.data.cameras.new("CAM")
    data.type = "ORTHO"
    data.ortho_scale = max(w, h)
    data.clip_end = 400
    cam = bpy.data.objects.new("CAM", data)
    s.collection.objects.link(cam)
    d = Vector(eye).normalized()
    z, x = d, Vector(up).cross(d).normalized()
    y = z.cross(x)
    cam.matrix_world = Matrix.Translation(Vector(center) + d * 100) @ Matrix((x, y, z)).transposed().to_4x4()
    s.camera = cam
    s.render.resolution_x, s.render.resolution_y = round(w * unit_px), round(h * unit_px)
    s.cycles.samples = 14 if PREVIEW else samples
    s.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


def rim(energy=0.8):
    for side in (-1, 1):
        data = bpy.data.lights.new(f"L_Rim_{side}", "SUN")
        data.energy = energy
        data.angle = math.radians(20)
        data.color = (0.62, 0.86, 1.0)
        o = bpy.data.objects.new(f"L_Rim_{side}", data)
        bpy.context.scene.collection.objects.link(o)
        o.rotation_euler = (side * math.radians(64), 0, 0)


if __name__ == "__main__":
    # from above, the head toward the top of the picture
    S.new_scene("frostmaw", samples=64)
    S.top_light()
    rim()
    frostmaw(16)
    if not PREVIEW:
        bpy.context.view_layer.update()
        S.save_blend(os.path.join(HERE, "blend", "frostmaw.blend"))
    size = (6.8, 18.8, 30)
    shot("frostmaw-top", *size, (0, 0, 1), (1, 0, 0), (-4.4, 0, 0))

    # its icon: three quarters from the side
    S.new_scene("frostmaw-loot", samples=64)
    S.key_light()
    rim(0.5)
    frostmaw(30, tail=False)
    shot("frostmaw-loot", 15.4, 15.4, 34, (0.34, -1.0, 0.5), (0.16, 0, 1), (-2.9, 0, 1.9))
