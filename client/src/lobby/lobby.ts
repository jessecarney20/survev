import $ from "jquery";
import { rarityOf } from "../../../shared/utils/market.ts";
import type { Account } from "../account.ts";
import type { ConfigManager } from "../config.ts";
import { helpers } from "../helpers.ts";
import { itemName, rarityColor, rarityName } from "../ui/itemCard.ts";
import type { LoadoutMenu } from "../ui/loadoutMenu.ts";
import type { Localization } from "../ui/localization.ts";
import type { LoadoutDisplay } from "../ui/opponentDisplay.ts";
import { frameFor, inBox } from "./framing.ts";

//
// The start screen with your character in the middle (css/lobby.css): the page around the scene.
//

/** what they do when somebody pokes them, in this order */
const POKED = ["say", "swing", "spin", "say", "swing", "cheer", "say", "swing", "dance"] as const;

export class Lobby {
    /** the start screen is the camp */
    on = false;
    private poked = 0;
    private said = 0;
    private quiet: ReturnType<typeof setTimeout> | undefined;
    private shownName: string | undefined;
    private shownSkin = "";
    private live = false;

    constructor(
        private readonly display: LoadoutDisplay,
        private readonly loadoutMenu: LoadoutMenu,
        private readonly account: Account,
        private readonly config: ConfigManager,
        private readonly localization: Localization,
    ) {
        $("#lobby-spot").on("click", (e) => {
            if (e.target === e.currentTarget) this.poke();
        });
        $("#lobby-skin").on("click", () => this.loadoutMenu.show("outfit"));
        // (phones: what is new, in place of the character)
        $(".account-details-button-news, #news-close").on("click", () => {
            const shown = $("#start-main").toggleClass("news").hasClass("news");
            $("#lobby-spot").toggle(!shown);
        });
        window.addEventListener("resize", () => this.placeStill());
    }

    /** in every frame that the start screen is there */
    update() {
        const on = document.body.classList.contains("theme-holiday");
        if (on !== this.on) {
            this.on = on;
            this.shownSkin = "";
            document.body.classList.toggle("lobby", on);
            // (what is behind the Loadout is something else then)
            if (this.display.initialized) this.display.free();
            this.live = false;
            this.placeStill();
        }
        if (!on) return;
        const { stage } = this.display;
        const live = !!stage && stage.scene.shown > 0.02;
        if (live !== this.live) {
            this.live = live;
            document.body.classList.toggle("lobby-live", live);
            if (!live) this.placeStill();
        }
        this.showPlate();
    }

    /** somebody has clicked on them */
    private poke() {
        const { stage } = this.display;
        if (!stage || stage.moves.busy) return;
        const what = POKED[this.poked++ % POKED.length];
        if (what === "swing") this.display.swing();
        else if (what === "say") this.say();
        else stage.play(what);
    }

    /** one of the emotes that they take along into a match */
    private say() {
        const emotes = this.display.loadout.emotes.slice(0, 4).filter((emote) => helpers.getSvgFromGameType(emote));
        this.display.stage?.play("hop");
        if (!emotes.length) return;
        const emote = emotes[this.said++ % emotes.length];
        $("#lobby-bubble i").css("background-image", `url(${helpers.getSvgFromGameType(emote)})`);
        $("#lobby-bubble").addClass("on");
        clearTimeout(this.quiet);
        this.quiet = setTimeout(() => $("#lobby-bubble").removeClass("on"), 1900);
    }

    /** who stands there, and in what */
    private showPlate() {
        const name = this.account.loggedIn
            ? this.account.profile.username
            : helpers.sanitizeNameInput(String($("#player-name-input-solo").val() ?? ""))
                || this.config.get("playerName")
                || "";
        if (name !== this.shownName) {
            this.shownName = name;
            $("#lobby-name").text(name || this.localization.translate("lobby-you"));
        }
        const { outfit } = this.display.initialized ? this.display.loadout : this.account.loadout;
        if (outfit === this.shownSkin) return;
        this.shownSkin = outfit;
        const rarity = rarityOf(outfit);
        $("#lobby-skin").css("--rarity", rarityColor(rarity));
        $("#lobby-skin-name").text(itemName(this.localization, outfit));
        $("#lobby-skin-rarity").text(rarityName(this.localization, outfit)).toggle(rarity > 0);
    }

    /** the picture that is there before the scene lives, just where the scene will be */
    private placeStill() {
        if (!this.on) return;
        const box = document.getElementById("lobby-spot")?.getBoundingClientRect();
        if (!box || box.height < 20) return;
        const frame = frameFor(window.innerWidth, window.innerHeight, inBox(box));
        const { style } = document.body;
        style.setProperty("--scene-x", `${frame.left}px`);
        style.setProperty("--scene-y", `${frame.top}px`);
        style.setProperty("--scene-w", `${frame.width}px`);
        style.setProperty("--scene-h", `${frame.height}px`);
    }
}
