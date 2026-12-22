"""
Prismfall player shading: a highlight-and-shade overlay that makes each player's
round body read as a sphere lit from the top-left, and a soft shadow that falls
to the bottom-right like the shadows of the 3D map art.

    python3 client/art/prismfall3d/player_shading.py
"""

import os

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "prismfall"))
S = 128

# sphere shading (image y points down; the sun is up-left and above)
y, x = np.mgrid[0:S, 0:S].astype(np.float32)
nx = (x + 0.5 - S / 2) / (S / 2 - 2)
ny = (y + 0.5 - S / 2) / (S / 2 - 2)
r2 = nx**2 + ny**2
inside = r2 < 1
nz = np.sqrt(np.clip(1 - r2, 0, 1))
light = np.array([-0.5, -0.55, 0.67])
light /= np.linalg.norm(light)
lambert = nx * light[0] + ny * light[1] + nz * light[2]
hi = np.clip((lambert - 0.72) / 0.28, 0, 1) ** 1.5 * 0.42
lo = np.clip((0.5 - lambert) / 0.6, 0, 1) ** 1.2 * 0.5
# soften the very edge so the outline of the outfit stays crisp
edge = np.clip((1 - np.sqrt(r2)) / 0.06, 0, 1)
rgba = np.zeros((S, S, 4), np.float32)
rgba[..., :3] = np.where((hi > lo)[..., None], 255.0, 10.0)
rgba[..., 3] = np.where(inside, np.maximum(hi, lo) * edge * 255, 0)
Image.fromarray(rgba.astype(np.uint8), "RGBA").save(os.path.join(OUT, "player-shade.png"), optimize=True)

# soft contact shadow, on a larger picture: the blur needs room, or it ends in a square
MARGIN = 28
W = S + 2 * MARGIN
d = np.zeros((W, W), np.float32)
d[MARGIN : MARGIN + S, MARGIN : MARGIN + S][(nx**2 / 0.85 + ny**2 / 0.85) < 1] = 1
shadow = Image.fromarray((d * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(9))
rgba = np.zeros((W, W, 4), np.uint8)
rgba[..., 0], rgba[..., 1], rgba[..., 2] = 12, 20, 40
rgba[..., 3] = (np.asarray(shadow, np.float32) * 0.5).astype(np.uint8)
Image.fromarray(rgba, "RGBA").save(os.path.join(OUT, "player-shadow.png"), optimize=True)
print("wrote player-shade.png and player-shadow.png")
