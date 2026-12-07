import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig, type Input } from "../../../shared/gameConfig.ts";
import * as net from "../../../shared/net/net.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import { readBotSettings } from "./botSettings.ts";
import { Client } from "./client.ts";
import type { Game } from "./game.ts";
import type { Loot } from "./objects/loot.ts";
import { Player } from "./objects/player.ts";
import { NoOpSocket } from "./socket.ts";

//
// Computer-controlled players for "bot lobbies".
// Bots are normal players with no network connection. Each tick they build
// the same input message a real client would send, so they follow every game rule.
//

const BOT_NAMES = [
    "Frostbite",
    "Pinecone",
    "Sleet",
    "Tinsel",
    "Icicle",
    "Snowdrift",
    "Cocoa",
    "Mitten",
    "Flurry",
    "Blizzard",
    "Juniper",
    "Holly",
    "Ember",
    "Gingersnap",
    "Nutmeg",
    "Glacier",
    "Tundra",
    "Aurora",
    "Comet",
    "Frost",
    "Sprig",
    "Cedar",
    "Chestnut",
    "Marble",
    "Whisker",
    "Pebble",
    "Rook",
    "Wren",
    "Kestrel",
    "Bramble",
    "Sable",
    "Quill",
    "Moss",
    "Basil",
    "Clove",
    "Fable",
    "Hazel",
    "Lark",
    "Nettle",
    "Otter",
];

// how far bots notice enemies and loot (in world units, the screen is about 50 wide)
const SIGHT_RANGE = 40;
const LOOT_RANGE = 45;

class AiBot {
    target: Player | null = null;
    lootTarget: Loot | null = null;
    lootTicker = 0;
    /** loot we walked to but could not take (full slots, worse armor...) */
    skipLoot = new Set<number>();
    wanderPos: Vec2;
    wanderTicker = 0;
    thinkTicker = Math.random() * 0.3;
    reactTicker = 0;
    strafeDir = Math.random() < 0.5 ? 1 : -1;
    strafeTicker = 0;
    stuckTicker = 0;
    lastPos: Vec2;

    // every bot plays a little differently: 0.35 is shaky, 1 is sharp
    skill = util.random(0.25, 0.85);
    /** where the bot is actually pointing; it turns toward targets at a limited speed */
    aimAngle = Math.random() * Math.PI * 2;
    aimDrift = util.random(-0.3, 0.3);
    aimDriftTarget = 0;
    burstTicker = 0;
    bursting = false;
    clickTicker = 0;
    chaseBias = util.random(-0.3, 0.6);

    constructor(readonly game: Game, readonly player: Player) {
        this.wanderPos = v2.copy(player.pos);
        this.lastPos = v2.copy(player.pos);
    }

