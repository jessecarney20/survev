import type { ConfigKey, ConfigManager } from "../config.ts";

// The settings of the start screen (index.html, #settings): every row is one big button.
// What the volumes do, and which settings load the page again, is up to main.ts.

const SWITCHES = "#settings .switch:not(#perfModeToggle)";

export class SettingsWindow {
    constructor(private readonly config: ConfigManager) {
        for (const box of document.querySelectorAll<HTMLInputElement>(SWITCHES)) {
            box.addEventListener("change", () => {
                this.config.set(box.id as ConfigKey, box.checked);
                // (who switches the hints on wants to see them, also the ones they know)
                if (box.id === "hints" && box.checked) this.config.set("lessons", {});
            });
        }
        this.refresh();
    }

    /** a setting changed, here, elsewhere, or because it came with the account */
    refresh() {
        for (const box of document.querySelectorAll<HTMLInputElement>(SWITCHES)) {
            box.checked = !!this.config.get(box.id as ConfigKey);
        }
        const mute = !!this.config.get("muteAudio");
        for (const row of document.querySelectorAll<HTMLElement>(".setting-volume")) {
            const slider = row.querySelector("input")!;
            slider.style.setProperty("--at", `${Number(slider.value) / 100}`);
            row.querySelector("output")!.textContent = `${Math.round(Number(slider.value))}%`;
            row.classList.toggle("silent", mute);
        }
    }
}
