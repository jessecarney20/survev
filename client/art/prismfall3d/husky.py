"""
The husky that comes along with you on Prismfall, in Blender.

Fur is made the way the sleeping husky by the Loadout campfire is (camp.py, `fur`): balls
melted into one shape with a shaggy surface. A pose moves the balls about; every pose is
rendered at 16 headings with the light fixed at the top-left, like the vehicles.

    blender -b --factory-startup -P client/art/prismfall3d/husky.py -- OUT_DIR [poses...] [--preview]
    python3 client/art/prismfall3d/finish_husky.py OUT_DIR

- run-0..7     a gallop: gathered under the belly, then stretched out
- sit-0..2     sitting, the tail wagging from side to side
- bark-0..1    standing, head up: mouth shut, mouth open
- dig-0..1     front paws in the snow, one after the other
- sleep-0      curled up

Units are game units, nose toward +x: about 2.6 from the nose to the rump.
"""

import math
import os
import sys

import bpy

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import lib3d as L  # noqa: E402
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import vehicles as V  # noqa: E402
from vehicles import HEADINGS, OUT, PREVIEW, shoot, turn, wanted  # noqa: E402

CANVAS = 5.0
PPU = 32

GREY, GREY_DARK = "#8f9aa8", "#5f6977"
SADDLE, SADDLE_DARK = "#4a5360", "#2c323c"
PALE, PALE_DARK = "#e4e5e4", "#b9bfc7"
WHITE, WHITE_DARK = "#fdfaf4", "#dfdad0"


