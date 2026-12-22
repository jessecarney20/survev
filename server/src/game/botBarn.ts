import { GameObjectDefs, MapObjectDefs } from "../../../shared/defs/register.ts";
import { GameConfig, type InventoryItem } from "../../../shared/gameConfig.ts";
import type { BotDifficulty } from "../../../shared/net/editMsg.ts";
import * as net from "../../../shared/net/net.ts";
import { ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { coldet, type Collider } from "../../../shared/utils/coldet.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import { BotDragon } from "./botDragon.ts";
import { BotDrop } from "./botDrop.ts";
import { botLoadout, shuffledNames } from "./botLooks.ts";
import { BotLoot, gunValue } from "./botLoot.ts";
import { BotNav, BotPath, type Destination } from "./botNav.ts";
import { BotRider } from "./botRider.ts";
import { type BotSettings, readBotSettings } from "./botSettings.ts";
import { BotWall } from "./botWall.ts";
import { Client } from "./client.ts";
import type { Game } from "./game.ts";
import type { Husky } from "./objects/husky.ts";
import type { Loot } from "./objects/loot.ts";
import type { Obstacle } from "./objects/obstacle.ts";
import { Player } from "./objects/player.ts";
import { NoOpSocket } from "./socket.ts";

//
// Computer-controlled players for "bot lobbies".
// Bots are normal players with no network connection. Each tick they build
// the same input message a real client would send, so they follow every game rule.
//

/** the throwables bots use in a fight (not snowballs: they would only pelt each other) */
const BOT_GRENADES = new Set(["frag", "cryo_grenade", "mirv"]);

/** how far around it a throwable hurts, 0 for the ones nobody runs from */
const blastRads = new Map<string, number>();
function blastRad(type: string) {
    let rad = blastRads.get(type);
    if (rad === undefined) {
        const def = GameObjectDefs.typeToDefSafe(type);
        const blast = def?.type === "throwable" ? GameObjectDefs.typeToDefSafe(def.explosionType) : undefined;
        rad = blast?.type === "explosion" && blast.damage >= 15 ? blast.rad.max : 0;
        blastRads.set(type, rad);
    }
    return rad;
}

// how far bots notice enemies and loot (in world units, the screen is about 50 wide)
const SIGHT_RANGE = 42;
/** how far away someone at a Snowcat's cannon starts fights */
const CANNON_RANGE = 46;
const LOOT_RANGE = 45;
const PROBE_RAD = 1.1;
/** how near is too near to shoot at something that blows up when it breaks */
function blastReach(explosion: string) {
    const blast = GameObjectDefs.typeToDefSafe(explosion);
    return blast?.type === "explosion" ? math.lerp(0.6, blast.rad.min, blast.rad.max) : 0;
}
/** (none of them reaches further than this) */
const MAX_BLAST_REACH = 11;
/** a sled with this much of its health left could go up with the next few shots */
const SHOT_UP = 0.35;
/** a bullet off a metal wall this far away still hurts when it comes back */
const BOUNCE_RANGE = 24;
/** how long a bot that chases remembers where it last saw an enemy */
const MEMORY = 3.5;
/** how long a bot shoots at the ice someone hides behind */
const SIEGE = 7;
/** how long a careful bot watches the spot an enemy disappeared at */
const HOLD = 1.6;
/** players in a bush are hard to spot from further than this */
const BUSH_SPOT_RANGE = 7;
/** steering tries these directions (in 1/16ths of a turn) from straight ahead outward */
const STEER_ORDER = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7, 8];

/**
 * What each difficulty changes: aim (skill), seconds before the first shot at someone new
 * (react), how fast the aim turns (turn), how pushy bots are (push) and how freely they
 * pull the trigger (trigger: longer bursts and shorter pauses above 1).
 */
const DIFFICULTY: Record<
    BotDifficulty,
    { skill: [number, number]; react: [number, number]; turn: number; push: number; trigger: number }
> = {
    easy: { skill: [0.05, 0.3], react: [0.75, 1.2], turn: 0.65, push: -0.25, trigger: 0.6 },
    normal: { skill: [0.38, 0.7], react: [0.4, 0.7], turn: 1, push: 0, trigger: 1 },
    hard: { skill: [0.65, 0.88], react: [0.25, 0.45], turn: 1.3, push: 0, trigger: 1.1 },
    pro: { skill: [0.88, 1], react: [0.13, 0.25], turn: 1.7, push: 0, trigger: 1.2 },
};

/**
 * How many of everybody are still there in a good match (0 to 1), by how far the gas has
 * come. When it goes faster than that bots let each other go more often, when it drags they
 * look for fights, so there is somebody left for the night at the end.
 */
const SURVIVORS: ReadonlyArray<readonly [number, number]> = [
    [0, 1],
    [0.12, 0.98],
    [0.27, 0.88],
    [0.4, 0.74],
    [0.53, 0.58],
    [0.67, 0.42],
    [0.8, 0.26],
    [0.9, 0.14],
    [1, 0.04],
];

type GunInfo = {
    slot: number;
    /** better the closer they are: a shotgun, the Frostmaw */
    close: boolean;
    /** nothing of it gets further than this */
    reach: number;
    longRange: boolean;
    speed: number;
    auto: boolean;
    /** nothing to steady between bursts: hold it on them */
    hold: boolean;
    /** the better gun is the one in hand when nothing else decides */
    power: number;
};

/**
 * A computer player that tries to play like a person: it loots before it
 * looks for fights, only fights what it can see, runs from guns when it has
 * none, fights back when shot, ducks behind cover to reload and heal,
 * remembers where enemies went and picks the right gun for the range.
 */
export class AiBot {
    target: Player | null = null;
    /** the target is in sight right now */
    visible = false;
    /** go after a target that broke line of sight (careful bots hold the angle instead) */
    chasing = false;
    lastSeenPos: Vec2 | null = null;
    lastSeenTime = -99;
    /** an armed enemy we are running from (we have no gun) */
    avoidPos: Vec2 | null = null;
    avoidTime = -99;
    /** losing, reloading or running: head for cover */
    retreating = false;
    cover: Vec2 | null = null;
    coverTicker = 0;
    /** whoever hurt us last, and when */
    attacker: Player | null = null;
    hurtTime = -99;
    damageSeen = 0;
    /** kills seen so far, and when to celebrate the last one (bots emote now and then) */
    killsSeen = 0;
    emoteAt = Infinity;
    lastEmote = -99;
    /** enemies we decided to let go for now (player id -> until when) */
    passOn = new Map<number, number>();

    /** on the way down from the sleigh (botDrop.ts) */
    drop: BotDrop | null = null;

    /** seconds since they landed */
    clock = 0;
    lootTarget: Loot | null = null;
    lootTicker = 0;
    /** how long we have been standing on it */
    private lootAt = 0;
    /** what is worth picking up */
    loot: BotLoot;
    /** loot we walked to but could not take (full slots, worse armor...) */
    skipLoot = new Set<number>();
    /** a crate (or anything else with loot inside) we are breaking open */
    crate: Obstacle | null = null;
    /** where to stand for that, looked up again now and then (others break things too) */
    private crateSpot: Vec2 | null = null;
    private crateSpotTicker = 0;
    crateTicker = 0;
    skipCrates = new Set<number>();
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

    // personality: every bot plays a little differently
    /** 0 is careful, 1 is reckless */
    temper = Math.random();
    /** some players go for punches at the start, most go for loot */
    brawler = Math.random() < 0.3;
    /** seconds spent gearing up before going looking for fights */
    lootUntil = util.random(110, 250) * (1.3 - this.temper * 0.6);

    // set by the difficulty
    /** aim: 0.1 is shaky, 1 is sharp */
    skill = 0.6;
    aggression = 0.5;
    react: [number, number] = [0.4, 0.7];
    turnSpeed = 1;
    trigger = 1;

