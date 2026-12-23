"""
The pictures you pick a map by on the start screen: one small night scene for each map,
built from the same trees, snow and lights as the lobby (lobby.py).

    ENV/bin/python client/art/prismfall3d/map_cards.py OUT_DIR [prismfall holiday northpole] [--percent N]
    python3 client/art/prismfall3d/finish_map_cards.py OUT_DIR

They are seen about as big as a thumb, so each has one thing in it: the Heart, the big
decorated tree, the pole itself. The sky is painted in by finish_map_cards.py.
"""

import math
import os
import random
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import bpy  # noqa: E402
from mathutils import Vector, noise  # noqa: E402

import lib3d as L  # noqa: E402
import lobby  # noqa: E402
import northpole  # noqa: E402
import pines  # noqa: E402
import stock3d as K  # noqa: E402
import style as S  # noqa: E402
import vehicles as V  # noqa: E402

ARGS = [a for a in sys.argv[1:] if a != "--"]
PERCENT = 100
if "--percent" in ARGS:
    i = ARGS.index("--percent")
    PERCENT = int(ARGS[i + 1])
    del ARGS[i : i + 2]
OUT = os.path.abspath(ARGS[0]) if ARGS else "/tmp/prismfall3d-renders"
SIZE = (1280, 800)
smooth, lamp, stand, group = lobby.smooth, lobby.lamp, lobby.stand, lobby.group


def ground_height(x, y):
    """soft drifts, flat where the thing in the middle stands"""
    h = 0.55 * noise.noise(Vector((x * 0.13, y * 0.13, 4.2))) + 0.16 * noise.noise(Vector((x * 0.42, y * 0.42, 7.7)))
    h += 0.03 * noise.noise(Vector((x * 1.4, y * 1.4, 2.6)))
    flat = smooth(7.0, 3.0, math.hypot(x, y))
    return h * (1 - flat) + 0.5 * smooth(9, 26, y) + 0.35 * smooth(6, 13, abs(x))


lobby.ground_height = ground_height


def ground():
    xs = [(-34 + 0.28 * k) for k in range(244)]
    ys = [(-13 + 0.28 * k) for k in range(210)]
    n = len(xs)
    verts = [(x, y, ground_height(x, y)) for y in ys for x in xs]
    faces = [(j * n + i, j * n + i + 1, (j + 1) * n + i + 1, (j + 1) * n + i) for j in range(len(ys) - 1) for i in range(n - 1)]
    lobby.mesh("Card_Ground", verts, faces, lobby.snow())


def woods(gap, seed, size=1.0):
    """dark pines at the back and at both sides, open in the middle for `gap` units"""
    rng = random.Random(seed)
    kinds = [
        group(f"CardPine{k}", lambda k=k, tiers=tiers, bits=bits: pines.pine(f"CardPine{k}", 70 + k, size=1.0, tiers=tiers, snow=bits, shapes=("wide", "narrow"), spread=0.8))
        for k, (tiers, bits) in enumerate(((7, 0.8), (6, 0.95), (8, 0.6)))
    ]
    for y in (12, 17, 23, 30, 38):
        x = -34.0
        while x < 34:
            px, py = x + rng.uniform(-1, 1), y + rng.uniform(-1.6, 1.6)
            if abs(px) > gap * (1 + (y - 12) * 0.03):
                stand(kinds[rng.randrange(3)], px, py, turn=rng.uniform(0, 6.28), size=size * rng.uniform(0.75, 1.15), z=ground_height(px, py) - 0.4)
            x += rng.uniform(3.6, 5.4)
    return kinds


