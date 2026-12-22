import { afterEach, describe, expect, test, vi } from "vitest";
import { ReplayStory, type StoryOptions } from "../../client/src/replayStory.ts";
import { mp4, type Sample } from "../../client/src/saveFilm.ts";
import type { Game } from "../../server/src/game/game.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { ReplayRecorder } from "../../server/src/game/replay.ts";
import { DamageType, TeamMode } from "../../shared/gameConfig.ts";
import * as net from "../../shared/net/net.ts";
import { ReplayEventType } from "../../shared/net/replayMsg.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";
import "./testHelpers.ts";

/** there and back, the way it goes to a client */
function sent(msg: net.ReplayMsg) {
    const out = new net.MsgStream(new ArrayBuffer(65536));
    out.serializeMsg(net.MsgType.Replay, msg);
    const bytes = out.getBuffer();
    const back = new net.MsgStream(bytes.slice());
    expect(back.deserializeMsgType()).toBe(net.MsgType.Replay);
    const read = new net.ReplayMsg();
    read.deserialize(back.getStream());
    return { read, bytes: bytes.length };
}

const track = (id: number, points: Vec2[], from = 0) => ({
    id,
    from,
    points,
    riding: points.map(() => false),
});
const kill = (time: number, targetId: number, killerId = 0, pos = v2.create(50, 50)) => ({
    time,
    pos,
    targetId,
    killerId,
    damageType: DamageType.Player,
    itemType: "",
    mapType: "",
});

/** four people and the golem, 100 seconds; 1 wins, 2 gets the third place */
function match() {
    const msg = new net.ReplayMsg();
    msg.interval = 1;
    msg.length = 100;
    msg.over = true;
    msg.winnerId = 1;
    msg.total = 5;
    const walk = (seconds: number, at: Vec2, step = v2.create(1, 0)) =>
        Array.from({ length: seconds }, (_, i) => v2.add(at, v2.mul(step, i)));
    msg.tracks = [
        track(1, walk(101, v2.create(100, 100))),
        track(2, walk(61, v2.create(300, 100))),
        track(3, walk(31, v2.create(100, 300))),
        track(4, walk(91, v2.create(300, 300))),
        track(9, walk(40, v2.create(200, 200)), 41),
    ];
    msg.kills = [
        kill(30.5, 3, 2, v2.create(130, 301)),
        kill(60.5, 2, 1, v2.create(360, 101)),
        kill(80.5, 9, 4, v2.create(240, 200)),
        kill(90.5, 4, 1, v2.create(390, 301)),
    ];
    msg.gas = Array.from({ length: 101 }, (_, i) => ({ pos: v2.create(256, 256), rad: 400 - i * 3.5 }));
    msg.safe = [{ time: 0, pos: v2.create(256, 256), rad: 200 }, { time: 50, pos: v2.create(230, 256), rad: 60 }];
    msg.events = [{ type: ReplayEventType.Golem, time: 41, pos: v2.create(200, 200), id: 9 }];
    return msg;
}

const words = {
    youGot: "You got {0}",
    gotYou: "{0} got you",
    got: "{0} got {1}",
    golemWakes: "wakes",
    golemFalls: "falls",
    legendary: "legendary",
};
const story = (options: Partial<StoryOptions> = {}, msg = match()) =>
    new ReplayStory(msg, { me: 2, mates: [], width: 512, height: 512, nameOf: (id) => `p${id}`, words, ...options });

describe("message", () => {
    test("arrives as it was sent", () => {
        const msg = match();
        msg.tracks[0].riding[5] = true;
        msg.kills[0].itemType = "mp5";
        const { read } = sent(msg);
        expect(read.tracks.map((t) => [t.id, t.from, t.points.length])).toEqual(
            msg.tracks.map((t) => [t.id, t.from, t.points.length]),
        );
        expect(read.tracks[0].riding).toEqual(msg.tracks[0].riding);
        for (const [i, pos] of msg.tracks[4].points.entries()) {
            expect(v2.distance(read.tracks[4].points[i], pos)).toBeLessThan(0.5);
        }
        expect(read.kills.map((k) => [k.targetId, k.killerId, k.damageType, k.itemType])).toEqual(
            msg.kills.map((k) => [k.targetId, k.killerId, k.damageType, k.itemType]),
        );
        expect(read.kills[3].time).toBeCloseTo(90.5, 1);
        expect(read.gas).toHaveLength(101);
        expect(read.gas[100].rad).toBeCloseTo(50, 0);
        expect(read.safe[1].time).toBeCloseTo(50, 1);
        expect(read.events[0]).toMatchObject({ type: ReplayEventType.Golem, id: 9 });
        expect([read.interval, read.over, read.winnerId, read.total]).toEqual([1, true, 1, 5]);
    });
});

