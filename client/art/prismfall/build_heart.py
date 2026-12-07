"""The Heart: the shattered geode at the center of Prismfall."""
import math
import random
from crystal_lib import (PALETTES, STONE, SHADOW_DIR, LIGHT_FROM, cluster, column, convex_hull, f, fan_lean, pts,
                         rough_blob, shard, sparkle, stone_rock, svg)

U = 16  # px per world unit at image scale 1
SIZE = 72  # floor size in units
W = SIZE * U
C = W / 2

# exits (world angles, counter-clockwise from east): toward Mirror Quarry (NW),
# Violet Hollows (NE) and Glasswater Crossing (S)
EXITS = [45, 135, 270]
GAP = 12  # half-width of each exit, degrees
R_IN, R_OUT = 20.0, 28.0  # shell ring, units
R_GLASS = 9.5


def P(r, deg, cx=C, cy=C, u=U):
    """polar (units, world degrees) to image px"""
    a = math.radians(deg)
    return (cx + math.cos(a) * r * u, cy - math.sin(a) * r * u)


def shell_spans():
    ex = sorted(EXITS)
    spans = []
    for i, e in enumerate(ex):
        nxt = ex[(i + 1) % len(ex)] + (360 if i == len(ex) - 1 else 0)
        spans.append((e + GAP, nxt - GAP))
    return spans


def crack_network(seed=7):
    """polylines in units (x, y world), radiating from the core through the shell gaps and pieces"""
    rnd = random.Random(seed)
    lines = []
    for i in range(14):
        ang = i * 360 / 14 + rnd.uniform(-8, 8)
        r = rnd.uniform(1.0, 2.5)
        pts_ = [(math.cos(math.radians(ang)) * r, math.sin(math.radians(ang)) * r)]
        end = rnd.uniform(24, 33)
        while r < end:
            r += rnd.uniform(1.6, 3.2)
            ang += rnd.uniform(-12, 12)
            pts_.append((math.cos(math.radians(ang)) * r, math.sin(math.radians(ang)) * r))
            if rnd.random() < 0.18 and r > 6:  # side branch
                br, ba = r, ang
                bp = [pts_[-1]]
                for _ in range(rnd.randint(2, 4)):
                    br += rnd.uniform(1.2, 2.4)
                    ba += rnd.choice([-1, 1]) * rnd.uniform(14, 30)
                    bp.append((math.cos(math.radians(ba)) * br, math.sin(math.radians(ba)) * br))
                lines.append(bp)
        lines.append(pts_)
    return lines


def to_px(p, cx=C, cy=C, u=U):
    return (cx + p[0] * u, cy - p[1] * u)


