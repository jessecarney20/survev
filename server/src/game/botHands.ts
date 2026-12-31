import * as net from "../../../shared/net/net.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Player } from "./objects/player.ts";

//
// The hands of a bot. What it wants goes in (walk that way, point at them), what a person
// would get out of a keyboard and a mouse comes out: eight directions to walk in, and a
// cursor that takes a moment to get somewhere, slips a little past it, follows somebody who
// dodges a moment late, and stays where it is when there is no reason to move it. Some play
// on a phone: a stick to walk with, and the body turns the way they walk.
//

/** the eight directions of a keyboard, a turn of this much apart */
const STEP = Math.PI / 4;
export const KEYS: readonly Vec2[] = Array.from(
    { length: 8 },
    (_, i) => v2.create(Math.cos(i * STEP), Math.sin(i * STEP)),
);
/** a key stays down at least this long, unless it is quite the wrong way */
const TAP = 0.14;
/** the cursor is never closer to the middle of the screen than this: they would spin on the spot */
const INNER = 2;
/** a bot looks at whoever it follows this often: 30 pictures a second are enough */
const FRAME = 0.033;
/** up to here the hand is off by the same angle, beyond it more and more by the same distance */
const FAR = 16;

export class BotHands {
    /** on a phone: thumbs on two sticks */
    phone = false;
    /** where the cursor is, seen from where they stand */
    cursor = v2.mul(v2.randomUnit(), 7);
    /** how fast it moves */
    private readonly drag = v2.create(0, 0);

    private held = -1;
    private heldSince = -99;

    /** whoever they point at, as they have seen them move these last moments */
    private readonly seen: Array<{ t: number; pos: Vec2; vel: Vec2 }> = [];
    private seenId = 0;
    /** how far off the hand is right now (in spreads), and where it drifts to */
    private slip = 0;
    private slipTo = 0;
    private slipTicker = 0;
    /** the longer they spray, the worse it gets */
    spray = 0;
    /** where they mean to point */
    private want = v2.copy(this.cursor);

    // the mouse when there is nothing to point at
    /** how far from the way they walk it may point before they mind, and for how long */
    private lax = util.random(0.35, 1.1);
    private patience = util.random(0.15, 0.7);
    private astray = 0;
    /** how far out they hold it */
    private span = util.random(4.5, 10);
    private restTicker = 0;
    private glancing = false;

    constructor(private readonly bot: AiBot) {}

    // ------------------------------------------------------------ the keys

    /**
     * The way somebody walks who wants to go `want`. With a keyboard it is one of eight: the
     * one they hold already as long as it roughly leads there. `free`: can they walk that way?
     * Where they can't, they tap two keys in turn, and get the direction in between.
     */
    keys(want: Vec2, free: (dir: Vec2) => boolean): Vec2 {
        if (this.phone) return want;
        const { clock } = this.bot;
        const angle = Math.atan2(want.y, want.x);
        if (this.held >= 0) {
            const off = Math.abs(math.angleDiff(this.held * STEP, angle));
            const slack = clock - this.heldSince < TAP ? 0.45 : 0.17;
            if (off < STEP / 2 + slack && free(KEYS[this.held])) return KEYS[this.held];
        }
        const near = Math.round(angle / STEP);
        const next = angle > near * STEP ? near + 1 : near - 1;
        for (const k of [near, next]) {
            const key = math.mod(k, 8);
            if (!free(KEYS[key])) continue;
            this.held = key;
            this.heldSince = clock;
            return KEYS[key];
        }
        this.held = -1;
        return want;
    }

    /** walk that way */
    press(msg: net.InputMsg, way: Vec2) {
        if (!this.phone && KEYS.includes(way)) {
            msg.moveRight = way.x > 0.3;
            msg.moveLeft = way.x < -0.3;
            msg.moveUp = way.y > 0.3;
            msg.moveDown = way.y < -0.3;
            return;
        }
        msg.touchMoveActive = true;
        msg.touchMoveDir = v2.normalizeSafe(way, v2.create(1, 0));
        msg.touchMoveLen = 255;
    }

    // ------------------------------------------------------------ the mouse

    /** the way they point */
    get dir(): Vec2 {
        return v2.normalizeSafe(this.cursor, this.bot.player.dir);
    }

    get angle() {
        return Math.atan2(this.cursor.y, this.cursor.x);
    }

    /** how far off they still are from where they mean to point */
    get off() {
        return Math.abs(math.angleDiff(this.angle, Math.atan2(this.want.y, this.want.x)));
    }

