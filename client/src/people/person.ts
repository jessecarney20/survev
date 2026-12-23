import * as PIXI from "pixi.js-legacy";
import type { GunDef } from "../../../shared/defs/gameObjects/gunDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { Anim } from "../../../shared/gameConfig.ts";
import { math } from "../../../shared/utils/math.ts";
import { DropState } from "../../../shared/utils/sleighDrop.ts";
import { util } from "../../../shared/utils/util.ts";
import type { Player } from "../objects/player.ts";
import type { Avatar } from "./avatar.ts";
import type { FigureRow, Wear } from "./meshes.ts";
import { type CardModel, DAYLIGHT, type Rect, type Sitter } from "./painter.ts";
import { HAND_Z, Mode, newStance, tipped } from "./pose.ts";
import { TILT } from "./shaders.ts";

//
// One player as a figure: how they stand, walk, hold and hang on, worked out each frame from
// what the game knows (where they are, where they look, where their hands are).
//

/** pixels of the flat plan for one unit */
export const PLAN = 16;
/** someone runs about this fast, in units a second */
const RUN = 12;
/** the sun throws the shadow of a point this far to the right and down, for every unit it is up */
const SHADOW_SLANT = 0.637;
/** what is round the middle of a hand: a glove, a cuff, the end of a sleeve */
const HAND_ROOM = 0.52;
/** how far two steps go */
const PACE = 4.4;
/** in the Loadout people stand in front of you: tipped back this far, so that you see all of them */
export const PORTRAIT = 0.62;
/** up to the highest hat, when they do */
const PORTRAIT_TOP = 3.1;

const wrap = (a: number) => a - Math.PI * 2 * Math.round(a / (Math.PI * 2));
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);

/** where hands go on a real gun, against where the flat plan has them: ahead, left */
function gripOn(def: GunDef): { l: [number, number]; r: [number, number] } {
    if (def.isDual) return { l: [0, 0], r: [0, 0] };
    if (def.pistol) return { l: [-0.07, 0.2], r: [0.02, 0.08] };
    return { l: [-0.03, 0.31], r: [0.03, 0.06] };
}

const rect = (): Rect => ({ x: 0, y: 0, w: 0, h: 0 });

export class Person {
    /** drawn as a figure, instead of as flat pictures */
    shown = false;
    /** under the weapon, over it, and on the ground */
    readonly under = new PIXI.Sprite(PIXI.Texture.EMPTY);
    readonly over = new PIXI.Sprite(PIXI.Texture.EMPTY);
    readonly shadow = new PIXI.Sprite(PIXI.Texture.EMPTY);
    readonly stance = newStance();
    /** they pose for you, upright, on the start screen and in the Loadout */
    avatar: Avatar | undefined;
    model: CardModel | null = null;
    figure: FigureRow | null = null;
    /** what they wear, and the same as text: a new model only when it changes */
    wears: Wear[] = [];
    outfit = "";
    /** in which frame they put it on (people.ts) */
    wornSince = 0;
    /** a helmet hides their hair */
    covered = false;
    /** dressed from these models (people.ts) */
    version = -1;
    /** how cold they are (objects/coldLook.ts) */
    chill = 0;
    /** how far body, clothes and pack reach: from the middle, up on the screen, with their shadow */
    readonly span = [1.45, 1.8, 2.4];
    /** what has to be on their picture, and on the one of their shadow: left, bottom, right, top, in units */
    readonly box = [0, 0, 0, 0];
    readonly shadowBox = [0, 0, 0, 0];

    private lastX = 0;
    private lastY = 0;
    private speedX = 0;
    private speedY = 0;
    private hipsAt = 0;
    private turning = false;
    private fresh = true;
    private blinkIn = util.random(1, 5);
    private lastHeading = 0;
    private spin = 0;
    private level = HAND_Z;
    /** how much of the shadow on the ground there is */
    private grounded = 0;
    private readonly trail = [0, 0, 0, 0, 0, 0];
    private readonly at = [0, 0];

