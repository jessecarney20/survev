"""
Floor plans of the Prismfall 3D buildings and bunkers.

One description feeds both the art and the game: build_plans.py builds the 3D
scene from it in Blender, and running this file writes the collision walls to
shared/defs/mapObjects/buildings/prismfallPlans.ts, so walls in the game always
match walls in the pictures.

    python3 client/art/prismfall3d/plans.py

Coordinates are game units in the building's own space, +y north.
A box is (centre x, centre y, half width, half height).
"""

import json
import math
import os

T = 1.0  # wall thickness


def hwall(y, x0, x1, t=T):
    return ((x0 + x1) / 2, y, (x1 - x0) / 2, t / 2)


def vwall(x, y0, y1, t=T):
    return (x, (y0 + y1) / 2, t / 2, (y1 - y0) / 2)


def stairwell_surface(sx, sy, top_open=True):
    """Walls around stairs going down toward -y (enter at the north end)."""
    return [vwall(sx - 2.5, sy - 3.1, sy + 3.6), vwall(sx + 2.5, sy - 3.1, sy + 3.6), hwall(sy - 3.1, sx - 3, sx + 3)]


def stairwell_under(sx, sy):
    """The same stairs seen from below: closed at the top, open to the south."""
    return [vwall(sx - 3.5, sy - 5.9, sy + 3.1), vwall(sx + 3.5, sy - 5.9, sy + 3.1), hwall(sy + 3.1, sx - 4, sx + 4)]


def ellipse_ring(cx, cy, rx, ry, step=2.6, gap=None):
    """Circle colliders (radius 2) along an ellipse, leaving a gap (x0, x1, min y)."""
    pts = []
    n = int(2 * math.pi * math.sqrt((rx * rx + ry * ry) / 2) / step)
    for i in range(n):
        a = i * 2 * math.pi / n
        x, y = cx + math.cos(a) * rx, cy + math.sin(a) * ry
        if gap and gap[0] < x < gap[1] and y > gap[2]:
            continue
        pts.append((round(x, 2), round(y, 2)))
    return pts


# ---------------------------------------------------------------- Kringle Works

WORKSHOP = {
    "walls": [
        hwall(15, -22.5, 8), hwall(15, 14, 22.5),
        hwall(-15, -22.5, -3), hwall(-15, 3, 22.5),
        vwall(-22, -15.5, -2.5), vwall(-22, 2.5, 15.5),
        vwall(22, -15.5, -8), vwall(22, 0, 15.5),
        # office in the north-east corner
        vwall(10, 6, 8.5), vwall(10, 11, 15),
        hwall(6, 10, 14), hwall(6, 17, 22),
    ],
    "solids": [
        (-6, 3, 11, 1.2),  # conveyor belts
        (-6, -5, 11, 1.2),
        (13, -11.2, 3, 1.25),  # workbenches
        (-18.6, -9, 1.25, 3),
        (16, 11.6, 2, 1),  # office desk
        (-15, 13.7, 4, 0.55),  # shelves on the north wall
        (-4, 13.7, 4, 0.55),
    ],
}

# ---------------------------------------------------------------- Starfall Crater / Geode Vault

CRATER_STAIRS = (0.0, 14.0)
VAULT_CENTER = (0.0, -3.0)
VAULT_RADII = (21.0, 11.0)

CRATER = {
    "walls": stairwell_surface(*CRATER_STAIRS),
    "solids": [],
}

VAULT = {
    "walls": stairwell_under(*CRATER_STAIRS),
    "solids": [],
    "rings": ellipse_ring(VAULT_CENTER[0], VAULT_CENTER[1], VAULT_RADII[0] + 2.0, VAULT_RADII[1] + 2.0, gap=(-5.2, 5.2, 0)),
}

# ---------------------------------------------------------------- Frostbite Outpost / Bunker

FROST_STAIRS = (0.0, 4.0)

OUTPOST = {
    # the concrete entrance house: enter from the north, stairs go down south
    "walls": [vwall(-3.0, 0.0, 9.5), vwall(3.0, 0.0, 9.5), hwall(0.5, -3.5, 3.5)],
    # sandbag walls around the compound (gap to the south)
    "solids": [(-12.0, 0.0, 0.8, 6.5), (12.0, 0.0, 0.8, 6.5), (-9.0, -6.0, 3.6, 0.8), (9.0, -6.0, 3.6, 0.8)],
}

