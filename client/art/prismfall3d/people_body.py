"""
The body of the characters, and what clothes, hair and faces are put together from.

people.py turns figures into the game's file, people_outfits.py and people_gear.py design them.
Units: one unit is the radius of a player's hit circle. +x is forward, +y left, +z up.
"""

import json
import math
import os
import random
import sys
import zlib

import bpy
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import people_kit as P  # noqa: E402
import style as S  # noqa: E402

# ------------------------------------------------------------------ proportions (client/src/people/pose.ts has the same)

HIP_Z = 0.95
HIP_Y = 0.27
SHOULDER = Vector((0.0, 0.70, 1.72))
NECK_Z = 1.98
ARM = (0.84, 0.86)  # upper arm, forearm to the middle of the palm
LEG = (0.42, 0.40)  # thigh, shin to the ankle
ANKLE_Z = 0.15
HAND_Z = 1.45  # how high the weapon is held: this plane of the picture is where the game's bullets fly

# ------------------------------------------------------------------ surfaces

PLAIN, SKIN, HAIR, GEM = 0, 1, 2, 3  # how the light treats it (client/src/people/shaders.ts)


def surf(color, c2=None, c3=None, pat="", scale=(1.0, 1.0), rough=0.85, metal=0.0, sheen=0.25, coat=0.0, glow=0.0, kind=PLAIN, slot=""):
    """What something is made of. `pat`: a pattern from people_patterns.py, with its second and third
    colour; `scale`: how often it repeats along u and v. `slot`: a name by which the game may give it
    another colour (the cloth of a backpack takes the colour of the skin)."""
    if isinstance(scale, (int, float)):
        scale = (scale, scale)
    rt = {"c": color, "r": rough, "m": metal, "h": sheen, "k": coat, "g": glow, "t": kind}
    if pat:
        rt.update({"d": c2 or color, "e": c3 or c2 or color, "p": pat, "s": [round(scale[0], 3), round(scale[1], 3)]})
    if slot:
        rt["n"] = slot
    key = json.dumps(rt, sort_keys=True)
    name = f"P_{zlib.crc32(key.encode()):08x}"
    mat = bpy.data.materials.get(name)
    if not mat:
        mat = S.mat_paint(name, color, rough=max(0.05, rough), coat=coat)
        mat["rt"] = key
    return mat


def cloth(color, **k):
    return surf(color, **{"rough": 0.9, "sheen": 0.3, **k})


def wool(color, scale=(2.0, 2.2), **k):
    """Fleece: small round curls."""
    return surf(color, **{"rough": 1.0, "sheen": 0.55, "pat": "wool", "scale": scale, **k})


def pelt(color, scale=(2.0, 1.6), **k):
    """Fur with hairs."""
    return surf(color, **{"rough": 1.0, "sheen": 0.6, "pat": "hairs", "scale": scale, **k})


def leather(color, **k):
    return surf(color, **{"rough": 0.5, "sheen": 0.0, **k})


def skin(color="#f6c39b", **k):
    return surf(color, **{"rough": 0.6, "sheen": 0.1, "kind": SKIN, **k})


def hair_mat(color, **k):
    return surf(color, **{"rough": 0.42, "sheen": 0.1, "kind": HAIR, "pat": "strands", "scale": (2.0, 0.6), **k})


def gloss(color, **k):
    return surf(color, **{"rough": 0.12, "sheen": 0.0, "coat": 1.0, **k})


def metal(color, rough=0.3, **k):
    return surf(color, **{"rough": rough, "metal": 1.0, "sheen": 0.0, **k})


def jewel(color, glow=0.35, **k):
    return surf(color, **{"rough": 0.08, "sheen": 0.0, "coat": 1.0, "glow": glow, "kind": GEM, **k})


def light(color, glow=1.0, **k):
    return surf(color, **{"rough": 0.6, "sheen": 0.0, "glow": glow, **k})


def mixed(a, b, t):
    """Between two colours."""
    pa, pb = ([int(c[i : i + 2], 16) for i in (1, 3, 5)] for c in (a, b))
    return "#" + "".join(f"{round(x + (y - x) * t):02x}" for x, y in zip(pa, pb))


# ------------------------------------------------------------------ a figure and its bones

# the bones, in the order the game knows them (client/src/people/pose.ts)
BONES = (
    "root", "hips", "torso", "head", "eyes",
    "armL", "armR", "foreL", "foreR", "wristL", "wristR", "handL", "handR",
    "thighL", "thighR", "shinL", "shinR", "footL", "footR",
    "tail1", "tail2", "tail3", "bob",
    "brows", "mouth", "smile", "glint",
)  # fmt: skip
ON_HEAD = ("head", "eyes", "bob", "brows", "mouth", "smile", "glint")
UNDER, OVER = 0, 1  # drawn under the weapon, or over it


class Part:
    def __init__(self, obj, bone, layer, group, other=None, weight=None):
        self.obj, self.bone, self.layer, self.group = obj, bone, layer, group
        self.other, self.weight = other, weight  # a second bone, and how much of the first one each point follows


class Figure:
    def __init__(self, **about):
        self.parts = []
        self.about = about  # what else the game should know: {"slim": .9}
        self.hat = None  # a hat covers the head from this elevation up: hair lies flat under it

    def on(self, bone, group="body", other=None, weight=None):
        """Everything made inside `with f.on("head"):` hangs on that bone.
        "gripL" and "gripR" are the hands again, but drawn over the weapon, like the head.
        `other`, `weight(point)`: the points follow two bones, the first one by that much."""
        layer = OVER if bone in (*ON_HEAD, "gripL", "gripR") else UNDER
        bone = bone.replace("grip", "hand")
        if bone in ("hips", "thighL", "thighR", "shinL", "shinR", "footL", "footR") and group == "body":
            group = "legs"
        fig = self

        class Collect:
            def __enter__(self):
                self.before = set(bpy.context.scene.objects)

            def __exit__(self, *_):
                for o in bpy.context.scene.objects:
                    if o not in self.before:
                        fig.parts.append(Part(o, bone, layer, group, other, weight))
                return False

        return Collect()


def basis(origin, x, up):
    x = Vector(x).normalized()
    z = Vector(up)
    z = (z - x * z.dot(x)).normalized()
    y = z.cross(x)
    m = Matrix((x, y, z)).transposed().to_4x4()
    m.translation = Vector(origin)
    return m


def two_bones(a, target, l1, l2, pole):
    """Where the elbow or knee is, when the end of the limb has to be at the target."""
    a, target = Vector(a), Vector(target)
    d = target - a
    dist = max(1e-4, d.length)
    reach = (l1 + l2) * 0.998
    k = max(1.0, dist / reach)
    l1, l2 = l1 * k, l2 * k
    u = d / dist
    along = (l1 * l1 - l2 * l2 + dist * dist) / (2 * dist)
    h = math.sqrt(max(0.0, l1 * l1 - along * along))
    p = Vector(pole)
    p = (p - u * p.dot(u)).normalized()
    return a + u * along + p * h, k


# arms hanging, away from the body: nothing of them darkens a jacket for good (they move)
AT_EASE = {"hands": ((0.30, 1.28), (0.30, -1.28)), "hand_z": 0.86}


def pose(fig, hands=((1.72, -0.02), (0.90, -0.06)), hand_z=HAND_Z, look=-10.0):
    """Stand with a rifle, for the .blend files, or `AT_EASE`, for the light that reaches each place.
    hands: where the left and the right hand are (forward, left)."""
    reach = (hands[0][0] - hands[1][0]) * 0.55 - (hands[0][1] + hands[1][1]) * 0.25
    twist = -math.degrees(math.atan2(max(-0.6, min(0.6, reach)), 1.0))
    torso = Matrix.Translation((0, 0, HIP_Z)) @ Matrix.Rotation(math.radians(twist), 4, "Z") @ Matrix.Translation((0, 0, -HIP_Z))
    M = {"torso": torso, "root": Matrix.Identity(4)}
    M["hips"] = Matrix.Translation((0, 0, HIP_Z)) @ Matrix.Rotation(math.radians(twist * 0.35), 4, "Z") @ Matrix.Translation((0, 0, -HIP_Z))
    neck = torso @ Vector((0.03, 0, NECK_Z))
    M["head"] = Matrix.Translation(neck) @ Matrix.Rotation(math.radians(twist * 0.15), 4, "Z") @ Matrix.Rotation(math.radians(look), 4, "Y")
    for side, name, hand in ((1, "L", hands[0]), (-1, "R", hands[1])):
        s = torso @ Vector((SHOULDER.x, SHOULDER.y * side, SHOULDER.z))
        t = Vector((hand[0], hand[1], hand_z))
        e, k = two_bones(s, t, ARM[0], ARM[1], (-0.35, side * 0.75, -0.75))
        M["arm" + name] = basis(s, e - s, (0, 0, 1)) @ Matrix.Diagonal((k, 1, 1, 1))
        M["fore" + name] = basis(e, t - e, (0, 0, 1)) @ Matrix.Diagonal((k, 1, 1, 1))
        M["hand" + name] = basis(t, (1, 0, 0), (0, 0, 1))
        M["wrist" + name] = basis(e + (t - e) * 0.72, t - e, (0, 0, 1))
        hip = M["hips"] @ Vector((0, HIP_Y * side, HIP_Z))
        foot = Vector((0.02, 0.31 * side, ANKLE_Z))
        knee, _ = two_bones(hip, foot, LEG[0], LEG[1], (1, 0.1 * side, 0))
        M["thigh" + name] = basis(hip, knee - hip, (1, 0, 0))
        M["shin" + name] = basis(knee, foot - knee, (1, 0, 0))
        M["foot" + name] = Matrix.Translation(foot) @ Matrix.Rotation(math.radians(7 * side + twist * 0.2), 4, "Z")
    for b in ("tail1", "tail2", "tail3"):
        M[b] = M["torso"]
    for b in ON_HEAD:
        M[b] = M["head"]
    for p in fig.parts:
        p.obj.matrix_world = M[p.bone]
    return M


def round_ring(r, z=0.0, n=20, x=0.0, ry=None):
    """Points round the z axis."""
    return [Vector((x + math.cos(math.tau * i / n) * r, math.sin(math.tau * i / n) * (ry or r), z)) for i in range(n)]


# ------------------------------------------------------------------ the head

TONES = {"light": "#f6c39b", "warm": "#e9ab7c", "tan": "#cf8d5c", "brown": "#a06a43", "dark": "#74482d", "pale": "#fbd9c0"}


def head(f, tone="light", nose=True, ears=True):
    k = P.Skull((0.03, 0, 0.45), (0.50, 0.475, 0.54))
    tone = TONES.get(tone, tone)
    f.tone = tone
    with f.on("head"):
        m = skin(tone)
        k.build(m)
        if ears:
            for y in (-1, 1):
                P.blob(m, (0.02, y * 0.48, 0.41), (0.09, 0.055, 0.12), rot=(y * 8, 0, y * -18), sides=10, rows=6, name="Ear")
        if nose:
            p, n = k.at(0, -9)
            P.blob(m, p + n * 0.012, (0.055, 0.06, 0.048), sides=10, rows=6, name="Nose")
    return k


