"""
Prismfall 3D art: the models. Each entry in ASSETS builds one object around the
origin (its collision centre) and says how big the square canvas is (in game
units) and where to cut it into height bands. render_all.py renders them.
"""

import math

import lib3d as L

CRYSTAL_COLORS = {
    "cyan": ("#3fcfef", 0.1),
    "violet": ("#8a4cf0", 0.14),
    "turquoise": ("#2fc9ae", 0.1),
}


def crystal_material(kind):
    if kind == "obsidian":
        return L.mat_solid("obsidian", "#17161d", rough=0.08, coat=1.0)
    color, glow = CRYSTAL_COLORS[kind]
    return L.mat_crystal(f"crystal-{kind}", color, glow=glow)


def stone_material():
    return L.mat_snowy("stone", "#2e303b", rough=0.75, snow_from=0.86, snow_to=0.97)


def crystal_cluster(kind, seed, scale=1.0):
    rng = L.rng_for(f"cluster-{kind}", seed)
    gem = crystal_material(kind)
    L.rock("base", stone_material(), 1.55 * scale, 0.75 * scale, rng, squash_y=0.9)
    count = rng.randint(6, 8)
    # one tall crystal in the middle, the others fanning out around it
    L.place(L.crystal("c0", gem, 0.55 * scale, 2.4 * scale, 0.9 * scale, rng), (0.1, 0.05, 0.25), tilt=math.radians(9), toward=rng.uniform(0, math.tau))
    for i in range(count):
        a = i * math.tau / count + rng.uniform(-0.3, 0.3)
        d = rng.uniform(0.45, 0.85) * scale
        r = rng.uniform(0.28, 0.45) * scale
        length = rng.uniform(0.7, 1.9) * scale
        c = L.crystal(f"c{i + 1}", gem, r, length, r * rng.uniform(1.3, 1.8), rng)
        L.place(c, (math.cos(a) * d, math.sin(a) * d, 0.15), tilt=math.radians(rng.uniform(22, 42)), toward=a)


def formation(kind, seed):
    """A giant crystal outcrop, the island's silhouette (rock base radius ~6.4)."""
    rng = L.rng_for(f"formation-{kind}", seed)
    gem = crystal_material(kind)
    stone = stone_material()
    L.rock("base", stone, 6.4, 1.3, rng, subdiv=3, rough=0.22)
    for i in range(5):
        a = i * math.tau / 5 + rng.uniform(-0.4, 0.4)
        d = rng.uniform(3.5, 5.0)
        L.rock(f"boulder{i}", stone, rng.uniform(1.2, 2.0), rng.uniform(0.9, 1.4), rng).location = (math.cos(a) * d, math.sin(a) * d, 0)
    tall = [(rng.uniform(0, math.tau), 0.4, 1.5, 8.5, 3.0, 16)]
    for i in range(11):
        a = i * math.tau / 11 + rng.uniform(-0.25, 0.25)
        d = rng.uniform(1.0, 3.4)
        tall.append((a, d, rng.uniform(0.75, 1.2), rng.uniform(3.5, 7.5), rng.uniform(1.4, 2.2), rng.uniform(30, 52)))
    for i, (a, d, r, length, tip, tilt) in enumerate(tall):
        c = L.crystal(f"g{i}", gem, r, length, tip, rng)
        L.place(c, (math.cos(a) * d, math.sin(a) * d, 0.6), tilt=math.radians(tilt), toward=a)


def shell_chunk(seed):
    """A broken piece of the geode's black shell with glass growing out of it."""
    rng = L.rng_for("chunk", seed)
    shell = L.mat_solid("shell", "#1f1e26", rough=0.35, coat=0.6)
    L.rock("chunk", shell, 2.2, 1.4, rng, subdiv=2, rough=0.3, squash_y=0.8)
    gem = crystal_material("cyan" if seed % 2 else "violet")
    for i in range(4):
        a = rng.uniform(0, math.tau)
        c = L.crystal(f"cc{i}", gem, rng.uniform(0.3, 0.5), rng.uniform(0.8, 1.6), 0.6, rng)
        L.place(c, (math.cos(a) * 0.7, math.sin(a) * 0.5, 0.6), tilt=math.radians(rng.uniform(25, 45)), toward=a)


def pine(seed, size=1.0):
    rng = L.rng_for("pine", seed)
    bark = L.mat_solid("bark", "#4a2f1e", rough=0.9)
    needles = L.mat_snowy("needles", "#1a4430", rough=0.85, snow_from=0.8, snow_to=0.9, noise_scale=3.0)
    L.cylinder("trunk", bark, 0.55 * size, 2.0 * size)
    layers = 5
    for i in range(layers):
        t = i / (layers - 1)
        radius = (4.1 - 2.9 * t) * size
        height = (2.3 - 0.6 * t) * size
        z = (1.2 + i * 1.55) * size
        L.cone_layer(f"layer{i}", needles, radius, height, z, rng)


