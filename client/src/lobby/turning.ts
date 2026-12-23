/**
 * Dragging across an element turns the character that stands behind it, and a tap on it is a poke.
 * @param turn how many pixels to the right, and whether that was all (LoadoutDisplay.turn)
 */
export function turnByDragging(spot: HTMLElement, turn: (dx: number, done?: boolean) => void, poke: () => void) {
    let last: number | null = null;
    let way = 0;
    spot.addEventListener("pointerdown", (e) => {
        if (e.target !== spot) return;
        last = e.clientX;
        way = 0;
        spot.setPointerCapture(e.pointerId);
        spot.classList.add("held");
    });
    spot.addEventListener("pointermove", (e) => {
        if (last === null) return;
        way += Math.abs(e.clientX - last);
        if (way > 5) turn(e.clientX - last);
        last = e.clientX;
    });
    const end = (released: boolean) => {
        if (last === null) return;
        last = null;
        spot.classList.remove("held");
        if (way > 5) turn(0, true);
        else if (released) poke();
    };
    spot.addEventListener("pointerup", () => end(true));
    spot.addEventListener("pointercancel", () => end(false));
}