describe("recorder", () => {
    afterEach(() => vi.restoreAllMocks());

    function start(people: number) {
        const game = createGame(TeamMode.Solo, "test_normal");
        const players = Array.from(
            { length: people },
            (_, i) => game.playerBarn.addTestPlayer({ pos: v2.create(60 + i * 12, 60) }),
        );
        game.started = true;
        return { game, players };
    }
    const fall = (player: Player, source?: Player) =>
        player.kill({ damageType: DamageType.Player, dir: v2.create(1, 0), amount: 100, source });
    const message = (game: Game, player: Player) => game.replay.messageFor(player.client);

    test("takes a frame a second, and every kill", () => {
        const { game, players } = start(4);
        game.step(3.5);
        v2.set(players[1].pos, v2.create(100, 100));
        game.step(1);
        fall(players[1], players[0]);
        game.step(2);
        const msg = message(game, players[0]);
        expect(msg.gas).toHaveLength(7);
        const [first, second] = [0, 1].map((i) => msg.tracks.find((t) => t.id === players[i].__id)!);
        expect(first.points).toHaveLength(7);
        expect(second.points).toHaveLength(5);
        expect(v2.distance(second.points[3], v2.create(72, 60))).toBeLessThan(1);
        expect(v2.distance(second.points[4], v2.create(100, 100))).toBeLessThan(1);
        expect(msg.kills).toMatchObject([{ targetId: players[1].__id, killerId: players[0].__id }]);
    });

    test("does not give away who is still playing until the match is over", () => {
        const { game, players } = start(4);
        game.step(2);
        fall(players[0], players[1]);
        game.step(0.5);
        const ids = (msg: net.ReplayMsg) => msg.tracks.map((t) => t.id).sort((a, b) => a - b);
        // yourself, and whoever got you
        expect(ids(message(game, players[0]))).toEqual([players[0].__id, players[1].__id]);
        // bots are nobody's secret
        players[2].client.isAiBot = true;
        expect(ids(message(game, players[0]))).toEqual([0, 1, 2].map((i) => players[i].__id));
        fall(players[1]);
        fall(players[2]);
        game.step(0.1);
        expect(game.over).toBe(true);
        const whole = message(game, players[0]);
        expect(ids(whole)).toEqual(players.map((p) => p.__id));
        expect(whole.winnerId).toBe(players[3].__id);
    });

    test("comes with your results, and once more when the match is over", () => {
        const { game, players } = start(3);
        const got = players.map((p) => {
            vi.spyOn(p.client.socket, "closed").mockReturnValue(false);
            return vi.spyOn(p.client, "sendInstantMsg").mockImplementation(() => {});
        });
        const count = () => got.map((s) => s.mock.calls.filter(([type]) => type === net.MsgType.Replay).length);
        game.step(2);
        fall(players[0]);
        game.step(0.2);
        expect(count()).toEqual([1, 0, 0]);
        fall(players[1]);
        game.step(0.2);
        expect(count()).toEqual([2, 1, 1]);
    });

    test("a long match with a full lobby still fits into one message", () => {
        const people = Array.from({ length: 80 }, (_, i) => ({
            __id: i + 1,
            pos: v2.create((i * 37) % 700, (i * 91) % 700),
            vehicle: null,
            client: {},
        }));
        const fake = {
            started: true,
            over: false,
            startedTime: 0,
            playerBarn: { livingPlayers: people, contenders: people },
            gas: { currentPos: v2.create(300, 300), currentRad: 300, posNew: v2.create(300, 300), radNew: 100 },
            map: { legendaryCrate: null },
            frostGolem: { player: null },
        };
        const recorder = new ReplayRecorder(fake as unknown as Game);
        for (let t = 0; t <= 900; t += 0.5) {
            fake.startedTime = t;
            recorder.update();
        }
        fake.over = true;
        const { read, bytes } = sent(recorder.messageFor({ player: undefined } as never));
        expect(bytes).toBeLessThan(50000);
        expect(read.interval).toBeGreaterThan(1);
        // nothing is missing, only further apart
        expect(read.tracks).toHaveLength(80);
        expect(read.gas.length * read.interval).toBeGreaterThan(895);
        for (const t of read.tracks) expect(t.points).toHaveLength(read.gas.length);
    });
});

