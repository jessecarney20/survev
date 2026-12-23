"""
The clothes: one function for each skin, named after what the game calls it (people.py).

What they are made of is in people_body.py. A skin is told by its head and its shoulders: that is
what one sees of somebody from so high up. Materials with a `slot` take the colours of whichever
skin has no figure of its own (client/src/people/people.ts).
"""

import math
import os
import random
import sys

from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people_kit as P  # noqa: E402
from people_body import *  # noqa: E402, F403
from people_season import SEASON  # noqa: E402

OUTFITS = {**SEASON}


def outfit(f):
    OUTFITS[f.__name__] = f
    return f


@outfit
def outfitBase():
    """The survivor: a quilted ski jacket, goggles pushed up on tousled hair."""
    f, k = person(iris="#7a4a2a", brows="#4a2c19", mood="brave")
    hair_messy(f, k, "#7b4726")
    goggles(f, k)
    main, fleece, brown = cloth("#f0a032", slot="main"), wool("#fff8ea"), leather("#7b4a2a")
    teal, cream = cloth("#1f7f86", slot="second"), cloth("#fff1d2")
    b = torso(f, main, puffs=4, bands=((1.30, cream), (1.58, teal)))
    puffed_sleeves(f, (teal, cream, main, main))
    cuffs(f, fleece)
    collar(f, fleece)
    hood_down(f, main, fleece)
    with f.on("torso"):
        b.hoop(fleece, 0.73, 0.055, 0.14, lift=0.03, name="Hem")
    stripe_front(f, b, brown, z0=0.8, z1=1.72, lift=0.035)
    buttons(f, b, "#fbe6b8", (0.95, 1.22, 1.5), size=0.05)
    patches(f, main, flap=brown, body=b)
    gloves(f, leather("#8a5836", slot="glove"))
    legs(f, "#3d4d66", "#74452a", trim=fleece)
    return f


# ------------------------------------------------------------------ the classes, and leaders


def trooper(main, dark, light_, tone="light", hair="#4a3324", eyes="#4a3524", hat=None):
    """A field jacket with pockets and a belt: what the six classes have in common."""
    f, k = person(tone, iris=eyes, brows=mixed(hair, "#000000", 0.35), mood="brave", hat=hat)
    m, d = cloth(main, pat="weave", scale=(9, 9)), cloth(dark)
    b = torso(f, m, rows=COAT, bands=((1.62, d),))
    sleeves(f, m, r=0.272, arm=d)
    cuffs(f, d, r=0.185, kind="band")
    belt(f, b, "#2b2f38", z=1.02)
    patches(f, m, deg=40, z=1.36, size=(0.045, 0.15, 0.12), body=b, flap=d)
    stripe_front(f, b, d, wide=0.09, z0=0.72, z1=1.66)
    gloves(f, leather(light_))
    legs(f, mixed(dark, "#1c2230", 0.45), "#3a3f4a", "#1c1f26")
    f.about["pack"] = dark
    return f, k, b


@outfit
def outfitDemo():
    """Demolition: a belt of grenades and a welder's mask pushed up."""
    f, k, b = trooper("#c76a67", "#8f3430", "#5a2b2a", hair="#2b2320")
    hair_short(f, k, "#2b2320")
    beard(f, k, "#2b2320", 0.6)
    strap(f, b, leather("#4b2c1a"), wide=0.17)
    olive = surf("#66752f", rough=0.5, pat="quilt", scale=(3, 6))
    with f.on("torso"):
        for d, z in ((-30, 1.10), (-13, 1.29), (6, 1.47)):
            p, n = b.at(d, z, 0.11)
            P.blob(olive, p, (0.08, 0.08, 0.105), sides=12, rows=8, name="Grenade")
            P.blob(metal("#c9ced8"), p + Vector((0, 0, 0.12)), (0.035, 0.035, 0.03), sides=8, rows=5, name="Cap")
    with f.on("head", "hat"):
        steel = metal("#4d5461", 0.4)
        P.shield(lambda a, e, o: k.at(a, e, o), steel, (-62, 62), (24, 78), 0.11, 0.06, 9, 7, name="Mask")
        P.shield(lambda a, e, o: k.at(a, e, o), gloss("#ff9d3a", glow=0.25), (-30, 30), (40, 54), 0.17, 0.02, 7, 4, name="Window")
        P.ribbon(leather("#2b2f38"), [k.at(a, 26, 0.09) for a in range(0, 360, 15)], 0.09, 0.03, closed=True, name="Strap")
    return f


@outfit
def outfitTank():
    """The heavy one: amber armour on everything."""
    f, k, b = trooper("#c8953f", "#7a5316", "#4a3413", tone="tan", hair="#1d1712", hat=22)
    hair_short(f, k, "#1d1712", 0.03)
    amber, steel = gloss("#eeb04e"), metal("#5a606c", 0.4)
    plates(f, amber, steel, lift=0.05, thick=0.09)
    pauldrons(f, amber, steel, n=3, r=0.44)
    bracers(f, amber, steel, r=0.25)
    with f.on("head", "hat"):
        k.cap(amber, lambda a: 22, lambda a, t: 0.13, sides=26, rows=7, name="Helm")
        P.plait(steel, [k.at(0, e, 0.15) for e in (24, 44, 66, 84)] + [k.at(180, e, 0.15) for e in (66, 44, 22)], 0.09, 0.06, (0.7, 1, 1, 0.7), sides=8, sharp=2, name="Crest")
        P.fleece(steel, [k.at(a, 22, 0.13)[0] for a in range(0, 360, 14)], 0.045, sides=8, rough=0, closed=True, name="Rim")
    return f


