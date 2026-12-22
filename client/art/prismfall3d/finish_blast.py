"""
Puts the pictures of blast.py on one sheet and tells the game where they are:

    python3 client/art/prismfall3d/finish_blast.py OUT_DIR

writes client/public/img/prismfall/blasts.webp, a half-size one for small screens and slow
computers, and client/src/objects/blastSheet.ts.
"""

import glob
import os
import re
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.join(HERE, "..", "..")
IN = os.path.abspath(sys.argv[1])
WIDTH = 2048

# (the same numbers as in blast.py)
KINDS = {
    "fire": {"view": 3.2, "pixels": (256, 256), "frames": 32, "seconds": 1.25, "loop": False},
    "meteor": {"view": 4.8, "pixels": (320, 120), "frames": 10, "seconds": 0.5, "loop": True},
}


def times(k):
    n = k["frames"]
    if k["loop"]:
        return [i * k["seconds"] / n for i in range(n)]
    return [0.012 + k["seconds"] * (i / (n - 1)) ** 1.6 for i in range(k["count"])]


def blur(a, soft):
    n = max(1, int(np.ceil(soft * 3)))
    k = np.exp(-0.5 * (np.arange(-n, n + 1) / soft) ** 2)
    k = (k / k.sum()).astype(np.float32)
    for axis in (0, 1):
        pad = [(n, n) if i == axis else (0, 0) for i in range(3)]
        b = np.pad(a, pad)
        a = sum(w * np.take(b, range(i, i + a.shape[axis]), axis) for i, w in enumerate(k))
    return a


def picture(path, size, soft):
    """one frame at game size: scaled with its see-through parts in mind, and its grain smoothed"""
    im = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32) / 255
    im = np.dstack([im[..., :3] * im[..., 3:], im[..., 3:]])
    parts = []
    for c in range(4):
        p = Image.fromarray(im[..., c]).resize(size, Image.BOX if im.shape[1] % size[0] == 0 else Image.LANCZOS)
        parts.append(np.asarray(p))
    out = np.clip(np.dstack(parts), 0, 1)
    if soft > 0.05:
        out = blur(out, soft)
    a = out[..., 3:]
    rgb = np.where(a > 0.004, out[..., :3] / np.maximum(a, 0.004), 0)
    out = np.dstack([np.clip(rgb, 0, 1), np.where(a > 0.004, a, 0)])
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGBA")


def scorch(variant, side=256, ss=2):
    """What a blast leaves in the snow: a bowl down to the burnt ground, a rim of thrown-up
    snow and soot blown outward. A height map, lit from the top-left like everything here."""
    n = side * ss
    rng = np.random.default_rng(20261222 + variant)
    yy, xx = np.mgrid[0:n, 0:n].astype(np.float64)
    x, y = (xx + 0.5) / n * 2 - 1, (yy + 0.5) / n * 2 - 1
    r, a = np.hypot(x, y), np.arctan2(y, x)

    def around(waves, strength):
        return sum(strength / w**0.6 * np.sin(w * a + rng.uniform(0, 6.3)) for w in waves)

    def lumps(size):
        """soft noise; size: of its lumps, as a share of the picture's half"""
        f = np.fft.rfftfreq(n)[None, :] ** 2 + np.fft.fftfreq(n)[:, None] ** 2
        z = np.fft.irfft2(np.fft.rfft2(rng.standard_normal((n, n))) * np.exp(-f * (size * n) ** 2 * 6), s=(n, n))
        return z / z.std()

    def step(v, a0, a1):
        t = np.clip((v - a0) / (a1 - a0), 0, 1)
        return t * t * (3 - 2 * t)

    edge = 0.36 + around((2, 3, 5, 7, 11), 0.03) + 0.012 * lumps(0.05)
    rim = np.exp(-(((r - edge - 0.02) / 0.062) ** 2)) * (0.05 + 0.012 * around((3, 4, 9, 13), 1.0))
    bowl = -0.085 * (1 - step(r, edge - 0.16, edge + 0.01))
    streaks = np.clip(around((7, 11, 13, 19, 23), 0.7), 0, None) ** 1.4
    thrown = 0.016 * streaks * np.exp(-np.clip(r - edge, 0, None) / 0.2) * (r > edge)
    h = rim + bowl + thrown + 0.0035 * lumps(0.028) * step(r, 0.9, 0.5) + 0.004 * lumps(0.07) * step(r, 0.9, 0.5)
    for _ in range(44):
        d, w, size = 0.42 + abs(rng.normal(0, 0.2)), rng.uniform(0, 6.3), rng.uniform(0.012, 0.034)
        near = 1 - np.hypot(x - d * np.cos(w), y - d * np.sin(w)) / size
        h = np.where(near > 0, np.maximum(h, np.sqrt(np.clip(near, 0, 1)) * size * 0.9), h)
    gy, gx = np.gradient(h * n / 2)
    nor = np.stack([-gx, -gy, np.ones_like(gx) * 1.15])
    nor /= np.sqrt((nor**2).sum(0))
    sun = np.array([-0.5, -0.55, 0.67])
    flat = sun[2] / np.linalg.norm(sun)
    lit = np.clip((np.tensordot(sun / np.linalg.norm(sun), nor, 1) - flat) / flat, -1, 0.5)

    def rgb(*c):
        return np.array(c, np.float64)[:, None, None]

    snow = rgb(226, 236, 249)
    colour = np.where(lit < 0, snow + (rgb(112, 140, 192) - snow) * np.clip(-lit * 1.25, 0, 1), snow + (255 - snow) * np.clip(lit * 4, 0, 1))
    # soot: thick on the rim, blown outward in soft tongues
    tongues = np.clip(0.8 + 0.75 * np.clip(around((5, 8, 13, 17, 29), 0.8), -1, 1), 0.28, 2)
    soot = 0.92 * np.exp(-((np.clip(r - edge + 0.07, 0, None) / (0.23 * tongues)) ** 1.15))
    soot = np.clip(soot * (0.86 + 0.16 * lumps(0.03) + 0.1 * lumps(0.012)), 0, 0.9)
    # (and specks of it further out)
    for _ in range(90):
        d, w, size = 0.44 + abs(rng.normal(0, 0.22)), rng.uniform(0, 6.3), rng.uniform(0.003, 0.011)
        soot = np.maximum(soot, 0.75 * step(np.hypot(x - d * np.cos(w), y - d * np.sin(w)), size * 1.5, size * 0.5))
    colour += (rgb(66, 60, 64) * (1 + 0.5 * np.clip(lit, -0.8, 0.5)) - colour) * soot
    # at the bottom the ground itself, burnt, with a few last clods
    floor = 1 - step(r + 0.02 * lumps(0.035), edge - 0.17, edge - 0.03)
    ground = rgb(62, 50, 46) * (0.82 + 0.13 * lumps(0.03) + 0.06 * lumps(0.012)) * (1 + 0.9 * np.clip(lit, -0.7, 0.6))
    ground *= 1 - 0.45 * np.exp(-((r / 0.13) ** 2))
    colour += (ground - colour) * floor
    alpha = np.maximum(np.clip(np.abs(h) / 0.007, 0, 1) * step(r, 0.97, 0.6), np.clip(soot * 1.15, 0, 1) * step(r, 0.99, 0.7))
    alpha = np.maximum(alpha, step(r, edge + 0.09, edge + 0.01))
    out = np.concatenate([colour.clip(0, 255), alpha[None] * 255])
    out = np.moveaxis(out, 0, -1).astype(np.uint8)
    return Image.fromarray(out, "RGBA").resize((side, side), Image.LANCZOS)


