import $ from "jquery";
import loadout, { type Item } from "../../../shared/utils/loadout.ts";
import type { Account } from "../account.ts";
import { helpers } from "../helpers.ts";
import { offline } from "../offline.ts";
import { proxy } from "../proxy.ts";
import { SDK } from "../sdk/sdk.ts";
import type { AccountWindow } from "./accountWindow.ts";
import type { LoadoutMenu } from "./loadoutMenu.ts";
import type { Localization } from "./localization.ts";
import type { MenuModal } from "./menuModal.ts";

//
// The block with the player's name in the corner of the start screen, and the buttons
// around it. Everything about the account itself is in accountWindow.ts.
//

export class ProfileUi {
    constructor(
        public account: Account,
        public localization: Localization,
        public loadoutMenu: LoadoutMenu,
        public accountWindow: AccountWindow,
        public errorModal: MenuModal,
    ) {
        account.addEventListener("error", this.onError.bind(this));
        account.addEventListener("login", this.onLogin.bind(this));
        account.addEventListener("loadout", this.onLoadoutUpdated.bind(this));
        account.addEventListener("items", this.onItemsUpdated.bind(this));
        account.addEventListener("request", this.render.bind(this));
        this.initUi();
        this.render();
    }

    initUi() {
        // Leaderboard
        $(".account-leaderboard-link").on("click", (_e) => {
            window.open("/stats", "_blank");
            return false;
        });
        $(".account-stats-link").on("click", () => {
            this.waitOnLogin(() => {
                if (offline) {
                    this.accountWindow.show();
                } else if (!this.account.loggedIn) {
                    this.accountWindow.show({ reason: this.localization.translate("account-reason-stats") });
                } else if (this.account.profile.usernameSet) {
                    const slug = this.account.profile.slug || "";
                    window.open(`/stats/?slug=${slug}`, "_blank");
                } else {
                    this.accountWindow.show({ view: "name" });
                }
            });
            return false;
        });
        $(".account-loadout-link, #btn-customize").on("click", () => {
            this.loadoutMenu.show();
            return false;
        });
        $(".account-details-user").on("click", () => {
            this.waitOnLogin(() => this.accountWindow.show());
            return false;
        });

        const loginSupported = offline || (!SDK.isAnySDK && proxy.anyLoginSupported());

        $(".account-block").toggle(loginSupported);
    }

    onError(type: string, data?: string) {
        const typeText = {
            server_error: "Operation failed, please try again later.",
            facebook_account_in_use: "Failed linking Facebook account.<br/>Account already in use!",
            google_account_in_use: "Failed linking Google account.<br/>Account already in use!",
            twitch_account_in_use: "Failed linking Twitch account.<br/>Account already in use!",
            discord_account_in_use: "Failed linking Discord account.<br/>Account already in use!",
            account_banned: `Account banned: ${data}`,
            login_failed: "Login failed.",
        };
        const text = typeText[type as keyof typeof typeText];
        if (text) {
            this.errorModal.selector.find(".modal-body-text").html(text);
            this.errorModal.show();
        }
    }

    onLogin() {
        // (whoever comes in through Google or Discord chooses a name first)
        if (!this.account.profile.usernameSet) this.accountWindow.show({ view: "name" });
    }

    onLoadoutUpdated() {
        this.updateUserIcon();
    }

    onItemsUpdated(items: Array<Item>) {
        const news = items.some((item) => item.status < loadout.ItemStatus.Ackd);
        $("#loadout-alert-main").css({
            display: news ? "block" : "none",
        });
    }

    waitOnLogin(cb: () => void) {
        if (this.account.loggingIn && !this.account.loggedIn) {
            const runOnce = () => {
                cb();
                this.account.removeEventListener("requestsComplete", runOnce);
            };
            this.account.addEventListener("requestsComplete", runOnce);
        } else {
            cb();
        }
    }

    updateUserIcon() {
        $(".account-details-user .account-avatar").css(
            "background-image",
            `url(${helpers.getPlayerPicture(this.account.loadout)})`,
        );
    }

    render() {
        // Loading icon
        const loading = this.account.requestsInFlight > 0;
        $(".account-loading").css("opacity", loading ? 1 : 0);

        let usernameText = helpers.htmlEscape(
            this.account.profile.username || this.localization.translate("lobby-you"),
        );
        if (!this.account.loggedIn) {
            usernameText = this.account.loggingIn
                ? `${this.localization.translate("index-logging-in")}...`
                : this.localization.translate("index-log-in-desc");
        }
        $("#account-player-name").html(usernameText);
        $("#account-player-name").css(
            "display",
            this.account.loggedIn ? "block" : "none",
        );
        $("#account-login").css("display", this.account.loggedIn ? "none" : "block");
        this.updateUserIcon();
    }
}