def fur(name, balls, color, tint, voxel=0.034, shag=0.055, soft=5):
    """A furry shape: overlapping balls (x, y, z, rx, ry, rz) melted into one, with a shaggy surface."""
    made = []
    for x, y, z, rx, ry, rz in balls:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=12, radius=1, location=(x, y, z))
        o = bpy.context.active_object
        o.scale = (rx, ry, rz)
        made.append(o)
    bpy.ops.object.select_all(action="DESELECT")
    for o in made:
        o.select_set(True)
    bpy.context.view_layer.objects.active = made[0]
    bpy.ops.object.join()
    o = bpy.context.active_object
    o.name = name
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    m = o.modifiers.new("Melt", "REMESH")
    m.mode = "VOXEL"
    m.voxel_size = voxel
    m = o.modifiers.new("Soft", "SMOOTH")
    m.iterations = soft
    tex = bpy.data.textures.get("T_Fur") or bpy.data.textures.new("T_Fur", "CLOUDS")
    tex.noise_scale = 0.09
    m = o.modifiers.new("Shag", "DISPLACE")
    m.texture = tex
    m.texture_coords = "LOCAL"
    m.strength = shag
    for mod in list(o.modifiers):
        bpy.ops.object.modifier_apply(modifier=mod.name)
    mat = bpy.data.materials.get(f"M_{name}") or bpy.data.materials.new(f"M_{name}")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.95
    b.inputs["Sheen Weight"].default_value = 0.3
    n = nt.nodes.new("ShaderNodeTexNoise")
    n.inputs["Scale"].default_value = 17.0
    n.inputs["Detail"].default_value = 5
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.32, (*S.rgb(tint), 1)
    els[1].position, els[1].color = 0.58, (*S.rgb(color), 1)
    nt.links.new(n.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    o.data.materials.clear()
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def limb(name, a, b, r0, r1, color, tint, n=6):
    """a leg from the joint a to the paw b"""
    balls = []
    for i in range(n):
        t = i / (n - 1)
        r = r0 + (r1 - r0) * t
        balls.append((*(a[k] + (b[k] - a[k]) * t for k in range(3)), r, r, r))
    return fur(name, balls, color, tint, shag=0.03)


def head(x, y, z, yaw=0.0, up=0.0, jaw=0.0, back=0.0):
    """
    The head, its middle at x, y, z. yaw: looks to the side. up: the nose points up (seen from
    above the snout gets shorter). jaw: how far the mouth is open. back: the ears are laid back.
    """
    c, s = math.cos(yaw), math.sin(yaw)
    flat = math.cos(up)

    def at(dx, dy, dz):
        lift = dx * math.sin(up)
        dx *= flat
        return (x + dx * c - dy * s, y + dx * s + dy * c, z + dz + lift)

    def ball(dx, dy, dz, r):
        return (*at(dx, dy, dz), *r)

    # a dark cap that comes to a point between the eyes, and a white mask
    fur("Husky_Cap", [ball(0, 0, 0, (0.34, 0.33, 0.3)), ball(-0.12, 0, 0.03, (0.3, 0.33, 0.27)), ball(0.2, 0, 0.09, (0.2, 0.1, 0.17))], SADDLE, SADDLE_DARK)
    mask = [
        ball(0.12, 0.2, -0.03, (0.19, 0.15, 0.2)),
        ball(0.12, -0.2, -0.03, (0.19, 0.15, 0.2)),
        ball(0.36, 0, -0.02, (0.21, 0.15, 0.15)),
        ball(0.47, 0, -0.03, (0.14, 0.12, 0.12)),
    ]
    fur("Husky_Mask", mask, WHITE, WHITE_DARK, voxel=0.026, shag=0.025)
    fur("Husky_Brow", [ball(0.13, y, 0.255, (0.055, 0.032, 0.035)) for y in (0.1, -0.1)], PALE_DARK, GREY, voxel=0.018, shag=0.01, soft=2)
    dark = S.mat_paint("M_Husky_Dark", "#15161a", rough=0.3, coat=0.8)
    V.ball("Husky_Nose", at(0.6, 0, 0.035), (0.075, 0.085, 0.065), dark)
    ice = S.mat_paint("M_Husky_Eye", "#58c4ff", rough=0.15, coat=1.0)
    for side in (-1, 1):
        V.ball("Husky_EyeRim", at(0.245, side * 0.155, 0.15), (0.075, 0.055, 0.06), dark)
        V.ball("Husky_Eye", at(0.255, side * 0.16, 0.185), (0.042, 0.036, 0.036), ice)
    if jaw:
        V.ball("Husky_Mouth", at(0.4, 0, -0.16), (0.2, 0.1, 0.05), S.mat_paint("M_Husky_Mouth", "#5a1220", rough=0.5))
        V.ball("Husky_Tongue", at(0.44 + jaw * 0.14, 0, -0.17), (0.2, 0.075, 0.045), S.mat_paint("M_Husky_Tongue", "#f07a8c", rough=0.35, coat=0.5))
    outer = S.mat_paint("M_Husky_Ear", "#2f353f", rough=0.95)
    inner = S.mat_paint("M_Husky_EarIn", "#e6ad9d", rough=0.95)
    for side in (-1, 1):
        # they stand up and lean out and back, so that they can be seen from above
        lean = yaw + side * (math.pi / 2 - 0.25 + 0.75 * back)
        for mat, wide, long, z0, off in ((outer, 0.15, 0.36, 0.25, 0.0), (inner, 0.085, 0.25, 0.292, 0.012)):
            bx, by, bz = at(-0.13, side * 0.2, z0)
            tilt = math.radians(52)
            px, py = math.cos(lean), math.sin(lean)
            bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=wide, radius2=0.012, depth=long, location=(bx + px * (0.1 + off), by + py * (0.1 + off), bz))
            e = bpy.context.active_object
            e.name = "Husky_Ear"
            e.scale = (0.45, 1, 1)
            e.rotation_euler = (0, tilt, lean)
            e.data.materials.append(mat)
            S.shade_smooth(e)


def scarf(x, y, z, r=0.36, lean=0.0):
    """red and cream wool round the neck, with an end that hangs over the shoulder"""
    for shift, wide, name, color in ((-0.085, 0.07, "Red", "#cf2740"), (0.0, 0.05, "Cream", "#f6ecd9"), (0.08, 0.065, "Red", "#cf2740")):
        wool = S.mat_paint(f"M_Husky_Scarf{name}", color, rough=0.95)
        pts = []
        for k in range(20):
            a = math.tau * k / 20
            pts.append((x + shift + math.sin(a) * lean * r, y + math.cos(a) * r, z + math.sin(a) * r * 0.92))
        V.tube(f"Husky_Scarf{name}{shift}", pts, wide, wool, cyclic=True)
    # the end of it: three stripes side by side
    for k, (name, color) in enumerate((("Red", "#cf2740"), ("Cream", "#f6ecd9"), ("Red", "#cf2740"))):
        off = (k - 1) * 0.085
        wool = S.mat_paint(f"M_Husky_Scarf{name}", color, rough=0.95)
        V.tube(
            f"Husky_ScarfEnd{k}",
            [(x - 0.02 + off * 0.3, y + 0.12 + off, z + r * 0.99), (x - 0.22 + off * 0.4, y + 0.22 + off, z + r * 0.96), (x - 0.46 + off * 0.5, y + 0.31 + off, z + r * 0.76)],
            0.046,
            wool,
        )


