import { Action, WeaponSlot } from "../../shared/gameConfig.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";

//
// Hints for somebody who plays for the first time: how to walk, where the guns are, how to
// shoot, heal and get out of the way of the red zone. One at a time, and only what they seem to
// need right now: who does it by themselves never reads about it.
// (No page here, so that the tests can use it: hints.ts looks at the match and shows them.)
//

export type LessonId =
    | "zone"
    | "heal"
    | "reload"
    | "equip"
    | "move"
    | "gun"
    | "crates"
    | "shoot"
    | "boost"
    | "throw"
    | "swap"
    | "map";

/** a gun somebody carries */
export interface GunSight {
    loaded: number;
    /** how many fit in */
    size: number;
    /** more bullets for it in the backpack */
    spare: number;
}

/** what the hints look at, once a frame */
export interface Sight {
    /** on their own feet, able to act, and nothing open over the match */
    free: boolean;
    pos: Vec2;
    action: Action;
    /** the medicine they are taking */
    using: string;
    health: number;
    boost: number;
    /** what is in the hands */
    slot: WeaponSlot;
    /** in the first two slots */
    guns: Array<GunSight | undefined>;
    /** in the middle of a punch */
    punching: boolean;
    /** a gun lies on the ground where they can see it */
    gunNear: boolean;
    bandages: number;
    medkits: number;
    drinks: number;
    throwables: number;
    /** where they stand the red zone will be, and it is on its way */
    late: boolean;
    bigMap: boolean;
}

/** what they did so far in this match */
class Doings {
    walked = 0;
    punches = 0;
    shots = 0;
    /** seconds without a shot or a scratch */
    calm = 0;
    /** seconds on the ground */
    here = 0;
    gotAway = false;
    swapped = false;
    private last?: Sight;

    update(dt: number, now: Sight) {
        this.here += dt;
        this.calm += dt;
        const { last } = this;
        this.last = now;
        if (!last) return;
        const step = v2.distance(last.pos, now.pos);
        // (a leap is a geyser, stairs or the owner menu)
        if (step < 2) this.walked += step;
        if (now.punching && !last.punching) this.punches++;
        if (now.health < last.health) this.calm = 0;
        if (last.late && !now.late) this.gotAway = true;
        if (last.slot !== now.slot && last.slot <= WeaponSlot.Secondary && now.slot <= WeaponSlot.Secondary) {
            this.swapped = true;
        }
        for (const i of [0, 1]) {
            const [before, after] = [last.guns[i], now.guns[i]];
            if (before && after && after.loaded < before.loaded) {
                this.shots++;
                this.calm = 0;
            }
        }
    }

    /** nothing is shooting at them and nothing is on fire: time to read */
    get quiet() {
        return this.calm > 6;
    }
}

interface Lesson {
    id: LessonId;
    /** how long it has to be needed before anybody says something */
    patience: number;
    needed(now: Sight, so: Doings): boolean;
    learned(now: Sight, so: Doings): boolean;
}

const inHand = (now: Sight) => now.guns[now.slot];
const armed = (now: Sight) => !!(now.guns[0] || now.guns[1]);
const both = (now: Sight) => !!(now.guns[0] && now.guns[1]);
const isLow = (gun?: GunSight) => !!gun && gun.spare > 0 && gun.loaded > 0 && gun.loaded <= gun.size * 0.4;
const reloading = (now: Sight) => now.action === Action.Reload || now.action === Action.ReloadAlt;

