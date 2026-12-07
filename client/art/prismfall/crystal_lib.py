"""
Prismfall art library: hand-built vector shapes for crystals and stone.

Conventions shared by every Prismfall sprite
- Light comes from the top-left, so lit faces point up-left and every shadow
  falls to the bottom-right by the same offset direction.
- Crystals are hexagonal prisms seen from above: a crisp lighter top face,
  dark side faces on the shadowed (bottom-right) side, and a faceted pointed tip.
- Units: building art uses 16 px per world unit at image scale 1.
"""
import math
import random

LIGHT_FROM = (-0.7071, -0.7071)  # direction toward the light, in image coordinates
SHADOW_DIR = (0.7071, 0.7071)    # shadows fall this way

PALETTES = {
    # top, light, mid, dark, deep, edge
    "violet":    ("#f1e3ff", "#c9a2ff", "#8a55e6", "#4b2390", "#25104f", "#ffffff"),
    "turquoise": ("#e8fffb", "#bdf7ef", "#6fe0d4", "#2a9c97", "#0f4f52", "#ffffff"),
    "cyan":      ("#f4feff", "#d6f7fb", "#a5ecf5", "#5fb6c8", "#255e6e", "#ffffff"),
    "amethyst":  ("#f6e6ff", "#deb0ff", "#a660e8", "#5f2a9e", "#2c1052", "#ffffff"),
    "amber":     ("#fff3d1", "#ffd27a", "#ffab3d", "#c46a12", "#5e2c05", "#fffbe8"),
    "obsidian":  ("#8a90a8", "#5c6176", "#2e303b", "#17181f", "#08080c", "#b9bfd6"),
    "rose":      ("#fff0f4", "#ffc6d6", "#f08aa8", "#b0486a", "#5a1f33", "#ffffff"),
    "mint":      ("#f0fff7", "#c4f7dc", "#7fe3b2", "#3a9e74", "#17503a", "#ffffff"),
}

STONE = {"top": "#2b2c33", "hi": "#45474f", "mid": "#1d1e24", "dark": "#121317", "deep": "#08090b"}


def f(v):
    return f"{v:.1f}"


def pts(points):
    return " ".join(f"{f(x)},{f(y)}" for x, y in points)


def shade_for(normal, pal):
    """pick a facet colour from how much it faces the light"""
    d = normal[0] * LIGHT_FROM[0] + normal[1] * LIGHT_FROM[1]
    t = (d + 1) / 2  # 0 = facing away, 1 = facing the light
    if t > 0.8:
        return pal[1]
    if t > 0.55:
        return pal[2]
    if t > 0.3:
        return pal[3]
    return pal[4]


def hexagon(cx, cy, r, rot=0.0, squash=1.0):
    return [(cx + math.cos(rot + i * math.pi / 3) * r, cy + math.sin(rot + i * math.pi / 3) * r * squash) for i in range(6)]