def on_skull(k, way, n=2):
    """A path over the head. way: (azimuth, elevation, how far out); returns (point, normal) pairs."""
    rows = []
    for az, el, lift in way:
        a, e = math.radians(az), math.radians(el)
        rows.append((math.cos(e) * math.cos(a), math.cos(e) * math.sin(a), math.sin(e), lift))
    out = []
    for x, y, z, lift in P.smooth(rows, n):
        d = Vector((x, y, z)).normalized()
        el = math.degrees(math.asin(max(-1, min(1, d.z))))
        az = math.degrees(math.atan2(d.y, d.x))
        out.append(k.at(az, min(el, 88), lift))
    return out


def face(f, k, eye="#2a1a17", iris=None, brows="#4a2c19", mood="calm", mouth=True, blush=True, spread=24, size=1.0, el=2):
    """Eyes, brows, a mouth, and the smile it can turn into. mood: calm, brave, glad, stern, sly."""
    f.about["eyes"] = round(k.at(spread, el)[0].z, 3)
    tilt, high = {"calm": (0, 0), "brave": (1.5, 0.5), "glad": (-4, 1.5), "stern": (12, -1), "sly": (6, 0)}[mood]
    on = lambda az, el_, lift=0.0: k.at(az, el_, lift)
    wide = math.degrees(0.088 * size / k.half[1])
    tall = math.degrees(0.136 * size / k.half[2])
    for s in (-1, 1):
        with f.on("eyes"):
            look = gloss(eye, coat=0.35, glow=0.55, pat="iris", c2=iris, c3=mixed(iris, "#ffffff", 0.45), scale=(1.0, 0.985 / (0.1105 * size + 0.018))) if iris else gloss(eye)
            P.patch(look, on, P.oval(wide, tall, 28, mid=(s * spread, el)), 0.014, 0.012, rim=0.018, name="Eye")
            # lashes: a dark line round the top, thickest outside
            way = [(s * (spread - wide * 0.98), el + tall * 0.35, 0.02), (s * (spread - wide * 0.55), el + tall * 0.92, 0.026), (s * (spread + wide * 0.35), el + tall * 1.02, 0.028), (s * (spread + wide * 1.22), el + tall * 0.42, 0.024)]
            P.plait(surf(eye, rough=0.6, sheen=0.0), on_skull(k, way, 3), 0.021 * size, 0.012, (0.25, 0.75, 1.0, 0.9, 0.25), sides=6, name="Lash")
        with f.on("glint"):
            # the light is at the top left of an eye, for both of them (a glint on the right one is nearer to the nose)
            P.patch(light("#ffffff", 0.9), on, P.oval(3.4 * size, 3.9 * size, 12, mid=(s * spread + 2.6 * size, el + 5.4 * size)), 0.028, 0.004, rim=0.006, name="Glint")
            P.patch(light("#ffffff", 0.5), on, P.oval(1.6 * size, 1.8 * size, 8, mid=(s * spread - 3.4 * size, el - 6.2 * size)), 0.026, 0.004, rim=0.006, name="Glint2")
        if brows:
            with f.on("brows"):
                up = el + 18 + high
                way = [(s * (spread - 13), up - tilt, 0.014), (s * (spread + 1), up + 4 - tilt * 0.3, 0.022), (s * (spread + 14), up - 0.5 + tilt * 0.35, 0.012)]
                P.plait(hair_mat(brows), on_skull(k, way, 3), 0.034, 0.022, (0.6, 1.0, 0.95, 0.25), sides=8, name="Brow")
        if blush:
            with f.on("head"):
                rosy = skin(f.tone, pat="fade", c2=mixed(f.tone, "#ea5f50", 0.5), scale=(1.0, 0.92 / 0.088))
                P.patch(rosy, on, P.oval(11.5, 8.0, 20, mid=(s * 42, -13.5)), 0.003, 0.004, rim=None, name="Blush")
    if mouth:
        far, up = {"calm": (8.5, 3.0), "brave": (9, 3.2), "glad": (12, 5), "stern": (8, -2), "sly": (10, 3)}[mood]
        f.about["mouth"] = round(k.at(0, -24)[0].z, 3)
        with f.on("mouth"):
            way = [(-far, -25 + up, 0.006), (-far * 0.5, -25.4, 0.009), (far * 0.5, -25.4, 0.009), (far, -25 + up * (1.6 if mood == "sly" else 1), 0.006)]
            P.plait(surf("#7a322c", rough=0.7), on_skull(k, way, 3), 0.021, 0.013, (0.35, 0.95, 1.0, 0.95, 0.35), sides=6, name="Mouth")
        with f.on("smile"):
            # open, laughing: flat above, round below, teeth and a tongue in it
            n = 14
            lip = [(-13 + 26 * i / (n - 1), -18.5 - 1.6 * math.sin(math.pi * i / (n - 1))) for i in range(n)]
            chin = [(13 * math.cos(math.pi * i / n), -19 - 13.5 * math.sin(math.pi * i / n) ** 0.8) for i in range(1, n)]
            P.patch(surf("#5c1f1f", rough=0.8, sheen=0.0), on, chin[::-1] + lip[::-1], 0.012, 0.004, rim=0.02, name="Smile")
            P.patch(surf("#e2706a", rough=0.5, sheen=0.0), on, P.oval(6.2, 3.6, 14, mid=(0, -28.6)), 0.018, 0.006, rim=0.01, name="Tongue")
            teeth = [(10.6 * math.cos(math.tau * i / 16), -20.9 + (1.6 if math.sin(math.tau * i / 16) > 0 else 1.9) * math.sin(math.tau * i / 16)) for i in range(16)]
            P.patch(surf("#fff9ef", rough=0.5, sheen=0.0, glow=0.15), on, teeth, 0.02, 0.004, rim=0.01, name="Teeth")


def strands(f, k, color, rows, base=None, edge=None, thick=0.45, name="Hair", group="hair", sides=8, mat=None):
    """Hair: a close cap, and locks over it. rows: (width, [(azimuth, elevation, how far out), …]) from root to tip."""
    m = mat or hair_mat(color)
    if f.hat is not None and group == "hair":
        rows = [(wide, [(az, el, min(up, 0.02 if el > f.hat + 14 else 0.05 if el > f.hat - 8 else 0.09 if el > f.hat - 20 else up)) for az, el, up in way]) for wide, way in rows]
        thick *= 0.5 if thick <= 0.5 else 0.4
    with f.on("head", group):
        if edge is not False:
            low = edge or (lambda az: -16 + 46 * max(0.0, math.cos(math.radians(az))) ** 0.8)
            k.cap(m, low, lambda az, t: (base or 0.045) + 0.02 * math.sin(math.pi * t), sides=24, rows=6, lip=0.035, name=name + "Cap")
        for wide, way in rows:
            P.plait(m, on_skull(k, way, 2), wide, wide * thick, sides=sides, sharp=1.7, name=name + "Lock")


def hair_messy(f, k, color):
    """Thick tousled hair, swept over the brow to one side, its ends sticking out."""
    c = (165, 64, 0.07)
    rnd = random.Random(5)
    rows = []
    # the back and the sides: down, and out at the tips
    for i, az in enumerate((66, 92, 119, 146, 173, 200, 227, 254, 281)):
        q = az + rnd.uniform(-5, 5)
        t = q + rnd.choice((-1, 1)) * rnd.uniform(6, 14)
        rows.append((rnd.uniform(0.17, 0.2), [c, (q, 34, 0.1), (q, 2, 0.12), (t, -26 + rnd.uniform(-5, 6), 0.21)]))
    # over the brow
    for tip, el, w in ((66, -6, 0.15), (47, 10, 0.17), (27, 23, 0.18), (6, 29, 0.18), (-15, 31, 0.17), (-36, 21, 0.17), (-58, 2, 0.16)):
        rows.append((w, [c, (tip * 0.6 - 18, 72, 0.17), (tip - 13, (el + 74) / 2, 0.17), (tip, el, 0.13)]))
    # and on top, a few that will not lie down
    for az, el, up in ((112, 50, 0.21), (-96, 48, 0.2), (180, 34, 0.2), (52, 56, 0.235), (-28, 60, 0.235)):
        rows.append((0.17, [(165, 60, 0.09), (az * 0.6 + 60, 80, 0.17), (az, 68, 0.2), (az + 10, el, up)]))
    strands(f, k, color, rows)
    with f.on("head", "hair"):
        # where they all begin
        P.blob(hair_mat(color), k.at(168, 66, 0.13)[0], (0.17, 0.15, 0.09), rot=(0, -20, 0), sides=12, rows=8, name="Whorl")


def hair_short(f, k, color, height=0.06):
    """Cut short at the sides, a little longer on top."""
    rows = []
    for i in range(7):
        y = -54 + i * 18
        rows.append((0.12, [(180 - y * 0.3, 62, height), (90 if y > 0 else -90, 88 - abs(y) * 0.5, height + 0.08), (y, 36 + 6 * math.cos(math.radians(y * 2)), height + 0.05)]))
    strands(f, k, color, rows, base=0.03)