    readonly sitter: Sitter = {
        model: null as unknown as CardModel,
        row: 0,
        scale: 1,
        size: 1,
        w: 1,
        h: 1,
        x: 0,
        y: 0,
        shadowW: 1,
        shadowH: 1,
        shadowX: 0,
        shadowY: 0,
        level: HAND_Z,
        noLegs: false,
        shadow: 0,
        shadowDark: 0,
        water: [0, 0, 0, -1],
        cold: [0, 0, 0, 0],
        light: DAYLIGHT,
        line: 1,
        close: false,
        underAt: rect(),
        overAt: rect(),
        shadowAt: rect(),
    };

    constructor() {
        this.stance.time = util.random(0, 100);
        this.hide();
    }

    hide() {
        this.under.visible = this.over.visible = this.shadow.visible = false;
    }

    /** a new player in this place: nothing of the one before is left */
    reset() {
        this.fresh = true;
        this.shown = false;
        this.outfit = "";
        this.model = null;
        this.chill = 0;
        this.hide();
    }

    private hand(container: PIXI.Container) {
        const { x, y } = container.position;
        const { x: px, y: py } = container.pivot;
        const c = Math.cos(container.rotation);
        const s = Math.sin(container.rotation);
        this.at[0] = (x - (px * c - py * s)) / PLAN;
        this.at[1] = -(y - (px * s + py * c)) / PLAN;
        return this.at;
    }

