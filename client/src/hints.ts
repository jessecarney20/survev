import type { GunDef } from "../../shared/defs/gameObjects/gunDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { Action, Anim, GasMode, Input, WeaponSlot } from "../../shared/gameConfig.ts";
import { util } from "../../shared/utils/util.ts";
import { v2 } from "../../shared/utils/v2.ts";
import type { ConfigManager } from "./config.ts";
import { device } from "./device.ts";
import type { Gas } from "./gas.ts";
import { InputType, MouseButton } from "./input.ts";
import type { InputBinds } from "./inputBinds.ts";
import { type LessonId, Lessons, type Sight } from "./lessons.ts";
import type { LootBarn } from "./objects/loot.ts";
import type { Player } from "./objects/player.ts";
import type { Localization } from "./ui/localization.ts";

//
// Shows the hints for new players (lessons.ts says which, and when): a small card above the
// health bar with the player's own keys, and a ring round the thing it is about. On phones it
// says what the thumbs do.
//

/** the keys on the card, and what gets a ring. `heal` depends on what they carry */
const ABOUT: Record<LessonId, { keys?: Input[]; ring?: string }> = {
    zone: { ring: "#ui-map-container" },
    heal: {},
    reload: { keys: [Input.Reload], ring: "#ui-current-clip" },
    equip: { ring: "" },
    move: { keys: [Input.MoveUp, Input.MoveLeft, Input.MoveDown, Input.MoveRight] },
    gun: { keys: [Input.Interact] },
    crates: { keys: [Input.Fire] },
    shoot: { keys: [Input.Fire] },
    boost: {},
    throw: { keys: [Input.EquipThrowable], ring: "#ui-weapon-id-4" },
    swap: { keys: [Input.EquipPrimary, Input.EquipSecondary], ring: "#ui-weapon-id-1, #ui-weapon-id-2" },
    map: { keys: [Input.ToggleMap], ring: "#ui-map-container" },
};

/** on phones: which thumb it is about */
const THUMBS: Partial<Record<LessonId, "left" | "right">> = { move: "left", crates: "right", shoot: "right" };

const DRINKS = ["soda", "painkiller"] as const;
/** seconds the red zone may still wait when somebody outside is told about it */
const SOON = 20;
/** a gun this close is on the screen, whatever its size */
const NEAR = 13;

const MOUSE = (right: boolean) =>
    `<svg class="hint-mouse" viewBox="0 0 24 34"><rect x="1.5" y="1.5" width="21" height="31" rx="10.5"/>`
    + `<path class="on" d="${right ? "M12 3v12h9v-3a9 9 0 0 0-9-9z" : "M12 3v12H3v-3a9 9 0 0 1 9-9z"}"/>`
    + `<path d="M12 2v13M2 15h20"/></svg>`;
const THUMB = (side: string) => `<span class="hint-thumb ${side}"><i></i></span>`;

export class Hints {
    private lessons: Lessons;
    private card?: HTMLElement;
    private hint?: LessonId;
    private rings: Element[] = [];
    private gunNear = false;
    private look = 0;
    private praise = 0;

    constructor(
        private config: ConfigManager,
        private localization: Localization,
        private inputBinds: InputBinds,
    ) {
        const learned = { ...config.get("lessons") };
        this.lessons = new Lessons(learned, () => this.config.set("lessons", { ...learned }));
    }

    /** @param busy something else has their attention: results, a menu, somebody else's match */
    update(dt: number, player: Player, gas: Gas, lootBarn: LootBarn, busy: boolean, bigMap: boolean) {
        if (!this.config.get("hints")) {
            this.show(undefined, player);
            return;
        }
        this.praise -= dt;
        this.look -= dt;
        if (this.look <= 0) {
            this.look = 0.25;
            this.gunNear = this.isGunNear(player, lootBarn);
        }
        const { hint, well } = this.lessons.update(dt, this.see(player, gas, busy, bigMap));
        if (well) {
            this.praise = 0.9;
            this.card?.classList.add("well");
        } else if (this.praise <= 0 || (hint && hint !== this.hint)) {
            this.show(hint, player);
        }
    }

