"""
Cloth, scales, camouflage: the patterns on the characters' clothes, as small tiles that repeat.

    python3 client/art/prismfall3d/people_patterns.py

Each tile is three numbers for every point: how much of the material's second colour is there (red),
how much of its third (green), and how light or dark it is (blue, 128 is neither). The names, in
order, go to client/src/people/patterns.json.
"""

import json
import math
import os
from multiprocessing import Pool

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.join(HERE, "../../..")
N = 128
BIG = 4  # drawn this much bigger, then shrunk
S = N * BIG
V, U = np.meshgrid((np.arange(S) + 0.5) / S, (np.arange(S) + 0.5) / S, indexing="ij")
PATTERNS = {}


def pattern(f):
    PATTERNS[f.__name__] = f
    return f


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def noise(freq, seed, octaves=3):
    """Soft clouds that repeat with the tile, 0 to 1."""
    rnd = np.random.default_rng(seed)
    out, amp, total = np.zeros((S, S)), 1.0, 0.0
    for o in range(octaves):
        f = freq * 2**o
        grid = rnd.random((f, f))
        x, y = U * f, V * f
        i, j = np.floor(x).astype(int), np.floor(y).astype(int)
        a, b = x - i, y - j
        a, b = a * a * (3 - 2 * a), b * b * (3 - 2 * b)
        g = lambda p, q: grid[q % f, p % f]
        out += amp * ((g(i, j) * (1 - a) + g(i + 1, j) * a) * (1 - b) + (g(i, j + 1) * (1 - a) + g(i + 1, j + 1) * a) * b)
        total += amp
        amp *= 0.5
    return out / total


def cells(count, seed, jitter=0.9):
    """The nearest and the second nearest of scattered points (repeating), and which one it is."""
    rnd = np.random.default_rng(seed)
    side = int(round(math.sqrt(count)))
    pts = [((i + 0.5 + (rnd.random() - 0.5) * jitter) / side, (j + 0.5 + (rnd.random() - 0.5) * jitter) / side) for i in range(side) for j in range(side)]
    d1, d2, who = np.full((S, S), 9.0), np.full((S, S), 9.0), np.zeros((S, S), int)
    for k, (px, py) in enumerate(pts):
        dx, dy = np.abs(U - px), np.abs(V - py)
        d = np.hypot(np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy))
        nearer = d < d1
        d2 = np.where(nearer, d1, np.minimum(d2, d))
        who = np.where(nearer, k, who)
        d1 = np.where(nearer, d, d1)
    return d1, d2, who


Z = np.zeros((S, S))
H = np.full((S, S), 0.5)


@pattern
def weave():
    t = np.sin((U + V) * math.tau * 16) * 0.5 + 0.5
    return Z, Z, 0.46 + 0.06 * t + 0.05 * (noise(16, 1) - 0.5)


@pattern
def knit():
    """Stitches: little V's in columns."""
    n = 8
    x, y = (U * n) % 1, V * n
    lean = np.abs(x - 0.5) * 2
    t = (y + lean * 0.75) % 1
    stitch = np.sin(np.clip(t, 0, 1) * math.pi) ** 0.6 * (0.55 + 0.45 * np.sin(lean * math.pi) ** 0.5)
    return Z, Z, 0.26 + 0.32 * stitch


@pattern
def wool():
    """Fleece: small curls, close together, each wound up like a snail."""
    rnd = np.random.default_rng(81)
    side = 8
    best, tone, wound = np.full((S, S), 9.0), np.zeros((S, S)), np.zeros((S, S))
    for i in range(side):
        for j in range(side):
            px, py = (i + 0.5 + rnd.uniform(-0.3, 0.3)) / side, (j + 0.5 + rnd.uniform(-0.3, 0.3)) / side
            dx, dy = (U - px + 0.5) % 1 - 0.5, (V - py + 0.5) % 1 - 0.5
            d = np.hypot(dx, dy) * side * rnd.uniform(0.9, 1.15)
            nearer = d < best
            wind = np.sin(np.arctan2(dy, dx) * rnd.choice((-1, 1)) + d * 9 + rnd.uniform(0, 6)) * 0.5 + 0.5
            best = np.where(nearer, d, best)
            wound = np.where(nearer, wind, wound)
            tone = np.where(nearer, rnd.random(), tone)
    ball = np.sqrt(np.clip(1 - (best / 0.9) ** 2, 0, 1))
    return Z, Z, 0.40 + 0.17 * ball + 0.035 * wound * ball + 0.03 * tone


