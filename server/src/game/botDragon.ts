import { DragonPhase } from "../../../shared/net/dragonMsg.ts";
import { dragonAt, dragonScale, onDragonStrip } from "../../../shared/utils/dragonShape.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";

//
// Bots and the Ice Dragon: they run off the strip it is about to breathe on, most of
// them shoot at it while nobody else wants something from them, and those who are near
// when it comes down go and see what it left.
//

/** they do not waste bullets on it from further away */
const RANGE = 46;
/** ...and stop when it is this far gone */
const LOSE = 52;

export class BotDragon {
    /** some would rather keep quiet and out of its way */
    private readonly hunter = Math.random() < 0.82;
    /** when we notice that we are standing on its strip */
    private noticeAt = Infinity;
    /** it is in reach and there is nobody closer to worry about */
    aiming = false;
    /** how well we lead it: people miss something that fast, often by a lot */
    private miss = v2.create(0, 0);
    private missTicker = 0;
    private wentToSee = false;

    constructor(private readonly bot: AiBot) {}

    private get dragon() {
        return this.bot.game.iceDragon;
    }

    /** a few times a second. `busy`: in a fight, or in no state for one */
    think(busy: boolean, armed: boolean) {
        const { bot, dragon } = this;
        const p = bot.player;
        const dist = v2.distance(dragon.pos, p.pos);
        this.aiming = this.hunter && armed && !busy && dragon.flying && dist < (this.aiming ? LOSE : RANGE)
            && p.layer === 0 && !p.roofed && !p.vehicle && p.health > 30;
        if (this.wreck && !busy && !this.wentToSee) {
            this.wentToSee = true;
            bot.pickWanderPos();
        }
    }

    /** where to point the gun so that the bullet and the dragon meet */
    aimPoint(dt: number, bulletSpeed: number): Vec2 {
        const { bot, dragon } = this;
        this.missTicker -= dt;
        if (this.missTicker <= 0) {
            this.missTicker = util.random(0.4, 0.9);
            this.miss = v2.randomUnit((1 - bot.skill) * 3.4);
        }
        const at = dragonAt(dragon.spine, 7, dragonScale(dragon.height)).pos;
        const travel = v2.distance(at, bot.player.pos) / Math.max(20, bulletSpeed);
        return v2.add(v2.add(at, v2.mul(dragon.vel, travel)), this.miss);
    }

    /** its strip is marked and we are on it: the short way off, once we have noticed */
    flee(): Vec2 | null {
        const { bot } = this;
        const p = bot.player;
        const { strike } = this.dragon;
        if (!strike || p.layer !== 0 || p.roofed || !onDragonStrip(p.pos, strike.from, strike.to, 2)) {
            this.noticeAt = Infinity;
            return null;
        }
        if (this.noticeAt === Infinity) {
            this.noticeAt = bot.clock + util.random(bot.react[0], bot.react[1]) * 1.2;
        }
        if (bot.clock < this.noticeAt) return null;
        const side = v2.perp(strike.dir);
        return v2.mul(side, v2.dot(v2.sub(p.pos, strike.from), side) >= 0 ? 1 : -1);
    }

    /** it is down (or about to be): worth a look? */
    get wreck(): Vec2 | null {
        const { dragon } = this;
        const falling = dragon.phase === DragonPhase.Falling || dragon.phase === DragonPhase.Down;
        return falling && v2.distance(dragon.pos, this.bot.player.pos) < 110 ? dragon.pos : null;
    }
}
