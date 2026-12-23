"""
The clothes of the season pass "The Long Night" (shared/defs/gameObjects/passDefs.ts): animals, toys
and lights that keep somebody company until the sun comes back. people_outfits.py brings them along.
"""

import math
import os
import random
import sys

from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people_kit as P  # noqa: E402
from people_body import *  # noqa: E402, F403

SEASON = {}


def outfit(f):
    SEASON[f.__name__] = f
    return f


# ------------------------------------------------------------------ what several of them need


def bushy_tail(f, mats, root=(-0.56, 0.0, 0.98), way=((-0.86, 0.05, 0.86), (-1.18, 0.16, 0.92), (-1.42, 0.30, 1.18), (-1.50, 0.40, 1.52), (-1.42, 0.44, 1.80)), radii=(0.10, 0.20, 0.29, 0.31, 0.24, 0.03), seed=3):
    """A thick tail in three parts, one for each of its bones. mats: the fur of each part."""
    pts = P.curve([Vector(root), *(Vector(p) for p in way)], 3)
    n = len(pts) - 1
    rnd = random.Random(seed)
    tufts = [rnd.uniform(-1, 1) for _ in range(60)]

    def r_at(t):
        x = t * (len(radii) - 1)
        i = min(len(radii) - 2, int(x))
        return radii[i] + (radii[i + 1] - radii[i]) * (x - i)

    cut = (0, round(n * 0.36), round(n * 0.70), n)
    f.about["tail"] = [[round(v, 3) for v in pts[i]] for i in cut[:3]]
    for bone, mat, a, b in zip(("tail1", "tail2", "tail3"), mats, cut, cut[1:]):
        part = pts[max(0, a - 1) : b + 1]
        size = [r_at((max(0, a - 1) + i) / n) for i in range(len(part))]
        with f.on(bone):
            P.tube(mat, part, size, 16, cap=(3, 4), wave=lambda t, q: 1.0 + 0.10 * math.cos(q * 5 + t * 9), turns=3, name="Tail")
            # locks that stand out from it
            for i in range(1, len(part) - 1):
                d = (part[i + 1] - part[i - 1]).normalized()
                side = d.cross(Vector((0, 0, 1))).normalized()
                up = side.cross(d)
                for j in range(5):
                    q = math.tau * (j + 0.5 * (i % 2)) / 5 + 0.2 * tufts[(i * 7 + j) % 60]
                    out = side * math.cos(q) + up * math.sin(q)
                    at = part[i] + out * size[i] * 0.86
                    P.plait(mat, [(at, out), (at + d * 0.10 + out * 0.045, out), (at + d * 0.20 + out * 0.055, out), (at + d * 0.27 + out * 0.075, out)], 0.10, 0.055, (0.75, 1.0, 0.6, 0.03), sides=6, sharp=1.5, name="Tuft")


def beast_ears(f, k, mat, inner, tip=None, long=0.34, wide=0.19, az=52, el=54, lean=0.45, lift=0.09):
    """Two pointed ears on a hood."""
    with f.on("head", "hat"):
        for s in (-1, 1):
            p, n = k.at(s * az, el, lift)
            up = Vector((-0.08, n.y * lean, 1.0)).normalized()
            front = Vector((1, 0, 0.12))
            P.plait(mat, [(p - up * 0.05 + up * long * t, front) for t in (0, 0.35, 0.7, 1.0)], wide, 0.10, (1.0, 0.92, 0.56, 0.06), sides=8, name="Ear")
            P.plait(inner, [(p + Vector((0.075, 0, 0)) + up * long * t, front) for t in (0.0, 0.3, 0.62)], wide * 0.62, 0.04, (1.0, 0.8, 0.08), sides=8, name="EarIn")
            if tip:
                P.plait(tip, [(p + up * long * t, front) for t in (0.56, 0.76, 0.98)], wide * 0.72, 0.11, (0.92, 0.6, 0.06), sides=8, name="EarTip")


def closed_eyes(k, mat, az=22, el=58, lift=0.15, size=1.0):
    """The eyes of the animal on a hood: it is asleep."""
    for s in (-1, 1):
        P.plait(mat, [k.at(s * (az + d * 9 * size), el - 5 * size * math.cos(d * 1.45), lift) for d in (-1, -0.5, 0, 0.5, 1)], 0.026 * size, 0.018, (0.5, 1, 1.1, 1, 0.5), sides=6, name="Asleep")


def feather_row(mat, ring, long, wide, down=0.0, out=0.6, thick=0.035, bend=0.05, name="Feather"):
    """Feathers side by side. ring: (point, outwards) pairs."""
    for p, n in ring:
        n = Vector(n).normalized()
        drop = Vector((n.x * out, n.y * out, -1.0 - down)).normalized()
        P.plait(mat, [(p + drop * long * t + n * bend * math.sin(math.pi * t), n + Vector((0, 0, 0.35))) for t in (0, 0.35, 0.72, 1.0)], wide, thick, (0.75, 1.0, 0.92, 0.12), sides=6, sharp=1.7, name=name)


# ------------------------------------------------------------------ the free ones


