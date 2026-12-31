"""
Draws the skins of the season pass "The Long Night" as one sees players in a match: circles from
straight above, facing to the right. Each has a body, hands, and some have a bag of their own:

    python3 client/art/flat/season_skins.py

writes client/public/img/player/player-{base,hands,bag}-<skin>.svg (outfitDefs.ts names them)
"""

import math
import os
import random

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "public", "img", "player")
R = 66.5  # the circle everybody is, in pixels


def n(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


def attrs(**kw):
    return "".join(f' {k.replace("_", "-")}="{n(v) if isinstance(v, float) else v}"' for k, v in kw.items() if v is not None)


def circle(x, y, r, fill="none", stroke=None, w=None, **kw):
    return f"<circle{attrs(cx=float(x), cy=float(y), r=float(r), fill=fill, stroke=stroke, stroke_width=w, **kw)}/>"


def ellipse(x, y, rx, ry, fill="none", stroke=None, w=None, turn=0, **kw):
    t = f"rotate({n(turn)} {n(x)} {n(y)})" if turn else None
    return f"<ellipse{attrs(cx=float(x), cy=float(y), rx=float(rx), ry=float(ry), fill=fill, stroke=stroke, stroke_width=w, transform=t, **kw)}/>"


def path(d, fill="none", stroke=None, w=None, **kw):
    if stroke:
        kw.setdefault("stroke_linejoin", "round")
        kw.setdefault("stroke_linecap", "round")
    return f"<path{attrs(d=d, fill=fill, stroke=stroke, stroke_width=w, **kw)}/>"


def both(make):
    """the same on their left and on their right: `make(side)` with -1 and 1, y counts from the middle"""
    return make(-1) + make(1)


def ring_path(radius, points, wobble, phase=0.0, x=0.0, y=0.0):
    """a closed line round the middle that goes in and out: icing, wool, fur"""
    pts = []
    for i in range(points * 2):
        a = math.pi * i / points + phase
        r = radius + (wobble if i % 2 else -wobble)
        pts.append((x + math.cos(a) * r, y + math.sin(a) * r))
    d = ""
    for i, (px, py) in enumerate(pts):
        qx, qy = pts[(i + 1) % len(pts)]
        mx, my = (px + qx) / 2, (py + qy) / 2
        d += f"M{n(mx)} {n(my)}" if i == 0 else ""
        nx, ny = pts[(i + 2) % len(pts)]
        d += f"Q{n(qx)} {n(qy)} {n((qx + nx) / 2)} {n((qy + ny) / 2)}"
    return d + "Z"


def fur_path(radius, tufts, depth, seed, x=0.0, y=0.0):
    """a shaggy edge: soft tufts, each its own way, that hang towards the back"""
    rng = random.Random(seed)
    at = lambda a, r: f"{n(x + math.cos(a) * r)} {n(y + math.sin(a) * r)}"
    # (not all as wide)
    parts = [rng.uniform(0.7, 1.3) for _ in range(tufts)]
    turn = math.tau / sum(parts)
    a = 0.0
    d = f"M{at(a, radius)}"
    for part in parts:
        step = part * turn
        middle = a + step / 2
        back = 0.3 * math.sin(middle)
        tip = middle + step * (back + rng.uniform(-0.12, 0.12))
        out = radius + depth * rng.uniform(0.6, 1) * (0.7 + 0.3 * part)
        d += f"Q{at(a + step * 0.12, radius + depth * 0.75)} {at(tip, out)}Q{at(a + step * 0.88, radius + depth * 0.75)} {at(a + step, radius)}"
        a += step
    return d + "Z"


def radial(name, stops, cx=0.0, cy=0.0, r=R, **kw):
    s = "".join(f'<stop offset="{o}" stop-color="{c}"{attrs(stop_opacity=a) if a is not None else ""}/>' for o, c, a in ((*t, None)[:3] for t in stops))
    return f'<radialGradient id="{name}" gradientUnits="userSpaceOnUse"{attrs(cx=float(cx), cy=float(cy), r=float(r), **kw)}>{s}</radialGradient>'


def linear(name, stops, x1, y1, x2, y2):
    s = "".join(f'<stop offset="{o}" stop-color="{c}"{attrs(stop_opacity=a) if a is not None else ""}/>' for o, c, a in ((*t, None)[:3] for t in stops))
    return f'<linearGradient id="{name}" gradientUnits="userSpaceOnUse"{attrs(x1=float(x1), y1=float(y1), x2=float(x2), y2=float(y2))}>{s}</linearGradient>'


def save(name, art, defs="", size=160):
    """`art` counts from the middle of the picture"""
    half = size / 2
    svg = (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="{size}" height="{size}" viewBox="{n(-half)} {n(-half)} {size} {size}">'
        f"<defs>{defs}</defs>{art}</svg>\n"
    )
    file = os.path.join(OUT, f"player-{name}.svg")
    open(file, "w").write(svg)
    print("wrote", os.path.relpath(file), len(svg) // 100 / 10, "KB")


def body(light, dark, line, inner=None):
    """the circle: lit from the top left whichever way they look would be wrong, so from the middle"""
    defs = radial("b", [(0.25, light), (1, dark)]) + f'<clipPath id="c">{circle(0, 0, R)}</clipPath>'
    art = circle(0, 0, R - 1.5, "url(#b)", line, 3)
    if inner:
        art += circle(0, 0, R - 5, "none", inner, 2.4, opacity=0.8)
    return defs, art


def hand(name, fill, line, art="", defs="", w=9.5):
    """a fist: 76 wide, the outline as thick as everybody's"""
    save(f"hands-{name}", circle(0, 0, 30.4, fill, line, w) + art, defs, 76)


def bag(name, fill, line, art="", defs=""):
    save(f"bag-{name}", circle(0, 0, R, fill, line, 10) + art, defs, 148)


# -------- the Lamplighter: a cape, a scarf, and a top hat with a lamp on it

line = "#0b1f25"
defs, art = body("#2f7785", "#17434d", line)
art += "".join(path(f"M{n(math.cos(a) * 47)} {n(math.sin(a) * 47)}L{n(math.cos(a) * 62)} {n(math.sin(a) * 62)}", stroke="#123640", w=2.4)
               for a in (math.radians(d) for d in range(35, 330, 29)))
art += both(lambda s: circle(56, 7.5 * s, 3.4, "#f2c14e", "#6d4610", 1.4))
art += path("M41 0H63", stroke=line, w=2.4)
# the scarf, and its end over the shoulder
art += path("M-14 41L-31 60L-20 66L-4 47Z", "#e0a030", "#6d4610", 2.4) + path("M-26 55L-15 61", stroke="#b9791b", w=2.6)
art += circle(0, 0, 41, "none", "#6d4610", 13) + circle(0, 0, 41, "none", "#e0a030", 8.6)
art += "".join(path(f"M{n(math.cos(a) * 38)} {n(math.sin(a) * 38)}L{n(math.cos(a + 0.1) * 44)} {n(math.sin(a + 0.1) * 44)}", stroke="#b9791b", w=2.4)
               for a in (math.radians(d) for d in range(0, 360, 24)))
# brim, crown, band
defs += radial("h", [(0, "#33485c"), (1, "#16222e")], r=28)
art += circle(0, 0, 37, "#182531", "#070c11", 3) + path("M-31 -14A34 34 0 0 1 14 -31", stroke="#3c546a", w=2.4, opacity=0.9)
art += circle(0, 0, 25.5, "url(#h)", "#070c11", 2.4) + circle(0, 0, 23, "none", "#c8452f", 4.4)
# the lamp
defs += radial("g", [(0, "#fff3b0", 1), (0.4, "#ffcf57", 0.72), (0.7, "#ffb52e", 0.28), (1, "#ffb52e", 0)], r=44)
hexa = lambda r: "M" + "L".join(f"{n(math.cos(math.radians(60 * i)) * r)} {n(math.sin(math.radians(60 * i)) * r)}" for i in range(6)) + "Z"
art += circle(0, 0, 44, "url(#g)") + path(hexa(17), "#e0a93c", "#5b390b", 2.6) + path(hexa(11.4), "#fff8d2", "#5b390b", 1.8)
art += "".join(path(f"M{n(math.cos(math.radians(60 * i)) * 11.4)} {n(math.sin(math.radians(60 * i)) * 11.4)}L{n(math.cos(math.radians(60 * i)) * 17)} {n(math.sin(math.radians(60 * i)) * 17)}", stroke="#5b390b", w=1.8) for i in range(6))
save("base-lamplighter", art, defs)
hand("lamplighter", "#6a452c", "#24150b", path("M-19 -19Q-9 0 -19 19", stroke="#e0a030", w=6.5))

# -------- Fresh Batch: a cookie with a face of icing

line = "#5a2e12"
defs, art = body("#cf8b4e", "#a8632e", line)
rng = random.Random(4)
for _ in range(26):
    a, r = rng.uniform(0, math.tau), rng.uniform(4, 44)
    art += circle(math.cos(a) * r, math.sin(a) * r, rng.uniform(0.8, 1.7), "#97552a", opacity=0.75)
wave = ring_path(54, 15, 4.6)
art += path(wave, stroke="#7d4520", w=7.5, transform="translate(-1.2 1.6)", opacity=0.7) + path(wave, stroke="#fffaf0", w=5.2)
art += both(lambda s: circle(-7, 17 * s, 7.6, "#3a1c0b") + circle(-9.6, 17 * s - 2.4, 2.5, "#ffffff"))
art += both(lambda s: circle(14, 29 * s, 6.4, "#f58d86", opacity=0.85))
art += path("M13 -17Q36 0 13 17", stroke="#7d4520", w=7.4, transform="translate(-1 1.6)", opacity=0.6) + path("M13 -17Q36 0 13 17", stroke="#fffaf0", w=5.2)
# a bite is missing at the back
art += path("M-68 -30Q-52 -27 -54 -14Q-42 -8 -53 1Q-52 12 -68 13Z", "#8a4d22", line, 2.6, clip_path="url(#c)")
# three gumdrops
for x, y, c, l in ((-27, 0, "#e23b46", "#ff8d92"), (-33, -23, "#37a864", "#8fe0ab"), (-33, 23, "#3f8fe0", "#a5d0ff")):
    art += circle(x, y, 6.6, c, line, 1.8) + circle(x - 1.8, y - 1.8, 2, l)
save("base-gingerbread", art, defs)
hand("gingerbread", "#c17d42", line, path("M-17 -21Q-9 -13 -15 -6Q-21 1 -14 8Q-9 14 -17 21", stroke="#fffaf0", w=6))

# -------- the Mountain Cousin: fur, horns, and a scarf

line = "#45647d"
defs = radial("b", [(0.3, "#ffffff"), (1, "#c3d9ea")], r=72)
art = path(fur_path(61, 21, 13, 3), "url(#b)", line, 3)
art += path("M-12 52Q-24 62 -38 68L-46 57Q-34 53 -26 44Z", "#d8323c", "#6d1017", 2.6) + path("M-34 55L-28 62M-40 59L-35 67", stroke="#ff9a94", w=2.2)
art += circle(0, 0, 50, "none", "#6d1017", 16.5) + circle(0, 0, 50, "none", "#d8323c", 11.5)
art += "".join(path(f"M{n(math.cos(a) * 45.6)} {n(math.sin(a) * 45.6)}L{n(math.cos(a + 0.13) * 54.4)} {n(math.sin(a + 0.13) * 54.4)}", stroke="#ff9a94", w=3)
               for a in (math.radians(d) for d in range(8, 368, 30)))
art += both(lambda s: path(f"M-10 {34 * s}Q-14 {54 * s} -31 {60 * s}Q-25 {50 * s} -27 {30 * s}Z", "#efe0bb", "#6b5a3c", 2.6)
            + path(f"M-15 {43 * s}L-25 {42 * s}M-20 {50 * s}L-27 {48 * s}", stroke="#b8a272", w=2))
defs += radial("d", [(0.3, "#ffffff"), (1, "#cfe1ef")], r=46)
art += path(fur_path(37, 15, 9, 9), "url(#d)", line, 2.6)
art += path("M-26 -8L-19 -3M-26 8L-19 5M-14 -22L-9 -16M-14 20L-9 15M-31 0L-24 0", stroke="#aac7dc", w=2.6)
art += path("M4 -25Q30 -27 35 0Q30 27 4 25Q-7 0 4 -25Z", "#84b6dd", "#3f6a8e", 2.4)
art += both(lambda s: circle(11, 11.5 * s, 7.6, "#ffffff", "#27445c", 2) + circle(13.6, 11 * s, 4, "#14202b") + circle(12, 11 * s - 1.5, 1.4, "#ffffff"))
art += both(lambda s: path(f"M2 {4 * s}Q-1 {13 * s} 3 {21 * s}", stroke="#ffffff", w=5.4))
art += ellipse(24, 0, 3.4, 5, "#4b7ba2") + path("M29 -8Q33 0 29 8", stroke="#27445c", w=2.4) + both(lambda s: path(f"M30.6 {4.6 * s}l3.8 {0.4 * s}l-3 {2.4 * s}Z", "#ffffff"))
save("base-mountain-cousin", art, defs, 164)
hand("mountain-cousin", "#7fb2da", "#2b4c67", path("M-28 -16Q-14 -15 -16 -5Q-10 0 -16 5Q-14 15 -28 16Z", "#ffffff"))

# -------- the Ember Fox: ears at the back, the nose in front, and a fire that it keeps

line = "#451a0a"
defs, art = body("#f07f37", "#c44d1b", line)
art += path("M-64 0Q-46 -9 -30 0Q-46 9 -64 0Z", "#a83c12", opacity=0.7) + both(lambda s: path(f"M-52 {-30 * s}Q-42 {-34 * s} -36 {-44 * s}M-60 {-14 * s}Q-50 {-20 * s} -46 {-28 * s}", stroke="#a83c12", w=3.4, opacity=0.8))
defs += linear("e", [(0, "#ffd46b"), (0.6, "#ff7a2a"), (1, "#c23c10")], -44, 0, -4, 0)
art += both(lambda s: path(f"M-34 {30 * s}Q-52 {54 * s} -42 {71 * s}Q-12 {66 * s} 2 {38 * s}Z", "#2f2321", "#150c0a", 3)
            + path(f"M-29 {38 * s}Q-39 {52 * s} -34 {61 * s}Q-16 {57 * s} -8 {40 * s}Z", "url(#e)"))
defs += linear("f", [(0, "#ff9a4a"), (1, "#ee7429")], -30, 0, 50, 0)
head = "M-32 -34C-6 -48 22 -30 57 -5Q63 0 57 5C22 30 -6 48 -32 34Q-44 0 -32 -34Z"
art += path(head, "url(#f)", line, 3)
art += both(lambda s: path(f"M-16 {40 * s}C2 {40 * s} 27 {25 * s} 55 {4.5 * s}C36 {8 * s} 20 {8 * s} 12 {17 * s}C6 {25 * s} -4 {26 * s} -16 {40 * s}Z", "#fff3e4"))
art += path(head, "none", line, 3)
art += ellipse(56, 0, 6, 7.4, "#1d1210") + circle(54.6, -2.4, 1.8, "#8d7f7a")
art += both(lambda s: ellipse(9, 16 * s, 8, 5, "#1d1210", turn=-24 * s) + circle(8.4, 15 * s - 1.6, 2, "#ffd46b"))
# the last fire of the evening, on its forehead
defs += radial("g", [(0, "#ffe08a", 0.9), (1, "#ff9b3d", 0)], cx=-17, r=20)
art += circle(-17, 0, 20, "url(#g)") + path("M-4 0Q-9 9 -19 8Q-27 6 -34 0Q-27 -2 -25 -9Q-17 -10 -4 0Z", "#ffc443", "#c5430f", 2) + path("M-8 0Q-12 5 -18 4Q-22 2 -24 0Q-19 -4 -8 0Z", "#fff6c9")
save("base-ember-fox", art, defs)
hand("ember-fox", "#3a2b28", "#130b09", path("M10 -9H22M12 1H25M10 11H22", stroke="#130b09", w=4.6) + path("M-19 -18Q-12 0 -19 18", stroke="#e06428", w=6))
bag("ember-fox", "#e2672a", "#3a1708",
    path("M-61 0Q-58 -46 -10 -61Q-34 -34 -33 -6Q-34 22 -8 61Q-56 46 -61 0Z", "#ffe9c8") + path("M-61 -2Q-52 -30 -28 -41Q-41 -22 -40 -3Q-41 14 -28 38Q-54 26 -61 -2Z", "#ffb23e", opacity=0.9))

# -------- the Snow Owl

line = "#474256"
defs, art = body("#ffffff", "#d9d8e3", line)
clip = ""
for row, (r, count) in enumerate(((60, 17), (49, 14), (38, 11))):
    for i in range(count):
        a = math.radians(74 + (212 / (count - 1)) * i)
        if row == 1:
            a += math.radians(106 / count)
        x, y = math.cos(a) * r, math.sin(a) * r
        clip += path("M-5 -6Q8 0 -5 6", stroke="#a7a2b6" if row != 1 else "#8b859c", w=3, transform=f"translate({n(x)} {n(y)}) rotate({n(math.degrees(a) + 180)})")
art += f'<g clip-path="url(#c)">{clip}</g>'
art += both(lambda s: path(f"M34 {60 * s}Q-10 {76 * s} -52 {47 * s}Q-34 {48 * s} -30 {43 * s}Q-16 {52 * s} -9 {47 * s}Q4 {54 * s} 12 {48 * s}Q24 {52 * s} 34 {60 * s}Z", "#c6c3d2", line, 2.4)
            + path(f"M-31 {49 * s}L-25 {56 * s}M-9 {52 * s}L-5 {61 * s}M12 {53 * s}L15 {61 * s}", stroke="#8b859c", w=2.2))
art += both(lambda s: path(f"M-14 {27 * s}Q-25 {36 * s} -27 {46 * s}Q-10 {42 * s} 2 {32 * s}Z", "#a7a2b6", line, 2.4))
face = "M-12 0C-20 -26 -4 -43 18 -40C38 -37 46 -18 40 0C46 18 38 37 18 40C-4 43 -20 26 -12 0Z"
art += path(face, "#ffffff", "#8b859c", 2.6)
art += both(lambda s: path(f"M-7 {9 * s}Q-9 {24 * s} 5 {33 * s}", stroke="#d2cfdc", w=3) + circle(17, 19 * s, 13, "#ffb52e", "#2f2a3b", 3) + circle(18.4, 18.4 * s, 7.4, "#15121c") + circle(15.4, 18.4 * s - 3, 2.6, "#ffffff"))
art += path("M22 -6Q40 -5 45 0Q40 5 22 6Q18 0 22 -6Z", "#3b3547", "#1c1825", 2)
save("base-snow-owl", art, defs)
hand("snow-owl", "#f3f2f0", line, path("M-14 -16Q4 -10 20 -14M-18 0Q2 3 24 0M-14 16Q4 12 20 14", stroke="#a7a2b6", w=4.4))

# -------- the Clockwork Guard: a tin soldier, with the key in the back

line = "#3a060b"
defs, art = body("#ea3a45", "#a81520", line)
art = path("M-60 -5H-72V5H-60Z", "#b9801f", "#4c3006", 2.4) + both(lambda s: path(f"M-73 0Q-71 {6 * s} -77 {8 * s}Q-93 {10 * s} -94 {21 * s}Q-90 {31 * s} -79 {27 * s}Q-68 {21 * s} -69 {8 * s}Z", "#f0bd46", "#4c3006", 2.6)
                                                                                    + circle(-82, 17.5 * s, 4.2, "#4c3006", opacity=0.55)) + art
art += both(lambda s: path(f"M6 {-46 * s}L58 {-3 * s}", stroke="#8f8a7c", w=11, stroke_linecap="butt") + path(f"M6 {-46 * s}L58 {-3 * s}", stroke="#fffaf0", w=7.6, stroke_linecap="butt"))
art += circle(54, 0, 6.6, "#f0bd46", "#4c3006", 2.2) + circle(52.4, -1.8, 1.8, "#fff0c0")
# epaulettes with their fringe
for s in (-1, 1):
    art += "".join(path(f"M{x} {54 * s}L{n(x * 1.1)} {69 * s}", stroke="#4c3006", w=6.4) for x in range(-18, 19, 6))
    art += "".join(path(f"M{x} {54 * s}L{n(x * 1.1)} {69 * s}", stroke="#ffd873", w=3.4) for x in range(-18, 19, 6))
    art += ellipse(0, 50 * s, 23, 9, "#f0bd46", "#4c3006", 2.4) + ellipse(0, 49 * s, 14, 3.8, "#ffe59a")
# the shako: its peak, the top with a gold edge, and a star
defs += radial("h", [(0, "#3a4e93"), (1, "#1c2a5b")], r=30)
art += path("M12 -31Q47 -24 47 0Q47 24 12 31Z", "#14151b", "#05060a", 2.6) + path("M34 -17Q41 -8 41 3", stroke="#6b6f7d", w=2.6)
art += circle(0, 0, 33, "#1c2a5b", "#080d22", 3) + circle(0, 0, 28.5, "none", "#f0bd46", 4.2) + circle(0, 0, 25.5, "url(#h)")
art += path("M" + "L".join(f"{n(math.cos(math.radians(36 * i)) * (17 if i % 2 == 0 else 8))} {n(math.sin(math.radians(36 * i)) * (17 if i % 2 == 0 else 8))}" for i in range(10)) + "Z", "#f0bd46", "#4c3006", 2)
art += circle(0, 0, 4.4, "#e2313c", "#4c3006", 1.4)
save("base-clockwork-guard", art, defs, 200)
hand("clockwork-guard", "#fffaf0", "#3b3a3f", path("M-19 -19Q-12 0 -19 19", stroke="#d11f2c", w=7) + path("M8 -8H20M10 2H22", stroke="#c9c3b4", w=4))
bag("clockwork-guard", "#263a78", "#0b1230", circle(0, 0, 56, "none", "#f0bd46", 4.5))

# -------- Polar Nap: a bear in a nightcap

line = "#1f4965"
defs, art = body("#93d2f5", "#559fd2", line)
rng = random.Random(12)
dots = ""
for i in range(11):
    a = math.radians(32 * i + 14)
    dots += path("M-5 0H5M-2.5 -4.3L2.5 4.3M-2.5 4.3L2.5 -4.3", stroke="#e8f7ff", w=2.2, transform=f"translate({n(math.cos(a) * 56)} {n(math.sin(a) * 56)}) rotate({rng.randrange(60)})")
art += dots
edge = "#6d8ba5"
art += both(lambda s: circle(-11, 38 * s, 12.5, "#ffffff", edge, 2.8) + circle(-10, 38 * s, 6, "#f4b9c3"))
defs += radial("h", [(0.4, "#ffffff"), (1, "#dbe7f1")], cx=6, r=44)
art += path("M-26 0C-26 -30 -8 -43 12 -41C34 -39 45 -20 50 -7Q52 0 50 7C45 20 34 39 12 41C-8 43 -26 30 -26 0Z", "url(#h)", edge, 2.8)
art += both(lambda s: circle(27, 25 * s, 5.8, "#f6a9b4", opacity=0.7) + path(f"M15 {10 * s}Q27 {17 * s} 15 {24 * s}", stroke="#25364a", w=3.8))
art += ellipse(38, 0, 11.5, 13, "#ffffff", "#b9ccdc", 2.2) + ellipse(44, 0, 5.2, 7.6, "#25303d") + ellipse(43, -2.4, 1.6, 2.2, "#8fa2b5")
# the cap: its brim, and the long end that hangs over the side
cap = "M-4 -33C-34 -40 -56 -18 -55 6C-54 30 -47 48 -30 58L-17 50C-26 40 -24 34 -4 33Z"
defs += linear("n", [(0, "#4b69c4"), (1, "#2c4290")], -20, -40, -30, 56)
art += path(cap, "url(#n)", "#131f4a", 3)
for x, y, r in ((-24, -16, 5.4), (-38, 6, 5.8), (-22, 14, 4.6), (-35, 33, 5)):
    star = "M" + "L".join(f"{n(x + math.cos(math.radians(36 * i)) * (r if i % 2 == 0 else r * 0.45))} {n(y + math.sin(math.radians(36 * i)) * (r if i % 2 == 0 else r * 0.45))}" for i in range(10)) + "Z"
    art += path(star, "#ffd86b")
art += path("M-4 -34Q-14 0 -4 34", stroke=edge, w=14.5) + path("M-4 -34Q-14 0 -4 34", stroke="#ffffff", w=9.6)
art += path(fur_path(9.4, 10, 3.6, 5, -24, 59), "#ffffff", edge, 2.6)
save("base-polar-nap", art, defs, 164)
hand("polar-nap", "#ffffff", "#4d6a85", path("M12 -11H21M14 0H24M12 11H21", stroke="#93acc2", w=4.6) + path("M-19 -18Q-12 0 -19 18", stroke="#6fb8e6", w=7))

# -------- Afterglow: black, and light all over it

line = "#04060b"
defs, art = body("#2b3145", "#10131d", line)
defs += linear("n", [(0, "#ff3d9a"), (0.5, "#ffb13d"), (1, "#3df0ff")], 0, -60, 0, 60)
defs += linear("m", [(0, "#3df0ff"), (0.5, "#8a6bff"), (1, "#ff3d9a")], 0, -60, 0, 60)


def neon(d, color, w=4.2):
    return path(d, stroke=color, w=w * 3.2, opacity=0.2) + path(d, stroke=color, w=w * 1.9, opacity=0.35) + path(d, stroke=color, w=w) + path(d, stroke="#ffffff", w=w * 0.3, opacity=0.85)


art += neon("M-24 -50L-48 -30L-55 -8", "url(#m)") + neon("M-24 50L-48 30L-55 8", "url(#m)")
art += neon("M-10 -57Q28 -60 50 -33", "url(#m)", 3.4) + neon("M-10 57Q28 60 50 33", "url(#m)", 3.4)
defs += radial("h", [(0, "#3d455e"), (1, "#171b28")], cx=-6, cy=-8, r=48)
art += circle(0, 0, 41, "url(#h)", line, 3) + path("M-24 -10Q-17 -24 0 -26", stroke="#66708f", w=3.4, opacity=0.6)
art += neon("M-27 -10L-11 0L-27 10", "url(#n)", 3.6) + neon("M-12 -10L4 0L-12 10", "url(#n)", 3.6)
# goggles: a band round the front, on a strap round the back
at = lambda d, r: f"{n(math.cos(math.radians(d)) * r)} {n(math.sin(math.radians(d)) * r)}"
art += path(f"M{at(68, 38)}A38 38 0 1 1 {at(-68, 38)}", stroke=line, w=9, stroke_linecap="butt") + path(f"M{at(68, 38)}A38 38 0 1 1 {at(-68, 38)}", stroke="#4a5472", w=5, stroke_linecap="butt")
band = f"M{at(-66, 38)}A38 38 0 0 1 {at(66, 38)}"
art += path(band, stroke="url(#n)", w=30, opacity=0.24) + path(band, stroke=line, w=23) + path(band, stroke="url(#n)", w=17)
art += path(f"M{at(-52, 42)}A42 42 0 0 1 {at(-12, 42)}", stroke="#ffffff", w=4, opacity=0.85) + path(f"M{at(2, 42)}A42 42 0 0 1 {at(9, 42)}", stroke="#ffffff", w=4, opacity=0.7)
save("base-afterglow", art, defs, 164)
hand("afterglow", "#262b3a", line, path("M-14 -21Q-6 0 -14 21", stroke="#3df0ff", w=12, opacity=0.3) + path("M-14 -21Q-6 0 -14 21", stroke="#7df6ff", w=5))
bag("afterglow", "#1d2130", line, circle(0, 0, 54, "none", "url(#n)", 13, opacity=0.3) + circle(0, 0, 54, "none", "url(#n)", 5.5), linear("n", [(0, "#ff3d9a"), (0.5, "#ffb13d"), (1, "#3df0ff")], 0, -56, 0, 56))

# -------- the Long Night: the sky itself, the moon looks out of the hood

line = "#070a2b"
defs, art = body("#2f3fa8", "#11164a", line)
defs += radial("o", [(0.78, "#59ffc8", 0), (0.86, "#59ffc8", 0.5), (0.93, "#8f7bff", 0.34), (1, "#8f7bff", 0)], r=82)
art = circle(0, 0, 82, "url(#o)") + art
defs += linear("p", [(0, "#4dffc3", 0), (0.3, "#4dffc3", 0.85), (0.7, "#6bd6ff", 0.75), (1, "#b57bff", 0)], -20, -66, 0, 66)
defs += linear("q", [(0, "#b57bff", 0), (0.4, "#b57bff", 0.75), (0.75, "#ff7bd5", 0.6), (1, "#ff7bd5", 0)], 0, -66, -10, 66)
sky = path("M-34 -66C-14 -44 -50 -24 -36 0C-24 22 -54 38 -36 66L-18 66C-34 40 -6 22 -18 -2C-28 -24 2 -44 -16 -66Z", "url(#p)")
sky += path("M-58 -44C-42 -26 -66 -8 -54 10C-44 26 -60 36 -50 54L-40 50C-46 34 -32 24 -42 6C-52 -10 -30 -28 -44 -50Z", "url(#q)")
sky += path("M38 -60C54 -42 34 -30 46 -14C56 0 42 16 50 34L60 28C54 14 66 0 56 -16C48 -30 64 -40 50 -58Z", "url(#q)", opacity=0.8)
rng = random.Random(21)
stars = 0
while stars < 30:
    a, r = rng.uniform(0, math.tau), rng.uniform(34, 61)
    x, y, big = math.cos(a) * r, math.sin(a) * r, rng.random()
    if big > 0.72:
        s = rng.uniform(3.4, 5)
        sky += path(f"M{n(x - s)} {n(y)}Q{n(x)} {n(y)} {n(x)} {n(y - s)}Q{n(x)} {n(y)} {n(x + s)} {n(y)}Q{n(x)} {n(y)} {n(x)} {n(y + s)}Q{n(x)} {n(y)} {n(x - s)} {n(y)}Z", "#ffffff")
    else:
        sky += circle(x, y, 0.9 + big * 1.3, "#dfe8ff", opacity=round(0.6 + big * 0.5, 2))
    stars += 1
art += f'<g clip-path="url(#c)">{sky}</g>'
defs += radial("h", [(0, "#070a2b"), (0.8, "#0c1140"), (1, "#1b2470")], cx=6, r=38)
art += path("M-30 0C-30 -26 -8 -37 12 -34C36 -30 50 -12 52 0C50 12 36 30 12 34C-8 37 -30 26 -30 0Z", "url(#h)", "#5f78ff", 2.8)
defs += radial("g", [(0, "#dfe6ff", 0.75), (1, "#9fb4ff", 0)], cx=12, r=34)
art += circle(12, 0, 33, "url(#g)", clip_path="url(#c)")
art += path("M4 -21A22 22 0 1 1 4 21A17.5 17.5 0 1 0 4 -21Z", "#fbf8ff", "#aebcff", 2) + circle(27, -9, 2.6, "#d8dcf5") + circle(28.6, 6, 1.9, "#d8dcf5")
save("base-long-night", art, defs, 168)
hand("long-night", "#e9edfb", "#1a2160", circle(0, 0, 22, "none", "#ffffff", 3, opacity=0.9) + path("M-3 -11A11.5 11.5 0 1 0 -3 11A9 9 0 1 1 -3 -11Z", "#9fb0ee"))
bag("long-night", "#1a2470", line, circle(0, 0, 55, "none", "url(#n)", 7, opacity=0.9)
    + "".join(circle(math.cos(a) * 61, math.sin(a) * 61, 1.8, "#ffffff") for a in (math.radians(d) for d in (110, 141, 163, 188, 214, 243))),
    linear("n", [(0, "#4dffc3"), (0.5, "#6bd6ff"), (1, "#b57bff")], 0, -56, 0, 56))
