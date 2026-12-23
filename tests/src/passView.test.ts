import { describe, expect, test } from "vitest";
import {
    comingUp,
    contents,
    firstLook,
    neighbour,
    type PassNow,
    priceText,
    prizeState,
    readyPrizes,
} from "../../client/src/ui/passView.ts";
import { PassOnly } from "../../shared/defs/gameObjects/passDefs.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { passUtil } from "../../shared/utils/passUtil.ts";

//
// What the battle pass shows, and in which state.
//

const type = "pass_long_night";
const now = (more: Partial<PassNow> = {}): PassNow => ({ type, level: 5, premium: false, claimed: [], ...more });
const prize = (key: string) => passUtil.prizes(type).find((prize) => prize.key === key)!;
const last = passUtil.getPassMaxLevel(type);

describe("A reward", () => {
    test("can be taken from its level on", () => {
        expect(prizeState(prize("f5"), now())).toBe("ready");
        expect(prizeState(prize("f5"), now({ level: 4 }))).toBe("ahead");
        expect(prizeState(prize("f5"), now({ claimed: ["f5"] }))).toBe("taken");
    });

    test("on the premium row is locked until they buy it", () => {
        expect(prizeState(prize("p1"), now())).toBe("locked");
        expect(prizeState(prize("p1"), now({ premium: true }))).toBe("ready");
        expect(prizeState(prize("p50"), now({ premium: true }))).toBe("ahead");
        // (taken back with the money, but what they have they have)
        expect(prizeState(prize("p1"), now({ claimed: ["p1"] }))).toBe("taken");
    });

    test("counts as ready exactly when the server would hand it out", () => {
        for (const premium of [false, true]) {
            for (const level of [1, 7, 25, last]) {
                const here = now({ level, premium, claimed: level > 1 ? ["f2", "p1"] : [] });
                const server = { xp: passUtil.xpForLevel(type, level), premium, claimed: here.claimed };
                expect(readyPrizes(here)).toEqual(passUtil.claimable(type, server));
                expect(readyPrizes(here).length > 0).toBe(level > 1 || premium);
            }
        }
    });
});

describe("The start screen", () => {
    test("shows the best of the next levels, in the order they come", () => {
        for (let level = 1; level <= last; level++) {
            const next = comingUp(now({ level }), 3);
            expect(next.length).toBeLessThanOrEqual(3);
            for (const prize of next) {
                expect(prize.level).toBeGreaterThanOrEqual(level);
                expect(prize.level).toBeLessThan(level + 10);
            }
            expect(next.map((p) => p.level)).toEqual(next.map((p) => p.level).toSorted((a, b) => a - b));
        }
        // the season's own skins come first
        expect(comingUp(now({ level: 1 }), 3).map((p) => p.item)).toEqual([
            "outfitEmberFox",
            "outfitLamplighter",
            "outfitSnowOwl",
        ]);
        // and coins only when there is nothing else
        expect(comingUp(now({ level: 1 }), 1)[0].item).toBeDefined();
    });

    test("leaves out what they took already", () => {
        const next = comingUp(now({ level: 1, premium: true, claimed: ["p1"] }), 3);
        expect(next.map((p) => p.key)).not.toContain("p1");
    });
});

describe("The pass", () => {
    test("opens with something to take", () => {
        expect(firstLook(now()).key).toBe(readyPrizes(now())[0].key);
    });

    test("opens with the best that is near when there is nothing to take", () => {
        const here = now({ claimed: readyPrizes(now()).map((p) => p.key) });
        expect(readyPrizes(here)).toEqual([]);
        expect(firstLook(here).key).toBe(comingUp(here, 1)[0].key);
    });

    test("still opens for somebody who has it all", () => {
        const all = passUtil.prizes(type).map((p) => p.key);
        expect(firstLook(now({ level: last, premium: true, claimed: all })).level).toBe(last);
    });

    test("can be walked through with the arrow keys", () => {
        expect(neighbour(type, prize("p10"), "left").key).toBe("p9");
        expect(neighbour(type, prize("p10"), "right").key).toBe("p11");
        expect(neighbour(type, prize("p1"), "left").key).toBe("p1");
        expect(neighbour(type, prize("p50"), "right").key).toBe("p50");
        expect(neighbour(type, prize("f5"), "up").key).toBe("p5");
        // the free row has gaps: the one that is nearest
        for (const from of passUtil.prizes(type)) {
            const down = neighbour(type, from, "down");
            expect(down.track).toBe("free");
            expect(Math.abs(down.level - from.level)).toBeLessThanOrEqual(2);
        }
        // and every reward can be reached
        const row = [prize("f2")];
        for (;;) {
            const next = neighbour(type, row.at(-1)!, "right");
            if (next === row.at(-1)) break;
            row.push(next);
        }
        expect(row.map((p) => p.key)).toEqual(
            passUtil.prizes(type).filter((p) => p.track === "free").map((p) => p.key),
        );
    });
});

test("What the offer promises is what is in there", () => {
    const paid = contents(type, "paid");
    const def = GameObjectDefs.typeToDef(type, "pass");
    expect(paid.rewards).toBe(def.paid.length);
    expect(paid.items.length + def.paid.filter((r) => r.coins).length).toBe(paid.rewards);
    expect(paid.coins).toBe(def.paid.reduce((sum, r) => sum + (r.coins ?? 0), 0));
    // the best one first, and nothing that can be had elsewhere
    expect(paid.only[0]).toBe("outfitLongNight");
    for (const item of paid.only) expect(PassOnly.has(item)).toBe(true);
    const free = contents(type, "free");
    expect(new Set([...paid.only, ...free.only])).toEqual(PassOnly);
});

describe("The price", () => {
    test("is written the way people there write it", () => {
        expect(priceText(499, "usd", "en-US")).toBe("$4.99");
        expect(priceText(1000, "eur", "de-DE").replace(/\s/g, " ")).toBe("10,00 €");
        // there are no hundredths of a yen
        expect(priceText(500, "jpy", "en-US")).toBe("¥500");
    });

    test("does not break anything when the owner wrote nonsense", () => {
        expect(priceText(499, "no money", "en-US")).toBe("4.99 no money");
    });
});