describe("story", () => {
    test("knows who is who and who came where", () => {
        const s = story();
        const cast = Object.fromEntries(s.players.map((p) => [p.id, p.cast]));
        expect(cast).toEqual({ 1: "killer", 2: "me", 3: "other", 4: "other", 9: "golem" });
        // the golem takes nobody's place
        expect(s.total).toBe(4);
        expect(s.standings().map((p) => [p.id, p.rank, p.kills])).toEqual([[1, 1, 2], [4, 2, 1], [2, 3, 1], [3, 4, 0]]);
        expect([0, 31, 61, 81, 95].map((t) => s.aliveAt(t))).toEqual([4, 3, 2, 2, 1]);
        // watched, it is about the winner
        expect(story({ me: 0 }).playerById(1)!.cast).toBe("me");
    });

    test("its clock runs one way, slower around what matters to you, and ends on time", () => {
        const s = story();
        expect(s.duration).toBeGreaterThan(10);
        expect(s.duration).toBeLessThan(40);
        expect(s.timeAt(0)).toBe(0);
        expect(s.timeAt(s.duration)).toBe(100);
        let last = -1;
        for (let clock = 0; clock <= s.duration; clock += 0.05) {
            const time = s.timeAt(clock);
            expect(time).toBeGreaterThanOrEqual(last);
            expect(s.clockAt(time)).toBeCloseTo(clock, 3);
            last = time;
        }
        // your death at 60.5
        expect(s.rateAt(s.clockAt(60.5))).toBeLessThan(s.rateAt(s.clockAt(15)) * 0.7);
    });

    test("people are where they were, and gone when they fell", () => {
        const s = story();
        const three = s.playerById(3)!;
        expect(s.posAt(three, 10.5)!.x).toBeCloseTo(110.5, 1);
        expect(s.posAt(three, 30.5)).toEqual(v2.create(130, 301));
        expect(s.posAt(three, 31)).toBeNull();
        expect(s.posAt(s.playerById(9)!, 20)).toBeNull();
        expect(s.posAt(s.playerById(9)!, 45)).not.toBeNull();
        expect(s.distance(three).foot).toBeCloseTo(30, 1);
        // a jump across the map is not a walk
        const msg = match();
        msg.tracks[2].points = msg.tracks[2].points.map((p, i) => (i < 15 ? p : v2.add(p, v2.create(0, 180))));
        const jumped = story({}, msg);
        const at = jumped.posAt(jumped.playerById(3)!, 14.4)!;
        expect(at.y).toBeCloseTo(300, 1);
        expect(jumped.distance(jumped.playerById(3)!).foot).toBeCloseTo(29, 1);
    });

    test("the picture never leaves the map, and never loses you", () => {
        for (const me of [0, 2, 3]) {
            const s = story({ me });
            for (let clock = 0; clock <= s.duration; clock += 0.1) {
                const view = s.viewAt(clock);
                expect(view.half).toBeLessThanOrEqual(256.001);
                for (const [at, size] of [[view.x, 512], [view.y, 512]]) {
                    expect(at - view.half).toBeGreaterThan(-0.01);
                    expect(at + view.half).toBeLessThan(size + 0.01);
                }
                const you = s.me && s.posAt(s.me, s.timeAt(clock));
                if (!you) continue;
                expect(Math.abs(you.x - view.x)).toBeLessThan(view.half);
                expect(Math.abs(you.y - view.y)).toBeLessThan(view.half);
            }
        }
    });

    test("says what happened", () => {
        const s = story();
        const at = (time: number) => s.captionAt(s.clockAt(time) + 0.01, 1.7)?.text;
        expect(at(30.5)).toBe("You got p3");
        expect(at(41)).toBe("wakes");
        expect(at(60.4)).toBe("p1 got you");
        expect(at(80.5)).toBe("falls");
        expect(story({ me: 0 }).captions.map((c) => c.text)).toContain("p1 got p4");
    });

    test("a match that has only just begun is no problem", () => {
        const msg = new net.ReplayMsg();
        const s = story({}, msg);
        expect(s.duration).toBeGreaterThan(0);
        expect(s.standings()).toEqual([]);
        expect(s.gasAt(0)).toBeNull();
        expect(s.viewAt(0.1).half).toBeCloseTo(256);
    });
});

