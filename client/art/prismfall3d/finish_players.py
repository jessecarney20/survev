"""
Turns players.py renders into the game's player sprites (same sizes as the
originals): img/player/player-{base,hands,feet}-3d.png, with a soft dark outline.

    python3 client/art/prismfall3d/finish_players.py RENDER_DIR
"""

import os
import sys

from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "player"))

for name, file, size, outline in (("body", "player-base-3d.png", 140, 3), ("hands", "player-hands-3d.png", 76, 3), ("feet", "player-feet-3d.png", 38, 2)):
    img = Image.open(os.path.join(sys.argv[1], f"{name}.png")).convert("RGBA").resize((size, size), Image.Resampling.LANCZOS)
    alpha = img.getchannel("A")
    ring = alpha.filter(ImageFilter.MaxFilter(outline * 2 + 1))
    out = Image.new("RGBA", img.size, (34, 30, 30, 0))
    out.putalpha(ring.point(lambda a: int(a * 0.85)))
    out.alpha_composite(img)
    out.save(os.path.join(OUT, file), optimize=True)
    print("wrote", file)

# the four Prismfall skins (already coloured, 160 px)
for name in ("prism-warden", "amethyst-drifter", "obsidian-ghost", "aurora-knight"):
    src = os.path.join(sys.argv[1], f"skin-{name}.png")
    if not os.path.exists(src):
        continue
    img = Image.open(src).convert("RGBA").resize((160, 160), Image.Resampling.LANCZOS)
    ring = img.getchannel("A").filter(ImageFilter.MaxFilter(7))
    out = Image.new("RGBA", img.size, (24, 22, 30, 0))
    out.putalpha(ring.point(lambda a: int(a * 0.85)))
    out.alpha_composite(img)
    out.save(os.path.join(OUT, f"player-base-3d-{name}.png"), optimize=True)
    print("wrote", f"player-base-3d-{name}.png")
