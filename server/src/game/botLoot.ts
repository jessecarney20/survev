import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig } from "../../../shared/gameConfig.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Kit } from "./botLooks.ts";
import type { Loot } from "./objects/loot.ts";

//
// What a bot picks up: only what it can use. Taking more than fits puts the rest
// back on the ground as something new to find, and so does trading an empty gun for
// another one, so a bot that wants just anything never gets away from a pile of loot.
//

const GUN_SLOTS = [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary] as const;
/** the throwables bots know how to use */
const THROWABLES = new Set(["frag", "cryo_grenade", "mirv", "ice_wall"]);
/** a gun nobody has bullets for is worth this much of a loaded one */
const EMPTY = 0.15;
/** ammo this near a gun belongs to it */
const AMMO_NEAR = 9;
/** out of sight means the way there is probably longer than it looks */
const HIDDEN = 1.7;

type Kind = "shotgun" | "sniper" | "other";
type GunValue = { power: number; kind: Kind };

/**
 * How good a gun is in a bot's hands: the damage it keeps up over a whole clip and the
 * reload after it, plus something for a hard first hit. Shotguns only do theirs up close.
 */
const gunValues = new Map<string, GunValue>();
export function gunValue(type: string): GunValue {
    let value = gunValues.get(type);
    if (!value) {
        const def = GameObjectDefs.typeToDef(type, "gun");
        const bullet = GameObjectDefs.typeToDefSafe(def.bulletType);
        const damage = bullet?.type === "bullet" ? bullet.damage * def.bulletCount : 0;
        const shotgun = def.bulletCount > 1 || def.ammo === "12gauge";
        // nobody clicks as fast as some of them could shoot
        const delay = def.fireMode === "single" ? Math.max(def.fireDelay, 0.26) : def.fireDelay;
        // (whoever is frozen solid can't shoot back: worth more than what it does to them)
        const frost = bullet?.type === "bullet" && bullet.frost ? 2 : 1;
        const kept = frost * damage * def.maxClip / (def.maxClip * delay + def.reloadTime);
        value = {
            power: kept * (shotgun ? 0.7 : 1) + Math.min(40, damage * 0.35),
            kind: shotgun ? "shotgun" : damage > 50 && def.fireMode === "single" ? "sniper" : "other",
        };
        gunValues.set(type, value);
    }
    return value;
}

/** what a melee weapon does to somebody in a second; a long reach is worth something too */
function blow(type: string): number {
    const { damage, attack } = GameObjectDefs.typeToDef(type, "melee");
    return (damage * attack.damageTimes.length) / attack.cooldownTime * (1 + attack.rad * 0.25);
}

/** what a gun is worth to somebody who likes to play that way */
const TASTE: Record<Kit, Record<Kind, number>> = {
    any: { shotgun: 1, sniper: 1, other: 1 },
    rush: { shotgun: 1.25, sniper: 0.6, other: 1.1 },
    hunt: { shotgun: 1.1, sniper: 1.5, other: 0.85 },
    snipe: { shotgun: 0.8, sniper: 2, other: 0.85 },
};

/** how good two guns are together: one of each is better than two of a kind, unless that is the plan */
export function pairValue(a: GunValue | null, b: GunValue | null, kit: Kit = "any"): number {
    const [first, second] = [a, b].map((gun) => gun ? gun.power * TASTE[kit][gun.kind] : 0);
    const twins = a?.kind === b?.kind && a?.kind !== "other" && !(kit === "snipe" && a?.kind === "sniper");
    return first + second - (twins ? Math.min(first, second) * 0.5 : 0);
}

export class BotLoot {
    constructor(private readonly bot: AiBot) {}

    /** the gun in a slot, worth little once there is nothing left to shoot with it */
    private held(slot: number): GunValue | null {
        const p = this.bot.player;
        const { type, ammo } = p.weapons[slot];
        const def = type ? GameObjectDefs.typeToDef(type) : undefined;
        if (def?.type !== "gun") return null;
        const value = gunValue(type);
        return ammo > 0 || def.ammoInfinite || this.inBag(def.ammo) > 0
            ? value
            : { ...value, power: value.power * EMPTY };
    }

    private inBag(type: string): number {
        const { invManager } = this.bot.player;
        return invManager.isValid(type) ? invManager.get(type) : 0;
    }

    private spaceFor(type: string): number {
        const { invManager } = this.bot.player;
        return invManager.isValid(type) ? invManager.getMaxCapacity(type) - invManager.get(type) : 0;
    }