describe("video file", () => {
    /** the boxes of an mp4, by name */
    function boxes(data: Uint8Array, from = 0, to = data.length) {
        const found: Array<{ name: string; from: number; to: number }> = [];
        const view = new DataView(data.buffer, data.byteOffset);
        for (let at = from; at < to;) {
            const size = view.getUint32(at);
            found.push({ name: String.fromCharCode(...data.subarray(at + 4, at + 8)), from: at + 8, to: at + size });
            at += size;
        }
        return found;
    }
    const file = (samples: Sample[]) => {
        const parts = mp4({ width: 1080, height: 1080, rate: 60, setup: new Uint8Array([1, 100, 0, 42]), samples });
        const data = new Uint8Array(parts.reduce((sum, p) => sum + p.length, 0));
        let at = 0;
        for (const part of parts) {
            data.set(part, at);
            at += part.length;
        }
        return data;
    };
    /** the way down to one box */
    const find = (data: Uint8Array, path: string) => {
        let box = { name: "", from: 0, to: data.length };
        for (const name of path.split("/")) box = boxes(data, box.from, box.to).find((b) => b.name === name)!;
        return new DataView(data.buffer, box.from, box.to - box.from);
    };
    const sample = (i: number, at = i): Sample => ({ data: new Uint8Array(10 + i).fill(i + 1), key: i % 3 === 0, at });

    test("holds every picture where the table says it is", () => {
        const samples = Array.from({ length: 7 }, (_, i) => sample(i));
        const data = file(samples);
        expect(boxes(data).map((b) => b.name)).toEqual(["ftyp", "moov", "mdat"]);
        const table = "moov/trak/mdia/minf/stbl";
        expect(
            boxes(
                data,
                ...(() => {
                    const stbl = find(data, table);
                    return [stbl.byteOffset, stbl.byteOffset + stbl.byteLength] as const;
                })(),
            ).map((b) => b.name),
        ).toEqual(["stsd", "stts", "stss", "stsc", "stsz", "stco"]);
        let at = find(data, `${table}/stco`).getUint32(8);
        const sizes = find(data, `${table}/stsz`);
        expect(sizes.getUint32(8)).toBe(7);
        samples.forEach((s, i) => {
            const size = sizes.getUint32(12 + i * 4);
            expect([...data.subarray(at, at + size)]).toEqual([...s.data]);
            at += size;
        });
        expect(at).toBe(data.length);
        const keys = find(data, `${table}/stss`);
        expect([0, 1, 2].map((i) => keys.getUint32(8 + i * 4))).toEqual([1, 4, 7]);
        // seven pictures at sixty a second
        const time = find(data, "moov/trak/mdia/mdhd");
        expect(time.getUint32(16) / time.getUint32(12)).toBeCloseTo(7 / 60);
    });

    test("puts pictures that come out of order back in order", () => {
        const data = file([sample(0, 0), sample(1, 2), sample(2, 1), sample(3, 3)]);
        const late = find(data, "moov/trak/mdia/minf/stbl/ctts");
        const shown = [0, 1, 2, 3].map((i) => i * 1000 + late.getUint32(12 + i * 8));
        expect(shown).toEqual([1000, 3000, 2000, 4000]);
    });
});
