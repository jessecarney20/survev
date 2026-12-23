"""
Helmets, vests and backpacks for the characters (people.py): one function for each item.

They are worn by every outfit. The game hides the parts "hair" and "hat" under a helmet, makes
vests and packs narrower for slim clothes, and gives the slots "shell" and "pack" another colour
for teams and to match the outfit.
"""

import math
import os
import sys

from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people_kit as P  # noqa: E402
from people_body import *  # noqa: E402, F403

GEAR = {}

DARK, GOLD = "#23272e", "#f2b632"


def gear(f):
    GEAR[f.__name__] = f
    return f


# ------------------------------------------------------------------ helmets


def shell(k, mat, front=24, side=-4, back=-26, lift=0.125, lip=0.06, rim=None, name="Shell", tall=0.02):
    """A shell over the head, open at the face; `rim` runs round its edge."""

    def edge(az):
        a = abs((az + 180) % 360 - 180)
        if a < 90:
            return side + (front - side) * (0.5 + 0.5 * math.cos(math.radians(a * 2))) ** 0.7
        return side + (back - side) * (0.5 - 0.5 * math.cos(math.radians((a - 90) * 2)))

    k.cap(mat, edge, lambda az, t: lift + tall * (1 - t), sides=34, rows=10, lip=lip, turns=8, name=name)
    if rim:
        P.fleece(rim, [k.at(a, edge(a), lift)[0] for a in range(0, 360, 12)], 0.042, sides=8, rough=0.0, closed=True, name=name + "Rim")
    return edge


def over_top(k, mat, wide, lift, front=26, back=-22, across=False, thick=0.02, name="Stripe"):
    """A band from the brow over the top to the neck (or from ear to ear)."""
    a = 90 if across else 0
    way = [(a, front + (84 - front) * i / 5) for i in range(6)] + [(a + 180, 84 + (back - 84) * i / 7) for i in range(8)]
    P.ribbon(mat, [k.at(az, el, lift) for az, el in way], wide, thick, name=name)


def straps_chin(k, mat, wide=0.07):
    """The strap under the chin."""
    way = [(s * az, el) for s, az, el in ((1, 72, 0), (1, 66, -22), (1, 48, -44), (1, 20, -60), (-1, 20, -60), (-1, 48, -44), (-1, 66, -22), (-1, 72, 0))]
    P.ribbon(mat, [k.at(az, el, 0.012) for az, el in way], wide, 0.02, name="ChinStrap")


@gear
def helmet01():
    """A ski helmet, the goggles pushed up on it."""
    f = Figure()
    k = P.Skull((0.03, 0, 0.45), (0.50, 0.475, 0.54))
    with f.on("head"):
        edge = shell(k, gloss("#1f6dff", slot="shell"), rim=surf(DARK, rough=0.6))
        over_top(k, gloss("#f4f7fb"), 0.2, 0.135, front=34)
        for s in (-1, 1):
            for az, el in ((48, 56), (96, 52), (140, 40)):
                p, n = k.at(s * az, el, 0.132)
                P.disc(surf("#10131a", rough=0.8), p, n, (0.045, 0.1), 0.012, sides=12, turn=s * 20, name="Vent")
            p, n = k.at(s * 92, -16, 0.06)
            P.disc(surf(DARK, rough=0.7), p, n, (0.2, 0.17), 0.09, sides=16, power=2.6, name="EarPad")
        straps_chin(k, surf(DARK, rough=0.8))
    goggles(f, k, frame="#f4f7fb", strap=DARK, lens="#ff8a1c", el=27, group="body", lift=0.13)
    return f


