"""
Prismfall landmarks besides the Heart. Each function returns SVG text.
Local layouts (in world units, +y north) must match
shared/defs/mapObjects/buildings/prismfallBuildingDefs.ts.
"""
import math
import random
from crystal_lib import (PALETTES, STONE, SHADOW_DIR, LIGHT_FROM, column, f, fan_lean, pts, rough_blob, shard,
                         sparkle, stone_rock, svg)

SNOW = "#e3e9f0"
SNOW_SHADE = "#c9d3de"
PATH = "#dccba6"
PATH_EDGE = "#c2ad86"


class Canvas:
    """maps world units (centre origin, +y north) to image pixels"""

    def __init__(self, w_units, h_units, ppu):
        self.wu, self.hu, self.u = w_units, h_units, ppu
        self.w, self.h = w_units * ppu, h_units * ppu
        self.parts = []
        self.defs = []

    def p(self, x, y):
        return (self.w / 2 + x * self.u, self.h / 2 - y * self.u)

    def add(self, s):
        self.parts.append(s)

    def out(self):
        return svg(int(self.w), int(self.h), "".join(self.parts), "".join(self.defs))


def snow_ground(cv, rnd, fade_id="fade", rx=None, ry=None):
    """snow over the landmark area that fades into the island at the edges"""
    rx = rx or cv.wu / 2
    ry = ry or cv.hu / 2
    cv.defs.append(
        f'<radialGradient id="{fade_id}" cx="50%" cy="50%" r="50%">'
        f'<stop offset="0" stop-color="{SNOW}"/><stop offset=".8" stop-color="{SNOW}" stop-opacity=".96"/>'
        f'<stop offset="1" stop-color="{SNOW}" stop-opacity="0"/></radialGradient>'
    )
    c = cv.p(0, 0)
    cv.add(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f(rx * cv.u)}" ry="{f(ry * cv.u)}" fill="url(#{fade_id})"/>')
    for _ in range(int(cv.wu * cv.hu / 60)):
        x, y = rnd.uniform(-rx * 0.85, rx * 0.85), rnd.uniform(-ry * 0.85, ry * 0.85)
        if (x / rx) ** 2 + (y / ry) ** 2 > 0.7:
            continue
        px, py = cv.p(x, y)
        s = rnd.uniform(0.4, 1.2) * cv.u
        cv.add(f'<ellipse cx="{f(px)}" cy="{f(py)}" rx="{f(s)}" ry="{f(s * 0.45)}" fill="{SNOW_SHADE}" opacity=".55"/>')


def path_line(cv, points, width=4.5):
    pp = [cv.p(x, y) for x, y in points]
    cv.add(f'<polyline points="{pts(pp)}" fill="none" stroke="{PATH_EDGE}" stroke-width="{f((width + 1.2) * cv.u)}" stroke-linecap="round" stroke-linejoin="round"/>')
    cv.add(f'<polyline points="{pts(pp)}" fill="none" stroke="{PATH}" stroke-width="{f(width * cv.u)}" stroke-linecap="round" stroke-linejoin="round"/>')


def rounded_rect(cv, cx, cy, hx, hy, r, fill, stroke=None, sw=0, opacity=1, extra=""):
    x0, y0 = cv.p(cx - hx, cy + hy)
    st = f' stroke="{stroke}" stroke-width="{f(sw)}"' if stroke else ""
    cv.add(f'<rect x="{f(x0)}" y="{f(y0)}" width="{f(2 * hx * cv.u)}" height="{f(2 * hy * cv.u)}" rx="{f(r * cv.u)}" fill="{fill}"{st} opacity="{opacity}"{extra}/>')


def stones(cv, rnd, n, area, colors=("#b9c3cc", "#a7b1bb", "#cbd3dc")):
    (x0, x1), (y0, y1) = area
    for _ in range(n):
        x, y = cv.p(rnd.uniform(x0, x1), rnd.uniform(y0, y1))
        s = rnd.uniform(0.3, 0.8) * cv.u
        cv.add(f'<polygon points="{pts(rough_blob(x, y, s, s * 0.8, rnd, 7, 0.3))}" fill="{rnd.choice(colors)}"/>')


# ---------------------------------------------------------------- Mirror Quarry
def quarry():
    rnd = random.Random(101)
    cv = Canvas(80, 66, 16)
    snow_ground(cv, rnd, "qfade")
    pal = PALETTES["cyan"]
    # service road loop around the pit, leaving at the south-east corner
    cx, cy, hx, hy, r = 4, -2, 30, 24, 8
    x0, y0 = cv.p(cx - hx, cy + hy)
    for w, col in ((5.7, PATH_EDGE), (4.5, PATH)):
        cv.add(f'<rect x="{f(x0)}" y="{f(y0)}" width="{f(2 * hx * cv.u)}" height="{f(2 * hy * cv.u)}" rx="{f(r * cv.u)}" fill="none" stroke="{col}" stroke-width="{f(w * cv.u)}"/>')
    path_line(cv, [(28, -20), (36, -30), (40, -34)])
    # tyre tracks on the road
    x0t, y0t = cv.p(cx - hx + 0.9, cy + hy - 0.9)
    cv.add(f'<rect x="{f(x0t)}" y="{f(y0t)}" width="{f(2 * (hx - 0.9) * cv.u)}" height="{f(2 * (hy - 0.9) * cv.u)}" rx="{f((r - 0.9) * cv.u)}" fill="none" stroke="#b39d74" stroke-width="2" stroke-dasharray="10 7" opacity=".7"/>')
    # lower path that slips behind the largest formation (north-west)
    path_line(cv, [(-26, 12), (-33, 18), (-34, 26), (-27, 31), (-14, 26)], 3.2)
    # stepped terraces cut into pale cyan crystal, stepping down to a frozen pool
    cv.defs.append('<linearGradient id="riser" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2f6f80"/><stop offset=".5" stop-color="#7fc9d8"/><stop offset="1" stop-color="#e8fdff"/></linearGradient>')
    levels = [(24, 18, "#dfe8ef"), (20, 14.5, "#c4d6df"), (16, 11, "#a9c3cf"), (12, 7.5, "#8fb0bf")]
    px, py = 6, -2
    for i, (lx, ly, col) in enumerate(levels):
        rounded_rect(cv, px, py, lx, ly, 4, "url(#riser)", "#1d4a57", 2)
        rounded_rect(cv, px - 0.5, py + 0.5, lx - 1.3, ly - 1.3, 3.4, col)
        # crisp top edge
        x0, y0 = cv.p(px - 0.5 - (lx - 1.3), py + 0.5 + (ly - 1.3))
        cv.add(f'<rect x="{f(x0)}" y="{f(y0)}" width="{f(2 * (lx - 1.3) * cv.u)}" height="{f(2 * (ly - 1.3) * cv.u)}" rx="{f(3.4 * cv.u)}" fill="none" stroke="#f4feff" stroke-width="2" opacity=".8"/>')
    # frozen pool
    c = cv.p(px - 0.5, py + 0.5)
    cv.defs.append('<radialGradient id="ice"><stop offset="0" stop-color="#e8fdff"/><stop offset=".6" stop-color="#a5ecf5"/><stop offset="1" stop-color="#5fb6c8"/></radialGradient>')
    cv.add(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f(9.5 * cv.u)}" ry="{f(5.6 * cv.u)}" fill="url(#ice)" stroke="#2f6f80" stroke-width="3"/>')
    for _ in range(14):
        a = rnd.uniform(0, math.pi * 2)
        r1, r2 = rnd.uniform(0.5, 3), rnd.uniform(4, 8.5)
        p1 = (c[0] + math.cos(a) * r1 * cv.u, c[1] + math.sin(a) * r1 * cv.u * 0.6)
        p2 = (c[0] + math.cos(a + rnd.uniform(-0.3, 0.3)) * r2 * cv.u, c[1] + math.sin(a) * r2 * cv.u * 0.6)
        cv.add(f'<line x1="{f(p1[0])}" y1="{f(p1[1])}" x2="{f(p2[0])}" y2="{f(p2[1])}" stroke="#ffffff" stroke-width="1.6" opacity=".6"/>')
    # crystal growth on the terrace walls (decoration; the large ones are obstacles)
    for (x, y, rr, hh) in [(-15, 6, 0.8, 1.8), (-8, -16, 0.7, 1.5), (22, 8, 0.9, 2.0), (20, -14, 0.7, 1.6), (-2, 12, 0.6, 1.3), (14, -12, 0.6, 1.2)]:
        s, b = column(*cv.p(x, y), rr * cv.u, hh * cv.u, pal, rot=rnd.uniform(0, 1))
        cv.add(s + b)
    # festive lights along the inside of the road loop
    cols = ["#ff5a4e", "#ffd34d", "#5ad1ff", "#7dff8a", "#ff8ad8"]
    k = 0
    for t in [i / 60 for i in range(60)]:
        per = 2 * (2 * (hx - 3.2) + 2 * (hy - 3.2))
        d = t * per
        ex, ey = hx - 3.2, hy - 3.2
        if d < 2 * ex:
            x, y = cx - ex + d, cy + ey
        elif d < 2 * ex + 2 * ey:
            x, y = cx + ex, cy + ey - (d - 2 * ex)
        elif d < 4 * ex + 2 * ey:
            x, y = cx + ex - (d - 2 * ex - 2 * ey), cy - ey
        else:
            x, y = cx - ex, cy - ey + (d - 4 * ex - 2 * ey)
        if x > 30 and y < -18:
            continue  # the road leaves at the south-east corner
        bx, by = cv.p(x, y)
        col = cols[k % len(cols)]
        k += 1
        cv.add(f'<circle cx="{f(bx)}" cy="{f(by)}" r="10" fill="{col}" opacity=".25"/><circle cx="{f(bx)}" cy="{f(by)}" r="4.6" fill="{col}"/>')
    # snow banked up on the pit rim
    for _ in range(18):
        a_ = rnd.uniform(0, math.pi * 2)
        x, y = px + math.cos(a_) * 24.5, py + math.sin(a_) * 18.5
        bx, by = cv.p(x, y)
        cv.add(f'<polygon points="{pts(rough_blob(bx, by, rnd.uniform(18, 34), rnd.uniform(9, 15), rnd, 10, 0.25))}" fill="#f4f8fb" opacity=".95"/>')
    stones(cv, rnd, 50, ((-38, 38), (-31, 31)))
    return cv.out()


def crane():
    """wooden quarry crane: square timber base (collision) with a boom swinging over the pit"""
    w, h = 448, 448  # image scale 0.5 => 14 x 14 units
    u = 32
    cx, cy = w * 0.32, h * 0.7
    out = []
    # boom shadow then boom
    tip = (w * 0.86, h * 0.2)
    out.append(f'<line x1="{f(cx + 14)}" y1="{f(cy + 14)}" x2="{f(tip[0] + 22)}" y2="{f(tip[1] + 22)}" stroke="#000" stroke-width="28" opacity=".25" stroke-linecap="round"/>')
    # lattice boom: two rails with cross-bracing
    for off in (-9, 9):
        out.append(f'<line x1="{f(cx + off * 0.7)}" y1="{f(cy + off * 0.7)}" x2="{f(tip[0] + off * 0.4)}" y2="{f(tip[1] + off * 0.4)}" stroke="#4a2e14" stroke-width="9" stroke-linecap="round"/>')
        out.append(f'<line x1="{f(cx + off * 0.7)}" y1="{f(cy + off * 0.7)}" x2="{f(tip[0] + off * 0.4)}" y2="{f(tip[1] + off * 0.4)}" stroke="#9a6a36" stroke-width="5" stroke-linecap="round"/>')
    for k in range(1, 10):
        t = k / 10
        x, y = cx + (tip[0] - cx) * t, cy + (tip[1] - cy) * t
        out.append(f'<line x1="{f(x - 7)}" y1="{f(y - 7)}" x2="{f(x + 7)}" y2="{f(y + 7)}" stroke="#4a2e14" stroke-width="3.5"/>')
        if k % 2:
            col = ["#ff5a4e", "#ffd34d", "#5ad1ff", "#7dff8a"][k // 2 % 4]
            out.append(f'<circle cx="{f(x + 9)}" cy="{f(y - 9)}" r="9" fill="{col}" opacity=".3"/><circle cx="{f(x + 9)}" cy="{f(y - 9)}" r="4.5" fill="{col}"/>')
    # rope and a hook with a crystal block hanging from it
    out.append(f'<line x1="{f(tip[0])}" y1="{f(tip[1])}" x2="{f(tip[0] + 6)}" y2="{f(tip[1] + 40)}" stroke="#d8c7a0" stroke-width="3"/>')
    s, b = column(tip[0] + 6, tip[1] + 56, 14, 14, PALETTES["cyan"], rot=0.2)
    out.append(b)
    # timber base with snow on top
    out.append(f'<rect x="{f(cx - 1.5 * u + 10)}" y="{f(cy - 1.5 * u + 10)}" width="{f(3 * u)}" height="{f(3 * u)}" fill="#000" opacity=".3"/>')
    out.append(f'<rect x="{f(cx - 1.5 * u)}" y="{f(cy - 1.5 * u)}" width="{f(3 * u)}" height="{f(3 * u)}" rx="6" fill="#7a4e26" stroke="#3e2410" stroke-width="4"/>')
    for k in range(1, 4):
        y = cy - 1.5 * u + k * 0.75 * u
        out.append(f'<line x1="{f(cx - 1.5 * u)}" y1="{f(y)}" x2="{f(cx + 1.5 * u)}" y2="{f(y)}" stroke="#5a3a1c" stroke-width="2"/>')
    out.append(f'<ellipse cx="{f(cx - 8)}" cy="{f(cy - 14)}" rx="{f(1.1 * u)}" ry="{f(0.55 * u)}" fill="#f4f8fb"/>')
    out.append(f'<circle cx="{f(cx)}" cy="{f(cy)}" r="12" fill="#3e2410" stroke="#d8c7a0" stroke-width="3"/>')
    return svg(w, h, "".join(out))


def shed():
    """small quarry shed with a snowy roof and a string of lights (image scale 0.5, 6 x 5 units)"""
    u = 32
    w, h = 6 * u, 5 * u
    out = [f'<rect x="{0.5 * u + 10}" y="{0.5 * u + 12}" width="{5 * u}" height="{4 * u}" fill="#000" opacity=".28"/>',
           f'<rect x="{0.5 * u}" y="{0.5 * u}" width="{5 * u}" height="{4 * u}" rx="6" fill="#7a4e26" stroke="#3e2410" stroke-width="4"/>',
           f'<polygon points="{pts([(0.5 * u, 0.5 * u), (5.5 * u, 0.5 * u), (3 * u, 2.5 * u)])}" fill="#f4f8fb"/>',
           f'<polygon points="{pts([(0.5 * u, 4.5 * u), (5.5 * u, 4.5 * u), (3 * u, 2.5 * u)])}" fill="#dfe6ee"/>',
           f'<line x1="{0.5 * u}" y1="{2.5 * u}" x2="{5.5 * u}" y2="{2.5 * u}" stroke="#3e2410" stroke-width="4"/>']
    cols = ["#ff5a4e", "#ffd34d", "#5ad1ff", "#7dff8a"]
    for i in range(9):
        x = 0.8 * u + i * 0.55 * u
        out.append(f'<circle cx="{f(x)}" cy="{f(0.55 * u + (i % 2) * 5)}" r="4" fill="{cols[i % 4]}"/>')
    return svg(int(w), int(h), "".join(out))


def cut_block():
    """a stack of cut cyan crystal blocks from the quarry (cover)"""
    w = 192
    u = 32
    pal = PALETTES["cyan"]
    out = [f'<rect x="{50 + 12}" y="{62 + 12}" width="{3 * u}" height="{2 * u}" fill="#000" opacity=".28"/>']
    for (x, y, bw, bh, col, top) in [(50, 62, 96, 64, pal[3], pal[1]), (66, 50, 64, 44, pal[2], pal[0])]:
        out.append(f'<rect x="{x}" y="{y}" width="{bw}" height="{bh}" fill="{col}" stroke="{pal[4]}" stroke-width="3"/>')
        out.append(f'<rect x="{x + 5}" y="{y + 5}" width="{bw - 18}" height="{bh - 18}" fill="{top}"/>')
        out.append(f'<line x1="{x + 5}" y1="{y + 5}" x2="{x + bw - 13}" y2="{y + 5}" stroke="#fff" stroke-width="2.5"/>')
        out.append(f'<line x1="{x + 5}" y1="{y + 5}" x2="{x + 5}" y2="{y + bh - 13}" stroke="#fff" stroke-width="2"/>')
    out.append(f'<polygon points="{pts(sparkle(84, 62, 9))}" fill="#fff"/>')
    return svg(w, w, "".join(out))


# ---------------------------------------------------------------- Violet Hollows
HOLLOW = dict(w=60, h=48, ix=26, iy=20, gap=4, sky=(2, 8, 8, 5.5))


def hollows_floor():
    rnd = random.Random(202)
    cv = Canvas(HOLLOW["w"], HOLLOW["h"], 16)
    snow_ground(cv, rnd, "hfade")
    path_line(cv, [(-36, -30), (-30, -26), (-12, -24), (0, -23)], 4)
    path_line(cv, [(-30, -26), (-32, -14), (-31, 0)], 3.4)
    ix, iy = HOLLOW["ix"], HOLLOW["iy"]
    rounded_rect(cv, 0, 0, ix + 1, iy + 1, 3, "#1a1226")
    # violet stone floor in cells
    for i in range(14):
        for j in range(11):
            x = -ix + (i + 0.5) * (2 * ix / 14)
            y = -iy + (j + 0.5) * (2 * iy / 11)
            col = rnd.choice(["#2b1d45", "#261a3d", "#30214e", "#22173a"])
            q = [cv.p(x - 1.75 + rnd.uniform(-0.2, 0.2), y + 1.7), cv.p(x + 1.75, y + 1.75 + rnd.uniform(-0.2, 0.2)),
                 cv.p(x + 1.75 + rnd.uniform(-0.2, 0.2), y - 1.75), cv.p(x - 1.75, y - 1.75)]
            cv.add(f'<polygon points="{pts(q)}" fill="{col}" stroke="#140d20" stroke-width="2"/>')
    # light from the skylight
    sx, sy, srx, sry = HOLLOW["sky"]
    c = cv.p(sx, sy)
    cv.defs.append('<radialGradient id="sky"><stop offset="0" stop-color="#f0e6ff" stop-opacity=".75"/><stop offset=".6" stop-color="#c9a2ff" stop-opacity=".35"/><stop offset="1" stop-color="#8a55e6" stop-opacity="0"/></radialGradient>')
    cv.add(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f(srx * 1.4 * cv.u)}" ry="{f(sry * 1.4 * cv.u)}" fill="url(#sky)"/>')
    # amethyst crystals growing from the cave walls (decoration)
    pal = PALETTES["amethyst"]
    for (x, y, rr, hh) in [(-22, 16, 0.9, 1.8), (-10, 18, 0.7, 1.4), (14, 17, 1.0, 2.0), (23, 10, 0.8, 1.6), (24, -8, 0.9, 1.8), (-23, -15, 0.8, 1.5), (16, -17, 0.7, 1.3)]:
        s, b = column(*cv.p(x, y), rr * cv.u, hh * cv.u, pal, rot=rnd.uniform(0, 1), lean=fan_lean(*cv.p(0, 0), *cv.p(x, y), 0.3), glow=True)
        cv.add(s + b)
    # rock wall band around the edge (under the roof, visible when inside)
    x0, y0 = cv.p(-ix - 2.5, iy + 2.5)
    cv.add(f'<rect x="{f(x0)}" y="{f(y0)}" width="{f(2 * (ix + 2.5) * cv.u)}" height="{f(2 * (iy + 2.5) * cv.u)}" rx="{f(3 * cv.u)}" fill="none" stroke="#3a3446" stroke-width="{f(2.5 * cv.u)}"/>')
    # entrances: clear the wall band
    g = HOLLOW["gap"]
    for (ex, ey, ew, eh) in [(-ix - 2.6, -g, 2.8, 2 * g), (-g, -iy - 2.6, 2 * g, 2.8)]:
        a = cv.p(ex, ey + eh)
        cv.add(f'<rect x="{f(a[0])}" y="{f(a[1])}" width="{f(ew * cv.u)}" height="{f(eh * cv.u)}" fill="#2b1d45"/>')
    return cv.out()


def hollows_ceiling():
    """the snowy mountain over the cave, with a skylight hole and glowing violet mouths"""
    rnd = random.Random(203)
    cv = Canvas(HOLLOW["w"], HOLLOW["h"], 16)
    ix, iy, g = HOLLOW["ix"], HOLLOW["iy"], HOLLOW["gap"]
    sx, sy, srx, sry = HOLLOW["sky"]
    cv.defs.append(
        f'<mask id="skyhole"><rect width="100%" height="100%" fill="white"/>'
        f'<ellipse cx="{f(cv.p(sx, sy)[0])}" cy="{f(cv.p(sx, sy)[1])}" rx="{f(srx * cv.u)}" ry="{f(sry * cv.u)}" fill="black"/></mask>'
        f'<linearGradient id="rock" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#8c93a3"/><stop offset=".55" stop-color="#5b6170"/><stop offset="1" stop-color="#2f333d"/></linearGradient>'
        f'<radialGradient id="mouth"><stop offset="0" stop-color="#e9c9ff" stop-opacity=".95"/><stop offset=".5" stop-color="#a660e8" stop-opacity=".8"/><stop offset="1" stop-color="#4b2390" stop-opacity="0"/></radialGradient>'
    )
    body = []
    # mountain mass: a rough outline slightly larger than the walls
    outline = []
    for i in range(48):
        a = i / 48 * math.pi * 2
        rx, ry = ix + 3.4, iy + 3.4
        k = 1 + rnd.uniform(-0.03, 0.05)
        x = math.cos(a) * rx * k
        y = math.sin(a) * ry * k
        # squarer than an ellipse
        x = math.copysign(min(abs(x) * 1.25, rx * k), x)
        y = math.copysign(min(abs(y) * 1.25, ry * k), y)
        outline.append(cv.p(x, y))
    sh = [(x + SHADOW_DIR[0] * 24, y + SHADOW_DIR[1] * 24) for x, y in outline]
    body.append(f'<polygon points="{pts(sh)}" fill="#000" opacity=".3"/>')
    body.append(f'<polygon points="{pts(outline)}" fill="url(#rock)" stroke="#1d2027" stroke-width="4"/>')
    # ridges: facets lit from the top-left
    peak = cv.p(4, 2)
    for i in range(len(outline)):
        if i % 4:
            continue
        a, b = outline[i], outline[(i + 4) % len(outline)]
        mx, my = (a[0] + b[0]) / 2 - peak[0], (a[1] + b[1]) / 2 - peak[1]
        lit = mx * LIGHT_FROM[0] + my * LIGHT_FROM[1] > 0
        body.append(f'<polygon points="{pts([a, b, peak])}" fill="{"#a5acbb" if lit else "#454a57"}" opacity=".55" stroke="#2a2e37" stroke-width="2"/>')
    # snow caps on the upper (lit) slopes
    for _ in range(26):
        x, y = rnd.uniform(-ix, ix), rnd.uniform(-iy * 0.2, iy)
        px, py = cv.p(x, y)
        body.append(f'<polygon points="{pts(rough_blob(px, py, rnd.uniform(18, 44), rnd.uniform(10, 22), rnd, 12, 0.3))}" fill="#f4f8fb" opacity=".95"/>')
    # amethyst crystals breaking through the rock
    pal = PALETTES["amethyst"]
    for (x, y, rr, hh) in [(-16, 12, 1.4, 3.0), (18, 14, 1.2, 2.6), (20, -10, 1.0, 2.2), (-20, -12, 1.1, 2.4), (-4, -14, 0.9, 1.8)]:
        s, b = column(*cv.p(x, y), rr * cv.u, hh * cv.u, pal, rot=rnd.uniform(0, 1), glow=True)
        body.append(s + b)
    # skylight rim of violet crystal
    c = cv.p(sx, sy)
    body.append(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f((srx + 0.7) * cv.u)}" ry="{f((sry + 0.7) * cv.u)}" fill="none" stroke="#c9a2ff" stroke-width="7"/>')
    # cave mouths glowing violet
    for (ex, ey) in [(-ix - 1.5, 0), (0, -iy - 1.5)]:
        m = cv.p(ex, ey)
        body.append(f'<ellipse cx="{f(m[0])}" cy="{f(m[1])}" rx="{f(5.5 * cv.u)}" ry="{f(5.5 * cv.u)}" fill="url(#mouth)"/>')
        body.append(f'<ellipse cx="{f(m[0])}" cy="{f(m[1])}" rx="{f(2.6 * cv.u)}" ry="{f(2.6 * cv.u)}" fill="#120a1f" opacity=".85"/>')
    cv.add(f'<g mask="url(#skyhole)">{"".join(body)}</g>')
    return cv.out()


# ---------------------------------------------------------------- Astral Orrery
def orrery_floor():
    rnd = random.Random(303)
    cv = Canvas(44, 44, 16)
    snow_ground(cv, rnd, "ofade")
    path_line(cv, [(-22, 0), (-15, 0)], 4.5)
    c = cv.p(0, 0)

    def octa(r, rot=math.pi / 8):
        return [(c[0] + math.cos(rot + i * math.pi / 4) * r * cv.u, c[1] + math.sin(rot + i * math.pi / 4) * r * cv.u) for i in range(8)]

    sh = [(x + 14, y + 14) for x, y in octa(16)]
    cv.add(f'<polygon points="{pts(sh)}" fill="#000" opacity=".25"/>')
    for r, col, gold in [(16, "#2b3146", True), (13.6, "#363d56", True), (11, "#1f2436", False)]:
        cv.add(f'<polygon points="{pts(octa(r))}" fill="{col}" stroke="{"#e9b93c" if gold else "#151a28"}" stroke-width="{6 if gold else 3}" stroke-linejoin="round"/>')
    # gold inlay star
    star = []
    for i in range(16):
        rr = 9.5 if i % 2 == 0 else 3.6
        a = i * math.pi / 8
        star.append((c[0] + math.cos(a) * rr * cv.u, c[1] + math.sin(a) * rr * cv.u))
    cv.add(f'<polygon points="{pts(star)}" fill="none" stroke="#e9b93c" stroke-width="3" opacity=".8"/>')
    # armillary rings seen from above, with cyan gems
    for (rx, ry, rot, w) in [(12.2, 12.2, 0, 7), (11, 4.2, 25, 6), (9.5, 3.4, -55, 5)]:
        cv.add(f'<ellipse cx="{f(c[0] + 8)}" cy="{f(c[1] + 8)}" rx="{f(rx * cv.u)}" ry="{f(ry * cv.u)}" fill="none" stroke="#000" stroke-width="{w}" opacity=".25" transform="rotate({rot} {f(c[0] + 8)} {f(c[1] + 8)})"/>')
        cv.add(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f(rx * cv.u)}" ry="{f(ry * cv.u)}" fill="none" stroke="#a8781a" stroke-width="{w + 3}" transform="rotate({rot} {f(c[0])} {f(c[1])})"/>')
        cv.add(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f(rx * cv.u)}" ry="{f(ry * cv.u)}" fill="none" stroke="#f2c94c" stroke-width="{w - 1}" transform="rotate({rot} {f(c[0])} {f(c[1])})"/>')
        for k in range(4):
            a = math.radians(rot) + k * math.pi / 2 + 0.4
            gx = c[0] + math.cos(a) * rx * cv.u * math.cos(math.radians(rot)) - math.sin(a) * ry * cv.u * math.sin(math.radians(rot))
            gy = c[1] + math.cos(a) * rx * cv.u * math.sin(math.radians(rot)) + math.sin(a) * ry * cv.u * math.cos(math.radians(rot))
            cv.add(f'<polygon points="{pts(sparkle(gx, gy, 7))}" fill="#6ff2ff"/><circle cx="{f(gx)}" cy="{f(gy)}" r="4" fill="#bdfcff"/>')
    stones(cv, rnd, 20, ((-20, 20), (-20, 20)))
    return cv.out()


def orrery_core():
    """purple crystal on a gold-trimmed pedestal (image scale 0.5)"""
    w = 256
    u = 32
    c = w / 2
    out = [f'<circle cx="{c + 10}" cy="{c + 12}" r="{2.6 * u}" fill="#000" opacity=".3"/>',
           f'<circle cx="{c}" cy="{c}" r="{2.6 * u}" fill="#2b3146" stroke="#e9b93c" stroke-width="7"/>',
           f'<circle cx="{c}" cy="{c}" r="{1.9 * u}" fill="#1f2436"/>']
    pal = PALETTES["violet"]
    s, b = column(c + 6, c + 8, 1.1 * u, 2.6 * u, pal, rot=0.3, glow=True)
    out.append(s + b)
    return svg(w, w, "".join(out))


def orrery_post():
    """gold ring support post (image scale 0.5)"""
    w = 96
    c = w / 2
    return svg(w, w,
               f'<circle cx="{c + 6}" cy="{c + 7}" r="22" fill="#000" opacity=".3"/>'
               f'<circle cx="{c}" cy="{c}" r="22" fill="#a8781a" stroke="#5e3c05" stroke-width="4"/>'
               f'<circle cx="{c - 5}" cy="{c - 5}" r="12" fill="#f2c94c"/>'
               f'<polygon points="{pts(sparkle(c, c, 9))}" fill="#6ff2ff"/>')


# ---------------------------------------------------------------- Glasswater Crossing
CROSS = dict(w=280, h=56, river=5, bank=8, ford=(-70, 6))


def crossing_floor():
    rnd = random.Random(404)
    cv = Canvas(CROSS["w"], CROSS["h"], 8)  # image scale 2
    snow_ground(cv, rnd, "cfade", rx=CROSS["w"] / 2, ry=CROSS["h"] / 2)
    path_line(cv, [(0, 28), (0, 9)], 4.5)
    path_line(cv, [(0, -9), (0, -18), (12, -21), (30, -20)], 4.5)
    rv, bk = CROSS["river"], CROSS["bank"]
    top, bot = [], []
    n = 70
    half = CROSS["w"] / 2 - 10  # the river ends in rounded frozen pools inside the landmark
    for i in range(n + 1):
        x = -half + 2 * half * i / n
        wob = math.sin(x / 23) * 0.6
        top.append(cv.p(x, rv + wob + 0.3))
        bot.append(cv.p(x, -rv + wob - 0.3))
    banks_t = [cv.p(x, y + (bk - rv) * cv.u * 0) for x, y in []]
    # rocky banks
    for i in range(n + 1):
        x = -(CROSS["w"] / 2 - 12) + (CROSS["w"] - 24) * i / n
        for sgn in (1, -1):
            px, py = cv.p(x + rnd.uniform(-1, 1), sgn * (rv + 1.4 + rnd.uniform(-0.4, 0.8)))
            s = rnd.uniform(0.8, 1.8) * cv.u
            cv.add(f'<polygon points="{pts(rough_blob(px, py, s, s * 0.75, rnd, 8, 0.3))}" fill="{rnd.choice(["#8aa4b0", "#7590a0", "#9db3be"])}" stroke="#4d6370" stroke-width="1.5"/>')
    cv.defs.append('<linearGradient id="water" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#2b6f78"/><stop offset=".5" stop-color="#13434b"/><stop offset="1" stop-color="#1d5a63"/></linearGradient>')
    cv.add(f'<polygon points="{pts(top + bot[::-1])}" fill="url(#water)"/>')
    for ex in (-half, half):
        c = cv.p(ex, 0)
        cv.add(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f(6 * cv.u)}" ry="{f((rv + 0.4) * cv.u)}" fill="#1d5a63" stroke="#9db3be" stroke-width="3"/>')
        cv.add(f'<ellipse cx="{f(c[0])}" cy="{f(c[1])}" rx="{f(4 * cv.u)}" ry="{f(3 * cv.u)}" fill="#bfe8ec" opacity=".55"/>')
    for _ in range(90):
        x = rnd.uniform(-CROSS["w"] / 2, CROSS["w"] / 2)
        y = rnd.uniform(-rv + 1, rv - 1)
        a, b = cv.p(x, y), cv.p(x + rnd.uniform(1.5, 4), y)
        cv.add(f'<line x1="{f(a[0])}" y1="{f(a[1])}" x2="{f(b[0])}" y2="{f(b[1])}" stroke="#bff4f2" stroke-width="1.4" opacity=".45"/>')
    # shallow ford upstream: pale shallows and stepping stones
    fx, fw = CROSS["ford"]
    a = cv.p(fx - fw, rv + 0.6)
    cv.add(f'<rect x="{f(a[0])}" y="{f(a[1])}" width="{f(2 * fw * cv.u)}" height="{f((2 * rv + 1.2) * cv.u)}" rx="{f(2 * cv.u)}" fill="#6fb9c0" opacity=".75"/>')
    for k in range(7):
        y = -rv + 0.8 + k * (2 * rv - 1.6) / 6
        for dx in (-2.4, 0, 2.4):
            px, py = cv.p(fx + dx + rnd.uniform(-0.6, 0.6), y + rnd.uniform(-0.3, 0.3))
            s = rnd.uniform(0.7, 1.0) * cv.u
            cv.add(f'<polygon points="{pts(rough_blob(px, py, s, s * 0.8, rnd, 8, 0.2))}" fill="#c8d6dc" stroke="#5d7682" stroke-width="1.4"/>')
    stones(cv, rnd, 120, ((-CROSS["w"] / 2 + 10, CROSS["w"] / 2 - 10), (-CROSS["h"] / 2 + 6, CROSS["h"] / 2 - 6)))
    return cv.out()


def span():
    """Glasswater Span: turquoise glass planks, gold rope rails; one plank torn out at the east edge.
    12 x 22 units at image scale 0.5 (32 px per unit). Crystal posts are separate obstacles."""
    u = 32
    w, h = 12 * u, 22 * u
    cx = w / 2
    out = [f'<rect x="{cx - 5 * u + 14}" y="{u + 14}" width="{10 * u}" height="{20 * u}" fill="#000" opacity=".3"/>']
    pal = PALETTES["turquoise"]
    planks = 18
    for k in range(planks):
        y = u + k * (20 * u / planks)
        ph = 20 * u / planks - 4
        x0, x1 = cx - 5 * u, cx + 5 * u
        broken = 8 <= k <= 10
        if broken:
            x1 = cx + 3.2 * u
        out.append(f'<rect x="{f(x0)}" y="{f(y)}" width="{f(x1 - x0)}" height="{f(ph)}" rx="4" fill="{pal[2]}" stroke="{pal[4]}" stroke-width="2.5"/>')
        out.append(f'<rect x="{f(x0 + 5)}" y="{f(y + 4)}" width="{f(x1 - x0 - 16)}" height="{f(ph * 0.35)}" rx="3" fill="{pal[1]}"/>')
        out.append(f'<line x1="{f(x0 + 5)}" y1="{f(y + 3)}" x2="{f(x1 - 12)}" y2="{f(y + 3)}" stroke="#fff" stroke-width="2"/>')
        if broken:
            # jagged broken end
            jag = [(x1, y), (x1 + 10, y + ph * 0.3), (x1 + 2, y + ph * 0.55), (x1 + 12, y + ph)]
            out.append(f'<polyline points="{pts(jag)}" fill="none" stroke="{pal[0]}" stroke-width="3"/>')
    # gold rope rails, the east one snapped at the break
    for x in (cx - 5.2 * u, cx + 5.2 * u):
        if x > cx:
            segs = [(u, 8.6 * u), (11.6 * u, 21 * u)]
        else:
            segs = [(u, 21 * u)]
        for y0, y1 in segs:
            pts_ = [(x + math.sin((y - y0) / 40) * 4, y) for y in range(int(y0), int(y1), 12)]
            out.append(f'<polyline points="{pts(pts_)}" fill="none" stroke="#8a5f0a" stroke-width="7" stroke-linecap="round"/>')
            out.append(f'<polyline points="{pts(pts_)}" fill="none" stroke="#f2c94c" stroke-width="4" stroke-linecap="round"/>')
    # festive lights strung on the rails
    cols = ["#ff5a4e", "#ffd34d", "#5ad1ff", "#7dff8a"]
    for i, y in enumerate(range(int(1.6 * u), int(20.6 * u), int(1.2 * u))):
        for x in (cx - 5.2 * u, cx + 5.2 * u):
            if x > cx and 8.6 * u < y < 11.6 * u:
                continue
            col = cols[i % 4]
            out.append(f'<circle cx="{f(x)}" cy="{y}" r="9" fill="{col}" opacity=".3"/><circle cx="{f(x)}" cy="{y}" r="4.5" fill="{col}"/>')
    return svg(int(w), int(h), "".join(out))


def span_post():
    """purple crystal post on a dark stone pedestal (image scale 0.5)"""
    w = 128
    c = w / 2
    out = [f'<rect x="{c - 30 + 8}" y="{c - 30 + 9}" width="60" height="60" rx="8" fill="#000" opacity=".3"/>',
           f'<rect x="{c - 30}" y="{c - 30}" width="60" height="60" rx="8" fill="#2b2c33" stroke="#0e0e12" stroke-width="4"/>',
           f'<rect x="{c - 24}" y="{c - 24}" width="44" height="44" rx="6" fill="#3d3f49"/>']
    s, b = column(c + 2, c + 4, 15, 34, PALETTES["violet"], rot=0.4, glow=True)
    out.append(s + b)
    return svg(w, w, "".join(out))


def station_floor():
    """research station interior (image scale 0.5): lab tiles"""
    u = 32
    w, h = 18 * u, 14 * u
    out = [f'<rect x="{u}" y="{u}" width="{16 * u}" height="{12 * u}" fill="#c9d1da" stroke="#5d6672" stroke-width="6"/>']
    for i in range(16):
        for j in range(12):
            if (i + j) % 2:
                out.append(f'<rect x="{u + i * u}" y="{u + j * u}" width="{u}" height="{u}" fill="#b7c0ca"/>')
    out.append(f'<circle cx="{7 * u}" cy="{7 * u}" r="{5.2 * u}" fill="none" stroke="#e9b93c" stroke-width="5" opacity=".7"/>')
    return svg(w, h, "".join(out))


def station_ceiling():
    """gold geodesic dome over the lab with a satellite dish on the annex roof (image scale 0.5)"""
    u = 32
    w, h = 18 * u, 14 * u
    out = [f'<rect x="{u + 12}" y="{u + 12}" width="{16 * u}" height="{12 * u}" fill="#000" opacity=".25"/>',
           f'<rect x="{u}" y="{u}" width="{16 * u}" height="{12 * u}" rx="10" fill="#5d6672" stroke="#2c3138" stroke-width="5"/>',
           f'<rect x="{12 * u}" y="{2 * u}" width="{4.6 * u}" height="{10 * u}" rx="8" fill="#7a8592" stroke="#2c3138" stroke-width="4"/>']
    # geodesic dome: triangles shaded by facing
    c = (7 * u, 7 * u)
    R = 5.6 * u
    rings = [(0, 1), (0.45, 6), (0.78, 12), (1.0, 18)]
    pts_rings = []
    for rr, n in rings:
        ring = [(c[0] + math.cos(i / n * math.pi * 2 + rr) * R * rr, c[1] + math.sin(i / n * math.pi * 2 + rr) * R * rr) for i in range(n)]
        pts_rings.append(ring)
    out.append(f'<circle cx="{c[0] + 10}" cy="{c[1] + 12}" r="{R}" fill="#000" opacity=".3"/>')
    out.append(f'<circle cx="{c[0]}" cy="{c[1]}" r="{R}" fill="#c99a2c" stroke="#6b4a08" stroke-width="5"/>')
    for k in range(1, len(pts_rings)):
        inner, outer = pts_rings[k - 1], pts_rings[k]
        for i, p in enumerate(outer):
            q = outer[(i + 1) % len(outer)]
            a = inner[int(i * len(inner) / len(outer)) % len(inner)]
            mx, my = (p[0] + q[0] + a[0]) / 3 - c[0], (p[1] + q[1] + a[1]) / 3 - c[1]
            lit = (mx * LIGHT_FROM[0] + my * LIGHT_FROM[1]) / (math.hypot(mx, my) + 1e-6)
            col = "#ffe08a" if lit > 0.4 else "#f2c94c" if lit > -0.2 else "#c99a2c" if lit > -0.6 else "#9a7318"
            out.append(f'<polygon points="{pts([p, q, a])}" fill="{col}" stroke="#6b4a08" stroke-width="1.6"/>')
    out.append(f'<circle cx="{c[0] - R * 0.35}" cy="{c[1] - R * 0.35}" r="{R * 0.18}" fill="#fff6d6" opacity=".7"/>')
    # satellite dish
    d = (14.3 * u, 4.6 * u)
    out.append(f'<ellipse cx="{d[0] + 8}" cy="{d[1] + 9}" rx="{1.7 * u}" ry="{1.7 * u}" fill="#000" opacity=".3"/>')
    out.append(f'<circle cx="{d[0]}" cy="{d[1]}" r="{1.7 * u}" fill="#dfe6ee" stroke="#4b5563" stroke-width="4"/>')
    out.append(f'<circle cx="{d[0] - 8}" cy="{d[1] - 8}" r="{1.0 * u}" fill="#f6f9fc"/>')
    out.append(f'<line x1="{d[0]}" y1="{d[1]}" x2="{d[0] + 30}" y2="{d[1] - 30}" stroke="#4b5563" stroke-width="5"/><circle cx="{d[0] + 30}" cy="{d[1] - 30}" r="6" fill="#ff5a4e"/>')
    # snow on the roof edges
    for (x, y, rx, ry) in [(3 * u, 2 * u, 40, 14), (15 * u, 11 * u, 44, 16), (2.5 * u, 11.5 * u, 36, 12)]:
        out.append(f'<ellipse cx="{x}" cy="{y}" rx="{rx}" ry="{ry}" fill="#f4f8fb"/>')
    return svg(w, h, "".join(out))


# ---------------------------------------------------------------- Christmas village (Emberglass)
def village_floor():
    rnd = random.Random(505)
    cv = Canvas(96, 80, 16)
    snow_ground(cv, rnd, "vfade")
    # crooked main street east -> west, a plaza in the middle, back routes behind both rows
    path_line(cv, [(48, 2), (30, -4), (12, 0), (0, -5), (-14, -2), (-30, -7), (-48, -4)], 5.5)
    c = cv.p(0, -5)
    cv.add(f'<circle cx="{f(c[0])}" cy="{f(c[1])}" r="{f(7.5 * cv.u)}" fill="{PATH_EDGE}"/><circle cx="{f(c[0])}" cy="{f(c[1])}" r="{f(6.8 * cv.u)}" fill="{PATH}"/>')
    path_line(cv, [(-44, 34), (-10, 37), (20, 36), (44, 30)], 3.2)
    path_line(cv, [(-44, -36), (-12, -38), (14, -38), (44, -34)], 3.2)
    path_line(cv, [(0, -5), (0, -14)], 3.2)
    # warm lantern light pooled on the snow
    for (x, y) in [(36, -1), (22, -4), (8, 1), (-8, -6), (-22, -1), (-38, -8)]:
        p = cv.p(x, y)
        cv.add(f'<circle cx="{f(p[0])}" cy="{f(p[1])}" r="{f(5 * cv.u)}" fill="#ffcf7a" opacity=".12"/>')
    # black volcanic glass (emberglass) breaking through the snow at the village edges
    pal = PALETTES["obsidian"]
    for (x, y) in [(-44, 12), (-42, -22), (44, 12), (42, -18), (-8, 30), (10, -30)]:
        s, b = shard(*cv.p(x, y), rnd.uniform(-2.6, -0.5), rnd.uniform(1.6, 2.6) * cv.u, rnd.uniform(0.6, 0.9) * cv.u, pal)
        cv.add(s + b)
    stones(cv, rnd, 50, ((-46, 46), (-38, 38)))
    return cv.out()


def fence():
    """wooden fence section with snow along the top rail (image scale 0.5, 8 x 2 units)"""
    u = 32
    w, h = 8 * u, 2 * u
    out = [f'<rect x="10" y="{h / 2 - 6 + 8}" width="{w - 20}" height="12" fill="#000" opacity=".25"/>']
    out.append(f'<rect x="10" y="{h / 2 - 6}" width="{w - 20}" height="12" rx="4" fill="#8a5a2e" stroke="#3e2410" stroke-width="3"/>')
    for k in range(5):
        x = 16 + k * (w - 32) / 4
        out.append(f'<rect x="{x - 9}" y="{h / 2 - 13}" width="18" height="26" rx="4" fill="#7a4e26" stroke="#3e2410" stroke-width="3"/>')
        out.append(f'<ellipse cx="{x}" cy="{h / 2 - 11}" rx="10" ry="5" fill="#f4f8fb"/>')
    out.append(f'<rect x="14" y="{h / 2 - 8}" width="{w - 28}" height="5" rx="2" fill="#f4f8fb" opacity=".9"/>')
    return svg(int(w), int(h), "".join(out))


def candy_arch(vertical=False):
    """candy-cane arch over a path (ceiling art, image scale 0.5): two striped canes joined by a bow"""
    u = 32
    w, h = 14 * u, 6 * u
    out = []
    y = h / 2
    path = f"M {u * 1.5} {y} Q {w / 2} {y - 2.6 * u} {w - u * 1.5} {y}"
    out.append(f'<path d="{path}" fill="none" stroke="#000" stroke-width="44" opacity=".2" transform="translate(12 14)"/>')
    out.append(f'<path d="{path}" fill="none" stroke="#5a0f14" stroke-width="44" stroke-linecap="round"/>')
    out.append(f'<path d="{path}" fill="none" stroke="#f6f1ea" stroke-width="34" stroke-linecap="round"/>')
    out.append(f'<path d="{path}" fill="none" stroke="#d42a35" stroke-width="34" stroke-linecap="round" stroke-dasharray="22 22"/>')
    out.append(f'<path d="{path}" fill="none" stroke="#ffffff" stroke-width="5" stroke-linecap="round" opacity=".5" transform="translate(-5 -7)"/>')
    # bow and holly in the middle
    bx, by = w / 2, y - 1.3 * u
    for ang in (30, 150, 210, 330):
        out.append(f'<ellipse cx="{bx}" cy="{by - 22}" rx="30" ry="17" fill="#1f7a3c" stroke="#0d3d1d" stroke-width="4" transform="rotate({ang} {bx} {by})"/>')
    out.append(f'<circle cx="{bx}" cy="{by}" r="17" fill="#d8222f" stroke="#7a0d14" stroke-width="4"/><circle cx="{bx - 5}" cy="{by - 5}" r="5" fill="#fff" opacity=".7"/>')
    for (x, yy) in [(u * 1.5, y), (w - u * 1.5, y)]:
        out.append(f'<circle cx="{x}" cy="{yy}" r="26" fill="#f6f1ea" stroke="#5a0f14" stroke-width="6"/><circle cx="{x}" cy="{yy}" r="12" fill="#d42a35"/>')
    body = "".join(out)
    if vertical:
        return svg(int(h), int(w), f'<g transform="translate({h} 0) rotate(90)">{body}</g>')
    return svg(int(w), int(h), body)


def small_obsidian():
    rnd = random.Random(606)
    from crystal_lib import cluster
    return svg(256, 256, cluster(140, 146, 46, PALETTES["obsidian"], rnd, count=6))


def write_all(out_dir):
    files = {
        "prismfall-quarry-floor.svg": quarry(),
        "prismfall-crane.svg": crane(),
        "prismfall-cutblock.svg": cut_block(),
        "prismfall-shed.svg": shed(),
        "prismfall-hollows-floor.svg": hollows_floor(),
        "prismfall-hollows-ceiling.svg": hollows_ceiling(),
        "prismfall-orrery-floor.svg": orrery_floor(),
        "prismfall-orrery-core.svg": orrery_core(),
        "prismfall-orrery-post.svg": orrery_post(),
        "prismfall-crossing-floor.svg": crossing_floor(),
        "prismfall-span.svg": span(),
        "prismfall-span-post.svg": span_post(),
        "prismfall-station-floor.svg": station_floor(),
        "prismfall-station-ceiling.svg": station_ceiling(),
        "prismfall-village-floor.svg": village_floor(),
        "prismfall-fence.svg": fence(),
        "prismfall-candy-arch.svg": candy_arch(),
        "prismfall-candy-arch-v.svg": candy_arch(True),
        "prismfall-crystal-obsidian-01.svg": small_obsidian(),
    }
    for name, data in files.items():
        with open(f"{out_dir}/{name}", "w") as fh:
            fh.write(data)
    return list(files)
