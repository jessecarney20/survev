import { RoleDefs } from "../../../shared/defs/gameObjects/roleDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { BOT_DIFFICULTIES, type BotDifficulty, EditMsg } from "../../../shared/net/editMsg.ts";
import type { OwnerBotsResponse } from "../../../shared/types/api.ts";
import type { Wallet, WalletResponse } from "../../../shared/types/economy.ts";
import { helpers } from "../helpers.ts";
import { offline } from "../offline.ts";
import { perfMode } from "../perfMode.ts";
import { type TimeOfDay, timeOfDay, TIMES_OF_DAY } from "../timeOfDay.ts";
import { DIFFICULTY_INFO, findItems, type ItemGroup, itemGroups, LANDMARKS, TIME_NAMES } from "./ownerMenuData.ts";
import { thousands } from "./rewards.ts";

//
// The admin menu, for whoever runs this game. A button on the start screen, one in every match,
// their account window, the menu of a match and F8 all open it. In a match, every change is sent
// with the owner key, and the server ignores it unless the key matches secrets.SURVEV_OWNER_KEY.
// What only concerns the next matches goes to the server from the start screen as well
// (server/src/api/routes/OwnerRouter.ts). The switches are saved in this browser.
//

const KEY_STORAGE = "survev_owner_key";
const SETTINGS_STORAGE = "survev_owner_settings";

function readStorage(key: string) {
    try {
        return localStorage.getItem(key);
    } catch {
        return null;
    }
}

function writeStorage(key: string, value: string) {
    try {
        localStorage.setItem(key, value);
    } catch {
        // storage can be blocked; values then last until the page closes
    }
}

const TABS = [["me", "Me"], ["items", "Items"], ["match", "Match"], ["bots", "Bots"], ["more", "More"]] as const;
type Tab = (typeof TABS)[number][0];

/** so many things at once in the list: with all of them a phone would think for a while */
const MOST_FOUND = 60;

const DEFAULT_STATE = {
    godMode: false,
    noClip: false,
    teleportToPings: false,
    zoomEnabled: false,
    zoom: 60,
    speedEnabled: false,
    speed: 25,
    gameSpeedEnabled: false,
    gameSpeed: 1,
    preventGameStart: false,
    autoFire: false,
};

type OwnerState = typeof DEFAULT_STATE;
type Switch = { [K in keyof OwnerState]: OwnerState[K] extends boolean ? K : never }[keyof OwnerState];

function emptyPending() {
    return {
        spawnLootType: "",
        healSelf: false,
        skipGas: false,
        maxGear: false,
        tpRandomPlayer: false,
        toggleLayer: false,
        loadNewMap: false,
        promoteToRole: false,
        promoteToRoleType: "",
        /** 255 means "no change" */
        botCount: 255,
        /** index into BOT_DIFFICULTIES, 255 means "no change" */
        botDifficulty: 255,
        tpBuilding: "",
        maxGearNew: false,
        giveGun: "",
        summon: "",
        giveCoins: false,
    };
}

type Refusal = { success?: false; error?: string };

const escaped = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** somebody writes in there, or picks from a list: the keys are not for the game */
const wantsKeys = (target: EventTarget | null) =>
    target instanceof HTMLSelectElement
    || (target instanceof HTMLInputElement && !["checkbox", "range"].includes(target.type));

class OwnerMenu {
    el: HTMLDivElement | null = null;
    private mapName = "";
    /** in a match of their own. (Not while they watch one) */
    private playing = false;
    private tab: Tab = "me";
    private groups?: ItemGroup[];
    private group = 0;
    private sayTimer = 0;

    //
    // What the rest of the page does for it (main.ts)
    //

    /** shows the ad whose turn it is */
    showAd = () => {};
    signIn = () => {};
    play = () => {};
    onWallet = (_wallet: Wallet) => {};
    /** asks the server something (/api/owner/). Nothing comes back when it cannot be reached */
    ask = <T>(_path: "bots" | "coins", _body: object): Promise<T | Refusal | undefined> => Promise.resolve(undefined);

