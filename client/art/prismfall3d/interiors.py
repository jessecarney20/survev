"""
Lit floors for survev's stock buildings on Prismfall: what you see when a roof
hides as you walk in.

Each keeps its stock floor drawing exactly (planks, kitchen and bathroom tiles,
rugs, the outer wall outlines) as the base colour, and adds what a real room has:
the boards' relief and a varnish sheen, warm light from above, cool daylight
falling in through every window, and soft shading where the floor meets the walls.
The walls (read from the game's definitions, interiors.json) are in the scene to
cast that light and shade but are hidden from the camera; the game still draws its
own walls on top.

    npx tsx client/art/prismfall3d/export_interiors.ts       # walls and windows -> interiors.json
    node client/art/prismfall3d/floor_textures.cjs DIR        # the stock floors as textures
    PRISMFALL_FLOOR_TEX=DIR blender -b -P render_all.py -- OUT floor-house-01 ...
"""

import json
import math
import os
import re

HERE = os.path.dirname(os.path.abspath(__file__))
LAYOUTS = json.load(open(os.path.join(HERE, "interiors.json")))
SVG_DIR = os.path.normpath(os.path.join(HERE, "..", "..", "public", "img", "map"))
TEX_DIR = os.environ.get("PRISMFALL_FLOOR_TEX", "/tmp/prismfall3d-floortex")


def texture_path(lay):
    name = lay["sprite"] if lay["tint"] == 0xFFFFFF else "%s-%06x" % (lay["sprite"], lay["tint"])
    return os.path.join(TEX_DIR, name + ".png")


def floor_size(name):
    """The stock floor sprite's size in game units (svg px * scale / 16) and centre."""
    lay = LAYOUTS[name]
    head = open(os.path.join(SVG_DIR, lay["sprite"] + ".svg")).read(4000)
    w = float(re.search(r'\bwidth="([\d.]+)', head).group(1))
    h = float(re.search(r'\bheight="([\d.]+)', head).group(1))
    return w * lay["scale"] / 16, h * lay["scale"] / 16, (lay["pos"]["x"], lay["pos"]["y"])


def _floor_material(name, lay):
    import bpy

    path = texture_path(lay)
    if not os.path.exists(path):
        raise FileNotFoundError(f"{path}: run floor_textures.cjs first (see the top of interiors.py)")
    mat = bpy.data.materials.new(f"M_Floor_{name}")
    mat.use_nodes = True
    nt = mat.node_tree
    b = nt.nodes["Principled BSDF"]
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(path)
    tex.interpolation = "Cubic"
    tex.extension = "CLIP"
    nt.links.new(tex.outputs["Color"], b.inputs["Base Color"])
    # seen from straight above, any gloss mirrors the ceiling light and greys the
    # drawing's colours, so the boards stay matte; the relief does the work
    b.inputs["Roughness"].default_value = 0.8
    b.inputs["Specular IOR Level"].default_value = 0.2
    # the drawing's dark lines (gaps between boards and tiles) become grooves
    bw = nt.nodes.new("ShaderNodeRGBToBW")
    nt.links.new(tex.outputs["Color"], bw.inputs["Color"])
    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35
    bump.inputs["Distance"].default_value = 0.02
    nt.links.new(bw.outputs["Val"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], b.inputs["Normal"])
    clear = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(tex.outputs["Alpha"], mix.inputs["Fac"])
    nt.links.new(clear.outputs[0], mix.inputs[1])
    nt.links.new(b.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], nt.nodes["Material Output"].inputs["Surface"])
    return mat


def _wall_top(name, floor, x0, x1, y0, y1, mat):
    """Under each wall the drawing shows the wall itself (the game draws the outer
    walls only there), so the camera sees the stock drawing there, unlit."""
    import bpy

    bpy.ops.mesh.primitive_plane_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, 0.005))
    o = bpy.context.active_object
    o.name = name
    o.scale = (x1 - x0, y1 - y0, 1)
    o.data.materials.append(mat)
    for ray in ("visible_diffuse", "visible_glossy", "visible_transmission", "visible_shadow", "visible_volume_scatter"):
        setattr(o, ray, False)
    return o


