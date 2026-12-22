"""
Turns the gun renders (guns.py) into game images:
  client/public/img/loot/loot-weapon-3d-<name>.png   its icon, 192 x 192
  client/public/img/guns/gun-3d-<name>-top.png       held in the hands: 10 px per unit, the middle
                                                     of the barrel in the middle, the hand at the bottom

    python3 client/art/prismfall3d/finish_guns.py RENDER_DIR
"""

import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img"))
ICON = 192
SCALE = 4  # the held pictures are rendered four times as large
EDGE = 1.6  # a thin dark edge round them, in pixels: it keeps white guns apart from the snow
EDGE_COLOR = (22, 30, 54)

src = sys.argv[1]


def edged(img):
    """The picture on a soft dark outline (which needs room round it)."""
    pad = round(EDGE * SCALE) + 4
    big = Image.new("RGBA", (img.width + 2 * pad, img.height + pad))
    big.alpha_composite(img, (pad, pad))
    r = EDGE * SCALE
    wide = np.asarray(big.getchannel("A").filter(ImageFilter.GaussianBlur(r * 0.62)), np.float32) / 255
    line = np.clip((wide - 0.04) / 0.22, 0, 1) * 0.72
    under = np.zeros((big.height, big.width, 4), np.uint8)
    under[..., :3] = EDGE_COLOR
    under[..., 3] = np.round(line * 255)
    out = Image.fromarray(under, "RGBA")
    out.alpha_composite(big)
    return out


for file in sorted(os.listdir(src)):
    if not file.endswith(".png"):
        continue
    name, kind = file[:-4].rsplit("-", 1)
    img = Image.open(os.path.join(src, file)).convert("RGBA")
    if kind == "top":
        img = edged(img)
        # as narrow as it can be while the barrel stays in the middle
        a = np.asarray(img.getchannel("A")).max(axis=0) > 6
        xs = np.nonzero(a)[0]
        half = max(img.width / 2 - xs[0], xs[-1] + 1 - img.width / 2)
        half = min(img.width // 2, int(np.ceil(half / SCALE)) * SCALE)
        height = img.height // SCALE * SCALE
        img = img.crop((img.width // 2 - half, img.height - height, img.width // 2 + half, img.height))
        img = img.resize((img.width // SCALE, img.height // SCALE), Image.Resampling.LANCZOS)
        img.save(os.path.join(IMG, "guns", f"gun-3d-{name}-top.png"), optimize=True)
    elif kind == "loot":
        img = img.crop(img.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
        k = (ICON - 4) / max(img.size)
        img = img.resize((round(img.width * k), round(img.height * k)), Image.Resampling.LANCZOS)
        icon = Image.new("RGBA", (ICON, ICON))
        icon.alpha_composite(img, ((ICON - img.width) // 2, (ICON - img.height) // 2))
        icon.save(os.path.join(IMG, "loot", f"loot-weapon-3d-{name}.png"), optimize=True)
    print(name, kind, img.size)