@gear
def helmet02():
    """A combat helmet under a camouflage cover, with rails and a mount on the brow."""
    f = Figure()
    k = P.Skull((0.03, 0, 0.45), (0.50, 0.475, 0.54))
    web = surf("#2b3038", rough=0.85)
    steel = metal("#4a505b", 0.45)
    with f.on("head"):
        edge = shell(k, cloth("#8b94a2", c2="#69717e", c3="#a9b1bd", pat="camo", scale=(0.4, 1.3), slot="shell"), front=22, side=-10, back=-30, lift=0.14, rim=web)
        P.ribbon(web, [k.at(a, edge(a) + 9, 0.155) for a in range(0, 360, 15)], 0.1, 0.022, closed=True, name="Band")
        over_top(k, web, 0.07, 0.155, front=30, back=-20)
        over_top(k, web, 0.07, 0.155, front=6, back=6, across=True)
        p, n = k.at(0, 34, 0.16)
        P.blob(steel, p + n * 0.02, (0.06, 0.1, 0.085), rot=(0, -34, 0), power=4.5, sides=12, rows=6, name="Mount")
        P.disc(metal("#e9b949", 0.3), p + n * 0.075, n, 0.035, 0.02, sides=10, name="Bolt")
        for s in (-1, 1):
            P.plait(steel, [k.at(s * a, 8, 0.17) for a in range(64, 125, 12)], 0.055, 0.04, (0.85, 1, 1, 1, 0.8), sides=8, sharp=3.5, name="Rail")
            for az, el in ((46, 52), (134, 44)):
                p, n = k.at(s * az, el, 0.146)
                P.disc(web, p, n, (0.075, 0.095), 0.016, sides=12, power=5, name="Patch")
            p, n = k.at(s * 92, -20, 0.05)
            P.disc(web, p, n, (0.16, 0.14), 0.08, sides=14, power=2.6, name="EarPad")
        straps_chin(k, web)
    return f


def heavy_helmet(paint, trim, eye, steel="#3b414c", slot="shell"):
    """A closed helmet with a steel visor and a glowing slit."""
    f = Figure()
    k = P.Skull((0.03, 0, 0.45), (0.50, 0.475, 0.54))
    g = metal(trim, 0.28) if trim != "#d81f3d" else gloss(trim)
    with f.on("head"):
        shell(k, gloss(paint, slot=slot), front=-10, side=-36, back=-40, lift=0.135, rim=surf(DARK, rough=0.5))
        over_top(k, g, 0.13, 0.15, front=24, back=-30, thick=0.028, name="Crest")
        for s in (-1, 1):
            P.ribbon(g, [k.at(s * az, el, 0.158) for az, el in ((38, 30), (52, 46), (90, 54), (130, 44), (158, 16), (164, -8))], 0.045, 0.02, name="Line")
            p, n = k.at(s * 90, -8, 0.13)
            P.disc(metal("#5a606c", 0.4), p, n, 0.19, 0.09, sides=18, dome=0.2, name="Ear")
            P.disc(g, p + n * 0.09, n, 0.1, 0.035, sides=14, name="EarCap")
        at = lambda az, el, lift: k.at(az, el, lift)
        P.shield(at, metal(steel, 0.42), (-72, 72), (-46, 26), 0.135, 0.075, 9, 6, name="Visor")
        P.shield(at, surf("#0b0d12", rough=0.4), (-50, 50), (-8, 14), 0.195, 0.022, 9, 5, name="SlitFrame")
        P.shield(at, light(eye, 1.35), (-45, 45), (-3, 9), 0.21, 0.016, 9, 5, name="Slit")
        for s in (-1, 1):
            p, n = k.at(s * 61, 4, 0.205)
            P.disc(g, p, n, 0.045, 0.02, sides=10, name="Bolt")
            for i in range(3):
                P.shield(at, surf("#0b0d12", rough=0.6), (s * 12 - 5, s * 12 + 5) if i == 9 else (s * 20 - 9, s * 20 + 9), (-36 + i * 7, -33 + i * 7), 0.2, 0.012, 4, 4, name="Grille")
    return f


@gear
def helmet03():
    """Black and gold, with a steel visor."""
    return heavy_helmet("#262a33", "#f2b632", "#47b4ff")


