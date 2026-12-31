"""
Turns players.py renders into player sprites, the same sizes as the original art
so every hand position, scale and rotation centre stays the same:

- bodies: player-base-3d*.png, 140 px: a 63.5 px shell and a 3 px dark outline,
  66.5 px in all like the original body;
- fists: player-hands-3d*.png, 76 px, with a dark outline ring like the original
  fists (fill radius 30.5 px, outline out to 36 px);
- feet: player-feet-3d.png, 38 px.

The Frost Golem's go into the game (img/player). Players are the classic flat
circles there, so the other bodies stay in RENDER_DIR/finished.

Downscaling is done on premultiplied colour, so edges never pick up a dark or
white halo.

    python3 client/art/prismfall3d/finish_players.py RENDER_DIR
"""

import glob
import os
import sys

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "player"))
SRC = sys.argv[1]
IN_GAME = "-frost-golem"

SIZES = {"player-base": 140, "player-hands": 76, "player-feet": 38}
# outline radius (px) of each sprite kind, and its colour (default, or per sprite)
OUTLINE_R = {"player-base": 66.5, "player-hands": 36.0}
OUTLINE = {
    "player-base-3d": (58, 58, 62),
    "player-hands-3d": (52, 52, 56),
    "player-base-3d-prism-warden": (10, 13, 28),
    "player-hands-3d-prism-warden": (13, 16, 32),
    "player-base-3d-amethyst-drifter": (26, 10, 44),
    "player-base-3d-obsidian-ghost": (8, 8, 10),
    "player-base-3d-aurora-knight": (92, 86, 74),
    "player-base-3d-frost-golem": (18, 52, 82),
    "player-hands-3d-frost-golem": (18, 52, 82),
}


def downscale(img, size):
    """Lanczos on premultiplied RGBA, then back to straight alpha."""
    a = np.asarray(img, np.float32) / 255.0
    pre = a.copy()
    pre[..., :3] *= a[..., 3:4]
    chans = []
    for c in range(4):
        ch = Image.fromarray(pre[..., c], "F").resize((size, size), Image.Resampling.LANCZOS)
        chans.append(np.asarray(ch, np.float32))
    out = np.stack(chans, -1).clip(0, 1)
    alpha = out[..., 3:4]
    out[..., :3] = np.where(alpha > 1e-4, out[..., :3] / np.maximum(alpha, 1e-4), 0)
    return out


def outline_disc(rgba, color, radius):
    """A dark disc behind the sprite out to `radius`, with a soft 1 px edge."""
    n = rgba.shape[0]
    y, x = np.mgrid[0:n, 0:n].astype(np.float32)
    d = np.hypot(x + 0.5 - n / 2, y + 0.5 - n / 2)
    ring_a = np.clip(radius - d + 0.5, 0, 1)
    base = np.zeros_like(rgba)
    base[..., 0], base[..., 1], base[..., 2] = (c / 255 for c in color)
    base[..., 3] = ring_a
    # the fist over its outline
    fa = rgba[..., 3:4]
    out = np.empty_like(rgba)
    out[..., 3:4] = fa + base[..., 3:4] * (1 - fa)
    out[..., :3] = (rgba[..., :3] * fa + base[..., :3] * base[..., 3:4] * (1 - fa)) / np.maximum(out[..., 3:4], 1e-4)
    return out


def save(arr, path):
    Image.fromarray((arr.clip(0, 1) * 255 + 0.5).astype(np.uint8), "RGBA").save(path, optimize=True)
    print("wrote", os.path.relpath(path, os.path.join(HERE, "..", "..")))


for src in sorted(glob.glob(os.path.join(SRC, "player-*.png"))):
    name = os.path.splitext(os.path.basename(src))[0]
    kind = next(k for k in SIZES if name.startswith(k))
    arr = downscale(Image.open(src).convert("RGBA"), SIZES[kind])
    if kind in OUTLINE_R:
        default = OUTLINE[f"{kind}-3d"]
        arr = outline_disc(arr, OUTLINE.get(name, default), OUTLINE_R[kind])
    out = OUT if name.endswith(IN_GAME) else os.path.join(SRC, "finished")
    os.makedirs(out, exist_ok=True)
    save(arr, os.path.join(out, f"{name}.png"))
