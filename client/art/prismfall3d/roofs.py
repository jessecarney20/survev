"""
3D roofs for survev's stock buildings on Prismfall. Each picture covers exactly
the area of the stock roof drawing it replaces, so the building, its walls, doors
and the roof hiding when you walk in all work as before
(prismfallBuildingDefs.ts, prismRoofed()):

- house-roof-01  house_red_01x (30 x 27): red clay shingles on a hip roof, a warm
                 lit skylight on the north slope, a brick chimney, Christmas lights
                 along the eaves, snow lying on the upper slopes
- house-roof-02  house_red_02x (the same house turned round): spruce-green
                 shingles, the skylight on the south slope, chimney on the north
- barn-roof      barn_01x / barn_02x (50 x 26 roof and its 13 x 4.5 porch roof):
                 red corrugated metal with white trim, two cupolas, a brass
                 weathervane, warm lights along the eaves, snow

The buildings keep one orientation on Prismfall so the light on every roof comes
from the island's key light (top-left), like everything else.
"""

import math
import random


def _bpy():
    import bpy

    import style as S

    return bpy, S


def _active():
    import bpy

    return bpy.context.active_object


def _op(nt, kind, a, b=None, clamp=False):
    m = nt.nodes.new("ShaderNodeMath")
    m.operation = kind
    m.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            m.inputs[i].default_value = v
        else:
            nt.links.new(v, m.inputs[i])
    return m.outputs[0]


def _snow_mask(nt, base_z, height, line=0.45, noise_scale=0.12, edge=0.05):
    """1 where snow lies: on the upper part of the roof, with a ragged lower edge."""
    geo = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(geo.outputs["Position"], sep.inputs["Vector"])
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 3.0
    nt.links.new(geo.outputs["Position"], noise.inputs["Vector"])
    v = _op(nt, "DIVIDE", _op(nt, "SUBTRACT", sep.outputs["Z"], base_z), height)
    v = _op(nt, "ADD", v, _op(nt, "MULTIPLY", _op(nt, "SUBTRACT", noise.outputs["Fac"], 0.5), 0.4))
    m = nt.nodes.new("ShaderNodeMapRange")
    m.interpolation_type = "SMOOTHSTEP"
    m.inputs["From Min"].default_value = line - edge
    m.inputs["From Max"].default_value = line + edge
    nt.links.new(v, m.inputs["Value"])
    return m.outputs["Result"], noise.outputs["Fac"]


def _snowy(mat, pattern_color, pattern_bump, base_z, height, line, edge=0.05, noise_scale=0.12):
    """Mix a roof surface with snow lying on its upper part."""
    import style as S

    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    mask, noise = _snow_mask(nt, base_z, height, line, noise_scale, edge)
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(mask, mix.inputs["Factor"])
    nt.links.new(pattern_color, mix.inputs[6])
    snow = nt.nodes.new("ShaderNodeMix")
    snow.data_type = "RGBA"
    nt.links.new(noise, snow.inputs["Factor"])
    snow.inputs[6].default_value = (*S.rgb("#e2e9f2"), 1)
    snow.inputs[7].default_value = (*S.rgb("#f7fafd"), 1)
    nt.links.new(snow.outputs[2], mix.inputs[7])
    nt.links.new(mix.outputs[2], b.inputs["Base Color"])
    rough = nt.nodes.new("ShaderNodeMapRange")
    nt.links.new(mask, rough.inputs["Value"])
    rough.inputs["To Min"].default_value = b.inputs["Roughness"].default_value
    rough.inputs["To Max"].default_value = 0.8
    nt.links.new(rough.outputs["Result"], b.inputs["Roughness"])
    # the pattern's relief disappears under the snow; the snow has soft lumps of its own
    relief = _op(nt, "ADD", _op(nt, "MULTIPLY", pattern_bump, _op(nt, "SUBTRACT", 1.0, mask)), _op(nt, "MULTIPLY", noise, _op(nt, "MULTIPLY", mask, 0.6)))
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.45
    nt.links.new(relief, bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])


def shingles(name, color, alt, base_z, height, line=0.45, row=0.42, width=0.8, edge=0.05, noise_scale=0.12):
    """Overlapping shingle rows parallel to the eave (object X along the eave, Y up
    the slope): each row darker at its lower edge, faint staggered seams, and a
    little colour variation from shingle to shingle."""
    bpy, S = _bpy()
    mat = S.mat_paint(name, color, rough=0.7)
    nt = mat.node_tree
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    x, y = sep.outputs["X"], sep.outputs["Y"]
    row_i = _op(nt, "FLOOR", _op(nt, "DIVIDE", y, row))
    row_f = _op(nt, "FRACT", _op(nt, "DIVIDE", y, row))
    stagger = _op(nt, "ADD", x, _op(nt, "MULTIPLY", _op(nt, "FRACT", _op(nt, "MULTIPLY", row_i, 0.5)), width))
    col_f = _op(nt, "FRACT", _op(nt, "DIVIDE", stagger, width))
    col_i = _op(nt, "FLOOR", _op(nt, "DIVIDE", stagger, width))
    # a random value per shingle
    cell = nt.nodes.new("ShaderNodeCombineXYZ")
    nt.links.new(col_i, cell.inputs["X"])
    nt.links.new(row_i, cell.inputs["Y"])
    white = nt.nodes.new("ShaderNodeTexWhiteNoise")
    white.noise_dimensions = "3D"
    nt.links.new(cell.outputs["Vector"], white.inputs["Vector"])
    pick = nt.nodes.new("ShaderNodeMix")
    pick.data_type = "RGBA"
    nt.links.new(white.outputs["Value"], pick.inputs["Factor"])
    pick.inputs[6].default_value = (*S.rgb(color), 1)
    pick.inputs[7].default_value = (*S.rgb(alt), 1)
    # shade: darker at the lower edge of each row, a thin dark seam between shingles
    row_shade = nt.nodes.new("ShaderNodeMapRange")
    nt.links.new(row_f, row_shade.inputs["Value"])
    row_shade.inputs["From Max"].default_value = 0.35
    row_shade.inputs["To Min"].default_value = 0.55
    row_shade.inputs["To Max"].default_value = 1.0
    seam = nt.nodes.new("ShaderNodeMapRange")
    nt.links.new(_op(nt, "MINIMUM", col_f, _op(nt, "SUBTRACT", 1.0, col_f)), seam.inputs["Value"])
    seam.inputs["From Max"].default_value = 0.04
    seam.inputs["To Min"].default_value = 0.78
    seam.inputs["To Max"].default_value = 1.0
    shade = _op(nt, "MULTIPLY", row_shade.outputs["Result"], seam.outputs["Result"])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(pick.outputs[2], mul.inputs[6])
    comb = nt.nodes.new("ShaderNodeCombineColor")
    for ch in ("Red", "Green", "Blue"):
        nt.links.new(shade, comb.inputs[ch])
    nt.links.new(comb.outputs["Color"], mul.inputs[7])
    _snowy(mat, mul.outputs[2], _op(nt, "MULTIPLY", row_shade.outputs["Result"], 0.8), base_z, height, line, edge, noise_scale)
    return mat


