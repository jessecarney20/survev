import { describe, expect, test } from "vitest";
import { chosen, mapChoices, type Mode } from "../../client/src/ui/modes.ts";
import { TeamMode } from "../../shared/gameConfig.ts";
import { OFFLINE_MODES } from "../../shared/types/offline.ts";

const mode = (mapName: string, teamMode: TeamMode, enabled = true): Mode => ({ mapName, teamMode, enabled });

/** as somebody with this server's config sees it */
const mine = [
    mode("prismfall", TeamMode.Solo),
    mode("prismfall", TeamMode.Squad),
    mode("holiday", TeamMode.Solo),
    mode("northpole", TeamMode.Solo),
];

describe("the maps on the start screen", () => {
    test("each map is there once, in the order of the list, with its team sizes", () => {
        const choices = mapChoices(mine);
        expect(choices.map((c) => c.name)).toEqual(["Prismfall", "Holiday", "North Pole"]);
        expect(choices[0].sizes).toEqual([
            { mode: 0, teamMode: TeamMode.Solo, text: "solo" },
            { mode: 1, teamMode: TeamMode.Squad, text: "squad" },
        ]);
        expect(choices[1].sizes).toEqual([{ mode: 2, teamMode: TeamMode.Solo, text: "solo" }]);
        // each has a picture of its own
        expect(new Set(choices.map((c) => c.picture)).size).toBe(3);
        expect(choices.every((c) => c.picture)).toBe(true);
    });

    test("solo comes before duo and squad, whatever the list says, and keeps its number", () => {
        const [main] = mapChoices([
            mode("main", TeamMode.Squad),
            mode("main", TeamMode.Solo),
            mode("main", TeamMode.Duo),
        ]);
        expect(main.sizes.map((s) => [s.text, s.mode])).toEqual([["solo", 1], ["duo", 2], ["squad", 0]]);
    });

    test("what is switched off is not offered, and what is there twice only once", () => {
        const choices = mapChoices([
            mode("prismfall", TeamMode.Solo, false),
            mode("holiday", TeamMode.Duo),
            mode("holiday", TeamMode.Duo),
            mode("prismfall", TeamMode.Squad),
        ]);
        expect(choices.map((c) => [c.map, c.sizes.map((s) => s.mode)])).toEqual([["holiday", [1]], ["prismfall", [3]]]);
    });

    test("a map without a picture has its sign, one with a name for its teams uses that", () => {
        const [faction] = mapChoices([mode("faction", TeamMode.Squad)]);
        expect(faction.picture).toBeUndefined();
        expect(faction.icon).toMatch(/\.svg$/);
        expect(faction.css).toBeTruthy();
        expect(faction.sizes[0].text).not.toBe("squad");
    });

    test("a map this page does not know (the server is newer) does not break it", () => {
        expect(mapChoices([mode("moon", TeamMode.Solo)])).toHaveLength(1);
        expect(mapChoices([])).toEqual([]);
    });
});

describe("what Play starts", () => {
    const choices = mapChoices(mine);
    const starts = (map: string, team: number) => chosen(choices, { map, team })?.size.mode;

    test("the first of the list, until they pick something", () => {
        expect(starts("", 0)).toBe(0);
    });

    test("what they picked last", () => {
        expect(starts("prismfall", TeamMode.Solo)).toBe(0);
        expect(starts("prismfall", TeamMode.Squad)).toBe(1);
        expect(starts("northpole", TeamMode.Solo)).toBe(3);
    });

    test("a map that has no squads is played solo, and the next one that has them in a squad again", () => {
        expect(starts("holiday", TeamMode.Squad)).toBe(2);
        expect(starts("prismfall", TeamMode.Squad)).toBe(1);
    });

    test("a map that is gone: the first one there is", () => {
        expect(starts("desert", TeamMode.Squad)).toBe(1);
        expect(chosen([], { map: "prismfall", team: 1 })).toBeUndefined();
    });

    test("in the link every button leads to the match it names", () => {
        const offline = mapChoices(OFFLINE_MODES);
        for (const { map, sizes } of offline) {
            for (const size of sizes) {
                expect(OFFLINE_MODES[size.mode]).toMatchObject({ mapName: map, teamMode: size.teamMode });
            }
        }
        expect(offline.flatMap((c) => c.sizes)).toHaveLength(OFFLINE_MODES.length);
    });
});