    /** After the player has been updated: their bones follow. */
    move(dt: number, player: Player) {
        const s = this.stance;
        const net = player.m_netData;
        const heading = -player.bodyContainer.rotation;
        const pos = player.m_visualPos;
        const far = Math.hypot(pos.x - this.lastX, pos.y - this.lastY) > 6;
        if (this.fresh || far) {
            this.lastX = pos.x;
            this.lastY = pos.y;
            this.speedX = this.speedY = 0;
            if (this.fresh) {
                this.hipsAt = this.lastHeading = heading;
                s.phase = util.random(0, 6);
            }
        }

        // ---- how they move
        const step = dt > 0 ? 1 / dt : 0;
        const k = ease(dt, 14);
        this.speedX += ((pos.x - this.lastX) * step - this.speedX) * k;
        this.speedY += ((pos.y - this.lastY) * step - this.speedY) * k;
        this.lastX = pos.x;
        this.lastY = pos.y;
        // (in the Loadout they are only moved to keep their feet in one place)
        if (player.isLoadoutAvatar) this.speedX = this.speedY = 0;
        const speed = Math.hypot(this.speedX, this.speedY);
        const c = Math.cos(heading);
        const sn = Math.sin(heading);
        const ahead = this.speedX * c + this.speedY * sn;
        const aside = -this.speedX * sn + this.speedY * c;

        const riding = player.vehicle;
        const deck = !!riding?.deckIds.includes(player.__id) && riding.driverId !== player.__id;
        if (player.downed || net.m_dropState === DropState.Falling) s.mode = Mode.Prone;
        else if (net.m_dropState === DropState.Chute) s.mode = Mode.Hang;
        else if (player.atCannon) s.mode = Mode.Hatch;
        else if (riding && !(deck && riding.def.turret)) s.mode = Mode.Ride;
        else s.mode = Mode.Stand;

        const walks = s.mode === Mode.Stand && !riding && !player.aloft && player.geyserJump <= 0;
        const stride = walks ? math.clamp(speed / (RUN * 0.72), 0, 1) : 0;
        s.stride += ((stride < 0.06 ? 0 : 0.25 + stride * 0.75) - s.stride) * ease(dt, 11);
        if (speed > 0.6) s.way = Math.atan2(aside, ahead);
        s.phase += (walks ? speed * dt : 0) / PACE * Math.PI * 2;

        // ---- the hips turn with the walk, and catch up in small steps when standing
        let hips = heading;
        if (s.stride > 0.2) {
            let way = s.way;
            if (Math.abs(way) > 1.9) way = wrap(way + Math.PI);
            hips = heading + math.clamp(way, -1, 1) * 0.62;
            this.turning = true;
        } else {
            const behind = Math.abs(wrap(heading - this.hipsAt));
            if (behind > 0.62) this.turning = true;
            else if (behind < 0.06) this.turning = false;
            if (!this.turning) hips = this.hipsAt;
            else if (walks) {
                s.stride = Math.max(s.stride, math.clamp(behind, 0, 0.4) * 0.8);
                s.phase += dt * 11;
            }
        }
        this.hipsAt += wrap(hips - this.hipsAt) * ease(dt, 13);
        s.hips = math.clamp(wrap(this.hipsAt - heading), -1.1, 1.1);
        this.hipsAt = heading + s.hips;
        s.heading = heading;
        s.tip = player.isLoadoutAvatar ? PORTRAIT : 0;
        s.hero = undefined;

        // ---- hands
        const [lx, ly] = this.hand(player.handLContainer);
        s.handL[0] = lx;
        s.handL[1] = ly;
        const [rx, ry] = this.hand(player.handRContainer);
        s.handR[0] = rx;
        s.handR[1] = ry;
        s.turnL = -player.handLContainer.rotation;
        s.turnR = -player.handRContainer.rotation;
        let handZ = HAND_Z;
        const anim = player.currentAnim();
        const def = GameObjectDefs.typeToDefSafe(net.m_activeWeapon);
        if (s.mode === Mode.Prone) {
            handZ = player.downed ? 0.16 : 0.5;
        } else if (s.mode === Mode.Hang) {
            handZ = 2.75;
        } else if (anim === Anim.Revive) {
            handZ = 0.55;
        } else if (def?.type === "gun" && !player.atCannon) {
            const grip = gripOn(def as GunDef);
            s.handL[0] += grip.l[0];
            s.handL[1] += grip.l[1];
            s.handR[0] += grip.r[0];
            s.handR[1] += grip.r[1];
        } else if (s.mode === Mode.Ride && player.vehicle?.driverId === player.__id) {
            handZ = 1.3;
        }
        s.handL[2] = s.handR[2] = handZ;
        if (s.mode === Mode.Prone) {
            const [flx, fly] = this.hand(player.footLContainer);
            s.footL[0] = flx;
            s.footL[1] = fly;
            const [frx, fry] = this.hand(player.footRContainer);
            s.footR[0] = frx;
            s.footR[1] = fry;
        }
        s.crouch += ((anim === Anim.Revive && s.mode === Mode.Stand ? 1 : 0) - s.crouch) * ease(dt, 10);

        // ---- small life
        s.time += dt;
        this.blinkIn -= dt;
        if (this.blinkIn < -0.14) this.blinkIn = util.random(1.6, 5.5);
        s.blink = net.m_inIce ? 0 : this.blinkIn < 0 ? Math.sin((-this.blinkIn / 0.14) * Math.PI) : 0;
        s.look = s.mode === Mode.Prone && !player.downed ? 24 : 10;

        // what hangs from them follows a little later, each piece more than the one before
        this.spin += (math.clamp(wrap(heading - this.lastHeading) * step, -12, 12) - this.spin) * ease(dt, 10);
        this.lastHeading = heading;
        const windX = math.clamp(ahead / RUN, -1, 1);
        const windY = math.clamp(aside / RUN + this.spin * 0.05, -1, 1);
        for (let i = 0; i < 3; i++) {
            const q = ease(dt, 9 - i * 2.4);
            this.trail[i * 2] += (windX - this.trail[i * 2]) * q;
            this.trail[i * 2 + 1] += (windY - this.trail[i * 2 + 1]) * q;
            s.drag[i * 2] = this.trail[i * 2];
            s.drag[i * 2 + 1] = this.trail[i * 2 + 1];
        }

        // ---- how they are painted
        const level = s.mode === Mode.Prone ? 0.5 : HAND_Z;
        this.level += (level - this.level) * (this.fresh ? 1 : ease(dt, 9));
        const sitter = this.sitter;
        sitter.level = this.level;
        sitter.noLegs = s.mode === Mode.Hatch;
        const wet = player.submersion > 0.02 && !!player.surface;
        const water = wet ? (player.surface!.data as { waterColor?: number }).waterColor : undefined;
        if (water !== undefined) {
            for (let i = 0; i < 3; i++) sitter.water[i] = (((water >> (16 - i * 8)) & 255) / 255) ** 2.2;
        }
        sitter.water[3] = wet
            ? (s.mode === Mode.Prone ? 0.1 : -0.1) + player.submersion * (s.mode === Mode.Prone ? 0.3 : 1.15)
            : -1;
        const ground = !wet && !riding && !player.aloft && player.geyserJump <= 0;
        this.grounded += ((ground ? 1 : 0) - this.grounded) * (this.fresh ? 1 : ease(dt, 12));
        sitter.shadow = this.grounded > 0.03 ? 0.55 : 0;
        this.shadow.alpha = this.grounded;
        // frost by how cold they are; a snowball leaves its snow on them, a cryo grenade its ice
        const hit = player.bodyEffectSprite.visible ? player.bodyEffectSprite.alpha : 0;
        const icy = /cryo|golem|ice/.test(net.m_frozenType);
        sitter.cold[0] = Math.max(this.chill, icy ? 0 : hit * 0.8);
        sitter.cold[1] = net.m_inIce ? 1 : icy ? hit : 0;
        sitter.cold[3] = s.time;
        this.fresh = false;
        if (this.avatar) {
            this.avatar.move(dt, s, player);
            this.avatar.measure(this);
        } else {
            this.measure();
        }
    }

