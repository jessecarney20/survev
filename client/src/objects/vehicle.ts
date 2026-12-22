import * as PIXI from "pixi.js-legacy";
import {
    turretPos,
    VEHICLE_REACH_TO_RIDE,
    vehicleCircles,
    type VehicleDef,
    vehicleDistance,
} from "../../../shared/defs/gameObjects/vehicleDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import { lights } from "../daylight.ts";
import type { Ctx } from "../game.ts";
import type { SoundHandle } from "../lib/createJS.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { SledTrackBarn } from "../sledTracks.ts";
import { AbstractObject, Pool } from "./objectPool.ts";
import type { ParticleBarn } from "./particles.ts";
import type { Player, PlayerBarn } from "./player.ts";
import { type Outline, SnowcatLook } from "./snowcat.ts";
import { ART_SCALE, getLampGlow, PPU, showHeading, sprite } from "./vehicleArt.ts";

//
// Things you ride as you see and hear them: what they all share, and the snowmobiles
// (the Snowcat's belts, turret and engine are in snowcat.ts). The driving is on the
// server (server/src/game/objects/vehicle.ts). A sled's skis are their own picture, so
// they steer.
//

/** where the skis turn */
const SKI = { x: 1.92, y: 1.32 };
const MAX_STEER = 0.6;
/** under the people (18), over loot and crates */
const Z_ORDER = 17;
/** the Snowcat's turret: over the people on the deck, under its driver (player.ts) */
const Z_TURRET = 19;
export const Z_IN_THE_HATCH = 20;
/** thrown by a Frost Geyser: over the treetops (a rider goes one higher, player.ts) */
export const Z_IN_THE_AIR = 810;
const Z_WRECK = 10;
/** what a Frost Geyser does (the numbers are the server's) */
const AIR_TIME = 0.75;
const SMOKING = 0.35;
const BURNING = 0.15;
const WRECK_SMOKE_TIME = 25;
/** how long a wreck burns, dying down */
const WRECK_FIRE_TIME = 13;