FROST = {
    "walls": stairwell_under(*FROST_STAIRS)
    + [
        # corridor from the stairs south to the comms room
        vwall(-3.0, -15.0, -8.0), vwall(-3.0, -4.0, -1.9),
        vwall(3.0, -15.0, -7.0), vwall(3.0, -2.8, -1.9),
        # armory (west)
        hwall(-1.5, -18.0, -3.0), hwall(-12.5, -18.0, -3.0), vwall(-18.0, -12.5, -1.5),
        # barracks (east)
        hwall(-1.5, 3.0, 18.0), hwall(-12.5, 3.0, 18.0), vwall(18.0, -12.5, -1.5),
        # comms room (south)
        hwall(-14.5, -12.0, -2.0), hwall(-14.5, 2.0, 12.0),
        hwall(-24.5, -12.0, 12.0), vwall(-12.0, -24.5, -14.5), vwall(12.0, -24.5, -14.5),
    ],
    "solids": [
        (-15.5, -7.0, 1.0, 4.0),  # weapon racks
        (15.3, -9.5, 1.6, 2.4),  # bunks
        (15.3, -4.4, 1.6, 2.4),
        (0.0, -22.6, 6.0, 1.2),  # radio desk
    ],
}

# ---------------------------------------------------------------- North Pole

GINGER = {
    "walls": [
        hwall(-6, -8.5, -2.0), hwall(-6, 2.0, 8.5),
        hwall(6, -8.5, 2.5), hwall(6, 6.0, 8.5),
        vwall(-8, -6.5, 6.5), vwall(8, -6.5, 6.5),
    ],
    "solids": [(-5.4, 4.3, 1.6, 0.9), (2.5, -1.5, 1.2, 0.8), (5.4, 3.4, 1.6, 1.4)],
}

POST = {
    "walls": [
        hwall(-9, -12.5, -2), hwall(-9, 2, 12.5),
        hwall(9, -12.5, 5.5), hwall(9, 9, 12.5),
        vwall(-12, -9.5, -2), vwall(-12, 2, 9.5),
        vwall(12, -9.5, 9.5),
    ],
    "solids": [(-2.0, -3.0, 6.0, 0.8), (-6.0, 8.0, 5.0, 0.55), (5.5, 8.0, 3.0, 0.55)],
}

STABLE = {
    "walls": [
        hwall(-7, -14.5, -9), hwall(-7, -5, 5), hwall(-7, 9, 14.5),
        hwall(7, -14.5, -2.0), hwall(7, 2.0, 14.5),
        vwall(-14, -7.5, -2), vwall(-14, 2, 7.5),
        vwall(14, -7.5, -2), vwall(14, 2, 7.5),
        # stall partitions along the back wall
        vwall(-7, 1.5, 6.5, 0.6), vwall(0, 1.5, 6.5, 0.6), vwall(7, 1.5, 6.5, 0.6),
    ],
    "solids": [(-10.5, 5.2, 1.4, 1.0), (3.5, 5.2, 1.4, 1.0), (10.5, 5.2, 1.4, 1.0)],
}

PLAZA = {
    "walls": [],
    # benches around the tree, facing it
    "solids": [(0.0, 13.5, 2.0, 0.5), (0.0, -13.5, 2.0, 0.5), (13.5, 0.0, 0.5, 2.0), (-13.5, 0.0, 0.5, 2.0)],
}

PLANS = {
    "ginger": GINGER,
    "post": POST,
    "stable": STABLE,
    "plaza": PLAZA,
    "workshop": WORKSHOP,
    "crater": CRATER,
    "vault": VAULT,
    "outpost": OUTPOST,
    "frost": FROST,
}


def box_type(ex, ey):
    return f"prism_box_{round(ex * 10)}_{round(ey * 10)}"


def write_ts(path):
    sizes = {}
    plans = {}
    for name, plan in PLANS.items():
        objs = []
        for x, y, ex, ey in plan["walls"] + plan["solids"]:
            t = box_type(ex, ey)
            sizes[t] = (ex, ey)
            objs.append([t, round(x, 3), round(y, 3)])
        for x, y in plan.get("rings", []):
            objs.append(["prism_solid_2", x, y])
        plans[name] = objs
    lines = [
        "// Generated by client/art/prismfall3d/plans.py from the same floor plans",
        "// as the 3D art. Edit plans.py and run it again instead of editing this file.",
        "",
        "/** invisible box colliders: type -> half width, half height */",
        "export const PRISM_BOX_SIZES: Record<string, [number, number]> = "
        + json.dumps({k: [v[0], v[1]] for k, v in sorted(sizes.items())}, indent=4).replace('"', '"')
        + ";",
        "",
        "/** walls and solid props of each plan: [type, x, y] */",
        "export const PRISM_PLANS: Record<string, Array<[string, number, number]>> = "
        + json.dumps(plans, indent=4)
        + ";",
        "",
    ]
    with open(path, "w") as f:
        f.write("\n".join(lines))


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.normpath(os.path.join(here, "..", "..", "..", "shared", "defs", "mapObjects", "buildings", "prismfallPlans.ts"))
    write_ts(out)
    print("wrote", out)
