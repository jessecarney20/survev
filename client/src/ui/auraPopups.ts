import { type AuraEvent, AuraEvents, auraLevel } from "../../../shared/utils/aura.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Localization } from "./localization.ts";

//
// "+35 AURA: Kill, Long shot, Clutch", next to the player when it happens.
//

/** things that happen together are told together (seconds) */
const TOGETHER = 0.1;
const STAYS = 2.7;
const MOST = 3;

export class AuraPopups {
    private readonly root = document.getElementById("ui-aura")!;
    private events: AuraEvent[] = [];
    private wait = 0;
    private shown: Array<{ elem: HTMLElement; left: number }> = [];
    private total = 0;
    private level = 0;

    constructor(private readonly localization: Localization, private readonly audioManager: AudioManager) {
        this.clear();
    }

    /** @param total all of this match so far */
    add(event: AuraEvent, total: number) {
        this.total = total;
        if (this.events.length === 0) this.wait = TOGETHER;
        this.events.push(event);
    }

    update(dt: number) {
        if (this.events.length > 0 && (this.wait -= dt) <= 0) this.show();
        for (const pop of this.shown) {
            const before = pop.left;
            pop.left -= dt;
            if (pop.left < 0.4 && before >= 0.4) pop.elem.classList.add("aura-pop-out");
            if (pop.left <= 0) pop.elem.remove();
        }
        this.shown = this.shown.filter((pop) => pop.left > 0);
    }

    private show() {
        const counts = new Map<AuraEvent, number>();
        for (const event of this.events) counts.set(event, (counts.get(event) ?? 0) + 1);
        this.events = [];
        let sum = 0;
        const list = document.createElement("ul");
        for (const [event, count] of counts) {
            const points = AuraEvents[event] * count;
            sum += points;
            const row = document.createElement("li");
            row.textContent = this.localization.translate(`aura-${event}`) + (count > 1 ? ` ×${count}` : "");
            list.append(row);
        }
        const level = auraLevel(this.total);
        const grows = level > this.level;
        if (grows) {
            this.level = level;
            const row = document.createElement("li");
            row.className = "aura-pop-grows";
            row.textContent = this.localization.translate("aura-grows");
            list.append(row);
        }
        if (grows || sum < 0) {
            this.audioManager.playSound(sum < 0 ? "aura_down_01" : "aura_up_01", { channel: "ui" });
        }
        const elem = document.createElement("div");
        elem.className = `aura-pop ${sum < 0 ? "aura-pop-loss" : "aura-pop-gain"}`;
        const head = document.createElement("div");
        head.className = "aura-pop-sum";
        const number = document.createElement("b");
        number.textContent = sum < 0 ? `−${-sum}` : `+${sum}`;
        const word = document.createElement("span");
        word.textContent = this.localization.translate("aura-word");
        head.append(number, word);
        elem.append(head, list);
        this.root.prepend(elem);
        this.shown.unshift({ elem, left: STAYS });
        for (const old of this.shown.splice(MOST)) old.elem.remove();
    }

    clear() {
        this.events = [];
        this.shown = [];
        this.level = 0;
        this.root.replaceChildren();
    }
}
