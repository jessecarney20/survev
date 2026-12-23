import $ from "jquery";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import type { CoinEntry } from "../../../shared/types/economy.ts";
import type { MarketError, MarketOffer, TradeResult } from "../../../shared/types/market.ts";
import type { LoadoutItemDef } from "../../../shared/utils/loadout.ts";
import {
    dailyShop,
    isTradable,
    marketFee,
    nextShopDay,
    priceRange,
    rarityOf,
    sellProblem,
    shopDay,
    type ShopItem,
    shopPays,
    tradableItems,
} from "../../../shared/utils/market.ts";
import type { Account } from "../account.ts";
import type { AudioManager } from "../audioManager.ts";
import { wallet } from "../wallet.ts";
import { coins, itemKind, itemName, itemPicture, rarityColor, rarityName } from "./itemCard.ts";
import type { LoadoutMenu } from "./loadoutMenu.ts";
import type { Localization } from "./localization.ts";
import { MenuModal } from "./menuModal.ts";
import { priceChart } from "./priceChart.ts";
import { thousands } from "./rewards.ts";

//
// The marketplace: the game's daily shop, what other players sell, and one's own things.
// The rules are in shared/utils/market.ts, and the server has the last word about all of it.
//

const TABS = ["shop", "buy", "sell", "mine"] as const;
export type MarketTab = (typeof TABS)[number];

type Page =
    | { view: MarketTab }
    /** everything about one item, and who sells it */
    | { view: "item"; item: string }
    /** for how much? */
    | { view: "price"; item: string; now?: number }
    /** are you sure? */
    | { view: "confirm"; item: string; price: number; offer?: number }
    | { view: "bought"; item: string; price: number };

/** which part of the loadout something goes to */
const SLOTS: Record<string, "outfit" | "melee" | "aura" | "heal" | "boost"> = {
    outfit: "outfit",
    melee: "melee",
    aura: "aura",
    heal_effect: "heal",
    boost_effect: "boost",
};

const KINDS = ["", "outfit", "aura", "melee", "emote", "effects"] as const;
type Kind = (typeof KINDS)[number];
const SORTS = ["cheap", "dear", "rare", "name"] as const;
type Sort = (typeof SORTS)[number];

const kindOf = (type: string): Kind => {
    const kind = GameObjectDefs.typeToDef(type).type;
    return (KINDS as readonly string[]).includes(kind) ? kind as Kind : "effects";
};

export class MarketWindow {
    private readonly modal: MenuModal;
    private readonly root = $("#market");
    private readonly body = $("#market-body");
    private readonly tabs = $("#market-tabs");
    /** where the player is, and how they got there */
    private pages: Array<Page & { scroll?: number }> = [{ view: "shop" }];
    private turn = 0;
    private busy = false;
    private timer = 0;
    private kind: Kind = "";
    private sort: Sort = "cheap";
    private search = "";

    constructor(
        private readonly account: Account,
        private readonly localization: Localization,
        private readonly loadoutMenu: LoadoutMenu,
        private readonly audioManager: AudioManager,
        /** opens the account window, with a line that says why */
        private readonly signIn: (reason: string) => void,
    ) {
        this.modal = new MenuModal($("#modal-market"));
        const onKey = (e: JQuery.KeyDownEvent) => {
            if (e.key !== "Escape") return;
            if (this.pages.length > 1) this.back();
            else this.modal.hide();
        };
        this.modal.onShow(() => void $(document).on("keydown", onKey));
        this.modal.onHide(() => {
            $(document).off("keydown", onKey);
            window.clearTimeout(this.timer);
            this.turn++;
        });
        this.root.find("#market-back").on("click", () => this.back());
        // typing must not trigger the shortcuts of the menu and the game
        this.root.on("keydown keyup keypress", (e) => {
            if (e.key !== "Escape") e.stopPropagation();
        });
        for (const tab of TABS) {
            this.tabs.append(
                $("<button/>", { type: "button", role: "tab", "data-tab": tab })
                    .append($("<span/>", { text: this.t(`market-${tab}`) }), $("<i/>"))
                    .on("click", () => this.openTab(tab)),
            );
        }
        this.root.find("#market-coins").on("click", () => this.openTab("mine"));
        wallet.onChange(() => this.renderHead());
    }