def column(cx, cy, r, h, pal, rot=0.0, lean=(-0.2, -0.28), tip=0.55, glow=False):
    """
    An upright crystal: footprint hexagon at (cx, cy) (this is where collision goes),
    the top hexagon displaced by its height toward the light so the dark side faces
    show on the bottom-right, then a pyramid tip. Returns (shadow, body) svg strings.
    """
    base = hexagon(cx, cy, r, rot)
    ox, oy = lean[0] * h, lean[1] * h
    top = [(x + ox, y + oy) for x, y in base]
    apex = (cx + ox * (1 + tip * 0.6), cy + oy * (1 + tip * 0.6))
    # shadow: footprint stretched along the shadow direction
    sl = h * 1.1
    shadow_poly = base + [(x + SHADOW_DIR[0] * sl, y + SHADOW_DIR[1] * sl) for x, y in base]
    hull = convex_hull(shadow_poly)
    shadow = f'<polygon points="{pts(hull)}" fill="#000" opacity=".32"/>'
    body = []
    # side faces between base and top: draw the ones facing away from the viewer offset (bottom-right)
    for i in range(6):
        a, b = base[i], base[(i + 1) % 6]
        ta, tb = top[i], top[(i + 1) % 6]
        mx, my = (a[0] + b[0]) / 2 - cx, (a[1] + b[1]) / 2 - cy
        ln = math.hypot(mx, my) or 1
        normal = (mx / ln, my / ln)
        facing = normal[0] * (-lean[0]) + normal[1] * (-lean[1])
        if facing <= 0:
            continue
        col = shade_for(normal, pal)
        body.append(f'<polygon points="{pts([a, b, tb, ta])}" fill="{col}" stroke="{pal[4]}" stroke-width="1.2" stroke-linejoin="round"/>')
    # tip facets
    for i in range(6):
        a, b = top[i], top[(i + 1) % 6]
        mx, my = (a[0] + b[0]) / 2 - apex[0], (a[1] + b[1]) / 2 - apex[1]
        ln = math.hypot(mx, my) or 1
        col = shade_for((mx / ln, my / ln), pal)
        body.append(f'<polygon points="{pts([a, b, apex])}" fill="{col}" stroke="{pal[4]}" stroke-width="1" stroke-linejoin="round"/>')
    # crisp top edges on the lit side
    for i in range(6):
        a, b = top[i], top[(i + 1) % 6]
        mx, my = (a[0] + b[0]) / 2 - cx - ox, (a[1] + b[1]) / 2 - cy - oy
        if mx * LIGHT_FROM[0] + my * LIGHT_FROM[1] > 0:
            body.append(f'<line x1="{f(a[0])}" y1="{f(a[1])}" x2="{f(b[0])}" y2="{f(b[1])}" stroke="{pal[5]}" stroke-width="1.6" stroke-linecap="round" opacity=".9"/>')
        body.append(f'<line x1="{f(a[0])}" y1="{f(a[1])}" x2="{f(apex[0])}" y2="{f(apex[1])}" stroke="{pal[0]}" stroke-width=".8" opacity=".55"/>')
    # sparkle near the apex on the lit side
    sx, sy = apex[0] + LIGHT_FROM[0] * r * 0.35, apex[1] + LIGHT_FROM[1] * r * 0.35
    body.append(f'<polygon points="{pts(sparkle(sx, sy, r * 0.32))}" fill="#fff" opacity=".85"/>')
    if glow:
        # light inside the crystal, centred on its body rather than floating beside it
        gx, gy = (cx + apex[0]) / 2, (cy + apex[1]) / 2
        body.insert(0, f'<ellipse cx="{f(gx)}" cy="{f(gy)}" rx="{f(r * 1.9)}" ry="{f(r * 1.9)}" fill="{pal[2]}" opacity=".16"/>')
    return shadow, "".join(body)


def shard(bx, by, ang, length, width, pal):
    """a leaning shard growing from (bx, by) toward ang (radians, image coordinates)"""
    d = (math.cos(ang), math.sin(ang))
    n = (-d[1], d[0])
    bl = (bx + n[0] * width / 2, by + n[1] * width / 2)
    br = (bx - n[0] * width / 2, by - n[1] * width / 2)
    sl = (bx + d[0] * length * 0.62 + n[0] * width * 0.45, by + d[1] * length * 0.62 + n[1] * width * 0.45)
    sr = (bx + d[0] * length * 0.62 - n[0] * width * 0.45, by + d[1] * length * 0.62 - n[1] * width * 0.45)
    tip = (bx + d[0] * length, by + d[1] * length)
    s = length * 0.35
    shadow = f'<polygon points="{pts([bl, (tip[0] + SHADOW_DIR[0] * s, tip[1] + SHADOW_DIR[1] * s), br])}" fill="#000" opacity=".3"/>'
    left = shade_for(n, pal)
    right = shade_for((-n[0], -n[1]), pal)
    body = (
        f'<polygon points="{pts([bl, sl, tip, (bx, by)])}" fill="{left}" stroke="{pal[4]}" stroke-width="1.1" stroke-linejoin="round"/>'
        f'<polygon points="{pts([br, sr, tip, (bx, by)])}" fill="{right}" stroke="{pal[4]}" stroke-width="1.1" stroke-linejoin="round"/>'
        f'<line x1="{f(bx)}" y1="{f(by)}" x2="{f(tip[0])}" y2="{f(tip[1])}" stroke="{pal[5]}" stroke-width="1.3" opacity=".85"/>'
    )
    return shadow, body


def sparkle(cx, cy, r):
    out = []
    for i in range(8):
        rr = r if i % 2 == 0 else r * 0.28
        a = i * math.pi / 4
        out.append((cx + math.cos(a) * rr, cy + math.sin(a) * rr))
    return out