def tail(points, sizes, tip=2):
    balls = [(*p, r, r, r) for p, r in zip(points, sizes)]
    fur("Husky_Tail", balls[:-tip], GREY, GREY_DARK, shag=0.08)
    # the dark line along the top of it
    fur("Husky_TailTop", [(p[0], p[1], p[2] + r * 0.55, r * 0.62, r * 0.62, r * 0.62) for p, r in list(zip(points, sizes))[1:-tip]], SADDLE, SADDLE_DARK, shag=0.06)
    fur("Husky_TailTip", balls[-tip:], WHITE, WHITE_DARK, shag=0.07)


def curl(points):
    """more points on the same line, for a tail without knots"""
    out = []
    for a, b in zip(points, points[1:]):
        for t in (0, 0.5):
            out.append(tuple(a[k] + (b[k] - a[k]) * t for k in range(3)))
    return out + [points[-1]]


def coat_paint():
    """Dark along the spine, grey, then pale on the flanks: by the distance from the middle of the
    back, with strands of fur running across the borders."""
    mat = bpy.data.materials.get("M_Husky_Pelt")
    if mat:
        return mat
    mat = bpy.data.materials.new("M_Husky_Pelt")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.95
    b.inputs["Sheen Weight"].default_value = 0.3
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])

    def noise(stretch, scale, detail):
        m = nt.nodes.new("ShaderNodeMapping")
        m.inputs["Scale"].default_value = stretch
        nt.links.new(coord.outputs["Object"], m.inputs["Vector"])
        n = nt.nodes.new("ShaderNodeTexNoise")
        n.inputs["Scale"].default_value = scale
        n.inputs["Detail"].default_value = detail
        nt.links.new(m.outputs["Vector"], n.inputs["Vector"])
        return K._math(nt, "SUBTRACT", n.outputs["Fac"], 0.5)

    # (the fur lies along the body: long streaks)
    strands = K._math(nt, "MULTIPLY", noise((1.0, 3.6, 3.6), 4.2, 5), 0.52)
    patches = K._math(nt, "MULTIPLY", noise((1.0, 1.0, 1.0), 2.1, 2), 0.2)
    side = K._math(nt, "ABSOLUTE", sep.outputs["Y"])
    # broader over the shoulders
    side = K._math(nt, "SUBTRACT", side, K._math(nt, "MULTIPLY", sep.outputs["X"], 0.05))
    # and paler the lower it is
    side = K._math(nt, "SUBTRACT", side, K._math(nt, "MULTIPLY", K._math(nt, "SUBTRACT", sep.outputs["Z"], 0.95), 0.32))
    where = K._math(nt, "ADD", side, K._math(nt, "ADD", strands, patches))
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.interpolation = "LINEAR"
    els = ramp.color_ramp.elements
    els[0].position, els[0].color = 0.05, (*S.rgb(SADDLE_DARK), 1)
    els[1].position, els[1].color = 0.62, (*S.rgb(WHITE), 1)
    for at, color in ((0.17, SADDLE), (0.25, GREY_DARK), (0.34, GREY), (0.45, "#b3bcc7"), (0.54, PALE)):
        e = els.new(at)
        e.color = (*S.rgb(color), 1)
    nt.links.new(where, ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return mat


def torso(front, hips, lift=0.0, low=0.0, bend=0.0):
    """
    Chest at x = front, hips at x = hips. lift: how much higher the chest is. low: the hips are
    on the ground. bend: the middle of the back swings to the side.
    """
    z = 0.66
    zc, zh = z + lift, z - low

    def at(t):
        return front + (hips - front) * t, bend * math.sin(math.pi * t), zc + (zh - zc) * t

    balls = [
        # the ruff, the shoulders, a narrow waist and the hips
        (front + 0.32, 0, zc + 0.1, 0.31, 0.35, 0.33),
        (front + 0.08, 0, zc, 0.4, 0.44, 0.41),
        (*at(0.3), 0.4, 0.4, 0.39),
        (*at(0.62), 0.38, 0.335, 0.36),
        (hips, 0, zh, 0.4, 0.4, 0.385),
        (front, 0.3, zc - 0.2, 0.3, 0.16, 0.22),
        (front, -0.3, zc - 0.2, 0.3, 0.16, 0.22),
        (hips, 0.29, zh - 0.16, 0.3, 0.16, 0.22),
        (hips, -0.29, zh - 0.16, 0.3, 0.16, 0.22),
    ]
    o = fur("Husky_Coat", balls, GREY, GREY_DARK, shag=0.08)
    o.data.materials.clear()
    o.data.materials.append(coat_paint())
    return zc, zh


def leg(name, hip, knee, paw, thick=0.16):
    limb(f"Husky_{name}_Up", hip, knee, thick, thick * 0.72, GREY, GREY_DARK, 4)
    limb(f"Husky_{name}_Low", knee, paw, thick * 0.7, 0.085, WHITE, WHITE_DARK, 5)
    fur(f"Husky_{name}_Paw", [(paw[0] + 0.04, paw[1], paw[2], 0.14, 0.11, 0.08)], WHITE, WHITE_DARK, voxel=0.026, shag=0.015)


# ------------------------------------------------------------------ poses


def run(k):
    a = math.tau * k / 8
    stretch = math.sin(a)
    front, hips = 0.46 + 0.1 * stretch, -0.66 - 0.12 * stretch
    zc, zh = torso(front, hips, lift=0.05 * math.cos(a), low=-0.04 * math.cos(a))
    for side in (-1, 1):
        # one paw of each pair a little ahead of the other. Stretched out, the front ones reach past
        # the muzzle; gathered, the hind ones come forward outside the belly
        f = math.sin(a + side * 0.4)
        h = -math.sin(a + 0.25 + side * 0.34)
        fx, fy = front + 0.2 + 1.06 * f, 0.3 + 0.1 * abs(f)
        leg(f"Front{side}", (front + 0.08, side * 0.27, 0.5), (front + 0.16 + 0.5 * f, side * (fy + 0.02), 0.36 - 0.06 * f), (fx, side * fy, 0.14 + 0.14 * max(0, math.cos(a))))
        hx, hy = hips - 0.02 + 0.98 * h, 0.33 + 0.17 * max(0, h)
        leg(f"Hind{side}", (hips, side * 0.27, 0.5), (hips + 0.04 + 0.5 * h, side * (hy + 0.04), 0.34), (hx, side * hy, 0.13 + 0.14 * max(0, -math.cos(a))), 0.19)
    nod = 0.05 * math.sin(a + 0.8)
    scarf(front + 0.42, 0, zc + 0.12)
    head(front + 0.72 + nod, 0, 0.96 + 0.03 * math.cos(a), back=0.9)
    sway = 0.14 * math.sin(a + 0.5)
    tail(
        curl([(hips - 0.34, 0, zh + 0.12), (hips - 0.62, sway * 0.4, zh + 0.24), (hips - 0.92, sway, zh + 0.26), (hips - 1.2, sway * 1.5, zh + 0.2)]),
        (0.15, 0.18, 0.21, 0.225, 0.215, 0.17, 0.1),
    )


def sit(k):
    wag = (-1, 0, 1)[k]
    zc, zh = torso(0.22, -0.5, lift=0.24, low=0.18)
    for side in (-1, 1):
        leg(f"Front{side}", (0.32, side * 0.24, 0.6), (0.44, side * 0.24, 0.36), (0.54, side * 0.2, 0.09))
        # the thighs, folded, with the hind paws out in front of them
        fur(f"Husky_Thigh{side}", [(-0.42, side * 0.36, 0.34, 0.34, 0.2, 0.28)], GREY, GREY_DARK, shag=0.05)
        fur(f"Husky_Hind{side}", [(-0.06, side * 0.42, 0.1, 0.2, 0.11, 0.09)], WHITE, WHITE_DARK, voxel=0.026, shag=0.02)
    scarf(0.45, 0, zc + 0.16)
    head(0.62, 0, 1.24, up=0.1)
    tail(
        curl([(-0.86, 0, 0.3), (-1.12, wag * 0.16, 0.28), (-1.36, wag * 0.42, 0.28), (-1.5, wag * 0.74, 0.28)]),
        (0.15, 0.18, 0.21, 0.225, 0.215, 0.17, 0.1),
    )


def bark(k):
    front, hips = 0.44, -0.64
    zc, zh = torso(front, hips, lift=0.06, low=0.02)
    for side in (-1, 1):
        leg(f"Front{side}", (front + 0.06, side * 0.25, 0.5), (front + 0.16, side * 0.3, 0.32), (front + 0.24 + 0.05 * side, side * 0.32, 0.09))
        leg(f"Hind{side}", (hips, side * 0.27, 0.5), (hips - 0.06, side * 0.36, 0.3), (hips - 0.16 + 0.05 * side, side * 0.38, 0.09), 0.19)
    scarf(front + 0.4, 0, zc + 0.14)
    head(front + 0.7 + 0.06 * k, 0, 1.04 + 0.04 * k, up=0.12 + 0.3 * k, jaw=float(k), back=0.35 * k)
    # the tail stands up in a curl
    tail(
        curl([(hips - 0.3, 0, zh + 0.2), (hips - 0.42, 0.06, zh + 0.5), (hips - 0.2, 0.16, zh + 0.72), (hips + 0.08, 0.2, zh + 0.66)]),
        (0.15, 0.17, 0.2, 0.215, 0.205, 0.165, 0.11),
    )


def dig(k):
    side0 = -1 if k else 1
    front, hips = 0.36, -0.6
    zc, zh = torso(front, hips, lift=-0.16, low=-0.12)
    for side in (-1, 1):
        reach = 0.62 if side == side0 else 0.02
        leg(f"Front{side}", (front + 0.12, side * 0.26, 0.42), (front + 0.34 + reach * 0.5, side * 0.42, 0.26), (front + 0.62 + reach, side * (0.42 - 0.12 * (side == side0)), 0.1))
        leg(f"Hind{side}", (hips, side * 0.27, 0.5), (hips - 0.08, side * 0.38, 0.32), (hips - 0.2, side * 0.42, 0.09), 0.19)
    scarf(front + 0.4, 0, zc + 0.1)
    head(front + 0.72, 0.05 * side0, 0.66, up=-0.3, yaw=0.08 * side0, back=0.5)
    tail(
        curl([(hips - 0.32, 0, zh + 0.22), (hips - 0.52, 0.1 * side0, zh + 0.44), (hips - 0.66, 0.28 * side0, zh + 0.56), (hips - 0.62, 0.52 * side0, zh + 0.56)]),
        (0.15, 0.17, 0.2, 0.215, 0.205, 0.165, 0.11),
    )


def sleep(_):
    """curled up with the nose under the tail"""

    def arc(a0, a1, n, rad, size, z=0.32, flat=0.85):
        out = []
        for i in range(n):
            t = i / (n - 1)
            a = math.radians(a0 + (a1 - a0) * t)
            q = size(t)
            out.append((math.cos(a) * rad, math.sin(a) * rad, z, q, q, q * flat))
        return out

    fur("Husky_Coat", arc(-125, 118, 15, 0.52, lambda t: 0.37 + 0.06 * math.sin(math.pi * min(1, t * 1.25))), GREY, GREY_DARK, shag=0.07)
    fur("Husky_Saddle", arc(-100, 100, 13, 0.66, lambda t: 0.21 + 0.05 * math.sin(math.pi * t), z=0.47, flat=0.75), SADDLE, SADDLE_DARK, shag=0.07)
    fur("Husky_Flanks", arc(-95, 95, 9, 0.19, lambda t: 0.21), PALE, PALE_DARK, shag=0.07)
    head(-0.52, 0.42, 0.56, yaw=math.radians(-112), up=0.0, back=0.5)
    fur("Husky_Tail", arc(-116, -178, 8, 0.68, lambda t: 0.18 + 0.09 * math.sin(math.pi * t * 0.9), z=0.4), GREY, GREY_DARK, shag=0.09)
    fur("Husky_TailTip", [(-0.7, -0.14, 0.45, 0.2, 0.2, 0.17), (-0.66, 0.02, 0.45, 0.13, 0.13, 0.12)], WHITE, WHITE_DARK, shag=0.07)


POSES = [("run", run, 8), ("sit", sit, 3), ("bark", bark, 2), ("dig", dig, 2), ("sleep", sleep, 1)]


def main():
    for name, build, frames in POSES:
        for k in range(frames):
            pose = f"{name}-{k}"
            if not wanted(pose):
                continue
            L.reset_scene(samples=16 if PREVIEW else 48)
            L.frame(CANVAS, PPU * (2 if PREVIEW else 1))
            build(k)
            bpy.context.view_layer.update()
            if not PREVIEW and k == 0:
                S.save_blend(os.path.join(HERE, "blend", f"husky-{name}.blend"))
            at = 0.0
            for h in (1,) if PREVIEW else range(HEADINGS):
                a = h * math.tau / HEADINGS
                turn(a - at)
                at = a
                shoot(os.path.join(OUT, f"husky-{pose}-{h:02d}.png"))


if __name__ == "__main__":
    main()