@gear
def helmet04():
    """The best there is: black and crimson, with fins."""
    f = heavy_helmet("#1c1f27", "#d81f3d", "#ff3048")
    k = P.Skull((0.03, 0, 0.45), (0.50, 0.475, 0.54))
    red = gloss("#e0233f")
    with f.on("head"):
        for s, size in ((-1, 0.8), (0, 1.0), (1, 0.8)):
            m = Matrix.Translation(k.mid) @ Matrix.Rotation(math.radians(s * -40), 4, "X")
            line = [(0.16, 0.63), (-0.12, 0.70), (-0.42, 0.58), (-0.60, 0.36), (-0.86 * size - 0.06, 0.62 * size + 0.08), (-0.52, 0.86 * size + 0.02), (-0.16, 0.82 * size + 0.04)]
            P.blade(red, [m @ Vector((x, 0, z)) for x, z in line], 0.075, name="Fin")
    return f


# ------------------------------------------------------------------ vests


def vest(f, mat, web, trim, plate, z0=1.0, side_top=1.36, lift=0.075, thick=0.05, clip="#d7dde6", pouches=0, pouch=None, star=False, star_color=None):
    """A vest: a shell round the body with holes for the arms, plates on it, straps over the shoulders."""
    b = P.Body(COAT)
    at = lambda deg, z, out: b.at(deg, z, out)

    def top(deg):
        a = abs((deg + 90) % 180 - 90) / 90  # 0 in front and behind, 1 at the sides
        return 1.89 - (1.89 - side_top) * min(1, max(0, (a - 0.36) / 0.34)) ** 1.3

    sides = P._sides(34, 12)
    rings = []
    for t, out in ((0.0, -0.02), (0.0, lift), (0.35, lift + 0.01), (0.7, lift + 0.01), (0.97, lift), (1.0, lift - 0.03), (1.0, -0.03)):
        ring = []
        for i in range(sides):
            deg = 360 * i / sides
            z = z0 + (top(deg) - z0) * t
            ring.append(b.point(deg, z, out))
        rings.append(ring)
    with f.on("torso"):
        P.net(mat, rings, "open", "open", 6, "Vest")
        for d in (0, 180):
            P.shield(at, plate, (d - 42, d + 42), (1.16, 1.80), lift + 0.005, thick, 7, 6, name="Plate")
            b.hoop(web, 1.07, 0.02, 0.1, lift=lift + 0.02, name="Belt") if d == 0 else None
            P.shield(at, trim, (d - 40, d + 40), (1.70, 1.745), lift + thick + 0.0, 0.016, 7, 4, name="Trim")
        for s in (-1, 1):
            # over the shoulder, clipped to the plates
            path = [b.at(s * 38, 1.62, lift + 0.03), b.at(s * 40, 1.76, lift + 0.02)]
            path += [(Vector((x, s * 0.50, 1.955 - 0.5 * x * x)), Vector((x * 0.6, s * 0.35, 1))) for x in (0.24, 0.0, -0.24)]
            path += [b.at(s * 140, 1.76, lift + 0.02), b.at(s * 142, 1.62, lift + 0.03)]
            path = [(Vector(q[:3]), Vector(q[3:])) for q in P.smooth([(*p, *n) for p, n in path], 2)]
            P.ribbon(web, path, 0.27, 0.05, name="Strap")
            P.ribbon(trim, [(p + n.normalized() * 0.045, n) for p, n in path], 0.05, 0.014, name="StrapTrim")
            for deg in (36, 144):
                p, n = b.at(s * deg, 1.70, lift + 0.075)
                P.disc(metal(clip, 0.3), p, n, (0.05, 0.075), 0.03, sides=10, power=5, name="Clip")
        if pouch:
            for i in range(pouches):
                deg = (i - (pouches - 1) / 2) * 30
                p, n = b.at(deg, 1.10, lift + 0.05)
                a = math.degrees(math.atan2(n.y, n.x))
                P.blob(pouch, p, (0.075, 0.135, 0.14), rot=(0, 0, a), power=4.5, sides=14, rows=7, name="Pouch")
                P.blob(trim, p + n * 0.012 + Vector((0, 0, 0.085)), (0.078, 0.142, 0.055), rot=(0, 0, a), power=4.5, sides=14, rows=6, name="Flap")
        if star:
            p, n = b.at(16, 1.42, lift + thick + 0.02)
            P.star(star_color or trim, p, n, 0.1, 0.03)
    return b


