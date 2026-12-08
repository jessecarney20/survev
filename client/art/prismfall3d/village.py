"""
Emberglass Village: the cobbled streets and the plaza, rebuilt in Blender.

The old floor was made of overlapping boxes, which showed their dark insides
at every bend and crossed their snow banks at the junctions. Now the whole
ground is one surface: a height field built from the distance to the street
network, so the cobbles, the worn snow at their edges and the snow banks
along every street join cleanly wherever streets meet. Beyond the banks the
picture fades out, so the island's own snow shows through and nothing looks
pasted on.

Streets, lanes and the plaza keep the layout of the village in
prismfallBuildingDefs.ts (houses, the big tree, lamps and loot are separate
objects placed by that building).
"""

import math
import random

# street centre lines (game units, village centre at 0,0) and widths
STREET = [(-50, -10.5), (-36, -9), (-22, -1), (-8, -6), (8, -4), (22, -6), (36, 2), (50, 3.5)]
LANES = [
    [(-24, -2), (-25, 5), (-26, 10.5)],
    [(24, -5), (24.6, 3), (25, 10.5)],
    [(-14, -6), (-20, -10), (-26, -14.5)],
    [(14, -5), (21, -9.5), (28, -14.5)],
]
PLAZA = ((0.0, -5.0), 10.5)
LAMPS = [(39, 2.8), (21, -5.8), (6, 1.3), (-7, -7.3), (-22, -0.7), (-40, -9.1)]
CANVAS = ((100, 34), (0, -2))
CELL = 0.1  # height field resolution (game units)


def smooth(points, per=8):
    """Catmull-Rom through the points, so bends curve instead of kinking."""
    out = []
    pts = [points[0]] + points + [points[-1]]
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for k in range(per):
            t = k / per
            t2, t3 = t * t, t * t * t
            out.append(tuple(
                0.5 * ((2 * p1[j]) + (-p0[j] + p2[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (-p0[j] + 3 * p1[j] - 3 * p2[j] + p3[j]) * t3)
                for j in range(2)
            ))
    out.append(points[-1])
    return out


def street_segments():
    """(x0, y0, x1, y1, half width) of every smoothed street piece."""
    segs = []
    for path, width in [(smooth(STREET), 5.2)] + [(smooth(lane), 3.6) for lane in LANES]:
        for (x0, y0), (x1, y1) in zip(path, path[1:]):
            segs.append((x0, y0, x1, y1, width / 2))
    return segs


def edge_distance_grid(nx, ny, x_min, y_min, cell, reach=3.5):
    """Signed distance (units) from the street network's edge on a grid, row by row:
    negative on the cobbles. Pure Python, so Blender needs nothing extra."""
    segs = street_segments()
    (pcx, pcy), pr = PLAZA
    rows = []
    for j in range(ny):
        y = y_min + j * cell
        near = [s for s in segs if min(s[1], s[3]) - s[4] - reach <= y <= max(s[1], s[3]) + s[4] + reach]
        row = []
        for i in range(nx):
            x = x_min + i * cell
            best = math.hypot(x - pcx, y - pcy) - pr
            for x0, y0, x1, y1, hw in near:
                dx, dy = x1 - x0, y1 - y0
                t = ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy or 1e-9)
                t = 0.0 if t < 0 else 1.0 if t > 1 else t
                d = math.hypot(x - x0 - t * dx, y - y0 - t * dy) - hw
                if d < best:
                    best = d
            row.append(best)
        rows.append(row)
    return rows


def village_floor():
    import bpy

    import style as S

    rng = random.Random(12)
    (w, h), (cx, cy) = CANVAS
    nx, ny = int(w / CELL) + 1, int(h / CELL) + 1
    x_min, y_min = cx - w / 2, cy - h / 2
    sd = edge_distance_grid(nx, ny, x_min, y_min, CELL)

    # gentle irregularity along the banks
    waves = [(rng.uniform(0.15, 0.6), rng.uniform(0.15, 0.6), rng.uniform(0, math.tau), rng.uniform(0, math.tau)) for _ in range(6)]

    def height(x, y, d):
        if d < 0:
            return -0.03
        lumps = sum(math.sin(x * fx + px) * math.cos(y * fy + py) for fx, fy, px, py in waves) / 6
        bank = 0.42 * math.exp(-(((d - 0.75) / 0.62) ** 2)) if d > -0.2 else 0.0
        return bank * (1 + 0.18 * lumps) + 0.02 * min(1.0, d)

    # keep only the part of the grid near the streets (the rest is transparent anyway)
    index = {}
    co = []
    sd_values = []
    for j in range(ny):
        for i in range(nx):
            d = sd[j][i]
            if d < 3.0:
                x, y = x_min + i * CELL, y_min + j * CELL
                index[(i, j)] = len(sd_values)
                co.extend((x, y, height(x, y, d)))
                sd_values.append(d)
    loops = []
    for j in range(ny - 1):
        for i in range(nx - 1):
            q = (index.get((i, j)), index.get((i + 1, j)), index.get((i + 1, j + 1)), index.get((i, j + 1)))
            if None not in q:
                loops.extend(q)
    n_quads = len(loops) // 4

    me = bpy.data.meshes.new("ME_Village_Ground")
    me.vertices.add(len(sd_values))
    me.vertices.foreach_set("co", co)
    me.loops.add(len(loops))
    me.loops.foreach_set("vertex_index", loops)
    me.polygons.add(n_quads)
    me.polygons.foreach_set("loop_start", list(range(0, len(loops), 4)))
    me.polygons.foreach_set("loop_total", [4] * n_quads)
    me.update()
    attr = me.attributes.new("edge_sd", "FLOAT", "POINT")
    attr.data.foreach_set("value", sd_values)
    me.polygons.foreach_set("use_smooth", [True] * n_quads)
    ground = bpy.data.objects.new("Village_Ground", me)
    bpy.context.scene.collection.objects.link(ground)
    ground.data.materials.append(village_material(S))

    # a brass star set into the plaza
    (px, py), _ = PLAZA
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=2.2, depth=0.08, location=(px, py, -0.005))
    star = bpy.context.active_object
    star.name = "Plaza_BrassStar"
    for v in star.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        if round(a / (math.tau / 16)) % 2:
            v.co.x *= 0.42
            v.co.y *= 0.42
    star.data.materials.append(S.mat_metal("M_Brass_Brushed", "brass", rough=0.3))
    S.shade_flat(star)
    bpy.ops.mesh.primitive_torus_add(major_radius=3.2, minor_radius=0.12, major_segments=96, minor_segments=8, location=(px, py, -0.01))
    ring = bpy.context.active_object
    ring.name = "Plaza_BrassRing"
    ring.scale = (1, 1, 0.4)
    ring.data.materials.append(S.mat_metal("M_Brass_Brushed", "brass", rough=0.3))

    # warm light pooled under the street lamps (the lamps themselves are separate objects)
    for i, (lx, ly) in enumerate(LAMPS):
        data = bpy.data.lights.new(f"L_Lamp_{i + 1}", "POINT")
        data.energy = 420
        data.color = S.rgb("#ffcf8a")
        data.shadow_soft_size = 0.6
        o = bpy.data.objects.new(f"L_Lamp_{i + 1}", data)
        o.location = (lx, ly, 3.6)
        bpy.context.scene.collection.objects.link(o)


