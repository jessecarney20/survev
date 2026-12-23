import $ from "jquery";
import type { AuraDef } from "../../../shared/defs/gameObjects/auraDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { RewardState } from "../../../shared/net/auraMsg.ts";
import { auraRank, AuraRanks, PayKinds } from "../../../shared/utils/aura.ts";
import { helpers } from "../helpers.ts";
import { wallet } from "../wallet.ts";
import type { Localization } from "./localization.ts";
import { XpMeter } from "./xpMeter.ts";

//
// What the match paid, on the results screen: the coins and what they are for, the aura and how
// far it is to the next one, and the XP for the battle pass.
//

const NOTES: Record<RewardState, string> = {
    [RewardState.Saved]: "",
    [RewardState.Guest]: "rewards-guest",
    [RewardState.Owner]: "rewards-owner",
    [RewardState.None]: "rewards-none",
};

export const auraName = (item: string) => (GameObjectDefs.typeToDef(item) as AuraDef).name;
export const thousands = (n: number) => Math.round(n).toLocaleString("en-US");

export class Rewards {
    /** (main.ts: opens the account window, once they are back on the start screen) */
    static onKeep = () => {};

    private elem: JQuery | undefined;
    private frame = 0;
    private stop: (() => void) | undefined;

    constructor(
        private readonly localization: Localization,
        /** another level of the battle pass */
        private readonly onLevel: () => void,
    ) {}

    private t(key: string, ...sub: string[]) {
        let text = this.localization.translate(key);
        sub.forEach((s, i) => text = text.replace(`{${i}}`, s));
        return text;
    }

    /** The strip, to go between the results and the buttons; it begins to count after `delay` ms. */
    make(delay: number, leave: () => void): JQuery | undefined {
        this.clear();
        const { paid } = wallet;
        if (!paid) return;
        const { before } = paid;
        const nothing = paid.state === RewardState.Owner;

        const elem = $("<div/>", { id: "ui-rewards" });
        const coins = $("<b/>", { text: "+0" });
        const parts = PayKinds.filter((kind) => paid.pay[kind] > 0)
            .map((kind) => `${this.t(`rewards-${kind}`)}\u00a0${paid.pay[kind]}`);
        const coinsLine = $("<small/>", { text: parts.join(" · ") || this.t("rewards-too-short") });
        elem.append(
            $("<div/>", { class: "rewards-part" })
                .append($("<img/>", { src: "img/gui/coin.svg", alt: "", class: "rewards-coin" }))
                .append(
                    $("<div/>").append($("<div/>", { class: "rewards-sum" }).append(coins, this.t("rewards-coins")))
                        .append(coinsLine),
                ),
        );

        const badge = $("<div/>", { class: "rewards-aura" });
        const aura = $("<b/>", { text: "+0" });
        const bar = $("<i/>");
        const auraLine = $("<small/>");
        elem.append(
            $("<div/>", { class: "rewards-part rewards-part-aura" })
                .append(badge)
                .append(
                    $("<div/>").append($("<div/>", { class: "rewards-sum" }).append(aura, this.t("aura-word")))
                        .append($("<div/>", { class: "rewards-bar" }).append(bar))
                        .append(auraLine),
                ),
        );
        const xp = nothing || !PASS_TYPE ? 0 : paid.xp;
        const meter = xp > 0 ? new XpMeter(this.localization, this.onLevel) : undefined;
        if (meter) {
            meter.show(PASS_TYPE, before.xp);
            elem.append(
                meter.elem.addClass("rewards-part rewards-pass").prepend(
                    $("<div/>", { class: "rewards-sum" }).append($("<b/>", { text: `+${thousands(xp)}` }), "XP"),
                ),
            );
        }
        const note = $("<div/>", { class: "rewards-note" });
        const noteKey = NOTES[paid.state];
        if (noteKey) note.text(this.t(noteKey));
        if (paid.state === RewardState.Guest) {
            note.addClass("rewards-note-link").on("click", () => {
                Rewards.onKeep();
                leave();
            });
        }
        if (noteKey) elem.append(note);
        if (nothing) elem.addClass("rewards-off");

        const from = before.aura;
        const to = nothing ? from : Math.max(0, from + paid.aura);
        const firstRank = auraRank(from).rank;
        let rank = -1;
        const show = (k: number) => {
            const at = from + (to - from) * k;
            coins.text(`+${thousands(paid.coins * k)}`);
            aura.text(paid.aura < 0 ? `−${thousands(-paid.aura * k)}` : `+${thousands(paid.aura * k)}`);
            const now = auraRank(at);
            bar.css("width", `${now.progress * 100}%`);
            if (now.rank !== rank) {
                // it is really somebody's new aura, not just the first look at the old one
                if (rank >= 0 && now.rank > firstRank) elem.addClass("rewards-new-rank");
                rank = now.rank;
                badge.css("background-image", `url(${helpers.getSvgFromGameType(AuraRanks[rank].item)})`);
            }
            const name = auraName(AuraRanks[rank].item);
            if (elem.hasClass("rewards-new-rank")) auraLine.text(this.t("rewards-new-rank", name));
            else if (now.next) {
                auraLine.text(
                    this.t("rewards-next", name, thousands(now.next.from - at), auraName(now.next.item)),
                );
            } else auraLine.text(name);
        };
        show(0);
        const start = performance.now() + delay;
        let counted = false;
        const run = () => {
            const k = Math.min(1, Math.max(0, (performance.now() - start) / 1400));
            show(1 - (1 - k) ** 3);
            if (k > 0 && !counted) {
                counted = true;
                meter?.show(PASS_TYPE, Math.max(before.xp + xp, wallet.xp));
            }
            if (k < 1) this.frame = requestAnimationFrame(run);
        };
        this.frame = requestAnimationFrame(run);

        // when the account has it: fewer coins came in than the match was worth, as it was a long day
        this.stop = wallet.onChange(() => {
            const came = wallet.now.coins - before.coins;
            if (paid.state === RewardState.Saved && came > 0 && came < paid.coins) {
                note.text(this.t("rewards-tired", thousands(came))).appendTo(elem);
            }
            // (quests that this match finished bring some more)
            if (counted && wallet.xp > before.xp + xp) meter?.show(PASS_TYPE, wallet.xp);
        });
        this.elem = elem;
        return elem;
    }

    clear() {
        cancelAnimationFrame(this.frame);
        this.stop?.();
        this.stop = undefined;
        this.elem?.remove();
        this.elem = undefined;
    }
}