def floor():
    rnd = random.Random(11)
    out = []
    defs = (
        f'<radialGradient id="apron" cx="50%" cy="50%" r="50%">'
        f'<stop offset="0" stop-color="#e2e8ef" stop-opacity="1"/><stop offset=".86" stop-color="#dfe6ee" stop-opacity=".95"/>'
        f'<stop offset="1" stop-color="#dfe6ee" stop-opacity="0"/></radialGradient>'
        f'<radialGradient id="spill" cx="50%" cy="50%" r="50%">'
        f'<stop offset="0" stop-color="#9fe9ff" stop-opacity=".22"/><stop offset=".45" stop-color="#8a55e6" stop-opacity=".12"/>'
        f'<stop offset="1" stop-color="#8a55e6" stop-opacity="0"/></radialGradient>'
        f'<radialGradient id="core" cx="50%" cy="50%" r="50%">'
        f'<stop offset="0" stop-color="#ffffff"/><stop offset=".12" stop-color="#fffbe6"/><stop offset=".3" stop-color="#bdf7ef"/>'
        f'<stop offset=".62" stop-color="#6f4fd0"/><stop offset="1" stop-color="#22124a"/></radialGradient>'
        f'<radialGradient id="slit" cx="50%" cy="50%" r="50%">'
        f'<stop offset="0" stop-color="#fff"/><stop offset=".6" stop-color="#fffbe8" stop-opacity=".9"/><stop offset="1" stop-color="#bdf7ef" stop-opacity="0"/></radialGradient>'
    )
    # stone apron that blends into the island ground
    out.append(f'<circle cx="{C}" cy="{C}" r="{35 * U}" fill="url(#apron)"/>')
    # rubble on the apron
    for _ in range(70):
        r = rnd.uniform(29, 34)
        a = rnd.uniform(0, 360)
        x, y = P(r, a)
        s = rnd.uniform(4, 11)
        out.append(f'<polygon points="{pts(rough_blob(x, y, s, s * 0.8, rnd, 7, 0.3))}" fill="{rnd.choice(["#b9c3cc", "#a7b1bb", "#c8d1da", "#ffffff"])}"/>')
    # light spilling out of the exits onto nearby stone
    out.append(f'<circle cx="{C}" cy="{C}" r="{34 * U}" fill="url(#spill)"/>')
    for e in EXITS:
        x, y = P(26, e)
        out.append(f'<ellipse cx="{f(x)}" cy="{f(y)}" rx="{9 * U}" ry="{6 * U}" fill="#a5ecf5" opacity=".07" transform="rotate({-e} {f(x)} {f(y)})"/>')
    # chamber floor: dark violet and teal glass tiles
    out.append(f'<circle cx="{C}" cy="{C}" r="{R_IN * U + 4}" fill="#1b1430"/>')
    for ring in range(3):
        r0 = R_GLASS + 0.6 + ring * 3.5
        n = 16 + ring * 6
        for i in range(n):
            a0 = i * 360 / n + ring * 7
            a1 = (i + 1) * 360 / n + ring * 7
            quad = [P(r0, a0), P(r0, a1), P(r0 + 3.4, a1), P(r0 + 3.4, a0)]
            col = rnd.choice(["#2a1c4d", "#241a42", "#1f2f3e", "#2b2150", "#1c3540"])
            out.append(f'<polygon points="{pts(quad)}" fill="{col}" stroke="#120c22" stroke-width="2"/>')
    # glass floor over the glowing core
    out.append(f'<circle cx="{C}" cy="{C}" r="{R_GLASS * U}" fill="url(#core)"/>')
    sx, sy = C, C
    out.append(f'<ellipse cx="{sx}" cy="{sy}" rx="{1.0 * U}" ry="{5.5 * U}" fill="url(#slit)" transform="rotate(24 {sx} {sy})"/>')
    out.append(f'<ellipse cx="{sx}" cy="{sy}" rx="{0.35 * U}" ry="{4.2 * U}" fill="#fff" transform="rotate(24 {sx} {sy})"/>')
    # glass panes: faint facet lines and a sheen
    for i in range(18):
        a = i * 20 + rnd.uniform(-4, 4)
        p1, p2 = P(rnd.uniform(2, 4), a), P(R_GLASS, a + rnd.uniform(-6, 6))
        out.append(f'<line x1="{f(p1[0])}" y1="{f(p1[1])}" x2="{f(p2[0])}" y2="{f(p2[1])}" stroke="#e8fffb" stroke-width="1.2" opacity=".22"/>')
    out.append(f'<circle cx="{C}" cy="{C}" r="{R_GLASS * U * 0.62}" fill="none" stroke="#e8fffb" stroke-width="1.2" opacity=".2"/>')
    hl = [P(R_GLASS * 0.92, 120), P(R_GLASS * 0.5, 140), P(R_GLASS * 0.2, 100), P(R_GLASS * 0.7, 95)]
    out.append(f'<polygon points="{pts(hl)}" fill="#fff" opacity=".1"/>')
    out.append(f'<circle cx="{C}" cy="{C}" r="{R_GLASS * U}" fill="none" stroke="#bdf7ef" stroke-width="5" opacity=".75"/>')
    out.append(f'<circle cx="{C}" cy="{C}" r="{R_GLASS * U + 4}" fill="none" stroke="#0e0a1c" stroke-width="3"/>')
    # dim cracks (the pulse lights these up from above)
    for line in crack_network():
        for i in range(len(line) - 1):
            a, b = line[i], line[i + 1]
            if math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2) > 29.5:
                continue  # cracks stay inside the geode
            pa, pb = to_px(a), to_px(b)
            out.append(f'<line x1="{f(pa[0])}" y1="{f(pa[1])}" x2="{f(pb[0])}" y2="{f(pb[1])}" stroke="#7fe8ff" stroke-width="2.4" opacity=".34" stroke-linecap="round"/>')
    # shell pieces: shadow, black stone top, then the broken inner face showing its layers
    for a0, a1 in shell_spans():
        steps = max(8, int((a1 - a0) / 3))
        outer, inner = [], []
        for i in range(steps + 1):
            a = a0 + (a1 - a0) * i / steps
            outer.append(P(R_OUT + rnd.uniform(-0.8, 0.6), a))
            inner.append(P(R_IN + rnd.uniform(-0.4, 0.5), a))
        poly = outer + inner[::-1]
        sh = [(x + SHADOW_DIR[0] * 18, y + SHADOW_DIR[1] * 18) for x, y in poly]
        out.append(f'<polygon points="{pts(sh)}" fill="#000" opacity=".4"/>')
        out.append(f'<polygon points="{pts(poly)}" fill="{STONE["mid"]}" stroke="{STONE["deep"]}" stroke-width="3" stroke-linejoin="round"/>')
        top = [P(R_OUT - 1.2 + rnd.uniform(-0.3, 0.3), a0 + (a1 - a0) * i / steps) for i in range(steps + 1)]
        mid = [P(R_IN + 3.6, a0 + (a1 - a0) * i / steps) for i in range(steps + 1)]
        ridge = [P((R_OUT + R_IN + 3.6) / 2 + rnd.uniform(-0.5, 0.5), a0 + (a1 - a0) * (i + 0.5) / steps) for i in range(steps)]
        out.append(f'<polygon points="{pts(top + mid[::-1])}" fill="{STONE["top"]}"/>')
        # low-poly facets: each triangle shaded by which way it faces the light
        for i in range(steps):
            for tri in ((top[i], top[i + 1], ridge[i]), (mid[i], mid[i + 1], ridge[i]), (top[i], mid[i], ridge[i])):
                cx_ = sum(p[0] for p in tri) / 3 - C
                cy_ = sum(p[1] for p in tri) / 3 - C
                ln = math.hypot(cx_, cy_) or 1
                facing = (cx_ / ln) * LIGHT_FROM[0] + (cy_ / ln) * LIGHT_FROM[1]
                shade = "#4a4654" if facing > 0.35 else "#36333f" if facing > -0.2 else "#25232c" if facing > -0.6 else "#1a1920"
                out.append(f'<polygon points="{pts(tri)}" fill="{shade}" stroke="#121117" stroke-width="1.4" stroke-linejoin="round"/>')
        # rough lit rim on the outer edge facing the light
        for i in range(steps):
            m = ((outer[i][0] + outer[i + 1][0]) / 2 - C, (outer[i][1] + outer[i + 1][1]) / 2 - C)
            if m[0] * LIGHT_FROM[0] + m[1] * LIGHT_FROM[1] > 0:
                out.append(f'<line x1="{f(outer[i][0])}" y1="{f(outer[i][1])}" x2="{f(outer[i + 1][0])}" y2="{f(outer[i + 1][1])}" stroke="{STONE["hi"]}" stroke-width="4" stroke-linecap="round"/>')
        # layers on the broken inner face: pale turquoise crystal, then violet glass
        for r0, r1, col in [(R_IN, R_IN + 1.3, "#6fe0d4"), (R_IN + 1.3, R_IN + 2.9, "#8a55e6"), (R_IN + 2.9, R_IN + 3.6, "#4b2390")]:
            band = [P(r0, a0 + (a1 - a0) * i / steps) for i in range(steps + 1)] + [P(r1, a0 + (a1 - a0) * i / steps) for i in range(steps, -1, -1)]
            out.append(f'<polygon points="{pts(band)}" fill="{col}"/>')
        # facets in the glass layer
        for i in range(steps):
            a = a0 + (a1 - a0) * (i + 0.5) / steps
            p1, p2 = P(R_IN + 1.3, a - 1.5), P(R_IN + 2.9, a + 1.5)
            out.append(f'<line x1="{f(p1[0])}" y1="{f(p1[1])}" x2="{f(p2[0])}" y2="{f(p2[1])}" stroke="#c9a2ff" stroke-width="2" opacity=".7"/>')
            g1 = P(R_IN + 0.2, a)
            out.append(f'<polygon points="{pts(sparkle(g1[0], g1[1], 5))}" fill="#fff" opacity=".7"/>')
        # crisp inner top edge, and the white-hot seam right at the break
        edge = [P(R_IN, a0 + (a1 - a0) * i / steps) for i in range(steps + 1)]
        out.append(f'<polyline points="{pts(edge)}" fill="none" stroke="#e8fffb" stroke-width="2.2" opacity=".9"/>')
        # broken ends at each exit show the layers too
        for a in (a0, a1):
            p_in, p_out = P(R_IN, a), P(R_OUT, a)
            out.append(f'<line x1="{f(p_in[0])}" y1="{f(p_in[1])}" x2="{f(p_out[0])}" y2="{f(p_out[1])}" stroke="#8a55e6" stroke-width="7" opacity=".85"/>')
            out.append(f'<line x1="{f(p_in[0])}" y1="{f(p_in[1])}" x2="{f(p_out[0])}" y2="{f(p_out[1])}" stroke="#bdf7ef" stroke-width="2"/>')
        # snow lying on the shell top
        for k in range(5):
            a = a0 + (a1 - a0) * (k + 0.5) / 5 + rnd.uniform(-4, 4)
            x, y = P(R_OUT - 1.8 + rnd.uniform(-0.6, 0.4), a)
            out.append(f'<polygon points="{pts(rough_blob(x, y, rnd.uniform(14, 24), rnd.uniform(8, 13), rnd, 10, 0.25))}" fill="#f4f8fb" opacity=".95"/>')
        # festive string lights along the outer rim
        lights = ["#ff5a4e", "#ffd34d", "#5ad1ff", "#7dff8a", "#ff8ad8"]
        nb = int((a1 - a0) / 4.5)
        wire = [P(R_OUT - 0.6, a0 + (a1 - a0) * (i + 0.5) / nb) for i in range(nb)]
        out.append(f'<polyline points="{pts(wire)}" fill="none" stroke="#141418" stroke-width="2" opacity=".8"/>')
        for i, (x, y) in enumerate(wire):
            col = lights[i % len(lights)]
            out.append(f'<circle cx="{f(x)}" cy="{f(y)}" r="9" fill="{col}" opacity=".28"/><circle cx="{f(x)}" cy="{f(y)}" r="4.2" fill="{col}"/><circle cx="{f(x - 1.3)}" cy="{f(y - 1.3)}" r="1.4" fill="#fff"/>')
        # crystal growth poking out of the shell top
        for k in range(3):
            a = a0 + (a1 - a0) * (k + 0.5) / 3 + rnd.uniform(-5, 5)
            x, y = P(R_OUT - 2.6, a)
            pal = PALETTES["violet"] if k % 2 else PALETTES["turquoise"]
            s, b = column(x, y, 0.9 * U, 1.8 * U, pal, rot=rnd.uniform(0, 1))
            out.append(s + b)
    return svg(W, W, "".join(out), defs)