    /** where the bot is actually pointing; it turns toward targets at a limited speed */
    aimAngle = Math.random() * Math.PI * 2;
    aimDrift = util.random(-0.3, 0.3);
    aimDriftTarget = 0;
    burstTicker = 0;
    bursting = false;
    /** a grenade being thrown (equip, cook, release), and the wait before the next */
    nade: { phase: number; t: number; cook: number; wall?: boolean } | null = null;
    nadeTicker = util.random(15, 30);
    /** the airstrike zone the bot is standing in, and how long until it notices */
    strike: { pos: Vec2; rad: number } | null = null;
    strikeTicker = 0;
    sprayTime = 0;
    clickTicker = 0;
    /** the way to wherever we are going */
    path: BotPath;
    /** where that is, set anew every tick */
    private goal: Destination | null = null;
    private onPath = false;
    private stuckCount = 0;
    /** Ice Walls: throwing them up, shooting them down */
    wall: BotWall;
    /** shooting at the ice someone hides behind */
    breaking = false;
    /** snowmobiles: taking them, driving them */
    rider: BotRider;
    /** the Ice Dragon: shooting at it, getting out of its way */
    dragon: BotDragon;
    /** a sled is coming at us: when we noticed */
    dodgeAt = Infinity;
    /** some leave for the new circle with time to spare, some at the last moment */
    private headStart = util.random(2, 16);
    private leaving = false;
    /** the Frost Golem is coming at us: when we start to run */
    private golemAt = Infinity;
    /** our dog barks: where it thinks somebody is */
    private hunch: { pos: Vec2; until: number } | null = null;
    /** most people can't walk past a dog */
    likesDogs = Math.random() < 0.7;
    /** grenades close by: when we notice each of them (some never) */
    private nadesSeen = new Map<number, number>();

    constructor(readonly game: Game, readonly player: Player, difficulty: BotDifficulty) {
        this.wanderPos = v2.copy(player.pos);
        this.lastPos = v2.copy(player.pos);
        this.rider = new BotRider(this);
        this.dragon = new BotDragon(this);
        this.wall = new BotWall(this);
        this.path = new BotPath(this);
        this.loot = new BotLoot(this);
        this.setDifficulty(difficulty);
    }

    setDifficulty(difficulty: BotDifficulty) {
        const def = DIFFICULTY[difficulty] ?? DIFFICULTY.normal;
        this.skill = util.random(def.skill[0], def.skill[1]);
        this.react = def.react;
        this.turnSpeed = def.turn;
        this.trigger = def.trigger;
        this.aggression = math.clamp(this.temper + def.push, 0, 1);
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

    /** metal throws bullets back: would a shot that way come back to us? */
    private bouncesBack(angle: number): boolean {
        const { pos, layer, rad } = this.player;
        const dir = v2.create(Math.cos(angle), Math.sin(angle));
        const end = v2.add(pos, v2.mul(dir, BOUNCE_RANGE));
        let first: { at: Vec2; normal: Vec2; dist: number; metal: boolean } | null = null;
        for (const obj of this.game.grid.intersectLineSegment(pos, end)) {
            if (obj.__type !== ObjectType.Obstacle || !obj.collidable || obj.dead) continue;
            if (obj.height < GameConfig.bullet.height || !util.sameLayer(obj.layer, layer)) continue;
            const hit = collider.intersectSegment(obj.collider, pos, end);
            if (!hit) continue;
            const dist = v2.distance(pos, hit.point);
            if (first && first.dist <= dist) continue;
            const metal = !!MapObjectDefs.typeToDef(obj.type, "obstacle").reflectBullets;
            first = { at: hit.point, normal: hit.normal, dist, metal };
        }
        if (!first?.metal) return false;
        const back = v2.sub(dir, v2.mul(first.normal, 2 * v2.dot(dir, first.normal)));
        const home = v2.sub(pos, first.at);
        const along = v2.dot(home, back);
        return along > 0 && v2.length(v2.sub(home, v2.mul(back, along))) < rad + 1;
    }

    /** a barrel or a wrecked sled right here: would a shot that way blow it up in our face? */
    private pointBlank(angle: number): boolean {
        const { pos, layer, activeWeapon } = this.player;
        const gun = GameObjectDefs.typeToDefSafe(activeWeapon);
        const spread = gun?.type === "gun" ? math.deg2rad(gun.shotSpread + gun.moveSpread) / 2 : 0;
        const reach = gun?.type === "gun" ? MAX_BLAST_REACH : 3;
        // (whoever stands in front of it takes the bullets)
        const foe = this.target && this.visible ? v2.distance(this.target.pos, pos) : Infinity;
        for (const obj of this.game.grid.intersectCollider(collider.createCircle(pos, reach))) {
            let explosion: string | undefined;
            let size = 0;
            if (obj.__type === ObjectType.Obstacle) {
                if (obj.dead || !util.sameLayer(obj.layer, layer)) continue;
                explosion = MapObjectDefs.typeToDef(obj.type, "obstacle").explosion;
                const { min, max } = collider.toAabb(obj.collider);
                size = v2.distance(min, max) / 2;
            } else if (obj.__type === ObjectType.Vehicle) {
                if (obj.dead || obj.healthT > SHOT_UP || layer !== 0) continue;
                explosion = obj.def.explosion;
                size = obj.def.reach * 0.75;
            }
            if (!explosion) continue;
            const to = v2.sub(obj.pos, pos);
            const dist = v2.length(to);
            if (dist > Math.min(foe, blastReach(explosion))) continue;
            const off = Math.abs(math.angleDiff(angle, Math.atan2(to.y, to.x)));
            if (off < spread + Math.atan2(size, dist)) return true;
        }
        return false;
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

    inBush(other: Player): boolean {
        const circle = collider.createCircle(other.pos, 0.4);
        for (const obj of this.game.grid.intersectCollider(circle)) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead) continue;
            if (!util.sameLayer(obj.layer, other.layer)) continue;
            if (!MapObjectDefs.typeToDef(obj.type, "obstacle").isBush) continue;
            if (coldet.test(circle, obj.collider)) return true;
        }
        return false;
    }

    /** which way to run from the grenade closest to going off in our face */
    private runFromGrenade(): Vec2 | null {
        const p = this.player;
        const { projectiles } = this.game.projectileBarn;
        if (!projectiles.length) {
            this.nadesSeen.clear();
            return null;
        }
        let away: Vec2 | null = null;
        let worst = 0;
        for (const proj of projectiles) {
            if (proj.dead || proj.destroyed || !util.sameLayer(proj.layer, p.layer)) continue;
            const rad = blastRad(proj.type);
            if (!rad) continue;
            // (still flying: where it is headed)
            const at = v2.add(proj.pos, v2.mul(proj.vel, 0.35));
            const danger = rad + 3 - v2.distance(at, p.pos);
            if (danger <= 0) continue;
            let when = this.nadesSeen.get(proj.__id);
            if (when === undefined) {
                // everybody knows where their own one went
                const notices = proj.playerId === p.__id || Math.random() < 0.35 + this.skill * 0.6;
                const delay = proj.playerId === p.__id ? 0 : util.random(this.react[0], this.react[1]) * 1.3;
                when = notices ? this.clock + delay : Infinity;
                this.nadesSeen.set(proj.__id, when);
            }
            if (this.clock < when || danger <= worst) continue;
            worst = danger;
            away = v2.normalizeSafe(v2.sub(p.pos, at), this.steerDir);
        }
        return away;
    }

    /**
     * The Frost Golem is coming: nobody stands still for its hammer. Run until there is
     * room again (it is slower than we are), then shoot from there.
     */
    private keepFromGolem(): { way: Vec2; dist: number } | null {
        const p = this.player;
        const golem = this.game.frostGolem.player;
        if (!golem || golem.dead || golem.teamId === p.teamId || p.vehicle || !util.sameLayer(golem.layer, p.layer)) {
            this.golemAt = Infinity;
            return null;
        }
        const off = v2.sub(p.pos, golem.pos);
        const dist = v2.length(off);
        const running = this.golemAt < this.clock;
        if (dist > (running ? 18 : 13)) {
            this.golemAt = Infinity;
            return null;
        }
        if (this.golemAt === Infinity) {
            this.golemAt = this.clock + util.random(this.react[0], this.react[1]) * (dist < 7 ? 0.4 : 1);
        }
        if (!running) return null;
        // away from it, leaning toward the safe zone
        const { gas } = this.game;
        const safe = v2.normalizeSafe(v2.sub(gas.posNew, p.pos), v2.create(0, 0));
        const away = v2.add(v2.normalizeSafe(off, this.steerDir), v2.mul(safe, this.inGas() ? 1.1 : 0.35));
        return { way: v2.normalizeSafe(away, this.steerDir), dist };
    }

