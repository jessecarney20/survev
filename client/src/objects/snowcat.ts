import * as PIXI from "pixi.js-legacy";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import { lights } from "../daylight.ts";
import { perfMode } from "../perfMode.ts";
import type { ParticleBarn } from "./particles.ts";
import type { Vehicle } from "./vehicle.ts";
import { ART_SCALE, lamp, MachineLoops, PPU, showHeading, sprite } from "./vehicleArt.ts";

//
// The Snowcat as you see and hear it: what vehicle.ts leaves out because the snowmobiles
// have nothing like it. The machine and its turret are sixteen pictures each. The bars of
// the belts are pictures of their own, so each belt runs at its own speed, one of them
// backwards when it turns round where it stands. Whoever stands on the deck is drawn
// between the machine and the turret, the driver over both (player.ts). Art:
// client/art/prismfall3d/snowcat.py; all numbers in world units, the nose toward +x.
//

const TURRET = "prismfall3d-cat-turret";
/** the strip of belt that shows on each side, and its bars */
const BELT = { y: 2.52, from: -4.2, to: 3.85, gap: 0.575, wide: 0.86 };
const BARS = Math.floor((BELT.to - BELT.from) / BELT.gap);
/** the middle of the belts, for how fast each one runs in a turn */
const TRACK = 2.2;
const PLOUGH = { x: 5.35, half: 3.1 };
const STACKS = [{ x: -1.36, y: 1.62 }, { x: -1.36, y: -1.62 }];
const BEACONS = [{ x: -0.72, y: 1.72 }, { x: -0.72, y: -1.72 }];
const HEADLIGHTS = [{ x: 4.06, y: 1.42 }, { x: 4.06, y: -1.42 }];
const ROOF_LAMPS = [-1.3, -0.65, 0, 0.65, 1.3].map((y) => ({ x: 2.86, y }));
const TAIL_LIGHTS = [{ x: -4.5, y: 1.55 }, { x: -4.5, y: -1.55 }];
/** the glowing coil round the barrel: how far in front of the pivot */
const COIL = 1.85;
/** how far a shot throws the barrel back */
const RECOIL = 0.55;
/** the next ball rolls in this long before the cannon is loaded */
const LOAD_SOUND = 0.45;

export interface CatWorld {
    camera: Camera;
    particleBarn: ParticleBarn;
    audioManager: AudioManager;
    /** what it stands on throws up snow */
    soft: boolean;
    riding: boolean;
    /** the one playing here is aboard */
    mine: boolean;
}

export class SnowcatLook {
    /** under the people on the deck */
    readonly base = new PIXI.Container();
    /** and over them */
    readonly top = new PIXI.Container();
    private shadow = sprite();
    private bodyA = sprite();
    private bodyB = sprite();
    private bars: PIXI.Sprite[] = [];
    private headlights = HEADLIGHTS.map(() => lamp(0xffe9b0, 0.6));
    private roofLamps = ROOF_LAMPS.map(() => lamp(0xfff4d8, 0.34));
    private tailLights = TAIL_LIGHTS.map(() => lamp(0xff3a2a, 0.42));
    private beacons = BEACONS.map(() => lamp(0xffa020, 0.6));
    private turretShadow = sprite();
    private turretA = sprite();
    private turretB = sprite();
    private coil = lamp(0x6fe6ff, 0.8);

    /** each belt: how fast it runs, how far it has, and how much snow it still has to throw */
    private belts = [{ speed: 0, run: 0, throw: 0 }, { speed: 0, run: 0, throw: 0 }];
    private ploughed = 0;
    private exhaustTicker = 0;
    private time = 0;
    private speedOld = 0;
    private effort = 0;
    private turretOld = 0;
    private turretSpeed = 0;
    private recoil = 0;
    private loops = new MachineLoops();
    private started = false;
    /** 0 off to 1 running */
    private power = 0;
    private rate = 0.7;

    constructor() {
        for (let i = 0; i < BARS * 2; i++) this.bars.push(sprite());
        this.base.addChild(
            this.shadow,
            this.bodyA,
            this.bodyB,
            ...this.bars,
            ...this.headlights,
            ...this.roofLamps,
            ...this.tailLights,
            ...this.beacons,
        );
        this.top.addChild(this.turretShadow, this.turretA, this.turretB, this.coil);
        this.top.visible = false;
    }

    /** `running`: it was already going when it came into view */
    reset(running: boolean, turret: number) {
        this.loops.stop();
        this.started = running;
        this.power = running ? 1 : 0;
        this.rate = 0.7;
        this.recoil = 0;
        this.effort = 0;
        this.speedOld = 0;
        this.turretOld = turret;
        this.turretSpeed = 0;
        for (const belt of this.belts) belt.speed = belt.throw = 0;
        this.ploughed = 0;
    }

