"""
Review sheet for player art: draws players the way the game does, at gameplay
size, turned through eight directions on snow, grass and dark water.

- body: 0.25 scale, turned with the aim; fists: 0.175 scale at the idle fist
  pose (14, +-12.25), turned with the body; the world-fixed shading overlay on
  top of the body (not turned); the soft drop shadow underneath.
- 1920x1080 at normal zoom (1x scope) is 34.29 screen px per game unit, 16 of
  the game's sprite px per unit, so every sprite is scaled by 34.29 / 16.

    python3 client/art/prismfall3d/review_players.py OUT.png [outfit ...]

Outfits: default (tinted like the base outfit), prism-warden, amethyst-drifter,
obsidian-ghost, aurora-knight.
"""

import math
import os
import sys

import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
PUB = os.environ.get("REVIEW_IMG_DIR") or os.path.normpath(os.path.join(HERE, "..", "..", "public", "img"))
SCREEN_PPU = 1080 / 2 / 28 * 16 / 16  # 1x scope: half the larger screen side covers 28 units
K = (1920 / 2 / 28) / 16  # screen px per sprite px at scale 1

OUTFITS = {
    "default": ("player/player-base-3d.png", 0xF8C574, "player/player-hands-3d.png", 0xF8C574),
    "prism-warden": ("player/player-base-3d-prism-warden.png", 0xFFFFFF, "player/player-hands-3d-prism-warden.png", 0xFFFFFF),
    "amethyst-drifter": ("player/player-base-3d-amethyst-drifter.png", 0xFFFFFF, "player/player-hands-3d.png", 0x2A1245),
    "obsidian-ghost": ("player/player-base-3d-obsidian-ghost.png", 0xFFFFFF, "player/player-hands-3d.png", 0x1E1F24),
    "aurora-knight": ("player/player-base-3d-aurora-knight.png", 0xFFFFFF, "player/player-hands-3d.png", 0xE9E4D8),
}
SURFACES = {
    "snow": None,  # the game's snow tile
    "grass": (128, 175, 73),
    "dark water": (36, 62, 82),
}


def load(path, tint=0xFFFFFF):
    a = np.asarray(Image.open(os.path.join(PUB, path)).convert("RGBA"), np.float32) / 255
    t = np.array([(tint >> 16) & 255, (tint >> 8) & 255, tint & 255], np.float32) / 255
    a[..., :3] *= t
    return a


def premul(a):
    p = a.copy()
    p[..., :3] *= p[..., 3:4]
    return p


def transform(img, scale, angle_deg):
    """Scale and rotate a straight-alpha sprite around its centre (premultiplied filtering)."""
    p = premul(img)
    h, w = p.shape[:2]
    size = (max(1, round(w * scale)), max(1, round(h * scale)))
    chans = []
    for c in range(4):
        ch = Image.fromarray(p[..., c], "F").resize(size, Image.Resampling.LANCZOS)
        ch = ch.rotate(angle_deg, resample=Image.Resampling.BICUBIC, expand=True)
        chans.append(np.asarray(ch, np.float32))
    return np.stack(chans, -1).clip(0, 1)


def blit(canvas, pre, cx, cy):
    """Alpha-composite a premultiplied sprite centred at (cx, cy)."""
    h, w = pre.shape[:2]
    x0, y0 = int(round(cx - w / 2)), int(round(cy - h / 2))
    x1, y1 = x0 + w, y0 + h
    cx0, cy0 = max(0, x0), max(0, y0)
    cx1, cy1 = min(canvas.shape[1], x1), min(canvas.shape[0], y1)
    if cx1 <= cx0 or cy1 <= cy0:
        return
    src = pre[cy0 - y0 : cy1 - y0, cx0 - x0 : cx1 - x0]
    dst = canvas[cy0:cy1, cx0:cx1]
    dst[..., :3] = src[..., :3] + dst[..., :3] * (1 - src[..., 3:4])


def player(canvas, cx, cy, outfit, aim_deg, shade, shadow):
    body_path, body_tint, hand_path, hand_tint = OUTFITS[outfit]
    body = load(body_path, body_tint)
    hand = load(hand_path, hand_tint)
    # drop shadow (not turned), offset (3.5, 4.5) sprite px
    blit(canvas, transform(shadow, 0.3 * K, 0), cx + 3.5 * K, cy + 4.5 * K)
    # body turned with the aim (image rotation is counter-clockwise; screen aim is clockwise)
    blit(canvas, transform(body, 0.25 * K, -aim_deg), cx, cy)
    blit(canvas, transform(shade, 0.27 * K, 0), cx, cy)
    a = math.radians(aim_deg)
    for hy in (-12.25, 12.25):
        hx = 14
        rx = (hx * math.cos(a) - hy * math.sin(a)) * K
        ry = (hx * math.sin(a) + hy * math.cos(a)) * K
        blit(canvas, transform(hand, 0.175 * K, -aim_deg), cx + rx, cy + ry)


def background(kind, w, h):
    if SURFACES[kind] is None:
        tile = Image.open(os.path.join(PUB, "prismfall", "snow-tile.png")).convert("RGB")
        # the game draws the snow tile at its own world scale; at review size keep it 1:1
        bg = Image.new("RGB", (w, h))
        for y in range(0, h, tile.height):
            for x in range(0, w, tile.width):
                bg.paste(tile, (x, y))
        arr = np.asarray(bg, np.float32) / 255
    else:
        arr = np.ones((h, w, 3), np.float32) * (np.array(SURFACES[kind], np.float32) / 255)
    return arr


def main():
    out = sys.argv[1]
    outfits = sys.argv[2:] or list(OUTFITS)
    shade = np.asarray(Image.open(os.path.join(PUB, "prismfall", "player-shade.png")).convert("RGBA"), np.float32) / 255
    shadow = np.asarray(Image.open(os.path.join(PUB, "prismfall", "player-shadow.png")).convert("RGBA"), np.float32) / 255
    cell = 110
    label_w = 150
    rows = [(o, s) for o in outfits for s in SURFACES]
    sheet_w = label_w + cell * 8
    canvas = np.zeros((cell * len(rows), sheet_w, 3), np.float32)
    for r, (outfit, surf) in enumerate(rows):
        canvas[r * cell : (r + 1) * cell] = background(surf, sheet_w, cell)
        for d in range(8):
            player(canvas, label_w + d * cell + cell / 2, r * cell + cell / 2, outfit, d * 45, shade, shadow)
    img = Image.fromarray((canvas.clip(0, 1) * 255).astype(np.uint8), "RGB")
    draw = ImageDraw.Draw(img)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 13)
    except OSError:
        font = ImageFont.load_default()
    for r, (outfit, surf) in enumerate(rows):
        draw.rectangle((0, r * cell, label_w - 8, (r + 1) * cell), fill=(18, 20, 28))
        draw.text((8, r * cell + cell / 2 - 16), outfit, fill=(255, 214, 102), font=font)
        draw.text((8, r * cell + cell / 2 + 2), surf, fill=(200, 205, 215), font=font)
    img.save(out)
    print("wrote", out, img.size)


if __name__ == "__main__":
    main()
