"""
Renders the Loadout screen's camp (built by camp.py) with a denoiser. Needs the bpy module:

    python3 -m venv ENV && ENV/bin/pip install bpy
    ENV/bin/python client/art/prismfall3d/render_camp.py OUT_DIR [PERCENT [X0,Y0,X1,Y1]]

(with four numbers only that part of the camp, in units, into camp-part.png)
"""

import os
import sys

import bpy

out = os.path.abspath(sys.argv[1])
percent = int(sys.argv[2]) if len(sys.argv) > 2 else 100
bpy.ops.wm.open_mainfile(filepath=os.path.join(os.path.dirname(os.path.abspath(__file__)), "blend", "camp.blend"))
scene = bpy.context.scene
scene.cycles.samples = 64
scene.cycles.use_denoising = True
scene.cycles.denoiser = "OPENIMAGEDENOISE"
scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
scene.cycles.denoising_prefilter = "ACCURATE"
scene.render.resolution_percentage = percent
name = "camp.png"
if len(sys.argv) > 3:
    x0, y0, x1, y1 = map(float, sys.argv[3].split(","))
    cam = scene.camera
    w, h = cam["size_units"]
    left, low = cam.location.x - w / 2, cam.location.y - h / 2
    r = scene.render
    r.use_border = r.use_crop_to_border = True
    r.border_min_x, r.border_max_x = (x0 - left) / w, (x1 - left) / w
    r.border_min_y, r.border_max_y = (y0 - low) / h, (y1 - low) / h
    name = "camp-part.png"
scene.render.filepath = os.path.join(out, name)
bpy.ops.render.render(write_still=True)
print("RENDERED camp", flush=True)
