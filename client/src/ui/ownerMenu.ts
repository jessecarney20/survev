import { RawGameObjectDefs } from "../../../shared/defs/gameObjectDefs.ts";
import { PrismfallGunDefs } from "../../../shared/defs/gameObjects/prismfallGunDefs.ts";
import { RoleDefs } from "../../../shared/defs/gameObjects/roleDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { BOT_DIFFICULTIES, type BotDifficulty, EditMsg } from "../../../shared/net/editMsg.ts";
import { type TimeOfDay, timeOfDay, TIMES_OF_DAY } from "../daylight.ts";
import { helpers } from "../helpers.ts";
import { offline } from "../offline.ts";
import { perfMode } from "../perfMode.ts";

//
// Owner menu: press F8 in a match (phones: the Owner button). Every change is
// sent with the owner key, and the server ignores it unless the key matches
// secrets.SURVEV_OWNER_KEY. Settings are saved in this browser.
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

const CSS = `
#owner-menu{position:fixed;top:64px;left:50%;transform:translateX(-50%);z-index:2000;width:min(360px,94vw);
max-height:82vh;overflow:auto;background:linear-gradient(180deg,rgba(24,16,22,.96),rgba(12,18,30,.96));color:#f2f5f8;
border:2px solid #f2c94c;border-radius:14px;padding:12px 14px;font:14px/1.4 Roboto,Arial,sans-serif;
box-shadow:0 12px 34px rgba(0,0,0,.55),inset 0 0 0 1px rgba(255,255,255,.04);display:none}
#owner-menu h3{margin:0 0 6px;font-size:17px;color:#f2c94c;display:flex;justify-content:space-between;align-items:center}
#owner-menu h4{margin:12px 0 4px;font-size:12px;letter-spacing:.06em;color:#ff8a80;text-transform:uppercase}
#owner-menu .row{display:flex;align-items:center;gap:8px;margin:5px 0}
#owner-menu label{flex:1;cursor:pointer}
#owner-menu input[type=range]{flex:1}
#owner-menu input[type=text],#owner-menu input[type=password],#owner-menu select{flex:1;min-width:0;padding:6px 8px;
border-radius:6px;border:1px solid #556;background:#1d2533;color:#fff;font-size:14px}
#owner-menu button{padding:7px 10px;border-radius:7px;border:0;background:#2e3b52;color:#fff;font-weight:700;cursor:pointer;font-size:13px}
#owner-menu button:hover{background:#3d4d6b}
#owner-menu button.gold{background:#f2c94c;color:#1a1306}
#owner-menu button.red{background:#c9262f}
#owner-menu .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:6px 0}
#owner-menu .note{font-size:12px;opacity:.7;margin:6px 0 0}
#owner-menu .ok{font-size:12px;color:#7dff9a;min-height:16px}
#owner-menu .val{width:34px;text-align:right;font-variant-numeric:tabular-nums}
#owner-menu .guns{display:grid;grid-template-columns:repeat(3,1fr);gap:6px;margin:6px 0}
#owner-menu button.gun{display:flex;flex-direction:column;align-items:center;gap:1px;padding:6px 4px 5px;
background:linear-gradient(180deg,#243149,#1a2335);border:1px solid #3a4a66}
#owner-menu button.gun:hover{background:linear-gradient(180deg,#2e3e5c,#212c43);border-color:#f2c94c}
#owner-menu button.gun img{width:100%;max-width:84px;height:38px;object-fit:contain;filter:drop-shadow(0 2px 2px rgba(0,0,0,.6))}
#owner-menu button.gun span{font-size:12px;line-height:1.15}
#owner-menu button.gun small{font-size:10px;font-weight:400;opacity:.65}
#owner-menu button.wide{flex:1}
#owner-menu .seg{display:grid;grid-template-columns:repeat(4,1fr);gap:4px;margin:4px 0}
#owner-menu .seg button.on{background:#f2c94c;color:#1a1306}
#owner-menu #om-diff{grid-template-columns:repeat(${BOT_DIFFICULTIES.length},1fr)}
#owner-menu #om-diff button{padding-left:0;padding-right:0}
body.watching #owner-menu-btn{display:none}
#owner-menu-btn{position:fixed;top:45%;left:6px;z-index:1;pointer-events:auto;padding:6px 12px;
border-radius:8px;border:1px solid #f2c94c;background:rgba(14,20,30,.75);color:#f2c94c;font:700 12px Roboto,Arial,sans-serif;opacity:.8}
/* on phones: under the teammates, beside the timers and above the kills */
@media (max-width:850px),(max-width:1050px) and (max-height:500px){#owner-menu-btn{top:110px;left:124px}}
@media (max-width:850px) and (orientation:portrait){#owner-menu-btn{top:130px}}
`;

