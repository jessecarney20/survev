import $ from "jquery";
import { PassDefs } from "../../../shared/defs/gameObjects/passDefs.ts";
import { rarityOf } from "../../../shared/utils/market.ts";
import type { Account } from "../account.ts";
import { itemName, itemPicture, rarityColor } from "./itemCard.ts";
import type { Localization } from "./localization.ts";
import { coinsPicture } from "./passScreen.ts";
import { comingUp, prizeState, readyPrizes } from "./passView.ts";
import { QuestList } from "./questList.ts";
import { XpMeter } from "./xpMeter.ts";

//
// The battle pass on the start screen: the level, what comes next, and the day's quests.
//

/** the picture show stands under the card or the news, however high they are, if there is room */
function makeRoom() {
    const column = document.getElementById("right-column");
    const pictures = document.getElementById("ad-block-left");
    if (!column || !pictures || typeof ResizeObserver === "undefined") return;
    const measure = () => {
        const { offsetHeight: high } = column;
        document.body.style.setProperty("--column-high", `${high}px`);
        // (from the top to the column, the pictures, and the buttons in the corner)
        document.body.classList.toggle("crowded", 98 + high + 14 + 188 > window.innerHeight - 104);
    };
    new ResizeObserver(measure).observe(column);
    window.addEventListener("resize", measure);
}

export class PassCard {
    private readonly meter: XpMeter;

    constructor(
        private readonly account: Account,
        private readonly localization: Localization,
        open: () => void,
        signIn: () => void,
    ) {
        this.meter = new XpMeter(localization);
        $("#pass-card-meter").append(this.meter.elem);
        new QuestList($("#pass-card-quests"), account, localization);
        account.addEventListener("pass", () => this.render());
        account.addEventListener("items", () => this.render());
        $("#pass-card-head, #pass-card-meter, #pass-card-next, .account-details-button-pass").on("click", open);
        $("#pass-card-go").on("click", () => account.loggedIn ? open() : signIn());
        // (the owner can do without a pass)
        if (!PassDefs[PASS_TYPE]) $(".pass-only").hide();
        makeRoom();
    }

    /** (also when the language has changed) */
    render() {
        const { account, localization: { translate } } = this;
        const t = translate.bind(this.localization);
        const { season: now, loggedIn } = account;
        const { type } = now;
        if (!PassDefs[type]) return;
        const ready = readyPrizes(now);
        $("#pass-card-name").text(t(type));
        this.meter.show(type, now.xp);
        const next = [...ready.slice(-3), ...comingUp(now, 3).filter((prize) => !ready.includes(prize))].slice(0, 3);
        $("#pass-card-next").empty().append(next.map((prize) =>
            $("<div/>", {
                class: `pass-next pass-next-${prize.track}`,
                "data-state": prizeState(prize, now),
                title: prize.item ? itemName(this.localization, prize.item) : "",
            })
                .css("--rarity", prize.item ? rarityColor(rarityOf(prize.item)) : "#ffd86b")
                .append(
                    prize.item ? itemPicture(prize.item) : coinsPicture(prize.coins ?? 0),
                    $("<small/>", { text: t("pass-level").replace("{0}", String(prize.level)) }),
                )
        ));
        $("#pass-card").toggleClass("pass-card-guest", !loggedIn);
        $("#pass-card-go")
            .toggleClass("main", ready.length > 0 || !loggedIn)
            .text(
                !loggedIn
                    ? t("pass-guest-go")
                    : ready.length === 0
                    ? t("pass-open")
                    : t(ready.length === 1 ? "pass-claim-one" : "pass-claim-many").replace("{0}", String(ready.length)),
            );
        $(".js-pass-alert").toggle(ready.length > 0);
    }
}
