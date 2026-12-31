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
import { blastReach, BotFight } from "./botFight.ts";
import { BotHands, KEYS } from "./botHands.ts";
import { botEmote, botLoadout, botManner, type Manner, type Mood, shuffledNames } from "./botLooks.ts";
import { BotLoot, gunValue } from "./botLoot.ts";
import { BotNav, BotPath, type Destination } from "./botNav.ts";
import { BotRider } from "./botRider.ts";
import { BotSenses, type Contact } from "./botSenses.ts";
import { type BotSettings, readBotSettings } from "./botSettings.ts";
import { BotSquad } from "./botSquad.ts";
import { BotTeams } from "./botTeams.ts";
import { BotTravel, Houses } from "./botTravel.ts";
import { BotWall } from "./botWall.ts";
import { Client } from "./client.ts";
import type { Game } from "./game.ts";
import type { Husky } from "./objects/husky.ts";
import type { Loot } from "./objects/loot.ts";
import type { Obstacle } from "./objects/obstacle.ts";
import { Player } from "./objects/player.ts";
import { clearShot, onScreen } from "./sight.ts";
import { NoOpSocket } from "./socket.ts";

//
// Computer-controlled players for "bot lobbies".
// Bots are normal players with no network connection. Each tick they build
// the same input message a real client would send, so they follow every game rule.
//

/** the distance a gun is best at, by what it fires (shotguns and rifles with a scope aside) */
const IDEAL: Record<string, number> = { "9mm": 9, "45acp": 10, "50AE": 11, "762mm": 15, "556mm": 16, "308sub": 23 };
/** fired one at a time these hit far away */
const FAR_AMMO = new Set(["762mm", "556mm", "308sub"]);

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

/** how far away someone at a Snowcat's cannon starts fights */
const CANNON_RANGE = 46;
const LOOT_RANGE = 45;
const PROBE_RAD = 1.1;
/** nothing that blows up reaches further than this */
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
/** steering tries these directions (in 1/16ths of a turn) from straight ahead outward */
const STEER_ORDER = [0, -1, 1, -2, 2, -3, 3, -4, 4, -5, 5, -6, 6, -7, 7, 8];
/** the eight directions of a keyboard, the one closest to `want` first */
function keysToward(want: Vec2) {
    return [...KEYS].sort((a, b) => v2.dot(b, want) - v2.dot(a, want));
}

/**
 * How good they are with each difficulty, from 0 (first match ever) to 1: how many of them
 * (out of 100), and from where to where. "real" is a match like any other: beginners, a few
 * who win most of the time, and everybody in between.
 */
const SKILL: Record<BotDifficulty, ReadonlyArray<readonly [share: number, from: number, to: number]>> = {
    easy: [[100, 0.12, 0.4]],
    normal: [[100, 0.42, 0.75]],
    hard: [[100, 0.7, 0.92]],
    pro: [[100, 0.92, 1]],
    real: [[42, 0.15, 0.5], [38, 0.5, 0.8], [20, 0.85, 1]],
};

function rollSkill(difficulty: BotDifficulty) {
    const levels = SKILL[difficulty] ?? SKILL.normal;
    let roll = Math.random() * 100;
    const [, from, to] = levels.find(([share]) => (roll -= share) < 0) ?? levels[levels.length - 1];
    return util.random(from, to);
}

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

