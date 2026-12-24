import $ from "jquery";
import { rarityOf } from "../../../shared/utils/market.ts";
import type { Account } from "../account.ts";
import type { ConfigManager } from "../config.ts";
import { helpers } from "../helpers.ts";
import type { MoveName } from "../people/hero.ts";
import { itemName, rarityColor, rarityName } from "../ui/itemCard.ts";
import type { LoadoutMenu } from "../ui/loadoutMenu.ts";
import type { Localization } from "../ui/localization.ts";
import type { LoadoutDisplay } from "../ui/opponentDisplay.ts";
import { frameFor, TALL } from "./framing.ts";
import { LobbyStage } from "./stage.ts";
import { turnByDragging } from "./turning.ts";

//
// The start screen with your character in the middle (css/lobby.css): the page around the scene.
// Where a browser cannot draw the scene, a picture of it stays, with a portrait of the character
// (the class "lobby-flat"), and the Loadout shows them from above as in a match.
//

/** what they do when somebody pokes them, in this order */
const POKED: MoveName[] = ["wave", "cheer", "dance", "hop", "stretch"];

export class Lobby {
    /** the start screen is the clearing */
    on = false;
    private poked = 0;
    private shownName: string | undefined;
    private shownSkin = "";
    private live = false;
    /** this browser cannot draw the clearing: there is a picture of it */
    flat = false;

    constructor(
        private readonly display: LoadoutDisplay,
        private readonly loadoutMenu: LoadoutMenu,
        private readonly account: Account,
        private readonly config: ConfigManager,
        private readonly localization: Localization,
    ) {
        const spot = document.getElementById("lobby-spot");
        if (spot) {
            turnByDragging(
                spot,
                (dx, done) => this.display.initialized && this.display.turn(dx, done),
                () => this.play(POKED[this.poked++ % POKED.length]),
            );
        }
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
        const flat = on && !LobbyStage.possible;
        if (on !== this.on || flat !== this.flat) {
            this.on = on;
            this.flat = flat;
            this.shownSkin = "";
            document.body.classList.toggle("lobby", on);
            document.body.classList.toggle("lobby-flat", flat);
            // (the scene behind the Loadout is another one then)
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

    /** they do something, if they are there */
    play(move: MoveName) {
        this.display.stage?.avatar.hero.play(move);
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
        $("#lobby-portrait").css("background-image", this.flat ? `url(${helpers.getSvgFromGameType(outfit)})` : "");
    }

    /** the picture that is there before the scene lives, just where the scene will be */
    private placeStill() {
        if (!this.on) return;
        const box = document.getElementById("lobby-spot")?.getBoundingClientRect();
        if (!box || box.height < 20) return;
        const frame = frameFor(window.innerWidth, window.innerHeight, {
            x: box.left + box.width / 2,
            y: box.bottom,
            unit: box.height / TALL,
        });
        const { style } = document.body;
        style.setProperty("--scene-x", `${frame.left}px`);
        style.setProperty("--scene-y", `${frame.top}px`);
        style.setProperty("--scene-w", `${frame.width}px`);
        style.setProperty("--scene-h", `${frame.height}px`);
    }
}