def _unlit_material(name, lay, floor):
    """The stock drawing exactly as it is, mapped from the floor plane's space."""
    import bpy

    mat = bpy.data.materials.new(f"M_FloorUnlit_{name}")
    mat.use_nodes = True
    nt = mat.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    coord = nt.nodes.new("ShaderNodeTexCoord")
    coord.object = floor
    mapping = nt.nodes.new("ShaderNodeMapping")
    mapping.inputs["Location"].default_value = (0.5, 0.5, 0)
    nt.links.new(coord.outputs["Object"], mapping.inputs["Vector"])
    tex = nt.nodes.new("ShaderNodeTexImage")
    tex.image = bpy.data.images.load(texture_path(lay), check_existing=True)
    tex.interpolation = "Cubic"
    tex.extension = "CLIP"
    nt.links.new(mapping.outputs["Vector"], tex.inputs["Vector"])
    em = nt.nodes.new("ShaderNodeEmission")
    nt.links.new(tex.outputs["Color"], em.inputs["Color"])
    clear = nt.nodes.new("ShaderNodeBsdfTransparent")
    mix = nt.nodes.new("ShaderNodeMixShader")
    nt.links.new(tex.outputs["Alpha"], mix.inputs["Fac"])
    nt.links.new(clear.outputs[0], mix.inputs[1])
    nt.links.new(em.outputs[0], mix.inputs[2])
    nt.links.new(mix.outputs[0], out.inputs["Surface"])
    return mat


def _hidden_box(name, x0, x1, y0, y1, height):
    """A wall: casts light and shade, never seen by the camera."""
    import bpy

    bpy.ops.mesh.primitive_cube_add(size=1, location=((x0 + x1) / 2, (y0 + y1) / 2, height / 2))
    o = bpy.context.active_object
    o.name = name
    o.scale = (x1 - x0, y1 - y0, height)
    o.visible_camera = False
    o.visible_glossy = False
    return o


def _area(name, loc, size, power, colour, aim):
    import bpy
    from mathutils import Vector

    import style as S

    data = bpy.data.lights.new(name, "AREA")
    data.shape = "RECTANGLE"
    data.size, data.size_y = size
    data.energy = power
    data.color = S.rgb(colour)
    o = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(o)
    o.location = loc
    o.rotation_euler = Vector(aim).to_track_quat("-Z", "Y").to_euler()
    return o


