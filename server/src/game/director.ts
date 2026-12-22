import { DragonPhase } from "../../../shared/net/dragonMsg.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { WatchMsg } from "../../../shared/net/watchMsg.ts";
import { onDragonStrip } from "../../../shared/utils/dragonShape.ts";
import { math } from "../../../shared/utils/math.ts";
import { DropState } from "../../../shared/utils/sleighDrop.ts";
import { v2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Client } from "./client.ts";
import type { Game } from "./game.ts";
import type { Player } from "./objects/player.ts";

//
// Watch mode: a match with only bots in it, for people who want to sit back and
// look. The director decides who the camera is on, like the one cutting a live
// broadcast: it follows whoever is in the best fight, stays long enough to see how
// it ends, lets a death sink in, and then goes with the killer or finds something
// better. Everyone watching a match sees the same show, unless they pick a player
// themselves.
//

/** seconds a shot lasts at least, and at most: short when nothing happens in it, long
    when it is a good one */
const SHORTEST = { dull: 3, live: 9 };
const LONGEST = { dull: 8, live: 26 };
/** from this much interest on, a shot is a good one */
const LIVE = 9;
/** and it stays one for a while: two people circling a tree are still in a fight */
const LINGER = 3.5;
/** how long it stays on someone who just died */
const AFTER_DEATH = 1.7;
/** a fight this close is already in the picture: no need to cut to it */
const SAME_PICTURE = 22;
/** further away than this the picture jumps, and the viewers get a wipe over it */
export const WIPE_DISTANCE = 42;
/** the wipe closes in this time, then the picture changes behind it */
const WIPE_TIME = 0.3;
/** with nobody watching the match is stopped after this long */
const EMPTY_TIME = 20;
/** how far the sleigh is into the part where people jump when the camera jumps along */
const SLEIGH_SHOT = 140;

interface Memo {
    dealt: number;
    taken: number;
    kills: number;
    /** what they have been up to in the last few seconds, fading */
    heat: number;
    /** when they were last on screen */
    shown: number;
}

export class Director {
    /** who the camera is on */
    star: Player | undefined;
    /** who it is about to jump to */
    next: Player | undefined;

    private cutIn = 0;
    private since = 0;
    private deadFor = 0;
    private liveUntil = 0;
    private ticker = 0;
    private clock = 0;
    private emptyFor = 0;
    /** when there was last a ride on screen */
    private rideShown = -30;
    private landing = false;
    private memos = new Map<number, Memo>();
    private bots = new Map<Player, AiBot>();

    constructor(readonly game: Game) {}

    /** the match waits for its first viewer */
    get ready() {
        return this.game.clientBarn.clients.some((c) => c.viewer);
    }

    /** false once nobody has been watching for a while */
    hasAudience(dt: number) {
        this.emptyFor = this.ready ? 0 : this.emptyFor + dt;
        return this.emptyFor < EMPTY_TIME;
    }

    update(dt: number) {
        const game = this.game;
        if (!game.config.watch) return;
        this.clock += dt;
        this.since += dt;
        this.ticker -= dt;
        if (this.star?.dead) this.deadFor += dt;
        if (this.star?.vehicle && this.since > 3) this.rideShown = this.clock;
        // just down from the sleigh: a new scene
        if (this.landing && !this.star?.aloft) this.since = 0;
        this.landing = !!this.star?.aloft;

        if (this.next) {
            this.cutIn -= dt;
            if (this.next.dead || this.next.destroyed) this.next = undefined;
            else if (this.cutIn <= 0) this.show(this.next);
            else return;
        }
        if (this.ticker > 0) return;
        const step = 0.25;
        this.ticker = step;

        this.bots.clear();
        for (const bot of game.botBarn.bots) this.bots.set(bot.player, bot);

        const star = this.star;
        let best: Player | undefined;
        let bestScore = -Infinity;
        let starScore = 0;
        for (const player of game.playerBarn.livingPlayers) {
            let score = this.interest(player, step);
            if (player === star) {
                starScore = score;
                continue;
            }
            const dist = star ? v2.distance(star.pos, player.pos) : Infinity;
            // the other half of the fight on screen
            if (star && !star.dead && dist < SAME_PICTURE) continue;
            // just next door beats a jump to somewhere else
            if (dist < WIPE_DISTANCE) score += 2.5;
            if (score > bestScore) {
                best = player;
                bestScore = score;
            }
        }

        if (!star || star.destroyed) {
            this.cutTo(best);
        } else if (star.dead) {
            if (this.deadFor < AFTER_DEATH) return;
            const killer = star.getAliveKiller();
            this.cutTo(killer && killer !== star ? killer : best ?? this.lastFallen());
        } else if (best && !game.over) {
            if (starScore >= LIVE || this.foeOf(star)) this.liveUntil = this.clock + LINGER;
            const live = this.clock < this.liveUntil;
            const { since } = this;
            const bored = since > (live ? LONGEST.live : LONGEST.dull) && bestScore > starScore * 0.6;
            const better = live
                ? since > SHORTEST.live && bestScore > starScore * 1.6 + 3
                : since > SHORTEST.dull && bestScore >= LIVE && bestScore > starScore + 3;
            if (bored || better) this.cutTo(best);
        }
    }

