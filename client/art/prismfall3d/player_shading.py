"""
The soft shadow under players on Prismfall, falling to the bottom-right like the shadows of
the 3D map art (client/public/img/prismfall/player-shadow.png).

    python3 client/art/prismfall3d/player_shading.py
"""

import os

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "prismfall"))
# (a player is 128 px wide in it; the blur needs room, or it ends in a square)
S = 128
MARGIN = 28

y, x = np.mgrid[0:S, 0:S].astype(np.float32)
nx = (x + 0.5 - S / 2) / (S / 2 - 2)
ny = (y + 0.5 - S / 2) / (S / 2 - 2)
W = S + 2 * MARGIN
d = np.zeros((W, W), np.float32)
d[MARGIN : MARGIN + S, MARGIN : MARGIN + S][(nx**2 / 0.85 + ny**2 / 0.85) < 1] = 1
shadow = Image.fromarray((d * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(9))
rgba = np.zeros((W, W, 4), np.uint8)
rgba[..., 0], rgba[..., 1], rgba[..., 2] = 12, 20, 40
rgba[..., 3] = (np.asarray(shadow, np.float32) * 0.5).astype(np.uint8)
Image.fromarray(rgba, "RGBA").save(os.path.join(OUT, "player-shadow.png"), optimize=True)
print("wrote player-shadow.png")