    /**
     * At somebody, to hit them with a bullet this fast. What they see is a moment old, and
     * where the other one will be is a guess: whoever keeps changing direction is hard to hit.
     */
    aim(dt: number, foe: Player, bulletSpeed: number, firing: boolean) {
        const { skill, clock, player: p } = this.bot;
        if (foe.__id !== this.seenId) {
            // (the first flick over to somebody new is never quite right)
            this.seenId = foe.__id;
            this.seen.length = 0;
            this.slip = util.random(-2.4, 2.4);
        }
        const last = this.seen[this.seen.length - 1];
        if (!last || clock - last.t >= FRAME) {
            this.seen.push({ t: clock, pos: v2.copy(foe.pos), vel: v2.copy(foe.moveVel) });
        }
        const late = math.lerp(skill, 0.3, 0.09);
        while (this.seen.length > 1 && this.seen[1].t <= clock - late) this.seen.shift();
        const { t, pos, vel } = this.seen[0];

        const quick = this.quick;
        const dist = v2.distance(foe.pos, p.pos);
        // (the hand is a little behind the eye, and the bullet behind the hand)
        const ahead = clock - t + 1.7 / quick + dist / bulletSpeed;
        const at = v2.add(pos, v2.mul(vel, ahead * math.lerp(skill, 0.7, 1)));

        this.slipTicker -= dt;
        if (this.slipTicker <= 0) {
            this.slipTicker = util.random(0.15, 0.45);
            this.slipTo = util.random(-1, 1) + util.random(-1, 1);
        }
        this.slip += (this.slipTo - this.slip) * Math.min(1, dt * 5);
        this.spray = firing ? Math.min(1.5, this.spray + dt) : Math.max(0, this.spray - dt * 2);
        const spread = math.lerp(skill ** 0.6, 0.27, 0.03) + this.spray * math.lerp(skill, 0.06, 0.02);

        // (on a screen an inch is an inch: further out it is less of an angle)
        const far = Math.min(dist, FAR + (dist - FAR) * 0.45);
        const to = v2.sub(at, p.pos);
        this.want = v2.add(to, v2.mul(v2.perp(v2.normalizeSafe(to)), this.slip * spread * far));
        this.move(dt, quick);
    }

    /** at a place that stays where it is, or that somebody else has worked out */
    point(dt: number, at: Vec2, quick = this.quick) {
        this.seenId = 0;
        this.spray = Math.max(0, this.spray - dt * 2);
        this.want = v2.sub(at, this.bot.player.pos);
        this.move(dt, quick);
    }

    /**
     * At nothing. The body only turns when the hand moves the mouse, and it moves it when they
     * have been walking somewhere else for a while, or to have a look round.
     */
    rest(dt: number, walk: Vec2 | null) {
        this.seenId = 0;
        this.spray = Math.max(0, this.spray - dt * 2);
        this.restTicker -= dt;
        if (this.phone) {
            if (walk) this.want = v2.mul(walk, 8);
            this.move(dt, 13);
            return;
        }
        const ahead = walk ? Math.atan2(walk.y, walk.x) : this.angle;
        const off = Math.abs(math.angleDiff(Math.atan2(this.want.y, this.want.x), ahead));
        this.astray = walk && !this.glancing && off > this.lax ? this.astray + dt : 0;
        if (this.astray > this.patience || this.restTicker <= 0) {
            // back to where they are going, now and then a look to the side
            this.glancing = this.restTicker <= 0 && !this.glancing && Math.random() < (walk ? 0.4 : 0.7);
            const side = (Math.random() < 0.5 ? -1 : 1) * (this.glancing ? util.random(0.6, 2.4) : util.random(0, 0.3));
            const angle = ahead + side;
            this.astray = 0;
            this.restTicker = this.glancing ? util.random(0.35, 1.1) : util.random(1.2, 6);
            this.want = v2.mul(
                v2.create(Math.cos(angle), Math.sin(angle)),
                this.span * util.random(0.6, 1.5),
            );
        }
        this.move(dt, this.quick * 0.6);
    }

    /** how fast the hand gets somewhere */
    private get quick() {
        return math.lerp(this.bot.skill, 11, 25);
    }

    /** the cursor on its way: off at once, there in a moment, a touch too far */
    private move(dt: number, quick: number) {
        const { cursor, drag } = this;
        const { zoom } = this.bot.player;
        // (there is an edge to the screen)
        const want = v2.create(
            math.clamp(this.want.x, -zoom, zoom),
            math.clamp(this.want.y, (-zoom * 9) / 16, (zoom * 9) / 16),
        );
        const steps = Math.ceil(dt / 0.017);
        const h = dt / steps;
        for (let i = 0; i < steps; i++) {
            drag.x += ((want.x - cursor.x) * quick - drag.x * 1.7) * quick * h;
            drag.y += ((want.y - cursor.y) * quick - drag.y * 1.7) * quick * h;
            cursor.x += drag.x * h;
            cursor.y += drag.y * h;
        }
        const out = v2.length(cursor);
        if (out < INNER && v2.length(want) > INNER) {
            // round the middle, not through it
            const dir = v2.normalizeSafe(cursor, v2.normalizeSafe(v2.perp(want)));
            v2.set(cursor, v2.mul(dir, INNER));
        }
    }

    /** where the mouse is, into the message */
    write(msg: net.InputMsg) {
        msg.toMouseDir = this.dir;
        msg.toMouseLen = math.clamp(v2.length(this.cursor), 1, net.Constants.MouseMaxDist);
    }
}