def village_material(S):
    """Cobbles on the streets, worn snow at their edges, snow on the banks; fades out past the banks."""
    import bpy

    mat = bpy.data.materials.new("M_Village_Ground")
    mat.use_nodes = True
    mat.blend_method = "BLEND"
    nt = mat.node_tree
    L = nt.links.new
    bsdf = nt.nodes["Principled BSDF"]
    out = nt.nodes["Material Output"]

    sd = nt.nodes.new("ShaderNodeAttribute")
    sd.attribute_name = "edge_sd"
    geo = nt.nodes.new("ShaderNodeNewGeometry")

    # cobbles: rounded stones from a Voronoi pattern in world space (no seams anywhere)
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 1.3
    vor.feature = "F1"
    L(geo.outputs["Position"], vor.inputs["Vector"])
    vor_e = nt.nodes.new("ShaderNodeTexVoronoi")
    vor_e.feature = "DISTANCE_TO_EDGE"
    vor_e.inputs["Scale"].default_value = 1.3
    L(geo.outputs["Position"], vor_e.inputs["Vector"])
    stone = nt.nodes.new("ShaderNodeValToRGB")
    stone.color_ramp.elements[0].color = (*S.rgb("#8c8172"), 1)
    stone.color_ramp.elements[1].color = (*S.rgb("#b7aa95"), 1)
    L(vor.outputs["Color"], stone.inputs["Fac"])
    mortar = nt.nodes.new("ShaderNodeMapRange")
    mortar.inputs["From Min"].default_value = 0.0
    mortar.inputs["From Max"].default_value = 0.07
    mortar.inputs["To Min"].default_value = 0.0
    mortar.inputs["To Max"].default_value = 1.0
    L(vor_e.outputs["Distance"], mortar.inputs["Value"])
    cob = nt.nodes.new("ShaderNodeMix")
    cob.data_type = "RGBA"
    L(mortar.outputs["Result"], cob.inputs["Factor"])
    cob.inputs[6].default_value = (*S.rgb("#62584c"), 1)
    L(stone.outputs["Color"], cob.inputs[7])
    # each cobble is a little dome, so the key light models every stone
    dome = nt.nodes.new("ShaderNodeMapRange")
    dome.inputs["From Min"].default_value = 0.0
    dome.inputs["From Max"].default_value = 0.11
    dome.interpolation_type = "SMOOTHSTEP"
    L(vor_e.outputs["Distance"], dome.inputs["Value"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.75
    bump.inputs["Distance"].default_value = 0.12
    L(dome.outputs["Result"], bump.inputs["Height"])

    # snow amount: worn snow creeping over the cobble edges, full snow on the banks
    snowy = nt.nodes.new("ShaderNodeMapRange")
    snowy.inputs["From Min"].default_value = -0.9
    snowy.inputs["From Max"].default_value = 0.05
    L(sd.outputs["Fac"], snowy.inputs["Value"])
    patchy = nt.nodes.new("ShaderNodeTexNoise")
    patchy.inputs["Scale"].default_value = 1.3
    patchy.inputs["Detail"].default_value = 3
    L(geo.outputs["Position"], patchy.inputs["Vector"])
    mix_n = nt.nodes.new("ShaderNodeMath")
    mix_n.operation = "MULTIPLY_ADD"
    mix_n.inputs[1].default_value = 0.6
    L(patchy.outputs["Fac"], mix_n.inputs[0])
    L(snowy.outputs["Result"], mix_n.inputs[2])
    snow_f = nt.nodes.new("ShaderNodeMapRange")
    snow_f.inputs["From Min"].default_value = 0.75
    snow_f.inputs["From Max"].default_value = 1.05
    L(mix_n.outputs["Value"], snow_f.inputs["Value"])

    col = nt.nodes.new("ShaderNodeMix")
    col.data_type = "RGBA"
    L(snow_f.outputs["Result"], col.inputs["Factor"])
    L(cob.outputs[2], col.inputs[6])
    col.inputs[7].default_value = (*S.rgb("#eef3f9"), 1)
    L(col.outputs[2], bsdf.inputs["Base Color"])
    rough = nt.nodes.new("ShaderNodeMapRange")
    rough.inputs["To Min"].default_value = 0.72
    rough.inputs["To Max"].default_value = 0.85
    L(snow_f.outputs["Result"], rough.inputs["Value"])
    L(rough.outputs["Result"], bsdf.inputs["Roughness"])
    # bump only on the cobbles
    nb = nt.nodes.new("ShaderNodeMix")
    nb.data_type = "VECTOR"
    L(snow_f.outputs["Result"], nb.inputs["Factor"])
    L(bump.outputs["Normal"], nb.inputs[4])
    L(geo.outputs["Normal"], nb.inputs[5])
    L(nb.outputs[1], bsdf.inputs["Normal"])

    # fade out past the banks so the island's own ground shows through
    fade = nt.nodes.new("ShaderNodeMapRange")
    fade.inputs["From Min"].default_value = 2.7
    fade.inputs["From Max"].default_value = 1.6
    L(sd.outputs["Fac"], fade.inputs["Value"])
    # and toward the ends of the picture, where the main street runs on under the snow
    xsep = nt.nodes.new("ShaderNodeSeparateXYZ")
    L(geo.outputs["Position"], xsep.inputs["Vector"])
    xabs = nt.nodes.new("ShaderNodeMath")
    xabs.operation = "ABSOLUTE"
    L(xsep.outputs["X"], xabs.inputs[0])
    xfade = nt.nodes.new("ShaderNodeMapRange")
    xfade.inputs["From Min"].default_value = 49.0
    xfade.inputs["From Max"].default_value = 44.0
    L(xabs.outputs["Value"], xfade.inputs["Value"])
    both = nt.nodes.new("ShaderNodeMath")
    both.operation = "MULTIPLY"
    L(fade.outputs["Result"], both.inputs[0])
    L(xfade.outputs["Result"], both.inputs[1])
    L(both.outputs["Value"], bsdf.inputs["Alpha"])
    mat.diffuse_color = (*S.rgb("#a89a86"), 1)
    return mat


# name: (builder, canvas (w, h) in units, centre, pixels per unit)
VILLAGE_ASSETS = {
    "village-floor": (village_floor, CANVAS[0], CANVAS[1], 32),
}
