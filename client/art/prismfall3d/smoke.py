"""
The smoke of a smoke grenade: billowing clouds seen from straight above, lit like the map.

Each cloud is a pile of some hundred lumps with smaller ones growing out of them, filled into
a block of small cells. The sun is followed through the cells from the top left, so that every
lump shades the next, and the sky lights what the sun does not reach. No Blender needed.

    python3 client/art/prismfall3d/smoke.py [OUT_DIR] [--preview]

writes prismfall3d-smoke-0 … 3.png and prismfall3d-smoke-shadow.png into client/public/img/map
(or OUT_DIR). The game draws a cloud so that 1 here lies on the radius within which the server
hides people (client/src/objects/smoke.ts): it lets nothing through almost up to there.
"""

import math
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
PREVIEW = "--preview" in sys.argv
ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
OUT = ARGS[0] if ARGS else os.path.join(HERE, "../../public/img/map")

PIXELS = 320
CELLS = 160 if PREVIEW else 320
# the picture shows 2.5 x 2.5, the cloud reaches out to about 1.1
SPAN = 2.5
STEP = SPAN / CELLS
HEIGHT = 1.35
LAYERS = int(HEIGHT / STEP)
SUN = np.array([-0.473, 0.473, 0.743])

axis = (np.arange(CELLS) + 0.5) * STEP - SPAN / 2
rise = (np.arange(LAYERS) + 0.5) * STEP


def pile(rng):
    """the billows of one cloud, large to small: x, y, z, radius"""
    lumps = [(0.0, 0.0, 0.05, 0.74)]
    # a ring that gives it its round outline, then a second storey, then a crown
    for count, out, z, size in ((11, 0.74, 0.13, 0.33), (5, 0.42, 0.36, 0.39), (2, 0.16, 0.52, 0.4)):
        turn = rng.uniform(0, math.tau)
        for i in range(count):
            a = turn + (i + rng.uniform(-0.28, 0.28)) / count * math.tau
            r = out * rng.uniform(0.94, 1.07)
            lumps.append((math.cos(a) * r, math.sin(a) * r, z * rng.uniform(0.7, 1.25), size * rng.uniform(0.74, 1.16)))
    # and a few smaller ones swell out of each of them
    for x, y, z, r in lumps[1:]:
        for _ in range(rng.integers(1, 5)):
            d = rng.normal(size=3)
            d[2] = abs(d[2]) * 1.2
            d /= np.linalg.norm(d)
            s = r * rng.uniform(0.26, 0.42) if rng.random() < 0.4 else r * rng.uniform(0.5, 0.78)
            lumps.append((x + d[0] * r * 0.7, y + d[1] * r * 0.7, z + d[2] * r * 0.66, s))
    return lumps


def fill(rng):
    """how thick the smoke is in every cell (up, down the picture, across)"""
    depth = np.full((LAYERS, CELLS, CELLS), -1.0, np.float32)
    for x, y, z, r in pile(rng):
        if math.hypot(x, y) + r > SPAN / 2 - 0.12:
            r = SPAN / 2 - 0.12 - math.hypot(x, y)
        if r <= 0.02:
            continue
        lo = [max(0, int((c - r - 0.12 + o) / STEP)) for c, o in ((x, SPAN / 2), (y, SPAN / 2), (z, 0))]
        hi = [int((c + r + 0.12 + o) / STEP) + 1 for c, o in ((x, SPAN / 2), (y, SPAN / 2), (z, 0))]
        X, Y, Z = axis[lo[0] : hi[0]], axis[lo[1] : hi[1]], rise[lo[2] : hi[2]]
        if not (len(X) and len(Y) and len(Z)):
            continue
        # (a little flat, like everything that sinks to the ground)
        d2 = (X[None, None] - x) ** 2 + (Y[None, :, None] - y) ** 2 + ((Z[:, None, None] - z) * 1.12) ** 2
        part = depth[lo[2] : hi[2], lo[1] : hi[1], lo[0] : hi[0]]
        np.maximum(part, (r - np.sqrt(d2)).astype(np.float32), out=part)
    depth += 0.075 * waves(rng)
    soft = 0.22
    t = np.clip((depth + 0.045) / soft, 0, 1)
    return t * t * (3 - 2 * t)