def corrugated(name, color, base_z, height, line=0.5, edge=0.05, noise_scale=0.12, wear_color="#5f1720"):
    """Painted corrugated metal: ribs running up the slope (object X along the eave).
    `wear_color`: what the paint wears to, a darker tone of its own colour."""
    bpy, S = _bpy()
    mat = S.mat_paint(name, color, rough=0.45, metal=0.35)
    nt = mat.node_tree
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    rib = _op(nt, "ADD", _op(nt, "MULTIPLY", _op(nt, "SINE", _op(nt, "MULTIPLY", sep.outputs["X"], math.tau / 0.42)), 0.5), 0.5)
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.6
    noise.inputs["Detail"].default_value = 4.0
    nt.links.new(coord.outputs["Object"], noise.inputs["Vector"])
    # paint worn a little darker in streaks, never rusty-orange: the roof stays one clean colour
    wear = nt.nodes.new("ShaderNodeMix")
    wear.data_type = "RGBA"
    nt.links.new(_op(nt, "MULTIPLY", noise.outputs["Fac"], 0.5), wear.inputs["Factor"])
    wear.inputs[6].default_value = (*S.rgb(color), 1)
    wear.inputs[7].default_value = (*S.rgb(wear_color), 1)
    ribbed = nt.nodes.new("ShaderNodeMix")
    ribbed.data_type = "RGBA"
    ribbed.blend_type = "MULTIPLY"
    nt.links.new(_op(nt, "MULTIPLY", rib, 0.18), ribbed.inputs["Factor"])
    nt.links.new(wear.outputs[2], ribbed.inputs[6])
    ribbed.inputs[7].default_value = (0.75, 0.75, 0.75, 1)
    _snowy(mat, ribbed.outputs[2], _op(nt, "MULTIPLY", rib, 0.6), base_z, height, line, edge, noise_scale)
    return mat


def slope(name, eave_a, eave_b, top_a, top_b, z0, mat):
    """One roof face from world points: eave corners a, b (at z0, listed so the
    roof runs counter-clockwise seen from above) and their top corners (x, y, z).
    Built in its own frame, X along the eave and Y up the slope, so the roof
    materials' rows run parallel to the eave on every face."""
    bpy, S = _bpy()
    from mathutils import Matrix, Vector

    a = Vector((eave_a[0], eave_a[1], z0))
    b = Vector((eave_b[0], eave_b[1], z0))
    ta, tb = Vector(top_a), Vector(top_b)
    origin = (a + b) / 2
    X = (b - a).normalized()
    up = (ta + tb) / 2 - origin
    Y = (up - X * up.dot(X)).normalized()
    Z = X.cross(Y)
    rot = Matrix((X, Y, Z)).transposed()
    pts = [a, b, tb, ta] if (tb - ta).length > 1e-4 else [a, b, ta]
    local = [tuple(rot.transposed() @ (p - origin)) for p in pts]
    me = bpy.data.meshes.new(name)
    me.from_pydata(local, [], [list(range(len(local)))])
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.matrix_world = Matrix.Translation(origin) @ rot.to_4x4()
    o.data.materials.append(mat)
    return o


def _box(name, size, loc, mat, bevel=0.0, rot_z=0.0, parent=None):
    bpy, S = _bpy()
    bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, 0))
    o = _active()
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    if parent is not None:
        o.parent = parent
        o.matrix_parent_inverse.identity()
    o.location = loc
    o.rotation_euler = (0, 0, rot_z)
    o.data.materials.append(mat)
    if bevel:
        S.bevel(o, bevel)
    return o


def _snow_cap(name, loc, rx, ry, h):
    bpy, S = _bpy()
    bpy.ops.mesh.primitive_uv_sphere_add(segments=24, ring_count=12, radius=1, location=loc)
    o = _active()
    o.name = name
    o.scale = (rx, ry, h)
    o.data.materials.append(S.mat_snow("M_Snow_Soft", rough=0.75))
    S.shade_smooth(o)
    return o


def eave_lights(prefix, corners, z, spacing=0.95, palette=("cranberry", "#ffcf70", "spruce_light", "cyan")):
    """Christmas lights along the eaves, a little inside the roof edge."""
    bpy, S = _bpy()
    mats = [S.mat_paint(f"M_EaveLight_{i}", c, rough=0.3, emit=2.0, emit_color=c) for i, c in enumerate(palette)]
    bulb = bpy.data.meshes.get("ME_EaveBulb")
    if bulb is None:
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=5, radius=1)
        tmp = _active()
        bulb = tmp.data
        bulb.name = "ME_EaveBulb"
        for p in bulb.polygons:
            p.use_smooth = True
        bpy.data.objects.remove(tmp)
        bulb.materials.append(mats[0])
    k = 0
    for (x0, y0), (x1, y1) in zip(corners, corners[1:] + corners[:1]):
        n = max(2, int(math.hypot(x1 - x0, y1 - y0) / spacing))
        for i in range(n):
            f = (i + 0.5) / n
            o = bpy.data.objects.new(f"{prefix}_Light{k:03d}", bulb)
            bpy.context.scene.collection.objects.link(o)
            o.location = (x0 + (x1 - x0) * f, y0 + (y1 - y0) * f, z + 0.12 - 0.08 * abs(math.sin(i * 1.3)))
            o.scale = (0.15,) * 3
            o.material_slots[0].link = "OBJECT"
            o.material_slots[0].material = mats[k % len(mats)]
            k += 1


