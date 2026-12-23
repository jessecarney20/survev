"""
Shapes for people: the skins that `people.py` builds its characters from.

Everything is a net of quads with its own UVs (u round the part, v along it, in game units), made
with as many faces as the game needs and no more, because these models are drawn live in the game:

- Body      a coat, a pair of trousers, a boot: rings stacked up, each with its depth, width and
            place; `at(angle, z)` finds a point on it, for buttons, straps and pockets
- Skull     a head; `at(azimuth, elevation)` finds a point on it
- limb, blob, tube, ribbon, cap, fleece, lock, gem

Units: one unit is the radius of a player's hit circle. +x is forward, +y left, +z up.
"""

import math
import random

import bpy
from mathutils import Matrix, Vector

DETAIL = 1.0  # fewer or more faces for everything: `people.py` turns this down for the game


def _sides(n, least=5):
    """How many sides a round thing gets."""
    return max(least, int(round(n * DETAIL)))


def _rows(n, least=2):
    """How many rows of faces run along it."""
    return max(least, int(round(n * DETAIL)))


def mesh(name, verts, faces, mat, uvs=None, flat=False):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(v) for v in verts], [], faces)
    if uvs:
        layer = me.uv_layers.new(name="UVMap")
        i = 0
        for uv in uvs:
            for p in uv:
                layer.data[i].uv = p
                i += 1
    me.materials.append(mat)
    for p in me.polygons:
        p.use_smooth = not flat
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def net(mat, rings, start="cap", end="cap", turns=1.0, name="Net", flat=False, loop=False):
    """Rings of points (each the same number of them) joined into a skin.
    start/end: "cap" closes the ring with a fan, "open" leaves it, "point" means the ring is one point.
    `turns`: how often u counts round. `loop`: the last ring meets the first one again."""
    n = len(rings[0]) if start != "point" else len(rings[1])
    verts, faces, uvs = [], [], []
    at, run = [], 0.0
    index = []
    for i, r in enumerate(rings):
        if i:
            a, b = rings[i - 1], r
            run += sum((Vector(a[j % len(a)]) - Vector(b[j % len(b)])).length for j in range(0, n, max(1, n // 6))) / len(range(0, n, max(1, n // 6)))
        at.append(run)
        index.append(len(verts))
        verts.extend(Vector(p) for p in r)
    for i in range(len(rings) - 1 + (1 if loop else 0)):
        k = (i + 1) % len(rings)
        a, b = index[i], index[k]
        v0, v1 = at[i], at[k] if k else run + (Vector(rings[-1][0]) - Vector(rings[0][0])).length
        for s in range(n):
            t = (s + 1) % n
            u0, u1 = turns * s / n, turns * (s + 1) / n
            if len(rings[i]) == 1:
                faces.append((a, b + t, b + s))
                uvs.append((((u0 + u1) / 2, v0), (u1, v1), (u0, v1)))
            elif len(rings[k]) == 1:
                faces.append((a + s, a + t, b))
                uvs.append(((u0, v0), (u1, v0), ((u0 + u1) / 2, v1)))
            else:
                faces.append((a + s, a + t, b + t, b + s))
                uvs.append(((u0, v0), (u1, v0), (u1, v1), (u0, v1)))
    if not loop:
        for which, r, base, v in ((start, rings[0], index[0], at[0]), (end, rings[-1], index[-1], at[-1])):
            if which != "cap" or len(r) == 1:
                continue
            c = sum((Vector(p) for p in r), Vector()) / n
            m = len(verts)
            verts.append(c)
            for s in range(n):
                t = (s + 1) % n
                f = (base + t, base + s, m) if r is rings[0] else (base + s, base + t, m)
                faces.append(f)
                u0, u1 = turns * s / n, turns * (s + 1) / n
                uvs.append(((u1, v), (u0, v), ((u0 + u1) / 2, v)) if r is rings[0] else ((u0, v), (u1, v), ((u0 + u1) / 2, v)))
    o = mesh(name, verts, faces, mat, uvs, flat)
    _outward(o)
    # all that the game needs to build the same faces again (client/src/people/meshes.ts)
    kinds = {"open": 0, "cap": 1, "point": 2}
    o["net"] = [n, len(rings), 0 if loop else kinds[start], 0 if loop else kinds[end], int(loop), int(round(turns * 16)), int(flat)]
    return o


def _outward(o):
    """Turn the skin right side out: a closed one has a positive volume."""
    me = o.data
    vol = 0.0
    for p in me.polygons:
        v = [me.vertices[i].co for i in p.vertices]
        for k in range(1, len(v) - 1):
            vol += v[0].dot(v[k].cross(v[k + 1]))
    if vol < 0:
        me.flip_normals()


def smooth(rows, n):
    """More rows between the given ones, on a smooth curve through them (each row a tuple of numbers)."""
    out = []
    for i in range(len(rows) - 1):
        a, b, c, d = rows[max(0, i - 1)], rows[i], rows[i + 1], rows[min(len(rows) - 1, i + 2)]
        for j in range(n):
            t = j / n
            out.append(tuple(
                0.5 * ((2 * q) + (r - p) * t + (2 * p - 5 * q + 4 * r - s) * t * t + (3 * q - p - 3 * r + s) * t ** 3)
                for p, q, r, s in zip(a, b, c, d)
            ))
    out.append(tuple(rows[-1]))
    return out


def _super(a, power):
    c, s = math.cos(a), math.sin(a)
    k = 2.0 / power
    return math.copysign(abs(c) ** k, c), math.copysign(abs(s) ** k, s)


class Body:
    """Rings stacked upward: rows of (z, half its depth, half its width, how far forward it sits)."""

    def __init__(self, rows, power=2.3, wave=None):
        self.rows = [tuple(r) + (0.0,) * (4 - len(r)) for r in rows]
        self.fine = smooth(self.rows, 12)
        self.power = power
        self.wave = wave  # (angle in degrees, z) -> how much further out, in units

    def row(self, z):
        f = self.fine
        if z <= f[0][0]:
            return f[0]
        for a, b in zip(f, f[1:]):
            if a[0] <= z <= b[0]:
                t = (z - a[0]) / max(1e-6, b[0] - a[0])
                return tuple(p + (q - p) * t for p, q in zip(a, b))
        return f[-1]

    def point(self, deg, z, lift=0.0, row=None):
        _, rx, ry, x0 = row or self.row(z)
        c, s = _super(math.radians(deg), self.power)
        k = lift + (self.wave(deg, z) if self.wave else 0.0)
        return Vector((x0 + c * (rx + k), s * (ry + k), z))

    def at(self, deg, z, lift=0.0):
        """A point on the skin and which way is out there."""
        p = self.point(deg, z, 0.0)
        du = self.point(deg + 1.5, z) - self.point(deg - 1.5, z)
        dv = self.point(deg, z + 0.01) - self.point(deg, z - 0.01)
        n = du.cross(dv).normalized()
        return p + n * lift, n

    def build(self, mat, sides=28, n=3, start="cap", end="cap", turns=6, name="Body", lift=0.0, z0=None, z1=None, at=None):
        """`at`: the heights of the rings, instead of `n` between the given ones."""
        sides = _sides(sides, 8)
        rows = [self.row(z) for z in at] if at else smooth(self.rows, _rows(n, 1))
        if z0 is not None or z1 is not None:
            lo, hi = z0 if z0 is not None else -1e9, z1 if z1 is not None else 1e9
            inner = [r for r in rows if lo + 1e-4 < r[0] < hi - 1e-4]
            rows = ([self.row(lo)] if z0 is not None else []) + inner + ([self.row(hi)] if z1 is not None else [])
        rings = [[self.point(360 * s / sides, r[0], lift, r) for s in range(sides)] for r in rows]
        return net(mat, rings, start, end, turns, name)

    def hoop(self, mat, z, thick, high, lift=0.0, sides=28, bump=None, name="Hoop", power=2.6, turns=6):
        """A band round it: a belt, a hem, a cuff."""
        sides, prof = _sides(sides, 8), _sides(10, 6)
        rings = []
        for k in range(prof):
            a = math.tau * k / prof
            c, s = _super(a, power)
            ring = []
            for q in range(sides):
                deg = 360 * q / sides
                extra = bump(deg, k) if bump else 0.0
                ring.append(self.point(deg, z + s * high / 2, lift + c * (thick + extra)))
            rings.append(ring)
        return net(mat, rings, loop=True, turns=turns, name=name)


class Skull:
    """A head: an egg with its middle at `mid`, half its depth, width and height."""

    def __init__(self, mid=(0.04, 0, 0.5), half=(0.56, 0.54, 0.6), power=2.15):
        self.mid, self.half, self.power = Vector(mid), half, power

    def point(self, az, el, lift=0.0):
        a, e = math.radians(az), math.radians(el)
        ce, se = _super(e, self.power)
        ca, sa = _super(a, self.power)
        rx, ry, rz = (h + lift for h in self.half)
        return self.mid + Vector((ce * ca * rx, ce * sa * ry, se * rz))

    def at(self, az, el, lift=0.0):
        p = self.point(az, el)
        d = 1.5
        if el > 86:
            return p + Vector((0, 0, lift)), Vector((0, 0, 1))
        n = (self.point(az + d, el) - self.point(az - d, el)).cross(self.point(az, el + d) - self.point(az, el - d)).normalized()
        return p + n * lift, n

    def build(self, mat, sides=28, rows=16, name="Head"):
        sides, rows = _sides(sides, 8), _rows(rows, 5)
        rings = [[self.point(0, -90)]]
        for r in range(1, rows):
            el = -90 + 180 * r / rows
            rings.append([self.point(360 * s / sides, el) for s in range(sides)])
        rings.append([self.point(0, 90)])
        return net(mat, rings, "point", "point", 4, name)

    def cap(self, mat, edge, lift, sides=32, rows=10, lip=0.05, turns=8, name="Cap", twist=0.0):
        """A skin over the top of the head: hair, a hat, a hood.
        edge(azimuth) = how far down it reaches (elevation), lift(azimuth, t) = how thick it is there
        (t from 0 on top to 1 at the edge). `lip`: how round its edge is."""
        sides, rows = _sides(sides, 8), _rows(rows, 3)

        def az(s, t):
            return 360 * s / sides + twist * t

        rings = [[self.point(0, 90, lift(0, 0.0))]]
        for r in range(1, rows + 1):
            t = r / rows
            ring = []
            for s in range(sides):
                a = az(s, t)
                el = 90 + (edge(a % 360) - 90) * t
                ring.append(self.point(a, el, lift(a % 360, t)))
            rings.append(ring)
        for drop, k in ((lip * 0.7, 0.55), (lip * 0.6, -0.1)):
            # round the edge and back in to the head
            ring = []
            for s in range(sides):
                a = az(s, 1.0)
                p = self.point(a, edge(a % 360), lift(a % 360, 1.0) * k)
                down = self.point(a, edge(a % 360) - 4, 0) - self.point(a, edge(a % 360), 0)
                ring.append(p + down.normalized() * drop)
            rings.append(ring)
        o = net(mat, rings, "point", "open", turns, name)
        return o


def frame_along(pts):
    """For each point of a path: the way it goes, a side and an up that turn as little as they can."""
    P = [Vector(p) for p in pts]
    out, side = [], None
    for i, p in enumerate(P):
        d = (P[min(i + 1, len(P) - 1)] - P[max(i - 1, 0)]).normalized()
        if side is None:
            side = d.cross(Vector((0, 0, 1)))
            if side.length < 0.15:
                side = d.cross(Vector((1, 0, 0)))
        side = (side - d * side.dot(d)).normalized()
        out.append((p, d, side, side.cross(d).normalized()))
    return out


def tube(mat, pts, radii, sides=12, cap=(4, 4), squash=1.0, wave=None, turns=2, name="Tube", up=None):
    """A bar along the points with rounded ends. radii: one, or some spread along it.
    wave(t, angle) = how much thicker (a factor)."""
    P = [Vector(p) for p in pts]
    n = len(P)
    sides = _sides(sides)
    if cap:
        cap = tuple(_rows(c, 1) if c else 0 for c in cap)
    if isinstance(radii, (int, float)):
        radii = (radii, radii)
    R = []
    for i in range(n):
        t = i / (n - 1) * (len(radii) - 1)
        k = min(int(t), len(radii) - 2)
        R.append(radii[k] + (radii[k + 1] - radii[k]) * (t - k))
    F = frame_along(P)
    if up is not None:
        F = [(p, d, (Vector(up).cross(d)).normalized() * -1, None) for p, d, _, _ in F]
        F = [(p, d, s, s.cross(d).normalized()) for p, d, s, _ in F]
    rings = []

    def ring(p, side, upward, r, t):
        out = []
        for s in range(sides):
            a = math.tau * s / sides
            k = r * (wave(t, a) if wave else 1.0)
            out.append(p + side * math.cos(a) * k + upward * math.sin(a) * k * squash)
        return out

    def dome(end):
        p, d, side, upward = F[end]
        r = R[end]
        sign = -1 if end == 0 else 1
        steps = cap[0 if end == 0 else 1]
        got = []
        for j in range(1, steps):
            a = math.pi / 2 * j / steps
            got.append(ring(p + d * sign * math.sin(a) * r, side, upward, r * math.cos(a), 0.0 if end == 0 else 1.0))
        got.append([p + d * sign * r])
        return got

    if cap and cap[0]:
        rings += dome(0)[::-1]
    for i, (p, d, side, upward) in enumerate(F):
        rings.append(ring(p, side, upward, R[i], i / (n - 1)))
    if cap and cap[1]:
        rings += dome(-1)
    return net(mat, rings, "point" if cap and cap[0] else "cap", "point" if cap and cap[1] else "cap", turns, name)


def limb(mat, length, radii, sides=16, n=6, wave=None, squash=1.0, name="Limb", turns=2, axis=(1, 0, 0), start=0.0):
    n = _rows(n, 1)
    a = Vector(axis)
    return tube(mat, [a * (start + (length - start) * i / n) for i in range(n + 1)], radii, sides, (4, 4), squash, wave, turns, name)


def blob(mat, loc, half, rot=(0, 0, 0), power=2.0, sides=16, rows=10, name="Blob", bend=None, turns=2):
    """An egg, or with more `power` a box with round corners."""
    sides, rows = _sides(sides), _rows(rows, 4)
    if isinstance(half, (int, float)):
        half = (half,) * 3
    m = Matrix.Translation(Vector(loc)) @ (Matrix.Rotation(math.radians(rot[2]), 4, "Z") @ Matrix.Rotation(math.radians(rot[1]), 4, "Y") @ Matrix.Rotation(math.radians(rot[0]), 4, "X"))

    def p(az, el):
        ce, se = _super(math.radians(el), power)
        ca, sa = _super(math.radians(az), power)
        v = Vector((ce * ca * half[0], ce * sa * half[1], se * half[2]))
        return m @ (bend(v) if bend else v)

    rings = [[p(0, -90)]]
    for r in range(1, rows):
        rings.append([p(360 * s / sides, -90 + 180 * r / rows) for s in range(sides)])
    rings.append([p(0, 90)])
    return net(mat, rings, "point", "point", turns, name)


def disc(mat, at, normal, half, thick, sides=16, power=2.0, turn=0.0, dome=0.35, name="Disc"):
    """A flat round thing lying on a surface: an eye, a button, a badge. half: (along, across)."""
    sides = _sides(sides, 8)
    n = Vector(normal).normalized()
    z = Vector((0, 0, 1))
    up = (z - n * z.dot(n))
    up = up.normalized() if up.length > 0.1 else (Vector((1, 0, 0)) - n * n.x).normalized()
    side = up.cross(n).normalized()
    if turn:
        c, s = math.cos(math.radians(turn)), math.sin(math.radians(turn))
        up, side = up * c + side * s, side * c - up * s
    if isinstance(half, (int, float)):
        half = (half, half)
    rings = []
    at = Vector(at)
    for k, h in ((1.0, -0.5), (1.0, 0.3), (0.86, 0.75), (0.5, 0.95 + dome * 0.6)):
        ring = []
        for s in range(sides):
            c, q = _super(math.tau * s / sides, power)
            ring.append(at + up * c * half[0] * k + side * q * half[1] * k + n * thick * h)
        rings.append(ring)
    rings.append([at + n * thick * (1.0 + dome)])
    return net(mat, rings, "cap", "point", 1, name)


def patch(mat, at, outline, lift=0.0, dome=0.0, rim=0.012, name="Patch"):
    """A skin on a surface that fills an outline: places (u, v) on it, one after the other all the way
    round a middle that sees them all. at(u, v, lift) gives a point and the way out, as `Skull.at` does.
    Its middle is `dome` higher than its edge, which goes in by `rim` (None: it has no thickness, and
    looks painted on). Its pattern goes round (u) and from the edge to the middle (v)."""
    n = len(outline)
    cu, cv = sum(u for u, _ in outline) / n, sum(v for _, v in outline) / n
    rings = []
    for k, h in (((1.0, -rim),) if rim is not None else ()) + ((1.0, 0.0), (0.9, None), (0.66, None), (0.33, None)):
        up = lift + (dome * (1 - k * k) if h is None else h)
        rings.append([at(cu + (u - cu) * k, cv + (v - cv) * k, up)[0] for u, v in outline])
    rings.append([at(cu, cv, lift + dome)[0]])
    return net(mat, rings, "open", "point", 1, name)


def oval(wide, high, n=24, power=2.0, mid=(0.0, 0.0)):
    """The outline of an egg for `patch`, from its right end upwards."""
    got = []
    for i in range(_sides(n, 8)):
        c, s = _super(math.tau * i / _sides(n, 8), power)
        got.append((mid[0] + c * wide, mid[1] + s * high))
    return got


def ribbon(mat, path, wide, thick, name="Ribbon", closed=False, turns=2):
    """A strap that lies on something. path: (point, normal) pairs."""
    P = [(Vector(p), Vector(n).normalized()) for p, n in path]
    N = len(P)
    rings = []
    for i, (p, n) in enumerate(P):
        a = P[(i - 1) % N][0] if closed or i else p
        b = P[(i + 1) % N][0] if closed or i < N - 1 else p
        d = (b - a).normalized()
        side = d.cross(n).normalized()
        w = wide(i / (N - 1)) if callable(wide) else wide
        ring = []
        for u, h in ((-0.5, -0.4), (0.5, -0.4), (0.5, 0.45), (0.34, 1.0), (-0.34, 1.0), (-0.5, 0.45)):
            ring.append(p + side * u * w + n * h * thick)
        rings.append(ring)
    return net(mat, rings, turns=turns, name=name, loop=closed)


def fleece(mat, path, r, sides=10, seed=1, rough=0.1, closed=False, squash=1.0, name="Fleece", radii=None, turns=2, pitch=None):
    """A thick soft roll along a path, a little thicker here and thinner there. The curls are in its pattern."""
    sides = _sides(sides, 6)
    P = [Vector(p) for p in path]
    N = len(P)
    rnd = random.Random(seed)
    waves = [(rnd.uniform(0, math.tau), rnd.choice((2, 3, 4, 5)), rnd.choice((1, 2, 2, 3))) for _ in range(4)]
    rings, side = [], None
    for i in range(N):
        a, b = P[(i - 1) % N] if closed or i else P[0], P[(i + 1) % N] if closed or i < N - 1 else P[-1]
        d = (b - a).normalized()
        if side is None:
            side = d.cross(Vector((0, 0, 1)))
            if side.length < 0.15:
                side = d.cross(Vector((1, 0, 0)))
        side = (side - d * side.dot(d)).normalized()
        up = side.cross(d).normalized()
        t = i / N if closed else i / (N - 1)
        k = r * (radii(t) if radii else 1.0)
        if not closed:
            k *= {0: 0.45, 1: 0.88}.get(min(i, N - 1 - i), 1.0)  # round ends
        ring = []
        for s in range(sides):
            q = math.tau * s / sides
            lump = sum(math.sin(math.tau * f * t + g * q + ph) for ph, f, g in waves) / 4
            ring.append(P[i] + (side * math.cos(q) + up * math.sin(q) * squash) * k * (1.0 + rough * 1.6 * lump))
        rings.append(ring)
    return net(mat, rings, loop=closed, name=name, turns=turns)


def lock(mat, pts, wide, thick=0.45, sides=8, tip=0.05, name="Lock", radii=None):
    """A lock of hair: flat, fat in the middle, running out into a tip."""
    prof = radii or (0.55, 1.0, 0.95, 0.6, tip)
    return tube(mat, pts, [p * wide for p in prof], sides, (2, 2), thick, None, 1, name)


def plait(mat, path, wide, thick, radii=(0.45, 0.95, 1.0, 0.72, 0.04), sides=8, name="Strand", turns=1, sharp=2.0):
    """Something long that lies on a surface: a lock of hair, a leaf, a feather. path: (point, normal) pairs.
    wide, thick: half of what it measures at its widest; `radii` along it; `sharp` below 2 gives it a ridge."""
    sides = _sides(sides, 6)
    P = [(Vector(p), Vector(n).normalized()) for p, n in path]
    N = len(P)
    rings = []
    for i, (p, n) in enumerate(P):
        d = (P[min(i + 1, N - 1)][0] - P[max(i - 1, 0)][0]).normalized()
        n = (n - d * n.dot(d)).normalized()
        side = d.cross(n).normalized()
        t = i / (N - 1) * (len(radii) - 1)
        k = min(int(t), len(radii) - 2)
        r = radii[k] + (radii[k + 1] - radii[k]) * (t - k)
        ring = []
        for s in range(sides):
            c, q = _super(math.tau * s / sides, sharp)
            ring.append(p + side * c * wide * r + n * q * thick * (0.35 + 0.65 * r))
        rings.append(ring)
    tip = P[-1][0] + (P[-1][0] - P[-2][0]).normalized() * wide * 0.12
    rings.append([tip])
    return net(mat, rings, "cap", "point", turns, name)


def shifted(o, by):
    """Moves the points themselves: where an object is belongs to its bone (people_body.py pose)."""
    o.data.transform(Matrix.Translation(Vector(by)))
    return o


def curve(pts, n=5):
    return [Vector(p) for p in smooth([tuple(p) for p in pts], n)]


def gem(mat, base, tip, r, sides=6, waist=0.62, turn=0.0, flat=1.0, name="Gem"):
    """A crystal: a prism that comes to a point."""
    a, b = Vector(base), Vector(tip)
    d = (b - a).normalized()
    side = d.cross(Vector((0, 0, 1)))
    if side.length < 0.1:
        side = Vector((0, 1, 0))
    side.normalize()
    up = side.cross(d).normalized()
    rings = []
    for t, k in ((0.0, 0.8), (waist, 1.0)):
        c = a.lerp(b, t)
        rings.append([c + side * math.cos(math.tau * (s + turn) / sides) * r * k + up * math.sin(math.tau * (s + turn) / sides) * r * k * flat for s in range(sides)])
    rings.append([b])
    return net(mat, rings, "cap", "point", 1, name, flat=True)


def shield(at, mat, us, vs, lift, thick, nu=7, nv=5, turns=2, name="Shield"):
    """A plate that follows a surface, with round edges. at(u, v, lift) gives a point on the surface
    and the way out; us, vs: from where to where it reaches."""
    nu, nv = _rows(nu, 4), _rows(nv, 4)

    def spread(n):
        inner = [-0.9 + 1.8 * i / (n - 3) for i in range(n - 2)]
        return [-1.0, *inner, 1.0]

    rings = []
    for b in spread(nv):
        ring = []
        for a in spread(nu):
            u = us[0] + (us[1] - us[0]) * (a + 1) / 2
            v = vs[0] + (vs[1] - vs[0]) * (b + 1) / 2
            edge = abs(a) > 0.95 or abs(b) > 0.95
            ring.append(at(u, v, lift + (0.0 if edge else thick))[0])
        rings.append(ring)
    return net(mat, rings, turns=turns, name=name)


def blade(mat, outline, thick, name="Blade", bevel=0.86):
    """A flat piece with this outline (points in space, all in one plane, seen from anywhere the
    middle can see every edge), a little thinner at its rim."""
    pts = [Vector(p) for p in outline]
    c = sum(pts, Vector()) / len(pts)
    n = sum(((a - c).cross(b - c) for a, b in zip(pts, pts[1:] + pts[:1])), Vector()).normalized()
    rings = []
    for k, h in ((bevel, -0.5), (1.0, -0.18), (1.0, 0.18), (bevel, 0.5)):
        rings.append([c + (p - c) * k + n * h * thick for p in pts])
    return net(mat, rings, name=name, flat=True)


def star(mat, at, normal, r, thick, points=5, inner=0.45, name="Star"):
    """A star lying on a surface."""
    n = Vector(normal).normalized()
    z = Vector((0, 0, 1))
    up = z - n * z.dot(n)
    up = up.normalized() if up.length > 0.1 else (Vector((1, 0, 0)) - n * n.x).normalized()
    side = up.cross(n).normalized()
    at = Vector(at)
    rings = []
    for k, h in ((1.0, 0.0), (1.0, 0.6)):
        rings.append([at + (up * math.cos(math.pi * i / points) + side * math.sin(math.pi * i / points)) * r * k * (1.0 if i % 2 == 0 else inner) + n * h * thick for i in range(points * 2)])
    rings.append([at + n * thick * 1.7])
    return net(mat, rings, "cap", "point", 1, name, flat=True)
