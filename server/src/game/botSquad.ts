import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig, type InventoryItem } from "../../../shared/gameConfig.ts";
import * as net from "../../../shared/net/net.ts";
import { DropState } from "../../../shared/utils/sleighDrop.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Loot } from "./objects/loot.ts";
import type { Player } from "./objects/player.ts";

//
// Playing in a squad: stay together, back up whoever is in a fight, get them on their feet
// again. With a real player in the squad that is who the others go with: they jump when that
// player jumps, come when they are called (a ping on the map), hand over a few bandages when
// asked, and give a shout when they see somebody.
//

/** with nothing to do and further apart than this: back together */
const APART = 15;
/** too far away to be of any help: drop everything and catch up */
const LOST = 40;
/** as close as they get before they do something else again */
const CLOSE = 8;
/** how far they go to help somebody up, or in a fight */
const HELP = 70;
/** so much closer somebody else has to be to take over from whoever is on the way */
const AHEAD = 4;
/** nobody goes further than this from the others for something to pick up */
const REACH = 30;
/** what lies this close to a real player is theirs for so many seconds */
const THEIRS = 7;
const THEIR_TIME = 9;
/** seconds between two shouts */
const HUSH = 7;

export class BotSquad {
    /** somebody of us who is down, and we are the one who goes */
    patient: Player | null = null;
    /** where a real player in the squad wants us */
    private call: { pos: Vec2; until: number } | null = null;
    /** on the way back to the others */
    private following = false;
    /** where we stand while the others look round */
    private post: { pos: Vec2; until: number } | null = null;
    /** how much damage each of the others has taken, and when that last went up */
    private readonly hurt = new Map<number, { taken: number; at: number }>();
    /** whoever the others are up against */
    private readonly foes = new Set<number>();
    private spoke = -99;
    private down = false;
    /** things next to a real player (their ids), and since when */
    private readonly offered = new Map<number, number>();
    /** bringing somebody what they asked for */
    private gift: { to: Player; item: InventoryItem; until: number } | null = null;

    constructor(private readonly bot: AiBot) {}

    /** the others who are still in the match, on their feet or not */
    get mates(): Player[] {
        const { player: p } = this.bot;
        return p.group ? p.group.livingPlayers.filter((m) => m !== p && !m.disconnected) : [];
    }

    /** the real player we play with */
    get human(): Player | null {
        return this.mates.find((m) => !m.client.isAiBot) ?? null;
    }

    /** who the squad goes with: a real player if there is one, or the first of us who is up */
    get leader(): Player | null {
        const up = this.bot.player.group?.livingPlayers.filter((m) => !m.downed && !m.disconnected) ?? [];
        return up.find((m) => !m.client.isAiBot) ?? up[0] ?? null;
    }

    /** the leader, if that is somebody else and not up in the air */
    get ahead(): Player | null {
        const { leader } = this;
        return leader && leader !== this.bot.player && !leader.aloft ? leader : null;
    }

    /** the others are fighting this one */
    wants(other: Player) {
        return this.foes.has(other.__id);
    }

    /** a few times a second */
    think() {
        const { bot } = this;
        const { game, player: p, clock } = bot;
        this.foes.clear();
        const going = this.patient;
        this.patient = null;
        const { mates } = this;
        for (const mate of mates) {
            const known = this.hurt.get(mate.__id);
            if (!known) {
                this.hurt.set(mate.__id, { taken: mate.damageTaken, at: -99 });
            } else if (mate.damageTaken > known.taken + 0.5) {
                known.taken = mate.damageTaken;
                known.at = clock;
            }
            const foe = this.foeOf(mate);
            if (foe) this.foes.add(foe.__id);
        }
        if (this.call && clock > this.call.until) this.call = null;
        if (this.gift && (clock > this.gift.until || this.gift.to.dead)) this.gift = null;

        // somebody is down: whoever is closest and not busy goes there
        if (this.busy) return;
        const { gas } = game;
        for (const mate of mates) {
            const dist = v2.distance(mate.pos, p.pos);
            if (!mate.downed || dist > HELP || !util.sameLayer(mate.layer, p.layer)) continue;
            if (mate.actionType === GameConfig.Action.Revive && p.playerBeingRevived !== mate) continue;
            if (v2.distance(mate.pos, gas.currentPos) > gas.currentRad + 4) continue;
            // (whoever is on the way goes on, unless somebody else is a lot closer)
            const way = dist - (going === mate ? AHEAD : 0);
            const closer = mates.some((m) => {
                const other = game.botBarn.of(m)?.squad;
                if (!other || m.downed || other.busy) return false;
                const theirs = v2.distance(m.pos, mate.pos) - (other.patient === mate ? AHEAD : 0);
                return theirs < way || (theirs === way && m.__id < p.__id);
            });
            if (closer) continue;
            this.patient = mate;
            if (dist > 8) this.say("ping_coming", mate.pos);
            return;
        }
    }

