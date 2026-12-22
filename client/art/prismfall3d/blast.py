"""
Fire: the explosions and the burning meteors, seen from straight above.

An explosion is a fireball that boils up, cracks into dark lumps and blows away as smoke.
Every frame is modelled: some dozens of lumps race outward, swell and roll, with the heat
of every point of their skin worked out from how deep it lies (the creases stay hot, the
bumps cool first), and they are eaten away by noise at the end. A meteor is a cracked,
glowing rock dragging a mane of the same fire, a loop of ten pictures, flying toward +x.

    python3 -m venv ENV && ENV/bin/pip install bpy          (for its denoiser)
    ENV/bin/python client/art/prismfall3d/blast.py OUT_DIR [kind,kind...] [--preview] [--only=V:A-B] [--save]
    python3 client/art/prismfall3d/finish_blast.py OUT_DIR

writes OUT_DIR/KIND-VARIANT-FRAME.png. finish_blast.py puts them on one sheet,
client/public/img/prismfall/blasts.webp, next to the numbers the game reads
(client/src/objects/blastSheet.ts: where each picture is, and at which second it shows).

Units: the fireball is about 1 across the radius when it is largest.
"""

import math
import os
import sys

import bpy
import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, HERE)
import style as S  # noqa: E402

ARGS = [a for a in sys.argv[1:] if not a.startswith("--")]
if "--" in sys.argv:
    ARGS = [a for a in sys.argv[sys.argv.index("--") + 1 :] if not a.startswith("--")]
PREVIEW = "--preview" in sys.argv
PART = next((a[7:] for a in sys.argv if a.startswith("--only=")), "")
# only write blend/blast-KIND.blend, posed at its fullest, without rendering anything
SAVE = "--save" in sys.argv

FIRE = [(0.0, "#150402"), (0.14, "#5e0f05"), (0.32, "#cf3307"), (0.54, "#ff7d12"), (0.78, "#ffc236"), (1.0, "#fff4cc")]

# how large a picture is (units, pixels), how many there are and how long they last
KINDS = {
    "fire": {"view": (3.2, 3.2), "pixels": (256, 256), "frames": 32, "seconds": 1.25, "variants": 2, "smoke": ("#2c2725", "#c3bebf")},
    "meteor": {"view": (4.8, 1.8), "pixels": (320, 120), "frames": 10, "seconds": 0.5, "variants": 1, "smoke": ("#2c2725", "#6d6766")},
}


# ------------------------------------------------------------------ noise


