import $ from "jquery";
import { PassDefs, PassOnly } from "../../../shared/defs/gameObjects/passDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import type { PassOffer } from "../../../shared/types/user.ts";
import type { LoadoutItemDef } from "../../../shared/utils/loadout.ts";
import { rarityOf } from "../../../shared/utils/market.ts";
import { type ClaimedPrize, type PassPrize, passUtil } from "../../../shared/utils/passUtil.ts";
import type { Account } from "../account.ts";
import type { AudioManager } from "../audioManager.ts";
import { helpers } from "../helpers.ts";
import { turnByDragging } from "../lobby/turning.ts";
import type { MoveName } from "../people/hero.ts";
import { wallet } from "../wallet.ts";
import { coins, itemKind, itemName, itemPicture, rarityColor, rarityName, slotOf } from "./itemCard.ts";
import type { Localization } from "./localization.ts";
import { MenuModal } from "./menuModal.ts";
import type { LoadoutDisplay } from "./opponentDisplay.ts";
import { contents, firstLook, neighbour, priceText, type PrizeState, prizeState, readyPrizes } from "./passView.ts";
import { QuestList } from "./questList.ts";
import { thousands } from "./rewards.ts";
import { XpMeter } from "./xpMeter.ts";

//
// The battle pass (css/pass.css): your character in the clearing tries on whatever you choose
// from the two rows of rewards. The rules are in shared/utils/passUtil.ts, and the server has
// the last word about all of it.
//

const GOLD = "#ffd86b";

/** coins as a picture, beside the pictures of items */
export function coinsPicture(amount: number) {
    return $("<div/>", { class: "item-picture item-picture-coins" })
        .css("--rarity", GOLD)
        .append($("<i/>"), $("<b/>", { text: thousands(amount) }));
}

export class PassScreen {
    /** (main.ts) */
    display: LoadoutDisplay | null = null;
    active = false;

    private readonly root = $("#modal-pass");
    private readonly modal = new MenuModal(this.root);
    private readonly bubble = $("#pass-bubble");
    private readonly track = $("#pass-track");
    private readonly levels = $("#pass-levels");
    private readonly panel = $("#pass-prize");
    private readonly over = $("#pass-over");
    private readonly meter: XpMeter;
    private readonly tiles = new Map<string, JQuery>();
    private built = "";
    private prize!: PassPrize;
    /** what the character has on */
    private dressed: PassPrize | undefined;
    /** (what the profile has not told yet) */
    private readonly fresh = new Set<string>();
    private busy = false;
    private failed = false;

    constructor(
        private readonly account: Account,
        private readonly localization: Localization,
        private readonly audioManager: AudioManager,
        /** opens the account window, with a line that says why */
        private readonly signIn: (reason: string) => void,
    ) {
        this.meter = new XpMeter(localization, () => this.ring("pass_level_01"));
        $("#pass-meter").append(this.meter.elem);
        new QuestList($("#pass-quests"), account, localization);

        account.addEventListener("pass", () => this.render());
        account.addEventListener("items", () => this.render());
        // (somebody else has dressed them)
        account.addEventListener("loadout", () => this.dressed = undefined);
        wallet.onChange(() => this.renderCoins());

        const onKey = (e: JQuery.KeyDownEvent) => this.onKey(e);
        this.modal.onShow(() => {
            this.active = true;
            $(document).on("keydown", onKey);
            $("#start-bottom-right, #start-main").fadeOut(200);
        });
        this.modal.onHide(() => {
            this.active = false;
            $(document).off("keydown", onKey);
            this.closeOver();
            this.meter.stop();
            this.dressed = undefined;
            this.display?.setView("outfit");
            if (this.display?.initialized) this.display.setLoadout(account.loadout, true);
            $("#start-bottom-right, #start-main").fadeIn(200);
        });
        $("#pass-get").on("click", () => this.buy());
        this.listenToTrack();
        const spot = document.getElementById("pass-spot");
        if (spot) {
            turnByDragging(
                spot,
                (dx, done) => this.display?.initialized && this.display.turn(dx, done),
                () => this.play("cheer"),
            );
        }
    }