    private t(key: string, ...sub: Array<string | number>) {
        let text = this.localization.translate(key);
        sub.forEach((s, i) => text = text.replace(`{${i}}`, String(s)));
        return text;
    }

    show(tab: MarketTab = "shop") {
        this.modal.show();
        this.openTab(tab);
    }

    hide() {
        this.modal.hide();
    }

    //
    // Pages
    //

    private get page() {
        return this.pages[this.pages.length - 1];
    }

    private openTab(view: MarketTab) {
        this.pages = [{ view }];
        void this.render();
    }

    private open(page: Page) {
        this.page.scroll = this.body.scrollTop();
        this.pages.push(page);
        void this.render();
    }

    /** as if the last page had never been there */
    private replace(page: Page) {
        this.pages[this.pages.length - 1] = page;
        void this.render();
    }

    private back() {
        if (this.pages.length > 1) this.pages.pop();
        void this.render();
    }

    private async render() {
        const turn = ++this.turn;
        const { page } = this;
        this.busy = false;
        window.clearTimeout(this.timer);
        this.renderHead();
        const slow = window.setTimeout(() => {
            if (turn === this.turn) this.body.html("<div class=\"spinner\"></div>");
        }, 200);
        let content: JQuery[] | undefined;
        try {
            content = await this.make(page);
        } catch (err) {
            console.error("market", err);
        }
        window.clearTimeout(slow);
        if (turn !== this.turn) return;
        this.body.empty().append(content ?? this.unreachable());
        this.body.scrollTop(page.scroll ?? 0);
    }

    private make(page: Page): Promise<JQuery[] | undefined> {
        if (!this.account.loggedIn && page.view !== "shop") return Promise.resolve([this.guest()]);
        switch (page.view) {
            case "shop":
                return this.shopPage();
            case "buy":
                return this.buyPage();
            case "sell":
                return this.sellPage();
            case "mine":
                return this.minePage();
            case "item":
                return this.itemPage(page.item);
            case "price":
                return this.pricePage(page.item, page.now);
            case "confirm":
                return Promise.resolve([this.confirmPage(page.item, page.price, page.offer)]);
            case "bought":
                return Promise.resolve([this.boughtPage(page.item, page.price)]);
        }
    }

    private renderHead() {
        const first = this.pages[0].view;
        this.tabs.children().each((_, elem) => {
            const on = elem.dataset.tab === first;
            $(elem).toggleClass("on", on).attr("aria-selected", String(on));
            if (elem.dataset.tab === "mine") $(elem).find("i").text(wallet.sold || "").toggle(wallet.sold > 0);
        });
        this.root.find("#market-back").toggle(this.pages.length > 1);
        this.root.find("#market-coins").toggle(wallet.mine).empty().append(coins(wallet.now.coins));
    }

    private button(key: string, click: () => void, main = false, ...sub: Array<string | number>) {
        return $("<button/>", {
            type: "button",
            class: `market-button${main ? " main" : ""}`,
            text: this.t(key, ...sub),
        }).on("click", click);
    }

    private message(key: string, ...buttons: JQuery[]) {
        return $("<div/>", { class: "market-message" }).append($("<p/>", { text: this.t(key) }), buttons);
    }

    private unreachable() {
        return this.message("market-offline", this.button("market-again", () => void this.render(), true));
    }

    private guest() {
        return this.message(
            "market-guest",
            this.button("market-guest-go", () => {
                this.hide();
                this.signIn(this.t("market-guest-reason"));
            }, true),
        );
    }

    //
    // Cards
    //

    private owns(type: string) {
        return this.account.items.some((item) => item.type === type);
    }

    private card(type: string, line: JQuery | string, click: () => void, className = "") {
        const card = $("<button/>", { type: "button", class: `item-card ${className}`, "data-item": type })
            .css("--rarity", rarityColor(rarityOf(type)))
            .append(
                itemPicture(type),
                $("<b/>", { text: itemName(this.localization, type) }),
                $("<small/>", { class: "item-rarity", text: rarityName(this.localization, type) }),
                $("<div/>", { class: "item-line" }).append(line),
            )
            .on("click", click);
        return card;
    }

    private grid(cards: JQuery[]) {
        return $("<div/>", { class: "item-grid" }).append(cards);
    }

    private title(key: string, right: JQuery | string = "", ...sub: Array<string | number>) {
        return $("<div/>", { class: "market-title" })
            .append($("<h3/>", { text: this.t(key, ...sub) }), $("<span/>").append(right));
    }

