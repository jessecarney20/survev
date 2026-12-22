import * as PIXI from "pixi.js-legacy";
import type { ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { HuskyConfig, HuskyLooks, HuskyMood, huskySeat, HuskyVoice } from "../../../shared/utils/husky.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import { device } from "../device.ts";
import type { Ctx } from "../game.ts";
import type { Map } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { HUSKY_FRAMES, HUSKY_PPU, HUSKY_SHEET, HUSKY_SIZE, type HuskyPose } from "./huskySheet.ts";
import { AbstractObject, Pool } from "./objectPool.ts";
import type { ParticleBarn } from "./particles.ts";
import { depthOnStairs, type Player, type PlayerBarn } from "./player.ts";
import type { Outline } from "./snowcat.ts";
import { type Vehicle, type VehicleBarn, Z_IN_THE_AIR } from "./vehicle.ts";
import { PPU } from "./vehicleArt.ts";

//
// Prismfall's huskies as you see and hear them; what goes on in their heads is on the
// server (server/src/game/objects/husky.ts). Every pose was modelled and photographed from
// sixteen sides (client/art/prismfall3d/husky.py), all on one sheet. When yours barks at
// somebody, paw prints run out from it to where they are: red and many when they are close.
//

const HEADINGS = 16;
const STEP = (Math.PI * 2) / HEADINGS;
/** under the people who stand in it, and with them on a sled */
const Z_ORDER = 17;
/** over everything on the ground: for its owner's team only */
const Z_TRAIL = 40000;

/** a big one */
const BUILD = 1.14;
/** seconds a bark opens its mouth */
const MOUTH = 0.13;
/** the paw prints toward somebody it smells: how many for each of HuskyConfig.scents, and in which colour */
const TRAIL = [
    { paws: 6, color: 0xff3b30 },
    { paws: 5, color: 0xff7a1f },
    { paws: 4, color: 0xffb81f },
    { paws: 3, color: 0xffe07a },
];
const TRAIL_TIME = 3;
/** your own dog is only offered to be petted this long after the last time, standing still */
const PET_AGAIN = 25;
const PET_STILL = 1.3;

let sheet: PIXI.BaseTexture | null = null;
const pictures: Partial<Record<HuskyPose, PIXI.Texture[][]>> = {};

function loadSheet() {
    if (!sheet) {
        const small = perfMode.enabled || device.mobile;
        const { url, low } = HUSKY_SHEET;
        sheet = PIXI.BaseTexture.from(small ? low : url, { resolution: small ? 0.5 : 1 });
    }
    return sheet.valid;
}

/** a pose from every side, or null while the sheet is still on its way */
function getPose(pose: HuskyPose) {
    if (!loadSheet()) return null;
    return (pictures[pose] ??= HUSKY_FRAMES[pose].map((line) =>
        Array.from({ length: HEADINGS }, (_, k) => {
            const [x, y, w, h, left, top] = line.slice(k * 6, k * 6 + 6);
            return new PIXI.Texture(
                sheet!,
                new PIXI.Rectangle(x, y, w, h),
                new PIXI.Rectangle(0, 0, HUSKY_SIZE, HUSKY_SIZE),
                new PIXI.Rectangle(left, top, w, h),
            );
        })
    ));
}

const bubbles: Record<string, PIXI.Texture> = {};
/** the sign over its head: "!" in a drop that points down at it */
function getBubble(top: string, bottom: string) {
    return (bubbles[top] ??= (() => {
        const canvas = document.createElement("canvas");
        canvas.width = 96;
        canvas.height = 112;
        const g = canvas.getContext("2d")!;
        const drop = () => {
            g.beginPath();
            g.arc(48, 44, 34, Math.PI * 0.75, Math.PI * 0.25);
            g.lineTo(48, 98);
            g.closePath();
        };
        g.lineJoin = "round";
        g.shadowColor = "rgba(20,30,52,0.55)";
        g.shadowBlur = 6;
        g.shadowOffsetX = 2;
        g.shadowOffsetY = 3;
        drop();
        g.lineWidth = 12;
        g.strokeStyle = "#fff";
        g.stroke();
        g.shadowColor = "transparent";
        const fill = g.createLinearGradient(0, 10, 0, 92);
        fill.addColorStop(0, top);
        fill.addColorStop(1, bottom);
        g.fillStyle = fill;
        g.fill();
        g.fillStyle = "#fff";
        g.beginPath();
        g.moveTo(41, 21);
        g.lineTo(55, 21);
        g.lineTo(52, 50);
        g.lineTo(44, 50);
        g.fill();
        g.beginPath();
        g.arc(48, 60, 5.4, 0, Math.PI * 2);
        g.fill();
        return PIXI.Texture.from(canvas);
    })());
}

function sprite() {
    const s = new PIXI.Sprite();
    s.anchor.set(0.5, 0.5);
    s.scale.set(PPU / HUSKY_PPU, PPU / HUSKY_PPU);
    return s;
}

/** what a dog needs to know of the match each frame */
interface Around {
    camera: Camera;
    map: Map;
    vehicleBarn: VehicleBarn;
    playerBarn: PlayerBarn;
    particleBarn: ParticleBarn;
    audioManager: AudioManager;
    activeId: number;
}

export class Husky implements AbstractObject {
    __id!: number;
    __type!: ObjectType.Husky;
    active!: boolean;

    readonly build = BUILD;
    look = 0;
    layer = 0;
    mood = HuskyMood.Sleep;
    /** the player it goes with, or 0 */
    ownerId = 0;
    private rideId = 0;
    private ride: Vehicle | null = null;
    private voiceSeq = 0;
    /** said since the last frame */
    private said: HuskyVoice[] = [];
    private scent: { angle: number; far: number } | null = null;
    private whine = false;

    private pos = v2.create(0, 0);
    private posOld = v2.create(0, 0);
    private heading = 0;
    private headingOld = 0;
    private interpTicker = 0;
    visualPos = v2.create(0, 0);
    private visualHeading = 0;
    private isNew = true;

    private time = 0;
    private speed = 0;
    /** pictures into its gallop, by the way it went */
    private stride = 0;
    /** 0 on the ground to 1 high in the air */
    private air = 0;
    private wag = 0;
    /** seconds its mouth stays open, and how far it was thrown back by the bark */
    private mouth = 0;
    private kick = 0;
    /** since it was petted, dug, spoke up */
    lovedAgo = Infinity;
    private friendAgo = Infinity;
    private bubble = { t: Infinity, sign: "" };
    private trail = { t: Infinity, from: v2.create(0, 0), angle: 0, far: 0 };
    /** is it on the team of whoever one watches? */
    private ours = false;
    /** how clearly one reads its name */
    private near = 0;
    /** its name is written below it (1) or above (-1), where nobody stands */
    private nameSide = 1;

    // what it leaves behind
    private pawDist = 0;
    private pawSide = 1;
    private rippleDist = 0;
    private digTicker = 0;
    private breathTicker = 1;
    private snoreTicker = 1;

    // the picture
    private pose: HuskyPose = "sleep";
    private side = 0;
    private fade = 0;
    container = new PIXI.Container();
    private shadow = sprite();
    private body = sprite();
    /** the pose before, for as long as the new one fades in */
    private last = sprite();
    private sign = new PIXI.Sprite();
    private name = new PIXI.Text("", {
        fontFamily: "Arial",
        fontWeight: "bold",
        fontSize: device.pixelRatio > 1 ? 30 : 22,
        align: "center",
        fill: "#ffffff",
        stroke: "#24344f",
        strokeThickness: 4,
        lineJoin: "round",
    });
    private paws = new PIXI.Container();

    constructor() {
        this.shadow.tint = 0x24365c;
        this.container.addChild(this.shadow, this.body, this.last, this.name);
        this.sign.anchor.set(0.5, 0.95);
        this.name.anchor.set(0.5, 0.5);
        this.name.scale.set(0.5, 0.5);
        this.container.visible =
            this.sign.visible =
            this.paws.visible =
            this.name.visible =
                false;
    }

    m_init() {
        this.isNew = true;
        this.ride = null;
        this.said = [];
        this.whine = false;
        this.scent = null;
        this.speed = 0;
        this.air = 0;
        this.mouth = 0;
        this.kick = 0;
        this.lovedAgo = this.friendAgo = Infinity;
        this.bubble.t = this.trail.t = Infinity;
        this.fade = 0;
        this.time = Math.random() * 10;
    }

    m_free() {
        this.container.visible = this.sign.visible = this.paws.visible = false;
    }

    m_updateData(data: ObjectData<ObjectType.Husky>, fullUpdate: boolean, isNew: boolean, _ctx: Ctx) {
        this.posOld = v2.copy(isNew ? data.pos : this.pos);
        this.headingOld = isNew ? data.heading : this.heading;
        this.interpTicker = 0;
        this.pos = v2.copy(data.pos);
        this.heading = data.heading;
        // it jumped there: down from a sled, or its owner was moved by the owner's menu
        if (v2.distance(this.posOld, this.pos) > 12) {
            this.posOld = v2.copy(this.pos);
            this.headingOld = this.heading;
        }
        if (isNew) {
            this.visualPos = v2.copy(data.pos);
            this.visualHeading = data.heading;
        }
        if (!fullUpdate) return;

        if (!isNew) {
            if (data.voiceSeq !== this.voiceSeq) this.said.push(data.voice);
            if (data.ownerId !== this.ownerId) {
                if (data.ownerId) this.friendAgo = 0;
                // whoever it went with fell
                else this.whine = true;
            }
        }
        this.look = data.look;
        this.layer = data.layer;
        this.mood = data.mood;
        this.ownerId = data.ownerId;
        this.rideId = data.rideId;
        this.voiceSeq = data.voiceSeq;
        this.scent = data.scent;
    }

    get dogName() {
        return HuskyLooks[this.look].name;
    }

    /** calm next to somebody, so that one could pet it */
    get calm() {
        return !this.ride && (this.mood === HuskyMood.Sit || this.mood === HuskyMood.Sleep);
    }

    update(dt: number, around: Around) {
        const { camera, map, vehicleBarn, particleBarn, audioManager, playerBarn, activeId } = around;
        this.time += dt;
        this.lovedAgo += dt;
        this.friendAgo += dt;

        // where it is: on its way, or sitting on somebody's sled
        let t = 1;
        if (camera.m_interpEnabled) {
            this.interpTicker += dt;
            t = math.clamp(this.interpTicker / camera.m_interpInterval, 0, 1);
        }
        const from = this.visualPos;
        this.visualPos = v2.lerp(t, this.posOld, this.pos);
        this.visualHeading = this.headingOld + math.angleDiff(this.headingOld, this.heading) * t;
        this.ride = this.rideId
            ? vehicleBarn.vehiclePool.m_getPool().find((v) => v.active && v.__id === this.rideId) ?? null
            : null;
        if (this.ride) {
            const seat = huskySeat(this.ride.def, this.ride.def.deck.map((_, i) => !!this.ride!.deckIds[i]));
            this.visualPos = this.ride.at(seat.pos.x, seat.pos.y);
            this.visualHeading = this.ride.visualHeading + seat.turn;
        }
        const moved = this.isNew || this.ride ? 0 : v2.distance(from, this.visualPos);
        this.speed = math.lerp(math.clamp(dt * 12, 0, 1), this.speed, moved / Math.max(dt, 0.001));
        // the faster, the longer its bounds
        this.stride += (moved / (2.6 + this.speed * 0.12)) * 8;
        const leaping = this.mood === HuskyMood.Leap;
        this.air = math.clamp(this.air + (leaping ? dt : -dt) * 5, 0, 1);
        const happy = this.lovedAgo < 2.2 || this.bubble.t < 2;
        this.wag += dt * (happy ? 17 : this.mood === HuskyMood.Sit ? 6.5 : 0);
        this.mouth -= dt;
        this.kick = Math.max(0, this.kick - dt * 6);
        this.fade = Math.max(0, this.fade - dt / 0.09);
        this.bubble.t += dt;
        this.trail.t += dt;

        const owner = this.ownerId || 0;
        const team = (id: number) => playerBarn.getPlayerInfo(id).teamId;
        this.ours = owner !== 0 && (owner === activeId || team(owner) === team(activeId));

        for (const voice of this.said.splice(0)) this.speak(voice, particleBarn, audioManager);
        if (this.whine) this.play(audioManager, "husky_whine_01", 0.8);
        this.whine = false;
        // (it may have come into sight in the middle of a bark)
        if (this.scent && this.trail.t > TRAIL_TIME + 1 && this.isNew) this.trail.t = 0;

        if (!perfMode.enabled) this.leaveMarks(dt, moved, map, particleBarn);
        this.dig(dt, particleBarn, audioManager);
        this.isNew = false;
    }

    private play(audioManager: AudioManager, name: string, volumeScale = 1, rangeMult = 1.6) {
        audioManager.playSound(name, {
            channel: "sfx",
            soundPos: this.visualPos,
            layer: this.layer,
            fallOff: 1,
            rangeMult,
            volumeScale,
        });
    }

    private speak(voice: HuskyVoice, particleBarn: ParticleBarn, audioManager: AudioManager) {
        const play = (name: string, volumeScale?: number, rangeMult?: number) =>
            this.play(audioManager, name, volumeScale, rangeMult);
        switch (voice) {
            case HuskyVoice.Alarm:
                this.mouth = MOUTH;
                this.kick = 1;
                play(`husky_bark_0${1 + Math.floor(Math.random() * 3)}`, 1, 2.1);
                if (this.bubble.t > 2 || this.bubble.sign !== "alarm") this.bubble = { t: 0, sign: "alarm" };
                if (this.scent && this.trail.t > TRAIL_TIME) {
                    this.trail = { t: 0, from: v2.copy(this.visualPos), ...this.scent };
                }
                break;
            case HuskyVoice.Found:
                this.bubble = { t: 0, sign: "found" };
                play("husky_yip_01", 0.8);
                break;
            case HuskyVoice.Hello:
                play("husky_yip_01", 0.55);
                break;
            case HuskyVoice.Love: {
                this.lovedAgo = 0;
                play("husky_yip_02", 0.7);
                play("husky_pant_01", 0.55);
                for (let i = 0; i < 6; i++) {
                    particleBarn.addParticle(
                        "dogHeart",
                        this.layer,
                        v2.add(this.visualPos, v2.create(util.random(-0.9, 0.9), util.random(-0.2, 0.9))),
                        v2.create(util.random(-1.4, 1.4), util.random(1.8, 3.8)),
                    );
                }
                break;
            }
            case HuskyVoice.Howl:
                play("husky_howl_01", 1, 2.6);
                break;
        }
    }

    /** forward and to the left of it */
    private at(forward: number, left = 0): Vec2 {
        const c = Math.cos(this.visualHeading);
        const s = Math.sin(this.visualHeading);
        return v2.create(
            this.visualPos.x + c * forward - s * left,
            this.visualPos.y + s * forward + c * left,
        );
    }

    /** paw prints, ripples, its breath in the cold and its snoring */
    private leaveMarks(dt: number, moved: number, map: Map, particleBarn: ParticleBarn) {
        const surface = map.getGroundSurface(this.visualPos, this.layer);
        const snowy = !!map.getMapDef().biome.snowFx;
        if (moved > 0 && this.air <= 0) {
            if (surface.type === "water") {
                this.rippleDist += moved;
                if (this.rippleDist > 1.7) {
                    this.rippleDist = 0;
                    const color = surface.data.rippleColor ?? 0xffffff;
                    particleBarn.addRippleParticle(this.at(0.2), this.layer, color);
                }
            } else if (snowy && surface.type === "grass" && this.layer === 0) {
                this.pawDist += moved;
                if (this.pawDist > 0.85) {
                    this.pawDist = 0;
                    this.pawSide *= -1;
                    particleBarn.addParticle(
                        "pawPrint",
                        0,
                        this.at(util.random(-0.15, 0.15), 0.3 * this.pawSide),
                        v2.create(0, 0),
                        1,
                        -this.visualHeading + util.random(-0.15, 0.15),
                    );
                }
                // at full speed snow flies off its paws
                if (this.speed > 14 && Math.random() < dt * 22) {
                    const back = v2.sub(this.at(-util.random(2, 5), util.random(-1.4, 1.4)), this.visualPos);
                    particleBarn.addParticle(Math.random() < 0.5 ? "dugLump" : "dugSnow", 0, this.at(-0.7), back);
                }
            }
        }
        if (!snowy) return;
        if (this.mood === HuskyMood.Sleep) {
            this.snoreTicker -= dt;
            if (this.snoreTicker <= 0) {
                this.snoreTicker = 1.9;
                particleBarn.addParticle(
                    "dogSnore",
                    this.layer,
                    v2.add(this.visualPos, v2.create(0.5, 0.7)),
                    v2.create(util.random(0.35, 0.65), util.random(0.7, 0.95)),
                );
            }
            return;
        }
        this.breathTicker -= dt * (this.speed > 6 ? 2.4 : 1);
        if (this.breathTicker <= 0) {
            this.breathTicker = util.random(0.8, 1.2);
            const nose = this.at(1.35);
            const out = v2.mul(v2.sub(nose, this.visualPos), util.random(0.7, 1.1));
            particleBarn.addParticle("dogBreath", this.layer, nose, out);
        }
    }

    /** snow out between its hind legs, and a hollow where it was */
    private dig(dt: number, particleBarn: ParticleBarn, audioManager: AudioManager) {
        if (this.mood !== HuskyMood.Dig) {
            this.digTicker = -1;
            return;
        }
        if (this.digTicker === -1) {
            // just started (or just came into sight)
            this.digTicker = 0;
            particleBarn.addParticle("dugHole", this.layer, this.at(1.15), v2.create(0, 0), 1, 0);
            audioManager.playSound("husky_dig_01", {
                channel: "sfx",
                soundPos: this.visualPos,
                layer: this.layer,
                fallOff: 1.5,
                volumeScale: 0.7,
            });
        }
        this.digTicker -= dt;
        if (this.digTicker > 0) return;
        this.digTicker = perfMode.enabled ? 0.12 : 0.028;
        const from = this.at(util.random(-0.4, 0.6), util.random(-0.35, 0.35));
        const out = v2.sub(this.at(-util.random(5, 11), util.random(-2.6, 2.6)), this.visualPos);
        particleBarn.addParticle(Math.random() < 0.55 ? "dugLump" : "dugSnow", this.layer, from, out);
    }

    /** which picture shows what it does */
    private picture(): [HuskyPose, number] {
        // (a tail goes to the one side, the middle, the other side and back)
        const wag = [0, 1, 2, 1][Math.floor(this.wag) % 4];
        if (this.ride) return ["sit", wag];
        switch (this.mood) {
            case HuskyMood.Sleep:
                return ["sleep", 0];
            case HuskyMood.Sit:
                return ["sit", wag];
            case HuskyMood.Bark:
                return ["bark", this.mouth > 0 ? 1 : 0];
            case HuskyMood.Howl:
                return ["bark", 1];
            case HuskyMood.Dig:
                return ["dig", Math.floor(this.time * 11) % 2];
            case HuskyMood.Leap:
                // stretched out
                return ["run", 2];
            default:
                return this.speed > 0.7 ? ["run", Math.floor(this.stride) % 8] : ["bark", 0];
        }
    }

    render(camera: Camera) {
        const [pose, frame] = this.picture();
        const frames = getPose(pose);
        this.container.visible = !!frames;
        if (!frames) return;
        // sixteen sides, each lit from the top-left; the rest of the way it is turned (it sticks to a
        // side for a little longer than it is the nearest, or it would flicker between two)
        const turn = math.angleDiff(this.side * STEP, this.visualHeading) / STEP;
        if (Math.abs(turn) > 0.62) {
            this.side = ((Math.round(this.visualHeading / STEP) % HEADINGS) + HEADINGS) % HEADINGS;
        }
        const rest = -math.angleDiff(this.side * STEP, this.visualHeading);
        if (pose !== this.pose) {
            this.last.texture = this.body.texture;
            this.last.rotation = this.body.rotation;
            this.last.tint = this.body.tint;
            this.fade = 1;
            this.pose = pose;
        }
        const texture = frames[frame][this.side];
        this.body.texture = texture;
        this.body.rotation = rest;
        this.body.tint = HuskyLooks[this.look].tint;
        this.last.visible = this.fade > 0;
        this.last.alpha = this.fade;

        const lift = this.ride ? this.ride.lift : 1 + 0.32 * Math.sin((this.air * Math.PI) / 2);
        const recoil = this.kick * 0.14;
        const p = camera.m_pointToScreen(recoil ? this.at(-recoil) : this.visualPos);
        const scale = camera.m_pixels(1) * lift;
        this.container.position.set(p.x, p.y);
        this.container.scale.set(scale, scale);
        this.last.scale.set((PPU / HUSKY_PPU) * BUILD, (PPU / HUSKY_PPU) * BUILD);

        // asleep its flanks go up and down
        const asleep = pose === "sleep" ? 0.014 * Math.sin(this.time * 1.9) : 0;
        const size = (PPU / HUSKY_PPU) * BUILD * (1 + asleep);
        this.body.scale.set(size, size);
        this.shadow.scale.set(size, size);
        // its shadow, further away in the middle of a bound (on a sled the sled has one)
        this.shadow.visible = !this.ride && !perfMode.enabled;
        const bound = pose === "run" ? 0.12 * Math.max(0, Math.cos((frame / 8) * Math.PI * 2)) : 0;
        const high = (pose === "sleep" ? 0.12 : 0.2) + bound + this.air * 2.2;
        this.shadow.texture = texture;
        this.shadow.rotation = rest;
        this.shadow.alpha = 0.34 - this.air * 0.12;
        this.shadow.position.set(0.8 * high * PPU, 0.6 * high * PPU);

        this.renderName();
        this.renderSign(camera);
        this.renderTrail(camera);
    }

    /** whose name one reads: nobody's dog close by, and a new friend's */
    private renderName() {
        const fresh = this.ours && this.friendAgo < 5 ? math.clamp(5 - this.friendAgo, 0, 1) : 0;
        const alpha = Math.max(fresh, this.near);
        this.name.visible = alpha > 0;
        if (!this.name.visible) return;
        if (this.name.text !== this.dogName) this.name.text = this.dogName;
        this.name.alpha = alpha;
        this.name.position.set(0, 1.85 * PPU * this.nameSide);
    }

    private renderSign(camera: Camera) {
        const { t, sign } = this.bubble;
        this.sign.visible = t < 1.9;
        if (!this.sign.visible) return;
        this.sign.texture = sign === "alarm" ? getBubble("#ff6a55", "#d81f2e") : getBubble("#ffd95e", "#f09a12");
        // pops up, hops with every bark, fades
        const pop = t < 0.12 ? (t / 0.12) * 1.18 : 1 + 0.18 * Math.max(0, 1 - (t - 0.12) / 0.12);
        const p = camera.m_pointToScreen(v2.add(this.visualPos, v2.create(0, 1.5 + this.kick * 0.35)));
        const size = (camera.m_pixels(1) * PPU * 1.5) / 96;
        this.sign.position.set(p.x, p.y);
        this.sign.scale.set(size * pop, size * pop);
        this.sign.alpha = math.clamp((1.9 - t) / 0.3, 0, 1);
    }

    /** paw prints that run toward whoever it smells */
    private renderTrail(camera: Camera) {
        const { t, from, angle, far } = this.trail;
        this.paws.visible = this.ours && t < TRAIL_TIME;
        if (!this.paws.visible) return;
        const { paws, color } = TRAIL[far];
        const dir = v2.create(Math.cos(angle), Math.sin(angle));
        const side = v2.perp(dir);
        // each is its own dark edge and its colour
        while (this.paws.children.length < paws * 2) {
            const s = PIXI.Sprite.from("part-paw-01.img");
            s.anchor.set(0.5, 0.5);
            this.paws.addChild(s);
        }
        for (let i = 0; i < this.paws.children.length; i++) {
            const n = i >> 1;
            const s = this.paws.children[i] as PIXI.Sprite;
            const age = t - n * 0.09;
            s.visible = n < paws && age > 0;
            if (!s.visible) continue;
            const at = v2.add(v2.add(from, v2.mul(dir, 2.9 + n * 1.75)), v2.mul(side, n % 2 ? 0.42 : -0.42));
            const p = camera.m_pointToScreen(at);
            s.position.set(p.x, p.y);
            s.rotation = -angle;
            // they land one after the other, then a wave runs through them
            const land = 1 + 0.7 * Math.max(0, 1 - age / 0.14);
            const wave = 1 + 0.12 * Math.sin(this.time * 9 - n * 1.1);
            const size = ((camera.m_pixels(1) * PPU * 1.35) / 64) * land * wave;
            const edge = i % 2 === 0;
            s.scale.set(size * (edge ? 1.22 : 1), size * (edge ? 1.22 : 1));
            s.tint = edge ? 0x3a0d10 : color;
            s.alpha = math.clamp(age / 0.08, 0, 1) * math.clamp((TRAIL_TIME - t) / 0.6, 0, 1) * (edge ? 0.55 : 1);
        }
    }

    addTo(renderer: Renderer, map: Map, activePlayer: Player) {
        const { layer, zOrd } = depthOnStairs(this.visualPos, this.layer, activePlayer, map);
        const flying = this.air > 0 || (this.ride && this.ride.air > 0);
        // with the people on the sled, under them otherwise
        const z = flying ? Z_IN_THE_AIR + 1 : Z_ORDER + (this.ride ? 1 : 0) + zOrd;
        renderer.addPIXIObj(this.container, layer, z, this.__id);
        // for its own team it is over the roofs and treetops, for others only where they see the dog
        if (this.sign.visible) {
            if (this.ours) renderer.addPIXIObj(this.sign, 3, Z_TRAIL + 1, this.__id);
            else renderer.addPIXIObj(this.sign, layer, z + 5, this.__id);
        }
        if (this.paws.visible) renderer.addPIXIObj(this.paws, 3, Z_TRAIL, this.__id);
    }

    /** how clearly one reads the name of a dog that is nobody's, and where */
    see(activePlayer: Player, dt: number) {
        const dist = v2.distance(activePlayer.m_visualPos, this.visualPos);
        const free = !this.ownerId && !activePlayer.aloft && util.sameLayer(activePlayer.layer, this.layer);
        this.near = free ? math.clamp((13 - dist) / 2, 0, 1) : 0;
        const below = activePlayer.m_visualPos.y < this.visualPos.y + 0.6;
        const side = dist < 4.5 && below ? -1 : 1;
        this.nameSide = math.lerp(math.clamp(dt * 9, 0, 1), this.nameSide, side);
    }

    /** its shadow at sunset (sunShadows.ts) */
    outline(): Outline | null {
        if (this.ride || this.layer !== 0 || this.air > 0 || !this.container.visible) return null;
        const { texture, rotation } = this.body;
        return { texture, rotation, at: this.visualPos, from: 0, to: this.pose === "sleep" ? 0.5 : 0.95 };
    }
}

export class HuskyBarn {
    huskyPool = new Pool(Husky);
    /** one of them decided to come along with whoever plays here (game.ts) */
    onFriend: (name: string) => void = () => {};
    private friends = new Set<number>();
    private asked = false;
    /** how long whoever one watches has stood still */
    private still = 0;
    private stillAt = v2.create(0, 0);

    m_free() {
        for (const husky of this.huskyPool.m_getPool()) husky.m_free();
    }

    /** after the vehicles: it may sit on one */
    m_update(
        dt: number,
        activeId: number,
        camera: Camera,
        map: Map,
        vehicleBarn: VehicleBarn,
        playerBarn: PlayerBarn,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
    ) {
        if (!this.asked && map.mapLoaded && map.getMapDef().biome.snowFx) {
            // the pictures come while one is still in the sleigh
            this.asked = true;
            loadSheet();
        }
        const active = playerBarn.getPlayerById(activeId);
        if (active) {
            const moved = v2.distance(active.m_pos, this.stillAt) > 0.3;
            if (moved) this.stillAt = v2.copy(active.m_pos);
            this.still = moved ? 0 : this.still + dt;
        }
        const around: Around = {
            camera,
            map,
            vehicleBarn,
            playerBarn,
            particleBarn,
            audioManager,
            activeId,
        };
        for (const husky of this.huskyPool.m_getPool()) {
            if (!husky.active) continue;
            husky.update(dt, around);
            if (active) husky.see(active, dt);
            // (once for each friendship)
            const mine = husky.ownerId === activeId;
            if (mine && !this.friends.has(husky.__id)) this.onFriend(husky.dogName);
            if (mine) this.friends.add(husky.__id);
            else this.friends.delete(husky.__id);
        }
    }

    m_render(camera: Camera, renderer: Renderer, map: Map, activePlayer: Player) {
        for (const husky of this.huskyPool.m_getPool()) {
            if (!husky.active) continue;
            husky.render(camera);
            husky.addTo(renderer, map, activePlayer);
        }
    }

    /** the one this player could pet from where they stand (the server's rule, husky.ts there) */
    pettableBy(player: Player, playerBarn: PlayerBarn): Husky | null {
        const { m_downed, m_dead } = player.m_netData;
        if (m_downed || m_dead || player.vehicle || player.aloft) return null;
        const team = (id: number) => playerBarn.getPlayerInfo(id).teamId;
        let best: Husky | null = null;
        let bestDist = player.m_rad + HuskyConfig.reach;
        for (const husky of this.huskyPool.m_getPool()) {
            if (!husky.active || !husky.calm || !util.sameLayer(husky.layer, player.layer)) continue;
            if (husky.ownerId) {
                if (team(husky.ownerId) !== team(player.__id)) continue;
                // a friend already: not at every stop, or the sign would never go away
                if (this.still < PET_STILL || husky.lovedAgo < PET_AGAIN) continue;
            }
            const dist = v2.distance(husky.visualPos, player.m_pos);
            if (dist < bestDist) {
                best = husky;
                bestDist = dist;
            }
        }
        return best;
    }
}