# ------------------------------------------------------------------ houses

HOUSE_W, HOUSE_D, RIDGE_HALF, HOUSE_H = 15.0, 13.5, 9.0, 6.0


def _house(prefix, color, alt, skylight_north, chimney):
    bpy, S = _bpy()
    W, D, R, H = HOUSE_W, HOUSE_D, RIDGE_HALF, HOUSE_H
    mat = shingles(f"M_{prefix}_Shingles", color, alt, 0.0, H, line=0.66)
    north = slope(f"{prefix}_Slope_N", (W, D), (-W, D), (R, 0, H), (-R, 0, H), 0.0, mat)
    west = slope(f"{prefix}_Slope_W", (-W, D), (-W, -D), (-R, 0, H), (-R, 0, H), 0.0, mat)
    south = slope(f"{prefix}_Slope_S", (-W, -D), (W, -D), (-R, 0, H), (R, 0, H), 0.0, mat)
    slope(f"{prefix}_Slope_E", (W, -D), (W, D), (R, 0, H), (R, 0, H), 0.0, mat)
    # a rounded snow ridge cap
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.32, depth=2 * R + 0.4, location=(0, 0, H), rotation=(0, math.pi / 2, 0))
    cap = _active()
    cap.name = f"{prefix}_RidgeSnow"
    cap.scale = (0.7, 1.0, 1.0)
    cap.data.materials.append(S.mat_snow("M_Snow_Soft", rough=0.75))
    S.shade_smooth(cap)
    # the skylight, lit warm from inside (a lit window: the brightest warm value)
    run = math.hypot(D, H)
    host = north if skylight_north else south
    centre = 9.0 / D * run  # 9 units in from the eave, measured along the slope
    frame = S.mat_paint(f"M_{prefix}_SkylightFrame", "wood_dark", rough=0.6)
    glass = S.mat_paint("M_Skylight_Glass", "#e9a94a", rough=0.15, emit=0.85, emit_color="window")
    _box(f"{prefix}_SkylightFrame", (6.4, 4.4 * run / D, 0.22), (0, centre, 0.08), frame, bevel=0.05, parent=host)
    _box(f"{prefix}_SkylightGlass", (5.8, 3.8 * run / D, 0.1), (0, centre, 0.16), glass, parent=host)
    _box(f"{prefix}_SkylightMullion", (0.18, 3.8 * run / D, 0.14), (0, centre, 0.2), frame, parent=host)
    _box(f"{prefix}_SkylightTransom", (5.8, 0.16, 0.14), (0, centre, 0.2), frame, parent=host)
    # brick chimney with a stone cap and snow on it
    cx, cy = chimney
    roof_z = H * (1 - abs(cy) / D)
    top = roof_z + 1.7
    brick = bpy.data.materials.get("M_Chimney_Brick") or _brick_material("M_Chimney_Brick")
    _box(f"{prefix}_Chimney", (1.7, 1.7, top), (cx, cy, top / 2), brick, bevel=0.04)
    stone = S.mat_paint("M_Chimney_Cap", "stone", rough=0.7)
    _box(f"{prefix}_ChimneyCap", (2.1, 2.1, 0.25), (cx, cy, top + 0.12), stone, bevel=0.05)
    _box(f"{prefix}_ChimneyFlue", (0.8, 0.8, 0.1), (cx, cy, top + 0.26), S.mat_paint("M_Soot", "#141210", rough=0.9))
    _snow_cap(f"{prefix}_ChimneySnow", (cx - 0.45, cy + 0.45, top + 0.26), 0.75, 0.45, 0.16)
    eave_lights(prefix, [(W - 0.35, D - 0.35), (-W + 0.35, D - 0.35), (-W + 0.35, -D + 0.35), (W - 0.35, -D + 0.35)], 0.15)


def _brick_material(name):
    bpy, S = _bpy()
    mat = S.mat_paint(name, "#8c4a3a", rough=0.85)
    nt = mat.node_tree
    coord = nt.nodes.new("ShaderNodeTexCoord")
    brick = nt.nodes.new("ShaderNodeTexBrick")
    brick.inputs["Scale"].default_value = 2.2
    brick.inputs["Color1"].default_value = (*S.rgb("#8c4a3a"), 1)
    brick.inputs["Color2"].default_value = (*S.rgb("#a3573f"), 1)
    brick.inputs["Mortar"].default_value = (*S.rgb("#cfc6bb"), 1)
    brick.inputs["Mortar Size"].default_value = 0.02
    nt.links.new(coord.outputs["Object"], brick.inputs["Vector"])
    nt.links.new(brick.outputs["Color"], nt.nodes["Principled BSDF"].inputs["Base Color"])
    return mat


def house_roof_01():
    _house("HouseRoof01", "#9a3a2c", "#b04a36", skylight_north=True, chimney=(8.0, -6.0))


def house_roof_02():
    _house("HouseRoof02", "#2f5d47", "#3a6e55", skylight_north=False, chimney=(-8.0, 6.0))


# ------------------------------------------------------------------ barn