@gear
def chest01():
    """Light cloth with blue piping."""
    f = Figure()
    vest(f, cloth("#a9b9d6", pat="weave", scale=(8, 8)), surf("#3c4556", rough=0.85), surf("#2b6cff", rough=0.5), cloth("#c1cee6", pat="weave", scale=(6, 6)), pouches=2, pouch=cloth("#8d9dbd"))
    return f


@gear
def chest02():
    """Dark cloth with steel plates."""
    f = Figure()
    vest(f, cloth("#4d535f", pat="weave", scale=(8, 8)), surf("#262a32", rough=0.85), surf("#e9eef6", rough=0.4), metal("#828a98", 0.42), pouches=2, pouch=cloth("#3a3f4a"))
    return f


@gear
def chest03():
    """Black with gold."""
    f = Figure()
    vest(f, cloth("#2a2d35", pat="weave", scale=(8, 8)), surf("#14161b", rough=0.85), metal("#f2b632", 0.3), surf("#363a45", rough=0.55, pat="carbon", scale=(5, 5)), clip="#f2b632", pouches=3, pouch=cloth("#1d2027"), star=True)
    return f


@gear
def chest04():
    """Olive and crimson, with armour on the shoulders."""
    f = Figure()
    b = vest(f, cloth("#4b5932", pat="weave", scale=(8, 8)), surf("#23281a", rough=0.85), gloss("#e3263f"), surf("#5d6e3c", rough=0.55, coat=0.3), clip="#e3263f", pouches=3, pouch=cloth("#3d4928"), star=True, star_color=gloss("#e3263f"), lift=0.085)
    armour, edge = surf("#66793f", rough=0.42, coat=0.5), gloss("#e3263f")
    for s, name in ((1, "L"), (-1, "R")):
        with f.on("arm" + name):
            for i in range(3):
                x, r = 0.0 + i * 0.17, 0.375 - i * 0.03
                P.blob(armour, (x, 0, 0.01), (0.15, r, r), power=2.4, sides=18, rows=9, name="Guard")
                ring = [(Vector((x + 0.10, math.cos(a) * r * 0.93, 0.01 + math.sin(a) * r * 0.93)), Vector((0.2, math.cos(a), math.sin(a)))) for a in [math.tau * j / 18 for j in range(18)]]
                P.ribbon(edge, ring, 0.05, 0.022, closed=True, name="GuardEdge")
    return f


# ------------------------------------------------------------------ backpacks

PACK_X, PACK_Z = -0.60, 1.42  # where a pack leans on the back, and its middle


def harness(f, mat, wide=0.13):
    """The two straps over the shoulders."""
    b = P.Body(COAT)
    with f.on("torso"):
        for s in (-1, 1):
            path = [b.at(s * 82, 1.08, 0.04), b.at(s * 56, 1.22, 0.05), b.at(s * 44, 1.5, 0.05), b.at(s * 43, 1.72, 0.05)]
            path += [(Vector((x, s * 0.47, 1.955 - 0.45 * x * x)), Vector((x * 0.6, s * 0.3, 1))) for x in (0.22, 0.0, -0.24)]
            path += [b.at(s * 141, 1.72, 0.05), b.at(s * 143, 1.55, 0.05)]
            path = [(Vector(q[:3]), Vector(q[3:])) for q in P.smooth([(*p, *n) for p, n in path], 2)]
            P.ribbon(mat, path, wide, 0.045, name="Harness")


