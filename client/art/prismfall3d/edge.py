"""
The thin dark edge round every item picture. It keeps white things apart from the snow.
"""

import numpy as np
from PIL import Image, ImageFilter

EDGE = 1.6  # pixels in the finished picture
COLOR = (22, 30, 54)


def edged(img, scale, below=False):
    """The picture on a soft dark outline, a bit larger than it was. `scale` = how much smaller the
    finished picture will be; `below` adds the room under it too (held things end at their hand)."""
    pad = round(EDGE * scale) + 4
    big = Image.new("RGBA", (img.width + 2 * pad, img.height + pad * (2 if below else 1)))
    big.alpha_composite(img, (pad, pad))
    r = EDGE * scale
    wide = np.asarray(big.getchannel("A").filter(ImageFilter.GaussianBlur(r * 0.62)), np.float32) / 255
    line = np.clip((wide - 0.04) / 0.22, 0, 1) * 0.72
    under = np.zeros((big.height, big.width, 4), np.uint8)
    under[..., :3] = COLOR
    under[..., 3] = np.round(line * 255)
    out = Image.fromarray(under, "RGBA")
    out.alpha_composite(big)
    return out
