"""
The Ice Wall: the core one throws, and the blocks of ice that shoot out of the ground.

- ice-wall-1, -2, -3   one block of the wall (circle r 1.15), three shapes. A cut pillar with
                       frosted edges, splinters leaning out of its foot and the snow it broke
                       through. Map assets with height bands, see render_all.py
- core                 the thing in the hand: a piece of old ice in a claw of dark iron. Once
                       seen from the side for its loot icon, once from above

    bash client/art/prismfall3d/regenerate.sh icewall
"""

import math
import os
import random
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)


def _bpy():
    import bpy

    import style as S

    return bpy, S


def ice(name, deep, pale, veins=1.0):
    """Clear old ice: deep blue where one looks into it, pale where it catches the light,
    with fine white veins frozen into it."""
    bpy, S = _bpy()
    mat, b = S._mat(name)
    if b is None:
        return mat
    nt = mat.node_tree
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    # how far a face looks up: tops pale, flanks deep
    split = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Normal"], split.inputs["Vector"])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.15
    ramp.color_ramp.elements[0].color = (*S.rgb(deep), 1)
    ramp.color_ramp.elements[1].position = 1.0
    ramp.color_ramp.elements[1].color = (*S.rgb(pale), 1)
    nt.links.new(split.outputs["Z"], ramp.inputs["Fac"])
    coord = nt.nodes.new("ShaderNodeTexCoord")
    # clouds inside the ice
    cloud = nt.nodes.new("ShaderNodeTexNoise")
    cloud.inputs["Scale"].default_value = 1.3
    cloud.inputs["Detail"].default_value = 3.0
    nt.links.new(coord.outputs["Object"], cloud.inputs["Vector"])
    haze = nt.nodes.new("ShaderNodeMix")
    haze.data_type = "RGBA"
    haze.blend_type = "MULTIPLY"
    haze.inputs["Factor"].default_value = 0.75
    haze_ramp = nt.nodes.new("ShaderNodeValToRGB")
    haze_ramp.color_ramp.elements[0].position = 0.35
    haze_ramp.color_ramp.elements[0].color = (*S.rgb("#7fc3ea"), 1)
    haze_ramp.color_ramp.elements[1].position = 0.62
    haze_ramp.color_ramp.elements[1].color = (1, 1, 1, 1)
    nt.links.new(cloud.outputs["Fac"], haze_ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], haze.inputs[6])
    nt.links.new(haze_ramp.outputs["Color"], haze.inputs[7])
    # the veins
    cells = nt.nodes.new("ShaderNodeTexVoronoi")
    cells.feature = "DISTANCE_TO_EDGE"
    cells.inputs["Scale"].default_value = 1.15
    nt.links.new(coord.outputs["Object"], cells.inputs["Vector"])
    line = nt.nodes.new("ShaderNodeMapRange")
    line.inputs["From Min"].default_value = 0.0
    line.inputs["From Max"].default_value = 0.035
    line.inputs["To Min"].default_value = 0.6 * veins
    line.inputs["To Max"].default_value = 0.0
    nt.links.new(cells.outputs["Distance"], line.inputs["Value"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(line.outputs["Result"], mix.inputs["Factor"])
    nt.links.new(haze.outputs[2], mix.inputs[6])
    mix.inputs[7].default_value = (*S.rgb("#f4fdff"), 1)
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    b.inputs["Roughness"].default_value = 0.12
    b.inputs["Coat Weight"].default_value = 0.8
    b.inputs["Transmission Weight"].default_value = 0.12
    b.inputs["Emission Color"].default_value = (*S.rgb("#58c4ff"), 1)
    b.inputs["Emission Strength"].default_value = 0.1
    return mat


def frost():
    bpy, S = _bpy()
    return S.mat_paint("M_IceWall_Frost", "#f7fdff", rough=0.6, emit=0.12, emit_color="#dff6ff")


def pillar(name, tones, radius, height, rng, cuts, sides=6, rim=0.07, ridge=0.4):
    """
    A prism of ice, its top broken off by a few planes (cuts: (direction, slope, how far
    the plane is lowered)). tones: the materials for faces in full light, half light and
    shade, and the frost along the broken edges.
    """
    import bmesh
    from mathutils import Vector

    bpy, S = _bpy()
    bm = bmesh.new()
    rot = rng.uniform(0, math.tau)
    bottom, top = [], []
    for i in range(sides):
        a = rot + i * math.tau / sides + rng.uniform(-0.14, 0.14)
        r = radius * rng.uniform(0.92, 1.08)
        x, y = math.cos(a) * r, math.sin(a) * r
        bottom.append(bm.verts.new((x * 1.1, y * 1.1, -0.3)))
        top.append(bm.verts.new((x * 0.92, y * 0.92, height * 2)))
    bm.faces.new(list(reversed(bottom)))
    bm.faces.new(top)
    for i in range(sides):
        j = (i + 1) % sides
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    for toward, slope, low in cuts:
        up = Vector((math.cos(toward) * math.sin(slope), math.sin(toward) * math.sin(slope), math.cos(slope)))
        cut = bmesh.ops.bisect_plane(
            bm, geom=[*bm.verts, *bm.edges, *bm.faces], plane_co=(0, 0, height - low), plane_no=up, clear_outer=True
        )
        edges = [e for e in cut["geom_cut"] if isinstance(e, bmesh.types.BMEdge)]
        if edges:
            bmesh.ops.contextual_create(bm, geom=edges)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    key = Vector((-0.5, 0.5, 0.72)).normalized()
    for f in bm.faces:
        lit = f.normal.dot(key)
        f.material_index = 0 if lit > 0.8 else 1 if lit > 0.52 else 2
    # frost: wide along the broken rim, thin where two broken faces meet
    weight = bm.edges.layers.float.new("bevel_weight_edge")
    for e in bm.edges:
        if len(e.link_faces) == 2:
            low, high = sorted(f.normal.z for f in e.link_faces)
            e[weight] = 1.0 if low < 0.35 < high else ridge if low > 0.35 else 0.0
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    o = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(o)
    for m in tones:
        o.data.materials.append(m)
    S.shade_flat(o)
    if rim:
        mod = o.modifiers.new("FrostedEdges", "BEVEL")
        mod.width = rim
        mod.segments = 1
        mod.limit_method = "WEIGHT"
        mod.material = 3
    return o


def lean(o, pos, tilt, toward):
    from mathutils import Matrix, Vector

    axis = Vector((-math.sin(toward), math.cos(toward), 0))
    o.matrix_world = Matrix.Translation(Vector(pos)) @ Matrix.Rotation(tilt, 4, axis)
    return o


def wall_block(seed):
    bpy, S = _bpy()
    rng = random.Random(f"ice-wall:{seed}")
    tones = (
        ice("M_IceWall_Lit", "#8fd8f8", "#d2f4ff", veins=0.35),
        ice("M_IceWall_Half", "#3f9fd8", "#7fd0f3", veins=0.5),
        ice("M_IceWall_Deep", "#15609f", "#3d9ad3", veins=0.3),
        frost(),
    )
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    a0 = {1: 0.5, 2: 2.4, 3: 4.4}[seed]
    # the pillar itself, thick enough to hide behind: a chisel top and one corner knocked off
    cut = {1: 2.2, 2: 0.6, 3: 3.5}[seed]
    pillar(
        "Pillar", tones, 1.2, (2.9, 2.6, 3.1)[seed - 1], rng,
        ((cut, 0.62, 0.0), (cut + math.pi + 0.35, 0.5, 0.0), (cut + 1.7, 0.95, 0.42)),
        sides=7 if seed == 2 else 6,
    )
    # a lower one grown into its side
    second = pillar("Pillar_Low", tones, 0.66, 1.9, rng, ((a0, 0.7, 0.0), (a0 + 2.6, 0.45, 0.05)), rim=0.055)
    lean(second, (math.cos(a0) * 0.74, math.sin(a0) * 0.74, 0), math.radians(9), a0)
    # splinters pushed out all round its foot
    count = 6
    for i in range(count):
        a = a0 + 0.7 + i * math.tau / (count + 0.6) + rng.uniform(-0.22, 0.22)
        s = pillar(
            f"Splinter_{i}", tones, rng.uniform(0.2, 0.33), rng.uniform(0.75, 1.3), rng,
            ((a, 1.0, 0.0), (a + 2.4, 0.9, 0.0)), sides=5, rim=0.03, ridge=0.6,
        )
        d = rng.uniform(1.0, 1.12)
        lean(s, (math.cos(a) * d, math.sin(a) * d, 0), math.radians(rng.uniform(16, 32)), a)
    # and the snow it broke through
    for i in range(9):
        a = i * math.tau / 9 + rng.uniform(-0.2, 0.2)
        d = rng.uniform(1.12, 1.32)
        k = rng.uniform(0.16, 0.34)
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=1, location=(math.cos(a) * d, math.sin(a) * d, 0.04))
        c = bpy.context.active_object
        c.name = f"Snow_{i}"
        c.scale = (k, k * rng.uniform(0.7, 1.0), k * 0.62)
        c.rotation_euler = (0, 0, rng.uniform(0, math.tau))
        c.data.materials.append(snow)
        S.shade_smooth(c)


# (builder, canvas in game units, height cuts, pixels per unit)
ICEWALL_ASSETS = {
    f"ice-wall-{k}": ((lambda k=k: wall_block(k)), 8, [0, 1.3, 99], 32)
    for k in (1, 2, 3)
}


def core():
    """The core: a cut piece of glowing ice held by three iron claws on a ring."""
    from mathutils import Vector

    bpy, S = _bpy()
    rng = random.Random("ice-wall-core")
    gem = ice("M_Core_Ice", "#1786cf", "#c4f2ff", veins=0.7)
    gem.node_tree.nodes["Principled BSDF"].inputs["Emission Strength"].default_value = 0.42
    white = frost()
    iron = S.mat_paint("M_Core_Iron", "#2b3444", rough=0.45, metal=0.3, coat=0.3)
    edge = S.mat_paint("M_Core_Band", "#7e8ea6", rough=0.4, metal=0.35)
    parts = []
    # two points, like a cut stone, one up and one down
    for up in (1, -1):
        bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.62, radius2=0.2, depth=0.78, location=(0, 0, up * 0.39))
        g = bpy.context.active_object
        g.name = "Core_Ice_Top" if up > 0 else "Core_Ice_Bottom"
        if up < 0:
            g.rotation_euler = (math.pi, 0, 0)
        g.data.materials.append(gem)
        g.data.materials.append(white)
        S.shade_flat(g)
        mod = g.modifiers.new("FrostedEdges", "BEVEL")
        mod.width = 0.035
        mod.segments = 1
        mod.material = 1
        parts.append(g)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.66, minor_radius=0.1, major_segments=36, minor_segments=10)
    ring = bpy.context.active_object
    ring.name = "Core_Ring"
    ring.data.materials.append(iron)
    S.shade_smooth(ring)
    parts.append(ring)
    for i in range(3):
        a = math.radians(30) + i * math.tau / 3
        for up in (1, -1):
            curve = bpy.data.curves.new(f"Core_Claw_{i}_{up}", "CURVE")
            curve.dimensions = "3D"
            curve.bevel_depth = 0.075
            curve.bevel_resolution = 3
            sp = curve.splines.new("BEZIER")
            sp.bezier_points.add(1)
            p0, p1 = sp.bezier_points
            out = Vector((math.cos(a), math.sin(a), 0))
            p0.co = out * 0.68
            p0.handle_right = out * 0.74 + Vector((0, 0, up * 0.34))
            p0.handle_left = p0.co
            p1.co = out * 0.34 + Vector((0, 0, up * 0.74))
            p1.handle_left = out * 0.6 + Vector((0, 0, up * 0.62))
            p1.handle_right = p1.co
            p1.radius = 0.35
            c = bpy.data.objects.new(curve.name, curve)
            bpy.context.scene.collection.objects.link(c)
            curve.materials.append(iron)
            parts.append(c)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=8, radius=0.13, location=(math.cos(a) * 0.72, math.sin(a) * 0.72, 0))
        knob = bpy.context.active_object
        knob.name = f"Core_Rivet_{i}"
        knob.data.materials.append(edge)
        S.shade_smooth(knob)
        parts.append(knob)
    root = bpy.data.objects.new("Core", None)
    bpy.context.scene.collection.objects.link(root)
    for p in parts:
        p.parent = root
    return root


def render_core(out_dir):
    import bpy

    import style as S

    os.makedirs(out_dir, exist_ok=True)
    for kind in ("loot", "top"):
        S.new_scene(f"IceWallCore_{kind}", samples=128)
        root = core()
        if kind == "loot":
            # leaning, the way things lie in the game's loot icons
            root.rotation_euler = (math.radians(62), math.radians(24), math.radians(12))
            S.key_light()
            S.game_camera("CAM_Loot", 2.0, 64)
        else:
            root.rotation_euler = (math.radians(20), math.radians(12), 0)
            S.top_light(energy=2.6)
            S.game_camera("CAM_Top", 1.9, 48)
        bpy.context.scene.render.filepath = os.path.join(out_dir, f"core-{kind}.png")
        bpy.ops.render.render(write_still=True)
        if kind == "loot":
            S.note("The Ice Wall's core. Render: bash client/art/prismfall3d/regenerate.sh icewall")
            S.save_blend(os.path.join(HERE, "blend", "ice-wall-core.blend"))
        print("RENDERED core", kind, flush=True)


if __name__ == "__main__":
    render_core(sys.argv[sys.argv.index("--") + 1])