@outfit
def outfitLamplighter():
    """Goes round when it gets dark: a long coat, a mustard scarf, and a lamp on top of the hat."""
    f, k = person("brown", iris="#c98a2b", brows="#241610", mood="glad", hat=24)
    hair_curly(f, k, "#2a1a14", 0.145)
    coat, dark = cloth("#1f5560", sheen=0.5), cloth("#12343d", sheen=0.4)
    brass, glow = metal("#e2ac45", 0.24), light("#ffd27a", 1.15)
    b = torso(f, coat)
    skirt(f, coat, z0=0.44, z1=1.0, folds=6)
    sleeves(f, coat, r=0.27)
    cuffs(f, dark, r=0.19, kind="band")
    lapels(f, b, dark, z0=1.2)
    for s in (-1, 1):
        buttons(f, b, "#e2ac45", (0.90, 1.08, 1.26), deg=s * 14, size=0.045, mat=brass)
    scarf(f, surf("#e0a62c", pat="knit", scale=(1.6, 3.2), rough=1.0, sheen=0.5), long=1.15, r=0.125, fringe="#c4871c")
    belt(f, b, "#3b2618", z=0.98, buckle="#e2ac45")
    with f.on("hips"):
        # a second lamp, at the belt
        at = Vector((0.40, 0.66, 0.72))
        P.shifted(P.limb(brass, 0.05, (0.10, 0.115), 8, 2, axis=(0, 0, 1), name="LampFoot"), at - Vector((0, 0, 0.17)))
        P.blob(glow, at - Vector((0, 0, 0.03)), (0.085, 0.085, 0.105), power=2.6, sides=10, rows=7, name="LampGlass")
        P.shifted(P.limb(brass, 0.07, (0.12, 0.05), 8, 2, axis=(0, 0, 1), name="LampRoof"), at + Vector((0, 0, 0.075)))
        P.tube(brass, P.curve([at + Vector(q) for q in ((-0.05, 0, 0.13), (0, 0, 0.21), (0.05, 0, 0.13))], 4), 0.014, 6, (1, 1), name="LampRing")
        for i in range(4):
            a = math.tau * (i + 0.5) / 4
            P.tube(brass, [at + Vector((math.cos(a) * 0.095, math.sin(a) * 0.095, z)) for z in (-0.13, 0.08)], 0.013, 5, (1, 1), name="LampBar")
    top_hat(f, k, cloth("#18262c", sheen=0.6), band="#e0a62c", tall=0.50, brim=0.23)
    with f.on("head", "hat"):
        c = k.mid + Vector((0, 0, 0.80))
        turned(brass, [(0.0, 0.0), (0.21, 0.0), (0.22, 0.03), (0.16, 0.06), (0.15, 0.08)], c, 12, start="point", name="LampBase")
        turned(glow, [(0.14, 0.07), (0.175, 0.16), (0.165, 0.27), (0.12, 0.335)], c, 12, name="LampLight")
        turned(brass, [(0.20, 0.31), (0.21, 0.335), (0.12, 0.42), (0.05, 0.47), (0.055, 0.50), (0.0, 0.53)], c, 12, start="cap", name="LampTop")
        for i in range(6):
            a = math.tau * i / 6
            P.tube(brass, [c + Vector((math.cos(a) * r, math.sin(a) * r * 0.96, z)) for r, z in ((0.155, 0.06), (0.188, 0.17), (0.165, 0.32))], 0.014, 5, (1, 1), name="LampRib")
    gloves(f, leather("#4a3020"))
    legs(f, cloth("#4d4a48", c2="#3c3937", c3="#6a6560", pat="plaid", scale=(2, 2)), "#5a3820", trim=None)
    f.about["pack"] = "#12343d"
    return f


@outfit
def outfitGingerbread():
    """Fresh out of the oven: icing that ran down over the ears, and gumdrops for buttons."""
    f = Figure()
    k = head(f, "#bd7a40", ears=False)
    face(f, k, eye="#2b1710", iris="#6b3a1e", brows="#fff8ea", mood="glad", size=1.05)
    dough = surf("#b4703a", c2="#a96632", pat="spots", scale=(6, 6), rough=1.0, sheen=0.1)
    icing = surf("#fffaf1", rough=0.35, coat=0.6, sheen=0.1)
    red, green, blue = (surf(c, rough=0.4, coat=0.7, glow=0.08) for c in ("#e8374b", "#39b46a", "#4aa8f0"))
    round_rows = [(0.62, 0.50, 0.58), (0.68, 0.61, 0.71), (0.90, 0.66, 0.77), (1.16, 0.64, 0.75), (1.42, 0.60, 0.72), (1.64, 0.57, 0.71), (1.80, 0.49, 0.64), (1.92, 0.35, 0.46), (2.0, 0.26, 0.31)]
    b = torso(f, dough, rows=round_rows)
    sleeves(f, dough, r=0.285)
    gloves(f, dough, r=1.06)

    def piped(at, n, r=0.032, closed=True, name="Icing"):
        P.fleece(icing, [at(i / n) for i in range(n)], r, sides=7, rough=0.0, closed=closed, name=name)

    with f.on("torso"):
        # wavy lines of icing, all the way round
        for z, high, waves in ((0.80, 0.055, 11), (1.66, 0.05, 9)):
            piped(lambda t, z=z, high=high, waves=waves: b.at(360 * t, z + high * math.sin(math.tau * waves * t), 0.018)[0], waves * 8)
        for i, (z, m) in enumerate(((1.02, green), (1.24, red), (1.46, blue))):
            p, n = b.at(0, z, 0.0)
            P.blob(m, p + n * 0.03, (0.085, 0.10, 0.095), sides=14, rows=9, name="Gumdrop")
            ring = [p + n * 0.02 + Vector((0, math.cos(a) * 0.115, math.sin(a) * 0.11)) for a in [math.tau * j / 14 for j in range(14)]]
            P.fleece(icing, ring, 0.02, sides=6, rough=0, closed=True, name="GumdropRing")
        # a heart on the back, as at the fair
        heart = [(0.17 * math.sin(a) ** 3 * 100, 1.28 + 0.0125 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))) for a in [math.tau * j / 40 for j in range(40)]]
        P.fleece(icing, [b.at(180 + u * 1.55, z, 0.016)[0] for u, z in heart], 0.026, sides=7, rough=0, closed=True, name="Heart")
    for name in "LR":
        with f.on("fore" + name):
            for x in (0.30, 0.52):
                ring = [Vector((x + 0.035 * math.sin(a * 5), math.cos(a) * 0.272, math.sin(a) * 0.272)) for a in [math.tau * j / 40 for j in range(40)]]
                P.fleece(icing, ring, 0.026, sides=6, rough=0, closed=True, name="ArmIcing")
        with f.on("shin" + name):
            ring = [Vector((0.16 + 0.035 * math.sin(a * 5), math.cos(a) * 0.262, math.sin(a) * 0.262)) for a in [math.tau * j / 40 for j in range(40)]]
            P.fleece(icing, ring, 0.028, sides=6, rough=0, closed=True, name="LegIcing")
    with f.on("head", "hat"):
        # it was poured over the head, and ran down in drops
        def low(az):
            a = (az + 180) % 360 - 180
            base = 34 - 22 * (abs(a) / 180) ** 0.9
            return base + 9.5 * math.sin(math.radians(a * 5 + 20)) * (0.65 + 0.35 * math.cos(math.radians(a * 2.3)))

        k.cap(icing, low, lambda az, t: 0.055 + 0.03 * math.sin(math.pi * t), sides=48, rows=9, lip=0.05, name="IcingCap")
        rnd = random.Random(12)
        for i in range(24):
            az, el = rnd.uniform(0, 360), rnd.uniform(44, 80)
            p, n = k.at(az, el, 0.10)
            side = n.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0.3))).normalized()
            P.tube(surf(rnd.choice(("#e8374b", "#39b46a", "#4aa8f0", "#ffc63a", "#ff7ec0")), rough=0.4, coat=0.5), [p - side * 0.045, p + side * 0.045], 0.018, 6, (2, 2), name="Sprinkle")
        p = k.at(0, 90, 0.12)[0]
        P.blob(surf("#e0202f", rough=0.12, coat=1.0), p + Vector((0, 0, 0.07)), 0.125, sides=16, rows=10, name="Cherry")
        P.tube(surf("#4f7a2a", rough=0.7), P.curve([p + Vector(q) for q in ((0, 0, 0.17), (-0.02, 0.03, 0.29), (-0.09, 0.07, 0.40))], 3), 0.016, 6, (1, 2), name="Stalk")
    scarf(f, cloth("#ffffff", c2="#e0313c", pat="stripes", scale=(5, 0.4), sheen=0.4), long=0.95, r=0.115)
    legs(f, dough, boot_mat=dough, sole="#8a4e22", wide=1.04)
    f.about["pack"] = "#e0313c"
    return f