@pattern
def strands():
    """Hair: fine lines along it."""
    t = np.sin(U * math.tau * 5 + 2.2 * noise(4, 91, 2)) * 0.5 + 0.5
    fine = np.sin(U * math.tau * 12 + 5 * noise(4, 92, 2)) * 0.5 + 0.5
    return Z, Z, 0.41 + 0.12 * t**0.7 + 0.04 * fine


@pattern
def plaid():
    a, b = (U < 0.5) * 1.0, (V < 0.5) * 1.0
    line = np.maximum(np.abs(U - 0.75) < 0.035, np.abs(V - 0.75) < 0.035) * 1.0
    return (a + b) * 0.5, line, H + 0.03 * np.sin((U + V) * math.tau * 24)


@pattern
def camo():
    a, b = noise(4, 3, 2), noise(4, 8, 2)
    return step(0.53, 0.55, a), step(0.58, 0.6, b), H + 0.03 * (noise(12, 5) - 0.5)


@pattern
def stripes():
    """Rings round a sleeve."""
    return (V < 0.5) * 1.0, Z, H


@pattern
def lines():
    """Lines along a sleeve."""
    return (U < 0.5) * 1.0, Z, H


@pattern
def dots():
    d = np.minimum(np.hypot(U - 0.25, V - 0.25), np.hypot(U - 0.75, V - 0.75))
    return step(0.135, 0.115, d), Z, H


@pattern
def scales():
    """Rows of round scales, each over the two below it."""
    n = 6
    got_r, got_b = np.zeros((S, S)), np.full((S, S), 0.2)
    for row in range(-1, 2 * n + 2):
        shift = 0.5 * (row % 2)
        x = (U * n - shift) % 1 - 0.5
        y = V * 2 * n - row
        d = np.hypot(x * 2, y / 1.35)
        inside = (d < 1) & (y > -0.05)
        inside |= (np.abs(x) < 0.5) & (y <= 0.05) & (y > -1)
        shade = 0.60 - 0.34 * np.clip(d, 0, 1) ** 4
        got_b = np.where(inside, shade, got_b)
        got_r = np.where(inside, np.clip(d, 0, 1) ** 3, got_r)
    return got_r, Z, got_b


@pattern
def quilt():
    a, b = np.abs(((U + V) * 2) % 1 - 0.5) * 2, np.abs(((U - V) * 2) % 1 - 0.5) * 2
    seam = np.minimum(1 - a, 1 - b)
    return step(0.10, 0.04, seam), Z, 0.30 + 0.26 * np.clip(seam * 2.2, 0, 1) ** 0.5


def bitmap(rows, colour2="#", colour3="o"):
    g = np.array([[{colour2: 1, colour3: 2}.get(c, 0) for c in r] for r in rows])
    h, w = g.shape
    got = g[(V * h).astype(int) % h, (U * w).astype(int) % w]
    return (got == 1) * 1.0, (got == 2) * 1.0


@pattern
def nordic():
    """Snowflakes, firs and zigzags, knitted."""
    rows = [
        "................",
        "#...#...#...#...",
        ".#.#.#.#.#.#.#.#",
        "..#...#...#...#.",
        "................",
        "oooooooooooooooo",
        "................",
        "...#........o...",
        "#..#..#....ooo..",
        ".#.#.#......o...",
        "..###......ooo..",
        "#######...ooooo.",
        "..###......ooo..",
        ".#.#.#...ooooooo",
        "#..#..#.....o...",
        "...#........o...",
        "................",
        "oooooooooooooooo",
        "................",
        "#.#.#.#.#.#.#.#.",
        ".#.#.#.#.#.#.#.#",
        "................",
    ]
    r, g = bitmap(rows)
    n = 16
    x, y = (U * n) % 1, V * 22
    lean = np.abs(x - 0.5) * 2
    stitch = np.sin(((y + lean * 0.6) % 1) * math.pi) ** 0.6
    return r, g, 0.32 + 0.24 * stitch


@pattern
def carbon():
    n = 8
    i, j = (U * n).astype(int), (V * n).astype(int)
    warp = (i + j) % 4 < 2
    a, b = (U * n) % 1, (V * n) % 1
    shade = np.where(warp, 0.30 + 0.35 * np.sin(a * math.pi), 0.22 + 0.22 * np.sin(b * math.pi))
    return warp * 0.6, Z, shade


