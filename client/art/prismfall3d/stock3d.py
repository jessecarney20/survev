"""
Survev's stock props, rebuilt in 3D in the Prismfall style. Each matches the
collision of the stock object it replaces on Prismfall (prismfallObstacleDefs.ts),
so cover and loot work exactly as before:

- peppermint-barrel  barrel_holiday_01 (circle r 1.75): a glossy peppermint drum that explodes
- steel-drum         barrel_01 (circle r 1.75): a steel fuel drum with a hazard ring on the lid
- crate-wood         crate_01x (4.5 x 4.5): framed plank crate with a diagonal brace, snow on the lid
- crate-strong       crate_02x (4.5 x 4.5): darker crate with steel corner brackets and a red ribbon and bow
- crate-ammo         crate_03 (3.15 x 3.15): olive grenade crate, the grenade stencilled on the lid
- crate-snowball     crate_03x (3.15 x 3.15): the open teal crate heaped with snowballs
- gift-blue          crate_gift_03 (4.5 x 4.5): midnight-blue wrapping, silver ribbon and bow
- silo               silo_01 (circle r 7.75): galvanised grain silo, ribbed cone roof, ladder, snow
- hedgehog           hedgehog_01 (two 6 x 1 walls in a cross): welded steel I-beams with snow drifts
- sleigh             sleigh_crate_01 (7.2 x 3.6): Santa's red lacquered sleigh, gold runners, full of presents
- sleigh-empty       its residue: the empty sleigh with scraps of wrapping paper
- campfire           campfire_01 (circle r 1.375): stone ring, leaning logs, glowing embers and flames
- chest              chest_01 (4.5 x 3.2): a pirate chest, domed lid, iron straps, the skull and crossbones
- crate-legendary    the Legendary Drop (5 x 5): violet lacquer, a gold frame and straps, a glowing prism on the lid
- crate-legendary-open  what it leaves once unlocked: the open crate, lit gold from inside

Render: bash client/art/prismfall3d/regenerate.sh map peppermint-barrel steel-drum ...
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


def _box(name, size, loc, mat, bevel=0.0, segments=2, rot_z=0.0):
    bpy, S = _bpy()
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    o = _active()
    o.name = name
    o.scale = size
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    o.rotation_euler = (0, 0, rot_z)
    o.data.materials.append(mat)
    if bevel:
        S.bevel(o, bevel, segments=segments)
    return o


def _snow_pile(name, loc, rx, ry, h, seed):
    """Snow lying on a lid: a few flat overlapping lumps, so the edge is uneven and
    the top is soft; their lower halves sink into whatever they sit on."""
    bpy, S = _bpy()
    rng = random.Random(f"{name}-{seed}")
    tex = bpy.data.textures.get("T_Snow_Lumps") or bpy.data.textures.new("T_Snow_Lumps", "CLOUDS")
    tex.noise_scale = 0.3
    lumps = [(0.0, 0.0, 1.0)] + [(rng.uniform(-0.6, 0.6), rng.uniform(-0.55, 0.55), rng.uniform(0.45, 0.7)) for _ in range(4)]
    for k, (dx, dy, f) in enumerate(lumps):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=14, radius=1, location=(loc[0] + dx * rx, loc[1] + dy * ry, loc[2]))
        o = _active()
        o.name = f"{name}_{k}"
        o.scale = (rx * f * (0.75 if k == 0 else 1.0), ry * f * (0.75 if k == 0 else 1.0), h * (0.8 + 0.4 * f))
        o.rotation_euler = (0, 0, rng.uniform(0, math.pi))
        bpy.ops.object.transform_apply(location=False, rotation=True, scale=True)
        d = o.modifiers.new("Lumps", "DISPLACE")
        d.texture = tex
        d.texture_coords = "OBJECT"
        d.strength = 0.06
        d.mid_level = 0.5
        o.data.materials.append(S.mat_snow("M_Snow_Soft", rough=0.75))
        S.shade_smooth(o)
    return o


def _nodes(mat):
    nt = mat.node_tree
    return nt, nt.nodes, nt.links


def _math(nt, op, a, b=None, clamp=False):
    m = nt.nodes.new("ShaderNodeMath")
    m.operation = op
    m.use_clamp = clamp
    for i, v in enumerate((a, b)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            m.inputs[i].default_value = v
        else:
            nt.links.new(v, m.inputs[i])
    return m.outputs[0]


def _stripes(nt, arms, twist, climb, soft=0.03):
    """0..1 stripes in polar coordinates: `arms` per turn, twisting with the
    radius on a lid (a swirl) and climbing with the height on a side (a helix)."""
    coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    nt.links.new(coord.outputs["Object"], sep.inputs["Vector"])
    x, y, z = sep.outputs["X"], sep.outputs["Y"], sep.outputs["Z"]
    ang = _math(nt, "ARCTAN2", y, x)
    r = _math(nt, "SQRT", _math(nt, "ADD", _math(nt, "MULTIPLY", x, x), _math(nt, "MULTIPLY", y, y)))
    t = _math(nt, "ADD", _math(nt, "MULTIPLY", ang, arms / math.tau), _math(nt, "ADD", _math(nt, "MULTIPLY", r, twist), _math(nt, "MULTIPLY", z, climb)))
    f = _math(nt, "FRACT", t)
    # a soft-edged square wave: 1 on the first half of each period
    edge = nt.nodes.new("ShaderNodeMapRange")
    edge.interpolation_type = "SMOOTHSTEP"
    edge.inputs["From Min"].default_value = 0.5 - soft
    edge.inputs["From Max"].default_value = 0.5 + soft
    edge.inputs["To Min"].default_value = 1.0
    edge.inputs["To Max"].default_value = 0.0
    nt.links.new(f, edge.inputs["Value"])
    return edge.outputs["Result"], r


def _mix_color(nt, fac, a, b):
    import style as S

    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    nt.links.new(fac, mix.inputs["Factor"])
    mix.inputs[6].default_value = (*S.rgb(a), 1)
    mix.inputs[7].default_value = (*S.rgb(b), 1)
    return mix.outputs[2]


def _wood(name, color, dark, grain_scale=2.2):
    """Painted-looking wood with soft lengthwise grain (planks run along local X)."""
    bpy, S = _bpy()
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    mat = S.mat_paint(name, color, rough=0.78)
    nt, nodes, links = _nodes(mat)
    b = nodes["Principled BSDF"]
    coord = nodes.new("ShaderNodeTexCoord")
    mapping = nodes.new("ShaderNodeMapping")
    mapping.inputs["Scale"].default_value = (0.25, grain_scale, grain_scale)
    links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    wave = nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "Y"
    wave.inputs["Scale"].default_value = 3.0
    wave.inputs["Distortion"].default_value = 4.0
    wave.inputs["Detail"].default_value = 2.0
    links.new(mapping.outputs["Vector"], wave.inputs["Vector"])
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].color = (*S.rgb(dark), 1)
    ramp.color_ramp.elements[1].color = (*S.rgb(color), 1)
    ramp.color_ramp.elements[0].position = 0.25
    links.new(wave.outputs["Fac"], ramp.inputs["Fac"])
    links.new(ramp.outputs["Color"], b.inputs["Base Color"])
    return mat


# ------------------------------------------------------------------ barrels


def peppermint_barrel():
    """A giant peppermint candy drum: a twisted red swirl on the lid that runs on
    down the sides as a helix, under a glossy candy coat."""
    bpy, S = _bpy()
    R, H = 1.72, 2.3
    mat = S.mat_paint("M_Candy_Peppermint", "#f6f1ea", rough=0.2, coat=1.0)
    nt, nodes, links = _nodes(mat)
    b = nodes["Principled BSDF"]
    stripe, r = _stripes(nt, arms=8, twist=1.15, climb=1.4, soft=0.035)
    # the very centre stays white, like a real peppermint
    centre = nodes.new("ShaderNodeMapRange")
    centre.inputs["From Min"].default_value = 0.28
    centre.inputs["From Max"].default_value = 0.4
    nt.links.new(r, centre.inputs["Value"])
    fac = _math(nt, "MULTIPLY", stripe, centre.outputs["Result"])
    links.new(_mix_color(nt, fac, "#f7f2ec", "cranberry"), b.inputs["Base Color"])
    b.inputs["Subsurface Weight"].default_value = 0.12
    b.inputs["Subsurface Radius"].default_value = (0.9, 0.3, 0.3)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=R, depth=H, location=(0, 0, H / 2))
    o = _active()
    o.name = "Peppermint_Drum"
    o.data.materials.append(mat)
    S.bevel(o, 0.42, segments=5, limit_deg=60)
    S.shade_smooth(o)
    # a ring of twisted cellophane round the lid's edge catches the light
    wrap = S.mat_paint("M_Cellophane", "#ffffff", rough=0.08, coat=1.0)
    wrap.node_tree.nodes["Principled BSDF"].inputs["Transmission Weight"].default_value = 0.6
    bpy.ops.mesh.primitive_torus_add(major_radius=R - 0.18, minor_radius=0.07, major_segments=96, minor_segments=8, location=(0, 0, H - 0.05))
    t = _active()
    t.name = "Peppermint_Cellophane"
    t.data.materials.append(wrap)


def steel_drum():
    """An explosive fuel drum: dark blue steel, rolled rim, two bungs, and an
    amber-and-black hazard ring on the lid so it reads as dangerous."""
    bpy, S = _bpy()
    R, H = 1.72, 2.5
    steel = S.mat_paint("M_Drum_Steel", "#3c4a5e", rough=0.42, metal=0.55)
    rim = S.mat_metal("M_Drum_Rim", "silver_dark", rough=0.35)
    bpy.ops.mesh.primitive_cylinder_add(vertices=72, radius=R, depth=H, location=(0, 0, H / 2))
    body = _active()
    body.name = "Drum_Body"
    body.data.materials.append(steel)
    S.bevel(body, 0.06)
    for z in (0.8, 1.7):
        bpy.ops.mesh.primitive_torus_add(major_radius=R, minor_radius=0.06, major_segments=72, minor_segments=6, location=(0, 0, z))
        _active().name = f"Drum_Hoop_{z:.1f}"
        _active().data.materials.append(rim)
    bpy.ops.mesh.primitive_torus_add(major_radius=R - 0.07, minor_radius=0.1, major_segments=72, minor_segments=8, location=(0, 0, H))
    _active().name = "Drum_Rim"
    _active().data.materials.append(rim)
    # hazard ring
    hz = S.mat_paint("M_Drum_Hazard", "#e8b23a", rough=0.5)
    nt, nodes, links = _nodes(hz)
    stripe, _r = _stripes(nt, arms=22, twist=2.2, climb=0.0, soft=0.04)
    links.new(_mix_color(nt, stripe, "#e8b23a", "charcoal_dark"), nodes["Principled BSDF"].inputs["Base Color"])
    bpy.ops.mesh.primitive_circle_add(vertices=96, radius=1.42, fill_type="NGON", location=(0, 0, H + 0.006))
    ring = _active()
    ring.name = "Drum_HazardRing"
    bpy.ops.object.mode_set(mode="EDIT")
    bpy.ops.mesh.inset(thickness=0.34)
    bpy.ops.mesh.delete(type="FACE")
    bpy.ops.object.mode_set(mode="OBJECT")
    ring.data.materials.append(hz)
    # bungs
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    for (x, y, r) in ((0.62, 0.42, 0.24), (-0.66, -0.28, 0.16)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=r, depth=0.14, location=(x, y, H + 0.04))
        _active().name = "Drum_Bung"
        _active().data.materials.append(brass)
        S.bevel(_active(), 0.03)
    _snow_pile("Drum_Snow", (-0.55, 0.6, H + 0.02), 0.62, 0.38, 0.12, 1)


# ------------------------------------------------------------------ crates


def _crate(name, size, height, wood, frame_wood, brace=True, brackets=None, snow=True, seed=0):
    bpy, S = _bpy()
    half = size / 2
    _box(f"{name}_Body", (size, size, height - 0.1), (0, 0, (height - 0.1) / 2), frame_wood, bevel=0.05)
    # lid planks between the frame boards (local X along the plank)
    planks = 5
    inner = size - 2 * 0.56
    pw = inner / planks
    for k in range(planks):
        y = -inner / 2 + pw * (k + 0.5)
        p = _box(f"{name}_LidPlank_{k}", (inner + 0.1, pw - 0.06, 0.12), (0, y, height - 0.04), wood, bevel=0.025)
        p.rotation_euler = (0, 0, 0)
    # frame boards round the lid
    fw = 0.56
    for i, (x, y, sx, sy) in enumerate(((0, half - fw / 2, size, fw), (0, -half + fw / 2, size, fw), (half - fw / 2, 0, fw, size - 2 * fw), (-half + fw / 2, 0, fw, size - 2 * fw))):
        b = _box(f"{name}_Frame_{i}", (sx, sy, 0.16), (x, y, height + 0.02), frame_wood, bevel=0.035)
        if sx < sy:
            b.rotation_euler = (0, 0, 0)
    if brace:
        length = math.hypot(inner, inner)
        b = _box(f"{name}_Brace", (length - 0.25, 0.5, 0.12), (0, 0, height + 0.04), frame_wood, bevel=0.03)
        b.rotation_euler = (0, 0, math.radians(45))
    if brackets:
        for sx in (-1, 1):
            for sy in (-1, 1):
                for k, (dx, dy, w, h) in enumerate(((0.45, 0.12, 0.9, 0.24), (0.12, 0.45, 0.24, 0.9))):
                    _box(f"{name}_Bracket_{sx}{sy}{k}", (w, h, 0.06), (sx * (half - dx), sy * (half - dy), height + 0.12), brackets, bevel=0.015)
                bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=5, radius=0.07, location=(sx * (half - 0.2), sy * (half - 0.2), height + 0.16))
                _active().name = f"{name}_Rivet_{sx}{sy}"
                _active().data.materials.append(brackets)
    if snow:
        rng = random.Random(f"{name}-snow")
        _snow_pile(f"{name}_Snow", (-half * 0.45 + rng.uniform(-0.1, 0.1), half * 0.5, height + 0.12), half * 0.5, half * 0.3, 0.16, seed)
        _snow_pile(f"{name}_SnowEdge", (half * 0.55, -half * 0.62, height + 0.12), half * 0.22, half * 0.16, 0.09, seed + 1)


def crate_wood():
    _bpy()
    wood = _wood("M_Crate_Plank", "#a7744a", "#6e4528")
    frame = _wood("M_Crate_Frame", "#7d5232", "#4e2f19")
    _crate("CrateWood", 4.5, 2.8, wood, frame, seed=0)


def crate_strong():
    _bpy()
    import style as S

    wood = _wood("M_CrateStrong_Plank", "#7a5236", "#4a2c18")
    frame = _wood("M_CrateStrong_Frame", "#5a3a24", "#331e10")
    steel = S.mat_metal("M_Crate_Steel", "silver_dark", rough=0.38)
    _crate("CrateStrong", 4.5, 2.9, wood, frame, brace=True, brackets=steel, snow=False, seed=1)
    ribbon = S.mat_paint("M_Crate_RedRibbon", "cranberry", rough=0.35, coat=0.5)
    import bpy

    h = 2.9 + 0.2
    _box("CrateStrong_RibbonX", (4.56, 0.55, 0.06), (0, 0, h), ribbon, bevel=0.015)
    _box("CrateStrong_RibbonY", (0.55, 4.56, 0.06), (0, 0, h), ribbon, bevel=0.015)
    for a in (35, 215):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.62, minor_radius=0.24, major_segments=36, minor_segments=12, location=(0, 0, h + 0.25))
        loop = bpy.context.active_object
        loop.name = f"CrateStrong_BowLoop_{a}"
        loop.scale = (1.0, 0.62, 0.7)
        loop.rotation_euler = (math.radians(28), 0, math.radians(a))
        loop.location = (math.cos(math.radians(a)) * 0.62, math.sin(math.radians(a)) * 0.62, h + 0.27)
        loop.data.materials.append(ribbon)
        S.shade_smooth(loop)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=18, ring_count=9, radius=0.3, location=(0, 0, h + 0.3))
    bpy.context.active_object.name = "CrateStrong_BowKnot"
    bpy.context.active_object.data.materials.append(ribbon)
    _snow_pile("CrateStrong_Snow", (-1.45, 1.45, 2.95), 0.5, 0.32, 0.12, 4)


def crate_ammo():
    """Olive military crate: two lid ribs, steel latches, a yellow stencil band."""
    bpy, S = _bpy()
    olive = S.mat_paint("M_Ammo_Olive", "#5b6534", rough=0.7)
    dark = S.mat_paint("M_Ammo_OliveDark", "#3a4120", rough=0.75)
    steel = S.mat_metal("M_Ammo_Latch", "silver_dark", rough=0.4)
    stencil = S.mat_paint("M_Ammo_Stencil", "#e2c25a", rough=0.6)
    s, h = 3.1, 1.9
    _box("Ammo_Body", (s, s, h), (0, 0, h / 2), olive, bevel=0.08, segments=3)
    for x in (-0.85, 0.85):
        _box(f"Ammo_Rib_{x:+.0f}", (0.32, s - 0.1, 0.12), (x, 0, h + 0.03), dark, bevel=0.03)
    # the stencilled grenade that tells players what is inside
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=0.42, depth=0.02, location=(0, -0.15, h + 0.008))
    _active().name = "Ammo_GrenadeBody"
    _active().data.materials.append(stencil)
    _box("Ammo_GrenadeTop", (0.3, 0.22, 0.02), (0, 0.33, h + 0.008), stencil)
    _box("Ammo_GrenadeLever", (0.12, 0.6, 0.02), (0.2, 0.32, h + 0.008), stencil, rot_z=math.radians(-25))
    bpy.ops.mesh.primitive_torus_add(major_radius=0.14, minor_radius=0.035, location=(-0.24, 0.5, h + 0.01))
    _active().name = "Ammo_GrenadeRing"
    _active().data.materials.append(stencil)
    for y in (-0.95, 0.95):
        _box(f"Ammo_Latch_{y:+.0f}", (0.3, 0.22, 0.08), (0, y, h + 0.03), steel, bevel=0.02)
    _snow_pile("Ammo_Snow", (0.75, -0.95, h + 0.06), 0.5, 0.3, 0.1, 2)


def gift_blue():
    """The blue gift crate: midnight paper with silver dots, a silver ribbon and bow."""
    bpy, S = _bpy()
    s, h = 4.4, 2.9
    paper = S.mat_paint("M_Gift_MidnightPaper", "#2b4fa3", rough=0.45, coat=0.3)
    nt, nodes, links = _nodes(paper)
    coord = nodes.new("ShaderNodeTexCoord")
    vor = nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 3.4
    links.new(coord.outputs["Object"], vor.inputs["Vector"])
    dots = nodes.new("ShaderNodeMapRange")
    dots.inputs["From Min"].default_value = 0.11
    dots.inputs["From Max"].default_value = 0.14
    dots.inputs["To Min"].default_value = 1.0
    dots.inputs["To Max"].default_value = 0.0
    links.new(vor.outputs["Distance"], dots.inputs["Value"])
    links.new(_mix_color(nt, dots.outputs["Result"], "#2b4fa3", "silver"), nodes["Principled BSDF"].inputs["Base Color"])
    ribbon = S.mat_paint("M_Gift_GoldRibbon", "brass_light", rough=0.32, metal=0.25, coat=0.6)
    _box("Gift_Box", (s, s, h), (0, 0, h / 2), paper, bevel=0.06)
    _box("Gift_Ribbon_X", (s + 0.04, 0.62, h + 0.04), (0, 0, h / 2), ribbon, bevel=0.02)
    _box("Gift_Ribbon_Y", (0.62, s + 0.04, h + 0.04), (0, 0, h / 2), ribbon, bevel=0.02)
    # the bow: two loops and two tails round a knot
    for a in (35, 215):
        bpy.ops.mesh.primitive_torus_add(major_radius=0.78, minor_radius=0.3, major_segments=40, minor_segments=14, location=(0, 0, h + 0.3))
        loop = _active()
        loop.name = f"Gift_BowLoop_{a}"
        loop.scale = (1.0, 0.62, 0.7)
        loop.rotation_euler = (math.radians(28), 0, math.radians(a))
        loop.location = (math.cos(math.radians(a)) * 0.78, math.sin(math.radians(a)) * 0.78, h + 0.32)
        loop.data.materials.append(ribbon)
        S.shade_smooth(loop)
    for a in (110, 290):
        t = _box(f"Gift_BowTail_{a}", (1.2, 0.34, 0.05), (math.cos(math.radians(a)) * 0.7, math.sin(math.radians(a)) * 0.7, h + 0.06), ribbon, bevel=0.015)
        t.rotation_euler = (0, 0, math.radians(a))
    bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=10, radius=0.36, location=(0, 0, h + 0.36))
    _active().name = "Gift_BowKnot"
    _active().data.materials.append(ribbon)
    S.shade_smooth(_active())


# ------------------------------------------------------------------ hedgehog


def hedgehog():
    """A Czech anti-tank hedgehog: steel I-beams welded in a cross (the collision is
    two 6 x 1 walls in a cross), bolted plates at the weld, snow drifted against
    the feet of the beams and dusted along their upper flanges."""
    bpy, S = _bpy()
    steel = S.mat_paint("M_Hedgehog_Steel", "#4b5058", rough=0.5, metal=0.6)
    plate = S.mat_paint("M_Hedgehog_Plate", "#6a3a2b", rough=0.75, metal=0.3)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    L, zc = 6.2, 1.25

    def ibeam(name, length, yaw, pitch, z):
        bpy.ops.object.empty_add(location=(0, 0, z))
        root = _active()
        root.name = name
        for i, (size, loc) in enumerate((((length, 0.78, 0.13), (0, 0, 0.34)), ((length, 0.13, 0.56), (0, 0, 0)), ((length, 0.78, 0.13), (0, 0, -0.34)))):
            part = _box(f"{name}_{('TopFlange', 'Web', 'BottomFlange')[i]}", size, (0, 0, 0), steel, bevel=0.025)
            part.parent = root
            part.location = loc
        # a dusting of snow along the upper half of the top flange
        dust = _box(f"{name}_Snow", (length * 0.38, 0.62, 0.07), (0, 0, 0), snow, bevel=0.03)
        dust.parent = root
        dust.location = (length * 0.2, 0, 0.44)
        root.rotation_euler = (0, pitch, yaw)
        return root

    ibeam("Hedgehog_BeamX", L, 0.0, math.radians(-24), zc)
    ibeam("Hedgehog_BeamY", L, math.pi / 2, math.radians(24), zc)
    ibeam("Hedgehog_BeamUp", 3.2, math.radians(45), math.radians(-90), zc)
    _box("Hedgehog_Gusset", (1.2, 1.2, 0.12), (0, 0, zc + 0.62), plate, bevel=0.03)
    for (x, y) in ((0.38, 0.38), (-0.38, 0.38), (0.38, -0.38), (-0.38, -0.38)):
        bpy.ops.mesh.primitive_cylinder_add(vertices=10, radius=0.09, depth=0.1, location=(x, y, zc + 0.72))
        _active().name = "Hedgehog_Bolt"
        _active().data.materials.append(steel)
    # snow piled where the low ends of the beams meet the ground
    for k, (x, y) in enumerate(((-2.6, 0.0), (0.0, 2.6), (2.7, 0.2), (0.1, -2.7))):
        _snow_pile(f"Hedgehog_Drift_{k}", (x, y, 0.0), 0.75, 0.55, 0.35, k)


# ------------------------------------------------------------------ residues
# What is left when something is destroyed. The game draws a residue at the
# object's destroy scale (pines and boulders shrink to half), so these are
# modelled at twice the size they appear.


def stump():
    """A felled pine: a sawn stump with growth rings, bark, roots and wood chips."""
    bpy, S = _bpy()
    import pines as P

    bark = _wood("M_StumpBark", "#7a5236", "#4a2f1d", grain_scale=4.0)
    rings = S.mat_paint("M_StumpRings", "#c99660", rough=0.8)
    nt, nodes, links = _nodes(rings)
    coord = nodes.new("ShaderNodeTexCoord")
    wave = nodes.new("ShaderNodeTexWave")
    wave.wave_type = "RINGS"
    wave.rings_direction = "Z"  # concentric on the sawn top
    wave.inputs["Scale"].default_value = 3.2
    wave.inputs["Distortion"].default_value = 0.6
    links.new(coord.outputs["Object"], wave.inputs["Vector"])
    links.new(_mix_color(nt, _math(nt, "POWER", wave.outputs["Fac"], 3.0), "#d8a66c", "#9b6a3d"), nodes["Principled BSDF"].inputs["Base Color"])
    bpy.ops.mesh.primitive_cylinder_add(vertices=24, radius=1.05, depth=0.9, location=(0, 0, 0.45))
    st = _active()
    st.name = "Stump_Trunk"
    st.data.materials.append(bark)
    st.data.materials.append(rings)
    for poly in st.data.polygons:
        if poly.normal.z > 0.9:
            poly.material_index = 1
    rng = random.Random("stump")
    for k in range(5):
        a = k * math.tau / 5 + rng.uniform(-0.3, 0.3)
        bpy.ops.mesh.primitive_cone_add(vertices=10, radius1=0.42, radius2=0.18, depth=1.0, location=(math.cos(a) * 1.15, math.sin(a) * 1.15, 0.16))
        r = _active()
        r.name = f"Stump_Root_{k}"
        r.rotation_euler = (0, math.radians(78), a)
        r.data.materials.append(bark)
    chip = S.mat_paint("M_WoodChip", "#d0a06a", rough=0.8)
    for k in range(9):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(1.4, 2.2)
        c = _box(f"Stump_Chip_{k}", (rng.uniform(0.25, 0.45), 0.12, 0.05), (math.cos(a) * d, math.sin(a) * d, 0.03), chip, rot_z=rng.uniform(0, math.pi))
        c.name = f"Stump_Chip_{k}"


def rock_rubble():
    """A boulder shot to pieces: a few broken chunks with snow on them."""
    bpy, S = _bpy()
    import lib3d as L

    rng = random.Random("rubble")
    stone = S.mat_paint("M_RubbleStone", "#6e7480", rough=0.85)
    for k in range(6):
        a = k * math.tau / 6 + rng.uniform(-0.3, 0.3)
        d = rng.uniform(0.4, 1.4) if k else 0.0
        chunk = L.rock("Rubble_Chunk", stone, rng.uniform(0.45, 0.75), 0.45, rng, subdiv=1, rough=0.3)
        chunk.name = f"Rubble_Chunk_{k}"
        chunk.location = (math.cos(a) * d, math.sin(a) * d, 0.0)
    _snow_pile("Rubble_Snow", (-0.3, 0.3, 0.35), 0.5, 0.3, 0.1, 3)


def shrub_rubble():
    """A shot-up juniper: broken leafy sprigs and bare twigs scattered flat, a few berries."""
    bpy, S = _bpy()
    import pines as P

    rng = random.Random("shrub-rubble")
    leaf = P.shrub_material(False)
    twig = S.mat_paint("M_Twig", "#5a3b27", rough=0.8)
    berry = S.mat_paint("M_Berry_Cranberry", "cranberry", rough=0.25, coat=0.8)
    tex = bpy.data.textures.get("T_Shrub_Leaves") or bpy.data.textures.new("T_Shrub_Leaves", "VORONOI")
    tex.noise_scale = 0.12
    for k in range(7):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.2, 1.5)
        cx, cy = math.cos(a) * d, math.sin(a) * d
        heading = rng.uniform(0, math.pi)
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.04, depth=1.1, location=(cx, cy, 0.05), rotation=(0, math.pi / 2, heading))
        _active().name = f"ShrubRubble_Twig_{k}"
        _active().data.materials.append(twig)
        for j in range(3):
            t = (j - 1) * 0.32
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=rng.uniform(0.18, 0.26), location=(cx + math.cos(heading) * t, cy + math.sin(heading) * t, 0.1))
            s = _active()
            s.name = f"ShrubRubble_Sprig_{k}{j}"
            s.scale = (1, 1, 0.55)
            dsp = s.modifiers.new("Leaves", "DISPLACE")
            dsp.texture = tex
            dsp.texture_coords = "OBJECT"
            dsp.strength = 0.08
            s.data.materials.append(leaf)
            S.shade_smooth(s)
    for k in range(5):
        a = rng.uniform(0, math.tau)
        d = rng.uniform(0.3, 1.4)
        bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=6, radius=0.08, location=(math.cos(a) * d, math.sin(a) * d, 0.14))
        _active().name = f"ShrubRubble_Berry_{k}"
        _active().data.materials.append(berry)


# ------------------------------------------------------------------ silo


def silo():
    """A galvanised grain silo from above: a ribbed cone roof with snow lying in
    patches, a vent cap with a guard rail, and a ladder up the slope."""
    bpy, S = _bpy()
    R, wall_h, peak = 7.75, 6.0, 8.4
    wall = S.mat_paint("M_Silo_Wall", "#9aa6b4", rough=0.42, metal=0.6)
    roof = S.mat_paint("M_Silo_Roof", "#cfd7e0", rough=0.38, metal=0.45)
    nt, nodes, links = _nodes(roof)
    # radial corrugation on the cone, as a bump
    stripe, _r = _stripes(nt, arms=64, twist=0.0, climb=0.0, soft=0.25)
    bump = nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    links.new(stripe, bump.inputs["Height"])
    links.new(bump.outputs["Normal"], nodes["Principled BSDF"].inputs["Normal"])
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=R, depth=wall_h, location=(0, 0, wall_h / 2))
    w = _active()
    w.name = "Silo_Wall"
    w.data.materials.append(wall)
    bpy.ops.mesh.primitive_cone_add(vertices=128, radius1=R + 0.25, radius2=1.1, depth=peak - wall_h, location=(0, 0, wall_h + (peak - wall_h) / 2))
    c = _active()
    c.name = "Silo_Roof"
    c.data.materials.append(roof)
    S.shade_smooth(c)
    # eave ring
    bpy.ops.mesh.primitive_torus_add(major_radius=R + 0.22, minor_radius=0.14, major_segments=128, minor_segments=8, location=(0, 0, wall_h + 0.05))
    _active().name = "Silo_Eave"
    _active().data.materials.append(S.mat_metal("M_Silo_Trim", "silver_dark", rough=0.4))
    # vent cap and its guard rail
    dark = S.mat_paint("M_Silo_Vent", "charcoal", rough=0.5, metal=0.4)
    bpy.ops.mesh.primitive_cylinder_add(vertices=32, radius=1.0, depth=0.7, location=(0, 0, peak + 0.3))
    _active().name = "Silo_VentBody"
    _active().data.materials.append(dark)
    bpy.ops.mesh.primitive_cone_add(vertices=32, radius1=1.35, radius2=0.2, depth=0.6, location=(0, 0, peak + 0.95))
    _active().name = "Silo_VentCap"
    _active().data.materials.append(roof)
    S.shade_smooth(_active())
    rail = S.mat_paint("M_Silo_Rail", "#e8b23a", rough=0.5)
    bpy.ops.mesh.primitive_torus_add(major_radius=2.1, minor_radius=0.06, major_segments=64, minor_segments=6, location=(0, 0, peak + 0.6))
    _active().name = "Silo_GuardRail"
    _active().data.materials.append(rail)
    # ladder up the slope, from the eave (south-east) to the rail
    a = math.radians(-35)
    slope = math.atan2(peak - wall_h, R - 1.1)
    length = math.hypot(peak - wall_h, R - 1.1)
    mid_r = (R + 1.6) / 2
    for side in (-0.32, 0.32):
        rl = _box(f"Silo_LadderRail_{side:+.1f}", (length, 0.08, 0.08), (0, 0, 0), rail)
        rl.rotation_euler = (0, -slope, a + math.pi)
        rl.location = (math.cos(a) * mid_r - math.sin(a) * side, math.sin(a) * mid_r + math.cos(a) * side, wall_h + (peak - wall_h) / 2 + 0.25)
    for k in range(12):
        f = (k + 0.5) / 12
        rr = R - f * (R - 1.6)
        z = wall_h + f * (peak - wall_h) + 0.25
        rung = _box(f"Silo_Rung_{k:02d}", (0.08, 0.7, 0.06), (math.cos(a) * rr, math.sin(a) * rr, z), dark)
        rung.rotation_euler = (0, 0, a)
    # snow lying in patches on the roof: a thin shell with a patchy mask
    snowmat = S.mat_snow("M_Silo_SnowPatches", rough=0.75)
    nt, nodes, links = _nodes(snowmat)
    b = nodes["Principled BSDF"]
    coord = nodes.new("ShaderNodeTexCoord")
    # polar noise, stretched along the radius: drifts lie in streaks down the slope
    sep = nodes.new("ShaderNodeSeparateXYZ")
    links.new(coord.outputs["Object"], sep.inputs["Vector"])
    ang = _math(nt, "ARCTAN2", sep.outputs["Y"], sep.outputs["X"])
    rad = _math(nt, "SQRT", _math(nt, "ADD", _math(nt, "MULTIPLY", sep.outputs["X"], sep.outputs["X"]), _math(nt, "MULTIPLY", sep.outputs["Y"], sep.outputs["Y"])))
    polar = nodes.new("ShaderNodeCombineXYZ")
    links.new(_math(nt, "MULTIPLY", ang, 2.6), polar.inputs["X"])
    links.new(_math(nt, "MULTIPLY", rad, 0.12), polar.inputs["Y"])
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 1.4
    noise.inputs["Detail"].default_value = 5.0
    links.new(polar.outputs["Vector"], noise.inputs["Vector"])
    mask = nodes.new("ShaderNodeMapRange")
    mask.interpolation_type = "SMOOTHSTEP"
    mask.inputs["From Min"].default_value = 0.44
    mask.inputs["From Max"].default_value = 0.5
    links.new(noise.outputs["Fac"], mask.inputs["Value"])
    clear = nodes.new("ShaderNodeBsdfTransparent")
    mix = nodes.new("ShaderNodeMixShader")
    links.new(mask.outputs["Result"], mix.inputs["Fac"])
    links.new(clear.outputs[0], mix.inputs[1])
    links.new(b.outputs[0], mix.inputs[2])
    links.new(mix.outputs[0], nodes["Material Output"].inputs["Surface"])
    bpy.ops.mesh.primitive_cone_add(vertices=128, radius1=R + 0.2, radius2=1.15, depth=peak - wall_h, location=(0, 0, wall_h + (peak - wall_h) / 2 + 0.06))
    sn = _active()
    sn.name = "Silo_RoofSnow"
    sn.data.materials.append(snowmat)
    S.shade_smooth(sn)


# name: (builder, canvas size in units, band cuts in units, final pixels per unit)
def crate_snowball():
    """The snowball crate: an open teal crate with icy corner caps, heaped with
    snowballs (players know it by what is inside, so the heap shows from above)."""
    bpy, S = _bpy()
    teal = S.mat_paint("M_Snowball_Teal", "#0f7f78", rough=0.6)
    teal_light = S.mat_paint("M_Snowball_TealLight", "#16a89e", rough=0.55)
    cap = S.mat_paint("M_Snowball_Cap", "#c4f6f4", rough=0.3, coat=0.4)
    s, h, t = 3.1, 1.5, 0.34
    _box("SnowballCrate_Floor", (s, s, 0.4), (0, 0, 0.2), teal, bevel=0.04)
    for i, (x, y, sx, sy) in enumerate(((0, s / 2 - t / 2, s - 2 * t, t), (0, -s / 2 + t / 2, s - 2 * t, t), (s / 2 - t / 2, 0, t, s - 2 * t), (-s / 2 + t / 2, 0, t, s - 2 * t))):
        _box(f"SnowballCrate_Wall_{i}", (sx, sy, h), (x, y, h / 2), teal_light if i < 2 else teal, bevel=0.04)
    for sx in (-1, 1):
        for sy in (-1, 1):
            _box(f"SnowballCrate_Cap_{sx}{sy}", (t + 0.08, t + 0.08, h + 0.1), (sx * (s / 2 - t / 2), sy * (s / 2 - t / 2), (h + 0.1) / 2), cap, bevel=0.05)
    # the snowballs: a heaped layer, then a few on top
    ball = S.mat_snow("M_Snowball", rough=0.6)
    tex = bpy.data.textures.get("T_Snowball") or bpy.data.textures.new("T_Snowball", "CLOUDS")
    tex.noise_scale = 0.12
    rng = random.Random("snowballs")
    spots = []
    inner = s - 2 * t
    for gx in range(3):
        for gy in range(3):
            spots.append(((gx - 1) * inner / 3 + rng.uniform(-0.06, 0.06), (gy - 1) * inner / 3 + rng.uniform(-0.06, 0.06), h - 0.15, 0.4))
    for x, y in ((-0.38, -0.36), (0.36, -0.34), (-0.34, 0.38), (0.4, 0.36)):
        spots.append((x + rng.uniform(-0.05, 0.05), y + rng.uniform(-0.05, 0.05), h + 0.42, 0.38))
    spots.append((0.02, 0.0, h + 0.82, 0.36))
    for k, (x, y, z, r) in enumerate(spots):
        bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=14, radius=r * rng.uniform(0.94, 1.06), location=(x, y, z))
        o = _active()
        o.name = f"SnowballCrate_Ball_{k}"
        d = o.modifiers.new("Packed", "DISPLACE")
        d.texture = tex
        d.texture_coords = "OBJECT"
        d.strength = 0.05
        o.data.materials.append(ball)
        S.shade_smooth(o)


# ------------------------------------------------------------------ round 8: sleigh, campfire, chest


def _present(name, loc, w, d, h, paper, ribbon, rot=0.0, bow=True):
    """A small wrapped present: box, crossed ribbon and a little bow."""
    bpy, S = _bpy()
    x, y, z = loc
    b = _box(f"{name}_Box", (w, d, h), (x, y, z + h / 2), paper, bevel=0.03, rot_z=rot)
    rw = min(w, d) * 0.2
    _box(f"{name}_RibX", (w + 0.02, rw, h + 0.02), (x, y, z + h / 2), ribbon, bevel=0.01, rot_z=rot)
    _box(f"{name}_RibY", (rw, d + 0.02, h + 0.02), (x, y, z + h / 2), ribbon, bevel=0.01, rot_z=rot)
    if bow:
        r = min(w, d) * 0.16
        for a in (35, 215):
            ang = rot + math.radians(a)
            bpy.ops.mesh.primitive_torus_add(major_radius=r, minor_radius=r * 0.38, major_segments=24, minor_segments=8,
                                             location=(x + math.cos(ang) * r, y + math.sin(ang) * r, z + h + r * 0.35))
            loop = _active()
            loop.name = f"{name}_Bow_{a}"
            loop.scale = (1.0, 0.62, 0.7)
            loop.rotation_euler = (math.radians(28), 0, ang)
            loop.data.materials.append(ribbon)
            S.shade_smooth(loop)
    return b


def sleigh(empty=False):
    """Santa's sleigh as a loot crate: a red lacquered tub with a gold rim, gold
    runners curling up at the front, full of presents and a sack, snow in the corners.
    Empty, it is what is left once the presents have been shot out of it."""
    bpy, S = _bpy()
    import bmesh

    import lib3d as L

    lacquer = S.mat_paint("M_Sleigh_Lacquer", "#b81f33", rough=0.26, coat=0.85)
    velvet = S.mat_paint("M_Sleigh_Velvet", "#5a0d19", rough=0.95)
    gold = S.mat_metal("M_Sleigh_Gold", "#e1b45a", rough=0.24)
    # body outline: square-ish back, a rounded nose to the right (+x)
    x0, x1, hw = -3.45, 3.35, 1.75
    nose = 1.25
    pts = [(x0 + 0.35, -hw), (x1 - nose, -hw)]
    for i in range(1, 12):
        a = -math.pi / 2 + i * math.pi / 12
        pts.append((x1 - nose + math.cos(a) * nose, math.sin(a) * hw))
    pts += [(x1 - nose, hw), (x0 + 0.35, hw)]
    for i in range(1, 4):
        a = math.pi / 2 + i * math.pi / 8
        pts.append((x0 + 0.35 + math.cos(a) * 0.35, hw - 0.35 + math.sin(a) * 0.35))
    for i in range(0, 4):
        a = math.pi + i * math.pi / 8
        pts.append((x0 + 0.35 + math.cos(a) * 0.35, -hw + 0.35 + math.sin(a) * 0.35))
    z0, z1 = 0.5, 1.95
    bm = bmesh.new()
    verts = [bm.verts.new((x, y, z0)) for x, y in pts]
    face = bm.faces.new(verts)
    ext = bmesh.ops.extrude_face_region(bm, geom=[face])
    top = [e for e in ext["geom"] if isinstance(e, bmesh.types.BMFace)][0]
    bmesh.ops.translate(bm, verts=top.verts, vec=(0, 0, z1 - z0))
    inset = bmesh.ops.inset_region(bm, faces=[top], thickness=0.24, depth=0)
    ext2 = bmesh.ops.extrude_face_region(bm, geom=[top])
    inner = [e for e in ext2["geom"] if isinstance(e, bmesh.types.BMFace)][0]
    bmesh.ops.translate(bm, verts=inner.verts, vec=(0, 0, -0.95))
    bmesh.ops.delete(bm, geom=[top], context="FACES")
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    body = L.new_object("Sleigh_Body", bm, lacquer, smooth=False)
    body.data.materials.append(velvet)
    body.data.materials.append(gold)
    for poly in body.data.polygons:
        cz = poly.center.z
        if poly.normal.z > 0.9 and cz > z1 - 0.05:
            poly.material_index = 2  # the gold rim
        elif cz < z1 - 0.1 and poly.normal.z > 0.5:
            poly.material_index = 1  # the floor of the tub
        elif cz < z1 - 0.1 and abs(poly.normal.z) < 0.5:
            # inner walls face inwards; outer walls face out
            c = poly.center
            inside = abs(c.y) < hw - 0.12 and c.x > x0 + 0.12 and (c.x < x1 - nose or math.hypot((c.x - (x1 - nose)) / nose, c.y / hw) < 0.9)
            poly.material_index = 1 if inside else 0
    S.bevel(body, 0.05, segments=2)
    # a gold band low round the outside
    for side in (-1, 1):
        _box(f"Sleigh_Band_{side}", (x1 - nose - x0 - 0.5, 0.05, 0.14), (0.5 * (x0 + x1 - nose) + 0.1, side * (hw + 0.02), z0 + 0.45), gold, bevel=0.02)
    # runners: gold rails under each side that curl up round the nose
    for side in (-1, 1):
        y = side * (hw + 0.2)
        cu = bpy.data.curves.new(f"Sleigh_Runner_{side}", "CURVE")
        cu.dimensions = "3D"
        cu.bevel_depth = 0.11
        cu.bevel_resolution = 4
        sp = cu.splines.new("NURBS")
        ctrl = [(-3.75, y, 0.12), (-2.0, y, 0.12), (1.5, y, 0.12), (3.2, y, 0.14), (4.05, y, 0.6), (4.15, y, 1.35), (3.75, y, 1.75), (3.45, y, 1.45), (3.6, y, 1.2)]
        sp.points.add(len(ctrl) - 1)
        for pnt, c in zip(sp.points, ctrl):
            pnt.co = (*c, 1)
        sp.order_u = 3
        sp.use_endpoint_u = True
        sp.resolution_u = 16
        ob = bpy.data.objects.new(f"Sleigh_Runner_{side}", cu)
        bpy.context.scene.collection.objects.link(ob)
        ob.data.materials.append(gold)
        for k, x in enumerate((-2.7, -0.4, 1.9)):
            bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.07, depth=0.5, location=(x, side * (hw + 0.1), 0.35))
            st = _active()
            st.name = f"Sleigh_Strut_{side}_{k}"
            st.rotation_euler = (side * math.radians(-18), 0, 0)
            st.data.materials.append(gold)
    # what's inside: a sack at the back, presents everywhere else
    floor = z1 - 0.95
    _snow_pile("Sleigh_Snow_Back", (x0 + 0.35, 1.25, z1 + 0.02), 0.45, 0.35, 0.12, 5)
    _snow_pile("Sleigh_Snow_Nose", (x1 - 0.55, -0.9, z1 + 0.02), 0.35, 0.3, 0.1, 6)
    if empty:
        # torn paper and a loose ribbon on the velvet
        rng = random.Random("sleigh-empty")
        for k in range(7):
            pc = ("#2f7a4a", "#c0263a", "#2c4fa8", "#e2b33c", "#7b3fb0")[k % 5]
            m = S.mat_paint(f"M_Sleigh_Scrap_{k}", pc, rough=0.5, coat=0.2)
            _box(f"Sleigh_Scrap_{k}", (rng.uniform(0.3, 0.6), rng.uniform(0.2, 0.45), 0.03),
                 (rng.uniform(-2.6, 2.2), rng.uniform(-1.1, 1.1), floor + 0.02), m, rot_z=rng.uniform(0, math.pi))
        return
    sack = S.mat_paint("M_Sleigh_Sack", "#8e6a46", rough=0.95)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=1, location=(-2.35, 0.25, floor + 0.55))
    sk = _active()
    sk.name = "Sleigh_Sack"
    sk.scale = (0.95, 1.2, 0.75)
    tex = bpy.data.textures.get("T_Sack") or bpy.data.textures.new("T_Sack", "CLOUDS")
    tex.noise_scale = 0.35
    d = sk.modifiers.new("Folds", "DISPLACE")
    d.texture = tex
    d.strength = 0.12
    sk.data.materials.append(sack)
    S.shade_smooth(sk)
    bpy.ops.mesh.primitive_torus_add(major_radius=0.26, minor_radius=0.07, location=(-2.55, 0.05, floor + 1.25))
    _active().name = "Sleigh_SackTie"
    _active().data.materials.append(S.mat_paint("M_Sleigh_Cord", "#d6b35f", rough=0.6))
    bpy.ops.mesh.primitive_cone_add(vertices=16, radius1=0.38, radius2=0.12, depth=0.35, location=(-2.6, 0.02, floor + 1.4))
    _active().name = "Sleigh_SackMouth"
    _active().data.materials.append(sack)
    rng = random.Random("sleigh")
    papers = [("#2f7a4a", "#e9c46a"), ("#e8e2d6", "#c0263a"), ("#2c4fa8", "#e9edf2"), ("#e2b33c", "#b3263e"),
              ("#7b3fb0", "#e9c46a"), ("#c0263a", "#2f7a4a"), ("#1f6b6b", "#f2e3c2"), ("#d8d8e2", "#2c4fa8"), ("#b3263e", "#e9c46a")]
    spots = [(-1.05, 0.85, 1.0, 0.9, 0.8), (-0.95, -0.7, 1.1, 1.0, 0.9), (0.15, 0.95, 0.85, 0.8, 0.7), (0.25, -0.05, 1.0, 1.05, 1.0),
             (0.3, -1.0, 0.8, 0.7, 0.6), (1.35, 0.7, 0.9, 0.85, 0.75), (1.4, -0.55, 0.95, 0.95, 0.85), (2.35, 0.1, 0.8, 0.8, 0.7), (-1.9, -1.05, 0.7, 0.6, 0.6)]
    for k, ((x, y, w, dd, h), (pc, rc)) in enumerate(zip(spots, papers)):
        paper = S.mat_paint(f"M_Sleigh_Paper_{k}", pc, rough=0.42, coat=0.35)
        ribbon = S.mat_paint(f"M_Sleigh_Ribbon_{k}", rc, rough=0.32, coat=0.5)
        _present(f"Sleigh_Gift_{k}", (x, y, floor), w, dd, h, paper, ribbon, rot=rng.uniform(-0.35, 0.35))
    # a couple stacked on top
    for k, (x, y, w, h, base) in enumerate(((0.3, 0.0, 0.62, 0.5, 1.0), (-1.0, -0.65, 0.55, 0.45, 0.9))):
        paper = S.mat_paint(f"M_Sleigh_PaperTop_{k}", ("#c0263a", "#e9c46a")[k], rough=0.42, coat=0.35)
        ribbon = S.mat_paint(f"M_Sleigh_RibbonTop_{k}", ("#e9edf2", "#2f7a4a")[k], rough=0.32, coat=0.5)
        _present(f"Sleigh_GiftTop_{k}", (x, y, floor + base), w, w, h, paper, ribbon, rot=rng.uniform(-0.6, 0.6))
    # snow on one of the lids
    _snow_pile("Sleigh_Snow_Gift", (1.4, -0.55, floor + 0.88), 0.3, 0.25, 0.08, 7)


def _flame_material(name, color, strength):
    bpy, S = _bpy()
    return S.mat_paint(name, color, rough=0.9, emit=strength, emit_color=color)


def campfire():
    """A ring of stones round a small fire: logs leaning together over glowing
    embers, charred where they burn, flames licking up between them."""
    bpy, S = _bpy()
    import lib3d as L

    rng = random.Random("campfire")
    stone = S.mat_paint("M_Fire_Stone", "#7a7f88", rough=0.85)
    soot = S.mat_paint("M_Fire_StoneSoot", "#3d3c3e", rough=0.9)
    ring_r = 1.18
    for k in range(11):
        a = k * math.tau / 11 + rng.uniform(-0.08, 0.08)
        r = L.rock(f"Fire_Stone_{k}", stone, rng.uniform(0.3, 0.36), rng.uniform(0.22, 0.3), rng, subdiv=2, rough=0.18)
        r.location = (math.cos(a) * ring_r, math.sin(a) * ring_r, 0.0)
        r.data.materials.append(soot)
        # the side facing the fire is blackened
        for poly in r.data.polygons:
            n = poly.normal
            if n.x * -math.cos(a) + n.y * -math.sin(a) > 0.35:
                poly.material_index = 1
    # ash bed
    ash = S.mat_paint("M_Fire_Ash", "#4a4440", rough=0.95)
    nt, nodes, links = _nodes(ash)
    noise = nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 9.0
    links.new(_mix_color(nt, noise.outputs["Fac"], "#2b2726", "#8d857c"), nodes["Principled BSDF"].inputs["Base Color"])
    bpy.ops.mesh.primitive_cylinder_add(vertices=40, radius=0.98, depth=0.06, location=(0, 0, 0.03))
    _active().name = "Fire_Ash"
    _active().data.materials.append(ash)
    # embers
    ember = _flame_material("M_Fire_Ember", "#ff6a1f", 7.0)
    for k in range(26):
        a = rng.uniform(0, math.tau)
        d = math.sqrt(rng.uniform(0, 1)) * 0.75
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=rng.uniform(0.05, 0.11), location=(math.cos(a) * d, math.sin(a) * d, 0.07))
        _active().name = f"Fire_Ember_{k}"
        _active().data.materials.append(ember)
    # logs leaning together; their inner ends charred and glowing in the cracks
    bark = _wood("M_Fire_Bark", "#6e4a2e", "#3e2716", grain_scale=5.0)
    char = S.mat_paint("M_Fire_Char", "#1d1918", rough=0.85)
    nt, nodes, links = _nodes(char)
    vor = nodes.new("ShaderNodeTexVoronoi")
    vor.feature = "DISTANCE_TO_EDGE"
    vor.inputs["Scale"].default_value = 7.0
    crack = nodes.new("ShaderNodeMapRange")
    crack.inputs["From Min"].default_value = 0.0
    crack.inputs["From Max"].default_value = 0.06
    crack.inputs["To Min"].default_value = 9.0
    crack.inputs["To Max"].default_value = 0.0
    links.new(vor.outputs["Distance"], crack.inputs["Value"])
    b = nodes["Principled BSDF"]
    b.inputs["Emission Color"].default_value = (*S.rgb("#ff5a14"), 1)
    links.new(crack.outputs["Result"], b.inputs["Emission Strength"])
    for k in range(5):
        a = k * math.tau / 5 + rng.uniform(-0.2, 0.2) + 0.3
        length = 1.45
        bpy.ops.mesh.primitive_cylinder_add(vertices=14, radius=rng.uniform(0.13, 0.17), depth=length)
        lg = _active()
        lg.name = f"Fire_Log_{k}"
        lg.data.materials.append(bark)
        lg.data.materials.append(char)
        for poly in lg.data.polygons:
            if poly.center.z > length * 0.05:  # the end that points into the fire
                poly.material_index = 1
        tilt = math.radians(62)
        mid = 0.55
        lg.rotation_euler = (0, -tilt, a)
        lg.location = (math.cos(a) * mid, math.sin(a) * mid, 0.42)
    # flames: a few glowing tongues, orange outside and yellow at the heart
    outer = _flame_material("M_Fire_FlameOuter", "#ff7a26", 9.0)
    core = _flame_material("M_Fire_FlameCore", "#ffd36b", 14.0)
    for k, (dx, dy, r, h) in enumerate(((0.0, 0.0, 0.36, 1.05), (0.22, 0.12, 0.22, 0.7), (-0.2, 0.15, 0.2, 0.65), (0.05, -0.24, 0.22, 0.7))):
        bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=r, radius2=0.0, depth=h, location=(dx, dy, 0.1 + h / 2))
        f = _active()
        f.name = f"Fire_Flame_{k}"
        f.data.materials.append(outer)
        f.visible_shadow = False
        S.shade_smooth(f)
        bpy.ops.mesh.primitive_cone_add(vertices=20, radius1=r * 0.55, radius2=0.0, depth=h * 1.08, location=(dx, dy, 0.1 + h * 0.54))
        c = _active()
        c.name = f"Fire_FlameCore_{k}"
        c.data.materials.append(core)
        c.visible_shadow = False
        S.shade_smooth(c)
    # the fire lights the stones from inside
    light = bpy.data.lights.new("Fire_Light", "POINT")
    light.energy = 45
    light.color = (1.0, 0.55, 0.25)
    light.shadow_soft_size = 0.35
    # no shadows from the fire: the stones would throw a ring of shade on the
    # ground all round, which the shadow catcher keeps as a grey disk
    light.use_shadow = False
    if hasattr(light, "cycles") and hasattr(light.cycles, "cast_shadow"):
        light.cycles.cast_shadow = False
    lo = bpy.data.objects.new("Fire_Light", light)
    lo.location = (0, 0, 0.75)
    bpy.context.scene.collection.objects.link(lo)
    # a little snow on the far side of a few stones
    for k in (2, 6, 9):
        a = k * math.tau / 11
        _snow_pile(f"Fire_Snow_{k}", (math.cos(a) * (ring_r + 0.2), math.sin(a) * (ring_r + 0.2), 0.12), 0.22, 0.16, 0.08, k)


def chest():
    """A pirate's treasure chest: plank body and a domed lid, iron straps, brass
    corners and lock, and the skull and crossbones on the lid that marks treasure."""
    bpy, S = _bpy()
    import bmesh

    import lib3d as L

    plank = _wood("M_Chest_Plank", "#9a5a2a", "#5e3315", grain_scale=2.6)
    iron = S.mat_metal("M_Chest_Iron", "#3b3d44", rough=0.5)
    brass = S.mat_metal("M_Chest_Brass", "#e1ad3f", rough=0.28)
    bone = S.mat_paint("M_Chest_Bone", "#efe7d4", rough=0.55)
    socket = S.mat_paint("M_Chest_Socket", "#1b1512", rough=0.8)
    L_, W, H = 4.3, 3.0, 1.35
    _box("Chest_Body", (L_, W, H), (0, 0, H / 2), plank, bevel=0.05)
    # domed lid: half a cylinder along x
    dome = 0.75
    def half_cyl(name, length, radius, height, x, mat):
        bm = bmesh.new()
        bmesh.ops.create_cone(bm, cap_ends=True, segments=40, radius1=radius, radius2=radius, depth=length)
        bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=__import__("mathutils").Matrix.Rotation(math.pi / 2, 3, "Y"))
        for v in bm.verts:
            if v.co.z < 0:
                v.co.z = 0
            v.co.z *= height / radius
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        o = L.new_object(name, bm, mat, smooth=True)
        o.location = (x, 0, H)
        return o
    lid = half_cyl("Chest_Lid", L_ - 0.02, W / 2, dome, 0, plank)
    S.bevel(lid, 0.03)
    for k, x in enumerate((-1.95, -1.15, 1.15, 1.95)):
        st = half_cyl(f"Chest_Strap_{k}", 0.24, W / 2 + 0.035, dome + 0.035, x, iron)
        _box(f"Chest_StrapSide_{k}_a", (0.24, 0.05, H), (x, W / 2 + 0.02, H / 2), iron)
        _box(f"Chest_StrapSide_{k}_b", (0.24, 0.05, H), (x, -W / 2 - 0.02, H / 2), iron)
        for j, y in enumerate((-1.2, -0.55, 0.55, 1.2)):
            z = H + dome * math.sqrt(max(0.0, 1 - (y / (W / 2)) ** 2)) + 0.04
            bpy.ops.mesh.primitive_uv_sphere_add(segments=10, ring_count=5, radius=0.06, location=(x, y, z))
            _active().name = f"Chest_Rivet_{k}_{j}"
            _active().data.materials.append(brass)
    # brass corners and lock
    for sx in (-1, 1):
        for sy in (-1, 1):
            _box(f"Chest_Corner_{sx}{sy}", (0.42, 0.42, H + 0.06), (sx * (L_ / 2 - 0.19), sy * (W / 2 - 0.19), (H + 0.06) / 2), brass, bevel=0.04)
    _box("Chest_Lock", (0.55, 0.16, 0.6), (0, -W / 2 - 0.05, H - 0.05), brass, bevel=0.04)
    _box("Chest_Keyhole", (0.09, 0.05, 0.2), (0, -W / 2 - 0.14, H - 0.1), socket)
    # skull and crossbones on top of the lid
    top = H + dome
    for k, a in enumerate((35, -35)):
        ang = math.radians(a)
        bpy.ops.mesh.primitive_cylinder_add(vertices=12, radius=0.09, depth=1.35, location=(0, 0, top + 0.03))
        bn = _active()
        bn.name = f"Chest_Bone_{k}"
        bn.rotation_euler = (0, math.pi / 2, ang)
        bn.data.materials.append(bone)
        for e in (-1, 1):
            for side in (-1, 1):
                px = math.cos(ang) * 0.68 * e - math.sin(ang) * 0.07 * side
                py = math.sin(ang) * 0.68 * e + math.cos(ang) * 0.07 * side
                bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.11, location=(px, py, top + 0.03))
                _active().name = f"Chest_BoneEnd_{k}_{e}_{side}"
                _active().data.materials.append(bone)
    bpy.ops.mesh.primitive_uv_sphere_add(segments=28, ring_count=14, radius=1, location=(0, 0.06, top + 0.06))
    sk = _active()
    sk.name = "Chest_Skull"
    sk.scale = (0.38, 0.36, 0.14)
    sk.data.materials.append(bone)
    S.shade_smooth(sk)
    _box("Chest_Jaw", (0.36, 0.2, 0.12), (0, -0.28, top + 0.05), bone, bevel=0.05)
    for x in (-0.14, 0.14):
        bpy.ops.mesh.primitive_cylinder_add(vertices=16, radius=0.085, depth=0.02, location=(x, 0.1, top + 0.2))
        _active().name = f"Chest_Eye_{x:+.2f}"
        _active().data.materials.append(socket)
    _box("Chest_Nose", (0.07, 0.08, 0.02), (0, -0.07, top + 0.2), socket)
    for k, x in enumerate((-0.12, -0.04, 0.04, 0.12)):
        _box(f"Chest_Tooth_{k}", (0.025, 0.12, 0.02), (x, -0.29, top + 0.115), socket)
    _snow_pile("Chest_Snow_L", (-1.65, 0.55, H + 0.55), 0.38, 0.4, 0.11, 8)
    _snow_pile("Chest_Snow_R", (1.6, -0.35, H + 0.6), 0.3, 0.3, 0.09, 9)


# ------------------------------------------------------------------ the Legendary Drop


def crate_legendary(opened=False):
    """The Legendary Drop: a crate fit for the best loot in the match. Violet lacquer
    in a gold frame, gold straps crossing the lid, a cut gem on each corner and a big
    glowing prism in the middle. Opened, the lid is gone and gold light pours out."""
    bpy, S = _bpy()
    lacquer = S.mat_paint("M_Legend_Lacquer", "#2b1458", rough=0.28, coat=0.8)
    lacquer_dark = S.mat_paint("M_Legend_LacquerDark", "#1d0d3d", rough=0.32, coat=0.6)
    # gold as polished paint with a faint glow: true metal turns olive under the grey sky
    gold = S.mat_paint("M_Legend_Gold", "#ffc93c", rough=0.25, metal=0.35, coat=0.6, emit=0.35, emit_color="#ffb52e")
    gold_dark = S.mat_paint("M_Legend_GoldDark", "#e0a12a", rough=0.3, metal=0.35, coat=0.4, emit=0.15, emit_color="#ffb52e")
    gem = S.mat_gem("M_Legend_Gem", "#7ff6ff", glow=1.2)
    prism = S.mat_gem("M_Legend_Prism", "#b066ff", glow=1.3)
    s, h, t = 4.7, 1.7, 0.36
    if not opened:
        _box("Legend_Body", (s - 0.1, s - 0.1, h), (0, 0, h / 2), lacquer, bevel=0.05)
        # an inset lid panel, a shade darker, so the frame reads from above
        _box("Legend_Lid", (s - 0.9, s - 0.9, 0.06), (0, 0, h + 0.03), lacquer_dark, bevel=0.02)
        # gold straps crossing the lid, corner to corner
        for k, ang in enumerate((45, -45)):
            _box(f"Legend_Strap_{k}", (s * 1.22, 0.36, 0.1), (0, 0, h + 0.07), gold, bevel=0.03, rot_z=math.radians(ang))
    else:
        # the open crate: walls, a velvet floor and the glow of the loot
        _box("Legend_Floor", (s - 0.1, s - 0.1, 0.4), (0, 0, 0.2), lacquer, bevel=0.04)
        for i, (x, y, sx, sy) in enumerate(((0, s / 2 - t / 2, s, t), (0, -s / 2 + t / 2, s, t), (s / 2 - t / 2, 0, t, s - 2 * t), (-s / 2 + t / 2, 0, t, s - 2 * t))):
            _box(f"Legend_Wall_{i}", (sx, sy, h), (x, y, h / 2), lacquer, bevel=0.04)
        velvet = S.mat_paint("M_Legend_Velvet", "#4a1038", rough=0.95)
        _box("Legend_Velvet", (s - 2 * t, s - 2 * t, 0.05), (0, 0, 0.43), velvet)
        glow = S.mat_paint("M_Legend_Glow", "#ffd36a", rough=0.5, emit=1.6, emit_color="#ffc94a")
        bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=16, radius=0.75, location=(0, 0, 0.5))
        o = _active()
        o.name = "Legend_GlowCore"
        o.scale = (1.05, 1.05, 0.3)
        o.data.materials.append(glow)
        S.shade_smooth(o)
        # straps left lying in the crate
        for k, ang in enumerate((20, -35)):
            _box(f"Legend_LooseStrap_{k}", (2.6, 0.3, 0.06), (0.2 * (k * 2 - 1), 0.1, 0.5), gold_dark, bevel=0.02, rot_z=math.radians(ang))
    # the gold frame: rims round the top and bottom, posts on the corners
    for z in ((h + 0.02) if not opened else h + 0.02, 0.17):
        for i, (x, y, sx, sy) in enumerate(((0, s / 2, s + 0.1, t), (0, -s / 2, s + 0.1, t), (s / 2, 0, t, s + 0.1), (-s / 2, 0, t, s + 0.1))):
            _box(f"Legend_Rim_{z:.2f}_{i}", (sx, sy, 0.3), (x, y, z), gold, bevel=0.06)
    for sx in (-1, 1):
        for sy in (-1, 1):
            cx, cy = sx * s / 2, sy * s / 2
            _box(f"Legend_Post_{sx}{sy}", (0.5, 0.5, h + 0.25), (cx, cy, (h + 0.25) / 2), gold_dark, bevel=0.08)
            # a cut gem on each corner
            bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.26, radius2=0.0, depth=0.36, location=(cx, cy, h + 0.42))
            o = _active()
            o.name = f"Legend_CornerGem_{sx}{sy}"
            o.data.materials.append(gem)
    if not opened:
        # the prism: a gold plate, a six-sided gem and its pointed crown
        bpy.ops.mesh.primitive_cylinder_add(vertices=48, radius=1.05, depth=0.16, location=(0, 0, h + 0.16))
        o = _active()
        o.name = "Legend_Plate"
        o.data.materials.append(gold)
        bpy.ops.mesh.primitive_cylinder_add(vertices=6, radius=0.72, depth=0.5, location=(0, 0, h + 0.48))
        o = _active()
        o.name = "Legend_PrismBody"
        o.data.materials.append(prism)
        bpy.ops.mesh.primitive_cone_add(vertices=6, radius1=0.72, radius2=0.0, depth=0.6, location=(0, 0, h + 1.03))
        o = _active()
        o.name = "Legend_PrismCrown"
        o.data.materials.append(prism)
        # small gems set into the plate between the straps
        for k in range(4):
            a = math.radians(90 * k)
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=0.14, location=(math.cos(a) * 0.88, math.sin(a) * 0.88, h + 0.26))
            o = _active()
            o.name = f"Legend_PlateGem_{k}"
            o.data.materials.append(gem)


STOCK_ASSETS = {
    "peppermint-barrel": (peppermint_barrel, 9, [0, 1.3, 99], 32),
    "steel-drum": (steel_drum, 9, [0, 1.4, 99], 32),
    "crate-wood": (crate_wood, 11, [0, 1.6, 99], 32),
    "crate-strong": (crate_strong, 11, [0, 1.6, 99], 32),
    "crate-ammo": (crate_ammo, 8, [0, 1.1, 99], 32),
    "crate-snowball": (crate_snowball, 8, [0, 1.1, 99], 32),
    "gift-blue": (gift_blue, 12, [0, 1.6, 99], 32),
    "silo": (silo, 34, [0, 99], 32),
    "hedgehog": (hedgehog, 10, [0, 1.4, 99], 32),
    "stump": (stump, 6, [0, 99], 32),
    "rock-rubble": (rock_rubble, 5, [0, 99], 32),
    "shrub-rubble": (shrub_rubble, 5, [0, 99], 32),
    "sleigh": (sleigh, 10, [0, 1.3, 99], 32),
    "sleigh-empty": (lambda: sleigh(empty=True), 10, [0, 99], 32),
    "campfire": (campfire, 4.5, [0, 99], 32),
    "chest": (chest, 6, [0, 1.3, 99], 32),
    "crate-legendary": (crate_legendary, 12, [0, 1.3, 99], 32),
    "crate-legendary-open": (lambda: crate_legendary(opened=True), 12, [0, 99], 32),
}
