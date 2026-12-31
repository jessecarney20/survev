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
import bridge  # noqa: E402
import furniture  # noqa: E402
import build_plans  # noqa: E402
import lib3d as L  # noqa: E402
import landmarks3d  # noqa: E402
import northpole  # noqa: E402
import heart  # noqa: E402
import icewall  # noqa: E402
import interiors  # noqa: E402
import pines  # noqa: E402
import props  # noqa: E402
import containers  # noqa: E402
import roofs  # noqa: E402
import rubble  # noqa: E402
import stock3d  # noqa: E402
import supply  # noqa: E402
import village  # noqa: E402

BANDED = {**assets.ASSETS, **northpole.NP_ASSETS, **pines.PINE_ASSETS, **props.PROP_ASSETS, **stock3d.STOCK_ASSETS, **furniture.FURNITURE_ASSETS, **icewall.ICEWALL_ASSETS, **supply.SUPPLY_ASSETS, **rubble.RUBBLE_ASSETS}
# assets whose editable scene is saved to blend/<name>.blend when rendered
SAVE_BLEND = (
    set(pines.PINE_ASSETS)
    | set(heart.HEART_ASSETS)
    | set(village.VILLAGE_ASSETS)
    | set(bridge.BRIDGE_ASSETS)
    | set(props.PROP_ASSETS)
    | set(props.PROP_PICTURES)
    | set(stock3d.STOCK_ASSETS)
    | set(furniture.FURNITURE_ASSETS)
    | set(icewall.ICEWALL_ASSETS)
    | set(supply.SUPPLY_ASSETS)
    | set(rubble.RUBBLE_ASSETS)
    | set(roofs.ROOF_PICTURES)
    | set(containers.CONTAINER_PICTURES)
    | set(interiors.INTERIOR_PICTURES)
    | {"workshop-roof", "workshop-floor", "quarry-floor", "hollows-floor", "hollows-roof", "orrery-floor"}
    | {"np-ginger-roof", "np-pond-floor", "station-roof"}
)
BLEND_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "blend")
# the large 32 px-per-unit pictures: samples per pixel (at 2x, so 4x that per sprite pixel)
PICTURE_SAMPLES = {
    "floor-police-01": 24,
    "floor-police-02": 24,
    "floor-bank-01": 24,
    "floor-bank-02": 24,
    "greenhouse-roof": 64,
    "heart-floor": 18,
    "village-floor": 16,
    "workshop-roof": 20,
    "workshop-floor": 18,
    "bridge-deck": 32,
    "quarry-floor": 16,
    "hollows-floor": 48,
    "hollows-roof": 16,
    "orrery-floor": 20,
    "np-pond-floor": 16,
    "house-roof-01": 24,
    "house-roof-02": 24,
    "barn-roof": 24,
    "floor-house-01": 32,
    "floor-house-02": 32,
    "floor-barn": 28,
    "police-roof": 20,
    "bank-roof": 20,
}


def save_blend(name, size, cuts, ppu):
    """Name the camera and light clearly, note the export settings, save the scene."""
    scene = bpy.context.scene
    scene.camera.name = "CAM_Game_TopDown"
    scene.camera.data.name = "CAM_Game_TopDown"
    scene.camera["px_per_unit"] = ppu
    scene.camera["canvas_units"] = size
    scene.camera["band_cuts"] = cuts
    if "sun" in bpy.data.objects:
        bpy.data.objects["sun"].name = "L_Key_TopLeft"
    text = bpy.data.texts.new("README_export")
    text.write(
        f"{name}: rendered by client/art/prismfall3d/render_all.py in height bands {cuts}\n"
        f"canvas {size} game units, {ppu} px per unit in the game (rendered at 2x)\n"
        "Render: blender -b --factory-startup -P client/art/prismfall3d/render_all.py -- OUT_DIR "
        f"{name}\nFinish: python3 client/art/prismfall3d/finish.py OUT_DIR\n"
    )
    os.makedirs(BLEND_DIR, exist_ok=True)
    bpy.context.preferences.filepaths.save_version = 0  # no .blend1 backups
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(BLEND_DIR, f"{name}.blend"), compress=True, check_existing=False)
PICTURES = {**build_plans.PLAN_ASSETS, **northpole.NP_PLAN_ASSETS, **landmarks3d.LANDMARK_ASSETS, **heart.HEART_ASSETS, **village.VILLAGE_ASSETS, **bridge.BRIDGE_ASSETS, **props.PROP_PICTURES, **roofs.ROOF_PICTURES, **containers.CONTAINER_PICTURES, **interiors.INTERIOR_PICTURES}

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
        # big, mostly matte pictures: fewer samples and bounces are enough at 2x
        L.reset_scene(samples=PICTURE_SAMPLES.get(name, 40))
        cycles = bpy.context.scene.cycles
        cycles.adaptive_threshold = 0.04
        if name in PICTURE_SAMPLES:
            cycles.max_bounces = 4
            cycles.diffuse_bounces = 2
            cycles.glossy_bounces = 2
            cycles.transmission_bounces = 3
    else:
        L.reset_scene(samples=64)
    if name in PICTURES:
        # floors and roofs: one picture each (with the building's shadow)
        build, size, center, ppu = PICTURES[name]
        build()
        L.frame(size, ppu, center)
        # PREVIEW_PERCENT=25 renders a quick, smaller preview (never finish those into the game)
        bpy.context.scene.render.resolution_percentage = int(os.environ.get("PREVIEW_PERCENT", "100"))
        if name in SAVE_BLEND:
            save_blend(name, size, [-10, 99], ppu)
        L.render_bands(os.path.join(out_dir, name), [-10, 99])
        print(f"RENDERED {name} in {time.time() - started:.1f}s", flush=True)
        continue
    build, size, cuts, ppu = BANDED[name]
    build()
    L.frame(size, ppu)
    if "PREVIEW_PERCENT" in os.environ:
        # a quick look: small, few samples, everything in one picture
        bpy.context.scene.render.resolution_percentage = int(os.environ["PREVIEW_PERCENT"])
        bpy.context.scene.cycles.samples = 16
        L.render_bands(os.path.join(out_dir, name), [-10, 99])
        print(f"RENDERED {name} (preview) in {time.time() - started:.1f}s", flush=True)
        continue
    if name in SAVE_BLEND:
        save_blend(name, size, cuts, ppu)
    L.write_manifest(os.path.join(out_dir, name), cuts)
    L.render_bands(os.path.join(out_dir, name), cuts)
    print(f"RENDERED {name}: {len(cuts) - 1} bands in {time.time() - started:.1f}s", flush=True)