def barn_roof():
    """In building coordinates: the barn roof is centred at (0, -2), 50 x 26; the
    porch roof at (0, 13.2), 13 x 4.5, sits lower against the north wall."""
    bpy, S = _bpy()
    cy, W, D, H, z0 = -2.0, 25.0, 13.0, 7.0, 2.0
    metal = corrugated("M_Barn_Corrugated", "#a3242f", z0, H, line=0.66)
    slope("Barn_Slope_N", (W, cy + D), (-W, cy + D), (W, cy, z0 + H), (-W, cy, z0 + H), z0, metal)
    slope("Barn_Slope_S", (-W, cy - D), (W, cy - D), (-W, cy, z0 + H), (W, cy, z0 + H), z0, metal)
    trim = S.mat_paint("M_Barn_Trim", "#ece6dc", rough=0.6)
    # white trim on the gable edges and along the ridge
    for x in (-W, W):
        for sgn in (-1, 1):
            t = _box(f"Barn_GableTrim_{x:+.0f}{sgn:+d}", (0.35, math.hypot(D, H) + 0.2, 0.18), (0, 0, 0), trim, bevel=0.03)
            t.location = (x - 0.1 * (1 if x > 0 else -1), cy + sgn * D / 2, z0 + H / 2 + 0.1)
            t.rotation_euler = (-sgn * math.atan2(H, D), 0, 0)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.3, depth=2 * W + 0.3, location=(0, cy, z0 + H), rotation=(0, math.pi / 2, 0))
    _active().name = "Barn_RidgeSnow"
    _active().scale = (0.7, 1, 1)
    _active().data.materials.append(S.mat_snow("M_Snow_Soft", rough=0.75))
    S.shade_smooth(_active())
    # two cupolas on the ridge
    louver = S.mat_paint("M_Barn_Louver", "charcoal", rough=0.7)
    cupola_red = S.mat_paint("M_Barn_CupolaRed", "#a3242f", rough=0.5)
    cupola_roof = corrugated("M_Barn_CupolaRoof", "#8a1d27", z0 + H + 20.0, 1.0, line=1.0)
    for x in (-11.0, 11.0):
        _box(f"Barn_Cupola_{x:+.0f}", (2.4, 2.4, 1.6), (x, cy, z0 + H + 0.6), cupola_red, bevel=0.05)
        _box(f"Barn_CupolaLouver_{x:+.0f}", (2.5, 1.6, 0.9), (x, cy, z0 + H + 0.75), louver)
        bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=2.3, radius2=0.05, depth=1.3, location=(x, cy, z0 + H + 2.05), rotation=(0, 0, math.pi / 4))
        _active().name = f"Barn_CupolaRoof_{x:+.0f}"
        _active().data.materials.append(cupola_roof)
        _snow_cap(f"Barn_CupolaSnow_{x:+.0f}", (x - 0.3, cy + 0.3, z0 + H + 2.45), 0.55, 0.4, 0.2)
        S.shade_flat(_active())
    # brass weathervane over the middle: a post and an arrow pointing north-east
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.08, depth=2.6, location=(0, cy, z0 + H + 1.3))
    _active().name = "Barn_VanePost"
    _active().data.materials.append(brass)
    _box("Barn_VaneArrow", (2.6, 0.14, 0.12), (0, cy, z0 + H + 2.5), brass, rot_z=math.radians(35))
    bpy.ops.mesh.primitive_cone_add(vertices=3, radius1=0.45, radius2=0, depth=0.12, location=(math.cos(math.radians(35)) * 1.4, cy + math.sin(math.radians(35)) * 1.4, z0 + H + 2.5), rotation=(0, 0, math.radians(35) - math.pi / 2))
    _active().name = "Barn_VaneTip"
    _active().data.materials.append(brass)
    # the porch roof: a low lean-to against the north wall, sloping north
    porch = corrugated("M_Barn_PorchMetal", "#8f1f29", 0.0, 1.6, line=0.8)
    slope("Barn_PorchRoof", (6.5, 15.45), (-6.5, 15.45), (6.5, 10.9, 1.6), (-6.5, 10.9, 1.6), 0.0, porch)
    eave_lights("Barn", [(W - 0.3, cy + D - 0.3), (-W + 0.3, cy + D - 0.3), (-W + 0.3, cy - D + 0.3), (W - 0.3, cy - D + 0.3)], z0 + 0.15, spacing=1.1, palette=("#ffcf70", "#fff1c9"))


# ------------------------------------------------------------------ small buildings
# Each covers its building's walls plus a small overhang (the walls are listed in
# brackets). Outhouses, shacks and containers keep one orientation on Prismfall,
# so they use the island's key light; huts must face the river with their pier and
# still turn, so the hut roof is lit from straight above.


def _stovepipe(prefix, x, y, z, height=1.6):
    bpy, S = _bpy()
    iron = S.mat_paint("M_Stovepipe", "#26282d", rough=0.5, metal=0.6)
    bpy.ops.mesh.primitive_cylinder_add(vertices=20, radius=0.28, depth=height, location=(x, y, z + height / 2))
    _active().name = f"{prefix}_Stovepipe"
    _active().data.materials.append(iron)
    bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=0.55, radius2=0.08, depth=0.35, location=(x, y, z + height + 0.25))
    _active().name = f"{prefix}_StovepipeCap"
    _active().data.materials.append(iron)
    _snow_cap(f"{prefix}_StovepipeSnow", (x - 0.1, y + 0.1, z + height + 0.36), 0.32, 0.25, 0.08)


def outhouse_roof():
    """Outhouse (walls x +-3.75, y -1.9..4.8): a shed roof of weathered boards,
    high at the back, a vent pipe, snow on the upper half."""
    bpy, S = _bpy()
    x0, x1, y0, y1, H = -4.05, 4.05, -2.2, 5.1, 1.3
    boards = shingles("M_Outhouse_Boards", "#7a5a3c", "#8f6c49", 0.0, H, line=0.74, row=0.6, width=2.6, edge=0.02, noise_scale=0.45)
    slope("Outhouse_Roof", (x1, y0), (x0, y0), (x1, y1, H), (x0, y1, H), 0.0, boards)
    vent = S.mat_paint("M_Vent", "#5d6168", rough=0.45, metal=0.6)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.2, depth=0.8, location=(2.4, 3.8, H + 0.1))
    _active().name = "Outhouse_Vent"
    _active().data.materials.append(vent)
    _snow_cap("Outhouse_VentSnow", (2.4, 3.8, H + 0.52), 0.24, 0.24, 0.07)