@outfit
def outfitPolarNap():
    """Asleep on their feet: a bear's coat to the ears, a sleeping mask, slippers."""
    f, k = person("tan", iris="#4a7fb5", brows="#2f2320", mood="calm")
    white, soft = pelt("#eef3f8", scale=(2.2, 1.8)), pelt("#ffffff", scale=(2.2, 1.8))
    sky, navy = cloth("#7cc4ee", sheen=0.6), cloth("#27406e")
    blanket = surf("#3f86d6", c2="#fff3c4", c3="#ffffff", pat="stars", scale=(1.7, 1.7), rough=1.0, sheen=0.6)
    big = [(0.60, 0.52, 0.60), (0.66, 0.66, 0.77), (0.86, 0.70, 0.81), (1.12, 0.67, 0.78), (1.38, 0.62, 0.75), (1.62, 0.58, 0.73), (1.80, 0.50, 0.66), (1.92, 0.36, 0.48), (2.0, 0.27, 0.32)]
    b = torso(f, white, rows=big)
    with f.on("torso"):
        P.patch(cloth("#cfe3f3", sheen=0.6), lambda d, v, lift=0.0: b.at(d, 1.16 + v / 100, lift), P.oval(39, 41, 34, 2.3), 0.012, 0.045, rim=0.03, name="Belly")
        P.blob(soft, (-0.74, 0, 0.94), 0.16, sides=14, rows=9, name="ShortTail")
        # the blanket is tied in front
        p, n = b.at(0, 1.80, 0.13)
        P.blob(blanket, p, (0.09, 0.11, 0.09), sides=12, rows=8, name="Knot")
        for s in (-1, 1):
            P.plait(blanket, [b.at(s * a, z, up) for a, z, up in ((62, 1.86, 0.10), (34, 1.84, 0.11), (6, 1.80, 0.13))], 0.15, 0.06, (0.9, 1.0, 0.6), sides=8, sharp=2.6, name="Corner")
            P.plait(blanket, [b.at(s * a, z, up) for a, z, up in ((3, 1.78, 0.13), (12, 1.66, 0.11), (20, 1.50, 0.09))], 0.13, 0.04, (0.4, 0.9, 1.0), sides=8, sharp=2.6, name="End")
    cape(f, blanket, cloth("#dff0fb"), long=1.22, flare=1.35, wide=0.74)
    sleeves(f, white, r=0.30)
    cuffs(f, soft, r=0.215, thick=0.10)
    hood_up(f, k, "#eef3f8", trim=soft, mat=pelt("#eef3f8", scale=(0.6, 1.8)), lift=0.12)
    with f.on("head", "hat"):
        for s in (-1, 1):
            p, n = k.at(s * 66, 50, 0.12)
            P.blob(white, p + n * 0.09, (0.09, 0.21, 0.205), rot=(s * -30, 0, 0), sides=16, rows=9, name="Ear")
            P.blob(cloth("#f2a9b5"), p + n * 0.10 + Vector((0.06, 0, 0)), (0.05, 0.13, 0.125), rot=(s * -30, 0, 0), sides=12, rows=7, name="EarIn")
        # the bear's nose over the brow
        p, n = k.at(0, 43, 0.14)
        P.blob(soft, p, (0.14, 0.19, 0.125), rot=(0, -32, 0), sides=16, rows=9, name="Snout")
        P.blob(gloss("#20222a"), p + n * 0.12 + Vector((0.01, 0, 0.035)), (0.055, 0.085, 0.058), rot=(0, -40, 0), sides=12, rows=7, name="BearNose")
        # and a sleeping mask, pushed up over its eyes
        band = [k.at(a, 58 - 26 * (1 - math.cos(math.radians(a))) * 0.5, 0.155) for a in range(0, 360, 15)]
        P.ribbon(navy, band, 0.06, 0.022, closed=True, name="MaskBand")
        for s in (-1, 1):
            P.patch(sky, lambda az, el, lift=0.0, s=s: k.at(s * 24 + az, 60 + el, lift), P.oval(25, 10, 26, 2.4), 0.155, 0.05, rim=0.035, name="SleepMask")
        closed_eyes(k, navy, az=24, el=62, lift=0.225, size=1.25)
    gloves(f, white, r=1.08)
    for name in "LR":
        with f.on("grip" + name):
            s = 1 if name == "L" else -1
            for i in range(4):
                x = 0.165 - i * 0.11
                P.gem(surf("#39404e", rough=0.3, coat=0.5), (x, -s * 0.09, 0.165), (x + 0.02, s * 0.01, 0.17), 0.03, sides=5, name="Claw")
    legs(f, white, boot_mat=sky, sole="#f6f2ea", trim=soft, wide=1.06)
    f.about["pack"] = "#5fb2e6"
    return f