def _hash(ix, iy, iz, seed):
    n = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    n = ((n ^ (n >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((n ^ (n >> 16)) & 0xFFFF) / 65535.0


def noise(p, seed=0):
    """value noise, 0..1, at the points p (n x 3)"""
    i = np.floor(p).astype(np.int64)
    f = p - i
    u = f * f * f * (f * (f * 6 - 15) + 10)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (u[:, 0] if dx else 1 - u[:, 0]) * (u[:, 1] if dy else 1 - u[:, 1]) * (u[:, 2] if dz else 1 - u[:, 2])
                out = out + w * _hash(i[:, 0] + dx, i[:, 1] + dy, i[:, 2] + dz, seed)
    return out


def billow(p, octaves=4, seed=0):
    """rounded lumps with sharp creases between them, 0 in the creases and up to 1 on top"""
    out, amp, total = 0, 1.0, 0
    for o in range(octaves):
        out = out + amp * np.abs(2 * noise(p, seed + o * 17) - 1)
        total += amp
        p = p * 2.07 + 3.1
        amp *= 0.5
    return out / total


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# ------------------------------------------------------------------ the scene


def icosphere(subdiv):
    import bmesh

    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1)
    bm.verts.ensure_lookup_table()
    v = np.array([x.co[:] for x in bm.verts])
    f = np.array([[x.index for x in q.verts] for q in bm.faces])
    bm.free()
    return v, f


def material(kind):
    """emission from the heat of the skin, smoke where it has gone cold, see-through where it is worn away"""
    m = bpy.data.materials.new("M_Blast")
    m.use_nodes = True
    n, link = m.node_tree.nodes, m.node_tree.links
    n.clear()

    def attribute(name):
        a = n.new("ShaderNodeAttribute")
        a.attribute_name = name
        return a.outputs["Fac"]

    def spread(value, a, b, c, d, soft=False):
        r = n.new("ShaderNodeMapRange")
        if soft:
            r.interpolation_type = "SMOOTHSTEP"
        link.new(value, r.inputs["Value"])
        for name, v in (("From Min", a), ("From Max", b), ("To Min", c), ("To Max", d)):
            if isinstance(v, (int, float)):
                r.inputs[name].default_value = v
            else:
                link.new(v, r.inputs[name])
        return r.outputs["Result"]

    heat, age, clear = attribute("heat"), attribute("age"), attribute("cover")
    ramp = n.new("ShaderNodeValToRGB")
    while len(ramp.color_ramp.elements) < len(FIRE):
        ramp.color_ramp.elements.new(0.5)
    for e, (at, color) in zip(ramp.color_ramp.elements, FIRE):
        e.position = at
        e.color = (*S.rgb(color), 1)
    link.new(heat, ramp.inputs["Fac"])
    glow = n.new("ShaderNodeEmission")
    link.new(ramp.outputs["Color"], glow.inputs["Color"])
    link.new(spread(heat, 0.0, 0.35, 0.0, KINDS[kind].get("glow", 1.15)), glow.inputs["Strength"])
    smoke = n.new("ShaderNodeBsdfDiffuse")
    tone = n.new("ShaderNodeMix")
    tone.data_type = "RGBA"
    dark, light = KINDS[kind]["smoke"]
    tone.inputs["A"].default_value = (*S.rgb(dark), 1)
    tone.inputs["B"].default_value = (*S.rgb(light), 1)
    link.new(age, tone.inputs["Factor"])
    link.new(tone.outputs["Result"], smoke.inputs["Color"])
    both = n.new("ShaderNodeAddShader")
    link.new(smoke.outputs["BSDF"], both.inputs[0])
    link.new(glow.outputs["Emission"], both.inputs[1])
    # the rim of a lump is thin and lets the ground through, more and more as it turns to smoke
    geo = n.new("ShaderNodeNewGeometry")
    sep = n.new("ShaderNodeSeparateXYZ")
    link.new(geo.outputs["Normal"], sep.inputs["Vector"])
    rim = spread(sep.outputs["Z"], 0.02, spread(age, 0.0, 1.0, 0.34, 1.0), 0.0, 1.0, True)
    cover = n.new("ShaderNodeMath")
    cover.operation = "MULTIPLY"
    link.new(rim, cover.inputs[0])
    link.new(clear, cover.inputs[1])
    glass = n.new("ShaderNodeBsdfTransparent")
    mix = n.new("ShaderNodeMixShader")
    link.new(cover.outputs["Value"], mix.inputs["Fac"])
    link.new(glass.outputs["BSDF"], mix.inputs[1])
    link.new(both.outputs["Shader"], mix.inputs[2])
    end = n.new("ShaderNodeOutputMaterial")
    link.new(mix.outputs["Shader"], end.inputs["Surface"])
    return m


class Lumps:
    """many balls in one mesh, with a new shape for every picture"""

    def __init__(self, kind, count, detail):
        self.k = KINDS[kind]
        self.v, faces = icosphere(detail)
        self.n = count
        self.mesh = bpy.data.meshes.new("Blast")
        self.obj = bpy.data.objects.new("Blast", self.mesh)
        bpy.context.scene.collection.objects.link(self.obj)
        faces = np.concatenate([faces + i * len(self.v) for i in range(count)])
        self.mesh.vertices.add(count * len(self.v))
        self.mesh.loops.add(len(faces) * 3)
        self.mesh.loops.foreach_set("vertex_index", faces.ravel().astype(np.int32))
        self.mesh.polygons.add(len(faces))
        self.mesh.polygons.foreach_set("loop_start", np.arange(0, len(faces) * 3, 3, dtype=np.int32))
        self.mesh.polygons.foreach_set("use_smooth", np.ones(len(faces), dtype=bool))
        for a in ("heat", "age", "cover"):
            self.mesh.attributes.new(a, "FLOAT", "POINT")
        self.mesh.materials.append(material(kind))

    def put(self, parts):
        """parts: a (points, heat, age, cover) for every ball"""
        me = self.mesh
        co = []
        for p, _, _, cover in parts:
            # (what is worn away completely shrinks to a point: nothing left to look through)
            co.append(p if np.max(cover) > 0.02 else np.zeros_like(p) - [0, 0, 50])
        me.vertices.foreach_set("co", np.concatenate(co).ravel().astype(np.float32))
        for k, name in enumerate(("heat", "age", "cover")):
            values = np.concatenate([np.broadcast_to(p[k + 1], len(self.v)) for p in parts])
            me.attributes[name].data.foreach_set("value", values.astype(np.float32))
        me.update()


class Fireball(Lumps):
    def __init__(self, kind, variant, detail):
        rng = np.random.default_rng(100 + variant * 7)
        # a ring of far ones, some half way, a few on top in the middle, and fingers that shoot out
        far, mid, fingers = 14, 20, 9
        super().__init__(kind, far + mid + fingers, detail)
        ring = lambda c: rng.random() * 6.28 + (np.arange(c) + rng.uniform(-0.45, 0.45, c)) / c * 2 * math.pi
        self.angle = np.concatenate([ring(far), rng.uniform(0, 6.28, mid), ring(fingers)])
        self.reach = np.concatenate([rng.uniform(0.5, 1.08, far), rng.uniform(0.0, 0.66, mid), rng.uniform(1.05, 1.42, fingers)])
        self.size = np.concatenate([rng.uniform(0.2, 0.4, far), rng.uniform(0.24, 0.44, mid), rng.uniform(0.09, 0.17, fingers)])
        self.lift = np.concatenate([rng.uniform(0.0, 0.25, far), rng.uniform(0.2, 0.75, mid), rng.uniform(0.0, 0.2, fingers)])
        self.long = np.concatenate([rng.uniform(0, 0.8, far), np.zeros(mid), rng.uniform(1.8, 3.2, fingers)])
        self.off = rng.uniform(-50, 50, (self.n, 3))
        self.hot = rng.uniform(-0.13, 0.13, self.n)
        self.spin = rng.normal(0, 1, (self.n, 3))

    def pose(self, i):
        seconds = self.k["seconds"]
        t = when(i, self.k)
        late = t / seconds
        out = 1 - math.exp(-t * 11)
        parts = []
        for i in range(self.n):
            push = self.reach[i] * (0.82 * out + 0.3 * late)
            grow = self.size[i] * (0.3 + 0.75 * (1 - math.exp(-t * 14)) + 0.55 * late)
            way = np.array([math.cos(self.angle[i]), math.sin(self.angle[i]), 0])
            lump = billow(self.v * 1.25 + self.off[i] + self.spin[i] * 0.55 * out + np.array([0, 0, -0.9 * t]), 4, i)
            # sharp lumps of fire, softer ones of smoke
            p = self.v * ((0.72 + 0.1 * late + (0.66 - 0.3 * min(1, late * 2)) * lump) * grow)[:, None]
            if self.long[i]:
                # drawn out along its way while it flies
                p = p + np.outer(p @ way, way) * self.long[i] * math.exp(-t * 5)
            p = p + way * push + np.array([0, 0, self.lift[i] * (0.4 + 0.9 * out)])
            # white hot at first; then the bumps cool, and last the creases
            from_middle = np.hypot(p[:, 0], p[:, 1])
            base = 1.6 * math.exp(-t * 4.4) + 0.2 * math.exp(-t * 1.8)
            heat = base * (1.2 - 0.52 * from_middle) - (0.12 + 0.85 * min(1, t * 5)) * (lump - 0.24) + self.hot[i] - 0.25 * late
            # worn away from the thin places in, the outer ones first, and all gone at the end
            worn = noise(self.v * 1.7 + self.off[i] * 0.7, 91 + i) * 0.7 + lump * 0.6
            edge = -0.35 + 1.75 * smooth(0.12, 1.0, np.array(late + 0.26 * (self.reach[i] - 0.4)))
            cover = smooth(edge, edge + 0.5, worn) * (1 - 0.6 * smooth(0.18, 0.7, np.array(late)))
            parts.append((p, np.clip(heat, 0, 1.05), min(1, late * 1.3), cover))
        self.put(parts)


class Meteor(Lumps):
    """the rock is the first ball, the fire behind it the others: they stream off it, round and round"""

    HEAD = 1.62  # where the rock is, right of the middle of the picture
    ROCK = 0.4

    def __init__(self, kind, variant, detail):
        rng = np.random.default_rng(31)
        count = 46
        super().__init__(kind, count + 1, detail)
        self.phase = (np.arange(count) + rng.uniform(-0.4, 0.4, count)) / count
        self.side = rng.uniform(-1, 1, count)
        self.size = rng.uniform(0.17, 0.33, count)
        self.reach = rng.uniform(0.72, 1.0, count)
        self.lift = rng.uniform(-0.25, 0.2, count)
        self.off = rng.uniform(-50, 50, (count + 1, 3))

    def pose(self, i):
        turn = i / self.k["frames"]
        lump = billow(self.v * 1.15 + self.off[-1], 4, 5)
        chip = noise(self.v * 2.1 + self.off[-1], 9)
        rock = self.v * (self.ROCK * (0.72 + 0.42 * lump + 0.2 * chip))[:, None] + np.array([self.HEAD, 0, 0.9])
        # its cracks glow, and its nose is the hottest
        parts = [(rock, np.clip(0.95 - 2.9 * lump + 0.42 * np.maximum(0, self.v[:, 0]) ** 2, 0, 1), 0.0, 1.0)]
        for i in range(self.n - 1):
            s = (self.phase[i] + turn) % 1.0
            x = self.HEAD + 0.18 - 3.7 * self.reach[i] * s**1.15
            y = self.side[i] * (0.34 * (1 - s) + 0.05) + 0.05 * math.sin(6.28 * (s * 2 + self.phase[i]))
            grow = self.size[i] * (0.55 + 1.0 * smooth(0, 0.16, np.array(s))) * (1 - 0.62 * s)
            lump = billow(self.v * 1.3 + self.off[i] + np.array([3.0 * s, 0, 0]), 4, i)
            p = self.v * ((0.72 + 0.62 * lump) * grow)[:, None] * np.array([1.35 + 0.9 * s, 1, 1]) + np.array([x, y, self.lift[i] + 0.3])
            heat = 1.22 - 1.12 * s - 0.75 * (lump - 0.24) - 0.3 * abs(self.side[i])
            worn = noise(self.v * 1.8 + self.off[i], 71 + i) * 0.7 + lump * 0.6
            edge = -0.35 + 1.75 * smooth(0.42, 1.0, np.array(s))
            parts.append((p, np.clip(heat, 0, 1.05), min(1.0, s * 1.1), smooth(edge, edge + 0.42, worn) * smooth(0, 0.05, np.array(s))))
        self.put(parts)


def when(i, k):
    """more pictures of the first moments"""
    return 0.012 + k["seconds"] * (i / (k["frames"] - 1)) ** 1.6


def main():
    out = os.path.abspath(ARGS[0])
    os.makedirs(out, exist_ok=True)
    kinds = ARGS[1].split(",") if len(ARGS) > 1 else list(KINDS)
    for kind in kinds:
        k = KINDS[kind]
        for variant in range(1 if PREVIEW else k["variants"]):
            pictures = range(0, k["frames"], 3 if PREVIEW and k["frames"] > 12 else 1)
            if PART:
                which, span = PART.split(":")
                if int(which) != variant:
                    continue
                a, b = map(int, span.split("-"))
                pictures = range(a, b)
            scene = S.new_scene(f"SCN_Blast_{kind}", samples=20 if PREVIEW else 36)
            S.key_light(3.0, 12)
            S.game_camera("CAM_Blast", k["view"], k["pixels"][0] / k["view"][0], oversample=0.6 if PREVIEW else 1.25)
            scene.cycles.transparent_max_bounces = 40
            scene.cycles.max_bounces = scene.cycles.diffuse_bounces = 1
            scene.cycles.use_denoising = True
            scene.cycles.denoiser = "OPENIMAGEDENOISE"
            blast = (Fireball if kind == "fire" else Meteor)(kind, variant, 4)
            if SAVE:
                blast.pose(k["frames"] // 3)
                pictures = []
            for i in pictures:
                blast.pose(i)
                scene.render.filepath = os.path.join(out, f"{kind}-{variant}-{i:02d}.png")
                bpy.ops.render.render(write_still=True)
            if not PREVIEW and not PART:
                bpy.ops.wm.save_as_mainfile(filepath=os.path.join(HERE, "blend", f"blast-{kind}.blend"), compress=True)
            print("RENDERED", kind, variant, flush=True)


if __name__ == "__main__":
    main()