def interior(name, lit=True):
    """Build one lit floor (its walls and windows from interiors.json)."""
    import bpy

    import build_plans as B

    lay = LAYOUTS[name]
    W, H, (cx, cy) = floor_size(name)
    # a roof overhead: no sun, a dim cool fill, then the room's own lights
    B.underground_lighting(0.3)
    bpy.context.scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (1, 1, 1, 1)
    bpy.context.scene.render.film_transparent = True
    bpy.ops.mesh.primitive_plane_add(size=1, location=(cx, cy, 0))
    floor = bpy.context.active_object
    floor.name = f"Floor_{name}"
    floor.scale = (W, H, 1)
    floor.data.materials.append(_floor_material(name, lay))
    walls = lay["walls"]
    unlit = _unlit_material(name, lay, floor)
    for i, w in enumerate(walls):
        _hidden_box(f"Wall_{i:02d}_{w['type']}", w["x0"], w["x1"], w["y0"], w["y1"], 3.4)
        _wall_top(f"WallTop_{i:02d}", floor, w["x0"], w["x1"], w["y0"], w["y1"], unlit)
    # the room's centre: middle of the walls (the drawing can be larger than the room)
    if walls:
        rx0, rx1 = min(w["x0"] for w in walls), max(w["x1"] for w in walls)
        ry0, ry1 = min(w["y0"] for w in walls), max(w["y1"] for w in walls)
    else:
        rx0, rx1, ry0, ry1 = cx - W / 2, cx + W / 2, cy - H / 2, cy + H / 2
    mx, my = (rx0 + rx1) / 2, (ry0 + ry1) / 2
    if not lit:
        return
    # the rooms: the building's roof-hiding regions where it has several (the police
    # station's parking lot is outside them, in daylight), else one room inside the walls
    rooms = lay.get("rooms") or ([{"x0": rx0, "x1": rx1, "y0": ry0, "y1": ry1}] if walls else [])
    # outside the rooms (doorsteps, open doors, yards) it is daylight: a sun straight
    # down (right however a building turns), and hidden roofs keep it out of the rooms
    for k, r in enumerate(rooms):
        roof = _hidden_box(f"Roof_Hidden_{k}", r["x0"] - 0.1, r["x1"] + 0.1, r["y0"] - 0.1, r["y1"] + 0.1, 0.2)
        roof.location.z = 3.5
    sun = bpy.data.objects["sun"]
    sun.data.energy = 2.1 * SUN.get(name, 1.0)
    sun.data.angle = math.radians(12)
    sun.rotation_euler = (0, 0, 0)
    # warm light from above each room, a little smaller than it so the edges fall off
    # (small rooms lose more of it to their walls: BRIGHTNESS evens them out)
    for k, r in enumerate(rooms):
        w_, h_ = r["x1"] - r["x0"], r["y1"] - r["y0"]
        power = 1.0 * w_ * h_ * BRIGHTNESS.get(name.split("-")[0], 1.0)
        _area(f"Light_Ceiling_{k}", ((r["x0"] + r["x1"]) / 2, (r["y0"] + r["y1"]) / 2, 3.3), (w_ * 0.8, h_ * 0.8), power, "#fff3e2", (0, 0, -1))
    def room_centre(x, y):
        # the room a window looks into: the one it is nearest to
        best = min(rooms, key=lambda r: max(r["x0"] - x, 0, x - r["x1"]) + max(r["y0"] - y, 0, y - r["y1"])) if rooms else None
        return ((best["x0"] + best["x1"]) / 2, (best["y0"] + best["y1"]) / 2) if best else (mx, my)
    # cool daylight in through each window, angled down onto the floor inside
    for i, w in enumerate(lay["windows"]):
        wx, wy = (w["x0"] + w["x1"]) / 2, (w["y0"] + w["y1"]) / 2
        mx, my = room_centre(wx, wy)
        long = max(w["x1"] - w["x0"], w["y1"] - w["y0"])
        if (w["x1"] - w["x0"]) < (w["y1"] - w["y0"]):  # in a wall running north-south
            inward = (1.0 if mx > wx else -1.0, 0.0)
        else:
            inward = (0.0, 1.0 if my > wy else -1.0)
        # a window between two rooms lets in no daylight (only buildings lit room by
        # room know where outdoors is)
        if lay.get("rooms"):
            def indoors(x, y):
                return any(r["x0"] <= x <= r["x1"] and r["y0"] <= y <= r["y1"] for r in rooms)
            if indoors(wx - inward[0] * 1.5, wy - inward[1] * 1.5) and indoors(wx + inward[0] * 1.5, wy + inward[1] * 1.5):
                continue
        # just outside the glass, shining in and down: a cool pool on the floor inside
        loc = (wx - inward[0] * 1.2, wy - inward[1] * 1.2, 2.6)
        _area(f"Light_Window_{i}", loc, (long, 0.8) if inward[0] == 0 else (0.8, long), 40.0 * long, "#eef3ff", (inward[0], inward[1], -0.55))


# per-building light, measured so each room is a little dimmer than its stock drawing
# (about 92%: indoors, under a roof) and the daylight outside the walls matches it
BRIGHTNESS = {
    "house_red_01x": 1.86,
    "house_red_02x": 1.86,
    "barn_01x": 1.96,
    "outhouse_01x": 1.74,
    "shack_01x": 1.52,
    "hut_01x": 1.56,
    "container_01x": 2.03,
    "container_04": 2.19,
    # (measured: rooms at about 89-91% of the stock drawing)
    "police_01x": 1.98,
    "bank_01x": 1.9,
}
# the stock drawings shade the containers' open doors, so their daylight is softer
SUN = {"container_01x": 0.36, "container_04": 0.5}


def _builder(name):
    return lambda: interior(name)


def _picture(name):
    W, H, centre = floor_size(name)
    return (_builder(name), (W, H), centre, 32)


# drawn under everything as a building floor: (builder, canvas (w, h), centre, pixels per unit)
INTERIOR_PICTURES = {
    "floor-house-01": _picture("house_red_01x"),
    "floor-house-02": _picture("house_red_02x"),
    "floor-barn": _picture("barn_01x"),
    "floor-outhouse": _picture("outhouse_01x"),
    "floor-shack": _picture("shack_01x"),
    "floor-hut": _picture("hut_01x"),
    "floor-container": _picture("container_01x"),
    "floor-container-open": _picture("container_04"),
    "floor-police-01": _picture("police_01x"),
    "floor-police-02": _picture("police_01x-2"),
    "floor-bank-01": _picture("bank_01x"),
    "floor-bank-02": _picture("bank_01x-2"),
}
