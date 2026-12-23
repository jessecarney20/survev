import { beforeEach, describe, expect, test } from "vitest";
import { DONE, ENOUGH, type Learned, type LessonId, LESSONS, Lessons, type Sight } from "../../client/src/lessons.ts";
import { Action, WeaponSlot } from "../../shared/gameConfig.ts";
import { v2 } from "../../shared/utils/v2.ts";

const STEP = 0.1;
const gun = (loaded = 30, spare = 90) => ({ loaded, size: 30, spare });

let learned: Learned;
let saved: number;
let lessons: Lessons;
let now: Sight;

/** knows everything but these */
const only = (...ids: LessonId[]) => {
    for (const { id } of LESSONS) learned[id] = ids.includes(id) ? undefined : DONE;
};

beforeEach(() => {
    learned = {};
    saved = 0;
    lessons = new Lessons(learned, () => saved++);
    now = {
        free: true,
        pos: v2.create(100, 100),
        action: Action.None,
        using: "",
        health: 100,
        boost: 0,
        slot: WeaponSlot.Melee,
        guns: [undefined, undefined],
        punching: false,
        gunNear: false,
        bandages: 0,
        medkits: 0,
        drinks: 0,
        throwables: 0,
        late: false,
        bigMap: false,
    };
});

/** lets time pass; the hint that is up at the end, and every one that came up */
const pass = (seconds: number, each?: (i: number) => void) => {
    const seen: LessonId[] = [];
    const well: LessonId[] = [];
    let hint: LessonId | undefined;
    for (let i = 0; i < Math.round(seconds / STEP); i++) {
        each?.(i);
        const told = lessons.update(STEP, { ...now, pos: v2.copy(now.pos), guns: now.guns.map((g) => g && { ...g }) });
        if (told.hint && told.hint !== seen.at(-1)) seen.push(told.hint);
        if (told.well) well.push(told.well);
        hint = told.hint;
    }
    return { hint, seen, well };
};
const walk = () => (now.pos = v2.add(now.pos, v2.create(0.5, 0)));
const punch = (i: number) => (now.punching = i % 4 < 2);

describe("hints for new players", () => {
    test("who stands around is told how to walk, and praised when they do", () => {
        expect(pass(2).hint).toBeUndefined();
        expect(pass(1).hint).toBe("move");
        expect(pass(2, walk)).toMatchObject({ well: ["move"] });
        expect(learned.move).toBe(DONE);
    });

    test("who does it by themselves never reads about it", () => {
        const { seen } = pass(30, (i) => {
            walk();
            if (i > 20) punch(i);
        });
        expect(seen).toEqual([]);
        expect(learned).toMatchObject({ move: DONE, crates: DONE });
    });

    test("being thrown by a geyser or put somewhere else is not walking", () => {
        only("move");
        pass(5, () => (now.pos = v2.add(now.pos, v2.create(3, 0))));
        expect(learned.move).not.toBe(DONE);
    });

    test("without a gun: look for one in crates, or take the one that lies there", () => {
        only("crates", "gun");
        expect(pass(6).hint).toBe("crates");
        now.gunNear = true;
        expect(pass(1).hint).toBe("gun");
        now.guns[0] = gun();
        expect(pass(0.2).well).toEqual(["gun"]);
        expect(learned).toMatchObject({ gun: DONE, crates: DONE });
    });

    test("a gun on the back wants to be in the hands, and then to be fired", () => {
        only("equip", "shoot");
        now.guns[1] = gun();
        expect(pass(5).hint).toBe("equip");
        now.slot = WeaponSlot.Secondary;
        expect(pass(0.2).well).toEqual(["equip"]);
        expect(pass(6).hint).toBe("shoot");
        now.guns[1]!.loaded--;
        pass(0.2);
        now.guns[1]!.loaded--;
        expect(pass(0.2).well).toEqual([]);
        now.guns[1]!.loaded--;
        expect(pass(0.2).well).toEqual(["shoot"]);
    });

    test("another gun with fewer bullets is not a shot", () => {
        only("shoot");
        now.slot = WeaponSlot.Primary;
        pass(4, (i) => (now.guns[0] = i % 2 ? undefined : gun(30 - i / 2)));
        expect(learned.shoot).not.toBe(DONE);
    });

    test("hurt and carrying something against it", () => {
        only("heal");
        now.health = 60;
        expect(pass(10).hint).toBeUndefined();
        now.bandages = 5;
        expect(pass(2).hint).toBe("heal");
        now.action = Action.UseItem;
        now.using = "soda";
        expect(pass(0.2).well).toEqual([]);
        now.using = "bandage";
        pass(0.2);
        expect(learned.heal).toBe(DONE);
    });

    test("reloading in a calm moment, not only when the gun does it by itself", () => {
        only("reload");
        now.slot = WeaponSlot.Primary;
        now.guns[0] = gun(20);
        expect(pass(5).hint).toBeUndefined();
        now.guns[0].loaded = 0;
        now.action = Action.Reload;
        expect(pass(3).seen).toEqual([]);
        expect(learned.reload).not.toBe(DONE);
        now.action = Action.None;
        now.guns[0] = gun(9);
        expect(pass(3).hint).toBe("reload");
        now.action = Action.Reload;
        expect(pass(0.2).well).toEqual(["reload"]);
    });

    test("no reading while bullets fly", () => {
        only("reload", "boost", "swap");
        now.slot = WeaponSlot.Primary;
        now.guns = [gun(9), gun()];
        now.drinks = 1;
        expect(pass(20, (i) => (now.health = 100 - (i % 10))).seen).toEqual([]);
        now.health = 90;
        expect(pass(12).seen.length).toBeGreaterThan(0);
    });

    test("the red zone comes before everything else", () => {
        now.gunNear = true;
        expect(pass(4).hint).toBe("move");
        now.late = true;
        expect(pass(0.7).hint).toBe("zone");
        now.late = false;
        expect(pass(0.2).well).toEqual(["zone"]);
    });

    test("a hint goes away when it is not needed any more, and after a while", () => {
        only("gun");
        now.gunNear = true;
        pass(1);
        now.gunNear = false;
        expect(pass(2).hint).toBeUndefined();
        now.gunNear = true;
        expect(pass(1).hint).toBe("gun");
        expect(pass(10).hint).toBeUndefined();
        expect(pass(20).seen).toEqual([]);
        expect(pass(8).seen).toEqual(["gun"]);
    });

    test("nothing over a menu, the results or a ride, and it starts over afterwards", () => {
        expect(pass(3).hint).toBe("move");
        now.free = false;
        expect(pass(10).seen).toEqual([]);
        now.free = true;
        expect(pass(2).seen).toEqual([]);
        expect(pass(1).hint).toBe("move");
    });

    test("opening the big map counts, although nothing is shown then", () => {
        only("map");
        now.bigMap = true;
        now.free = false;
        pass(0.1);
        expect(learned.map).toBe(DONE);
        expect(saved).toBe(1);
    });

    test("after a few times it gives up, also over several matches", () => {
        only("move");
        for (let match = 0; match < ENOUGH; match++) {
            lessons = new Lessons(learned, () => saved++);
            expect(pass(4).seen).toEqual(["move"]);
        }
        expect(learned.move).toBe(ENOUGH);
        lessons = new Lessons(learned, () => saved++);
        expect(pass(60).seen).toEqual([]);
        expect(saved).toBe(ENOUGH);
    });

    test("the last time still ends with the praise", () => {
        only("move");
        learned.move = ENOUGH - 1;
        expect(pass(3).hint).toBe("move");
        expect(pass(2, walk).well).toEqual(["move"]);
    });
});