def crack_bands():
    """the same cracks split into rings, for the outward light pulse (half resolution, image scale 2)"""
    u = U / 2
    w = W / 2
    c = w / 2
    bands = [(0, R_GLASS), (R_GLASS, 15.5), (15.5, 21.5), (21.5, 29.5)]
    layers = [[] for _ in bands]
    for line in crack_network():
        for i in range(len(line) - 1):
            a, b = line[i], line[i + 1]
            r = math.hypot((a[0] + b[0]) / 2, (a[1] + b[1]) / 2)
            for k, (r0, r1) in enumerate(bands):
                if r0 <= r < r1:
                    pa, pb = to_px(a, c, c, u), to_px(b, c, c, u)
                    layers[k].append(
                        f'<line x1="{f(pa[0])}" y1="{f(pa[1])}" x2="{f(pb[0])}" y2="{f(pb[1])}" stroke="#fff" stroke-width="5" opacity=".35" stroke-linecap="round"/>'
                        f'<line x1="{f(pa[0])}" y1="{f(pa[1])}" x2="{f(pb[0])}" y2="{f(pb[1])}" stroke="#fff" stroke-width="2" stroke-linecap="round"/>'
                    )
    return [svg(w, w, "".join(layer)) for layer in layers]


def chunk(seed, pal_name):
    """a piece of broken shell lying in the chamber: black stone with one crystal face"""
    rnd = random.Random(seed)
    w = 224
    cx, cy = 118, 122
    body = stone_rock(cx, cy, 74, 60, rnd, 0.2)
    pal = PALETTES[pal_name]
    # the exposed crystal face on the broken side
    face = [(cx - 52, cy + 10), (cx - 20, cy - 34), (cx + 18, cy - 20), (cx - 6, cy + 30)]
    body += f'<polygon points="{pts(face)}" fill="{pal[2]}" stroke="{pal[4]}" stroke-width="2"/>'
    body += f'<polygon points="{pts([(cx - 46, cy + 6), (cx - 20, cy - 26), (cx - 4, cy - 18), (cx - 28, cy + 14)])}" fill="{pal[1]}"/>'
    body += f'<line x1="{cx - 52}" y1="{cy + 10}" x2="{cx - 20}" y2="{cy - 34}" stroke="#fff" stroke-width="2.2"/>'
    s, b = column(cx + 28, cy + 6, 13, 26, pal, rot=0.3)
    return svg(w, w, body + s + b)


