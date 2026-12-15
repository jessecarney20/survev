import "./testHelpers.ts";
import fs from "node:fs";
import path from "node:path";
import { describe, expect, test } from "vitest";

import { MapDefs } from "../../shared/defs/mapDefs.ts";
import { GameObjectDefs, MapObjectDefs } from "../../shared/defs/register.ts";

//
// The client build renames every `m_name` identifier (client/vite-plugins/codefendPlugin.ts)
// and does it by plain text replacement, so a string that merely contains one,
// like "prism_chest_01" containing "m_chest", is changed in the client too. The
// client then asks the server for a type that does not exist. Names used on
// both sides must not contain any of these identifiers.
//

const root = path.resolve(import.meta.dirname, "../..");
const MANGLED = /(?<![a-zA-Z0-9])m((_[a-zA-Z0-9]+)+)/g;

function identifiers(): Set<string> {
    const ids = new Set<string>();
    const walk = (dir: string) => {
        for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, entry.name);
            if (entry.isDirectory()) {
                if (entry.name !== "node_modules") walk(p);
            } else if (entry.name.endsWith(".ts")) {
                for (const m of fs.readFileSync(p, "utf8").matchAll(MANGLED)) ids.add(m[0]);
            }
        }
    };
    walk(path.join(root, "client", "src"));
    walk(path.join(root, "shared"));
    return ids;
}

describe("Names the client build would mangle", () => {
    const ids = [...identifiers()];
    const names = new Set<string>([
        ...MapObjectDefs.getAllTypes(),
        ...GameObjectDefs.getAllTypes(),
    ]);
    for (const map of Object.values(MapDefs)) {
        for (const tier of Object.keys(map.lootTable ?? {})) names.add(tier);
    }

    test("no type or loot tier contains an m_ identifier", () => {
        const clashes: string[] = [];
        for (const name of names) {
            for (const id of ids) {
                if (name.includes(id)) clashes.push(`${name} contains ${id}`);
            }
        }
        expect(clashes).toEqual([]);
    });
});
