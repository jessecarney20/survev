"""
Turns the camp's render (render_camp.py) into the start screen's picture, its lamps into the
list that the game lets twinkle, and its heights into what lets trees and roofs move when the
eye does:

    python3 client/art/prismfall3d/finish_camp.py OUT_DIR

writes client/public/img/lobby/camp.webp and camp-small.webp, and client/src/lobby/camp.ts
"""

import base64
import json
import os
import random
import sys

import numpy as np
from PIL import Image, ImageFilter

CLIENT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..")
out = sys.argv[1]
picture = os.path.join(CLIENT, "public", "img", "lobby", "camp%s.webp")
info = json.load(open(os.path.join(out, "camp-lights.json")))
X0, Y0, X1, Y1 = info["view"]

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
cx = (0 - X0) / (X1 - X0) * w
cy = (Y1 - 0) / (Y1 - Y0) * h
d = np.hypot((xx - cx) / w * 1.25, (yy - cy) / h * 0.9)
a *= (1.04 - 0.34 * np.clip((d - 0.12) / 0.75, 0, 1) ** 1.4)[..., None]
done = Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8))

# no graphics card has to take more than 4096 pixels: what is too much goes on the left, where
# only the forest behind the cabin is
ppu = w / (X1 - X0)
if w > 4096:
    x0 = X1 - int(4096 / ppu * 2) / 2
    done = done.crop((round((x0 - X0) * ppu), 0, w, h))
    X0 = x0
for name, size, quality in (("", 1, 82), ("-small", 2048 / done.width, 80)):
    pic = done if size == 1 else done.resize((round(done.width * size), round(done.height * size)), Image.LANCZOS)
    pic.save(picture % name, quality=quality, method=6)
    file = picture % name
    print("wrote", os.path.relpath(file), f"{pic.width}x{pic.height}", os.path.getsize(file) // 1024, "KB")

# all the lamps and the coloured bulbs, and a scattering of the hundreds of fairy lights
rng = random.Random(5)
lights, fairy = [], []
for x, y, reach, color, kind in info["lights"]:
    if kind == "smoke" or x <= X0:
        continue
    (fairy if kind == "bulb" and color == "#ffcf70" else lights).append((x, y, reach, color, kind))
rng.shuffle(fairy)
some = []
for f in fairy:
    if len(some) < 110 and all((f[0] - s[0]) ** 2 + (f[1] - s[1]) ** 2 > 0.8 for s in some):
        some.append(f)
lines = "\n".join(f'    [{x:g}, {y:g}, {reach:g}, 0x{color[1:]}, "{kind}"],' for x, y, reach, color, kind in lights + some)

# how high it is, twice a unit, without the steps at the edges of things
view = info["view"]
# (the snow lies a little below 0 in places)
high = np.array(json.load(open(os.path.join(out, "camp-heights.json"))), np.float32).clip(0)
most = float(high.max())
soft = Image.fromarray((high / most * 255 + 0.5).astype(np.uint8))
soft = soft.filter(ImageFilter.GaussianBlur(0.7 * (high.shape[1] - 1) / (view[2] - view[0])))
columns, rows = round((X1 - X0) * 2) + 1, round((Y1 - Y0) * 2) + 1
u = (np.linspace(X0, X1, columns) - view[0]) / (view[2] - view[0]) * (high.shape[1] - 1)
v = np.linspace(0, high.shape[0] - 1, rows)
grid = np.asarray(soft)[np.round(v).astype(int)[:, None], np.round(u).astype(int)[None, :]]
data = base64.b64encode(grid.tobytes()).decode()

code = os.path.join(CLIENT, "src", "lobby", "camp.ts")
open(code, "w").write(f"""// Written by client/art/prismfall3d/finish_camp.py: what the picture of the start screen's camp
// shows (in units from the middle of the rug), where its lamps are, and how high everything is.

export const CAMP_VIEW = {{ x0: {X0:g}, y0: {Y0:g}, x1: {X1:g}, y1: {Y1:g} }};

/** x, y, how far it glows, colour, what it is */
export const CAMP_LIGHTS: Array<[number, number, number, number, "fire" | "lamp" | "bulb"]> = [
{lines}
];

/** twice a unit, from the top left, 255 is `most` units */
export const CAMP_HEIGHTS = {{
    columns: {columns},
    rows: {rows},
    most: {most:.2f},
    data:
        "{data}",
}};
""")
print("wrote", os.path.relpath(code), len(lights) + len(some), "lights,", len(data) // 1024, "KB of heights")
