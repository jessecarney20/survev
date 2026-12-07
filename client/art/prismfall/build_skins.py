"""
Prismfall skins. Player body sprites follow the existing format: a body circle of
radius 66.5 px, drawn at a quarter scale in game. The canvas is 160 px (instead of 140)
so signature details may stick out past the round body; the body itself stays the same size.
In the sprite, +x (right) is the front where the hands are, -x (left) is the back,
and the shoulders are at the top and bottom.
"""
import math
import random
from crystal_lib import PALETTES, column, f, pts, svg

S = 160
C = 80
R = 66.5


def circle_body(fill, stroke, facets):
    out = [f'<circle cx="{C}" cy="{C}" r="{R}" fill="{fill}"/>']
    out += facets
    out.append(f'<circle cx="{C}" cy="{C}" r="{R - 1.5}" fill="none" stroke="{stroke}" stroke-width="3"/>')
    return out


def readable_rim(color):
    """a thin light ring inside the dark outline keeps dark skins readable on dark ground"""
    return f'<circle cx="{C}" cy="{C}" r="{R - 5}" fill="none" stroke="{color}" stroke-width="2.4" opacity=".85"/>'



def clip_def(cid):
    return f'<clipPath id="{cid}"><circle cx="{C}" cy="{C}" r="{R}"/></clipPath>'


def facet_plates(cols, seed, n=9):
    """low-poly armour plates: wedges around the centre, lit from the top-left"""
    rnd = random.Random(seed)
    out = []
    angles = sorted(rnd.uniform(0, 360) for _ in range(n))
    inner = [(C + math.cos(math.radians(a)) * rnd.uniform(18, 30), C + math.sin(math.radians(a)) * rnd.uniform(18, 30)) for a in angles]
    for i in range(n):
        a0, a1 = angles[i], angles[(i + 1) % n] + (360 if i == n - 1 else 0)
        p0 = (C + math.cos(math.radians(a0)) * (R + 6), C + math.sin(math.radians(a0)) * (R + 6))
        p1 = (C + math.cos(math.radians(a1)) * (R + 6), C + math.sin(math.radians(a1)) * (R + 6))
        mid = math.radians((a0 + a1) / 2)
        lit = (math.cos(mid) * -0.7071 + math.sin(mid) * -0.7071 + 1) / 2
        col = cols[min(len(cols) - 1, int((1 - lit) * len(cols)))]
        out.append(f'<polygon points="{pts([inner[i], p0, p1, inner[(i + 1) % n]])}" fill="{col}" stroke="#0b1024" stroke-width="1.2" stroke-linejoin="round" opacity=".95"/>')
    out.append(f'<polygon points="{pts(inner)}" fill="{cols[1]}" stroke="#0b1024" stroke-width="1.2"/>')
    return out


def prism_warden():
    cid = "pw"
    out = [f'<defs>{clip_def(cid)}<radialGradient id="pwglow"><stop offset="0" stop-color="#bdfcff"/><stop offset="1" stop-color="#3fd8ff" stop-opacity="0"/></radialGradient></defs>']
    out += [f'<g clip-path="url(#{cid})">']
    out += circle_body("#1b2550", "#0b1024", facet_plates(["#33437f", "#26346a", "#1d2856", "#141c3d"], 5))
    # silver crack running diagonally across the back (left half)
    crack = [(30, 36), (40, 52), (36, 60), (50, 78), (46, 88), (60, 108), (58, 118), (70, 136)]
    out.append(f'<polyline points="{pts(crack)}" fill="none" stroke="#0b1024" stroke-width="7" stroke-linejoin="miter"/>')
    out.append(f'<polyline points="{pts(crack)}" fill="none" stroke="#dfe6f2" stroke-width="3.2" stroke-linejoin="miter"/>')
    out.append(f'<polyline points="{pts([(40, 52), (30, 58)])}" fill="none" stroke="#dfe6f2" stroke-width="2"/>')
    # glowing cyan visor seam at the front
    out.append(f'<path d="M126 52 Q142 80 126 108" fill="none" stroke="#0b1024" stroke-width="9" stroke-linecap="round"/>')
    out.append(f'<path d="M126 52 Q142 80 126 108" fill="none" stroke="#5ff0ff" stroke-width="5" stroke-linecap="round"/>')
    out.append(f'<path d="M127 58 Q139 80 127 102" fill="none" stroke="#e8feff" stroke-width="1.8" stroke-linecap="round"/>')
    # small gold mark on the back, near the top shoulder
    out.append(f'<polygon points="{pts([(44, 40), (52, 34), (56, 42), (50, 46)])}" fill="#e9b93c" stroke="#5e3c05" stroke-width="1.2"/>')
    out.append(readable_rim("#6f86d6"))
    out.append('</g>')
    # oversized cyan crystal shoulder on the top shoulder, breaking the round silhouette
    pal = PALETTES["cyan"]
    out.append(f'<ellipse cx="86" cy="22" rx="30" ry="14" fill="url(#pwglow)" opacity=".45"/>')
    for (x, y, r, h, lean) in [(72, 26, 9, 22, (-0.25, -0.85)), (96, 24, 8, 18, (0.35, -0.8)), (84, 30, 11, 28, (0.0, -0.9)), (62, 36, 6, 12, (-0.6, -0.6))]:
        s, b = column(x, y, r, h, pal, rot=0.4, lean=lean)
        out.append(b)
    return svg(S, S, "".join(out))


