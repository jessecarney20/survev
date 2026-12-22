"""
Frost breath: the cold clouds that come out of the Frostmaw, seen from straight above.

One cloud is a cluster of lumps that roll over each other. Young, it shines from inside
(the creases are the brightest); then it turns into pale mist and is eaten away by noise.
It keeps its size here, the game lets it grow on its way (client/src/frostBreath.ts).
Made like the explosions, with the parts of blast.py:

    ENV/bin/python client/art/prismfall3d/breath.py OUT_DIR [--preview] [--only=V:A-B]
    python3 client/art/prismfall3d/finish_breath.py OUT_DIR

writes OUT_DIR/breath-VARIANT-FRAME.png. finish_breath.py puts them on one sheet,
client/public/img/prismfall/breath.webp, and the numbers in client/src/breathSheet.ts.
"""

import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import blast as B  # noqa: E402
import style as S  # noqa: E402

FRAMES = 20
VARIANTS = 3
VIEW = 2.6
PIXELS = 160

B.FIRE = [(0.0, "#0b3468"), (0.25, "#1670b8"), (0.5, "#2fb0ea"), (0.75, "#7fe0ff"), (1.0, "#e4fbff")]
B.KINDS["breath"] = {"view": (VIEW, VIEW), "pixels": (PIXELS, PIXELS), "frames": FRAMES, "smoke": ("#5fb4e6", "#9cc6e4"), "glow": 0.62}


class Cloud(B.Lumps):
    def __init__(self, variant, detail):
        rng = np.random.default_rng(500 + variant * 13)
        core, ring, crumbs = 6, 11, 5
        super().__init__("breath", core + ring + crumbs, detail)
        a = lambda c: rng.random() * 6.28 + (np.arange(c) + rng.uniform(-0.4, 0.4, c)) / c * 2 * math.pi
        self.angle = np.concatenate([a(core), a(ring), a(crumbs)])
        self.reach = np.concatenate([rng.uniform(0.0, 0.3, core), rng.uniform(0.4, 0.68, ring), rng.uniform(0.76, 0.94, crumbs)])
        self.size = np.concatenate([rng.uniform(0.42, 0.6, core), rng.uniform(0.3, 0.48, ring), rng.uniform(0.12, 0.2, crumbs)])
        self.lift = np.concatenate([rng.uniform(0.25, 0.6, core), rng.uniform(0.0, 0.3, ring), rng.uniform(0.0, 0.2, crumbs)])
        self.off = rng.uniform(-50, 50, (self.n, 3))
        self.roll = rng.normal(0, 1, (self.n, 3))
        self.turn = rng.uniform(-0.5, 0.5) + rng.uniform(-0.35, 0.35, self.n)
        self.hot = rng.uniform(-0.1, 0.1, self.n)

    def pose(self, i):
        t = i / (FRAMES - 1)
        parts = []
        for i in range(self.n):
            a = self.angle[i] + self.turn[i] * t
            out = self.reach[i] * (0.72 + 0.34 * t)
            way = np.array([math.cos(a), math.sin(a), 0])
            lump = B.billow(self.v * 0.85 + self.off[i] + self.roll[i] * 0.6 * t + np.array([0, 0, -0.4 * t]), 2, i)
            p = self.v * ((0.76 + 0.46 * lump) * self.size[i] * (0.86 + 0.3 * t))[:, None]
            p = p + way * out + np.array([0, 0, self.lift[i]])
            middle = np.hypot(p[:, 0], p[:, 1])
            # it shines from inside: least on the lumps, most deep down between them
            heat = (1.1 - 1.1 * t) * (1.25 - 0.72 * middle) - 0.8 * (lump - 0.24) + self.hot[i]
            worn = B.noise(self.v * 1.8 + self.off[i] * 0.7, 31 + i) * 0.7 + lump * 0.6
            edge = -0.35 + 1.62 * B.smooth(0.3, 1.18, np.array(t + 0.26 * (self.reach[i] - 0.45)))
            cover = B.smooth(edge, edge + 0.55, worn) * (1 - 0.5 * B.smooth(0.25, 0.95, np.array(t)))
            parts.append((p, np.clip(heat, 0, 1), min(1, 0.25 + t), cover))
        self.put(parts)


def main():
    out = os.path.abspath(B.ARGS[0])
    os.makedirs(out, exist_ok=True)
    for variant in range(1 if B.PREVIEW else VARIANTS):
        pictures = range(0, FRAMES, 3 if B.PREVIEW else 1)
        if B.PART:
            which, span = B.PART.split(":")
            if int(which) != variant:
                continue
            a, b = map(int, span.split("-"))
            pictures = range(a, b)
        scene = S.new_scene("SCN_Breath", samples=20 if B.PREVIEW else 36)
        S.key_light(1.55, 14)
        S.game_camera("CAM_Breath", (VIEW, VIEW), PIXELS / VIEW, oversample=1.25)
        scene.cycles.transparent_max_bounces = 40
        scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 1
        scene.cycles.use_denoising = True
        scene.cycles.denoiser = "OPENIMAGEDENOISE"
        cloud = Cloud(variant, 4)
        for i in pictures:
            cloud.pose(i)
            scene.render.filepath = os.path.join(out, f"breath-{variant}-{i:02d}.png")
            bpy.ops.render.render(write_still=True)
        if not B.PREVIEW and not B.PART and variant == 0:
            cloud.pose(FRAMES // 3)
            bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "blend", "breath.blend"), compress=True)
        print("RENDERED", variant, flush=True)


if __name__ == "__main__":
    main()