def small_cluster(seed, pal_name):
    rnd = random.Random(seed)
    w = 256
    return svg(w, w, cluster(140, 146, 46, PALETTES[pal_name], rnd, count=6))


def giant_formation(seed, pal_name, w=768):
    """an enormous formation; the rock base sits low-right so the tall tips lean up-left inside the canvas"""
    rnd = random.Random(seed)
    cx, cy = w * 0.5, w * 0.52
    body = [stone_rock(cx, cy, 7.6 * U, 6.4 * U, rnd, 0.16)]
    pal = PALETTES[pal_name]
    items = [(cx, cy, 2.6 * U, 9.5 * U)]
    for i in range(9):
        a = i / 9 * math.pi * 2 + rnd.uniform(-0.25, 0.25)
        d = rnd.uniform(2.8, 5.2) * U
        items.append((cx + math.cos(a) * d, cy + math.sin(a) * d, rnd.uniform(1.2, 1.9) * U, rnd.uniform(4.0, 7.5) * U))
    items.sort(key=lambda t: t[0] + t[1])
    shadows, bodies = [], []
    for x, y, r, h in items:
        lean = fan_lean(cx, cy, x, y, outward=0.55)
        s, b = column(x, y, r, h, pal, rot=rnd.uniform(0, 1), lean=lean, glow=(r > 2.2 * U))
        shadows.append(s)
        bodies.append(b)
    return svg(w, w, "".join(body) + "".join(shadows) + "".join(bodies))