    private cutTo(player: Player | undefined) {
        if (!player || player === this.star) return;
        if (this.star && v2.distance(this.star.pos, player.pos) > WIPE_DISTANCE) {
            this.next = player;
            this.cutIn = WIPE_TIME;
        } else {
            this.show(player);
        }
    }

    private show(player: Player) {
        if (this.star) this.memo(this.star).shown = this.clock;
        this.star = player;
        this.next = undefined;
        this.since = 0;
        this.deadFor = 0;
        this.liveUntil = 0;
    }

    private memo(player: Player) {
        let memo = this.memos.get(player.__id);
        if (!memo) {
            memo = { dealt: 0, taken: 0, kills: 0, heat: 0, shown: -99 };
            this.memos.set(player.__id, memo);
        }
        return memo;
    }

    /** how good it is to look at someone right now */
    private interest(player: Player, dt: number) {
        const game = this.game;
        const memo = this.memo(player);
        // damage done and taken, and kills
        memo.heat *= Math.exp(-dt / 2.5);
        memo.heat += (player.damageDealt - memo.dealt + player.damageTaken - memo.taken) * 0.12;
        memo.heat += (player.kills - memo.kills) * 6;
        memo.dealt = player.damageDealt;
        memo.taken = player.damageTaken;
        memo.kills = player.kills;
        if (player.aloft) return this.interestAloft(player);

        let score = Math.min(memo.heat, 14) + Math.min(player.kills, 6) * 0.4;
        const bot = this.bots.get(player);
        const foe = bot?.target;
        if (bot && foe && !foe.dead && bot.visible) {
            score += 5 + Math.max(0, 4 - v2.distance(foe.pos, player.pos) / 8);
            // both of them at it
            if (this.bots.get(foe)?.target === player) score += 3;
            // and about to be decided
            score += (1 - Math.min(player.health, foe.health) / 100) * 6;
        }
        const sled = player.vehicle;
        if (sled) {
            score += 2 + Math.min(1, sled.speed / 25) * 4 + (bot?.rider.prey ? 8 : 0);
            // (a Snowcat with its cannon going)
            if (player.shielded) score += sled.reload > 0 ? 8 : 3;
            // it has been a while since the last ride
            score += math.clamp((this.clock - this.rideShown) / 5, 0, 9);
        }
        if (player.airborne > 0) score += 4;

        // the big set pieces
        const golem = game.frostGolem.player;
        if (golem && !golem.dead && golem !== player && v2.distance(golem.pos, player.pos) < 26) score += 6;
        // the Ice Dragon coming down on them, over them, or lying there
        const dragon = game.iceDragon;
        if (dragon.strike && onDragonStrip(player.pos, dragon.strike.from, dragon.strike.to, 10)) score += 9;
        else if (dragon.phase !== DragonPhase.Gone && v2.distance(dragon.pos, player.pos) < 32) {
            score += dragon.flying ? 4 : 10;
        }
        const crate = game.map.legendaryCrate;
        if (crate && !crate.dead && v2.distance(crate.pos, player.pos) < 24) score += 4;
        if (game.planeBarn.airstrikeZones.some((z) => v2.distance(z.pos, player.pos) < z.rad + 6)) score += 4;

        // company: something is about to happen
        let near = 0;
        let nearest = 45;
        for (const other of game.playerBarn.livingPlayers) {
            if (other === player || other.aloft) continue;
            const dist = v2.distance(other.pos, player.pos);
            if (dist < 30) near++;
            nearest = Math.min(nearest, dist);
        }
        score += Math.min(near, 5) * 0.5 + (1 - nearest / 45) * 4;

        // down a bunker or out in the gas there is less to see
        if (player.layer !== 0) score *= 0.6;
        if (v2.distance(player.pos, game.gas.currentPos) > game.gas.currentRad) score *= 0.6;
        // someone else for a change
        if (this.clock - memo.shown < 12) score -= 4;
        return score;
    }

