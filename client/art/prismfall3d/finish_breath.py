"""
Puts everything the Frostmaw makes on one sheet: the clouds of its breath (breath.py), the
ice somebody freezes into and the floes on the water (frozen.py), and the frost on those who
get cold (ferns.py).

    python3 client/art/prismfall3d/finish_breath.py BREATH_DIR FROZEN_DIR

writes client/public/img/prismfall/frost.webp (+ frost-low.webp) and client/src/objects/frostSheet.ts
"""

import glob
import math
import os
import sys

import numpy as np
from PIL import Image, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import ferns  # noqa: E402

CLIENT = os.path.normpath(os.path.join(HERE, "..", ".."))
BREATH, FROZEN = map(os.path.abspath, sys.argv[1:3])
WIDTH = 1600

# as in breath.py and frozen.py: units from side to side, pixels from side to side
PUFF = (2.6, 160)
BLOCK = (5.4, 240)
FLOE = (5.4, 216)
RIME = (2.2, 96)
SHARD = (1.67, 96)


def shrink(im, size):
    """resized with its alpha multiplied in, so no dark or bright rim appears"""
    a = np.asarray(im.convert("RGBA")).astype(np.float32) / 255
    a[..., :3] *= a[..., 3:]
    bands = [Image.fromarray(a[..., i]).resize((size, size), Image.LANCZOS) for i in range(4)]
    a = np.stack([np.asarray(b) for b in bands], -1).clip(0, 1)
    a[..., :3] = np.where(a[..., 3:] > 0.002, a[..., :3] / np.maximum(a[..., 3:], 0.002), 0)
    return Image.fromarray((a.clip(0, 1) * 255 + 0.5).astype(np.uint8), "RGBA")


def block(k):
    """clear in the middle, where the player is, milky at its rim, and white where the light hits it"""
    size = BLOCK[1]
    d = np.asarray(shrink(Image.open(os.path.join(FROZEN, f"block-{k}-dome.png")), size)).astype(np.float32) / 255
    y, x = np.mgrid[0:size, 0:size]
    r = np.hypot(x - size / 2 + 0.5, y - size / 2 + 0.5) / size * BLOCK[0]
    bright = np.clip((d[..., :3].mean(-1) - 0.5) / 0.42, 0, 1)
    rim = np.clip((r - 0.7) / 0.7, 0, 1)
    d = d.copy()
    d[..., 3] *= np.clip(0.3 + 0.5 * bright + 0.3 * rim, 0, 0.92)
    out = Image.fromarray((d * 255).astype(np.uint8), "RGBA")
    out.alpha_composite(shrink(Image.open(os.path.join(FROZEN, f"block-{k}-crown.png")), size))
    return out


def floe(k, part):
    """the rim with the water washing round it; the top thinning out, to run into the next floe's"""
    im = Image.open(os.path.join(FROZEN, f"floe-{k}-{part}.png")).convert("RGBA")
    ppu = im.width / FLOE[0]
    a = im.getchannel("A")
    if part == "top":
        # (cut back by a third of a unit, and soft from there on)
        inner = a.filter(ImageFilter.GaussianBlur(0.17 * ppu))
        inner = np.clip((np.asarray(inner).astype(np.float32) / 255 - 0.62) / 0.36, 0, 1)
        im.putalpha(Image.fromarray((inner * inner * (3 - 2 * inner) * 255).astype(np.uint8)))
        return shrink(im, FLOE[1])
    wash = np.asarray(a.filter(ImageFilter.GaussianBlur(0.13 * ppu))).astype(np.float32) / 255
    under = np.zeros((im.height, im.width, 4), np.uint8)
    under[..., :3] = (198, 236, 248)
    under[..., 3] = (np.clip(wash * 1.5, 0, 1) * 0.6 * 255).astype(np.uint8)
    out = Image.fromarray(under, "RGBA")
    out.alpha_composite(im)
    return shrink(out, FLOE[1])


def shard(k):
    """turning round its own middle, with nothing round it"""
    im = Image.open(os.path.join(FROZEN, f"shard-{k}.png"))
    x0, y0, x1, y1 = im.getchannel("A").getbbox()
    half = round(im.width * SHARD[0] / 2.2 / 2)
    cx, cy = (x0 + x1) // 2, (y0 + y1) // 2
    return shrink(im.crop((cx - half, cy - half, cx + half, cy + half)), SHARD[1])