    /** whether there are ads here that the pass takes away */
    sparesAds = () => false;

    private t(key: string, ...sub: Array<string | number>) {
        let text = this.localization.translate(key);
        sub.forEach((s, i) => text = text.replace(`{${i}}`, String(s)));
        return text;
    }

    private get now() {
        return this.account.season;
    }

    private play(move: MoveName) {
        this.display?.stage?.avatar.hero.play(move);
    }

    private ring(sound: string) {
        if (this.active) this.audioManager.playSound(sound, { channel: "ui" });
    }

    show() {
        const { now } = this;
        // (the owner can do without a pass)
        if (this.active || !PassDefs[now.type]) return;
        this.build(now.type);
        this.prize = firstLook(now);
        this.failed = false;
        this.modal.show(true);
        this.render();
        this.scrollTo(this.prize, "instant");
        if (this.account.loggedIn) void this.account.getPass(true);
    }

    hide() {
        this.modal.hide();
    }

    /** in every frame: the character puts on what was chosen, as soon as it is there */
    update() {
        const { display, prize, dressed } = this;
        if (!this.active || !display?.initialized || dressed?.key === prize.key) return;
        this.dressed = prize;
        const slot = prize.item ? slotOf(prize.item) : undefined;
        display.setView(slot === "melee" || slot === "heal" || slot === "boost" ? slot : "outfit");
        display.setLoadout(slot ? { ...this.account.loadout, [slot]: prize.item } : this.account.loadout);
        if (!slot && dressed) this.play(prize.item ? "wave" : "cheer");
    }

    //
    // The two rows
    //

    private nameOf({ item, coins = 0 }: PassPrize) {
        return item ? itemName(this.localization, item) : this.t("pass-coins", thousands(coins));
    }

    private build(type: string) {
        if (this.built === type) return;
        this.built = type;
        this.tiles.clear();
        this.levels.empty().append(
            $("<div/>", { class: "pass-line" })
                .css("--levels", String(passUtil.getPassMaxLevel(type)))
                .append($("<i/>")),
            $("<span/>", { class: "pass-label pass-label-paid", text: this.t("pass-paid") }),
            $("<span/>", { class: "pass-label pass-label-free", text: this.t("pass-free") }),
        );
        for (let level = 1; level <= passUtil.getPassMaxLevel(type); level++) {
            this.levels.append(
                $("<span/>", { class: "pass-node", text: level }).css("grid-column", String(level + 1)),
            );
        }
        for (const prize of passUtil.prizes(type)) {
            const tile = $("<button/>", { type: "button", class: `pass-tile pass-tile-${prize.track}` })
                .css({
                    "grid-column": String(prize.level + 1),
                    "--rarity": prize.item ? rarityColor(rarityOf(prize.item)) : GOLD,
                })
                .append(prize.item ? itemPicture(prize.item) : coinsPicture(prize.coins ?? 0), $("<em/>"))
                .on("click", () => this.select(prize));
            this.tiles.set(prize.key, tile);
            this.levels.append(tile);
        }
        $("#pass-name").text(this.t(type));
    }

    private select(prize: PassPrize) {
        this.prize = prize;
        this.failed = false;
        this.render();
    }

    private scrollTo({ level }: PassPrize, behavior: ScrollBehavior) {
        const track = this.track[0];
        const node = this.levels.find<HTMLElement>(".pass-node")[level - 1];
        if (node) track.scrollTo({ left: node.offsetLeft - track.clientWidth * 0.4, behavior });
    }