    /** the way in (sleighDrop.ts): the sleigh first, with somebody who jumps before long,
        and later whoever is on the way down */
    private interestAloft(player: Player) {
        const { sleigh } = this.game;
        if (player.dropState !== DropState.Aboard) return player.dropState === DropState.Falling ? 11 : 9.5;
        const shot = sleigh.jumpFrom + SLEIGH_SHOT;
        if (sleigh.along > shot) return player === this.star ? 12 : 1;
        const jumpAt = this.bots.get(player)?.drop?.jumpAt ?? Infinity;
        return 12 - Math.min(Math.abs(jumpAt - shot) / 20, 6);
    }

    /** when the last two take each other out, whoever went down last wins */
    lastFallen() {
        let last: Player | undefined;
        for (const player of this.game.playerBarn.players) {
            if (player.dead && (!last || player.killedIndex > last.killedIndex)) last = player;
        }
        return last;
    }

    /** who a player is up against right now, if anybody */
    foeOf(player: Player): Player | undefined {
        const bot = this.bots.get(player);
        if (bot?.target && !bot.target.dead && bot.visible) return bot.target;
        let closest: Player | undefined;
        let reach = 45;
        for (const [other, b] of this.bots) {
            if (other.dead || b.target !== player || !b.visible) continue;
            const dist = v2.distance(other.pos, player.pos);
            if (dist < reach) {
                closest = other;
                reach = dist;
            }
        }
        return closest;
    }

    private table: WatchMsg["table"] = [];
    private tableTime = -1;

    /** the five with the most kills, of those who have any */
    topFive() {
        if (this.clock - this.tableTime > 0.5 || this.tableTime < 0) {
            this.tableTime = this.clock;
            this.table = [...this.game.playerBarn.players]
                .filter((p) => p.kills > 0 && p !== this.game.frostGolem.player)
                .sort((a, b) => b.kills - a.kills || Number(a.dead) - Number(b.dead) || a.__id - b.__id)
                .slice(0, 5)
                .map((p) => ({ id: p.__id, kills: Math.min(p.kills, 255), alive: !p.dead }));
        }
        return this.table;
    }
}

/** one of the people watching */
export class Viewer {
    /** the director picks who to follow, until the viewer does */
    auto = true;
    private foe: Player | undefined;
    private foeLost = 0;
    private foeTicker = 0;
    private tableTicker = 0;
    private on: Player | undefined;

    constructor(readonly client: Client) {}

    /** `on`: who is on screen */
    update(dt: number, on: Player | undefined) {
        this.tableTicker -= dt;
        if (this.on !== on) {
            this.on = on;
            this.foe = undefined;
            this.foeTicker = 0;
        }
        this.foeTicker -= dt;
        this.foeLost += dt;
        if (!on || this.foeTicker > 0) return;
        this.foeTicker = 0.15;
        const { foe: was } = this;
        const foe = this.client.game.director.foeOf(on);
        // someone behind a tree for a moment is still in the fight, and with two
        // of them the picture stays with one
        let stay = 0;
        if (was?.dead) stay = foe ? 0.8 : 1.6;
        else if (was) stay = foe ? 1.5 : v2.distance(was.pos, on.pos) < 45 ? 3.5 : 1.6;
        if (foe === was || this.foeLost > stay || !was) {
            this.foe = foe;
            this.foeLost = 0;
        }
    }

    message() {
        const { game, visibleObjects } = this.client;
        const msg = new WatchMsg();
        msg.auto = this.auto;
        msg.cutting = this.auto && !!game.director.next;
        msg.foeId = this.foe?.__id ?? 0;
        msg.winnerId = game.over
            ? ((game.playerBarn.contenders[0] ?? game.director.lastFallen())?.__id ?? 0)
            : 0;
        for (const obj of visibleObjects) {
            if (obj.__type !== ObjectType.Player || obj.dead) continue;
            msg.players.push({ id: obj.__id, health: math.clamp(Math.ceil(obj.health), 0, 100) });
            if (msg.players.length > 200) break;
        }
        if (this.tableTicker <= 0) {
            this.tableTicker = 0.5;
            msg.table = game.director.topFive();
        }
        return msg;
    }
}