    key = readStorage(KEY_STORAGE) ?? "";
    /** (without a server) the one that comes with the owner's account */
    private accountKey = "";
    /** the owner's account is signed in, whether there is a key or not */
    private ownerAccount = false;
    /** it is their page, whoever is signed in */
    private ownPage = false;
    /** why they have to type the key once more */
    private wrong = "";
    dirty = false;

    // aim tools run in your own client only
    aimbot = false;
    spinbot = false;
    esp = false;

    /** what the server said last */
    private botCount = 50;
    private botDifficulty: BotDifficulty = "real";

    state: OwnerState = { ...DEFAULT_STATE };
    pending = emptyPending();

    constructor() {
        this.loadSettings();
    }

    loadSettings() {
        const raw = readStorage(SETTINGS_STORAGE);
        if (!raw) return;
        try {
            const saved = JSON.parse(raw) as Partial<{
                state: Partial<OwnerState>;
                aimbot: boolean;
                spinbot: boolean;
                esp: boolean;
            }>;
            this.state = { ...DEFAULT_STATE, ...saved.state };
            this.aimbot = !!saved.aimbot;
            this.spinbot = !!saved.spinbot;
            this.esp = !!saved.esp;
        } catch {
            // ignore broken saved settings
        }
    }

    saveSettings() {
        const { state, aimbot, spinbot, esp } = this;
        writeStorage(SETTINGS_STORAGE, JSON.stringify({ state, aimbot, spinbot, esp }));
    }

    /** this is the owner, or so it seems: they see the buttons that lead here */
    get admin() {
        return !!this.key || this.ownerAccount || this.ownPage;
    }

    get open() {
        return !!this.el && !this.el.hidden;
    }

