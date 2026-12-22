import { GameConfig } from "../../../shared/gameConfig.ts";
import * as net from "../../../shared/net/net.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import { AiBot } from "./botBarn.ts";
import { Client } from "./client.ts";
import type { Game } from "./game.ts";
import { Player } from "./objects/player.ts";
import { NoOpSocket } from "./socket.ts";

//
// Prismfall's boss. A while into the match (gameConfig.frostGolem, scheduled by
// the gas) the Frost Golem wakes inside the safe zone: a player nearly twice the
// size of anyone else (the most the game allows), wearing its own glacier body, with the frost_golem role
// (its place shows on everyone's map, it takes about a fifth of the damage and moves
// slower, player.ts). It hunts whoever is nearest, or whoever hurt it last, and
// smashes them with a stone hammer. When it falls it leaves the best loot in the
// match where it stood.
//

/** how far it senses players (it does not need to see them) */
const SENSE_RANGE = 70;
/** how close it swings, past the edges of the two bodies */
const SMASH_REACH = 2.4;

export class FrostGolem {
    /** seconds until it wakes, or -1 */
    timer = -1;
    player: Player | null = null;
    /** an AiBot used only for its way of steering round obstacles */
    private steering: AiBot | null = null;
    private target: Player | null = null;
    private retarget = 0;
    private steerTicker = 0;
    private steerDir = v2.create(0, 0);
    private stuckTicker = 0;
    private lastPos = v2.create(0, 0);
    private escape = 0;
    private escapeDir = v2.create(1, 0);
    private dropped = false;
    /** the ground slam: time until it can slam again, and the wind-up before it lands */
    private slamCooldown = 4;
    private windUp = 0;
    /** when everybody last heard how it is doing */
    private toldTicker = 0;
    private toldHealth = -1;

    constructor(readonly game: Game) {}

    schedule(wait: number) {
        if (!this.player && this.timer < 0) this.timer = wait;
    }

    update(dt: number) {
        if (this.timer > 0) {
            this.timer -= dt;
            if (this.timer <= 0) this.spawn();
        }
        const golem = this.player;
        if (!golem) return;
        this.tell(dt, golem);
        if (golem.dead) {
            if (!this.dropped) {
                this.dropped = true;
                this.dropLoot(golem);
            }
            return;
        }
        this.think(dt, golem);
    }

    /** its health, for the bar at the top of the screen of whoever is near */
    private tell(dt: number, golem: Player) {
        this.toldTicker -= dt;
        const health = golem.dead ? 0 : golem.health / 100;
        if (this.toldHealth === 0 || this.toldTicker > (health === this.toldHealth ? 0 : 0.8)) return;
        this.toldTicker = 1;
        this.toldHealth = health;
        const msg = new net.BossMsg();
        msg.type = "frost_golem";
        msg.pos = v2.copy(golem.pos);
        msg.healthT = math.clamp(health, 0, 1);
        this.game.clientBarn.broadcastMsg(net.MsgType.Boss, msg);
    }

    /** the owner wants it now (F8): it does not wake a second time on its own */
    wake() {
        if (this.player && !this.player.dead) return;
        this.timer = -1;
        this.dropped = false;
        this.toldHealth = -1;
        this.spawn();
    }

    spawn() {
        const game = this.game;
        if (game.over || game.stopped) return;
        const client = new Client(game, new NoOpSocket(), null, "");
        client.isAiBot = true;
        game.clientBarn.clients.push(client);
        const pos = this.wakePos();
        // not "mobile": it never picks anything up
        const player = new Player(game, pos, 0, client, "Frost Golem", false, false);
        client.player = player;
        const group = game.isTeamMode ? game.playerBarn.addGroup(false) : undefined;
        const team = game.map.factionMode ? game.playerBarn.getSmallestTeam() : undefined;
        game.playerBarn.activatePlayer(player, group, team);
        player.promoteToRole("frost_golem");
        player.bossScale = 1;
        player.recalculateScale();
        this.player = player;
        this.steering = new AiBot(game, player, "hard");
        this.lastPos = v2.copy(pos);
    }

    /** open ground inside the safe zone, towards its middle */
    private wakePos(): Vec2 {
        const gas = this.game.gas;
        for (let i = 0; i < 40; i++) {
            const pos = v2.add(gas.posNew, util.randomPointInCircle(gas.radNew * 0.6));
            if (this.game.map.isOnWater(pos, 0)) continue;
            const blocked = this.game.grid.intersectCollider(collider.createCircle(pos, 3.5)).some(
                (o) =>
                    o.__type === ObjectType.Building || (o.__type === ObjectType.Obstacle && o.collidable && !o.dead),
            );
            if (!blocked) return pos;
        }
        return v2.copy(gas.posNew);
    }

