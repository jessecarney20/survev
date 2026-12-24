import $ from "jquery";
import { Input } from "../../../shared/gameConfig.ts";
import { device } from "../device.ts";
import { InputType, type InputValue, MouseButton } from "../input.ts";
import type { InputBinds } from "../inputBinds.ts";
import type { Localization } from "./localization.ts";
import { MenuModal } from "./menuModal.ts";

// The guide behind "How to Play" (index.html, #modal-guide): the basics, the controls with a
// drawn keyboard and mouse that show the player's own keys, and a picture card for everything
// there is to find on the island. On phones the controls are shown on a picture of the screen.

const ROWS = ["1234567890", "QWERTYUIOP", "ASDFGHJKL", "ZXCVBNM"];

/** what lights up on the keyboard in which colour (the legend below it has the same names) */
const GROUPS: Array<[string, Input[]]> = [
    ["move", [Input.MoveUp, Input.MoveLeft, Input.MoveDown, Input.MoveRight]],
    ["use", [Input.Interact, Input.Loot, Input.Use, Input.Revive]],
    ["reload", [Input.Reload]],
    ["weapon", [
        Input.EquipPrimary,
        Input.EquipSecondary,
        Input.EquipMelee,
        Input.EquipThrowable,
        Input.EquipLastWeap,
        Input.StowWeapons,
        Input.SwapWeapSlots,
        Input.EquipOtherGun,
        Input.EquipNextWeap,
        Input.EquipPrevWeap,
    ]],
    ["heal", [Input.UseBandage, Input.UseHealthKit, Input.UseSoda, Input.UsePainkiller]],
    ["map", [Input.ToggleMap, Input.CycleUIMode]],
    ["talk", [Input.EmoteMenu, Input.TeamPingMenu, Input.TeamPingSingle]],
    ["cancel", [Input.Cancel]],
];

function drawKeys(binds: InputBinds) {
    /** the colour of a key or a mouse button */
    const colours: Record<string, string> = {};
    const name = (bind: InputValue) => `${bind.type}:${bind.code}`;
    for (const [group, inputs] of GROUPS) {
        for (const input of inputs) {
            const bind = binds.getBind(input);
            if (bind) colours[name(bind)] = group;
        }
    }
    const keyboard = document.getElementById("guide-keyboard")!;
    keyboard.textContent = "";
    for (const row of ROWS) {
        const line = document.createElement("div");
        for (const letter of row) {
            const key = document.createElement("i");
            key.textContent = letter;
            // (the codes of letters and digits are their characters')
            key.className = colours[`${InputType.Key}:${letter.charCodeAt(0)}`] ?? "";
            line.appendChild(key);
        }
        keyboard.appendChild(line);
    }
    const fire = binds.getBind(Input.Fire);
    for (const side of ["left", "right"] as const) {
        const button = `${InputType.MouseButton}:${side === "left" ? MouseButton.Left : MouseButton.Right}`;
        const shoots = fire && name(fire) === button;
        document.getElementById(`guide-mouse-${side}`)!.className = shoots ? "fire" : colours[button] ?? "";
    }
}

/** "W, A, S, D" as four keys, everything else as one */
function drawChips(guide: JQuery) {
    guide.find(".guide-rows .help-control").each((_, el) => {
        const text = el.textContent?.trim() ?? "";
        const keys = /^\S(, \S)+$/.test(text) ? text.split(", ") : [text];
        el.textContent = "";
        for (const key of keys) {
            const chip = document.createElement("kbd");
            chip.textContent = key;
            el.appendChild(chip);
        }
    });
}

/** phones have no F key, but a button that comes up when there is something to do */
function dropKeys(guide: JQuery, localization: Localization) {
    guide.find(".guide-card kbd").each((_, el) => el.replaceWith(localization.translate("guide-touch-use")));
}

/** opens the guide at one of its pages, and at one of the cards there (by the name of its picture) */
export let openGuide = (_tab: string, _card?: string) => {};

export function setupGuide(inputBinds: InputBinds, localization: Localization) {
    const guide = $("#modal-guide");
    const modal = new MenuModal(guide);
    const body = guide.find("#guide-body");
    guide.toggleClass("touch", device.touch);

    const open = (tab: string) => {
        guide.find("#guide-tabs button").each((_, el) => {
            const on = el.dataset.tab === tab;
            el.classList.toggle("on", on);
            el.setAttribute("aria-selected", String(on));
        });
        guide.find("section").each((_, el) => {
            el.hidden = el.dataset.tab !== tab;
        });
        body.scrollTop(0);
    };
    guide.find("#guide-tabs button").on("click", (e) => open((e.currentTarget as HTMLElement).dataset.tab!));

    const onKey = (e: JQuery.KeyDownEvent) => {
        if (e.key === "Escape") modal.hide();
    };
    modal.onShow(() => {
        // the pictures load when they are first wanted
        guide.find("img[data-src]").each((_, el) => {
            (el as HTMLImageElement).src = el.dataset.src!;
            el.removeAttribute("data-src");
        });
        drawKeys(inputBinds);
        drawChips(guide);
        if (device.touch) dropKeys(guide, localization);
        open("basics");
        $(document).on("keydown", onKey);
    });
    modal.onHide(() => $(document).off("keydown", onKey));
    $("#btn-help").on("click", () => {
        modal.show();
        return false;
    });
    openGuide = (tab, card) => {
        modal.show();
        open(tab);
        const picture = guide.find(`section[data-tab="${tab}"] img[src$="/${card}.webp"]`)[0];
        const at = picture?.closest<HTMLElement>(".guide-card");
        if (at) body.scrollTop(at.offsetTop - at.parentElement!.offsetTop);
    };
}