    /** in a fight ourselves */
    private get busy() {
        const { bot } = this;
        return bot.visible || bot.clock - bot.hurtTime < 1.4;
    }

    /** who somebody of us is fighting right now */
    private foeOf(mate: Player): Player | null {
        const { game, clock } = this.bot;
        const other = game.botBarn.of(mate);
        if (other?.visible && other.target && !other.target.dead) return other.target;
        const by = mate.lastDamagedBy;
        const recent = clock - (this.hurt.get(mate.__id)?.at ?? -99) < 3;
        return recent && by && !by.dead && by.teamId !== mate.teamId ? by : null;
    }

    /** nobody in sight: what the squad needs from us right now, null for nothing */
    act(dt: number, msg: net.InputMsg): Vec2 | null {
        const { bot, patient } = this;
        const p = bot.player;
        if (p.actionType === GameConfig.Action.Revive) {
            bot.doing = "revive";
            return v2.create(0, 0);
        }
        if (patient?.downed && !patient.dead) {
            bot.doing = "to the rescue";
            if (v2.distance(patient.pos, p.pos) > 2.4) return bot.goTo(patient.pos, 1.8);
            msg.addInput(p.actionType === GameConfig.Action.None ? GameConfig.Input.Revive : GameConfig.Input.Cancel);
            return v2.create(0, 0);
        }
        if (bot.guns().length && p.health > 30) {
            for (const mate of this.mates) {
                const dist = v2.distance(mate.pos, p.pos);
                const foe = dist < HELP && dist > 8 && !mate.downed ? this.foeOf(mate) : null;
                if (!foe || !util.sameLayer(mate.layer, p.layer)) continue;
                // next to them, not behind them
                bot.doing = "back up";
                const way = v2.normalizeSafe(v2.sub(foe.pos, mate.pos), v2.create(1, 0));
                return bot.goTo(v2.add(mate.pos, v2.mul(v2.perp(way), this.side * 5)), 3);
            }
        }
        if (this.gift) return this.give(this.gift.to, this.gift.item);
        if (this.call) {
            bot.doing = "called";
            const way = v2.distance(this.call.pos, p.pos);
            if (way > 4) return bot.goTo(this.call.pos, 3);
            this.call.until = Math.min(this.call.until, bot.clock + 3);
            return bot.fidget(dt, this.call.pos);
        }
        return null;
    }

    /** no gun, and somebody with one is after us: to one of the others who has one */
    helper(threat: Vec2): Player | null {
        const { bot } = this;
        const p = bot.player;
        const [closest] = this.mates
            .filter((m) =>
                !m.downed && util.sameLayer(m.layer, p.layer) && bot.hasGun(m) && v2.distance(m.pos, p.pos) < HELP
                && v2.distance(m.pos, threat) > 8
            )
            .sort((a, b) => v2.distance(a.pos, p.pos) - v2.distance(b.pos, p.pos));
        return closest ?? null;
    }

    /** too far behind: nothing on the ground is worth that */
    catchUp(): Vec2 | null {
        const leader = this.ahead;
        if (!leader) return null;
        const dist = v2.distance(leader.pos, this.bot.player.pos);
        if (dist > LOST) this.following = true;
        else if (dist < LOST * 0.5) return null;
        return this.following ? this.walkWith(leader) : null;
    }