@outfit
def outfitMountainCousin():
    """Came down to see what all the noise is about: snow in the fur, horns, and a scarf somebody knitted for them."""
    f = Figure()
    k = head(f, "#79acd6")
    face(f, k, iris="#ffcf3f", brows="#f4fbff", mood="glad", size=1.08)
    fur, tips = pelt("#dcebf6", scale=(1.8, 1.3)), pelt("#ffffff", scale=(1.8, 1.3))
    ice = jewel("#a9e6ff", 0.35)
    big = [(0.58, 0.54, 0.62), (0.64, 0.70, 0.81), (0.86, 0.73, 0.85), (1.14, 0.69, 0.81), (1.40, 0.65, 0.80), (1.62, 0.62, 0.80), (1.80, 0.53, 0.71), (1.92, 0.38, 0.50), (2.0, 0.28, 0.34)]
    b = torso(f, fur, rows=big)
    rnd = random.Random(21)
    with f.on("torso"):
        # long locks, one row over the other
        for j, (z, n, long, w) in enumerate(((0.90, 21, 0.36, 0.17), (1.12, 21, 0.40, 0.17), (1.34, 20, 0.42, 0.165), (1.56, 19, 0.42, 0.16), (1.78, 16, 0.40, 0.155))):
            for i in range(n):
                a = 360 * (i + 0.5 * (j % 2)) / n + rnd.uniform(-5, 5)
                p, m = b.at(a, z, 0.005)
                side = Vector((-m.y, m.x, 0)) * rnd.uniform(-0.09, 0.09)
                size = long * rnd.uniform(0.85, 1.12)
                way = [(p + side * t * t + m * (0.045 * math.sin(math.pi * t) + 0.05 * t) - Vector((0, 0, size * t)), m + Vector((0, 0, 0.25))) for t in (0, 0.3, 0.65, 1.0)]
                P.plait(tips if (i * 5 + j * 2) % 7 < 3 else fur, way, w, 0.075, (0.75, 1.0, 0.62, 0.03), sides=6, sharp=1.5, name="Lock")
    sleeves(f, fur, r=0.30)
    for name in "LR":
        for bone, spots in (("arm", ((0.04, 0.315), (0.24, 0.31), (0.44, 0.30))), ("fore", ((0.02, 0.285), (0.20, 0.275), (0.36, 0.26)))):
            with f.on(bone + name):
                for j, (x, r) in enumerate(spots):
                    for i in range(10):
                        a = math.tau * (i + 0.5 * (j % 2) + rnd.uniform(-0.2, 0.2)) / 10
                        d = Vector((0, math.cos(a), math.sin(a)))
                        turn = Vector((0, -math.sin(a), math.cos(a))) * rnd.uniform(-0.06, 0.06)
                        P.plait(tips if (i * 5 + j) % 7 < 3 else fur, [(Vector((x, 0, 0)) + d * r * 0.95, d), (Vector((x + 0.12, 0, 0)) + d * (r + 0.03), d), (Vector((x + 0.24, 0, 0)) + d * (r + 0.02) + turn, d), (Vector((x + 0.33, 0, 0)) + d * (r + 0.03) + turn * 1.6, d)], 0.15, 0.065, (0.75, 1.0, 0.62, 0.03), sides=6, sharp=1.5, name="ArmLock")
    cuffs(f, tips, r=0.22, thick=0.11)
    # a mane round the face, and a tuft that falls into it
    c = (170, 70, 0.08)
    rows = []
    for az in (62, 84, 108, 134, 160, 186, 212, 238, 262, 284, 300):
        rows.append((0.19, [c, (az, 40, 0.13), (az, 8, 0.17), (az + rnd.uniform(-5, 5), -24 + rnd.uniform(-6, 6), 0.27)]))
    for az, el in ((40, 22), (22, 33), (4, 30), (-16, 36), (-38, 20)):
        rows.append((0.165, [c, (az * 0.7, 72, 0.17), (az, (el + 70) / 2, 0.18), (az + 4, el, 0.15)]))
    strands(f, k, "#e8f3fb", rows, mat=tips, group="hair")
    beard(f, k, "#eef7fd", 0.9)
    with f.on("head"):
        for s in (-1, 1):
            # teeth that do not fit in
            p, n = k.at(s * 9, -23, 0.02)
            P.gem(surf("#fffdf5", rough=0.3, coat=0.4), p, p + n * 0.02 + Vector((0, 0, 0.095)), 0.03, sides=6, name="Tusk")
        for az, long in ((-24, 0.13), (-8, 0.18), (10, 0.15), (26, 0.12)):
            p, n = k.at(az, -56, 0.13)
            P.gem(ice, p, p + Vector((0.03, 0, -long)), 0.035, sides=6, waist=0.2, name="Icicle")
    horns(f, k, "#6f7f96", way=((58, 34, 0.02), (72, 34, 0.22), (80, 48, 0.40), (74, 68, 0.52), (60, 84, 0.60)), r=(0.13, 0.12, 0.09, 0.055, 0.012))
    scarf(f, surf("#d8323c", c2="#f7efe2", pat="nordic", scale=(2.2, 1.2), rough=1.0, sheen=0.5), long=1.05, r=0.12, fringe="#f7efe2")
    hands = skin("#79acd6")
    gloves(f, hands, r=1.12)
    legs(f, fur, boot_mat=hands, sole="#4f7ea8", trim=tips, wide=1.08)
    f.about["pack"] = "#d8323c"
    return f


# ------------------------------------------------------------------ the ones that come with the pass


@outfit
def outfitEmberFox():
    """Keeps the fire going: a fox's hood, soot on the paws, and a tail that glows at its tip."""
    f, k = person("warm", iris="#e08a1e", brows="#6b2c12", mood="sly")
    orange, cream, soot = "#e06428", pelt("#fff0da"), surf("#2f2321", rough=0.9, sheen=0.4, pat="hairs", scale=(2, 2))
    fur = pelt(orange, scale=(2.2, 1.8))
    ember = surf("#ff8a24", c2="#ffe08a", c3="#ff4d12", pat="flames", scale=(1.6, 1.2), rough=0.7, glow=0.75)
    coat = cloth("#d95a22", sheen=0.6)
    b = torso(f, coat)
    with f.on("torso"):
        bib = [(34 * math.sin(math.tau * i / 36) * (1.0 if math.cos(math.tau * i / 36) > 0 else (1 + math.cos(math.tau * i / 36) * 0.62)), 34 * math.cos(math.tau * i / 36)) for i in range(36)]
        P.patch(cream, lambda d, v, lift=0.0: b.at(d, 1.52 + v / 100, lift), bib[::-1], 0.012, 0.06, rim=0.03, name="Bib")
        for z, spots in ((1.62, (-31, -20, 20, 31)), (1.46, (-26, -15, -4, 7, 18, 28)), (1.32, (-16, -6, 5, 15)), (1.22, (-5, 5))):
            for a in spots:
                p, n = b.at(a, z, 0.05)
                P.plait(cream, [(p + n * 0.03 * math.sin(math.pi * t) + Vector((0, -a * 0.0011 * t, -0.23 * t)), n) for t in (0, 0.35, 0.7, 1.0)], 0.10, 0.045, (0.7, 1.0, 0.6, 0.03), sides=6, sharp=1.5, name="BibTuft")
        b.hoop(cream, 0.73, 0.055, 0.14, lift=0.03, name="Hem")
    sleeves(f, coat, r=0.272, forearm=soot)
    cuffs(f, pelt("#3a2b28"), r=0.195, thick=0.09)
    belt(f, b, "#4a2a18", z=1.0, buckle="#f3b04a")
    with f.on("torso"):
        # embers in a glass, on the belt
        p, n = b.at(-52, 0.98, 0.10)
        P.blob(ember, p, (0.075, 0.075, 0.095), sides=10, rows=7, name="Embers")
        for dz in (-0.10, 0.10):
            P.blob(metal("#f3b04a", 0.25), p + Vector((0, 0, dz)), (0.08, 0.08, 0.025), power=3, sides=10, rows=5, name="JarRim")
    hood_up(f, k, orange, trim=cream, mat=pelt(orange, scale=(0.6, 1.8)), lift=0.11, peak=0.05)
    beast_ears(f, k, fur, cream, tip=soot, long=0.42, wide=0.21)
    with f.on("head", "hat"):
        p, n = k.at(0, 43, 0.14)
        P.blob(cream, p, (0.12, 0.13, 0.085), rot=(0, -35, 0), sides=14, rows=8, name="Muzzle")
        P.blob(gloss("#1c1513"), p + n * 0.10 + Vector((0.02, 0, 0.03)), (0.042, 0.055, 0.04), rot=(0, -40, 0), sides=10, rows=6, name="FoxNose")
        closed_eyes(k, surf("#2f2321", rough=0.6), az=23, el=57, lift=0.135)
        for s in (-1, 1):
            # pale cheeks on the hood
            for i, (az, el) in enumerate(((66, 12), (72, -4), (74, -20))):
                p, n = k.at(s * az, el, 0.10)
                P.plait(cream, [(p, n), (p + Vector((-0.05, s * 0.10, -0.04)), n), (p + Vector((-0.12, s * 0.20, -0.10)), n)], 0.09, 0.05, (0.8, 1.0, 0.08), sides=6, sharp=1.7, name="CheekTuft")
    bushy_tail(f, (fur, fur, ember))
    gloves(f, soot)
    legs(f, "#4a2e26", boot_mat=soot, sole="#1c1513", trim=pelt("#3a2b28"))
    f.about["pack"] = "#7a3a1c"
    return f