rows, placed = [], {}
x = y = tall = 0
for kind, k in KINDS.items():
    w, h = k["pixels"]
    films = []
    # (the last wisps of smoke are gone before the time is up: leave out the empty pictures)
    faint = [os.path.join(IN, f"{kind}-*-{i:02d}.png") for i in range(k["frames"])]
    full = [any(np.asarray(Image.open(f).convert("RGBA"))[..., 3].max() > 14 for f in glob.glob(p)) for p in faint]
    k["count"] = max(i for i, x in enumerate(full) if x) + 1
    for variant in sorted({int(re.search(rf"{kind}-(\d+)-", f)[1]) for f in glob.glob(os.path.join(IN, f"{kind}-*.png"))}):
        spots = []
        for i in range(k["count"]):
            if x + w > WIDTH:
                x, y, tall = 0, y + tall, 0
            soft = 0 if k["loop"] else 1.5 * max(0, i / k["frames"] - 0.45)
            rows.append((picture(os.path.join(IN, f"{kind}-{variant}-{i:02d}.png"), (w, h), soft), x, y))
            spots += [x, y]
            x += w
            tall = max(tall, h)
        films.append(spots)
    placed[kind] = films
    if kind == "fire":
        # (they fit into what is left of its last row)
        marks = []
        for variant in range(2):
            rows.append((scorch(variant, h), x, y))
            marks += [x, y]
            x += w
    x, y, tall = 0, y + tall, 0

sheet = Image.new("RGBA", (WIDTH, y))
for im, px, py in rows:
    sheet.paste(im, (px, py))
folder = os.path.join(CLIENT, "public", "img", "prismfall")
sheet.save(os.path.join(folder, "blasts.webp"), quality=86, alpha_quality=88, method=6)
sheet.resize((WIDTH // 2, y // 2), Image.BOX).save(os.path.join(folder, "blasts-low.webp"), quality=84, alpha_quality=86, method=6)

lines = [
    "// Written by client/art/prismfall3d/finish_blast.py from the renders of blast.py.",
    "",
    'export const SHEET = { url: "img/prismfall/blasts.webp", low: "img/prismfall/blasts-low.webp" };',
    "",
    "export interface BlastFilm {",
    "    /** how wide a picture is, in units of the fire's own radius */",
    "    units: number;",
    "    /** the size of a picture on the sheet */",
    "    w: number;",
    "    h: number;",
    "    /** when each picture shows, in seconds */",
    "    times: number[];",
    "    /** where they are on the sheet: x, y, x, y, ... for every version there is */",
    "    films: number[][];",
    "}",
    "",
    'export const BLASTS: Record<"fire" | "meteor", BlastFilm> = {',
]
for kind, k in KINDS.items():
    lines += [f"    {kind}: {{", f"        units: {k['view']},", f"        w: {k['pixels'][0]},", f"        h: {k['pixels'][1]},"]
    lines.append(f"        times: [{', '.join(f'{t:.3f}'.rstrip('0').rstrip('.') for t in times(k))}],")
    lines.append("        films: [")
    lines += [f"            [{', '.join(map(str, f))}]," for f in placed[kind]]
    lines += ["        ],", "    },"]
lines += [
    "};",
    "",
    "/** what a blast leaves in the snow: where they are on the sheet, and how large */",
    f"export const SCORCH = {{ size: {KINDS['fire']['pixels'][0]}, spots: [{', '.join(map(str, marks))}] }};",
    "",
]
target = os.path.join(CLIENT, "src", "objects", "blastSheet.ts")
open(target, "w").write("\n".join(lines))
print("sheet", sheet.size, [os.path.getsize(os.path.join(folder, f)) // 1024 for f in ("blasts.webp", "blasts-low.webp")], "KB")