def spire():
    """the turquoise crystal spire standing on the glass over the core (image scale 0.5, 32 px per unit)"""
    rnd = random.Random(41)
    u = 32
    w = 384
    cx, cy = w * 0.52, w * 0.56
    pal = PALETTES["turquoise"]
    parts = [(cx, cy, 1.25 * u, 4.6 * u, (-0.16, -0.3))]
    for i, a in enumerate([200, 290, 20, 110]):
        rad = math.radians(a)
        x, y = cx + math.cos(rad) * 1.4 * u, cy + math.sin(rad) * 1.4 * u
        parts.append((x, y, rnd.uniform(0.45, 0.7) * u, rnd.uniform(1.6, 2.6) * u, fan_lean(cx, cy, x, y, 0.5)))
    parts.sort(key=lambda t: t[0] + t[1])
    shadows, bodies = [], []
    for x, y, r, h, lean in parts:
        sh, b = column(x, y, r, h, pal, rot=0.25, lean=lean, glow=(r > u))
        shadows.append(sh)
        bodies.append(b)
    ring = f'<circle cx="{f(cx)}" cy="{f(cy)}" r="{f(1.9 * u)}" fill="#0f2f33" opacity=".55"/>'
    return svg(w, w, ring + "".join(shadows) + "".join(bodies))


def glow_sprite():
    return svg(256, 256, '<circle cx="128" cy="128" r="128" fill="url(#g)"/>',
               '<radialGradient id="g"><stop offset="0" stop-color="#fff" stop-opacity=".95"/>'
               '<stop offset=".35" stop-color="#fff" stop-opacity=".42"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>')


def write_all(out_dir):
    files = {
        "prismfall-heart-floor.svg": floor(),
        "prismfall-glow.svg": glow_sprite(),
        "prismfall-heart-spire.svg": spire(),
        "prismfall-shell-chunk-01.svg": chunk(3, "violet"),
        "prismfall-shell-chunk-02.svg": chunk(8, "turquoise"),
        "prismfall-crystal-cyan-01.svg": small_cluster(21, "cyan"),
        "prismfall-crystal-violet-01.svg": small_cluster(22, "violet"),
        "prismfall-crystal-turquoise-01.svg": small_cluster(23, "turquoise"),
        "prismfall-formation-cyan.svg": giant_formation(31, "cyan"),
        "prismfall-formation-violet.svg": giant_formation(32, "amethyst"),
        "prismfall-formation-turquoise.svg": giant_formation(33, "turquoise"),
        "prismfall-formation-obsidian.svg": giant_formation(34, "obsidian"),
    }
    for i, band in enumerate(crack_bands()):
        files[f"prismfall-heart-cracks-{i + 1}.svg"] = band
    for name, data in files.items():
        with open(f"{out_dir}/{name}", "w") as fh:
            fh.write(data)
    return list(files)