    /** the wheel, the mouse and the arrows move the rows; fingers can do it anyway */
    private listenToTrack() {
        const track = this.track[0];
        if (!track) return;
        track.addEventListener("wheel", (e) => {
            if (Math.abs(e.deltaY) <= Math.abs(e.deltaX)) return;
            e.preventDefault();
            track.scrollLeft += e.deltaY;
        }, { passive: false });

        let last: number | null = null;
        let way = 0;
        track.addEventListener("pointerdown", (e) => {
            if (e.pointerType !== "mouse") return;
            last = e.clientX;
            way = 0;
        });
        window.addEventListener("pointermove", (e) => {
            if (last === null) return;
            way += Math.abs(e.clientX - last);
            if (way > 5) track.scrollLeft -= e.clientX - last;
            last = e.clientX;
        });
        window.addEventListener("pointerup", () => last = null);
        // (the click that ends a drag is not one)
        track.addEventListener("click", (e) => {
            if (way > 5) e.stopPropagation();
            way = 0;
        }, true);

        const arrows = this.root.find(".pass-arrow").on("click", (e) => {
            const way = $(e.currentTarget).hasClass("pass-arrow-left") ? -1 : 1;
            track.scrollBy({ left: way * track.clientWidth * 0.7, behavior: "smooth" });
        });
        const ends = () => {
            const end = track.scrollWidth - track.clientWidth;
            arrows.filter(".pass-arrow-left").toggleClass("off", track.scrollLeft < 4);
            arrows.filter(".pass-arrow-right").toggleClass("off", track.scrollLeft > end - 4);
        };
        track.addEventListener("scroll", ends, { passive: true });
        new ResizeObserver(ends).observe(track);
    }

    private onKey(e: JQuery.KeyDownEvent) {
        if (e.key === "Escape") {
            if (this.over.hasClass("on")) this.closeOver();
            else this.hide();
            return;
        }
        if (this.over.hasClass("on")) return;
        const way = ({ ArrowLeft: "left", ArrowRight: "right", ArrowUp: "up", ArrowDown: "down" } as const)[
            e.key as "ArrowLeft"
        ];
        if (!way) return;
        e.preventDefault();
        const next = neighbour(this.now.type, this.prize, way);
        if (next.key === this.prize.key) return;
        this.select(next);
        this.tiles.get(next.key)?.trigger("focus");
        this.scrollTo(next, "smooth");
    }

    //
    // What is on the screen now
    //

    private render() {
        if (!this.active) return;
        const { now } = this;
        this.build(now.type);
        const last = passUtil.getPassMaxLevel(now.type);
        const { level, xp, nextLevelXp } = passUtil.getPassLevelAndXp(now.type, now.xp);
        this.meter.show(now.type, now.xp);
        // (the line goes from the middle of one number to the middle of the next)
        this.levels.css("--at", String(level - 1 + (level < last ? xp / nextLevelXp : 0)));
        this.levels.find(".pass-node").each((i, node) => {
            $(node).toggleClass("reached", i < level).toggleClass("here", i === level - 1);
        });
        this.root.toggleClass("pass-premium", now.premium);
        for (const prize of passUtil.prizes(now.type)) {
            const state = prizeState(prize, now);
            this.tiles.get(prize.key)
                ?.attr({
                    "data-state": state,
                    title: this.nameOf(prize),
                    "aria-label": `${this.t("pass-level", prize.level)}: ${this.nameOf(prize)}`,
                    "aria-pressed": String(prize.key === this.prize.key),
                })
                .toggleClass("far", prize.level > level)
                .toggleClass("on", prize.key === this.prize.key);
        }
        this.renderPrize();
        this.renderGet();
        this.renderCoins();
    }

    private renderCoins() {
        if (this.active) $("#pass-coins").toggle(wallet.mine).empty().append(coins(wallet.now.coins));
    }

    private renderGet() {
        const { now, account: { offer, loggedIn } } = this;
        const small = now.premium || !loggedIn ? "" : this.priceOf(offer);
        $("#pass-get")
            .prop("disabled", now.premium)
            .empty()
            .append(
                $("<b/>", { text: this.t(now.premium ? "pass-have" : "pass-get") }),
                small ? $("<span/>", { text: small }) : [],
            );
    }

