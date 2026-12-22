"""
Turns snowcat.py renders into game sprites (client/public/img/map/prismfall3d-cat-*.png):
halves them, scorches the snow round the wreck, and makes the soft shadows and the map icon.

    python3 client/art/prismfall3d/finish_snowcat.py RENDER_DIR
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
# rendered pixels to the unit (snowcat.py)
PPU = 64
BODY_CANVAS = 13.0


def half(img, by=2):
    return img.resize((img.width // by, img.height // by), Image.Resampling.LANCZOS, reducing_gap=3.0)


def save(img, name):
    img.save(os.path.join(OUT, f"prismfall3d-{name}.png"), optimize=True)
    print("wrote", name, img.size)


def load(name):
    path = os.path.join(SRC, f"{name}.png")
    return Image.open(path).convert("RGBA") if os.path.exists(path) else None


def shadow_of(img, name, blur):
    """its outline, softened; the game moves it with the light"""
    a = half(img.getchannel("A").filter(ImageFilter.GaussianBlur(blur * PPU)))
    out = Image.new("RGBA", a.size, (14, 22, 44, 0))
    out.putalpha(a.point(lambda v: int(v * SHADOW_STRENGTH)))
    save(out, name)


for path in sorted(glob.glob(os.path.join(SRC, "cat-body-*.png")) + glob.glob(os.path.join(SRC, "cat-turret-*.png"))):
    save(half(Image.open(path).convert("RGBA")), os.path.splitext(os.path.basename(path))[0])

body, turret = load("cat-body-00"), load("cat-turret-00")
if body:
    shadow_of(body, "cat-shadow", 0.16)
if turret:
    shadow_of(turret, "cat-turret-shadow", 0.09)

# the mark on the map: the machine from above, nose up, with a light rim to stand out on any ground
up, gun = load("cat-body-04"), load("cat-turret-04")
if up and gun:
    icon = up.copy()
    icon.alpha_composite(gun, ((up.width - gun.width) // 2, (up.height - gun.height) // 2 - round(0.8 * PPU)))
    icon = icon.crop(icon.getbbox())
    side = max(icon.size) + 40
    square = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    square.alpha_composite(icon, ((side - icon.width) // 2, (side - icon.height) // 2))
    square = square.resize((118, 118), Image.Resampling.LANCZOS, reducing_gap=3.0)
    out = Image.new("RGBA", (128, 128), (0, 0, 0, 0))
    out.alpha_composite(square, (5, 5))
    rim = out.getchannel("A").filter(ImageFilter.MaxFilter(9)).filter(ImageFilter.GaussianBlur(1.2))
    back = Image.new("RGBA", out.size, (255, 247, 226, 0))
    back.putalpha(rim)
    back.alpha_composite(out)
    save(back, "cat-icon")

ball = load("cat-ball")
if ball:
    # rendered at 96 pixels to the unit
    save(ball.resize((96, 96), Image.Resampling.LANCZOS, reducing_gap=3.0), "cat-ball")

cleat = load("cat-cleat")
if cleat:
    # rendered at twice the detail of everything else, for a small thing
    cleat = cleat.crop(cleat.getbbox())
    save(cleat.resize((cleat.width // 4, cleat.height // 4), Image.Resampling.LANCZOS, reducing_gap=3.0), "cat-cleat")

wreck = load("cat-wreck")
if wreck:
    n = wreck.width
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float32)
    dx, dy = (xx - n / 2) / PPU - 0.4, (yy - n / 2) / PPU
    ang = np.arctan2(dy, dx)
    # a ragged ring of soot
    edge = 5.6 + 0.6 * np.sin(ang * 5 + 1) + 0.4 * np.sin(ang * 11 + 2) + 0.25 * np.sin(ang * 23)
    d = np.hypot(dx * 0.92, dy * 1.12)
    a = np.clip(1 - d / edge, 0, 1) ** 0.75 * 0.74
    soot = np.zeros((n, n, 4), np.uint8)
    soot[..., 0], soot[..., 1], soot[..., 2] = 26, 22, 24
    soot[..., 3] = (a * 255).astype(np.uint8)
    base = Image.fromarray(soot, "RGBA")
    base.alpha_composite(wreck)
    save(half(base), "cat-wreck")

pad, pad_shadow = load("cat-pad-0"), load("cat-pad-shadow")
if pad and pad_shadow:
    out = Image.new("RGBA", pad.size, (14, 22, 44, 0))
    out.putalpha(pad_shadow.getchannel("A").point(lambda v: int(v * SHADOW_STRENGTH)))
    out.alpha_composite(pad)
    save(half(out), "cat-pad-0")


def crater():
    """What one of its snowballs leaves: a bowl in the snow, a thrown-up rim, streaks and lumps
    of snow all round. A height map, lit from the top-left like everything on the island."""
    ppu, side = 32, 384
    rng = np.random.default_rng(20261222)
    yy, xx = np.mgrid[0:side, 0:side].astype(np.float64)
    x, y = (xx - side / 2) / ppu, (yy - side / 2) / ppu
    r, a = np.hypot(x, y), np.arctan2(y, x)

    def around(waves, strength):
        """an uneven line all the way round"""
        return sum(strength / n**0.6 * np.sin(n * a + rng.uniform(0, 6.3)) for n in waves)

    def lumps(size):
        n = rng.standard_normal((side, side))
        soft = np.fft.irfft2(
            np.fft.rfft2(n)
            * np.exp(-((np.fft.rfftfreq(side)[None, :] ** 2 + np.fft.fftfreq(side)[:, None] ** 2) * (size * ppu * 2) ** 2)),
            s=(side, side),
        )
        return soft / soft.std()

    edge = 2.0 + around((2, 3, 5, 7), 0.13)
    rim = np.exp(-(((r - edge) / 0.42) ** 2)) * (0.3 + 0.07 * around((3, 4, 9, 13), 1.0))
    bowl = -0.5 / (1 + np.exp((r - edge + 0.55) / 0.16)) * (1 - 0.35 * np.exp(-((r / 0.8) ** 2)))
    # thrown outward: long streaks, thinner the further they get
    streaks = np.clip(around((9, 14, 17, 23, 31), 0.75), 0, None) ** 1.5
    thrown = 0.13 * streaks * np.exp(-np.clip(r - edge, 0, None) / 0.95) * (r > edge)
    h = rim + bowl + thrown + 0.018 * lumps(0.11) * np.exp(-((r / 3.2) ** 4)) + 0.02 * lumps(0.3) * np.exp(-((r / 3.0) ** 4))
    # and lumps that came down on their own
    for _ in range(46):
        d, w = 2.3 + abs(rng.normal(0, 1.25)), rng.uniform(0, 6.3)
        size = rng.uniform(0.07, 0.21)
        near = 1 - np.hypot(x - d * np.cos(w), y - d * np.sin(w)) / size
        h = np.where(near > 0, np.maximum(h, np.sqrt(np.clip(near, 0, 1)) * size * 0.9), h)

    gy, gx = np.gradient(h * ppu)
    n = np.stack([-gx, -gy, np.ones_like(gx) * 1.25])
    n /= np.sqrt((n**2).sum(0))
    sun = np.array([-0.5, -0.55, 0.67])
    lit = np.tensordot(sun / np.linalg.norm(sun), n, 1)
    flat = sun[2] / np.linalg.norm(sun)
    # darker than flat ground: blue shade; brighter: white
    t = np.clip((lit - flat) / flat, -1, 0.5)
    shade = np.array([112.0, 142.0, 196.0])[:, None, None]
    snow = np.array([226.0, 236.0, 249.0])[:, None, None]
    colour = np.where(t < 0, snow + (shade - snow) * np.clip(-t * 1.25, 0, 1), snow + (255 - snow) * np.clip(t * 4, 0, 1))
    # the ice under the snow shows at the bottom
    deep = np.clip(-bowl / 0.5, 0, 1)[None]
    colour = colour * (1 - deep * np.array([0.27, 0.16, 0.05])[:, None, None])
    alpha = np.clip(np.abs(h) / 0.035, 0, 1) * np.clip((5.4 - r) / 1.6, 0, 1)
    alpha = np.asarray(Image.fromarray((alpha * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(0.7)), np.float64)
    out = np.concatenate([colour, alpha[None]]).clip(0, 255).astype(np.uint8)
    save(Image.fromarray(np.moveaxis(out, 0, -1), "RGBA"), "cat-crater")


crater()
