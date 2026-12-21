"""
Players: the round body and the two fists, in Blender.

The game draws a player as a round body (scale 0.25, so 64 px of the sprite per
game unit) with two separate fists on top (scale 0.175, 91.4 px per unit). The
body turns with the aim and the fists move with each animation, so:

- every body is a low, round shell centred on its rotation centre (sprite
  centre): 63.5 px plus a 3 px outline = 66.5 px of a 140 px sprite, like the
  original art;
- every fist is centred in a 76 px sprite (radius 36 px with its outline), so
  the game's hand positions, spacing and draw order stay exactly as they are;
- everything is lit from straight above, because the sprites turn; in the game
  the world-fixed shading overlay adds the top-left key light.

The default body and fist are neutral white, so every plain outfit's tint still
works. The four Prismfall skins are fully coloured. The Prism Warden is built
from three shapes that read from above: a midnight-blue armour plate, a wide
diagonal silver strap, and one cyan crystal shoulder kept inside the round
silhouette (dark base, one saturated face, one bright cut face).

    blender -b --factory-startup -P client/art/prismfall3d/players.py -- OUT_DIR
    python3 client/art/prismfall3d/finish_players.py OUT_DIR

Saves the editable scene to client/art/prismfall3d/blend/players.blend: one
collection per sprite, each with its export name and size as custom properties.
"""

import math
import os
import sys

import bmesh
import bpy
from mathutils import Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import style as S  # noqa: E402

ARGS = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else ["player-renders"]
OUT = ARGS[0]
CHECK = "--check" in ARGS
ONLY = [a for a in ARGS[1:] if a != "--check"]
os.makedirs(OUT, exist_ok=True)

OVERSAMPLE = 4
BODY_PX, BODY_PPU, BODY_R = 140, 64.0, 63.5 / 64.0  # + a 3 px outline = 66.5 px, like player-base-01
HAND_PX, HAND_PPU = 76, 16 / 0.175
HAND_R = 30.5 / HAND_PPU  # fill radius; the outline is added when finishing
FOOT_PX, FOOT_PPU = 38, 16 / 0.45

scene = S.new_scene("Players", samples=48)
# a broad overhead key (no hard hotspot in the middle of the body) and a brighter sky fill
S.top_light(energy=2.6, softness_deg=70)
scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.75

# Each sprite is built in its own collection, side by side, and rendered by
# hiding the others and moving the camera over it.
SLOTS = []


def slot(name, export, px, ppu, kind):
    coll = S.collection(name)
    origin = Vector((len(SLOTS) * 6.0, 0, 0))
    coll["export_name"] = export
    coll["sprite_px"] = px
    coll["px_per_unit"] = ppu
    coll["kind"] = kind
    SLOTS.append((coll, origin, px, ppu))
    return coll, origin


def add(obj, coll, origin):
    obj.location = obj.location + origin
    S.link(obj, coll)
    return obj