    /** nothing to do: with the others. Null for whoever leads: they decide where to */
    along(dt: number): Vec2 | null {
        const { bot } = this;
        const leader = this.ahead;
        if (!leader) return null;
        const p = bot.player;
        const dist = v2.distance(leader.pos, p.pos);
        const moving = v2.length(leader.moveVel) > 2;
        this.following = dist > (this.following ? CLOSE : APART) || (moving && dist > CLOSE * 0.6)
            || !util.sameLayer(leader.layer, p.layer);
        if (this.following) {
            this.post = null;
            return this.walkWith(leader);
        }
        // they have stopped: so do we, each on their own side, with a look round now and then
        bot.doing = "with the squad";
        const { post, side } = this;
        if (!post || bot.clock > post.until || v2.distance(post.pos, leader.pos) > APART) {
            const turn = v2.rotate(leader.dir, side * util.random(1, 2.6));
            const at = v2.add(leader.pos, v2.mul(turn, util.random(3.5, 9)));
            const pos = bot.clearAt(at) ? at : v2.copy(p.pos);
            this.post = { pos, until: bot.clock + util.random(1.5, 6) };
        }
        const { pos } = this.post!;
        return v2.distance(pos, p.pos) > 1.5 ? bot.goTo(pos, 1) : bot.fidget(dt, pos);
    }

    /** next to them and half a step behind, each with a place of their own */
    private walkWith(leader: Player): Vec2 {
        const { bot } = this;
        bot.doing = "follow";
        const way = v2.normalizeSafe(leader.moveVel, leader.dir);
        const back = v2.mul(way, -2.5 - this.place * 1.5);
        const off = v2.add(back, v2.mul(v2.perp(way), this.side * 4));
        // (where they will be by the time we get there)
        const at = v2.add(v2.add(leader.pos, v2.mul(leader.moveVel, 0.5)), off);
        const near = v2.distance(leader.pos, bot.player.pos) < 14 && bot.clearAt(at);
        return bot.goTo(near ? at : leader.pos, near ? 1.5 : 4, leader.layer & 1);
    }

    /** 0 for the first who goes along, 1 for the second... */
    private get place() {
        const { group, __id } = this.bot.player;
        const { leader } = this;
        return (group?.livingPlayers ?? []).filter((m) => m !== leader && m.__id < __id).length;
    }

    /** which side of the others we walk on */
    private get side() {
        return this.place % 2 ? 1 : -1;
    }

    /** close enough to the others to go and get something there */
    near(pos: Vec2) {
        const leader = this.ahead;
        return !leader || v2.distance(leader.pos, pos) < REACH || v2.distance(this.bot.player.pos, pos) < 8;
    }

    /** one of the others is after that already */
    taken(loot: Loot) {
        const { bot } = this;
        const mine = v2.distance(loot.pos, bot.player.pos);
        return this.mates.some((mate) => {
            if (mate.downed) return false;
            const dist = v2.distance(loot.pos, mate.pos);
            const other = bot.game.botBarn.of(mate);
            if (other) return dist <= mine && other.lootTarget === loot;
            // (what lies at a real player's feet is theirs, unless they don't seem to want it)
            if (dist > THEIRS) return false;
            const since = this.offered.get(loot.__id) ?? bot.clock;
            this.offered.set(loot.__id, since);
            return bot.clock - since < THEIR_TIME;
        });
    }

    // ------------------------------------------------------------ talking

    /** a real player in the squad has put a ping on the map */
    hear(by: Player, type: string, pos: Vec2) {
        const { bot } = this;
        const p = bot.player;
        if (type === "ping_danger") {
            bot.watchOut(pos, 3);
            return;
        }
        if (type !== "ping_coming" && type !== "ping_help") return;
        const to = type === "ping_help" ? by.pos : pos;
        const spot = v2.add(to, util.randomPointInCircle(4));
        this.call = { pos: spot, until: bot.clock + 12 + v2.distance(to, p.pos) / 8 };
        bot.travel.wake();
        if (Math.random() < 0.3 + bot.manner.chatty * 0.4) bot.emote(util.random(0.4, 1.4), "yes");
    }

    /** a real player in the squad asks for something: is there any of it in the bag? */
    asked(by: Player, type: string): InventoryItem | null {
        const { inventory, weapons } = this.bot.player;
        const has = (item: string, least: number) => (inventory[item as InventoryItem] ?? 0) >= least;
        if (type === "emote_medical") {
            const { health } = by;
            const wanted = health < 60 ? ["healthkit", "bandage"] : ["bandage", "soda", "painkiller"];
            return (wanted.find((item) => has(item, item === "bandage" ? 5 : 1)) ?? null) as InventoryItem | null;
        }
        // (their own ammo they need themselves, unless there is plenty)
        const mine = weapons.map((w) => {
            const def = GameObjectDefs.typeToDefSafe(w.type);
            return def?.type === "gun" ? def.ammo : "";
        });
        const theirs = by.weapons.flatMap((w) => {
            const def = GameObjectDefs.typeToDefSafe(w.type);
            return def?.type === "gun" ? [def.ammo] : [];
        });
        const kinds = type === "emote_ammo" ? theirs : [type.slice("emote_ammo".length)];
        return (kinds.find((ammo) => has(ammo, mine.includes(ammo) ? 90 : 20)) ?? null) as InventoryItem | null;
    }

