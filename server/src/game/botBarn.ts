import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig, type Input } from "../../../shared/gameConfig.ts";
import * as net from "../../../shared/net/net.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { coldet } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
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
const SIGHT_RANGE = 42;
const LOOT_RANGE = 45;
const PROBE_RAD = 1.1;
/** how long a bot remembers where it last saw an enemy */
const MEMORY = 3.5;

type GunInfo = { slot: number; shotgun: boolean; longRange: boolean; speed: number; auto: boolean };

/**
 * A computer player that tries to play like a person: it only fights what it
 * can see, remembers where enemies went, walks around obstacles, leads its
 * shots, takes cover to reload and heal, and picks the right gun for the range.
 */
class AiBot {
    target: Player | null = null;
    lastSeenPos: Vec2 | null = null;
    lastSeenTime = 0;
    clock = 0;
    lootTarget: Loot | null = null;
    lootTicker = 0;
    /** loot we walked to but could not take (full slots, worse armor...) */
    skipLoot = new Set<number>();
    wanderPos: Vec2;
    wanderTicker = 0;
    thinkTicker = Math.random() * 0.3;
    steerTicker = 0;
    steerDir = v2.create(0, 0);
    reactTicker = 0;
    strafeDir = Math.random() < 0.5 ? 1 : -1;
    strafeTicker = 0;
    stuckTicker = 0;
    escapeTicker = 0;
    escapeDir = v2.create(1, 0);
    lastPos: Vec2;
    visible = false;

    // every bot plays a little differently: 0.35 is shaky, 1 is sharp
    skill = util.random(0.45, 0.95);
    /** where the bot is actually pointing; it turns toward targets at a limited speed */
    aimAngle = Math.random() * Math.PI * 2;
    aimDrift = util.random(-0.3, 0.3);
    aimDriftTarget = 0;
    burstTicker = 0;
    bursting = false;
    sprayTime = 0;
    clickTicker = 0;
    aggression = util.random(0, 1);

    constructor(readonly game: Game, readonly player: Player) {
        this.wanderPos = v2.copy(player.pos);
        this.lastPos = v2.copy(player.pos);
    }

    // ------------------------------------------------------------ senses

    /** obstacles that stop players and bullets between two points */
    lineOfSight(a: Vec2, b: Vec2): boolean {
        const layer = this.player.layer;
        for (const obj of this.game.grid.intersectLineSegment(a, b)) {
            if (obj.__type !== ObjectType.Obstacle) continue;
            if (!obj.collidable || obj.dead || !util.sameLayer(obj.layer, layer)) continue;
            if (collider.intersectSegment(obj.collider, a, b)) return false;
        }
        return true;
    }

    clearAt(pos: Vec2): boolean {
        const layer = this.player.layer;
        const circle = collider.createCircle(pos, PROBE_RAD);
        for (const obj of this.game.grid.intersectCollider(circle)) {
            if (obj.__type !== ObjectType.Obstacle) continue;
            if (!obj.collidable || obj.dead || !util.sameLayer(obj.layer, layer)) continue;
            if (coldet.test(circle, obj.collider)) return false;
        }
        return true;
    }

    /** the walkable direction closest to where we want to go */
    steer(desired: Vec2): Vec2 {
        const p = this.player;
        const want = v2.normalizeSafe(desired, v2.create(0, 0));
        if (v2.length(want) < 0.5) return want;
        let best = want;
        let bestScore = -Infinity;
        const base = Math.atan2(want.y, want.x);
        for (let i = 0; i < 16; i++) {
            const a = base + (i - 8) * (Math.PI / 8);
            const dir = v2.create(Math.cos(a), Math.sin(a));
            let score = v2.dot(dir, want) * 2 + v2.dot(dir, this.steerDir) * 0.35;
            for (const [dist, penalty] of [[1.4, 5], [2.8, 2.5], [4.4, 1.2]]) {
                if (!this.clearAt(v2.add(p.pos, v2.mul(dir, dist)))) {
                    score -= penalty;
                    break;
                }
            }
            if (score > bestScore) {
                bestScore = score;
                best = dir;
            }
        }
        return best;
    }