    silence() {
        this.loops.stop();
        this.power = 0;
        this.top.visible = false;
    }

    /** how far back along the barrel everything on the turret is right now */
    get kick() {
        return this.recoil * RECOIL;
    }

    update(dt: number, v: Vehicle, world: CatWorld) {
        this.time += dt;
        const { visualHeading: h } = v;
        const dir = v2.create(Math.cos(h), Math.sin(h));
        const left = v2.perp(dir);
        const ahead = v2.dot(v.vel, dir);
        const { soft, riding, particleBarn } = world;

        this.recoil *= Math.exp(-dt * 7.5);
        if (this.recoil < 0.01) this.recoil = 0;
        if (v.fired) this.fire(v, world);
        if (v.reload > LOAD_SOUND && v.reload - dt <= LOAD_SOUND && !v.dead) {
            world.audioManager.playSound("cat_load_01", {
                channel: "sfx",
                soundPos: v.visualPos,
                layer: 0,
                fallOff: 1,
                volumeScale: world.mine ? 0.8 : 0.4,
            });
        }
        const turned = math.angleDiff(this.turretOld, v.visualTurret);
        this.turretOld = v.visualTurret;
        this.turretSpeed = math.lerp(1 - Math.exp(-dt * 12), this.turretSpeed, Math.abs(turned) / Math.max(dt, 0.001));

        // pulling away, climbing back to speed, or dragging itself round: it works harder
        const pull = math.clamp((ahead - this.speedOld) / Math.max(dt, 0.001) / 14, 0, 1);
        this.speedOld = ahead;
        const speedT = math.clamp(Math.abs(ahead) / v.def.topSpeed, 0, 1);
        const effort = riding ? math.clamp(pull * 0.8 + speedT * 0.45 + Math.abs(v.turnVel) * 0.35, 0, 1) : 0;
        this.effort = math.lerp(1 - Math.exp(-dt * 5), this.effort, effort);

        for (let side = 0; side < 2; side++) {
            const belt = this.belts[side];
            const y = side ? -TRACK : TRACK;
            belt.speed = v.dead ? 0 : ahead - v.turnVel * y;
            belt.run = (belt.run + belt.speed * dt) % BELT.gap;
            if (!soft || perfMode.enabled || Math.abs(belt.speed) < 1.2) continue;
            // off the end that comes up out of the snow
            belt.throw += Math.abs(belt.speed) * dt;
            while (belt.throw > 0.75) {
                belt.throw -= 0.75;
                const back = belt.speed > 0;
                const from = v.at(back ? -4.35 : 4, y + util.random(-0.5, 0.5));
                const out = v2.mul(dir, back ? -1 : 1);
                particleBarn.addParticle(
                    "sledSpray",
                    0,
                    from,
                    v2.add(v2.mul(out, util.random(0.5, 4)), v2.mul(v2.randomUnit(), util.random(0.4, 1.6))),
                    0.8 + 0.4 * speedT,
                );
                particleBarn.addParticle(
                    "sledClod",
                    0,
                    from,
                    v2.add(v2.mul(out, util.random(2.5, 8.5)), v2.mul(left, util.random(-2.5, 2.5))),
                    1.25,
                );
            }
        }

        // the wave in front of the plough, rolling off to both sides
        if (soft && ahead > 1.5 && !perfMode.enabled && !v.dead) {
            this.ploughed += ahead * dt;
            while (this.ploughed > 0.42) {
                this.ploughed -= 0.42;
                const y = util.random(-PLOUGH.half, PLOUGH.half);
                const off = y / PLOUGH.half;
                const from = v.at(PLOUGH.x - 0.35 * off * off + util.random(-0.1, 0.4), y);
                const aside = v2.mul(left, off * util.random(1.5, 5.5) * (0.4 + speedT));
                particleBarn.addParticle(
                    "catWave",
                    0,
                    from,
                    v2.add(v2.mul(dir, ahead * util.random(0.85, 1.25)), aside),
                    0.8 + 0.75 * speedT,
                );
                if (Math.random() < 0.6) {
                    particleBarn.addParticle(
                        "snowLump",
                        0,
                        from,
                        v2.add(v2.mul(dir, ahead * util.random(1.1, 1.9)), v2.mul(aside, 1.7)),
                        util.random(0.35, 0.7),
                    );
                }
            }
        }

        // two stacks, and black smoke when it pulls
        if (riding) {
            this.exhaustTicker -= dt;
            if (this.exhaustTicker <= 0) {
                this.exhaustTicker = math.lerp(this.effort, 0.17, 0.05) * (perfMode.enabled ? 4 : 1);
                for (const stack of STACKS) {
                    particleBarn.addParticle(
                        "catExhaust",
                        0,
                        v.at(stack.x, stack.y),
                        v2.add(v2.mul(v.vel, 0.3), v2.create(util.random(0.3, 1.5), util.random(0.7, 1.9))),
                        0.75 + 0.85 * this.effort,
                    );
                }
            }
        }

        this.sound(dt, v, world, speedT);
    }

