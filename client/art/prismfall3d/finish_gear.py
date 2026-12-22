"""
Turns the renders of gear.py and melee.py into game images:
  client/public/img/loot/loot-3d-<item>.png         an icon, 160 px on the long side
  client/public/img/loot/loot-melee-3d-<name>.png   a melee weapon's icon, 240 px on the long side
  client/public/img/guns/melee-3d-<name>.png        in the hands: in the frame of the stock picture,
                                                    with 6 px more on every side for the dark edge
  client/public/img/player/player-3d-<item>.png     a helmet, vest or backpack on a player, 64 px a unit
  client/public/img/proj/proj-3d-<name>.png         grenades and the like in the hand and in the air,
                                                    in the frame of the stock picture (6 px more too)

    python3 client/art/prismfall3d/finish_gear.py RENDER_DIR…

The names are listed for the game in shared/defs/gameObjects/itemPictures.ts.
"""

import os
import sys

from edge import edged
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
IMG = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img"))
MELEE = 240  # (ICON_SIZE in shared/defs/gameObjects/itemArt.ts)
ITEM = 160  # (ITEM_SIZE there)
SCALE = 4  # what is held is rendered four times as large
WORN = 6.25  # 400 px a unit → 64
BADGE = {"1xscope": "1x", "2xscope": "2x", "4xscope": "4x", "8xscope": "8x", "15xscope": "15x"}
BADGE_COLOR = {"1xscope": "#7f8da3", "2xscope": "#2aa7e8", "4xscope": "#22b573", "8xscope": "#a35bff", "15xscope": "#f2a51e"}


def seen(img):
    return img.getchannel("A").point(lambda v: 255 if v > 8 else 0).getbbox()


def shrink(img, w, h):
    return img.resize((max(1, round(w)), max(1, round(h))), Image.Resampling.LANCZOS)


def badge(img, text, color):
    """How far a scope sees, on a plate at its lower right."""
    k = 4
    w, h = (62 if len(text) == 2 else 80) * k, 46 * k
    plate = Image.new("RGBA", (w, h))
    d = ImageDraw.Draw(plate)
    d.rounded_rectangle((0, 0, w - 1, h - 1), 15 * k, fill=(16, 22, 40, 255))
    d.rounded_rectangle((3 * k, 3 * k, w - 1 - 3 * k, h - 1 - 3 * k), 12 * k, fill=color)
    font = ImageFont.truetype("/usr/share/fonts/opentype/inter/Inter-Bold.otf", 34 * k)
    d.text((w / 2, h / 2 - k), text, font=font, fill="white", anchor="mm", stroke_width=round(1.2 * k), stroke_fill=(16, 22, 40, 255))
    plate = shrink(plate, w / k, h / k)
    out = Image.new("RGBA", (ITEM, max(img.height, 110)))
    out.alpha_composite(img, ((ITEM - img.width) // 2, (out.height - img.height) // 2))
    out.alpha_composite(plate, (out.width - plate.width, out.height - plate.height))
    return out


def icon(img, size):
    img = img.crop(seen(img))
    img = edged(img, max(img.size) / (size - 6), True)
    img = img.crop(seen(img))
    k = size / max(img.size)
    return shrink(img, img.width * k, img.height * k)


def framed(img, scale):
    """On its dark edge, in the same frame."""
    w, h = img.size
    big = edged(img, scale, True)
    x, y = (big.width - w) // 2, (big.height - h) // 2
    return shrink(big.crop((x, y, x + w, y + h)), w / scale, h / scale)


for src in sys.argv[1:]:
    melee = any(f.endswith("-held.png") for f in os.listdir(src))
    for file in sorted(os.listdir(src)):
        if not file.endswith(".png"):
            continue
        name, kind = file[:-4].rsplit("-", 1)
        img = Image.open(os.path.join(src, file)).convert("RGBA")
        if kind == "icon":
            img = icon(img, MELEE if melee else ITEM)
            if name in BADGE:
                img = badge(img, BADGE[name], BADGE_COLOR[name])
            out = f"loot/loot-melee-3d-{name}.png" if melee else f"loot/loot-3d-{name}.png"
        elif kind == "held":
            img, out = framed(img, SCALE), f"guns/melee-3d-{name}.png"
        elif kind == "worn":
            img, out = framed(img, WORN), f"player/player-3d-{name}.png"
        elif kind == "thrown":
            img, out = framed(img, SCALE), f"proj/proj-3d-{name}.png"
        else:
            continue
        img.save(os.path.join(IMG, out), optimize=True)
        print(out, *img.size)