def prismfall():
    """the Heart: a crown of crystals with the light inside"""
    ground()
    kinds = woods(5.5, 3)
    for x, y, size, k in ((-10.4, 1.6, 0.95, 0), (10.8, 2.6, 1.0, 1), (-13.6, 6.5, 1.25, 2), (13.4, 7.5, 1.2, 0)):
        stand(kinds[k], x, y, turn=x, size=size, z=ground_height(x, y) - 0.4)
    core = L.mat_crystal("M_Card_Heart", "#8a5cff", glow=0.3, rough=0.08)
    pale = L.mat_crystal("M_Card_HeartPale", "#58cdf8", glow=0.32, rough=0.08)
    rng = random.Random(3)
    for k, (dx, dy, high, wide, lean, mat) in enumerate((
        (0, 0, 7.6, 1.12, 0.02, core), (-1.75, -0.3, 5.4, 0.86, 0.2, pale), (1.85, -0.2, 5.9, 0.9, 0.2, core), (-3.0, 0.3, 3.6, 0.7, 0.36, core), (3.2, 0.3, 3.9, 0.72, 0.34, pale),
        (0.85, -1.5, 3.7, 0.66, 0.12, pale), (-0.8, -1.6, 2.9, 0.6, 0.18, core), (4.4, 0.1, 2.0, 0.5, 0.52, core), (-4.2, 0.0, 1.9, 0.5, 0.5, pale), (2.3, -1.9, 1.8, 0.44, 0.34, core), (-2.3, -2.0, 1.6, 0.44, 0.36, pale),
        (6.6, -1.4, 1.1, 0.3, 0.3, pale), (-6.5, -1.7, 1.2, 0.32, 0.3, core), (-7.1, -2.2, 0.7, 0.22, 0.6, pale), (7.1, -1.9, 0.7, 0.22, 0.5, core),
    )):
        o = L.crystal(f"Card_Heart_{k}", mat, wide, high, high * 0.32, rng)
        L.place(o, (dx, dy, ground_height(dx, dy) - 0.2), tilt=lean, toward=0.0 if dx > 0 else math.pi)
    lamp(0, -3.4, 1.4, "#9b7bff", 520, radius=1.2)
    lamp(-4.6, -1.8, 1.4, "#64d8ff", 240, radius=0.9)
    lamp(4.8, -1.6, 1.6, "#a06bff", 240, radius=0.9)
    lamp(0, 5.5, 6.5, "#8fe6ff", 700, radius=2.0)
    rock = L.mat_snowy("M_Card_Rock", "#69717c", snow_from=0.3, snow_to=0.6)
    for k, (x, y, r) in enumerate(((-5.6, -3.4, 0.7), (5.9, -3.9, 0.8), (-8.6, -1.0, 1.0), (8.8, -1.6, 0.9))):
        o = L.rock(f"Card_Rock_{k}", rock, r, r * 0.8, rng, subdiv=3, rough=0.16)
        o.location = (x, y, ground_height(x, y) - 0.1)
        S.shade_smooth(o)
        K._snow_pile(f"Card_RockSnow_{k}", (x, y + 0.1 * r, ground_height(x, y) - 0.1 + r * 0.72), r * 0.72, r * 0.6, r * 0.2, seed=k)


def holiday():
    """the big tree with its presents, and a house with its lights on"""
    ground()
    woods(9.0, 8)

    def build():
        pines.pine("CardTree", 1, size=1.0, tiers=7, snow=0.3, shapes=("narrow", "wide"))
        pines.ornaments("CardTree", 1, size=1.0, tiers=7, count=84, lights=72)
        old = next(o for o in bpy.context.scene.objects if o.name.startswith("CardTree_Star"))
        at = old.location.copy()
        bpy.data.objects.remove(old)
        lobby.upright_star(1.25).location = at - Vector((0, 0, 0.1))

    stand(group("CardTree", build), 1.6, 1.4, turn=0.4, size=0.86, z=ground_height(1.6, 1.4) - 0.5)
    lamp(0.4, -3.6, 3.4, "#ffd27a", 430, radius=1.2)
    lamp(3.4, -2.8, 6.0, "#ffd27a", 220, radius=1.0)
    lamp(1.6, 0.6, 9.4, "#ffe09a", 160, radius=0.6)
    stand(group("CardCabin", lobby.cabin), -8.6, 9.4, turn=0.42, size=0.98, z=0.5)
    lamp(-6.6, 4.4, 2.6, "#ffb95e", 420, radius=1.0)
    paper = {n: S.mat_paint(f"M_Card_Paper_{n}", c, rough=0.4, coat=0.4) for n, c in (("red", "cranberry"), ("green", "#2f8a5a"), ("blue", "#2f6fd0"), ("cream", "#f1e6d0"), ("violet", "#7a4fd0"))}
    gold = S.mat_paint("M_Card_Gold", "brass_light", rough=0.3, metal=0.3, coat=0.6)
    red = S.mat_paint("M_Card_Red", "#d02b45", rough=0.35, coat=0.6)
    white = S.mat_paint("M_Card_White", "#f7f3ea", rough=0.4, coat=0.4)
    for k, (x, y, w, d, h, p, r, t) in enumerate((
        (-1.5, -2.4, 1.9, 1.6, 1.5, "blue", gold, 0.3), (0.9, -3.3, 1.5, 1.5, 1.1, "green", red, -0.3), (3.1, -2.7, 2.0, 1.5, 1.6, "red", gold, 0.15),
        (5.3, -2.1, 1.4, 1.4, 1.2, "cream", red, 0.5), (-3.2, -1.5, 1.3, 1.3, 1.9, "violet", white, 0.7), (1.8, -2.0, 1.3, 1.3, 2.3, "cream", red, -0.2),
    )):
        K._present(f"Card_Gift_{k}", (x, y, ground_height(x, y) - 0.06), w, d, h, paper[p], r, rot=t)
    pole = K._wood("M_Card_Pole", "#6d4a30", "#3b2616", grain_scale=3.0)
    L.cylinder("CardPole", pole, 0.12, 5.6, -0.3, sides=14).location = (9.6, 0.4, 0)
    lobby.bulbs((-4.2, 6.2, 4.4), (1.4, 1.0, 7.4), 13, sag=0.5)
    lobby.bulbs((1.8, 1.0, 7.4), (9.6, 0.4, 5.1), 14, sag=0.5)