export type GunInfo = {
    slot: number;
    /** better the closer they are: a shotgun, the Frostmaw */
    close: boolean;
    /** the distance it is best at */
    ideal: number;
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
 * A computer player that plays like a person. It has a person's hands (botHands.ts) and eyes
 * and ears (botSenses.ts), and fights like one (botFight.ts): it loots before it looks for
 * fights, runs from guns when it has none, fights back when shot, ducks behind something to
 * load and to heal, and remembers where people went.
 */
export class AiBot {
    /** what they are up to right now, in a word (for whoever watches: botLife.ts) */
    doing = "";
    target: Player | null = null;
    /** the target is on the screen right now */
    visible = false;
    /** somebody armed it would rather leave alone, and keeps an eye on */
    wary: Player | null = null;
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
    killsSeen = 0;
    /** an emote they are about to send, and how long they keep quiet after one */
    private emoting: { wait: number; mood: Mood } | null = null;
    private hush = 0;
    /** punching the air on the way: how many more, and when the next one is due */
    private punches = { left: 0, wait: util.random(2, 9) };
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
    /** a step to the side while they wait */
    private step: Vec2 | null = null;
    private stepTicker = 0;
    lastPos: Vec2;

    // personality: everybody plays a little differently (botLooks.ts)
    manner: Manner;
    /** 0 is careful, 1 is reckless */
    temper: number;
    /** seconds spent gearing up before going looking for fights */
    lootUntil: number;

    // set by the difficulty
    /** how good they are: 0.1 has shaky hands, 1 hardly ever misses (botHands.ts) */
    skill = 0.6;
    /** 0 keeps out of every fight, 1 goes looking for them */
    aggression = 0.5;
    /** seconds until they notice somebody new, at least and at most */
    react: [number, number] = [0.4, 0.7];
    /** how freely they pull the trigger: longer bursts and shorter pauses above 1 */
    trigger = 1;

    /** the keys and the mouse */
    readonly hands: BotHands;
    /** what it sees and hears */
    readonly senses: BotSenses;
    readonly fight: BotFight;
    /** where to when there is nothing to do right here */
    readonly travel: BotTravel;
    /** the others they play with */
    readonly squad: BotSquad;
    burstTicker = 0;
    bursting = false;
    /** a grenade being thrown (equip, cook, release), and the wait before the next */
    nade: { phase: number; t: number; cook: number; wall?: boolean } | null = null;
    nadeTicker = util.random(15, 30);
    /** the airstrike zone the bot is standing in, and how long until it notices */
    strike: { pos: Vec2; rad: number } | null = null;
    strikeTicker = 0;
    clickTicker = 0;
    /** when to look again whether a bullet would get through, and when it last would have */
    private lineTicker = 0;
    private lastClear = -99;
    /** the way to wherever we are going */
    path: BotPath;
    /** where that is, set anew every tick */
    private goal: Destination | null = null;
    /** which way it leads from here, null when we don't know one */
    private way: Vec2 | null = null;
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
    likesDogs: boolean;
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
        this.hands = new BotHands(this);
        this.senses = new BotSenses(this);
        this.fight = new BotFight(this);
        this.travel = new BotTravel(this);
        this.squad = new BotSquad(this);
        this.manner = botManner(player.name, 0.5);
        this.temper = this.manner.temper;
        this.likesDogs = this.manner.likesDogs;
        this.lootUntil = util.random(110, 250) * (1.3 - this.temper * 0.6);
        this.setDifficulty(difficulty);
        this.hands.phone = this.manner.phone;
        // (a phone shows a little more of the map, a computer with a big scope a lot more)
        player.scopeZoomRadius = GameConfig.scopeZoomRadius[this.manner.phone ? "mobile" : "desktop"];
    }

    setDifficulty(difficulty: BotDifficulty) {
        this.skill = rollSkill(difficulty);
        // (some use to a real player who plays with them)
        if (this.squad.human) this.skill = Math.max(this.skill, 0.5);
        const { skill } = this;
        this.manner = botManner(this.player.name, skill);
        this.react = [math.lerp(skill, 0.95, 0.13), math.lerp(skill, 1.4, 0.25)];
        this.trigger = math.lerp(skill, 0.55, 1.3);
        this.aggression = math.clamp(this.temper + math.clamp((skill - 0.6) * 0.45, -0.25, 0.1), 0, 1);
    }

    // ------------------------------------------------------------ senses

    /** obstacles that stop players and bullets between two points */
    lineOfSight(a: Vec2, b: Vec2): boolean {
        return clearShot(this.game, a, b, this.player.layer);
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
    breakOpen(crate: Obstacle | null) {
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
    findIce(): Obstacle | null {
        const p = this.player;
        for (const obj of this.game.grid.intersectCollider(collider.createCircle(p.pos, 9))) {
            if (obj.__type !== ObjectType.Obstacle || obj.dead || !obj.type.startsWith("ice_wall")) continue;
            if (util.sameLayer(obj.layer, p.layer) && !this.skipCrates.has(obj.__id)) return obj;
        }
        return null;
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
            this.travel.wake();
        }
    }

    /** a dog nobody has yet: over to it, when there is nothing else to do */
    private strayDog() {
        const { huskyBarn, gas } = this.game;
        const p = this.player;
        if (!this.likesDogs || this.clock < 25 || p.layer !== 0 || p.vehicle || huskyBarn.of(p)) return null;
        for (const husky of huskyBarn.huskies) {
            if (husky.owner || husky.layer !== 0 || !onScreen(p, husky.pos)) continue;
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
            const close = (def.bulletCount ?? 1) > 1 || def.ammo === "12gauge" || !!bullet?.frost;
            const longRange = def.fireMode === "single" && FAR_AMMO.has(def.ammo);
            out.push({
                slot,
                close,
                ideal: bullet?.frost ? bullet.distance! * 0.6 : close ? 5.5 : longRange ? 23 : IDEAL[def.ammo] ?? 12,
                reach: bullet?.frost
                    ? bullet.distance! + def.barrelLength! - 1.5
                    : Math.min(70, (bullet?.distance ?? 70) * 0.9),
                longRange,
                speed: bullet?.speed ?? 100,
                auto: def.fireMode === "auto",
                hold: !!bullet?.frost,
                power: gunValue(weap.type).power,
            });
        }
        return out.sort((a, b) => b.power - a.power);
    }

    /** shotgun (or a breath of frost) up close, rifles at range, anything else in between */
    chooseGun(dist: number, guns = this.guns()): GunInfo | null {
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
        this.hands.write(msg);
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

    /** two guns are enough for the bold ones: from now on they look for people, not for things */
    get hunter(): boolean {
        return this.aggression > 0.7 && this.clock > 20 && this.guns().length > 1;
    }

    /** the gas is small or few are left: everyone has to fight now */
    lateGame(): boolean {
        const { startedTime, playerBarn, botBarn } = this.game;
        return startedTime > 300 || (playerBarn.contenders.length <= 6 && botBarn.pace > 0.7);
    }

    /** how far away a ready bot starts fights, by the guns it carries */
    fightRange(guns: GunInfo[]): number {
        // (whoever knows what a scope is for)
        const far = this.skill > 0.5 ? Math.max(34, this.player.zoom * 0.85) : 34;
        let range = 12;
        for (const g of guns) {
            range = Math.max(range, g.longRange ? Math.min(far, g.reach) : g.close ? 12 : g.auto ? 24 : 20);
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
            if (dist < bestDist && this.senses.sees(obj) && this.squad.near(obj.pos)) {
                bestDist = dist;
                best = obj;
            }
        }
        return best;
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
            this.hands.cursor = v2.mul(p.dir, 7);
        }
        this.clock += dt;
        this.wall.update(dt);

        // a kill: some have a comment on that
        if (p.kills > this.killsSeen) {
            this.killsSeen = p.kills;
            if (Math.random() < 0.08 + this.manner.chatty * 0.55) this.emote(util.random(0.5, 1.4), "kill");
        }
        this.tickEmote(dt);
        const rider = this.rider;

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
        if (p.downed) return this.squad.crawl(dt);
        this.squad.up();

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
        let aimAt: { player: Player; speed: number } | null = null;
        let wantFire = false;
        let barrel: Obstacle | null = null;

        let dog: Husky | null = null;
        let drop: Obstacle | null = null;
        let withSquad: Vec2 | null = null;
        const target = this.target && !this.target.dead ? this.target : null;
        const reloading = p.actionType === GameConfig.Action.Reload;
        const toCover = () => v2.distance(this.cover!, p.pos) < 0.8 ? v2.create(0, 0) : this.goTo(this.cover!, 0.7);

        const shelter = this.wall.shelter;
        const foe = target && this.visible ? this.senses.follow(target) : undefined;
        if (target && foe) {
            this.lineTicker -= dt;
            if (this.lineTicker <= 0) {
                this.lineTicker = 0.1;
                foe.clear = this.lineOfSight(p.pos, target.pos);
                if (foe.clear) this.lastClear = this.clock;
            }
            this.doing = this.retreating ? "retreat" : "fight";
            const { dist } = foe;
            const dir = v2.normalizeSafe(v2.sub(target.pos, p.pos), v2.create(1, 0));
            const gun = this.fight.gun(dt, dist);
            // (not while a grenade is out: switching would drop it at our feet)
            if (!this.nade) this.equip(gun?.slot ?? GameConfig.WeaponSlot.Melee);
            const weap = p.weapons[p.curWeapIdx];
            const holdingGun = !!gun && p.curWeapIdx === gun.slot;

            if (this.retreating) {
                // losing: back off behind something, shooting if we can
                desired = !this.cover
                    ? v2.add(v2.mul(dir, -1), v2.mul(v2.perp(dir), this.strafeDir * 0.8))
                    : v2.distance(this.cover, p.pos) < 0.8
                    ? this.fidget(dt, this.cover)
                    : toCover();
            } else {
                desired = this.fight.move(dt, foe, gun);
            }
            barrel = holdingGun && !gun.hold ? this.fight.barrel(dt, foe) : null;
            if (barrel) aimPoint = barrel.pos;
            else aimAt = { player: target, speed: gun?.speed ?? 999 };

            // caught with a bandage in hand: drop it and fight, unless it is almost on
            if (
                p.actionType === GameConfig.Action.UseItem && this.reactTicker <= 0 && foe.clear
                && (holdingGun || dist < 6) && p.action.duration - p.action.time > 0.5
            ) {
                msg.addInput(GameConfig.Input.Cancel);
            }

            if (holdingGun && weap.ammo === 0 && !reloading) msg.addInput(GameConfig.Input.Reload);
            const inRange = holdingGun ? dist < gun.reach : !gun && dist < 3.3;
            // (nobody lets go the moment the other one is behind a tree. Ice they shoot down)
            const inSight = foe.clear || !!barrel || this.breaking
                || this.clock - this.lastClear < 0.12 + (1 - this.skill) * 0.35;
            wantFire = this.reactTicker <= 0 && inRange && inSight && !reloading
                && p.actionType === GameConfig.Action.None;
            if (wantFire) wantFire = (holdingGun && gun.hold) || this.pull(dt, holdingGun && gun.auto);
        } else if (shelter) {
            // behind our own ice: stay there until we are patched up
            this.doing = "ice wall";
            if (v2.distance(shelter.stay, p.pos) > 0.8) desired = this.goTo(shelter.stay, 0.7);
            aimPoint = shelter.look;
        } else if (
            target && this.lastSeenPos
            && this.clock - this.lastSeenTime < (this.breaking ? SIEGE : this.chasing ? MEMORY : HOLD)
        ) {
            // lost sight: hide and heal, go after them, or watch where they went
            this.doing = this.retreating ? "hide" : this.chasing ? "chase" : "watch";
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
                desired = v2.distance(this.cover, p.pos) < 0.8 ? this.fidget(dt, this.cover) : toCover();
            } else if (this.chasing) {
                desired = this.goTo(this.lastSeenPos, 1.5);
                if (v2.length(desired) < 2) this.lastSeenPos = null;
            } else {
                desired = this.fidget(dt, p.pos);
            }
        } else if (p.vehicle) {
            // riding: the driving is further down
            this.doing = "ride";
        } else if (this.dragon.aiming && !this.nade) {
            // the Ice Dragon in reach: up with the gun, moving sideways all the while
            this.doing = "dragon";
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
        } else if (this.avoidPos && this.clock - this.avoidTime < 2.5 && !this.lootFirst(this.avoidPos)) {
            // no gun and someone armed is around (or one with a cannon): get away, behind
            // something if we can
            this.doing = "get away";
            const shotAt = this.clock - this.hurtTime < 2.5 || this.guns().length > 0;
            const friend = this.squad.helper(this.avoidPos);
            if (friend) {
                desired = this.goTo(friend.pos, 4);
            } else if (shotAt && this.cover) {
                desired = v2.distance(this.cover, p.pos) < 0.8 ? this.fidget(dt, this.cover) : toCover();
            } else {
                // (to somewhere with something to find, not just anywhere)
                const on = v2.sub(this.wanderPos, p.pos);
                if (v2.length(on) < 4 || v2.dot(on, v2.sub(this.avoidPos, p.pos)) > 0) this.travel.flee(this.avoidPos);
                desired = this.goTo(this.wanderPos, 2.5, 0);
            }
        } else if ((withSquad = this.squad.act(dt, msg))) {
            desired = withSquad;
        } else if (rider.sled) {
            this.doing = "to a sled";
            this.goTo(rider.sled.pos, 2.5, 0);
            desired = rider.walk() ?? desired;
        } else if (this.mustLeave()) {
            this.doing = "to the circle";
            desired = this.goTo(gas.posNew, gas.radNew * 0.8, 0);
        } else if ((withSquad = this.squad.catchUp())) {
            desired = withSquad;
        } else if (this.lootTarget && !this.lootTarget.destroyed) {
            this.doing = "loot";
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
            this.doing = "crate";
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
        } else if ((drop = this.travel.closedDrop())) {
            // a supply drop: everyone near enough runs for it and opens it
            this.doing = "drop";
            desired = this.goTo(drop.pos, 3);
            // within reach of its lock (the button's reach plus the player's radius is 2)
            if (coldet.test(collider.createCircle(p.pos, 1.8), drop.collider)) {
                desired = v2.create(0, 0);
                msg.addInput(GameConfig.Input.Use);
            }
        } else if ((dog = this.strayDog())) {
            this.doing = "dog";
            desired = this.goTo(dog.pos, 1.5, 0);
            if (v2.length(desired) < 2.4) dog.pet(p);
            if (this.path.noWay(dog.pos)) this.likesDogs = false;
        } else {
            desired = this.squad.along(dt) ?? this.travel.go(dt);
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
            this.way = this.goal && this.path.toward(this.goal);
            this.steerDir = this.way
                ? this.hands.keys(this.way, (dir) => this.clearAt(v2.add(p.pos, v2.mul(dir, 1.6))))
                : this.steer(desired);
        }
        if (this.way && this.goal && this.path.door(dt, this.way)) this.openDoor(msg);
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
                this.openDoor(msg);
                this.path.stuck();
                this.stuckCount++;
                const giveUp = !this.way || this.stuckCount > 2;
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

        const walking = v2.length(move) > 0.05;
        if (walking) this.hands.press(msg, move);

        // our dog barked: a look over there
        if (this.hunch && this.clock > this.hunch.until) this.hunch = null;
        if (this.hunch && !aimPoint && !p.vehicle) aimPoint = this.hunch.pos;

        // the mouse. Somebody we would rather leave alone we keep an eye on
        const { hands } = this;
        if (this.nade && !aimPoint) aimPoint = nadeAt;
        if (aimPoint) hands.point(dt, aimPoint);
        else if (aimAt) hands.aim(dt, aimAt.player, aimAt.speed, wantFire);
        else if (this.wary && !this.wary.dead) hands.point(dt, this.wary.pos, 8);
        else hands.rest(dt, walking && !p.vehicle ? move : null);
        // hold fire until roughly on target, and not to blow ourselves up (or, when hurt, to
        // be hit by our own bullet coming back)
        const near = aimAt
            ? math.lerp(this.skill, 0.3, 0.1) + Math.atan2(1, foe?.dist ?? 10)
            : barrel
            ? Math.atan2(1.5, v2.distance(barrel.pos, p.pos))
            : 0.25;
        const { angle } = hands;
        const fire = wantFire && hands.off < near && !this.pointBlank(angle)
            && !(p.health < 50 && this.bouncesBack(angle));
        if (fire || (walking && !wantFire && this.idlePunch(dt))) {
            msg.shootStart = true;
            msg.shootHold = true;
        }
        hands.write(msg);
        if (p.shielded) rider.aimCannon(dt, msg);

        p.handleInput(msg);
    }

    /** some can't keep their fists still on the way */
    private idlePunch(dt: number): boolean {
        const p = this.player;
        const { punches } = this;
        const free = this.manner.restless && !this.target && !this.wary && !p.vehicle && !this.nade
            && p.curWeapIdx === GameConfig.WeaponSlot.Melee && p.actionType === GameConfig.Action.None;
        if (!free) return false;
        punches.wait -= dt;
        if (punches.wait > 0) return false;
        // a few in a row, then nothing for a while
        if (punches.left <= 0) punches.left = util.randomInt(1, 5);
        punches.left--;
        punches.wait = punches.left ? util.random(0.25, 0.4) : util.random(3, 14);
        return true;
    }

    /** say something in a moment (it takes them that long to find the button) */
    emote(wait: number, mood: Mood) {
        if (!this.emoting && this.hush <= 0) this.emoting = { wait, mood };
    }

    tickEmote(dt: number) {
        this.hush -= dt;
        if (!this.emoting || (this.emoting.wait -= dt) > 0) return;
        this.hush = 6;
        this.game.playerBarn.addEmote(botEmote(this.player.name, this.emoting.mood), this.player.__id);
        this.emoting = null;
    }

    /** the key for doors picks things up too: not what one of the others wants */
    private openDoor(msg: net.InputMsg) {
        const loot = this.player.getClosestLoot();
        if (!loot || !this.squad.taken(loot)) msg.addInput(GameConfig.Input.Interact);
    }

    /** a real player right here sends an emote: some answer */
    seeEmote(by: Player) {
        const p = this.player;
        const near = v2.distance(by.pos, p.pos) < (p.aloft ? 9 : 16) && util.sameLayer(by.layer, p.layer);
        if (!near || p.dead || (this.target && by.teamId !== p.teamId)) return;
        const mate = by.teamId === p.teamId;
        if (Math.random() < (mate ? 0.35 : 0.08) + this.manner.chatty * (mate ? 0.5 : 0.35)) {
            this.emote(util.random(0.6, 2.2), mate ? "yes" : "hello");
        }
    }

    /** something is up over there: a look, and carefully */
    watchOut(pos: Vec2, time: number) {
        const dist = v2.distance(pos, this.player.pos);
        this.senses.noise = { pos: v2.copy(pos), dist, at: this.clock };
        this.hunch = { pos: v2.copy(pos), until: this.clock + time };
    }

    /** they play with others from now on */
    newSquad() {
        if (this.drop) this.drop = new BotDrop(this);
        this.settleIn();
    }

    /** one plan for the whole squad: how long to look for things, when to leave for the circle */
    settleIn() {
        const { botBarn } = this.game;
        const first = this.squad.mates.map((m) => botBarn.of(m)).find((b) => b);
        if (first) {
            this.lootUntil = first.lootUntil + util.random(-10, 10);
            this.headStart = first.headStart + util.random(0, 2);
        }
        // (a real player decides when it is time to go)
        if (!this.squad.human) return;
        this.headStart = util.random(2, 6);
        if (this.skill < 0.5) this.setDifficulty("normal");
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

    /** nobody stands quite still: a step this way and that, never far from `around` */
    fidget(dt: number, around: Vec2): Vec2 {
        const { pos } = this.player;
        this.stepTicker -= dt;
        if (this.stepTicker <= 0) {
            this.stepTicker = util.random(0.2, 1.1);
            const to = v2.add(around, util.randomPointInCircle(2.2));
            // (not out from behind whatever covers us)
            const threat = this.retreating || this.doing === "get away" ? this.lastSeenPos ?? this.avoidPos : null;
            const fine = Math.random() < 0.7 && this.clearAt(to) && !(threat && this.lineOfSight(to, threat));
            this.step = fine ? to : null;
        }
        if (!this.step) return v2.create(0, 0);
        const way = v2.sub(this.step, pos);
        return v2.length(way) < 0.4 || v2.length(way) > 6 ? v2.create(0, 0) : way;
    }

    /** somebody armed is around and there is something to pick up: do we get there first? */
    private lootFirst(threat: Vec2): boolean {
        const loot = this.lootTarget;
        if (!loot || loot.destroyed || this.clock - this.hurtTime < 1) return false;
        const dist = v2.distance(loot.pos, this.player.pos);
        return dist < 5 || dist < v2.distance(loot.pos, threat) * 0.6;
    }

    /** walk to `pos` by the best way there is, this near is near enough */
    goTo(pos: Vec2, rad: number, floor = this.player.layer & 1): Vec2 {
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
        // straight ahead first, then fanning out; stop once no other direction can score higher
        for (const dir of this.hands.phone ? this.fan(want) : keysToward(want)) {
            const ahead = v2.dot(dir, want) * 2;
            if (ahead + 0.35 <= bestScore) break;
            let score = ahead + v2.dot(dir, this.steerDir) * 0.35;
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

    private *fan(want: Vec2) {
        for (const i of STEER_ORDER) yield v2.rotate(want, i * (Math.PI / 8));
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
        const { senses, squad } = this;
        const seen = senses.look(attacker);
        senses.listen();
        squad.think();
        const late = this.lateGame();
        const { pace } = this.game.botBarn;
        // (too many are out already: carry on looting instead of going after the rest)
        const ready = late || (pace > 0.7 && (this.clock > this.lootUntil || this.geared() || this.hunter));

        // pick a fight, or someone to stay away from
        let fight: Player | null = null;
        let avoid: Player | null = null;
        let wary: Contact | null = null;
        let finish: Player | null = null;
        for (const contact of seen) {
            const { dist, player: other } = contact;
            if (other.downed) {
                // (that one can wait until the others are dealt with)
                if (armed ? dist < 20 : dist < 9) finish ??= other;
                continue;
            }
            if (this.outgunnedBy(other)) {
                avoid ??= other;
                continue;
            }
            const fightingBack = other === attacker || squad.wants(other);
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
                if (dist >= range) {
                    if (this.hasGun(other)) wary ??= contact;
                    continue;
                }
                // someone further off: people often let them go and carry on
                if (!fightingBack && dist > 12 && other !== this.target) {
                    const until = this.passOn.get(other.__id);
                    if (until === undefined || this.clock > until + 4) {
                        const engage = gunner || Math.random() < (0.15 + this.aggression * 0.35) * keen ** 3;
                        this.passOn.set(other.__id, engage ? -99 : this.clock + util.random(6, 12));
                        if (!engage) {
                            wary ??= contact;
                            continue;
                        }
                    } else if (this.clock < until) {
                        wary ??= contact;
                        continue;
                    }
                }
                fight = other;
                break;
            } else if (this.hasGun(other)) {
                // fists against a gun loses: get out of the way if they're close or looking at us
                if (dist < 12 || (dist < 24 && this.aimingAt(other))) avoid ??= other;
            } else if (!avoid) {
                const range = fightingBack ? 12 : this.manner.brawler ? 6 : 2.5;
                if (dist < range) {
                    fight = other;
                    break;
                }
            }
        }
        // (one of them is down: a good moment for the others, and no time to finish that one first)
        if (!fight && !avoid) fight = finish && wary && wary.dist < 25 && armed ? wary.player : finish;
        // whoever is shooting at us comes first
        let sniped = false;
        if (attacker && seen.some((c) => c.player === attacker)) {
            if (armed ? !this.outgunnedBy(attacker) : !this.hasGun(attacker)) {
                fight = attacker;
                avoid = null;
            } else {
                fight = null;
                avoid = attacker;
            }
        } else if (attacker && !fight && this.clock - this.hurtTime < 1.5) {
            // from somewhere off the screen: all we know is which way
            sniped = true;
            const from = v2.normalizeSafe(v2.sub(attacker.pos, p.pos), p.dir);
            this.avoidPos = v2.add(p.pos, v2.mul(from, Math.min(p.zoom, v2.distance(attacker.pos, p.pos))));
            this.avoidTime = this.clock;
            this.hunch = { pos: this.avoidPos, until: this.clock + util.random(1, 2.5) };
        }
        this.wary = fight ? null : wary?.player ?? null;

        this.visible = !!fight;
        if (fight) {
            if (fight !== this.target) {
                squad.spotted(fight);
                // reaction time before the first shot at someone new
                this.reactTicker = util.random(this.react[0], this.react[1]) * 0.6 + (1 - this.skill) * 0.2;
                this.fight.begin();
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
        // before the bot is ready it gives up on a fight sooner, like someone who'd rather loot.
        // The bold ones stay longer, and nobody turns their back on somebody this close
        const enough = math.lerp(this.aggression, 60, 28) + (ready ? 0 : 12) + (1 - Math.min(1, pace)) * 45;
        const close = !!fight && armed && v2.distance(fight.pos, p.pos) < 5;
        const losing = !gunner && !close && p.health < enough
            && (!target || target.health > p.health + 10 || !armed);
        const heard = target && v2.distance(target.pos, p.pos) < 25 ? target.pos : this.lastSeenPos;
        const threatPos = target && losing
            ? heard
            : (!armed || sniped || avoid?.shielded) && this.avoidPos && this.clock - this.avoidTime < 2.5
            ? this.avoidPos
            : target && !fight && reloading
            ? heard
            : null;
        this.retreating = !!threatPos;
        // shot at in the open: an Ice Wall, if there is one in the bag
        if (this.wall.wants(attacker, losing)) {
            this.nade = { phase: 0, t: 0, cook: util.random(0.12, 0.2), wall: true };
        }
        const blocked = !fight || !senses.of(fight)?.clear;
        this.breaking = !!target && blocked && !losing && guns.length > 0 && !!this.lastSeenPos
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
        // out of their line of fire: time for a bandage
        if (fight && blocked && !this.nade && p.health < 55 && v2.distance(fight.pos, p.pos) > 7) this.tryHeal();
        // with nobody to fight: top up health and boost, load the guns, put them away and run
        if (!fight) {
            if (this.nade || this.dragon.aiming) {
                // a grenade is out: leave it in hand until it is thrown (or the dragon is in reach:
                // the gun for that is chosen every tick)
            } else if (this.lootTarget && v2.distance(this.lootTarget.pos, p.pos) < 2.5) {
                // about to pick something up: the gun it replaces is already in hand
            } else {
                this.carry(guns);
            }
            // (not in the red zone: bandaging slows us down)
            if (this.clock - this.lastSeenTime > (this.wall.behind ? 0.2 : 1.5) && !this.inGas()) this.tryHeal();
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

    /** nobody to fight: load whatever is not full, then run with the hands free, which is faster */
    private carry(guns: GunInfo[]) {
        const p = this.player;
        if (!guns.length || this.crate) return this.equip(GameConfig.WeaponSlot.Melee);
        if (p.actionType !== GameConfig.Action.None) return;
        const quiet = this.clock - Math.max(this.lastSeenTime, this.hurtTime) > 2.5;
        const share = quiet ? 0.85 : 0.5;
        for (const { slot } of guns) {
            const { type, ammo } = p.weapons[slot];
            const def = GameObjectDefs.typeToDef(type, "gun");
            if (ammo >= def.maxClip * share || !this.bagHas(def.ammo)) continue;
            this.equip(slot);
            if (p.curWeapIdx !== slot) return;
            const msg = new net.InputMsg();
            msg.addInput(GameConfig.Input.Reload);
            this.hands.write(msg);
            return p.handleInput(msg);
        }
        // somebody around, or shots close by: better have it out
        const { noise } = this.senses;
        const near = !!this.wary || (!!noise && noise.dist < 45 && this.clock - noise.at < 4);
        const free = this.manner.stows && quiet && !near && !this.lateGame();
        this.equip(free ? GameConfig.WeaponSlot.Melee : guns[0].slot);
    }

    private bagHas(ammo: string) {
        const { invManager } = this.player;
        return invManager.isValid(ammo) && invManager.get(ammo) > 0;
    }

    /** what there is in the bag against how we feel */
    healItem(): InventoryItem | null {
        const { health, boost, inventory: inv } = this.player;
        if (health < 55 && inv.healthkit > 0) return "healthkit";
        if (health < 86 && inv.bandage > 0) return "bandage";
        const want = this.boostGoal();
        if (boost < Math.min(want, 55) && inv.painkiller > 0) return "painkiller";
        if (boost < Math.min(want, 78) && inv.soda > 0) return "soda";
        return null;
    }

    /**
     * How full they like the yellow bar. It heals, and from the middle on they run faster: the
     * good ones never let it fall below that. For the last fights everybody empties the bag.
     */
    private boostGoal(): number {
        const { inventory: inv } = this.player;
        const many = inv.soda + inv.painkiller * 2;
        if (this.lateGame()) return this.skill < 0.3 ? 50 : 90;
        if (this.skill < 0.3) return 30;
        return this.skill < 0.6 || many < 3 ? 55 : 80;
    }

    tryHeal() {
        const p = this.player;
        if (p.actionType !== GameConfig.Action.None) return;
        const item = this.healItem();
        if (!item) return;
        const msg = new net.InputMsg();
        // (the "use bandage" key is the client's business, the server wants the item)
        msg.useItem = item;
        this.hands.write(msg);
        p.handleInput(msg);
    }

    /** somewhere to go when nothing else is on (botTravel.ts) */
    pickWanderPos() {
        this.travel.next();
    }
}

export class BotBarn {
    bots: AiBot[] = [];
    filled = false;
    /** a real player is here: whether bots join as well is settled */
    private asked = false;
    /** this match's names, in the order they are handed out */
    private names = shuffledNames();

    private walkable: BotNav | null = null;

    /** where one can walk and how to get there, made when the first bot asks */
    get nav() {
        return this.walkable ??= new BotNav(this.game);
    }

    /** the houses of this map, and what lies under their roofs */
    readonly houses: Houses;

    /** who plays with whom */
    readonly teams: BotTeams;

    /** something solid broke, appeared or moved */
    solidsChanged(area: Collider, layer: number) {
        this.walkable?.changed(area, layer);
    }

    /** read fresh for every match, and once more when somebody joins: the admin menu can change them */
    settings: BotSettings;

    constructor(readonly game: Game) {
        this.settings = readBotSettings();
        this.houses = new Houses(game);
        this.teams = new BotTeams(game);
    }

    /** who shot last, where and when: bots hear that (botSenses.ts) */
    readonly shots = new Map<number, { by: Player; pos: Vec2; at: number }>();
    time = 0;

    /** somebody pulled the trigger (weaponManager.ts) */
    heardShot(by: Player) {
        const shot = this.shots.get(by.__id);
        if (!shot) {
            this.shots.set(by.__id, { by, pos: v2.copy(by.pos), at: this.time });
            return;
        }
        v2.set(shot.pos, by.pos);
        shot.at = this.time;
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
        if (!this.asked && !this.game.started) {
            const hasHuman = this.game.config.watch
                || this.game.playerBarn.players.some((p) => !this.of(p));
            if (hasHuman) {
                this.asked = true;
                if (!this.bots.length) this.settings = readBotSettings();
                if (this.enabled) this.fill();
            }
        }

        this.time += dt;
        if (this.bots.length) this.updatePace(dt);
        for (let i = 0; i < this.bots.length; i++) {
            this.bots[i].update(dt);
        }
        this.walkable?.update();
    }

    private fill() {
        this.filled = true;
        const count = Math.min(this.settings.botCount, this.game.map.mapDef.gameMode.maxPlayers - 1);
        for (let i = 0; i < count; i++) {
            this.addBot(i);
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

    /** owner menu: how well bots play, for this match and the next ones */
    setDifficulty(difficulty: BotDifficulty) {
        this.settings.difficulty = difficulty;
        for (const bot of this.bots) {
            bot.setDifficulty(difficulty);
        }
    }

    /** a bot's dog barks at somebody the bot can't see (husky.ts) */
    hearDog(owner: Player, at: Vec2) {
        this.of(owner)?.hearDog(at);
    }

    private readonly byPlayer = new Map<Player, AiBot>();

    /** the bot that plays this player, if it is one */
    of(player: Player) {
        return this.byPlayer.get(player);
    }

    /** a real player joined: company, if everybody has a squad already */
    joined(player: Player) {
        if (this.filled) this.teams.join(player);
    }

    /** a real player put a ping on the map: only their squad sees that */
    heardPing(by: Player, type: string, pos: Vec2) {
        for (const mate of by.group?.livingPlayers ?? []) this.of(mate)?.squad.hear(by, type, pos);
    }

    /** a real player sent an emote */
    sawEmote(by: Player, type: string) {
        const def = GameObjectDefs.typeToDefSafe(type);
        if (def?.type !== "emote") return;
        if (!def.teamOnly) {
            for (const bot of this.bots) bot.seeEmote(by);
            return;
        }
        // asking the squad for something: whoever is closest and has it brings some
        const mates = (by.group?.livingPlayers ?? []).flatMap((m) => {
            const bot = this.of(m);
            const item = bot && !m.downed && v2.distance(m.pos, by.pos) < 45 ? bot.squad.asked(by, type) : null;
            return item ? [{ bot: bot!, item, dist: v2.distance(m.pos, by.pos) }] : [];
        });
        const [closest] = mates.sort((a, b) => a.dist - b.dist);
        closest?.bot.squad.bring(by, closest.item);
    }

    addBot(idx: number) {
        const game = this.game;
        const playerBarn = game.playerBarn;

        const group = this.teams.next();
        const team = game.map.factionMode ? group?.players[0]?.team ?? playerBarn.getSmallestTeam() : undefined;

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
        this.bots.push(bot);
        this.byPlayer.set(player, bot);
        bot.settleIn();
        if (player.aloft) bot.drop = new BotDrop(bot);
    }
}
