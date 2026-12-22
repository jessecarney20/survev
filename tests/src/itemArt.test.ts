import fs from "node:fs";
import npath from "node:path";
import { describe, expect, test } from "vitest";
import "./testHelpers.ts";

import { GunDefs } from "../../shared/defs/gameObjects/gunDefs.ts";
import { HELD_SCALE, ICON_SIZE } from "../../shared/defs/gameObjects/itemArt.ts";
import { ArsenalGuns, gunPicture, heldPicture, ItemPictures } from "../../shared/defs/gameObjects/itemPictures.ts";
import { PrismfallGunDefs } from "../../shared/defs/gameObjects/prismfallGunDefs.ts";
import { MapDefs } from "../../shared/defs/mapDefs.ts";
import { getAllAtlasSprites } from "./spriteHelpers.ts";

const imgDir = npath.join(import.meta.dirname, "../../client/public/img/");

/** width and height, out of the file's header */
function pngSize(file: string) {
    const head = Buffer.alloc(24);
    const fd = fs.openSync(npath.join(imgDir, file), "r");
    fs.readSync(fd, head, 0, 24, 0);
    fs.closeSync(fd);
    expect(head.toString("latin1", 1, 4), file).toBe("PNG");
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
}

const guns = Object.entries(GunDefs);
const stock = guns.filter(([id]) => !(id in PrismfallGunDefs));

describe("guns", () => {
    test("every gun of the original game was modelled", () => {
        expect(stock.map(([id]) => id).sort()).toEqual([...ArsenalGuns].sort());
    });

    test.for(guns)("%s has its icon", ([id, def]) => {
        expect(def.lootImg.sprite).toBe(`${gunPicture(id)}.img`);
        expect(def.lootImg.tint).toBe(0xffffff);
        const { width, height } = pngSize(`loot/${gunPicture(id)}.png`);
        expect(Math.max(width, height)).toBe(ICON_SIZE);
    });

    test.for(stock)("the bullets of %s start at the end of its barrel", ([id, def]) => {
        expect(def.worldImg.sprite).toBe(`${heldPicture(id)}.img`);
        const { height } = pngSize(`guns/${heldPicture(id)}.png`);
        // it is drawn from the hand (0.62 units in front of the player's middle) or from further back
        const pixels = 32 / HELD_SCALE;
        const back = -(def.worldImg.gunOffset?.x ?? 0) * 4;
        const reach = 0.62 + (height - back) / pixels;
        // (barrels end within a fifth of a unit of where the flash is)
        expect(Math.abs(reach - def.barrelLength)).toBeLessThan(0.2);
    });
});

test("the pictures are on the sheets of every map", () => {
    for (const map of Object.keys(MapDefs) as (keyof typeof MapDefs)[]) {
        const sprites = getAllAtlasSprites(map);
        const missing = ItemPictures.map((p) => p.split("/")[1].replace(".png", ".img")).filter((s) => !sprites.has(s));
        expect(missing, map).toEqual([]);
        for (const [id, def] of guns) {
            expect(sprites.has(def.lootImg.sprite), `${map}: ${id}`).toBe(true);
            expect(sprites.has(def.worldImg.sprite), `${map}: ${id} held`).toBe(true);
        }
    }
});
