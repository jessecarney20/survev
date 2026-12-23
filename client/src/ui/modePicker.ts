import $ from "jquery";
import type { ConfigManager } from "../config.ts";
import type { Localization } from "./localization.ts";
import { chosen, type MapChoice, mapChoices, type Mode } from "./modes.ts";

//
// The middle of the start menu: a picture for each map, Solo or Squad under them, and one
// Play button that says what it starts. What was picked is still picked the next time.
//

export class ModePicker {
    private maps = $("#mode-maps");
    private sizes = $("#mode-sizes");
    private what = $("#btn-play .play-what");
    private choices: MapChoice[] = [];
    /** what the two rows show now */
    private drawn = { maps: "", sizes: "" };
    private locked = false;
    /** what Play starts: a place in the server's list of modes */
    mode = 0;
    /** the map that belongs to it, once the server has said what there is */
    map: string | undefined;

    constructor(
        private config: ConfigManager,
        private localization: Localization,
        /** they picked something else */
        private onPick: () => void,
    ) {
        this.maps.on("click", "[data-map]", (e) => this.pick(String($(e.currentTarget).data("map"))));
        this.sizes.on("click", "[data-team]", (e) => this.pick(undefined, Number($(e.currentTarget).data("team"))));
        for (const row of [this.maps, this.sizes]) {
            // (arrow keys go from one to the next, as in every row of options)
            row.on("keydown", (e) => {
                const steps: Record<string, number> = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 };
                const step = steps[e.key ?? ""];
                if (!step) return;
                e.preventDefault();
                const all = row.children().toArray();
                const next = all[(all.indexOf(e.target as HTMLElement) + step + all.length) % all.length];
                next?.click();
                next?.focus();
            });
        }
    }

    /** what the server offers */
    show(modes: Mode[]) {
        this.choices = mapChoices(modes);
        this.draw();
    }

    /** the picked map for a team that plays from a room (the biggest there is), if it has such a mode */
    teamMode(): number | undefined {
        const sizes = this.choices.find((c) => c.map === this.map)?.sizes.filter((size) => size.teamMode > 1);
        return sizes?.at(-1)?.mode;
    }

    /** no other choice while a match is being looked for */
    lock(locked: boolean) {
        if (this.locked === locked) return;
        this.locked = locked;
        this.maps.add(this.sizes).toggleClass("locked", locked);
    }

    private pick(map?: string, team?: number) {
        if (this.locked) return;
        const old = this.mode;
        const last = this.config.get("play")!;
        this.config.set("play", { map: map ?? this.map ?? last.map, team: team ?? last.team });
        this.draw();
        if (this.mode !== old) this.onPick();
    }

    private draw() {
        const now = chosen(this.choices, this.config.get("play")!);
        if (!now) return;
        const { choice, size } = now;
        this.mode = size.mode;
        this.map = choice.map;

        // (only what is new is made again: somebody may be on one of them with their keyboard)
        const maps = this.choices.map((c) => c.map).join();
        if (this.drawn.maps !== maps) {
            this.drawn.maps = maps;
            this.maps.empty().append(this.choices.map((c) => this.card(c)));
        }
        const sizes = choice.sizes.map((s) => `${s.teamMode} ${s.text}`).join();
        if (this.drawn.sizes !== sizes) {
            this.drawn.sizes = sizes;
            this.sizes.empty().append(
                choice.sizes.map(({ teamMode, text }) =>
                    this.word(text, "<button type=\"button\" role=\"radio\"></button>").attr("data-team", teamMode)
                ),
            );
        }
        const mark = (all: JQuery<HTMLElement>, on: string) => {
            all.each((_i, e) => {
                const mine = $(e).is(on);
                $(e).toggleClass("on", mine).attr({ "aria-checked": String(mine), tabindex: mine ? 0 : -1 });
            });
        };
        mark(this.maps.children(), `[data-map="${choice.map}"]`);
        mark(this.sizes.children(), `[data-team="${size.teamMode}"]`);
        // one map or one size is nothing to ask about
        this.maps.toggleClass("alone", this.choices.length < 2);
        this.sizes.toggleClass("alone", this.choices.every((c) => c.sizes.length < 2));
        this.what.empty().append(this.word(size.text, "<span></span>"), document.createTextNode(` · ${choice.name}`));
    }

    /** "Solo" in their language, and in the next one when they change it (localizeIndex) */
    private word(size: string, tag: string) {
        const key = `index-${size}`;
        return $(tag).attr("data-l10n", key).text(this.localization.translate(key) || size);
    }

    private card(choice: MapChoice) {
        const card = $("<button type=\"button\" role=\"radio\" class=\"map-card\"></button>").attr(
            "data-map",
            choice.map,
        );
        const picture = $("<span class=\"map-card-picture\"></span>");
        if (choice.picture) picture.css("background-image", `url(${choice.picture})`);
        else {
            picture.addClass("map-card-sign").addClass(choice.css ?? "");
            if (choice.icon) picture.css("background-image", `url(${choice.icon})`);
        }
        return card.append(picture, $("<span class=\"map-card-name\"></span>").text(choice.name));
    }
}
