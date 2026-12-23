import $ from "jquery";
import { passUtil } from "../../../shared/utils/passUtil.ts";
import type { Localization } from "./localization.ts";

//
// The level of the battle pass, and how far it is to the next one. When there is more XP than
// it showed before, it runs there, through all the levels between.
//

export class XpMeter {
    readonly elem: JQuery;
    private readonly level = $("<b/>");
    private readonly name = $("<span/>");
    private readonly count = $("<span/>");
    private readonly fill = $("<i/>");
    private at: number | undefined;
    private shownLevel = 0;
    private frame = 0;

    constructor(
        private readonly localization: Localization,
        /** it has reached a level that it did not show before */
        private readonly onLevel: (level: number) => void = () => {},
    ) {
        this.elem = $("<div/>", { class: "xp-meter" }).append(
            $("<div/>", { class: "xp-level" }).append(this.level),
            $("<div/>", { class: "xp-words" }).append(this.name, this.count),
            $("<div/>", { class: "xp-bar" }).append(this.fill),
        );
    }

    /** @param from where it runs from, if not from what it shows */
    show(type: string, xp: number, from = this.at) {
        cancelAnimationFrame(this.frame);
        if (from === undefined || from >= xp || document.hidden) {
            this.shownLevel = 0;
            this.draw(type, xp);
            return;
        }
        this.draw(type, from);
        const start = performance.now();
        const time = Math.min(2800, 900 + (xp - from) * 4);
        const run = () => {
            const k = Math.min(1, (performance.now() - start) / time);
            this.draw(type, from + (xp - from) * (1 - (1 - k) ** 3));
            if (k < 1) this.frame = requestAnimationFrame(run);
        };
        this.frame = requestAnimationFrame(run);
    }

    stop() {
        cancelAnimationFrame(this.frame);
    }

    private draw(type: string, xp: number) {
        this.at = xp;
        const { level, xp: rest, nextLevelXp } = passUtil.getPassLevelAndXp(type, Math.round(xp));
        const done = level >= passUtil.getPassMaxLevel(type);
        const t = (key: string) => this.localization.translate(key);
        this.count.text(
            done ? t("pass-done") : t("pass-xp").replace("{0}", String(rest)).replace("{1}", String(nextLevelXp)),
        );
        this.fill.css("width", `${done ? 100 : (rest / nextLevelXp) * 100}%`);
        if (level === this.shownLevel) return;
        this.level.text(level);
        this.name.text(t("pass-level").replace("{0}", String(level)));
        if (this.shownLevel > 0) {
            // (again from the beginning, when several come one after the other)
            this.elem.removeClass("xp-up");
            void this.elem[0].offsetWidth;
            this.elem.addClass("xp-up");
            this.onLevel(level);
        }
        this.shownLevel = level;
    }
}