    private think(dt: number, golem: Player) {
        const gas = this.game.gas;
        this.retarget -= dt;
        if (this.retarget <= 0 || !this.target || this.target.dead) {
            this.retarget = 0.5;
            let best: Player | null = null;
            let bestDist = SENSE_RANGE;
            for (const p of this.game.playerBarn.livingPlayers) {
                if (p === golem || p.dead || p.aloft || !util.sameLayer(p.layer, golem.layer)) continue;
                const d = v2.distance(p.pos, golem.pos);
                if (d < bestDist) {
                    best = p;
                    bestDist = d;
                }
            }
            // whoever hurt it last, if they are anywhere near
            const by = golem.lastDamagedBy;
            if (
                by instanceof Player && by !== golem && !by.dead
                && v2.distance(by.pos, golem.pos) < SENSE_RANGE * 1.3
            ) {
                best = by;
            }
            this.target = best;
        }

        // the ground slam: when players crowd it, it stops, winds up and slams the
        // ground, freezing everyone close round it
        this.slamCooldown -= dt;
        if (this.windUp > 0) {
            this.windUp -= dt;
            if (this.windUp <= 0) {
                this.game.explosionBarn.addExplosion("explosion_golem_slam", v2.copy(golem.pos), golem.layer, {
                    gameSourceType: "stonehammer",
                    damageType: GameConfig.DamageType.Player,
                    source: golem,
                });
                this.slamCooldown = util.random(7, 10);
            }
            // rooted while it winds up
            const still = new net.InputMsg();
            still.toMouseDir = v2.copy(golem.dir);
            still.toMouseLen = 4;
            golem.handleInput(still);
            return;
        }
        if (this.slamCooldown <= 0) {
            let close = 0;
            for (const p of this.game.playerBarn.livingPlayers) {
                if (
                    p !== golem && !p.dead && !p.aloft && util.sameLayer(p.layer, golem.layer)
                    && v2.distance(p.pos, golem.pos) < 7.5
                ) close++;
            }
            if (close >= 1) {
                this.windUp = 0.45;
                return;
            }
        }

        const outside = v2.distance(golem.pos, gas.currentPos) > gas.currentRad * 0.9;
        let desired = v2.create(0, 0);
        let aim: Vec2 | null = null;
        let smash = false;
        if (outside || !this.target) {
            // back into the safe zone, or towards its middle while nobody is near
            const toMiddle = v2.sub(gas.posNew, golem.pos);
            desired = outside || v2.length(toMiddle) > 12 ? toMiddle : desired;
        } else {
            const toTarget = v2.sub(this.target.pos, golem.pos);
            desired = toTarget;
            aim = this.target.pos;
            smash = v2.length(toTarget) < golem.rad + this.target.rad + SMASH_REACH;
        }

        this.steerTicker -= dt;
        if (this.steerTicker <= 0) {
            this.steerTicker = 0.1;
            this.steerDir = this.steering!.steer(desired);
        }
        let move = v2.length(desired) > 0.05 ? this.steerDir : v2.create(0, 0);
        // stuck on something: a moment in a random clear direction
        this.stuckTicker += dt;
        if (this.stuckTicker > 0.8) {
            this.stuckTicker = 0;
            if (v2.length(move) > 0.1 && v2.distance(golem.pos, this.lastPos) < 0.8) {
                this.escape = 0.7;
                const a = Math.random() * Math.PI * 2;
                this.escapeDir = this.steering!.steer(v2.create(Math.cos(a), Math.sin(a)));
            }
            this.lastPos = v2.copy(golem.pos);
        }
        if (this.escape > 0) {
            this.escape -= dt;
            move = this.escapeDir;
        }

        const msg = new net.InputMsg();
        if (v2.length(move) > 0.05) {
            msg.touchMoveActive = true;
            msg.touchMoveDir = v2.normalizeSafe(move, v2.create(1, 0));
            msg.touchMoveLen = 255;
        }
        // it always has its hammer out
        if (golem.curWeapIdx !== GameConfig.WeaponSlot.Melee) msg.addInput(GameConfig.Input.EquipMelee);
        const look = aim ?? v2.add(golem.pos, v2.length(move) > 0.05 ? move : golem.dir);
        const toAim = v2.sub(look, golem.pos);
        msg.toMouseDir = v2.normalizeSafe(toAim, golem.dir);
        msg.toMouseLen = Math.min(Math.max(1, v2.length(toAim)), net.Constants.MouseMaxDist);
        if (smash) {
            msg.shootStart = true;
            msg.shootHold = true;
        }
        golem.handleInput(msg);
    }

    /** the best loot in the match, scattered where it fell */
    private dropLoot(golem: Player) {
        const lootBarn = this.game.lootBarn;
        const drop = (type: string, count = 1) => {
            lootBarn.addLoot(type, v2.add(golem.pos, util.randomPointInCircle(2.5)), golem.layer, count, {});
        };
        const gun = lootBarn.getLootTable("tier_prismfall_legendary");
        if (gun) drop(gun.name, gun.count);
        for (const type of ["helmet03", "chest03", "backpack03", "8xscope"]) drop(type);
        drop("healthkit", 2);
        drop("cryo_grenade", 3);
    }
}
