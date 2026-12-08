"""
The Heart Geode: the landmark in the middle of Prismfall, rebuilt in Blender.

What it has to do in the game (shared/defs/mapObjects/buildings/prismfallBuildingDefs.ts):
- three entrances at 45, 135 and 270 degrees, 12 degrees of opening on each
  side, between broken shell walls from radius 20 to 28 (collision columns at
  radius 21.8 and 26.2);
- a raised core platform (radius 6.7) with the crystal spire on it;
- open floor between the walls, so routes through the chamber read at a glance.

How it reads from above:
- outer walls: dark, chipped charcoal stone with snow on the tops;
- an exposed amethyst band along the inside of every wall, with a few big
  crystal teeth pointing in toward the core;
- a calm violet stone floor, split by fissures that run out from the core,
  dark grooves with light deep inside, brightest by the core;
- the cyan core well, the brightest thing on the map;
- brass lanterns at each entrance, so all three openings stand out.

The floor cracks are made here once and used twice: as glowing grooves in the
render, and as the four animated glow overlays the game draws over the floor
(img/map/prismfall-heart-cracks-1..4.svg, a light that travels outward):

    python3 client/art/prismfall3d/heart.py      # writes the four crack SVGs
"""

import math
import os
import random

HERE = os.path.dirname(os.path.abspath(__file__))
EXITS = [45, 135, 270]
GAP = 12
WALL_IN, WALL_OUT = 20.0, 28.0
DAIS_R = 7.4
CRACK_BANDS = [7.0, 10.2, 13.4, 16.6, 19.8]


# ---------------------------------------------------------------- cracks (no Blender needed)


def crack_paths(seed=11):
    """Fissures running out from the core platform.

    Each is a list of (x, y, width) points in game units. They wander gently,
    with a fine roughness (split stone, not lightning), and taper from the
    core out to hairlines. Side branches start narrower than their parent.
    """
    rng = random.Random(seed)
    paths = []

    def grow(a, r, r_end, w0, depth, d=0.0, dv=0.0):
        r0 = r
        pts = []
        while True:
            t = min(1.0, (r - r0) / max(r_end - r0, 1e-6))
            w = w0 * (1 - t) ** 0.85 + 0.015
            ang = a + (d + rng.uniform(-0.06, 0.06)) / r
            pts.append((r * math.cos(ang), r * math.sin(ang), w))
            if r >= r_end:
                break
            if depth < 1 and t < 0.7 and rng.random() < 0.055:
                side = rng.choice((-1, 1))
                grow(ang, r, r + rng.uniform(2.5, 5.0), w * 0.6, depth + 1, 0.0, side * rng.uniform(0.16, 0.26))
            r = min(r_end, r + rng.uniform(0.38, 0.55))
            dv = dv * 0.86 + rng.uniform(-0.07, 0.07)
            d += dv
        paths.append(pts)

    for k in range(8):
        a = k / 8 * math.tau + rng.uniform(-0.15, 0.15)
        grow(a, DAIS_R - 0.2, rng.uniform(14.5, 19.4), rng.uniform(0.2, 0.28), 0)
    return paths


def crack_segments():
    """Every fissure segment, its two widths and the radial band (0..3) it belongs to."""
    out = []
    for pts in crack_paths():
        for (x0, y0, w0), (x1, y1, w1) in zip(pts, pts[1:]):
            r = math.hypot((x0 + x1) / 2, (y0 + y1) / 2)
            band = max(0, min(3, next((i for i in range(4) if r < CRACK_BANDS[i + 1]), 3)))
            out.append(((x0, y0), (x1, y1), (w0 + w1) / 2, band))
    return out


