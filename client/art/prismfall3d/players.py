"""
3D players: the body (head and shoulders seen from above), hands and feet,
modeled in Blender in neutral grey. The game tints these sprites with each
outfit's colours, so every plain-coloured outfit becomes a shaded 3D character.
Lit from straight above (the body turns with the player's aim; the sun-side
shading comes from the overlay in client/src/objects/player.ts).

    blender -b --factory-startup -P client/art/prismfall3d/players.py -- OUT_DIR
    python3 client/art/prismfall3d/finish_players.py OUT_DIR
"""

import math
import os
import sys

import bpy

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import lib3d as L  # noqa: E402

OUT = sys.argv[sys.argv.index("--") + 1] if "--" in sys.argv else "player-renders"
os.makedirs(OUT, exist_ok=True)


def grey(v, rough=0.55, name=None):
    c = f"#{int(v * 255):02x}{int(v * 255):02x}{int(v * 255):02x}"
    return L.mat_solid(name or f"grey{v}", c, rough=rough)


def sphere(mat, loc, scale, segments=48):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=segments, ring_count=segments // 2, location=loc)
    obj = bpy.context.active_object
    obj.scale = scale
    obj.data.materials.append(mat)
    for p in obj.data.polygons:
        p.use_smooth = True
    return obj


def setup(canvas_units, px):
    L.reset_scene(samples=64)
    scene = bpy.context.scene
    bpy.data.objects["shadow_catcher"].hide_render = True
    sun = bpy.data.objects["sun"]
    sun.rotation_euler = (0, 0, 0)  # straight down
    sun.data.energy = 3.6
    sun.data.angle = math.radians(12)
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.28
    L.frame(canvas_units, px / canvas_units / 2)


def render(name):
    bpy.context.scene.camera.data.clip_end = 400
    bpy.context.scene.render.filepath = os.path.join(OUT, f"{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


# body: radius 1 = 66.5 px of the 140 px sprite; front of the player is +x
setup(140 / 66.5, 140 * 4)
sphere(grey(0.86), (-0.1, 0, 0), (0.66, 0.97, 0.42))  # shoulders and back
sphere(grey(0.6, name="scarf"), (0.12, 0, 0.3), (0.5, 0.56, 0.2))  # scarf
sphere(grey(0.95, 0.5, "hood"), (0.16, 0, 0.42), (0.47, 0.47, 0.42))  # hooded head
bpy.ops.mesh.primitive_torus_add(major_radius=0.34, minor_radius=0.1, location=(0.42, 0, 0.42), rotation=(0, math.radians(62), 0))
bpy.context.active_object.data.materials.append(grey(1.0, 0.9, "trim"))  # fur trim round the face
sphere(grey(0.75, name="pompom"), (0.02, 0, 0.86), (0.13, 0.13, 0.11))
render("body")

# hands: a mitten (radius 1 = 34 px of the 76 px sprite)
setup(76 / 34, 76 * 4)
sphere(grey(0.88), (0, 0, 0), (1, 1, 0.65))
sphere(grey(0.7, name="cuff"), (-0.62, 0, -0.05), (0.42, 0.85, 0.5))
sphere(grey(0.9, name="thumb"), (0.35, 0.68, 0.1), (0.36, 0.3, 0.3))
render("hands")

# feet: a boot toe (radius 1 = 15 px of the 38 px sprite)
setup(38 / 15, 38 * 4)
sphere(grey(0.7), (0, 0, 0), (1, 0.78, 0.55))
render("feet")


# ---------------------------------------------------------------- the four Prismfall skins, fully coloured
# (160 px sprites with the same 66.5 px body radius)


def body(shoulders, head, scarf=None, trim=None, metal=0.0, rough=0.5):
    sh = L.mat_solid(f"sh{shoulders}", shoulders, rough=rough, metallic=metal, coat=0.4)
    sphere(sh, (-0.1, 0, 0), (0.66, 0.97, 0.42))
    if scarf:
        sphere(L.mat_solid(f"sc{scarf}", scarf, rough=0.8), (0.12, 0, 0.3), (0.5, 0.56, 0.2))
    sphere(L.mat_solid(f"hd{head}", head, rough=rough, metallic=metal, coat=0.5), (0.16, 0, 0.42), (0.47, 0.47, 0.42))
    if trim:
        bpy.ops.mesh.primitive_torus_add(major_radius=0.34, minor_radius=0.09, location=(0.42, 0, 0.42), rotation=(0, math.radians(62), 0))
        bpy.context.active_object.data.materials.append(L.mat_solid(f"tr{trim}", trim, rough=0.6))


def warden():
    body("#1f2a5a", "#2a3770", scarf="#141c3d", metal=0.55, rough=0.3)
    gem = L.mat_crystal("wardengem", "#45d6ff", glow=0.8)
    rng = L.rng_for("warden", 1)
    for k in range(3):
        c = L.crystal(f"w{k}", gem, 0.17 - k * 0.03, 0.5 - k * 0.1, 0.2, rng)
        L.place(c, (-0.12 + k * 0.1, 0.72, 0.3), tilt=math.radians(55 + k * 8), toward=math.pi / 2 + k * 0.3)
    crack = L.mat_solid("silver", "#dfe7f0", metallic=0.9, rough=0.2)
    b = L.box("crack", crack, (0.06, 1.1, 0.05), (0, 0, 0))
    b.location = (-0.42, 0, 0.36)
    b.rotation_euler = (0, 0, math.radians(35))


def drifter():
    body("#4b2378", "#5a2a8a", scarf="#efe6d6", trim="#3a1d5c")
    sphere(L.mat_solid("scarftail", "#efe6d6", rough=0.8), (-0.32, -0.55, 0.22), (0.42, 0.16, 0.08))
    gem = L.mat_crystal("drifter", "#9a5cff", glow=0.7)
    rng = L.rng_for("drifter", 2)
    for k in range(3):
        c = L.crystal(f"d{k}", gem, 0.1, 0.32, 0.14, rng)
        L.place(c, (-0.25 + k * 0.2, 0.74, 0.25), tilt=math.radians(60), toward=math.pi / 2)


def ghost():
    body("#2a2b30", "#1c1d21", scarf="#232428", rough=0.9)
    seam = L.mat_solid("seam", "#f4f4f4", rough=0.5)
    for k in range(7):
        b = L.box(f"seam{k}", seam, (0.16, 0.05, 0.05), (0, 0, 0))
        b.location = (-0.15 - k * 0.07, 0.06 if k % 2 else -0.06, 0.42 - k * 0.02)
        b.rotation_euler = (0, 0, math.radians(60 if k % 2 else -60))


def knight():
    body("#f1ede4", "#e8e2d6", scarf="#d9d2c4", metal=0.3, rough=0.25)
    for side, color in ((1, "#7fe0c8"), (-1, "#f0a0c0")):
        wing = L.mat_crystal(f"wing{side}", color, glow=0.5, transmission=0.3)
        bpy.ops.mesh.primitive_cube_add(size=1, location=(-0.55, side * 0.42, 0.45))
        w = bpy.context.active_object
        w.scale = (0.5, 0.12, 0.03)
        w.rotation_euler = (0, 0, side * math.radians(35))
        w.data.materials.append(wing)


for name, build in (("prism-warden", warden), ("amethyst-drifter", drifter), ("obsidian-ghost", ghost), ("aurora-knight", knight)):
    setup(160 / 66.5, 160 * 4)
    build()
    render(f"skin-{name}")