def bag(mat, x, y, z, deep, wide, high, power=3.6, name="Bag", tilt=0):
    """A soft box behind the back: its front face at x, its middle at y and z."""
    return P.blob(mat, (x - deep, y, z), (deep, wide, high), rot=(0, tilt, 0), power=power, sides=22, rows=10, turns=4, name=name)


def lid(mat, x, z, deep, wide, thick=0.11, over=0.16):
    """The flap over a bag: along its top and down behind."""
    rows = [(x + 0.01, z - 0.02), (x - deep * 0.6, z + thick * 0.62), (x - deep * 1.5, z + thick * 0.5), (x - deep * 2.03, z - over * 0.35), (x - deep * 2.12, z - over)]
    pts = P.smooth(rows, 2)
    rings = []
    for i, (px, pz) in enumerate(pts):
        a, b = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
        d = Vector((b[0] - a[0], 0, b[1] - a[1])).normalized()
        n = Vector((d.z, 0, -d.x)) if d.x < 0 else Vector((d.z, 0, -d.x))
        n = n if n.z > 0 or n.x < 0 else -n
        ring = []
        for u, h in ((-1.0, -0.3), (-1.03, 0.1), (-0.97, 0.75), (-0.55, 1.0), (0.0, 1.06), (0.55, 1.0), (0.97, 0.75), (1.03, 0.1), (1.0, -0.3)):
            ring.append(Vector((px, u * wide, pz)) + n * h * thick * 0.5)
        rings.append(ring)
    P.net(mat, rings, turns=3, name="Lid")


def roll(f, mat, x, z, r, half, web, end="#e8dcc0", inner="#8a7a55"):
    """A rolled-up mat across the top, held by two straps."""
    P.tube(mat, [(x, -half, z), (x, -half * 0.4, z), (x, half * 0.4, z), (x, half, z)], r, 16, (3, 3), turns=3, name="Roll")
    for s in (-1, 1):
        for i, (k, c) in enumerate(((0.72, end), (0.48, inner), (0.24, end))):
            P.disc(cloth(c), (x, s * (half + r * 0.72 + i * 0.02), z), (0, s, 0), r * k, 0.02, sides=14, name="RollEnd")
        ring = [(Vector((x + math.cos(a) * r, s * half * 0.62, z + math.sin(a) * r)), Vector((math.cos(a), 0, math.sin(a)))) for a in [math.tau * i / 14 for i in range(14)]]
        P.ribbon(web, ring, 0.075, 0.03, closed=True, name="RollStrap")


def closure(x, y, z, web, clip, long=0.26):
    """A strap with a buckle down the back of a bag."""
    P.ribbon(web, [(Vector((x - 0.01, y, z + long * (0.5 - i / 4))), Vector((-1, 0, 0.15))) for i in range(5)], 0.085, 0.03, name="Closure")
    P.disc(metal(clip, 0.3), (x - 0.045, y, z - long * 0.18), (-1, 0, 0), (0.055, 0.06), 0.03, sides=10, power=5, name="Buckle")


@gear
def backpack01():
    """A small satchel."""
    f = Figure()
    m, web = cloth("#a3683c", slot="pack"), leather("#4b2c17")
    harness(f, web, 0.11)
    with f.on("torso"):
        x = PACK_X + 0.02
        bag(m, x, 0, 1.36, 0.17, 0.40, 0.30)
        lid(m, x, 1.64, 0.17, 0.42)
        closure(x - 0.37, 0, 1.50, web, "#f0c04a")
        for s in (-1, 1):
            P.disc(metal("#f0c04a", 0.3), (x - 0.365, s * 0.28, 1.53), (-1, 0, 0.1), 0.04, 0.025, sides=10, name="Rivet")
        P.tube(web, P.curve([(x - 0.12, -0.12, 1.70), (x - 0.12, -0.08, 1.80), (x - 0.12, 0.08, 1.80), (x - 0.12, 0.12, 1.70)], 3), 0.032, 8, (2, 2), name="Handle")
    return f


