import type * as PIXI from "pixi.js-legacy";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { Hero } from "./hero.ts";
import type { Person } from "./person.ts";
import { HAND_Z, type HeroPose, mixPose, restingPose, type Stance, tipped } from "./pose.ts";
import { UPRIGHT } from "./shaders.ts";

//
// Your own character, on the start screen and in the Loadout. It stands upright before you
// instead of being seen from above, and poses (hero.ts). While the Loadout shows a knife or a
// bandage, its hands do what they do in a match, and it goes back to posing afterwards.
//

const { flat: FLAT, high: HIGH } = tipped(UPRIGHT, 0);
/** how much a step away from you, and one up, are up on the screen */
export const VIEW = { flat: FLAT, high: HIGH } as const;
/** the middle of the figure, where the game thinks it is, is this far above its feet (on the screen) */
export const FEET = HAND_Z * HIGH;

/** pixels of the flat plan for one unit (person.ts has the same) */
const PLAN = 16;

const { min, max, abs, hypot, PI } = Math;
const ease = (dt: number, rate: number) => 1 - Math.exp(-dt * rate);
const wrap = (a: number) => a - PI * 2 * Math.round(a / (PI * 2));

/** what the avatar needs to know of the player */
interface Holder {
    container: PIXI.Container;
    bodyContainer: PIXI.Container;
    handRContainer: PIXI.Container;
    meleeSprite: PIXI.Sprite;
    person: Person;
    m_netData: { m_activeWeapon: string };
}

export class Avatar {
    readonly hero = new Hero();
    /** the hands do what the game wants, instead of posing */
    playing = false;
    private planned = 0;
    /** where it looks: a direction on the screen, in radians, and how far up */
    readonly look = { heading: -PI / 2, up: 0 };
    readonly pose = restingPose();
    private readonly plan = restingPose();
    /** the light where it stands, for the painter: see `night` */
    readonly light = new Float32Array(12);

    constructor() {
        this.night(1, 0, 0.5, 0.65);
    }

    /**
     * The light of the clearing: moonlight from the left, and on top of it what the campfire on
     * the right and the glow from the stone give at this moment.
     */
    night(fire: number, r: number, g: number, b: number) {
        this.light.set([0.8, 0.85, 1, 0.64, 0.74, 1.04, 1.7 * fire, 0.74 * fire, 0.24 * fire, r, g, b]);
    }

    /** After the game has put the hands where it wants them (person.ts). */
    move(dt: number, stance: Stance, holder: Holder) {
        const { hero, pose, plan } = this;
        const { heading } = stance;
        const def = GameObjectDefs.typeToDefSafe(holder.m_netData.m_activeWeapon);
        const weapon = def?.type === "melee" && def.worldImg
            ? reachOf(holder.meleeSprite, def.anim.idlePose === "meleeTwoHanded")
            : undefined;
        const long = weapon?.long ?? 0;
        hero.carries = long < 2 ? "nothing" : long < 3.3 ? "knife" : long < 5.6 ? "blade" : "staff";
        // Seen from above everything is a little bigger than it is, so that one can tell it apart:
        // here a knife is as long as a knife, and a glaive as high as a glaive.
        const size = weapon ? (long < 2 ? 0.8 : hero.carries === "staff" ? 3.7 / long : 0.42 + 0.9 / long) : 1;
        if (weapon) hero.high = min(1.7, max(1.15, weapon.tail * size + 0.06));

        // looking behind them, people turn back to the front
        const way = wrap(this.look.heading - heading);
        const seen = min(1, max(0, (2.2 - abs(way)) / 0.7));
        hero.update(dt, { x: way * seen, y: this.look.up }, !this.playing);

        this.planned += ((this.playing ? 1 : 0) - this.planned) * ease(dt, 9);
        const k = this.planned < 0.004 ? 0 : this.planned > 0.996 ? 1 : this.planned;
        if (k > 0) planPose(stance, hero.pose, plan);
        mixPose(pose, hero.pose, k > 0 ? plan : hero.pose, k);
        stance.hero = pose;
        stance.tip = UPRIGHT;

        // What they hold is a flat picture, drawn between what is behind it and what is before it.
        // Where the game has it, it fits the plan, which is a little higher than the figure:
        const { line, flat } = tipped(UPRIGHT, heading);
        const body = holder.bodyContainer;
        const hand = holder.handRContainer;
        body.position.set(0, line * (1 - flat) * PLAN);
        hand.scale.set(1 + (size - 1) * (1 - k));
        const c = Math.cos(heading);
        const s = Math.sin(heading);
        const [x, y, z] = pose.handR;
        // (a hand behind their back is hidden by it, and so is what it holds)
        const behind = s * x + c * y > 0.2;
        const all = holder.container;
        const { under } = holder.person;
        if (all.getChildIndex(body) < all.getChildIndex(under) !== behind) {
            all.setChildIndex(body, all.getChildIndex(under));
        }
        if (!weapon || k === 1) return;

        // where they pose, it lies in their hand
        const up = (px: number, py: number, pz: number) => FLAT * (s * px + c * py) + HIGH * pz;
        const atX = (c * x - s * y) * PLAN;
        const atY = -(up(x, y, z - HAND_Z) + HIGH * pose.hop) * PLAN;
        const [ax, ay, az] = pose.aimR;
        const reach = hypot(ax, ay, az) || 1;
        const dx = (c * ax - s * ay) / reach;
        const dy = up(ax, ay, az) / reach;
        const turn = Math.atan2(-dy, dx) - weapon.way;
        // (pointing at you, or away from you, it looks shorter)
        const seenLong = 1 + (max(0.3, min(1, hypot(dx, dy))) - 1) * (1 - k);
        const { scale, texture } = holder.meleeSprite;
        if (texture.orig.width > texture.orig.height) scale.x *= seenLong;
        else scale.y *= seenLong;

        // (into the body's own space)
        const bc = Math.cos(-body.rotation);
        const bs = Math.sin(-body.rotation);
        const lx = atX - body.position.x;
        const ly = atY - body.position.y;
        const px = lx * bc - ly * bs;
        const py = lx * bs + ly * bc;
        const rot = turn - body.rotation;
        // the hand as the game has it, without a pivot, and from there to where it poses
        const hc = Math.cos(hand.rotation);
        const hs = Math.sin(hand.rotation);
        const gx = hand.position.x - (hand.pivot.x * hc - hand.pivot.y * hs);
        const gy = hand.position.y - (hand.pivot.x * hs + hand.pivot.y * hc);
        hand.pivot.set(0, 0);
        hand.position.set(px + (gx - px) * k, py + (gy - py) * k);
        hand.rotation = rot + wrap(hand.rotation - rot) * k;
    }