    private measure() {
        const { stance: s, box, shadowBox: dark, level } = this;
        const slant = SHADOW_SLANT * this.sitter.shadow;
        const down = TILT * level;
        if (s.mode === Mode.Prone) {
            box[0] = box[1] = -2.4;
            box[2] = box[3] = 2.4;
        } else {
            const r = Math.max(1.45, this.span[0] + 0.12);
            box[0] = -r;
            box[1] = -Math.max(1.7, r + 0.2);
            box[2] = r;
            box[3] = Math.max(1.5, this.span[1] + 0.15);
        }
        if (s.tip) {
            const { line, flat, high } = tipped(s.tip, s.heading);
            box[1] = line * (1 - flat) - high * HAND_Z - 0.7;
            box[3] = PORTRAIT_TOP;
        }
        const r = box[2];
        const long = Math.max(r + 1.6 * slant, this.span[2] + 0.2) + s.tip * 1.5;
        dark[0] = -r;
        dark[1] = -long - down;
        dark[2] = long;
        dark[3] = r - down + s.tip * 1.5;
        const c = Math.cos(s.heading);
        const sn = Math.sin(s.heading);
        for (const [x, y, z] of [s.handL, s.handR]) {
            const px = x * c - y * sn;
            const py = x * sn + y * c;
            const up = TILT * (z - level);
            box[0] = Math.min(box[0], px - HAND_ROOM);
            box[1] = Math.min(box[1], py + up - HAND_ROOM);
            box[2] = Math.max(box[2], px + HAND_ROOM);
            box[3] = Math.max(box[3], py + up + HAND_ROOM);
            const far = slant * z;
            dark[0] = Math.min(dark[0], px + far - HAND_ROOM);
            dark[1] = Math.min(dark[1], py - far - down - HAND_ROOM);
            dark[2] = Math.max(dark[2], px + far + HAND_ROOM);
            dark[3] = Math.max(dark[3], py - far - down + HAND_ROOM);
        }
    }
}