def amethyst_drifter():
    cid = "ad"
    out = [f'<defs>{clip_def(cid)}</defs>', f'<g clip-path="url(#{cid})">']
    out += circle_body("#3a1d5c", "#160a26", [])
    # deep-purple hood over the back half, with a lighter rim
    hood = "M 80 13 A 67 67 0 0 0 80 147 Q 52 120 50 80 Q 52 40 80 13 Z"
    out.append(f'<path d="{hood}" fill="#2a1245"/>')
    out.append(f'<path d="M 80 16 Q 54 42 53 80 Q 54 118 80 144" fill="none" stroke="#7a4bb0" stroke-width="3"/>')
    # asymmetrical pale scarf: wraps the neck, tail trails toward the back-bottom
    out.append('<path d="M 96 50 Q 112 80 96 110" fill="none" stroke="#160a26" stroke-width="16" stroke-linecap="round"/>')
    out.append('<path d="M 96 50 Q 112 80 96 110" fill="none" stroke="#efe6f7" stroke-width="11" stroke-linecap="round"/>')
    out.append('<path d="M 96 108 Q 80 128 54 132 L 50 124 Q 76 118 90 102 Z" fill="#efe6f7" stroke="#160a26" stroke-width="3" stroke-linejoin="round"/>')
    out.append(readable_rim("#9a6ad6"))
    out.append('</g>')
    # three small amethyst shards tied along one side (bottom shoulder)
    pal = PALETTES["amethyst"]
    out.append('<path d="M 52 140 Q 80 150 108 140" fill="none" stroke="#efe6f7" stroke-width="2.5"/>')
    for (x, y, r, h, lean) in [(60, 142, 6, 12, (-0.3, 0.75)), (80, 146, 7, 14, (0.0, 0.8)), (100, 142, 6, 12, (0.3, 0.75))]:
        sh, b = column(x, y, r, h, pal, rot=0.5, lean=lean)
        out.append(b)
    return svg(S, S, "".join(out))


def obsidian_ghost():
    cid = "og"
    out = [f'<defs>{clip_def(cid)}</defs>', f'<g clip-path="url(#{cid})">']
    out += circle_body("#2a2b30", "#0c0c0f", [])
    # matte charcoal wraps: angled bands
    for k in range(-3, 4):
        x = 80 + k * 22
        out.append(f'<path d="M {x - 40} 0 L {x - 22} 0 L {x + 40} 160 L {x + 22} 160 Z" fill="{"#34363d" if k % 2 else "#222327"}"/>')
    # a single jagged white seam down the back (left side)
    seam = [(44, 22), (38, 44), (46, 62), (36, 82), (45, 102), (38, 120), (44, 138)]
    out.append(f'<polyline points="{pts(seam)}" fill="none" stroke="#0c0c0f" stroke-width="7" stroke-linejoin="miter"/>')
    out.append(f'<polyline points="{pts(seam)}" fill="none" stroke="#f4f4f4" stroke-width="3" stroke-linejoin="miter"/>')
    out.append(readable_rim("#6a6d78"))
    out.append('</g>')
    return svg(S, S, "".join(out))


def aurora_knight():
    cid = "ak"
    out = [f'<defs>{clip_def(cid)}<radialGradient id="pearl" cx="40%" cy="38%" r="70%"><stop offset="0" stop-color="#ffffff"/><stop offset=".6" stop-color="#ece8f0"/><stop offset="1" stop-color="#c9c2d4"/></radialGradient></defs>',
           f'<g clip-path="url(#{cid})">']
    out += circle_body("url(#pearl)", "#5b536b", [])
    out.append('<path d="M 120 60 Q 132 80 120 100" fill="none" stroke="#b8afc6" stroke-width="5" stroke-linecap="round"/>')
    out.append(readable_rim("#ffffff"))
    out.append('</g>')
    # overlapping mint and rose glass plates folded like wings across both shoulders
    for side in (-1, 1):
        for k, col in enumerate(["#7fe3b2", "#f08aa8", "#7fe3b2", "#f08aa8"]):
            y0 = 80 + side * (42 + k * 6)
            x0 = 96 - k * 18
            plate = [(x0 + 16, 80 + side * 30), (x0 + 8, y0 + side * 8), (x0 - 18, y0 + side * 12), (x0 - 12, 80 + side * 28)]
            out.append(f'<polygon points="{pts(plate)}" fill="{col}" opacity=".82" stroke="#3b3448" stroke-width="2" stroke-linejoin="round"/>')
            out.append(f'<line x1="{f(plate[0][0])}" y1="{f(plate[0][1])}" x2="{f(plate[1][0])}" y2="{f(plate[1][1])}" stroke="#ffffff" stroke-width="1.6" opacity=".9"/>')
    return svg(S, S, "".join(out))


def loot_icon(base_svg_body, accent):
    """loadout/loot icon: the skin seen from above inside a rounded badge"""
    inner = base_svg_body.split(">", 1)[1].rsplit("</svg>", 1)[0]
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">'
        f'<rect x="4" y="4" width="120" height="120" rx="22" fill="#141824" stroke="{accent}" stroke-width="4"/>'
        f'<g transform="translate(10 10) scale(0.675)">{inner}</g></svg>\n'
    )


SKINS = {
    "prism-warden": (prism_warden, "#5ff0ff"),
    "amethyst-drifter": (amethyst_drifter, "#c9a2ff"),
    "obsidian-ghost": (obsidian_ghost, "#f4f4f4"),
    "aurora-knight": (aurora_knight, "#7fe3b2"),
}


def write_all(player_dir, loot_dir):
    written = []
    for name, (fn, accent) in SKINS.items():
        art = fn()
        with open(f"{player_dir}/player-base-{name}.svg", "w") as fh:
            fh.write(art)
        with open(f"{loot_dir}/loot-shirt-{name}.svg", "w") as fh:
            fh.write(loot_icon(art, accent))
        written.append(name)
    return written