    init() {
        if (this.el) return;
        const el = document.createElement("div");
        el.id = "owner-menu";
        el.className = "win";
        el.hidden = true;
        el.setAttribute("role", "dialog");
        el.setAttribute("aria-label", "Admin menu");
        document.body.appendChild(el);
        this.el = el;

        // presses in here are no shots, and the wheel changes no weapon
        for (const evt of ["mousedown", "pointerdown", "touchstart", "wheel"]) {
            el.addEventListener(evt, (e) => e.stopPropagation());
        }
        for (const evt of ["keydown", "keyup"] as const) {
            el.addEventListener(evt, (e) => {
                if (e.key !== "F8" && wantsKeys(e.target)) e.stopPropagation();
            });
        }
        // (the button they pressed would keep the keys to itself: they go on walking)
        el.addEventListener("click", () => {
            const { activeElement } = document;
            if (this.playing && el.contains(activeElement) && !wantsKeys(activeElement)) {
                (activeElement as HTMLElement).blur();
            }
        });
        window.addEventListener("keydown", (e) => {
            if (e.key === "F8") {
                e.preventDefault();
                this.toggle();
            } else if (e.key === "Escape" && this.open) {
                e.preventDefault();
                e.stopPropagation();
                this.toggle(false);
            }
        }, true);
        // on the start screen a press beside it closes it: whatever they open there would be hidden behind it.
        // (In a match it stays: they go on playing while it is open. And the crown closes it by itself)
        window.addEventListener("pointerdown", ({ target }) => {
            if (!this.open || this.playing || !(target instanceof Element)) return;
            if (!el.contains(target) && !target.closest(".account-details-button-admin")) this.toggle(false);
        }, true);

        const btn = document.createElement("button");
        btn.id = "owner-menu-btn";
        btn.type = "button";
        btn.className = "admin-only";
        btn.title = "Admin menu (F8)";
        btn.textContent = "Admin";
        // (it must not have the focus: in a match, the next key would press it again)
        btn.tabIndex = -1;
        for (const evt of ["touchstart", "pointerdown", "mousedown"]) {
            btn.addEventListener(evt, (e) => e.stopPropagation());
        }
        btn.addEventListener("mousedown", (e) => e.preventDefault());
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            this.toggle();
        });
        // (part of the match: gone on the start screen, and under the results)
        (document.getElementById("ui-game") ?? document.body).appendChild(btn);

        this.render();
    }

    /** somebody has signed in, or out again. Without a server the key comes with the owner's account */
    onAccount(ownerKey: string, ownerAccount: boolean) {
        if (ownerKey === this.accountKey && ownerAccount === this.ownerAccount) return;
        this.ownerAccount = ownerAccount;
        if (ownerKey !== this.accountKey) {
            this.accountKey = ownerKey;
            this.key = ownerKey || (readStorage(KEY_STORAGE) ?? "");
            this.dirty = !!this.key;
        }
        if (!this.admin) this.toggle(false);
        this.render();
    }

    /** it is known by now that this page is theirs */
    onOwnPage() {
        this.ownPage = true;
        this.render();
    }

    toggle(open = !this.open) {
        const { el } = this;
        if (!el || open === this.open) return;
        el.hidden = !open;
        if (!open) return;
        this.wrong = "";
        this.render();
        void this.refresh();
    }

    /** how the bots are at the moment. The answer also says whether the key is the right one */
    private async refresh() {
        const { key } = this;
        if (!key) return;
        const now = await this.ask<OwnerBotsResponse>("bots", {});
        if (key !== this.key || !now) return;
        if (now.success) {
            this.botCount = now.botCount;
            this.botDifficulty = now.difficulty;
            this.showBots();
        } else if (now.error === "wrong_key") {
            this.forget();
            this.wrong = "That key does not fit.";
            this.render();
        }
    }

    private forget() {
        this.key = "";
        writeStorage(KEY_STORAGE, "");
    }

    //
    // How it looks
    //

    render() {
        const { el } = this;
        document.body.classList.toggle("admin", this.admin);
        this.showActive();
        if (!el) return;
        el.classList.toggle("in-match", this.playing);
        el.innerHTML = `<div class="win-head">
            <h2>Admin menu</h2>
            <kbd>F8</kbd>
            <button type="button" id="om-close" class="win-close" aria-label="Close"></button>
        </div>${this.key ? this.menuHtml() : this.keyHtml()}`;
        this.on("#om-close", "click", () => this.toggle(false));
        if (this.key) this.wireMenu();
        else this.wireKey();
    }

    /** the button in the match is filled while something helps them */
    private showActive() {
        const { state } = this;
        const on = state.godMode || state.autoFire || state.noClip || state.teleportToPings || state.speedEnabled
            || state.zoomEnabled || this.aimbot || this.esp || this.spinbot;
        document.getElementById("owner-menu-btn")?.classList.toggle("on", on);
    }

    private on<E extends keyof HTMLElementEventMap, T extends HTMLElement = HTMLButtonElement>(
        selector: string,
        event: E,
        fn: (target: T, e: HTMLElementEventMap[E]) => void,
    ) {
        for (const one of this.el!.querySelectorAll<T>(selector)) one.addEventListener(event, (e) => fn(one, e));
    }

    private keyHtml() {
        const where = "You find it in the window that starts the game, and in survev-config.hjson.";
        // without a server everybody has an admin account of their own, in their own browser.
        // And at the computer the game runs on, the key comes with the admin's account
        const signIn = !this.playing && !this.ownerAccount && (offline || this.ownPage);
        const how = offline
            ? "It opens by itself once you are signed in with the admin account: the name is <b>admin</b>, the password <b>admin123</b>."
            : signIn
            ? "At this computer it opens by itself once you are signed in as <b>admin</b>."
            : `Type the owner key once, and this browser remembers it. ${where}`;
        return `<div class="win-body">
            <p class="om-note">${how}</p>
            ${
            signIn
                ? `<button type="button" id="om-signin" class="market-button main">Sign in</button>
                    <p class="om-note">Or type the owner key${offline ? ":" : `. ${where}`}</p>`
                : ""
        }
            <form id="om-unlock" class="om-find">
                <input type="password" id="om-key" class="market-search" placeholder="Owner key" autocomplete="off">
                <button id="om-save" class="market-button${signIn ? "" : " main"}">Unlock</button>
            </form>
            <p class="om-wrong" role="alert">${this.wrong}</p>
        </div>`;
    }

    private wireKey() {
        this.on("#om-signin", "click", () => {
            this.toggle(false);
            this.signIn();
        });
        this.on<"submit", HTMLFormElement>("#om-unlock", "submit", (_form, e) => {
            e.preventDefault();
            this.key = this.el!.querySelector<HTMLInputElement>("#om-key")!.value.trim();
            if (!this.key) return;
            writeStorage(KEY_STORAGE, this.key);
            this.dirty = true;
            this.wrong = "";
            this.render();
            void this.refresh();
        });
    }

    private menuHtml() {
        const s = this.state;
        const { playing } = this;
        const toggle = (id: string, on: boolean, name: string, more = "") =>
            `<label class="setting"><span class="setting-text"><b>${name}</b>${
                more ? `<small>${more}</small>` : ""
            }</span><input type="checkbox" id="${id}" class="switch" role="switch" ${on ? "checked" : ""}></label>`;
        const slider = (id: string, name: string, min: number, max: number, step: number, value: number) =>
            `<input type="range" id="${id}" aria-label="${name}" min="${min}" max="${max}" step="${step}" value="${value}" style="--at:${
                (value - min) / (max - min)
            }"><output id="${id}-v">${value}</output>`;
        const range = (id: string, on: boolean, name: string, min: number, max: number, step: number, value: number) =>
            `<div class="setting om-range"><b>${name}</b><span class="setting-volume">${
                slider(id, name, min, max, step, value)
            }</span><input type="checkbox" id="${id}-on" class="switch" role="switch" aria-label="${name}" ${
                on ? "checked" : ""
            }></div>`;
        const button = (attrs: string, name: string, cls = "") =>
            `<button type="button" ${attrs} class="market-button ${cls}">${name}</button>`;
        const later = (what: string) =>
            `<div class="om-later"><p>${what}</p>${button("data-play", "Play now", "main")}</div>`;
        const time = `<h3>Time of day <small>(maps with snow)</small></h3><div class="om-seg" id="om-time">${
            TIMES_OF_DAY.map((t) =>
                `<button type="button" data-t="${t}" class="${t === timeOfDay.value ? "on" : ""}">${
                    TIME_NAMES[t]
                }</button>`
            ).join("")
        }</div>`;

        const me = `${playing ? "" : `<p class="om-note">Set it up here: it counts from your next match on.</p>`}
            ${
            playing
                ? `<div class="om-buttons">${button(`id="om-max"`, "Max gear", "main")}${
                    button(`id="om-max-new"`, "Max gear, new guns", "main")
                }${button(`id="om-heal"`, "Heal me")}</div>`
                : ""
        }
            <div class="om-switches">
            ${toggle("om-god", s.godMode, "God mode", "Nothing can hurt you")}
            ${toggle("om-auto", s.autoFire, "Rapid fire", "Every gun is automatic and very fast")}
            ${toggle("om-aim", this.aimbot, "Aimbot", "Aims at the closest enemy")}
            ${toggle("om-esp", this.esp, "See everybody", "A line to every enemy")}
            ${toggle("om-noclip", s.noClip, "Walk through walls")}
            ${toggle("om-tp", s.teleportToPings, "Teleport with the map", "Ping a place and you are there")}
            ${range("om-speed", s.speedEnabled, "Run speed", 5, 80, 1, s.speed)}
            ${range("om-zoom", s.zoomEnabled, "View range", 20, 160, 1, s.zoom)}
            ${toggle("om-spin", this.spinbot, "Spin", "Round and round, until you shoot")}
            </div>
            <p class="om-note">If you help yourself like this, the match pays no coins, XP or aura.</p>`;

        const roles = Object.keys(RoleDefs).sort();
        const items = playing
            ? `<form id="om-find" class="om-find">
                <input type="search" id="om-item" class="market-search" placeholder="Search: AWM, katana, 8x…" autocomplete="off" aria-label="Search items">
                <button id="om-spawn" class="market-button main">Get</button>
            </form>
            <div class="market-kinds" id="om-groups"></div>
            <div class="om-items"></div>
            <h3>Rides</h3>
            <div class="om-buttons">${button(`data-ride="snowmobile"`, "Snowmobile")}${
                button(`data-ride="snowmobile_turbo"`, "Turbo snowmobile")
            }${button(`data-ride="snowcat"`, "Snowcat")}${button(`data-summon="husky"`, "Husky")}</div>
            <h3>Role <small>(leader, medic, sniper…)</small></h3>
            <div class="om-find"><select id="om-role" class="market-sort" aria-label="Role"><option value="">None</option>${
                roles.map((r) => `<option value="${r}">${r.replace(/_/g, " ")}</option>`).join("")
            }</select>${button(`id="om-role-go"`, "Set")}</div>`
            : later(
                "Every gun, melee, grenade, armor, perk, snowmobile and the dog: in a match you get them here with one press.",
            );

        const landmarks = this.landmarks();
        const match = playing
            ? `${
                landmarks.length
                    ? `<h3>Go to a place</h3>
                <div class="om-find"><select id="om-landmark" class="market-sort" aria-label="Place">${
                        landmarks.map(([type, name]) => `<option value="${type}">${escaped(name)}</option>`).join("")
                    }</select>${button(`id="om-landmark-go"`, "Go", "main")}</div>`
                    : ""
            }
            <h3>Right now</h3>
            <div class="om-buttons">${button(`data-summon="ice_dragon"`, "Call the Ice Dragon", "main")}${
                button(`data-summon="frost_golem"`, "Wake the Frost Golem", "main")
            }${button(`id="om-tprand"`, "Go to a random player")}${button(`id="om-gas"`, "Next red zone")}${
                button(`id="om-layer"`, "Up / down a floor")
            }${button(`id="om-map"`, "New map")}</div>
            <div class="om-switches">
            ${range("om-gs", s.gameSpeedEnabled, "Game speed", 0.25, 3, 0.25, s.gameSpeed)}
            ${toggle("om-hold", s.preventGameStart, "Hold the start", "The match does not begin yet")}
            </div>
            ${time}`
            : `${
                later("The Ice Dragon, the Frost Golem, teleporting, the next red zone: all of it is here in a match.")
            }${time}`;

        const bots = `<h3>How good are they?</h3>
            <div class="om-seg" id="om-diff">${
            BOT_DIFFICULTIES.map((d, i) => `<button type="button" data-i="${i}">${DIFFICULTY_INFO[d][0]}</button>`)
                .join("")
        }</div>
            <p class="om-note" id="om-diff-note"></p>
            <h3>How many?</h3>
            <div class="setting-volume om-count">${slider("om-bots", "Bots in a match", 0, 79, 1, this.botCount)}</div>
            <p class="om-note" id="om-bots-note"></p>`;

        const more = `<div class="om-buttons">${button(`id="om-coins"`, "Give me 1,000 coins", "main")}${
            button(`id="om-ad"`, "Show an ad")
        }</div>
            <div class="om-switches">${
            toggle("om-perf", perfMode.enabled, "Performance mode", "For slow computers. Loads the page again")
        }</div>
            ${
            // (where the key comes with the account, there is nothing to lock)
            this.accountKey && this.key === this.accountKey
                ? ""
                : `<div class="om-buttons">${button(`id="om-lock"`, "Lock this menu")}</div>
            <p class="om-note">Then this browser forgets the owner key.</p>`}`;

        const pages: Record<Tab, string> = { me, items, match, bots, more };
        return `<div class="om-tabs" role="tablist">${
            TABS.map(([id, name]) => `<button type="button" role="tab" data-tab="${id}">${name}</button>`).join("")
        }</div>
        <div class="win-body">${
            TABS.map(([id]) => `<section role="tabpanel" data-page="${id}">${pages[id]}</section>`).join("")
        }</div>
        <p id="om-said" role="status"></p>`;
    }

    private wireMenu() {
        const el = this.el!;
        const value = (selector: string) => el.querySelector<HTMLInputElement | HTMLSelectElement>(selector)!.value;
        const changed = () => {
            this.dirty = true;
            this.saveSettings();
            this.showActive();
        };
        const check = (id: string, set: (on: boolean) => void) =>
            this.on<"change", HTMLInputElement>(`#${id}`, "change", ({ checked }) => {
                set(checked);
                changed();
            });
        const state = (id: string, key: Switch) => check(id, (on) => (this.state[key] = on));
        const range = (id: string, key: "zoom" | "speed" | "gameSpeed", on: Switch) => {
            this.on<"input", HTMLInputElement>(`#${id}`, "input", (input) => {
                this.state[key] = this.slide(input);
                // (whoever moves it wants it)
                this.state[on] = true;
                el.querySelector<HTMLInputElement>(`#${id}-on`)!.checked = true;
                changed();
            });
            state(`${id}-on`, on);
        };
        /** a press that only means something in a match */
        const order = (selector: string, said: string, fn: (button: HTMLButtonElement) => void) =>
            this.on(selector, "click", (button) => {
                fn(button);
                this.dirty = true;
                if (said) this.say(said);
            });

        this.on("[data-tab]", "click", (button) => this.showTab(button.dataset.tab as Tab));
        this.showTab(this.tab);
        this.on("[data-play]", "click", () => {
            this.toggle(false);
            this.play();
        });

        state("om-god", "godMode");
        state("om-noclip", "noClip");
        state("om-tp", "teleportToPings");
        state("om-hold", "preventGameStart");
        state("om-auto", "autoFire");
        range("om-zoom", "zoom", "zoomEnabled");
        range("om-speed", "speed", "speedEnabled");
        range("om-gs", "gameSpeed", "gameSpeedEnabled");
        check("om-aim", (on) => (this.aimbot = on));
        check("om-esp", (on) => (this.esp = on));
        check("om-spin", (on) => (this.spinbot = on));

        order("#om-max", "The best of everything is yours", () => (this.pending.maxGear = true));
        order("#om-max-new", "The best of everything is yours", () => (this.pending.maxGearNew = true));
        order("#om-heal", "Full health", () => (this.pending.healSelf = true));

        if (this.playing) this.wireItems();
        order("[data-ride]", "It stands in front of you", (b) => (this.pending.spawnLootType = b.dataset.ride!));
        order("[data-summon=husky]", "Your dog is on its way", () => (this.pending.summon = "husky"));
        order("[data-summon=ice_dragon]", "Here it comes", () => (this.pending.summon = "ice_dragon"));
        order("[data-summon=frost_golem]", "It wakes up", () => (this.pending.summon = "frost_golem"));
        order("#om-role-go", "", () => {
            this.pending.promoteToRole = true;
            this.pending.promoteToRoleType = value("#om-role");
        });
        order("#om-tprand", "", () => (this.pending.tpRandomPlayer = true));
        order("#om-gas", "", () => (this.pending.skipGas = true));
        order("#om-layer", "", () => (this.pending.toggleLayer = true));
        order("#om-map", "", () => (this.pending.loadNewMap = true));
        order("#om-landmark-go", "", () => (this.pending.tpBuilding = value("#om-landmark")));

        this.on("#om-diff button", "click", ({ dataset }) => {
            const i = Number(dataset.i);
            this.botDifficulty = BOT_DIFFICULTIES[i];
            this.showBots();
            this.setBots({ difficulty: this.botDifficulty });
            // (the ones in this match change as well)
            if (!this.playing) return;
            this.pending.botDifficulty = i;
            this.dirty = true;
        });
        this.on<"input", HTMLInputElement>("#om-bots", "input", (input) => (this.botCount = this.slide(input)));
        this.on<"change", HTMLInputElement>("#om-bots", "change", () => this.setBots({ botCount: this.botCount }));
        this.showBots();

        this.on("#om-time button", "click", (button) => {
            timeOfDay.value = button.dataset.t as TimeOfDay;
            this.mark("#om-time button", (one) => one === button);
        });
        this.on("#om-coins", "click", (button) => void this.giveCoins(button));
        this.on("#om-ad", "click", () => {
            this.toggle(false);
            this.showAd();
        });
        this.on<"change", HTMLInputElement>("#om-perf", "change", ({ checked }) => perfMode.set(checked));
        this.on("#om-lock", "click", () => {
            this.forget();
            this.toggle(false);
            this.render();
        });
    }

    private mark(selector: string, on: (button: HTMLElement) => boolean) {
        for (const one of this.el!.querySelectorAll<HTMLElement>(selector)) one.classList.toggle("on", on(one));
    }

    private showTab(tab: Tab) {
        this.tab = tab;
        for (const button of this.el!.querySelectorAll<HTMLElement>("[data-tab]")) {
            const on = button.dataset.tab === tab;
            button.classList.toggle("on", on);
            button.setAttribute("aria-selected", String(on));
        }
        for (const page of this.el!.querySelectorAll<HTMLElement>("[data-page]")) {
            page.hidden = page.dataset.page !== tab;
        }
        this.el!.querySelector(".win-body")?.scrollTo(0, 0);
    }

    /** the slider has moved: the number beside it, and the part of it that is filled */
    private slide(input: HTMLInputElement): number {
        const { min, max, value } = input;
        input.style.setProperty("--at", String((+value - +min) / (+max - +min)));
        this.el!.querySelector(`#${input.id}-v`)!.textContent = value;
        return Number(value);
    }

    /** a word on what a press did */
    private say(text: string) {
        const said = this.el?.querySelector("#om-said");
        if (!said) return;
        said.textContent = text;
        clearTimeout(this.sayTimer);
        this.sayTimer = window.setTimeout(() => (said.textContent = ""), 2600);
    }

    //
    // Items
    //

    private wireItems() {
        this.groups ??= itemGroups();
        const groups = this.el!.querySelector("#om-groups")!;
        for (const [i, { name }] of this.groups.entries()) {
            const button = document.createElement("button");
            button.type = "button";
            button.textContent = name;
            button.addEventListener("click", () => {
                this.group = i;
                search.value = "";
                this.showItems("");
            });
            groups.append(button);
        }
        const search = this.el!.querySelector<HTMLInputElement>("#om-item")!;
        search.addEventListener("input", () => this.showItems(search.value));
        this.on<"submit", HTMLFormElement>("#om-find", "submit", (_form, e) => {
            e.preventDefault();
            // (the name in the code finds everything there is, also what is in none of the groups)
            const text = search.value.trim();
            const type = GameObjectDefs.typeToDefSafe(text) ? text : this.found(text)[0];
            if (type) this.give(type);
            else this.say(text ? "There is no such thing" : "What do you want?");
        });
        this.showItems("");
    }

    private nameOf(type: string) {
        return (GameObjectDefs.typeToDefSafe(type) as { name?: string } | undefined)?.name || type;
    }

    private found(text: string) {
        const all = [...new Set(this.groups!.flatMap(({ types }) => types))];
        return findItems(text, all.map((type) => ({ type, name: this.nameOf(type) })));
    }

    private showItems(text: string) {
        const types = text.trim() ? this.found(text).slice(0, MOST_FOUND) : this.groups![this.group].types;
        const list = this.el!.querySelector(".om-items")!;
        this.el!.querySelectorAll("#om-groups button").forEach((one, i) => {
            one.classList.toggle("on", !text.trim() && i === this.group);
        });
        list.replaceChildren(...types.map((type) => {
            const button = document.createElement("button");
            button.type = "button";
            button.className = "om-item";
            button.dataset.give = type;
            const img = document.createElement("img");
            img.alt = "";
            img.loading = "lazy";
            img.src = helpers.getSvgFromGameType(type);
            img.style.transform = helpers.getCssTransformFromGameType(type);
            const def = GameObjectDefs.typeToDef(type);
            img.classList.toggle("turned", def.type === "melee");
            const name = document.createElement("span");
            name.textContent = this.nameOf(type);
            button.append(img, name);
            button.addEventListener("click", () => this.give(type));
            return button;
        }));
        if (!types.length) list.textContent = "There is no such thing.";
    }

    private give(type: string) {
        const gun = GameObjectDefs.typeToDef(type).type === "gun";
        if (gun) this.pending.giveGun = type;
        else this.pending.spawnLootType = type;
        this.dirty = true;
        this.say(`${this.nameOf(type)}: ${gun ? "in your hands" : "at your feet"}`);
    }

    //
    // The next matches
    //

    private showBots() {
        const { el, botDifficulty, botCount } = this;
        const input = el?.querySelector<HTMLInputElement>("#om-bots");
        if (!input) return;
        this.mark("#om-diff button", ({ dataset }) => BOT_DIFFICULTIES[Number(dataset.i)] === botDifficulty);
        el!.querySelector("#om-diff-note")!.textContent = `${DIFFICULTY_INFO[botDifficulty][1]}.`;
        input.value = String(botCount);
        this.slide(input);
        el!.querySelector("#om-bots-note")!.textContent = "Counts from your next match on.";
    }

    private async setBots(change: { botCount?: number; difficulty?: BotDifficulty }) {
        const answer = await this.ask<OwnerBotsResponse>("bots", change);
        if (answer?.success) {
            const { botCount, difficulty } = answer;
            this.say(
                change.difficulty
                    ? `${DIFFICULTY_INFO[difficulty][0]} bots, ${
                        this.playing ? "right away" : "from your next match on"
                    }`
                    : `${botCount} bots from the next match on`,
            );
        } else if (this.playing && change.botCount !== undefined) {
            // (the server of the match can do it as well)
            this.pending.botCount = change.botCount;
            this.dirty = true;
        } else if (!this.playing) this.say("That did not work. Is the server running?");
    }

    private async giveCoins(button: HTMLButtonElement) {
        button.disabled = true;
        const answer = await this.ask<WalletResponse>("coins", { coins: 1000 });
        button.disabled = false;
        if (answer?.success) {
            this.onWallet(answer.wallet);
            this.say(`You have ${thousands(answer.wallet.coins)} coins now`);
        } else this.say("Coins need an account: sign in first");
    }

    //
    // The match
    //

    /** The message to send this frame, or null when nothing changed */
    takeMsg(): EditMsg | null {
        if (!this.dirty || !this.key) return null;
        this.dirty = false;

        const s = this.state;
        const p = this.pending;
        const msg = new EditMsg();
        msg.ownerKey = this.key;
        msg.godMode = s.godMode;
        msg.noClip = s.noClip;
        msg.teleportToPings = s.teleportToPings;
        msg.zoomEnabled = s.zoomEnabled;
        msg.zoom = s.zoom;
        msg.speedEnabled = s.speedEnabled;
        msg.speed = s.speed;
        msg.gameSpeedEnabled = s.gameSpeedEnabled;
        msg.gameSpeed = s.gameSpeed;
        msg.preventGameStart = s.preventGameStart;
        msg.autoFire = s.autoFire;
        msg.spawnLootType = p.spawnLootType;
        msg.healSelf = p.healSelf;
        msg.skipGas = p.skipGas;
        msg.maxGear = p.maxGear;
        msg.tpRandomPlayer = p.tpRandomPlayer;
        msg.toggleLayer = p.toggleLayer;
        msg.loadNewMap = p.loadNewMap;
        msg.newMapSeed = Math.floor(Math.random() * 2 ** 31);
        msg.promoteToRole = p.promoteToRole;
        msg.promoteToRoleType = p.promoteToRoleType;
        msg.botCount = p.botCount;
        msg.botDifficulty = p.botDifficulty;
        msg.tpBuilding = p.tpBuilding;
        msg.maxGearNew = p.maxGearNew;
        msg.giveGun = p.giveGun;
        msg.summon = p.summon;
        msg.giveCoins = p.giveCoins;

        this.pending = emptyPending();
        return msg;
    }

    /** a new match starts with the saved settings */
    onJoin(watching: boolean) {
        this.playing = !watching;
        this.pending = emptyPending();
        this.dirty = true;
        this.toggle(false);
        this.render();
    }

    /** back on the start screen, or on the way to the next match */
    onLeave() {
        this.playing = false;
        this.toggle(false);
        this.render();
    }

    /** what there is to order depends on where one is */
    onMap(mapName: string) {
        this.mapName = mapName;
        if (this.open) this.render();
    }

    private landmarks() {
        const here = { prismfall: "prism_", northpole: "np_" }[this.mapName];
        return here ? LANDMARKS.filter(([type]) => type.startsWith(here)) : [];
    }
}

export const ownerMenu = new OwnerMenu();
