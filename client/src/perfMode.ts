//
// Performance mode for slower computers. Saved in this browser.
// When on: sharp-but-cheaper rendering (resolution 1, low-res textures),
// no light glows, no footprints or snow puffs, lighter snowfall,
// no frost overlay and no animated menu effects.
//

const STORAGE_KEY = "survev_perf_mode";

function load(): boolean {
    try {
        return localStorage.getItem(STORAGE_KEY) === "1";
    } catch {
        return false;
    }
}

let enabled = load();

export const perfMode = {
    get enabled() {
        return enabled;
    },
    /** Rendering settings are chosen at startup, so changing this reloads the page */
    set(on: boolean) {
        if (on === enabled) return;
        enabled = on;
        try {
            localStorage.setItem(STORAGE_KEY, on ? "1" : "0");
        } catch {
            // storage blocked: the choice lasts until the page closes
        }
        window.location.reload();
    },
};