def rime(stage):
    """frost on somebody's back: three stages, from a rim to nearly all of it"""
    size, big = RIME[1], 128
    when, ice = ferns.round_pane(big, 11)
    when, ice = np.asarray(when).astype(np.float32) / 255, np.asarray(ice).astype(np.float32) / 255
    y, x = np.mgrid[0:big, 0:big]
    r = np.hypot(x - big / 2 + 0.5, y - big / 2 + 0.5) / big * RIME[0]
    grown = (0.38, 0.72, 1.1)[stage]
    lines = np.clip(ice * 1.5, 0, 1) * np.clip((grown - when) / 0.12, 0, 1) * (when > 0)
    haze = np.clip((r - (0.8, 0.5, -0.5)[stage]) / 0.42, 0, 1) * (0.42, 0.52, 0.6)[stage]
    body = np.clip((1.03 - r) / 0.03, 0, 1)
    lit = np.clip(0.5 - 0.5 * ((x - big / 2) + (y - big / 2)) / (big / 2), 0, 1)
    alpha = np.maximum(lines * 0.95, haze) * body
    white = np.array([0.95, 0.99, 1.0])
    pale = np.array([0.5, 0.76, 0.95])
    part = np.clip(lines + 0.3 * lit, 0, 1)[..., None]
    rgb = pale + (white - pale) * part
    out = np.concatenate([rgb, alpha[..., None]], -1).astype(np.float32)
    return shrink(Image.fromarray((out * 255).astype(np.uint8), "RGBA"), size)


rows, x, y, tall = [], 0, 0, 0


def put(im):
    global x, y, tall
    if x + im.width > WIDTH:
        x, y, tall = 0, y + tall, 0
    rows.append((im, x, y))
    at = [x, y]
    x += im.width
    tall = max(tall, im.height)
    return at


films = []
frames = len(glob.glob(os.path.join(BREATH, "breath-0-*.png")))
pictures = {}
for v in range(3):
    for i in range(frames):
        im = Image.open(os.path.join(BREATH, f"breath-{v}-{i:02d}.png")).convert("RGBA")
        # the noise that eats the cloud away is grainy: the older, the softer
        soft = 1.4 + 2.4 * max(0.0, i / frames - 0.25)
        a = np.asarray(im.getchannel("A").filter(ImageFilter.GaussianBlur(soft))).astype(np.float32)
        # and a cloud has no outline: it thins out to its rim
        n = im.width
        y0, x0 = np.mgrid[0:n, 0:n]
        r = np.hypot(x0 - n / 2 + 0.5, y0 - n / 2 + 0.5) / n * PUFF[0]
        thin = np.clip((1.2 - r) / 0.75, 0, 1)
        im.putalpha(Image.fromarray((a * thin * thin * (3 - 2 * thin)).clip(0, 255).astype(np.uint8)))
        pictures[v, i] = shrink(im, PUFF[1])
# (the last ones are empty)
count = 1 + max(i for (v, i), im in pictures.items() if np.asarray(im)[..., 3].max() > 60)
for v in range(3):
    films.append(sum((put(pictures[v, i]) for i in range(count)), []))
x, y, tall = 0, y + tall, 0
blocks = sum((put(block(k)) for k in (1, 2)), [])
floes, tops = (sum((put(floe(k, part)) for k in (1, 2, 3)), []) for part in ("rim", "top"))
rimes = sum((put(rime(k)) for k in range(3)), [])
shards = sum((put(shard(k)) for k in range(1, 7)), [])
height = y + tall
sheet = Image.new("RGBA", (WIDTH, height))
for im, px, py in rows:
    sheet.paste(im, (px, py))
folder = os.path.join(CLIENT, "public", "img", "prismfall")
sheet.save(os.path.join(folder, "frost.webp"), quality=86, alpha_quality=88, method=6)
low = Image.new("RGBA", (WIDTH // 2, height // 2))
for im, px, py in rows:
    low.paste(shrink(im, im.width // 2), (px // 2, py // 2))
low.save(os.path.join(folder, "frost-low.webp"), quality=84, alpha_quality=86, method=6)


def spots(name, note, size, places):
    return [f"/** {note} */", f"export const {name} = {{ units: {size[0]}, size: {size[1]}, spots: [{', '.join(map(str, places))}] }};", ""]


lines = [
    "// Written by client/art/prismfall3d/finish_breath.py from the renders of breath.py and frozen.py.",
    "",
    'export const SHEET = { url: "img/prismfall/frost.webp", low: "img/prismfall/frost-low.webp" };',
    "",
    "// `units`: how wide a picture is in the game, `size`: how wide it is on the sheet,",
    "// `spots`: where they are on it (x, y, x, y, ...)",
    "",
    "/** a cloud of frozen breath, picture by picture, in several versions; its units are the cloud's own radius */",
    "export const PUFF = {",
    f"    units: {PUFF[0]},",
    f"    size: {PUFF[1]},",
    "    films: [",
    *(f"        [{', '.join(map(str, f))}]," for f in films),
    "    ],",
    "};",
    "",
    *spots("BLOCK", "the ice around somebody who froze solid", BLOCK, blocks),
    *spots("FLOE", "a plate of ice on the water: its rim ...", FLOE, floes),
    *spots("FLOE_TOP", "... and all that lies inside of it", FLOE, tops),
    *spots("RIME", "frost on somebody's back, more and more of it", RIME, rimes),
    *spots("SHARD", "splinters of ice", SHARD, shards),
]
open(os.path.join(CLIENT, "src", "objects", "frostSheet.ts"), "w").write("\n".join(lines).rstrip() + "\n")
print("sheet", sheet.size, "pictures", count, [os.path.getsize(os.path.join(folder, f)) // 1024 for f in ("frost.webp", "frost-low.webp")], "KB")