/** the most urgent first */
export const LESSONS: Lesson[] = [
    {
        id: "zone",
        patience: 0.5,
        needed: (now) => now.late,
        learned: (_, so) => so.gotAway,
    },
    {
        id: "heal",
        patience: 1.5,
        needed: (now) => now.health < 70 && now.bandages + now.medkits > 0 && now.action === Action.None,
        learned: (now) => now.using === "bandage" || now.using === "healthkit",
    },
    {
        // (an empty gun reloads by itself: this is about not waiting for that)
        id: "reload",
        patience: 0.5,
        needed: (now, so) => so.calm > 2 && now.action === Action.None && isLow(inHand(now)),
        learned: (now) => reloading(now) && (inHand(now)?.loaded ?? 0) > 0,
    },
    {
        id: "equip",
        patience: 4,
        needed: (now) => armed(now) && !inHand(now) && now.slot !== WeaponSlot.Throwable,
        learned: (now) => !!inHand(now),
    },
    {
        id: "move",
        patience: 2.5,
        needed: () => true,
        learned: (_, so) => so.walked > 5,
    },
    {
        id: "gun",
        patience: 0.6,
        needed: (now) => !armed(now) && now.gunNear,
        learned: armed,
    },
    {
        id: "crates",
        patience: 5,
        needed: (now) => !armed(now),
        learned: (now, so) => so.punches >= 5 || armed(now),
    },
    {
        id: "shoot",
        patience: 5,
        needed: (now) => (inHand(now)?.loaded ?? 0) > 0,
        learned: (_, so) => so.shots >= 3,
    },
    {
        id: "boost",
        patience: 3,
        needed: (now, so) => now.drinks > 0 && now.boost < 5 && so.quiet && now.action === Action.None,
        learned: (now) => now.using === "soda" || now.using === "painkiller",
    },
    {
        id: "throw",
        patience: 6,
        needed: (now, so) => now.throwables > 0 && so.quiet,
        learned: (now) => now.slot === WeaponSlot.Throwable,
    },
    {
        id: "swap",
        patience: 6,
        needed: (now, so) => both(now) && so.quiet,
        learned: (_, so) => so.swapped,
    },
    {
        id: "map",
        patience: 4,
        needed: (_, so) => so.here > 40 && so.quiet,
        learned: (now) => now.bigMap,
    },
];

/** seconds a hint stays, at most, and how long it then leaves them alone */
const STAY = 9;
const REST = 25;
/** the shortest time a hint is up, so that it can be read */
const GLANCE = 1.5;
/** after so many times it will not help any more either */
export const ENOUGH = 4;

/** how often each hint was up, over all matches; `DONE` when they know it */
export type Learned = Partial<Record<LessonId, number>>;
export const DONE = -1;

export class Lessons {
    private so = new Doings();
    private needed = new Map<LessonId, number>();
    private rested = new Map<LessonId, number>();
    private showing?: { id: LessonId; time: number };

    /** @param onChange something was learned or shown: keep it */
    constructor(private learned: Learned, private onChange: () => void = () => {}) {}

    private over(id: LessonId) {
        const count = this.learned[id] ?? 0;
        return count === DONE || count >= ENOUGH;
    }

    /** the hint to show now, and the one that was just learned while it was up */
    update(dt: number, now: Sight): { hint?: LessonId; well?: LessonId } {
        for (const [id, time] of this.rested) this.rested.set(id, time - dt);
        // (whoever opens the map has learned that, even though the match is out of sight then)
        if (now.bigMap && !this.over("map")) this.know("map");
        if (!now.free) {
            this.showing = undefined;
            this.needed.clear();
            return {};
        }

        this.so.update(dt, now);
        let well: LessonId | undefined;
        for (const lesson of LESSONS) {
            const { id } = lesson;
            if (this.over(id) && this.showing?.id !== id) continue;
            if (lesson.learned(now, this.so)) {
                this.know(id);
                if (this.showing?.id === id) {
                    well = id;
                    this.showing = undefined;
                }
                this.needed.delete(id);
                continue;
            }
            this.needed.set(id, lesson.needed(now, this.so) ? (this.needed.get(id) ?? 0) + dt : 0);
        }
        // (a moment to enjoy it before the next one)
        if (well) return { well };

        const { showing } = this;
        if (showing) {
            showing.time += dt;
            const stale = !this.needed.get(showing.id) && showing.time > GLANCE;
            if (stale || showing.time > STAY) {
                if (!stale) this.rested.set(showing.id, REST);
                this.showing = undefined;
            }
        }
        const next = LESSONS.find(({ id, patience }) =>
            !this.over(id) && (this.needed.get(id) ?? 0) >= patience && (this.rested.get(id) ?? 0) <= 0
        );
        if (next && this.isAhead(next.id)) {
            this.showing = { id: next.id, time: 0 };
            this.learned[next.id] = (this.learned[next.id] ?? 0) + 1;
            this.onChange();
        }
        return { hint: this.showing?.id };
    }

    private isAhead(id: LessonId) {
        const place = (of: LessonId) => LESSONS.findIndex((lesson) => lesson.id === of);
        return !this.showing || place(id) < place(this.showing.id);
    }

    private know(id: LessonId) {
        this.learned[id] = DONE;
        this.onChange();
    }
}
