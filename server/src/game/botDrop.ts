import { GameConfig } from "../../../shared/gameConfig.ts";
import * as net from "../../../shared/net/net.ts";
import { DropConfig, DropState } from "../../../shared/utils/sleighDrop.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";

//
// Bots on the flight in (sleighDrop.ts): everyone has a place in mind before they jump,
// mostly where there is something to pick up, and steers for it.
//

/** how far to the side of the sleigh's line somebody can come down */
const REACH = 100;
/** no more than this many in the same spot, if there is a choice */
const CROWD = 2;
/** a squad comes down this far apart */
const SPREAD = 9;
/** above this temper they jump where the others go, below that one where nobody does */
const BOLD = 0.7;
const SHY = 0.3;

export class BotDrop {
    /** where to come down */
    target: Vec2;
    /** how far along its line the sleigh is when they jump */
    readonly jumpAt: number;
    /** with a real player: this long after them */
    private after = util.random(0.1, 0.9);
    /** our own place next to them */
    private readonly beside = v2.randomUnit(util.random(4, SPREAD));
    /** some let go of the stick a bit early */
    private sloppy = util.random(1.5, 7);
    private look = util.random(-0.5, 0.5);
    private lookTicker = util.random(0.5, 3);

    constructor(readonly bot: AiBot) {
        const { sleigh, botBarn } = bot.game;
        if (Math.random() < 0.1 + bot.manner.chatty * 0.6) bot.emote(util.random(1, 9), "hello");
        // the squad goes together
        const mate = bot.squad.mates.map((m) => botBarn.of(m)?.drop).find((d) => d);
        if (mate) {
            this.target = v2.add(mate.target, this.beside);
            this.jumpAt = Math.min(mate.jumpAt + util.random(0, 9), sleigh.jumpUntil - 4);
            return;
        }
        this.target = this.pickTarget();
        const { along, off } = sleigh.passes(this.target);
        // it takes a while to get out to the side, and the speed carries them ahead
        const early = 16 + off * 0.35 + util.random(0, 26);
        this.jumpAt = Math.min(Math.max(along - early, sleigh.jumpFrom + util.random(0, 45)), sleigh.jumpUntil - 4);
    }

    private pickTarget(): Vec2 {
        const { game } = this.bot;
        const { sleigh, map } = game;
        const others = game.botBarn.bots.filter((b) => b.drop && b.player.teamId !== this.bot.player.teamId);
        const taken = others.map((b) => b.drop!.target);
        const loots = game.lootBarn.loots.filter((l) => l.layer === 0);
        const around = (at: Vec2, rad: number) => taken.filter((t) => v2.distance(t, at) < rad).length;
        const { temper } = this.bot;
        let pick: Vec2 | undefined;
        let best = -Infinity;
        for (let i = 0; i < 24; i++) {
            // mostly to where the loot is, and it lies thickest in the towns
            const place = loots.length && Math.random() < 0.85
                ? v2.add(util.randomItem(loots).pos, util.randomPointInCircle(7))
                : v2.create(
                    util.random(map.shoreInset, map.width - map.shoreInset),
                    util.random(map.shoreInset, map.height - map.shoreInset),
                );
            const { along, off } = sleigh.passes(place);
            if (off > REACH || along < sleigh.jumpFrom || along > sleigh.jumpUntil + 45) continue;
            // the bold ones want company (next door, not in the same room), the careful ones none
            const crowd = Math.max(0, around(place, 16) + 1 - CROWD);
            const score = temper > BOLD
                ? Math.min(around(place, 45), 5) - crowd * 3 - around(place, 7) * 2
                : temper < SHY
                ? -around(place, 60) - crowd * 3
                : -crowd;
            if (score > best) {
                best = score;
                pick = place;
            }
            // (everybody else takes the first place that is not full)
            if (temper <= BOLD && temper >= SHY && !crowd) break;
        }
        return pick ?? v2.copy(map.center);
    }

    update(dt: number) {
        const { player, game } = this.bot;
        const { sleigh } = game;
        const { squad } = this.bot;
        const msg = new net.InputMsg();
        msg.toMouseLen = 6;
        const landing = squad.landing();

        if (player.dropState === DropState.Aboard) {
            // sitting there, looking round, waving at somebody now and then
            this.lookTicker -= dt;
            if (this.lookTicker <= 0) {
                this.lookTicker = util.random(0.8, 3.5);
                this.look = util.random(-1, 1) * (Math.random() < 0.3 ? 1.6 : 0.5);
            }
            this.bot.tickEmote(dt);
            msg.toMouseDir = this.turnTo(v2.rotate(sleigh.dir, this.look), dt * 5);
            // (a real player in the squad decides where)
            const jump = squad.human ? landing && (this.after -= dt) <= 0 : sleigh.along >= this.jumpAt;
            if (jump) msg.addInput(GameConfig.Input.Interact);
        } else {
            if (landing) this.target = v2.add(landing, this.beside);
            // where they end up if they let go now
            const left = player.dropState === DropState.Falling
                ? DropConfig.fallTime - player.dropTime + DropConfig.chuteTime
                : DropConfig.chuteTime - player.dropTime;
            const to = v2.sub(this.target, v2.add(player.pos, v2.mul(player.dropVel, Math.min(left, 0.5))));
            if (v2.length(to) > this.sloppy) {
                msg.touchMoveActive = true;
                msg.touchMoveDir = v2.normalizeSafe(to, v2.create(1, 0));
                msg.touchMoveLen = 255;
            }
            msg.toMouseDir = this.turnTo(v2.normalizeSafe(to, player.dir), dt * 4);
        }
        player.handleInput(msg);
    }

    private turnTo(dir: Vec2, share: number): Vec2 {
        return v2.normalizeSafe(v2.lerp(Math.min(share, 1), this.bot.player.dir, dir), dir);
    }
}
