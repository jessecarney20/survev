"""
Review sheet for map props: each prop at gameplay size (1920x1080, normal zoom)
on snow, grass and dark water, with a Prism Warden standing beside it for
scale, so halos, contact shadows and how easily you can spot a player next to
the prop can be judged where they matter.

    python3 client/art/prismfall3d/review_props.py OUT.png name[:sprite_scale] ...

`name` is a map sprite (img/map/<name>.png, e.g. prismfall3d-pine-01-flat);
sprite_scale is the obstacle's img.scale (default 0.5 for 32 px per unit art).
"""

import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import review_players as RP  # noqa: E402

CELL_W, CELL_H = 520, 400


def main():
    out = sys.argv[1]
    items = []
    for arg in sys.argv[2:]:
        name, _, scale = arg.partition(":")
        items.append((name, float(scale or 0.5)))
    shade = RP.load("prismfall/player-shade.png")
    shadow = RP.load("prismfall/player-shadow.png")
    rows = list(RP.SURFACES)
    sheet = np.zeros((CELL_H * len(rows), CELL_W * len(items), 3), np.float32)
    for r, surf in enumerate(rows):
        sheet[r * CELL_H : (r + 1) * CELL_H] = RP.background(surf, CELL_W * len(items), CELL_H)
        for c, (name, scale) in enumerate(items):
            prop = RP.load(f"map/{name}.png")
            cx, cy = c * CELL_W + CELL_W * 0.42, r * CELL_H + CELL_H * 0.47
            RP.blit(sheet, RP.transform(prop, scale * RP.K, 0), cx, cy)
            # a player beside the prop, aiming at it
            RP.player(sheet, cx + 4.6 * 16 * RP.K, cy + 1.2 * 16 * RP.K, "prism-warden", 200, shade, shadow)
    img = Image.fromarray((sheet.clip(0, 1) * 255).astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 15)
    except OSError:
        font = ImageFont.load_default()
    for r, surf in enumerate(rows):
        for c, (name, _) in enumerate(items):
            draw.text((c * CELL_W + 8, r * CELL_H + 6), f"{name.replace('prismfall3d-', '')} on {surf}", fill=(20, 24, 34), font=font)
    img.save(out)
    print("wrote", out, img.size)


if __name__ == "__main__":
    main()