@outfit
def outfitSnowOwl():
    """Flies without a sound: a cloak of white feathers, and a hood that never shuts its eyes."""
    f, k = person("pale", iris="#e79a1c", brows="#9a959c", mood="calm")
    white = surf("#f6f5f1", c2="#a9a5ae", pat="feathers", scale=(2.6, 2.8), rough=1.0, sheen=0.4)
    plain, pale, grey, dark = cloth("#fbfaf7", sheen=0.5), cloth("#dcd9e2", sheen=0.5), cloth("#8f8b96", sheen=0.4), cloth("#4c4853")
    amber = gloss("#ffab1e", glow=0.35, coat=0.8)
    b = torso(f, white)
    skirt(f, white, z0=0.50, z1=1.0, folds=0)
    sleeves(f, plain, r=0.26)
    cuffs(f, pelt("#ffffff"), r=0.185, thick=0.085)
    rnd = random.Random(5)
    with f.on("torso"):
        # the cloak: three rows of feathers, the longest at the back
        for j, (z, n, long, w, r) in enumerate(((1.42, 30, 0.42, 0.15, 0.17), (1.60, 28, 0.42, 0.15, 0.14), (1.78, 25, 0.40, 0.145, 0.08), (1.92, 18, 0.34, 0.135, 0.04))):
            ring = []
            for i in range(n):
                a = 360 * (i + 0.5 * (j % 2)) / n
                back = 0.5 - 0.5 * math.cos(math.radians(a))
                p, m = b.at(a, z, r)
                size = long * (0.92 + 0.55 * back ** 1.5) * rnd.uniform(0.95, 1.05)
                shade = grey if (i * 7 + j * 3) % 6 == 0 else pale if (i * 5 + j) % 4 == 0 else plain
                P.plait(shade, [(p + Vector((m.x * 0.42 * q, m.y * 0.42 * q, -q * 0.92)) * size + m * 0.05 * math.sin(math.pi * q), m + Vector((0, 0, 0.5))) for q in (0, 0.35, 0.74, 1.0)], w, 0.032, (0.75, 1.0, 0.95, 0.14), sides=6, sharp=1.7, name="Feather")
                ring.append((p, m))
    collar(f, pelt("#ffffff"), r=0.15)
    hood_up(f, k, "#f6f5f1", trim=pelt("#ffffff"), mat=surf("#f6f5f1", c2="#b4b0ba", pat="feathers", scale=(0.7, 2.2), rough=1.0, sheen=0.4), lift=0.12, peak=0.04)
    with f.on("head", "hat"):
        for s in (-1, 1):
            p, n = k.at(s * 24, 59, 0.12)
            for i in range(14):
                # a wheel of small feathers round each eye
                a = math.tau * i / 14
                u = n.cross(Vector((0, 0, 1))).normalized()
                d = u * math.cos(a) + n.cross(u) * math.sin(a)
                P.plait(plain if i % 2 else cloth("#dcd8de"), [(p + d * r + n * h, n) for r, h in ((0.10, 0.035), (0.17, 0.03), (0.235, -0.01))], 0.05, 0.022, (0.9, 1.0, 0.2), sides=5, sharp=1.7, name="Wheel")
            P.disc(dark, p + n * 0.01, n, 0.152, 0.045, sides=18, dome=0.1, name="EyeRim")
            P.disc(amber, p + n * 0.05, n, 0.128, 0.022, sides=18, dome=0.2, name="OwlEye")
            P.disc(gloss("#17130f"), p + n * 0.085, n, 0.07, 0.014, sides=14, dome=0.2, name="Pupil")
            P.blob(light("#ffffff", 1.0), p + n * 0.108 + Vector((0, 0.035, 0.035)), 0.02, sides=8, rows=5, name="OwlGlint")
            # the tufts over them
            q, m = k.at(s * 44, 72, 0.12)
            for i, (long, w) in enumerate(((0.34, 0.10), (0.25, 0.085))):
                P.plait(grey if i else plain, [(q + Vector((-0.05 * t - 0.03 * i, s * (0.17 + 0.05 * i) * t, long * t)), Vector((1, 0, 0.2))) for t in (0, 0.4, 0.75, 1.0)], w, 0.045, (0.9, 1.0, 0.65, 0.06), sides=6, name="Tuft")
        p, n = k.at(0, 48, 0.14)
        P.gem(surf("#f2b23a", rough=0.35, coat=0.5), p + Vector((0, 0, 0.075)), p + n * 0.13 + Vector((0.05, 0, -0.075)), 0.062, sides=6, waist=0.3, name="Beak")
    gloves(f, leather("#6a6472"))
    legs(f, white, "#e2a838", "#8a5a16", trim=pelt("#ffffff"), wide=1.02)
    f.about["pack"] = "#8f8b96"
    return f


