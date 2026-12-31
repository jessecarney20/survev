"""
Turns drop.py renders into game sprites (client/public/img/map/prismfall3d-drop-*.png and
prismfall3d-supply-*.png): halves them, and makes the soft shadows and the clouds the
sleigh flies over.

    python3 client/art/prismfall3d/finish_drop.py RENDER_DIR
"""

import glob
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "map"))
SRC = sys.argv[1]
SHADOW = (14, 22, 44)


def half(img, by=2):
    return img.resize((round(img.width / by), round(img.height / by)), Image.Resampling.LANCZOS, reducing_gap=3.0)


def save(img, name):
    img.save(os.path.join(OUT, f"prismfall3d-{name}.png"), optimize=True)
    print("wrote", name, img.size)


def shadow(src, name, by, soften, strength):
    """its outline on the ground far below: small and soft, the game stretches it to size"""
    path = os.path.join(SRC, f"{src}.png")
    if not os.path.exists(path):
        return
    a = Image.open(path).convert("RGBA").getchannel("A")
    a = a.filter(ImageFilter.GaussianBlur(soften * by))
    a = half(a, by)
    out = Image.new("RGBA", a.size, (*SHADOW, 0))
    out.putalpha(a.point(lambda v: int(v * strength)))
    save(out, name)


# (the crates in supply-*-0.png are render_all.py's, and finish.py's work)
for path in sorted(glob.glob(os.path.join(SRC, "drop-*.png")) + glob.glob(os.path.join(SRC, "supply-sleigh.png")) + glob.glob(os.path.join(SRC, "supply-chute*.png"))):
    save(half(Image.open(path).convert("RGBA")), os.path.splitext(os.path.basename(path))[0])

shadow("drop-sleigh", "drop-sleigh-shadow", 8, 1.6, 0.5)
shadow("drop-deer-0", "drop-deer-shadow", 6, 1.3, 0.5)
shadow("drop-chute-red", "drop-chute-shadow", 6, 2.2, 0.55)
shadow("supply-sleigh", "supply-sleigh-shadow", 8, 1.6, 0.5)


# ------------------------------------------------------------------ clouds


def blur(a, sigma):
    """a soft blur of a float picture (8 bits would leave rings in the shading)"""
    fy, fx = np.fft.fftfreq(a.shape[0])[:, None], np.fft.rfftfreq(a.shape[1])[None, :]
    return np.fft.irfft2(np.fft.rfft2(a) * np.exp(-2 * (np.pi * sigma) ** 2 * (fx * fx + fy * fy)), a.shape).astype(np.float32)


