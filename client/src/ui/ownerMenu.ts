import { RawGameObjectDefs } from "../../../shared/defs/gameObjectDefs.ts";
import { RoleDefs } from "../../../shared/defs/gameObjects/roleDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { EditMsg } from "../../../shared/net/editMsg.ts";

//
// Owner menu: press F8 in a match. Every change is sent with the owner key,
// and the server ignores it unless the key matches secrets.SURVEV_OWNER_KEY.
//

const STORAGE_KEY = "survev_owner_key";

function loadKey() {
    try {
        return localStorage.getItem(STORAGE_KEY) ?? "";
    } catch {
        return "";
    }
}

function saveKey(key: string) {
    try {
        localStorage.setItem(STORAGE_KEY, key);
    } catch {
        // storage can be blocked; the key then lasts until the page closes
    }
}

const CSS = `
#owner-menu{position:fixed;top:70px;left:50%;transform:translateX(-50%);z-index:2000;width:min(340px,92vw);
max-height:80vh;overflow:auto;background:rgba(14,20,30,.94);color:#f2f5f8;border:2px solid #f2c94c;border-radius:12px;
padding:12px 14px;font:14px/1.4 Roboto,Arial,sans-serif;box-shadow:0 10px 30px rgba(0,0,0,.5);display:none}
#owner-menu h3{margin:0 0 8px;font-size:17px;color:#f2c94c;display:flex;justify-content:space-between;align-items:center}
#owner-menu .row{display:flex;align-items:center;gap:8px;margin:6px 0}
#owner-menu label{flex:1;cursor:pointer}
#owner-menu input[type=range]{flex:1}
#owner-menu input[type=text],#owner-menu input[type=password]{flex:1;min-width:0;padding:6px 8px;border-radius:6px;border:1px solid #556;background:#1d2533;color:#fff;font-size:14px}
#owner-menu button{padding:7px 10px;border-radius:7px;border:0;background:#2e3b52;color:#fff;font-weight:700;cursor:pointer;font-size:13px}
#owner-menu button:hover{background:#3d4d6b}
#owner-menu button.gold{background:#f2c94c;color:#1a1306}
#owner-menu .grid{display:grid;grid-template-columns:1fr 1fr;gap:6px;margin:8px 0}
#owner-menu .note{font-size:12px;opacity:.7;margin:6px 0 0}
#owner-menu .val{width:34px;text-align:right;font-variant-numeric:tabular-nums}
#owner-menu-btn{position:fixed;top:8px;left:50%;transform:translateX(-50%);z-index:1999;padding:6px 12px;
border-radius:8px;border:1px solid #f2c94c;background:rgba(14,20,30,.75);color:#f2c94c;font:700 12px Roboto,Arial,sans-serif;opacity:.8}
#owner-menu hr{border:0;border-top:1px solid #334;margin:10px 0}
`;

class OwnerMenu {
    el: HTMLDivElement | null = null;
    key = loadKey();
    dirty = false;

    // aim tools run in your own client only
    aimbot = false;
    spinbot = false;
    esp = false;

    state = {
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

    // one-shot actions, cleared after sending
    pending = {
        spawnLootType: "",
        addBots: 0,
        removeBots: false,
        healSelf: false,
        skipGas: false,
        maxGear: false,
        tpRandomPlayer: false,
        toggleLayer: false,
        loadNewMap: false,
        promoteToRole: false,
        promoteToRoleType: "",
    };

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
            for (const evt of ["touchstart", "pointerdown", "mousedown"]) {
                btn.addEventListener(evt, (e) => e.stopPropagation());
            }
            btn.addEventListener("click", (e) => {
                e.stopPropagation();
                this.toggle();
            });
            document.body.appendChild(btn);
        }