@outfit
def outfitWindUpGuard():
    """Off the shelf at midnight: a tall hat, more gold than cloth, and a key in the back that never stops."""
    f, k = person("light", iris="#2f6fc0", brows="#2a1a14", mood="brave", hat=24, blush=False, mouth=True)
    hair_short(f, k, "#33201a", 0.03)
    red, white, navy = cloth("#d11f2c", sheen=0.5), cloth("#fbf7ee", sheen=0.3), cloth("#1f2d5c", sheen=0.4)
    gold, black = metal("#f2c14a", 0.2), surf("#15161b", rough=0.3, coat=0.8)
    with f.on("head"):
        # painted cheeks, and a moustache with its ends turned up
        for s in (-1, 1):
            P.patch(surf("#f0565a", rough=0.5, coat=0.3), lambda az, el, lift=0.0: k.at(az, el, lift), P.oval(7.5, 7.0, 20, mid=(s * 42, -14)), 0.006, 0.006, rim=0.006, name="Cheek")
            P.plait(hair_mat("#33201a"), on_skull(k, [(s * 1.5, -17.5, 0.05), (s * 11, -19.5, 0.065), (s * 21, -17.5, 0.06), (s * 28, -10, 0.055), (s * 25, -5, 0.05)], 3), 0.05, 0.036, (0.8, 1.1, 0.95, 0.6, 0.2), sides=8, name="Moustache")
    b = torso(f, red, rows=COAT)
    skirt(f, red, z0=0.60, z1=1.0, wide=0.96)
    sleeves(f, red, r=0.265)
    cuffs(f, navy, r=0.19, kind="band")
    stripe_front(f, b, navy, wide=0.30, z0=0.98, z1=1.84, lift=0.0)
    with f.on("torso"):
        for i, z in enumerate((1.14, 1.30, 1.46, 1.62, 1.77)):
            w = 21 + i * 1.6
            P.plait(gold, [b.at(w * t, z + 0.02 * abs(t), 0.045) for t in (-1, -0.5, 0, 0.5, 1)], 0.03, 0.022, (1, 1, 1, 1, 1), sides=6, name="Braid")
            for s in (-1, 0, 1):
                p, n = b.at(s * w, z + 0.02 * abs(s), 0.05)
                P.blob(gold, p, 0.042, sides=10, rows=6, name="Knob")
    for s in (-1, 1):
        strap(f, b, white, wide=0.10, side=s, frm=(44, 0.98), to=(150, 1.75), lift=0.065)
    belt(f, b, "#fbf7ee", z=0.99, buckle="#f2c14a", mat=white, lift=0.03)
    epaulettes(f, gold)
    collar_ring = [(Vector((math.cos(math.radians(a)) * 0.34 + 0.02, math.sin(math.radians(a)) * 0.38, 1.95)), Vector((math.cos(math.radians(a)), math.sin(math.radians(a)), 0.2))) for a in range(0, 360, 18)]
    with f.on("torso"):
        P.ribbon(navy, collar_ring, 0.16, 0.05, closed=True, name="StandCollar")
        P.ribbon(gold, [(p + Vector((0, 0, 0.075)), n) for p, n in collar_ring], 0.035, 0.06, closed=True, name="CollarEdge")
        # the key
        r = Vector((-0.60, 0, 1.42))
        P.tube(gold, [r + Vector((0.06, 0, 0)), r + Vector((-0.20, 0, 0.02)), r + Vector((-0.46, 0, 0.05))], 0.062, 10, (2, 2), name="KeyStem")
        P.disc(gold, r + Vector((-0.02, 0, 0)), (-1, 0, 0), 0.16, 0.05, sides=16, name="KeyPlate")
        turn = math.radians(24)
        for s in (-1, 1):
            ring = []
            for a in [math.tau * i / 20 for i in range(20)]:
                y, z = s * (0.25 + 0.20 * math.cos(a)), 0.20 * math.sin(a)
                ring.append(r + Vector((-0.60, y * math.cos(turn) - z * math.sin(turn), 0.06 + y * math.sin(turn) + z * math.cos(turn))))
            P.fleece(gold, ring, 0.072, sides=9, rough=0, closed=True, name="KeyBow")
        P.blob(gold, r + Vector((-0.56, 0, 0.06)), (0.09, 0.10, 0.10), sides=12, rows=8, name="KeyMiddle")
    # a tall hat with a plate and a plume
    with f.on("head", "hat"):
        z = 0.24
        turned(black, [(0.545, z), (0.565, z + 0.02), (0.555, z + 0.20), (0.53, z + 0.52), (0.56, z + 0.74), (0.575, z + 0.78), (0.54, z + 0.80), (0.0, z + 0.81)], k.mid, 30, name="Shako", lean=7)
        turned(gold, [(0.56, z + 0.01), (0.59, z + 0.02), (0.585, z + 0.11), (0.55, z + 0.12)], k.mid, 30, start="open", end="open", name="LowBand", lean=7)
        turned(red, [(0.55, z + 0.66), (0.59, z + 0.67), (0.60, z + 0.77), (0.565, z + 0.785)], k.mid, 30, start="open", end="open", name="HighBand", lean=7)
        P.blob(black, k.mid + Vector((0.50, 0, z + 0.05)), (0.24, 0.37, 0.03), rot=(0, 16, 0), power=2.4, sides=20, rows=6, name="Peak", bend=lambda v: Vector((v.x, v.y, v.z - 0.45 * v.y * v.y)))
        q, n = k.mid + Vector((0.50, 0, z + 0.40)), Vector((1, 0, 0.12))
        P.star(gold, q, n, 0.19, 0.035, points=8, inner=0.62, name="Plate")
        P.blob(jewel("#e2355a", 0.4), q + n * 0.045, (0.03, 0.055, 0.055), sides=10, rows=6, name="PlateStone")
        for s in (-1, 1):
            P.plait(gold, [(k.mid + Vector((0.46 - 0.10 * abs(t), s * (0.08 + 0.45 * t), z + 0.70 - 0.30 * math.sin(math.pi * t * 0.62))), Vector((1, s * t, 0.1))) for t in (0, 0.3, 0.6, 0.85, 1.05)], 0.026, 0.03, (1, 1, 1, 1, 1), sides=6, name="Cord")
        foot = k.mid + Vector((0.30, 0, z + 0.80))
        for ring, (n, r, long, m) in enumerate(((9, 0.17, 0.40, pelt("#e02836")), (8, 0.13, 0.50, pelt("#ffffff")), (4, 0.06, 0.60, pelt("#ffffff")))):
            for i in range(n):
                a = math.tau * (i + 0.5 * ring) / n
                d = Vector((math.cos(a), math.sin(a), 0))
                P.plait(m, [(foot + d * r * w + Vector((-0.05 * t, 0, long * t)), d + Vector((0, 0, 0.1))) for t, w in ((0, 0.2), (0.35, 0.95), (0.7, 1.0), (1.0, 0.55))], 0.11, 0.07, (0.5, 1.0, 0.9, 0.05), sides=6, sharp=1.6, name="Plume")
        P.blob(gold, foot + Vector((0, 0, 0.01)), (0.09, 0.09, 0.06), sides=10, rows=6, name="PlumeCup")
    gloves(f, white)
    legs(f, white, boot_mat=black, sole="#0d0e11")
    with f.on("hips"):
        pass
    f.about["pack"] = "#1f2d5c"
    return f


