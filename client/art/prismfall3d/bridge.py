"""
Glasswater Bridge: the wooden bridge of Glasswater Crossing, rebuilt in Blender.

The walkable deck is set by prism_crossing in prismfallBuildingDefs.ts: x from
-5 to 5, y from -10 to 10, with a broken notch on the east side (x 3.2 to 5,
y -2.2 to 1.1) where there is only water. The art follows it exactly:

- planks laid across the river with dark seams and a little wear on each, so
  the deck reads as a bridge and not as ice;
- short dark rails with brass caps along both sides (decoration, no collision);
- splintered planks and a missing rail where the notch is;
- frost along the deck edges and icicles hanging over the water;
- snowy stone abutments at both ends, so the entrances are easy to see.
"""

import math
import random

DECK_X = (-5.0, 5.0)
DECK_Y = (-10.0, 10.0)
NOTCH = ((3.2, 5.0), (-2.2, 1.1))


def bridge_deck():
    import bpy

    import style as S

    rng = random.Random("glasswater-bridge")
    wood = [S.mat_paint(f"M_Plank_{k}", c, rough=0.75) for k, c in enumerate(("#8d5d3b", "#7f5334", "#97653f", "#86583a"))]
    wood_dark = S.mat_paint("M_Wood_Dark", "wood_dark", rough=0.8)
    beam = S.mat_paint("M_Beam", "#3f2a1a", rough=0.85)
    brass = S.mat_metal("M_Brass_Brushed", "brass", rough=0.3)
    frost = S.mat_paint("M_Frost", "#e6f4fb", rough=0.6, coat=0.3)
    ice = S.mat_ice("M_Icicle", "ice")
    stone = S.mat_paint("M_Abutment_Stone", "stone", rough=0.85)
    snow = S.mat_snow("M_Snow_Soft", rough=0.75)

    def box(name, mat, size, loc, rot=0.0, bev=0.0):
        bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
        o = bpy.context.active_object
        o.name = name
        o.scale = size
        o.rotation_euler = (0, 0, rot)
        o.data.materials.append(mat)
        if bev:
            S.bevel(o, bev, segments=2)
        return o

    # two long beams under the deck (show at the ends and through the notch)
    for x in (-3.4, 3.4):
        box(f"Bridge_Beam_{'W' if x < 0 else 'E'}", beam, (0.7, 21.5, 0.5), (x, 0, -0.35), bev=0.06)

    # planks across, with seams between them
    pitch = 0.56
    y = DECK_Y[0] + 0.05
    k = 0
    while y < DECK_Y[1] - 0.05:
        w = pitch - 0.07
        cy = y + w / 2
        x0, x1 = DECK_X[0] + 0.05, DECK_X[1] - 0.05
        in_notch = NOTCH[1][0] - 0.2 < cy < NOTCH[1][1] + 0.2
        if in_notch:
            x1 = NOTCH[0][0] + rng.uniform(-0.6, 0.1)  # broken off short of the notch
        length = x1 - x0
        p = box(f"Bridge_Plank_{k:02d}", wood[rng.randrange(len(wood))], (length, w, 0.16), ((x0 + x1) / 2 + rng.uniform(-0.04, 0.04), cy, 0.0), rot=math.radians(rng.uniform(-0.8, 0.8)), bev=0.035)
        if in_notch:
            # splinters at the broken end
            for s in range(3):
                box(f"Bridge_Splinter_{k:02d}_{s}", wood[0], (rng.uniform(0.25, 0.6), 0.06, 0.06), (x1 + rng.uniform(0.0, 0.25), cy + rng.uniform(-0.15, 0.15), 0.02), rot=math.radians(rng.uniform(-30, 30)))
        # frost creeping in from the edges, here and there
        for side, edge in ((-1, x0), (1, x1)):
            if rng.random() < 0.4:
                fw = rng.uniform(0.15, 0.55)
                fh = w * rng.uniform(0.35, 0.8)
                box(f"Bridge_Frost_{k:02d}_{'W' if side < 0 else 'E'}", frost, (fw, fh, 0.02), (edge - side * fw / 2, cy + rng.uniform(-0.08, 0.08), 0.09))
        y += pitch
        k += 1

    # short rails with brass caps; the east rail is missing across the notch
    for side, x in ((-1, DECK_X[0] - 0.1), (1, DECK_X[1] + 0.1)):
        posts = [DECK_Y[0] + 0.3 + i * 2.45 for i in range(9)]
        segs = []
        for py in posts:
            if side > 0 and NOTCH[1][0] - 0.4 < py < NOTCH[1][1] + 0.4:
                continue
            box(f"Bridge_Post_{'W' if side < 0 else 'E'}_{py:+.1f}", wood_dark, (0.34, 0.34, 0.9), (x, py, 0.45), bev=0.05)
            bpy.ops.mesh.primitive_uv_sphere_add(segments=12, ring_count=6, radius=0.2, location=(x, py, 0.95))
            cap = bpy.context.active_object
            cap.name = f"Bridge_PostCap_{'W' if side < 0 else 'E'}_{py:+.1f}"
            cap.scale = (1, 1, 0.7)
            cap.data.materials.append(brass)
            segs.append(py)
        for a, b in zip(segs, segs[1:]):
            if b - a > 2.6:
                continue  # the gap at the notch
            box(f"Bridge_Rail_{'W' if side < 0 else 'E'}_{a:+.1f}", wood_dark, (0.2, b - a, 0.16), (x, (a + b) / 2, 0.8), bev=0.04)
        # icicles hanging off the outside edge, over the water
        yy = DECK_Y[0] + 0.6
        while yy < DECK_Y[1] - 0.6:
            if not (side > 0 and NOTCH[1][0] - 0.3 < yy < NOTCH[1][1] + 0.3):
                ln = rng.uniform(0.35, 0.9)
                bpy.ops.mesh.primitive_cone_add(vertices=5, radius1=0.09, depth=ln, location=(x + side * (0.2 + ln / 2), yy, -0.05))
                ic = bpy.context.active_object
                ic.name = f"Bridge_Icicle_{'W' if side < 0 else 'E'}_{yy:+.1f}"
                ic.rotation_euler = (0, side * math.radians(90), 0)
                ic.data.materials.append(ice)
            yy += rng.uniform(0.6, 1.3)

    # snowy stone abutments: the entrances at both ends
    for end in (-1, 1):
        ey = end * (DECK_Y[1] + 0.9)
        a = box(f"Bridge_Abutment_{'S' if end < 0 else 'N'}", stone, (11.6, 2.2, 0.5), (0, ey, -0.1), bev=0.25)
        S.shade_flat(a)
        for side in (-1, 1):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=16, ring_count=8, radius=1, location=(side * 5.4, ey + end * 0.3, 0.1))
            d = bpy.context.active_object
            d.name = f"Bridge_Drift_{'S' if end < 0 else 'N'}_{'W' if side < 0 else 'E'}"
            d.scale = (0.9, 0.65, 0.25)
            d.data.materials.append(snow)
            S.shade_smooth(d)


# name: (builder, canvas (w, h) in units, centre, pixels per unit)
BRIDGE_ASSETS = {
    "bridge-deck": (bridge_deck, (14, 26), (0, 0), 32),
}
