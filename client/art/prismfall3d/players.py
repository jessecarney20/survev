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
