"""
Seamless snow ground for Prismfall and the North Pole: stylized, calm snow.

From the gameplay camera the ground fills most of the screen, so it has to stay
quiet: a soft white-blue base, a few long wind ripples lit from the top-left
(the island's key light) with cool blue on their shaded side, and a rare
sparkle. No fine grain: grain is what made the old ground look like a photo.

1024 x 1024 pixels for 32 game units (32 px per unit, like the 3D art), tiling
in every direction.

    python3 client/art/prismfall3d/snow_tile.py
"""

import os

import numpy as np
from PIL import Image

SIZE = 1024
UNITS = 32  # keep in step with groundTexture.unitsPerTile in the map defs
HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "prismfall", "snow-tile.png"))


def periodic_noise(rng, falloff, lo_cut=0.0, hi_cut=None, stretch=(1.0, 1.0)):
    """Noise that wraps around: random spectrum, power-law falloff, inverse FFT."""
    fx = np.fft.fftfreq(SIZE)[None, :] * SIZE / stretch[0]
    fy = np.fft.fftfreq(SIZE)[:, None] * SIZE / stretch[1]
    f = np.sqrt(fx**2 + fy**2)
    f[0, 0] = 1
    amp = 1.0 / f**falloff
    amp[f < lo_cut] = 0
    if hi_cut is not None:
        amp *= np.exp(-((f / hi_cut) ** 2))
    phase = rng.uniform(0, 2 * np.pi, (SIZE, SIZE))
    field = np.real(np.fft.ifft2(amp * np.exp(1j * phase)))
    field -= field.mean()
    return field / np.abs(field).max()


rng = np.random.default_rng(20261208)

# 1) very large, very soft value drift (a few percent)
drift = periodic_noise(rng, 2.6, lo_cut=1, hi_cut=6)

# 2) long wind ripples: stretched along x, smooth (no high frequencies)
ripples = periodic_noise(rng, 1.8, lo_cut=2, hi_cut=11, stretch=(1.0, 3.2))
lumps = periodic_noise(rng, 2.2, lo_cut=2, hi_cut=7)
height = ripples * 0.75 + lumps * 0.5

gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 0.5
gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 0.5
bump = 26.0
normal = np.dstack([-gx * bump, -gy * bump, np.ones_like(height)])
normal /= np.linalg.norm(normal, axis=2, keepdims=True)

# image coordinates: x right, y down; the key light is up and to the left
light = np.array([-0.62, -0.62, 0.48])
light /= np.linalg.norm(light)
lit = (normal * light).sum(axis=2)
shade = np.clip((lit - light[2]) * 1.6, -1, 1)

base = np.array([233, 239, 246], np.float32)  # lit snow
cold = np.array([196, 210, 232], np.float32)  # shaded side of a ripple
glow = np.array([250, 252, 255], np.float32)  # the sun side of a ripple
t_dark = np.clip(-shade, 0, 1)[..., None] ** 1.1 * 0.42
t_light = np.clip(shade, 0, 1)[..., None] * 0.45
color = base * (1 - t_dark) + cold * t_dark
color = color * (1 - t_light) + glow * t_light
color *= (1.0 + drift * 0.022)[..., None]

# 3) a whisper of fine variation so large areas never band (far below grain)
color += periodic_noise(rng, 1.0, lo_cut=60)[..., None] * 1.2

# 4) rare sparkles on the sunny slopes
sparkle = rng.random((SIZE, SIZE))
mask = (sparkle > 0.99975) & (shade > 0.1)
for dy, dx, k in ((0, 0, 1.0), (0, 1, 0.45), (1, 0, 0.45), (0, -1, 0.45), (-1, 0, 0.45)):
    nb = np.roll(np.roll(mask, dy, 0), dx, 1)
    color[nb] = color[nb] * (1 - k) + 255 * k

os.makedirs(os.path.dirname(OUT), exist_ok=True)
Image.fromarray(np.clip(color, 0, 255).astype(np.uint8), "RGB").save(OUT, optimize=True)
print("wrote", OUT)
