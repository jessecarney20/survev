import fs from "node:fs";
import npath from "node:path";
import { describe, expect, test } from "vitest";
import { picturePath } from "../../client/src/picturePath.ts";
import { DIFFICULTY_INFO, findItems, itemGroups, LANDMARKS } from "../../client/src/ui/ownerMenuData.ts";
import { GameObjectDefs } from "../../shared/defs/register.ts";
import { GameConfig } from "../../shared/gameConfig.ts";
import { BOT_DIFFICULTIES } from "../../shared/net/editMsg.ts";

//
// What the admin menu has on offer, and how it finds what somebody types.
//

const groups = itemGroups();
const types = [...new Set(groups.flatMap((group) => group.types))];
const all = types.map((type) => ({ type, name: (GameObjectDefs.typeToDef(type) as { name?: string }).name ?? "" }));

describe("the lists", () => {
    test("have all there is to pick up, each with a name", () => {
        for (const { name, types } of groups) expect(types.length, name).toBeGreaterThan(1);
        expect(all.filter(({ name }) => !name)).toEqual([]);
        for (const type of ["m249", "karambit_rugged", "frag", "helmet03", "backpack03", "8xscope", "soda", "762mm"]) {
            expect(types).toContain(type);
        }
    });

    test("show a picture of everything", () => {
        const client = npath.join(import.meta.dirname, "../../client/public");
        const missing = types.filter((type) => {
            const path = picturePath(type);
            return !path || !fs.existsSync(npath.join(client, path));
        });
        expect(missing).toEqual([]);
    });

    test("have only grenades that fit into a bag", () => {
        const { types } = groups.find(({ name }) => name === "Grenades")!;
        expect(types).toContain("cryo_grenade");
        for (const type of types) expect(GameConfig.bagSizes).toHaveProperty(type);
    });

    test("know every difficulty, and no place twice", () => {
        expect(Object.keys(DIFFICULTY_INFO).sort()).toEqual([...BOT_DIFFICULTIES].sort());
        expect(new Set(LANDMARKS.map(([type]) => type)).size).toBe(LANDMARKS.length);
    });
});

describe("finding something", () => {
    const first = (text: string) => findItems(text, all)[0];

    test.for([
        ["m249", "m249"],
        ["M249", "m249"],
        ["ak", "ak47"],
        ["AK-47", "ak47"],
        ["mp5", "mp5"],
        ["8x", "8xscope"],
        ["frag", "frag"],
        ["soda", "soda"],
        ["snowball", "snowball"],
    ])("%s", ([text, type]) => {
        expect(first(text)).toBe(type);
    });

    test("the exact name comes before longer ones", () => {
        const some = [{ type: "b", name: "Snow Shovel" }, { type: "c", name: "The Snow" }, { type: "a", name: "Snow" }];
        expect(findItems("snow", some)).toEqual(["a", "b", "c"]);
    });

    test("nothing typed finds nothing, and neither does nonsense", () => {
        expect(findItems("", all)).toEqual([]);
        expect(findItems(" -- ", all)).toEqual([]);
        expect(findItems("no such thing at all", all)).toEqual([]);
    });
});