    /** the cannon goes off */
    private fire(v: Vehicle, { camera, particleBarn, audioManager, mine }: CatWorld) {
        const gun = v.def.turret!;
        const dir = v2.create(Math.cos(v.visualTurret), Math.sin(v.visualTurret));
        const side = v2.perp(dir);
        const muzzle = v2.add(v.at(gun.x, 0), v2.mul(dir, gun.muzzle));
        this.recoil = 1;
        audioManager.playSound("cat_fire_01", {
            channel: "sfx",
            soundPos: muzzle,
            layer: 0,
            fallOff: 1,
            rangeMult: 1.6,
            volumeScale: mine ? 0.9 : 1,
        });
        lights.flash(muzzle, 0, 15, 0xbfeaff, 0.95, 0.16);
        camera.m_addShake(muzzle, mine ? 1.1 : 0.5);
        if (mine) camera.m_addKick(dir, 0.5);
        const few = perfMode.enabled ? 4 : 1;
        const spread = (type: string, count: number, slow: number, fast: number, wide: number, scale: number) => {
            for (let i = 0; i < count / few; i++) {
                const out = v2.add(
                    v2.mul(dir, util.random(slow, fast)),
                    v2.mul(side, util.random(-wide, wide)),
                );
                particleBarn.addParticle(
                    type,
                    0,
                    v2.add(muzzle, v2.mul(side, util.random(-0.35, 0.35))),
                    v2.add(out, v2.mul(v.vel, 0.4)),
                    scale,
                );
            }
        };
        spread("catBlast", 13, 4, 24, 5, 1);
        spread("snowLump", 12, 9, 28, 9, 0.6);
        // what the blow shakes off the machine
        for (let i = 0; i < 8 / few; i++) {
            const around = v2.randomUnit(util.random(1.5, 3));
            particleBarn.addParticle("sledSpray", 0, v2.add(v.visualPos, around), v2.mul(around, 1.1), 0.7);
        }
    }

    private sound(dt: number, v: Vehicle, { audioManager, riding, mine }: CatWorld, speedT: number) {
        if (riding && !this.started) {
            audioManager.playSound("cat_start_01", {
                channel: "sfx",
                soundPos: v.visualPos,
                layer: 0,
                fallOff: 1,
                volumeScale: mine ? 0.8 : 1,
            });
        }
        this.started = riding;
        // (the starter first, then the engine)
        this.power = math.clamp(this.power + (riding ? dt / 1.1 : -dt / 0.8), 0, 1);
        if (this.power <= 0) {
            this.loops.stop();
            return;
        }
        const rate = (0.74 + 0.4 * speedT + 0.34 * this.effort) * (0.6 + 0.4 * this.power);
        this.rate = math.lerp(math.clamp(dt * 5, 0, 1), this.rate, rate);
        const run = Math.max(Math.abs(this.belts[0].speed), Math.abs(this.belts[1].speed)) / v.def.topSpeed;
        const loud = this.power * (mine ? 0.6 : 0.85);
        const swing = math.clamp((this.turretSpeed - 0.25) / 1.6, 0, 1);
        this.loops.update(dt, audioManager, v.visualPos, [
            { name: "cat_engine_01", volume: loud * (0.5 + 0.5 * this.effort), rate: this.rate },
            {
                name: "cat_tread_01",
                volume: loud * math.clamp(run * 2.2, 0, 1) * 0.85,
                rate: math.clamp(0.45 + 0.85 * run, 0.45, 1.5),
            },
            { name: "cat_turret_01", volume: loud * swing * 0.55, rate: 0.8 + 0.35 * swing },
        ], 1.9);
    }

