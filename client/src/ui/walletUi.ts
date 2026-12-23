import $ from "jquery";
import { auraRank, AuraRanks } from "../../../shared/utils/aura.ts";
import { helpers } from "../helpers.ts";
import { wallet } from "../wallet.ts";
import type { Localization } from "./localization.ts";
import { auraName, thousands } from "./rewards.ts";

//
// Coins and aura on the start screen.
//

export class WalletUi {
    private readonly coins = $(".js-wallet-coins");
    private readonly aura = $(".js-wallet-aura");
    private shownCoins = 0;
    private frame = 0;

    constructor(
        private readonly localization: Localization,
        actions: { coins: () => void; aura: () => void },
    ) {
        this.coins.on("click", actions.coins);
        this.aura.on("click", actions.aura);
        wallet.onChange(() => this.render());
        this.render();
    }

    render() {
        // (somebody without an account sees what waits for them)
        const coins = wallet.mine ? wallet.now.coins : wallet.waitingCoins;
        const aura = wallet.mine ? wallet.now.aura : wallet.waitingAura;
        this.count(coins);
        const { rank, progress, next } = auraRank(aura);
        const { item } = AuraRanks[rank];
        this.aura.find(".wallet-aura-image").css("background-image", `url(${helpers.getSvgFromGameType(item)})`);
        this.aura.find(".wallet-aura-name").text(auraName(item));
        this.aura.find(".wallet-aura-bar i").css("width", `${progress * 100}%`);
        const title = next
            ? this.localization.translate("wallet-aura-next")
                .replace("{0}", thousands(aura))
                .replace("{1}", thousands(next.from - aura))
                .replace("{2}", auraName(next.item))
            : `${thousands(aura)} ${this.localization.translate("aura-word")}`;
        this.aura.attr("title", title);
        this.coins.toggleClass("wallet-waiting", !wallet.mine && coins > 0);
        // (something of theirs was sold)
        $(".js-market-alert").toggle(wallet.sold > 0);
        this.coins.attr(
            "title",
            this.localization.translate(wallet.mine || !coins ? "wallet-coins" : "wallet-coins-waiting"),
        );
    }

    /** the number runs to where it has to be */
    private count(to: number) {
        cancelAnimationFrame(this.frame);
        const from = this.shownCoins;
        const start = performance.now();
        const step = () => {
            const k = Math.min(1, (performance.now() - start) / 900);
            this.shownCoins = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
            this.coins.find("b").text(thousands(this.shownCoins));
            if (k < 1) this.frame = requestAnimationFrame(step);
        };
        step();
    }
}
