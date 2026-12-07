"""
Turns the gun renders (guns.py) into game images:
  client/public/img/loot/loot-weapon-3d-<name>.png   (loot icon, 128 x 128)
  client/public/img/guns/gun-3d-<name>-top.png       (held in the hands, 28 px wide)

    python3 client/art/prismfall3d/finish_guns.py RENDER_DIR
"""

import os
import sys

from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img"))

src = sys.argv[1]
done = []
for file in sorted(os.listdir(src)):
    if not file.endswith(".png"):
        continue
    name, kind = file[:-4].rsplit("-", 1)
    img = Image.open(os.path.join(src, file)).convert("RGBA")
    small = img.resize((img.width // 2, img.height // 2), Image.Resampling.LANCZOS)
    if kind == "loot":
        small.save(os.path.join(IMG, "loot", f"loot-weapon-3d-{name}.png"), optimize=True)
    elif kind == "top":
        small.save(os.path.join(IMG, "guns", f"gun-3d-{name}-top.png"), optimize=True)
    done.append(file)
print("finished", len(done), "gun images")