def gingerbread(x, y, turn, size=1.0):
    """a gingerbread house with icing on its edges and sweets on the roof"""

    def build():
        bread = L.mat_solid("card_bread", "#b06a2f", rough=0.75)
        dark = L.mat_solid("card_breaddark", "#8a4c1f", rough=0.75)
        icing = L.mat_solid("card_icing", "#fff8ee", rough=0.45, coat=0.5)
        glass = S.mat_paint("M_Card_Glass", "#ffd070", rough=0.15, emit=2.7, emit_color="#ffb043")
        w, d, h, top = 2.5, 2.7, 2.9, 5.6
        L.box("walls", bread, (w * 2, d * 2, h), (0, 0, 0))
        northpole.gable("roofbody", bread, -w, w, -d, d, h - 0.01, top, axis="y")
        # the roof: two slabs with scallops of icing
        for s in (-1, 1):
            slope = math.atan2(top - h, w)
            o = L.box("slab", dark, (math.hypot(w, top - h) + 0.75, d * 2 + 0.9, 0.24), (0, 0, 0), bevel=0.06)
            o.rotation_euler = (0, s * slope, 0)
            o.location = (s * (w / 2 + 0.16), 0, (h + top) / 2 - 0.02)
            snow = L.box("slabsnow", northpole.snow_mat(), (math.hypot(w, top - h) * 0.94, d * 2 + 0.7, 0.3), (0, 0, 0), bevel=0.14)
            snow.rotation_euler = (0, s * slope, 0)
            snow.location = (s * (w / 2 - 0.02), 0, (h + top) / 2 + 0.24)
            ax, az = s * (w + 0.55), h - 0.6
            V.tube("edge", [(0, -d - 0.5, top + 0.28), (ax, -d - 0.5, az + 0.18)], 0.15, icing)
            V.tube("corner", [(s * w, -d - 0.02, 0), (s * w, -d - 0.02, h - 0.2)], 0.13, icing)
            for k in range(5):
                t = (k + 0.5) / 5
                V.ball("drop", (ax * t, -d - 0.62, top + 0.28 + (az + 0.18 - top - 0.28) * t), (0.2, 0.2, 0.2), northpole.glossy(("#e63946", "#3aa655", "#f4c542", "#4ea8de")[k % 4]))
        L.box("door", L.mat_solid("card_door", "#c62f3b", rough=0.4, coat=0.6), (1.15, 0.16, 1.9), (0, -d - 0.05, 0), bevel=0.05)
        V.ball("knob", (0.36, -d - 0.18, 0.95), (0.09,) * 3, S.mat_metal("M_Card_Brass", "brass_light", rough=0.28))
        for sx in (-1, 1):
            L.box("window", glass, (0.85, 0.12, 0.95), (sx * 1.6, -d - 0.04, 1.05))
            V.tube("frame", [(sx * 1.6 + a, -d - 0.12, 1.05 + b) for a, b in ((-0.45, 0), (0.45, 0), (0.45, 0.95), (-0.45, 0.95))], 0.07, icing, cyclic=True)
        L.cylinder("round", glass, 0.42, 0.12, 0, sides=28).rotation_euler = (math.pi / 2, 0, 0)
        bpy.context.scene.objects[-1].location = (0, -d + 0.02, 3.85)
        L.box("chimney", bread, (0.75, 0.75, 1.7), (1.25, 0.8, 4.0), bevel=0.05)
        L.box("chimneysnow", northpole.snow_mat(), (0.86, 0.86, 0.2), (1.25, 0.8, 5.66), bevel=0.08)

    stand(group("CardGinger", build), x, y, turn=turn, size=size)
    lamp(x - 1.0 * math.sin(-turn), y - 5.0 * size, 2.0, "#ffb95e", 300, radius=1.0)


