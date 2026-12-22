"""
Puts the pictures of husky.py on one sheet and tells the game where they are:

    python3 client/art/prismfall3d/finish_husky.py OUT_DIR

writes client/public/img/prismfall/husky.webp, a half-size one for small screens and slow
computers, and client/src/objects/huskySheet.ts. Every picture gets the thin dark outline
that everything on this island has, and only what is on it goes onto the sheet.
"""

import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.join(HERE, "..", "..")
IN = os.path.abspath(sys.argv[1])
WIDTH = 2048

# (the same numbers as in husky.py)
CANVAS = 5.0
HEADINGS = 16
POSES = {"run": 8, "sit": 3, "bark": 2, "dig": 2, "sleep": 1}

PPU = 40
SIDE = round(CANVAS * PPU)
OUTLINE = np.array([27, 31, 42], np.float32) / 255
THICK = 1.15


def grow(a, r):
    """the largest value within r pixels (r may be a fraction)"""
    out = a.copy()
    n = int(np.ceil(r))
    for dy in range(-n, n + 1):
        for dx in range(-n, n + 1):
            d = np.hypot(dx, dy)
            if d == 0 or d > r + 0.7:
                continue
            # (soft at the rim)
            out = np.maximum(out, np.roll(a, (dy, dx), (0, 1)) * np.clip(r + 0.7 - d, 0, 1))
    return out


def picture(path):
    im = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32) / 255
    im = np.dstack([im[..., :3] * im[..., 3:], im[..., 3:]])
    im = np.dstack([np.asarray(Image.fromarray(im[..., c]).resize((SIDE, SIDE), Image.LANCZOS)) for c in range(4)])
    im = np.clip(im, 0, 1)
    rgb, a = im[..., :3], im[..., 3]
    line = grow(a, THICK) * 0.92
    rgb = rgb + OUTLINE * (line * (1 - a))[..., None]
    a = a + line * (1 - a)
    rgb = np.where(a[..., None] > 0.004, rgb / np.maximum(a[..., None], 0.004), 0)
    a = np.where(a > 0.012, a, 0)
    out = np.dstack([np.clip(rgb, 0, 1), a])
    return Image.fromarray((out * 255 + 0.5).astype(np.uint8), "RGBA")


frames = []
for pose, count in POSES.items():
    for k in range(count):
        for h in range(HEADINGS):
            im = picture(os.path.join(IN, f"husky-{pose}-{k}-{h:02d}.png"))
            x0, y0, x1, y1 = im.getbbox()
            # (even numbers, so that the half-size sheet has them on whole pixels too)
            x0, y0, x1, y1 = x0 & ~1, y0 & ~1, (x1 + 1) & ~1, (y1 + 1) & ~1
            frames.append({"key": (pose, k, h), "im": im.crop((x0, y0, x1, y1)), "at": (x0, y0)})

# shelves, the tallest first
x = y = tall = 0
for f in sorted(frames, key=lambda f: (-f["im"].height, -f["im"].width)):
    w, h = f["im"].size
    if x + w > WIDTH:
        x, y, tall = 0, y + tall + 2, 0
    f["spot"] = (x, y)
    x += w + 2
    tall = max(tall, h)
height = (y + tall + 1) & ~1

sheet = Image.new("RGBA", (WIDTH, height))
for f in frames:
    sheet.paste(f["im"], f["spot"])
folder = os.path.join(CLIENT, "public", "img", "prismfall")
sheet.save(os.path.join(folder, "husky.webp"), quality=88, alpha_quality=90, method=6)
sheet.resize((WIDTH // 2, height // 2), Image.BOX).save(os.path.join(folder, "husky-low.webp"), quality=86, alpha_quality=88, method=6)

lines = [
    "// Written by client/art/prismfall3d/finish_husky.py from the renders of husky.py.",
    "",
    'export const HUSKY_SHEET = { url: "img/prismfall/husky.webp", low: "img/prismfall/husky-low.webp" };',
    "",
    "/** pixels to a unit, and how wide and high a whole picture is */",
    f"export const HUSKY_PPU = {PPU};",
    f"export const HUSKY_SIZE = {SIDE};",
    "",
    f"export type HuskyPose = {' | '.join(chr(34) + p + chr(34) for p in POSES)};",
    "",
    "/**",
    " * For every picture of a pose one line with its sixteen headings, six numbers each: where it",
    " * is on the sheet (x, y), its size (w, h) and where on the whole picture it belongs (x, y).",
    " */",
    "export const HUSKY_FRAMES: Record<HuskyPose, number[][]> = {",
]
by = {f["key"]: f for f in frames}
for pose, count in POSES.items():
    lines.append(f"    {pose}: [")
    for k in range(count):
        numbers = []
        for h in range(HEADINGS):
            f = by[(pose, k, h)]
            numbers += [*f["spot"], *f["im"].size, *f["at"]]
        lines.append(f"        [{', '.join(map(str, numbers))}],")
    lines.append("    ],")
lines += ["};", ""]
target = os.path.join(CLIENT, "src", "objects", "huskySheet.ts")
open(target, "w").write("\n".join(lines))
print("sheet", sheet.size, [os.path.getsize(os.path.join(folder, f)) // 1024 for f in ("husky.webp", "husky-low.webp")], "KB")
