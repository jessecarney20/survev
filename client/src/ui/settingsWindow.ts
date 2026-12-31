import type { ConfigKey, ConfigManager } from "../config.ts";

// The settings of the start screen (index.html, #settings), and those in the menu of a match
// (#ui-game-menu): every row is one big button. What the volumes do, and which settings load the
// page again, is up to main.ts; the sticks of phones are up to ui/touch.ts.

const SWITCHES = "#settings .switch:not(#perfModeToggle), #ui-game-menu .switch[data-setting]";
// (the admin menu has sliders like these, too, and they count other things)
const VOLUMES = "#settings .setting-volume, #ui-game-menu .setting-volume";

const settingOf = (box: HTMLInputElement) => (box.dataset.setting ?? box.id) as ConfigKey;

export class SettingsWindow {
    constructor(private readonly config: ConfigManager) {
        for (const box of document.querySelectorAll<HTMLInputElement>(SWITCHES)) {
            box.addEventListener("change", () => {
                this.config.set(settingOf(box), box.checked);
                // (who switches the hints on wants to see them, also the ones they know)
                if (settingOf(box) === "hints" && box.checked) this.config.set("lessons", {});
            });
        }
        this.refresh();
    }

    /** a setting changed, here, elsewhere, or because it came with the account */
    refresh() {
        for (const box of document.querySelectorAll<HTMLInputElement>(SWITCHES)) {
            box.checked = !!this.config.get(settingOf(box));
        }
        const mute = !!this.config.get("muteAudio");
        for (const row of document.querySelectorAll<HTMLElement>(VOLUMES)) {
            const slider = row.querySelector("input")!;
            slider.style.setProperty("--at", `${Number(slider.value) / 100}`);
            row.querySelector("output")!.textContent = `${Math.round(Number(slider.value))}%`;
            row.classList.toggle("silent", mute);
        }
    }
}
