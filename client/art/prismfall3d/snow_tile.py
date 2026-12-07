"""
Seamless snow ground for Prismfall: soft wind drifts lit from the top-left
(the same sun as the 3D art), cold blue in the hollows and a few sparkles.

    python3 client/art/prismfall3d/snow_tile.py

writes client/public/img/prismfall/snow-tile.png (512 x 512, tiles in every direction).
"""

import os

import numpy as np
from PIL import Image

SIZE = 512
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "prismfall", "snow-tile.png"))


def periodic_noise(rng, falloff, lo_cut=0, stretch=(1.0, 1.0)):
    """Noise that wraps around: random spectrum, power-law falloff, inverse FFT."""
    fx = np.fft.fftfreq(SIZE)[None, :] * SIZE / stretch[0]
    fy = np.fft.fftfreq(SIZE)[:, None] * SIZE / stretch[1]
    f = np.sqrt(fx**2 + fy**2)
    f[0, 0] = 1
    amp = 1.0 / f**falloff
    amp[f < lo_cut] = 0
    phase = rng.uniform(0, 2 * np.pi, (SIZE, SIZE))
    field = np.real(np.fft.ifft2(amp * np.exp(1j * phase)))
    field -= field.mean()
    return field / np.abs(field).max()


rng = np.random.default_rng(7)
# long wind-blown drifts (stretched along one direction) plus small lumps
height = (
    periodic_noise(rng, 2.2, lo_cut=2, stretch=(1.0, 2.2)) * 1.0
    + periodic_noise(rng, 1.8, lo_cut=6) * 0.35
    + periodic_noise(rng, 1.2, lo_cut=40) * 0.025
)
gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
bump = 24.0
normal = np.dstack([-gx * bump, -gy * bump, np.ones_like(height)])
normal /= np.linalg.norm(normal, axis=2, keepdims=True)

# image coordinates: x right, y down; the sun is up and to the top-left
light = np.array([-0.62, -0.62, 0.48])
light /= np.linalg.norm(light)
lit = np.clip((normal * light).sum(axis=2), 0, 1)
flat = light[2]
shade = (lit - flat) * 0.5  # brighter facing the sun, darker away from it

base = np.array([214, 222, 232], dtype=np.float32)  # the island's snow colour
cold = np.array([176, 194, 222], dtype=np.float32)  # blue shade in the hollows
warm = np.array([246, 247, 250], dtype=np.float32)
t_dark = np.clip(-shade * 1.6, 0, 1)[..., None]
t_light = np.clip(shade * 2.0, 0, 1)[..., None]
color = base * (1 - t_dark) + cold * t_dark
color = color * (1 - t_light) + warm * t_light

# sparkles: a few tiny bright crystals catching the sun on the lit slopes
sparkle = rng.random((SIZE, SIZE))
mask = (sparkle > 0.9985) & (lit > flat)
color[mask] = [255, 255, 255]
glint = (sparkle > 0.9993) & (lit > flat)
for dy, dx in ((0, 1), (1, 0), (0, -1), (-1, 0)):
    nb = np.roll(np.roll(glint, dy, 0), dx, 1)
    color[nb] = color[nb] * 0.4 + np.array([255, 255, 255]) * 0.6

os.makedirs(os.path.dirname(OUT), exist_ok=True)
Image.fromarray(np.clip(color, 0, 255).astype(np.uint8), "RGB").save(OUT, optimize=True)
print("wrote", OUT)