    private priceOf(offer: PassOffer | undefined) {
        if (!offer || offer.how === "none") return this.t("pass-not-for-sale");
        return offer.how === "test" ? this.t("pass-test") : priceText(offer.price, offer.currency);
    }

    private button(text: string, click: () => void, main = false) {
        return $("<button/>", { type: "button", class: `pass-button${main ? " main" : ""}`, text })
            .prop("disabled", this.busy)
            .on("click", click);
    }

    /** all about the reward that was chosen, and what can be done with it */
    private renderPrize() {
        const { prize, now } = this;
        const { item } = prize;
        const state = prizeState(prize, now);
        const def = item ? GameObjectDefs.typeToDef(item) as LoadoutItemDef & { lore?: string } : undefined;
        const slot = item ? slotOf(item) : undefined;
        const color = item ? rarityColor(rarityOf(item)) : GOLD;

        // what cannot be put on is in a bubble above their head
        const inBubble = !slot;
        this.bubble.toggleClass("on", inBubble);
        if (inBubble) {
            this.bubble.empty().append(
                item
                    ? $("<i/>").css("background-image", `url(${helpers.getSvgFromGameType(item)})`)
                    : coins(prize.coins ?? 0),
            );
        }

        const kind = item
            ? `${rarityName(this.localization, item)} · ${itemKind(this.localization, item)}`
            : this.t("pass-kind-coins");
        const lore = item
            ? this.localization.translate(`game-${item}-lore`) || def?.lore || ""
            : this.t("pass-coins-lore");
        const { note, buttons } = this.actions(state);
        this.panel.css("--rarity", color).empty().append(
            $("<div/>", { class: "pass-picture" }).append(
                item ? itemPicture(item) : coinsPicture(prize.coins ?? 0),
            ),
            $("<div/>", { class: "pass-tags" }).append(
                $("<span/>", { text: this.t("pass-level", prize.level) }),
                $("<span/>", { class: `pass-tag-${prize.track}`, text: this.t(`pass-${prize.track}`) }),
                item && PassOnly.has(item)
                    ? $("<span/>", { class: "pass-tag-only", text: this.t("pass-only") })
                    : [],
            ),
            $("<h3/>", { text: this.nameOf(prize) }),
            $("<p/>", { class: "pass-kind", text: kind }),
            lore ? $("<p/>", { class: "pass-lore", text: lore }) : [],
            this.failed ? $("<p/>", { class: "pass-note pass-failed", text: this.t("pass-failed") }) : [],
            note ? $("<p/>", { class: "pass-note", text: note }) : [],
            $("<div/>", { class: "pass-actions" }).append(buttons),
        );
    }

    private actions(state: PrizeState): { note?: string; buttons: JQuery[] } {
        const { prize, now, account } = this;
        const ready = readyPrizes(now);
        const all = (main: boolean, least: number) =>
            ready.length >= least
                ? [this.button(this.t("pass-claim-all", ready.length), () => void this.claim(ready), main)]
                : [];
        if (!account.loggedIn) {
            const go = this.button(this.t("pass-guest-go"), () => this.toSignIn(), true);
            return { note: this.t(state === "ready" ? "pass-guest-ready" : "pass-guest"), buttons: [go] };
        }
        if (state === "ready") {
            const claim = this.button(
                this.t(this.busy ? "pass-busy" : "pass-claim"),
                () => void this.claim([prize]),
                true,
            );
            return { buttons: [claim, ...all(false, 2)] };
        }
        if (state === "taken") {
            const { item } = prize;
            const slot = item && slotOf(item);
            const mine = item && (this.fresh.has(item) || account.items.some((one) => one.type === item));
            if (!slot || !mine) return { note: this.t("pass-taken"), buttons: all(false, 1) };
            if (account.loadout[slot] === item) return { note: this.t("pass-worn"), buttons: all(false, 1) };
            const wear = this.button(this.t("pass-wear"), () => {
                account.setLoadout({ ...account.loadout, [slot]: item });
                this.play("cheer");
                this.render();
            }, true);
            return { buttons: [wear, ...all(false, 1)] };
        }
        const missing = passUtil.xpForLevel(now.type, prize.level) - now.xp;
        if (state === "ahead") return { note: this.t("pass-ahead", thousands(missing)), buttons: all(false, 1) };
        const note = this.t(missing > 0 ? "pass-locked" : "pass-locked-now", prize.level);
        if (account.offer?.how === "none") return { note: this.t("pass-locked-none"), buttons: all(false, 1) };
        return { note, buttons: [this.button(this.t("pass-get"), () => this.buy(), true), ...all(false, 1)] };
    }

