//
// Plays whole bot matches as fast as the computer can and reports how the
// match went: how many are alive over time, how long it lasted and what
// killed everyone. Used to tune how bots fight.
//
//   cd server && pnpm botSim --map prismfall --bots 50 --runs 3 --difficulty normal
//   (--verbose lists every death, --why explains each kill after the first 100 seconds,
//   --watch makes it a watched match and reports what its camera shows,
//   --life how much their hands, eyes and feet are like those of people,
//   --team 4 plays in squads, --team 2 in twos)
//

import { parseArgs } from "node:util";
import type { MapDefKey } from "../../shared/defs/mapDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { DamageType, GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import type { BotDifficulty } from "../../shared/net/editMsg.ts";
import { ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { LifeMeter } from "./botLife.ts";
import { Config } from "./config.ts";
import { Cold } from "./game/cold.ts";
import { WIPE_DISTANCE } from "./game/director.ts";
import { Game } from "./game/game.ts";
import { BulletBarn, type BulletParams } from "./game/objects/bullet.ts";
import type { DamageParams } from "./game/objects/gameObject.ts";
import { Player } from "./game/objects/player.ts";
import { NoOpSocket } from "./game/socket.ts";

const { values: args } = parseArgs({
    options: {
        map: { type: "string", default: "prismfall" },
        bots: { type: "string", default: "50" },
        runs: { type: "string", default: "1" },
        time: { type: "string", default: "900" },
        difficulty: { type: "string" },
        verbose: { type: "boolean", default: false },
        why: { type: "boolean", default: false },
        watch: { type: "boolean", default: false },
        life: { type: "boolean", default: false },
        team: { type: "string", default: "1" },
    },
});

Config.logging.logDate = false;
Config.logging.debugLogs = false;
Config.logging.infoLogs = false;
Config.logging.warnLogs = false;
Config.logging.errorLogs = true;

interface Death {
    t: number;
    cause: string;
    weapon: string;
    victimArmed: boolean;
    /** killed by their own grenade or the like */
    self: boolean;
}

let deaths: Death[] = [];
let currentGame: Game | null = null;
/** bullets fired and bullets that hit someone */
let shots = 0;
let hits = 0;
/** people run over by snowmobiles */
let rammed = 0;
/** what the Snowcats' cannons did */
let catHits = 0;
let catHealth = 0;
let catKills = 0;
/** what the Frostmaw did, the dragon's own breath not counted */
let froze = 0;
let mawHealth = 0;
let mawKills = 0;
/** --watch: what the camera of a watched match shows (director.ts) */
let show = {
    cuts: 0,
    wipes: 0,
    fight: 0,
    anywhere: 0,
    time: 0,
    riding: 0,
    alone: 0,
    kills: 0,
    killsSeen: 0,
    shots: [] as number[],
};
/** what bots did to themselves (how -> how often, and how much health it cost) */
let ownFault = new Map<string, { times: number; health: number }>();
/** every attacker -> victim pair that traded damage, and the ones that ended in a kill */
let fights = new Set<string>();
let fatalFights = 0;

const origFire = BulletBarn.prototype.fireBullet;
BulletBarn.prototype.fireBullet = function(this: BulletBarn, params: BulletParams) {
    const def = GameObjectDefs.typeToDefSafe(params.gameSourceType);
    if (params.damageType === DamageType.Player && def?.type === "gun" && !params.reflectCount) shots++;
    return origFire.call(this, params);
};

const origDamage = Player.prototype.damage;
Player.prototype.damage = function(this: Player, params: DamageParams) {
    if (!this.dead && params.damageType === DamageType.Player && params.source?.__type === ObjectType.Player) {
        const src = params.source as Player;
        if (src !== this) {
            fights.add(`${src.__id}-${this.__id}`);
            const def = params.gameSourceType ? GameObjectDefs.typeToDefSafe(params.gameSourceType) : undefined;
            if (def?.type === "gun") hits++;
            else if (def?.type === "vehicle") rammed++;
        }
    }
    const before = this.health;
    const riding = !!this.vehicle;
    const wasDead = this.dead;
    origDamage.call(this, params);
    if (params.gameSourceType === "frostmaw" && !wasDead) {
        mawHealth += before - this.health;
        if (this.dead) mawKills++;
    }
    if (params.gameSourceType === "snowcat_ball" && !wasDead && (this.dead || this.health < before)) {
        catHits++;
        catHealth += before - this.health;
        if (this.dead) catKills++;
    }
    if (params.source === this && this.health < before) {
        const def = params.gameSourceType ? GameObjectDefs.typeToDefSafe(params.gameSourceType) : undefined;
        const how = params.mapSourceType
            ? (riding ? "rode into a barrel" : "stood by a barrel")
            : def?.type === "gun"
            ? "own bullets coming back"
            : def?.type ?? "other";
        const sum = ownFault.get(how) ?? { times: 0, health: 0 };
        ownFault.set(how, { times: sum.times + 1, health: sum.health + before - this.health });
    }
};

const origFreeze = Cold.prototype.freeze;
Cold.prototype.freeze = function(this: Cold) {
    froze++;
    origFreeze.call(this);
};

const origKill = Player.prototype.kill;
Player.prototype.kill = function(this: Player, params: DamageParams) {
    if (!this.dead && currentGame) {
        if (params.source?.__type === ObjectType.Player && fights.has(`${params.source.__id}-${this.__id}`)) {
            fatalFights++;
        }
        if (args.why && params.source?.__type === ObjectType.Player && currentGame.startedTime > 100) {
            // what each side was doing when the kill happened
            const bots = (currentGame.botBarn as unknown as { bots: Array<Record<string, any>> }).bots;
            const killer = bots.find((b) => b.player === params.source);
            const victim = bots.find((b) => b.player === this);
            if (killer && victim) {
                const k = params.source as Player;
                const ready = killer.clock > killer.lootUntil || killer.geared();
                console.log(
                    `     why ${currentGame.startedTime.toFixed(0)}s d=${
                        Math.hypot(k.pos.x - this.pos.x, k.pos.y - this.pos.y).toFixed(0)
                    } killer:${ready ? "ready" : "early"} agg=${killer.aggression.toFixed(1)} ${
                        killer.attacker === this ? "fightback" : "started"
                    } ${killer.chasing ? "chasing" : ""} | victim:${victim.target === k ? "saw-killer" : "blind"} ${
                        victim.retreating ? "retreating" : ""
                    } hp-before? ${victim.attacker === k ? "was-attacked" : ""} ${params.gameSourceType}`,
                );
            }
        }
        if (args.why && params.source === this) {
            const { damageType, amount, gameSourceType, mapSourceType, weaponSourceType } = params;
            const stack = (new Error().stack ?? "").split("\n").slice(2)
                .map((l) => l.match(/at (\S+) .*?(\w+\.ts):(\d+)/)).filter((m) => !!m)
                .map((m) => `${m[1]} ${m[2]}:${m[3]}`).slice(0, 7);
            console.log(
                `     self-kill ${currentGame.startedTime.toFixed(0)}s "${this.name}" health was ${this.health}`,
                JSON.stringify({ damageType, amount, gameSourceType, mapSourceType, weaponSourceType }),
                `holding ${this.activeWeapon}, riding ${!!this.vehicle}, airborne ${this.airborne.toFixed(1)}\n       ${
                    stack.join(" < ")
                }`,
            );
        }
        const star = currentGame.director.star;
        if (star) {
            show.kills++;
            if (star === this || Math.hypot(star.pos.x - this.pos.x, star.pos.y - this.pos.y) < 28) show.killsSeen++;
        }
        const armed = [GameConfig.WeaponSlot.Primary, GameConfig.WeaponSlot.Secondary].some(
            (slot) => !!this.weapons[slot].type,
        );
        deaths.push({
            t: currentGame.startedTime,
            cause: DamageType[params.damageType],
            weapon: params.damageType === DamageType.Player
                ? params.gameSourceType || (params.source?.__type === ObjectType.Player ? "?" : "-")
                : "-",
            victimArmed: armed,
            self: params.source === this,
        });
    }
    return origKill.call(this, params);
};

const CHECKPOINTS = [30, 60, 90, 120, 180, 240, 300, 420, 600, 900];
const DT = 1 / 60;

function runMatch(run: number) {
    deaths = [];
    shots = 0;
    hits = 0;
    rammed = 0;
    catHits = 0;
    catHealth = 0;
    catKills = 0;
    froze = mawHealth = mawKills = 0;
    fights = new Set();
    fatalFights = 0;
    ownFault = new Map();
    const game = new Game(`sim${run}`, {
        mapName: args.map as MapDefKey,
        teamMode: Number(args.team) as TeamMode,
        watch: args.watch,
    });
    currentGame = game;
    const viewer = args.watch ? game.clientBarn.addWatcherClient(new NoOpSocket()).viewer : undefined;
    show = {
        cuts: 0,
        wipes: 0,
        fight: 0,
        anywhere: 0,
        time: 0,
        riding: 0,
        alone: 0,
        kills: 0,
        killsSeen: 0,
        shots: [],
    };
    let star: Player | undefined;
    let starSince = 0;
    if (args.difficulty) game.botBarn.setDifficulty(args.difficulty as BotDifficulty);
    const total = Number(args.bots) + 1;
    for (let i = 0; i < total; i++) game.botBarn.addBot(i);

    const alive: Record<number, number> = {};
    let next = 0;
    const started = performance.now();
    let ticks = 0;
    const walks = new Map<number, { from: Vec2; wanted: number; time: number }>();
    const walked = { all: 0, stuck: 0 };
    const life = args.life ? new LifeMeter(game) : undefined;
    let legendLanded = -1;
    let golemWoke = -1;
    let golemFell = -1;
    let legendOpened = -1;
    while (!game.over && !game.stopped && game.startedTime < Number(args.time)) {
        game.update(DT);
        if (++ticks % 2 === 0) game.netSync();
        life?.update(DT);
        for (const bot of game.botBarn.bots) {
            const { player } = bot;
            if (player.dead || player.aloft || player.vehicle) continue;
            const walk = walks.get(player.__id) ?? { from: v2.copy(player.pos), wanted: 0, time: 0 };
            walks.set(player.__id, walk);
            walk.time += DT;
            walk.wanted += v2.length(player.moveVel) * DT;
            if (walk.time < 2) continue;
            // two seconds of walking, and hardly a step further
            walked.all++;
            if (walk.wanted > 12 && v2.distance(walk.from, player.pos) < 3 && !bot.target) walked.stuck++;
            walks.delete(player.__id);
        }
        if (args.watch && game.started && game.director.star) {
            const now = game.director.star;
            if (now !== star) {
                if (star) {
                    show.cuts++;
                    show.shots.push(game.startedTime - starSince);
                    if (Math.hypot(star.pos.x - now.pos.x, star.pos.y - now.pos.y) > WIPE_DISTANCE) show.wipes++;
                }
                star = now;
                starSince = game.startedTime;
            }
            show.time += DT;
            const foe = (viewer as unknown as { foe?: Player } | undefined)?.foe;
            if (foe) show.fight += DT;
            if (game.botBarn.bots.some((b) => b.target && !b.target.dead && b.visible && !b.player.dead)) {
                show.anywhere += DT;
            }
            if (now.vehicle) show.riding += DT;
            const near = game.playerBarn.livingPlayers.some((p) =>
                p !== now && Math.hypot(p.pos.x - now.pos.x, p.pos.y - now.pos.y) < 28
            );
            if (!foe && !now.vehicle && !near) show.alone += DT;
        }
        if (game.frostGolem.player && golemWoke < 0) golemWoke = game.startedTime;
        if (game.frostGolem.player?.dead && golemFell < 0) golemFell = game.startedTime;
        const legend = game.map.legendaryCrate;
        if (legend && legendLanded < 0) legendLanded = game.startedTime;
        if (legend?.dead && legendOpened < 0) legendOpened = game.startedTime;
        while (next < CHECKPOINTS.length && game.startedTime >= CHECKPOINTS[next]) {
            alive[CHECKPOINTS[next]] = game.playerBarn.livingPlayers.length;
            next++;
        }
    }
    const riders = game.botBarn.bots.map((b) => b.rider.stats).filter((s) => s.rides > 0);
    const sum = (key: keyof (typeof riders)[0]) => riders.reduce((a, s) => a + s[key], 0);
    const sleds = game.vehicleBarn.vehicles;
    const ice = game.iceWalls.stats;
    const walls = game.botBarn.bots.map((b) => b.wall.stats).filter((s) => s.thrown > 0);
    const routes = game.botBarn.nav.stats;
    const length = game.startedTime;
    const realMs = performance.now() - started;
    const left = game.playerBarn.livingPlayers.length;
    game.stop();
    currentGame = null;

    const timeline = CHECKPOINTS.filter((c) => alive[c] !== undefined)
        .map((c) => `${c >= 60 ? `${c / 60}m` : `${c}s`}:${alive[c]}`)
        .join("  ");
    console.log(
        `run ${run + 1}: ${total} players, lasted ${Math.floor(length / 60)}m${
            Math.round(length % 60)
        }s, ${left} left (${(realMs / 1000).toFixed(0)} s to simulate)`,
    );
    console.log(`   alive  ${timeline}`);
    const golem = game.frostGolem.player;
    if (golem) {
        const t = (x: number) => `${Math.floor(x / 60)}m${Math.round(x % 60)}s`;
        console.log(
            `   frost golem: woke ${t(golemWoke)}, ${golem.kills} kills, ${
                golemFell >= 0 ? `fell ${t(golemFell)}` : golem.dead ? "fell" : "still standing"
            }`,
        );
    }
    const dragon = game.iceDragon.stats;
    if (dragon.came >= 0) {
        const t = (x: number) => `${Math.floor(x / 60)}m${Math.round(x % 60)}s`;
        console.log(
            `   ice dragon: came ${t(dragon.came)}, ${dragon.attacks} dives, ${dragon.frozen} hits (${
                dragon.health.toFixed(0)
            } health), ${dragon.kills} kills, ${
                dragon.fell >= 0
                    ? `shot down ${Math.round(dragon.fell - dragon.came)} s later`
                    : dragon.left >= 0
                    ? `flew home with ${
                        Math.round((100 * game.iceDragon.health) / game.iceDragon.maxHealth)
                    }% of its health`
                    : "still flying"
            }`,
        );
    }
    if (legendLanded >= 0) {
        const at = `${Math.floor(legendLanded / 60)}m${Math.round(legendLanded % 60)}s`;
        console.log(
            `   legendary drop: landed ${at}, ${
                legendOpened >= 0 ? `unlocked ${Math.round(legendOpened - legendLanded)} s later` : "never unlocked"
            }`,
        );
    }
    const dogs = game.huskyBarn;
    if (dogs.huskies.length) {
        console.log(
            `   huskies: ${dogs.huskies.length} on the island, ${dogs.stats.friends} made friends, ${dogs.stats.alarms} alarms, ${dogs.stats.digs} things dug up, ${dogs.stats.rides} rides`,
        );
    }
    if (mawHealth || froze) {
        console.log(`   frostmaw: ${froze} frozen solid, ${mawHealth.toFixed(0)} health, ${mawKills} kills`);
    }
    const cats = sleds.filter((s) => s.def.turret);
    if (cats.length) {
        console.log(
            `   snowcats: driven by ${sum("cannon")} bots, ${sum("deck")} on the deck, ${
                sum("shots")
            } shots, ${catHits} hits (${catHealth.toFixed(0)} health), ${catKills} kills, ${
                cats.filter((s) => s.dead).length
            } of ${cats.length} blown up`,
        );
    }
    if (sleds.length) {
        console.log(
            `   snowmobiles: ${sum("rides")} rides by ${riders.length} bots, ${
                sum("time").toFixed(0)
            } s, average speed ${(sum("dist") / Math.max(1, sum("time"))).toFixed(1)}, stuck ${
                sum("stuck")
            } times, ${rammed} people hit, bailed out ${sum("bailed")} times, ${
                sleds.filter((s) => s.dead).length
            } of ${sleds.length} blown up`,
        );
    }

    if (ownFault.size) {
        const parts = [...ownFault].sort((a, b) => b[1].health - a[1].health).map(([how, { times, health }]) =>
            `${how} ${times} times (${health.toFixed(0)} health)`
        );
        console.log(`   hurt themselves: ${parts.join(", ")}`);
    }

    if (ice.walls) {
        const all = (key: keyof (typeof walls)[0]) => walls.reduce((a, s) => a + s[key], 0);
        console.log(
            `   ice walls: ${ice.walls} thrown by ${walls.length} bots, ${ice.blocks} blocks, ${ice.broken} shot to pieces, ${
                all("behind").toFixed(0)
            } s spent behind them, ${all("healed").toFixed(0)} health won back there`,
        );
    }

    console.log(
        `   finding their way: walking on the spot ${
            ((walked.stuck / Math.max(1, walked.all)) * 100).toFixed(1)
        }% of the time, ${routes.searches} routes (${routes.partial} to places nobody can get to), ${
            (routes.ms / ticks).toFixed(2)
        } ms per tick (${routes.worst.toFixed(0)} at worst)`,
    );

    if (args.watch) {
        const lengths = [...show.shots].sort((a, b) => a - b);
        const share = (n: number) => `${((n / Math.max(0.1, show.time)) * 100).toFixed(0)}%`;
        console.log(
            `   camera: ${show.cuts} cuts (${show.wipes} with a wipe), shots of ${
                (show.time / Math.max(1, show.cuts + 1)).toFixed(1)
            } s on average (${lengths[0]?.toFixed(1)} to ${lengths.at(-1)?.toFixed(1)}), a fight on screen ${
                share(show.fight)
            } of the time (somewhere on the map ${share(show.anywhere)}), a ride ${
                share(show.riding)
            }, nobody else around ${share(show.alone)}, ${show.killsSeen} of ${show.kills} kills seen`,
        );
    }

    const byCause = new Map<string, number>();
    for (const d of deaths) {
        const key = d.cause === "Player" ? d.weapon : d.cause.toLowerCase();
        byCause.set(key, (byCause.get(key) ?? 0) + 1);
    }
    const causes = [...byCause.entries()].sort((a, b) => b[1] - a[1]);
    console.log(`   killed by  ${causes.map(([k, n]) => `${k} ${n}`).join(", ")}`);
    const selfKills = deaths.filter((d) => d.self);
    if (selfKills.length) {
        console.log(`   killed themselves: ${selfKills.length} (${selfKills.map((d) => d.weapon).join(", ")})`);
    }
    const first = deaths.filter((d) => d.t < 60);
    console.log(
        `   first minute: ${first.length} deaths, ${first.filter((d) => !d.victimArmed).length} of them had no gun`,
    );
    console.log(
        `   aim: ${shots} bullets, ${((hits / Math.max(1, shots)) * 100).toFixed(0)}% hit;  fights: ${fights.size}, ${
            ((fatalFights / Math.max(1, fights.size)) * 100).toFixed(0)
        }% ended in a kill`,
    );
    if (life) console.log(life.report().map((l) => `   ${l}`).join("\n"));
    if (args.verbose) {
        for (const d of deaths) {
            console.log(
                `     ${d.t.toFixed(1).padStart(6)}s  ${d.cause} ${d.weapon} ${d.victimArmed ? "" : "(unarmed)"}${
                    d.self ? " (self)" : ""
                }`,
            );
        }
    }
    return { length, alive };
}

const results: Array<ReturnType<typeof runMatch>> = [];
for (let i = 0; i < Number(args.runs); i++) {
    results.push(runMatch(i));
}
if (results.length > 1) {
    const avg = (c: number) => {
        const vals = results.map((r) => r.alive[c]).filter((v) => v !== undefined);
        return vals.length === results.length ? (vals.reduce((a, b) => a + b, 0) / vals.length).toFixed(1) : "-";
    };
    console.log(`average alive  ${CHECKPOINTS.map((c) => `${c >= 60 ? `${c / 60}m` : `${c}s`}:${avg(c)}`).join("  ")}`);
    console.log(
        `average length ${(results.reduce((a, r) => a + r.length, 0) / results.length / 60).toFixed(1)} min`,
    );
}
process.exit(0);