    /** What has to be on its picture: arms up, the highest hat, a jump. In units, from the middle. */
    measure({ box, sitter, span }: Person) {
        const { handL, handR, hop } = this.pose;
        const wide = max(1.62, abs(handL[1]) + 0.5, abs(handR[1]) + 0.5, span[0] + 0.12);
        box[0] = -wide;
        box[1] = -FEET - 0.42;
        box[2] = wide;
        box[3] = 2.3 + HIGH * hop;
        sitter.shadow = 0;
        sitter.light = this.light;
        sitter.line = 0.55;
    }
}

/** The hands (and the turn of the shoulders) that the game wants, as somebody who poses would have them. */
function planPose(s: Stance, rest: HeroPose, out: HeroPose) {
    mixPose(out, rest, rest, 0);
    const { line, lift } = tipped(UPRIGHT, s.heading);
    const c = Math.cos(s.heading);
    const sn = Math.sin(s.heading);
    for (
        const [hand, turn, to, aim, top] of [
            [s.handL, s.turnL, out.handL, out.aimL, out.topL],
            [s.handR, s.turnR, out.handR, out.aimR, out.topR],
        ] as const
    ) {
        to[0] = hand[0];
        to[1] = hand[1];
        to[2] = HAND_Z + (hand[0] * sn + hand[1] * c - line) * lift;
        aim[0] = Math.cos(turn);
        aim[1] = Math.sin(turn);
        aim[2] = 0;
        top[0] = top[1] = 0;
        top[2] = 1;
    }
    const reach = (s.handL[0] - s.handR[0]) * 0.55 - (s.handL[1] + s.handR[1]) * 0.25;
    out.twist = -Math.atan(max(-0.6, min(0.6, reach)));
    out.roll = out.lean = out.tilt = 0;
}

const reach = { long: 0, way: 0, tail: 0 };

/**
 * Which way a weapon points from the hand that holds it (on the screen, clockwise), how long it
 * is, and how much of it is behind the hand. `heavy`: held near its head, as axes and hammers are.
 */
function reachOf(sprite: PIXI.Sprite, heavy: boolean) {
    const { width: w, height: h } = sprite.texture.orig;
    const c = Math.cos(sprite.rotation);
    const s = Math.sin(sprite.rotation);
    // from the hand to an end of the longer side of the picture
    const end = (sign: number) => {
        const x = ((w > h ? (sign * w) / 2 : 0) - sprite.pivot.x) * sprite.scale.x;
        const y = ((w > h ? 0 : (sign * h) / 2) - sprite.pivot.y) * sprite.scale.y;
        return [sprite.position.x + x * c - y * s, sprite.position.y + x * s + y * c];
    };
    const a = end(1);
    const b = end(-1);
    const [tip, tail] = heavy || hypot(a[0], a[1]) > hypot(b[0], b[1]) ? [a, b] : [b, a];
    reach.way = Math.atan2(tip[1] - tail[1], tip[0] - tail[0]);
    reach.long = hypot(tip[0] - tail[0], tip[1] - tail[1]) / PLAN;
    reach.tail = hypot(tail[0], tail[1]) / PLAN;
    return reach;
}
