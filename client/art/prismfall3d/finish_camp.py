"""
Turns the camp's render (render_camp.py) into the Loadout screen's picture, and its lamps
into the list that the game lets twinkle:

    python3 client/art/prismfall3d/finish_camp.py OUT_DIR

writes client/public/img/prismfall/loadout-camp.webp and client/src/ui/loadoutCamp.ts
"""

import json
import os
import random
import sys

import numpy as np
from PIL import Image, ImageFilter

CLIENT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
out = sys.argv[1]
picture = os.path.join(CLIENT, "public", "img", "prismfall", "loadout-camp.webp")

img = Image.open(os.path.join(out, "camp.png")).convert("RGB")
a = np.asarray(img).astype(np.float32) / 255
w, h = img.size

# the lights bloom a little into the cold air
bright = np.clip(a - 0.72, 0, 1) * 1.6
glow = np.zeros_like(a)
for radius, amount in ((w / 420, 0.5), (w / 130, 0.45), (w / 45, 0.35)):
    layer = Image.fromarray((np.clip(bright, 0, 1) * 255).astype(np.uint8)).filter(ImageFilter.GaussianBlur(radius))
    glow += np.asarray(layer).astype(np.float32) / 255 * amount
a = 1 - (1 - a) * (1 - np.clip(glow, 0, 1))

# darker towards the edges, brightest where you stand
yy, xx = np.mgrid[0:h, 0:w]
view = json.load(open(os.path.join(out, "camp-lights.json")))["view"]
cx = (0 - view[0]) / (view[2] - view[0]) * w
cy = (view[3] - 0) / (view[3] - view[1]) * h
d = np.hypot((xx - cx) / w * 1.25, (yy - cy) / h * 0.9)
a *= (1.04 - 0.34 * np.clip((d - 0.12) / 0.75, 0, 1) ** 1.4)[..., None]
Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).save(picture, quality=80, method=6)
print("wrote", os.path.relpath(picture), f"{w}x{h}", os.path.getsize(picture) // 1024, "KB")

# all the lamps and the coloured bulbs, and a scattering of the hundreds of fairy lights
rng = random.Random(5)
lights, fairy = [], []
for x, y, reach, color, kind in json.load(open(os.path.join(out, "camp-lights.json")))["lights"]:
    if kind == "smoke":
        continue
    (fairy if kind == "bulb" and color == "#ffcf70" else lights).append((x, y, reach, color, kind))
rng.shuffle(fairy)
some = []
for f in fairy:
    if len(some) < 110 and all((f[0] - s[0]) ** 2 + (f[1] - s[1]) ** 2 > 0.8 for s in some):
        some.append(f)
lines = "\n".join(f'    [{x:g}, {y:g}, {reach:g}, 0x{color[1:]}, "{kind}"],' for x, y, reach, color, kind in lights + some)
code = os.path.join(CLIENT, "src", "ui", "loadoutCamp.ts")
open(code, "w").write(f"""// Written by client/art/prismfall3d/finish_camp.py: what the Loadout screen's picture shows
// (in units from the middle of the rug) and where its lamps are.

export const CAMP_VIEW = {{ x0: {view[0]:g}, y0: {view[1]:g}, x1: {view[2]:g}, y1: {view[3]:g} }};

/** x, y, how far it glows, colour, what it is */
export const CAMP_LIGHTS: Array<[number, number, number, number, "fire" | "lamp" | "bulb"]> = [
{lines}
];
""")
print("wrote", os.path.relpath(code), len(lights) + len(some), "lights")