def shack_roof():
    """Shack (walls x -5.9..5.9, y -2.75..4.7): rusty corrugated tin sloping to the
    front, a stovepipe at the back (it smokes), snow on the upper part."""
    bpy, S = _bpy()
    x0, x1, y0, y1, H = -6.2, 6.2, -3.05, 4.98, 1.6
    tin = corrugated("M_Shack_Tin", "#7d6f63", 0.0, H, line=0.74, edge=0.02, noise_scale=0.4)
    slope("Shack_Roof", (x1, y0), (x0, y0), (x1, y1, H), (x0, y1, H), 0.0, tin)
    # two overlapping sheets: a darker seam where they meet
    seam = S.mat_paint("M_Shack_Seam", "#4a4038", rough=0.6, metal=0.4)
    rise = math.atan2(H, y1 - y0)
    s = _box("Shack_Seam", (0.12, math.hypot(H, y1 - y0) + 0.05, 0.05), (0, 0, 0), seam)
    s.location = (0.4, (y0 + y1) / 2, H / 2 + 0.03)
    s.rotation_euler = (rise, 0, 0)
    _stovepipe("Shack", 3.5, 3.0, H * (3.0 - y0) / (y1 - y0))


def hut_roof():
    """Hut (14 x 14): a thatched pyramid with a snowy top and a wooden finial."""
    bpy, S = _bpy()
    import furniture

    furniture._indoor()
    W, H = 7.5, 5.0
    straw = shingles("M_Hut_Thatch", "#c79a4e", "#a97f39", 0.0, H, line=0.8, row=1.0, width=0.32, edge=0.02, noise_scale=0.3)
    corners = [(W, W), (-W, W), (-W, -W), (W, -W)]
    for i in range(4):
        a, b = corners[i], corners[(i + 1) % 4]
        slope(f"Hut_Thatch_{i}", a, b, (0, 0, H), (0, 0, H), 0.0, straw)
    wood = S.mat_paint("M_Hut_Finial", "wood_dark", rough=0.6)
    bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.45, depth=0.6, location=(0, 0, H + 0.1))
    _active().name = "Hut_FinialBase"
    _active().data.materials.append(wood)
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.5, radius2=0.05, depth=0.9, location=(0, 0, H + 0.8))
    _active().name = "Hut_Finial"
    _active().data.materials.append(wood)


CONTAINER_COLORS = {"red": "#a3242f", "blue": "#2b4a8a", "green": "#2f5d47", "orange": "#b5602f"}


def darker(color, by=0.5):
    """The same paint, worn or in the shade."""
    return "#" + "".join("%02x" % round(int(color[i : i + 2], 16) * by) for i in (1, 3, 5))


def _container(prefix, color, length, cy):
    """A shipping container's roof: painted corrugated steel (ribs across the
    width), corner castings, edge rails, snow lying in patches."""
    bpy, S = _bpy()
    w, z = 2.9, 2.6
    steel = corrugated(f"M_{prefix}_Steel", color, z - 1.0, 2.0, line=0.53, edge=0.012, noise_scale=0.5, wear_color=darker(color))
    y0, y1 = cy - length / 2, cy + length / 2
    # eave along the length, so the ribs run across the width
    slope(f"{prefix}_Top", (w, y0), (w, y1), (-w, y0, z + 0.02), (-w, y1, z + 0.02), z, steel)
    dark = S.mat_paint("M_Container_Casting", "#1f2125", rough=0.5, metal=0.5)
    for x in (-w + 0.2, w - 0.2):
        for y in (y0 + 0.2, y1 - 0.2):
            _box(f"{prefix}_Casting", (0.4, 0.4, 0.22), (x, y, z + 0.05), dark, bevel=0.03)
    rail = S.mat_paint(f"M_{prefix}_Rail", color, rough=0.45, metal=0.4)
    for x in (-w + 0.08, w - 0.08):
        _box(f"{prefix}_Rail", (0.16, length - 0.8, 0.14), (x, cy, z + 0.05), rail)


def container_red():
    _container("ContainerRed", CONTAINER_COLORS["red"], 11.75, 2.475)


def container_blue():
    _container("ContainerBlue", CONTAINER_COLORS["blue"], 11.75, 2.475)


def container_green():
    _container("ContainerGreen", CONTAINER_COLORS["green"], 11.75, 2.475)


def container_open():
    _container("ContainerOpen", CONTAINER_COLORS["orange"], 12.0, 0.0)


# ------------------------------------------------------------------ police station and bank
# Both are several roof sections; each section covers exactly the area of the
# stock roof drawing it replaces (positions in building units, +y north).


def membrane(name, color, z, line=0.56):
    """A flat roof: membrane sheets with faint seams, snow lying in crisp patches."""
    bpy, S = _bpy()
    mat = S.mat_paint(name, color, rough=0.7)
    nt = mat.node_tree
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    seam = _op(nt, "FRACT", _op(nt, "DIVIDE", sep.outputs["X"], 2.4))
    edge = nt.nodes.new("ShaderNodeMapRange")
    nt.links.new(_op(nt, "MINIMUM", seam, _op(nt, "SUBTRACT", 1.0, seam)), edge.inputs["Value"])
    edge.inputs["From Max"].default_value = 0.03
    edge.inputs["To Min"].default_value = 0.82
    edge.inputs["To Max"].default_value = 1.0
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    mul.inputs[6].default_value = (*S.rgb(color), 1)
    comb = nt.nodes.new("ShaderNodeCombineColor")
    for ch in ("Red", "Green", "Blue"):
        nt.links.new(edge.outputs["Result"], comb.inputs[ch])
    nt.links.new(comb.outputs["Color"], mul.inputs[7])
    _snowy(mat, mul.outputs[2], _op(nt, "MULTIPLY", edge.outputs["Result"], 0.4), z - 1.0, 2.0, line, edge=0.012, noise_scale=0.35)
    return mat


def _flat_roof(prefix, x0, x1, y0, y1, z, mat, trim):
    """A flat roof slab inside a low parapet."""
    _box(f"{prefix}_Slab", (x1 - x0, y1 - y0, 0.3), ((x0 + x1) / 2, (y0 + y1) / 2, z - 0.15), mat)
    t = 0.45
    for i, (cx, cy, sx, sy) in enumerate((((x0 + x1) / 2, y1 - t / 2, x1 - x0, t), ((x0 + x1) / 2, y0 + t / 2, x1 - x0, t), (x0 + t / 2, (y0 + y1) / 2, t, y1 - y0), (x1 - t / 2, (y0 + y1) / 2, t, y1 - y0))):
        _box(f"{prefix}_Parapet_{i}", (sx, sy, 0.55), (cx, cy, z + 0.2), trim, bevel=0.04)