def snow_rock(seed, size=1.0):
    rng = L.rng_for("rock", seed)
    mat = L.mat_snowy("rock", "#565c6c", rough=0.85, snow_from=0.84, snow_to=0.95)
    L.rock("rock", mat, 2.1 * size, 1.25 * size, rng, subdiv=2, rough=0.25, squash_y=0.85)
    L.rock("rock2", mat, 0.9 * size, 0.7 * size, rng, subdiv=1, rough=0.2).location = (1.6 * size, -1.0 * size, 0)


def heart_spire():
    rng = L.rng_for("spire", 7)
    cyan = crystal_material("cyan")
    turq = crystal_material("turquoise")
    core = L.mat_solid("core", "#ffffff", rough=0.2, glow=6.0, glow_color="#e9fbff")
    L.cylinder("core", core, 1.0, 1.2, z0=-0.4, sides=12)
    specs = [(0.0, 0.0, 1.15, 6.5, 2.4, 4, cyan)]
    for i in range(7):
        a = i * math.tau / 7 + rng.uniform(-0.2, 0.2)
        specs.append((a, rng.uniform(0.9, 1.5), rng.uniform(0.55, 0.85), rng.uniform(2.4, 4.6), rng.uniform(1.0, 1.6), rng.uniform(20, 36), turq if i % 2 else cyan))
    for i, (a, d, r, length, tip, tilt, mat) in enumerate(specs):
        c = L.crystal(f"s{i}", mat, r, length, tip, rng)
        L.place(c, (math.cos(a) * d, math.sin(a) * d, 0.2), tilt=math.radians(tilt), toward=a)


# name: (builder, canvas size in units, band cuts in units, final pixels per unit)
# In the game the sprite scale is 16 / pixels per unit (32 -> 0.5, 20 -> 0.8).
ASSETS = {
    "crystal-cyan": (lambda: crystal_cluster("cyan", 1), 9, [0, 1.1, 2.2, 99], 32),
    "crystal-violet": (lambda: crystal_cluster("violet", 2), 9, [0, 1.1, 2.2, 99], 32),
    "crystal-turquoise": (lambda: crystal_cluster("turquoise", 3), 9, [0, 1.1, 2.2, 99], 32),
    "crystal-obsidian": (lambda: crystal_cluster("obsidian", 4), 9, [0, 1.1, 2.2, 99], 32),
    "formation-cyan": (lambda: formation("cyan", 1), 30, [0.0, 1.1, 2.2, 3.3, 4.4, 5.5, 6.6, 7.7, 8.8, 9.9, 99], 20),
    "formation-violet": (lambda: formation("violet", 2), 30, [0.0, 1.1, 2.2, 3.3, 4.4, 5.5, 6.6, 7.7, 8.8, 9.9, 99], 20),
    "formation-turquoise": (lambda: formation("turquoise", 3), 30, [0.0, 1.1, 2.2, 3.3, 4.4, 5.5, 6.6, 7.7, 8.8, 9.9, 99], 20),
    "formation-obsidian": (lambda: formation("obsidian", 4), 30, [0.0, 1.1, 2.2, 3.3, 4.4, 5.5, 6.6, 7.7, 8.8, 9.9, 99], 20),
    "spire": (heart_spire, 16, [0.0, 0.8, 1.6, 2.4, 3.2, 4.0, 4.8, 5.6, 6.4, 99], 24),
    "pine-01": (lambda: pine(1), 16, [0, 2.0, 3.2, 4.4, 5.6, 6.8, 99], 24),
    "pine-02": (lambda: pine(2, 0.85), 14, [0, 2.0, 3.2, 4.4, 5.6, 99], 24),
    "chunk-01": (lambda: shell_chunk(1), 10, [0, 1.0, 2.0, 99], 32),
    "chunk-02": (lambda: shell_chunk(2), 10, [0, 1.0, 2.0, 99], 32),
    "rock-01": (lambda: snow_rock(1), 8, [0, 99], 32),
    "rock-02": (lambda: snow_rock(2, 0.8), 7, [0, 99], 32),
    "meteor": (lambda: _plans().meteor(), 14, [0, 1.0, 2.0, 3.0, 99], 32),
    "mast": (lambda: _plans().radio_mast(), 22, [0, 2.5, 5, 7.5, 10, 99], 24),
}


def _plans():
    import build_plans

    return build_plans
