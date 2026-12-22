"""
Paints the knitted rug of the Loadout screen's camp (camp.py): rings of Nordic motifs in
cream on red, stitch by stitch, and its height picture for the wool.

    python3 client/art/prismfall3d/camp_rug.py OUT.png        (also writes OUT-h.png)
"""

import sys

import numpy as np
from PIL import Image


def paint(path):
    n = 1600
    yy, xx = np.mgrid[0:n, 0:n]
    x = (xx - n / 2 + 0.5) / (n / 2)
    y = (n / 2 - yy - 0.5) / (n / 2)
    r = np.hypot(x, y)
    a = np.arctan2(y, x) / (2 * np.pi) + 0.5

    def col(name):
        h = {"red": "#b3263e", "deep": "#8a1a30", "cream": "#f3e9d6", "green": "#2e5b48", "gold": "#dcb25c"}[name]
        return np.array([int(h[i : i + 2], 16) / 255 for i in (1, 3, 5)])

    img = np.empty((n, n, 3))
    img[:] = col("red")

    def ring(r0, r1, color):
        img[(r >= r0) & (r < r1)] = col(color)

    def motif(r0, r1, count, fn, color, turn=0.0):
        """fn(u, v): u -1..1 round the ring, v -1..1 outwards"""
        u = (((a + turn) * count) % 1.0) * 2 - 1
        v = (r - r0) / (r1 - r0) * 2 - 1
        m = (np.abs(v) <= 1) & fn(u, v)
        img[m] = col(color)

    # from the outside in
    ring(0.93, 1.01, "cream")
    motif(0.935, 0.985, 72, lambda u, v: np.abs(u) + np.abs(v) < 0.75, "deep")
    ring(0.905, 0.93, "deep")
    # pines
    motif(0.70, 0.89, 16, lambda u, v: ((np.abs(u) < 0.62 * (1 - ((v + 0.65) % 0.55) / 0.55) * (1.02 - (v + 1) * 0.32)) & (v > -0.65) & (v < 0.95)) | ((np.abs(u) < 0.09) & (v <= -0.65)), "cream")
    motif(0.70, 0.89, 16, lambda u, v: np.abs(u) + np.abs(v * 0.8) < 0.24, "gold", turn=0.5 / 16)
    ring(0.665, 0.685, "cream")
    ring(0.625, 0.665, "green")
    motif(0.625, 0.665, 60, lambda u, v: np.abs(u) < 0.5, "cream")
    ring(0.605, 0.625, "cream")
    # zigzag
    motif(0.50, 0.59, 26, lambda u, v: np.abs(v - (1 - 2 * np.abs(u)) * 0.62) < 0.34, "cream")
    ring(0.465, 0.485, "cream")
    ring(0.0, 0.465, "deep")

    # the big snowflake in the middle
    s = np.zeros((n, n), bool)
    for k in range(6):
        t = k * np.pi / 3 + np.pi / 6
        u = x * np.cos(t) + y * np.sin(t)
        v = -x * np.sin(t) + y * np.cos(t)
        s |= (u > 0) & (u < 0.41) & (np.abs(v) < 0.017)
        for at, long in ((0.17, 0.085), (0.27, 0.105), (0.355, 0.06)):
            q = u - at
            s |= (np.abs(np.abs(v) - q) < 0.021) & (q > 0) & (q < long)
    s |= r < 0.05
    img[s] = col("cream")

    # stitches: little v shapes in rows that run round the rug
    rows = 58
    row = r * rows
    rr = np.floor(row)
    round_ = np.maximum(6, np.round(rr * 2 * np.pi * 0.92))
    sx = (a * round_) % 1.0
    sy = row - rr
    v = np.abs(sx - 0.5) * 2
    stitch = np.cos((sy - v * 0.55) * 2 * np.pi) * 0.5 + 0.5
    gap = np.clip(1 - np.abs(sx - 0.0) * 14, 0, 1) + np.clip(1 - np.abs(sx - 1.0) * 14, 0, 1)
    height = np.clip(0.25 + 0.75 * stitch - 0.6 * gap, 0, 1)
    img *= (0.72 + 0.34 * height)[..., None]
    rng = np.random.default_rng(4)
    img *= 1 + 0.05 * (rng.random((n, n, 1)) - 0.5)
    Image.fromarray((np.clip(img, 0, 1) * 255).astype(np.uint8)).save(path)
    Image.fromarray((height * 255).astype(np.uint8)).save(path.replace(".png", "-h.png"))


if __name__ == "__main__":
    paint(sys.argv[1])