    update(dt: number) {
        const p = this.player;
        if (p.dead) return;

        this.thinkTicker -= dt;
        if (this.thinkTicker <= 0) {
            this.thinkTicker = util.random(0.2, 0.35);
            this.think();
        }

        this.reactTicker -= dt;
        this.strafeTicker -= dt;
        if (this.strafeTicker <= 0) {
            // people change direction at uneven times
            this.strafeTicker = util.random(0.4, 1.6);
            if (Math.random() < 0.55) this.strafeDir *= -1;
        }

        const msg = new net.InputMsg();
        let move = v2.create(0, 0);
        let aimDir = v2.copy(p.dir);
        let aimLen = 10;

        const target = this.target;
        const gas = this.game.gas;
        const outsideGas = v2.distance(p.pos, gas.currentPos) > gas.currentRad * 0.95;

        if (target && !target.dead) {
            const toTarget = v2.sub(target.pos, p.pos);
            const dist = v2.length(toTarget);
            const dir = v2.normalizeSafe(toTarget, v2.create(1, 0));
            const weap = p.weapons[p.curWeapIdx];
            const weapDef = weap?.type ? GameObjectDefs.typeToDef(weap.type) : undefined;
            const isGun = weapDef?.type === "gun";
            const gunDef = weapDef as { ammo?: string; fireMode?: string } | undefined;
            const idealDist = !isGun ? 0 : gunDef?.ammo === "12gauge" ? 8 : 14 + this.chaseBias * 8;

            // close in or back off, always strafing so they are hard to hit
            const approach = dist > idealDist + 3 ? 0.9 : dist < idealDist - 3 ? -0.7 : this.chaseBias * 0.4;
            move = v2.add(v2.mul(dir, approach), v2.mul(v2.perp(dir), this.strafeDir));

            // aim drifts around the target and gets worse with distance and low skill
            if (Math.random() < dt * 2) {
                this.aimDriftTarget = util.random(-1, 1);
            }
            this.aimDrift += (this.aimDriftTarget - this.aimDrift) * Math.min(1, dt * 4);
            const spread = (0.09 + (1 - this.skill) * 0.3) * (0.6 + Math.min(dist, 40) / 40);
            const err = this.aimDrift * spread + util.random(-0.05, 0.05);
            const wantAngle = Math.atan2(dir.y, dir.x) + err;
            // turn toward the target like a hand on a mouse, not an instant snap
            let diff = wantAngle - this.aimAngle;
            diff = Math.atan2(Math.sin(diff), Math.cos(diff));
            const maxTurn = (2.5 + this.skill * 3.5) * dt;
            this.aimAngle += Math.max(-maxTurn, Math.min(maxTurn, diff));
            aimDir = v2.create(Math.cos(this.aimAngle), Math.sin(this.aimAngle));
            aimLen = dist;

            // fire in bursts with pauses, or click semi-auto guns at a human pace
            const inRange = isGun ? dist < SIGHT_RANGE * 0.85 : dist < 3.2;
            if (this.reactTicker <= 0 && inRange && p.actionType === GameConfig.Action.None) {
                if (isGun && gunDef?.fireMode === "auto") {
                    this.burstTicker -= dt;
                    if (this.burstTicker <= 0) {
                        this.bursting = !this.bursting;
                        this.burstTicker = this.bursting ? util.random(0.25, 0.8) : util.random(0.15, 0.55);
                    }
                    if (this.bursting) {
                        msg.shootStart = true;
                        msg.shootHold = true;
                    }
                } else {
                    this.clickTicker -= dt;
                    if (this.clickTicker <= 0) {
                        this.clickTicker = util.random(0.15, 0.4) / (0.6 + this.skill * 0.4);
                        msg.shootStart = true;
                        msg.shootHold = true;
                    }
                }
            }
            if (isGun && weap.ammo === 0) {
                msg.addInput(GameConfig.Input.Reload);
            }
        } else if (this.lootTarget && !this.lootTarget.destroyed) {
            move = v2.sub(this.lootTarget.pos, p.pos);
            if (v2.length(move) < 2) {
                msg.addInput(GameConfig.Input.Loot);
                // give up on loot we can't take instead of standing on it
                this.lootTicker += dt;
                if (this.lootTicker > 0.8) {
                    this.skipLoot.add(this.lootTarget.__id);
                    this.lootTarget = null;
                    this.lootTicker = 0;
                }
            }
        } else {
            move = v2.sub(this.wanderPos, p.pos);
            this.wanderTicker -= dt;
            if (v2.length(move) < 3 || this.wanderTicker <= 0) {
                this.pickWanderPos();
            }
        }

        // the gas always wins: run back to the safe zone
        if (outsideGas) {
            move = v2.sub(gas.posNew, p.pos);
        }

        // unstick from walls and trees
        this.stuckTicker += dt;
        if (this.stuckTicker > 0.8) {
            this.stuckTicker = 0;
            if (v2.length(move) > 0.1 && v2.distance(p.pos, this.lastPos) < 1) {
                this.strafeDir *= -1;
                this.wanderPos = v2.add(p.pos, v2.randomUnit(20));
                this.wanderTicker = 4;
                if (this.lootTarget) this.skipLoot.add(this.lootTarget.__id);
                this.lootTarget = null;
            }
            this.lastPos = v2.copy(p.pos);
        }

        const moveLen = v2.length(move);
        if (moveLen > 0.05) {
            msg.touchMoveActive = true;
            msg.touchMoveDir = v2.div(move, moveLen);
            msg.touchMoveLen = 255;
            if (!target) {
                aimDir = v2.div(move, moveLen);
                this.aimAngle = Math.atan2(aimDir.y, aimDir.x);
            }
        }
        msg.toMouseDir = v2.normalizeSafe(aimDir, v2.create(1, 0));
        msg.toMouseLen = Math.min(aimLen, net.Constants.MouseMaxDist);

        p.handleInput(msg);
    }

    think() {
        const p = this.player;

        // pick the closest enemy we can see
        // unarmed bots only fight enemies right next to them and go find a gun first
        const armed = this.bestGunSlot() !== null;
        let best: Player | null = null;
        let bestDist = armed ? SIGHT_RANGE : 8;
        const players = this.game.playerBarn.livingPlayers;
        for (let i = 0; i < players.length; i++) {
            const other = players[i];
            if (other === p || other.dead || other.teamId === p.teamId) continue;
            if (!util.sameLayer(other.layer, p.layer)) continue;
            const dist = v2.distance(other.pos, p.pos);
            if (dist < bestDist) {
                bestDist = dist;
                best = other;
            }
        }
        if (best !== this.target) {
            this.target = best;
            // reaction time before the first shot
            this.reactTicker = util.random(0.45, 0.9) + (1 - this.skill) * 0.6;
        }

        // hold the best gun that still has ammo, or fists
        const slot = this.bestGunSlot();
        const wantSlot = slot ?? GameConfig.WeaponSlot.Melee;
        if (p.curWeapIdx !== wantSlot) {
            const msg = new net.InputMsg();
            msg.addInput(
                wantSlot === GameConfig.WeaponSlot.Primary
                    ? GameConfig.Input.EquipPrimary
                    : wantSlot === GameConfig.WeaponSlot.Secondary
                    ? GameConfig.Input.EquipSecondary
                    : GameConfig.Input.EquipMelee,
            );
            msg.toMouseDir = v2.copy(p.dir);
            p.handleInput(msg);
        }

        if (!this.target || bestDist > 25) {
            this.tryHeal();
        }

        // look for something worth picking up
        this.lootTarget = null;
        if (!this.target) {
            const needGun = slot === null || !p.weapons[0].type || !p.weapons[1].type;
            let bestLoot: Loot | null = null;
            let bestLootDist = LOOT_RANGE;
            const loots = this.game.lootBarn.loots;
            for (let i = 0; i < loots.length; i++) {
                const loot = loots[i];
                if (loot.destroyed || !util.sameLayer(loot.layer, p.layer)) continue;
                if (this.skipLoot.has(loot.__id)) continue;
                const def = GameObjectDefs.typeToDef(loot.type);
                const wanted = def.type === "gun"
                    ? needGun
                    : def.type === "ammo" || def.type === "heal" || def.type === "boost"
                        || def.type === "helmet" || def.type === "chest" || def.type === "backpack";
                if (!wanted) continue;
                const dist = v2.distance(loot.pos, p.pos);
                if (dist < bestLootDist) {
                    bestLootDist = dist;
                    bestLoot = loot;
                }
            }
            if (bestLoot !== this.lootTarget) this.lootTicker = 0;
            this.lootTarget = bestLoot;
        }
    }