def cane(x, y, turn, size=1.0):
    """a candy cane: up, and round in a hook"""

    def build():
        red, white = S.mat_paint("M_Card_PoleRed", "#d8202f", rough=0.18, coat=1.0), S.mat_paint("M_Card_PoleWhite", "#f8f6f2", rough=0.18, coat=1.0)
        path = [Vector((0, 0, 3.4 * k / 24 - 0.2)) for k in range(25)]
        path += [Vector((0.8 - 0.8 * math.cos(a), 0, 3.2 + 0.8 * math.sin(a))) for a in [math.pi * 1.12 * k / 24 for k in range(1, 25)]]
        V.tube("Cane", [tuple(p) for p in path], 0.27, white)
        for end in (path[0], path[-1]):
            V.ball("CaneEnd", tuple(end), (0.27,) * 3, white)
        # the red goes round it like a thread
        far = [0.0]
        for a, b in zip(path, path[1:]):
            far.append(far[-1] + (b - a).length)
        pts, steps = [], 420
        for i in range(steps + 1):
            d = far[-1] * i / steps
            k = next(j for j in range(len(path) - 1) if far[j + 1] >= d - 1e-6)
            t = (d - far[k]) / (far[k + 1] - far[k])
            at, along = path[k].lerp(path[k + 1], t), (path[k + 1] - path[k]).normalized()
            side = Vector((0, 1, 0))
            up = along.cross(side)
            a = d * 4.4
            pts.append(tuple(at + (side * math.cos(a) + up * math.sin(a)) * 0.2))
        V.tube("CaneStripe", pts, 0.115, red)

    stand(group("CardCane", build), x, y, turn=turn, size=size)


