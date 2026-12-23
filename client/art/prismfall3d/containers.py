"""
Shipping containers from inside, on Prismfall: what you see once the roof (roofs.py)
hides, and the two doors lying in the snow in front of it.

A plywood floor, corrugated steel walls seen from above in the container's own colour,
snow blown in through the opening. The walls stand where the game's walls are
(container_wall_* in buildingObjsDefs.ts). The light falls straight down, because a
building can stand any way round.

    blender -b --factory-startup -P render_all.py -- OUT container-floor-red ...
"""

import math

WALL_X = 2.35
WALL = 0.8  # as thick as the walls that stop you
HEIGHT = 2.4


def _light():
    import bpy

    sun = bpy.data.objects["sun"]
    sun.data.energy = 2.6
    # (soft, but the walls' shadow has to end before the picture does)
    sun.data.angle = math.radians(24)
    sun.rotation_euler = (0, 0, 0)


def _plywood():
    """Boards across the floor, scuffed along the middle where the freight goes."""
    import bpy

    import roofs as R
    import style as S

    mat = S.mat_paint("M_Container_Plywood", "#9c7550", rough=0.75)
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    row = R._op(nt, "DIVIDE", sep.outputs["Y"], 1.05)
    seam = R._op(nt, "FRACT", row)
    gap = nt.nodes.new("ShaderNodeMapRange")
    nt.links.new(R._op(nt, "MINIMUM", seam, R._op(nt, "SUBTRACT", 1.0, seam)), gap.inputs["Value"])
    gap.inputs["From Max"].default_value = 0.035
    # each board has its own tone, and the grain runs along it
    tone = nt.nodes.new("ShaderNodeTexWhiteNoise")
    tone.noise_dimensions = "1D"
    nt.links.new(R._op(nt, "FLOOR", row), tone.inputs["W"])
    stretch = nt.nodes.new("ShaderNodeMapping")
    stretch.inputs["Scale"].default_value = (0.7, 9.0, 1.0)
    nt.links.new(coord.outputs["Object"], stretch.inputs["Vector"])
    grain = nt.nodes.new("ShaderNodeTexNoise")
    grain.inputs["Scale"].default_value = 1.6
    grain.inputs["Detail"].default_value = 6.0
    nt.links.new(stretch.outputs["Vector"], grain.inputs["Vector"])
    mixed = R._op(nt, "ADD", R._op(nt, "MULTIPLY", tone.outputs["Value"], 0.55), R._op(nt, "MULTIPLY", grain.outputs["Fac"], 0.6))
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = 0.2, 0.95
    ramp.color_ramp.elements[0].color = (*S.rgb("#7d5a3b"), 1)
    ramp.color_ramp.elements[1].color = (*S.rgb("#b98d61"), 1)
    nt.links.new(mixed, ramp.inputs["Fac"])
    dark = nt.nodes.new("ShaderNodeMix")
    dark.data_type = "RGBA"
    nt.links.new(gap.outputs["Result"], dark.inputs["Factor"])
    dark.inputs[6].default_value = (*S.rgb("#3a281a"), 1)
    nt.links.new(ramp.outputs["Color"], dark.inputs[7])
    nt.links.new(dark.outputs[2], b.inputs["Base Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.4
    bump.inputs["Distance"].default_value = 0.03
    nt.links.new(R._op(nt, "ADD", gap.outputs["Result"], R._op(nt, "MULTIPLY", grain.outputs["Fac"], 0.25)), bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    return mat


def _sheet(name, a, b, mat, wave=0.42, depth=0.17, thick=0.13):
    """A corrugated steel wall from a to b, seen from above as its folded edge."""
    import bpy

    ax, ay = a
    bx, by = b
    length = math.hypot(bx - ax, by - ay)
    dx, dy = (bx - ax) / length, (by - ay) / length
    folds = max(2, round(length / wave))
    line = []
    for i in range(folds):
        for t, side in ((0.0, -1), (0.36, -1), (0.5, 1), (0.86, 1)):
            line.append(((i + t) * length / folds, side * depth))
    line.append((length, -depth))
    verts, faces = [], []
    for z in (0.0, HEIGHT):
        for off in (-thick / 2, thick / 2):
            for along, side in line:
                s = side + off
                verts.append((ax + dx * along - dy * s, ay + dy * along + dx * s, z))
    n = len(line)
    for i in range(n - 1):
        low0, low1, high0, high1 = i, n + i, 2 * n + i, 3 * n + i
        faces += [
            (high0, high0 + 1, high1 + 1, high1),
            (low0, low0 + 1, high0 + 1, high0),
            (low1 + 1, low1, high1, high1 + 1),
        ]
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(verts, [], faces)
    mesh.validate()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.data.materials.append(mat)
    return obj


def _door(prefix, color, x, y, turn, lift, flip=1):
    """One door lying on its face's back: a steel frame round a corrugated panel, two
    locking bars with their handle, hinges, and snow on it."""
    import bpy
    from mathutils import Matrix

    import roofs as R
    import style as S

    w, h, z = 2.62, 2.5, 0.2
    before = set(bpy.data.objects)
    # (how much snow lies on it depends on its height: the same on both)
    steel = R.corrugated(f"M_{prefix}_Panel", color, -0.9 + lift, 2.0, line=0.575, edge=0.02, noise_scale=0.55, wear_color=R.darker(color))
    frame = S.mat_paint(f"M_{prefix}_Frame", color, rough=0.45, metal=0.35)
    bar = S.mat_metal(f"M_{prefix}_Bar", "#c9d2dc", 0.35)
    dark = S.mat_paint(f"M_{prefix}_Rubber", "#23262c", rough=0.7)
    R._box(f"{prefix}_Seal", (w + 0.1, h + 0.1, 0.06), (0, 0, 0.05), dark, bevel=0.02)
    R._box(f"{prefix}_Panel", (w - 0.2, h - 0.2, 0.08), (0, 0, z - 0.06), steel)
    for sx in (-1, 1):
        R._box(f"{prefix}_Stile", (0.2, h, 0.16), (sx * (w / 2 - 0.1), 0, z - 0.02), frame, bevel=0.03)
        R._box(f"{prefix}_Rail", (w, 0.2, 0.16), (0, sx * (h / 2 - 0.1), z - 0.02), frame, bevel=0.03)
    for i, bx in enumerate((-0.52, 0.42)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.055, depth=h + 0.12, location=(bx * flip, 0, z + 0.1), rotation=(math.pi / 2, 0, 0))
        rod = bpy.context.active_object
        rod.name = f"{prefix}_LockBar_{i}"
        rod.data.materials.append(bar)
        S.shade_smooth(rod)
        for by in (-0.92, -0.05, 0.92):
            R._box(f"{prefix}_Bracket", (0.26, 0.16, 0.12), (bx * flip, by, z + 0.07), dark, bevel=0.02)
        R._box(f"{prefix}_Handle", (0.62, 0.09, 0.07), ((bx + 0.3) * flip, -0.36 + 0.12 * i, z + 0.16), bar, bevel=0.02, rot_z=0.12 * flip)
    for by in (-0.8, 0, 0.8):
        R._box(f"{prefix}_Hinge", (0.2, 0.3, 0.1), (-(w / 2 + 0.04) * flip, by, z), dark, bevel=0.02)
    # its maker's plate
    R._box(f"{prefix}_Plate", (0.44, 0.3, 0.03), (0.92 * flip, 0.78, z + 0.0), S.mat_paint(f"M_{prefix}_Plate", "#e9edf2", rough=0.5), bevel=0.01)
    place = Matrix.Translation((x, y, lift)) @ Matrix.Rotation(math.radians(turn), 4, "Z")
    for obj in set(bpy.data.objects) - before:
        obj.matrix_world = place @ obj.matrix_world


def _drift(name, x, y, rx, ry, height, seed):
    """Snow blown in: a low, soft heap."""
    import bpy

    import lib3d as L
    import style as S

    bpy.ops.mesh.primitive_uv_sphere_add(segments=48, ring_count=24, radius=1, location=(x, y, 0))
    heap = bpy.context.active_object
    heap.name = name
    for v in heap.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        k = 1 + 0.13 * math.sin(3 * a + seed) + 0.08 * math.sin(5 * a + 2.1 * seed) + 0.04 * math.sin(9 * a - seed)
        v.co.x *= rx * k
        v.co.y *= ry * k
        v.co.z *= height
    S.shade_smooth(heap)
    heap.data.materials.append(S.mat_snow("M_Container_Snow", 0.8))


def inside(color, open_ends=False):
    import bpy

    import roofs as R
    import style as S

    _light()
    y0, y1 = (-6.0, 6.0) if open_ends else (-3.4, 8.35)
    cy, length = (y0 + y1) / 2, y1 - y0
    outer = WALL_X + WALL / 2
    R._box("Container_Floor", (outer * 2 - 0.1, length, 0.1), (0, cy, 0.05), _plywood())
    steel = S.mat_paint("M_Container_Wall", color, rough=0.45, metal=0.3)
    deep = S.mat_paint("M_Container_Rail", R.darker(color, 0.62), rough=0.6, metal=0.2)
    dark = S.mat_paint("M_Container_Casting", "#2b2f36", rough=0.5, metal=0.4)
    for sx in (-1, 1):
        R._box("Container_BottomRail", (WALL, length, 0.34), (sx * WALL_X, cy, 0.17), deep, bevel=0.03)
        _sheet("Container_Side", (sx * WALL_X, y0 + 0.4), (sx * WALL_X, y1 - 0.4), steel)
    if not open_ends:
        R._box("Container_BackRail", (outer * 2, WALL, 0.34), (0, y1 - WALL / 2, 0.17), deep, bevel=0.03)
        _sheet("Container_Back", (-outer + 0.5, y1 - WALL / 2), (outer - 0.5, y1 - WALL / 2), steel)
    for sx in (-1, 1):
        for y in (y0 + 0.26, y1 - 0.26):
            R._box("Container_Post", (0.62, 0.52, HEIGHT + 0.06), (sx * (outer - 0.31), y, HEIGHT / 2), steel, bevel=0.05)
            R._box("Container_CastingTop", (0.4, 0.34, 0.1), (sx * (outer - 0.31), y, HEIGHT + 0.05), dark, bevel=0.03)
    ends = ((y0, -1), (y1, 1)) if open_ends else ((y0, -1),)
    for y, out in ends:
        R._box("Container_Sill", (outer * 2 - 1.2, 0.24, 0.16), (0, y - out * 0.1, 0.08), dark, bevel=0.03)
        _drift("Container_SnowIn_0", -1.25, y - out * 0.35, 0.85, 0.62, 0.22, 1.0)
        _drift("Container_SnowIn_1", 1.4, y - out * 0.15, 0.6, 0.42, 0.18, 2.6)
        # the doors, off their hinges
        _door(f"Door_{'S' if out < 0 else 'N'}0", color, -1.28 * -out, y + out * 1.62, -9 if out < 0 else 171, 0.02)
        _door(f"Door_{'S' if out < 0 else 'N'}1", color, 1.12 * -out, y + out * 2.62, 24 if out < 0 else 204, 0.2, flip=-1)


def _container(name, open_ends=False):
    import roofs

    return lambda: inside(roofs.CONTAINER_COLORS[name], open_ends)


# (builder, canvas (w, h), centre, pixels per unit)
CONTAINER_PICTURES = {
    **{f"container-floor-{name}": (_container(name), (6.75, 17.0), (0, 0.1), 32) for name in ("red", "blue", "green")},
    "container-floor-orange": (_container("orange", True), (6.75, 21.0), (0, 0), 32),
}