    /** bring them this */
    bring(to: Player, item: InventoryItem) {
        this.gift = { to, item, until: this.bot.clock + 12 };
    }

    private give(to: Player, item: InventoryItem): Vec2 {
        const { bot } = this;
        const p = bot.player;
        bot.doing = "share";
        if (v2.distance(to.pos, p.pos) > 4) return bot.goTo(to.pos, 3);
        const drop = new net.DropItemMsg();
        drop.item = item;
        p.dropItem(drop);
        // (and don't pick it up again)
        for (const loot of bot.game.lootBarn.loots) {
            if (loot.type === item && v2.distance(loot.pos, p.pos) < 4) bot.skipLoot.add(loot.__id);
        }
        this.gift = null;
        return v2.create(0, 0);
    }

    /** somebody is on our screen: tell the others */
    spotted(other: Player) {
        if (!this.foes.size) this.say("ping_danger", other.pos);
    }

    /** a ping for the real player in the squad: not all the time, and not by everybody */
    private say(type: string, pos: Vec2) {
        const { bot } = this;
        const { game, player: p, clock } = bot;
        if (!this.human || clock - this.spoke < HUSH) return;
        this.spoke = clock;
        for (const mate of this.mates) {
            const other = game.botBarn.of(mate);
            if (other) other.squad.spoke = other.clock;
        }
        game.playerBarn.addMapPing(type, v2.copy(pos), p.__id);
    }

    // ------------------------------------------------------------ down

    /** down: out of their way, towards somebody who can help. The whole tick */
    crawl(dt: number) {
        const { bot } = this;
        const p = bot.player;
        const msg = new net.InputMsg();
        bot.doing = "down";
        if (!this.down) {
            this.down = true;
            this.spoke = -99;
            this.say("ping_help", p.pos);
            bot.target = null;
            bot.visible = bot.retreating = false;
            bot.nade = null;
        }
        const helped = p.actionType === GameConfig.Action.Revive;
        if (!helped && p.hasPerk("self_revive")) msg.addInput(GameConfig.Input.Revive);
        let way: Vec2 | null = null;
        if (!helped) {
            const foe = bot.attacker && !bot.attacker.dead && bot.clock - bot.hurtTime < 8 ? bot.attacker : null;
            const near = foe && v2.distance(foe.pos, p.pos) < 30 ? foe.pos : null;
            const [mate] = this.mates
                .filter((m) => !m.downed && util.sameLayer(m.layer, p.layer))
                .sort((a, b) => v2.distance(a.pos, p.pos) - v2.distance(b.pos, p.pos));
            if (near && !(mate && v2.distance(mate.pos, p.pos) < 6)) {
                bot.coverTicker -= dt;
                if (!bot.cover || bot.coverTicker <= 0) {
                    bot.cover = bot.findCover(near);
                    bot.coverTicker = 1.5;
                }
                way = v2.sub(bot.cover ?? v2.add(p.pos, v2.sub(p.pos, near)), p.pos);
            } else if (mate) {
                way = v2.sub(mate.pos, p.pos);
            }
            if (way && v2.length(way) < 1.6) way = null;
        }
        if (way) {
            bot.steerTicker -= dt;
            if (bot.steerTicker <= 0) {
                bot.steerTicker = 0.15;
                bot.steerDir = bot.steer(way);
            }
            bot.hands.press(msg, bot.steerDir);
        }
        bot.hands.rest(dt, way && bot.steerDir);
        bot.hands.write(msg);
        p.handleInput(msg);
    }

    /** every tick on our feet: just helped up? */
    up() {
        if (!this.down) return;
        this.down = false;
        this.bot.cover = null;
        if (Math.random() < 0.5 + this.bot.manner.chatty * 0.5) this.bot.emote(util.random(0.3, 1), "thanks");
    }

    /** where the real player we play with comes down, null while they are still up there */
    landing(): Vec2 | null {
        const { human } = this;
        if (!human || human.dropState === DropState.Aboard) return null;
        return human.aloft ? v2.add(human.pos, v2.mul(human.dropVel, 0.5)) : v2.copy(human.pos);
    }
}
