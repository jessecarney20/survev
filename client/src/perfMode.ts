//
// Performance mode for slower computers. Saved in this browser.
// When on: sharp-but-cheaper rendering (resolution 1, low-res textures),
// no light glows, no footprints or snow puffs, lighter snowfall,
// no frost overlay and no animated menu effects.
//
// Until the player chooses (admin menu or Settings), it is automatic:
// on for very weak devices (2 GB of memory or 2 CPU threads or fewer).
// If a match runs slowly with it off, the menu offers to turn it on once.
//

const STORAGE_KEY = "survev_perf_mode";
const OFFER_KEY = "survev_perf_offer";

function read(key: string): string | null {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function write(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // storage blocked: the choice lasts until the page closes
    }
}

function weakDevice(): boolean {
    const nav = navigator as Navigator & { deviceMemory?: number };
    const memoryGb = nav.deviceMemory ?? 8;
    const threads = nav.hardwareConcurrency || 8;
    return memoryGb <= 2 || threads <= 2;
}

const saved = read(STORAGE_KEY);
let enabled = saved === null ? weakDevice() : saved === "1";

// frame times of the current match, after a short warm-up
const WARMUP_MS = 8000;
const MIN_SAMPLE_MS = 20000;
const SLOW_FPS = 40;
let matchMs = 0;
let sampleMs = 0;
let sampleFrames = 0;

function showOffer(fps: number) {
    document.getElementById("perf-offer")?.remove();
    const box = document.createElement("div");
    box.id = "perf-offer";
    box.innerHTML = `
        <div class="perf-offer-title">Want smoother play?</div>
        <div class="perf-offer-text">Your last match ran at about ${fps} frames per second.
        Performance mode makes the game lighter for slower computers.
        You can change it any time in Settings.</div>
        <div class="perf-offer-buttons">
            <button class="perf-offer-yes">Turn on</button>
            <button class="perf-offer-no">No thanks</button>
        </div>`;
    document.body.appendChild(box);
    box.querySelector(".perf-offer-yes")!.addEventListener("click", () => {
        perfMode.set(true);
    });
    box.querySelector(".perf-offer-no")!.addEventListener("click", () => {
        write(STORAGE_KEY, "0");
        box.remove();
    });
}

export const perfMode = {
    get enabled() {
        return enabled;
    },
    /** Rendering settings are chosen at startup, so changing this reloads the page */
    set(on: boolean) {
        write(STORAGE_KEY, on ? "1" : "0");
        if (on === enabled) return;
        enabled = on;
        window.location.reload();
    },
    /** Call once per rendered frame while a match is on screen */
    trackFrame(frameMs: number) {
        matchMs += frameMs;
        // skip loading hitches at the start and pauses (tab switches)
        if (matchMs < WARMUP_MS || frameMs > 250) return;
        sampleMs += frameMs;
        sampleFrames++;
    },
    /** Call when a match ends and the menu is back */
    onMatchEnd() {
        const ms = sampleMs;
        const frames = sampleFrames;
        matchMs = 0;
        sampleMs = 0;
        sampleFrames = 0;

        // only offer once, and never against the player's own choice
        if (enabled || read(STORAGE_KEY) !== null || read(OFFER_KEY) !== null) return;
        if (ms < MIN_SAMPLE_MS) return;
        const fps = (frames * 1000) / ms;
        if (fps >= SLOW_FPS) return;

        write(OFFER_KEY, "1");
        showOffer(Math.max(1, Math.round(fps)));
    },
};