/** for the "Go to landmark" list: `prism_…` is on Prismfall, `np_…` at the North Pole */
const LANDMARKS: Array<[string, string]> = [
    ["prism_heart", "The Heart"],
    ["prism_heart:south", "The Heart (south entrance)"],
    ["prism_quarry", "Mirror Quarry"],
    ["prism_hollows", "Violet Hollows"],
    ["prism_orrery", "Astral Orrery"],
    ["prism_crossing", "Glasswater Crossing"],
    ["prism_station", "Research Station"],
    ["prism_village", "Emberglass Village"],
    ["prism_village:tree", "Emberglass Village (Christmas tree)"],
    ["prism_tree_giant", "Giant gift tree"],
    ["prism_house_red_01x", "A red house (3D roof)"],
    ["prism_barn_01x", "A barn (3D roof)"],
    ["prism_house_red_01x:in", "Inside a red house"],
    ["prism_house_red_02x:in", "Inside a green house"],
    ["prism_barn_01x:in", "Inside a barn"],
    ["prism_outhouse_01x", "An outhouse"],
    ["prism_shack_01x", "A shack"],
    ["prism_hut_01x", "A hut by the river"],
    ["prism_container_01x", "A shipping container"],
    ["prism_police_01x", "The police station"],
    ["prism_bank_01x", "The bank"],
    ["prism_police_01x:in", "Inside the police station (lockers)"],
    ["prism_police_01x:cells", "The police station's cells"],
    ["prism_bank_01x:in", "Inside the bank vault"],
    ["prism_greenhouse_02", "The greenhouse"],
    ["prism_camp_01", "A woodland camp (campfire)"],
    ["prism_sled_stop", "A snowmobile stop"],
    ["prism_snowcat_pad", "The Snowcat"],
    ["prism_sleigh", "Santa's sleigh"],
    ["prism_pirate_chest", "The pirate chest"],
    ["prism_hedgehog_01", "An anti-tank hedgehog"],
    ["prism_silo", "A grain silo"],
    ["prism_candy_arch_v", "Candy Arch (north)"],
    ["prism_workshop", "Kringle Works"],
    ["prism_workshop:far", "Kringle Works (from the road)"],
    ["prism_crater", "Starfall Crater (Geode Vault)"],
    ["prism_outpost", "Frostbite Outpost (bunker)"],
    ["np_plaza", "Santa's Plaza"],
    ["np_post", "Elf Post Office"],
    ["np_stable", "Reindeer Stables"],
    ["np_pond", "Frozen Pond"],
    ["np_ginger", "Gingerbread House"],
];

/** what kind of gun each new gun is, for the new guns list */
const GUN_KIND: Record<string, string> = {
    candycane_smg: "SMG",
    nutcracker: "Shotgun",
    frostbite_rifle: "Sniper",
    sleighbell: "Machine gun",
    prism_blaster: "Assault rifle",
    icicle_dmr: "Marksman rifle",
    frostmaw: "Frost cannon",
};

const DIFFICULTY_INFO: Record<BotDifficulty, [string, string]> = {
    easy: ["Easy", "Slow to react and miss a lot"],
    normal: ["Normal", "Play like an average player"],
    hard: ["Hard", "Quick and accurate"],
    pro: ["Pro", "Near-perfect aim and very fast reactions"],
    real: ["Real", "A mix like in a real match: beginners, good players and a few very good ones"],
};

const TIME_NAMES: Record<TimeOfDay, string> = {
    auto: "Auto",
    day: "Day",
    golden: "Sunset",
    night: "Night",
};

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

class OwnerMenu {
    el: HTMLDivElement | null = null;
    private button?: HTMLButtonElement;
    private mapName = "";
    /** shows the ad whose turn it is (main.ts) */
    showAd = () => {};
    key = readStorage(KEY_STORAGE) ?? "";
    /** (without a server) the one that comes with the owner's account */
    private accountKey = "";
    dirty = false;