def write_crack_svgs():
    size, ppu = 576.0, 8.0  # drawn at scale 2 in the game: 72 units across
    bands = [[] for _ in range(4)]
    for (x0, y0), (x1, y1), w, band in crack_segments():
        sx0, sy0 = size / 2 + x0 * ppu, size / 2 - y0 * ppu
        sx1, sy1 = size / 2 + x1 * ppu, size / 2 - y1 * ppu
        # a soft spill of light and a thin bright line, both as wide as the fissure
        for width, extra in ((max(1.5, w * ppu * 3.2), ' opacity=".3"'), (max(0.6, w * ppu * 0.9), "")):
            bands[band].append(
                f'<line x1="{sx0:.1f}" y1="{sy0:.1f}" x2="{sx1:.1f}" y2="{sy1:.1f}" stroke="#fff" '
                f'stroke-width="{width:.2f}"{extra} stroke-linecap="round"/>'
            )
    out_dir = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "map"))
    for i, lines in enumerate(bands):
        path = os.path.join(out_dir, f"prismfall-heart-cracks-{i + 1}.svg")
        with open(path, "w") as f:
            f.write(f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="0 0 {size} {size}">')
            f.write("".join(lines))
            f.write("</svg>\n")
        print("wrote", os.path.relpath(path, os.path.join(HERE, "..", "..")))


FISSURE_W_MAX = 0.3


def fissure_materials(S):
    """The fissure look: a dark soft-edged groove, a faint spill of light on the
    stone, and a line of light deep inside. Brightness follows the width, so
    the light is strongest by the core and dies out at the hairline tips."""
    import bpy

    def new(name):
        mat = bpy.data.materials.new(name)
        mat.use_nodes = True
        nt = mat.node_tree
        for n in list(nt.nodes):
            nt.nodes.remove(n)
        return mat, nt, nt.nodes.new("ShaderNodeOutputMaterial")

    def attr(nt, name):
        a = nt.nodes.new("ShaderNodeAttribute")
        a.attribute_type = "GEOMETRY"
        a.attribute_name = name
        return a.outputs["Fac"]

    def op(nt, kind, a, b=None, clamp=False):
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

    def centre(nt, power):
        """1 along the middle of the ribbon, 0 at its edges."""
        edge = op(nt, "ABSOLUTE", attr(nt, "fissure_across"))
        return op(nt, "POWER", op(nt, "SUBTRACT", 1.0, edge, clamp=True), power)

    def width_k(nt, power):
        k = op(nt, "MINIMUM", op(nt, "DIVIDE", attr(nt, "fissure_width"), FISSURE_W_MAX), 1.0)
        return op(nt, "POWER", k, power)

    groove, nt, out = new("M_Fissure_Groove")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (*S.rgb("#1a1330"), 1)
    bsdf.inputs["Roughness"].default_value = 0.95
    clear = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(op(nt, "MULTIPLY", centre(nt, 0.8), 0.9), mix.inputs["Fac"])
    nt.links.new(clear.outputs[0], mix.inputs[1])
    nt.links.new(bsdf.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    groove.diffuse_color = (*S.rgb("#1a1330"), 1)

    def glow(name, lo, hi, peak, across_power, width_power):
        mat, nt, out = new(name)
        em = nt.nodes.new("ShaderNodeEmission")
        ramp = nt.nodes.new("ShaderNodeValToRGB")
        ramp.color_ramp.elements[0].color = (*S.rgb(lo), 1)
        ramp.color_ramp.elements[1].color = (*S.rgb(hi), 1)
        k = width_k(nt, width_power)
        nt.links.new(k, ramp.inputs["Fac"])
        nt.links.new(ramp.outputs["Color"], em.inputs["Color"])
        nt.links.new(op(nt, "MULTIPLY", op(nt, "MULTIPLY", k, centre(nt, across_power)), peak), em.inputs["Strength"])
        clear = nt.nodes.new("ShaderNodeBsdfTransparent")
        add = nt.nodes.new("ShaderNodeAddShader")
        nt.links.new(clear.outputs[0], add.inputs[0])
        nt.links.new(em.outputs[0], add.inputs[1])
        nt.links.new(add.outputs[0], out.inputs["Surface"])
        mat.diffuse_color = (*S.rgb(hi), 1)
        return mat

    spill = glow("M_Fissure_Spill", "#3d3590", "#4fb8e6", 0.32, 2.4, 1.0)
    light = glow("M_Fissure_Light", "#5f6fd8", "#a2f4ff", 1.5, 1.5, 0.75)
    return groove, spill, light


def fissure_ribbon(name, widen, z, mat):
    """One flat strip per fissure, `widen` times as wide as the fissure, with
    per-point attributes for the materials (width, and -1..1 across)."""
    import bpy

    verts, faces, widths, across = [], [], [], []
    for pts in crack_paths():
        base = len(verts)
        n = len(pts)
        for i, (x, y, w) in enumerate(pts):
            xa, ya = pts[max(i - 1, 0)][:2]
            xb, yb = pts[min(i + 1, n - 1)][:2]
            ln = math.hypot(xb - xa, yb - ya) or 1.0
            nx, ny = -(yb - ya) / ln, (xb - xa) / ln
            half = w * widen / 2
            verts += [(x + nx * half, y + ny * half, z), (x - nx * half, y - ny * half, z)]
            widths += [w, w]
            across += [-1.0, 1.0]
            if i:
                k = base + 2 * i
                faces.append((k - 2, k - 1, k + 1, k))
    me = bpy.data.meshes.new(name)
    me.from_pydata(verts, [], faces)
    me.update()
    for attr_name, values in (("fissure_width", widths), ("fissure_across", across)):
        a = me.attributes.new(attr_name, "FLOAT", "POINT")
        a.data.foreach_set("value", values)
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    o.data.materials.append(mat)
    return o


# ---------------------------------------------------------------- Blender


def heart_floor():
    import bmesh
    import bpy
    from mathutils import Vector

    import style as S

    rng = random.Random("heart-geode")

    def obj_from_bm(name, bm, mats):
        me = bpy.data.meshes.new(name)
        bm.to_mesh(me)
        bm.free()
        o = bpy.data.objects.new(name, me)
        bpy.context.scene.collection.objects.link(o)
        for m in mats:
            o.data.materials.append(m)
        return o

    # ---- materials
    stone = S.mat_paint("M_Geode_OuterStone", "charcoal", rough=0.82)
    stone_dark = S.mat_paint("M_Geode_StoneDark", "charcoal_dark", rough=0.9)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)
    band = S.mat_gem("M_Geode_AmethystBand", "amethyst", glow=0.35, rough=0.12)
    tooth_dark = S.mat_flat("M_Tooth_Dark", "amethyst_dark")
    tooth_sat = S.mat_flat("M_Tooth_Saturated", "amethyst")
    tooth_cut = S.mat_flat("M_Tooth_Cut", "amethyst_light", 1.15)
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    dais = S.mat_paint("M_Dais_Stone", "#7d7199", rough=0.6, coat=0.2)
    dais_dark = S.mat_paint("M_Dais_Inner", "#2a2140", rough=0.5)
    core_glow = core_gradient_material(S)
    core_rim = S.mat_paint("M_Core_Rim", "cyan", rough=0.2, emit=2.2)
    core_gem = S.mat_gem("M_Core_Crystal", "#5fdcf7", glow=1.1)
    stone_top = S.mat_paint("M_Geode_StoneTop", "#3a3f48", rough=0.8)
    lamp_glass = S.mat_paint("M_Lantern_Glass", "#ffc861", emit=2.6, emit_color="#ffbf55")
    post = S.mat_paint("M_Lantern_Post", "charcoal", rough=0.7)

    # floor: calm violet stone in big slabs with faint seams
    floor = bpy.data.materials.new("M_Geode_Floor")
    floor.use_nodes = True
    nt = floor.node_tree
    b = nt.nodes["Principled BSDF"]
    b.inputs["Roughness"].default_value = 0.55
    vor = nt.nodes.new("ShaderNodeTexVoronoi")
    vor.inputs["Scale"].default_value = 0.11
    coord = nt.nodes.new("ShaderNodeTexCoord")
    nt.links.new(coord.outputs["Object"], vor.inputs["Vector"])
    slab = nt.nodes.new("ShaderNodeValToRGB")
    slab.color_ramp.elements[0].color = (*S.rgb("#46386c"), 1)
    slab.color_ramp.elements[1].color = (*S.rgb("#56467f"), 1)
    nt.links.new(vor.outputs["Color"], slab.inputs["Fac"])
    edge = nt.nodes.new("ShaderNodeTexVoronoi")
    edge.feature = "DISTANCE_TO_EDGE"
    edge.inputs["Scale"].default_value = 0.11
    nt.links.new(coord.outputs["Object"], edge.inputs["Vector"])
    seam = nt.nodes.new("ShaderNodeMapRange")
    seam.inputs["From Min"].default_value = 0.0
    seam.inputs["From Max"].default_value = 0.025
    seam.inputs["To Min"].default_value = 0.55
    seam.inputs["To Max"].default_value = 1.0
    nt.links.new(edge.outputs["Distance"], seam.inputs["Value"])
    mul = nt.nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MULTIPLY"
    mul.inputs["Factor"].default_value = 1.0
    nt.links.new(slab.outputs["Color"], mul.inputs[6])
    comb = nt.nodes.new("ShaderNodeCombineColor")
    for ch in ("Red", "Green", "Blue"):
        nt.links.new(seam.outputs["Result"], comb.inputs[ch])
    nt.links.new(comb.outputs["Color"], mul.inputs[7])
    nt.links.new(mul.outputs[2], b.inputs["Base Color"])
    floor.diffuse_color = (*S.rgb("#4e3f76"), 1)

    # ---- chamber floor
    bpy.ops.mesh.primitive_cylinder_add(vertices=180, radius=WALL_IN + 1.2, depth=0.2, location=(0, 0, -0.1))
    f = bpy.context.active_object
    f.name = "Geode_Floor"
    f.data.materials.append(floor)

    # ---- fissures (the same paths as the animated overlay): dark groove,
    # a faint spill of light on the stone, and the light inside
    groove, spill, light = fissure_materials(S)
    fissure_ribbon("Geode_Fissure_Groove", 2.4, 0.004, groove)
    fissure_ribbon("Geode_Fissure_Spill", 5.5, 0.006, spill)
    fissure_ribbon("Geode_Fissure_Light", 0.7, 0.008, light)

    # ---- the core platform
    bpy.ops.mesh.primitive_cylinder_add(vertices=128, radius=DAIS_R, depth=0.45, location=(0, 0, 0.12))
    d = bpy.context.active_object
    d.name = "Core_Dais"
    d.data.materials.append(dais)
    S.bevel(d, 0.12, segments=3)
    bpy.ops.mesh.primitive_torus_add(major_radius=DAIS_R - 0.55, minor_radius=0.13, major_segments=160, minor_segments=10, location=(0, 0, 0.36))
    r = bpy.context.active_object
    r.name = "Core_BrassInlay"
    r.scale = (1, 1, 0.45)
    r.data.materials.append(brass)
    bpy.ops.mesh.primitive_cylinder_add(vertices=96, radius=5.6, depth=0.1, location=(0, 0, 0.35))
    di = bpy.context.active_object
    di.name = "Core_DarkRing"
    di.data.materials.append(dais_dark)
    bpy.ops.mesh.primitive_torus_add(major_radius=4.7, minor_radius=0.16, major_segments=128, minor_segments=8, location=(0, 0, 0.42))
    cr = bpy.context.active_object
    cr.name = "Core_LightRim"
    cr.scale = (1, 1, 0.5)
    cr.data.materials.append(core_rim)
    bpy.ops.mesh.primitive_circle_add(vertices=96, radius=4.6, fill_type="NGON", location=(0, 0, 0.41))
    cw = bpy.context.active_object
    cw.name = "Core_Well"
    cw.data.materials.append(core_glow)
    # a bed of small crystals in the well, brightest in the middle
    for k in range(26):
        a = rng.uniform(0, math.tau)
        rr = 3.9 * math.sqrt(rng.random())
        bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=rng.uniform(0.35, 0.65), depth=rng.uniform(0.8, 1.6), location=(math.cos(a) * rr, math.sin(a) * rr, 0.6))
        g = bpy.context.active_object
        g.name = f"Core_Crystal_{k:02d}"
        g.rotation_euler = (rng.uniform(-0.5, 0.5), rng.uniform(-0.5, 0.5), rng.uniform(0, math.tau))
        g.data.materials.append(core_gem)
        S.shade_flat(g)
    # light from the core onto the dais and the floor around it
    light = bpy.data.lights.new("L_Core", "POINT")
    light.energy = 2600
    light.color = S.rgb("#7fe6ff")
    light.shadow_soft_size = 3.0
    lo = bpy.data.objects.new("L_Core", light)
    lo.location = (0, 0, 3.0)
    bpy.context.scene.collection.objects.link(lo)

    # ---- the broken shell walls between the exits
    exits = sorted(EXITS)
    for i, e in enumerate(exits):
        start = e + GAP
        end = (exits[(i + 1) % len(exits)] + (360 if i == len(exits) - 1 else 0)) - GAP
        steps = int((end - start) / 1.6)
        bm = bmesh.new()
        rows = []
        # smooth height and edge wobble along the wall, with a few sharp chips
        ph = [rng.uniform(0, math.tau) for _ in range(6)]

        def wob(t, k0):
            return sum(math.sin(t * f + ph[(k0 + n) % 6]) / f for n, f in enumerate((3.0, 7.0, 13.0)))

        snowy = []
        heights = []
        for k in range(steps + 1):
            t = k / steps
            a = math.radians(start + (end - start) * t)
            ca, sa = math.cos(a), math.sin(a)
            h = 3.1 + 0.45 * wob(t * 6, 0) + (rng.uniform(-0.35, 0.1) if rng.random() < 0.15 else 0)
            # the ends are broken down toward the openings
            endfall = min(k, steps - k) / 4.0
            h *= min(1.0, 0.5 + 0.5 * endfall)
            w1 = 0.25 * wob(t * 8, 1)
            w2 = 0.3 * wob(t * 5, 2)
            profile = [
                (WALL_IN, 0.0),
                (WALL_IN + 0.3 + w1 * 0.3, h * 0.5),  # inner face
                (WALL_IN + 1.0 + w1 * 0.4, h * 0.88),  # the amethyst band, seen from above
                (WALL_IN + 2.3 + w1, h),  # top, inner edge of the dark stone
                (WALL_OUT - 2.4 + w2, h * 0.95),  # top, outer edge
                (WALL_OUT - 0.8 + w2 * 0.5, h * 0.55),
                (WALL_OUT + 0.3, 0.0),
            ]
            rows.append([bm.verts.new((ca * rr_, sa * rr_, z)) for rr_, z in profile])
            heights.append(h)
            snowy.append(False)
        for k in range(steps):
            for j in range(len(rows[k]) - 1):
                bm.faces.new((rows[k][j], rows[k + 1][j], rows[k + 1][j + 1], rows[k][j + 1]))
        bm.faces.new(list(reversed(rows[0])))
        bm.faces.new(rows[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        # material zones by where a face sits across the wall (rows of the profile):
        # inner face and band = amethyst, the top = dark stone with snow patches, slopes = darker stone
        bm.faces.ensure_lookup_table()
        nrow = len(rows[0]) - 1
        for f_i, face in enumerate(bm.faces[: steps * nrow]):
            k, j = divmod(f_i, nrow)
            if j <= 2:
                face.material_index = 1  # the amethyst band
            elif j == 3:
                face.material_index = 4
            else:
                face.material_index = 3
        for face in bm.faces[steps * nrow :]:
            face.material_index = 1  # broken ends: the geode's cross-section
        w = obj_from_bm(f"Geode_Wall_{i + 1}", bm, [stone, band, snow, stone_dark, stone_top])
        S.shade_flat(w)

        # broken rock along the top: chipped boulders in three tones, some under snow
        rocks = [S.mat_paint(f"M_Geode_Rock_{n}", c, rough=0.85) for n, c in enumerate(("#2b2f37", "#363b45", "#22252c"))]
        arc = math.radians(end - start) * 24.5
        n_rocks = int(arc / 1.15)
        for b in range(n_rocks):
            t = (b + rng.uniform(0.15, 0.85)) / n_rocks
            k = min(steps, int(t * steps))
            if min(k, steps - k) < 2:
                continue
            ar = math.radians(start + (end - start) * t)
            rr = rng.uniform(WALL_IN + 2.7, WALL_OUT - 1.1)
            size = rng.uniform(0.85, 1.55)
            z = heights[k] - 0.25
            bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=1, location=(math.cos(ar) * rr, math.sin(ar) * rr, z))
            rock = bpy.context.active_object
            rock.name = f"Geode_Rock_{i + 1}_{b:02d}"
            rock.scale = (size * rng.uniform(0.8, 1.3), size * rng.uniform(0.7, 1.1), size * rng.uniform(0.45, 0.75))
            rock.rotation_euler = (rng.uniform(0, math.tau), rng.uniform(0, math.tau), rng.uniform(0, math.tau))
            rock.data.materials.append(rocks[rng.randrange(3)])
            S.shade_flat(rock)
            # snow on the facets that face up, on about half of the rocks
            if rng.random() < 0.5:
                rock.data.materials.append(snow)
                bpy.context.view_layer.update()
                mw = rock.matrix_world.to_3x3()
                for poly in rock.data.polygons:
                    if (mw @ poly.normal).normalized().z > 0.78:
                        poly.material_index = 1
        # small crystal points all along the amethyst band
        a = start + 2
        while a < end - 2:
            ar = math.radians(a)
            k = min(steps, int((a - start) / (end - start) * steps))
            rr = WALL_IN + rng.uniform(0.6, 1.9)
            tooth = crystal_prism(bmesh, bpy, f"Geode_BandCrystal_{i + 1}_{a:.0f}", rng.uniform(0.45, 0.9), rng.uniform(0.13, 0.22), 5)
            tooth.location = (math.cos(ar) * rr, math.sin(ar) * rr, heights[k] * rng.uniform(0.7, 0.9))
            tooth.rotation_euler = (0, -math.radians(rng.uniform(40, 75)), ar + math.pi + rng.uniform(-0.8, 0.8))
            bpy.context.view_layer.update()
            paint_faces(tooth, tooth_dark, tooth_sat, tooth_cut, Vector((-0.45, 0.45, 0.77)).normalized())
            a += rng.uniform(1.6, 3.2)

        # inward-facing crystal teeth: a few big clusters along each wall
        a = start + rng.uniform(8, 12)
        while a < end - 8:
            ar = math.radians(a)
            inward = Vector((-math.cos(ar), -math.sin(ar), 0))
            side = Vector((-math.sin(ar), math.cos(ar), 0))
            for n in range(rng.randint(2, 3)):
                length = rng.uniform(1.6, 2.8) if n == 0 else rng.uniform(1.0, 1.7)
                radius = rng.uniform(0.42, 0.6) if n == 0 else rng.uniform(0.28, 0.4)
                tooth = crystal_prism(bmesh, bpy, f"Geode_Tooth_{i + 1}_{int(a)}_{n}", length, radius, 6)
                base = Vector((math.cos(ar), math.sin(ar), 0)) * (WALL_IN + 0.5) + side * rng.uniform(-0.9, 0.9)
                tooth.location = (base.x, base.y, rng.uniform(0.4, 1.3))
                heading = math.atan2(inward.y, inward.x) + rng.uniform(-0.35, 0.35)
                tooth.rotation_euler = (0, -math.radians(rng.uniform(18, 34)), heading)
                bpy.context.view_layer.update()
                paint_faces(tooth, tooth_dark, tooth_sat, tooth_cut, Vector((-0.45, 0.45, 0.77)).normalized())
            a += rng.uniform(14, 22)

        # snow drifts against the outside of the wall
        a = start + rng.uniform(4, 9)
        while a < end - 4:
            ar = math.radians(a)
            rr = WALL_OUT + rng.uniform(0.0, 0.5)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=20, ring_count=10, radius=1, location=(math.cos(ar) * rr, math.sin(ar) * rr, -0.15))
            dr = bpy.context.active_object
            dr.name = f"Geode_Drift_{i + 1}_{int(a)}"
            dr.scale = (rng.uniform(1.6, 3.2), rng.uniform(0.7, 1.1), rng.uniform(0.22, 0.38))
            dr.rotation_euler = (0, 0, ar + math.pi / 2)
            dr.data.materials.append(snow)
            S.shade_smooth(dr)
            a += rng.uniform(9, 16)

    # ---- the entrances: brass lanterns on dark posts either side of each opening
    for e in EXITS:
        for side in (-1, 1):
            ar = math.radians(e + side * (GAP - 2.5))
            px, py = math.cos(ar) * (WALL_OUT + 1.4), math.sin(ar) * (WALL_OUT + 1.4)
            bpy.ops.mesh.primitive_cylinder_add(vertices=8, radius=0.55, depth=1.8, location=(px, py, 0.9))
            p = bpy.context.active_object
            p.name = f"Entrance_{e}_Post_{'L' if side < 0 else 'R'}"
            p.data.materials.append(post)
            S.bevel(p, 0.06)
            bpy.ops.mesh.primitive_cube_add(size=1.35, location=(px, py, 2.2))
            lb = bpy.context.active_object
            lb.name = f"Entrance_{e}_Lantern_{'L' if side < 0 else 'R'}"
            lb.data.materials.append(brass)
            S.bevel(lb, 0.05)
            bpy.ops.mesh.primitive_cube_add(size=0.95, location=(px, py, 2.5))
            gl = bpy.context.active_object
            gl.name = f"Entrance_{e}_Glass_{'L' if side < 0 else 'R'}"
            gl.data.materials.append(lamp_glass)
            # a brass pyramid cap over the glass, so it reads as a lantern from above
            bpy.ops.mesh.primitive_cone_add(vertices=4, radius1=0.95, depth=0.55, location=(px, py, 3.2), rotation=(0, 0, math.pi / 4))
            capo = bpy.context.active_object
            capo.name = f"Entrance_{e}_Cap_{'L' if side < 0 else 'R'}"
            capo.data.materials.append(brass)
            S.shade_flat(capo)
            warm = bpy.data.lights.new(f"L_Entrance_{e}_{side}", "POINT")
            warm.energy = 450
            warm.color = S.rgb("window")
            warm.shadow_soft_size = 0.4
            wl = bpy.data.objects.new(f"L_Entrance_{e}_{side}", warm)
            wl.location = (px, py, 2.4)
            bpy.context.scene.collection.objects.link(wl)