    private toSignIn() {
        this.hide();
        this.signIn(this.t("account-reason-pass"));
    }

    private async claim(prizes: PassPrize[]) {
        if (this.busy || prizes.length === 0) return;
        this.busy = true;
        this.failed = false;
        this.renderPrize();
        const got = await this.account.claimPass(prizes.map((prize) => prize.key));
        this.busy = false;
        this.failed = !got;
        for (const { item } of got ?? []) if (item) this.fresh.add(item);
        if (got && got.length > 0) {
            this.ring("pass_claim_01");
            this.display?.stage?.celebrate();
            this.play("cheer");
            if (got.length > 1 || got[0].double) this.showGot(got);
        }
        this.render();
    }

    //
    // What lies over it: what came out, and the offer
    //

    private openOver(title: string, className: string, ...content: JQuery[]) {
        const close = $("<button/>", { type: "button", class: "win-close", "aria-label": this.t("pass-close") })
            .on("click", () => this.closeOver());
        this.over.addClass("on").empty().append(
            $("<div/>", { class: `win ${className}`, role: "dialog", "aria-label": title }).append(
                $("<div/>", { class: "win-head" }).append($("<h2/>", { text: title }), close),
                $("<div/>", { class: "win-body" }).append(content),
            ),
        );
    }

    private closeOver() {
        this.over.removeClass("on").empty();
    }

    private winButton(text: string, click: () => void, main = false) {
        return $("<button/>", { type: "button", class: `market-button${main ? " main" : ""}`, text }).on(
            "click",
            click,
        );
    }

    private card(picture: JQuery, name: string, line: string, color: string) {
        return $("<div/>", { class: "item-card" }).css("--rarity", color).append(
            picture,
            $("<b/>", { text: name }),
            $("<small/>", { class: "item-rarity", text: line }),
        );
    }

    private showGot(got: ClaimedPrize[]) {
        const cards = got.flatMap(({ item }) =>
            item
                ? this.card(
                    itemPicture(item),
                    itemName(this.localization, item),
                    rarityName(this.localization, item),
                    rarityColor(rarityOf(item)),
                )
                : []
        );
        const doubles = got.filter((one) => one.double);
        for (const { double, coins } of doubles) {
            cards.push(
                this.card(
                    itemPicture(double!),
                    itemName(this.localization, double!),
                    this.t("pass-double", thousands(coins)),
                    rarityColor(rarityOf(double!)),
                ),
            );
        }
        const sum = got.reduce((all, one) => all + (one.double ? 0 : one.coins), 0);
        if (sum > 0) cards.push(this.card(coinsPicture(sum), this.t("pass-coins", thousands(sum)), "", GOLD));
        cards.forEach((card, i) => card.addClass("pass-pop").css("animation-delay", `${Math.min(1.4, i * 0.09)}s`));
        this.openOver(
            this.t("pass-got"),
            "pass-got",
            $("<div/>", { class: "item-grid" }).append(cards),
            $("<div/>", { class: "pass-win-end" }).append(
                this.winButton(this.t("pass-nice"), () => this.closeOver(), true),
            ),
        );
    }