    guns(): GunInfo[] {
        const p = this.player;
        const out: GunInfo[] = [];
        for (const slot of [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary]) {
            const weap = p.weapons[slot];
            if (!weap.type) continue;
            const def = GameObjectDefs.typeToDef(weap.type) as {
                type: string;
                ammo: string;
                bulletCount?: number;
                fireMode?: string;
                bulletType?: string;
            };
            if (def.type !== "gun") continue;
            const ammoLeft = weap.ammo > 0 || ((p.inventory as Record<string, number>)[def.ammo] ?? 0) > 0;
            if (!ammoLeft) continue;
            const bullet = def.bulletType
                ? (GameObjectDefs.typeToDef(def.bulletType) as { speed?: number })
                : undefined;
            out.push({
                slot,
                shotgun: (def.bulletCount ?? 1) > 1 || def.ammo === "12gauge",
                longRange: def.fireMode === "single" && (def.ammo === "762mm" || def.ammo === "556mm"),
                speed: bullet?.speed ?? 100,
                auto: def.fireMode === "auto",
            });
        }
        return out;
    }

    /** shotgun up close, rifles at range, anything else in between */
    chooseGun(dist: number): GunInfo | null {
        const guns = this.guns();
        if (!guns.length) return null;
        if (dist < 9) return guns.find((g) => g.shotgun) ?? guns[0];
        if (dist > 22) return guns.find((g) => g.longRange) ?? guns.find((g) => !g.shotgun) ?? guns[0];
        return guns.find((g) => !g.shotgun) ?? guns[0];
    }

    equip(slot: number) {
        const p = this.player;
        if (p.curWeapIdx === slot) return;
        const msg = new net.InputMsg();
        msg.addInput(
            slot === GameConfig.WeaponSlot.Primary
                ? GameConfig.Input.EquipPrimary
                : slot === GameConfig.WeaponSlot.Secondary
                ? GameConfig.Input.EquipSecondary
                : GameConfig.Input.EquipMelee,
        );
        msg.toMouseDir = v2.copy(p.dir);
        p.handleInput(msg);
    }

    // ------------------------------------------------------------ every tick

