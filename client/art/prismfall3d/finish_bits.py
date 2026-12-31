"""
Puts the strips of pictures from bits.py side by side on one sheet and writes down where
each of them went.

    python3 client/art/prismfall3d/finish_bits.py RENDER_DIR
"""

import json
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
CLIENT = os.path.join(HERE, "..", "..")
DIR = sys.argv[1]
WIDTH = 1216


def shrink(im, size):
    """smaller, without dark rims where it is see-through"""
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    planes = [np.asarray(Image.fromarray(a[..., k], "F").resize(size, Image.Resampling.LANCZOS)) for k in range(4)]
    out = np.stack(planes, axis=-1).clip(0, 1)
    out[..., :3] /= np.maximum(out[..., 3:], 1e-4)
    return Image.fromarray((out.clip(0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


pieces = json.load(open(os.path.join(DIR, "bits.json")))
strips = []
for name, piece in pieces.items():
    im = Image.open(os.path.join(DIR, f"bits-{name}.png"))
    count = piece["count"]
    # whole pixels for each picture, and even ones: the small sheet has half of them
    w, h = (round(q / 4) * 2 for q in (im.width / count, im.height))
    cells = Image.new("RGBA", (w * count, h))
    for k in range(count):
        one = im.crop((round(im.width * k / count), 0, round(im.width * (k + 1) / count), im.height))
        # (nothing may touch the edge, or the neighbour shows in the game)
        rim = np.asarray(one)[..., 3]
        if max(rim[0].max(), rim[-1].max(), rim[:, 0].max(), rim[:, -1].max()) > 24:
            print("  touches the edge:", name, k)
        cells.paste(shrink(one, (w, h)), (k * w, 0))
    strips.append((name, cells, w, h, piece))

# the tall ones first, in rows
spots, x, y, tall = {}, 0, 0, 0
for name, cells, w, h, piece in sorted(strips, key=lambda s: (-s[3], -s[1].width)):
    if x + cells.width > WIDTH:
        x, y, tall = 0, y + tall + 2, 0
    spots[name] = (x, y)
    x += cells.width + 2
    tall = max(tall, h)
height = (y + tall + 3) // 4 * 4
sheet = Image.new("RGBA", (WIDTH, height))
for name, cells, *_ in strips:
    sheet.paste(cells, spots[name])
folder = os.path.join(CLIENT, "public", "img", "prismfall")
sheet.save(os.path.join(folder, "bits.webp"), quality=88, alpha_quality=92, method=6)
shrink(sheet, (WIDTH // 2, height // 2)).save(os.path.join(folder, "bits-low.webp"), quality=86, alpha_quality=90, method=6)

kinds = {}
for name, _, w, h, piece in strips:
    kinds.setdefault(name.rsplit("-", 1)[0], []).append((name, w, h, piece))
lines = [
    "// Written by client/art/prismfall3d/finish_bits.py from the renders of bits.py.",
    "",
    'export const SHEET = { url: "img/prismfall/bits.webp", low: "img/prismfall/bits-low.webp" };',
    "",
    "/**",
    " * Every piece in all its versions. `units`: how wide its pictures are in the game, `x`, `y`: where the",
    " * first of them is, the others follow to the right. `whole`: they go all the way round, where the",
    " * others only go half of it, because those look the same from below.",
    " */",
    "export const BITS = {",
]
for kind, versions in kinds.items():
    lines.append(f"    {kind}: [")
    for name, w, h, piece in versions:
        px, py = spots[name]
        lines.append(f"        {{ units: {piece['units'][0]}, x: {px}, y: {py}, w: {w}, h: {h}, count: {piece['count']}, whole: {str(piece['whole']).lower()} }},")
    lines.append("    ],")
lines += ["};", ""]
open(os.path.join(CLIENT, "src", "objects", "bitSheet.ts"), "w").write("\n".join(lines))
print("sheet", sheet.size, [os.path.getsize(os.path.join(folder, f)) // 1024 for f in ("bits.webp", "bits-low.webp")], "KB")