    /** what is in it, what it costs, and the button */
    private buy() {
        const { now, account } = this;
        if (now.premium) return;
        if (!account.loggedIn) {
            this.toSignIn();
            return;
        }
        const { offer } = account;
        const how = offer?.how ?? "none";
        const { rewards, coins: money, only } = contents(now.type, "paid");
        const waiting = passUtil.claimable(now.type, { ...now, premium: true }).length - readyPrizes(now).length;
        const levelOf = (item: string) => passUtil.prizes(now.type).find((prize) => prize.item === item)?.level ?? 0;
        const points = [
            this.t("pass-buy-rewards", rewards),
            this.t("pass-buy-only", only.length),
            this.t("pass-buy-coins", thousands(money)),
            waiting > 0 ? this.t("pass-buy-now", waiting) : this.t("pass-buy-any"),
            ...(this.sparesAds() ? [this.t("pass-buy-ads")] : []),
            this.t("pass-buy-once"),
        ];
        const error = $("<p/>", { class: "pass-failed" });
        const go = this.winButton(
            how === "stripe"
                ? this.t("pass-buy-go", this.priceOf(offer))
                : this.t(how === "test" ? "pass-buy-go-test" : "pass-not-for-sale"),
            async () => {
                go.prop("disabled", true);
                error.text("");
                const bought = await account.buyPass();
                if (bought?.url) {
                    // (Stripe's page brings them back to `comeBack`)
                    window.location.assign(bought.url);
                    return;
                }
                go.prop("disabled", false);
                if (bought) this.thank();
                else error.text(this.t("pass-failed"));
            },
            true,
        ).prop("disabled", how === "none");
        this.openOver(
            this.t("pass-buy-title", this.t(now.type)),
            "pass-buy",
            $("<div/>", { class: "item-grid" }).append(
                only.map((item) =>
                    this.card(
                        itemPicture(item),
                        itemName(this.localization, item),
                        this.t("pass-level", levelOf(item)),
                        rarityColor(rarityOf(item)),
                    )
                ),
            ),
            $("<ul/>").append(points.map((text) => $("<li/>", { text }))),
            $("<div/>", { class: "pass-win-end" }).append(
                go,
                error,
                $("<small/>", { text: this.t(`pass-buy-${how}`) }),
            ),
        );
    }

    /** it is theirs */
    private thank() {
        const ready = readyPrizes(this.now);
        this.ring("pass_premium_01");
        this.display?.stage?.celebrate();
        this.play("dance");
        this.openOver(
            this.t("pass-thanks"),
            "pass-thanks",
            $("<p/>", { text: this.t("pass-thanks-text", this.t(this.now.type)) }),
            $("<div/>", { class: "pass-win-end" }).append(
                ready.length > 0
                    ? this.winButton(this.t("pass-claim-all", ready.length), () => {
                        this.closeOver();
                        void this.claim(ready);
                    }, true)
                    : this.winButton(this.t("pass-nice"), () => this.closeOver(), true),
            ),
        );
        this.render();
    }

    /**
     * The page was opened by the one where they paid (`/?pass=thanks`), or where they changed their
     * mind (`/?pass=back`). It can take a moment until we hear of the payment.
     */
    async comeBack() {
        const back = new URLSearchParams(window.location.search).get("pass");
        if (back === null) return;
        window.history.replaceState("", "", window.location.pathname + window.location.hash);
        this.show();
        if (back !== "thanks") return;
        this.openOver(
            this.t("pass-wait"),
            "pass-thanks",
            $("<div/>", { class: "spinner" }),
            $("<p/>", { text: this.t("pass-wait-text") }),
        );
        for (let i = 0; i < 40 && this.active; i++) {
            await this.account.getPass(false);
            if (this.account.pass?.premium) {
                this.thank();
                return;
            }
            await new Promise((resolve) => setTimeout(resolve, 1500));
        }
        if (!this.active) return;
        this.openOver(this.t("pass-wait"), "pass-thanks", $("<p/>", { text: this.t("pass-late") }));
    }
}