@pattern
def cracks():
    """Lines of light between broken plates."""
    d1, d2, who = cells(25, 4)
    edge = d2 - d1
    tone = np.random.default_rng(2).random(64)[who % 64]
    return step(0.030, 0.012, edge), step(0.085, 0.02, edge) * 0.6, 0.40 + 0.20 * tone


@pattern
def stars():
    def star(x, y, r):
        dx, dy = (U - x + 0.5) % 1 - 0.5, (V - y + 0.5) % 1 - 0.5
        a, d = np.arctan2(dx, -dy), np.hypot(dx, dy)
        k = np.abs(((a * 5 / math.tau) % 1) - 0.5) * 2
        return step(0.0, -0.012, d - r * (0.42 + 0.58 * k**1.4))

    big = np.maximum(star(0.27, 0.3, 0.17), star(0.76, 0.75, 0.13))
    small = np.maximum(star(0.74, 0.22, 0.065), star(0.24, 0.78, 0.075))
    return big, small, H


@pattern
def spots():
    a = noise(4, 21, 2)
    return step(0.555, 0.575, a), Z, H + 0.03 * (noise(16, 9) - 0.5)


@pattern
def leaves():
    r, g, b = Z.copy(), Z.copy(), np.full((S, S), 0.42)
    rnd = np.random.default_rng(5)
    for k in range(42):
        x, y, a = rnd.random(), rnd.random(), rnd.random() * math.tau
        dx, dy = (U - x + 0.5) % 1 - 0.5, (V - y + 0.5) % 1 - 0.5
        p, q = dx * math.cos(a) + dy * math.sin(a), -dx * math.sin(a) + dy * math.cos(a)
        size = 0.085 + 0.05 * rnd.random()
        leaf = np.abs(q) < 0.45 * size * np.sqrt(np.clip(1 - (p / size) ** 2, 0, 1)) * (1 - 0.35 * p / size)
        vein = np.abs(q) < 0.006
        r = np.where(leaf, (k % 3 == 0) * 1.0, r)
        g = np.where(leaf, (k % 3 == 1) * 1.0, g)
        b = np.where(leaf, np.where(vein, 0.34, 0.5 + 0.12 * (q > 0) + 0.05 * rnd.random()), b)
    return r, g, b


@pattern
def waves():
    y = V * 4 + 0.16 * np.sin(U * math.tau * 2)
    t = y % 1
    crest = step(0.80, 0.84, t)
    curl = step(0.62, 0.66, t) * (np.sin(U * math.tau * 8 + np.floor(y) * 2) > 0.2)
    return np.maximum(crest, curl * 0.9), step(0.0, 0.62, t) * (1 - crest) * 0.8, H


@pattern
def wraps():
    """Bandages wound round, one over the other."""
    y = V * 5 + U
    t = y % 1
    shade = 0.36 + 0.22 * step(0.0, 0.22, t) - 0.10 * step(0.9, 1.0, t) + 0.04 * np.sin(U * math.tau * 40)
    return Z, step(0.05, 0.0, t) * 0.5, shade


@pattern
def circuit():
    rnd = np.random.default_rng(12)
    line, dot = Z.copy(), Z.copy()
    n = 8
    for _ in range(15):
        x, y = rnd.integers(0, n), rnd.integers(0, n)
        for _ in range(rnd.integers(2, 5)):
            dx, dy = [(1, 0), (-1, 0), (0, 1), (0, -1)][rnd.integers(0, 4)]
            for q in np.linspace(0, 1, 40):
                px, py = (x + dx * q) / n, (y + dy * q) / n
                d = np.maximum(np.abs((U - px + 0.5) % 1 - 0.5), np.abs((V - py + 0.5) % 1 - 0.5))
                line = np.maximum(line, (d < 0.012) * 1.0)
            x, y = x + dx, y + dy
        d = np.hypot((U - x / n + 0.5) % 1 - 0.5, (V - y / n + 0.5) % 1 - 0.5)
        dot = np.maximum(dot, step(0.036, 0.028, d))
    return np.maximum(line, dot), dot, H


@pattern
def chevron():
    t = (V * 4 + np.abs(((U * 4) % 1) - 0.5)) % 1
    return (t < 0.5) * 1.0, Z, H


