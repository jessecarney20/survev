"""
Finishes the big pictures rendered by keyart.py and saves them for the game
(client/public/img/ads/*.webp): the night sky behind them, haze between the trees, a glow round
everything that shines, and snow in the air.

    python3 client/art/prismfall3d/finish_keyart.py RENDER_DIR [names...] [--look DIR]
"""

import os
import sys

import numpy as np
from PIL import Image

from finish_lobby import blur, glow, load, over

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, "..", "..", "public", "img", "ads")
SIZE = (1600, 1000)

# top of the sky, just above the trees, the northern lights, and the haze (colour, how thick, from where)
LOOKS = {
    "dragon": dict(top=(0.03, 0.06, 0.20), low=(0.16, 0.26, 0.60), lights=(), haze=((0.17, 0.28, 0.62), 0.020, 26), snow=260),
    "snowcat": dict(top=(0.04, 0.05, 0.20), low=(0.20, 0.26, 0.60), lights=((0.40, (0.25, 0.95, 0.72), 0.5), (0.30, (0.60, 0.38, 1.0), 0.45)), haze=((0.24, 0.32, 0.66), 0.018, 18), snow=240),
    "husky": dict(top=(0.03, 0.05, 0.18), low=(0.17, 0.22, 0.52), lights=((0.30, (0.25, 0.95, 0.72), 0.45),), haze=((0.20, 0.27, 0.56), 0.016, 14), snow=200),
    "market": dict(top=(0.03, 0.04, 0.17), low=(0.18, 0.20, 0.50), lights=((0.28, (0.60, 0.38, 1.0), 0.45),), haze=((0.20, 0.25, 0.55), 0.016, 14), snow=200),
}


def sky(look, w, h, seed):
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    x = np.linspace(0, 1, w, dtype=np.float32)[None, :, None]
    top, low = np.array(look["top"], np.float32), np.array(look["low"], np.float32)
    a = np.repeat(top + (low - top) * np.clip(y / 0.6, 0, 1) ** 1.2, w, 1)
    for k, (at, colour, much) in enumerate(look["lights"]):
        line = at + 0.08 * np.sin(x * 5.5 + k * 2.4 + 0.6) + 0.025 * np.sin(x * 15 + k)
        t = (line - y) / 0.42
        rays = 0.78 + 0.22 * np.sin(x * 55 + 5 * np.sin(x * 9 + k))
        a = a + np.array(colour, np.float32) * np.where((t > 0) & (t < 1), (1 - t) ** 2 * np.minimum(1, t * 7), 0) * much * rays
    stars = np.zeros((h, w, 1), np.float32)
    dice = np.random.default_rng(seed)
    for _ in range(190):
        sx, sy = int(dice.uniform(0, w - 4)), int(dice.uniform(0, h * 0.55))
        size = int(dice.integers(1, 4))
        stars[sy : sy + size, sx : sx + size] = dice.uniform(0.3, 1)
    return np.clip(a + blur(stars, 1.0) + blur(stars, 5) * 1.5, 0, 1)


def flakes(a, count, seed):
    """snow in the air: many small ones far away, a few big soft ones close by"""
    h, w = a.shape[:2]
    dice = np.random.default_rng(seed)
    for size, share, light in ((1.1, 0.62, 0.75), (2.4, 0.28, 0.6), (6.5, 0.08, 0.34), (14, 0.02, 0.2)):
        layer = np.zeros((h, w, 1), np.float32)
        r = max(1, round(size * w / 1600))
        yy, xx = np.mgrid[-r : r + 1, -r : r + 1]
        dot = (np.clip(r + 0.5 - np.hypot(xx, yy), 0, 1) * 1.0)[..., None]
        for _ in range(int(count * share) + 1):
            x, y = int(dice.uniform(r, w - r - 1)), int(dice.uniform(r, h - r - 1))
            part = layer[y - r : y + r + 1, x - r : x + r + 1]
            np.maximum(part, dot * dice.uniform(0.4, 1), out=part)
        a = 1 - (1 - a) * (1 - blur(layer, r * 0.55) * light * np.array([0.92, 0.96, 1.0], np.float32))
    return a


def finish(folder, name):
    look = LOOKS[name]
    rgb, alpha = load(os.path.join(folder, f"key-{name}.png"))
    h, w = alpha.shape[:2]
    far = np.asarray(Image.open(os.path.join(folder, f"key-{name}-depth.png")).convert("RGB")).astype(np.float32)[..., :1] / 255
    # (0 at 8 units, 1 at 128)
    far = 8 + far * 120
    colour, thick, start = look["haze"]
    fog = (1 - np.exp(-np.clip(far - start, 0, None) * thick)) * 0.92
    rgb = rgb * (1 - fog) + np.array(colour, np.float32) * fog
    a = over(sky(look, w, h, 7), glow(rgb, alpha, h), alpha)
    # what shines, shines into the air as well
    a = 1 - (1 - a) * (1 - blur(np.clip(rgb - 0.6, 0, 1) * alpha, w / 36) * 0.55)
    a = flakes(a, look["snow"], 3)
    grey = a.mean(2, keepdims=True)
    a = np.clip(((grey + (a - grey) * 1.12) - 0.5) * 1.06 + 0.505, 0, 1)
    return Image.fromarray((a * 255 + 0.5).astype(np.uint8))


def main():
    args = sys.argv[1:]
    out = OUT
    if "--look" in args:
        i = args.index("--look")
        out = args[i + 1]
        del args[i : i + 2]
    os.makedirs(out, exist_ok=True)
    for name in args[1:] or list(LOOKS):
        if not os.path.exists(os.path.join(args[0], f"key-{name}.png")):
            continue
        im = finish(args[0], name)
        if out == OUT:
            im.resize(SIZE, Image.LANCZOS).save(os.path.join(out, f"{name}.webp"), quality=84, method=6)
        else:
            im.save(os.path.join(out, f"look-{name}.jpg"), quality=90)
        print(name, im.size)


if __name__ == "__main__":
    main()
