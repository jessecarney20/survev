"""
Finishes the Ice Wall (icewall.py):

- client/public/img/map/prismfall3d-ice-wall-<k>-crack-<1|2>.png   cracks laid over a block that
  has been shot at, a few and then many, cut to the shape of its top
- client/public/img/loot/loot-throwable-ice-wall.png   the core's loot icon, 128 x 128
- client/public/img/proj/proj-ice-wall-01.png          the core from above, 80 x 80

    python3 client/art/prismfall3d/finish_icewall.py CORE_RENDER_DIR
"""

import math
import os
import random
import sys

from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img"))
PPU = 32
BIG = 4  # drawn this much larger, for smooth lines


def crack(rng, start, angle, length, width, lines):
    """One crack: straight pieces with hard corners, thinning out, sometimes forking."""
    x, y = start
    steps = 4
    for i in range(steps):
        way = angle + rng.uniform(-0.42, 0.42)
        step = length / steps * rng.uniform(0.7, 1.3)
        nx, ny = x + math.cos(way) * step, y + math.sin(way) * step
        lines.append(((x, y), (nx, ny), max(1.2, width * (1 - i / (steps + 0.6)))))
        if width > 4 and i < steps - 1 and rng.random() < 0.42:
            crack(rng, (nx, ny), angle + rng.choice((-1, 1)) * rng.uniform(0.55, 0.95), length * 0.45, width * 0.55, lines)
        x, y = nx, ny


def cracks(k, level):
    """Cracks for block k: 1 a few of them from one hit, 2 the whole block crazed."""
    top = Image.open(os.path.join(IMG, "map", f"prismfall3d-ice-wall-{k}-1.png")).convert("RGBA")
    mid = top.width // 2
    half = 2 * PPU
    shape = top.crop((mid - half, mid - half, mid + half, mid + half)).getchannel("A")
    size = shape.width * BIG
    rng = random.Random(f"cracks:{k}")
    lines = []
    centres = [(rng.uniform(-0.3, 0.3), rng.uniform(-0.3, 0.3))]
    if level == 2:
        centres += [(0.55, -0.4), (-0.5, 0.5)]
    for n, (cx, cy) in enumerate(centres):
        at = (size / 2 + cx * PPU * BIG, size / 2 + cy * PPU * BIG)
        rays = 7 if n == 0 else 5
        turn = rng.uniform(0, math.tau)
        for i in range(rays):
            crack(rng, at, turn + i * math.tau / rays + rng.uniform(-0.3, 0.3), rng.uniform(1.0, 1.7) * PPU * BIG, 7.5 if n == 0 else 5.5, lines)
    out = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    # each crack has a dark side and a bright one, so it looks cut into the ice
    for colour, off, grow in (((10, 58, 104, 235), 3, 1.5), ((255, 255, 255, 255), 0, 0)):
        layer = Image.new("RGBA", (size, size), (*colour[:3], 0))
        d = ImageDraw.Draw(layer)
        for a, b, w in lines:
            d.line((a[0] + off, a[1] + off, b[0] + off, b[1] + off), fill=colour, width=int(round(w + grow)))
            r = (w + grow) / 2
            d.ellipse((b[0] + off - r, b[1] + off - r, b[0] + off + r, b[1] + off + r), fill=colour)
        out.alpha_composite(layer)
    if level == 2:
        # shattered through: the ice goes milky round the hits
        milk = Image.new("L", (size, size), 0)
        d = ImageDraw.Draw(milk)
        for cx, cy in centres:
            x, y = size / 2 + cx * PPU * BIG, size / 2 + cy * PPU * BIG
            r = 0.42 * PPU * BIG
            d.ellipse((x - r, y - r, x + r, y + r), fill=150)
        milk = milk.filter(ImageFilter.GaussianBlur(14 * BIG / 2))
        white = Image.new("RGBA", (size, size), (236, 249, 255, 0))
        white.putalpha(milk)
        white.alpha_composite(out)
        out = white
    out = out.resize(shape.size, Image.Resampling.LANCZOS)
    out.putalpha(ImageChops.multiply(out.getchannel("A"), shape))
    out.save(os.path.join(IMG, "map", f"prismfall3d-ice-wall-{k}-crack-{level}.png"), optimize=True)


for k in (1, 2, 3):
    for level in (1, 2):
        cracks(k, level)

src = sys.argv[1]
loot = Image.open(os.path.join(src, "core-loot.png")).convert("RGBA")
loot.resize((128, 128), Image.Resampling.LANCZOS).save(os.path.join(IMG, "loot", "loot-throwable-ice-wall.png"), optimize=True)
top = Image.open(os.path.join(src, "core-top.png")).convert("RGBA")
top.resize((80, 80), Image.Resampling.LANCZOS).save(os.path.join(IMG, "proj", "proj-ice-wall-01.png"), optimize=True)
print("finished the Ice Wall")
