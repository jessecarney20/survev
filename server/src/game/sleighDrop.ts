import { SleighMsg } from "../../../shared/net/sleighMsg.ts";
import { math } from "../../../shared/utils/math.ts";
import { DropConfig, DropState, seatPos, SEATS } from "../../../shared/utils/sleighDrop.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import { Config } from "../config.ts";
import type { Game } from "./game.ts";
import type { Player } from "./objects/player.ts";

//
// The flight in. On the snow maps nobody starts on the ground: everyone takes a seat on
// one enormous sleigh, it crosses the island once, and you jump when you like. You steer
// while you fall and under the parachute, and come down next to things, never inside them.
// Whoever is still aboard at the far shore is put out, and whoever joins after the sleigh
// is gone comes down by parachute where they would have started.
//
// In the air a player is not on the grid, so nothing can hit them or be bumped into, and
// Player.update leaves them to `updatePlayer` here.
//

/** seconds it waits for its passengers: bots are quick */
const WAIT = { bots: 5, people: 12, watch: 4 };
/** it waits this far out over the sea, and flies on this far past the island */
const APPROACH = 62;
const BEYOND = 150;
/** it misses the middle of the island by up to this share of its width */
const OFF_CENTER = 0.15;
/** the last stretch before the far shore, where nobody can jump any more */
const LAST_STOP = 40;
/** units per second, every second, until it is up to speed */
const TAKE_OFF = 24;
/** how quickly steering takes hold, and the speed of the sleigh wears off */
const GRIP = { fall: 1.5, chute: 2.6 };
/** the jump out over the side */
const HOP = 17;
/** full data goes out again this often in the air: someone coming into view gets the height from it */
const RESYNC = 0.4;

export class SleighDrop {
    enabled = false;
    pos = v2.create(0, 0);
    dir = v2.create(1, 0);
    /** distances along its line: where it is, where one can jump first and last, and where it ends */
    along = 0;
    jumpFrom = 0;
    jumpUntil = 0;
    private end = 0;
    private start = v2.create(0, 0);
    private speed = 0;
    private waited = 0;
    private goneFor = 0;
    departed = false;
    gone = false;

    /** everyone in the air: in a seat, falling, or under a parachute */
    flyers: Player[] = [];
    private seats: Array<Player | undefined> = [];

    constructor(readonly game: Game) {}

    /** once the map is made */
    init() {
        const { map } = this.game;
        // (tests put their players on the ground themselves)
        this.enabled = !!map.mapDef.gameConfig.sleighDrop
            && !process.env.VITEST
            && Config.debug.spawnMode !== "fixed";
        this.plotRoute();
    }

    /** a straight line over the island, not far from its middle */
    plotRoute(angle = Math.random() * Math.PI * 2, off = util.random(-OFF_CENTER, OFF_CENTER)) {
        const { map } = this.game;
        this.dir = v2.create(Math.cos(angle), Math.sin(angle));
        const middle = v2.add(map.center, v2.mul(v2.perp(this.dir), off * map.width));
        const shore = map.shoreInset;
        const toShore = (d: Vec2) =>
            Math.min(
                Math.abs(d.x) < 1e-6 ? Infinity : ((d.x > 0 ? map.width - shore : shore) - middle.x) / d.x,
                Math.abs(d.y) < 1e-6 ? Infinity : ((d.y > 0 ? map.height - shore : shore) - middle.y) / d.y,
            );
        const before = toShore(v2.neg(this.dir));
        const after = toShore(this.dir);
        this.start = v2.sub(middle, v2.mul(this.dir, before + APPROACH));
        this.jumpFrom = APPROACH + 8;
        this.jumpUntil = APPROACH + before + after - LAST_STOP;
        this.end = APPROACH + before + after + BEYOND;
        this.along = 0;
        this.pos = v2.copy(this.start);
    }

    /** where on its line it comes closest to a place, and how far that is */
    passes(place: Vec2) {
        const to = v2.sub(place, this.start);
        return { along: v2.dot(to, this.dir), off: Math.abs(v2.dot(to, v2.perp(this.dir))) };
    }