@pattern
def wood():
    ring = np.abs(((U * 7 + 0.45 * noise(4, 14, 2) * 2) % 1) - 0.5) * 2
    fine = noise(8, 15, 4)
    return step(0.72, 0.95, ring) * 0.8, Z, 0.42 + 0.14 * fine


@pattern
def hexes():
    best = np.full((S, S), 9.0)
    n = 5
    for dx, dy in ((0, 0), (0.5, 0.5)):
        x = np.abs((U * n + dx) % 1 - 0.5)
        y = np.abs((V * n / 1.0 + dy) % 1 - 0.5) * 1.0
        best = np.minimum(best, np.maximum(x * 1.0 + y * 0.5, y * 1.0))
    edge = step(0.34, 0.42, best)
    return edge, Z, 0.55 - 0.18 * edge


@pattern
def feathers():
    n = 5
    r, g, b = Z.copy(), Z.copy(), np.full((S, S), 0.2)
    for row in range(-2, 2 * n + 2):
        x = (U * n - 0.5 * (row % 2)) % 1 - 0.5
        y = (V * 2 * n - row) / 1.8
        inside = (np.abs(x) < 0.47 * np.sqrt(np.clip(1 - np.clip(y, 0, 1) ** 2.4, 0, 1))) & (y < 1) & (y > -0.6)
        tip = step(0.62, 0.72, y)
        barbs = 0.05 * np.sin((np.abs(x) * 1.4 + y) * 60)
        b = np.where(inside, 0.54 - 0.22 * np.abs(x) * 2 + barbs - (np.abs(x) < 0.02) * 0.14, b)
        r = np.where(inside, tip, r)
        g = np.where(inside, step(0.45, 0.5, y) * (1 - tip), g)
    return r, g, b


@pattern
def petals():
    n = 4
    r, b = Z.copy(), np.full((S, S), 0.22)
    for row in range(-2, 3 * n + 2):
        x = (U * n - 0.5 * (row % 2)) % 1 - 0.5
        y = (V * 3 * n - row) / 2.6
        inside = (np.abs(x) < 0.44 * np.sin(np.clip(y * 0.9 + 0.12, 0, 1) * math.pi) ** 0.7) & (y < 1) & (y > -0.2)
        b = np.where(inside, 0.36 + 0.26 * np.clip(y, 0, 1) - 0.12 * np.abs(x), b)
        r = np.where(inside, step(0.35, 1.0, y), r)
    return r, Z, b


@pattern
def flames():
    y = V + 0.10 * np.sin(U * math.tau * 3) + 0.22 * (noise(4, 31, 3) - 0.5)
    tongue = np.abs(((U * 4 + 0.35 * np.sin(V * math.tau)) % 1) - 0.5) * 2
    k = y + 0.42 * tongue
    return step(0.86, 0.80, k), step(0.60, 0.54, k), H


@pattern
def fibre():
    """Coconut hair, bark, straw: strands along v."""
    t = noise(32, 41, 2) * 0.6 + 0.4 * noise(8, 42, 3)
    strands = np.sin((U + 0.03 * np.sin(V * math.tau * 3)) * math.tau * 22 + 7 * noise(4, 43, 2)) * 0.5 + 0.5
    return step(0.6, 0.8, strands * t * 1.4), Z, 0.32 + 0.30 * strands


@pattern
def diamonds():
    a, b = (U * 2 + V * 2) % 2 < 1, (U * 2 - V * 2) % 2 < 1
    line = np.minimum(np.abs(((U * 2 + V * 2) % 1) - 0.5), np.abs(((U * 2 - V * 2) % 1) - 0.5))
    return (a ^ b) * 1.0, step(0.487, 0.494, np.maximum(np.abs(((U * 2 + V * 2) % 1) - 0.5), np.abs(((U * 2 - V * 2) % 1) - 0.5))), H + 0 * line