@outfit
def outfitMedic():
    """The medic: a white coat over orchid, a beret with a cross."""
    f, k = person("brown", iris="#3a2418", brows="#1f1511", mood="calm", hat=26)
    hair_curly(f, k, "#2b1a15", 0.14)
    white, orchid = cloth("#fdf6fb"), cloth("#c750c7")
    b = torso(f, white, rows=COAT, bands=((1.70, orchid),))
    skirt(f, white, z0=0.50, z1=1.0, wide=0.98)
    sleeves(f, white, r=0.268)
    cuffs(f, orchid, r=0.185, kind="band")
    belt(f, b, "#a937a9", z=1.04)
    cross = ([(-1, 0), (0, 0), (1, 0)], [(0, -1), (0, 0), (0, 1)])
    draw(f, b, 180, 1.42, cross, light("#e8365d", 0.15), size=0.17, wide=0.07)
    draw(f, b, 28, 1.46, cross, light("#e8365d", 0.15), size=0.08, wide=0.035)
    with f.on("armL"):
        P.ribbon(orchid, [(Vector((0.42, math.cos(a) * 0.29, math.sin(a) * 0.29)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 14 for i in range(14)]], 0.18, 0.02, closed=True, name="ArmBand")
    beret(f, k, "#c750c7")
    with f.on("head", "hat"):
        for w, h in ((0.15, 0.055), (0.055, 0.15)):
            P.blob(surf("#ffffff", rough=0.5), k.mid + Vector((0.05, -0.17, 0.60)), (h, w, 0.03), rot=(13, 0, 0), power=5, sides=12, rows=5, name="Cross")
    gloves(f, cloth("#e9b8e9"))
    legs(f, "#7b3f86", "#f4e9f4", "#a937a9")
    f.about["pack"] = "#a937a9"
    return f


@outfit
def outfitScout():
    """Quick on their feet: a headband, a light vest, bare arms."""
    f, k = person("warm", iris="#3f7a2a", brows="#6d3a16", mood="glad", slim=SLIM)
    hair_spiky(f, k, "#d9782c")
    lime, dark = cloth("#acd563"), cloth("#5f8a1e")
    b = shirt(f, lime, short=True, collar_mat=False)
    with f.on("torso"):
        b.hoop(dark, 0.80, 0.03, 0.11, lift=0.01, name="Hem")
    strap(f, b, cloth("#4a6b17"), wide=0.12, buckle="#e9ecd6")
    with f.on("head", "hat"):
        P.ribbon(cloth("#4d7a14"), [k.at(a, 27, 0.085) for a in range(0, 360, 15)], 0.13, 0.035, closed=True, name="SweatBand")
    draw(f, b, 180, 1.45, ([(-0.7, -0.5), (0, 0.4), (0.7, -0.5)], [(-0.7, -1.0), (0, -0.1), (0.7, -1.0)]), cloth("#f4ffd8"), size=0.2, wide=0.045)
    scarf(f, cloth("#5f8a1e"), long=1.15, r=0.10)
    gloves(f, leather("#83b034"))
    legs(f, "#4c5a35", "#f1f4e4", "#83b034")
    f.about["pack"] = "#83b034"
    return f


@outfit
def outfitSniper():
    """Patient: a hood against the glare, a glass over one eye."""
    f, k = person("light", iris="#2f8aa0", brows="#7a6a5a", mood="stern")
    b = torso(f, cloth("#8dcedb", c2="#6db4c4", c3="#c6ecf2", pat="camo", scale=(2.2, 2.2)))
    m, dark = cloth("#8dcedb", c2="#6db4c4", c3="#c6ecf2", pat="camo", scale=(2.0, 2.0)), cloth("#2f6f80")
    sleeves(f, m, r=0.265)
    cuffs(f, dark, r=0.18, kind="band")
    hood_up(f, k, "#8dcedb", mat=cloth("#8dcedb", c2="#6db4c4", c3="#c6ecf2", pat="camo", scale=(0.45, 1.6)), trim=surf("#2f6f80", rough=0.9))
    cape(f, m, dark, long=0.85, wide=0.62)
    strap(f, b, leather("#24424c"), wide=0.10)
    with f.on("torso"):
        for i in range(5):
            p, n = b.at(-26 + i * 10, 1.16 + i * 0.105, 0.06)
            P.shifted(P.limb(metal("#e8c05a", 0.25), 0.13, (0.028, 0.03, 0.018), 8, 2, axis=(0, 0, 1), name="Round"), p - Vector((0, 0, 0.05)))
    with f.on("head"):
        p, n = k.at(24, 2, 0.05)
        P.disc(metal("#3a4a55", 0.4), p, n, 0.155, 0.06, sides=16, dome=0.05, name="Ring")
        P.disc(gloss("#35f0ff", glow=0.6), p + n * 0.06, n, 0.115, 0.02, sides=14, name="Glass")
        P.plait(metal("#3a4a55", 0.4), [k.at(a, 4, 0.05) for a in (40, 58, 76)], 0.03, 0.025, (1, 1), sides=6, name="Arm")
    gloves(f, leather("#3d7f90"))
    legs(f, "#3b5f6b", "#24424c")
    f.about["pack"] = "#52a3b4"
    return f


@outfit
def outfitAssault():
    """First through the door: a yellow vest, a headset, a jaw set hard."""
    f, k, b = trooper("#dacf59", "#7d7418", "#4a4414", tone="tan", hair="#d8c27a", eyes="#5a7a3a")
    hair_short(f, k, "#e2cc82", 0.05)
    headphones(f, k, "#2b2f36", "#ffe94a", group="hat")
    plates(f, surf("#3a3d2c", rough=0.6), surf("#dacf59", rough=0.5), lift=0.03, thick=0.06, ridge=False)
    with f.on("torso"):
        for i in range(3):
            p, n = b.at((i - 1) * 27, 1.10, 0.1)
            P.blob(surf("#2c2f22", rough=0.8), p, (0.07, 0.12, 0.15), rot=(0, 0, (i - 1) * 27), power=4, sides=12, rows=6, name="Pouch")
    with f.on("head"):
        P.tube(surf("#2b2f36", rough=0.5), P.curve([k.at(82, -8, 0.10)[0], k.at(52, -30, 0.13)[0], k.at(22, -34, 0.11)[0]], 3), 0.02, 6, (2, 2), name="Mike")
    return f


@outfit
def outfitClassless():
    """Grey from head to foot: a tracksuit with white stripes."""
    f, k = person("dark", iris="#2b1d14", brows="#15100d", mood="calm", hat=16)
    hair_short(f, k, "#1a1412", 0.05)
    grey, pale = cloth("#6c7079"), cloth("#f2f3f5")
    b = hoodie(f, grey, cloth("#4a4d55"), zipper=True)
    for name in "LR":
        with f.on("arm" + name):
            for q in (60, 80, 100):
                a = math.radians(q)
                P.ribbon(pale, [(Vector((x, math.cos(a) * 0.275, math.sin(a) * 0.275)), Vector((0, math.cos(a), math.sin(a)))) for x in (0.02, 0.25, 0.5, 0.78)], 0.05, 0.016, name="Stripe")
    cap_hat(f, k, "#3c3f47", brim="#2c2e35", front="#f2f3f5")
    bare_hands(f)
    legs(f, "#5a5d66", "#f2f3f5", "#323232")
    f.about["pack"] = "#3c3f47"
    return f


def leader(main, dark, trim, cloak, aged=False, tone="light", hair="#d9c9a8"):
    """Whoever leads one of the two big teams: a coat with gold, a cape in its colours."""
    f, k = person(tone, iris="#37506e" if not aged else "#6d7f90", brows=mixed(hair, "#000000", 0.25), mood="stern", hat=None if aged else 20)
    m, gold = cloth(main, sheen=0.45), metal(trim, 0.25)
    b = torso(f, m)
    skirt(f, m, z0=0.46, z1=1.0)
    sleeves(f, m, r=0.275)
    cuffs(f, cloth(dark), r=0.19, kind="band")
    epaulettes(f, gold)
    for s in (-1, 1):
        buttons(f, b, trim, (0.98, 1.16, 1.34, 1.52, 1.68), deg=s * 20, size=0.04, mat=gold)
    stripe_front(f, b, cloth(dark), wide=0.24, z0=0.76, z1=1.80)
    belt(f, b, "#20232b", z=1.06, buckle=trim)
    cape(f, cloth(cloak, sheen=0.4), cloth(dark), long=1.35, trim=pelt("#efe9dc" if not aged else "#8d8478"))
    if aged:
        beard(f, k, hair, 1.0)
        hair_long(f, k, hair, 0.7)
        with f.on("head"):
            p, n = k.at(24, 2, 0.045)
            P.disc(leather("#1a1c22"), p, n, (0.15, 0.13), 0.03, sides=14, power=2.8, name="EyePatch")
            P.ribbon(leather("#1a1c22"), [k.at(a, 8 + 14 * math.cos(math.radians(a - 200)), 0.10) for a in range(0, 360, 15)], 0.05, 0.02, closed=True, name="PatchBand")
    else:
        hair_short(f, k, hair, 0.05)
        officer_cap(f, k, main, band=dark, trim=trim)
    gloves(f, cloth("#fbf7ee") if not aged else leather("#3a2f28"))
    legs(f, "#23262f", "#15171c")
    f.about["pack"] = dark
    return f


@outfit
def outfitRedLeader():
    return leader("#b3121a", "#5a0508", "#f3c73a", "#d0141d")


@outfit
def outfitBlueLeader():
    return leader("#1547c4", "#08205e", "#f3c73a", "#1a59ea")


@outfit
def outfitRedLeaderAged():
    return leader("#8a2023", "#481012", "#b58d3c", "#75171b", aged=True, hair="#b9b3a8")


@outfit
def outfitBlueLeaderAged():
    return leader("#27468c", "#13244c", "#b58d3c", "#1e3a7c", aged=True, hair="#cfd2d6")


# ------------------------------------------------------------------ the holidays of Prismfall


@outfit
def outfitElf():
    """The candle maker's helper, off to work: a hat that will not stay up, bells on everything."""
    f, k = person("light", iris="#2f8a3a", brows="#a3561f", mood="glad", slim=SLIM, hat=30)
    for s in (-1, 1):
        with f.on("head", "hair"):
            p, n = k.at(s * 92, 6, 0.0)
            P.plait(skin(), [(p + Vector((-0.02 - 0.05 * t, s * (0.02 + 0.30 * t), 0.02 + 0.16 * t)), Vector((1, 0, 0.1))) for t in (0, 0.4, 0.8, 1)], 0.11, 0.05, (0.9, 1.0, 0.6, 0.1), sides=8, name="PointedEar")
    strands(f, k, "#e08a3a", [(0.15, [(170, 60, 0.05), (a * 0.7, 56, 0.10), (a, 24, 0.10), (a * 1.05, 12 - abs(a) * 0.2, 0.09)]) for a in (-62, -40, -18, 6, 28, 50, 70)], edge=lambda a: -14 + 40 * max(0, math.cos(math.radians(a))))
    green, red, white = cloth("#1f9e3c", sheen=0.5), cloth("#d8202c", sheen=0.5), cloth("#ffffff")
    b = torso(f, green, rows=SHIRT)
    skirt(f, green, z0=0.60, z1=0.98, wide=0.98, folds=8)
    sleeves(f, cloth("#ffffff", c2="#d8202c", pat="stripes", scale=(0.5, 5)), r=0.235, arm=green)
    cuffs(f, wool("#ffffff"), r=0.165, thick=0.075)
    belt(f, b, "#3b2413", z=1.02, buckle="#f3c73a")
    with f.on("torso"):
        # a collar of points, each with a bell
        for i in range(9):
            a = math.radians(i * 40)
            d = Vector((math.cos(a), math.sin(a), 0))
            r = 0.40 + 0.10 * abs(d.y)
            P.plait(red, [(Vector((d.x * 0.26, d.y * 0.32, 1.99)), d + Vector((0, 0, 1))), (Vector((d.x * r * 1.05, d.y * r * 1.2, 1.90)), d * 0.8 + Vector((0, 0, 1))), (Vector((d.x * (r + 0.17), d.y * (r + 0.24), 1.76)), d * 1.4 + Vector((0, 0, 1)))], 0.16, 0.035, (0.9, 1.0, 0.12), sides=6, sharp=2.6, name="CollarPoint")
            P.blob(metal("#f3c73a", 0.2), Vector((d.x * (r + 0.19), d.y * (r + 0.26), 1.74)), 0.05, sides=8, rows=6, name="Bell")
    buttons(f, b, "#f3c73a", (1.18, 1.34, 1.50), size=0.045, mat=metal("#f3c73a", 0.2))
    floppy_hat(f, k, green, rim=red, bobble=metal("#f3c73a", 0.2), bell=True)
    gloves(f, cloth("#d8202c"))
    legs(f, cloth("#ffffff", c2="#d8202c", pat="stripes", scale=(0.5, 5)), boot_mat=cloth("#1f9e3c"), sole="#5b3a1e", trim=wool("#d8202c"), seat=False)
    f.about["pack"] = "#b01a24"
    return f


@outfit
def outfitHolidaySweater():
    """Hand-knit for long nights in the snow, with a hat to match."""
    f, k = person("warm", iris="#4a6b3a", brows="#3a2015", mood="glad", slim=SLIM, hat=22)
    hair_long(f, k, "#5a2f1c", 0.75)
    red = surf("#c3272f", rough=1.0, sheen=0.5, pat="knit", scale=(3.2, 5.0))
    band = surf("#f7f1e3", c2="#c3272f", c3="#1f7a45", pat="nordic", scale=(1.6, 2.4), rough=1.0, sheen=0.5)
    green = surf("#1f7a45", rough=1.0, sheen=0.5, pat="knit", scale=(3.2, 5.0))
    b = torso(f, red, rows=HOODIE, bands=((1.28, band), (1.62, red)))
    sleeves(f, red, r=0.262, arm=band)
    cuffs(f, green, r=0.18, kind="band")
    with f.on("torso"):
        b.hoop(green, 0.77, 0.035, 0.15, lift=0.012, name="Hem")
    collar(f, green, r=0.12, back=0.02)
    beanie(f, k, "#f7f1e3", band="#1f7a45", bobble="#c3272f", pat="nordic", c2="#c3272f", c3="#1f7a45", scale=(1.1, 2.6))
    gloves(f, surf("#1f7a45", rough=1.0, sheen=0.5, pat="knit", scale=(1.5, 3)))
    legs(f, "#33415c", "#7a4a2b", trim=wool("#f7f1e3"))
    f.about["pack"] = "#7a1219"
    return f


@outfit
def outfitPrismWarden():
    """Midnight armour, a silver strap and a crystal shoulder."""
    f = Figure()
    k = head(f, "#141b3f")
    glow_eyes(f, k, "#7fe8ff", 1.0, shade="#0c1230")
    night, silver, ice = surf("#25336e", rough=0.32, coat=0.7), metal("#dfe6f2", 0.22), jewel("#6fdcff", 0.75)
    deep = cloth("#18204a")
    b = torso(f, deep)
    plates(f, night, silver)
    skirt(f, deep, z0=0.5, z1=1.0)
    sleeves(f, deep, r=0.262)
    pauldrons(f, night, silver, n=2, r=0.41, sides="R")
    bracers(f, night, silver)
    strap(f, b, silver, wide=0.12, lift=0.10)
    # the left shoulder has grown over
    crystals(f, ice, [((0.00, 0, 0.16), (-0.06, 0.10, 0.92), 0.15), ((0.14, 0.10, 0.12), (0.26, 0.34, 0.66), 0.115), ((-0.12, 0.10, 0.12), (-0.34, 0.36, 0.60), 0.105), ((0.10, -0.10, 0.16), (0.30, -0.10, 0.62), 0.09), ((-0.10, -0.08, 0.16), (-0.32, -0.08, 0.60), 0.085), ((0.02, 0.24, 0.02), (0.06, 0.60, 0.30), 0.09)], bone="armL")
    with f.on("armL"):
        P.blob(night, (0.02, 0, 0.02), (0.24, 0.40, 0.40), power=2.3, sides=18, rows=9, name="Pauldron")
    # a helm that leaves the face in the dark
    with f.on("head", "hat"):
        k.cap(night, lambda a: -30 + 56 * max(0, math.cos(math.radians(a))) ** 1.6, lambda a, t: 0.12 + 0.02 * (1 - t), sides=32, rows=10, lip=0.06, name="Helm")
        P.plait(silver, [k.at(0, e, 0.13) for e in (-14, 4, 22, 44, 66, 84)] + [k.at(180, e, 0.14) for e in (66, 44, 20, -6)], 0.075, 0.06, (0.35, 0.8, 1, 1, 0.8, 0.4), sides=8, sharp=1.6, name="Nose")
        for s in (-1, 1):
            P.plait(silver, [k.at(s * a, e, 0.135) for a, e in ((8, 24), (30, 22), (52, 8), (62, -14), (60, -30))], 0.04, 0.03, (0.8, 1, 0.8), sides=6, name="Brow")
            for i, (a, e, long) in enumerate(((96, 20, 0.46), (112, 6, 0.36), (124, -8, 0.27))):
                p, n = k.at(s * a, e, 0.10)
                P.gem(ice, p, p + n * long * 0.55 + Vector((-long * 0.55, 0, long * 0.62)), 0.075, sides=5, name="Wing")
        p, n = k.at(0, 42, 0.17)
        P.blob(ice, p, (0.06, 0.075, 0.095), rot=(0, -40, 0), sides=8, rows=6, name="Stone")
    cape(f, cloth("#1b2558", sheen=0.5), cloth("#5fc4ee"), long=1.15)
    gloves(f, surf("#25336e", rough=0.4, coat=0.4))
    legs(f, "#161d42", "#25336e", "#0f142c", boot_mat=surf("#25336e", rough=0.4, coat=0.5))
    f.about["pack"] = "#1f2b66"
    return f


@outfit
def outfitAmethystDrifter():
    """A deep-purple hood, a pale scarf and three shards on the shoulder."""
    f, k = person("pale", iris="#a24be0", brows="#5c2a86", mood="sly")
    m, dark = cloth("#5b2b95", sheen=0.5), cloth("#341559")
    b = torso(f, m, puffs=0)
    skirt(f, m, z0=0.44, z1=1.0, folds=6)
    sleeves(f, m, r=0.27)
    cuffs(f, dark, r=0.185, kind="band")
    hood_up(f, k, "#5b2b95", trim=surf("#3c1a68", rough=0.9), peak=0.20)
    strands(f, k, "#c79bf0", [(0.13, [(180, 70, 0.02), (a * 0.7, 50, 0.05), (a, 28 - abs(a - 8) * 0.25, 0.09), (a * 1.05 + 4, e, 0.09)]) for a, e in ((-26, 10), (-8, 16), (10, 14), (28, 4))], edge=False, group="hair")
    scarf(f, cloth("#e9ddf7", pat="knit", scale=(1.4, 3)), long=1.1, r=0.125)
    belt(f, b, "#22103c", z=1.04, buckle="#d9b8ff")
    gem = jewel("#b45cff", 0.6)
    crystals(f, gem, [((0.02, 0.05, 0.20), (-0.02, 0.14, 0.98), 0.155), ((0.16, 0.10, 0.16), (0.36, 0.30, 0.66), 0.115), ((-0.14, 0.12, 0.14), (-0.40, 0.34, 0.62), 0.12), ((0.04, 0.24, 0.04), (0.10, 0.58, 0.24), 0.08)], bone="armL")
    with f.on("torso"):
        p, n = b.at(180, 1.5, 0.0)
        for y, z, h in ((-0.12, 1.42, 0.3), (0.06, 1.5, 0.42), (0.2, 1.38, 0.26)):
            q, m2 = b.at(180 - y * 90, z, 0.0)
            P.gem(gem, q, q + Vector((-h * 0.75, y * 0.6, h * 0.8)), 0.07, name="BackShard")
    gloves(f, leather("#2a1245"))
    legs(f, "#2c1a45", "#3a1d5c", "#1a0d2b", trim=wool("#e9ddf7"))
    f.about["pack"] = "#4a2280"
    return f


@outfit
def outfitObsidianGhost():
    """Matte charcoal wraps with one jagged white seam down the middle."""
    f = Figure()
    k = head(f, "#1c1d22")
    glow_eyes(f, k, "#ffffff", 1.05, slant=12, shade="#08090c")
    wrap = surf("#34363d", c2="#24262c", pat="wraps", scale=(1.2, 2.6), rough=1.0, sheen=0.15)
    dark, seam = surf("#1d1e23", rough=1.0), light("#f4f9ff", 1.3)
    b = torso(f, wrap)
    skirt(f, dark, z0=0.40, z1=1.0, folds=9)
    sleeves(f, wrap, r=0.262)
    hood_up(f, k, "#2a2c33", trim=surf("#1d1e23", rough=1.0), peak=0.26, open_to=40)
    mask(f, k, "#26282e", up=-10)
    jag = random.Random(8)
    way = [(d, 0.80 + 1.05 * i / 9) for i, d in enumerate([jag.choice((-1, 1)) * jag.uniform(4, 11) for _ in range(10)])]
    with f.on("torso"):
        for turn in (0, 180):
            for (a, z0), (c, z1) in zip(way, way[1:]):
                P.plait(seam, [b.at(turn + a, z0, 0.012), b.at(turn + (a + c) / 2, (z0 + z1) / 2, 0.016), b.at(turn + c, z1, 0.012)], 0.03, 0.014, (0.7, 1, 0.7), sides=6, name="Seam")
    with f.on("head", "hat"):
        pts = [(9, 38), (-7, 50), (8, 62), (-10, 74), (0, 84)]
        for (a, e), (c, g) in zip(pts, pts[1:]):
            P.plait(seam, [k.at(a, e, 0.155), k.at((a + c) / 2, (e + g) / 2, 0.16), k.at(c, g, 0.155)], 0.03, 0.014, (0.7, 1, 0.7), sides=6, name="Seam")
        pts = [(170, 78), (188, 62), (172, 44), (187, 26), (174, 8)]
        for (a, e), (c, g) in zip(pts, pts[1:]):
            P.plait(seam, [k.at(a, e, 0.27), k.at((a + c) / 2, (e + g) / 2, 0.33), k.at(c, g, 0.30)], 0.03, 0.014, (0.7, 1, 0.7), sides=6, name="Seam")
    cape(f, surf("#26282e", rough=1.0), dark, long=1.2, flare=1.4)
    pauldrons(f, surf("#1a1b20", rough=0.25, coat=0.9), n=1, r=0.37)
    crystals(f, surf("#15161a", rough=0.08, coat=1.0), [((0.0, s * 0.60, 1.90), (-0.10, s * 0.82, 2.34), 0.09) for s in (-1, 1)] + [((-0.14, s * 0.56, 1.88), (-0.36, s * 0.70, 2.20), 0.07) for s in (-1, 1)])
    gloves(f, wrap)
    legs(f, wrap, "#1d1e23", "#101115", boot_mat=dark)
    f.about["pack"] = "#26282e"
    return f


@outfit
def outfitAuroraKnight():
    """Pearl armour, and plates of mint and rose glass folded like wings."""
    f, k = person("pale", iris="#4fd6b4", brows="#c9b8d8", mood="calm")
    pearl, mint, rose = surf("#f1ebf7", rough=0.16, coat=1.0, metal=0.15), jewel("#74f2cd", 0.55), jewel("#ff9ed2", 0.5)
    gold = metal("#f0cf8a", 0.25)
    under = cloth("#c9bfe0")
    b = torso(f, under)
    plates(f, pearl, gold)
    skirt(f, under, z0=0.5, z1=1.0, folds=8)
    sleeves(f, under, r=0.255)
    pauldrons(f, pearl, gold, n=2, r=0.41)
    bracers(f, pearl, gold)
    with f.on("torso"):
        for s in (-1, 1):
            for i, (deg, long, w) in enumerate(((78, 1.15, 0.15), (58, 1.25, 0.16), (38, 1.20, 0.155), (18, 1.05, 0.14), (0, 0.86, 0.12))):
                a = math.radians(deg)
                root = Vector((-0.56, s * (0.16 + 0.02 * i), 1.62 - 0.07 * i))
                d = Vector((-0.42, s * math.cos(a) * 0.86, math.sin(a) * 0.72 - 0.20)).normalized()
                n = Vector((-1, 0, 0.35))
                P.plait(mint if i % 2 == 0 else rose, [(root + d * long * t + Vector((-0.10 * math.sin(math.pi * t), 0, -0.10 * t * t)), n) for t in (0, 0.25, 0.5, 0.78, 1.0)], w * 1.35, 0.035, (0.45, 0.85, 1.0, 0.8, 0.12), sides=6, sharp=1.5, name="Feather")
        p, n = b.at(0, 1.52, 0.10)
        P.blob(mint, p, (0.05, 0.09, 0.11), sides=10, rows=7, name="Heart")
    hair_long(f, k, "#efe6f6", 0.8)
    with f.on("head", "hat"):
        P.plait(gold, [k.at(a, 34 + 10 * math.cos(math.radians(a)), 0.13) for a in range(-100, 101, 20)], 0.05, 0.03, (0.5, 1, 1.4, 1, 0.5), sides=6, name="Circlet")
        P.blob(rose, k.at(0, 45, 0.16)[0], (0.045, 0.06, 0.08), sides=8, rows=6, name="Stone")
        for s in (-1, 1):
            p, n = k.at(s * 88, 30, 0.11)
            for i, (up, back) in enumerate(((0.44, 0.24), (0.32, 0.38), (0.18, 0.44))):
                P.plait(mint if i != 1 else rose, [(p + Vector((-back * t, s * 0.10 * t, up * t)), Vector((0.2, s, 0.2))) for t in (0, 0.4, 0.8, 1)], 0.085, 0.025, (0.7, 1, 0.6, 0.05), sides=6, sharp=1.6, name="HeadWing")
    gloves(f, surf("#e9e2f2", rough=0.3, coat=0.6))
    legs(f, "#bdb2d6", boot_mat=pearl, sole="#a79bc2")
    f.about["pack"] = "#9fd9c0"
    return f


@outfit
def outfitFrostGolem():
    """Glacier ice that walked out of the Heart."""
    f = Figure()
    ice, deep = surf("#a8e2fb", c2="#5fb8e6", c3="#e9fbff", pat="cracks", scale=(1.5, 1.8), rough=0.12, coat=1.0, sheen=0.4), surf("#4aa3d6", rough=0.15, coat=1.0, glow=0.12)
    snow, core = wool("#f6fcff", scale=(3, 3)), jewel("#6ff0ff", 1.2)
    k = P.Skull((0.03, 0, 0.45), (0.50, 0.475, 0.54))
    rnd = random.Random(11)

    def rock(at, half, mat=ice, turn=0):
        """A block of ice with its corners knocked off."""
        rings = []
        for z, r in ((-1.0, 0.62), (-0.55, 0.98), (0.35, 1.0), (0.85, 0.72)):
            rings.append([Vector(at) + Matrix.Rotation(turn, 3, "Z") @ Vector((math.cos(a) * half[0] * r * q, math.sin(a) * half[1] * r * q, z * half[2])) for a, q in [(math.tau * i / 7 + 0.2 * z, rnd.uniform(0.9, 1.12)) for i in range(7)]])
        P.net(mat, rings, turns=2, flat=True, name="Block")

    with f.on("torso"):
        rock((0, 0, 1.42), (0.72, 0.86, 0.52))
        rock((0.02, 0, 0.98), (0.56, 0.64, 0.30), deep)
        P.blob(snow, (-0.12, 0, 1.92), (0.52, 0.70, 0.16), sides=20, rows=8, name="SnowBack")
        for x, y, z, tx, ty, tz, r in ((-0.52, 0.22, 1.62, -1.12, 0.42, 2.34, 0.18), (-0.56, -0.20, 1.60, -1.18, -0.36, 2.18, 0.17), (-0.60, 0.02, 1.36, -1.28, 0.06, 1.80, 0.15), (-0.34, 0.46, 1.80, -0.66, 0.80, 2.44, 0.13), (-0.34, -0.46, 1.80, -0.68, -0.82, 2.40, 0.13)):
            P.gem(jewel("#8fe6ff", 0.45), (x, y, z), (tx, ty, tz), r, name="Spike")
        P.blob(core, (0.66, 0, 1.44), (0.10, 0.20, 0.22), sides=10, rows=7, name="Core")
        for a in range(6):
            q = math.radians(a * 60 + 30)
            P.gem(deep, (0.60, math.cos(q) * 0.16, 1.44 + math.sin(q) * 0.18), (0.80, math.cos(q) * 0.34, 1.44 + math.sin(q) * 0.36), 0.07, name="Claw")
    with f.on("head"):
        rock(k.mid, (0.56, 0.54, 0.56))
        P.blob(snow, k.mid + Vector((-0.04, 0, 0.50)), (0.46, 0.44, 0.14), sides=18, rows=7, name="SnowCap")
        for s in (-1, 1):
            P.gem(jewel("#8fe6ff", 0.5), k.at(s * 74, 44, 0.02)[0], k.mid + Vector((-0.18, s * 0.66, 0.98)), 0.13, name="Horn")
            P.gem(ice, k.at(s * 30, -30, 0.0)[0], k.at(s * 24, -52, 0.30)[0], 0.09, name="Tusk")
        P.plait(ice, [k.at(a, 20, 0.10) for a in (-52, -26, 0, 26, 52)], 0.10, 0.09, (0.6, 1, 0.8, 1, 0.6), sides=6, sharp=1.4, name="Brow")
    for s in (-1, 1):
        with f.on("eyes"):
            P.plait(light("#aef6ff", 1.7), on_skull(k, [(s * 10, -2, 0.18), (s * 24, 3, 0.18), (s * 38, 10, 0.15)], 2), 0.085, 0.03, (0.4, 1, 0.3), sides=8, name="Eye")
    f.about["eyes"] = round(k.at(24, 3)[0].z, 3)
    for name, s in (("L", 1), ("R", -1)):
        with f.on("arm" + name):
            rock((0.06, 0, 0.08), (0.42, 0.46, 0.42))
            rock((0.52, 0, 0), (0.34, 0.29, 0.28), deep)
            P.gem(jewel("#8fe6ff", 0.45), (0.04, s * 0.2, 0.40), (-0.12, s * 0.52, 0.88), 0.13, name="Spike")
            P.blob(snow, (0.02, 0, 0.42), (0.32, 0.36, 0.10), sides=16, rows=7, name="Snow")
        with f.on("fore" + name):
            rock((0.28, 0, 0), (0.36, 0.32, 0.31))
        with f.on("hand" + name):
            rock((-0.02, 0, -0.06), (0.32, 0.32, 0.20))
        with f.on("grip" + name):
            for i in range(3):
                x = 0.17 - i * 0.17
                P.gem(deep, (x, -s * 0.22, -0.08), (x + 0.02, -s * 0.10, 0.22), 0.10, waist=0.55, name="Finger")
            P.gem(deep, (-0.06, s * 0.22, -0.06), (0.12, s * 0.10, 0.20), 0.10, waist=0.55, name="Thumb")
    with f.on("hips"):
        rock((0, 0, 0.82), (0.46, 0.52, 0.22), deep)
    for name in "LR":
        with f.on("thigh" + name):
            P.limb(ice, LEG[0], (0.28, 0.26), 7, 2, name="Thigh")
        with f.on("shin" + name):
            P.limb(deep, LEG[1] - 0.05, (0.26, 0.30), 7, 2, name="Shin")
        with f.on("foot" + name):
            rock((0.08, 0, 0.0), (0.38, 0.28, 0.17))
    f.about["pack"] = "#5fb8e6"
    return f


# ------------------------------------------------------------------ the team's own


def emblem_hoodie(color, lining, tone, hair, eyes, mood="glad", hat=None):
    f, k = person(tone, iris=eyes, brows=mixed(hair, "#000000", 0.3), mood=mood, hat=hat)
    b = hoodie(f, cloth(color, sheen=0.45), cloth(lining))
    bare_hands(f)
    legs(f, "#2f3646", "#f4f5f7", lining)
    f.about["pack"] = lining
    return f, k, b


@outfit
def outfitDev():
    """The limited edition print: a prompt that waits for the next line."""
    f, k, b = emblem_hoodie("#2f8a28", "#1d4a12", "light", "#2a2320", "#2f6b2a")
    hair_messy(f, k, "#2f2723")
    headphones(f, k, "#1c2118", "#7dff4a")
    shades(f, k, lens="#bfeaff", frame="#1a1d18", big=1.05)
    glow = light("#a6ff6a", 1.1)
    for turn, z, size in ((180, 1.44, 0.17), (0, 1.30, 0.12)):
        draw(f, b, turn, z, ([(-1, 0.75), (-0.2, 0.05), (-1, -0.65)], [(0.1, -0.7), (0.55, -0.7), (1.0, -0.7)]), glow, size=size, wide=0.045)
    return f


@outfit
def outfitMaintainer():
    """// keeps everything running"""
    f, k, b = emblem_hoodie("#8a63e0", "#54409a", "brown", "#1d1512", "#4a3526", hat=22)
    hair_long(f, k, "#241a16", 0.7)
    beanie(f, k, "#5b3fae", band="#7a5ad0", pat="knit")
    gold = metal("#e9dcff", 0.3)
    for turn, z, r in ((180, 1.44, 0.21), (24, 1.42, 0.09)):
        with f.on("torso"):
            p, n = b.at(turn, z, 0.012)
            P.star(gold, p, n, r, 0.03, points=9, inner=0.76, name="Cog")
            P.disc(cloth("#8a63e0"), p + n * 0.03, n, r * 0.36, 0.03, sides=12, name="CogHole")
    with f.on("torso"):
        # a spanner in the back pocket
        P.tube(metal("#c9d1dd", 0.3), [b.at(150, 0.80, 0.03)[0], b.at(148, 1.12, 0.06)[0]], 0.03, 8, (2, 2), name="Spanner")
    return f


@outfit
def outfitGD():
    """We agreed on this: a red jumper, a beret, a pencil behind the ear, and a lucky dice."""
    f, k, b = emblem_hoodie("#c63a3a", "#6e1010", "pale", "#7d3b1e", "#5a3a22", hat=26)
    hair_curly(f, k, "#8a4424", 0.13)
    beret(f, k, "#7e1517", side=-1)
    shades(f, k, lens="#dff4ff", frame="#3a1414", big=1.0)
    with f.on("head"):
        p, n = k.at(84, 14, 0.10)
        P.tube(surf("#f4c430", rough=0.5), [p + Vector((-0.26, 0, 0.05)), p + Vector((0.20, 0, -0.01))], 0.032, 6, (1, 1), name="Pencil")
        P.gem(surf("#f0d9b5"), p + Vector((0.20, 0, -0.01)), p + Vector((0.32, 0, -0.03)), 0.032, name="Tip")
    with f.on("torso"):
        p, n = b.at(180, 1.42, 0.02)
        P.disc(surf("#fff6ee", rough=0.4), p, n, 0.20, 0.05, sides=16, power=5, dome=0.0, turn=12, name="Dice")
        up = Vector((0, 0, 1))
        side = up.cross(n).normalized()
        up = n.cross(side).normalized()
        c, s = math.cos(math.radians(12)), math.sin(math.radians(12))
        for u, v in ((0, 0), (-0.1, 0.1), (0.1, 0.1), (-0.1, -0.1), (0.1, -0.1)):
            P.disc(surf("#7e1517"), p + n * 0.05 + (up * c + side * s) * v + (side * c - up * s) * u, n, 0.034, 0.012, sides=8, name="Dot")
    return f


@outfit
def outfitMod():
    """For those who wield the power of the pan."""
    f, k, b = emblem_hoodie("#2f8fe0", "#14507f", "tan", "#15110f", "#3a2a1c", mood="brave", hat=16)
    hair_short(f, k, "#1a1412", 0.05)
    cap_hat(f, k, "#14507f", brim="#0f3a5e", front="#dff1ff", back=True)
    iron, wood = surf("#dff1ff", rough=0.4), surf("#dff1ff", rough=0.4)
    with f.on("torso"):
        p, n = b.at(180, 1.48, 0.012)
        P.disc(iron, p, n, 0.19, 0.035, sides=18, dome=0.0, name="Pan")
        P.disc(cloth("#14507f"), p + n * 0.035, n, 0.14, 0.012, sides=16, dome=0.0, name="PanIn")
        P.plait(wood, [b.at(180 + 14, 1.32, 0.02), b.at(180 + 24, 1.18, 0.02), b.at(180 + 34, 1.04, 0.02)], 0.045, 0.02, (0.8, 1, 1), sides=6, sharp=3, name="PanHandle")
        p, n = b.at(26, 1.46, 0.012)
        P.star(metal("#ffe27a", 0.25), p, n, 0.095, 0.03, name="Star")
    return f


# ------------------------------------------------------------------ the whole wardrobe


@outfit
def outfitTurkey():
    """Fowl facade: everything a bird needs but the wits to stay out of it."""
    f, k = person("light", iris="#5a3a22", brows="#5a2d14", mood="sly")
    brown = cloth("#9a5528", c2="#6d3514", c3="#e8c89a", pat="feathers", scale=(1.6, 2.2))
    b = torso(f, brown, rows=COAT, puffs=3, deep=0.05)
    sleeves(f, brown, r=0.285)
    hood_up(f, k, "#a51300", trim=surf("#c62a14", rough=0.8), lift=0.11)
    with f.on("head", "hat"):
        beak = surf("#f2a92c", rough=0.4, coat=0.4)
        p, n = k.at(0, 40, 0.13)
        P.plait(beak, [(p + Vector((0.32 * t, 0, 0.03 - 0.16 * t * t)), Vector((0.35, 0, 1))) for t in (0, 0.4, 0.8, 1.0)], 0.14, 0.09, (0.9, 0.95, 0.5, 0.08), sides=8, sharp=1.7, name="Beak")
        P.plait(gloss("#e8261a"), [(p + Vector((0.16 + 0.06 * t, 0.05 + 0.05 * t, 0.06 - 0.34 * t)), Vector((1, 0, 0.2))) for t in (0, 0.4, 0.8, 1.0)], 0.06, 0.05, (0.6, 1, 1.3, 0.6), sides=8, name="Wattle")
        for s in (-1, 1):
            q, m = k.at(s * 34, 58, 0.14)
            P.blob(gloss("#ffffff"), q, 0.105, sides=12, rows=8, name="BirdEye")
            P.blob(gloss("#15110f"), q + Vector((0.075, s * 0.0, 0.03)), 0.052, sides=8, rows=6, name="Pupil")
        for i in range(4):
            q, m = k.at(180, 70 - i * 16, 0.13)
            P.plait(cloth("#c62a14"), [(q, m), (q + m * 0.10 + Vector((-0.08, 0, 0.06)), Vector((-0.3, 0, 1))), (q + m * 0.16 + Vector((-0.20, 0, 0.04)), Vector((-0.3, 0, 1)))], 0.07, 0.04, (0.8, 1, 0.1), sides=6, name="Comb")
    with f.on("torso"):
        for ring, (n_, long, tip) in enumerate(((11, 1.12, "#f4e3c0"), (9, 0.84, "#e07a2a"))):
            for i in range(n_):
                a = math.radians(-14 + 208 * i / (n_ - 1))
                root = Vector((-0.55 + 0.05 * ring, math.cos(a) * 0.16, 1.02 + math.sin(a) * 0.10))
                d = Vector((-0.36 - 0.05 * ring, math.cos(a), math.sin(a) * 0.95 + 0.06)).normalized()
                nrm = Vector((-1, 0, 0.45))
                P.plait(cloth(("#6d3514", "#8a4a20")[ring]), [(root + d * long * t, nrm) for t in (0, 0.35, 0.7, 0.86)], 0.13, 0.035, (0.35, 0.8, 1.0, 0.98), sides=6, sharp=2.6, name="TailFeather")
                P.plait(cloth(tip), [(root + d * long * t + Vector((-0.012, 0, 0.004)), nrm) for t in (0.80, 0.92, 1.0)], 0.135, 0.036, (1.0, 0.95, 0.45), sides=6, sharp=2.6, name="FeatherTip")
    gloves(f, cloth("#a51300"))
    legs(f, "#7a3f1a", "#f2a92c", "#c77f14", seat=True)
    f.about["pack"] = "#a85526"
    return f


@outfit
def outfitWheat():
    """Splintered wheat: straw in the hat, straw on the shoulders, straw everywhere."""
    f, k = person("warm", iris="#6a7a2a", brows="#a87a2a", mood="glad", slim=SLIM, hat=24)
    hair_long(f, k, "#e6c25a", 0.8)
    straw = surf("#edcf74", c2="#c9a042", pat="weave", scale=(5, 5), rough=0.9)
    b = shirt(f, cloth("#f6ead0", pat="weave", scale=(8, 8)), short=False, cuff=cloth("#cba81d"))
    with f.on("torso"):
        for s in (-1, 1):
            P.ribbon(cloth("#8a5a2a"), [b.at(s * a, z, 0.02) for a, z in ((30, 0.86), (32, 1.2), (32, 1.6))] + [(Vector((x, s * 0.33, 1.97 - 0.3 * x * x)), Vector((x, 0, 1))) for x in (0.1, -0.1)] + [b.at(s * a, z, 0.02) for a, z in ((148, 1.6), (150, 1.2), (150, 0.86))], 0.11, 0.03, name="Brace")
        rnd = random.Random(3)
        for s in (-1, 1):
            for i in range(9):
                a = math.radians(-70 + 140 * i / 8)
                root = Vector((math.sin(a) * 0.12, s * 0.58, 1.86))
                d = Vector((math.sin(a) * 0.55, s * (0.55 + 0.25 * math.cos(a)), -0.12 + rnd.uniform(-0.1, 0.12)))
                P.plait(cloth(rnd.choice(("#edcf74", "#d9b04a", "#f6e2a0"))), [(root + d * t * rnd.uniform(0.85, 1.05), Vector((0, s * 0.3, 1))) for t in (0, 0.4, 0.8)], 0.055, 0.03, (0.7, 1.0, 0.15), sides=6, name="Straw")
    belt(f, b, "#8a5a2a", z=0.96, buckle=None)
    brim_hat(f, k, straw, band="#a3412a", brim=0.44, tall=0.34, curl=0.05, droop=0.03)
    with f.on("head", "hat"):
        for i in range(5):
            a = math.radians(-60 + i * 7)
            p = k.mid + Vector((math.cos(a) * 0.55, math.sin(a) * 0.53, 0.36))
            P.plait(cloth("#f3d36a"), [(p + Vector((math.cos(a), math.sin(a), 1.6)).normalized() * 0.36 * t, Vector((1, 0, 0))) for t in (0, 0.5, 0.8, 1.0)], 0.035, 0.03, (0.35, 0.5, 1.2, 0.3), sides=6, name="Ear")
    bare_hands(f)
    legs(f, "#7a6238", "#5a3a1e")
    f.about["pack"] = "#cba81d"
    return f


@outfit
def outfitNoir():
    """Neo noir: a black coat, a white scarf, a hat pulled low. It is always raining somewhere."""
    f, k = person("pale", iris="#4a5560", brows="#1b1b1d", mood="stern", hat=26)
    hair_short(f, k, "#1b1b1f", 0.05)
    black, white = cloth("#24262c", sheen=0.35), cloth("#ffffff")
    b = torso(f, black)
    skirt(f, black, z0=0.40, z1=1.0)
    sleeves(f, black, r=0.275)
    belt(f, b, "#15161a", z=1.04, buckle="#dfe3ea")
    lapels(f, b, cloth("#34373f"), z0=1.14, wide=0.15)
    with f.on("torso"):
        for d, m in ((0, white),):
            P.shield(lambda a, z, o: b.at(a, z, o), m, (-11, 11), (1.30, 1.88), -0.01, 0.025, 5, 5, name="ShirtFront")
    tie(f, b, cloth("#15161a"), z0=1.30, z1=1.84, wide=0.06)
    scarf(f, white, tail=True, r=0.10, long=0.8)
    collar(f, black, r=0.10, back=0.10, z=1.97, open_to=40, wide=(0.44, 0.49))
    brim_hat(f, k, cloth("#1d1f24", sheen=0.4), band="#ffffff", brim=0.33, tall=0.42, curl=0.10, droop=0.10, dent=0.09, lean=9)
    gloves(f, cloth("#ffffff"))
    legs(f, "#2b2d33", "#101114", "#08090a")
    f.about["pack"] = "#3a3c42"
    return f


@outfit
def outfitSpetsnaz():
    """Siberian assault: white camouflage and a fur hat for forty below."""
    f, k = person("light", iris="#6d8fa8", brows="#8a7a68", mood="stern", hat=20)
    hair_short(f, k, "#a8937a", 0.04)
    camo = cloth("#eef1f4", c2="#c3cad2", c3="#8f99a5", pat="camo", scale=(2.0, 2.0))
    b = torso(f, camo, puffs=3, deep=0.05)
    sleeves(f, camo, r=0.282)
    fur = pelt("#c9ccd1")
    cuffs(f, fur, r=0.2)
    collar(f, fur, r=0.15)
    fur_hat(f, k, fur, top="#eef1f4", badge="#c9a04a")
    belt(f, b, "#4a5058", z=1.03, buckle="#c9a04a")
    for s in (-1, 1):
        patches(f, camo, deg=38, z=1.36, size=(0.05, 0.16, 0.13), body=b, flap=cloth("#c3cad2")) if s == 1 else None
    strap(f, b, leather("#5a5f68"), wide=0.10)
    gloves(f, cloth("#dfe3e7"))
    legs(f, camo, "#6d747e", "#3a3f46", trim=fur)
    f.about["pack"] = "#c3cad2"
    return f


@outfit
def outfitWoodsCloak():
    """Greencloak: bright as the first leaf, and nobody ever sees who is in it."""
    f, k = person("tan", iris="#3f8a1f", brows="#5a3a1c", mood="sly")
    green, deep = cloth("#3fd21a", sheen=0.5), cloth("#1f7a10")
    b = torso(f, cloth("#d9c48a", pat="weave", scale=(8, 8)))
    skirt(f, cloth("#d9c48a", pat="weave", scale=(8, 8)), z0=0.52, z1=1.0)
    sleeves(f, cloth("#fbf3c9", pat="weave", scale=(6, 6)), r=0.255)
    bracers(f, leather("#7a4a22"), leather("#4a2c14"), r=0.205)
    poncho(f, green, deep, low=1.42, wide=(0.80, 0.96), folds=6)
    hood_up(f, k, "#3fd21a", trim=surf("#1f7a10", rough=0.9), peak=0.30, low=-38)
    cape(f, green, deep, long=1.5, wide=0.72, flare=1.45, z=1.86)
    with f.on("torso"):
        p = Vector((0.40, 0, 1.86))
        for s in (-1, 0, 1):
            P.plait(gloss("#8fe04a"), [(p + Vector((0.02, s * 0.16 * t, 0.02 + (0.17 if s == 0 else 0.10) * t)), Vector((1, 0, 0.3))) for t in (0, 0.5, 1)], 0.055, 0.03, (0.6, 1, 0.1), sides=6, name="LeafPin")
        P.blob(metal("#e9b949", 0.25), p + Vector((0.03, 0, 0)), 0.05, sides=8, rows=6, name="Pin")
    belt(f, b, "#5a3417", z=1.02)
    gloves(f, leather("#8a5a2a"))
    legs(f, "#6a5232", "#5a3417")
    f.about["pack"] = "#c9782f"
    return f


@outfit
def outfitImperial():
    """The imperial seal: crimson silk, a golden sun on the back."""
    f, k = person("light", iris="#3a2418", brows="#15100f", mood="stern", hat=26)
    hair_long(f, k, "#17120f", 0.9)
    red, gold = cloth("#bc1233", c2="#d9294a", pat="petals", scale=(1.6, 1.6), sheen=0.6), metal("#f0c550", 0.25)
    b = torso(f, red, rows=ROBE)
    robe_sleeves(f, red, cloth("#ffffff"))
    with f.on("torso"):
        for z in (0.34, 1.02):
            b.hoop(gold if z < 1 else cloth("#2a1015"), z, 0.03, 0.09 if z < 1 else 0.20, lift=0.01, name="Band")
        p, n = b.at(180, 1.46, 0.015)
        P.star(gold, p, n, 0.25, 0.03, points=12, inner=0.72, name="Sun")
        P.disc(cloth("#bc1233"), p + n * 0.03, n, 0.13, 0.02, sides=14, name="SunIn")
        P.disc(gold, p + n * 0.045, n, 0.08, 0.02, sides=12, name="SunHeart")
    lapels(f, b, cloth("#ffffff"), z0=1.12, wide=0.09)
    epaulettes(f, gold, y=0.60, z=1.86, fringe=False)
    with f.on("head", "hat"):
        turned(cloth("#1c1416"), [(0.52, 0.18), (0.545, 0.22), (0.50, 0.46), (0.53, 0.64), (0.50, 0.67), (0.0, 0.68)], k.mid, 24, name="Hat")
        turned(gold, [(0.525, 0.20), (0.56, 0.21), (0.552, 0.27), (0.51, 0.275)], k.mid, 24, start="open", end="open", name="HatBand")
        P.blob(jewel("#ff3b5c", 0.4), k.mid + Vector((0.555, 0, 0.31)), (0.04, 0.07, 0.07), sides=8, rows=6, name="Stone")
        for s in (-1, 1):
            P.plait(gold, [(k.mid + Vector((-0.50, s * 0.12, 0.46)) + Vector((-0.10 * t, s * 0.55 * t, 0.10 * t - 0.16 * t * t)), Vector((0, 0, 1))) for t in (0, 0.35, 0.7, 1.0)], 0.07, 0.025, (0.6, 1, 1, 0.3), sides=6, sharp=2.6, name="Wing")
    gloves(f, cloth("#ffffff"))
    legs(f, "#ffffff", "#2a1015")
    f.about["pack"] = "#c0a73f"
    return f


@outfit
def outfitLumber():
    """The woodcutter's wrap: a check shirt, braces and a beard to lose a squirrel in."""
    f, k = person("warm", iris="#4a6a3a", brows="#6d3413", mood="glad", slim=SLIM, hat=22)
    beard(f, k, "#8a4518", 1.25)
    hair_short(f, k, "#8a4518", 0.05)
    check = cloth("#c22a2a", c2="#241313", c3="#6d1416", pat="plaid", scale=(1.5, 2.0))
    b = shirt(f, check, short=False, cuff=check)
    with f.on("torso"):
        for s in (-1, 1):
            P.ribbon(leather("#4a2c14"), [b.at(s * a, z, 0.02) for a, z in ((28, 0.82), (30, 1.2), (32, 1.6))] + [(Vector((x, s * 0.33, 1.97 - 0.3 * x * x)), Vector((x, 0, 1))) for x in (0.1, -0.1)] + [b.at(s * a, z, 0.02) for a, z in ((150, 1.6), (166, 1.2), (174, 0.86))], 0.10, 0.03, name="Brace")
            p, n = b.at(s * 30, 1.12, 0.05)
            P.disc(metal("#e9b949", 0.25), p, n, 0.045, 0.02, sides=10, name="Clip")
    beanie(f, k, "#33383f", band="#454b54", pat="knit", tall=0.10)
    gloves(f, leather("#9a6a34"))
    legs(f, "#34466b", "#6d4322", trim=wool("#d9c7a5"))
    f.about["pack"] = "#6d3a1a"
    return f


@outfit
def outfitVerde():
    """Poncho verde: a green blanket with a hole, worn with pride since the old country."""
    f, k = person("tan", iris="#4a3018", brows="#1f1510", mood="sly", hat=24)
    hair_short(f, k, "#231813", 0.05)
    with f.on("head"):
        for s in (-1, 1):
            P.plait(hair_mat("#231813"), on_skull(k, [(s * 2, -16, 0.04), (s * 13, -18, 0.05), (s * 25, -26, 0.03)], 2), 0.045, 0.035, (0.9, 1, 0.1), sides=6, name="Moustache")
    b = torso(f, cloth("#efe6cc", pat="weave", scale=(8, 8)), rows=HOODIE)
    sleeves(f, cloth("#efe6cc", pat="weave", scale=(6, 6)), r=0.25)
    poncho(f, cloth("#2f6b1f", c2="#b5c58b", c3="#d98a2a", pat="chevron", scale=(1.0, 2.0)), cloth("#ab7c29"), low=1.26, wide=(0.90, 1.04), folds=7, fringe=cloth("#e6d9a8"))
    brim_hat(f, k, cloth("#a9782f"), band="#1b400c", brim=0.40, tall=0.42, curl=0.20, droop=0.10, dent=0.10)
    gloves(f, leather("#7a5528"))
    legs(f, "#4a4030", "#5a3417")
    f.about["pack"] = "#ab7c29"
    return f


@outfit
def outfitPineapple():
    """The valiant pineapple: spiky above, golden within, a cape for the rest."""
    f, k = person("light", iris="#7a5a12", brows="#a8741a", mood="brave")
    fruit = surf("#f5b92e", c2="#c27a14", c3="#8fae2a", pat="diamonds", scale=(1.25, 1.7), rough=0.6, coat=0.25)
    b = torso(f, fruit, puffs=4, deep=0.06)
    sleeves(f, fruit, r=0.285)
    k_mat = surf("#f5b92e", c2="#c27a14", c3="#8fae2a", pat="diamonds", scale=(0.25, 1.3), rough=0.6, coat=0.25)
    hood_up(f, k, "#f5b92e", mat=k_mat, trim=surf("#c27a14", rough=0.7), lift=0.115)
    leaves_on_top(f, k, ("#2f8f35", "#58b840", "#7fd04a"), n=9, long=0.62, z=1.04, r=0.16, wide=0.12)
    collar(f, cloth("#58b840"), r=0.10)
    cape(f, cloth("#b01020", sheen=0.5), cloth("#6d0810"), long=1.3, flare=1.35)
    belt(f, b, "#6d0810", z=1.02, buckle="#fff0b0", lift=0.06)
    gloves(f, leather("#7a1414"))
    legs(f, "#58b840", "#7a1414")
    f.about["pack"] = "#d99a10"
    return f


@outfit
def outfitTarkhany():
    """Tarkhany regal: violet and gold, as the desert likes its kings."""
    f, k = person("brown", iris="#c98a1a", brows="#17100c", mood="sly", hat=20)
    beard(f, k, "#17100c", 0.7)
    violet, gold = cloth("#5a34a0", c2="#7a52c4", pat="leaves", scale=(1.4, 1.4), sheen=0.6), metal("#ffc63a", 0.22)
    b = torso(f, violet)
    skirt(f, violet, z0=0.40, z1=1.0)
    sleeves(f, violet, r=0.275)
    bracers(f, gold, None, r=0.215)
    stripe_front(f, b, gold, wide=0.13, z0=0.72, z1=1.82)
    epaulettes(f, gold, fringe=False)
    collar(f, gold, r=0.075, back=0.02, z=1.96, open_to=30)
    with f.on("torso"):
        b.hoop(cloth("#ffb400", sheen=0.5), 1.03, 0.04, 0.20, lift=0.02, name="Sash")
        P.plait(cloth("#ffb400", sheen=0.5), [b.at(34, z, 0.07) for z in (1.02, 0.85, 0.66, 0.5)], 0.09, 0.03, (0.8, 1, 1.1, 0.9), sides=6, sharp=2.8, name="SashEnd")
    turban(f, k, "#fff3d8", "#ffb400", jewel_color="#b44cff", feather="#7a52c4")
    cape(f, violet, cloth("#ffb400"), long=1.25)
    gloves(f, cloth("#fff3d8"))
    legs(f, "#fff3d8", "#472060", "#ffc63a")
    f.about["pack"] = "#472060"
    return f


@outfit
def outfitWaterElem():
    """The water elemental: a tide in the shape of somebody."""
    f = Figure()
    k = head(f, "#8ff0e6", ears=False, nose=False)
    water = surf("#4fe6d6", c2="#b8fff4", c3="#18a8b8", pat="waves", scale=(0.8, 1.4), rough=0.06, coat=1.0, glow=0.14, sheen=0.5)
    deep = surf("#18a8b8", rough=0.06, coat=1.0, glow=0.10)
    foam = surf("#f2fffd", rough=0.5, sheen=0.6, pat="bubbles", scale=(3, 3))
    face(f, k, eye="#06485a", iris="#ffffff", brows=None, mood="calm", blush=False)
    b = torso(f, water, rows=HOODIE)
    skirt(f, water, z0=0.34, z1=0.98, wide=1.12, folds=7)
    sleeves(f, water, r=0.27)
    cuffs(f, foam, r=0.2, thick=0.10)
    collar(f, foam, r=0.14)
    with f.on("hips"):
        for i in range(11):
            a = math.tau * i / 11
            P.blob(foam, (math.cos(a) * 0.72, math.sin(a) * 0.80, 0.36), (0.15, 0.15, 0.11), sides=9, rows=6, name="Foam")
    # a wave breaks over the head
    with f.on("head", "hat"):
        k.cap(water, lambda a: 14 - 34 * (0.5 - 0.5 * math.cos(math.radians(a))), lambda a, t: 0.10, sides=24, rows=8, name="WaterCap")
        for j, (w, lift, m) in enumerate(((0.30, 0.0, deep), (0.24, 0.05, water), (0.15, 0.09, water))):
            way = [(-0.62, 0.10), (-0.52, 0.46), (-0.22, 0.80 + lift), (0.16, 0.94 + lift), (0.46, 0.80 + lift), (0.56, 0.56 + lift), (0.42, 0.44 + lift)]
            pts = P.smooth(way, 2)
            path = []
            for i, (x, z) in enumerate(pts):
                a, c = pts[max(0, i - 1)], pts[min(len(pts) - 1, i + 1)]
                d = Vector((c[0] - a[0], 0, c[1] - a[1])).normalized()
                path.append((k.mid + Vector((x, 0, z)), Vector((-d.z, 0, d.x))))
            P.plait(m, path, w, 0.09, (0.7, 1.0, 1.05, 0.9, 0.6, 0.2), sides=10, name="Wave")
        for x, y, z, r in ((0.52, 0.16, 0.62, 0.075), (0.60, -0.10, 0.50, 0.06), (0.44, 0.0, 0.40, 0.085), (0.36, -0.22, 0.72, 0.055), (0.30, 0.24, 0.80, 0.06)):
            P.blob(foam, k.mid + Vector((x, y, z)), r, sides=9, rows=6, name="Spray")
    with f.on("torso"):
        p, n = b.at(0, 1.60, 0.03)
        P.star(gloss("#ff4f8a"), p, n, 0.13, 0.04, name="SeaStar")
    gloves(f, gloss("#f4306f"))
    legs(f, deep, boot_mat=water, sole="#18a8b8")
    f.about["pack"] = "#0f8f98"
    return f


@outfit
def outfitHeaven():
    """Celestial garb: white silk, small wings, and a ring of light that never quite sits straight."""
    f, k = person("pale", iris="#e8a83a", brows="#e9d9a8", mood="calm")
    hair_long(f, k, "#ffe9a8", 0.95)
    white, gold = cloth("#ffffff", c2="#ffe9b0", pat="stars", scale=(1.2, 1.2), sheen=0.6), metal("#f6d27a", 0.25)
    cloud = wool("#ffffff", scale=(2.4, 2.4))
    b = torso(f, white, rows=ROBE)
    robe_sleeves(f, white, cloth("#d2004f"))
    with f.on("torso"):
        b.hoop(cloth("#e01e6a", sheen=0.5), 1.04, 0.04, 0.20, lift=0.015, name="Sash")
        b.hoop(gold, 0.36, 0.03, 0.08, lift=0.01, name="Hem")
        for s in (-1, 1):
            root = Vector((-0.52, s * 0.18, 1.62))
            for i, (deg, long) in enumerate(((62, 0.78), (40, 0.84), (18, 0.80), (-4, 0.68), (-28, 0.52))):
                a = math.radians(deg)
                d = Vector((-0.34, s * math.cos(a), math.sin(a) * 0.9)).normalized()
                P.plait(cloth("#ffffff", sheen=0.6), [(root + d * long * t + Vector((0, 0, -0.10 * t * t)), Vector((-1, 0, 0.5))) for t in (0, 0.35, 0.75, 1.0)], 0.12, 0.045, (0.45, 1.0, 0.9, 0.2), sides=6, name="Feather")
            P.blob(cloud, root, (0.12, 0.16, 0.15), sides=12, rows=8, name="WingRoot")
    collar(f, cloud, r=0.15)
    halo(f, k)
    gloves(f, cloth("#fff4f8"))
    legs(f, "#ffffff", "#f6d27a")
    f.about["pack"] = "#008e97"
    return f


@outfit
def outfitMeteor():
    """Falling star: scorched stone with the heat still in it."""
    f, k = person("tan", iris="#ff8a1c", brows="#3a0d0a", mood="stern")
    crust = surf("#3a1210", c2="#ff7a18", c3="#5a1c14", pat="cracks", scale=(1.1, 1.2), rough=0.8, glow=0.55, sheen=0.0)
    fire, ember, sun = light("#ff6a14", 1.25), light("#ff9f2a", 1.35), light("#ffe07a", 1.4)
    b = torso(f, crust)
    sleeves(f, cloth("#950e0e"), r=0.268)
    rnd = random.Random(2)
    for name, s in (("L", 1), ("R", -1)):
        with f.on("arm" + name):
            for i in range(5):
                a = math.radians(20 + 35 * i)
                c = Vector((rnd.uniform(-0.06, 0.24), math.cos(a) * 0.26, math.sin(a) * 0.26))
                rings = [[c + Vector((math.cos(q) * r * 0.19, math.sin(q) * r * 0.19, z * 0.15)) for q in [math.tau * j / 6 + i for j in range(6)]] for z, r in ((-1, 0.7), (-0.2, 1.05), (0.7, 0.8))]
                P.net(crust, rings, turns=1, flat=True, name="Rock")
    # hair that is on fire, trailing behind
    rows = []
    for i, (a, e, up, w) in enumerate(((0, 56, 0.24, 0.18), (34, 46, 0.22, 0.17), (-34, 46, 0.22, 0.17), (70, 34, 0.22, 0.17), (-70, 34, 0.22, 0.17), (108, 30, 0.30, 0.17), (-108, 30, 0.30, 0.17), (145, 30, 0.44, 0.17), (-145, 30, 0.44, 0.17), (180, 40, 0.55, 0.18), (180, 66, 0.52, 0.17), (120, 60, 0.40, 0.17), (-120, 60, 0.40, 0.17))):
        rows.append((w, [(a, max(0, e - 30), 0.02), (a, e - 6, 0.11), (a + (180 - a) * 0.35 if a >= 0 else a - (180 + a) * 0.35, e + 6, up)]))
    strands(f, k, "#ff6a14", rows, thick=0.6, mat=fire)
    strands(f, k, "#ffe07a", [(w * 0.6, [(a, e, u + 0.05) for a, e, u in way]) for w, way in rows[::2]], edge=False, thick=0.6, mat=sun)
    cape(f, cloth("#7a1410", c2="#ff7a18", c3="#ffd45a", pat="flames", scale=(1.0, 1.0), glow=0.35), cloth("#48231e"), long=1.15)
    belt(f, b, "#2a0c0a", z=1.03, buckle="#ff9f2a")
    gloves(f, surf("#ff7800", rough=0.5, glow=0.2))
    legs(f, "#3a1210", boot_mat=crust, sole="#1c0908")
    f.about["pack"] = "#5a2a20"
    return f


@outfit
def outfitIslander():
    """Island time: no hurry, no socks."""
    f, k = person("tan", iris="#3a2a18", brows="#3a2414", mood="glad", slim=SLIM, hat=26)
    hair_messy(f, k, "#5a351c")
    tropic = cloth("#ffc61a", c2="#1f8a35", c3="#ff5a3a", pat="leaves", scale=(1.1, 1.1))
    b = shirt(f, tropic)
    shades(f, k, lens="#1a2a3a", frame="#ff5a3a", big=1.1)
    brim_hat(f, k, surf("#f2d58a", c2="#d9b25a", pat="weave", scale=(4, 5)), band="#1f8a35", brim=0.42, tall=0.32, curl=0.04, droop=0.03)
    with f.on("torso"):
        petals = [cloth(c) for c in ("#ff5a8a", "#ffffff", "#ff9a3a", "#ff3a5a")]
        for i in range(15):
            a = math.tau * i / 15
            c = Vector((0.04 + math.cos(a) * 0.40, math.sin(a) * 0.45, 1.90 - 0.14 * max(0, math.cos(a))))
            flower(petals[i % 4], light("#ffe04a", 0.3), c, Vector((math.cos(a), math.sin(a), 1.1)), 0.125, petals=5, name="Lei")
    bare_hands(f)
    legs(f, "#1f8aa8", "#c98a4a", "#7a5228")
    f.about["pack"] = "#449700"
    return f


@outfit
def outfitAqua():
    """The aquatic avenger: scales, a fin, and a grudge against trawlers."""
    f, k = person("light", iris="#00a8a0", brows="#0a5a55", mood="brave")
    suit = surf("#00b8a2", c2="#00877a", c3="#7affe6", pat="scales", scale=(2.4, 2.8), rough=0.25, coat=0.7)
    bright, gold = gloss("#3affe0", glow=0.1), metal("#ffd24a", 0.25)
    b = torso(f, suit, rows=HOODIE)
    f.about["slim"] = SLIM
    sleeves(f, suit, r=0.25)
    head_suit = surf("#00b8a2", c2="#00877a", c3="#7affe6", pat="scales", scale=(0.4, 1.6), rough=0.25, coat=0.7)
    hood_up(f, k, "#00b8a2", mat=head_suit, trim=surf("#3affe0", rough=0.3), lift=0.075)
    with f.on("head", "hat"):
        P.blade(bright, [k.mid + Vector(v) for v in ((0.34, 0, 0.58), (0.10, 0, 0.60), (-0.30, 0, 0.55), (-0.56, 0, 0.36), (-0.88, 0, 0.62), (-0.62, 0, 0.92), (-0.22, 0, 1.06), (0.08, 0, 0.92))], 0.07, name="Fin")
        for s in (-1, 1):
            P.blade(bright, [k.at(s * 84, 22, 0.05)[0], k.at(s * 110, 26, 0.10)[0] + Vector((-0.22, s * 0.22, 0.24)), k.at(s * 118, 8, 0.10)[0] + Vector((-0.24, s * 0.26, 0.05)), k.at(s * 116, -10, 0.10)[0] + Vector((-0.16, s * 0.20, -0.10)), k.at(s * 88, -14, 0.05)[0]], 0.05, name="EarFin")
    for name, s in (("L", 1), ("R", -1)):
        with f.on("fore" + name):
            P.blade(bright, [Vector((0.02, s * 0.18, 0)), Vector((0.05, s * 0.52, 0.02)), Vector((0.26, s * 0.40, 0.02)), Vector((0.40, s * 0.36, 0.02)), Vector((0.56, s * 0.18, 0))], 0.05, name="ArmFin")
    with f.on("torso"):
        b.hoop(gold, 1.02, 0.03, 0.12, lift=0.015, name="Belt")
        for turn, z, r in ((0, 1.46, 0.13), (180, 1.46, 0.2)):
            p, n = b.at(turn, z, 0.02)
            P.disc(gold, p, n, r, 0.03, sides=16, name="Emblem")
            for u in (-0.5, 0, 0.5):
                P.plait(gloss("#0a5a55"), [(p + n * 0.035 + Vector((0, u * r, q * r)), n) for q in (-0.05, 0.3, 0.62)], 0.022, 0.012, (1, 1, 0.3), sides=6, name="Trident")
            P.plait(gloss("#0a5a55"), [(p + n * 0.035 + Vector((0, 0, q * r)), n) for q in (-0.7, -0.3, 0.1)], 0.022, 0.012, (1, 1, 1), sides=6, name="Trident")
    gloves(f, gloss("#3affe0"))
    legs(f, suit, boot_mat=gloss("#3affe0"), sole="#0a5a55")
    f.about["pack"] = "#0a5a55"
    return f


@outfit
def outfitCoral():
    """Coral guise: pretty, pink and rather sharp."""
    f, k = person("warm", iris="#d9466a", brows="#b04a4a", mood="glad")
    pink = surf("#ff6f74", c2="#ff9a96", c3="#ffd9c0", pat="spots", scale=(1.6, 1.8), rough=0.6)
    b = torso(f, pink, puffs=3, deep=0.045)
    sleeves(f, pink, r=0.275)
    sand = wool("#ffecca", scale=(3, 3))
    collar(f, sand, r=0.14)
    cuffs(f, sand, r=0.19)
    strands(f, k, "#ff898f", [(0.17, [(170, 60, 0.05), (a * 0.8, 58, 0.11), (a, e, 0.09)]) for a, e in ((-66, -6), (-44, 14), (-20, 26), (6, 30), (30, 24), (54, 8), (74, -10))] + [(0.19, [(20, 74, 0.05), (a, 40, 0.10), (a, -24, 0.12)]) for a in (100, 130, 160, 190, 220, 250)])

    def branch(at, way, r, depth, rnd, mat):
        tip = at + way
        mid = at + way * 0.55 + Vector((rnd.uniform(-0.04, 0.04), rnd.uniform(-0.04, 0.04), 0.02))
        P.tube(mat, P.curve([at, mid, tip], 2), (r, r * 0.85, r * 0.8), 8, (1, 3), name="Coral")
        if depth:
            side = way.cross(Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), 0.3))).normalized() * way.length
            for q in (-1, 1):
                branch(mid, way * 0.52 + side * q * 0.52, r * 0.72, depth - 1, rnd, mat)

    rnd = random.Random(21)
    red, pale = surf("#ff4f62", rough=0.5, coat=0.3), surf("#ffb8a8", rough=0.5, coat=0.3)
    with f.on("head", "hat"):
        for s in (-1, 1):
            branch(k.at(s * 62, 46, 0.02)[0], Vector((-0.04, s * 0.26, 0.42)), 0.075, 2, rnd, red)
        branch(k.at(170, 66, 0.02)[0], Vector((-0.10, 0.02, 0.34)), 0.06, 1, rnd, pale)
    for name, s in (("L", 1), ("R", -1)):
        with f.on("arm" + name):
            branch(Vector((0.02, 0, 0.24)), Vector((-0.02, s * 0.12, 0.42)), 0.08, 2, rnd, red if s > 0 else pale)
            branch(Vector((0.18, 0.02, 0.22)), Vector((0.12, s * 0.16, 0.26)), 0.06, 1, rnd, pale if s > 0 else red)
    with f.on("torso"):
        p, n = b.at(20, 1.40, 0.02)
        P.star(surf("#ffd45a", rough=0.6, pat="dots", scale=(3, 3)), p, n, 0.15, 0.05, name="SeaStar")
        p, n = b.at(178, 1.42, 0.02)
        for i in range(5):
            a = math.radians(-60 + 30 * i)
            P.plait(surf("#ffecca", rough=0.4), [(p + Vector((0, math.sin(a) * 0.20 * t, math.cos(a) * 0.20 * t - 0.08)), n) for t in (0.1, 0.6, 1.0)], 0.06, 0.03, (0.3, 0.9, 0.7), sides=6, name="Shell")
    gloves(f, surf("#ff898f", rough=0.6))
    legs(f, "#d9585f", "#ffecca", "#e8b890")
    f.about["pack"] = "#f2cfa8"
    return f