def _vent(prefix, x, y, z, sx, sy, mat):
    """A rooftop vent: a box with a low pyramid cap (where the stock drawing has one)."""
    bpy, S = _bpy()
    _box(f"{prefix}_VentBox", (sx, sy, 0.7), (x, y, z + 0.35), mat, bevel=0.05)
    bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=max(sx, sy) * 0.72, radius2=0.05, depth=0.55, location=(x, y, z + 0.98), rotation=(0, 0, math.pi / 4))
    cap = _active()
    cap.name = f"{prefix}_VentCap"
    cap.scale = (sx / max(sx, sy), sy / max(sx, sy), 1)
    cap.data.materials.append(mat)
    S.shade_flat(cap)


def _hvac(prefix, x, y, z, body, dark):
    """An air-conditioning unit with a round fan grille."""
    bpy, S = _bpy()
    _box(f"{prefix}_HVAC", (3.0, 2.4, 1.2), (x, y, z + 0.6), body, bevel=0.06)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.8, depth=0.06, location=(x - 0.5, y, z + 1.22))
    _active().name = f"{prefix}_HVACFan"
    _active().data.materials.append(dark)
    for a in (0, math.pi / 2):
        _box(f"{prefix}_HVACGuard", (1.6, 0.08, 0.05), (x - 0.5, y, z + 1.27), body, rot_z=a)
    _snow_cap(f"{prefix}_HVACSnow", (x + 0.8, y + 0.4, z + 1.22), 0.55, 0.4, 0.1)


def _hip(prefix, x0, x1, y0, y1, z0, pitch, mat):
    """A hip roof over a rectangle, the ridge along the long side."""
    run = min(x1 - x0, y1 - y0) / 2
    H = run * math.tan(math.radians(pitch))
    if (x1 - x0) >= (y1 - y0):
        ra, rb = (x0 + run, (y0 + y1) / 2, z0 + H), (x1 - run, (y0 + y1) / 2, z0 + H)
        slope(f"{prefix}_N", (x1, y1), (x0, y1), rb, ra, z0, mat)
        slope(f"{prefix}_S", (x0, y0), (x1, y0), ra, rb, z0, mat)
        slope(f"{prefix}_W", (x0, y1), (x0, y0), ra, ra, z0, mat)
        slope(f"{prefix}_E", (x1, y0), (x1, y1), rb, rb, z0, mat)
    else:
        ra, rb = ((x0 + x1) / 2, y0 + run, z0 + H), ((x0 + x1) / 2, y1 - run, z0 + H)
        slope(f"{prefix}_W", (x0, y1), (x0, y0), rb, ra, z0, mat)
        slope(f"{prefix}_E", (x1, y0), (x1, y1), ra, rb, z0, mat)
        slope(f"{prefix}_S", (x0, y0), (x1, y0), ra, ra, z0, mat)
        slope(f"{prefix}_N", (x1, y1), (x0, y1), rb, rb, z0, mat)
    return H


def police_roof():
    """Police station: a flat, two-level roof over the offices (vents, air
    conditioning, a radio mast with a red light) and an L of slate hip roofs
    over the cells and garage."""
    bpy, S = _bpy()
    roof = membrane("M_Police_Membrane", "#4b4f5a", 4.0)
    roof_low = membrane("M_Police_MembraneLow", "#43464f", 3.4)
    trim = S.mat_paint("M_Police_Parapet", "#5d626d", rough=0.6)
    steel = S.mat_paint("M_Rooftop_Steel", "#9aa3ae", rough=0.45, metal=0.5)
    dark = S.mat_paint("M_Rooftop_Dark", "#22252b", rough=0.6)
    _flat_roof("PoliceUpper", -42.5, -0.6, 5.6, 18.5, 4.0, roof, trim)
    _flat_roof("PoliceLower", -42.5, -6.6, -1.4, 5.6, 3.4, roof_low, trim)
    _vent("PoliceVentA", -35.0, 12.0, 4.0, 1.45, 2.9, steel)
    _vent("PoliceVentB", -11.3, 14.0, 4.0, 2.9, 1.45, steel)
    _hvac("PoliceHVAC", -24.0, 9.0, 4.0, steel, dark)
    _hvac("PoliceHVAC2", -18.5, 1.8, 3.4, steel, dark)
    # radio mast with a red aircraft light
    bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.12, depth=7.0, location=(-5.0, 15.5, 4.0 + 3.5))
    _active().name = "Police_RadioMast"
    _active().data.materials.append(steel)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.28, location=(-5.0, 15.5, 11.1))
    _active().name = "Police_MastLight"
    _active().data.materials.append(S.mat_paint("M_MastLight", "#ff3b3b", rough=0.3, emit=2.5, emit_color="#ff3b3b"))
    # slate hip roofs in an L: the garage's roof butts against the wing's
    slate = shingles("M_Police_Slate", "#56473c", "#64544a", 3.6, 6.4, line=0.8, row=0.45, width=0.85, edge=0.03, noise_scale=0.18)
    _hip("PoliceWing", -0.5, 21.5, -22.5, 22.5, 3.6, 30, slate)
    _hip("PoliceGarage", 21.46, 42.46, 2.5, 22.5, 3.6, 30, slate)
    eave_lights("Police", [(42.1, 22.15), (-0.15, 22.15), (-0.15, -22.15), (21.15, -22.15), (21.15, 2.85), (42.1, 2.85)], 3.75, spacing=1.1, palette=("cranberry", "#ffcf70", "spruce_light", "cyan"))