@pattern
def aurora():
    """Curtains of northern light: bright along their lower edge, fading upward (against v)."""
    r, g = np.zeros((S, S)), np.zeros((S, S))
    for k, (at, seed) in enumerate(((0.22, 61), (0.55, 62), (0.88, 63))):
        edge = at + 0.07 * np.sin(U * math.tau + k * 2.1) + 0.03 * np.sin(U * math.tau * 3 + k)
        up = (edge - V + 0.5) % 1 - 0.5
        rays = 0.45 + 0.55 * step(0.25, 0.75, np.sin(U * math.tau * (13 + 2 * k) + 5 * noise(4, seed, 2)) * 0.5 + 0.5)
        glow = step(-0.015, 0.015, up) * np.exp(-np.maximum(up, 0) * 7.5)
        r = np.maximum(r, glow * (0.55 + 0.45 * rays) * step(0.30, 0.02, up))
        g = np.maximum(g, step(0.04, 0.12, up) * np.exp(-np.maximum(up, 0) * 6.0) * rays * 1.2)
    return np.clip(r, 0, 1), np.clip(g, 0, 1), H


@pattern
def clouds():
    a = noise(4, 51, 3)
    return step(0.35, 0.7, a), step(0.5, 0.75, noise(4, 52, 3)), H


@pattern
def hairs():
    """Short fur."""
    t = noise(32, 61, 2)
    long = np.sin(U * math.tau * 30 + 9 * noise(8, 62, 2)) * 0.5 + 0.5
    return Z, Z, 0.36 + 0.18 * long + 0.14 * t


@pattern
def flakes():
    """Snowflakes."""
    r = Z.copy()
    for x, y, size, turn in ((0.28, 0.27, 0.19, 0.0), (0.77, 0.70, 0.15, 0.4), (0.76, 0.2, 0.075, 0.2), (0.25, 0.78, 0.09, 0.1)):
        dx, dy = (U - x + 0.5) % 1 - 0.5, (V - y + 0.5) % 1 - 0.5
        d, a = np.hypot(dx, dy) / size, np.arctan2(dy, dx) + turn
        k = np.abs(((a * 6 / math.tau) % 1) - 0.5) * math.tau / 6
        along, off = d * np.cos(k), d * np.sin(k)
        arm = (off < 0.075) & (d < 1)
        twig = (np.abs(off - (along - 0.55) * 1.2) < 0.07) & (along > 0.55) & (along < 0.85) & (d < 1)
        twig |= (np.abs(off - (along - 0.28) * 1.2) < 0.07) & (along > 0.28) & (along < 0.5)
        r = np.maximum(r, (arm | twig) * 1.0)
    return r, Z, H


@pattern
def bubbles():
    d1, d2, who = cells(25, 71)
    size = 0.045 + 0.05 * np.random.default_rng(3).random(64)[who % 64]
    ring = step(0.012, 0.006, np.abs(d1 - size))
    return ring, (d1 < size) * 0.5, H


@pattern
def fade():
    """For a patch: nothing at its edge, all of the second colour in its middle (which is at 0.92 of the tile:
    behind it, it goes back to nothing, or the middle would shine through at the edge)."""
    return step(0.06, 0.86, V) * step(0.995, 0.95, V), Z, H


@pattern
def iris():
    """For an eye (a patch: round it, and from its edge to its middle): dark above and in the middle,
    its colour below, brightest at the very bottom."""
    away = 1 - np.clip(V / 0.985, 0, 1)
    x, y = away * np.cos(U * math.tau), away * np.sin(U * math.tau)
    inside = step(0.90, 0.80, np.hypot(x * 1.04, (y + 0.06) * 1.0))
    pupil = step(0.36, 0.44, np.hypot(x * 1.1, y - 0.04))
    colour = step(0.62, -0.45, y) * inside * pupil
    pool = step(0.42, 0.10, np.hypot(x * 0.8, (y + 0.62) * 1.25)) * inside
    return colour, pool * 0.9, H


def tile(name):
    layers = np.stack([np.broadcast_to(np.asarray(x, float), (S, S)) for x in PATTERNS[name]()], -1)
    small = layers.reshape(N, BIG, N, BIG, 3).mean((1, 3))
    return np.clip(small * 255 + 0.5, 0, 255).astype(np.uint8)


if __name__ == "__main__":
    names = list(PATTERNS)
    with Pool(4) as pool:
        sheet = np.concatenate(pool.map(tile, names))
    out = os.path.join(ROOT, "client/public/img/prismfall/people-patterns.png")
    Image.fromarray(sheet).save(out, optimize=True)
    with open(os.path.join(ROOT, "client/src/people/patterns.json"), "w") as f:
        json.dump(names, f, indent=4)
        f.write("\n")
    print(len(names), "patterns", os.path.getsize(out), "bytes")
