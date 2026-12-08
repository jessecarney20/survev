"""
Renders the Prismfall 3D art with Blender (Cycles).

    blender -b --factory-startup -P client/art/prismfall3d/render_all.py -- OUT_DIR [asset names...]

then turn the renders into game sprites with:

    python3 client/art/prismfall3d/finish.py OUT_DIR
"""

import os
import sys
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402

import assets  # noqa: E402
import build_plans  # noqa: E402
import lib3d as L  # noqa: E402
import landmarks3d  # noqa: E402
import northpole  # noqa: E402

BANDED = {**assets.ASSETS, **northpole.NP_ASSETS}
PICTURES = {**build_plans.PLAN_ASSETS, **northpole.NP_PLAN_ASSETS, **landmarks3d.LANDMARK_ASSETS}

args = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
# --check: build every scene without rendering, to catch mistakes quickly
check = "--check" in args
args = [a for a in args if a != "--check"]
if check:
    # (manifests are still written, so band heights can be refreshed without rendering)
    L.render_bands = lambda *a, **k: []
out_dir = os.path.abspath(args[0] if args else "prismfall3d-renders")
names = args[1:] or list(BANDED) + list(PICTURES)
os.makedirs(out_dir, exist_ok=True)

for name in names:
    started = time.time()
    if name in PICTURES:
        # big, mostly matte pictures: fewer samples are enough at 2x
        L.reset_scene(samples=40)
        bpy.context.scene.cycles.adaptive_threshold = 0.04
    else:
        L.reset_scene(samples=64)
    if name in PICTURES:
        # floors and roofs: one picture each (with the building's shadow)
        build, size, center, ppu = PICTURES[name]
        build()
        L.frame(size, ppu, center)
        L.render_bands(os.path.join(out_dir, name), [-10, 99])
        print(f"RENDERED {name} in {time.time() - started:.1f}s", flush=True)
        continue
    build, size, cuts, ppu = BANDED[name]
    build()
    L.frame(size, ppu)
    L.write_manifest(os.path.join(out_dir, name), cuts)
    L.render_bands(os.path.join(out_dir, name), cuts)
    print(f"RENDERED {name}: {len(cuts) - 1} bands in {time.time() - started:.1f}s", flush=True)