    update(dt: number) {
        const p = this.player;
        if (p.dead) return;
        this.clock += dt;

        this.thinkTicker -= dt;
        if (this.thinkTicker <= 0) {
            this.thinkTicker = util.random(0.18, 0.3);
            this.think();
        }
        this.reactTicker -= dt;
        this.strafeTicker -= dt;
        if (this.strafeTicker <= 0) {
            // people change direction at uneven times
            this.strafeTicker = util.random(0.35, 1.3);
            if (Math.random() < 0.6) this.strafeDir *= -1;
        }

        const msg = new net.InputMsg();
        let desired = v2.create(0, 0);
        let aimPoint: Vec2 | null = null;
        let wantFire = false;

        const gas = this.game.gas;
        const outsideGas = v2.distance(p.pos, gas.currentPos) > gas.currentRad * 0.92;
        const target = this.target && !this.target.dead ? this.target : null;

        if (target && this.visible) {
            const toTarget = v2.sub(target.pos, p.pos);
            const dist = v2.length(toTarget);
            const dir = v2.normalizeSafe(toTarget, v2.create(1, 0));
            const gun = this.chooseGun(dist);
            if (gun) this.equip(gun.slot);
            const weap = p.weapons[p.curWeapIdx];
            const holdingGun = !!gun && p.curWeapIdx === gun.slot;
            const reloading = p.actionType === GameConfig.Action.Reload;
            const hurt = p.health < 35;

            // where to stand: shotguns close in, rifles keep their distance,
            // hurt or reloading players back off toward cover
            const ideal = !gun ? 0 : gun.shotgun ? 6 : gun.longRange ? 26 : 13 + this.aggression * 6;
            let approach = dist > ideal + 3 ? 0.9 : dist < ideal - 3 ? -0.8 : (this.aggression - 0.5) * 0.4;
            if (reloading || hurt) approach = -0.9;
            if (!gun) approach = this.armedEnemy(target) && dist > 4 ? -1 : 1;
            desired = v2.add(v2.mul(dir, approach), v2.mul(v2.perp(dir), this.strafeDir * (reloading ? 1.2 : 0.9)));

            // lead the target by its speed and the bullet's travel time
            const travel = gun ? dist / gun.speed : 0;
            const lead = v2.mul(target.moveVel, travel * (0.5 + this.skill * 0.5));
            aimPoint = v2.add(target.pos, lead);

            if (holdingGun && weap.ammo === 0 && !reloading) msg.addInput(GameConfig.Input.Reload);
            const inRange = holdingGun ? dist < SIGHT_RANGE : dist < 3.3;
            wantFire = this.reactTicker <= 0 && inRange && !reloading && p.actionType === GameConfig.Action.None;
            if (wantFire && holdingGun && gun!.auto) {
                // bursts with short breaks, like someone controlling recoil
                this.burstTicker -= dt;
                if (this.burstTicker <= 0) {
                    this.bursting = !this.bursting;
                    this.burstTicker = this.bursting ? util.random(0.35, 1.0) : util.random(0.12, 0.4);
                }
                wantFire = this.bursting;
            } else if (wantFire) {
                this.clickTicker -= dt;
                wantFire = this.clickTicker <= 0;
                if (wantFire) this.clickTicker = util.random(0.12, 0.32) / (0.6 + this.skill * 0.4);
            }
        } else if (target && this.lastSeenPos && this.clock - this.lastSeenTime < MEMORY) {
            // lost sight: go to where they were, ready to shoot
            desired = v2.sub(this.lastSeenPos, p.pos);
            aimPoint = this.lastSeenPos;
            if (v2.length(desired) < 2) this.lastSeenPos = null;
        } else if (this.lootTarget && !this.lootTarget.destroyed) {
            desired = v2.sub(this.lootTarget.pos, p.pos);
            this.lootTicker += dt;
            if (v2.length(desired) < 2) msg.addInput(GameConfig.Input.Loot);
            // give up on loot we can't reach or can't take
            if (this.lootTicker > 5 || (v2.length(desired) < 2 && this.lootTicker > 1)) {
                this.skipLoot.add(this.lootTarget.__id);
                this.lootTarget = null;
            }
        } else {
            desired = v2.sub(this.wanderPos, p.pos);
            this.wanderTicker -= dt;
            if (v2.length(desired) < 3 || this.wanderTicker <= 0) this.pickWanderPos();
        }

        // the gas always wins: run back to the safe zone
        if (outsideGas) desired = v2.sub(gas.posNew, p.pos);

        // walk around trees, rocks and walls instead of into them
        this.steerTicker -= dt;
        if (this.steerTicker <= 0) {
            this.steerTicker = 0.1;
            this.steerDir = this.steer(desired);
        }
        let move = v2.length(desired) > 0.05 ? this.steerDir : v2.create(0, 0);

        // stuck anyway: open a door if there is one, else pick a clear way out
        this.stuckTicker += dt;
        if (this.stuckTicker > 0.7) {
            this.stuckTicker = 0;
            if (v2.length(move) > 0.1 && v2.distance(p.pos, this.lastPos) < 0.8) {
                msg.addInput(GameConfig.Input.Interact);
                this.escapeTicker = util.random(0.5, 1.0);
                const a = Math.random() * Math.PI * 2;
                this.escapeDir = this.steer(v2.create(Math.cos(a), Math.sin(a)));
                this.strafeDir *= -1;
                if (this.lootTarget) this.skipLoot.add(this.lootTarget.__id);
                this.lootTarget = null;
            }
            this.lastPos = v2.copy(p.pos);
        }
        if (this.escapeTicker > 0) {
            this.escapeTicker -= dt;
            move = this.escapeDir;
        }

        if (v2.length(move) > 0.05) {
            msg.touchMoveActive = true;
            msg.touchMoveDir = v2.normalizeSafe(move, v2.create(1, 0));
            msg.touchMoveLen = 255;
        }

        // aim: turn toward the aim point like a hand on a mouse, with a little drift
        const lookAt = aimPoint ?? v2.add(p.pos, v2.length(move) > 0.05 ? move : p.dir);
        const toAim = v2.sub(lookAt, p.pos);
        const aimDist = Math.max(1, v2.length(toAim));
        if (Math.random() < dt * 2) this.aimDriftTarget = util.random(-1, 1);
        this.aimDrift += (this.aimDriftTarget - this.aimDrift) * Math.min(1, dt * 4);
        this.sprayTime = wantFire ? this.sprayTime + dt : Math.max(0, this.sprayTime - dt * 2);
        const spread = aimPoint
            ? (0.05 + (1 - this.skill) * 0.2) * (0.6 + Math.min(aimDist, 40) / 40)
                + Math.min(this.sprayTime, 1.5) * 0.04
            : 0;
        const wantAngle = Math.atan2(toAim.y, toAim.x) + this.aimDrift * spread;
        let diff = wantAngle - this.aimAngle;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const maxTurn = (aimPoint ? 3 + this.skill * 4 : 6) * dt;
        this.aimAngle += Math.max(-maxTurn, Math.min(maxTurn, diff));
        // hold fire until roughly on target
        if (wantFire && Math.abs(diff) < 0.25) {
            msg.shootStart = true;
            msg.shootHold = true;
        }
        msg.toMouseDir = v2.create(Math.cos(this.aimAngle), Math.sin(this.aimAngle));
        msg.toMouseLen = Math.min(aimDist, net.Constants.MouseMaxDist);

        p.handleInput(msg);
    }