def core_gradient_material(S):
    """The core well: saturated cyan at the rim, near-white cyan in the middle."""
    import bpy

    mat = bpy.data.materials.new("M_Core_Glow")
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    em = nt.nodes.new("ShaderNodeEmission")
    em.inputs["Strength"].default_value = 1.7
    coord = nt.nodes.new("ShaderNodeTexCoord")
    length = nt.nodes.new("ShaderNodeVectorMath")
    length.operation = "LENGTH"
    nt.links.new(coord.outputs["Object"], length.inputs[0])
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[0].color = (*S.rgb("#e6fdff"), 1)
    mid = ramp.color_ramp.elements.new(0.45)
    mid.color = (*S.rgb("#6fe3fb"), 1)
    ramp.color_ramp.elements[-1].position = 1.0
    ramp.color_ramp.elements[-1].color = (*S.rgb("#1aa3d0"), 1)
    nt.links.new(length.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], em.inputs["Color"])
    nt.links.new(em.outputs["Emission"], out.inputs["Surface"])
    mat.diffuse_color = (*S.rgb("cyan"), 1)
    return mat


def crystal_prism(bmesh, bpy, name, length, radius, sides):
    """A crystal along +x: a prism with a pointed tip, flat facets."""
    bm = bmesh.new()
    back, front = [], []
    for k in range(sides):
        a = 2 * math.pi * k / sides
        y, z = math.cos(a) * radius, math.sin(a) * radius
        back.append(bm.verts.new((0, y, z)))
        front.append(bm.verts.new((length * 0.7, y, z)))
    tip = bm.verts.new((length, 0, 0))
    for k in range(sides):
        k2 = (k + 1) % sides
        bm.faces.new((back[k], back[k2], front[k2], front[k]))
        bm.faces.new((front[k], front[k2], tip))
    bm.faces.new(list(reversed(back)))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def paint_faces(o, dark, saturated, bright, cut_dir):
    """The face pointing most toward `cut_dir` is the bright cut, faces looking up are
    saturated, the rest are the dark base."""
    for m in (dark, saturated, bright):
        o.data.materials.append(m)
    mw = o.matrix_world.to_3x3()
    normals = [(mw @ p.normal).normalized() for p in o.data.polygons]
    best = max(range(len(normals)), key=lambda i: normals[i].dot(cut_dir))
    for i, p in enumerate(o.data.polygons):
        p.material_index = 2 if i == best else (1 if normals[i].z > 0.3 else 0)


# name: (builder, canvas (w, h) in units, centre, pixels per unit)
HEART_ASSETS = {
    "heart-floor": (heart_floor, (66, 66), (0, 0), 32),
}


if __name__ == "__main__":
    write_crack_svgs()
