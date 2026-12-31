import fs from "node:fs";
import npath from "node:path";
import { describe, expect, test } from "vitest";
import "./testHelpers.ts";

import { GunDefs } from "../../shared/defs/gameObjects/gunDefs.ts";
import { HELD_SCALE, ICON_SIZE, SMALL_ICON_SIZE } from "../../shared/defs/gameObjects/itemArt.ts";
import {
    ArsenalGuns,
    gunPicture,
    heldPicture,
    ItemPictures,
    MeleeWeapons,
    Skins,
} from "../../shared/defs/gameObjects/itemPictures.ts";
import { MeleeDefs } from "../../shared/defs/gameObjects/meleeDefs.ts";
import { OutfitDefs } from "../../shared/defs/gameObjects/outfitDefs.ts";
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

function svgSize(file: string) {
    const head = fs.readFileSync(npath.join(imgDir, file), "utf8").match(/<svg[^>]*>/)![0];
    const get = (name: string) => Math.round(parseFloat(head.match(new RegExp(`\\s${name}="([\\d.]+)`))![1]));
    return { width: get("width"), height: get("height") };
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

describe("melee weapons", () => {
    const weapons = Object.entries(MeleeDefs);

    test("every one has a model, and none is left over", () => {
        const names = weapons.map(([, def]) => def.lootImg.sprite.replace(/^loot-melee-3d-|\.img$/g, ""));
        expect([...new Set(names)].sort()).toEqual([...MeleeWeapons].sort());
    });

    test.for(weapons)("%s has its pictures", ([, def]) => {
        expect(def.lootImg.sprite).toMatch(/^loot-melee-3d-.+\.img$/);
        expect(def.lootImg.tint).toBe(0xffffff);
        const { width, height } = pngSize(`loot/${def.lootImg.sprite.replace(".img", ".png")}`);
        expect(Math.max(width, height)).toBe(ICON_SIZE);

        // what is held is in the frame of the picture it replaced (6 px more on every side),
        // so the hand, the swing and the scale of the animations still fit
        for (const img of [def.worldImg, def.hipImg]) {
            if (!img) continue;
            const held = pngSize(`guns/${img.sprite.replace(".img", ".png")}`);
            const old = svgSize(`loot/${img.sprite.replace("melee-3d-", "loot-melee-").replace(".img", ".svg")}`);
            expect(held).toEqual({ width: old.width + 12, height: old.height + 12 });
        }
    });
});

describe("skins", () => {
    const skins = Object.entries(OutfitDefs);

    test("every one has a portrait, and none is left over", () => {
        expect(skins.map(([id]) => id.replace("outfit", "")).sort()).toEqual([...Skins].sort());
    });

    test.for(skins)("%s has its picture", ([id, def]) => {
        expect(def.lootImg).toMatchObject({ sprite: `loot-3d-${id}.img`, tint: 0xffffff });
        expect(pngSize(`loot/loot-3d-${id}.png`)).toEqual({ width: SMALL_ICON_SIZE, height: SMALL_ICON_SIZE });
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
        for (const [id, def] of Object.entries(MeleeDefs)) {
            for (const img of [def.lootImg, def.worldImg, def.hipImg]) {
                if (img) expect(sprites.has(img.sprite), `${map}: ${id}`).toBe(true);
            }
        }
        // what a circle is made of: its body, fists, feet and backpack
        for (const [id, { skinImg }] of Object.entries(OutfitDefs)) {
            const hands = skinImg.handSprite;
            const fists = typeof hands === "string" ? [hands] : [hands.left, hands.right];
            for (const part of [skinImg.baseSprite, ...fists, skinImg.footSprite, skinImg.backpackSprite]) {
                expect(sprites.has(part), `${map}: ${part} of ${id}`).toBe(true);
            }
        }
    }
});
