"""
The frozen ponds' ice, painted procedurally with numpy (flat ground seen from
straight above needs no 3D render): clear blue ice, darker where it is deep,
white cracks, frost and old skate marks, a snow bank round the edge.

    python3 client/art/prismfall3d/ice_pond.py

writes client/public/img/map/prismfall3d-ice-pond-0.png and
prismfall3d-ice-lake-0.png (24 px per unit; the ice is the building's "ice"
surface in shared/defs/mapObjects/buildings/prismfallBuildingDefs.ts).
"""

import os

import numpy as np
from PIL import Image

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "map"))
PPU = 24


def fbm(n, rng, octaves=5):
    """Smooth value noise on an n x n grid, in 0..1."""
    out = np.zeros((n, n))
    amp = 1.0
    total = 0.0
    for o in range(octaves):
        cells = 3 * 2**o
        grid = rng.random((cells + 2, cells + 2))
        xs = np.linspace(0, cells, n, endpoint=False)
        i = xs.astype(int)
        f = xs - i
        f = f * f * (3 - 2 * f)
        a = grid[i][:, i] * (1 - f)[None, :] + grid[i][:, i + 1] * f[None, :]
        b = grid[i + 1][:, i] * (1 - f)[None, :] + grid[i + 1][:, i + 1] * f[None, :]
        out += (a * (1 - f)[:, None] + b * f[:, None]) * amp
        total += amp
        amp *= 0.5
    return out / total


def paint(ice_rad, seed):
    rng = np.random.default_rng(seed)
    bank = ice_rad + 1.6
    n = int(round(2 * (bank + 0.4) * PPU))
    c = (n - 1) / 2
    yy, xx = np.mgrid[0:n, 0:n]
    x = (xx - c) / PPU
    y = (yy - c) / PPU
    r = np.hypot(x, y)
    ang = np.arctan2(y, x)

    # a wobbly shoreline, so it is not a perfect circle (the surface is a circle of ice_rad)
    wob = 0.35 * np.sin(ang * 3 + rng.random() * 6) + 0.25 * np.sin(ang * 5 + rng.random() * 6) + 0.15 * np.sin(ang * 9 + rng.random() * 6)
    edge = ice_rad + 0.25 + wob * 0.6
    depth = np.clip(1 - r / edge, 0, 1)

    noise = fbm(n, rng)
    noise2 = fbm(n, rng, 4)

    # the ice: deep blue in the middle, pale near the shore, clouded by the noise
    deep = np.array([0.22, 0.47, 0.64])
    shallow = np.array([0.62, 0.82, 0.9])
    t = np.clip(depth**0.7 * (0.75 + 0.5 * noise), 0, 1)[..., None]
    col = shallow * (1 - t) + deep * t
    # milky patches of frozen bubbles
    milk = np.clip((noise2 - 0.55) * 3, 0, 1)[..., None] * 0.35
    col = col * (1 - milk) + np.array([0.86, 0.94, 0.98]) * milk

    # cracks: the edges between Voronoi cells, plus a few long ones from one spot
    seeds = rng.uniform(-ice_rad, ice_rad, (int(ice_rad * 3.2), 2))
    d = np.stack([np.hypot(x - sx, y - sy) for sx, sy in seeds])
    d.sort(axis=0)
    gap = d[1] - d[0]
    crack = np.clip(1 - gap / 0.06, 0, 1) * (0.35 + 0.65 * (noise > 0.45))
    hub = rng.uniform(-ice_rad * 0.4, ice_rad * 0.4, 2)
    for k in range(7):
        a0 = rng.random() * np.pi * 2
        px, py = hub
        for s in range(int(ice_rad * 9)):
            a0 += rng.normal(0, 0.18)
            px += np.cos(a0) * 0.12
            py += np.sin(a0) * 0.12
            if np.hypot(px, py) > edge.max():
                break
            m = np.hypot(x - px, y - py) < 0.05 + 0.03 * rng.random()
            crack = np.maximum(crack, m * 0.95)
    col = col * (1 - crack[..., None] * 0.75) + np.array([0.95, 0.98, 1.0]) * crack[..., None] * 0.75

    # skate marks: thin pale arcs
    marks = np.zeros((n, n))
    for k in range(int(ice_rad * 0.9)):
        cx, cy = rng.uniform(-ice_rad * 0.6, ice_rad * 0.6, 2)
        rad = rng.uniform(2, ice_rad * 0.9)
        a1 = rng.random() * np.pi * 2
        span = rng.uniform(0.6, 1.8)
        rr = np.hypot(x - cx, y - cy)
        aa = (np.arctan2(y - cy, x - cx) - a1) % (np.pi * 2)
        marks = np.maximum(marks, (np.abs(rr - rad) < 0.025) * (aa < span) * 0.5)
    col = col * (1 - marks[..., None] * 0.5) + marks[..., None] * 0.5

    # frost dust, thicker toward the shore
    frost = (rng.random((n, n)) < 0.012 + 0.08 * (1 - depth) ** 3) * 0.6
    col = col * (1 - frost[..., None]) + frost[..., None]

    # a soft sheen from the top left
    sheen = np.clip(1 - np.abs((x + y) / (ice_rad * 0.9) + 0.35) * 1.6, 0, 1) ** 2 * 0.22
    col = col * (1 - sheen[..., None]) + sheen[..., None]

    # the snow bank: a white ring over the shoreline, shading the ice just inside it
    bank_in = edge - 0.15
    bank_w = 1.0 + 0.4 * noise
    on_bank = np.clip((r - bank_in) / 0.25, 0, 1)
    shade = np.clip(1 - (bank_in - r) / 0.9, 0, 1) * (r < bank_in) * 0.28
    col = col * (1 - shade[..., None])
    snow = np.array([0.95, 0.97, 1.0]) * (0.93 + 0.07 * noise2[..., None])
    col = col * (1 - on_bank[..., None]) + snow * on_bank[..., None]

    # fade the bank out into the snow round it
    alpha = np.clip(1 - (r - (bank_in + bank_w)) / 0.6, 0, 1)
    rgba = np.dstack([np.clip(col, 0, 1), alpha])
    return Image.fromarray((rgba * 255).astype(np.uint8), "RGBA")


if __name__ == "__main__":
    for name, rad, seed in (("ice-pond", 9.0, 7), ("ice-lake", 14.0, 11)):
        img = paint(rad, seed)
        path = os.path.join(OUT, f"prismfall3d-{name}-0.png")
        img.save(path, optimize=True)
        print("wrote", os.path.relpath(path, OUT), img.size)
