import { GameConfig } from "../../../shared/gameConfig.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { IceWallConfig } from "../../../shared/utils/iceWall.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Player } from "./objects/player.ts";

//
// Bots and Ice Walls: they throw one up when they are shot at with nothing to hide
// behind, sit behind it to patch themselves up, and shoot down the ones others hide
// behind.
//

/** how far ahead they throw it: far enough to stand up straight behind it */
const REACH = 5.5;
/** they trust their own wall this long; by then it is melting */
const TRUST = IceWallConfig.life - IceWallConfig.melt;

export class BotWall {
    /** when to think about another one */
    private next = 0;
    private until = 0;
    private where: Vec2 | null = null;
    /** where the shots came from */
    private against = v2.create(0, 0);
    /** who we lost behind a wall of ice, and whether we shoot at it */
    private lost: { id: number; shoot: boolean } | null = null;

    /** for the match simulator (botSim.ts): walls thrown, health won back behind them, seconds spent there */
    stats = { thrown: 0, healed: 0, behind: 0 };
    private healthSeen = 0;

    constructor(private readonly bot: AiBot) {}

    update(dt: number) {
        const { health } = this.bot.player;
        if (this.behind) {
            this.stats.behind += dt;
            this.stats.healed += Math.max(0, health - this.healthSeen);
        }
        this.healthSeen = health;
    }

    /** standing behind our own wall */
    get behind() {
        return this.bot.clock < this.until && !!this.where && v2.distance(this.where, this.bot.player.pos) < 9;
    }

    /** the spot to stay at while there is something to patch up or to load, and where to look */
    get shelter(): { stay: Vec2; look: Vec2 } | null {
        if (!this.where || !this.behind) return null;
        const p = this.bot.player;
        const busy = p.actionType !== GameConfig.Action.None || this.bot.healItem() !== null;
        return busy ? { stay: this.where, look: this.against } : null;
    }

    /**
     * A few times a second: is this the moment? `attacker`: whoever is shooting at us,
     * `losing`: it is not going well
     */
    wants(attacker: Player | null, losing: boolean): boolean {
        const { bot } = this;
        const p = bot.player;
        if (!attacker || bot.clock < this.next || bot.nade || this.behind) return false;
        if (bot.clock - bot.hurtTime > 1.2 || p.health > 80) return false;
        if (p.vehicle || p.downed || p.layer > 1 || !util.sameLayer(p.layer, attacker.layer)) return false;
        if (p.curWeapIdx === GameConfig.WeaponSlot.Throwable || !p.invManager.has("ice_wall")) return false;
        const dist = v2.distance(attacker.pos, p.pos);
        if (dist < 9 || dist > 60) return false;
        // about to win: no time for that
        if (!losing && attacker.health < p.health - 25) return false;
        // something to hide behind close by is as good
        if (bot.cover && v2.distance(bot.cover, p.pos) < 5) return false;
        if (!bot.lineOfSight(p.pos, attacker.pos)) return false;
        // the better they play the sooner they think of it
        if (Math.random() > (losing ? 0.35 : 0.15) + bot.skill * 0.4) {
            this.next = bot.clock + 0.35;
            return false;
        }
        p.weaponManager.setWeapon(GameConfig.WeaponSlot.Throwable, "ice_wall", 0);
        this.against = v2.copy(attacker.pos);
        return true;
    }

    /** where to throw it */
    aim(): Vec2 {
        const p = this.bot.player;
        return v2.add(p.pos, v2.mul(v2.normalizeSafe(v2.sub(this.against, p.pos), p.dir), REACH));
    }

    thrown() {
        const { bot } = this;
        this.where = v2.copy(bot.player.pos);
        this.until = bot.clock + TRUST;
        this.next = this.until + util.random(4, 10);
        this.stats.thrown++;
    }

    /** whoever we were after has disappeared behind ice: keep shooting at it, or not */
    shootsThrough(targetId: number, at: Vec2): boolean {
        if (!this.iceFirst(at)) return false;
        if (this.lost?.id !== targetId) {
            this.lost = { id: targetId, shoot: Math.random() < 0.35 + this.bot.aggression * 0.6 };
        }
        return this.lost.shoot;
    }

    /** the first solid thing on the way there is a wall of ice */
    private iceFirst(at: Vec2): boolean {
        const p = this.bot.player;
        let best = Infinity;
        let ice = false;
        for (const obj of this.bot.game.grid.intersectLineSegment(p.pos, at)) {
            if (obj.__type !== ObjectType.Obstacle || !obj.collidable || obj.dead) continue;
            if (!util.sameLayer(obj.layer, p.layer)) continue;
            const hit = collider.intersectSegment(obj.collider, p.pos, at);
            if (!hit) continue;
            const dist = v2.distance(p.pos, hit.point);
            if (dist < best) {
                best = dist;
                ice = obj.type.startsWith("ice_wall");
            }
        }
        return ice;
    }
}