    //
    // The daily shop
    //

    private async shopPage() {
        let shop: ShopItem[];
        let changesIn: number;
        if (this.account.loggedIn) {
            const answer = await this.account.ask("market", {});
            if (!answer?.success) return undefined;
            wallet.set(answer.wallet);
            ({ shop, shopChangesIn: changesIn } = answer);
        } else {
            // (guests may look too: it is the same for everybody)
            shop = dailyShop(shopDay(Date.now()));
            changesIn = nextShopDay(Date.now()) - Date.now();
        }
        const until = Date.now() + changesIn;
        const left = $("<span/>", { class: "market-clock" });
        const tick = () => {
            const minutes = Math.ceil((until - Date.now()) / 60_000);
            if (minutes <= 0) {
                if (this.page.view === "shop") void this.render();
                return;
            }
            left.text(this.t("market-shop-new", Math.floor(minutes / 60), minutes % 60));
            this.timer = window.setTimeout(tick, 15_000);
        };
        tick();

        const line = (s: ShopItem) => this.owns(s.item) ? this.t("market-owned") : coins(s.price);
        const cards = shop.map((s) =>
            this.card(s.item, line(s), () => this.open({ view: "item", item: s.item }), s.featured ? "featured" : "")
        );
        return [
            this.title("market-shop-title", left),
            $("<div/>", { class: "item-grid shop" }).append(cards),
            $("<p/>", { class: "market-note", text: this.t("market-shop-note") }),
        ];
    }

    //
    // What others sell
    //

    private async buyPage() {
        const answer = await this.account.ask("market", {});
        if (!answer?.success) return undefined;
        wallet.set(answer.wallet);
        const forSale = new Map(answer.entries.map((entry) => [entry.item, entry]));

        const results = $("<div/>");
        const show = () => {
            const wanted = (type: string) =>
                (!this.kind || kindOf(type) === this.kind)
                && itemName(this.localization, type).toLowerCase().includes(this.search.trim().toLowerCase());
            const price = (type: string) => forSale.get(type)?.from ?? priceRange(type).usual;
            const byName = (a: string, b: string) =>
                itemName(this.localization, a).localeCompare(itemName(this.localization, b));
            const orders: Record<Sort, (a: string, b: string) => number> = {
                cheap: (a, b) => price(a) - price(b) || byName(a, b),
                dear: (a, b) => price(b) - price(a) || byName(a, b),
                rare: (a, b) => rarityOf(b) - rarityOf(a) || price(a) - price(b),
                name: byName,
            };
            const list = tradableItems().filter(wanted).sort(orders[this.sort]);
            const open = (item: string) => () => this.open({ view: "item", item });
            const cards = (types: string[]) =>
                types.map((type) => {
                    const entry = forSale.get(type);
                    const line = entry
                        ? $("<span/>").append(
                            entry.offers > 1 ? document.createTextNode(`${this.t("market-from")} `) : "",
                            coins(entry.from),
                        )
                        : this.t("market-nobody");
                    return this.card(type, line, open(type), entry ? "" : "off");
                });
            const some = list.filter((type) => forSale.has(type));
            const none = list.filter((type) => !forSale.has(type));
            results.empty();
            if (some.length > 0) results.append(this.grid(cards(some)));
            else {
                results.append(this.message(
                    forSale.size > 0 || this.search ? "market-nothing-found" : "market-empty",
                    this.button("market-empty-go", () => this.openTab("sell")),
                ));
            }
            if (none.length > 0) {
                results.append(
                    $("<details/>", { class: "market-rest", open: !!this.search && some.length === 0 }).append(
                        $("<summary/>", { text: this.t("market-rest", none.length) }),
                        this.grid(cards(none)),
                    ),
                );
            }
        };

        const kinds = $("<div/>", { class: "market-kinds" }).append(KINDS.map((kind) =>
            $("<button/>", {
                type: "button",
                class: kind === this.kind ? "on" : "",
                text: this.t(`market-kind-${kind || "all"}`),
            }).on("click", (e) => {
                this.kind = kind;
                $(e.currentTarget).addClass("on").siblings().removeClass("on");
                show();
            })
        ));
        const search = $("<input/>", {
            type: "search",
            class: "market-search",
            placeholder: this.t("market-search"),
            "aria-label": this.t("market-search"),
            value: this.search,
            maxlength: 30,
        }).on("input", (e) => {
            this.search = (e.target as HTMLInputElement).value;
            show();
        });
        const sort = $("<select/>", { class: "market-sort", "aria-label": this.t("market-sort") })
            .append(SORTS.map((s) => $("<option/>", { value: s, text: this.t(`market-sort-${s}`) })))
            .val(this.sort)
            .on("change", (e) => {
                this.sort = (e.target as HTMLSelectElement).value as Sort;
                show();
            });
        show();
        return [$("<div/>", { class: "market-filters" }).append(kinds, search, sort), results];
    }