    /** the red zone is here, or about to be */
    private inGas(): boolean {
        const { gas } = this.game;
        return v2.distance(this.player.pos, gas.currentPos) > gas.currentRad * 0.92;
    }

    /** time to get going: the new circle is far, and the red zone will not wait for us */
    private mustLeave(): boolean {
        const { gas } = this.game;
        const way = v2.distance(this.player.pos, gas.posNew) - gas.radNew * 0.88;
        // (once on the way, a few steps closer are no reason to turn back)
        const time = way / 9 + this.headStart + (this.leaving ? 12 : 0);
        return this.leaving = way > 0 && gas.closedIn < time;
    }

    /** break this open next (or stop doing that) */
    private breakOpen(crate: Obstacle | null) {
        if (crate === this.crate) return;
        this.crate = crate;
        this.crateSpot = null;
        this.crateTicker = this.crateSpotTicker = 0;
    }

    /** nothing else between us and what we want to break open */
    private canHit(crate: Obstacle, from: Vec2): boolean {
        const { min, max } = collider.toAabb(crate.collider);
        // (its nearest side: the far one may well be inside a wall)
        const side = v2.create(math.clamp(from.x, min.x, max.x), math.clamp(from.y, min.y, max.y));
        return !this.game.grid.intersectLineSegment(from, side).some((obj) =>
            obj !== crate && obj.__type === ObjectType.Obstacle && !obj.dead && obj.collidable
            && util.sameLayer(obj.layer, crate.layer) && collider.intersectSegment(obj.collider, from, side)
        );
    }

    /** where to stand to break something open: next to it, with nothing else in between */
    private besideCrate(crate: Obstacle): Vec2 | null {
        const { min, max } = collider.toAabb(crate.collider);
        const middle = v2.mul(v2.add(min, max), 0.5);
        const p = this.player;
        const { nav } = this.game.botBarn;
        let best: Vec2 | null = null;
        let bestDist = Infinity;
        for (let i = 0; i < 16; i++) {
            const a = (i / 16) * Math.PI * 2;
            const out = v2.create(Math.cos(a), Math.sin(a));
            const edge = v2.create(
                math.clamp(middle.x + out.x * 20, min.x, max.x),
                math.clamp(middle.y + out.y * 20, min.y, max.y),
            );
            const at = v2.add(edge, v2.mul(out, 1.5));
            const dist = v2.distance(at, p.pos);
            if (dist >= bestDist || !nav.fits(at, p.layer & 1) || !this.canHit(crate, at)) continue;
            best = at;
            bestDist = dist;
        }
        return best;
    }