    private see(player: Player, gas: Gas, busy: boolean, bigMap: boolean): Sight {
        const { m_localData: mine, m_netData: net } = player;
        const has = (item: string) => mine.m_inventory[item] ?? 0;
        const guns = [WeaponSlot.Primary, WeaponSlot.Secondary].map((slot) => {
            const weapon = mine.m_weapons[slot];
            const def = weapon?.type ? (GameObjectDefs.typeToDefSafe(weapon.type) as GunDef | undefined) : undefined;
            return def && { loaded: weapon.ammo, size: def.maxClip, spare: has(def.ammo) };
        });
        const left = gas.duration * (1 - gas.circleT);
        const coming = gas.mode === GasMode.Moving || (gas.mode === GasMode.Waiting && left < SOON);
        const usingItem = player.m_action.type === Action.UseItem;
        return {
            free: !busy && !bigMap && !net.m_dead && !net.m_downed && !player.aloft && !player.vehicle,
            pos: player.m_pos,
            action: player.m_action.type,
            using: usingItem ? player.m_action.item : "",
            health: mine.m_health,
            boost: mine.m_boost,
            slot: mine.m_curWeapIdx,
            guns,
            punching: player.currentAnim() === Anim.Melee,
            gunNear: this.gunNear,
            bandages: has("bandage"),
            medkits: has("healthkit"),
            drinks: has("soda") + has("painkiller"),
            throwables: mine.m_weapons[WeaponSlot.Throwable]?.type ? 1 : 0,
            late: coming && v2.distance(player.m_pos, gas.circleNew.pos) > gas.circleNew.rad,
            bigMap,
        };
    }

    private isGunNear(player: Player, lootBarn: LootBarn) {
        return lootBarn.lootPool.m_getPool().some((loot) =>
            loot.active && util.sameLayer(loot.layer, player.layer)
            && v2.distance(loot.pos, player.m_pos) < NEAR
            && GameObjectDefs.typeToDefSafe(loot.type)?.type === "gun"
        );
    }

    /** what the hint is about: the medicine or the gun they have */
    private about(hint: LessonId, player: Player): { keys: Input[]; ring: string; text: string } {
        const { m_inventory: items, m_weapons: weapons, m_health: health } = player.m_localData;
        const about = { keys: ABOUT[hint].keys ?? [], ring: ABOUT[hint].ring ?? "", text: `hint-${hint}` };
        if (hint === "heal") {
            // (a med kit is for when it is worth it)
            const kit = items.healthkit > 0 && (!items.bandage || health < 45);
            about.keys = [kit ? Input.UseHealthKit : Input.UseBandage];
            about.ring = kit ? "#ui-loot-healthkit" : "#ui-loot-bandage";
            about.text = kit ? "hint-medkit" : "hint-bandage";
        } else if (hint === "boost") {
            const drink = DRINKS.find((item) => items[item] > 0) ?? "soda";
            about.keys = [drink === "soda" ? Input.UseSoda : Input.UsePainkiller];
            about.ring = `#ui-loot-${drink}`;
            about.text = `hint-${drink}`;
        } else if (hint === "equip") {
            const second = !weapons[WeaponSlot.Primary]?.type;
            about.keys = [second ? Input.EquipSecondary : Input.EquipPrimary];
            about.ring = second ? "#ui-weapon-id-2" : "#ui-weapon-id-1";
        }
        return about;
    }

    private show(hint: LessonId | undefined, player: Player) {
        if (hint === this.hint && !this.card?.classList.contains("well")) return;
        this.hint = hint;
        for (const el of this.rings) el.classList.remove("hint-ring");
        this.rings = [];
        if (!hint) {
            this.card?.classList.remove("on", "well");
            return;
        }

        const { keys, ring, text } = this.about(hint, player);
        if (ring) this.rings = [...document.querySelectorAll(ring)];
        for (const el of this.rings) el.classList.add("hint-ring");
        const card = this.card ??= document.getElementById("ui-hint")!;
        const words = (device.touch && this.localization.translate(`${text}-touch`))
            || this.localization.translate(text);
        const thumb = THUMBS[hint];
        card.innerHTML = device.touch
            ? thumb ? THUMB(thumb) : ""
            : `<span class="hint-keys${keys.length === 4 ? " four" : ""}">${
                keys.map((k) => this.key(k)).join("")
            }</span>`;
        const line = document.createElement("span");
        line.className = "hint-words";
        line.textContent = words;
        card.append(line);
        card.classList.remove("on", "well");
        // (the animation starts again)
        void card.offsetWidth;
        card.classList.add("on");
    }

    private key(input: Input) {
        const bind = this.inputBinds.getBind(input)
            ?? (input === Input.Interact ? this.inputBinds.getBind(Input.Loot) : null);
        if (
            bind?.type === InputType.MouseButton && (bind.code === MouseButton.Left || bind.code === MouseButton.Right)
        ) {
            return MOUSE(bind.code === MouseButton.Right);
        }
        const key = document.createElement("kbd");
        const name = bind?.toString() ?? "?";
        key.textContent = this.localization.translate(name) || name;
        return key.outerHTML;
    }

    free() {
        for (const el of this.rings) el.classList.remove("hint-ring");
        this.card?.classList.remove("on", "well");
    }
}