    /** the gun this would replace, if both hands are full and it is worth the trade */
    trade(loot: Loot): { slot: number; gain: number } | null {
        const p = this.bot.player;
        const def = GameObjectDefs.typeToDef(loot.type);
        if (def.type !== "gun" || GUN_SLOTS.some((s) => !p.weapons[s].type)) return null;
        // (the server does not take a second one of the gun in hand)
        if (GUN_SLOTS.some((s) => p.weapons[s].type === loot.type || p.weapons[s].type === def.dualWieldType)) {
            return null;
        }
        const loaded = loot.isPreloadedGun || def.ammoInfinite || this.inBag(def.ammo) > 0
            || this.bot.game.lootBarn.loots.some((l) =>
                l.type === def.ammo && !l.destroyed && util.sameLayer(l.layer, loot.layer)
                && v2.distance(l.pos, loot.pos) < AMMO_NEAR
            );
        const value = gunValue(loot.type);
        const its = loaded ? value : { ...value, power: value.power * EMPTY };
        const [a, b] = GUN_SLOTS.map((s) => this.held(s));
        const { kit } = this.bot.manner;
        const now = pairValue(a, b, kit);
        const [first, second] = [pairValue(its, b, kit), pairValue(a, its, kit)];
        const best = Math.max(first, second);
        // a clear step up, or it isn't worth the time
        if (best < now * 1.1 || best < now + 10) return null;
        return { slot: first > second ? GUN_SLOTS[0] : GUN_SLOTS[1], gain: best - now };
    }

    /** how much we want something: 0 is not at all, somebody without a gun wants one for 5 */
    worth(loot: Loot): number {
        const p = this.bot.player;
        if (loot.destroyed || (loot.ownerId !== 0 && loot.ownerId !== p.__id)) return 0;
        const { type } = loot;
        const def = GameObjectDefs.typeToDef(type);
        switch (def.type) {
            case "gun": {
                if (gunValue(type).power <= 0) return 0;
                const held = GUN_SLOTS.filter((s) => p.weapons[s].type);
                // a second pistol of the same sort goes in the other hand
                if (def.dualWieldType && held.some((s) => p.weapons[s].type === type)) return 1.2;
                if (held.length < 2) return this.bot.guns().length ? 3 : 5;
                const trade = this.trade(loot);
                return trade ? Math.min(2.5, 1.2 + trade.gain / 40) : 0;
            }
            case "ammo": {
                const space = this.spaceFor(type);
                if (space <= 0) return 0;
                const guns = GUN_SLOTS.filter((s) => {
                    const gun = p.weapons[s].type && GameObjectDefs.typeToDef(p.weapons[s].type);
                    return gun && gun.type === "gun" && gun.ammo === type;
                });
                // for the guns we have; before there are two, anything might turn out useful
                if (!guns.length) return GUN_SLOTS.some((s) => !p.weapons[s].type) ? 0.4 : 0;
                const full = 1 - space / (space + this.inBag(type));
                return full < 0.25 ? 1.8 : full < 0.6 ? 1 : space > loot.count ? 0.5 : 0;
            }
            case "helmet":
            case "chest":
            case "backpack": {
                if (def.type === "helmet" && p.hasRoleHelmet) return 0;
                const mine = p.getGearQuality(p[def.type]);
                return p.getGearQuality(type) <= mine ? 0 : mine > 0 ? 1.6 : 2.2;
            }
            case "heal":
            case "boost":
                return this.spaceFor(type) > 0 ? 1.5 : 0;
            case "throwable":
                return THROWABLES.has(type) && this.spaceFor(type) > 0 ? 0.8 : 0;
            case "scope":
                return this.spaceFor(type) > 0 && def.level > this.scopeLevel() ? 0.6 : 0;
            case "melee":
                // (not for the looks: only something that hits harder than what they have)
                return blow(type) > blow(p.weapons[GameConfig.WeaponSlot.Melee].type) * 1.15 ? 0.7 : 0;
        }
        return 0;
    }

    private scopeLevel(): number {
        const def = GameObjectDefs.typeToDefSafe(this.bot.player.scope);
        return def?.type === "scope" ? def.level : 1;
    }

    /** the best thing to pick up around here */
    find(range: number, skip: ReadonlySet<number>): Loot | null {
        const { game, player: p } = this.bot;
        const ranked: Array<{ cost: number; loot: Loot }> = [];
        for (const loot of game.lootBarn.loots) {
            if (loot.destroyed || skip.has(loot.__id) || !util.sameLayer(loot.layer, p.layer)) continue;
            const dist = v2.distance(loot.pos, p.pos);
            if (dist > range || !this.bot.senses.sees(loot)) continue;
            if (!this.bot.squad.near(loot.pos) || this.bot.squad.taken(loot)) continue;
            const worth = this.worth(loot);
            if (worth > 0) ranked.push({ cost: (dist + 1) / worth, loot });
        }
        ranked.sort((a, b) => a.cost - b.cost);
        let best: Loot | null = null;
        let bestCost = Infinity;
        for (const { cost, loot } of ranked.slice(0, 5)) {
            if (cost >= bestCost) break;
            const total = this.bot.lineOfSight(p.pos, loot.pos) ? cost : cost * HIDDEN;
            if (total >= bestCost) continue;
            bestCost = total;
            best = loot;
        }
        return best;
    }

    /**
     * Standing next to `loot`: is what the pick-up key takes (the closest thing) it, or at
     * least something else we want? The gun it replaces has to be the one in hand.
     */
    take(loot: Loot): boolean {
        const closest = this.bot.player.getClosestLoot();
        if (!closest || (closest !== loot && this.worth(closest) <= 0)) return false;
        // (the player in our squad was faster)
        if (this.bot.squad.taken(closest)) return false;
        const trade = this.trade(closest);
        if (!trade) return true;
        this.bot.equip(trade.slot);
        return this.bot.player.curWeapIdx === trade.slot;
    }
}