export class Vehicle implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Vehicle;
    active!: boolean;

    type = "";
    def!: VehicleDef;
    layer = 0;
    dead = false;
    healthT = 1;
    hitSeq = 0;
    /** 0: nobody on it */
    driverId = 0;
    /** who stands on its deck, a place each (0: nobody) */
    deckIds: number[] = [];

    // the cannon
    private turret = 0;
    private turretOld = 0;
    visualTurret = 0;
    private shotSeq = 0;
    /** since the last frame */
    fired = false;
    /** seconds until it is loaded, as far as one can tell from here */
    reload = 0;

    /** where the server last put it */
    pos = v2.create(0, 0);
    heading = 0;
    /** where it is drawn: on its way there from the place before */
    visualPos = v2.create(0, 0);
    visualHeading = 0;
    private posOld = v2.create(0, 0);
    private headingOld = 0;
    private interpTicker = 0;

    vel = v2.create(0, 0);
    turnVel = 0;
    /** how far and how often the server moved it since the last frame, and how long ago that was */
    private moved = { pos: v2.create(0, 0), turn: 0, updates: 0, ago: 0 };
    /** how far the skis are turned, radians */
    steer = 0;
    /** units a second, sideways: a drift */
    slide = 0;
    /** seconds left in the air */
    air = 0;
    private onGeyser = false;
    /** the engine's shaking and the bumps in the snow */
    private bump = v2.create(0, 0);

    isNew = true;
    /** knocked since the last frame, and how fast it was going just before */
    private knock = 0;
    private fastest = 0;
    private started = false;
    private wreckTime = Infinity;
    /** 0–1: how hard it burns (it lights the snow around it at night, daylight.ts) */
    heat = 0;
    private fireTicker = 0;

    // the engine
    private engine: SoundHandle | null = null;
    private hiss: SoundHandle | null = null;
    private soundRetry = 0;
    /** 0 off to 1 running */
    private power = 0;
    private rate = 0.6;
    private speedOld = 0;
    /** made for the first Snowcat this object is */
    private cat: SnowcatLook | null = null;

    private sprayDist = 0;
    private rippleDist = 0;
    private exhaustTicker = 0;
    private smokeTicker = 0;

    container = new PIXI.Container();
    /** everything that is only a snowmobile's */
    private sled = new PIXI.Container();
    private shadow = sprite();
    private skis = [sprite(), sprite()];
    private bodyA = sprite();
    private bodyB = sprite();
    private lamps = [sprite(), sprite()];

    constructor() {
        this.sled.addChild(this.shadow, ...this.skis, this.bodyA, this.bodyB, ...this.lamps);
        this.container.addChild(this.sled);
        this.container.visible = false;
        for (const lamp of this.lamps) lamp.blendMode = PIXI.BLEND_MODES.ADD;
    }

    m_init() {
        this.isNew = true;
        this.dead = false;
        this.driverId = 0;
        this.deckIds = [];
        this.fired = false;
        this.reload = 0;
        this.vel = v2.create(0, 0);
        this.turnVel = 0;
        this.moved = { pos: v2.create(0, 0), turn: 0, updates: 0, ago: 0 };
        this.steer = 0;
        this.slide = 0;
        this.air = 0;
        this.onGeyser = false;
        this.bump = v2.create(0, 0);
        this.knock = 0;
        this.fastest = 0;
        this.started = false;
        this.wreckTime = Infinity;
        this.engine = null;
        this.hiss = null;
        this.soundRetry = 0;
        this.power = 0;
        this.rate = 0.6;
        this.sprayDist = 0;
        this.rippleDist = 0;
        this.exhaustTicker = 0;
        this.smokeTicker = 0;
    }

    m_free() {
        this.container.visible = false;
        this.silence();
    }

    private silence() {
        this.engine?.stop();
        this.hiss?.stop();
        this.engine = null;
        this.hiss = null;
        this.power = 0;
        this.cat?.silence();
    }

    m_updateData(
        data: ObjectData<ObjectType.Vehicle>,
        fullUpdate: boolean,
        isNew: boolean,
        _ctx: Ctx,
    ) {
        this.posOld = v2.copy(isNew ? data.pos : this.pos);
        this.headingOld = isNew ? data.heading : this.heading;
        this.interpTicker = 0;
        this.pos = v2.copy(data.pos);
        this.heading = data.heading;
        if (isNew) {
            this.visualPos = v2.copy(data.pos);
            this.visualHeading = data.heading;
        }
        // moved by the owner's menu: jump there
        if (v2.distance(this.posOld, this.pos) > 15) {
            this.posOld = v2.copy(this.pos);
            this.headingOld = this.heading;
        }
        this.moved.pos = v2.add(this.moved.pos, v2.sub(this.pos, this.posOld));
        this.moved.turn += math.angleDiff(this.headingOld, this.heading);
        this.moved.updates++;
        this.turretOld = isNew ? data.turret ?? 0 : this.turret;
        this.turret = data.turret ?? 0;
        if (isNew) this.visualTurret = this.turret;
        if (!fullUpdate) return;

        this.type = data.type;
        this.def = GameObjectDefs.typeToDef(data.type, "vehicle");
        this.layer = data.layer;
        this.healthT = data.healthT;
        if (isNew) {
            // already running, already wrecked: no start, no bang
            this.power = data.driverId ? 1 : 0;
            this.started = data.driverId !== 0;
        } else {
            if (data.hitSeq !== this.hitSeq) this.knock = 0.16;
            if (data.dead && !this.dead) this.wreckTime = 0;
        }
        this.hitSeq = data.hitSeq;
        this.dead = data.dead;
        this.driverId = data.driverId;
        this.deckIds = data.deckIds;
        if (this.def.turret && data.shotSeq !== this.shotSeq && !isNew) {
            this.fired = true;
            this.reload = this.def.turret.reload;
        }
        this.shotSeq = data.shotSeq;
        if (isNew && this.def.tracked) {
            if (!this.cat) {
                this.cat = new SnowcatLook();
                this.container.addChild(this.cat.base);
            }
            this.cat.reset(this.driverId !== 0, this.turret);
        }
    }

    /** on it, driving or not */
    carries(id: number) {
        return id !== 0 && (this.driverId === id || this.deckIds.includes(id));
    }

    /** at its cannon */
    mannedBy(id: number) {
        return !!this.def?.turret && id !== 0 && this.driverId === id;
    }

    /** from the sled's own axes (forward, left) to the world */
    at(forward: number, left: number): Vec2 {
        const c = Math.cos(this.visualHeading);
        const s = Math.sin(this.visualHeading);
        return v2.create(
            this.visualPos.x + this.bump.x + c * forward - s * left,
            this.visualPos.y + this.bump.y + s * forward + c * left,
        );
    }

    /** where this one sits or stands */
    seatOf(id: number) {
        const { deck, turret, seat } = this.def;
        const place = this.deckIds.indexOf(id);
        if (place >= 0 && this.driverId !== id) return this.at(deck[place].x, deck[place].y);
        if (!turret) return this.at(seat.x, seat.y);
        const back = turret.hatch + (this.cat?.kick ?? 0) * 0.5;
        const ring = this.at(turret.x, 0);
        return v2.create(
            ring.x - Math.cos(this.visualTurret) * back,
            ring.y - Math.sin(this.visualTurret) * back,
        );
    }

    /** the engine's shaking and the bumps in the snow, right now */
    get shaking() {
        return this.bump;
    }

    get speed() {
        return v2.length(this.vel);
    }

    /** how much bigger it is drawn while in the air */
    get lift() {
        return this.air > 0 ? 1 + 0.42 * Math.sin(Math.PI * (1 - this.air / AIR_TIME)) : 1;
    }

    /** what stops a bullet, as on the server: where somebody is in the open there is only them */
    bulletCircles() {
        const open = this.def.turret ? this.deckIds.some((id) => id !== 0) : this.driverId !== 0;
        return vehicleCircles(this.def, this.pos, this.heading, open ? this.def.open : -1);
    }

    /** its shape where it is drawn */
    visualCircles() {
        return vehicleCircles(this.def, this.visualPos, this.visualHeading);
    }

    /** where its turret turns */
    get turretRing() {
        return turretPos(this.def, this.visualPos, this.visualHeading);
    }

    /** how scorched it is: when it is nearly done for it is nearly black */
    get soot() {
        const soot = math.clamp((SMOKING - this.healthT) / SMOKING, 0, 1);
        return util.lerpColor(soot * 0.75, 0xffffff, 0x4a4440);
    }

    /** how bright its beacons are right now (daylight.ts) */
    get beacon() {
        return this.cat && this.driverId ? 0.35 + 0.65 * this.cat.blink(0) : 0;
    }

    /** from a point to its side */
    distanceTo(pos: Vec2) {
        return vehicleDistance(this.def, this.pos, this.heading, pos);
    }

    update(
        dt: number,
        camera: Camera,
        map: Map,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        tracks: SledTrackBarn,
        mine: boolean,
        /** seconds between the server's updates */
        netStep: number,
    ) {
        // where it is
        let t = 1;
        if (camera.m_interpEnabled) {
            this.interpTicker += dt;
            t = math.clamp(this.interpTicker / camera.m_interpInterval, 0, 1);
        }
        this.visualPos = v2.lerp(t, this.posOld, this.pos);
        this.visualHeading = this.headingOld + math.angleDiff(this.headingOld, this.heading) * t;
        this.visualTurret = this.turretOld + math.angleDiff(this.turretOld, this.turret) * t;
        const { tracked } = this.def;
        // and how fast it goes: from the server's steps, which are even however uneven the frames are
        const moved = this.moved;
        moved.ago += dt;
        if (moved.updates > 0 || moved.ago > 0.15) {
            const time = moved.updates > 0 ? moved.updates * netStep : Infinity;
            const k = 1 - Math.exp(-(moved.updates > 0 ? time : dt) * 14);
            this.vel = v2.lerp(k, this.vel, v2.mul(moved.pos, 1 / time));
            this.turnVel = math.lerp(k, this.turnVel, moved.turn / time);
            if (moved.updates > 0) moved.ago = 0;
            moved.pos = v2.create(0, 0);
            moved.turn = 0;
            moved.updates = 0;
        }
        const dir = v2.create(Math.cos(this.visualHeading), Math.sin(this.visualHeading));
        const left = v2.perp(dir);
        const speed = this.speed;
        const speedT = math.clamp(speed / this.def.topSpeed, 0, 1.25);
        this.slide = v2.dot(this.vel, left);
        const riding = this.driverId !== 0 && !this.dead;

        // the skis turn into the corner, and against a slide
        const against = speed > 6 ? Math.atan2(this.slide, Math.max(4, v2.dot(this.vel, dir))) * 0.55 : 0;
        const steer = riding ? math.clamp(this.turnVel * 0.2 + against, -MAX_STEER, MAX_STEER) : this.steer;
        this.steer = math.lerp(math.clamp(dt * 12, 0, 1), this.steer, steer);

        const surface = map.getGroundSurface(this.visualPos, 0);
        const snowMap = !!map.getMapDef().biome.snowFx;
        const onSnow = snowMap && surface.type === "grass";
        const onIce = surface.type === "ice";
        const inWater = surface.type === "water";

        // a Frost Geyser throws the sled, rider and all
        const wasInAir = this.air > 0;
        this.air = Math.max(0, this.air - dt);
        const onGeyser = surface.type === "geyser";
        if (onGeyser && !this.onGeyser && !this.dead && this.air <= 0 && !this.isNew && !tracked) {
            this.air = AIR_TIME;
            audioManager.playSound("geyser_whoosh_01", {
                channel: "sfx",
                soundPos: this.visualPos,
                layer: 0,
                fallOff: 1,
            });
            lights.flash(this.visualPos, 0, 11, 0x9ff2ff, 0.9, 0.5);
            this.burst(particleBarn, "geyserSteam", 12, 4, 11);
            this.burst(particleBarn, "iceShard", 9, 6, 15);
        }
        this.onGeyser = onGeyser;
        if (wasInAir && this.air <= 0) {
            // down again, hard
            this.burst(particleBarn, "sledSpray", 14, 5, 12);
            this.burst(particleBarn, "sledClod", 12, 6, 14);
            audioManager.playSound("sled_crash_02", {
                channel: "sfx",
                soundPos: this.visualPos,
                layer: 0,
                fallOff: 1,
                volumeScale: 0.5,
            });
            camera.m_addShake(this.visualPos, 0.5);
        }
        const flying = this.air > 0;

        // the engine shakes the sled, and rough snow more
        if (riding && !flying) {
            const shake = tracked ? 0.008 + 0.018 * speedT : 0.012 + 0.03 * speedT;
            this.bump = v2.lerp(math.clamp(dt * 30, 0, 1), this.bump, v2.mul(v2.randomUnit(), shake));
        } else {
            this.bump = v2.create(0, 0);
        }

        // knocked: sparks, and a bang if it cost it speed
        this.fastest = Math.max(speed, this.fastest - dt * 45);
        if (this.knock > 0) {
            const first = this.knock === 0.16;
            this.knock -= dt;
            if (first) this.burst(particleBarn, "sledSpark", 5, 5, 12, 1.8);
            if (this.fastest - speed > 5) {
                this.knock = 0;
                const hard = math.clamp((this.fastest - speed) / 18, 0.35, 1);
                audioManager.playSound(Math.random() < 0.5 ? "sled_crash_01" : "sled_crash_02", {
                    channel: "sfx",
                    soundPos: this.visualPos,
                    layer: 0,
                    fallOff: 1,
                    volumeScale: hard,
                });
                this.burst(particleBarn, "sledSpark", 10, 8, 18, 2.4);
                this.burst(particleBarn, "sledClod", 8, 5, 12, 2.2);
                camera.m_addShake(this.visualPos, mine ? 0.9 * hard : 0.4 * hard);
                this.fastest = speed;
            }
        }

        if (tracked) {
            const soft = onSnow || onIce || inWater;
            this.cat?.update(dt, this, { camera, particleBarn, audioManager, soft, riding, mine });
        } else if (!this.dead) {
            if (!flying) this.throwSnow(dt, particleBarn, dir, left, speed, onSnow, onIce, inWater, surface.data);
            if (riding && !perfMode.enabled) {
                // a puff from the exhaust now and then, more when it is standing
                this.exhaustTicker -= dt;
                if (this.exhaustTicker <= 0) {
                    this.exhaustTicker = speed < 3 ? util.random(0.1, 0.2) : util.random(0.2, 0.4);
                    particleBarn.addParticle(
                        "sledExhaust",
                        0,
                        this.at(1.5, -1.15),
                        v2.add(v2.mul(this.vel, 0.3), v2.mul(left, -util.random(1.5, 3))),
                    );
                }
            }
        }
        // its marks: deep in snow, a scratch on ice
        if (!this.dead && (riding || speed > 0.5)) {
            const strength = flying ? 0 : onSnow ? 1 : onIce ? 0.35 : 0;
            tracks.add(this.__id, this.visualPos, this.visualHeading, strength, tracked);
        }
        if (this.reload > 0) this.reload -= dt;
        this.fired = false;

        // hurt: smoke, then fire; a wreck smoulders for a while
        this.wreckTime += dt;
        this.heat = this.dead
            ? math.clamp(1.15 - this.wreckTime / WRECK_FIRE_TIME, 0, 1)
            : this.healthT < BURNING
            ? 0.7
            : 0;
        // (where: under the bonnet, or all over the wreck)
        const size = tracked ? 1.55 : 1;
        const hot = tracked
            ? (this.dead ? { from: -3.6, to: 3.6, wide: 1.7 } : { from: 2.5, to: 4, wide: 1.3 })
            : this.dead
            ? { from: -1.9, to: 2.1, wide: 0.6 }
            : { from: 0.7, to: 2.2, wide: 0.6 };
        if (this.heat > 0) {
            this.fireTicker -= dt;
            for (let i = 0; this.fireTicker <= 0 && i < 4; i++) {
                this.fireTicker += (perfMode.enabled ? 0.1 : 0.028) / (0.3 + this.heat * 0.7) / size;
                const foot = this.at(util.random(hot.from, hot.to), util.random(-hot.wide, hot.wide));
                particleBarn.addParticle(
                    "sledFire",
                    0,
                    foot,
                    v2.add(v2.mul(this.vel, 0.7), v2.create(util.random(-0.2, 0.9), util.random(1.6, 4))),
                    (0.55 + this.heat * 0.6) * size,
                    util.random(-0.25, 0.4),
                );
                if (Math.random() < 0.2) {
                    particleBarn.addParticle(
                        "sledEmber",
                        0,
                        foot,
                        v2.create(util.random(-1, 3), util.random(2.5, 6)),
                    );
                }
            }
            this.fireTicker = Math.max(this.fireTicker, 0);
        }
        const smoking = this.dead ? this.wreckTime < WRECK_SMOKE_TIME : this.healthT < SMOKING;
        if (smoking) {
            this.smokeTicker -= dt;
            if (this.smokeTicker <= 0) {
                const burning = this.heat > 0;
                this.smokeTicker = burning ? 0.07 : this.dead ? 0.22 : 0.12;
                if (perfMode.enabled) this.smokeTicker *= 3;
                const from = this.at(
                    math.lerp(util.random(0.15, 0.85), hot.from, hot.to),
                    util.random(-hot.wide, hot.wide) * 0.75,
                );
                particleBarn.addParticle(
                    "sledSmoke",
                    0,
                    from,
                    v2.add(v2.mul(this.vel, 0.25), v2.create(util.random(0.6, 1.8), util.random(0.8, 2))),
                    size,
                );
            }
        }

        if (!tracked) {
            this.sound(dt, audioManager, riding, mine, speed, speedT, flying, onSnow || onIce || inWater);
        }
        this.isNew = false;
    }

    private burst(particleBarn: ParticleBarn, type: string, count: number, slow: number, fast: number, ahead = 0) {
        if (perfMode.enabled) count = Math.ceil(count / 4);
        for (let i = 0; i < count; i++) {
            particleBarn.addParticle(
                type,
                0,
                this.at(ahead + util.random(-0.4, 0.4), util.random(-0.8, 0.8)),
                v2.mul(v2.randomUnit(), util.random(slow, fast)),
            );
        }
    }

    /** snow off the track, a sheet of it in a drift, spray on water */
    private throwSnow(
        dt: number,
        particleBarn: ParticleBarn,
        dir: Vec2,
        left: Vec2,
        speed: number,
        onSnow: boolean,
        onIce: boolean,
        inWater: boolean,
        data: { waterColor?: number; rippleColor?: number },
    ) {
        if (inWater) {
            this.rippleDist += speed * dt;
            if (this.rippleDist > 1.6) {
                this.rippleDist = 0;
                particleBarn.addRippleParticle(this.at(-1.8, util.random(-0.5, 0.5)), 0, data.rippleColor ?? 0xffffff);
            }
        }
        if (!(onSnow || onIce || inWater) || speed < 3 || perfMode.enabled) return;
        const sliding = math.clamp((Math.abs(this.slide) - 3) / 9, 0, 1);
        const side = Math.sign(this.slide);
        this.sprayDist += speed * dt;
        const gap = math.lerp(sliding, 1.25, 0.42);
        while (this.sprayDist > gap) {
            this.sprayDist -= gap;
            // off the back of the track
            particleBarn.addParticle(
                "sledSpray",
                0,
                this.at(-2.7, util.random(-0.5, 0.5)),
                v2.add(
                    v2.mul(dir, -util.random(1, 5)),
                    v2.add(v2.mul(this.vel, 0.12), v2.mul(v2.randomUnit(), util.random(0.5, 2))),
                ),
                0.55 + 0.45 * math.clamp(speed / 26, 0, 1),
            );
            if (Math.random() < 0.6) {
                particleBarn.addParticle(
                    "sledClod",
                    0,
                    this.at(-2.8, util.random(-0.5, 0.5)),
                    v2.add(v2.mul(dir, -util.random(4, 11)), v2.mul(left, util.random(-3, 3))),
                );
            }
            // sideways: the skis and the track plough up a sheet of snow
            if (sliding > 0.05) {
                for (let i = 0; i < 2; i++) {
                    const from = this.at(util.random(-2.8, 2.4), side * util.random(0.9, 1.5));
                    const out = v2.add(
                        v2.mul(left, side * util.random(4, 13) * (0.4 + sliding)),
                        v2.mul(this.vel, util.random(0.1, 0.35)),
                    );
                    particleBarn.addParticle(i ? "sledClod" : "sledSpray", 0, from, out, 0.7 + 0.6 * sliding);
                }
            }
        }
    }

    private sound(
        dt: number,
        audioManager: AudioManager,
        riding: boolean,
        mine: boolean,
        speed: number,
        speedT: number,
        flying: boolean,
        soft: boolean,
    ) {
        if (riding && !this.started) {
            audioManager.playSound("sled_start_01", { channel: "sfx", soundPos: this.visualPos, layer: 0, fallOff: 1 });
        }
        this.started = riding;
        // it winds down when the rider hops off
        this.power = math.clamp(this.power + (riding ? dt / 0.5 : -dt / 0.7), 0, 1);
        if (this.power <= 0) {
            if (this.engine) this.silence();
            return;
        }

        this.soundRetry -= dt;
        if ((!this.engine || !audioManager.isSoundPlaying(this.engine)) && this.soundRetry <= 0) {
            // (sound may be off, or not loaded yet)
            this.soundRetry = 1;
            const loop = (name: string) =>
                audioManager.playSound(name, {
                    channel: "sfx",
                    soundPos: this.visualPos,
                    layer: 0,
                    loop: true,
                    startSilent: true,
                    ignoreMinAllowable: true,
                    rangeMult: 1.7,
                });
            this.engine = loop("sled_engine_01");
            this.hiss = loop("sled_slide_01");
        }
        if (!this.engine || !this.hiss) return;

        // up through the revs with speed, more under load, and racing in the air
        const pull = math.clamp((speed - this.speedOld) / Math.max(dt, 0.001) / 40, -0.12, 0.25);
        this.speedOld = speed;
        let rate = 0.58 + 0.82 * Math.pow(math.clamp(speedT, 0, 1.2), 0.75) + pull;
        if (flying) rate = 1.6;
        if (this.def.topSpeed > 30) rate *= 1.12;
        rate *= 0.55 + 0.45 * this.power;
        this.rate = math.lerp(math.clamp(dt * 7, 0, 1), this.rate, rate);
        this.engine.rate = this.rate;

        const near = mine ? 0.62 : 0.8;
        const options = { layer: 0, rangeMult: 1.7, fallOff: 1, ignoreMinAllowable: true };
        audioManager.updateSound(this.engine, "sfx", this.visualPos, {
            ...options,
            volumeScale: Math.max(0.001, this.power * near * (0.42 + 0.5 * speedT)),
        });
        const cut = soft && !flying ? 0.22 * speedT + 0.75 * math.clamp((Math.abs(this.slide) - 3) / 12, 0, 1) : 0;
        audioManager.updateSound(this.hiss, "sfx", this.visualPos, {
            ...options,
            volumeScale: Math.max(0.001, this.power * near * cut),
        });
    }

    addTo(renderer: Renderer, map: Map, activePlayer: Player) {
        // seen from the stairs it goes on the layer over the bunker's mask (like the supply crates)
        let layer = 0;
        if (
            (util.sameLayer(layer, activePlayer.layer) || activePlayer.layer & 0x2)
            && (!(activePlayer.layer & 0x2) || !map.insideStructureMask(collider.createCircle(this.visualPos, 1)))
        ) {
            layer |= 0x2;
        }
        if (!(activePlayer.layer & 0x2)) layer = 0;
        renderer.addPIXIObj(
            this.container,
            layer,
            this.dead ? Z_WRECK : this.air > 0 ? Z_IN_THE_AIR : Z_ORDER,
            this.__id,
        );
        if (this.cat && this.def.tracked) renderer.addPIXIObj(this.cat.top, layer, Z_TURRET, this.__id);
    }

    render(camera: Camera) {
        this.container.visible = !!this.def;
        if (!this.def) return;
        const lift = this.lift;
        const p = camera.m_pointToScreen(v2.add(this.visualPos, this.bump));
        const scale = camera.m_pixels(1) * lift;
        this.container.position.set(p.x, p.y);
        this.container.scale.set(scale, scale);
        this.sled.visible = !this.def.tracked;
        if (this.cat) this.cat.base.visible = this.def.tracked;
        if (this.def.tracked) {
            this.cat?.render(this, camera);
            return;
        }

        const h = this.visualHeading;
        const cos = Math.cos(h);
        const sin = Math.sin(h);
        this.shadow.visible = !this.dead;
        this.bodyB.visible = !this.dead;
        for (const s of this.skis) s.visible = !this.dead;
        if (this.dead) {
            this.bodyA.texture = PIXI.Texture.from("prismfall3d-sled-wreck.img");
            this.bodyA.rotation = -h;
            this.bodyA.tint = 0xffffff;
            for (const lamp of this.lamps) lamp.visible = false;
            return;
        }

        // the shadow falls down and to the right, further away while in the air
        const high = 0.2 + (lift - 1) * 5;
        this.shadow.texture = PIXI.Texture.from("prismfall3d-sled-shadow.img");
        this.shadow.position.set(0.8 * high * PPU, 0.6 * high * PPU);
        this.shadow.rotation = -h;
        this.shadow.scale.set(ART_SCALE / lift, ART_SCALE / lift);

        for (let i = 0; i < 2; i++) {
            const ski = this.skis[i];
            const y = i ? -SKI.y : SKI.y;
            ski.texture = PIXI.Texture.from("prismfall3d-sled-ski.img");
            ski.position.set((cos * SKI.x - sin * y) * PPU, -(sin * SKI.x + cos * y) * PPU);
            ski.rotation = -(h + this.steer);
        }

        showHeading(this.bodyA, this.bodyB, this.def.frames, h);
        this.bodyA.tint = this.bodyB.tint = this.soot;

        const lit = this.driverId !== 0;
        for (let i = 0; i < 2; i++) {
            const lamp = this.lamps[i];
            const y = i ? -0.4 : 0.4;
            lamp.visible = lit;
            lamp.texture = getLampGlow();
            lamp.tint = 0xffe9b0;
            // (by day a lit lamp is only a glint)
            lamp.alpha = 0.8 * math.lerp(lights.dusk, 0.5, 1);
            lamp.scale.set(0.42, 0.42);
            lamp.position.set((cos * 2.9 - sin * y) * PPU, -(sin * 2.9 + cos * y) * PPU);
        }
    }

    /** its pictures from the ground up, for its shadow at sunset (sunShadows.ts) */
    outlines(): Outline[] {
        if (this.dead || !this.def) return [];
        if (this.def.tracked) return this.cat?.outlines(this) ?? [];
        // (about as high as a crate)
        const { texture, rotation } = this.bodyA;
        return [{ texture, rotation, at: this.visualPos, from: 0, to: 1.25 }];
    }
}