    //
    // One item
    //

    /** what it looks like, on the left */
    private portrait(type: string) {
        const def = GameObjectDefs.typeToDef(type) as LoadoutItemDef;
        const lore = this.localization.translate(`game-${type}-lore`) || def.lore;
        const slot = SLOTS[def.type];
        const box = $("<div/>", { class: "market-portrait" })
            .css("--rarity", rarityColor(rarityOf(type)))
            .append(
                itemPicture(type),
                $("<h3/>", { text: itemName(this.localization, type) }),
                $("<p/>", { class: "item-rarity" }).text(
                    `${rarityName(this.localization, type)} · ${itemKind(this.localization, type)}`,
                ),
            );
        if (lore) box.append($("<p/>", { class: "market-lore", text: lore }));
        if (slot === "outfit" || slot === "aura" || slot === "melee") {
            box.append(this.button(
                this.owns(type) ? "market-look" : "market-try",
                () => {
                    this.hide();
                    this.loadoutMenu.show(slot, type);
                },
            ));
        }
        return box;
    }

    /** from the lowest price to the highest, as a bar or with `slider` on it */
    private range(type: string, slider?: JQuery) {
        const { min, max, usual } = priceRange(type);
        return $("<div/>", { class: "price-range" }).append(
            $("<div/>", { class: "price-range-usual" })
                .css("left", `${(usual - min) / (max - min) * 100}%`)
                .append(document.createTextNode(`${this.t("market-usually")} `), coins(usual)),
            slider ?? $("<div/>", { class: "price-range-bar" }),
            $("<div/>", { class: "price-range-ends" }).append(
                $("<span/>").append(document.createTextNode(`${this.t("market-lowest")} `), coins(min)),
                $("<span/>").append(document.createTextNode(`${this.t("market-highest")} `), coins(max)),
            ),
        );
    }

    private async itemPage(type: string) {
        const guest = !this.account.loggedIn;
        const answer = guest ? undefined : await this.account.ask("market_item", { json: { item: type } });
        if (!guest && !answer?.success) return undefined;
        const { offers, count, sales } = answer ?? { offers: [] as MarketOffer[], count: 0, sales: [] };
        const owned = this.owns(type);
        const info = $("<div/>", { class: "market-info" });

        const inShop = dailyShop(shopDay(Date.now())).find((s) => s.item === type);
        const line = (who: string, price: number, action: JQuery | string, className = "") =>
            $("<li/>", { class: className }).append(
                $("<span/>", { class: "market-who", text: who }),
                coins(price),
                $("<span/>", { class: "market-action" }).append(action),
            );
        const buy = (price: number, offer?: number) =>
            owned ? "" : this.button("market-buy-it", () => {
                if (guest) {
                    this.hide();
                    this.signIn(this.t("market-guest-reason"));
                } else this.open({ view: "confirm", item: type, price, offer });
            }, true);

        if (owned) info.append($("<p/>", { class: "market-have", text: this.t("market-have") }));
        const list = $("<ul/>", { class: "market-offers" });
        if (inShop) list.append(line(this.t("market-the-shop"), inShop.price, buy(inShop.price), "shop"));
        for (const offer of offers) {
            list.append(
                offer.mine
                    ? line(
                        this.t("market-you"),
                        offer.price,
                        this.button("market-change", () => this.open({ view: "price", item: type, now: offer.price })),
                        "mine",
                    )
                    : line(offer.seller, offer.price, buy(offer.price, offer.id)),
            );
        }
        info.append($("<h4/>", { text: this.t("market-for-sale") }));
        info.append(
            list.children().length > 0 ? list : $("<p/>", { class: "market-none", text: this.t("market-no-offers") }),
        );
        if (count > offers.length) {
            info.append($("<p/>", { class: "market-none", text: this.t("market-more", count - offers.length) }));
        }
        const mine = this.account.items.find((item) => item.type === type);
        if (mine && !sellProblem(mine, Date.now()) && !offers.some((offer) => offer.mine)) {
            info.append(this.button("market-sell-yours", () => this.open({ view: "price", item: type }), true));
        }
        info.append($("<h4/>", { text: this.t("market-prices") }), this.range(type));
        if (!guest) info.append(this.sales(type, sales));
        return [$("<div/>", { class: "market-item" }).append(this.portrait(type), info)];
    }