        this.render();
    }

    toggle() {
        if (!this.el) return;
        const open = this.el.style.display !== "block";
        this.el.style.display = open ? "block" : "none";
        if (open) this.render();
    }

    render() {
        const el = this.el;
        if (!el) return;

        if (!this.key) {
            el.innerHTML = `<h3>Owner menu <button id="om-close">✕</button></h3>
                <div class="row"><input id="om-key" type="password" placeholder="Owner key" autocomplete="off"><button class="gold" id="om-save">Unlock</button></div>
                <p class="note">The owner key is in survev-config.hjson under secrets.SURVEV_OWNER_KEY.</p>`;
            el.querySelector<HTMLButtonElement>("#om-close")!.onclick = () => this.toggle();
            const input = el.querySelector<HTMLInputElement>("#om-key")!;
            const save = () => {
                this.key = input.value.trim();
                if (!this.key) return;
                saveKey(this.key);
                this.dirty = true;
                this.render();
            };
            el.querySelector<HTMLButtonElement>("#om-save")!.onclick = save;
            input.onkeydown = (e) => {
                if (e.key === "Enter") save();
            };
            return;
        }

        const s = this.state;
        const roleTypes = Object.keys(RoleDefs).sort();
        const lootTypes = Object.keys(RawGameObjectDefs)
            .filter((t) => "lootImg" in RawGameObjectDefs[t])
            .sort();

        el.innerHTML = `<h3>Owner menu <button id="om-close">✕</button></h3>
            <div class="row"><label><input type="checkbox" id="om-god" ${
            s.godMode ? "checked" : ""
        }> God mode</label></div>
            <div class="row"><label><input type="checkbox" id="om-noclip" ${
            s.noClip ? "checked" : ""
        }> Walk through walls</label></div>
            <div class="row"><label><input type="checkbox" id="om-tp" ${
            s.teleportToPings ? "checked" : ""
        }> Teleport to map pings</label></div>
            <div class="row"><label><input type="checkbox" id="om-aim" ${
            this.aimbot ? "checked" : ""
        }> Aimbot (locks on to the closest enemy)</label></div>
            <div class="row"><label><input type="checkbox" id="om-auto" ${
            s.autoFire ? "checked" : ""
        }> OP rapid fire (every gun automatic and fast)</label></div>
            <div class="row"><label><input type="checkbox" id="om-esp" ${
            this.esp ? "checked" : ""
        }> ESP (lines to every enemy)</label></div>
            <div class="row"><label><input type="checkbox" id="om-spin" ${
            this.spinbot ? "checked" : ""
        }> Spinbot</label></div>
            <div class="row"><label><input type="checkbox" id="om-hold" ${
            s.preventGameStart ? "checked" : ""
        }> Hold the match start</label></div>
            <hr>
            <div class="row"><label><input type="checkbox" id="om-zoom-on" ${
            s.zoomEnabled ? "checked" : ""
        }> View range</label>
                <input type="range" id="om-zoom" min="20" max="160" value="${s.zoom}"><span class="val" id="om-zoom-v">${s.zoom}</span></div>
            <div class="row"><label><input type="checkbox" id="om-speed-on" ${
            s.speedEnabled ? "checked" : ""
        }> Run speed</label>
                <input type="range" id="om-speed" min="5" max="80" value="${s.speed}"><span class="val" id="om-speed-v">${s.speed}</span></div>
            <div class="row"><label><input type="checkbox" id="om-gs-on" ${
            s.gameSpeedEnabled ? "checked" : ""
        }> Game speed</label>
                <input type="range" id="om-gs" min="0.25" max="3" step="0.25" value="${s.gameSpeed}"><span class="val" id="om-gs-v">${s.gameSpeed}</span></div>
            <hr>
            <div class="row"><input type="text" id="om-item" list="om-items" placeholder="Item to spawn, e.g. m249"><button class="gold" id="om-spawn">Spawn</button></div>
            <div class="row"><select id="om-role"><option value="">Remove role</option>${
            roleTypes.map((r) => `<option value="${r}">${r.replace(/_/g, " ")}</option>`).join("")
        }</select><button id="om-role-go">Set role</button></div>
            <datalist id="om-items">${lootTypes.map((t) => `<option value="${t}">`).join("")}</datalist>
            <div class="grid">
                <button id="om-max" class="gold">Max gear</button>
                <button id="om-heal">Heal me</button>
                <button id="om-gas">Skip gas timer</button>
                <button id="om-tprand">Teleport to random player</button>
                <button id="om-layer">Switch floor / bunker</button>
                <button id="om-map">New map</button>
                <button id="om-lock">Lock menu</button>
            </div>
            <p class="note">F8 (or the Owner button on phones) opens and closes this menu. If nothing happens, the owner key is wrong: press Lock menu and enter it again.</p>`;

        const q = <T extends HTMLElement>(id: string) => el.querySelector<T>(`#${id}`)!;
        const check = (
            id: string,
            key:
                | "godMode"
                | "noClip"
                | "teleportToPings"
                | "zoomEnabled"
                | "speedEnabled"
                | "gameSpeedEnabled"
                | "preventGameStart"
                | "autoFire",
        ) => {
            q<HTMLInputElement>(id).onchange = (e) => {
                this.state[key] = (e.target as HTMLInputElement).checked;
                this.dirty = true;
            };
        };
        const slider = (id: string, key: "zoom" | "speed" | "gameSpeed") => {
            q<HTMLInputElement>(id).oninput = (e) => {
                const v = Number((e.target as HTMLInputElement).value);
                this.state[key] = v;
                q<HTMLSpanElement>(`${id}-v`).textContent = String(v);
                this.dirty = true;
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
        q<HTMLInputElement>("om-aim").onchange = (e) => (this.aimbot = (e.target as HTMLInputElement).checked);
        q<HTMLInputElement>("om-esp").onchange = (e) => (this.esp = (e.target as HTMLInputElement).checked);
        q<HTMLInputElement>("om-spin").onchange = (e) => (this.spinbot = (e.target as HTMLInputElement).checked);
        action("om-map", () => (this.pending.loadNewMap = true));
        q<HTMLButtonElement>("om-role-go").onclick = () => {
            this.pending.promoteToRole = true;
            this.pending.promoteToRoleType = q<HTMLSelectElement>("om-role").value;
            this.dirty = true;
        };
        check("om-zoom-on", "zoomEnabled");
        check("om-speed-on", "speedEnabled");
        check("om-gs-on", "gameSpeedEnabled");
        slider("om-zoom", "zoom");
        slider("om-speed", "speed");
        slider("om-gs", "gameSpeed");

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

        action("om-heal", () => (this.pending.healSelf = true));
        action("om-max", () => (this.pending.maxGear = true));
        action("om-tprand", () => (this.pending.tpRandomPlayer = true));
        action("om-gas", () => (this.pending.skipGas = true));
        action("om-layer", () => (this.pending.toggleLayer = true));
        q<HTMLButtonElement>("om-lock").onclick = () => {
            this.key = "";
            saveKey("");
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
        msg.spawnLootType = p.spawnLootType;
        msg.addBots = Math.min(p.addBots, 50);
        msg.removeBots = p.removeBots;
        msg.healSelf = p.healSelf;
        msg.skipGas = p.skipGas;
        msg.maxGear = p.maxGear;
        msg.tpRandomPlayer = p.tpRandomPlayer;
        msg.toggleLayer = p.toggleLayer;
        msg.preventGameStart = s.preventGameStart;
        msg.autoFire = s.autoFire;
        msg.loadNewMap = p.loadNewMap;
        msg.newMapSeed = Math.floor(Math.random() * 2 ** 31);
        msg.promoteToRole = p.promoteToRole;
        msg.promoteToRoleType = p.promoteToRoleType;

        this.pending = {
            spawnLootType: "",
            addBots: 0,
            removeBots: false,
            healSelf: false,
            skipGas: false,
            maxGear: false,
            tpRandomPlayer: false,
            toggleLayer: false,
            loadNewMap: false,
            promoteToRole: false,
            promoteToRoleType: "",
        };
        return msg;
    }

    /** a new match starts with the saved settings */
    onJoin() {
        this.dirty = true;
    }
}

export const ownerMenu = new OwnerMenu();
