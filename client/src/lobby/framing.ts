//
// Where the camp of the start screen is on the screen. One looks straight down on it, and the
// character stands in the middle of the rug (0, 0). Nothing in here needs a browser.
//
import { CAMP_HEIGHTS, CAMP_VIEW } from "./camp.ts";

/** where the character stands on the screen: their middle, and how many pixels one unit is there */
export interface Spot {
    x: number;
    y: number;
    unit: number;
}

/** the picture of the camp on the screen, in pixels, and the character in it */
export interface Frame extends Spot {
    left: number;
    top: number;
    width: number;
    height: number;
}

/** the rug with its fringe, in units: that much fits into the box that says where they stand */
export const RUG = 6;

/** The picture always fills the screen, so on a wide one everything may be bigger than asked for. */
export function frameFor(width: number, height: number, spot: Spot): Frame {
    const { x0, x1, y0, y1 } = CAMP_VIEW;
    const { x, y } = spot;
    const unit = Math.max(spot.unit, x / -x0, (width - x) / x1, y / y1, (height - y) / -y0);
    return {
        x,
        y,
        unit,
        left: x + x0 * unit,
        top: y - y1 * unit,
        width: (x1 - x0) * unit,
        height: (y1 - y0) * unit,
    };
}

/** The room in a box on the page. */
export function inBox(box: { left: number; top: number; width: number; height: number }): Spot {
    return {
        x: box.left + box.width / 2,
        y: box.top + box.height / 2,
        unit: Math.min(box.width, box.height) / RUG,
    };
}

/** The room that a window leaves: beside it, or above it where the screen is not wide enough. */
export function besideWindow(width: number, height: number, box: { right: number; top: number }): Spot {
    const beside = width - box.right;
    const above = box.top;
    if (beside > 0.2 * width || beside > above) {
        const size = Math.min(0.62 * height, 0.94 * beside);
        // (on a very wide screen not lost in the middle of nowhere)
        const x = box.right + Math.min(beside / 2, 0.75 * size);
        return { x, y: height * 0.5, unit: size / RUG };
    }
    const size = Math.min(0.9 * above, 0.88 * width);
    return { x: width / 2, y: 0.52 * above, unit: size / RUG };
}

let heights: Uint8Array | undefined;

/** How high the camp is at a place, in units, a little smoothed: from trees and roofs one sees more of a side. */
export function heightAt(x: number, y: number) {
    const { columns, rows, most, data } = CAMP_HEIGHTS;
    heights ??= Uint8Array.from(atob(data), (c) => c.charCodeAt(0));
    const { x0, x1, y0, y1 } = CAMP_VIEW;
    const cell = (v: number, size: number) => Math.min(size - 1.001, Math.max(0, v * (size - 1)));
    const u = cell((x - x0) / (x1 - x0), columns);
    const v = cell((y1 - y) / (y1 - y0), rows);
    const [i, j] = [Math.floor(u), Math.floor(v)];
    const at = (a: number, b: number) => heights![b * columns + a];
    const top = at(i, j) + (at(i + 1, j) - at(i, j)) * (u - i);
    const low = at(i, j + 1) + (at(i + 1, j + 1) - at(i, j + 1)) * (u - i);
    return ((top + (low - top) * (v - j)) / 255) * most;
}
