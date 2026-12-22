"""
Turns the Frostmaw's renders (frostmaw.py) into game images:
  client/public/img/guns/gun-3d-frostmaw-top.png       held in the hands, 240 px long
  client/public/img/loot/loot-weapon-3d-frostmaw.png   its icon: 240 px on the long side, like the other guns'

    python3 client/art/prismfall3d/finish_frostmaw.py RENDER_DIR
"""

import os
import sys

from edge import edged
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img"))
src = sys.argv[1]


def cut(name):
    img = Image.open(os.path.join(src, f"{name}.png")).convert("RGBA")
    return img.crop(img.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox())


top = cut("frostmaw-top")
length = 240
top = top.resize((round(top.width * length / top.height), length), Image.Resampling.LANCZOS)
top.save(os.path.join(IMG, "guns", "gun-3d-frostmaw-top.png"), optimize=True)

ICON = 240  # (ICON_SIZE in shared/defs/gameObjects/itemArt.ts)
loot = cut("frostmaw-loot")
loot = edged(loot, max(loot.size) / (ICON - 6), True)
loot = loot.crop(loot.getchannel("A").point(lambda a: 255 if a > 8 else 0).getbbox())
k = ICON / max(loot.size)
loot = loot.resize((round(loot.width * k), round(loot.height * k)), Image.Resampling.LANCZOS)
loot.save(os.path.join(IMG, "loot", "loot-weapon-3d-frostmaw.png"), optimize=True)
print("held", top.size, "icon", loot.size)
