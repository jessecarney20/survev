"""
Turns the layers rendered by lobby.py into the pictures of the start screen
(client/public/img/lobby/) and writes down where its lights are.

    python3 client/art/prismfall3d/finish_lobby.py RENDER_DIR [--look OUT.jpg]

The wood behind the clearing sinks into blue haze, and everything that shines gets a soft
glow. `depth.webp` says how much each part of the picture moves when the eye does.
`--look` puts it all in front of a painted sky instead, to look at.
"""

import json
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT = os.path.join(ROOT, "client", "public", "img", "lobby")
HAZE_NEAR = np.array([0.20, 0.27, 0.52])
HAZE_FAR = np.array([0.30, 0.36, 0.66])


def load(path):
    a = np.asarray(Image.open(path).convert("RGBA")).astype(np.float32) / 255
    return a[..., :3], a[..., 3:]


def blur(a, r):
    out = np.empty_like(a)
    for c in range(a.shape[2]):
        out[..., c] = np.asarray(Image.fromarray((np.clip(a[..., c], 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(r)), np.float32) / 255
    return out


def glow(rgb, alpha, size):
    """what is bright shines a little on what is next to it"""
    bright = np.clip(rgb.max(2, keepdims=True) - 0.8, 0, 1) / 0.2
    warm = np.clip((rgb[..., :1] - rgb[..., 2:]) * 1.6, 0, 1)
    src = rgb * bright * (0.25 + 0.75 * warm) * alpha
    k = size / 1200
    light = blur(src, 7 * k) * 0.4 + blur(src, 26 * k) * 0.36 + blur(src, 80 * k) * 0.3
    return 1 - (1 - rgb) * (1 - np.clip(light, 0, 1))


def near(d):
    rgb, alpha = load(os.path.join(d, "lobby-near.png"))
    far = np.asarray(Image.open(os.path.join(d, "lobby-depth.png")).convert("RGB")).astype(np.float32)[..., :1] / 255
    # (0 at 14 units, 1 at 90)
    dist = 14 + far * 76
    fog = 1 - np.exp(-np.clip(dist - 24, 0, None) / 38)
    haze = HAZE_NEAR + (HAZE_FAR - HAZE_NEAR) * np.clip((dist - 24) / 50, 0, 1)
    rgb = rgb * (1 - fog * 0.86) + haze * fog * 0.86
    rgb = glow(rgb, alpha, rgb.shape[0])
    return np.clip(rgb, 0, 1), alpha


def moves(d):
    """0 where the character stands, 1 endlessly far away (far_away in lobby.py)"""
    im = Image.open(os.path.join(d, "lobby-depth.png")).convert("RGBA")
    a = np.asarray(im).astype(np.float32) / 255
    dist = np.where(a[..., 3] > 0.5, 14 + a[..., 0] * 76, 90)
    much = np.clip(1 - 14.8827 / dist, 0, 1)
    small = Image.fromarray((much * 255 + 0.5).astype(np.uint8)).resize((880, 400), Image.BOX)
    # What is near takes a little of what is behind it along: edges move as one piece.
    small = small.filter(ImageFilter.MinFilter(7)).filter(ImageFilter.GaussianBlur(1.6))
    return np.asarray(small, np.float32)[..., None] / 255


def distant(d):
    rgb, alpha = load(os.path.join(d, "lobby-far.png"))
    h = rgb.shape[0]
    # the valley lies in mist, the peaks stand out of it
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    fog = 0.42 + 0.5 * np.clip((y - 0.3) / 0.2, 0, 1)
    heart = np.clip((rgb.max(2, keepdims=True) - 0.62) / 0.25, 0, 1)
    fog = fog * (1 - 0.75 * heart)
    rgb = rgb * (1 - fog) + HAZE_FAR * fog
    rgb = 1 - (1 - rgb) * (1 - blur(rgb * heart, 22 * h / 1200) * 0.5)
    return np.clip(rgb, 0, 1), alpha


def sky(w, h):
    y = np.linspace(0, 1, h, dtype=np.float32)[:, None, None]
    top, low = np.array([0.035, 0.05, 0.16]), np.array([0.24, 0.30, 0.60])
    a = np.repeat(top + (low - top) * np.clip(y / 0.5, 0, 1) ** 1.3, w, 1)
    x = np.linspace(0, 1, w, dtype=np.float32)[None, :, None]
    for k, (c, col) in enumerate(((0.16, (0.18, 0.95, 0.62)), (0.24, (0.45, 0.35, 0.95)))):
        wave = c + 0.05 * np.sin(x * 9 + k * 2) + 0.02 * np.sin(x * 23 + k)
        t = (wave - y) / 0.17
        a = a + np.array(col) * np.where((t > 0) & (t < 1), (1 - t) ** 2 * np.minimum(1, t * 14), 0) * 0.55
    return a


def over(a, rgb, alpha):
    return a * (1 - alpha) + rgb * alpha


def save(name, rgb, alpha, scale=1.0, quality=86):
    im = Image.fromarray((np.concatenate([rgb, alpha], 2) * 255 + 0.5).astype(np.uint8), "RGBA")
    if scale != 1:
        im = im.resize((round(im.width * scale), round(im.height * scale)), Image.LANCZOS)
    os.makedirs(OUT, exist_ok=True)
    path = os.path.join(OUT, name)
    im.save(path, quality=quality, method=6, alpha_quality=90)
    print(name, im.size, os.path.getsize(path) // 1024, "KB")


def main():
    d = sys.argv[1]
    n, na = near(d)
    f, fa = distant(d)
    if "--look" in sys.argv:
        a = over(over(sky(n.shape[1], n.shape[0]), f, fa), n, na)
        Image.fromarray((np.clip(a, 0, 1) * 255).astype(np.uint8)).save(sys.argv[sys.argv.index("--look") + 1], quality=90)
        return
    save("near.webp", n, na)
    save("near-small.webp", n, na, 0.5)
    save("far.webp", f, fa, 0.75)
    save("far-small.webp", f, fa, 0.4)
    m = moves(d)
    save("depth.webp", np.repeat(m, 3, 2), np.ones_like(m), quality=88)
    info = json.load(open(os.path.join(d, "lobby.json")))
    json.dump(info, open(os.path.join(ROOT, "client", "src", "lobby", "lights.json"), "w"), separators=(",", ":"))


if __name__ == "__main__":
    main()
