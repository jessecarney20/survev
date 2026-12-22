"""
Turns vehicles.py renders into game sprites (client/public/img/map/prismfall3d-sled-*.png):
halves them, scorches the snow round the wreck, and makes the sled's soft shadow.

    python3 client/art/prismfall3d/finish_vehicles.py RENDER_DIR
"""

import glob
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "map"))
SRC = sys.argv[1]
SHADOW_STRENGTH = 0.62


def half(img, by=2):
    return img.resize((img.width // by, img.height // by), Image.Resampling.LANCZOS, reducing_gap=3.0)


def save(img, name):
    img.save(os.path.join(OUT, f"prismfall3d-{name}.png"), optimize=True)
    print("wrote", name, img.size)


for path in sorted(glob.glob(os.path.join(SRC, "sled-red-*.png")) + glob.glob(os.path.join(SRC, "sled-turbo-*.png"))):
    save(half(Image.open(path).convert("RGBA")), os.path.splitext(os.path.basename(path))[0])

ski = os.path.join(SRC, "sled-ski.png")
if os.path.exists(ski):
    # rendered at twice the detail of everything else, for a thin thing
    save(half(Image.open(ski).convert("RGBA"), 4), "sled-ski")

first = os.path.join(SRC, "sled-red-00.png")
if os.path.exists(first) and os.path.exists(ski):
    # the shadow: the whole sled's outline with its skis, softened; the game moves it with the light
    body = Image.open(first).convert("RGBA").getchannel("A")
    ppu = body.width / 7.6
    s = Image.open(ski).convert("RGBA").getchannel("A")
    s = s.resize((round(3.4 * ppu), round(1.0 * ppu)), Image.Resampling.LANCZOS)
    for side in (-1, 1):
        x = body.width / 2 + 1.92 * ppu - s.width / 2
        y = body.height / 2 + side * 1.32 * ppu - s.height / 2
        body.paste(255, (round(x), round(y)), s)
    body = body.filter(ImageFilter.GaussianBlur(0.11 * ppu))
    body = half(body)
    out = Image.new("RGBA", body.size, (14, 22, 44, 0))
    out.putalpha(body.point(lambda a: int(a * SHADOW_STRENGTH)))
    save(out, "sled-shadow")

wreck = os.path.join(SRC, "sled-wreck.png")
if os.path.exists(wreck):
    img = Image.open(wreck).convert("RGBA")
    n = img.width
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    ppu = n / 7.6
    dx, dy = (xx - n / 2) / ppu - 0.4, (yy - n / 2) / ppu
    ang = np.arctan2(dy, dx)
    # a ragged ring of soot
    edge = 2.7 + 0.35 * np.sin(ang * 5 + 1) + 0.25 * np.sin(ang * 11 + 2) + 0.15 * np.sin(ang * 23)
    d = np.hypot(dx * 0.86, dy * 1.15)
    a = np.clip(1 - d / edge, 0, 1) ** 0.75 * 0.72
    soot = np.zeros((n, n, 4), np.uint8)
    soot[..., 0], soot[..., 1], soot[..., 2] = 26, 22, 24
    soot[..., 3] = (a * 255).astype(np.uint8)
    base = Image.fromarray(soot, "RGBA")
    base.alpha_composite(img)
    save(half(base), "sled-wreck")

deck = os.path.join(SRC, "sled-stop-0.png")
if os.path.exists(deck):
    img = Image.open(deck).convert("RGBA")
    shadow = Image.open(os.path.join(SRC, "sled-stop-shadow.png")).convert("RGBA")
    out = Image.new("RGBA", img.size, (14, 22, 44, 0))
    out.putalpha(shadow.getchannel("A").point(lambda v: int(v * SHADOW_STRENGTH)))
    out.alpha_composite(img)
    save(half(out), "sled-stop-0")