@outfit
def outfitAfterglow():
    """The last one down the mountain: black from head to foot, one side cyan, the other pink."""
    f = Figure()
    k = head(f, "#0f1118", nose=False, ears=False)
    suit = surf("#171a24", rough=0.38, coat=0.5, sheen=0.1)
    panel = surf("#262b3a", c2="#1b1f2b", pat="carbon", scale=(5, 5), rough=0.35, coat=0.7)
    shell = surf("#1a1d28", rough=0.12, coat=1.0)
    cyan, pink = light("#27f0ff", 1.35), light("#ff39c8", 1.35)
    tint = {1: surf("#0f5f78", c2="#0b465a", pat="carbon", scale=(5, 5), rough=0.3, coat=0.8), -1: surf("#7c1766", c2="#5c0f4c", pat="carbon", scale=(5, 5), rough=0.3, coat=0.8)}
    side = {1: cyan, -1: pink}
    b = torso(f, suit)
    with f.on("torso"):
        for s in (-1, 1):
            for d in (0, 180):
                turn = s if d == 0 else -s
                P.shield(lambda a, z, l: b.at(a, z, l), tint[s], tuple(sorted((d + turn * 7, d + turn * 60))), (1.16, 1.86), 0.02, 0.05, 6, 7, name="Half")
                P.shield(lambda a, z, l: b.at(a, z, l), panel, tuple(sorted((d + turn * 7, d + turn * 52))), (0.90, 1.12), 0.02, 0.04, 6, 4, name="Fauld")
    sleeves(f, suit, r=0.268)
    for name, s in (("L", 1), ("R", -1)):
        pauldrons(f, tint[s], n=1, r=0.40, sides=name)
    bracers(f, shell, r=0.235)
    belt(f, b, "#0f1118", z=0.98, buckle=None, mat=shell)

    def lit(m, way, wide, up=0.078):
        """A line of light on the jacket. way: (angle, height)."""
        spots = [b.at(a, z, up) for a, z in P.smooth(way, 3)]
        P.plait(m, spots, wide, 0.024, (0.55, 1, 1, 1, 1, 0.55), sides=6, sharp=3, name="Glow")

    with f.on("torso"):
        for s in (-1, 1):
            m = side[s]
            # down from the shoulder and in to the middle, front and back, and once round the hip
            for turn, at in ((0, s), (180, -s)):
                lit(m, [(turn + at * a, z) for a, z in ((46, 1.86), (38, 1.70), (22, 1.52), (12, 1.36), (11, 1.20))], 0.045)
            lit(m, [(s * a, 1.03) for a in (12, 36, 60, 90, 120, 146, 168)], 0.05)
        p, n = b.at(0, 1.60, 0.08)
        P.disc(shell, p, n, 0.10, 0.03, sides=6, name="Core")
        P.disc(light("#ffffff", 1.1), p + n * 0.03, n, 0.055, 0.014, sides=6, name="CoreLight")
    for name, s in (("L", 1), ("R", -1)):
        m = side[s]
        with f.on("arm" + name):
            ring = [(Vector((0.135, math.cos(a) * 0.385, 0.02 + math.sin(a) * 0.385)), Vector((0.4, math.cos(a), math.sin(a)))) for a in [math.tau * j / 20 for j in range(20)]]
            P.ribbon(m, ring, 0.055, 0.024, closed=True, name="PadGlow")
            for q in (60, 120):
                a = math.radians(q)
                P.ribbon(m, [(Vector((x, math.cos(a) * 0.285, math.sin(a) * 0.285)), Vector((0, math.cos(a), math.sin(a)))) for x in (0.24, 0.42, 0.60, 0.74)], 0.05, 0.02, name="ArmGlow")
        with f.on("fore" + name):
            a = math.radians(90)
            P.ribbon(m, [(Vector((x, math.cos(a) * 0.262, math.sin(a) * 0.262)), Vector((0, math.cos(a), math.sin(a)))) for x in (0.20, 0.34, 0.48, 0.58)], 0.07, 0.024, name="ForeGlow")
        with f.on("shin" + name):
            ring = [(Vector((0.12, math.cos(a) * 0.268, math.sin(a) * 0.268)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * j / 16 for j in range(16)]]
            P.ribbon(m, ring, 0.06, 0.024, closed=True, name="BootGlow")
        with f.on("foot" + name):
            P.fleece(m, [Vector((0.13 + math.cos(a) * 0.375, math.sin(a) * 0.232, -0.075)) for a in [math.tau * j / 22 for j in range(22)]], 0.022, sides=6, rough=0, closed=True, name="SoleGlow")
    # a helmet, and what the visor shows: they are smiling
    with f.on("head", "hat"):
        k.cap(shell, lambda a: -58, lambda a, t: 0.10 + 0.02 * math.sin(math.pi * t), sides=32, rows=12, lip=0.05, name="Helmet")
    with f.on("head"):
        at = lambda az, el, lift: k.at(az, el, lift)
        P.shield(at, surf("#0a0c14", rough=0.05, coat=1.0), (-63, 63), (-40, 34), 0.10, 0.055, 14, 9, name="Visor")
        for s in (-1, 1):
            P.plait(side[s], on_skull(k, [(s * 63, 22, 0.135), (s * 70, 4, 0.135), (s * 66, -20, 0.135), (s * 50, -39, 0.135), (s * 20, -45, 0.135)], 3), 0.036, 0.026, (0.4, 1, 1, 1, 0.4), sides=6, name="Rim")
            p, n = k.at(s * 92, 4, 0.12)
            P.disc(panel, p, n, (0.15, 0.15), 0.05, sides=20, dome=0.1, name="EarCap")
            P.disc(side[s], p + n * 0.05, n, 0.075, 0.012, sides=16, name="EarLight")
    f.about["eyes"] = round(k.at(23, 2)[0].z, 3)
    for s in (-1, 1):
        with f.on("eyes"):
            P.plait(light("#eafcff", 1.5), on_skull(k, [(s * 23 - 12, -5, 0.165), (s * 23, 9, 0.168), (s * 23 + 12, -5, 0.165)], 4), 0.044, 0.018, (0.7, 1.0, 0.7), sides=8, name="VisorEye")
    with f.on("head", "hat"):
        for s in (-1, 1):
            # two fins that run back over the crown
            pts = [k.at(s * 30, 40, 0.13), k.at(s * 42, 62, 0.17), k.at(s * 112, 66, 0.21), k.at(s * 148, 42, 0.24), k.at(s * 160, 16, 0.25)]
            P.plait(shell, [(p, n) for p, n in pts], 0.05, 0.12, (0.3, 0.8, 1.1, 1.1, 0.3), sides=8, name="Fin")
            P.plait(side[s], [(p + n * 0.062, n) for p, n in pts], 0.036, 0.024, (0.3, 1, 1, 1, 0.3), sides=6, name="FinGlow")
    # what stays behind of them on the way down
    root = Vector((-0.52, 0, 1.78))
    f.about["tail"] = [[round(v, 3) for v in root], [-0.92, 0, 1.66], [-1.30, 0, 1.58]]
    for s in (-1, 1):
        for i, (y, w) in enumerate(((0.10, 0.075), (0.27, 0.055))):
            pts = [(root + Vector((-0.40 * t, s * (y + 0.05 * t) + 0.03 * math.sin(t * 2.4 + i), -0.10 * t + 0.05 * math.sin(t * 2.8 + i + s))), Vector((0.2, 0.1 * s, 1))) for t in (0, 0.5, 1.0, 1.5, 2.0, 2.5, 3.0 - 0.4 * i)]
            for bone, a, c in (("tail1", 0, 3), ("tail2", 2, 5), ("tail3", 4, 7)):
                with f.on(bone):
                    P.plait(side[s], pts[a:c], w, 0.022, [1.0 - 0.14 * q for q in range(a, c)], sides=6, sharp=2.6, turns=2, name="Trail")
    gloves(f, panel, wrist=suit)
    legs(f, suit, boot_mat=shell, sole="#0b0c11")
    f.about["pack"] = "#262b3a"
    return f


@outfit
def outfitLongNight():
    """Not somebody who comes out at night: the night. Stars in the robe, northern lights for a cloak, the moon at their back."""
    f = Figure()
    k = head(f, "#141a44", nose=False, ears=False)
    glow_eyes(f, k, "#d9f8ff", 1.12, slant=9, shade="#0b1030")
    night = surf("#19205a", c2="#ffffff", c3="#86b4ff", pat="stars", scale=(2.4, 2.4), rough=0.7, sheen=0.7)
    deep = cloth("#0f1440", sheen=0.7)
    aurora = surf("#1f3f8a", c2="#46f5bd", c3="#b45cff", pat="aurora", scale=(1.0, 1.0), rough=0.6, sheen=0.4, glow=0.6)
    silver, moon, ice = metal("#e6ecfa", 0.18), light("#fff6dc", 1.05), jewel("#a6ecff", 0.7)
    b = torso(f, night)
    skirt(f, night, z0=0.24, z1=1.0, wide=1.02, folds=9)
    robe_sleeves(f, night, aurora, r=0.265, flare=1.65)
    stripe_front(f, b, deep, wide=0.26, z0=0.74, z1=1.78)
    with f.on("torso"):
        # the moon in its phases, down the front
        for i, z in enumerate((1.20, 1.36, 1.52, 1.68)):
            p, n = b.at(0, z, 0.03)
            P.disc(moon if i == 3 else silver, p, n, 0.05 + 0.012 * (i == 3), 0.022, sides=14, name="Phase")
        b.hoop(silver, 1.0, 0.03, 0.09, lift=0.03, name="Girdle")
        p, n = b.at(0, 1.0, 0.07)
        P.disc(silver, p, n, 0.12, 0.03, sides=18, name="Buckle")
        P.disc(ice, p + n * 0.03, n, 0.078, 0.02, sides=16, dome=0.4, name="BuckleStone")
        # a collar of ice that stands up round the neck
        for i in range(11):
            a = math.radians(62 + 236 * i / 10)
            d = Vector((math.cos(a), math.sin(a), 0))
            high = 0.42 + 0.20 * max(0, -d.x)
            q = Vector((d.x * 0.42 - 0.02, d.y * 0.50, 1.86))
            P.gem(ice if i % 2 == 0 else silver, q, q + d * 0.24 + Vector((0, 0, high * (1.0 if i % 2 == 0 else 0.72))), 0.085 if i % 2 == 0 else 0.06, sides=6, waist=0.5, name="CollarIce")
    with f.on("torso"):
        for s in (-1, 1):
            # shoulders like two more moons
            P.blob(silver, (0.0, s * 0.62, 1.84), (0.27, 0.23, 0.085), rot=(s * -24, 0, 0), power=2.3, sides=20, rows=8, name="Shoulder")
            P.blob(night, (0.0, s * 0.62, 1.885), (0.20, 0.17, 0.075), rot=(s * -24, 0, 0), power=2.3, sides=18, rows=8, name="ShoulderIn")
    cape(f, aurora, deep, long=1.52, flare=1.5, wide=0.68)
    # hair like the lights in the sky
    c = (150, 76, 0.07)
    rows = []
    for az, el, up in ((64, -16, 0.13), (48, 8, 0.12), (32, 26, 0.12), (12, 34, 0.12), (-10, 36, 0.12), (-30, 27, 0.12), (-48, 9, 0.12), (-66, -14, 0.13)):
        rows.append((0.155, [c, (az * 0.8, 66, 0.13), (az, (el + 54) / 2, 0.14), (az * 1.05, el, up)]))
    for az in (90, 114, 138, 162, 186, 210, 234, 258):
        rows.append((0.18, [c, (az, 56, 0.11), (az, 20, 0.14), (az, -28, 0.20)]))
    flow = surf("#2f62c4", c2="#5dffcb", c3="#c878ff", pat="aurora", scale=(0.5, 1.4), rough=0.6, sheen=0.4, glow=0.55, kind=HAIR)
    strands(f, k, "#2f62c4", rows, mat=flow)
    with f.on("head", "hat"):
        # a crown of icicles that point up
        ring = [k.at(a, 40 - 14 * (1 - math.cos(math.radians(a))) * 0.5, 0.15) for a in range(0, 360, 12)]
        P.ribbon(silver, ring, 0.075, 0.035, closed=True, name="Circlet")
        for a, high, r in ((0, 0.62, 0.075), (22, 0.40, 0.055), (-22, 0.40, 0.055), (44, 0.50, 0.062), (-44, 0.50, 0.062), (68, 0.32, 0.05), (-68, 0.32, 0.05), (92, 0.38, 0.052), (-92, 0.38, 0.052)):
            p, n = k.at(a, 41 - 14 * (1 - math.cos(math.radians(a))) * 0.5, 0.15)
            P.gem(ice, p, p + n * high * 0.22 + Vector((-0.04, 0, high)), r, sides=6, waist=0.35, name="Icicle")
        p, n = k.at(0, 37, 0.19)
        P.blob(moon, p, (0.045, 0.07, 0.07), sides=14, rows=8, name="BrowMoon")
        # the moon behind the head
        big = k.mid + Vector((-0.62, 0, 0.36))
        crescent = []
        for i in range(17):
            t = i / 16
            a = math.radians(-52 - 256 * t + 180)
            crescent.append((big + Vector((-0.05, math.cos(a) * 0.80, math.sin(a) * 0.80)), Vector((1, 0, 0))))
        P.plait(moon, crescent, 0.155, 0.07, [0.06 + 0.94 * math.sin(math.pi * i / 16) ** 0.8 for i in range(17)], sides=8, sharp=2.0, turns=4, name="Moon")
    with f.on("bob", "hat"):
        # and stars that hang in it
        for y, z, r in ((0.10, 0.34, 0.11), (-0.24, 0.10, 0.075), (0.36, 0.02, 0.06)):
            P.star(light("#e9f7ff", 1.3), big + Vector((0.10, y, z + 0.05)), Vector((1, 0, 0.1)), r, 0.03, points=4, inner=0.34, name="Star")
    f.about["bob"] = [round(v, 3) for v in big + Vector((0, 0, 0.8))]
    gloves(f, surf("#dfe6f7", rough=0.3, coat=0.5), wrist=deep)
    legs(f, deep, boot_mat=surf("#1a2160", rough=0.3, coat=0.7), sole="#0a0d2a", trim=None)
    f.about["pack"] = "#1f3f8a"
    return f
