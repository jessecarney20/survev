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

//
// The start screen with your character in the middle (css/lobby.css): the page around the scene.
// Where the scene cannot be shown the start screen looks as it always did.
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

    constructor(
        private readonly display: LoadoutDisplay,
        private readonly loadoutMenu: LoadoutMenu,
        private readonly account: Account,
        private readonly config: ConfigManager,
        private readonly localization: Localization,
    ) {
        this.listen();
        $("#lobby-skin").on("click", () => this.loadoutMenu.show("outfit"));
        $(".account-details-button-quests").on("click", () => {
            const shown = $("#start-main").toggleClass("quests").hasClass("quests");
            $("#lobby-spot").toggle(!shown);
        });
        window.addEventListener("resize", () => this.placeStill());
    }

    /** in every frame that the start screen is there */
    update() {
        const on = document.body.classList.contains("theme-holiday") && LobbyStage.possible;
        if (on !== this.on) {
            this.on = on;
            document.body.classList.toggle("lobby", on);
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
    }

    /** dragging turns them, and a poke makes them do something */
    private listen() {
        const spot = document.getElementById("lobby-spot");
        if (!spot) return;
        let last: number | null = null;
        let way = 0;
        spot.addEventListener("pointerdown", (e) => {
            if (e.target !== spot || !this.display.initialized) return;
            last = e.clientX;
            way = 0;
            spot.setPointerCapture(e.pointerId);
            spot.classList.add("held");
        });
        spot.addEventListener("pointermove", (e) => {
            if (last === null) return;
            way += Math.abs(e.clientX - last);
            if (way > 5) this.display.turn(e.clientX - last);
            last = e.clientX;
        });
        const end = (poke: boolean) => {
            if (last === null) return;
            last = null;
            spot.classList.remove("held");
            if (way > 5) this.display.turn(0, true);
            else if (poke) this.play(POKED[this.poked++ % POKED.length]);
        };
        spot.addEventListener("pointerup", () => end(true));
        spot.addEventListener("pointercancel", () => end(false));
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