    bestGunSlot(): number | null {
        const p = this.player;
        for (const idx of [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary]) {
            const weap = p.weapons[idx];
            if (!weap.type) continue;
            const def = GameObjectDefs.typeToDef(weap.type) as { type: string; ammo: string };
            if (def.type !== "gun") continue;
            if (weap.ammo > 0 || ((p.inventory as Record<string, number>)[def.ammo] ?? 0) > 0) return idx;
        }
        return null;
    }

    tryHeal() {
        const p = this.player;
        if (p.actionType !== GameConfig.Action.None) return;
        const inv = p.inventory;
        let input: Input | null = null;
        if (p.health < 35 && inv.healthkit > 0) input = GameConfig.Input.UseHealthKit;
        else if (p.health < 70 && inv.bandage > 0) input = GameConfig.Input.UseBandage;
        else if (p.boost < 50 && inv.soda > 0) input = GameConfig.Input.UseSoda;
        else if (p.boost < 50 && inv.painkiller > 0) input = GameConfig.Input.UsePainkiller;
        if (input === null) return;
        const msg = new net.InputMsg();
        msg.addInput(input);
        msg.toMouseDir = v2.copy(p.dir);
        p.handleInput(msg);
    }

    pickWanderPos() {
        const gas = this.game.gas;
        const r = gas.radNew * 0.6 * Math.sqrt(Math.random());
        this.wanderPos = v2.add(gas.posNew, v2.randomUnit(r));
        this.wanderTicker = util.random(5, 10);
    }
}

export class BotBarn {
    bots: AiBot[] = [];
    filled = false;

    /** bot lobby settings, read fresh for every match (the owner menu can change them) */
    settings: { enabled: boolean; botCount: number };

    constructor(readonly game: Game) {
        this.settings = readBotSettings();
    }

    get enabled() {
        // tests create their own players, so bots stay out of them
        return this.settings.enabled && this.settings.botCount > 0 && !process.env.VITEST;
    }

    update(dt: number) {
        // fill the lobby once the first real player has joined
        if (this.enabled && !this.filled && !this.game.started) {
            const hasHuman = this.game.playerBarn.players.some((p) => !this.isBot(p));
            if (hasHuman) {
                this.filled = true;
                const count = Math.min(this.settings.botCount, this.game.map.mapDef.gameMode.maxPlayers - 1);
                for (let i = 0; i < count; i++) {
                    this.addBot(i);
                }
            }
        }

        for (let i = 0; i < this.bots.length; i++) {
            this.bots[i].update(dt);
        }
    }

    /** owner menu: knock every bot out of the game */
    removeAll() {
        for (const bot of this.bots) {
            if (bot.player.dead) continue;
            bot.player.kill({
                damageType: GameConfig.DamageType.Gas,
                dir: v2.create(1, 0),
            });
        }
    }

    isBot(player: Player) {
        return this.bots.some((b) => b.player === player);
    }

    addBot(idx: number) {
        const game = this.game;
        const playerBarn = game.playerBarn;

        const group = game.isTeamMode ? playerBarn.addGroup(false) : undefined;
        const team = game.map.factionMode ? playerBarn.getSmallestTeam() : undefined;

        const client = new Client(game, new NoOpSocket(), null, "");
        client.isAiBot = true;
        game.clientBarn.clients.push(client);

        const pos = game.map.getSpawnPos(group, team);
        const name = BOT_NAMES[idx % BOT_NAMES.length]
            + (idx >= BOT_NAMES.length ? ` ${Math.floor(idx / BOT_NAMES.length) + 1}` : "");

        // isMobile turns on the server's automatic pickup of guns, ammo and gear
        const player = new Player(game, pos, 0, client, name, false, true);
        client.player = player;
        playerBarn.activatePlayer(player, group, team);

        this.bots.push(new AiBot(game, player));
    }
}