def bank_roof():
    """Bank: a tall centre block with a brass-trimmed parapet and a big skylight
    lit warm from inside, between two lower wings; vents where the stock roof has them."""
    bpy, S = _bpy()
    roof = membrane("M_Bank_Roof", "#6f5a44", 5.0)
    wing = membrane("M_Bank_Wing", "#5e4b39", 4.0)
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    stone = S.mat_paint("M_Bank_Stone", "#b8ad9c", rough=0.7)
    steel = S.mat_paint("M_Rooftop_Steel", "#9aa3ae", rough=0.45, metal=0.5)
    _flat_roof("BankCentre", -5.6, 17.6, -19.6, 19.6, 5.0, roof, stone)
    _flat_roof("BankWingW", -26.5, -5.5, -5.5, 19.5, 4.0, wing, stone)
    _flat_roof("BankWingE", 17.5, 26.5, -3.5, 19.5, 4.0, wing, stone)
    # a brass line along the top of the centre block's parapet
    for i, (cx, cy, sx, sy) in enumerate(((6.0, 19.4, 23.2, 0.12), (6.0, -19.4, 23.2, 0.12), (-5.4, 0.0, 0.12, 39.2), (17.4, 0.0, 0.12, 39.2))):
        _box(f"Bank_BrassTrim_{i}", (sx, sy, 0.08), (cx, cy, 5.5), brass)
    # the skylight over the banking hall, glowing warm
    frame = S.mat_paint("M_Bank_SkylightFrame", "charcoal", rough=0.5, metal=0.4)
    glass = S.mat_paint("M_Bank_Skylight", "#c8873c", rough=0.15, emit=0.55, emit_color="window")
    _box("Bank_SkylightCurb", (13.6, 7.6, 0.5), (6.0, 0.05, 5.2), frame, bevel=0.05)
    _box("Bank_SkylightGlass", (13.0, 7.0, 0.1), (6.0, 0.05, 5.5), glass)
    for k in range(1, 6):
        _box(f"Bank_SkylightBar_{k}", (0.12, 7.0, 0.14), (6.0 - 6.5 + k * 13.0 / 6, 0.05, 5.6), frame)
    _box("Bank_SkylightSpine", (13.0, 0.14, 0.14), (6.0, 0.05, 5.6), frame)
    _vent("BankVentC", 6.0, -13.5, 5.0, 2.9, 1.45, steel)
    _vent("BankVentW", -22.0, 4.0, 4.0, 1.45, 2.9, steel)
    _vent("BankVentE", 22.0, 4.0, 4.0, 1.45, 2.9, steel)
    eave_lights("Bank", [(17.3, 19.3), (-5.3, 19.3), (-5.3, -19.3), (17.3, -19.3)], 5.3, spacing=1.0, palette=("#ffcf70", "#fff1c9"))