    private sales(type: string, sales: Array<{ price: number; at: number }>) {
        const box = $("<div/>", { class: "market-sales" }).append($("<h4/>", { text: this.t("market-sales") }));
        if (sales.length === 0) return box.append($("<p/>", { class: "market-none", text: this.t("market-no-sales") }));
        if (sales.length > 2) {
            box.append(priceChart(
                sales,
                (at) => this.ago(at),
                this.t("market-chart", itemName(this.localization, type), sales.length),
            ));
        }
        const last = sales.slice(0, 3).map((sale) =>
            $("<li/>").append(coins(sale.price), $("<small/>", { text: this.ago(sale.at) }))
        );
        return box.append($("<ul/>", { class: "market-last" }).append(last));
    }

    private ago(at: number) {
        const minutes = Math.max(0, Math.round((Date.now() - at) / 60_000));
        if (minutes < 1) return this.t("market-now");
        if (minutes < 60) return this.t("market-minutes", minutes);
        if (minutes < 48 * 60) return this.t("market-hours", Math.round(minutes / 60));
        return this.t("market-days", Math.round(minutes / 60 / 24));
    }

    //
    // Buying
    //

    private confirmPage(type: string, price: number, offer?: number) {
        const have = wallet.now.coins;
        const error = $("<p/>", { class: "market-error", role: "alert" });
        const box = $("<div/>", { class: "market-confirm" }).append(
            itemPicture(type),
            $("<h3/>", { text: this.t("market-confirm", itemName(this.localization, type)) }),
            $("<div/>", { class: "market-price" }).append(coins(price)),
        );
        if (have < price) {
            return box.append(
                $("<p/>", { class: "market-none", text: this.t("market-too-little", thousands(price - have)) }),
                this.button("market-back", () => this.back()),
            );
        }
        const go = this.button(
            "market-buy-for",
            () => {
                void this.trade(
                    offer === undefined
                        ? this.account.ask("shop_buy", { json: { item: type, price } })
                        : this.account.ask("market_buy", { json: { id: offer, price } }),
                    error,
                    () => {
                        this.audioManager.playSound("coins_01", { channel: "ui" });
                        this.replace({ view: "bought", item: type, price });
                    },
                );
            },
            true,
            thousands(price),
        );
        return box.append(
            $("<p/>", { class: "market-none", text: this.t("market-left", thousands(have), thousands(have - price)) }),
            error,
            $("<div/>", { class: "market-buttons" }).append(go, this.button("market-not-now", () => this.back())),
        );
    }

    private boughtPage(type: string, price: number) {
        const slot = SLOTS[GameObjectDefs.typeToDef(type).type];
        // (what is behind this page shows the old offers)
        this.pages = [this.pages[0], this.page];
        const buttons = [this.button("market-go-on", () => this.back())];
        if (slot) {
            buttons.unshift(this.button("market-wear", () => {
                this.wear(slot, type);
                this.hide();
            }, true));
        }
        return $("<div/>", { class: "market-confirm bought" }).append(
            itemPicture(type),
            $("<h3/>", { text: this.t("market-bought", itemName(this.localization, type)) }),
            $("<p/>", { class: "market-none", text: this.t("market-paid", thousands(price)) }),
            $("<div/>", { class: "market-buttons" }).append(buttons),
        );
    }

    /** once the account knows that it is theirs */
    private wear(slot: "outfit" | "melee" | "aura" | "heal" | "boost", type: string) {
        const put = () => {
            this.account.removeEventListener("requestsComplete", put);
            this.account.setLoadout({ ...this.account.loadout, [slot]: type });
        };
        if (this.account.requestsInFlight > 0) this.account.addEventListener("requestsComplete", put);
        else put();
    }

