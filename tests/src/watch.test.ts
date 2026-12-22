import { describe, expect, test } from "vitest";
import { Viewer } from "../../server/src/game/director.ts";
import type { Player } from "../../server/src/game/objects/player.ts";
import { v2 } from "../../shared/utils/v2.ts";

describe("the opponent on the card of watch mode", () => {
    const fighter = (id: number, x: number) => ({ __id: id, dead: false, pos: v2.create(x, 0) }) as unknown as Player;

    function setup() {
        const [star, one, two] = [fighter(1, 0), fighter(2, 20), fighter(3, 25)];
        let current: Player | undefined;
        const viewer = new Viewer({ game: { director: { foeOf: () => current } } } as never);
        const run = (foe: Player | undefined, seconds: number) => {
            current = foe;
            const seen = new Set<Player | undefined>();
            for (let t = 0; t < seconds; t += 0.05) {
                viewer.update(0.05, star);
                seen.add(viewer["foe"]);
            }
            return [...seen];
        };
        return { star, one, two, run, viewer };
    }

    test("stays while they are out of sight for a moment", () => {
        const { one, run } = setup();
        expect(run(one, 2)).toEqual([one]);
        expect(run(undefined, 3)).toEqual([one]);
        expect(run(one, 1)).toEqual([one]);
        // gone for good
        expect(run(undefined, 5).at(-1)).toBe(undefined);
    });

    test("goes sooner when they ran away", () => {
        const { one, run } = setup();
        run(one, 2);
        one.pos.x = 80;
        expect(run(undefined, 2.5).at(-1)).toBe(undefined);
    });

    test("does not jump back and forth between two", () => {
        const { one, two, run } = setup();
        run(one, 2);
        expect(run(two, 0.5)).toEqual([one]);
        expect(run(one, 0.5)).toEqual([one]);
        // the fight did move on
        expect(run(two, 3).at(-1)).toBe(two);
    });

    test("somebody new takes the place of the dead one quickly", () => {
        const { one, two, run } = setup();
        run(one, 2);
        one.dead = true;
        expect(run(two, 0.6)).toEqual([one]);
        expect(run(two, 0.6).at(-1)).toBe(two);
    });

    test("starts afresh with somebody else on screen", () => {
        const { one, two, run, viewer } = setup();
        run(one, 2);
        run(two, 0.1);
        viewer.update(0.05, fighter(9, 0));
        expect(viewer["foe"]).toBe(two);
    });
});