def greenhouse_roof():
    """The greenhouse: a pitched roof of frosted glass on white-painted iron glazing
    bars, snow drifted against the bars at the foot of every pane and along the
    gutters, a crested ridge, and the planted beds showing blurred through the glass."""
    bpy, S = _bpy()
    rng = random.Random("greenhouse")
    hw, hl = 12.5, 19.5
    ze, zr = 3.2, 3.2 + hw * math.tan(math.radians(26))
    pitch = math.atan2(zr - ze, hw)
    # inside: a stone floor, the wooden walk down the middle, planters full of green
    floor = S.mat_paint("M_GH_Floor", "#a7a197", rough=0.9)
    walk = S.mat_paint("M_GH_Walk", "#b08a55", rough=0.8)
    _box("GH_Floor", (2 * hw, 2 * hl, 0.1), (0, 0, 0.0), floor)
    _box("GH_Walk", (3.6, 2 * hl, 0.12), (0, 0, 0.04), walk)
    wood = S.mat_paint("M_GH_Planter", "#6b4022", rough=0.8)
    soil = S.mat_paint("M_GH_Soil", "#3a2a1e", rough=0.95)
    leaf = S.mat_paint("M_GH_Leaf", "#4e9a3c", rough=0.6)
    leaf_dark = S.mat_paint("M_GH_LeafDark", "#2f6f33", rough=0.6)
    bloom = S.mat_paint("M_GH_Bloom", "#e04a3a", rough=0.5)
    for k, (x, y, sx, sy) in enumerate(((-4.5, 14.5, 3.2, 6.5), (4.5, 14.5, 3.2, 6.5), (-7.0, 2.5, 7.5, 3.0), (7.0, 2.5, 7.5, 3.0),
                                        (-7.0, -2.5, 7.5, 3.0), (7.0, -2.5, 7.5, 3.0), (-4.5, -14.5, 3.2, 6.5), (4.5, -14.5, 3.2, 6.5),
                                        (-9.5, 11.0, 4.0, 3.0), (9.5, 11.0, 4.0, 3.0), (9.5, -11.0, 4.0, 3.0))):
        _box(f"GH_Planter_{k}", (sx, sy, 1.0), (x, y, 0.5), wood, bevel=0.05)
        _box(f"GH_Soil_{k}", (sx - 0.4, sy - 0.4, 0.1), (x, y, 1.0), soil)
        for j in range(int(sx * sy / 2.2)):
            px = x + rng.uniform(-sx / 2 + 0.5, sx / 2 - 0.5)
            py = y + rng.uniform(-sy / 2 + 0.5, sy / 2 - 0.5)
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=rng.uniform(0.45, 0.8), location=(px, py, 1.25))
            o = _active()
            o.name = f"GH_Plant_{k}_{j}"
            o.scale = (1, 1, 0.6)
            o.data.materials.append(leaf if rng.random() < 0.6 else leaf_dark)
            if rng.random() < 0.18:
                bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.2, location=(px + 0.2, py, 1.65))
                _active().name = f"GH_Bloom_{k}_{j}"
                _active().data.materials.append(bloom)
    # the glass: pale, frosted, letting the sun through to the beds. Snow drifts
    # against the bar at the foot of every pane (wavy along its top edge), and
    # lies in a few ragged patches higher up.
    slope_len = hw / math.cos(pitch)
    glass = S.mat_paint("M_GH_Glass", "#dcf5ee", rough=0.34, coat=0.6)
    nt = glass.node_tree
    nodes, links = nt.nodes, nt.links
    b = nodes["Principled BSDF"]
    b.inputs["Transmission Weight"].default_value = 0.48
    b.inputs["IOR"].default_value = 1.45
    snow_b = nodes.new("ShaderNodeBsdfPrincipled")
    snow_b.inputs["Base Color"].default_value = (*S.rgb("snow"), 1)
    snow_b.inputs["Roughness"].default_value = 0.8
    coord = nodes.new("ShaderNodeTexCoord")
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(coord.outputs["Object"], sep.inputs["Vector"])
    # slope() puts X along the eave and Y up the slope: three panes from eave to ridge
    row = _op(nt, "FRACT", _op(nt, "DIVIDE", sep.outputs["Y"], slope_len / 3))
    wave = nodes.new("ShaderNodeTexNoise")
    wave.inputs["Scale"].default_value = 0.8
    wave.inputs["Detail"].default_value = 3.0
    links.new(coord.outputs["Object"], wave.inputs["Vector"])
    ripple = nodes.new("ShaderNodeTexNoise")
    ripple.inputs["Scale"].default_value = 4.0
    links.new(coord.outputs["Object"], ripple.inputs["Vector"])
    depth = _op(nt, "ADD", _op(nt, "MULTIPLY", wave.outputs["Fac"], 0.56), _op(nt, "MULTIPLY", ripple.outputs["Fac"], 0.07))
    drift = _op(nt, "LESS_THAN", row, _op(nt, "SUBTRACT", depth, 0.13))
    blot = nodes.new("ShaderNodeTexNoise")
    blot.inputs["Scale"].default_value = 0.3
    blot.inputs["Detail"].default_value = 6.0
    blot.inputs["Roughness"].default_value = 0.62
    links.new(coord.outputs["Object"], blot.inputs["Vector"])
    patch = _op(nt, "GREATER_THAN", blot.outputs["Fac"], 0.61)
    mix = nodes.new("ShaderNodeMixShader")
    links.new(_op(nt, "MAXIMUM", drift, patch), mix.inputs["Fac"])
    links.new(b.outputs["BSDF"], mix.inputs[1])
    links.new(snow_b.outputs["BSDF"], mix.inputs[2])
    links.new(mix.outputs["Shader"], nodes["Material Output"].inputs["Surface"])
    for side in (-1, 1):
        g = slope(f"GH_Glass_{side}", (side * hw, -hl * side), (side * hw, hl * side), (0, -hl * side, zr), (0, hl * side, zr), ze, glass)
        g.visible_shadow = False
    # glazing bars down each slope, purlins along it, the ridge and the gutters
    paint = S.mat_paint("M_GH_Iron", "#eef0ee", rough=0.4, coat=0.3)
    bays = 13
    for side in (-1, 1):
        for i in range(bays + 1):
            y = -hl + i * 2 * hl / bays
            bar = _box(f"GH_Bar_{side}_{i}", (slope_len, 0.16 if 0 < i < bays else 0.3, 0.14), (side * hw / 2, y, (ze + zr) / 2 + 0.07), paint)
            bar.rotation_euler = (0, side * pitch, 0)
        for f in (1 / 3, 2 / 3):
            x = side * hw * f
            z = zr - (zr - ze) * f + 0.08
            pur = _box(f"GH_Purlin_{side}_{f:.2f}", (0.14, 2 * hl, 0.12), (x, 0, z), paint)
            pur.rotation_euler = (0, side * pitch, 0)
        gut = _box(f"GH_Gutter_{side}", (0.45, 2 * hl + 0.3, 0.3), (side * (hw - 0.1), 0, ze), paint, bevel=0.04)
    _box("GH_Ridge", (0.5, 2 * hl + 0.2, 0.3), (0, 0, zr + 0.1), paint, bevel=0.05)
    # cresting along the ridge: little fleur-de-lis spikes, ball finials at the ends
    for i in range(int(2 * hl / 1.2) + 1):
        y = -hl + 0.2 + i * 1.2
        bpy.ops.mesh.primitive_cone_add(vertices=8, radius1=0.12, radius2=0.0, depth=0.55, location=(0, y, zr + 0.5))
        _active().name = f"GH_Crest_{i}"
        _active().data.materials.append(paint)
    for y in (-hl + 0.1, hl - 0.1):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=0.32, location=(0, y, zr + 0.55))
        _active().name = f"GH_Finial_{y:+.0f}"
        _active().data.materials.append(paint)
        S.shade_smooth(_active())
    # a ridge of snow along the top, broken where the cresting pokes through
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    for k in range(7):
        y = -hl + 2.0 + k * (2 * hl - 4) / 6 + rng.uniform(-0.8, 0.8)
        ln = rng.uniform(2.6, 4.2)
        _box(f"GH_RidgeSnow_{k}", (0.62, ln, 0.16), (0, y, zr + 0.27), snow, bevel=0.07)


# drawn above players as a building ceiling: (builder, canvas (w, h), centre, pixels per unit)
ROOF_PICTURES = {
    "house-roof-01": (house_roof_01, (30, 27), (0, 0), 32),
    "house-roof-02": (house_roof_02, (30, 27), (0, 0), 32),
    "barn-roof": (barn_roof, (50, 30.5), (0, 0.2), 32),
    "outhouse-roof": (outhouse_roof, (8.1, 7.3), (0, 1.45), 32),
    "shack-roof": (shack_roof, (12.4, 8.05), (0, 0.965), 32),
    "hut-roof": (hut_roof, (15, 15), (0, 0), 32),
    "container-red": (container_red, (5.8, 11.75), (0, 2.475), 32),
    "container-blue": (container_blue, (5.8, 11.75), (0, 2.475), 32),
    "container-green": (container_green, (5.8, 11.75), (0, 2.475), 32),
    "container-open": (container_open, (5.8, 12.0), (0, 0), 32),
    "police-roof": (police_roof, (85.0, 45.0), (0.0, 0.0), 32),
    "bank-roof": (bank_roof, (53.0, 39.2), (0.0, 0.0), 32),
    "greenhouse-roof": (greenhouse_roof, (25.0, 39.0), (0.0, 0.0), 32),
}