@outfit
def outfitKhaki():
    """The initiative: a bush shirt, a sun helmet and a map that is mostly guesswork."""
    f, k = person("light", iris="#5a6a3a", brows="#8a5a2a", mood="glad", slim=SLIM, hat=18)
    hair_short(f, k, "#9a6230", 0.05)
    khaki = cloth("#c9b487", pat="weave", scale=(8, 8))
    b = shirt(f, khaki, short=False, cuff=cloth("#a8936a"))
    patches(f, khaki, deg=36, z=1.42, size=(0.04, 0.14, 0.12), body=b, flap=cloth("#a8936a"))
    belt(f, b, "#6d4a28", z=0.98)
    strap(f, b, leather("#6d4a28"), wide=0.09)
    scarf(f, cloth("#d9502a", c2="#ffffff", pat="dots", scale=(3, 3)), tail=False, r=0.10)
    helmet = cloth("#e6d5ab", pat="weave", scale=(6, 6))
    r, z = 0.55, 0.16
    with f.on("head", "hat"):
        turned(helmet, [(r, z), (r + 0.26, z - 0.10), (r + 0.27, z - 0.06), (r + 0.10, z + 0.03), (r + 0.0, z + 0.10), (r * 0.98, z + 0.26), (r * 0.80, z + 0.44), (r * 0.42, z + 0.53), (0.0, z + 0.55)], k.mid, 28, wave=lambda a, i: (0.05 * max(0, math.cos(math.radians(a))) if i in (1, 2) else 0, 0), name="SunHelmet", lean=17)
        turned(cloth("#7a5a34"), [(r + 0.0, z + 0.09), (r + 0.03, z + 0.10), (r + 0.02, z + 0.19), (r - 0.02, z + 0.2)], k.mid, 26, start="open", end="open", name="HatBand", lean=17)
        P.blob(cloth("#7a5a34"), k.mid + Matrix.Rotation(math.radians(-17), 3, "Y") @ Vector((0, 0, z + 0.56)), (0.06, 0.06, 0.035), sides=10, rows=5, name="Button")
    with f.on("torso"):
        # binoculars on the chest
        for s in (-1, 1):
            p, n = b.at(s * 11, 1.24, 0.06)
            P.tube(surf("#2f3138", rough=0.5), [p, p + n * 0.05 + Vector((0, 0, 0.17))], (0.075, 0.055), 10, (1, 1), name="Glass")
    gloves(f, leather("#8f7a52"))
    legs(f, "#a8936a", "#6d4a28")
    f.about["pack"] = "#6d5a3a"
    return f