def waves(rng):
    """small random bumps, from the sum of a few dozen waves in all directions"""
    z, y, x = rise[:, None, None], axis[None, :, None], axis[None, None]
    out = np.zeros((LAYERS, CELLS, CELLS), np.float32)
    for _ in range(18):
        d = rng.normal(size=3)
        d *= rng.uniform(4, 17) / np.linalg.norm(d)
        out += np.sin(x * d[0] + y * d[1] + z * d[2] + rng.uniform(0, math.tau)).astype(np.float32) / 6
    return out


def shift(a, dx, dy):
    """moves a layer by parts of a cell"""
    for d, ax in ((dx, 1), (dy, 0)):
        n = math.floor(d)
        f = d - n
        a = np.roll(a, n, ax) * (1 - f) + np.roll(a, n + 1, ax) * f
    return a


def box(a, r):
    """blurred"""
    r = max(1, int(r))
    for ax in (0, 1):
        for _ in range(2):
            c = np.cumsum(np.pad(a, [(r + 1, r) if i == ax else (0, 0) for i in (0, 1)], mode="edge"), axis=ax)
            n = a.shape[ax]
            a = (np.take(c, np.arange(2 * r + 1, n + 2 * r + 1), ax) - np.take(c, np.arange(0, n), ax)) / (2 * r + 1)
    return a


def cloud(seed):
    rng = np.random.default_rng(seed)
    dense = fill(rng)
    thick = 17.0 * STEP
    # from the top down: how much smoke the sun and the sky have come through already
    sun = np.zeros((CELLS, CELLS), np.float32)
    sky = np.zeros_like(sun)
    seen = np.ones_like(sun)
    rgb = np.zeros((CELLS, CELLS, 3), np.float32)
    lit, shade, deep = (np.array(c, np.float32) for c in ((1.0, 0.992, 0.975), (0.70, 0.765, 0.87), (0.34, 0.39, 0.5)))
    per = thick / SUN[2]
    for k in range(LAYERS - 1, -1, -1):
        d = dense[k]
        # the light comes from the top left (the rows run up here), so its shade moves on to the right and down
        sun = shift(sun, -SUN[0] / SUN[2], -SUN[1] / SUN[2]) + d * per * 0.5
        # (it scatters: some of it gets a good deal deeper than straight through)
        bright = 0.62 * np.exp(-sun * 0.62) + 0.38 * np.exp(-sun * 0.13)
        sun += d * per * 0.5
        sky = sky + d * thick
        if k % 4 == 0:
            sky = 0.6 * sky + 0.4 * box(sky, 0.05 / STEP)
        air = np.exp(-sky * 0.055)
        color = bright[..., None] * lit * 0.95 + (air * (1 - 0.72 * bright))[..., None] * shade * 0.7 + (1 - air)[..., None] * deep * 0.42
        gone = 1 - np.exp(-d * thick)
        rgb += (seen * gone)[..., None] * color
        seen = seen * (1 - gone)
    alpha = 1 - seen
    rgb = rgb / np.maximum(alpha, 1e-4)[..., None]
    # the rows run down in a picture
    return rgb[::-1], alpha[::-1]


def save(name, rgb, alpha, size):
    px = np.dstack([np.clip(rgb, 0, 1), np.clip(alpha, 0, 1)[..., None]])
    im = Image.fromarray((px * 255 + 0.5).astype(np.uint8), "RGBA")
    if im.width != size:
        im = im.resize((size, size), Image.Resampling.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    im.save(os.path.join(OUT, f"prismfall3d-{name}.png"), optimize=True)
    print("wrote", name, im.size)


def main():
    outline = 0
    for i in range(4):
        rgb, alpha = cloud(40 + i)
        save(f"smoke-{i}", rgb, alpha, PIXELS)
        outline = outline + alpha / 4
        # how far out it hides everything
        y, x = np.mgrid[: alpha.shape[0], : alpha.shape[1]]
        r = np.hypot(x + 0.5 - CELLS / 2, y + 0.5 - CELLS / 2) * STEP
        ring = [float(alpha[(r > q - 0.03) & (r < q + 0.03)].mean()) for q in (0.5, 0.8, 0.9, 1.0, 1.1, 1.2)]
        print("  hides at 0.5 0.8 0.9 1.0 1.1 1.2:", " ".join(f"{q:.2f}" for q in ring))
    soft = box(outline, 0.1 / STEP)
    save("smoke-shadow", np.zeros((CELLS, CELLS, 3)) + np.array([0.09, 0.13, 0.26]), soft, 80)


if __name__ == "__main__":
    main()