export class VehicleBarn {
    vehiclePool = new Pool(Vehicle);
    private tracks: SledTrackBarn;
    /** ids seen last frame: the ones that are gone let go of their tracks */
    private seen = new Set<number>();
    private netStep = 0.03;
    private playerBarn: PlayerBarn | null = null;

    constructor(canvasMode: boolean) {
        this.tracks = new SledTrackBarn(canvasMode || perfMode.enabled);
    }

    m_free() {
        for (const vehicle of this.vehiclePool.m_getPool()) vehicle.m_free();
    }

    /** before the players: whoever rides is drawn on the seat (player.ts) */
    m_update(
        dt: number,
        activeId: number,
        camera: Camera,
        map: Map,
        playerBarn: PlayerBarn,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
    ) {
        // each update's own gap jumps about; over a second or two it is steady
        this.netStep = math.lerp(0.03, this.netStep, math.clamp(camera.m_interpInterval || 0.03, 0.01, 0.1));
        this.playerBarn = playerBarn;
        for (const player of playerBarn.playerPool.m_getPool()) player.vehicle = null;
        this.tracks.update(dt);
        const now = new Set<number>();
        for (const vehicle of this.vehiclePool.m_getPool()) {
            if (!vehicle.active) continue;
            now.add(vehicle.__id);
            vehicle.update(
                dt,
                camera,
                map,
                particleBarn,
                audioManager,
                this.tracks,
                vehicle.carries(activeId),
                this.netStep,
            );
            if (!vehicle.dead) {
                for (const id of [vehicle.driverId, ...vehicle.deckIds]) {
                    const rider = id ? playerBarn.getPlayerById(id) : null;
                    if (rider) rider.vehicle = vehicle;
                }
            }
            if ((vehicle.dead || !vehicle.driverId) && vehicle.speed < 0.5) this.tracks.release(vehicle.__id);
        }
        for (const id of this.seen) if (!now.has(id)) this.tracks.release(id);
        this.seen = now;
    }