    get canJump() {
        return this.enabled && !this.gone && this.along >= this.jumpFrom && this.along <= this.jumpUntil;
    }

    private get canBoard() {
        return !this.gone && this.along < this.jumpFrom * 0.7;
    }

    /** seconds until about half of them are on the ground: the red zone waits that much longer */
    get delay() {
        if (!this.enabled) return 0;
        const left = Math.max(0, (this.jumpFrom + this.jumpUntil) / 2 - this.along);
        return left / DropConfig.speed + DropConfig.fallTime + DropConfig.chuteTime;
    }

    /** a new player: a seat while there is still time, a parachute after that */
    welcome(player: Player) {
        if (!this.enabled || player.dead) return;
        const bot = player.client.isAiBot;
        if (this.canBoard) {
            const free: number[] = [];
            for (let i = 0; i < SEATS.length; i++) if (!this.seats[i]) free.push(i);
            // people sit in front, bots anywhere. (More of them than seats: they squeeze in)
            const seat = !free.length ? util.randomInt(0, SEATS.length - 1) : bot ? util.randomItem(free) : free[0];
            this.seats[seat] ??= player;
            player.dropSeat = seat;
            player.layer = 0;
            this.lift(player, DropState.Aboard);
            this.seat(player);
        } else {
            this.lift(player, DropState.Falling);
        }
    }

    private lift(player: Player, state: DropState) {
        player.dropState = state;
        player.dropTime = 0;
        player.dropVel = v2.create(0, 0);
        this.game.grid.remove(player);
        this.flyers.push(player);
        player.setDirty();
    }

    /** before the players in every tick: the passengers go where the sleigh goes */
    update(dt: number) {
        if (!this.enabled) return;
        if (this.gone) {
            this.goneFor += dt;
            return;
        }
        if (!this.departed) {
            this.waited += dt;
            const { game } = this;
            const wait = game.config.watch ? WAIT.watch : game.botBarn.filled ? WAIT.bots : WAIT.people;
            // (someone all alone gets to fly as well)
            if (this.waited >= wait && this.flyers.length > 0) this.departed = true;
        } else {
            this.speed = Math.min(DropConfig.speed, this.speed + TAKE_OFF * dt);
            this.along += this.speed * dt;
            this.pos = v2.add(this.start, v2.mul(this.dir, this.along));
        }

        const aboard = this.aboard();
        for (const player of aboard) this.seat(player);
        // the far shore is close: one after the other, everybody off
        if (aboard.length && this.along > this.jumpUntil - (aboard.length - 1) * 1.4) {
            this.jump(aboard[aboard.length - 1], true);
        }
        if (this.along >= this.end) this.gone = true;
    }

    /** on the edge of the map while the sleigh is still out at sea: nothing can be further out
        than that. (The clients put them on the sleigh by the number of their seat.) */
    private seat(player: Player) {
        v2.set(player.pos, seatPos(player.dropSeat, this.pos, this.dir));
        this.game.map.clampToMapBounds(player.pos);
    }

    private aboard() {
        return this.flyers.filter((p) => p.dropState === DropState.Aboard);
    }

    /** (nobody is asked at the last stop) */
    jump(player: Player, lastStop = false) {
        if (player.dropState !== DropState.Aboard || !(this.canJump || lastStop)) return;
        const side = SEATS[player.dropSeat].y > 0 ? 1 : -1;
        this.leaveSeat(player);
        player.dropState = DropState.Falling;
        player.dropTime = 0;
        // on the way it was going, and out over the side
        player.dropVel = v2.add(
            v2.mul(this.dir, this.speed * 0.85),
            v2.mul(v2.perp(this.dir), side * HOP * util.random(0.85, 1.15)),
        );
        player.setDirty();
    }

    private leaveSeat(player: Player) {
        if (this.seats[player.dropSeat] === player) this.seats[player.dropSeat] = undefined;
    }