def north():
    """the North Pole: a striped pole with a golden ball, candy canes and a gingerbread house"""
    ground()
    woods(8.0, 15)
    gingerbread(-7.4, 6.4, 0.42, 1.12)
    ice = L.mat_crystal("M_Card_Ice", "#9fe4ff", glow=0.12, transmission=0.4, rough=0.08)
    rng = random.Random(5)
    for k in range(9):
        a = math.tau * k / 9 + 0.2
        o = L.box(f"Card_Block_{k}", ice, (1.3, 0.8, 0.85), (0, 0, 0), bevel=0.1)
        o.location = (math.cos(a) * 1.75 + 1.2, math.sin(a) * 1.75, ground_height(0, 0) - 0.05)
        o.rotation_euler = (0, 0, a + math.pi / 2)
    red, white = S.mat_paint("M_Card_PoleRed", "#d8202f", rough=0.18, coat=1.0), S.mat_paint("M_Card_PoleWhite", "#f8f6f2", rough=0.18, coat=1.0)
    L.cylinder("Card_Pole", white, 0.62, 7.6, 0, sides=48).location = (1.2, 0, 0)
    for turn in range(3):
        pts = [(1.2 + math.cos(t * 2.6 + turn * math.tau / 3) * 0.46, math.sin(t * 2.6 + turn * math.tau / 3) * 0.46, 0.2 + t * 1.23) for t in [k * 0.05 for k in range(121)]]
        V.tube("Card_Stripe", pts, 0.23, red)
    gold = S.mat_paint("M_Card_Ball", "#ffce54", rough=0.12, metal=0.85, coat=1.0, emit=0.35, emit_color="#ffb52e")
    V.ball("Card_Ball", (1.2, 0, 8.45), (1.12,) * 3, gold)
    V.ball("Card_Collar", (1.2, 0, 7.5), (0.86, 0.86, 0.24), gold)
    K._snow_pile("Card_BallSnow", (1.2, 0.1, 9.38), 0.62, 0.62, 0.22, seed=2)
    cane(-2.5, -2.0, math.pi, 1.0)
    cane(4.9, -2.0, 0.0, 1.0)
    stand(group("CardSnowman", northpole.snowman), 7.9, 0.4, turn=-0.35, size=0.98)
    paper = {n: S.mat_paint(f"M_Card_Paper_{n}", c, rough=0.4, coat=0.4) for n, c in (("green", "#2f8a5a"), ("blue", "#2f6fd0"), ("violet", "#7a4fd0"))}
    goldr = S.mat_paint("M_Card_Gold", "brass_light", rough=0.3, metal=0.3, coat=0.6)
    for k, (x, y, w, h, p, t) in enumerate(((3.3, -3.4, 1.5, 1.2, "green", 0.4), (-0.8, -3.6, 1.3, 1.4, "blue", -0.3), (-4.9, -2.2, 1.2, 1.0, "violet", 0.2))):
        K._present(f"Card_NGift_{k}", (x, y, ground_height(x, y) - 0.06), w, w, h, paper[p], goldr, rot=t)
    lamp(-0.6, -4.2, 4.2, "#ffe2b0", 420, radius=1.2)
    lamp(1.2, -2.6, 8.6, "#ffd27a", 150, radius=0.8)
    lamp(5.6, -3.4, 2.6, "#ffcf8a", 160, radius=0.8)
    lobby.bulbs((1.2, -0.2, 7.3), (-5.4, 4.0, 5.4), 13, sag=0.5)
    lobby.bulbs((1.2, -0.2, 7.3), (9.6, 4.0, 5.4), 13, sag=0.5)


CARDS = {
    # name: (what builds it, eye, aim, lens, moon, light of the sky)
    "prismfall": (prismfall, (0, -15.8, 2.4), (0, 0, 4.5), 30, 1.0, "#4b58c8"),
    "holiday": (holiday, (-0.4, -17.5, 3.4), (-0.6, 0, 4.7), 34, 1.0, "#4468b8"),
    "northpole": (north, (0.6, -17.0, 3.0), (0.5, 0, 4.75), 33, 1.1, "#4a86c0"),
}


def shoot(name):
    build, eye, aim, lens, moon, sky = CARDS[name]
    lobby.GLOWS.clear()
    scene = S.new_scene(f"Prismfall_Card_{name}", samples=64)
    scene.cycles.max_bounces = 5
    scene.cycles.sample_clamp_indirect = 2.5
    scene.cycles.use_denoising = True
    scene.cycles.denoiser = "OPENIMAGEDENOISE"
    scene.cycles.denoising_input_passes = "RGB_ALBEDO_NORMAL"
    r = scene.render
    r.film_transparent = True
    r.resolution_x, r.resolution_y = SIZE
    r.resolution_percentage = PERCENT
    if PERCENT < 100:
        scene.cycles.samples = 20
    bg = scene.world.node_tree.nodes["Background"]
    bg.inputs["Color"].default_value = (*S.rgb(sky), 1.0)
    bg.inputs["Strength"].default_value = 0.5
    lobby.sun("L_Moon", (-0.47, -0.37, 0.80), (0.62, 0.76, 1.0), moon, 4.0)
    lobby.sun("L_Aurora", (0.25, 0.9, 0.42), (0.45, 1.0, 0.86), 0.7, 30.0)
    data = bpy.data.cameras.new("CAM_Card")
    data.lens = lens
    data.clip_end = 400
    cam = bpy.data.objects.new("CAM_Card", data)
    scene.collection.objects.link(cam)
    cam.location = eye
    cam.rotation_euler = (Vector(aim) - Vector(eye)).to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam
    build()
    lobby.only_glow()
    r.filepath = os.path.join(OUT, f"card-{name}.png")
    bpy.ops.render.render(write_still=True)
    print("RENDERED", name, flush=True)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    for name in ARGS[1:] or list(CARDS):
        shoot(name)