    /** waits for the answer to a trade, and says what went wrong if it did */
    private async trade(request: Promise<TradeResult | undefined>, error: JQuery, done: () => void) {
        if (this.busy) return;
        this.busy = true;
        error.text("");
        this.body.find("button").prop("disabled", true);
        const { turn } = this;
        const answer = await request;
        if (answer?.success) {
            wallet.set(answer.wallet);
            this.account.loadProfile();
        }
        if (turn !== this.turn) return;
        this.busy = false;
        this.body.find("button").prop("disabled", false);
        if (answer?.success) done();
        else error.text(this.t(`market-error-${(answer?.error ?? "offline") satisfies MarketError | "offline"}`));
    }

    //
    // Selling
    //

    private async sellPage() {
        const answer = await this.account.ask("market_mine", {});
        if (!answer?.success) return undefined;
        const asked = new Map(answer.offers.map((offer) => [offer.item, offer.price]));
        const now = Date.now();
        const mine = this.account.items
            .filter((item) => isTradable(item.type))
            .sort((a, b) => rarityOf(b.type) - rarityOf(a.type) || a.type.localeCompare(b.type));
        const good = mine.filter((item) => !sellProblem(item, now));
        const young = mine.filter((item) => sellProblem(item, now) === "too_new");
        if (good.length + young.length === 0) {
            return [this.message(
                "market-sell-nothing",
                this.button("market-to-shop", () => this.openTab("shop"), true),
            )];
        }
        const cards = good.map(({ type }) => {
            const price = asked.get(type);
            const line = price
                ? $("<span/>").append(document.createTextNode(`${this.t("market-you-ask")} `), coins(price))
                : $("<span/>").append(
                    document.createTextNode(`${this.t("market-usually")} `),
                    coins(priceRange(type).usual),
                );
            return this.card(
                type,
                line,
                () => this.open({ view: "price", item: type, now: price }),
                price ? "asked" : "",
            );
        });
        const content = [this.title("market-sell-title"), this.grid(cards)];
        if (young.length > 0) {
            content.push(
                $("<p/>", { class: "market-note", text: this.t("market-sell-young") }),
                this.grid(
                    young.map(({ type }) =>
                        this.card(type, this.t("market-later"), () => this.open({ view: "item", item: type }), "off")
                    ),
                ),
            );
        }
        return content;
    }

    private async pricePage(type: string, now?: number) {
        const answer = await this.account.ask("market_item", { json: { item: type } });
        if (!answer?.success) return undefined;
        const { min, max, usual } = priceRange(type);
        const others = answer.offers.filter((offer) => !offer.mine);
        // a little less than the others ask is a good place to start
        const start = now ?? Math.max(min, Math.min(max, others.length > 0 ? others[0].price - 10 : usual));

        const slider = $<HTMLInputElement>("<input/>", {
            type: "range",
            min,
            max,
            step: 10,
            "aria-label": this.t("market-your-price"),
        });
        const number = $<HTMLInputElement>("<input/>", {
            type: "text",
            inputmode: "numeric",
            class: "market-number",
            "aria-label": this.t("market-your-price"),
        });
        const get = $("<p/>", { class: "market-get" });
        const error = $("<p/>", { class: "market-error", role: "alert" });
        const go = this.button("market-put-up", () => {
            void this.trade(
                this.account.ask("market_sell", { json: { item: type, price } }),
                error,
                () => this.openTab("mine"),
            );
        }, true);
        let price = start;
        const set = (to: number, typing = false) => {
            price = Math.round(Math.max(min, Math.min(max, to || 0)));
            slider.val(price).css("--at", (price - min) / (max - min));
            if (!typing) number.val(thousands(price));
            get.empty().append(
                document.createTextNode(this.t("market-you-get")),
                coins(price - marketFee(price)),
                $("<small/>", { text: this.t("market-fee", thousands(marketFee(price))) }),
            );
            go.text(this.t(now ? "market-new-price" : "market-put-up", thousands(price)));
        };
        slider.on("input", () => set(Number(slider.val())));
        number
            .on("input", () => set(Number(String(number.val()).replace(/\D/g, "")), true))
            .on("change blur", () => set(price))
            .on("focus", () => number.trigger("select"));
        set(start);

        const hint = others.length > 0
            ? this.t("market-cheapest-now", thousands(others[0].price))
            : this.t("market-only-you");
        const info = $("<div/>", { class: "market-info" }).append(
            $("<h4/>", { text: this.t("market-your-price") }),
            $("<div/>", { class: "market-number-box" }).append(
                $("<img/>", { src: "img/gui/coin.svg", alt: "" }),
                number,
            ),
            this.range(type, $("<div/>", { class: "market-slider" }).append(slider)),
            get,
            $("<p/>", { class: "market-none", text: hint }),
            error,
            $("<div/>", { class: "market-buttons" }).append(go),
            $("<p/>", { class: "market-none", text: this.t("market-keep") }),
        );
        const shop = $("<div/>", { class: "market-quick" }).append(
            $("<p/>", { text: this.t("market-quick") }),
            this.button(
                "market-quick-go",
                () => {
                    void this.trade(
                        this.account.ask("shop_sell", { json: { item: type, price: shopPays(type) } }),
                        error,
                        () => {
                            this.audioManager.playSound("coins_01", { channel: "ui" });
                            this.openTab("sell");
                        },
                    );
                },
                false,
                thousands(shopPays(type)),
            ),
        );
        info.append(shop, this.sales(type, answer.sales));
        return [$("<div/>", { class: "market-item" }).append(this.portrait(type), info)];
    }

