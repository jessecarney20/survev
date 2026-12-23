"""
Puts the scenes rendered by map_cards.py under their own night skies and saves them as the
pictures people pick a map by on the start screen (client/public/img/lobby/map-*.webp).

    python3 client/art/prismfall3d/finish_map_cards.py RENDER_DIR
"""

import os
import sys

import numpy as np

from finish_lobby import blur, glow, load, over, save

# twice the size of a card on a sharp screen
WIDTH = 480

# top of the sky, just above the trees, the light on the horizon
SKIES = {
    "prismfall": ((0.05, 0.03, 0.20), (0.26, 0.20, 0.62), (0.55, 0.35, 0.95)),
    "holiday": ((0.03, 0.06, 0.20), (0.16, 0.28, 0.58), (0.98, 0.62, 0.38)),
    "northpole": ((0.02, 0.09, 0.20), (0.10, 0.40, 0.56), (0.45, 0.90, 0.95)),
}


def sky(name, w, h):
    top, low, horizon = (np.array(c, np.float32) for c in SKIES[name])
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    x = np.linspace(0, 1, w, dtype=np.float32)[None, :, None]
    a = np.repeat(top + (low - top) * np.clip(y / 0.7, 0, 1) ** 1.2, w, 1)
    a = a + horizon * np.exp(-(((y - 0.78) / 0.2) ** 2)) * 0.35
    if name != "holiday":
        # the northern lights: curtains that end sharply below and fade upwards
        bands = {
            "prismfall": ((0.36, (0.25, 0.95, 0.72), 0.5), (0.52, (0.72, 0.38, 1.00), 0.55)),
            "northpole": ((0.44, (0.30, 0.98, 0.80), 0.42),),
        }[name]
        for k, (at, colour, much) in enumerate(bands):
            line = at + 0.07 * np.sin(x * 6.5 + k * 2.4 + 0.6) + 0.025 * np.sin(x * 17 + k)
            t = (line - y) / 0.36
            rays = 0.78 + 0.22 * np.sin(x * 60 + 5 * np.sin(x * 11 + k))
            a = a + np.array(colour, np.float32) * np.where((t > 0) & (t < 1), (1 - t) ** 2 * np.minimum(1, t * 9), 0) * much * rays
    stars = np.zeros((h, w, 1), np.float32)
    dice = np.random.default_rng({"prismfall": 5, "holiday": 11, "northpole": 8}[name])
    for _ in range({"prismfall": 70, "holiday": 130, "northpole": 90}[name]):
        sx, sy = int(dice.uniform(0, w - 4)), int(dice.uniform(0, h * 0.6))
        size = int(dice.integers(2, 5))
        stars[sy:sy + size, sx:sx + size] = dice.uniform(0.35, 1)
    a = a + blur(stars, 1.2) + blur(stars, 6) * 1.5
    return np.clip(a, 0, 1)


def main():
    for name in SKIES:
        scene = os.path.join(sys.argv[1], f"card-{name}.png")
        if not os.path.exists(scene):
            continue
        rgb, alpha = load(scene)
        h, w = alpha.shape[:2]
        a = over(sky(name, w, h), glow(rgb, alpha, w), alpha)
        # what shines, shines into the sky as well
        a = 1 - (1 - a) * (1 - blur(np.clip(rgb - 0.55, 0, 1) * alpha, w / 40) * 0.5)
        # (cards are small: a little more colour and contrast than a big picture would want)
        grey = a.mean(2, keepdims=True)
        a = grey + (a - grey) * 1.14
        a = np.clip((a - 0.5) * 1.07 + 0.51, 0, 1)
        save(f"map-{name}.webp", a, np.ones_like(alpha), WIDTH / w, quality=84)


if __name__ == "__main__":
    main()
