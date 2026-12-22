"""
Frost ferns, the way they grow on a window: stems creep in from the edge, and every stem
sends out side branches at sixty degrees that do the same.

    python3 client/art/prismfall3d/ferns.py        (writes client/public/img/prismfall/frost-ferns.webp)

The picture isn't one to look at: its upper half says how thick the ice is at each place, its
lower half when it freezes over there (black: never, dark: at once, white: last). The game lets
the frost grow over the screen with that (client/src/chillScreen.ts). finish_breath.py takes the
frost on cold players from here too.
"""

import heapq
import math
import os
import random

from PIL import Image, ImageChops, ImageDraw, ImageFilter

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "prismfall"))


class Pane:
    """
    All stems grow at the same pace, a step at a time, and each stops where it meets the
    ice of another: that is what makes frost look like frost and not like a net.
    """

    CELL = 2.5

    def __init__(self, w, h, seed, ss=2):
        self.size, self.ss = (w, h), ss
        self.rng = random.Random(seed)
        self.tips, self.owner, self.lines, self.count = [], {}, [], 0

    def sprout(self, x, y, angle, length, width, start=0.0, depth=0, parents=()):
        rng = self.rng
        self.count += 1
        tip = {
            "x": x, "y": y, "angle": angle, "length": length, "width": width, "depth": depth, "gone": 0.0, "since": 0.0,
            "bend": rng.uniform(-0.01, 0.01), "gap": max(5.5, 12.0 - 2.6 * depth) * rng.uniform(0.85, 1.2),
            "side": rng.choice((-1, 1)), "own": (*parents, self.count), "id": self.count,
        }
        heapq.heappush(self.tips, (start, self.count, tip))

    def taken(self, x, y, own):
        cx, cy = int(x / self.CELL), int(y / self.CELL)
        for ax in (cx - 1, cx, cx + 1):
            for ay in (cy - 1, cy, cy + 1):
                if self.owner.get((ax, ay), own[-1]) not in own:
                    return True
        return False

    def grow(self, step=2.5):
        rng = self.rng
        while self.tips:
            when, n, t = heapq.heappop(self.tips)
            nx, ny = t["x"] + math.cos(t["angle"]) * step, t["y"] + math.sin(t["angle"]) * step
            ahead = (nx + math.cos(t["angle"]) * 3, ny + math.sin(t["angle"]) * 3)
            left = 1 - t["gone"] / t["length"]
            if left <= 0 or (t["gone"] > 5 and self.taken(*ahead, t["own"])):
                continue
            self.lines.append((when, t["x"], t["y"], nx, ny, max(0.5, t["width"] * (0.35 + 0.65 * left)), t["depth"]))
            self.owner.setdefault((int(nx / self.CELL), int(ny / self.CELL)), t["id"])
            t["x"], t["y"] = nx, ny
            t["angle"] += t["bend"] * step / 5 + rng.uniform(-0.02, 0.02)
            t["gone"] += step
            t["since"] += step
            if t["depth"] < 3 and t["since"] > t["gap"] and left > 0.08:
                t["since"] = 0
                for s in (t["side"], -t["side"]):
                    leaf = t["length"] * (0.62, 0.5, 0.4)[t["depth"]] * min(1.0, 0.25 + left) * rng.uniform(0.55, 1.0)
                    if leaf > 6 and rng.random() < 0.9:
                        self.sprout(nx, ny, t["angle"] + s * math.radians(rng.uniform(55, 63)), leaf, t["width"] * 0.66, when + step * 0.6, t["depth"] + 1, t["own"][-1:])
            heapq.heappush(self.tips, (when + step, n, t))

    def finish(self, reach):
        """the late ones first, so that where two touch it is the early one that counts"""
        ss = self.ss
        size = (self.size[0] * ss, self.size[1] * ss)
        when, ice = Image.new("L", size, 0), Image.new("L", size, 0)
        draw_when, draw_ice = ImageDraw.Draw(when), ImageDraw.Draw(ice)
        for t, x, y, nx, ny, w, depth in sorted(self.lines, reverse=True):
            at = (x * ss, y * ss, nx * ss, ny * ss)
            draw_when.line(at, fill=1 + int(min(1, t / reach) * 254), width=max(1, round((w + 3) * ss)))
            draw_ice.line(at, fill=(255, 235, 210, 180)[depth], width=max(1, round(w * ss)))
        return when.resize(self.size, Image.NEAREST), ice.resize(self.size, Image.LANCZOS)


def window(w=1280, h=720, seed=4):
    pane = Pane(w, h, seed)
    rng = pane.rng
    reach = 360
    # stems all round the edge, the longest in the corners
    around = 2 * (w + h)
    at = 0.0
    while at < around:
        if at < w:
            x, y, into = at, -4, math.pi / 2
        elif at < w + h:
            x, y, into = w + 4, at - w, math.pi
        elif at < 2 * w + h:
            x, y, into = at - w - h, h + 4, -math.pi / 2
        else:
            x, y, into = -4, at - 2 * w - h, 0.0
        corner = 1 - min(1, min(math.hypot(x - cx, y - cy) for cx in (0, w) for cy in (0, h)) / 420)
        # (in the corners they lean to the middle)
        middle = math.atan2(h / 2 - y, w / 2 - x)
        lean = (middle - into + math.pi) % (2 * math.pi) - math.pi
        length = rng.uniform(150, 330) + 260 * corner * rng.uniform(0.6, 1)
        pane.sprout(x, y, into + lean * 0.6 * corner + rng.uniform(-0.45, 0.45), length, rng.uniform(2.6, 4.4), rng.uniform(0, 70) * (1 - 0.8 * corner))
        at += rng.uniform(34, 74)
    pane.grow()
    return pane.finish(reach)


def round_pane(side, seed):
    """frost that grows over something round: from its rim to its middle"""
    pane = Pane(side, side, seed, ss=4)
    rng = pane.rng
    r = side / 2 - 3
    count = 13
    for i in range(count):
        a = (i + rng.uniform(-0.3, 0.3)) / count * math.tau
        x, y = side / 2 + math.cos(a) * r, side / 2 + math.sin(a) * r
        pane.sprout(x, y, a + math.pi + rng.uniform(-0.4, 0.4), side * rng.uniform(0.3, 0.55), 2.3, rng.uniform(0, 8), depth=1)
    pane.grow(1.5)
    return pane.finish(side * 0.42)


if __name__ == "__main__":
    when, ice = window()
    # a breath of white between the leaves, thicker where many are close together
    soft = ImageChops.lighter(
        ice.filter(ImageFilter.GaussianBlur(4)).point(lambda v: min(255, int(v * 0.7))),
        ice.filter(ImageFilter.GaussianBlur(16)).point(lambda v: min(255, int(v * 0.95))),
    )
    alpha = Image.composite(Image.new("L", ice.size, 255), soft, ice)
    # (between the leaves the haze freezes when its neighbours do)
    near = when.filter(ImageFilter.MaxFilter(23)).filter(ImageFilter.GaussianBlur(6))
    when = Image.composite(when, near, when.point(lambda v: 255 if v else 0))
    # above how thick the ice is, below when it comes
    both = Image.new("L", (ice.width, ice.height * 2))
    both.paste(alpha, (0, 0))
    both.paste(when, (0, ice.height))
    path = os.path.join(OUT, "frost-ferns.webp")
    both.convert("RGB").save(path, quality=82, method=6)
    print(both.size, os.path.getsize(path) // 1024, "KB")