def squashed_sphere(name, mat, r, z_scale, z=0.0, segments=64):
    bpy.ops.mesh.primitive_uv_sphere_add(radius=1, segments=segments, ring_count=segments // 2, location=(0, 0, z))
    o = bpy.context.active_object
    o.name = name
    o.scale = (r, r, r * z_scale)
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def ring(name, mat, major, minor, z, z_scale=1.0):
    bpy.ops.mesh.primitive_torus_add(
        major_radius=major, minor_radius=minor, major_segments=96, minor_segments=16, location=(0, 0, z)
    )
    o = bpy.context.active_object
    o.name = name
    o.scale = (1, 1, z_scale)
    o.data.materials.append(mat)
    S.shade_smooth(o)
    return o


def dome_height(r_outer, z_scale, x, y):
    """Height of a squashed sphere's top surface at (x, y)."""
    d2 = (x * x + y * y) / (r_outer * r_outer)
    return r_outer * z_scale * math.sqrt(max(0.0, 1 - d2))


PLATE_R, PLATE_Z = BODY_R * 0.84, 0.5
SHELL_Z = 0.36


def on_top(x, y, lift=0.03):
    return max(dome_height(PLATE_R, PLATE_Z, x, y) + 0.03, dome_height(BODY_R, SHELL_Z, x, y)) + lift


# ---------------------------------------------------------------- parts


def shell_body(coll, origin, prefix, under, plate, edge):
    """A low round shell: a darker under-shell, a raised plate and a light-catching edge."""
    add(squashed_sphere(f"{prefix}_Shell", under, BODY_R, SHELL_Z), coll, origin)
    add(squashed_sphere(f"{prefix}_Plate", plate, PLATE_R, PLATE_Z, z=0.03), coll, origin)
    add(ring(f"{prefix}_PlateEdge", edge, PLATE_R * 0.995, 0.045, 0.07, z_scale=0.7), coll, origin)


def band(coll, origin, name, mat, edge_mat, a0, a1, width, reach=0.97):
    """A band that hugs the body straight across the top, from angle a0 to a1 (degrees)."""
    p0 = Vector((math.cos(math.radians(a0)), math.sin(math.radians(a0)), 0)) * (BODY_R * reach)
    p1 = Vector((math.cos(math.radians(a1)), math.sin(math.radians(a1)), 0)) * (BODY_R * reach)
    along = (p1 - p0).normalized()
    side = Vector((-along.y, along.x, 0))
    bm = bmesh.new()
    n = 40
    rows = []
    for k in range(n + 1):
        c = p0.lerp(p1, k / n)
        row = []
        for s in (-1, 1):
            q = c + side * (width / 2 * s)
            row.append(bm.verts.new((q.x, q.y, on_top(q.x, q.y))))
        rows.append(row)
    for k in range(n):
        bm.faces.new((rows[k][0], rows[k + 1][0], rows[k + 1][1], rows[k][1]))
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    o.data.materials.append(edge_mat)
    sol = o.modifiers.new("Thickness", "SOLIDIFY")
    sol.thickness = 0.05
    sol.offset = 1
    sol.material_offset_rim = 1
    S.shade_smooth(o)
    add(o, coll, origin)
    return o


def gem_prism(name, length, radius, sides=5):
    """A crystal: a prism with a pointed tip along +x, flat facets."""
    bm = bmesh.new()
    back, front = [], []
    for k in range(sides):
        a = 2 * math.pi * k / sides
        y, z = math.cos(a) * radius, math.sin(a) * radius
        back.append(bm.verts.new((0, y, z)))
        front.append(bm.verts.new((length * 0.72, y, z)))
    tip = bm.verts.new((length, 0, 0))
    for k in range(sides):
        k2 = (k + 1) % sides
        bm.faces.new((back[k], back[k2], front[k2], front[k]))
        bm.faces.new((front[k], front[k2], tip))
    bm.faces.new(list(reversed(back)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def paint_gem(o, dark, saturated, bright, cut_dir):
    """Painted faces: the face pointing most toward `cut_dir` is the bright cut face,
    faces looking up are saturated, the rest are the dark base."""
    for m in (dark, saturated, bright):
        o.data.materials.append(m)
    mw = o.matrix_world.to_3x3()
    normals = [(mw @ p.normal).normalized() for p in o.data.polygons]
    best = max(range(len(normals)), key=lambda i: normals[i].dot(cut_dir))
    for i, p in enumerate(o.data.polygons):
        p.material_index = 2 if i == best else (1 if normals[i].z > 0.35 else 0)


def crystal_shoulder(coll, origin, prefix, angle_deg):
    """Three low crystals growing out of a dark mount on one shoulder, pointing back
    along the shoulder and kept inside the round body."""
    mount_mat = S.mat_paint("M_CrystalMount", "#14283a", rough=0.5, metal=0.3)
    dark = S.mat_flat("M_Gem_Dark", "#0b5f7f")
    sat = S.mat_flat("M_Gem_Saturated", "#1fb6ea")
    bright = S.mat_flat("M_Gem_Cut", "cyan_bright")
    a = math.radians(angle_deg)
    radial = Vector((math.cos(a), math.sin(a), 0))
    tangent = Vector((-math.sin(a), math.cos(a), 0))  # counter-clockwise: toward the back on the left side
    base = radial * (BODY_R * 0.58)
    z0 = on_top(base.x, base.y, 0.0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=7, radius=0.26, depth=0.12, location=(base.x, base.y, z0))
    m = bpy.context.active_object
    m.name = f"{prefix}_CrystalMount"
    m.scale = (1.25, 0.85, 1)
    m.rotation_euler = (0, 0, a)
    m.data.materials.append(mount_mat)
    S.shade_flat(m)
    add(m, coll, origin)
    cut_dir = (radial * 0.3 - tangent * 0.5 + Vector((0, 0, 0.8))).normalized()
    specs = [
        # length, radius, offset along tangent, offset along radial, yaw (deg), lift (deg), sides
        (0.62, 0.21, 0.0, 0.0, 14, 14, 6),  # the big pauldron crystal
        (0.34, 0.11, -0.2, -0.1, 52, 30, 5),
        (0.28, 0.09, 0.2, -0.13, -16, 32, 5),
    ]
    for k, (length, radius, t_off, r_off, yaw, lift, sides) in enumerate(specs):
        g = gem_prism(f"{prefix}_Crystal_{k + 1}", length, radius, sides=sides)
        pos = base + tangent * t_off + radial * r_off
        g.location = (pos.x, pos.y, z0 + 0.02)
        heading = math.atan2(tangent.y, tangent.x) + math.radians(yaw) - math.radians(20)
        g.rotation_euler = (0, -math.radians(lift), heading)
        bpy.context.view_layer.update()
        paint_gem(g, dark, sat, bright, cut_dir)
        add(g, coll, origin)


def fist(coll, origin, prefix, mat, cuff=None):
    """A round fist; an optional cuff that shows as a crescent on the wrist side (-x)."""
    add(squashed_sphere(f"{prefix}_Fist", mat, HAND_R, 0.8), coll, origin)
    if cuff:
        c = squashed_sphere(f"{prefix}_Cuff", cuff, HAND_R * 0.9, 0.7, z=-HAND_R * 0.2)
        c.location = (-HAND_R * 0.24, 0, -HAND_R * 0.2)
        add(c, coll, origin)


def foot(coll, origin, prefix, mat):
    r = 15 / FOOT_PPU
    o = squashed_sphere(f"{prefix}_Foot", mat, r, 0.6)
    o.scale = (r, r * 0.78, r * 0.6)
    add(o, coll, origin)


def shards(coll, origin, prefix, mats, specs, cut_dir, sides=5, flat=1.0):
    """Small crystals lying on the back of a shell: (angle deg, radius frac, length, thickness)."""
    for k, (ang, rad, length, thick) in enumerate(specs):
        g = gem_prism(f"{prefix}_{k + 1}", length, thick, sides=sides)
        a = math.radians(ang)
        pos = Vector((math.cos(a), math.sin(a), 0)) * (BODY_R * rad)
        g.location = (pos.x, pos.y, on_top(pos.x, pos.y, 0.0))
        g.scale = (1, 1, flat)
        g.rotation_euler = (0, -math.radians(22), a)
        bpy.context.view_layer.update()
        paint_gem(g, *mats, cut_dir)
        add(g, coll, origin)


# ---------------------------------------------------------------- the sprites

white = S.mat_paint("M_Body_White", "#f4f4f4", rough=0.45, coat=0.35)
white_under = S.mat_paint("M_Body_Under", "#cdcdcd", rough=0.6)
white_edge = S.mat_paint("M_Body_Edge", "#ffffff", rough=0.3, coat=0.6)

coll, o = slot("Body_Default", "player-base-3d", BODY_PX, BODY_PPU, "body")
shell_body(coll, o, "Default", white_under, white, white_edge)

coll, o = slot("Fist_Default", "player-hands-3d", HAND_PX, HAND_PPU, "hand")
fist(coll, o, "Default", S.mat_paint("M_Fist_White", "#f2f2f2", rough=0.5, coat=0.3))

coll, o = slot("Foot_Default", "player-feet-3d", FOOT_PX, FOOT_PPU, "foot")
foot(coll, o, "Default", S.mat_paint("M_Foot_White", "#e8e8e8", rough=0.6))

# --- Prism Warden
# painted silver: real metal reflects the dark sky and reads grey from above
silver = S.mat_paint("M_Silver_Strap", "#e3e9f1", rough=0.38, metal=0.15, coat=0.4)
silver_edge = S.mat_paint("M_Silver_StrapEdge", "silver_dark", rough=0.5, metal=0.2)
coll, o = slot("Body_PrismWarden", "player-base-3d-prism-warden", BODY_PX, BODY_PPU, "body")
shell_body(
    coll,
    o,
    "Warden",
    S.mat_paint("M_Warden_Under", "midnight_deep", rough=0.6, metal=0.15),
    S.mat_paint("M_Warden_Plate", "midnight", rough=0.5, metal=0.25, coat=0.2),
    S.mat_paint("M_Warden_PlateEdge", "#6a84d8", rough=0.4, metal=0.2),
)
# strap: from the front-right across the top to the back-left, ending under the crystal mount
band(coll, o, "Warden_Strap", silver, silver_edge, -58, 150, width=0.33)
crystal_shoulder(coll, o, "Warden", 118)

coll, o = slot("Fist_PrismWarden", "player-hands-3d-prism-warden", HAND_PX, HAND_PPU, "hand")
fist(coll, o, "Warden", S.mat_paint("M_Warden_Gauntlet", "#2c4088", rough=0.5, metal=0.2, coat=0.2), cuff=silver)

# --- Amethyst Drifter: violet shell, a pale scarf across the front, amethyst shards at the back
coll, o = slot("Body_AmethystDrifter", "player-base-3d-amethyst-drifter", BODY_PX, BODY_PPU, "body")
shell_body(
    coll,
    o,
    "Drifter",
    S.mat_paint("M_Drifter_Under", "#341656", rough=0.6),
    S.mat_paint("M_Drifter_Plate", "#5b2c95", rough=0.5, coat=0.3),
    S.mat_paint("M_Drifter_Edge", "#8a5cd6", rough=0.4),
)
band(
    coll,
    o,
    "Drifter_Scarf",
    S.mat_paint("M_Drifter_Scarf", "#efe6d6", rough=0.85),
    S.mat_paint("M_Drifter_ScarfEdge", "#c8bba4", rough=0.9),
    68,
    -68,
    width=0.3,
)
shards(
    coll,
    o,
    "Drifter_Shard",
    (S.mat_flat("M_Amethyst_Dark", "amethyst_dark"), S.mat_flat("M_Amethyst_Sat", "amethyst"), S.mat_flat("M_Amethyst_Cut", "amethyst_light")),
    [(180, 0.42, 0.44, 0.085), (206, 0.4, 0.32, 0.07), (154, 0.4, 0.3, 0.065)],
    Vector((-0.3, 0.4, 0.85)).normalized(),
)

# --- Obsidian Ghost: matte charcoal with one jagged white seam down the back
coll, o = slot("Body_ObsidianGhost", "player-base-3d-obsidian-ghost", BODY_PX, BODY_PPU, "body")
shell_body(
    coll,
    o,
    "Ghost",
    S.mat_paint("M_Ghost_Under", "#18191d", rough=0.95),
    S.mat_paint("M_Ghost_Plate", "#2b2d33", rough=0.9),
    S.mat_paint("M_Ghost_Edge", "#454952", rough=0.8),
)
seam = S.mat_paint("M_Ghost_Seam", "#f4f4f4", rough=0.5)
pts = [(0.22, 0.0), (0.04, 0.13), (-0.16, -0.1), (-0.36, 0.13), (-0.56, -0.09), (-0.76, 0.06)]
for k in range(len(pts) - 1):
    (x0, y0), (x1, y1) = pts[k], pts[k + 1]
    mx, my = (x0 + x1) / 2, (y0 + y1) / 2
    bpy.ops.mesh.primitive_cube_add(size=1, location=(mx, my, on_top(mx, my, 0.0)))
    b = bpy.context.active_object
    b.name = f"Ghost_Seam_{k + 1}"
    b.scale = (math.hypot(x1 - x0, y1 - y0) + 0.07, 0.085, 0.05)
    b.rotation_euler = (0, 0, math.atan2(y1 - y0, x1 - x0))
    b.data.materials.append(seam)
    add(b, coll, o)

# --- Aurora Knight: pearl shell with two crystal wing plates on the back
coll, o = slot("Body_AuroraKnight", "player-base-3d-aurora-knight", BODY_PX, BODY_PPU, "body")
shell_body(
    coll,
    o,
    "Knight",
    S.mat_paint("M_Knight_Under", "#cfc8ba", rough=0.4),
    S.mat_paint("M_Knight_Plate", "#f1ede4", rough=0.25, metal=0.25, coat=0.7),
    S.mat_paint("M_Knight_Edge", "#ffffff", rough=0.2, coat=0.8),
)
for side, (c_dark, c_sat, c_cut) in ((1, ("#2f9e86", "#5fe0c4", "#d9fff5")), (-1, ("#b2557d", "#f09cc2", "#fff0f6"))):
    mats = (S.mat_flat(f"M_Wing_Dark_{side}", c_dark), S.mat_flat(f"M_Wing_Sat_{side}", c_sat), S.mat_flat(f"M_Wing_Cut_{side}", c_cut))
    shards(coll, o, f"Knight_Wing_{'L' if side > 0 else 'R'}", mats, [(180 - side * 40, 0.22, 0.62, 0.1)], Vector((-0.2, side * 0.5, 0.85)).normalized(), sides=4, flat=0.5)


# --- Frost Golem (the boss): a shell of pale glacier ice, a ridge of ice spikes down
# its back and over both shoulders, ice fists
coll, o = slot("Body_FrostGolem", "player-base-3d-frost-golem", BODY_PX, BODY_PPU, "body")
shell_body(
    coll,
    o,
    "Golem",
    S.mat_paint("M_Golem_Under", "#4f86a8", rough=0.5),
    S.mat_paint("M_Golem_Plate", "#b9e6f7", rough=0.25, coat=0.8),
    S.mat_paint("M_Golem_Edge", "#f2fcff", rough=0.15, coat=0.9),
)
ice_mats = (S.mat_flat("M_GolemIce_Dark", "#2d77a8"), S.mat_flat("M_GolemIce_Sat", "#79d4ff"), S.mat_flat("M_GolemIce_Cut", "#ecfcff"))
shards(
    coll,
    o,
    "Golem_Spike",
    ice_mats,
    [
        (180, 0.5, 0.5, 0.1),
        (156, 0.46, 0.42, 0.09),
        (204, 0.46, 0.42, 0.09),
        (128, 0.52, 0.38, 0.085),
        (232, 0.52, 0.38, 0.085),
        (98, 0.6, 0.34, 0.08),
        (262, 0.6, 0.34, 0.08),
    ],
    Vector((-0.3, 0.4, 0.85)).normalized(),
)

coll, o = slot("Fist_FrostGolem", "player-hands-3d-frost-golem", HAND_PX, HAND_PPU, "hand")
fist(coll, o, "Golem", S.mat_paint("M_Golem_Fist", "#9fdaf2", rough=0.25, coat=0.8), cuff=S.mat_paint("M_Golem_Cuff", "#3f7fa8", rough=0.4))


# ---------------------------------------------------------------- render and save

S.note(
    "Prismfall players. One collection per sprite; each has export_name, sprite_px and px_per_unit.\n"
    "Render: blender -b --factory-startup -P client/art/prismfall3d/players.py -- OUT_DIR\n"
    "Finish: python3 client/art/prismfall3d/finish_players.py OUT_DIR\n"
    "Bodies: 140 px sprites, 64 px per unit, radius 66.5 px, front of the player is +x.\n"
    "Fists: 76 px sprites, 91.4 px per unit, centred (the game positions them).\n"
    "Lit from straight above: the game turns these sprites with the aim.\n"
)

cam = S.game_camera("CAM_Game_TopDown", 1.0, 64, oversample=OVERSAMPLE)


def render_slot(coll, origin, px, ppu):
    for c, *_ in SLOTS:
        c.hide_render = c is not coll
    cam.data.ortho_scale = px / ppu
    cam.location = (origin.x, origin.y, S.CAM_Z)
    scene.render.resolution_x = scene.render.resolution_y = px * OVERSAMPLE
    scene.render.filepath = os.path.join(OUT, f"{coll['export_name']}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", coll["export_name"], flush=True)


for coll, origin, px, ppu in SLOTS:
    if ONLY and coll["export_name"] not in ONLY:
        continue
    if not CHECK:
        render_slot(coll, origin, px, ppu)
for c, *_ in SLOTS:
    c.hide_render = False

S.save_blend(os.path.join(HERE, "blend", "players.blend"))
