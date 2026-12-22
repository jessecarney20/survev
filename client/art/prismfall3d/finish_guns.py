"""
Turns the gun renders (guns.py, arsenal.py, frostmaw.py) into game images:
  client/public/img/loot/loot-weapon-3d-<name>.png   its icon, cut close: 240 px on the long side
  client/public/img/guns/gun-3d-<name>-top.png       held in the hands: 10 px per unit, the middle
                                                     of the barrel in the middle, the hand at the bottom

    python3 client/art/prismfall3d/finish_guns.py RENDER_DIR [--wider=1.25]

--wider stretches the held pictures sideways: real rifles are so slim that they
would look like sticks next to the round hands (arsenal.py is drawn to scale).
"""

import os
import sys

import numpy as np
from edge import edged
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img"))
ICON = 240  # (ICON_SIZE in shared/defs/gameObjects/itemArt.ts)
SCALE = 4  # the held pictures are rendered four times as large

src = sys.argv[1]
WIDER = next((float(a.split("=")[1]) for a in sys.argv if a.startswith("--wider=")), 1.0)


for file in sorted(os.listdir(src)):
    if not file.endswith(".png"):
        continue
    name, kind = file[:-4].rsplit("-", 1)
    img = Image.open(os.path.join(src, file)).convert("RGBA")
    if kind == "top":
        if WIDER != 1:
            img = img.resize((round(img.width * WIDER / 2) * 2, img.height), Image.Resampling.LANCZOS)
        img = edged(img, SCALE)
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
        k = max(img.size) / (ICON - 6)
        img = edged(img, k, True)
        img = img.crop(img.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox())
        k = ICON / max(img.size)
        img = img.resize((max(1, round(img.width * k)), max(1, round(img.height * k))), Image.Resampling.LANCZOS)
        img.save(os.path.join(IMG, "loot", f"loot-weapon-3d-{name}.png"), optimize=True)
    print(name, kind, img.size)