def cloud(name, seed, w=420, h=250, puffs=34):
    """A heap of soft balls seen from above, lit from above: white tops, blue-grey between them."""
    rng = np.random.default_rng(seed)
    k = 2
    W, H = w * k, h * k
    yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
    top = np.zeros((H, W), np.float32)
    for i in range(puffs):
        # along a lazy arc, thick in the middle
        t = rng.uniform(-1, 1)
        spread = (1 - t * t) ** 0.5
        r = (0.07 + 0.13 * spread * rng.uniform(0.35, 1)) * W
        cx = W / 2 + t * (W * 0.5 - r * 1.05)
        cy = H / 2 + rng.normal(0, 0.16) * spread * H + 0.06 * H * np.sin(t * 2.4 + seed)
        cy = np.clip(cy, r + 0.04 * H, H - r - 0.04 * H)
        d2 = ((xx - cx) ** 2 + ((yy - cy) * 1.12) ** 2) / (r * r)
        dome = np.sqrt(np.clip(1 - d2, 0, None)) * r
        # (smooth maximum: the balls melt into each other)
        s = 0.03 * W
        top = np.where(dome > 0, s * np.logaddexp(top / s, dome / s) - s * np.log(2) * np.exp(-top / s), top)
    z = np.clip(blur(top, 2.2 * k) / top.max(), 0, 1)
    # wisps at the edge
    noise = np.zeros((H, W), np.float32)
    for size, amp in ((9, 0.5), (18, 0.3), (40, 0.2)):
        n = Image.fromarray((rng.random((max(2, size * H // W), size)) * 255).astype(np.uint8)).resize((W, H), Image.Resampling.BICUBIC)
        noise += np.asarray(n, np.float32) / 255 * amp
    alpha = np.clip((z - 0.1 - 0.16 * (noise - 0.5)) / 0.42, 0, 1)
    alpha = alpha * alpha * (3 - 2 * alpha)
    gy, gx = np.gradient(z * 0.42 * W)
    up = 1 / np.sqrt(gx * gx + gy * gy + 1)
    # (a little more light from the top left, like everything else on the map)
    side = np.clip((gx * 0.7 + gy * 0.7) * up, -1, 1)
    light = np.clip(0.42 * up + 0.42 * z + 0.2 * side + 0.16 * (noise - 0.5) + 0.12, 0, 1)
    lo, hi = np.array((150, 174, 214), np.float32), np.array((255, 255, 255), np.float32)
    rgba = np.zeros((H, W, 4), np.uint8)
    rgba[..., :3] = np.clip(lo + (hi - lo) * light[..., None], 0, 255).astype(np.uint8)
    rgba[..., 3] = (alpha * 235).astype(np.uint8)
    save(half(Image.fromarray(rgba, "RGBA"), k), name)


cloud("drop-cloud-0", 3)
cloud("drop-cloud-1", 11, w=360, h=230, puffs=26)
cloud("drop-cloud-2", 20, w=300, h=180, puffs=20)


def cloud_sea(path, seed=5, size=1024, k=1):
    """The sea of clouds the flight starts over: one tile (128 units wide) that repeats without
    a seam. Its alpha is how high the clouds stand, so when the solid layer behind it goes away
    the gaps open between the heaps first."""
    rng = np.random.default_rng(seed)
    N = size * k
    top = np.zeros((N, N), np.float32)
    s = 0.012 * N
    heaps = rng.random((26, 2)) * N
    for i in range(900):
        # small balls crowd round the big ones
        big = i < 70
        r = (rng.uniform(0.06, 0.115) if big else 0.014 + 0.05 * rng.random() ** 2.2) * N
        if big:
            cx, cy = heaps[i % 26] + rng.normal(0, 0.06, 2) * N
        else:
            cx, cy = heaps[rng.integers(26)] + rng.normal(0, 0.115, 2) * N
        x0, x1, y0, y1 = int(cx - r) - 1, int(cx + r) + 2, int(cy - r) - 1, int(cy + r) + 2
        xs, ys = np.arange(x0, x1), np.arange(y0, y1)
        d2 = ((xs[None, :] - cx) ** 2 + (ys[:, None] - cy) ** 2) / (r * r)
        # (the small ones sit on the shoulders of the big ones)
        dome = (np.sqrt(np.clip(1 - d2, 0, None)) * r * (1 if big else 1.15)).astype(np.float32)
        idx = np.ix_(ys % N, xs % N)
        base = top[idx]
        lift = 0 if big else 0.62 * base[(ys.size // 2), (xs.size // 2)]
        ball = np.where(dome > 0, dome + lift, 0)
        top[idx] = np.where(ball > 0, s * np.logaddexp(base / s, ball / s) - s * np.log(2) * np.exp(-np.maximum(base, 0) / s), base)
    z = blur(top, 3.2 * k)
    z = np.clip(z / np.quantile(z, 0.995), 0, 1)
    # fine crumbs, made in the frequency domain so they repeat too
    f = np.hypot(np.fft.fftfreq(N)[:, None], np.fft.rfftfreq(N)[None, :]) * N
    spec = np.fft.rfft2(rng.standard_normal((N, N))) / np.maximum(f, 1) ** 2.3 * (f > 4)
    crumbs = np.fft.irfft2(spec, (N, N)).astype(np.float32)
    crumbs /= np.abs(crumbs).max()
    height = z * 0.16 * N + crumbs * 0.02 * N
    gy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2
    gx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2
    up = 1 / np.sqrt(gx * gx + gy * gy + 1)
    side = np.clip((gx * 0.62 + gy * 0.78) * up, -1, 1)
    # the hollows are darker than the slopes alone would make them
    hollow = np.clip((blur(z, 0.03 * N) - z) * 2.2, 0, 1)
    light = np.clip(0.26 * up + 0.5 * z + 0.4 * side - 0.3 * hollow + 0.1, 0, 1)
    stops = np.array([[118, 146, 198], [176, 197, 230], [232, 240, 252], [255, 253, 247]], np.float32)
    pos = np.clip(light, 0, 1) * 3
    i0 = np.minimum(pos.astype(int), 2)
    t = (pos - i0)[..., None]
    rgba = np.zeros((N, N, 4), np.uint8)
    rgba[..., :3] = np.clip(stops[i0] * (1 - t) + stops[i0 + 1] * t, 0, 255).astype(np.uint8)
    a = np.clip((z + 0.16 * crumbs - 0.16) / 0.3, 0, 1)
    rgba[..., 3] = (a * a * (3 - 2 * a) * 255).astype(np.uint8)
    img = Image.fromarray(rgba, "RGBA")
    img.save(path, quality=86, method=6, exact=True)
    print("wrote", os.path.basename(path), img.size, os.path.getsize(path) // 1024, "KB")


cloud_sea(os.path.join(OUT, "..", "prismfall", "cloud-tile.webp"))
