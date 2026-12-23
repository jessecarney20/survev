import $ from "jquery";
import { QuestDefs } from "../../../shared/defs/gameObjects/questDefs.ts";
import type { QuestState } from "../../../shared/types/user.ts";
import type { Account } from "../account.ts";
import { pictureUrl } from "../offline.ts";
import type { Localization } from "./localization.ts";

//
// The day's quests: what to do, how far it is, and how much XP it brings. Each of them can be
// swapped for another one once.
//

const MINUTE = 60 * 1000;

/** for those that have no picture of their own */
const NO_ICON: Record<string, string> = {
    damage: "img/gui/quest-damage.svg",
    kill: "img/gui/skull-team.svg",
};

/** "5h 12m" */
function clock(ms: number) {
    const minutes = Math.max(1, Math.ceil(ms / MINUTE));
    const hours = Math.floor(minutes / 60);
    return hours > 0 ? `${hours}h ${minutes % 60}m` : `${minutes}m`;
}

export class QuestList {
    /** when there are new ones */
    private until = 0;
    private asked = 0;
    /** how far their bars were, to go on from there */
    private readonly shown = new Map<string, number>();

    constructor(
        private readonly root: JQuery,
        private readonly account: Account,
        private readonly localization: Localization,
    ) {
        account.addEventListener("pass", (_pass, quests) => this.render(quests));
        window.setInterval(() => this.tick(), 20_000);
    }

    private t(key: string, sub = "") {
        return this.localization.translate(key).replace("{0}", sub);
    }

    private render(quests: QuestState[]) {
        this.until = Date.now() + Math.min(...quests.map((quest) => quest.timeToRefresh));
        this.root.empty().append(quests.map((quest) => this.card(quest)));
        this.tick();
        // the bars run to where they are now
        void this.root[0]?.offsetWidth;
        this.root.find<HTMLElement>(".quest-bar i").each((_, bar) => void (bar.style.width = bar.dataset.to!));
    }

    private card(quest: QuestState) {
        const def = QuestDefs[quest.type];
        const progress = Math.min(quest.progress, quest.target);
        const part = (n: number) => `${(n / quest.target) * 100}%`;
        const { urls, rot = 0, scale = 1 } = def?.icon ?? { urls: [NO_ICON[def?.event] ?? NO_ICON.kill] };
        const icon = $("<i/>", { class: "quest-icon" }).css({
            "background-image": `url(${pictureUrl(urls[0])})`,
            "transform": `rotate(${rot}rad) scale(${scale})`,
        });
        const amount = (n: number) => def?.timed ? clock(n * 1000) : String(Math.round(n));
        const unit = def?.unit === "%" ? "%" : def?.unit ? ` ${def.unit}` : "";
        const card = $("<div/>", { class: `quest${quest.complete ? " quest-done" : ""}` }).append(
            icon,
            $("<div/>", { class: "quest-words" }).append(
                $("<b/>", { text: this.t(quest.type) || quest.type }),
                quest.complete
                    ? $("<span/>", { class: "quest-clock" })
                    : $("<span/>", { text: `${progress > 0 ? amount(progress) : 0} / ${amount(quest.target)}${unit}` }),
            ),
            $("<span/>", { class: "quest-xp", text: `+${def?.xp ?? 0}` }).append($("<small/>", { text: " XP" })),
            $("<div/>", { class: "quest-bar" }).append(
                $("<i/>", { "data-to": part(progress) })
                    .css("width", part(Math.min(progress, this.shown.get(quest.type) ?? 0))),
            ),
        );
        this.shown.set(quest.type, progress);
        if (!quest.complete && !quest.rerolled) card.append(this.swapButton(quest));
        return card;
    }

    /** (asks first: there is only one a day) */
    private swapButton(quest: QuestState) {
        const button = $("<button/>", {
            type: "button",
            class: "quest-swap",
            title: this.t("pass-quest-swap"),
            "aria-label": this.t("pass-quest-swap"),
        });
        let timer = 0;
        button.on("click", () => {
            window.clearTimeout(timer);
            if (!button.hasClass("sure")) {
                button.addClass("sure").text(this.t("pass-quest-swap"));
                timer = window.setTimeout(() => button.removeClass("sure").text(""), 3500);
                return;
            }
            button.prop("disabled", true);
            void this.account.refreshQuest(quest.idx);
        });
        return button;
    }

    /** the clocks go on, and at the end of the day there are other quests */
    private tick() {
        const left = this.until - Date.now();
        this.root.find(".quest-clock").text(this.t("pass-quest-done", clock(left)));
        if (left < -5000 && this.account.loggedIn && Date.now() - this.asked > MINUTE) {
            this.asked = Date.now();
            void this.account.getPass(true);
        }
    }
}