    /** a player's tick while in the air, instead of everything else */
    updatePlayer(player: Player, dt: number) {
        if (player.dropState === DropState.Aboard) return;
        const { map } = this.game;
        const before = player.dropTime;
        player.dropTime += dt;
        const falling = player.dropState === DropState.Falling;

        const want = v2.mul(player.moveInput(), falling ? DropConfig.fallSpeed : DropConfig.chuteSpeed);
        const grip = 1 - Math.exp(-dt * (falling ? GRIP.fall : GRIP.chute));
        player.dropVel = v2.add(player.dropVel, v2.mul(v2.sub(want, player.dropVel), grip));
        let vel = player.dropVel;
        if (!falling) {
            // heading for a roof, a rock or the like: the wind carries them past it
            const left = Math.max(DropConfig.chuteTime - player.dropTime, dt);
            if (Math.floor(before / 0.2) !== Math.floor(player.dropTime / 0.2) || left < 0.3) {
                const at = v2.add(player.pos, v2.mul(player.dropVel, Math.min(left, 0.5)));
                const spot = this.landingSpot(at);
                player.dropPull = spot === at ? v2.create(0, 0) : v2.mul(v2.sub(spot, at), 1 / Math.max(left, 0.15));
            }
            vel = v2.add(vel, player.dropPull);
        }
        v2.set(player.pos, v2.add(player.pos, v2.mul(vel, dt)));
        map.clampToMapBounds(player.pos, player.rad);
        player.setPartDirty();
        if (Math.floor(before / RESYNC) !== Math.floor(player.dropTime / RESYNC)) player.setDirty();

        if (falling && player.dropTime >= DropConfig.fallTime) {
            player.dropState = DropState.Chute;
            player.dropTime = 0;
            player.dropPull = v2.create(0, 0);
            player.setDirty();
        } else if (!falling && player.dropTime >= DropConfig.chuteTime) {
            v2.set(player.pos, this.landingSpot(player.pos));
            this.release(player);
        }
    }

    /** the place itself if one can stand there, or else the closest one around it */
    private landingSpot(at: Vec2): Vec2 {
        if (this.isFree(at)) return at;
        for (let rad = 1; rad < 45; rad += rad < 6 ? 1 : 2) {
            const steps = Math.ceil((rad * Math.PI * 2) / (rad < 6 ? 1.5 : 3));
            const turn = Math.random() * Math.PI * 2;
            let best: Vec2 | undefined;
            for (let i = 0; i < steps && !best; i++) {
                const a = turn + (i / steps) * Math.PI * 2;
                const pos = v2.create(at.x + Math.cos(a) * rad, at.y + Math.sin(a) * rad);
                if (this.isFree(pos)) best = pos;
            }
            if (best) return best;
        }
        return this.game.map.getSpawnPos();
    }

    private isFree(pos: Vec2) {
        const { map } = this.game;
        if (pos.x < 4 || pos.y < 4 || pos.x > map.width - 4 || pos.y > map.height - 4) return false;
        // (into the water is fine, that is just cold)
        return map.canPlayerSpawn(pos, true);
    }

    /** back to being an ordinary player on the ground, wherever they are */
    release(player: Player) {
        if (player.dropState === DropState.None) return;
        this.leaveSeat(player);
        util.removeFrom(this.flyers, player);
        player.dropState = DropState.None;
        player.dropVel = v2.create(0, 0);
        this.game.map.clampToMapBounds(player.pos, player.rad);
        v2.set(player.posOld, player.pos);
        if (!player.destroyed) {
            this.game.grid.addObject(player);
            player.setDirty();
        }
    }

    /** there is something about it to tell the clients (for a moment longer than it exists) */
    get news() {
        return this.enabled && this.goneFor < 1;
    }

    message() {
        const msg = new SleighMsg();
        msg.pos = this.pos;
        msg.heading = Math.atan2(this.dir.y, this.dir.x);
        msg.flying = this.departed;
        msg.gone = this.gone;
        msg.canJump = this.canJump;
        msg.from = v2.add(this.start, v2.mul(this.dir, this.jumpFrom));
        msg.to = v2.add(this.start, v2.mul(this.dir, this.jumpUntil));
        msg.aboard = math.clamp(this.aboard().length, 0, 255);
        return msg;
    }
}
