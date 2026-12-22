"""
Turns dragon.py renders into game sprites (client/public/img/map/prismfall3d-dragon-*.png):
halves them, makes the glow pictures and the little dragon on the minimap, and prints how far
each wing picture reaches (WING_SPAN in client/src/iceDragon.ts). Also paints the ice it leaves
on the ground.

    python3 client/art/prismfall3d/finish_dragon.py RENDER_DIR
    python3 client/art/prismfall3d/finish_dragon.py frost        # only the ice
"""

import os
import sys

import numpy as np
from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "map"))
SRC = sys.argv[1]
#: pixels per unit of the renders, of the body and head in the game, of the wings, of the glows
RENDER, PPU, WING_PPU, GLOW_PPU = 48, 24, 20, 12
WING_FRAMES = 8


def load(name):
    return Image.open(os.path.join(SRC, f"dragon-{name}.png")).convert("RGBA")


def sized(img, ppu):
    # (premultiplied, so the edges do not pick up the colour of empty pixels)
    a = np.asarray(img).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    size = (round(img.width * ppu / RENDER), round(img.height * ppu / RENDER))
    planes = [Image.fromarray(a[..., k]).resize(size, Image.Resampling.LANCZOS) for k in range(4)]
    b = np.clip(np.stack([np.asarray(p) for p in planes], -1), 0, 1)
    b[..., :3] /= np.maximum(b[..., 3:], 1e-4)
    return Image.fromarray((np.clip(b, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def save(img, name):
    img.save(os.path.join(OUT, f"prismfall3d-dragon-{name}.png"), optimize=True)
    print("wrote", name, img.size)


def glow(name, soften):
    """only what shines, on nothing: drawn on top at night and while it breathes"""
    img = load(name).convert("RGB")
    a = np.asarray(img).astype(np.float32) / 255
    bright = np.clip((a.max(-1) - 0.16) / 0.6, 0, 1)
    out = np.zeros((*bright.shape, 4), np.float32)
    top = np.maximum(a.max(-1, keepdims=True), 1e-3)
    out[..., :3] = a / top
    out[..., 3] = bright
    img = Image.fromarray((out * 255).astype(np.uint8), "RGBA")
    wide = img.filter(ImageFilter.GaussianBlur(soften))
    mask = load(name.replace("-glow", "")).getchannel("A").filter(ImageFilter.GaussianBlur(soften))
    img = Image.alpha_composite(wide, img)
    img.putalpha(ImageChops.multiply(img.getchannel("A"), mask))
    return sized(img, GLOW_PPU)


def frost():
    """The ice its breath leaves: a glassy sheet, blue enough to see on snow, crystals growing out of it"""
    size, up = 176, 3  # 11 units across, 16 pixels a unit
    n = size * up
    unit = 16 * up
    rng = np.random.default_rng(23)

    def noise(cell, octaves=4):
        out = np.zeros((n, n), np.float32)
        loud = 1.0
        for _ in range(octaves):
            k = max(2, int(n / cell) + 2)
            grid = Image.fromarray(rng.random((k, k)).astype(np.float32))
            out += np.asarray(grid.resize((n, n), Image.Resampling.BICUBIC)) * loud
            cell, loud = cell / 2, loud * 0.5
        return (out - out.min()) / (out.max() - out.min())

    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    x, y = (x - n / 2 + 0.5) / unit, (y - n / 2 + 0.5) / unit
    r, turn = np.hypot(x, y), np.arctan2(y, x)

    # the sheet's outline: lobes, then teeth of ice all round
    lobes = sum(rng.uniform(0.08, 0.3) * np.sin(turn * k + rng.uniform(0, 6.3)) for k in (2, 3, 5, 7))
    sheet = 4.25 + lobes + (noise(1.1 * unit) - 0.5) * 0.7
    inside = np.clip((sheet - r) * 5, 0, 1)

    # crystals: needles that start at the edge and run outwards, with side branches
    needles = Image.new("L", (n, n), 0)
    draw = ImageDraw.Draw(needles)

    def spike(px, py, way, length, wide, depth):
        ex, ey = px + np.cos(way) * length, py + np.sin(way) * length
        a = way + np.pi / 2
        at = lambda u, v: ((u + n / 2 / unit) * unit, (v + n / 2 / unit) * unit)
        draw.polygon(
            [at(px + np.cos(a) * wide, py + np.sin(a) * wide), at(ex, ey), at(px - np.cos(a) * wide, py - np.sin(a) * wide)],
            fill=int(255 - 40 * depth),
        )
        if depth < 2:
            for t in np.arange(0.25, 0.9, 0.2 if depth == 0 else 0.34):
                for side in (-1, 1):
                    if rng.random() < 0.75:
                        spike(
                            px + (ex - px) * t, py + (ey - py) * t, way + side * rng.uniform(0.75, 1.1),
                            length * (1 - t) * rng.uniform(0.4, 0.7), wide * 0.6, depth + 1,
                        )

    for k in range(64):
        a = 2 * np.pi * (k + rng.uniform(-0.4, 0.4)) / 64
        start = 4.0 + float(np.interp(a % (2 * np.pi), np.linspace(0, 2 * np.pi, 9), rng.uniform(-0.2, 0.2, 9)))
        spike(np.cos(a) * start, np.sin(a) * start, a + rng.uniform(-0.3, 0.3), rng.uniform(0.45, 1.3), rng.uniform(0.05, 0.11), 0)
    needles = np.asarray(needles.filter(ImageFilter.GaussianBlur(0.35 * up))).astype(np.float32) / 255
    needles *= np.clip((5.35 - r) * 2.2, 0, 1)

    # cracks: a few that run from somewhere near the middle, and a pale twin beside each
    cracks = [Image.new("L", (n, n), 0), Image.new("L", (n, n), 0)]
    pens = [ImageDraw.Draw(c) for c in cracks]
    for k in range(11):
        a = 2 * np.pi * k / 11 + rng.uniform(-0.25, 0.25)
        px, py = rng.normal(0, 0.35, 2)
        wide = rng.uniform(0.055, 0.1)
        for step in range(int(rng.integers(5, 9))):
            a += rng.uniform(-0.5, 0.5)
            qx, qy = px + np.cos(a) * 0.62, py + np.sin(a) * 0.62
            for pen, off in ((pens[0], 0.0), (pens[1], 0.07)):
                pen.line(
                    [((px + off) * unit + n / 2, (py + off) * unit + n / 2), ((qx + off) * unit + n / 2, (qy + off) * unit + n / 2)],
                    fill=235, width=max(1, int(wide * unit)),
                )
            px, py = qx, qy
            wide *= 0.86
    dark, pale = (np.asarray(c.filter(ImageFilter.GaussianBlur(0.3 * up))).astype(np.float32) / 255 for c in cracks)

    mix = lambda a, b, t: a + (np.array(b, np.float32) / 255 - a) * t[..., None]
    deep = noise(1.6 * unit)
    rgb = np.ones((n, n, 3), np.float32) * (np.array([112, 186, 232], np.float32) / 255)
    rgb = mix(rgb, (70, 146, 212), np.clip(deep * 1.5 - 0.55, 0, 1) * 0.8)
    rgb = mix(rgb, (176, 226, 250), np.clip(noise(0.9 * unit) * 2.4 - 1.35, 0, 1) * 0.85)
    # long streaks of light across it: what makes it look slippery
    sweep = np.sin((x * 0.86 + y * 0.5) * 2.3 + noise(2.2 * unit) * 2.2)
    rgb = mix(rgb, (236, 251, 255), np.clip(sweep * 3.2 - 2.45, 0, 1) * 0.8)
    rgb = mix(rgb, (40, 104, 178), dark * 0.6)
    rgb = mix(rgb, (240, 252, 255), pale * (1 - dark) * 0.75)
    # frost over the rim, and a dark line under the edge so it stands out from the snow
    rim = np.clip(1 - np.abs(sheet - 0.28 - r) / 0.42, 0, 1)
    rgb = mix(rgb, (244, 253, 255), rim * 0.85)
    edge = np.clip(1 - np.abs(sheet - 0.02 - r) / 0.12, 0, 1)
    rgb = mix(rgb, (96, 158, 212), edge * 0.7)
    # the crystals outside: white with a blue shadow
    shade = np.asarray(Image.fromarray(needles).transform((n, n), Image.Transform.AFFINE, (1, 0, -0.05 * unit, 0, 1, -0.07 * unit)))
    out = 1 - inside
    rgb = mix(rgb, (118, 172, 220), np.clip(shade - needles, 0, 1) * out)
    rgb = mix(rgb, (246, 254, 255), needles * out)
    alpha = np.maximum(inside * 0.97, np.maximum(needles, shade * 0.75))
    img = Image.fromarray((np.dstack([np.clip(rgb, 0, 1), alpha]) * 255 + 0.5).astype(np.uint8), "RGBA")
    a = np.asarray(img).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    planes = [Image.fromarray(a[..., k]).resize((size, size), Image.Resampling.LANCZOS) for k in range(4)]
    b = np.clip(np.stack([np.asarray(p) for p in planes], -1), 0, 1)
    b[..., :3] /= np.maximum(b[..., 3:], 1e-4)
    save(Image.fromarray((np.clip(b, 0, 1) * 255 + 0.5).astype(np.uint8), "RGBA"), "frost")


frost()
if SRC == "frost":
    sys.exit()

save(sized(load("body"), PPU), "body")
save(sized(load("head"), PPU), "head")
save(glow("body-glow", 7), "body-glow")
save(glow("head-glow", 7), "head-glow")

spans = []
for k in range(WING_FRAMES):
    wing = load(f"wing-{k}")
    save(sized(wing, WING_PPU), f"wing-{k}")
    top = wing.getbbox()[1]
    # the shoulder is 21.5 units under the top edge of the picture
    spans.append(round(21.5 - top / RENDER, 2))
print("WING_SPAN =", spans)

# ------------------------------------------------------------------ the minimap's

P = RENDER
icon = Image.new("RGBA", (46 * P, 46 * P), (0, 0, 0, 0))


def put(img, x, y, flip=False):
    if flip:
        img = img.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    icon.alpha_composite(img, (int((23 + x) * P - img.width / 2), int((23 - y) * P - img.height / 2)))


wing = load("wing-1")
put(wing, 4.2 - 3.4, 1.1 + 10.3)
put(wing, 4.2 - 3.4, -(1.1 + 10.3), True)
put(load("body"), -3.6, 0)
head = load("head")
put(head.resize((round(head.width * 1.3), round(head.height * 1.3)), Image.Resampling.LANCZOS), 13.4, 0)
size = 176
small = sized(icon.rotate(90), size * RENDER / icon.width)
# a pale edge, so it stands out on any part of the map
edge = small.getchannel("A").filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(1.2))
rim = Image.new("RGBA", small.size, (240, 253, 255, 0))
rim.putalpha(edge)
save(Image.alpha_composite(rim, small), "icon")