def rough_blob(cx, cy, rx, ry, rnd, n=22, jag=0.12):
    out = []
    for i in range(n):
        a = i / n * math.pi * 2
        k = 1 + rnd.uniform(-jag, jag)
        out.append((cx + math.cos(a) * rx * k, cy + math.sin(a) * ry * k))
    return out


def stone_rock(cx, cy, rx, ry, rnd, jag=0.14):
    """a rough black stone lump with a lit top-left rim and a cast shadow"""
    blob = rough_blob(cx, cy, rx, ry, rnd, 20, jag)
    sh = [(x + SHADOW_DIR[0] * rx * 0.35, y + SHADOW_DIR[1] * rx * 0.35) for x, y in blob]
    inner = rough_blob(cx + LIGHT_FROM[0] * rx * 0.15, cy + LIGHT_FROM[1] * ry * 0.15, rx * 0.72, ry * 0.72, rnd, 16, jag)
    return (
        f'<polygon points="{pts(sh)}" fill="#000" opacity=".35"/>'
        f'<polygon points="{pts(blob)}" fill="{STONE["mid"]}" stroke="{STONE["deep"]}" stroke-width="2"/>'
        f'<polygon points="{pts(inner)}" fill="{STONE["top"]}"/>'
        + "".join(
            f'<line x1="{f(blob[i][0])}" y1="{f(blob[i][1])}" x2="{f(blob[(i + 1) % len(blob)][0])}" y2="{f(blob[(i + 1) % len(blob)][1])}" stroke="{STONE["hi"]}" stroke-width="2" stroke-linecap="round"/>'
            for i in range(len(blob))
            if ((blob[i][0] + blob[(i + 1) % len(blob)][0]) / 2 - cx) * LIGHT_FROM[0] + ((blob[i][1] + blob[(i + 1) % len(blob)][1]) / 2 - cy) * LIGHT_FROM[1] > 0
        )
    )


def convex_hull(points):
    p = sorted(set(points))
    if len(p) <= 2:
        return p

    def cross(o, a, b):
        return (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])

    lower, upper = [], []
    for q in p:
        while len(lower) >= 2 and cross(lower[-2], lower[-1], q) <= 0:
            lower.pop()
        lower.append(q)
    for q in reversed(p):
        while len(upper) >= 2 and cross(upper[-2], upper[-1], q) <= 0:
            upper.pop()
        upper.append(q)
    return lower[:-1] + upper[:-1]


def cluster(cx, cy, scale, pal, rnd, count=7, with_rock=True):
    """
    A formation: a rock base with several crystal columns of different heights.
    The tallest column sits on the base center; collision should cover the rock base only.
    """
    shadows, bodies = [], []
    if with_rock:
        bodies.append(stone_rock(cx, cy, scale * 1.15, scale * 0.95, rnd))
    items = []
    for i in range(count):
        a = rnd.uniform(0, math.pi * 2)
        d = scale * rnd.uniform(0.15, 0.75) if i else 0
        r = scale * rnd.uniform(0.22, 0.34) * (1.25 if i == 0 else 1)
        h = scale * rnd.uniform(0.8, 1.5) * (1.5 if i == 0 else 1)
        items.append((cx + math.cos(a) * d, cy + math.sin(a) * d, r, h))
    # draw back-to-front: things lower on screen (larger y) are closer to the viewer's light-side
    items.sort(key=lambda t: t[0] + t[1])
    for x, y, r, h in items:
        s, b = column(x, y, r, h, pal, rot=rnd.uniform(0, 1), lean=fan_lean(cx, cy, x, y))
        shadows.append(s)
        bodies.append(b)
    return "".join(shadows) + "".join(bodies)


def fan_lean(cx, cy, x, y, outward=0.42, up=(-0.12, -0.2)):
    """crystals in a cluster lean away from its centre, with a slight bias toward the light"""
    dx, dy = x - cx, y - cy
    ln = math.hypot(dx, dy)
    if ln < 1e-6:
        return up
    return (dx / ln * outward + up[0], dy / ln * outward + up[1])


def svg(w, h, body, defs=""):
    return f'<svg xmlns="http://www.w3.org/2000/svg" width="{w}" height="{h}" viewBox="0 0 {w} {h}">{f"<defs>{defs}</defs>" if defs else ""}{body}</svg>\n'