    /** somebody's Ice Wall between us and everywhere else: that has to go */
    private findIce(): Obstacle | null {
        const p = this.player;
        for (const obj of this.game.grid.intersectCollider(collider.createCircle(p.pos, 9))) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !obj.type.startsWith("ice_wall")) continue;
            if (util.sameLayer(obj.layer, p.layer) && !this.skipCrates.has(obj.__id)) return obj;
        }
        return null;
    }

    /** enemies we can see, closest first */
    lookAround(attacker: Player | null): Array<[number, Player]> {
        const p = this.player;
        const near: Array<[number, Player]> = [];
        for (const other of this.game.playerBarn.livingPlayers) {
            if (other === p || other.dead || other.aloft || other.teamId === p.teamId) continue;
            if (!util.sameLayer(other.layer, p.layer)) continue;
            const dist = v2.distance(other.pos, p.pos);
            // whoever is shooting at us gets noticed from a bit further, and so is everyone
            // from the hatch of a Snowcat
            if (dist < (other === attacker || p.shielded ? SIGHT_RANGE * 1.3 : SIGHT_RANGE)) near.push([dist, other]);
        }
        near.sort((a, b) => a[0] - b[0]);
        const seen: Array<[number, Player]> = [];
        let checked = 0;
        for (const entry of near) {
            const [dist, other] = entry;
            if (checked >= 4 && other !== attacker) continue;
            checked++;
            if (!this.lineOfSight(p.pos, other.pos)) continue;
            if (dist > BUSH_SPOT_RANGE && other !== attacker && this.inBush(other)) continue;
            seen.push(entry);
        }
        return seen;
    }

    /** our dog barks at somebody we can't see (husky.ts) */
    hearDog(at: Vec2) {
        if (this.target) return;
        // (roughly over there)
        const pos = v2.add(at, v2.randomUnit(util.random(0, 5)));
        this.hunch = { pos, until: this.clock + util.random(2.5, 4.5) };
        const keen = this.guns().length > 0 && this.player.health > 60 && this.game.botBarn.pace > 0.75;
        if (keen && Math.random() < 0.2 + this.aggression * 0.6 && !this.player.vehicle) {
            this.wanderPos = pos;
            this.wanderTicker = 10;
        }
    }

    /** a dog nobody has yet: over to it, when there is nothing else to do */
    private strayDog() {
        const { huskyBarn, gas } = this.game;
        const p = this.player;
        if (!this.likesDogs || this.clock < 25 || p.layer !== 0 || p.vehicle || huskyBarn.of(p)) return null;
        for (const husky of huskyBarn.huskies) {
            if (husky.owner || husky.layer !== 0 || v2.distance(husky.pos, p.pos) > 34) continue;
            if (v2.distance(husky.pos, gas.posNew) < gas.radNew) return husky;
        }
        return null;
    }

    hasGun(other: Player): boolean {
        if (other.shielded) return true;
        for (const slot of [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary]) {
            const type = other.weapons[slot].type;
            if (type && GameObjectDefs.typeToDef(type).type === "gun") return true;
        }
        return false;
    }

    /** someone in a Snowcat, and we are not the kind to stand there and shoot at its armour */
    private outgunnedBy(other: Player): boolean {
        if (!other.shielded || this.player.shielded) return false;
        return other.vehicle!.healthT > 0.4 && this.aggression < 0.5;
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
                ammoInfinite?: boolean;
                barrelLength?: number;
            };
            if (def.type !== "gun") continue;
            const ammoLeft = weap.ammo > 0 || def.ammoInfinite
                || ((p.inventory as Record<string, number>)[def.ammo] ?? 0) > 0;
            if (!ammoLeft) continue;
            const bullet = def.bulletType
                ? (GameObjectDefs.typeToDef(def.bulletType) as { speed?: number; frost?: object; distance?: number })
                : undefined;
            out.push({
                slot,
                close: (def.bulletCount ?? 1) > 1 || def.ammo === "12gauge" || !!bullet?.frost,
                reach: bullet?.frost ? bullet.distance! + def.barrelLength! - 1.5 : SIGHT_RANGE,
                longRange: def.fireMode === "single" && (def.ammo === "762mm" || def.ammo === "556mm"),
                speed: bullet?.speed ?? 100,
                auto: def.fireMode === "auto",
                hold: !!bullet?.frost,
                power: gunValue(weap.type).power,
            });
        }
        return out.sort((a, b) => b.power - a.power);
    }

    /** shotgun (or a breath of frost) up close, rifles at range, anything else in between */
    chooseGun(dist: number): GunInfo | null {
        const guns = this.guns();
        if (!guns.length) return null;
        if (dist < 9) return guns.find((g) => g.close) ?? guns[0];
        const far = guns.find((g) => !g.close) ?? guns[0];
        return dist > 22 ? guns.find((g) => g.longRange) ?? far : far;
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
                : slot === GameConfig.WeaponSlot.Throwable
                ? GameConfig.Input.EquipThrowable
                : GameConfig.Input.EquipMelee,
        );
        msg.toMouseDir = v2.copy(p.dir);
        p.handleInput(msg);
    }

    /** a grenade ready to be taken out: the one in the slot, or another from the bag */
    private pickGrenade(): boolean {
        const p = this.player;
        const slot = GameConfig.WeaponSlot.Throwable;
        if (BOT_GRENADES.has(p.weapons[slot].type)) return true;
        if (p.curWeapIdx === slot) return false;
        for (const type of BOT_GRENADES) {
            if (!p.invManager.has(type as InventoryItem)) continue;
            p.weaponManager.setWeapon(slot, type, 0);
            return true;
        }
        return false;
    }

    /** two guns and armor, after a short while: ready to go looking for fights */
    geared(): boolean {
        const p = this.player;
        return this.clock > 90 && this.guns().length > 1 && !!p.helmet && !!p.chest;
    }

    /** the gas is small or few are left: everyone has to fight now */
    lateGame(): boolean {
        const { startedTime, playerBarn, botBarn } = this.game;
        return startedTime > 300 || (playerBarn.contenders.length <= 6 && botBarn.pace > 0.7);
    }

    /** how far away a ready bot starts fights, by the guns it carries */
    fightRange(guns: GunInfo[]): number {
        let range = 12;
        for (const g of guns) {
            range = Math.max(range, g.longRange ? 34 : g.close ? 12 : g.auto ? 24 : 20);
        }
        return range * (0.75 + this.aggression * 0.5);
    }

    /** the other player is pointing roughly at us */
    aimingAt(other: Player): boolean {
        const to = v2.normalizeSafe(v2.sub(this.player.pos, other.pos), v2.create(1, 0));
        return v2.dot(other.dir, to) > 0.85;
    }

    /** the closest crate, present or locker worth breaking open (never anything that explodes) */
    findCrate(): Obstacle | null {
        const p = this.player;
        let best: Obstacle | null = null;
        let bestDist = 30;
        for (const obj of this.game.grid.intersectCollider(collider.createCircle(p.pos, 30))) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !obj.destructible) continue;
            if (!util.sameLayer(obj.layer, p.layer) || this.skipCrates.has(obj.__id)) continue;
            if (obj.isDoor || obj.isWall) continue;
            const def = MapObjectDefs.typeToDef(obj.type, "obstacle");
            if (!def.loot.length || def.explosion || def.health > 250) continue;
            // (fists do nothing to these)
            if (def.armorPlated || def.stonePlated) continue;
            const dist = v2.distance(obj.pos, p.pos);
            if (dist < bestDist) {
                bestDist = dist;
                best = obj;
            }
        }
        return best;
    }

    /** the locked Legendary Drop is near enough to be worth the run */
    goForLegendary(): boolean {
        const crate = this.game.map.legendaryCrate;
        if (!crate || crate.dead || !crate.button?.canUse) return false;
        if (!util.sameLayer(crate.layer, this.player.layer)) return false;
        return v2.distance(crate.pos, this.player.pos) < 90 + this.aggression * 60;
    }

    /** a sled is about to run us over: which way to jump */
    dodge(): Vec2 | null {
        const p = this.player;
        if (p.vehicle || p.layer !== 0) return null;
        for (const sled of this.game.vehicleBarn.vehicles) {
            const { tracked } = sled.def;
            if (sled.dead || sled.airborne > 0 || sled.speed < (tracked ? 4 : 9)) continue;
            if (sled.driver && sled.driver.teamId === p.teamId) continue;
            const to = v2.sub(p.pos, sled.pos);
            if (v2.length(to) > (tracked ? 11 : 7) + sled.speed * 0.6) continue;
            const dir = v2.normalizeSafe(sled.vel);
            const side = v2.perp(dir);
            const off = v2.dot(to, side);
            if (v2.dot(to, dir) < 0 || Math.abs(off) > (tracked ? 5.2 : 3.8)) continue;
            // out of its way on the side we are already on
            return v2.mul(side, off >= 0 ? 1 : -1);
        }
        return null;
    }

    /** a spot the threat can't see, away from the threat, not too far to run to */
    findCover(threat: Vec2): Vec2 | null {
        const p = this.player;
        const away = v2.normalizeSafe(v2.sub(p.pos, threat), v2.create(1, 0));
        let best: Vec2 | null = null;
        let bestScore = Infinity;
        for (let i = 0; i < 12; i++) {
            const a = (i / 12) * Math.PI * 2;
            const dir = v2.create(Math.cos(a), Math.sin(a));
            const toward = -v2.dot(dir, away);
            if (toward > 0.55) continue;
            for (const d of [4, 7, 10, 13]) {
                const pt = v2.add(p.pos, v2.mul(dir, d));
                if (!this.clearAt(pt)) break;
                if (this.lineOfSight(pt, threat)) continue;
                // close cover is quicker to reach, cover further from them is safer
                const score = d * 0.5 + toward * 6 - Math.min(v2.distance(pt, threat), 30) * 0.3;
                if (score < bestScore) {
                    bestScore = score;
                    best = pt;
                }
                break;
            }
        }
        return best;
    }

    // ------------------------------------------------------------ every tick

    update(dt: number) {
        const p = this.player;
        if (p.dead) return;
        if (this.drop) {
            if (p.aloft) {
                this.drop.update(dt);
                return;
            }
            // down: look round from here
            this.drop = null;
            this.wanderPos = v2.copy(p.pos);
            this.lastPos = v2.copy(p.pos);
            this.aimAngle = Math.atan2(p.dir.y, p.dir.x);
        }
        this.clock += dt;
        this.wall.update(dt);

        // a kill: sometimes a quick emote a moment later, like a player would
        if (p.kills > this.killsSeen) {
            this.killsSeen = p.kills;
            if (Math.random() < 0.4 && this.clock - this.lastEmote > 8) {
                this.emoteAt = this.clock + util.random(0.5, 1.4);
            }
        }
        const rider = this.rider;
        if (this.clock >= this.emoteAt) {
            this.emoteAt = Infinity;
            this.lastEmote = this.clock;
            const emotes = ["emote_happyface", "emote_thumbsup", "emote_surviv"];
            this.game.playerBarn.addEmote(emotes[Math.floor(Math.random() * emotes.length)], p.__id);
        }

        const gas = this.game.gas;
        const gasDist = v2.distance(p.pos, gas.currentPos);
        const outsideGas = this.inGas();

        // someone hurt us: remember who (gas only hurts outside the circle)
        if (p.damageTaken > this.damageSeen + 0.01) {
            this.damageSeen = p.damageTaken;
            const by = p.lastDamagedBy;
            if (by && by !== p && !by.dead && gasDist < gas.currentRad) {
                this.attacker = by;
                this.hurtTime = this.clock;
            }
        }

        this.thinkTicker -= dt;
        // got it (or someone else did): on to the next one right away
        if (this.lootTarget?.destroyed) {
            this.lootTarget = null;
            this.thinkTicker = 0;
        }
        if (this.thinkTicker <= 0) {
            this.thinkTicker = util.random(0.18, 0.3);
            this.think();
        }
        this.reactTicker -= dt;
        this.coverTicker -= dt;
        this.strafeTicker -= dt;
        if (this.strafeTicker <= 0) {
            // people change direction at uneven times
            this.strafeTicker = util.random(0.35, 1.3);
            if (Math.random() < 0.6) this.strafeDir *= -1;
        }

        const msg = new net.InputMsg();
        let desired = v2.create(0, 0);
        this.goal = null;
        let aimPoint: Vec2 | null = null;
        let wantFire = false;

        let dog: Husky | null = null;
        const target = this.target && !this.target.dead ? this.target : null;
        const reloading = p.actionType === GameConfig.Action.Reload;
        const toCover = () => v2.distance(this.cover!, p.pos) < 0.8 ? v2.create(0, 0) : this.goTo(this.cover!, 0.7);

        const shelter = this.wall.shelter;
        if (target && this.visible) {
            const toTarget = v2.sub(target.pos, p.pos);
            const dist = v2.length(toTarget);
            const dir = v2.normalizeSafe(toTarget, v2.create(1, 0));
            const gun = this.chooseGun(dist);
            // (not while a grenade is out: switching would drop it at our feet)
            if (gun && !reloading && !this.nade) this.equip(gun.slot);
            const weap = p.weapons[p.curWeapIdx];
            const holdingGun = !!gun && p.curWeapIdx === gun.slot;

            if (this.retreating) {
                // losing or reloading: back off behind something, shooting if we can
                desired = this.cover
                    ? toCover()
                    : v2.add(v2.mul(dir, -1), v2.mul(v2.perp(dir), this.strafeDir * 0.8));
            } else {
                // where to stand: shotguns close in, rifles keep their distance
                // (and nobody walks up to a Snowcat)
                const ideal = !gun
                    ? 0
                    : Math.max(
                        gun.close ? 6 : gun.longRange ? 26 : 13 + this.aggression * 6,
                        target.shielded ? 18 : 0,
                    );
                const approach = !gun
                    ? 1
                    : dist > ideal + 3
                    ? 0.9
                    : dist < ideal - 3
                    ? -0.8
                    : (this.aggression - 0.5) * 0.4;
                desired = v2.add(v2.mul(dir, approach), v2.mul(v2.perp(dir), this.strafeDir * 0.9));
            }

            // lead the target by its speed and the bullet's travel time
            const travel = gun ? dist / gun.speed : 0;
            const lead = v2.mul(target.moveVel, travel * (0.5 + this.skill * 0.5));
            aimPoint = v2.add(target.pos, lead);

            // caught with a bandage in hand: drop it and fight, unless it is almost on
            if (
                p.actionType === GameConfig.Action.UseItem && this.reactTicker <= 0
                && (holdingGun ? dist < SIGHT_RANGE : dist < 6) && p.action.duration - p.action.time > 0.5
            ) {
                msg.addInput(GameConfig.Input.Cancel);
            }

            if (holdingGun && weap.ammo === 0 && !reloading) msg.addInput(GameConfig.Input.Reload);
            const inRange = holdingGun ? dist < gun!.reach : !gun && dist < 3.3;
            wantFire = this.reactTicker <= 0 && inRange && !reloading && p.actionType === GameConfig.Action.None;
            if (wantFire) wantFire = (holdingGun && gun!.hold) || this.pull(dt, holdingGun && gun!.auto);
        } else if (shelter) {
            // behind our own ice: stay there until we are patched up
            if (v2.distance(shelter.stay, p.pos) > 0.8) desired = this.goTo(shelter.stay, 0.7);
            aimPoint = shelter.look;
        } else if (
            target && this.lastSeenPos
            && this.clock - this.lastSeenTime < (this.breaking ? SIEGE : this.chasing ? MEMORY : HOLD)
        ) {
            // lost sight: hide and heal, go after them, or watch where they went
            aimPoint = this.lastSeenPos;
            if (this.breaking && !this.nade) {
                // they are behind ice: down with it
                this.burstTicker -= dt;
                if (this.burstTicker <= 0) {
                    this.bursting = !this.bursting;
                    this.burstTicker = this.bursting ? util.random(0.5, 1.1) : util.random(0.15, 0.4);
                }
                wantFire = this.bursting && !reloading && p.actionType === GameConfig.Action.None;
            }
            if (this.retreating && this.cover) {
                desired = toCover();
            } else if (this.chasing) {
                desired = this.goTo(this.lastSeenPos, 1.5);
                if (v2.length(desired) < 2) this.lastSeenPos = null;
            }
        } else if (p.vehicle) {
            // riding: the driving is further down
        } else if (this.dragon.aiming && !this.nade) {
            // the Ice Dragon in reach: up with the gun, moving sideways all the while
            const toDragon = v2.sub(this.game.iceDragon.pos, p.pos);
            const gun = this.chooseGun(v2.length(toDragon));
            if (gun && !reloading) this.equip(gun.slot);
            const holdingGun = !!gun && p.curWeapIdx === gun.slot;
            aimPoint = this.dragon.aimPoint(dt, gun?.speed ?? 80);
            const dir = v2.normalizeSafe(toDragon, v2.create(1, 0));
            desired = v2.add(
                v2.mul(v2.perp(dir), this.strafeDir * 0.9),
                v2.mul(dir, v2.length(toDragon) > 30 ? 0.7 : -0.15),
            );
            if (this.mustLeave()) desired = this.goTo(gas.posNew, gas.radNew * 0.8, 0);
            if (holdingGun && p.weapons[p.curWeapIdx].ammo === 0 && !reloading) msg.addInput(GameConfig.Input.Reload);
            if (p.actionType === GameConfig.Action.UseItem && p.health > 60) msg.addInput(GameConfig.Input.Cancel);
            wantFire = holdingGun && !reloading && p.actionType === GameConfig.Action.None
                && (gun!.hold || this.pull(dt, gun!.auto));
        } else if (this.avoidPos && this.clock - this.avoidTime < 2.5) {
            // no gun and someone armed is around (or one with a cannon): get away, behind
            // something if we can
            desired = this.cover ? toCover() : v2.sub(p.pos, this.avoidPos);
            if (this.lootTarget && !this.lootTarget.destroyed && v2.distance(this.lootTarget.pos, p.pos) < 5) {
                desired = this.goTo(this.lootTarget.pos, 1.6);
                if (v2.length(desired) < 2 && this.loot.take(this.lootTarget)) msg.addInput(GameConfig.Input.Loot);
            }
        } else if (rider.sled) {
            this.goTo(rider.sled.pos, 2.5, 0);
            desired = rider.walk() ?? desired;
        } else if (this.mustLeave()) {
            desired = this.goTo(gas.posNew, gas.radNew * 0.8, 0);
        } else if (this.lootTarget && !this.lootTarget.destroyed) {
            desired = this.goTo(this.lootTarget.pos, 1.6);
            this.lootTicker += dt;
            // (nobody picks things up with a bandage in their hands)
            if (v2.length(desired) < 2 && p.actionType !== GameConfig.Action.UseItem) {
                if (this.loot.take(this.lootTarget)) msg.addInput(GameConfig.Input.Loot);
                this.lootAt += dt;
            }
            // give up on loot we can't reach or can't take
            if (
                this.lootAt > 1 || this.lootTicker > 5 + this.path.left / 8
                || this.path.noWay(this.lootTarget.pos)
            ) {
                this.skipLoot.add(this.lootTarget.__id);
                this.lootTarget = null;
            }
        } else if (this.crate && !this.crate.dead) {
            // walk up to the crate and punch it open
            const crate = this.crate;
            this.crateTicker += dt;
            let reachable = true;
            if (coldet.test(collider.createCircle(p.pos, 2.1), crate.collider) && this.canHit(crate, p.pos)) {
                this.equip(GameConfig.WeaponSlot.Melee);
                aimPoint = crate.pos;
                this.clickTicker -= dt;
                wantFire = this.clickTicker <= 0 && p.actionType === GameConfig.Action.None;
                if (wantFire) this.clickTicker = util.random(0.22, 0.4);
            } else {
                this.crateSpotTicker -= dt;
                if (this.crateSpotTicker <= 0) {
                    this.crateSpotTicker = 2;
                    this.crateSpot = this.besideCrate(crate);
                }
                reachable = !!this.crateSpot && !this.path.noWay(this.crateSpot);
                if (this.crateSpot) desired = this.goTo(this.crateSpot, 0.5);
            }
            if (!reachable || this.crateTicker > 12 + this.path.left / 8) {
                this.skipCrates.add(crate.__id);
                this.breakOpen(null);
            }
        } else if (this.goForLegendary()) {
            // the Legendary Drop: everyone near enough runs for it and unlocks it
            const crate = this.game.map.legendaryCrate!;
            desired = this.goTo(crate.pos, 3);
            // within reach of its lock (the button's reach plus the player's radius is 2)
            if (coldet.test(collider.createCircle(p.pos, 1.8), crate.collider)) {
                desired = v2.create(0, 0);
                msg.addInput(GameConfig.Input.Use);
            }
        } else if ((dog = this.strayDog())) {
            desired = this.goTo(dog.pos, 1.5, 0);
            if (v2.length(desired) < 2.4) dog.pet(p);
            if (this.path.noWay(dog.pos)) this.likesDogs = false;
        } else {
            desired = this.goTo(this.wanderPos, 2.5, 0);
            this.wanderTicker -= dt;
            const noWay = this.path.noWay(this.wanderPos);
            if (noWay) this.breakOpen(this.findIce());
            if (v2.length(desired) < 3 || this.wanderTicker <= 0 || noWay) this.pickWanderPos();
        }

        // a grenade now and then (a frag, a Cryo Grenade, a MIRV): at someone in
        // throwing range, in sight or just gone behind cover. Equip it, cook it a
        // moment while aiming (how far the aim point is sets how far it flies), let
        // go, and the gun comes back out on the next think
        this.nadeTicker -= dt;
        const nadeAt = target && this.visible
            ? target.pos
            : target && this.lastSeenPos && this.clock - this.lastSeenTime < 3
            ? this.lastSeenPos
            : null;
        if (
            !this.nade && this.nadeTicker <= 0 && nadeAt && !p.downed && !p.vehicle
            && p.actionType === GameConfig.Action.None && this.pickGrenade()
        ) {
            const d = v2.distance(nadeAt, p.pos);
            // well outside its own blast, with a clear line (no wall to bounce it back)
            const nadeType = p.weapons[GameConfig.WeaponSlot.Throwable].type;
            const nadeDef = GameObjectDefs.typeToDef(nadeType, "throwable");
            const blast = GameObjectDefs.typeToDefSafe(nadeDef.explosionType);
            // (a MIRV's bomblets scatter well past its own blast)
            const safe = nadeType === "mirv" ? 18 : (blast?.type === "explosion" ? blast.rad.max : 8) + 3;
            if (
                d > safe && d < 21 && this.lineOfSight(p.pos, nadeAt)
                // (blasts are what a Snowcat's armour does not stop)
                && Math.random() < 0.35 + this.aggression * 0.3 + (target?.shielded ? 0.4 : 0)
            ) {
                this.nade = { phase: 0, t: 0, cook: util.random(0.4, 1.3) };
            } else {
                this.nadeTicker = util.random(1.5, 3);
            }
        }
        if (this.nade) {
            const nade = this.nade;
            nade.t += dt;
            if (nade.wall) aimPoint = this.wall.aim();
            else if (nadeAt) aimPoint = nadeAt;
            wantFire = false;
            if (nade.phase === 0) {
                this.equip(GameConfig.WeaponSlot.Throwable);
                if (p.curWeapIdx === GameConfig.WeaponSlot.Throwable) {
                    nade.phase = 1;
                    nade.t = 0;
                } else if (nade.t > 1) {
                    this.nade = null; // couldn't get it out
                }
            } else if (nade.phase === 1) {
                // cooking: hold the button
                msg.shootStart = nade.t <= dt * 1.5;
                msg.shootHold = true;
                if (nade.t > nade.cook) nade.phase = 2;
            } else if (nade.phase === 2) {
                // let go: it flies
                nade.phase = 3;
                nade.t = 0;
                if (nade.wall) this.wall.thrown();
            } else if (nade.t > 0.25) {
                // thrown: back to the gun on the next think
                this.nadeTicker = nade.wall ? Math.max(this.nadeTicker, 4) : util.random(12, 22);
                this.nade = null;
            }
        }

        // a marked airstrike (a meteor shower on the snow maps): once the bot
        // notices it, it runs out of the zone, away from the middle
        const strike = this.game.planeBarn.airstrikeZones.find(
            (z) => v2.distance(p.pos, z.pos) < z.rad + 4,
        );
        if (strike !== this.strike) {
            this.strike = strike ?? null;
            this.strikeTicker = util.random(this.react[0], this.react[1]) * 3;
        }
        let flee: Vec2 | null = null;
        if (this.strike) {
            this.strikeTicker -= dt;
            if (this.strikeTicker <= 0) {
                let away = v2.sub(p.pos, this.strike.pos);
                if (v2.length(away) < 0.5) away = v2.randomUnit();
                // lean toward the safe zone so running out of the strike is not running into the gas
                const safe = v2.normalizeSafe(v2.sub(gas.posNew, p.pos));
                flee = v2.add(v2.normalizeSafe(away), v2.mul(safe, 0.4));
                desired = flee;
                this.goal = null;
            }
        }

        // the Ice Dragon's strip: off it
        const aside = this.dragon.flee();
        if (aside) {
            flee = aside;
            desired = aside;
            this.goal = null;
            this.steerTicker = Math.min(this.steerTicker, 0.05);
        }

        // the gas always wins: run back to the safe zone (to a sled first, if one is close)
        if (outsideGas && !(rider.sled && v2.distance(rider.sled.pos, p.pos) < 20)) {
            desired = this.goTo(gas.posNew, gas.radNew * 0.8, 0);
        }

        // the Frost Golem: keep out of its reach
        const golem = this.keepFromGolem();
        if (golem) {
            desired = golem.way;
            this.goal = null;
            if (golem.dist < 11) {
                // no shooting or bandaging on the run, both slow us down
                wantFire = false;
                if (p.actionType === GameConfig.Action.UseItem) msg.addInput(GameConfig.Input.Cancel);
            }
        }

        // a sled bearing down on us: jump aside, once we have noticed it
        const jump = this.dodge();
        if (!jump) {
            this.dodgeAt = Infinity;
        } else if (this.dodgeAt === Infinity) {
            this.dodgeAt = this.clock + util.random(this.react[0], this.react[1]) * 0.7;
        } else if (this.clock > this.dodgeAt) {
            desired = jump;
            this.goal = null;
            this.steerTicker = 0;
        }

        // a grenade about to go off next to us: run
        const away = this.runFromGrenade();
        if (away) {
            desired = away;
            this.goal = null;
            this.steerTicker = Math.min(this.steerTicker, 0.05);
        }

        // the way there, if we know it; or at least around trees, rocks and walls
        // instead of into them
        this.steerTicker -= dt;
        if (this.steerTicker <= 0 && !p.vehicle) {
            this.steerTicker = 0.1;
            const way = this.goal && this.path.toward(this.goal);
            this.steerDir = way ?? this.steer(desired);
            this.onPath = !!way;
        }
        if (this.onPath && this.goal && this.path.door(dt, this.steerDir)) msg.addInput(GameConfig.Input.Interact);
        let move = v2.length(desired) > 0.05 ? this.steerDir : v2.create(0, 0);
        if (p.vehicle) {
            move = rider.drive(dt, msg, flee);
            this.stuckTicker = 0;
            this.escapeTicker = 0;
        }

        // stuck anyway: open a door if there is one, else pick a clear way out
        this.stuckTicker += dt;
        if (this.stuckTicker > 0.7) {
            this.stuckTicker = 0;
            if (v2.length(move) > 0.1 && v2.distance(p.pos, this.lastPos) < 0.8) {
                msg.addInput(GameConfig.Input.Interact);
                this.path.stuck();
                this.stuckCount++;
                const giveUp = !this.onPath || this.stuckCount > 2;
                this.escapeTicker = giveUp ? util.random(0.5, 1.0) : util.random(0.15, 0.35);
                const a = Math.random() * Math.PI * 2;
                this.escapeDir = this.steer(v2.create(Math.cos(a), Math.sin(a)));
                this.strafeDir *= -1;
                if (giveUp) {
                    if (this.lootTarget) this.skipLoot.add(this.lootTarget.__id);
                    this.lootTarget = null;
                    this.cover = null;
                }
            } else {
                this.stuckCount = 0;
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

        // our dog barked: a look over there
        if (this.hunch && this.clock > this.hunch.until) this.hunch = null;
        if (this.hunch && !aimPoint && !p.vehicle) aimPoint = this.hunch.pos;

        // aim: turn toward the aim point like a hand on a mouse, with a little drift
        const lookAt = aimPoint ?? v2.add(p.pos, v2.length(move) > 0.05 ? move : p.dir);
        const toAim = v2.sub(lookAt, p.pos);
        const aimDist = Math.max(1, v2.length(toAim));
        if (Math.random() < dt * 2) this.aimDriftTarget = util.random(-1, 1);
        this.aimDrift += (this.aimDriftTarget - this.aimDrift) * Math.min(1, dt * 4);
        this.sprayTime = wantFire ? this.sprayTime + dt : Math.max(0, this.sprayTime - dt * 2);
        const spread = aimPoint
            ? (0.04 + (1 - this.skill) ** 1.5 * 0.3) * (0.6 + Math.min(aimDist, 40) / 40)
                + Math.min(this.sprayTime, 1.5) * 0.04
            : 0;
        const wantAngle = Math.atan2(toAim.y, toAim.x) + this.aimDrift * spread;
        let diff = wantAngle - this.aimAngle;
        diff = Math.atan2(Math.sin(diff), Math.cos(diff));
        const maxTurn = (aimPoint ? 3 + this.skill * 4 : 6) * this.turnSpeed * dt;
        this.aimAngle += Math.max(-maxTurn, Math.min(maxTurn, diff));
        // hold fire until roughly on target, and not to blow ourselves up (or, when hurt, to
        // be hit by our own bullet coming back)
        if (
            wantFire && Math.abs(diff) < 0.25 && !this.pointBlank(this.aimAngle)
            && !(p.health < 50 && this.bouncesBack(this.aimAngle))
        ) {
            msg.shootStart = true;
            msg.shootHold = true;
        }
        msg.toMouseDir = v2.create(Math.cos(this.aimAngle), Math.sin(this.aimAngle));
        msg.toMouseLen = Math.min(aimDist, net.Constants.MouseMaxDist);
        if (p.shielded) rider.aimCannon(dt, msg);

        p.handleInput(msg);
    }

    /** the finger on the trigger: does it fire right now? */
    private pull(dt: number, auto: boolean): boolean {
        if (auto) {
            // bursts with short breaks, like someone controlling recoil
            this.burstTicker -= dt;
            if (this.burstTicker <= 0) {
                this.bursting = !this.bursting;
                this.burstTicker = this.bursting
                    ? util.random(0.35, 1.0) * this.trigger
                    : util.random(0.12, 0.4) / this.trigger;
            }
            return this.bursting;
        }
        this.clickTicker -= dt;
        if (this.clickTicker > 0) return false;
        this.clickTicker = util.random(0.12, 0.32) / (0.6 + this.skill * 0.4) / this.trigger;
        return true;
    }

    /** walk to `pos` by the best way there is, this near is near enough */
    private goTo(pos: Vec2, rad: number, floor = this.player.layer & 1): Vec2 {
        this.goal = { pos, rad, floor };
        return v2.sub(pos, this.player.pos);
    }

    /** the walkable direction closest to where we want to go */
    steer(desired: Vec2): Vec2 {
        const p = this.player;
        const want = v2.normalizeSafe(desired, v2.create(0, 0));
        if (v2.length(want) < 0.5) return want;
        let best = want;
        let bestScore = -Infinity;
        const base = Math.atan2(want.y, want.x);
        // straight ahead first, then fanning out; stop once no other direction can score higher
        for (const i of STEER_ORDER) {
            const a = base + i * (Math.PI / 8);
            if (Math.cos(a - base) * 2 + 0.35 <= bestScore) break;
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

    // ------------------------------------------------------------ a few times a second

    think() {
        const p = this.player;
        const rider = this.rider;
        const guns = this.guns();
        const gunner = p.shielded;
        const armed = guns.length > 0 || gunner;
        const attacker = this.attacker && !this.attacker.dead && this.clock - this.hurtTime < 5
            ? this.attacker
            : null;
        const seen = this.lookAround(attacker);
        const late = this.lateGame();
        const { pace } = this.game.botBarn;
        // (too many are out already: carry on looting instead of going after the rest)
        const ready = late || (pace > 0.7 && (this.clock > this.lootUntil || this.geared()));

        // pick a fight, or someone to stay away from
        let fight: Player | null = null;
        let avoid: Player | null = null;
        for (const [dist, other] of seen) {
            if (this.outgunnedBy(other)) {
                avoid ??= other;
                continue;
            }
            const fightingBack = other === attacker;
            // (people always get a real match, however it is going)
            const keen = other.client.isAiBot ? pace : 1;
            if (armed) {
                // early on only fights that come close (an armed enemy is a threat,
                // someone with fists isn't worth the time); geared up, anything our guns reach
                const range = fightingBack
                    ? Infinity
                    : gunner
                    ? CANNON_RANGE * Math.min(1, keen)
                    : ready
                    ? this.fightRange(guns) * Math.min(1, keen)
                    : this.hasGun(other)
                    ? (4 + this.aggression * 8) * keen
                    : 4 + this.aggression * 3;
                if (dist >= range) continue;
                // someone further off: people often let them go and carry on
                if (!fightingBack && dist > 12 && other !== this.target) {
                    const until = this.passOn.get(other.__id);
                    if (until === undefined || this.clock > until + 4) {
                        const engage = gunner || Math.random() < (0.15 + this.aggression * 0.35) * keen ** 3;
                        this.passOn.set(other.__id, engage ? -99 : this.clock + util.random(6, 12));
                        if (!engage) continue;
                    } else if (this.clock < until) {
                        continue;
                    }
                }
                fight = other;
                break;
            } else if (this.hasGun(other)) {
                // fists against a gun loses: get out of the way if they're close or looking at us
                if (dist < 12 || (dist < 24 && this.aimingAt(other))) avoid ??= other;
            } else if (!avoid) {
                const range = fightingBack ? 12 : this.brawler ? 6 : 2.5;
                if (dist < range) {
                    fight = other;
                    break;
                }
            }
        }
        // whoever is shooting at us comes first
        if (attacker && seen.some(([, o]) => o === attacker)) {
            if (armed ? !this.outgunnedBy(attacker) : !this.hasGun(attacker)) {
                fight = attacker;
                avoid = null;
            } else {
                fight = null;
                avoid = attacker;
            }
        }

        this.visible = !!fight;
        if (fight) {
            if (fight !== this.target) {
                // reaction time before the first shot at someone new
                this.reactTicker = util.random(this.react[0], this.react[1]) + (1 - this.skill) * 0.3;
            }
            this.target = fight;
            this.lastSeenPos = v2.copy(fight.pos);
            this.lastSeenTime = this.clock;
        } else if (
            this.target && (this.target.dead || this.clock - this.lastSeenTime > (this.breaking ? SIEGE : MEMORY))
        ) {
            this.target = null;
        }
        if (avoid) {
            this.avoidPos = v2.copy(avoid.pos);
            this.avoidTime = this.clock;
        }

        // chase someone who got away only when healthy, geared and keen (or they're nearly dead)
        const target = this.target;
        if (target && !fight) {
            this.chasing = pace > 0.75
                && ((ready && p.health > 60 && this.aggression > 0.6) || (late && p.health > 40));
        }

        // losing, reloading or unarmed with a gun nearby: find cover
        const reloading = p.actionType === GameConfig.Action.Reload;
        // before the bot is ready it gives up on a fight sooner, like someone who'd rather loot
        const enough = (ready ? 45 : 60) + (1 - Math.min(1, pace)) * 45;
        const losing = !gunner && p.health < enough && (!target || target.health > p.health + 10 || !armed);
        const heard = target && v2.distance(target.pos, p.pos) < 25 ? target.pos : this.lastSeenPos;
        const threatPos = target && (losing || reloading)
            ? heard
            : (!armed || avoid?.shielded) && this.avoidPos && this.clock - this.avoidTime < 2.5
            ? this.avoidPos
            : null;
        this.retreating = !!threatPos;
        // shot at in the open: an Ice Wall, if there is one in the bag
        if (this.wall.wants(attacker, losing)) {
            this.nade = { phase: 0, t: 0, cook: util.random(0.12, 0.2), wall: true };
        }
        this.breaking = !!target && !fight && !losing && guns.length > 0 && !!this.lastSeenPos
            && this.wall.shootsThrough(target.__id, this.lastSeenPos);
        if (threatPos && this.wall.behind && !this.lineOfSight(p.pos, threatPos)) {
            this.cover = v2.copy(p.pos);
        } else if (threatPos) {
            // look again every second, or sooner (at most twice a second) if they can see the spot
            if (
                !this.cover || this.coverTicker <= 0
                || (this.coverTicker < 0.5 && this.lineOfSight(this.cover, threatPos))
            ) {
                this.cover = this.findCover(threatPos);
                this.coverTicker = 1;
            }
        } else {
            this.cover = null;
        }

        this.dragon.think(!!fight || losing || !!target, armed);
        // with nobody in sight: hold a gun, top up health and boost, reload
        if (!fight) {
            if (this.nade || this.dragon.aiming) {
                // a grenade is out: leave it in hand until it is thrown (or the dragon is in reach:
                // the gun for that is chosen every tick)
            } else if (this.lootTarget && v2.distance(this.lootTarget.pos, p.pos) < 2.5) {
                // about to pick something up: the gun it replaces is already in hand
            } else if (guns.length && !this.crate) this.equip(guns[0].slot);
            else this.equip(GameConfig.WeaponSlot.Melee);
            // (not in the red zone: bandaging slows us down)
            if (this.clock - this.lastSeenTime > (this.wall.behind ? 0.2 : 1.5) && !this.inGas()) this.tryHeal();
            const weap = p.weapons[p.curWeapIdx];
            if (
                weap?.type && GameObjectDefs.typeToDef(weap.type).type === "gun"
                && p.actionType === GameConfig.Action.None
            ) {
                const def = GameObjectDefs.typeToDef(weap.type) as { maxClip: number };
                if (weap.ammo < def.maxClip * (this.dragon.aiming ? 0 : 0.5)) {
                    const msg = new net.InputMsg();
                    msg.addInput(GameConfig.Input.Reload);
                    msg.toMouseDir = v2.copy(p.dir);
                    p.handleInput(msg);
                }
            }
        }

        // look for something worth picking up when nobody is around
        if (this.target || p.vehicle) {
            this.lootTarget = null;
            this.breakOpen(null);
            rider.look();
            return;
        }
        // (walled in: first out of here)
        if (this.crate && !this.crate.dead && this.crate.type.startsWith("ice_wall")) return;
        // (still worth the walk? something picked up on the way may have changed that)
        if (this.lootTarget && this.loot.worth(this.lootTarget) > 0) {
            rider.look();
            return;
        }
        const bestLoot = this.loot.find(LOOT_RANGE, this.skipLoot);
        if (bestLoot !== this.lootTarget) this.lootTicker = this.lootAt = 0;
        this.lootTarget = bestLoot;

        // nothing good on the ground close by: break open crates, like everyone does early on
        const wantGear = guns.length < 2 || !p.helmet || !p.chest;
        if (wantGear && (!bestLoot || v2.distance(bestLoot.pos, p.pos) > 20)) {
            if (!this.crate || this.crate.dead) this.breakOpen(this.findCrate());
            if (this.crate) this.lootTarget = null;
        } else {
            this.breakOpen(null);
        }
        rider.look();
    }

    /** what there is in the bag against how we feel */
    healItem(): InventoryItem | null {
        const { health, boost, inventory: inv } = this.player;
        if (health < 55 && inv.healthkit > 0) return "healthkit";
        if (health < 86 && inv.bandage > 0) return "bandage";
        if (boost < 50 && inv.soda > 0) return "soda";
        if (boost < 50 && inv.painkiller > 0) return "painkiller";
        return null;
    }

    tryHeal() {
        const p = this.player;
        if (p.actionType !== GameConfig.Action.None) return;
        const item = this.healItem();
        if (!item) return;
        const msg = new net.InputMsg();
        // (the "use bandage" key is the client's business, the server wants the item)
        msg.useItem = item;
        msg.toMouseDir = v2.copy(p.dir);
        p.handleInput(msg);
    }

    /**
     * Roam around where we are, like someone working through the area they
     * landed in, and only move in toward the middle once the gas makes us.
     */
    pickWanderPos() {
        // the Ice Dragon came down not far from here
        const { wreck } = this.dragon;
        if (wreck) {
            this.wanderPos = v2.copy(wreck);
            this.wanderTicker = 14;
            return;
        }
        const gas = this.game.gas;
        const map = this.game.map;
        const p = this.player;
        this.wanderTicker = util.random(8, 15);
        for (let i = 0; i < 8; i++) {
            const pos = v2.add(p.pos, v2.randomUnit(util.random(20, 60)));
            const onMap = pos.x > map.shoreInset && pos.y > map.shoreInset && pos.x < map.width - map.shoreInset
                && pos.y < map.height - map.shoreInset && this.game.botBarn.nav.canStand(pos, 0);
            if (onMap && v2.distance(pos, gas.posNew) < gas.radNew * 0.8) {
                this.wanderPos = pos;
                return;
            }
        }
        this.wanderPos = v2.add(gas.posNew, v2.randomUnit(gas.radNew * 0.5 * Math.sqrt(Math.random())));
    }
}

export class BotBarn {
    bots: AiBot[] = [];
    filled = false;
    /** this match's names, in the order they are handed out */
    private names = shuffledNames();

    private walkable: BotNav | null = null;

    /** where one can walk and how to get there, made when the first bot asks */
    get nav() {
        return this.walkable ??= new BotNav(this.game);
    }

    /** something solid broke, appeared or moved */
    solidsChanged(area: Collider, layer: number) {
        this.walkable?.changed(area, layer);
    }

    /** bot lobby settings, read fresh for every match (the owner menu can change them) */
    settings: BotSettings;

    constructor(readonly game: Game) {
        this.settings = readBotSettings();
    }

    /** below 1 when too many are out already, above it when too many are left (see SURVIVORS) */
    pace = 1;
    private paceTicker = 0;

    private updatePace(dt: number) {
        this.paceTicker -= dt;
        if (this.paceTicker > 0) return;
        this.paceTicker = 1;
        const { gas, playerBarn } = this.game;
        const { progress } = gas;
        const i = Math.max(1, SURVIVORS.findIndex(([at]) => at >= progress));
        const [[from, many], [to, few]] = [SURVIVORS[i - 1], SURVIVORS[i]];
        const wanted = math.lerp((progress - from) / (to - from), many, few) * playerBarn.players.length;
        this.pace = math.clamp(playerBarn.contenders.length / Math.max(1, wanted), 0.45, 1.4);
    }

    get enabled() {
        // tests create their own players, so bots stay out of them
        return this.settings.enabled && this.settings.botCount > 0 && !process.env.VITEST;
    }

    update(dt: number) {
        // fill the lobby once the first real player has joined
        if (this.enabled && !this.filled && !this.game.started) {
            const hasHuman = this.game.config.watch
                || this.game.playerBarn.players.some((p) => !this.isBot(p));
            if (hasHuman) {
                this.filled = true;
                const count = Math.min(this.settings.botCount, this.game.map.mapDef.gameMode.maxPlayers - 1);
                for (let i = 0; i < count; i++) {
                    this.addBot(i);
                }
            }
        }

        if (this.bots.length) this.updatePace(dt);
        for (let i = 0; i < this.bots.length; i++) {
            this.bots[i].update(dt);
        }
        this.walkable?.update();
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

    /** owner menu: how well bots play, for this match and the next ones */
    setDifficulty(difficulty: BotDifficulty) {
        this.settings.difficulty = difficulty;
        for (const bot of this.bots) {
            bot.setDifficulty(difficulty);
        }
    }

    /** a bot's dog barks at somebody the bot can't see (husky.ts) */
    hearDog(owner: Player, at: Vec2) {
        this.bots.find((b) => b.player === owner)?.hearDog(at);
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
        const name = this.names[idx % this.names.length]
            + (idx >= this.names.length ? ` ${Math.floor(idx / this.names.length) + 1}` : "");

        // isMobile turns on the server's automatic pickup of guns, ammo and gear
        const player = new Player(game, pos, 0, client, name, false, true);
        client.player = player;
        player.setLoadout(botLoadout(name));
        playerBarn.activatePlayer(player, group, team);
        game.sleigh.welcome(player);

        const bot = new AiBot(game, player, this.settings.difficulty);
        if (player.aloft) bot.drop = new BotDrop(bot);
        this.bots.push(bot);
    }
}