    render(v: Vehicle, camera: Camera) {
        const h = v.visualHeading;
        const cos = Math.cos(h);
        const sin = Math.sin(h);
        const put = (s: PIXI.Sprite, x: number, y: number) => {
            s.position.set((cos * x - sin * y) * PPU, -(sin * x + cos * y) * PPU);
        };
        const whole = !v.dead;
        this.top.visible = whole;
        for (const part of this.base.children) part.visible = whole;
        this.bodyA.visible = true;
        if (!whole) {
            this.bodyA.texture = PIXI.Texture.from("prismfall3d-cat-wreck.img");
            this.bodyA.rotation = -h;
            this.bodyA.tint = 0xffffff;
            return;
        }

        // it stands high: its shadow reaches out well past it, down and to the right
        this.shadow.texture = PIXI.Texture.from("prismfall3d-cat-shadow.img");
        this.shadow.position.set(0.6 * PPU, 0.46 * PPU);
        this.shadow.rotation = -h;

        const tint = v.soot;
        showHeading(this.bodyA, this.bodyB, v.def.frames, h);
        this.bodyA.tint = this.bodyB.tint = tint;

        const length = BARS * BELT.gap;
        const texture = PIXI.Texture.from("prismfall3d-cat-cleat.img");
        for (let i = 0; i < this.bars.length; i++) {
            const bar = this.bars[i];
            const side = i < BARS ? 0 : 1;
            const along = ((i % BARS) * BELT.gap + this.belts[side].run + BELT.gap) % length;
            // they come up over one end and go down over the other
            const edge = math.clamp(Math.min(along, length - along) / 0.35, 0.1, 1);
            put(bar, BELT.from + along, side ? -BELT.y : BELT.y);
            bar.texture = texture;
            bar.rotation = -h;
            bar.scale.set(ART_SCALE * edge, ART_SCALE * BELT.wide);
            bar.tint = util.lerpColor(edge, 0x4a4f58, tint);
        }

        const on = v.driverId !== 0;
        // by day a lit lamp is only a glint
        const needed = math.lerp(lights.dusk, 0.34, 1);
        const all: Array<[PIXI.Sprite[], Array<{ x: number; y: number }>, number]> = [
            [this.headlights, HEADLIGHTS, 0.85],
            [this.roofLamps, ROOF_LAMPS, 0.7],
            [this.tailLights, TAIL_LIGHTS, 0.6],
        ];
        for (const [lamps, places, alpha] of all) {
            for (let i = 0; i < lamps.length; i++) {
                lamps[i].visible = on;
                lamps[i].alpha = alpha * needed;
                put(lamps[i], places[i].x, places[i].y);
            }
        }
        // the beacons go round, one after the other
        for (let i = 0; i < 2; i++) {
            const beacon = this.beacons[i];
            beacon.visible = on;
            beacon.alpha = this.blink(i) * math.lerp(lights.dusk, 0.7, 1);
            put(beacon, BEACONS[i].x, BEACONS[i].y);
        }

        // the turret on its ring
        const gun = v.def.turret!;
        const t = v.visualTurret;
        const back = this.kick;
        const x = cos * gun.x - Math.cos(t) * back;
        const y = sin * gun.x - Math.sin(t) * back;
        const p = camera.m_pointToScreen(v2.add(v.visualPos, v.shaking));
        const scale = camera.m_pixels(1);
        this.top.position.set(p.x, p.y);
        this.top.scale.set(scale, scale);
        this.turretShadow.texture = PIXI.Texture.from("prismfall3d-cat-turret-shadow.img");
        this.turretShadow.position.set((x + 0.42) * PPU, -(y - 0.32) * PPU);
        this.turretShadow.rotation = -t;
        showHeading(this.turretA, this.turretB, TURRET, t);
        for (const part of [this.turretA, this.turretB]) {
            part.position.set(x * PPU, -y * PPU);
            part.tint = tint;
        }
        // its coil glows brighter the nearer it is to being loaded
        const loaded = 1 - math.clamp(v.reload / gun.reload, 0, 1);
        this.coil.visible = on;
        this.coil.alpha = 0.12 + 0.5 * loaded * loaded + (loaded >= 1 ? 0.1 * Math.sin(this.time * 5) : 0);
        this.coil.position.set((x + Math.cos(t) * COIL) * PPU, -(y + Math.sin(t) * COIL) * PPU);
    }

    /** how bright a beacon is right now */
    blink(which: number) {
        return Math.max(0, Math.sin(this.time * 7 + which * Math.PI)) ** 2;
    }

    /** its outlines from the ground up, for the shadow at sunset (sunShadows.ts) */
    outlines(v: Vehicle): Outline[] {
        const turret = this.turretA.position;
        return [
            { texture: this.bodyA.texture, rotation: this.bodyA.rotation, at: v.visualPos, from: 0, to: 2 },
            {
                texture: this.turretA.texture,
                rotation: this.turretA.rotation,
                at: v2.create(v.visualPos.x + turret.x / PPU, v.visualPos.y - turret.y / PPU),
                from: 2,
                to: 3,
            },
        ];
    }
}

export interface Outline {
    texture: PIXI.Texture;
    rotation: number;
    at: Vec2;
    /** from how high up to how high up, in units */
    from: number;
    to: number;
}