    // aim tools run in your own client only
    aimbot = false;
    spinbot = false;
    esp = false;

    /** slider position for the bots-per-match setting */
    botCount = 50;
    botDifficulty: BotDifficulty = "normal";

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
                botCount: number;
                botDifficulty: BotDifficulty;
            }>;
            this.state = { ...DEFAULT_STATE, ...saved.state };
            this.aimbot = !!saved.aimbot;
            this.spinbot = !!saved.spinbot;
            this.esp = !!saved.esp;
            if (typeof saved.botCount === "number") this.botCount = saved.botCount;
            if (BOT_DIFFICULTIES.includes(saved.botDifficulty!)) this.botDifficulty = saved.botDifficulty!;
        } catch {
            // ignore broken saved settings
        }
    }

    saveSettings() {
        writeStorage(
            SETTINGS_STORAGE,
            JSON.stringify({
                state: this.state,
                aimbot: this.aimbot,
                spinbot: this.spinbot,
                esp: this.esp,
                botCount: this.botCount,
                botDifficulty: this.botDifficulty,
            }),
        );
    }

    init() {
        if (this.el) return;
        const style = document.createElement("style");
        style.textContent = CSS;
        document.head.appendChild(style);

        const el = document.createElement("div");
        el.id = "owner-menu";
        document.body.appendChild(el);
        this.el = el;

        // keep typing and clicks in the menu away from the game controls
        for (
            const evt of ["keydown", "keyup", "mousedown", "mouseup", "pointerdown", "pointerup", "wheel", "touchstart"]
        ) {
            el.addEventListener(evt, (e) => {
                if (evt === "keydown" && (e as KeyboardEvent).key === "F8") return;
                e.stopPropagation();
            });
        }

        window.addEventListener("keydown", (e) => {
            if (e.key === "F8") {
                e.preventDefault();
                this.toggle();
            }
        });

        // phones and tablets have no F8 key, so they get a small button
        const isTouch = window.matchMedia?.("(pointer: coarse)").matches || "ontouchstart" in window;
        if (isTouch) {
            const btn = document.createElement("button");
            btn.id = "owner-menu-btn";
            btn.textContent = "Owner";
            this.button = btn;
            for (const evt of ["touchstart", "pointerdown", "mousedown"]) {
                btn.addEventListener(evt, (e) => e.stopPropagation());
            }
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                this.toggle();
            });
            // (part of the match: gone on the start screen, and under the results)
            (document.getElementById("ui-game") ?? document.body).appendChild(btn);
        }

        this.render();
    }

    /** (without a server) the owner has signed in, or out again */
    onAccount(ownerKey: string) {
        if (ownerKey === this.accountKey) return;
        this.accountKey = ownerKey;
        this.key = ownerKey || (readStorage(KEY_STORAGE) ?? "");
        this.dirty = !!this.key;
        this.render();
    }

    toggle() {
        if (!this.el) return;
        const open = this.el.style.display !== "block";
        this.el.style.display = open ? "block" : "none";
        if (open) this.render();
    }

    perfRow() {
        return `<div class="row"><label><input type="checkbox" id="om-perf" ${
            perfMode.enabled ? "checked" : ""
        }> Performance mode (for slower computers, reloads)</label></div>`;
    }

    wirePerf(el: HTMLElement) {
        el.querySelector<HTMLInputElement>("#om-perf")!.onchange = (e) => {
            perfMode.set((e.target as HTMLInputElement).checked);
        };
    }

    render() {
        const el = this.el;
        if (!el) return;
        // (on a server it is also the way to type in the key)
        if (this.button) this.button.hidden = offline && !this.key;

        if (!this.key) {
            el.innerHTML = `<h3>Owner menu <button id="om-close">✕</button></h3>
                <div class="row"><input id="om-key" type="password" placeholder="Owner key" autocomplete="off"><button class="gold" id="om-save">Unlock</button></div>
                <p class="note">${
                offline
                    ? "It opens by itself when the owner is signed in."
                    : "The owner key is in survev-config.hjson under secrets.SURVEV_OWNER_KEY."
            }</p>
                <h4>Anyone</h4>
                ${this.perfRow()}`;
            el.querySelector<HTMLButtonElement>("#om-close")!.onclick = () => this.toggle();
            const input = el.querySelector<HTMLInputElement>("#om-key")!;
            const save = () => {
                this.key = input.value.trim();
                if (!this.key) return;
                writeStorage(KEY_STORAGE, this.key);
                this.dirty = true;
                this.render();
            };
            el.querySelector<HTMLButtonElement>("#om-save")!.onclick = save;
            input.onkeydown = (e) => {
                if (e.key === "Enter") save();
            };
            this.wirePerf(el);
            return;
        }

        const s = this.state;
        const roleTypes = Object.keys(RoleDefs).sort();
        const lootTypes = Object.keys(RawGameObjectDefs)
            .filter((t) => "lootImg" in RawGameObjectDefs[t])
            .sort();
        const box = (id: string, on: boolean, text: string) =>
            `<div class="row"><label><input type="checkbox" id="${id}" ${on ? "checked" : ""}> ${text}</label></div>`;
        const range = (
            onId: string,
            on: boolean,
            text: string,
            id: string,
            min: number,
            max: number,
            step: number,
            value: number,
        ) => `<div class="row"><label><input type="checkbox" id="${onId}" ${on ? "checked" : ""}> ${text}</label>
            <input type="range" id="${id}" min="${min}" max="${max}" step="${step}" value="${value}"><span class="val" id="${id}-v">${value}</span></div>`;

        const landmarks = this.landmarks();
        el.innerHTML = `<h3>Owner menu <button id="om-close">✕</button></h3>
            <h4>Player</h4>
            ${box("om-god", s.godMode, "God mode")}
            ${box("om-noclip", s.noClip, "Walk through walls")}
            ${box("om-tp", s.teleportToPings, "Teleport to map pings")}
            ${range("om-speed-on", s.speedEnabled, "Run speed", "om-speed", 5, 80, 1, s.speed)}
            ${range("om-zoom-on", s.zoomEnabled, "View range", "om-zoom", 20, 160, 1, s.zoom)}
            <h4>Combat</h4>
            ${box("om-aim", this.aimbot, "Aimbot (locks on to the closest enemy)")}
            ${box("om-auto", s.autoFire, "OP rapid fire (every gun automatic and fast)")}
            ${box("om-esp", this.esp, "ESP (lines to every enemy)")}
            ${box("om-spin", this.spinbot, "Spinbot")}
            <h4>Items</h4>
            <div class="row"><input type="text" id="om-item" list="om-items" placeholder="Item to spawn, e.g. m249"><button class="gold" id="om-spawn">Spawn</button></div>
            <datalist id="om-items">${lootTypes.map((t) => `<option value="${t}">`).join("")}</datalist>
            <div class="grid">
                <button id="om-max" class="gold">Max gear</button>
                <button id="om-heal">Heal me</button>
                <button data-ride="snowmobile">Snowmobile</button>
                <button data-ride="snowmobile_turbo">Turbo snowmobile</button>
                <button data-ride="snowcat" class="gold">Snowcat</button>
                <button data-summon="husky" class="gold">Husky</button>
                <button id="om-coins" title="For the market. You need to be signed in.">1,000 coins</button>
                <button id="om-ad" title="The next ad that comes between two matches">Show an ad</button>
            </div>
            <div class="row"><select id="om-role"><option value="">Remove role</option>${
            roleTypes.map((r) => `<option value="${r}">${r.replace(/_/g, " ")}</option>`).join("")
        }</select><button id="om-role-go">Set role</button></div>
            <h4>New guns</h4>
            <div class="guns">${
            Object.keys(PrismfallGunDefs).map((type) =>
                `<button class="gun" data-gun="${type}" title="Hold the ${
                    PrismfallGunDefs[type].name
                } (full magazine and ammo)"><img src="${helpers.getSvgFromGameType(type)}" alt=""><span>${
                    PrismfallGunDefs[type].name
                }</span><small>${GUN_KIND[type] ?? "Gun"}</small></button>`
            ).join("")
        }</div>
            <div class="row"><button id="om-max-new" class="gold wide">New max (new guns only)</button></div>
            <p class="note">Tap a gun to hold it with a full magazine and ammo. New max gives the best armor, backpack, scope and heals, with the Sleighbell and the Frostbite.</p>
            <h4>Match</h4>
            ${
            landmarks.length
                ? `<div class="row"><select id="om-landmark">${
                    landmarks.map(([type, name]) => `<option value="${type}">${name}</option>`).join("")
                }</select><button class="gold" id="om-landmark-go">Go to landmark</button></div>`
                : ""
        }
            <div class="grid">
                <button id="om-tprand">Teleport to random player</button>
                <button id="om-gas">Skip gas timer</button>
                <button id="om-layer">Switch floor / bunker</button>
                <button id="om-map">New map</button>
                <button data-summon="ice_dragon" class="gold">Call the Ice Dragon</button>
                <button data-summon="frost_golem" class="gold">Wake the Frost Golem</button>
            </div>
            ${box("om-hold", s.preventGameStart, "Hold the match start")}
            ${range("om-gs-on", s.gameSpeedEnabled, "Game speed", "om-gs", 0.25, 3, 0.25, s.gameSpeed)}
            <h4>Bots</h4>
            <div class="row"><label>Bot difficulty</label></div>
            <div class="seg" id="om-diff">${
            BOT_DIFFICULTIES.map((d, i) =>
                `<button data-i="${i}" class="${d === this.botDifficulty ? "on" : ""}">${
                    DIFFICULTY_INFO[d][0]
                }</button>`
            ).join("")
        }</div>
            <p class="note" id="om-diff-note">${
            DIFFICULTY_INFO[this.botDifficulty][1]
        }. Changes the bots in this match and the next ones.</p>
            <div class="row"><label>Bots per match</label>
                <input type="range" id="om-bots" min="0" max="79" step="1" value="${this.botCount}"><span class="val" id="om-bots-v">${this.botCount}</span></div>
            <div class="row"><button class="red" id="om-bots-save">Save for next match</button><span class="ok" id="om-bots-ok"></span></div>
            <h4>This computer</h4>
            <div class="row"><label>Time of day (snow maps)</label></div>
            <div class="seg" id="om-time">${
            TIMES_OF_DAY.map((t) =>
                `<button data-t="${t}" class="${t === timeOfDay.value ? "on" : ""}">${TIME_NAMES[t]}</button>`
            ).join("")
        }</div>
            ${this.perfRow()}
            <div class="grid"><button id="om-lock">Lock menu</button></div>
            <p class="note">F8 (or the Owner button on phones) opens and closes this menu. Your settings are saved in this browser. If nothing happens, the owner key is wrong: press Lock menu and enter it again.</p>`;

        const q = <T extends HTMLElement>(id: string) => el.querySelector<T>(`#${id}`)!;
        const changed = () => {
            this.dirty = true;
            this.saveSettings();
        };
        const check = (
            id: string,
            key: { [K in keyof OwnerState]: OwnerState[K] extends boolean ? K : never }[keyof OwnerState],
        ) => {
            q<HTMLInputElement>(id).onchange = (e) => {
                this.state[key] = (e.target as HTMLInputElement).checked;
                changed();
            };
        };
        const slider = (id: string, key: "zoom" | "speed" | "gameSpeed") => {
            q<HTMLInputElement>(id).oninput = (e) => {
                const v = Number((e.target as HTMLInputElement).value);
                this.state[key] = v;
                q<HTMLSpanElement>(`${id}-v`).textContent = String(v);
                changed();
            };
        };
        const local = (id: string, set: (on: boolean) => void) => {
            q<HTMLInputElement>(id).onchange = (e) => {
                set((e.target as HTMLInputElement).checked);
                this.saveSettings();
            };
        };
        const action = (id: string, fn: () => void) => {
            q<HTMLButtonElement>(id).onclick = () => {
                fn();
                this.dirty = true;
            };
        };

        q<HTMLButtonElement>("om-close").onclick = () => this.toggle();
        check("om-god", "godMode");
        check("om-noclip", "noClip");
        check("om-tp", "teleportToPings");
        check("om-hold", "preventGameStart");
        check("om-auto", "autoFire");
        check("om-zoom-on", "zoomEnabled");
        check("om-speed-on", "speedEnabled");
        check("om-gs-on", "gameSpeedEnabled");
        slider("om-zoom", "zoom");
        slider("om-speed", "speed");
        slider("om-gs", "gameSpeed");
        local("om-aim", (on) => (this.aimbot = on));
        local("om-esp", (on) => (this.esp = on));
        local("om-spin", (on) => (this.spinbot = on));

        const spawn = () => {
            const type = q<HTMLInputElement>("om-item").value.trim();
            if (type && GameObjectDefs.typeToDefSafe(type)) {
                this.pending.spawnLootType = type;
                this.dirty = true;
            }
        };
        q<HTMLButtonElement>("om-spawn").onclick = spawn;
        q<HTMLInputElement>("om-item").onkeydown = (e) => {
            if (e.key === "Enter") spawn();
        };
        q<HTMLButtonElement>("om-role-go").onclick = () => {
            this.pending.promoteToRole = true;
            this.pending.promoteToRoleType = q<HTMLSelectElement>("om-role").value;
            this.dirty = true;
        };

        for (const btn of el.querySelectorAll<HTMLButtonElement>("button[data-ride]")) {
            btn.onclick = () => {
                this.pending.spawnLootType = btn.dataset.ride ?? "";
                this.dirty = true;
            };
        }
        for (const btn of el.querySelectorAll<HTMLButtonElement>("button[data-summon]")) {
            btn.onclick = () => {
                this.pending.summon = btn.dataset.summon ?? "";
                this.dirty = true;
            };
        }
        action("om-max", () => (this.pending.maxGear = true));
        action("om-coins", () => (this.pending.giveCoins = true));
        q<HTMLButtonElement>("om-ad").onclick = () => this.showAd();
        action("om-max-new", () => (this.pending.maxGearNew = true));
        for (const btn of el.querySelectorAll<HTMLButtonElement>("button.gun")) {
            btn.onclick = () => {
                this.pending.giveGun = btn.dataset.gun ?? "";
                this.dirty = true;
            };
        }
        for (const btn of el.querySelectorAll<HTMLButtonElement>("#om-diff button")) {
            btn.onclick = () => {
                const i = Number(btn.dataset.i);
                this.botDifficulty = BOT_DIFFICULTIES[i];
                this.pending.botDifficulty = i;
                this.dirty = true;
                this.saveSettings();
                for (const other of el.querySelectorAll("#om-diff button")) {
                    other.classList.toggle("on", other === btn);
                }
                q<HTMLParagraphElement>("om-diff-note").textContent = `${
                    DIFFICULTY_INFO[this.botDifficulty][1]
                }. Changes the bots in this match and the next ones.`;
            };
        }
        for (const btn of el.querySelectorAll<HTMLButtonElement>("#om-time button")) {
            btn.onclick = () => {
                timeOfDay.value = btn.dataset.t as TimeOfDay;
                for (const other of el.querySelectorAll("#om-time button")) other.classList.toggle("on", other === btn);
            };
        }
        action("om-heal", () => (this.pending.healSelf = true));
        action("om-tprand", () => (this.pending.tpRandomPlayer = true));
        action("om-gas", () => (this.pending.skipGas = true));
        action("om-layer", () => (this.pending.toggleLayer = true));
        action("om-map", () => (this.pending.loadNewMap = true));
        if (landmarks.length) {
            action("om-landmark-go", () => (this.pending.tpBuilding = q<HTMLSelectElement>("om-landmark").value));
        }

        q<HTMLInputElement>("om-bots").oninput = (e) => {
            this.botCount = Number((e.target as HTMLInputElement).value);
            q<HTMLSpanElement>("om-bots-v").textContent = String(this.botCount);
            this.saveSettings();
        };
        action("om-bots-save", () => {
            this.pending.botCount = this.botCount;
            q<HTMLSpanElement>("om-bots-ok").textContent = `Saved: ${this.botCount} bots from the next match`;
        });

        this.wirePerf(el);
        q<HTMLButtonElement>("om-lock").onclick = () => {
            this.key = "";
            writeStorage(KEY_STORAGE, "");
            this.render();
        };
    }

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
    onJoin() {
        this.dirty = true;
    }

    /** what there is to order depends on where one is */
    onMap(mapName: string) {
        this.mapName = mapName;
        if (this.el?.style.display === "block") this.render();
    }

    private landmarks() {
        const here = { prismfall: "prism_", northpole: "np_" }[this.mapName];
        return here ? LANDMARKS.filter(([type]) => type.startsWith(here)) : [];
    }
}

export const ownerMenu = new OwnerMenu();