    armedEnemy(other: Player): boolean {
        const weap = other.weapons[other.curWeapIdx];
        return !!weap?.type && GameObjectDefs.typeToDef(weap.type).type === "gun";
    }

    // ------------------------------------------------------------ a few times a second

    think() {
        const p = this.player;

        // the closest enemy we can actually see
        const armed = this.guns().length > 0;
        const range = armed ? SIGHT_RANGE : 14;
        const candidates: Array<[number, Player]> = [];
        for (const other of this.game.playerBarn.livingPlayers) {
            if (other === p || other.dead || other.teamId === p.teamId) continue;
            if (!util.sameLayer(other.layer, p.layer)) continue;
            const dist = v2.distance(other.pos, p.pos);
            if (dist < range) candidates.push([dist, other]);
        }
        candidates.sort((a, b) => a[0] - b[0]);
        let seen: Player | null = null;
        for (const [, other] of candidates.slice(0, 4)) {
            if (this.lineOfSight(p.pos, other.pos)) {
                seen = other;
                break;
            }
        }
        this.visible = !!seen;
        if (seen) {
            if (seen !== this.target) {
                // reaction time before the first shot at someone new
                this.reactTicker = util.random(0.3, 0.6) + (1 - this.skill) * 0.45;
            }
            this.target = seen;
            this.lastSeenPos = v2.copy(seen.pos);
            this.lastSeenTime = this.clock;
        } else if (this.target && (this.target.dead || this.clock - this.lastSeenTime > MEMORY)) {
            this.target = null;
        }

        // with nobody in sight: hold a gun, top up health and boost, reload
        if (!seen) {
            const guns = this.guns();
            if (guns.length) this.equip(guns[0].slot);
            else this.equip(GameConfig.WeaponSlot.Melee);
            if (this.clock - this.lastSeenTime > 1.5) this.tryHeal();
            const weap = p.weapons[p.curWeapIdx];
            if (
                weap?.type && GameObjectDefs.typeToDef(weap.type).type === "gun"
                && p.actionType === GameConfig.Action.None
            ) {
                const def = GameObjectDefs.typeToDef(weap.type) as { maxClip: number };
                if (weap.ammo < def.maxClip * 0.5) {
                    const msg = new net.InputMsg();
                    msg.addInput(GameConfig.Input.Reload);
                    msg.toMouseDir = v2.copy(p.dir);
                    p.handleInput(msg);
                }
            }
        }

        // look for something worth picking up when nobody is around
        if (this.target) {
            this.lootTarget = null;
            return;
        }
        if (this.lootTarget && !this.lootTarget.destroyed) return;
        const needGun = this.guns().length < 2;
        const ranked: Array<[number, Loot]> = [];
        for (const loot of this.game.lootBarn.loots) {
            if (loot.destroyed || !util.sameLayer(loot.layer, p.layer)) continue;
            if (this.skipLoot.has(loot.__id)) continue;
            const dist = v2.distance(loot.pos, p.pos);
            if (dist > LOOT_RANGE) continue;
            const def = GameObjectDefs.typeToDef(loot.type);
            let value = 0;
            if (def.type === "gun") value = needGun ? 3 : 0;
            else if (def.type === "helmet" || def.type === "chest" || def.type === "backpack") value = 2;
            else if (def.type === "heal" || def.type === "boost") value = 1.5;
            else if (def.type === "ammo") value = 1;
            else if (def.type === "scope") value = 0.6;
            if (value > 0) ranked.push([dist / value, loot]);
        }
        ranked.sort((a, b) => a[0] - b[0]);
        // of the best few, prefer one in plain sight (it is probably reachable)
        let bestLoot: Loot | null = ranked[0]?.[1] ?? null;
        for (const [, loot] of ranked.slice(0, 3)) {
            if (this.lineOfSight(p.pos, loot.pos)) {
                bestLoot = loot;
                break;
            }
        }
        if (bestLoot !== this.lootTarget) this.lootTicker = 0;
        this.lootTarget = bestLoot;
    }

    tryHeal() {
        const p = this.player;
        if (p.actionType !== GameConfig.Action.None) return;
        const inv = p.inventory;
        let input: Input | null = null;
        if (p.health < 55 && inv.healthkit > 0) input = GameConfig.Input.UseHealthKit;
        else if (p.health < 85 && inv.bandage > 0) input = GameConfig.Input.UseBandage;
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