def hair_long(f, k, color, length=1.0, tie=None):
    """Long hair, parted at the side and falling over the back; with `tie` a ponytail."""
    c = (20, 74, 0.06)
    rows = []
    for az, el, w in ((78, -20, 0.17), (56, -8, 0.16), (38, 14, 0.15), (-24, 24, 0.18), (-46, 8, 0.17), (-66, -10, 0.17), (-84, -22, 0.17)):
        rows.append((w, [c, (az * 0.8, 60, 0.13), (az, (el + 50) / 2, 0.12), (az * 1.04, el, 0.08)]))
    for az in (100, 125, 150, 175, 200, 225, 250):
        rows.append((0.19, [c, (az, 60, 0.1), (az, 24, 0.12), (az, -26, 0.12 if not tie else 0.05)]))
    strands(f, k, color, rows)
    m = hair_mat(color)
    if tie:
        with f.on("head", "hair"):
            p, n = k.at(180, 30, 0.12)
            P.ribbon(cloth(tie), [(p + Vector((0.02, math.cos(a) * 0.13, math.sin(a) * 0.13)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * i / 10 for i in range(10)]], 0.1, 0.04, closed=True, name="Tie")
        with f.on("tail1", "hair"):
            q = Vector((0.03 - 0.62, 0, NECK_Z + 0.75))
            for y, w in ((-0.1, 0.17), (0.1, 0.17), (0.0, 0.2)):
                P.plait(m, [(q + Vector((-0.02 - 0.24 * math.sin(math.pi * min(1, t * 1.1)), y * (1 + t), -t * 0.95 * length)), Vector((-1, y, 0.2))) for t in (0, 0.2, 0.45, 0.7, 1.0)], w, 0.13, sides=10, name="Ponytail")
        f.about.setdefault("tail", [[-0.6, 0, NECK_Z + 0.75], [-0.7, 0, NECK_Z + 0.4], [-0.7, 0, NECK_Z]])
    else:
        with f.on("torso", "hair"):
            for y in (-0.36, -0.18, 0.0, 0.18, 0.36):
                x = -0.5 + abs(y) * 0.35
                P.plait(m, [(Vector((x + 0.06, y * 0.9, 2.5)), Vector((-1, y, 0))), (Vector((x - 0.08, y, 2.2)), Vector((-1, y, 0.1))), (Vector((x - 0.13, y * 1.15, 1.9)), Vector((-1, y, 0.1))), (Vector((x - 0.1, y * 1.15, 1.9 - 0.42 * length)), Vector((-1, y, 0)))], 0.17, 0.1, sides=8, name="LongHair")


def hair_spiky(f, k, color):
    """Spikes, brushed up and back."""
    rows = []
    for az, el, up, w in ((0, 52, 0.34, 0.17), (32, 44, 0.32, 0.16), (-32, 44, 0.32, 0.16), (64, 34, 0.29, 0.16), (-64, 34, 0.29, 0.16), (95, 24, 0.27, 0.16), (-95, 24, 0.27, 0.16),
                          (125, 14, 0.27, 0.16), (-125, 14, 0.27, 0.16), (155, 6, 0.27, 0.16), (-155, 6, 0.27, 0.16), (180, 26, 0.3, 0.17), (150, 48, 0.36, 0.16), (-150, 48, 0.36, 0.16), (90, 62, 0.38, 0.16), (-90, 62, 0.38, 0.16), (0, 78, 0.38, 0.16)):  # fmt: skip
        rows.append((w, [(az, max(-10, el - 26), 0.03), (az, el - 6, 0.12), (az + (6 if az >= 0 else -6), el + 6, up)]))
    strands(f, k, color, rows, thick=0.6)


def hair_curly(f, k, color, size=0.15):
    """A big head of curls."""
    m = surf(color, rough=0.75, sheen=0.35, pat="wool", scale=(1.6, 1.6), kind=HAIR)
    rnd = random.Random(4)
    with f.on("head", "hair"):
        # (what one sees between them is hair too)
        k.cap(m, lambda az: -20 + 50 * max(0.0, math.cos(math.radians(az))) ** 0.8, lambda az, t: 0.03, sides=22, rows=6, lip=0.02, name="CurlCap")
        for i in range(34):
            z = 1 - (i + 0.5) / 34 * 1.25
            az = math.degrees(i * math.pi * (3 - math.sqrt(5)))
            el = math.degrees(math.asin(z))
            a = (az + 180) % 360 - 180
            if (el < 34 and abs(a) < 58) or (f.hat is not None and el > f.hat - 12):
                continue
            p, n = k.at(az, el, 0.07 + rnd.uniform(0, 0.05))
            P.blob(m, p, size * rnd.uniform(1.0, 1.3), sides=9, rows=6, name="Curl")


def hair_buns(f, k, color, tie="#e0574d"):
    """Parted in the middle, a bun on each side."""
    rows = []
    for s in (-1, 1):
        for az, el in ((16, 30), (38, 14), (60, 0)):
            rows.append((0.16, [(180, 80, 0.05), (s * 70, 78, 0.1), (s * az * 1.1, (el + 60) / 2, 0.11), (s * az, el, 0.06)]))
        for az, el in ((90, -14), (120, -20), (155, -20)):
            rows.append((0.18, [(180, 80, 0.05), (s * az, 50, 0.09), (s * az, 15, 0.09), (s * az, el, 0.06)]))
    strands(f, k, color, rows)
    m = hair_mat(color)
    with f.on("head", "hair"):
        for s in (-1, 1):
            p, n = k.at(s * 118, 52, 0.2)
            P.blob(m, p, 0.2, sides=14, rows=9, name="Bun")
            P.ribbon(cloth(tie), [(p - n * 0.13 + (n.cross(Vector((0, 0, 1))).normalized() * math.cos(a) + n.cross(n.cross(Vector((0, 0, 1)))).normalized() * math.sin(a)) * 0.14, n) for a in [math.tau * i / 10 for i in range(10)]], 0.05, 0.05, closed=True, name="BunTie")


def beard(f, k, color, full=1.0):
    rows = []
    for s in (-1, 1):
        for az, el, tip in ((58, -8, -40), (44, -20, -54), (30, -30, -62), (14, -33, -66)):
            rows.append((0.13, [(s * az, el, 0.03), (s * az * 0.95, (el + tip) / 2, 0.08 * full), (s * az * 0.8, tip, 0.14 * full)]))
        rows.append((0.07, [(s * 2, -17, 0.05), (s * 14, -18, 0.07), (s * 27, -25, 0.04)]))
    rows.append((0.14, [(0, -36, 0.05), (0, -50, 0.1 * full), (0, -70, 0.17 * full)]))
    strands(f, k, color, rows, edge=False, name="Beard", group="body")


# ------------------------------------------------------------------ things on the head


def goggles(f, k, frame="#2b3036", strap="#1f7a78", lens="#ff9a2e", el=38, group="hat", lift=0.17):
    """Snow goggles, pushed up over the hair."""
    wide, high, dome = 45.0, 12.0, 0.05

    def on(az, v, up=0.0):
        return k.at(az, el + 2 - abs(az) * 0.05 + v, up)

    def outline(k_, n):
        # a box with round corners, and a dent for the nose
        got = P.oval(wide * k_, high * k_, n, 3.2)
        return [(az, v + (3.4 * k_ * math.exp(-((az / 9) ** 2)) if v < 0 else 0)) for az, v in got]

    with f.on("head", group):
        band = []
        for i in range(24):
            az = 360 * i / 24
            band.append(k.at(az, el * math.cos(math.radians(az)) * 0.9 + 14 * (1 - math.cos(math.radians(az))) * 0.5, lift))
        P.ribbon(cloth(strap), band, 0.13, 0.03, closed=True, name="GoggleStrap")
        P.ribbon(surf(frame, rough=0.4), [on(az, v, lift + 0.012) for az, v in outline(1.0, 44)], 0.085, 0.115, closed=True, turns=1, name="GoggleFrame")
        P.patch(gloss(lens, glow=0.12), on, outline(0.95, 40), lift + 0.075, dome, rim=0.05, name="GoggleLens")
        for a, w in ((20, 0.022), (12, 0.011)):
            glint = []
            for d, e in ((4, 6.5), (0, 0), (-4, -6.5)):
                away = min(1.0, math.hypot((a + d) / wide, e / high))
                glint.append(on(a + d, e, lift + 0.082 + dome * (1 - away * away)))
            P.plait(light("#fff6e0", 0.8), glint, w, 0.006, (0.6, 1, 0.6), sides=6, name="GoggleGlint")


def beanie(f, k, color, band=None, bobble=None, pat="knit", c2=None, c3=None, scale=(1.5, 2.6), group="hat", low=20, tall=0.18):
    """A knitted hat with a folded brim and a bobble that swings."""
    body = surf(color, c2=c2, c3=c3, pat=pat, scale=scale, rough=1.0, sheen=0.5)
    rim = surf(band or color, pat="knit", scale=(3.0, 1.2), rough=1.0, sheen=0.5)
    edge = lambda az: low + 6 * math.cos(math.radians(az)) - 6
    with f.on("head", group):
        k.cap(body, edge, lambda az, t: 0.10 + tall * (1 - t) ** 1.4, sides=28, rows=9, lip=0.04, name="Beanie", turns=8)
        P.fleece(rim, [k.at(a, edge(a) + 3, 0.095)[0] for a in range(0, 360, 15)], 0.075, sides=10, rough=0.03, closed=True, turns=1, squash=1.5, name="Brim")
    if bobble:
        top = k.at(0, 90, 0.10 + tall)[0]
        f.about["bob"] = [round(top.x, 3), 0, round(top.z, 3)]
        with f.on("bob", group):
            P.blob(wool(bobble, scale=(4, 3)), top + Vector((0, 0, 0.13)), 0.18, sides=14, rows=10, name="Bobble")


def cap_hat(f, k, color, brim=None, front=None, group="hat", back=False):
    """A cap with a peak."""
    m = cloth(color)
    with f.on("head", group):
        k.cap(m, lambda az: 16, lambda az, t: 0.09 + 0.05 * (1 - t), sides=26, rows=8, lip=0.03, name="Cap")
        P.blob(m, k.at(0, 90, 0.15)[0], (0.04, 0.04, 0.025), sides=8, rows=4, name="Button")
        d = -1 if back else 1
        c = k.mid + Vector((d * 0.40, 0, 0.17))
        P.blob(cloth(brim or color), c + Vector((d * 0.20, 0, -0.01)), (0.36, 0.40, 0.035), rot=(0, d * 9, 0), power=2.3, sides=20, rows=6, name="Peak", bend=lambda v: Vector((v.x, v.y, v.z - 0.35 * v.y * v.y)))
        if front:
            p, n = k.at(0, 40, 0.125)
            P.disc(cloth(front), p, n, (0.12, 0.12), 0.02, sides=16, name="Badge")


def hood_up(f, k, color, trim=None, low=-34, open_to=44, mat=None, lift=0.10, group="hat", peak=0.0):
    """A hood over the head, open at the face. `peak`: how far it runs out into a point behind."""
    m = mat or cloth(color)
    face_el = 34

    def edge(az):
        a = abs((az + 180) % 360 - 180)
        return low + (face_el - low) * (1 - min(1.0, max(0.0, (a - open_to * 0.55) / (open_to * 0.75)))) if a < open_to * 1.3 else low

    def thick(az, t):
        a = abs((az + 180) % 360 - 180) / 180
        return lift + peak * a**2 * math.sin(math.pi * min(1, t * 1.15)) + 0.03 * math.sin(math.pi * t)

    with f.on("head", group):
        k.cap(m, edge, thick, sides=30, rows=11, lip=0.05, name="Hood", turns=6)
        ring = []
        for i in range(26):
            # round the opening: up over the brow, down the cheeks
            q = math.tau * i / 26
            az, el = open_to * 1.02 * math.sin(q), 3 + (face_el + 2) * math.cos(q) * (1.0 if math.cos(q) > 0 else 1.15)
            ring.append(k.at(az, el, lift * 0.75)[0])
        P.fleece(trim or m, ring, 0.105 if trim else 0.065, sides=10, rough=0.08 if trim else 0.02, closed=True, turns=1, name="HoodTrim")


def crown(f, k, color="#f3c73a", gems=("#e2355a", "#38a6ff"), group="hat", points=7, el=40):
    g = metal(color, 0.22)
    with f.on("head", group):
        rings = [[], [], [], []]
        n = points * 4
        mid = k.mid
        for i in range(n):
            a = math.tau * i / n
            tip = 0.5 + 0.5 * math.cos(math.tau * i / 4)
            r0, r1 = 0.47, 0.54
            for j, (r, z) in enumerate(((r0, 0.30), (r1, 0.44 + 0.22 * tip), (r1 - 0.045, 0.44 + 0.22 * tip), (r0 - 0.05, 0.30))):
                rings[j].append(mid + Vector((math.cos(a) * r, math.sin(a) * r * 0.96, z)))
        P.net(g, rings, loop=True, turns=4, name="Crown")
        for i in range(points):
            a = math.tau * i / points
            P.blob(g, mid + Vector((math.cos(a) * 0.52, math.sin(a) * 0.5, 0.69)), 0.045, sides=8, rows=6, name="Ball")
            q = a + math.tau / points / 2
            P.blob(jewel(gems[i % len(gems)]), mid + Vector((math.cos(q) * 0.51, math.sin(q) * 0.49, 0.38)), (0.045, 0.045, 0.055), sides=8, rows=6, name="Gem")


def mask(f, k, color, mat=None, up=2, down=-62, wide=88):
    """Cloth over the nose and the mouth."""
    m = mat or cloth(color)
    with f.on("head"):
        rings = []
        for el in (up, up - 14, -26, -42, down):
            ring = [k.at(a, el, 0.045 + (0.03 if abs(a) < 20 and el > -30 else 0))[0] for a in range(-wide, wide + 1, 11)]
            back = [k.at(a, el, -0.05)[0] for a in range(wide, -wide - 1, -22)]
            rings.append(ring + back)
        P.net(m, rings, turns=4, name="Mask")


def shades(f, k, lens="#15171c", frame="#101216", el=2, big=1.0, kind="wide"):
    """Glasses, or one big visor."""
    with f.on("head"):
        if kind == "visor":
            path = [k.at(a, el, 0.06) for a in range(-64, 65, 13)]
            P.plait(gloss(lens, glow=0.15), path, 0.15 * big, 0.05, (0.45, 0.95, 1.0, 0.95, 0.45), sides=10, name="Visor")
            return
        for s in (-1, 1):
            p, n = k.at(s * 23, el, 0.045)
            P.disc(gloss(lens), p, n, (0.125 * big, 0.155 * big), 0.035, sides=16, power=2.8, name="Lens")
            P.plait(surf(frame, rough=0.4), [k.at(s * a, el + 3, 0.05) for a in (38, 55, 72, 90)], 0.028, 0.02, (1, 1), sides=6, name="Arm")
        P.plait(surf(frame, rough=0.4), [k.at(a, el + 4, 0.055) for a in (-10, 0, 10)], 0.03, 0.02, (1, 1), sides=6, name="Bridge")


def ears_on(f, k, color, inner=None, kind="cat", group="hat"):
    m, i = cloth(color), cloth(inner or mixed(color, "#ffffff", 0.35))
    with f.on("head", group):
        for s in (-1, 1):
            p, n = k.at(s * 62, 52, 0.08)
            if kind == "cat":
                P.plait(m, [(p + Vector((0, 0, z)) + n * z * 0.4, Vector((1, 0, 0.1))) for z in (0, 0.13, 0.27)], 0.17, 0.08, (1.0, 0.75, 0.1), sides=8, name="Ear")
                P.plait(i, [(p + Vector((0.055, 0, z)) + n * z * 0.4, Vector((1, 0, 0.1))) for z in (0.02, 0.12, 0.22)], 0.10, 0.04, (1.0, 0.75, 0.1), sides=8, name="EarIn")
            elif kind == "round":
                P.blob(m, p + n * 0.08, (0.07, 0.16, 0.16), sides=12, rows=8, name="Ear")
                P.blob(i, p + n * 0.09 + Vector((0.04, 0, 0)), (0.05, 0.1, 0.1), sides=10, rows=7, name="EarIn")


def horns(f, k, color, tip=None, way=((38, 46, 0.05), (50, 48, 0.25), (62, 62, 0.42), (66, 84, 0.52)), r=(0.13, 0.1, 0.07, 0.015), group="hat"):
    m = surf(color, rough=0.45, coat=0.3)
    with f.on("head", group):
        for s in (-1, 1):
            pts = [k.at(s * az, min(el, 85), lift)[0] for az, el, lift in way]
            P.tube(m, P.curve(pts, 3), r, 10, (1, 2), name="Horn")


# ------------------------------------------------------------------ the body

COAT = [(0.66, 0.55, 0.65), (0.70, 0.645, 0.745), (0.86, 0.655, 0.755), (1.12, 0.60, 0.70), (1.36, 0.59, 0.71), (1.60, 0.585, 0.73), (1.80, 0.50, 0.66), (1.92, 0.36, 0.48), (2.0, 0.27, 0.32)]
SHIRT = [(0.74, 0.44, 0.52), (0.78, 0.50, 0.60), (0.92, 0.51, 0.61), (1.16, 0.49, 0.60), (1.40, 0.51, 0.64), (1.62, 0.52, 0.68), (1.80, 0.44, 0.61), (1.92, 0.31, 0.43), (2.0, 0.24, 0.28)]
ROBE = [(0.28, 0.66, 0.74), (0.32, 0.74, 0.82), (0.60, 0.68, 0.77), (0.95, 0.57, 0.67), (1.30, 0.54, 0.67), (1.60, 0.54, 0.70), (1.80, 0.46, 0.63), (1.92, 0.33, 0.45), (2.0, 0.25, 0.3)]


def torso(f, mat, rows=COAT, puffs=0, deep=0.07, z0=0.74, z1=1.86, wave=None, sides=30, name="Coat", turns=6, n=3, bands=()):
    """The trunk. `puffs`: so many quilted rolls between z0 and z1. `bands`: (from this height up, another material)."""
    if puffs:
        pitch = (z1 - z0) / puffs

        def roll(deg, z):
            if z <= z0 or z >= z1:
                return -deep * 0.55 if z >= z1 else 0.0
            return deep * (abs(math.sin(math.pi * (z - z0) / pitch)) ** 0.55 - 0.55)

        heights = [rows[0][0], rows[1][0]]
        for i in range(puffs):
            heights += [z0 + pitch * (i + q) for q in ((0.02, 0.14, 0.32, 0.5, 0.68, 0.86, 0.98))]
        heights += [1.92, 1.97, 2.0]
        b = P.Body(rows, wave=roll)
    else:
        b = P.Body(rows, wave=wave)
        heights = [r[0] for r in P.smooth(b.rows, max(1, int(round(n * P.DETAIL))))]
    heights = sorted(set(heights) | {z for z, _ in bands})
    with f.on("torso"):
        edges = [-1e9, *(z for z, _ in bands), 1e9]
        for m, lo, hi in zip((mat, *(m for _, m in bands)), edges, edges[1:]):
            at = [z for z in heights if lo - 1e-6 <= z <= hi + 1e-6]
            b.build(m, sides=sides, at=at, turns=turns, name=name)
    return P.Body(rows)


def sleeves(f, mat, r=0.285, bare=False, forearm=None, arm=None, turns=2):
    """Both arms. `forearm`, `arm`: another material below or above the elbow."""
    k = 0.66 if bare else 1.0
    # (two materials: the lower one lies over the end of the upper one, so that they do not fight for the elbow)
    over = 1.0 if arm or forearm else 0.94
    for name in "LR":
        with f.on("arm" + name):
            P.limb(arm or mat, ARM[0], (r * 1.1 * k, r * 1.08 * k, r * 0.98 * k, r * 0.94 * k), 16, 5, turns=turns, name="UpperSleeve")
        with f.on("fore" + name):
            P.limb(forearm or mat, ARM[1] - 0.24, (r * over * k, r * 1.0 * k, r * 0.92 * k), 16, 5, turns=turns, name="LowerSleeve")


def puffed_sleeves(f, mats, r=0.26):
    """Quilted sleeves: a pillow for each of the four materials, from the shoulder to the wrist."""
    for name in "LR":
        for bone, long, two in (("arm", ARM[0], mats[:2]), ("fore", ARM[1] - 0.24, mats[2:])):
            with f.on(bone + name):
                for i, m in enumerate(two):
                    a, b = long * i / 2, long * (i + 1) / 2
                    k = 1.12 - 0.05 * i if bone == "arm" else 1.0 - 0.06 * i
                    mid, half = (a + b) / 2, (b - a) / 2 + 0.05
                    P.blob(m, (mid, 0, 0), (half, r * k * 1.08, r * k * 1.08), power=2.6, sides=16, rows=10, name="Puff")


def cuffs(f, mat, r=0.2, thick=0.095, kind="fleece"):
    for name, s in (("L", 1), ("R", -1)):
        with f.on("wrist" + name):
            ring = [Vector((0.0, math.cos(math.tau * i / 16) * r, math.sin(math.tau * i / 16) * r)) for i in range(16)]
            if kind == "fleece":
                P.fleece(mat, ring, thick, sides=9, seed=7 + s, rough=0.09, closed=True, turns=1, name="Cuff")
            else:
                P.limb(mat, 0.12, (r * 1.12, r * 1.16), 16, 2, name="Cuff", start=-0.08)


def gloves(f, mat, r=1.0, wrist=None):
    """Hands closed round a bar that points forward: the palm lies under the weapon,
    the fingers and the thumb come up at its sides and over it."""
    m = mat if not isinstance(mat, str) else leather(mat)
    for name, s in (("L", 1), ("R", -1)):
        with f.on("wrist" + name):
            P.tube(wrist or m, [(0.02, 0, 0), (0.13, 0, 0), (0.24, 0, 0)], (0.18, 0.19), 14, (0, 4), name="Wrist")
        with f.on("hand" + name):
            P.blob(m, (-0.02, 0, -0.07), (0.25 * r, 0.25 * r, 0.17 * r), power=2.4, sides=16, rows=9, name="Palm")
            # the back of the hand, going into the wrist
            P.blob(m, (-0.17, s * 0.1, -0.05), (0.19 * r, 0.19 * r, 0.16 * r), power=2.2, sides=14, rows=8, name="Back")
        with f.on("grip" + name):
            for i in range(4):
                x = (0.155 - i * 0.104) * r
                k = 1.0 - 0.1 * abs(i - 1.3)
                P.tube(m, P.curve([(x, -s * 0.16 * r, -0.1), (x, -s * 0.255 * r * k, 0.0), (x, -s * 0.2 * r * k, 0.115), (x, -s * 0.075 * r, 0.145)], 3), (0.058 * r, 0.066 * r, 0.064 * r, 0.054 * r), 8, (2, 3), name="Finger")
            P.tube(m, P.curve([(-0.13 * r, s * 0.2 * r, -0.04), (-0.02 * r, s * 0.245 * r, 0.06), (0.12 * r, s * 0.15 * r, 0.125)], 3), (0.075 * r, 0.078 * r, 0.06 * r), 8, (2, 3), name="Thumb")


def legs(f, trousers, boot="#6b4128", sole="#2c2320", trim=None, seat=True, wide=1.0, boot_mat=None, bare=False):
    t = trousers if not isinstance(trousers, str) else cloth(trousers)
    b, so = boot_mat or leather(boot), surf(sole, rough=0.8)
    with f.on("hips"):
        if seat:
            P.blob(t, (0, 0, 0.92), (0.44 * wide, 0.52 * wide, 0.3), power=2.4, sides=20, rows=8, turns=5, name="Seat")
    for name in "LR":
        with f.on("thigh" + name):
            P.limb(t, LEG[0], (0.26 * wide, 0.24 * wide), 14, 3, turns=3, name="Thigh")
        with f.on("shin" + name):
            # the shaft of the boot goes where the shin goes, with the trousers tucked into it: the foot turns under it
            P.limb(t, 0.2, (0.24 * wide, 0.225 * min(1.0, wide)), 14, 2, turns=3, name="Shin")
            P.tube(b, [(0.1, 0, 0), (0.25, 0, 0), (LEG[1] + 0.01, 0, 0)], (0.264, 0.245, 0.215), 16, cap=(0, 4), name="BootShaft")
            if trim:
                P.fleece(trim, [Vector((0.11, p.x, p.y)) for p in round_ring(0.24, 0, 14)], 0.075, sides=8, seed=17, rough=0.09, closed=True, turns=1, name="BootFur")
        with f.on("foot" + name):
            P.blob(b, (0.13, 0, -0.01), (0.36, 0.215, 0.165), power=2.6, sides=18, rows=9, name="BootToe", bend=lambda v: Vector((v.x, v.y * (1.0 + 0.12 * v.x / 0.36), v.z * (1.0 - 0.22 * max(0, v.x / 0.36)))))
            P.blob(so, (0.13, 0, -0.115), (0.385, 0.235, 0.05), power=3.4, sides=18, rows=6, name="Sole")


# ------------------------------------------------------------------ what is put on it


def collar(f, mat, r=0.155, back=0.05, z=1.93, open_to=24, wide=(0.40, 0.45)):
    """A thick soft collar, open at the throat."""
    ring = []
    for i in range(27):
        a = math.radians(open_to + (360 - 2 * open_to) * i / 26)
        ring.append(Vector((math.cos(a) * wide[0], math.sin(a) * wide[1], z - 0.10 * max(0, math.cos(a)) + 0.04 * max(0, -math.cos(a)))))
    with f.on("torso"):
        P.fleece(mat, ring, r, sides=11, seed=3, rough=0.08, squash=0.95, name="Collar", radii=lambda t: 1.0 + back / r * math.sin(math.pi * t) ** 2)


def hood_down(f, mat, trim=None, big=1.0):
    """A hood lying on the back."""
    with f.on("torso"):
        P.blob(mat, (-0.50, 0, 1.83), (0.34 * big, 0.46 * big, 0.21), rot=(0, -24, 0), power=2.3, sides=20, rows=10, name="HoodBag", turns=4)
        ring = []
        for i in range(25):
            a = math.radians(38 + 284 * i / 24)
            ring.append(Vector((math.cos(a) * 0.43 - 0.05, math.sin(a) * 0.49, 1.95 - 0.14 * max(0, math.cos(a)) + 0.03 * max(0, -math.cos(a)))))
        P.fleece(trim or mat, ring, 0.13, sides=11, seed=9, rough=0.09 if trim else 0.02, name="HoodRim", radii=lambda t: 0.75 + 0.6 * math.sin(math.pi * t) ** 1.5)


def scarf(f, mat, tail=True, r=0.13, side=1, fringe=None, long=1.0):
    """Wound round the neck, its ends blowing behind."""
    with f.on("torso"):
        for z, k, tilt in ((1.93, 1.0, 0.05), (2.03, 0.88, -0.05)):
            ring = [Vector((0.02 + math.cos(math.tau * i / 22) * 0.40 * k, math.sin(math.tau * i / 22) * 0.45 * k, z - 0.06 * math.cos(math.tau * i / 22) + tilt * math.sin(math.tau * i / 22))) for i in range(22)]
            P.fleece(mat, ring, r, sides=10, seed=int(z * 100), rough=0.05, closed=True, turns=1, name="Scarf")
    if tail:
        root = Vector((-0.40, side * 0.24, 1.96))
        f.about["tail"] = [[round(v, 3) for v in root], [round(root.x - 0.36 * long, 3), round(root.y + side * 0.05, 3), 1.86], [round(root.x - 0.72 * long, 3), round(root.y + side * 0.1, 3), 1.74]]
        for i, (y, drop) in enumerate(((0.0, 0.0), (side * 0.17, 0.05))):
            pts = [(root + Vector((-0.36 * long * t, y * (1 + 0.12 * t) + side * 0.05 * t + 0.035 * math.sin(t * 2.6 + i * 1.7), -0.10 * t - 0.02 * t * t - drop + 0.05 * math.sin(t * 3.4 + i))), Vector((0.25, 0.25 * math.cos(t * 2.6 + i), 1))) for t in (0, 0.5, 1.0, 1.5, 2.0, 2.5, 2.9 - i * 0.35)]
            for bone, a, b in (("tail1", 0, 3), ("tail2", 2, 5), ("tail3", 4, 7)):
                with f.on(bone):
                    P.plait(mat, pts[a:b], 0.115, 0.045, [0.78 + 0.075 * q for q in range(a, b)], sides=8, sharp=2.8, turns=2, name="ScarfEnd")
            if fringe:
                with f.on("tail3"):
                    e, n = pts[-1]
                    for q in (-0.09, -0.03, 0.03, 0.09):
                        P.plait(cloth(fringe), [(e + Vector((0.02, q, 0)), n), (e + Vector((-0.09, q * 1.15, -0.03)), n), (e + Vector((-0.17, q * 1.3, -0.07)), n)], 0.03, 0.025, (1, 0.9, 0.4), sides=6, name="Fringe")


def cape(f, mat, lining=None, wide=0.66, long=1.25, z=1.90, trim=None, flare=1.25):
    """From the shoulders down the back; it swings with the walk."""
    anchors = [(-0.42, 0, z - 0.02), (-0.66, 0, z - long * 0.36), (-0.78, 0, z - long * 0.68)]
    f.about["tail"] = [[round(v, 3) for v in a] for a in anchors]
    cols, rows_n = 13, 9

    def at(u, t, lift=0.0):
        """u from -1 to 1 across, t from 0 at the shoulders to 1 at the hem."""
        a = math.radians(180 - u * (62 + 10 * t))
        w = wide * (1 + (flare - 1) * t)
        x = math.cos(a) * (0.52 + 0.30 * t**0.8 + lift) + 0.03
        fold = 0.05 * t * math.cos(u * math.pi * 3.5)
        return Vector((x - fold, math.sin(a) * (w + lift + 0.02) * 1.12, z + 0.05 - 0.06 * abs(u) - long * t))

    for side, m, off in ((0, mat, 0.03), (1, lining or mat, -0.03)):
        # an outer and an inner skin, each a flat net closed round its edge
        rings = []
        for j in range(rows_n):
            t = j / (rows_n - 1)
            front = [at(-1 + 2 * i / (cols - 1), t, off) for i in range(cols)]
            back = [at(1 - 2 * i / 4, t, off - 0.025 if side == 0 else off - 0.02) for i in range(5)]
            rings.append(front + back)

        def weight_of(lo, hi):
            return None

        parts = ((0, 3), (3, 6), (6, rows_n - 1))
        bones = ("torso", "tail1", "tail2", "tail3")
        # one skin whose points follow two bones each: the upper one less and less
        with f.on("tail1", other="tail2", weight=lambda c: max(0.0, min(1.0, 1 - (z - long * 0.18 - c.z) / (long * 0.35)))):
            upper = P.net(m, rings[:6], turns=4, name="Cape", start="open", end="open")
        with f.on("tail2", other="tail3", weight=lambda c: max(0.0, min(1.0, 1 - (z - long * 0.53 - c.z) / (long * 0.35)))):
            P.net(m, rings[5:], turns=4, name="CapeLow", start="open", end="cap")
    if trim:
        with f.on("torso"):
            ring = [at(-1 + 2 * i / 16, 0.0, 0.02) + Vector((0, 0, 0.02)) for i in range(17)]
            P.fleece(trim, ring, 0.12, sides=10, rough=0.08, name="CapeTrim")


def belt(f, body, color, z=1.0, buckle="#e9c25a", high=0.13, lift=0.02, mat=None):
    with f.on("torso"):
        body.hoop(mat or leather(color), z, 0.035, high, lift=lift, name="Belt")
        if buckle:
            p, n = body.at(0, z, lift + 0.04)
            P.blob(metal(buckle, 0.25), p, (0.035, 0.11, 0.09), power=4.5, sides=14, rows=6, name="Buckle")


def buttons(f, body, color, zs, deg=0, size=0.045, mat=None):
    with f.on("torso"):
        for z in zs:
            p, n = body.at(deg, z, 0.0)
            P.disc(mat or surf(color, rough=0.35), p, n, size, 0.04, sides=10, name="ButtonOn")


def stripe_front(f, body, mat, wide=0.13, z0=0.78, z1=1.86, deg=0, thick=0.035, lift=0.0, n=9):
    """A strip down the front (or at another angle)."""
    with f.on("torso"):
        P.ribbon(mat, [body.at(deg, z0 + (z1 - z0) * i / (n - 1), lift) for i in range(n)], wide, thick, name="Strip")


def shoulder_pads(f, mat, size=(0.34, 0.25, 0.14), y=0.60, z=1.82, tilt=26, on="torso", power=2.5):
    with f.on(on):
        for s in (-1, 1):
            P.blob(mat, (0.0, s * y, z), size, rot=(s * -tilt, 0, 0), power=power, sides=18, rows=9, name="Pad", turns=3)


def patches(f, mat, deg=42, z=1.0, size=(0.055, 0.2, 0.16), body=None, flap=None):
    """Pockets on both sides of the front."""
    b = body or P.Body(COAT)
    with f.on("torso"):
        for s in (-1, 1):
            p, n = b.at(s * deg, z, 0.02)
            ang = math.degrees(math.atan2(n.y, n.x))
            P.blob(mat, p, size, rot=(0, 0, ang), power=4, sides=14, rows=7, name="Pocket")
            if flap:
                P.blob(flap, p + n * 0.02 + Vector((0, 0, size[2] * 0.72)), (size[0] * 0.95, size[1] * 1.06, size[2] * 0.36), rot=(0, 0, ang), power=4, sides=14, rows=6, name="Flap")


def strap(f, body, mat, frm=(40, 0.95), to=(150, 1.75), wide=0.12, thick=0.035, lift=0.03, buckle=None, side=1):
    """Over one shoulder: from low on the front to high on the back."""
    path = [body.at(-side * frm[0], frm[1], lift), body.at(-side * frm[0] * 0.3, 1.3, lift), body.at(side * 22, 1.62, lift)]
    path += [(Vector((x, side * 0.40, 1.96 - abs(x) * 0.25)), Vector((x * 0.7, side * 0.25, 1))) for x in (0.2, 0.0, -0.22)]
    path += [body.at(side * 158, 1.62, lift), body.at(-side * 170, 1.3, lift), body.at(-side * 140, 0.95, lift)]
    pts = P.smooth([(*p, *n) for p, n in path], 3)
    with f.on("torso"):
        P.ribbon(mat, [(Vector(q[:3]), Vector(q[3:])) for q in pts], wide, thick, name="Strap")
        if buckle:
            p, n = body.at(0, 1.42, lift + 0.03)
            P.disc(metal(buckle, 0.25), p, n, 0.09, 0.03, sides=14, name="StrapBuckle")


def skirt(f, mat, z0=0.42, z1=0.98, wide=1.0, sides=30, folds=0, name="Skirt"):
    """The lower half of a coat or a robe, following the hips."""
    rows = [(z0, 0.66 * wide, 0.74 * wide), (z0 + 0.04, 0.72 * wide, 0.80 * wide), ((z0 + z1) / 2, 0.64 * wide, 0.73 * wide), (z1, 0.52, 0.62)]
    b = P.Body(rows, wave=(lambda d, z: 0.035 * math.cos(math.radians(d * folds)) * (z1 - z) / (z1 - z0)) if folds else None)
    with f.on("hips"):
        b.build(mat, sides=sides, n=3, turns=6, name=name)
    return b


def crystals(f, mat, spots, bone="torso", group="body"):
    """spots: (base, tip, radius)."""
    with f.on(bone, group):
        for i, (a, b, r) in enumerate(spots):
            P.gem(mat, a, b, r, sides=6, waist=0.6, turn=i * 0.37, name="Crystal")


# ------------------------------------------------------------------ more hats


def turned(mat, rows, mid=(0, 0, 0), sides=26, squash=0.96, wave=None, start="cap", end="cap", turns=6, name="Turned", flat=False, lean=0.0):
    """Something round: rows of (radius, height) from below to above, about an upright axis.
    wave(angle in degrees, number of the row) = how much further out and up that point is;
    lean: how far it tips back, in degrees, as a hat does that is pushed off the forehead."""
    n = P._sides(sides, 10)
    m = Vector(mid)
    back = Matrix.Rotation(math.radians(-lean), 3, "Y")
    rings = []
    for i, (r, z) in enumerate(rows):
        if r <= 1e-6:
            rings.append([m + back @ Vector((0, 0, z))])
            continue
        ring = []
        for s in range(n):
            a = math.tau * s / n
            dr, dz = wave(math.degrees(a), i) if wave else (0.0, 0.0)
            ring.append(m + back @ Vector((math.cos(a) * (r + dr), math.sin(a) * (r + dr) * squash, z + dz)))
        rings.append(ring)
    if len(rings[0]) == 1:
        start = "point"
    if len(rings[-1]) == 1:
        end = "point"
    return P.net(mat, rings, start, end, turns, name, flat)


HAT_Z = 0.24  # above the middle of the head: where a brim sits


def brim_hat(f, k, mat, band=None, brim=0.36, tall=0.40, curl=0.0, droop=0.04, dent=0.05, top=0.86, group="hat", wave=None, z=HAT_Z, lean=16, edge=None):
    """A hat with a brim. curl: the sides of the brim turn up; droop: front and back turn down;
    dent: a crease along the top; lean: pushed back, so that one sees who is under it."""
    m = mat if not isinstance(mat, str) else cloth(mat)
    tall = max(tall, 0.43 + dent * 1.4)  # there is a head in it

    def bend(a, i):
        if wave:
            return wave(a, i)
        t = {0: 0.0, 1: 0.55, 2: 1.0, 3: 1.0, 4: 0.55, 5: 0.0}.get(i, None)
        if t is None:
            c = math.cos(math.radians(a))
            return (0.0, -dent * (1 - (math.sin(math.radians(a)) ** 2)) if i == 9 else 0.0)
        s, c = math.sin(math.radians(a)) ** 2, math.cos(math.radians(a)) ** 2
        return (-curl * 0.25 * s * t * t, (curl * s - droop * c) * t * t)

    r = 0.535
    rows = [(r, z), (r + brim * 0.55, z - 0.01), (r + brim, z - 0.01), (r + brim, z + 0.03), (r + brim * 0.55, z + 0.035), (r + 0.03, z + 0.05), (r - 0.005, z + 0.10), (r * 0.96, z + tall * 0.55), (r * top, z + tall * 0.9), (r * top * 0.72, z + tall), (0.0, z + tall - dent * 1.4)]
    with f.on("head", group):
        turned(m, rows, k.mid, 30, wave=bend, start="cap", name="Hat", lean=lean)
        if band:
            b = band if not isinstance(band, str) else cloth(band)
            turned(b, [(r + 0.0, z + 0.05), (r + 0.035, z + 0.055), (r + 0.028, z + 0.15), (r - 0.02, z + 0.155)], k.mid, 26, start="open", end="open", name="HatBand", lean=lean)
        if edge:
            e = edge if not isinstance(edge, str) else cloth(edge)
            ring = []
            for i in range(30):
                a = 360 * i / 30
                dr, dz = bend(a, 2)
                q = math.radians(a)
                ring.append(k.mid + Matrix.Rotation(math.radians(-lean), 3, "Y") @ Vector((math.cos(q) * (r + brim + dr), math.sin(q) * (r + brim + dr) * 0.96, z + 0.01 + dz)))
            P.fleece(e, ring, 0.035, sides=7, rough=0.0, closed=True, name="HatEdge")


def top_hat(f, k, mat, band=None, tall=0.62, brim=0.22, group="hat"):
    m = mat if not isinstance(mat, str) else cloth(mat)
    r, z = 0.49, 0.30
    with f.on("head", group):
        turned(m, [(r, z), (r + brim, z), (r + brim + 0.02, z + 0.03), (r + brim * 0.9, z + 0.05), (r + 0.02, z + 0.05), (r - 0.03, z + 0.12), (r - 0.02, z + tall * 0.6), (r + 0.045, z + tall * 0.97), (r + 0.03, z + tall), (0.0, z + tall)], k.mid, 28, name="TopHat")
        if band:
            b = band if not isinstance(band, str) else cloth(band)
            turned(b, [(r - 0.02, z + 0.05), (r + 0.015, z + 0.06), (r + 0.01, z + 0.19), (r - 0.04, z + 0.2)], k.mid, 26, start="open", end="open", name="HatBand")


def floppy_hat(f, k, mat, rim=None, bobble=None, group="hat", way=None, low=16, r=0.555, bell=False):
    """A long soft cap whose tip falls over and swings."""
    m = mat if not isinstance(mat, str) else cloth(mat)
    base = k.mid
    way = way or [(0.0, 0, 0.22), (-0.03, 0, 0.44), (-0.12, 0.03, 0.70), (-0.34, 0.08, 0.90), (-0.62, 0.13, 0.86), (-0.84, 0.17, 0.62)]
    pts = P.curve([base + Vector(p) for p in way], 3)
    pivot = pts[len(pts) // 2]
    f.about["bob"] = [round(v, 3) for v in pivot]
    span = (pts[-1] - pivot).length
    with f.on("head", group, other="bob", weight=lambda c: max(0.0, min(1.0, 1 - (pivot.x - c.x) / (span * 0.8)))):
        P.tube(m, pts, (r, r * 0.98, r * 0.72, r * 0.42, r * 0.24, r * 0.10), 22, (2, 3), turns=6, name="FloppyHat")
    with f.on("bob", group):
        if bobble:
            b = bobble if not isinstance(bobble, str) else wool(bobble, scale=(3, 2.4))
            P.blob(b, pts[-1] + Vector((-0.03, 0, -0.09)), 0.125 if bell else 0.155, sides=14, rows=9, name="Bobble")
    if rim:
        q = rim if not isinstance(rim, str) else wool(rim)
        with f.on("head", group):
            P.fleece(q, [k.at(a, low + 5 * math.cos(math.radians(a)), 0.085)[0] for a in range(0, 360, 15)], 0.105, sides=10, rough=0.05, closed=True, turns=1, name="Brim")


def turban(f, k, mat, second=None, jewel_color="#e2355a", feather=None, group="hat"):
    m = mat if not isinstance(mat, str) else cloth(mat, pat="lines", scale=(5, 2))
    s = second if second is None or not isinstance(second, str) else cloth(second)
    with f.on("head", group):
        k.cap(m, lambda az: 30, lambda az, t: 0.13, sides=22, rows=5, lip=0.03, name="TurbanTop")
        for i, (el, tilt, r, lift) in enumerate(((22, 12, 0.13, 0.10), (32, -14, 0.135, 0.115), (45, 10, 0.125, 0.12), (59, -8, 0.105, 0.11))):
            ring = [k.at(a, el + tilt * math.sin(math.radians(a)), lift)[0] for a in range(0, 360, 15)]
            P.fleece(s if s and i % 2 else m, ring, r, sides=10, rough=0.02, closed=True, turns=1, name="Wrap")
        p, n = k.at(0, 40, 0.26)
        P.disc(metal("#f3c73a", 0.25), p - n * 0.02, n, (0.12, 0.10), 0.05, sides=14, name="Setting")
        P.blob(jewel(jewel_color), p + n * 0.03, (0.05, 0.07, 0.085), sides=10, rows=7, name="Jewel")
        if feather:
            q = p + Vector((-0.02, 0, 0.08))
            P.plait(cloth(feather), [(q + Vector((-0.10 * t * t * 3, 0.02, 0.46 * t)), Vector((1, 0, 0.4 * t))) for t in (0, 0.25, 0.5, 0.75, 1.0)], 0.10, 0.03, (0.3, 0.8, 1.0, 0.8, 0.2), name="Feather")


def bandana(f, k, mat, knot=True, group="hat", front=30):
    """A cloth tied round the head."""
    m = mat if not isinstance(mat, str) else cloth(mat)
    with f.on("head", group):
        k.cap(m, lambda az: front - 30 * (0.5 - 0.5 * math.cos(math.radians(az))) ** 0.8, lambda az, t: 0.075 + 0.02 * math.sin(math.pi * t), sides=26, rows=7, lip=0.03, name="Bandana")
        P.ribbon(m, [k.at(a, front + 3 - 30 * (0.5 - 0.5 * math.cos(math.radians(a))) ** 0.8, 0.08) for a in range(0, 360, 15)], 0.11, 0.035, closed=True, name="Fold")
        if knot:
            p, n = k.at(180, 2, 0.13)
            P.blob(m, p, (0.07, 0.1, 0.075), sides=10, rows=7, name="Knot")
            for s in (-1, 1):
                P.plait(m, [(p + Vector((-0.02 - 0.12 * t, s * (0.05 + 0.16 * t), -0.02 - 0.30 * t)), Vector((-1, s * 0.4, 0.5))) for t in (0, 0.35, 0.7, 1)], 0.075, 0.025, (0.6, 1, 1, 0.5), sharp=2.8, name="KnotTail")


def bucket_hat(f, k, mat, band=None, group="hat", brim=0.24, lean=17):
    m = mat if not isinstance(mat, str) else cloth(mat)
    r, z = 0.545, 0.22
    with f.on("head", group):
        turned(m, [(r, z), (r + brim, z - 0.13), (r + brim + 0.01, z - 0.10), (r + brim * 0.5, z - 0.01), (r + 0.015, z + 0.06), (r - 0.05, z + 0.27), (r - 0.12, z + 0.37), (0.0, z + 0.39)], k.mid, 28, name="Bucket", lean=lean)
        if band:
            b = band if not isinstance(band, str) else cloth(band)
            turned(b, [(r - 0.02, z + 0.055), (r + 0.03, z + 0.06), (r + 0.01, z + 0.14), (r - 0.05, z + 0.145)], k.mid, 26, start="open", end="open", name="Band", lean=lean)


def beret(f, k, mat, badge=None, group="hat", side=1):
    m = mat if not isinstance(mat, str) else cloth(mat)
    with f.on("head", group):
        P.ribbon(m, [k.at(a, 26, 0.075) for a in range(0, 360, 15)], 0.13, 0.03, closed=True, name="Band")
        P.blob(m, k.mid + Vector((-0.02, -side * 0.10, 0.44)), (0.56, 0.60, 0.17), rot=(side * 13, 0, 0), power=2.2, sides=24, rows=9, name="Beret")
        if badge:
            p, n = k.at(side * 24, 34, 0.12)
            P.disc(badge if not isinstance(badge, str) else metal(badge, 0.25), p, n, 0.075, 0.03, sides=12, name="Badge")


def fur_hat(f, k, mat, top=None, flaps=True, badge=None, group="hat"):
    """A fur cap with flaps over the ears."""
    m = mat if not isinstance(mat, str) else pelt(mat)
    t = top if top is None or not isinstance(top, str) else cloth(top)
    with f.on("head", group):
        k.cap(t or m, lambda az: 20, lambda az, q: 0.17 + 0.05 * (1 - q), sides=26, rows=8, lip=0.05, name="FurCap")
        P.fleece(m, [k.at(a, 24, 0.15)[0] for a in range(0, 360, 15)], 0.125, sides=10, rough=0.09, closed=True, turns=1, squash=1.15, name="FurBand")
        P.shield(lambda az, el, lift: k.at(az, el, lift), m, (-34, 34), (20, 50), 0.22, 0.07, 6, 5, turns=2, name="FurFront")
        if flaps:
            for s in (-1, 1):
                P.shield(lambda az, el, lift: k.at(az, el, lift), m, (s * 100 - 26, s * 100 + 26), (-34, 22), 0.05, 0.13, 6, 6, turns=2, name="Flap")
        if badge:
            p, n = k.at(0, 36, 0.31)
            P.star(badge if not isinstance(badge, str) else metal(badge, 0.25), p, n, 0.085, 0.025, name="Star")


def officer_cap(f, k, mat, band="#15171c", trim="#f3c73a", group="hat"):
    m = mat if not isinstance(mat, str) else cloth(mat)
    with f.on("head", group):
        r, z = 0.535, 0.24
        turned(cloth(band), [(r, z), (r + 0.02, z + 0.01), (r + 0.015, z + 0.13), (r, z + 0.14)], k.mid, 28, start="cap", end="open", name="CapBand")
        up = lambda a, i: (0.0, 0.10 * max(0, math.cos(math.radians(a))) if i in (2, 3, 4) else 0.0)
        turned(m, [(r, z + 0.13), (r + 0.10, z + 0.21), (r + 0.17, z + 0.27), (r + 0.16, z + 0.31), (r * 0.8, z + 0.36), (0.0, z + 0.37)], k.mid, 28, wave=up, start="open", name="CapTop")
        P.fleece(metal(trim, 0.3), [k.mid + Vector((math.cos(a) * (r + 0.03), math.sin(a) * (r + 0.03) * 0.96, z + 0.14)) for a in [math.tau * i / 26 for i in range(26)]], 0.022, sides=7, rough=0, closed=True, name="Cord")
        P.blob(gloss("#14161b"), k.mid + Vector((0.46, 0, z + 0.0)), (0.23, 0.38, 0.035), rot=(0, 14, 0), power=2.4, sides=20, rows=6, name="Peak", bend=lambda v: Vector((v.x, v.y, v.z - 0.45 * v.y * v.y)))
        p, n = k.mid + Vector((r + 0.12, 0, z + 0.22)), Vector((1, 0, 0.35))
        P.star(metal(trim, 0.22), p, n, 0.10, 0.03, name="Badge")


def headphones(f, k, color="#22262e", ring="#49e07b", group="hat"):
    with f.on("head", group):
        band = [k.at(90, el, 0.13) for el in (6, 24, 44, 64, 82)] + [k.at(-90, el, 0.13) for el in (82, 64, 44, 24, 6)]
        P.plait(surf(color, rough=0.4), band, 0.075, 0.035, (0.8, 1, 1, 1, 0.8), sides=8, sharp=3, name="HeadBand")
        for s in (-1, 1):
            p, n = k.at(s * 90, 0, 0.04)
            P.disc(surf(color, rough=0.45), p, n, (0.19, 0.17), 0.13, sides=16, dome=0.1, name="Cup")
            P.disc(light(ring, 0.9), p + n * 0.135, n, (0.12, 0.105), 0.015, sides=14, name="CupLight")


def halo(f, k, color="#ffe48a", z=0.98, r=0.40):
    with f.on("head"):
        P.fleece(light(color, 1.25), [k.mid + Vector((math.cos(a) * r, math.sin(a) * r, z)) for a in [math.tau * i / 22 for i in range(22)]], 0.045, sides=8, rough=0, closed=True, name="Halo")


def leaves_on_top(f, k, colors=("#3f9d3a", "#5fbf46"), n=9, long=0.5, group="hat", z=0.98, r=0.1, wide=0.12):
    """A tuft of leaves standing up from the middle of the head."""
    top = k.mid + Vector((0, 0, z - 0.45))
    with f.on("head", group):
        for ring, (count, lean, size) in enumerate(((n, 0.95, 1.0), (max(4, n - 3), 0.55, 1.1), (3, 0.18, 1.15))):
            for i in range(count):
                a = math.tau * (i + ring * 0.5) / count
                d = Vector((math.cos(a), math.sin(a), 0))
                pts = []
                for t in (0, 0.3, 0.6, 0.85, 1.0):
                    pts.append((top + d * (r * (1 - ring * 0.3) + lean * long * size * t**1.2) + Vector((0, 0, long * size * (t - 0.35 * lean * t * t * 1.6))), Vector((-d.x, -d.y, 0.9 * lean))))
                P.plait(cloth(colors[(i + ring) % len(colors)]), pts, wide, 0.03, (0.8, 1.0, 0.8, 0.45, 0.05), sides=6, sharp=1.6, name="Leaf")


def flower(mat, middle, at, normal, r, petals=6, thick=0.03, name="Flower"):
    n = Vector(normal).normalized()
    u = n.cross(Vector((0.3, 0.2, 1))).normalized()
    v = n.cross(u)
    for i in range(petals):
        a = math.tau * i / petals
        d = u * math.cos(a) + v * math.sin(a)
        P.plait(mat, [(Vector(at) + d * r * t + n * 0.02 * math.sin(math.pi * t), n) for t in (0.05, 0.5, 1.0)], r * 0.42, thick, (0.4, 1.0, 0.55), sides=6, name=name)
    P.disc(middle, Vector(at) + n * 0.015, n, r * 0.3, thick * 1.2, sides=8, name=name + "Middle")


# ------------------------------------------------------------------ more clothes

HOODIE = [(0.72, 0.47, 0.56), (0.76, 0.545, 0.65), (0.92, 0.55, 0.655), (1.16, 0.52, 0.63), (1.40, 0.53, 0.66), (1.62, 0.54, 0.69), (1.80, 0.46, 0.62), (1.92, 0.33, 0.45), (2.0, 0.25, 0.3)]
SLIM = 0.9


def person(tone="light", iris="#5a3a22", brows="#3a2618", mood="calm", slim=None, hat=None, **how):
    f = Figure()
    f.hat = hat
    if slim:
        f.about["slim"] = slim
    k = head(f, tone)
    face(f, k, iris=iris, brows=brows, mood=mood, **how)
    return f, k


def glow_eyes(f, k, color, size=1.0, el=2, spread=23, slant=8, shade=None):
    """Eyes that shine out of the dark; `shade`: a dark skin over the whole face."""
    f.about["eyes"] = round(k.at(spread, el)[0].z, 3)
    if shade:
        with f.on("head"):
            P.shield(lambda az, el_, lift: k.at(az, el_, lift), surf(shade, rough=1.0, sheen=0.0), (-74, 74), (-58, 38), -0.01, 0.055, 14, 11, name="FaceShade")
    for s in (-1, 1):
        with f.on("eyes"):
            way = [(s * (spread - 13), el - slant * 0.5, 0.06), (s * spread, el, 0.068), (s * (spread + 13), el + slant, 0.06)]
            P.plait(light(color, 1.5), on_skull(k, way, 3), 0.066 * size, 0.02, (0.35, 1.0, 0.25), sides=8, name="GlowEye")


def hoodie(f, mat, lining=None, strings="#f4f2ec", hood=True, rib=None, zipper=False, pocket=True):
    """A soft jumper with a hood on the back."""
    b = torso(f, mat, rows=HOODIE, name="Hoodie")
    sleeves(f, mat, r=0.258)
    r = rib or mat
    with f.on("torso"):
        b.hoop(r, 0.76, 0.03, 0.13, lift=0.012, name="Hem")
        if pocket:
            P.shield(lambda d, z, l: b.at(d, z, l), mat, (-38, 38), (0.86, 1.10), 0.0, 0.05, 6, 4, name="Pouch")
        for s in (-1, 1):
            P.tube(cloth(strings), P.curve([b.at(s * 12, 1.84, 0.05)[0], b.at(s * 11, 1.70, 0.035)[0], b.at(s * 13, 1.50, 0.03)[0]], 2), 0.02, 6, (2, 2), name="String")
        if zipper:
            P.ribbon(metal("#c8ced8", 0.35), [b.at(0, 0.78 + 1.05 * i / 8, 0.0) for i in range(9)], 0.05, 0.02, name="Zip")
    if hood:
        hood_down(f, mat, lining, big=0.95)
    cuffs(f, r, r=0.17, kind="band")
    f.about["slim"] = SLIM
    return b


def shirt(f, mat, short=True, collar_mat=None, tone=None, rows=SHIRT, pat=None, cuff=None):
    """A shirt with short or long sleeves, its collar folded down."""
    b = torso(f, mat, rows=rows, name="Shirt")
    s = skin(tone or f.tone)
    if short:
        for name in "LR":
            with f.on("arm" + name):
                P.limb(s, ARM[0], (0.165, 0.165, 0.155), 12, 3, name="BareArm")
                P.limb(mat, 0.42, (0.255, 0.25, 0.262), 16, 3, name="ShortSleeve", start=-0.02)
            with f.on("fore" + name):
                P.limb(s, ARM[1] - 0.2, (0.155, 0.16, 0.135), 12, 3, name="BareForearm")
    else:
        sleeves(f, mat, r=0.235)
        cuffs(f, cuff or mat, r=0.165, kind="band")
    if collar_mat is not False:
        c = collar_mat or mat
        with f.on("torso"):
            for q in (-1, 1):
                pts = [(Vector((0.30, q * 0.05, 1.80)), Vector((0.8, q * 0.2, 0.6))), (Vector((0.27, q * 0.24, 1.91)), Vector((0.6, q * 0.4, 0.8))), (Vector((0.06, q * 0.42, 1.97)), Vector((0.1, q * 0.7, 0.8))), (Vector((-0.24, q * 0.32, 1.99)), Vector((-0.5, q * 0.5, 0.8))), (Vector((-0.36, 0, 1.99)), Vector((-0.8, 0, 0.7)))]
                P.plait(c, [(Vector(v[:3]), Vector(v[3:])) for v in P.smooth([(*p, *n) for p, n in pts], 2)], 0.105, 0.035, (0.75, 1, 0.9, 0.8, 0.7), sides=8, sharp=3, name="Collar")
    f.about["slim"] = SLIM
    return b


def bare_hands(f):
    gloves(f, skin(f.tone))


def lapels(f, body, mat, z0=1.12, z1=1.90, wide=0.12):
    with f.on("torso"):
        for s in (-1, 1):
            way = [body.at(s * 4, z0, 0.02), body.at(s * 13, (z0 + z1) / 2, 0.03), body.at(s * 26, z1 - 0.12, 0.035), (Vector((0.16, s * 0.42, z1 + 0.05)), Vector((0.4, s * 0.6, 0.7)))]
            P.plait(mat, [(Vector(v[:3]), Vector(v[3:])) for v in P.smooth([(*p, *n) for p, n in way], 2)], wide, 0.035, (0.25, 0.9, 1.1, 0.7), sides=8, sharp=3, name="Lapel")


def tie(f, body, mat, z0=1.05, z1=1.82, wide=0.075):
    with f.on("torso"):
        P.plait(mat, [body.at(0, z1 - (z1 - z0) * t, 0.03) for t in (0.06, 0.3, 0.6, 0.85, 1.0)], wide, 0.03, (0.45, 0.7, 1.0, 1.1, 0.2), sides=6, sharp=3, name="Tie")
        p, n = body.at(0, z1, 0.045)
        P.blob(mat, p, (0.05, 0.07, 0.055), power=3, sides=10, rows=6, name="TieKnot")


def bow_tie(f, body, mat, z=1.84):
    with f.on("torso"):
        p, n = body.at(0, z, 0.06)
        for s in (-1, 1):
            P.plait(mat, [(p + Vector((0, s * d, 0)), n) for d in (0.01, 0.09, 0.19)], 0.095, 0.04, (0.35, 0.8, 1.0), sides=8, sharp=3, name="Bow")
        P.blob(mat, p + n * 0.01, (0.04, 0.045, 0.045), sides=8, rows=6, name="BowKnot")


def epaulettes(f, gold, y=0.62, z=1.86, fringe=True):
    with f.on("torso"):
        for s in (-1, 1):
            P.blob(gold, (0.0, s * y, z), (0.19, 0.20, 0.055), rot=(s * -20, 0, 0), power=2.6, sides=16, rows=7, name="Epaulette")
            if fringe:
                for i in range(9):
                    a = math.radians(-80 + 160 * i / 8)
                    c = Vector((math.sin(a) * 0.17, s * (y + 0.04 + math.cos(a) * 0.17), z - 0.05))
                    d = Vector((math.sin(a) * 0.03, s * math.cos(a) * 0.05, -0.13))
                    P.tube(gold, [c, c + d], (0.03, 0.026), 6, (1, 2), name="Fringe")


def draw(f, body, deg, z, strokes, mat, size=0.2, wide=0.032, lift=0.015, bone="torso"):
    """Lines on the front or the back. strokes: lists of (right, up) points as somebody looking at it
    sees them, from -1 to 1."""
    with f.on(bone):
        for way in strokes:
            pts = [body.at(deg + u * size / 0.55 * 57.3, z + v * size, lift) for u, v in way]
            P.plait(mat, pts, wide, 0.016, (0.9, 1.0, 0.9), sides=6, sharp=3, name="Line")


def badge(f, body, deg, z, mat, size, thick=0.03, lift=0.02, power=2.0, sides=16):
    with f.on("torso"):
        p, n = body.at(deg, z, lift)
        P.disc(mat, p, n, size, thick, sides=sides, power=power, dome=0.1, name="Badge")
        return p + n * thick, n


def poncho(f, mat, hem=None, low=1.28, wide=(0.92, 1.05), folds=7, fringe=None):
    """A cloth over the shoulders that ends above the elbows."""
    rows = [(1.99, 0.26, 0.29), (1.95, 0.36, 0.42), (1.84, 0.54, 0.70), (1.66, 0.74, 0.92), (1.45, wide[0] * 0.95, wide[1] * 0.97), (low + 0.03, wide[0], wide[1]), (low, wide[0] - 0.03, wide[1] - 0.03), (low + 0.03, wide[0] - 0.09, wide[1] - 0.09)]
    b = P.Body([(z, a, c) for z, a, c in reversed(rows[:6])], power=2.1)
    n = P._sides(40, 16)
    rings = []
    for i, (z, a, c) in enumerate(rows):
        t = min(1.0, i / 5)
        ring = []
        for s in range(n):
            q = math.tau * s / n
            k = 1 + 0.045 * t * t * math.cos(folds * q + 0.6)
            ring.append(Vector((math.cos(q) * a * k + 0.03, math.sin(q) * c * k, z + 0.035 * t * math.cos(folds * q + 2.0) + 0.02)))
        rings.append(ring)
    with f.on("torso"):
        P.net(mat, rings, "cap", "open", 8, "Poncho")
        if hem:
            P.fleece(hem, [Vector((p.x * 1.005, p.y * 1.005, p.z)) for p in rings[5][:: max(1, n // 26)]], 0.045, sides=7, rough=0.0, closed=True, turns=1, name="PonchoHem")
        if fringe:
            for s in range(0, n):
                p = rings[6][s]
                P.plait(fringe, [(p, Vector((p.x, p.y, 0.2))), (p * 1.02 - Vector((0, 0, 0.06)) - Vector((0, 0, p.z * 0.02)), Vector((p.x, p.y, 0.2))), (p * 1.03 - Vector((0, 0, 0.15)) - Vector((0, 0, p.z * 0.03)), Vector((p.x, p.y, 0.2)))], 0.035, 0.02, (0.9, 1, 0.5), sides=5, name="Fringe")
    return b


def robe_sleeves(f, mat, lining, r=0.27, flare=1.5):
    """Sleeves that open wide at the wrist."""
    for name in "LR":
        with f.on("arm" + name):
            P.limb(mat, ARM[0], (r * 1.1, r * 1.05, r), 16, 4, name="RobeSleeve")
        with f.on("fore" + name):
            rows = [(-0.06, 0.55), (0.0, 1.0), (0.2, 1.12), (0.42, 1.3), (0.60, flare), (0.62, flare * 0.93), (0.52, flare * 0.80)]
            n = P._sides(18, 8)
            for m, part in ((mat, rows[:6]), (lining, rows[5:] + [(0.3, 0.72)])):
                rings = [[Vector((x, math.cos(math.tau * s / n) * r * k, math.sin(math.tau * s / n) * r * k * (1.0 + 0.10 * x) - 0.05 * x)) for s in range(n)] for x, k in part]
                P.net(m, rings, "cap" if m is mat else "open", "open" if m is mat else "cap", 3, "WideSleeve")


def plates(f, mat, trim=None, body=None, z0=1.0, z1=1.86, lift=0.03, thick=0.06, ridge=True):
    """Armour on the chest and the back."""
    b = body or P.Body(COAT)
    at = lambda d, z, l: b.at(d, z, l)
    with f.on("torso"):
        for d in (0, 180):
            P.shield(at, mat, (d - 58, d + 58), (z0 + 0.20, z1), lift, thick, 9, 7, name="Plate")
            P.shield(at, mat, (d - 50, d + 50), (z0 - 0.06, z0 + 0.16), lift, thick * 0.8, 9, 4, name="Fauld")
            if trim:
                P.shield(at, trim, (d - 52, d + 52), (z0 + 0.155, z0 + 0.205), lift + 0.01, thick * 0.9, 9, 4, name="Trim")
            if ridge:
                P.plait(mat, [at(d, z0 + 0.22 + (z1 - z0 - 0.26) * t, lift + thick * 0.8) for t in (0, 0.33, 0.66, 1)], 0.07, 0.05, (0.3, 1, 1, 0.4), sides=8, sharp=1.5, name="Ridge")
    return b


def pauldrons(f, mat, trim=None, n=2, r=0.40, step=0.17, sides="LR", on="arm"):
    """Rounded armour on the shoulders."""
    for name in sides:
        with f.on(on + name):
            for i in range(n):
                x, q = i * step - 0.01, r - i * 0.035
                P.blob(mat, (x, 0, 0.02), (0.17, q, q), power=2.3, sides=20, rows=9, name="Pauldron")
                if trim:
                    ring = [(Vector((x + 0.115, math.cos(a) * q * 0.92, 0.02 + math.sin(a) * q * 0.92)), Vector((0.3, math.cos(a), math.sin(a)))) for a in [math.tau * j / 18 for j in range(18)]]
                    P.ribbon(trim, ring, 0.05, 0.022, closed=True, name="PauldronTrim")


def bracers(f, mat, trim=None, r=0.215):
    for name in "LR":
        with f.on("fore" + name):
            P.limb(mat, 0.60, (r * 1.02, r * 1.1, r * 0.98), 14, 3, name="Bracer", start=0.18)
            if trim:
                for x in (0.17, 0.60):
                    P.ribbon(trim, [(Vector((x, math.cos(a) * r * 1.02, math.sin(a) * r * 1.02)), Vector((0, math.cos(a), math.sin(a)))) for a in [math.tau * j / 14 for j in range(14)]], 0.05, 0.02, closed=True, name="BracerTrim")
