"""
Put several files written by `people.py export` together into one, so that the figures can be made
by several Blenders at the same time:

    python3 client/art/prismfall3d/people_merge.py OUT.bin PART.bin [PART.bin ...]
"""

import json
import os
import struct
import sys


def read(path):
    raw = open(path, "rb").read()
    assert raw[:4] == b"PPL1", path
    (n,) = struct.unpack("<I", raw[4:8])
    return json.loads(raw[8 : 8 + n]), raw[8 + n :]


def merge(out, paths):
    nets, net_of, points = [], {}, bytearray()
    lights, light_of, soft = bytearray(), {}, bytearray()
    materials, material_of, figures = [], {}, {}
    first = None
    for path in paths:
        head, data = read(path)
        first = first or head
        for name, figure in head["figures"].items():
            rows = []
            for net, bone, other, material, layer, group, light, follow in figure["parts"]:
                *shape, start, count = head["nets"][net]
                raw = data[start * 6 : (start + count) * 6]
                key = (tuple(shape), raw)
                if key not in net_of:
                    net_of[key] = len(nets)
                    nets.append([*shape, len(points) // 6, count])
                    points += raw
                got = data[head["lights"] + light : head["lights"] + light + count]
                if got not in light_of:
                    light_of[got] = len(lights)
                    lights += got
                rt = json.dumps(head["materials"][material], sort_keys=True)
                if rt not in material_of:
                    material_of[rt] = len(materials)
                    materials.append(head["materials"][material])
                if follow >= 0:
                    at = head["soft"] + follow
                    follow = len(soft)
                    soft += data[at : at + count]
                rows.append([net_of[key], bone, other, material_of[rt], layer, group, light_of[got], follow])
            figures[name] = {**figure, "parts": rows}
    head = {**first, "materials": materials, "nets": nets, "figures": figures, "lights": len(points), "soft": len(points) + len(lights)}
    text = json.dumps(head, separators=(",", ":")).encode()
    text += b" " * (-len(text) % 4)
    with open(out, "wb") as f:
        f.write(b"PPL1" + struct.pack("<I", len(text)) + text + bytes(points) + bytes(lights) + bytes(soft))
    print("FILE", out, os.path.getsize(out), "bytes,", len(figures), "figures, head", len(text), "points", len(points) // 6, "nets", len(nets), "materials", len(materials))


if __name__ == "__main__":
    merge(sys.argv[1], sys.argv[2:])