    //
    // One's own offers
    //

    private async minePage() {
        const [mine, history] = await Promise.all([
            this.account.ask("market_mine", {}),
            this.account.ask("coin_history", {}),
        ]);
        if (!mine?.success || !history?.success) return undefined;
        wallet.setSold(0);
        const row = (type: string, line: JQuery | string, ...right: JQuery[]) =>
            $("<li/>").append(
                itemPicture(type),
                $("<div/>").append(
                    $("<b/>", { text: itemName(this.localization, type) }),
                    $("<small/>").append(line),
                ),
                $("<span/>", { class: "market-action" }).append(right),
            );

        const error = $("<span/>", { class: "market-error", role: "alert" });
        const offers = $("<ul/>", { class: "market-rows" }).append(mine.offers.map((offer) =>
            row(
                offer.item,
                offer.cheaper > 0
                    ? this.t(offer.cheaper > 1 ? "market-cheaper" : "market-cheaper-one", offer.cheaper)
                    : this.ago(offer.at),
                coins(offer.price),
                this.button(
                    "market-change",
                    () => this.open({ view: "price", item: offer.item, now: offer.price }),
                ),
                this.button("market-take-back", () => {
                    void this.trade(
                        this.account.ask("market_cancel", { json: { id: offer.id } }),
                        error,
                        () => void this.render(),
                    );
                }),
            ).toggleClass("cheaper", offer.cheaper > 0)
        ));
        const content = [this.title("market-mine-title", error)];
        content.push(
            mine.offers.length > 0
                ? offers
                : this.message("market-mine-none", this.button("market-empty-go", () => this.openTab("sell"), true)),
        );
        if (mine.sales.length > 0) {
            content.push(
                this.title("market-sold-title"),
                $("<ul/>", { class: "market-rows" }).append(
                    mine.sales.map((sale) =>
                        row(sale.item, this.ago(sale.at), coins(sale.got, "plus")).toggleClass("fresh", sale.fresh)
                    ),
                ),
            );
        }
        if (history.entries.length > 0) {
            content.push(
                $("<details/>", { class: "market-rest" }).append(
                    $("<summary/>", { text: this.t("market-history") }),
                    $("<ul/>", { class: "market-history" }).append(history.entries.map((entry) => this.entry(entry))),
                ),
            );
        }
        return content;
    }

    private entry(entry: CoinEntry) {
        const what = this.t(
            `coins-${entry.reason}`,
            entry.item && GameObjectDefs.typeToDefSafe(entry.item) ? itemName(this.localization, entry.item) : "",
        );
        const amount = `${entry.amount < 0 ? "−" : "+"}${thousands(Math.abs(entry.amount))}`;
        return $("<li/>").append(
            $("<span/>", { text: what }),
            $("<small/>", { text: this.ago(entry.at) }),
            $("<b/>", { class: entry.amount < 0 ? "" : "plus", text: amount }),
            $("<em/>", { text: thousands(entry.balance) }),
        );
    }
}