def jumpsuit(main, panel, line, tone, hair, eyes, glow):
    """What the people of the bunkers wear."""
    f, k = person(tone, iris=eyes, brows=mixed(hair, "#000000", 0.3), mood="brave", slim=SLIM)
    m, p2 = cloth(main), cloth(panel)
    b = torso(f, m, rows=HOODIE, bands=((1.56, p2),))
    sleeves(f, m, r=0.25, arm=p2)
    cuffs(f, cloth(line), r=0.17, kind="band")
    stripe_front(f, b, cloth(line), wide=0.05, z0=0.74, z1=1.86, thick=0.02)
    belt(f, b, "#3a332a", z=0.98, buckle="#c9d1dd")
    collar(f, p2, r=0.09, back=0.03, z=1.97)
    with f.on("torso"):
        for turn, z, wide in ((180, 1.50, 34), (0, 1.52, 0)):
            if wide:
                P.shield(lambda a, q, o: b.at(a, q, o), cloth(line), (turn - wide, turn + wide), (z - 0.035, z + 0.035), 0.0, 0.02, 7, 4, name="Band")
        q, n = b.at(28, 1.42, 0.01)
        P.disc(light(glow, 1.1), q, n, (0.05, 0.08), 0.025, sides=12, power=4, name="Lamp")
    for name in "LR":
        with f.on("arm" + name):
            P.ribbon(cloth(line), [(Vector((0.52, math.cos(a) * 0.262, math.sin(a) * 0.262)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 14 for i in range(14)]], 0.09, 0.016, closed=True, name="SleeveBand")
    return f, k, b


@outfit
def outfitParma():
    """Next generation inversion."""
    f, k, b = jumpsuit("#8f7f5e", "#5f533c", "#ff9a2a", "warm", "#3a2a1e", "#3a5a6a", "#ffb03a")
    hair_messy(f, k, "#3f2e22")
    headphones(f, k, "#2f2b24", "#ffb03a")
    shades(f, k, lens="#ff9a2a", kind="visor", big=0.85)
    gloves(f, leather("#c3ae85"))
    legs(f, "#6d6046", "#3a332a")
    f.about["pack"] = "#4f4636"
    return f


@outfit
def outfitParmaPrestige():
    """The core jumpsuit: special issue for the staff of Bunker 1."""
    f, k, b = jumpsuit("#e3c081", "#fff4da", "#ffffff", "brown", "#1f1713", "#6a4a2a", "#4af0ff")
    hair_buns(f, k, "#241a15", tie="#ffffff")
    gold = metal("#f3c550", 0.22)
    pauldrons(f, surf("#fff4da", rough=0.3, coat=0.6), gold, n=1, r=0.36)
    with f.on("torso"):
        p, n = b.at(180, 1.46, 0.02)
        P.disc(gold, p, n, 0.18, 0.03, sides=6, dome=0.0, name="Core")
        P.disc(light("#4af0ff", 1.3), p + n * 0.03, n, 0.095, 0.02, sides=6, dome=0.0, name="CoreLight")
    shades(f, k, lens="#4af0ff", kind="visor", big=0.75)
    gloves(f, cloth("#ffffff"))
    legs(f, "#c9a45e", "#fff4da", "#8a6a34")
    f.about["pack"] = "#a8874a"
    return f


@outfit
def outfitCasanova():
    """Casanova silks: a rose, a wink, a dagger somewhere."""
    f, k = person("light", iris="#4a2a1a", brows="#15100f", mood="sly", slim=SLIM)
    strands(f, k, "#1a1412", [(0.17, [(a * 0.9, 34, 0.07), (a * 0.8, 64, 0.15), (180 - a * 0.4, 58, 0.12), (180 - a * 0.7, 10, 0.09)]) for a in (-62, -38, -14, 12, 36, 60)] + [(0.09, [(-10, 40, 0.10), (-16, 26, 0.12), (-22, 12, 0.09)])], thick=0.4)
    with f.on("head"):
        for s in (-1, 1):
            P.plait(hair_mat("#1a1412"), on_skull(k, [(s * 2, -17, 0.03), (s * 11, -16, 0.04), (s * 21, -13, 0.05)], 2), 0.022, 0.02, (1, 1, 0.1), sides=6, name="Moustache")
    wine, black = cloth("#7a1220", c2="#9c1f30", pat="petals", scale=(2.0, 2.0), sheen=0.7), surf("#17151a", rough=0.3, coat=0.3)
    b = torso(f, wine, rows=HOODIE)
    skirt(f, wine, z0=0.52, z1=0.98, wide=0.95)
    sleeves(f, wine, r=0.25)
    cuffs(f, cloth("#ffffff"), r=0.17, thick=0.07)
    with f.on("torso"):
        P.shield(lambda a, z, o: b.at(a, z, o), cloth("#ffffff"), (-13, 13), (1.18, 1.88), -0.005, 0.03, 5, 5, name="ShirtFront")
    lapels(f, b, black, z0=1.10, wide=0.13)
    bow_tie(f, b, black)
    p, n = b.at(32, 1.52, 0.05)
    with f.on("torso"):
        for i in range(6):
            a = math.tau * i / 6
            P.blob(cloth("#ff2a4a"), p + Vector((0.01, math.cos(a) * 0.05, math.sin(a) * 0.05)), (0.05, 0.055, 0.055), sides=8, rows=6, name="Rose")
        P.blob(cloth("#c2102a"), p + n * 0.03, 0.05, sides=8, rows=6, name="RoseHeart")
        P.plait(cloth("#2f8a35"), [(p + Vector((0, 0.02, -0.06 - 0.05 * t)) + Vector((0, 0.06 * t, 0)), n) for t in (0, 0.5, 1)], 0.04, 0.02, (0.6, 1, 0.1), sides=6, name="RoseLeaf")
    gloves(f, leather("#3a1014"))
    legs(f, "#1c1a20", "#0f0e11", "#070708")
    f.about["pack"] = "#26232a"
    return f


@outfit
def outfitPrisoner():
    """The new black: orange."""
    f, k = person("tan", iris="#4a3a2a", brows="#2a1d15", mood="stern", slim=SLIM)
    hair_short(f, k, "#2a1d15", 0.02)
    with f.on("head"):
        k.cap(surf("#8a5f42", rough=0.9, kind=SKIN), lambda a: -34 if abs((a + 180) % 360 - 180) > 60 else 60, lambda a, t: 0.012, sides=24, rows=8, lip=0.0, name="Stubble")
    orange = cloth("#ff6a22", pat="weave", scale=(9, 9))
    b = shirt(f, orange, short=False, cuff=cloth("#d94a10"), rows=HOODIE)
    with f.on("torso"):
        P.shield(lambda a, z, o: b.at(a, z, o), cloth("#ffffff"), (-15, 15), (1.62, 1.90), -0.01, 0.03, 5, 4, name="Tee")
        for turn, z, w, h in ((180, 1.46, 28, 0.10), (26, 1.44, 10, 0.045)):
            P.shield(lambda a, q, o: b.at(a, q, o), cloth("#fff6e8"), (turn - w, turn + w), (z - h, z + h), 0.0, 0.02, 7, 4, name="Plate")
    ink = cloth("#2a2320")
    draw(f, b, 180, 1.46, ([(-0.8, 0.6), (-0.8, 0), (-0.8, -0.6)], [(-0.45, 0.6), (-0.1, 0.6), (-0.1, 0.0), (-0.45, 0.0), (-0.45, -0.6), (-0.1, -0.6)], [(0.25, 0.6), (0.6, 0.6), (0.6, 0.0), (0.25, 0.0), (0.6, 0.0), (0.6, -0.6), (0.25, -0.6)]), ink, size=0.13, wide=0.022, lift=0.03)
    with f.on("wristL"):
        P.ribbon(metal("#c9d1dd", 0.25), [(Vector((0.04, math.cos(a) * 0.20, math.sin(a) * 0.20)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 14 for i in range(14)]], 0.10, 0.03, closed=True, name="Cuff")
        for i in range(3):
            P.fleece(metal("#aeb7c4", 0.3), [Vector((-0.02 - 0.03 * i + math.cos(q) * 0.05, -0.05 * i, -0.22 - 0.10 * i + math.sin(q) * 0.065)) for q in [math.tau * j / 8 for j in range(8)]], 0.018, sides=6, rough=0, closed=True, name="Chain")
    bare_hands(f)
    legs(f, orange, "#f4f4f4", "#3a3a3a")
    f.about["pack"] = "#d98a10"
    return f


@outfit
def outfitJester():
    """The jester's folly: bells first, questions later."""
    f, k = person("pale", iris="#7a1f8a", brows="#3a0f3c", mood="sly", slim=SLIM)
    hair_short(f, k, "#e0c25a", 0.05)
    f.hat = 24
    motley = cloth("#8a1290", c2="#1f8a2a", c3="#f3c73a", pat="diamonds", scale=(0.8, 1.3), sheen=0.5)
    purple, green, gold = cloth("#8a1290", sheen=0.5), cloth("#1f8a2a", sheen=0.5), metal("#f3c73a", 0.22)
    b = torso(f, motley, rows=HOODIE)
    skirt(f, motley, z0=0.56, z1=0.98, wide=1.0, folds=8)
    for name, m, n_ in (("L", purple, green), ("R", green, purple)):
        with f.on("arm" + name):
            P.blob(m, (0.16, 0, 0), (0.32, 0.34, 0.34), power=2.3, sides=16, rows=9, name="Puff")
            P.limb(n_, ARM[0], (0.23, 0.23, 0.22), 14, 4, name="Sleeve", start=0.3)
        with f.on("fore" + name):
            P.limb(n_, ARM[1] - 0.24, (0.22, 0.24, 0.2), 14, 4, name="Forearm")
    # a frill round the neck
    with f.on("torso"):
        n = P._sides(48, 24)
        rings = []
        for r, z, w in ((0.26, 2.0, 0.0), (0.46, 1.96, 0.05), (0.62, 1.90, 0.09), (0.60, 1.87, 0.09), (0.30, 1.92, 0.0)):
            rings.append([Vector((math.cos(math.tau * i / n) * r + 0.02, math.sin(math.tau * i / n) * r * 1.12, z + w * (1 if i % 4 < 2 else -1) * 0.7)) for i in range(n)])
        P.net(cloth("#fff6e8"), rings, "open", "open", 6, "Ruff")
    with f.on("head", "hat"):
        P.fleece(gold, [k.at(a, 22, 0.085)[0] for a in range(0, 360, 14)], 0.06, sides=8, rough=0, closed=True, name="Band")
        for a0, m in ((62, purple), (-62, green), (180, cloth("#c21f3a", sheen=0.5))):
            q = math.radians(a0)
            d = Vector((math.cos(q), math.sin(q), 0))
            c = k.mid
            way = P.curve([c + Vector((0, 0, 0.36)) + d * 0.10, c + Vector((0, 0, 0.78)) + d * 0.34, c + Vector((0, 0, 0.92)) + d * 0.72, c + Vector((0, 0, 0.60)) + d * 1.02], 3)
            P.tube(m, way, (0.44, 0.36, 0.22, 0.07), 16, (3, 2), turns=4, name="Horn")
            P.blob(gold, way[-1] + d * 0.02 - Vector((0, 0, 0.09)), 0.095, sides=12, rows=8, name="Bell")
    gloves(f, cloth("#fff6e8"))
    legs(f, green, boot_mat=purple, sole="#3a0f3c")
    f.about["pack"] = "#1f6a18"
    return f


def camo_kit(base, second, third, dark, tone, hair, eyes, hat=20, mood="stern"):
    f, k = person(tone, iris=eyes, brows=mixed(hair, "#000000", 0.3), mood=mood, hat=hat)
    m = cloth(base, c2=second, c3=third, pat="camo", scale=(1.6, 1.8))
    b = torso(f, m)
    sleeves(f, m, r=0.272)
    cuffs(f, cloth(dark), r=0.185, kind="band")
    patches(f, m, deg=38, z=1.40, size=(0.045, 0.15, 0.13), body=b, flap=cloth(dark))
    belt(f, b, dark, z=1.02, buckle="#8a8f78")
    legs(f, m, mixed(dark, "#2a2018", 0.5), "#1c1814")
    f.about["pack"] = dark
    return f, k, b, m


def war_paint(f, k, color):
    with f.on("head"):
        for s in (-1, 1):
            for e, w in ((-6, 0.03), (-14, 0.026)):
                P.plait(surf(color, rough=0.9), on_skull(k, [(s * 30, e, 0.012), (s * 44, e - 1, 0.012), (s * 58, e - 2, 0.012)], 2), w, 0.012, (0.8, 1, 0.5), sides=6, name="Paint")


@outfit
def outfitWoodland():
    """A common find in the survival caches: dark greens, a soft hat."""
    f, k, b, m = camo_kit("#3c4a36", "#222a20", "#5f7352", "#2a2018", "light", "#4a3524", "#3f5a35")
    hair_short(f, k, "#4a3524", 0.05)
    bucket_hat(f, k, cloth("#3c4a36", c2="#222a20", c3="#5f7352", pat="camo", scale=(0.6, 2.0)), band="#222a20", brim=0.27)
    war_paint(f, k, "#26301f")
    strap(f, b, leather("#4d2600"), wide=0.12)
    gloves(f, leather("#5a6c52"))
    f.about["pack"] = "#4d2f12"
    return f


@outfit
def outfitCamo():
    """Be one with the trees."""
    f, k, b, m = camo_kit("#8f915c", "#5c6238", "#b9b982", "#4c4a2a", "brown", "#1f1712", "#5a6a2a")
    hair_short(f, k, "#1f1712", 0.03)
    bandana(f, k, cloth("#8f915c", c2="#5c6238", c3="#b9b982", pat="camo", scale=(0.6, 2.0)), front=28)
    war_paint(f, k, "#3a4222")
    rnd = random.Random(9)
    with f.on("torso"):
        for s in (-1, 1):
            for i in range(9):
                a = rnd.uniform(-1.2, 1.2)
                root = Vector((math.sin(a) * 0.16, s * rnd.uniform(0.48, 0.66), 1.86 - 0.05 * abs(a)))
                d = Vector((math.sin(a) * 0.5, s * 0.45, rnd.uniform(0.05, 0.4))).normalized() * rnd.uniform(0.26, 0.38)
                P.plait(cloth(rnd.choice(("#4f7a2a", "#6d9a35", "#3a5c22", "#8aa848"))), [(root + d * t - Vector((0, 0, 0.10 * t * t)), Vector((0, s * 0.3, 1))) for t in (0, 0.45, 0.8, 1)], 0.085, 0.02, (0.4, 1, 0.8, 0.1), sides=6, name="Leaf")
    with f.on("head", "hat"):
        for i in range(8):
            q, n = k.at(-70 + i * 20 + rnd.uniform(-6, 6), 34 + rnd.uniform(-3, 12), 0.10)
            t_ = Vector((rnd.uniform(-0.3, 0.3), rnd.uniform(-0.5, 0.5), 1)).normalized()
            P.plait(cloth(rnd.choice(("#4f7a2a", "#6d9a35", "#8aa848"))), [(q + t_ * 0.26 * t + n * 0.10 * t, n) for t in (0, 0.45, 0.8, 1)], 0.075, 0.02, (0.4, 1, 0.8, 0.1), sides=6, name="Leaf")
    gloves(f, leather("#6d6a42"))
    return f


@outfit
def outfitDesertCamo():
    """Sand in the colours, sand in the boots."""
    f, k, b, m = camo_kit("#d9a658", "#a8722a", "#f2d49a", "#7a4f1a", "tan", "#3a2818", "#6a4a1a", hat=30)
    hair_short(f, k, "#3a2818", 0.03)
    cream = cloth("#fff0cf", c2="#c98a3a", pat="plaid", scale=(0.4, 1.4))
    hood_up(f, k, "#fff0cf", mat=cream, trim=surf("#e6cf9a", rough=0.9), lift=0.09, low=-40, open_to=42)
    goggles(f, k, frame="#5a4020", strap="#7a4f1a", lens="#e8d06a", el=39, lift=0.12)
    scarf(f, cloth("#fff0cf", c2="#c98a3a", pat="plaid", scale=(1.0, 2.0)), long=0.9)
    gloves(f, leather("#aa6d16"))
    f.about["pack"] = "#c9954a"
    return f


@outfit
def outfitBeachCamo():
    """Beach shored: hidden perfectly, as long as nobody looks at the towel."""
    f, k = person("tan", iris="#3a6a7a", brows="#8a6430", mood="glad", slim=SLIM, hat=22)
    hair_messy(f, k, "#d9b25a")
    m = cloth("#f0d596", c2="#d9b468", c3="#fff3cf", pat="camo", scale=(1.6, 1.8))
    b = shirt(f, m)
    shades(f, k, lens="#2a6a8a", frame="#ffffff", big=1.1)
    bucket_hat(f, k, cloth("#f0d596", c2="#d9b468", c3="#fff3cf", pat="camo", scale=(0.6, 2.0)), band="#7c995b", brim=0.28)
    with f.on("torso"):
        # the towel
        P.ribbon(cloth("#7fc4b8", c2="#ffffff", pat="stripes", scale=(0.5, 4)), [b.at(30, 1.2, 0.04), b.at(26, 1.6, 0.05), (Vector((0.18, 0.36, 1.98)), Vector((0.4, 0.2, 1))), (Vector((-0.14, 0.38, 2.0)), Vector((-0.2, 0.2, 1))), (Vector((-0.40, 0.18, 1.98)), Vector((-0.6, 0.1, 1))), (Vector((-0.44, -0.10, 1.97)), Vector((-0.6, -0.1, 1))), (Vector((-0.22, -0.36, 1.99)), Vector((-0.3, -0.3, 1))), (Vector((0.12, -0.38, 1.98)), Vector((0.3, -0.3, 1))), b.at(-26, 1.6, 0.05), b.at(-30, 1.15, 0.04)], 0.24, 0.05, name="Towel")
    bare_hands(f)
    legs(f, "#7c995b", "#e8b870", "#a87a3a")
    f.about["pack"] = "#7c995b"
    return f


@outfit
def outfitRoyalFortune():
    """Royal fortune: named after the ship, dressed like its captain."""
    f, k = person("tan", iris="#4a3018", brows="#15100e", mood="sly", hat=24)
    hair_long(f, k, "#1c1512", 0.9)
    beard(f, k, "#1c1512", 0.9)
    maroon, gold = cloth("#8a2622", sheen=0.5), metal("#f0c03a", 0.24)
    b = torso(f, maroon)
    skirt(f, maroon, z0=0.38, z1=1.0, folds=0)
    sleeves(f, maroon, r=0.275)
    for name in "LR":
        with f.on("fore" + name):
            P.limb(cloth("#5a1210"), 0.56, (0.27, 0.30, 0.31), 16, 3, name="CuffBig", start=0.26)
            P.ribbon(gold, [(Vector((0.28, math.cos(a) * 0.285, math.sin(a) * 0.285)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 16 for i in range(16)]], 0.05, 0.02, closed=True, name="CuffTrim")
    cuffs(f, cloth("#fff6e8"), r=0.18, thick=0.09)
    epaulettes(f, gold)
    lapels(f, b, cloth("#5a1210"), z0=0.95, wide=0.14)
    with f.on("torso"):
        P.shield(lambda a, z, o: b.at(a, z, o), cloth("#fff6e8"), (-15, 15), (1.10, 1.90), -0.005, 0.03, 5, 5, name="Shirt")
    for s in (-1, 1):
        buttons(f, b, "#f0c03a", (1.10, 1.28, 1.46), deg=s * 25, size=0.045, mat=gold)
    strap(f, b, leather("#3a2010"), wide=0.17, buckle="#f0c03a")
    belt(f, b, "#3a2010", z=1.02, high=0.17)
    with f.on("head"):
        p, n = k.at(24, 2, 0.045)
        P.disc(leather("#15161a"), p, n, (0.15, 0.13), 0.03, sides=14, power=2.8, name="EyePatch")
    r, z = 0.53, 0.22
    fold = lambda a: 0.5 + 0.5 * math.cos(math.radians(3 * a + 180))
    black = cloth("#231a1a")
    with f.on("head", "hat"):
        wave = lambda a, i: (-0.16 * fold(a), 0.30 * fold(a)) if i in (1, 2, 3) else (0, 0)
        turned(black, [(r, z), (r + 0.34, z + 0.02), (r + 0.35, z + 0.06), (r + 0.31, z + 0.07), (r + 0.02, z + 0.05), (r - 0.02, z + 0.26), (r * 0.72, z + 0.38), (0.0, z + 0.40)], k.mid, 36, wave=wave, name="Tricorn")
        ring = []
        for i in range(36):
            a = 360 * i / 36
            dr, dz = wave(a, 1)
            ring.append(k.mid + Vector((math.cos(math.radians(a)) * (r + 0.35 + dr), math.sin(math.radians(a)) * (r + 0.35 + dr) * 0.96, z + 0.05 + dz)))
        P.fleece(gold, ring, 0.032, sides=7, rough=0, closed=True, name="HatTrim")
        q = k.mid + Vector((0.05, 0.50, 0.42))
        P.plait(cloth("#ffffff"), [(q + Vector((-0.75 * t, 0.10 * math.sin(math.pi * t), 0.34 * math.sin(math.pi * t * 0.8))), Vector((0, 0.6, 1))) for t in (0, 0.25, 0.5, 0.75, 1.0)], 0.13, 0.035, (0.3, 0.9, 1.1, 0.9, 0.2), sides=6, name="Plume")
        P.star(gold, k.mid + Vector((0.44, 0, 0.44)), Vector((1, 0, 0.3)), 0.10, 0.03, name="HatStar")
    gloves(f, leather("#4a2814"))
    legs(f, "#e8d9b8", "#2a1810", "#15100c")
    f.about["pack"] = "#984f00"
    return f


@outfit
def outfitKeyLime():
    """Not for eating: sour green, with a slice of itself for a hat."""
    f, k = person("light", iris="#4f7a12", brows="#6d8a1a", mood="glad", slim=SLIM, hat=24)
    hair_curly(f, k, "#f2f7c8", 0.13)
    lime, peel, pith, juicy = cloth("#c0ee3a", sheen=0.5), gloss("#7fc21a"), surf("#fbffe0", rough=0.6), gloss("#d9f75a", glow=0.08)
    b = torso(f, lime, puffs=3, deep=0.045)
    sleeves(f, lime, r=0.275)
    cuffs(f, cloth("#fbffe0"), r=0.19, kind="band")
    collar(f, cloth("#fbffe0"), r=0.12)
    buttons(f, b, "#6aa816", (1.0, 1.26, 1.52), size=0.055, mat=peel)
    lean = Matrix.Rotation(math.radians(-15), 3, "Y")
    with f.on("head", "hat"):
        r, z = 0.545, 0.22
        turned(peel, [(r - 0.02, z), (r + 0.25, z + 0.0), (r + 0.28, z + 0.05), (r + 0.25, z + 0.10), (0.0, z + 0.10)], k.mid, 30, name="Peel", lean=15)
        turned(pith, [(r + 0.225, z + 0.095), (r + 0.215, z + 0.125), (0.0, z + 0.13)], k.mid, 30, start="open", name="Pith", lean=15)
        for i in range(8):
            a = math.tau * (i + 0.5) / 8
            d = Vector((math.cos(a), math.sin(a), 0))
            P.plait(juicy, [(k.mid + lean @ (d * q + Vector((0, 0, z + 0.135))), lean @ Vector((0, 0, 1))) for q in (0.07, 0.24, 0.46, 0.68)], 0.235, 0.035, (0.12, 0.42, 0.80, 0.86), sides=8, sharp=2.6, name="Segment")
        p = k.mid + lean @ Vector((-0.10, 0.1, z + 0.16))
        for s in (-1, 1):
            P.plait(cloth("#4f9a1a"), [(p + lean @ Vector((-0.26 * t, s * 0.22 * t, 0.14 * t - 0.06 * t * t)), lean @ Vector((0, 0, 1))) for t in (0, 0.4, 0.8, 1)], 0.10, 0.03, (0.4, 1, 0.8, 0.1), sides=6, name="Leaf")
        P.tube(cloth("#7a5a24"), [p, p + lean @ Vector((-0.02, 0.0, 0.17))], (0.035, 0.03), 6, (1, 1), name="Stalk")
    gloves(f, cloth("#eeff5d"))
    legs(f, "#6d9a24", "#fbffe0", "#bc8737")
    f.about["pack"] = "#bc8737"
    return f


@outfit
def outfitCobaltShell():
    """It means bluish: a beetle's back, a beetle's horns."""
    f, k = person("light", iris="#1a5a9a", brows="#1a2438", mood="brave")
    shell, edge, under = surf("#0d4fae", rough=0.10, coat=1.0, metal=0.35), metal("#7fb4e6", 0.25), cloth("#0a2a52")
    b = torso(f, under)
    sleeves(f, under, r=0.262)
    with f.on("torso"):
        for s in (-1, 1):
            rings = []
            for i in range(9):
                t = i / 8
                w = 0.78 * math.sin(math.pi * min(1, 0.16 + t * 0.80)) ** 0.7
                x, z = -0.46 - 0.40 * math.sin(math.pi * (0.20 + 0.62 * t)), 1.98 - 1.36 * t
                rings.append([Vector((x + 0.30 * (q / 6) ** 2.2 * (0.6 + 0.4 * t), s * (0.02 + w * q / 6), z)) for q in range(7)])
            back = [[p + Vector((0.05, 0, 0)) for p in r] for r in rings]
            loop = [r + list(reversed(q)) for r, q in zip(rings, back)]
            P.net(shell, loop, "cap", "cap", 4, "WingCase")
            P.tube(edge, [r[-1] for r in rings], 0.028, 6, (1, 1), name="CaseRim")
        for i in range(5):
            y, z = (-0.34, 0.34, 0.0, -0.3, 0.3)[i], (1.64, 1.64, 1.36, 1.08, 1.08)[i]
            t = (1.98 - z) / 1.36
            x = -0.46 - 0.40 * math.sin(math.pi * (0.20 + 0.62 * t)) + (0.02 if y else -0.03)
            P.disc(gloss("#0a2347"), Vector((x, y, z)), Vector((-1, y * 0.8, 0.45)), 0.095, 0.03, sides=12, name="Dot")
    pauldrons(f, shell, edge, n=1, r=0.38)
    with f.on("head", "hat"):
        k.cap(shell, lambda a: 14, lambda a, t: 0.115 + 0.03 * (1 - t), sides=28, rows=9, lip=0.05, name="Helm")
        P.plait(edge, [k.at(0, e, 0.15) for e in (16, 36, 58, 80)] + [k.at(180, e, 0.15) for e in (62, 38, 16)], 0.045, 0.04, (0.7, 1, 1, 0.7), sides=6, name="Ridge")
        P.ribbon(edge, [k.at(a, 15, 0.13) for a in range(0, 360, 14)], 0.07, 0.03, closed=True, name="Rim")
        for s in (-1, 1):
            q = k.at(s * 26, 52, 0.12)[0]
            way = P.curve([q, q + Vector((0.18, s * 0.13, 0.32)), q + Vector((0.46, s * 0.30, 0.42)), q + Vector((0.70, s * 0.40, 0.28))], 3)
            P.tube(under, way, (0.045, 0.032, 0.026), 7, (1, 1), name="Antenna")
            P.blob(gloss("#3fa8ff", glow=0.35), way[-1], 0.075, sides=10, rows=7, name="Knob")
    gloves(f, leather("#295e7c"))
    legs(f, "#0a2a52", boot_mat=shell, sole="#061a36")
    f.about["pack"] = "#004a95"
    return f


@outfit
def outfitFragtastic():
    """Pin not included. Maybe."""
    f, k = person("tan", iris="#4a5a1a", brows="#2a2412", mood="sly")
    olive = surf("#7d8a34", c2="#59641f", pat="quilt", scale=(1.5, 2.2), rough=0.65, coat=0.2)
    steel, dark = metal("#c4ccd6", 0.25), surf("#3f4718", rough=0.7)
    b = torso(f, olive, puffs=5, deep=0.06)
    sleeves(f, olive, r=0.285)
    cuffs(f, dark, r=0.195, kind="band")
    hood_up(f, k, "#7d8a34", mat=surf("#7d8a34", c2="#59641f", pat="quilt", scale=(0.4, 1.5), rough=0.65, coat=0.2), trim=dark, lift=0.105)
    with f.on("head", "hat"):
        turned(steel, [(0.30, 0.56), (0.32, 0.60), (0.30, 0.72), (0.24, 0.78), (0.0, 0.80)], k.mid, 18, name="Fuse")
        P.plait(steel, [(k.mid + Vector(v), Vector(n)) for v, n in (((0.10, 0, 0.82), (0, 0, 1)), ((-0.18, 0, 0.86), (0, 0, 1)), ((-0.42, 0, 0.76), (-0.6, 0, 1)), ((-0.62, 0, 0.50), (-1, 0, 0.5)), ((-0.72, 0, 0.16), (-1, 0, 0.1)))], 0.13, 0.045, (0.9, 1, 1, 0.95, 0.7), sides=6, sharp=3, name="Lever")
        c = k.mid + Vector((0.06, 0.40, 0.68))
        P.fleece(metal("#f0c03a", 0.25), [c + Vector((math.cos(q) * 0.16, 0.05 * math.sin(q), math.sin(q) * 0.16)) for q in [math.tau * i / 14 for i in range(14)]], 0.032, sides=7, rough=0, closed=True, name="Ring")
        P.tube(metal("#f0c03a", 0.25), [k.mid + Vector((0.06, 0.18, 0.70)), c + Vector((0, 0.0, 0.02))], 0.026, 6, (1, 1), name="PinRod")
    strap(f, b, leather("#3a2f14"), wide=0.13, buckle="#c4ccd6", lift=0.06)
    gloves(f, leather("#4a5220"))
    legs(f, "#4a5220", "#2f3114")
    f.about["pack"] = "#8a8f94"
    return f


@outfit
def outfitCarbonFiber():
    """Military-grade, fine spun filament: a rider's suit and a closed helmet."""
    f = Figure()
    k = head(f, "tan")
    fibre = surf("#26282d", c2="#4a4e57", pat="carbon", scale=(3.0, 3.6), rough=0.22, coat=1.0)
    soft, line = surf("#17181b", rough=0.75), light("#ff5a1f", 0.9)
    b = torso(f, soft, rows=HOODIE)
    plates(f, fibre, None, lift=0.03, thick=0.07)
    sleeves(f, soft, r=0.252)
    pauldrons(f, fibre, None, n=1, r=0.39)
    bracers(f, fibre, None, r=0.215)
    with f.on("head"):
        k.cap(surf("#26282d", c2="#4a4e57", pat="carbon", scale=(0.7, 2.4), rough=0.18, coat=1.0), lambda a: -46 + 74 * max(0, math.cos(math.radians(a))) ** 0.9, lambda a, t: 0.13 + 0.02 * (1 - t), sides=34, rows=11, lip=0.05, name="Helm")
        P.shield(lambda a, e, o: k.at(a, e, o), gloss("#16181d"), (-66, 66), (-20, 34), 0.10, 0.06, 13, 8, name="Visor")
        P.shield(lambda a, e, o: k.at(a, e, o), gloss("#5a6472", glow=0.05), (-52, 30), (13, 25), 0.163, 0.006, 9, 3, name="Glare")
        P.shield(lambda a, e, o: k.at(a, e, o), fibre, (-58, 58), (-50, -18), 0.12, 0.07, 11, 5, name="Chin")
        for s in (-1, 1):
            P.plait(line, on_skull(k, [(s * 74, 34, 0.145), (s * 100, 30, 0.15), (s * 128, 20, 0.15), (s * 150, 4, 0.145)], 2), 0.03, 0.02, (0.4, 1, 1, 0.3), sides=6, name="Line")
    with f.on("torso"):
        for s in (-1, 1):
            P.plait(line, [b.at(180 - s * 26, z, 0.10) for z in (1.72, 1.5, 1.3, 1.12)], 0.024, 0.016, (0.5, 1, 1, 0.4), sides=6, name="Line")
            P.plait(line, [b.at(s * 30, z, 0.10) for z in (1.66, 1.5, 1.34, 1.2)], 0.022, 0.016, (0.5, 1, 1, 0.4), sides=6, name="Line")
        P.blob(fibre, (-0.52, 0, 1.62), (0.20, 0.17, 0.28), rot=(0, -14, 0), power=2.4, sides=16, rows=8, name="Hump")
    gloves(f, surf("#1c1d20", rough=0.5))
    legs(f, soft, boot_mat=fibre, sole="#0d0e10")
    f.about["pack"] = "#303238"
    return f


@outfit
def outfitDarkGloves():
    """The professional: a roll-neck, a holster and the famous dark gloves."""
    f, k = person("light", iris="#4a5a6a", brows="#3a2415", mood="stern", slim=SLIM)
    strands(f, k, "#4a2c18", [(0.17, [(a * 0.9, 32, 0.07), (a * 0.8, 62, 0.14), (180 - a * 0.4, 58, 0.11), (180 - a * 0.7, 10, 0.09)]) for a in (-62, -38, -14, 12, 36, 60)], thick=0.4)
    shades(f, k, lens="#17181c", frame="#0d0e11", big=1.0)
    knit = surf("#f4d79b", rough=1.0, sheen=0.5, pat="knit", scale=(3.2, 5.0))
    b = torso(f, knit, rows=HOODIE)
    sleeves(f, knit, r=0.255)
    cuffs(f, knit, r=0.175, kind="band")
    collar(f, knit, r=0.13, back=0.02, z=1.98, open_to=0, wide=(0.36, 0.38))
    brown = leather("#6d3f12")
    with f.on("torso"):
        for s in (-1, 1):
            P.ribbon(brown, [b.at(s * a, z, 0.02) for a, z in ((62, 1.2), (44, 1.44), (30, 1.68))] + [(Vector((x, s * 0.36, 1.95 - 0.3 * x * x)), Vector((x, 0, 1))) for x in (0.1, -0.1)] + [b.at(s * a, z, 0.02) for a, z in ((150, 1.66), (168, 1.46))], 0.09, 0.03, name="Harness")
        p, n = b.at(70, 1.14, 0.06)
        P.blob(brown, p, (0.10, 0.06, 0.17), rot=(0, 0, 70), power=3, sides=12, rows=7, name="Holster")
        P.blob(surf("#22242a", rough=0.4), p + Vector((0.02, 0.02, 0.17)), (0.055, 0.04, 0.08), rot=(0, 20, 70), power=3, sides=10, rows=6, name="Butt")
    belt(f, b, "#4a2a0c", z=0.98)
    gloves(f, leather("#a86400", rough=0.4))
    legs(f, "#2f3138", "#4a2a0c", "#1f1208")
    f.about["pack"] = "#a36700"
    return f


@outfit
def outfitDarkShirt():
    """The semi-pro: rolled sleeves, a headband, bare hands."""
    f, k = person("tan", iris="#4a2f14", brows="#2a1c12", mood="brave", slim=SLIM)
    hair_messy(f, k, "#33221a")
    brown = cloth("#c98016", pat="weave", scale=(8, 8))
    b = shirt(f, brown, short=True)
    for name in "LR":
        with f.on("arm" + name):
            P.fleece(cloth("#9a5c08"), [Vector((0.58, math.cos(a) * 0.235, math.sin(a) * 0.235)) for a in [math.tau * i / 14 for i in range(14)]], 0.06, sides=8, rough=0, closed=True, name="Roll")
    with f.on("torso"):
        P.shield(lambda a, z, o: b.at(a, z, o), cloth("#fff2da"), (-13, 13), (1.52, 1.90), -0.01, 0.03, 5, 4, name="Tee")
    bandana(f, k, "#d8402a", front=27)
    strap(f, b, leather("#5a3412"), wide=0.12, buckle="#e9c25a")
    belt(f, b, "#5a3412", z=0.98)
    with f.on("wristL"):
        P.ribbon(cloth("#d8402a"), [(Vector((-0.06, math.cos(a) * 0.17, math.sin(a) * 0.17)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 12 for i in range(12)]], 0.13, 0.03, closed=True, name="WristBand")
    bare_hands(f)
    legs(f, "#4a5468", "#6d4a22")
    f.about["pack"] = "#d99a3a"
    return f


@outfit
def outfitRed():
    """Target practice: on the plus side, nobody can say they missed you by accident."""
    f, k = person("light", iris="#6a3a2a", brows="#8a2a1a", mood="brave", hat=16)
    hair_short(f, k, "#a3381c", 0.05)
    red, white = cloth("#e8201c", sheen=0.4), cloth("#ffffff")
    b = torso(f, red, puffs=0)
    sleeves(f, red, r=0.275)
    cuffs(f, white, r=0.19, kind="band")
    collar(f, white, r=0.11)
    with f.on("torso"):
        for turn, z, r in ((180, 1.44, 0.30), (0, 1.38, 0.27)):
            for i, (q, m) in enumerate(((1.0, white), (0.68, red), (0.36, white))):
                ring = []
                for j in range(18):
                    a = math.tau * j / 18
                    ring.append(b.at(turn + math.degrees(math.sin(a) * r * q / 0.62), z + math.cos(a) * r * q, 0.012 + 0.014 * i))
                c, n = b.at(turn, z, 0.018 + 0.014 * i)
                P.net(m, [[p for p, _ in ring], [p + (c - p) * 0.5 + n * 0.012 for p, _ in ring], [c + n * 0.012]], "open", "point", 2, "Ring")
    with f.on("head", "hat"):
        cap = [(16, 38, red), (38, 60, white), (60, 78, red), (78, 90, white)]
        k.cap(red, lambda a: 16, lambda a, t: 0.09 + 0.05 * (1 - t), sides=28, rows=9, lip=0.03, name="Cap")
        for e0, e1, m in cap[1::2]:
            if e1 == 90:
                k.cap(m, lambda a: 74, lambda a, t: 0.152, sides=20, rows=3, lip=0.0, name="BullsEye")
            else:
                P.net(m, [[k.at(a, e, 0.112 + 0.05 * (e - 16) / 74)[0] for a in range(0, 360, 13)] for e in (36, 44, 52, 60)], "open", "open", 6, "CapRing")
        c = k.mid + Vector((0.40, 0, 0.17))
        P.blob(white, c + Vector((0.20, 0, -0.01)), (0.36, 0.40, 0.035), rot=(0, 9, 0), power=2.3, sides=20, rows=6, name="Peak", bend=lambda v: Vector((v.x, v.y, v.z - 0.35 * v.y * v.y)))
    gloves(f, leather("#b80f10"))
    legs(f, "#ffffff", "#b80f10", "#6d0808")
    f.about["pack"] = "#b70000"
    return f


@outfit
def outfitWhite():
    """The arctic avenger: a white parka with the fur hood up, and ice-blue goggles."""
    f, k = person("tan", iris="#3a6a8a", brows="#d9dee4", mood="brave")
    white, fur, blue = cloth("#eef2f6", sheen=0.5), pelt("#fbfdff"), cloth("#7fb8d9")
    b = torso(f, white, puffs=4, bands=((1.60, white),))
    skirt(f, white, z0=0.56, z1=0.98, wide=0.98)
    puffed_sleeves(f, (white, white, blue, white))
    cuffs(f, fur, r=0.2)
    hood_up(f, k, "#eef2f6", mat=white, trim=fur, lift=0.11)
    goggles(f, k, frame="#e6edf3", strap="#4f86a8", lens="#5fd0ff", el=40, lift=0.15)
    stripe_front(f, b, blue, z0=0.8, z1=1.72, lift=0.035)
    with f.on("torso"):
        b.hoop(fur, 0.60, 0.06, 0.14, lift=0.03, name="Hem")
        p, n = b.at(180, 1.46, 0.02)
        for i in range(3):
            a = math.pi * i / 3
            u = Vector((0, math.cos(a), math.sin(a)))
            P.plait(blue, [(p + u * q, n) for q in (-0.19, 0, 0.19)], 0.028, 0.018, (1, 1, 1), sides=6, name="Flake")
            for s in (-1, 1):
                for w in (-1, 1):
                    v = Vector((0, math.cos(a + w * 0.7), math.sin(a + w * 0.7)))
                    P.plait(blue, [(p + u * s * 0.10, n), (p + u * s * 0.10 + v * s * 0.075, n)], 0.022, 0.016, (1, 0.7), sides=6, name="FlakeArm")
    patches(f, white, deg=42, z=1.0, body=b, flap=blue)
    gloves(f, leather("#6d9ab5"))
    legs(f, "#cfd8e0", "#6d7f8e", trim=fur)
    f.about["pack"] = "#cfd8e0"
    return f


@outfit
def outfitSnow():
    """It's shirt weather: somebody's snowman got up and left."""
    f = Figure()
    k = head(f, "#ffffff", nose=False, ears=False)
    snow = wool("#fbfdff", c2="#dcecf8", scale=(1.3, 1.3))
    ice = cloth("#8fd2ea")
    coal = surf("#22252c", rough=0.7)
    with f.on("head"):
        P.blob(snow, k.mid, (0.60, 0.585, 0.61), sides=30, rows=18, name="SnowHead")
        for s in (-1, 1):
            p, n = k.at(s * 23, 6, 0.085)
            P.disc(coal, p, n, 0.085, 0.05, sides=10, dome=0.6, name="CoalEye")
        p, n = k.at(0, -6, 0.06)
        P.tube(surf("#ff8a24", rough=0.7), [p, p + Vector((0.20, 0, 0.0)), p + Vector((0.42, 0.01, -0.03))], (0.085, 0.06, 0.012), 10, (1, 1), name="Carrot")
        for i, d in enumerate((-30, -18, -6, 6, 18, 30)):
            p, n = k.at(d, -26 - 7 * math.cos(math.radians(d * 3)), 0.085)
            P.blob(coal, p, 0.032, sides=7, rows=5, name="Mouth")
    f.about["eyes"] = round(k.at(24, 3)[0].z, 3)
    b = torso(f, snow, rows=[(z, x * 1.10, y * 1.08) for z, x, y in COAT], puffs=0)
    sleeves(f, snow, r=0.29)
    buttons(f, b, "#22252c", (0.98, 1.24, 1.50), size=0.065, mat=coal)
    scarf(f, surf("#e2323a", c2="#ffffff", pat="stripes", scale=(0.4, 5.0), rough=1.0, sheen=0.5), long=1.0, r=0.14, fringe="#ffffff")
    with f.on("head", "hat"):
        for s in (-1, 1):
            P.disc(cloth("#2f9ad0"), k.at(s * 90, 2, 0.10)[0], Vector((0, s, 0)), 0.19, 0.12, sides=16, name="EarMuff")
        P.ribbon(metal("#d9e6ef", 0.3), [k.at(90 if a > 0 else -90, 90 - abs(a), 0.13) for a in range(-80, 81, 16)], 0.09, 0.03, name="MuffBand")
        # a twig that was always there
        for i, (d, long) in enumerate(((-14, 0.36), (12, 0.44), (34, 0.30))):
            a = math.radians(d)
            q = k.mid + Vector((-0.10, 0.02 * i, 0.58))
            P.tube(cloth("#7a5230"), P.curve([q, q + Vector((-0.03, math.sin(a) * long * 0.5, long * 0.55)), q + Vector((-0.02, math.sin(a) * long * 1.1, long))], 2), (0.028, 0.02, 0.012), 6, (1, 1), name="Twig")
    cuffs(f, ice, r=0.2, kind="band")
    gloves(f, cloth("#e2323a"))
    legs(f, snow, "#8fd2ea", "#4a9abf")
    f.about["pack"] = "#77c4dd"
    return f


@outfit
def outfitBlackIce():
    """The patch of road one only ever sees too late."""
    f, k = person("light", iris="#5fd0ff", brows="#2a2f38", mood="stern")
    dark, trim_, ice = surf("#4a5058", rough=0.6, sheen=0.3, coat=0.25), cloth("#23272e"), jewel("#8fe0ff", 0.45)
    b = torso(f, dark, puffs=4, bands=((1.58, trim_),))
    puffed_sleeves(f, (trim_, dark, dark, trim_))
    cuffs(f, trim_, r=0.19, kind="band")
    mask(f, k, "#23272e", up=-6)
    beanie(f, k, "#2f343c", band="#5e6473", pat="knit", low=18, tall=0.10)
    goggles(f, k, frame="#14171c", strap="#5e6473", lens="#8fe0ff", el=39, lift=0.17)
    collar(f, trim_, r=0.14)
    crystals(f, ice, [((0.0, s * 0.60, 1.86), (-0.06, s * 0.80, 2.42), 0.12) for s in (-1, 1)] + [((0.14, s * 0.58, 1.86), (0.24, s * 0.80, 2.20), 0.085) for s in (-1, 1)] + [((-0.16, s * 0.56, 1.84), (-0.40, s * 0.72, 2.22), 0.09) for s in (-1, 1)])
    with f.on("torso"):
        for y, z, h in ((0.0, 1.62, 0.52), (-0.20, 1.44, 0.40), (0.20, 1.44, 0.40), (0.0, 1.22, 0.34)):
            q, _ = b.at(180 - y * 90, z, -0.02)
            P.gem(ice, q, q + Vector((-h * 0.85, y * 0.5, h * 0.62)), 0.095, name="BackShard")
    gloves(f, leather("#30353f"))
    legs(f, "#2c3038", "#1c1f25", trim=cloth("#5e6473"))
    f.about["pack"] = "#3c424c"
    return f


@outfit
def outfitCoconut():
    """It's the coco fruit! Hard outside, all heart inside."""
    f, k = person("brown", iris="#3a2414", brows="#2a1a10", mood="glad", hat=20)
    husk = surf("#8a6238", c2="#5f4022", c3="#b08a58", pat="fibre", scale=(1.4, 1.6), rough=1.0, sheen=0.2)
    white = surf("#fdfbf4", rough=0.6, sheen=0.4)
    b = torso(f, husk, puffs=0)
    sleeves(f, husk, r=0.275)
    cuffs(f, white, r=0.19, kind="band")
    with f.on("torso"):
        # split open in front
        P.shield(lambda a, z, o: b.at(a, z, o), white, (-24, 24), (0.98, 1.74), 0.0, 0.035, 9, 8, name="Flesh")
        for s in (-1, 1):
            P.plait(surf("#5f4022", rough=1.0), [b.at(s * (24 + 3 * math.sin(i * 2.1)), 0.96 + 0.2 * i, 0.03) for i in range(5)], 0.045, 0.035, (0.7, 1, 1, 1, 0.7), sides=6, name="Crack")
        for i in range(11):
            a = math.radians(-150 + 30 * i)
            d = Vector((math.cos(a), math.sin(a) * 1.15, 0))
            P.plait(cloth("#4fae3a" if i % 2 else "#3a8f2c"), [(Vector((0, 0, 1.94)) + d * (0.32 + 0.52 * t) - Vector((0, 0, 0.26 * t * t - 0.05 * t)), d * 0.5 + Vector((0, 0, 1))) for t in (0, 0.35, 0.7, 1)], 0.12, 0.03, (0.5, 1, 0.85, 0.08), sides=6, name="PalmLeaf")
    with f.on("head", "hat"):
        r, z = 0.55, 0.20
        lean = 14
        turned(husk, [(r, z), (r + 0.055, z + 0.02), (r + 0.05, z + 0.16), (r - 0.04, z + 0.33), (r - 0.24, z + 0.45), (0.0, z + 0.49)], k.mid, 26, wave=lambda a, i: (0, 0.05 * math.sin(math.radians(a * 7)) if i < 2 else 0), name="ShellHat", lean=lean)
        turned(white, [(r - 0.01, z - 0.02), (r + 0.045, z - 0.015), (r + 0.05, z + 0.03), (r + 0.01, z + 0.04)], k.mid, 26, wave=lambda a, i: (0, 0.05 * math.sin(math.radians(a * 7))), start="open", end="open", name="ShellRim", lean=lean)
        turn = Matrix.Rotation(math.radians(-lean), 3, "Y")
        for i in range(3):
            a = math.tau * i / 3
            P.disc(surf("#33200f", rough=1.0), k.mid + turn @ Vector((math.cos(a) * 0.12 - 0.02, math.sin(a) * 0.12, z + 0.475)), turn @ Vector((math.cos(a) * 0.2, math.sin(a) * 0.2, 1)), 0.05, 0.015, sides=10, name="CocoEye")
    gloves(f, leather("#4a3420"))
    legs(f, "#4a7a35", "#4a3420")
    f.about["pack"] = "#f0ebe0"
    return f


@outfit
def outfitWave():
    """Send them to Davy Jones' locker, and be back for tea."""
    f, k = person("warm", iris="#1a6aa8", brows="#5a3418", mood="glad", slim=SLIM, hat=24)
    hair_curly(f, k, "#6d3f1f", 0.13)
    sea = cloth("#1b93e6", c2="#ffffff", c3="#0c5fa8", pat="waves", scale=(1.0, 1.5))
    white, navy = cloth("#ffffff"), cloth("#0c3f78")
    b = torso(f, sea, rows=HOODIE)
    sleeves(f, sea, r=0.255)
    cuffs(f, white, r=0.175, kind="band")
    with f.on("torso"):
        # the square collar of a sailor
        for layer, (m, q) in enumerate(((white, 1.0), (navy, 0.86))):
            z = 0.02 + 0.014 * layer
            pts = [(-0.60 * q, 0.42 * q, 1.62), (-0.62 * q, 0.0, 1.64), (-0.60 * q, -0.42 * q, 1.62)]
            rings = []
            for t in (0.0, 0.35, 0.7, 1.0):
                w = (0.30 + 0.20 * t) * (0.94 + 0.06 * q)
                x = -0.12 - (0.46 * q + 0.02) * t
                rings.append([Vector((x + 0.02 * abs(j - 3), (j - 3) / 3 * w, 1.965 - 0.30 * t * t + z)) for j in range(7)])
            loop = [r + [p - Vector((0, 0, 0.03)) for p in reversed(r)] for r in rings]
            P.net(m, loop, "cap", "cap", 3, "SailorCollar")
        for s in (-1, 1):
            P.plait(white, [(Vector((-0.06, s * 0.36, 1.99)), Vector((0, s * 0.3, 1)))] + [b.at(s * d, z, 0.03) for d, z in ((38, 1.80), (24, 1.64), (6, 1.42))], 0.10, 0.03, (1, 1, 0.8, 0.3), sides=6, sharp=2.8, name="CollarFront")
        p, n = b.at(0, 1.40, 0.05)
        P.blob(cloth("#e8323a"), p, (0.06, 0.07, 0.06), sides=10, rows=6, name="Knot")
        for s in (-1, 1):
            P.plait(cloth("#e8323a"), [(p, n), (p + Vector((0.02, s * 0.09, -0.12)), n), (p + Vector((0.0, s * 0.13, -0.25)), n)], 0.065, 0.025, (0.5, 1, 0.8), sides=6, name="KnotEnd")
    with f.on("head", "hat"):
        # a sailor's cap
        r, z, lean = 0.50, 0.30, 12
        turned(white, [(r, z - 0.06), (r + 0.06, z - 0.05), (r + 0.09, z + 0.12), (r + 0.04, z + 0.16), (r - 0.02, z + 0.10)], k.mid, 28, start="open", end="open", name="CapRim", lean=lean)
        turned(white, [(r - 0.02, z + 0.02), (r - 0.05, z + 0.22), (r - 0.20, z + 0.33), (0.0, z + 0.36)], k.mid, 26, start="open", name="CapTop", lean=lean)
        P.ribbon(navy, [(k.mid + Matrix.Rotation(math.radians(-lean), 3, "Y") @ Vector((math.cos(a) * (r + 0.078), math.sin(a) * (r + 0.078) * 0.96, z + 0.03)), Vector((math.cos(a), math.sin(a), 0))) for a in [math.tau * i / 26 for i in range(26)]], 0.05, 0.02, closed=True, name="CapLine")
    gloves(f, cloth("#fdf5f1"))
    legs(f, "#ffffff", "#0c3f78", "#08294f")
    f.about["pack"] = "#2178ae"
    return f


@outfit
def outfitParrotfish():
    """Show off your scales around the island. Coral, beware!"""
    f, k = person("light", iris="#c2359a", brows="#1a7a86", mood="sly")
    scales = surf("#2fc4c4", c2="#ff7ac0", c3="#8ff5d9", pat="scales", scale=(2.0, 2.4), rough=0.22, coat=0.9)
    pink, sun = gloss("#ff6fb5"), gloss("#ffd24a")
    b = torso(f, scales, bands=((1.60, surf("#ff8cc8", c2="#2fc4c4", c3="#ffd24a", pat="scales", scale=(2.0, 2.4), rough=0.22, coat=0.9)),))
    sleeves(f, scales, r=0.27, forearm=surf("#ff8cc8", c2="#2fc4c4", c3="#ffd24a", pat="scales", scale=(2.0, 2.4), rough=0.22, coat=0.9))
    hood_up(f, k, "#2fc4c4", mat=surf("#2fc4c4", c2="#ff7ac0", c3="#8ff5d9", pat="scales", scale=(0.4, 1.5), rough=0.22, coat=0.9), trim=pink, lift=0.105)
    with f.on("head", "hat"):
        for s in (-1, 1):
            q, n = k.at(s * 52, 50, 0.13)
            P.blob(gloss("#fff6d9"), q, 0.13, sides=12, rows=9, name="FishEye")
            P.blob(gloss("#16222e"), q + n * 0.075 + Vector((0.02, 0, 0)), 0.075, sides=10, rows=7, name="Pupil")
        fin = [((0.30, 0, 0.60), (0.36, 0, 0.92)), ((0.06, 0, 0.66), (0.02, 0, 1.12)), ((-0.20, 0, 0.62), (-0.34, 0, 1.10)), ((-0.42, 0, 0.46), (-0.68, 0, 0.90)), ((-0.56, 0, 0.24), (-0.90, 0, 0.58))]
        P.blade(sun, [k.mid + Vector(a) for a, _ in fin] + [k.mid + Vector(c) for _, c in reversed(fin)], 0.05, name="Crest")
        for a, c in fin:
            P.tube(pink, [k.mid + Vector(a), k.mid + Vector(c) + (Vector(c) - Vector(a)).normalized() * 0.07], (0.045, 0.02), 6, (1, 1), name="Ray")
    for name, s in (("L", 1), ("R", -1)):
        with f.on("arm" + name):
            for i in range(4):
                a = math.radians(-30 + 34 * i)
                P.plait(sun if i % 2 else pink, [(Vector((0.02 - 0.02 * i, s * 0.16, 0.10)) + Vector((-math.sin(a) * 0.5, s * math.cos(a) * 0.34, 0.34)) * t, Vector((0, s * 0.4, 1))) for t in (0, 0.4, 0.8, 1)], 0.10, 0.03, (0.5, 1, 0.9, 0.2), sides=6, name="Fin")
    with f.on("torso"):
        for s in (-1, 1):
            P.plait(pink, [(Vector((-0.46, s * 0.10, 0.92)) + Vector((-0.62 * t, s * 0.52 * t, 0.16 * t)), Vector((-0.3, 0, 1))) for t in (0, 0.4, 0.8, 1)], 0.17, 0.04, (0.4, 0.8, 1.1, 0.3), sides=6, name="Tail")
    gloves(f, gloss("#ff6fb5"))
    legs(f, "#1f8f9a", boot_mat=pink, sole="#a83a78")
    f.about["pack"] = "#37aeab"
    return f


@outfit
def outfitEvent():
    """The event winner: a purple jacket, a golden laurel, a medal that still shines."""
    f, k = person("warm", iris="#6a3ac0", brows="#4a2a18", mood="glad", slim=SLIM)
    hair_messy(f, k, "#5a3420")
    purple = cloth("#9a5cf0", c2="#ffe27a", pat="stars", scale=(1.3, 1.3), sheen=0.5)
    gold, white = metal("#ffcf4a", 0.2), cloth("#ffffff")
    b = torso(f, purple)
    sleeves(f, cloth("#ffffff", sheen=0.4), r=0.27)
    for name in "LR":
        with f.on("arm" + name):
            for x in (0.50, 0.62):
                P.ribbon(cloth("#9a5cf0"), [(Vector((x, math.cos(a) * 0.277, math.sin(a) * 0.277)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 14 for i in range(14)]], 0.055, 0.016, closed=True, name="SleeveBand")
    cuffs(f, cloth("#7a3fd0"), r=0.185, kind="band")
    collar(f, cloth("#7a3fd0"), r=0.12)
    stripe_front(f, b, gold, wide=0.05, z0=0.8, z1=1.8)
    with f.on("torso"):
        b.hoop(cloth("#7a3fd0"), 0.77, 0.035, 0.15, lift=0.012, name="Hem")
        for s in (-1, 1):
            P.plait(cloth("#ff4f7a" if s > 0 else "#ffffff"), [(Vector((0.0, s * 0.34, 2.0)), Vector((0, s * 0.3, 1)))] + [b.at(s * d, z, 0.045) for d, z in ((36, 1.80), (22, 1.62), (5, 1.42))], 0.06, 0.025, (1, 1, 1, 0.8), sides=6, sharp=2.8, name="Ribbon")
        p, n = b.at(0, 1.34, 0.07)
        P.disc(gold, p, n, 0.145, 0.045, sides=20, name="Medal")
        P.star(light("#fff3b0", 0.5), p + n * 0.05, n, 0.09, 0.025, name="MedalStar")
        p, n = b.at(180, 1.44, 0.02)
        P.star(gold, p, n, 0.24, 0.04, name="BackStar")
    with f.on("head", "hat"):
        for s in (-1, 1):
            for i in range(8):
                a = s * (18 + i * 19)
                p, n = k.at(a, 30 + 5 * math.sin(i), 0.12)
                t_ = (k.at(a - s * 12, 34, 0.15)[0] - k.at(a, 30, 0.12)[0]).normalized()
                for up in (-1, 1):
                    P.plait(gold, [(p + (t_ + Vector((0, 0, 0.55 * up))).normalized() * 0.20 * t + n * 0.06 * t, n) for t in (0, 0.45, 0.8, 1)], 0.06, 0.022, (0.5, 1, 0.7, 0.1), sides=6, name="Laurel")
    gloves(f, cloth("#ffffff"))
    legs(f, "#4a3a7a", "#ffffff", "#7a3fd0")
    f.about["pack"] = "#7a3fd0"
    return f


@outfit
def outfitGold():
    """Capital gains: a golden suit, a tall hat, a glass in one eye. Justice for Chrome."""
    f, k = person("light", iris="#5a4a2a", brows="#ffffff", mood="sly", slim=SLIM, hat=14)
    hair_short(f, k, "#f4f4f0", 0.03)
    with f.on("head"):
        for s in (-1, 1):
            P.plait(hair_mat("#ffffff"), on_skull(k, [(s * 1, -15, 0.05), (s * 14, -18, 0.08), (s * 28, -17, 0.08), (s * 40, -6, 0.13)], 2), 0.07, 0.06, (0.9, 1.1, 0.8, 0.1), sides=8, name="Moustache")
        p, n = k.at(24, 2, 0.055)
        P.fleece(metal("#ffd24a", 0.15), [p + (Vector((0, 0, 1)).cross(n).normalized() * math.cos(q) + Vector((0, 0, 1)) * math.sin(q)) * 0.135 for q in [math.tau * i / 16 for i in range(16)]], 0.022, sides=6, rough=0, closed=True, name="Monocle")
    suit = metal("#f4c33a", 0.32)
    black = surf("#17151a", rough=0.35, coat=0.3)
    b = torso(f, suit, rows=HOODIE)
    skirt(f, suit, z0=0.46, z1=0.98, wide=0.98)
    sleeves(f, suit, r=0.255)
    cuffs(f, cloth("#ffffff"), r=0.17, thick=0.07)
    with f.on("torso"):
        P.shield(lambda a, z, o: b.at(a, z, o), cloth("#ffffff"), (-14, 14), (1.14, 1.88), -0.005, 0.03, 5, 5, name="ShirtFront")
    lapels(f, b, metal("#ffdf7a", 0.25), z0=1.06, wide=0.13)
    bow_tie(f, b, black)
    buttons(f, b, "#17151a", (1.18, 1.34), size=0.04, mat=black)
    with f.on("torso"):
        p, n = b.at(180, 1.46, 0.02)
        P.disc(metal("#ffe690", 0.15), p, n, 0.20, 0.04, sides=20, name="Coin")
        draw(f, b, 180, 1.46, ([(0.45, 0.55), (0.0, 0.72), (-0.45, 0.40), (0.0, 0.0), (0.45, -0.40), (0.0, -0.72), (-0.45, -0.55)], [(0, 1.0), (0, 0), (0, -1.0)]), surf("#a87410", rough=0.4), size=0.11, wide=0.022, lift=0.065)
    with f.on("head", "hat"):
        lean = 12
        r, z = 0.49, 0.27
        turned(suit, [(r, z), (r + 0.24, z), (r + 0.26, z + 0.03), (r + 0.21, z + 0.05), (r + 0.02, z + 0.05), (r - 0.03, z + 0.12), (r - 0.02, z + 0.42), (r + 0.045, z + 0.67), (r + 0.03, z + 0.70), (0.0, z + 0.70)], k.mid, 28, name="TopHat", lean=lean)
        turned(black, [(r - 0.02, z + 0.05), (r + 0.015, z + 0.06), (r + 0.01, z + 0.20), (r - 0.04, z + 0.21)], k.mid, 26, start="open", end="open", name="HatBand", lean=lean)
    gloves(f, cloth("#ffffff"))
    legs(f, "#17151a", "#17151a", "#000000")
    f.about["pack"] = "#e0ac2a"
    return f


@outfit
def outfitRain():
    """Feeling a little blue there? A good raincoat helps."""
    f, k = person("light", iris="#335ba3", brows="#4a3a2a", mood="calm")
    coat, lining = surf("#3d6ec2", rough=0.14, coat=1.0), cloth("#cfe0f7", c2="#7799d4", pat="stripes", scale=(5, 0.5))
    b = torso(f, coat, rows=ROBE[1:] if len(ROBE) > 6 else COAT, puffs=0)
    sleeves(f, coat, r=0.28)
    cuffs(f, lining, r=0.195, kind="band")
    hood_up(f, k, "#3d6ec2", mat=surf("#3d6ec2", rough=0.14, coat=1.0), trim=gloss("#7fa9ea"), lift=0.12, peak=0.16)
    strands(f, k, "#6d4a2c", [(0.13, [(180, 70, 0.02), (a * 0.7, 50, 0.05), (a, 28 - abs(a) * 0.25, 0.09), (a * 1.05, e, 0.09)]) for a, e in ((-26, 10), (-8, 15), (10, 15), (28, 8))], edge=False)
    stripe_front(f, b, gloss("#7fa9ea"), wide=0.10, z0=0.72, z1=1.80)
    for s in (-1, 1):
        buttons(f, b, "#f2f6ff", (0.96, 1.22, 1.48), deg=s * 9, size=0.045, mat=gloss("#f2f6ff"))
    patches(f, coat, deg=46, z=1.0, size=(0.05, 0.19, 0.14), body=b, flap=gloss("#7fa9ea"))
    rnd = random.Random(12)
    drop = gloss("#d9ecff", glow=0.12)
    with f.on("head", "hat"):
        for i in range(16):
            a, e = rnd.uniform(60, 300), rnd.uniform(10, 80)
            p, n = k.at(a, e, 0.13)
            P.blob(drop, p, rnd.uniform(0.022, 0.042), sides=8, rows=5, name="Drop")
    with f.on("torso"):
        for i in range(18):
            p, n = b.at(rnd.uniform(0, 360), rnd.uniform(1.1, 1.78), 0.0)
            P.blob(drop, p, rnd.uniform(0.022, 0.042), sides=8, rows=5, name="Drop")
    gloves(f, gloss("#7799d4"))
    legs(f, "#24407a", boot_mat=gloss("#f3c93a"), sole="#b8901a")
    f.about["pack"] = "#95a1af"
    return f


@outfit
def outfitCowz():
    """Moo. The bell is so they can hear you coming."""
    f, k = person("light", iris="#4a3524", brows="#3a2a20", mood="glad")
    hide = cloth("#ffffff", c2="#2a2628", pat="spots", scale=(1.0, 1.1), sheen=0.5)
    b = torso(f, hide)
    sleeves(f, hide, r=0.28)
    hood_up(f, k, "#ffffff", mat=cloth("#ffffff", c2="#2a2628", pat="spots", scale=(0.22, 0.7), sheen=0.5), trim=cloth("#f6b7b2"), lift=0.11)
    with f.on("head", "hat"):
        for s in (-1, 1):
            q, n = k.at(s * 62, 40, 0.09)
            P.plait(hide, [(q + Vector((-0.05 * t, s * 0.40 * t, 0.10 * t - 0.16 * t * t)), Vector((0.5, 0, 1))) for t in (0, 0.35, 0.75, 1)], 0.14, 0.06, (0.6, 1.0, 0.8, 0.15), sides=8, name="Ear")
            P.plait(cloth("#f6b7b2"), [(q + Vector((0.02 - 0.05 * t, s * 0.40 * t, 0.045 + 0.10 * t - 0.16 * t * t)), Vector((0.5, 0, 1))) for t in (0.2, 0.45, 0.75, 0.9)], 0.085, 0.03, (0.4, 1.0, 0.8, 0.15), sides=6, name="InnerEar")
            h = k.at(s * 34, 58, 0.09)[0]
            P.tube(surf("#f2e4c4", rough=0.4, coat=0.4), P.curve([h, h + Vector((0.02, s * 0.15, 0.20)), h + Vector((0.06, s * 0.14, 0.42))], 3), (0.095, 0.07, 0.02), 10, (1, 3), name="Horn")
        P.blob(cloth("#2a2628"), k.at(0, 62, 0.13)[0], (0.12, 0.10, 0.10), sides=10, rows=7, name="Tuft")
    collar(f, leather("#c0392b"), r=0.07, back=0.02, z=1.90, open_to=0, wide=(0.44, 0.50))
    with f.on("torso"):
        p, n = b.at(0, 1.66, 0.10)
        P.tube(metal("#f0c03a", 0.22), [p + Vector((0, 0, 0.12)), p + Vector((0.02, 0, 0.02)), p + Vector((0.05, 0, -0.10))], (0.045, 0.085, 0.115), 12, (3, 1), name="Bell")
        P.blob(surf("#8a5a14", rough=0.5), p + Vector((0.055, 0, -0.12)), 0.035, sides=8, rows=5, name="Clapper")
    with f.on("hips"):
        P.shield(lambda a, z, o: b.at(a, z, o), cloth("#f6b7b2"), (-24, 24), (0.80, 1.02), 0.0, 0.05, 7, 4, name="Belly")
    with f.on("tail1"):
        P.tube(hide, P.curve([(-0.42, 0, 0.98), (-0.72, 0.03, 0.86), (-0.94, 0.06, 0.62)], 3), (0.055, 0.045, 0.04), 8, (1, 1), name="Tail")
        P.blob(cloth("#2a2628"), (-0.99, 0.065, 0.53), (0.08, 0.08, 0.13), sides=10, rows=7, name="TailTuft")
    gloves(f, surf("#4a4446", rough=0.6))
    legs(f, hide, "#4a4446", "#2a2628")
    f.about["pack"] = "#7d7d7d"
    return f


@outfit
def outfitChameleon():
    """Jack of all trades, master of none, never where you left it."""
    f, k = person("light", iris="#1a7a6a", brows="#2a6a4a", mood="sly")
    hide = surf("#3fc9b8", c2="#8adb2f", c3="#e8f06a", pat="scales", scale=(1.6, 2.0), rough=0.35, coat=0.6)
    lime, sun = gloss("#9ae03a"), gloss("#f2a83a")
    b = torso(f, hide, bands=((1.60, surf("#8adb2f", c2="#3fc9b8", c3="#e8f06a", pat="scales", scale=(1.6, 2.0), rough=0.35, coat=0.6)),))
    sleeves(f, hide, r=0.27, forearm=surf("#8adb2f", c2="#3fc9b8", c3="#e8f06a", pat="scales", scale=(1.6, 2.0), rough=0.35, coat=0.6))
    hood_up(f, k, "#3fc9b8", mat=surf("#3fc9b8", c2="#8adb2f", c3="#e8f06a", pat="scales", scale=(0.4, 1.4), rough=0.35, coat=0.6), trim=lime, lift=0.105)
    with f.on("head", "hat"):
        for s in (-1, 1):
            q, n = k.at(s * 50, 46, 0.08)
            d = (n + Vector((0.35, 0, 0.15))).normalized() if s > 0 else (n + Vector((-0.25, 0, 0.35))).normalized()
            P.tube(hide, [q, q + d * 0.12, q + d * 0.20], (0.19, 0.16, 0.10), 14, (1, 3), name="Turret")
            P.blob(gloss("#fff8d9"), q + d * 0.19, 0.095, sides=12, rows=8, name="EyeBall")
            P.blob(gloss("#16222e"), q + d * 0.255, 0.052, sides=9, rows=6, name="Pupil")
        P.blade(lime, [k.mid + Vector(v) for v in ((0.32, 0, 0.58), (0.0, 0, 0.62), (-0.36, 0, 0.50), (-0.58, 0, 0.20), (-0.86, 0, 0.62), (-0.56, 0, 1.00), (-0.10, 0, 1.02))], 0.09, name="Casque")
    with f.on("torso"):
        for i in range(6):
            q, n = b.at(180, 1.80 - i * 0.16, 0.0)
            P.gem(sun, q, q + Vector((-0.20, 0, 0.12)), 0.075, waist=0.2, name="Spine")
    with f.on("hips"):
        # a tail rolled up behind
        c = Vector((-0.80, 0.0, 0.98))
        way = [Vector((-0.40, 0, 0.84))] + [c + Vector((math.cos(a) * r, 0, math.sin(a) * r)) for a, r in [(math.radians(-60 - 52 * i), 0.36 - 0.033 * i) for i in range(10)]]
        P.tube(hide, P.curve(way, 2), (0.12, 0.10, 0.07, 0.045), 10, (1, 3), name="Curl")
    gloves(f, lime)
    legs(f, hide, boot_mat=lime, sole="#4a8a1a")
    f.about["pack"] = "#e0a237"
    return f


@outfit
def outfitPastel():
    """What an artistic phenomenon! Clouds on the front, ears on the hood."""
    f, k = person("pale", iris="#8a6af0", brows="#c79be8", mood="glad", slim=SLIM)
    sky = cloth("#a9d4ff", c2="#ffffff", c3="#ffc6ea", pat="clouds", scale=(1.0, 1.1), sheen=0.6)
    lilac, pink = cloth("#d7bdf2", sheen=0.6), cloth("#ffc6ea", sheen=0.6)
    b = torso(f, sky, rows=HOODIE)
    sleeves(f, sky, r=0.262, forearm=lilac)
    cuffs(f, pink, r=0.18, kind="band")
    hood_up(f, k, "#d7bdf2", mat=lilac, trim=wool("#ffffff"), lift=0.10)
    strands(f, k, "#ffb3dc", [(0.15, [(180, 70, 0.02), (a * 0.7, 50, 0.05), (a, 28 - abs(a) * 0.3, 0.09), (a * 1.05, e, 0.09)]) for a, e in ((-34, 0), (-16, 13), (2, 17), (20, 13))], edge=False)
    strands(f, k, "#a9c8ff", [(0.12, [(180, 70, 0.02), (a * 0.7, 50, 0.055), (a, 26, 0.095), (a * 1.02, e, 0.095)]) for a, e in ((36, 0),)], edge=False)
    with f.on("head", "hat"):
        for s, bend in ((1, 0.0), (-1, 0.34)):
            q = k.at(s * 52, 62, 0.06)[0]
            way = [q, q + Vector((-0.06, s * 0.05, 0.28)), q + Vector((-0.12 - bend * 0.3, s * (0.07 + bend * 0.5), 0.52 - bend * 0.22)), q + Vector((-0.14 - bend * 0.7, s * (0.06 + bend * 1.1), 0.72 - bend * 0.86))]
            n = Vector((0.8, 0, 0.6))
            P.plait(lilac, [(p, n) for p in P.curve(way, 2)], 0.15, 0.07, (0.7, 1.0, 1.0, 0.9, 0.2), sides=10, name="BunnyEar")
            P.plait(pink, [(p + n * 0.05, n) for p in P.curve(way, 2)], 0.08, 0.035, (0.5, 1.0, 1.0, 0.8, 0.1), sides=8, name="InnerEar")
    with f.on("torso"):
        for s in (-1, 1):
            P.tube(pink, [b.at(s * 9, z, 0.03)[0] for z in (1.80, 1.62, 1.46)], 0.026, 6, (3, 3), name="String")
        p, n = b.at(180, 0.96, 0.05)
        P.blob(wool("#ffffff", scale=(3, 3)), p, 0.19, sides=14, rows=9, name="BunnyTail")
        # a rainbow on the back
        for i, c in enumerate(("#ff9ecb", "#ffd68a", "#b8f0c0", "#a9c8ff")):
            r = 0.27 - 0.052 * i
            P.plait(cloth(c), [b.at(180 + math.degrees(math.cos(math.radians(a)) * r / 0.66), 1.36 + math.sin(math.radians(a)) * r, 0.02) for a in range(0, 181, 22)], 0.028, 0.018, [1] * 9, sides=6, sharp=2.8, name="Rainbow")
    gloves(f, cloth("#ffc6ea"))
    legs(f, "#8693ff", "#ffffff", "#ffc6ea")
    f.about["pack"] = "#8693ff"
    return f


@outfit
def outfitChrys():
    """Sourced from the luxurious plants of Bunker 16."""
    f, k = person("pale", iris="#a8431f", brows="#2a1712", mood="calm")
    hair_buns(f, k, "#2a1712", tie="#e8b23a")
    robe = cloth("#fff3e4", c2="#e8743a", c3="#f2b84a", pat="petals", scale=(1.2, 1.2), sheen=0.6)
    rust, gold = cloth("#b1492c", sheen=0.5), metal("#e8b23a", 0.25)
    b = torso(f, robe, rows=ROBE)
    robe_sleeves(f, robe, rust, flare=1.7)
    lapels(f, b, rust, z0=1.10, wide=0.11)
    with f.on("torso"):
        b.hoop(rust, 1.05, 0.045, 0.26, lift=0.015, name="Sash")
        b.hoop(gold, 1.05, 0.055, 0.06, lift=0.02, name="Cord")
        b.hoop(rust, 0.36, 0.03, 0.10, lift=0.01, name="Hem")
        p, n = b.at(180, 1.08, 0.07)
        P.blob(rust, p, (0.12, 0.27, 0.19), power=2.6, sides=14, rows=8, name="Bow")
        for s in (-1, 1):
            P.plait(rust, [(p + Vector((-0.04, s * 0.10, -0.08)), n), (p + Vector((-0.05, s * 0.16, -0.32)), n), (p + Vector((-0.02, s * 0.20, -0.56)), n)], 0.10, 0.03, (0.8, 1, 1), sides=6, sharp=3, name="BowEnd")
    bloom, heart = cloth("#ff9a4a"), light("#ffe07a", 0.4)
    with f.on("head", "hat"):
        q, n = k.at(66, 46, 0.12)
        flower(cloth("#ffb86a"), heart, q, n, 0.25, petals=12, name="Bloom")
        flower(bloom, heart, q + n * 0.04, n, 0.17, petals=9, name="BloomIn")
        for s in (-1, 1):
            P.tube(gold, [k.mid + Vector((-0.30, s * 0.10, 0.52)), k.mid + Vector((-0.46, s * 0.55, 0.78))], 0.022, 6, (3, 3), name="HairPin")
            P.blob(gold, k.mid + Vector((-0.46, s * 0.55, 0.78)), 0.05, sides=8, rows=6, name="PinHead")
    with f.on("torso"):
        for s, z, c in ((1, 1.86, "#ff9a4a"), (-1, 1.86, "#ffb86a")):
            flower(cloth(c), heart, Vector((0.10, s * 0.60, z)), Vector((0.3, s * 0.6, 1)), 0.20, petals=11, name="Bloom")
    bare_hands(f)
    legs(f, "#fff3e4", "#b1492c")
    f.about["pack"] = "#b16b4c"
    return f


@outfit
def outfitFahrenheit():
    """It was a pleasure to boil."""
    f, k = person("tan", iris="#e8641a", brows="#5a1408", mood="sly")
    flame = cloth("#2a1614", c2="#ff5a14", c3="#ffd24a", pat="flames", scale=(1.3, 1.0), glow=0.42)
    black = surf("#241412", rough=0.5, coat=0.3)
    b = torso(f, flame)
    sleeves(f, flame, r=0.272)
    cuffs(f, black, r=0.19, kind="band")
    collar(f, black, r=0.13)
    rows = []
    for i, (a, e, up) in enumerate(((0, 48, 0.26), (30, 40, 0.22), (-30, 40, 0.22), (62, 34, 0.20), (-62, 34, 0.20), (100, 40, 0.30), (-100, 40, 0.30), (145, 46, 0.42), (-145, 46, 0.42), (180, 56, 0.52), (20, 70, 0.46), (-30, 72, 0.44))):
        rows.append((0.17, [(a, max(-4, e - 40), 0.02), (a, e - 10, 0.11), (a * 0.8 + (36 if a >= 0 else -36), min(86, e + 14), up)]))
    strands(f, k, "#ff5a14", rows, thick=0.6, mat=light("#ff5a14", 1.15))
    strands(f, k, "#ffd24a", [(w * 0.55, [(a, e, u + 0.05) for a, e, u in way]) for w, way in rows[1::2]], edge=False, thick=0.6, mat=light("#ffd24a", 1.3))
    goggles(f, k, frame="#5a3a1a", strap="#241412", lens="#ff9a2a", el=38, group="hat", lift=0.15)
    strap(f, b, leather("#5a2a12"), wide=0.13, buckle="#ffd24a")
    with f.on("torso"):
        # a thermometer on the back, near its end
        p0, n = b.at(180, 1.12, 0.03)
        p1, n1 = b.at(180, 1.70, 0.03)
        P.tube(gloss("#fff4e4"), [p0, b.at(180, 1.4, 0.03)[0], p1], 0.062, 10, (3, 3), name="Glass")
        P.tube(light("#ff2a14", 0.9), [p0 + n * 0.03, b.at(180, 1.4, 0.06)[0], b.at(180, 1.64, 0.06)[0]], 0.034, 8, (3, 3), name="Mercury")
        P.blob(light("#ff2a14", 0.9), p0 + n * 0.02, 0.105, sides=12, rows=8, name="Bulb")
    gloves(f, leather("#b82207"))
    legs(f, "#2a1614", "#852013", "#1a0806")
    f.about["pack"] = "#852013"
    return f


@outfit
def outfitPotatoskin():
    """Mama didn't raise no spud."""
    f = Figure()
    k = head(f, "#c99a5e", nose=False, ears=False)
    spud = surf("#c4935a", c2="#8f6234", c3="#e0b880", pat="spots", scale=(2.6, 2.8), rough=0.9, sheen=0.15)
    dirt, sprout = surf("#7a4f28", rough=1.0), cloth("#8fcf5a")
    rnd = random.Random(17)
    # (what a helmet leaves in sight: a smaller potato inside the big one)
    face(f, k, eye="#3a2412", iris="#8a5a24", brows="#6d4320", mood="sly", blush=False)
    inside = len(f.parts)
    with f.on("head"):
        P.blob(spud, k.mid + Vector((-0.03, 0, 0.10)), (0.60, 0.565, 0.68), sides=30, rows=18, name="SpudHead", bend=lambda v: v + v.normalized() * 0.035 * math.sin(v.x * 7 + 1) * math.cos(v.y * 6 + v.z * 5))
        for i in range(10):
            a, e = rnd.uniform(70, 290), rnd.uniform(-10, 70)
            p, n = k.at(a, e, 0.11)
            P.disc(dirt, p, n, (0.055, 0.03), 0.012, sides=8, name="Eye", turn=rnd.uniform(0, 90))
    face(f, P.Skull(k.mid + Vector((-0.01, 0, 0.05)), (0.665, 0.625, 0.70)), eye="#3a2412", iris="#8a5a24", brows="#6d4320", mood="sly", blush=False, spread=24, el=2, size=1.1)
    for part in f.parts[inside:]:
        part.group = "hat"
    b = torso(f, surf("#d9bd8a", c2="#b8955a", pat="weave", scale=(4.5, 4.5), rough=1.0), rows=COAT, puffs=0)
    with f.on("torso"):
        for z, w in ((0.98, 0.05), (1.86, 0.06)):
            b.hoop(cloth("#8a6234"), z, w, 0.05, lift=0.03, name="Rope")
        p, n = b.at(180, 1.42, 0.012)
        P.shield(lambda a, z, o: b.at(a, z, o), cloth("#b0442c"), (152, 208), (1.28, 1.58), 0.0, 0.02, 9, 5, name="Print")
        P.blob(spud, p + n * 0.02, (0.04, 0.13, 0.09), sides=12, rows=7, name="SpudPrint")
        for s in (-1, 1):
            q, m = b.at(s * 34, 1.24, 0.02)
            P.shield(lambda a, z, o: b.at(a, z, o), cloth("#a3803f"), (s * 34 - 9, s * 34 + 9), (1.16, 1.34), 0.0, 0.025, 4, 4, name="Patch") if s > 0 else None
    sleeves(f, spud, r=0.275)
    with f.on("head", "hat"):
        for i, (dx, dy, h) in enumerate(((0.05, 0.05, 0.34), (-0.12, -0.10, 0.26), (-0.02, 0.18, 0.20))):
            q = k.mid + Vector((dx, dy, 0.76))
            way = P.curve([q, q + Vector((0.02, dy * 0.4, h * 0.6)), q + Vector((0.06, dy * 0.8, h))], 2)
            P.tube(sprout, way, (0.045, 0.03), 7, (1, 3), name="Sprout")
            for s in (-1, 1):
                P.plait(sprout, [(way[-1] + Vector((0.04 * t, s * 0.20 * t, 0.10 * t - 0.05 * t * t)), Vector((0, 0, 1))) for t in (0, 0.45, 0.8, 1)], 0.075, 0.025, (0.4, 1, 0.8, 0.1), sides=6, name="SproutLeaf")
    for name, s in (("L", 1), ("R", -1)):
        with f.on("arm" + name):
            q = Vector((0.04, s * 0.05, 0.26))
            P.tube(sprout, [q, q + Vector((0, s * 0.04, 0.14))], (0.035, 0.025), 6, (1, 3), name="Sprout")
            for d in (-1, 1):
                P.plait(sprout, [(q + Vector((d * 0.14 * t, s * 0.04, 0.14 + 0.07 * t)), Vector((0, 0, 1))) for t in (0, 0.45, 0.8, 1)], 0.055, 0.02, (0.4, 1, 0.8, 0.1), sides=6, name="SproutLeaf")
    gloves(f, surf("#b8854c", rough=0.9))
    legs(f, spud, "#7a4f28", "#4a3018")
    f.about["pack"] = "#a3703a"
    return f


@outfit
def outfitAurora():
    """Auroric ascension: the night sky for a coat, the northern lights for a cape."""
    f, k = person("pale", iris="#4ff0c0", brows="#a8c8f0", mood="calm")
    night = surf("#1c2756", c2="#ffffff", c3="#7fe8ff", pat="stars", scale=(1.5, 1.5), rough=0.55, sheen=0.7, glow=0.18)
    glow = surf("#1fae9a", c2="#7dffb8", c3="#c77dff", pat="aurora", scale=(1.0, 1.0), rough=0.3, glow=0.95, sheen=0.4)
    silver, mint, violet = metal("#dfeaff", 0.2), light("#7dffcf", 1.1), light("#c58bff", 1.1)
    b = torso(f, night)
    skirt(f, night, z0=0.40, z1=1.0, folds=8)
    sleeves(f, night, r=0.272)
    for name in "LR":
        with f.on("fore" + name):
            P.limb(glow, 0.58, (0.24, 0.30, 0.33), 16, 4, name="GlowCuff", start=0.22)
            P.ribbon(silver, [(Vector((0.57, math.cos(a) * 0.335, math.sin(a) * 0.335)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 16 for i in range(16)]], 0.05, 0.025, closed=True, name="CuffRim")
    cape(f, glow, night, long=1.5, wide=0.72, flare=1.5)
    collar(f, wool("#ffffff"), r=0.15)
    pauldrons(f, night, silver, n=2, r=0.40)
    stripe_front(f, b, silver, wide=0.05, z0=0.76, z1=1.8)
    with f.on("torso"):
        p, n = b.at(0, 1.56, 0.05)
        P.star(silver, p, n, 0.17, 0.045, points=8, inner=0.42, name="Clasp")
        P.blob(mint, p + n * 0.05, 0.06, sides=10, rows=7, name="ClaspStone")
    # hair that runs from mint into violet
    rows_a, rows_b = [], []
    for i, a in enumerate((58, 86, 112, 138, 164, 190, 216, 242, 268, 294)):
        way = [(180, 74, 0.06), (a, 38, 0.10), (a, 4, 0.13), (a + 8 * (-1) ** i, -34, 0.24)]
        (rows_a if i % 2 else rows_b).append((0.19, way))
    front = [(0.16, [(170, 70, 0.07), (a * 0.7 - 12, 64, 0.15), (a, e, 0.11)]) for a, e in ((-52, -2), (-34, 16), (-14, 26), (8, 28), (28, 20), (48, 2))]
    strands(f, k, "#8ff5d9", rows_a + front[::2], mat=hair_mat("#8ff5d9", glow=0.28))
    strands(f, k, "#c9a6ff", rows_b + front[1::2], edge=False, mat=hair_mat("#c9a6ff", glow=0.28))
    with f.on("head", "hat"):
        P.plait(silver, [k.at(a, 32 + 8 * math.cos(math.radians(a)), 0.14) for a in range(-112, 113, 16)], 0.045, 0.03, [0.6] + [1] * 13 + [0.6], sides=6, name="Circlet")
        for a, h, m in ((0, 0.40, mint), (26, 0.28, violet), (-26, 0.28, violet), (52, 0.20, mint), (-52, 0.20, mint)):
            q, n = k.at(a, 40, 0.15)
            P.gem(m, q, q + (n * 0.35 + Vector((0, 0, 1))).normalized() * h, 0.062, sides=6, waist=0.35, name="Ray")
        for i in range(5):
            a = math.radians(72 * i + 20)
            q = k.mid + Vector((math.cos(a) * 0.74, math.sin(a) * 0.74, 0.66 + 0.10 * math.sin(2 * a)))
            P.star(light("#ffffff", 1.2), q, Vector((0.2, -0.2, 1)), 0.075, 0.03, points=4, inner=0.32, name="Orbit")
    gloves(f, surf("#e6f4ff", rough=0.3, coat=0.5))
    legs(f, "#1c2756", boot_mat=surf("#2a3a7a", rough=0.3, coat=0.6), sole="#10183a", trim=wool("#ffffff"))
    f.about["pack"] = "#3a4a9a"
    return f