    m_render(camera: Camera, renderer: Renderer, map: Map, activePlayer: Player) {
        this.tracks.render(camera, renderer);
        for (const vehicle of this.vehiclePool.m_getPool()) {
            if (!vehicle.active) continue;
            vehicle.addTo(renderer, map, activePlayer);
            vehicle.render(camera);
        }
    }

    /** where this player could get on (the server's rule): 0 drives, 1 and up on the deck, -1 nowhere */
    placeFor(vehicle: Vehicle, player: Player) {
        if (vehicle.dead) return -1;
        const team = (id: number) => this.playerBarn?.getPlayerInfo(id).teamId;
        const aboard = [vehicle.driverId, ...vehicle.deckIds].filter((id) => id !== 0);
        if (aboard.some((id) => team(id) !== team(player.__id))) return -1;
        if (!vehicle.driverId) return 0;
        const free = vehicle.deckIds.indexOf(0);
        return free < vehicle.def.deck.length ? free + 1 || -1 : -1;
    }

    /** what this player would hop on with F */
    rideableBy(player: Player): Vehicle | null {
        if (player.vehicle || player.layer !== 0 || player.m_netData.m_downed || player.m_netData.m_dead) return null;
        let best: Vehicle | null = null;
        let bestDist = player.m_rad + VEHICLE_REACH_TO_RIDE;
        for (const vehicle of this.vehiclePool.m_getPool()) {
            if (!vehicle.active || this.placeFor(vehicle, player) < 0) continue;
            const dist = vehicle.distanceTo(player.m_pos);
            if (dist < bestDist) {
                best = vehicle;
                bestDist = dist;
            }
        }
        return best;
    }
}
