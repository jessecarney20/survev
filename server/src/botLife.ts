//
// How much do the bots behave like people? For the match simulator (botSim.ts --life): what
// their hands, eyes and feet do all through a match, in numbers one can compare.
//

import { GameObjectDefs } from "../../shared/defs/register.ts";
import { GameConfig } from "../../shared/gameConfig.ts";
import { ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { math } from "../../shared/utils/math.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { AiBot } from "./game/botBarn.ts";
import type { Game } from "./game/game.ts";
import type { Player } from "./game/objects/player.ts";
import { onScreen } from "./game/sight.ts";

interface Watched {
    pos: Vec2;
    weapon: number;
    ammo: number;
    /** enemies on the screen: since when, and whether they shot at them yet */
    seen: Map<number, { since: number; last: number; shot: boolean }>;
    sample: number;
    houses: Set<number>;
    /** the last few places they walked through */
    swings: number;
}

export class LifeMeter {
    private readonly shares = new Map<string, { yes: number; all: number }>();
    private readonly lists = new Map<string, number[]>();
    private readonly bots = new Map<AiBot, Watched>();
    private readonly down = new Set<Player>();

    constructor(private readonly game: Game) {}

    private share(name: string, yes: boolean, weight: number) {
        const s = this.shares.get(name) ?? { yes: 0, all: 0 };
        this.shares.set(name, s);
        s.all += weight;
        if (yes) s.yes += weight;
    }

    /** where the time goes, and how much of it they stand still or run into something */
    private readonly doings = new Map<string, { time: number; still: number; bump: number }>();

    private note(name: string, value: number) {
        const list = this.lists.get(name) ?? [];
        this.lists.set(name, list);
        list.push(value);
    }

    /** a spot right next to them where `from` can't hit them */
    private coverNear(bot: AiBot, from: Vec2) {
        for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2;
            const at = v2.add(bot.player.pos, v2.create(Math.cos(a) * 2.6, Math.sin(a) * 2.6));
            if (bot.clearAt(at) && !bot.lineOfSight(at, from)) return true;
        }
        return false;
    }

    update(dt: number) {
        const { game } = this;
        if (!game.started) return;
        const now = game.startedTime;
        for (const bot of game.botBarn.bots) {
            const p = bot.player;
            if (p.downed !== this.down.has(p)) {
                if (p.downed) {
                    this.down.add(p);
                    this.note("knocked down", 1);
                } else {
                    this.down.delete(p);
                    if (!p.dead) this.note("helped up", 1);
                }
            }
            if (p.dead || p.aloft || p.downed) continue;
            let w = this.bots.get(bot);
            if (!w) {
                w = {
                    pos: v2.copy(p.pos),
                    weapon: p.curWeapIdx,
                    ammo: 0,
                    seen: new Map(),
                    sample: 0,
                    houses: new Set(),
                    swings: 0,
                };
                this.bots.set(bot, w);
            }
            const speed = v2.distance(p.pos, w.pos) / dt;
            w.pos = v2.copy(p.pos);
            const doing = this.doings.get(bot.doing) ?? { time: 0, still: 0, bump: 0 };
            this.doings.set(bot.doing, doing);
            doing.time += dt;
            if (speed < 0.6) doing.still += dt;
            const pushes = p.touchMoveActive || p.moveLeft || p.moveRight || p.moveUp || p.moveDown;
            if (speed < 0.6 && pushes && !p.vehicle) doing.bump += dt;
            const target = bot.target && !bot.target.dead ? bot.target : null;
            const fighting = !!target && bot.visible;
            const quiet = !target && bot.clock - bot.hurtTime > 5 && !p.vehicle;
            const guns = [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary] as const;
            const melee = p.curWeapIdx === GameConfig.WeaponSlot.Melee;

            const { mates } = bot.squad;
            if (mates.length) {
                const near = Math.min(...mates.map((m) => v2.distance(m.pos, p.pos)));
                this.share("with the squad: somebody of them within 25", near < 25, dt);
                if (fighting) this.share("in a fight: somebody of the squad within 35", near < 35, dt);
            }

            if (quiet && speed > 6) {
                const walk = Math.atan2(p.moveVel.y, p.moveVel.x);
                const off = Math.abs(math.angleDiff(walk, Math.atan2(p.dir.y, p.dir.x)));
                this.share("walking, looking exactly where they go", off < 0.06, dt);
                this.share("walking, looking to the side (over 20 degrees)", off > 0.35, dt);
                const eighth = Math.abs(((walk / (Math.PI / 4)) % 1 + 1.5) % 1 - 0.5);
                this.share("walking in one of the eight directions of a keyboard", eighth < 0.03, dt);
                if (guns.some((s) => p.weapons[s].type)) {
                    this.share("walking with the gun put away (runs faster)", melee, dt);
                }
            }
            if (!p.vehicle) {
                const still = speed < 0.6;
                if (!fighting) this.share("standing still otherwise", still, dt);
                else {
                    const open = bot.lineOfSight(p.pos, target.pos);
                    this.share(`standing still in a fight, ${open ? "in the open" : "behind something"}`, still, dt);
                    this.share("of a fight: behind something", !open, dt);
                    this.share(
                        "of a fight: bandaging, loading or backing off",
                        p.actionType !== 0 || bot.retreating,
                        dt,
                    );
                }
            }
            if (fighting && !p.vehicle) this.note("distance in fights", v2.distance(p.pos, target.pos));

            // what they shoot, and at whom
            const weap = p.weapons[p.curWeapIdx];
            const gun = GameObjectDefs.typeToDefSafe(weap?.type ?? "");
            if (w.weapon === p.curWeapIdx && gun?.type === "gun" && weap.ammo < w.ammo && target) {
                this.share("shots at somebody who is not on their screen", !onScreen(p, target.pos), 1);
                const seen = w.seen.get(target.__id);
                if (seen && !seen.shot) {
                    seen.shot = true;
                    this.note("seconds from seeing somebody to the first shot", now - seen.since);
                }
                if (w.sample <= 0) {
                    this.share("shots from right next to cover", this.coverNear(bot, target.pos), 1);
                    w.sample = 0.4;
                }
            }
            w.sample -= dt;
            if (w.weapon !== p.curWeapIdx && fighting) {
                const [from, to] = [w.weapon, p.curWeapIdx];
                this.share("weapon changes in a fight from gun to gun", from < 2 && to < 2, 1);
                this.note("changes", 1);
            }
            if (fighting) this.note("fighting", dt);
            w.weapon = p.curWeapIdx;
            w.ammo = weap?.ammo ?? 0;

            for (const other of game.playerBarn.livingPlayers) {
                if (other === p || other.teamId === p.teamId || other.aloft || other.layer !== p.layer) continue;
                if (!onScreen(p, other.pos) || other.roofed) continue;
                const seen = w.seen.get(other.__id);
                if (!seen || now - seen.last > 4) w.seen.set(other.__id, { since: now, last: now, shot: false });
                else seen.last = now;
            }
            if (p.roofed && now < 150) {
                for (const obj of game.grid.intersectGameObject(p)) {
                    if (obj.__type === ObjectType.Building && obj.hasRoof && !obj.parentBuilding) {
                        w.houses.add(obj.__id);
                    }
                }
            }
            if (p.animType === GameConfig.Anim.Melee && w.swings <= 0) {
                w.swings = 0.4;
                if (quiet) this.note("swings", 1);
            }
            w.swings -= dt;
        }
    }

    report() {
        const lines: string[] = [];
        for (const [name, { yes, all }] of [...this.shares].sort()) {
            lines.push(`${((100 * yes) / Math.max(all, 0.001)).toFixed(0).padStart(4)}%  ${name}`);
        }
        for (const name of ["seconds from seeing somebody to the first shot", "distance in fights"]) {
            const list = (this.lists.get(name) ?? []).sort((a, b) => a - b);
            const at = (t: number) => (list[Math.floor(t * (list.length - 1))] ?? 0).toFixed(1);
            lines.push(`${at(0.5).padStart(5)}  ${name} (a tenth under ${at(0.1)}, a tenth over ${at(0.9)})`);
        }
        const all = [...this.doings.values()].reduce((a, b) => a + b.time, 0);
        const doings = [...this.doings].sort((a, b) => b[1].time - a[1].time).filter(([, d]) => d.time > all * 0.005);
        lines.push("what they do (share of the time; of that: standing still, running into something)");
        const part = (a: number, b: number) => `${((100 * a) / b).toFixed(0)}%`;
        lines.push(
            doings.map(([n, d]) => `${n} ${part(d.time, all)} (${part(d.still, d.time)}, ${part(d.bump, d.time)})`)
                .join(", "),
        );
        const total = (name: string) => (this.lists.get(name) ?? []).reduce((a, b) => a + b, 0);
        lines.push(
            `${
                (total("changes") / Math.max(1, total("fighting") / 60)).toFixed(1).padStart(5)
            }  weapon changes per minute of fighting`,
        );
        if (this.game.isTeamMode) {
            lines.push(`  ${total("knocked down")} knocked down, ${total("helped up")} of them helped up again`);
        }
        const houses = [...this.bots.values()].map((w) => w.houses.size);
        lines.push(
            `${
                (houses.reduce((a, b) => a + b, 0) / Math.max(1, houses.length)).toFixed(1).padStart(5)
            }  houses each of them went into in the first two and a half minutes`,
        );
        return lines;
    }
}