@gear
def backpack02():
    """A day pack with two pockets."""
    f = Figure()
    m, web = cloth("#4fae52", slot="pack"), surf("#2c3528", rough=0.85)
    pocket = cloth("#4fae52", slot="pack")
    harness(f, web)
    with f.on("torso"):
        x = PACK_X + 0.03
        bag(m, x, 0, 1.38, 0.21, 0.47, 0.40)
        lid(m, x, 1.76, 0.21, 0.48, over=0.2)
        for s in (-1, 1):
            bag(pocket, x - 0.36, s * 0.23, 1.19, 0.10, 0.20, 0.17, 4, name="Pocket")
            P.blob(web, (x - 0.475, s * 0.23, 1.32), (0.105, 0.205, 0.05), power=4, sides=14, rows=6, name="PocketFlap")
            closure(x - 0.455, s * 0.23, 1.58, web, "#dfe5ee", 0.2)
        P.tube(web, P.curve([(x - 0.10, -0.13, 1.82), (x - 0.10, -0.09, 1.92), (x - 0.10, 0.09, 1.92), (x - 0.10, 0.13, 1.82)], 3), 0.034, 8, (2, 2), name="Handle")
    return f


def big_pack(web, clip, roll_color, roll_end):
    f = Figure()
    m = cloth("#a09a5e", slot="pack")
    harness(f, web, 0.15)
    with f.on("torso"):
        x = PACK_X + 0.04
        bag(m, x, 0, 1.36, 0.25, 0.50, 0.46)
        lid(m, x, 1.80, 0.25, 0.51, over=0.2)
        bag(m, x - 0.44, 0, 1.18, 0.11, 0.28, 0.21, 4, name="FrontPocket")
        P.blob(web, (x - 0.565, 0, 1.34), (0.115, 0.285, 0.05), power=4, sides=14, rows=6, name="PocketFlap")
        for s in (-1, 1):
            P.blob(m, (x - 0.24, s * 0.56, 1.22), (0.17, 0.11, 0.23), power=4, sides=14, rows=8, name="SidePocket")
            P.blob(web, (x - 0.24, s * 0.565, 1.40), (0.175, 0.115, 0.05), power=4, sides=12, rows=6, name="SideFlap")
            closure(x - 0.53, s * 0.2, 1.62, web, clip, 0.2)
        roll(f, cloth(roll_color, pat="lines", scale=(6, 3)), x - 0.2, 2.0, 0.175, 0.46, web, *roll_end)
    return f


@gear
def backpack03():
    """A hiking pack with a mat rolled up on top."""
    return big_pack(surf("#3d3826", rough=0.85), "#e6ebf2", "#75854a", ("#e6dbb8", "#7a6f49"))


@gear
def backpack04():
    """For a whole expedition: a radio with an antenna, and a badge that glows."""
    f = big_pack(surf("#191c22", rough=0.8), "#cfd6e0", "#3d4654", ("#8fa1b8", "#2c333e"))
    with f.on("torso"):
        x = PACK_X + 0.04
        P.blob(surf("#22262e", rough=0.6), (x - 0.16, -0.50, 1.86), (0.09, 0.09, 0.17), power=4, sides=12, rows=7, name="Radio")
        P.tube(surf("#14161b", rough=0.6), [(x - 0.16, -0.54, 2.0), (x - 0.2, -0.58, 2.3), (x - 0.28, -0.64, 2.62)], (0.022, 0.014), 6, (2, 2), name="Antenna")
        P.blob(light("#ff4a3d", 1.3), (x - 0.29, -0.645, 2.65), 0.035, sides=8, rows=6, name="AntennaLight")
        P.disc(surf("#12151b", rough=0.5), (x - 0.67, 0, 1.17), (-1, 0, 0), 0.125, 0.03, sides=6, dome=0.0, name="Badge")
        P.disc(light("#38e0ff", 1.3), (x - 0.695, 0, 1.17), (-1, 0, 0), 0.085, 0.02, sides=6, dome=0.0, name="BadgeLight")
    return f
