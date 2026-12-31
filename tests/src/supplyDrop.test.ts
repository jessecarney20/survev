import { describe, expect, test } from "vitest";
import { Atlases } from "../../client/atlas-builder/atlasDefs.ts";
import { type MapDefKey, MapDefs } from "../../shared/defs/mapDefs.ts";
import { SupplyCanopy } from "../../shared/defs/mapObjects/decalDefs.ts";
import type { ObstacleDef } from "../../shared/defs/mapObjects/obstacles/obstacleDefs.ts";
import { MapObjectDefs } from "../../shared/defs/register.ts";
import { GameConfig, TeamMode } from "../../shared/gameConfig.ts";
import { BitStream } from "../../shared/net/net.ts";
import { ObjectSerializeFns, ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { v2 } from "../../shared/utils/v2.ts";
import { createGame } from "./gameTestHelpers.ts";

const SNOW_MAPS: MapDefKey[] = ["holiday", "prismfall", "northpole"];
const CRATES = ["airdrop_crate_holiday_01", "airdrop_crate_holiday_02", "prism_airdrop_legendary"];
const AT = v2.create(130, 130);

const obstacle = (type: string) => MapObjectDefs.typeToDef(type, "obstacle") as ObstacleDef;

/** lets a drop fall right here and waits until it is down */
function drop(game: Awaited<ReturnType<typeof createGame>>, type: string, pos = AT) {
    game.airdropBarn.addAirdrop(v2.copy(pos), type);
    const airdrop = game.airdropBarn.airdrops[0];
    game.step(GameConfig.airdrop.fallTime + 0.2);
    return airdrop;
}
const canopies = (game: Awaited<ReturnType<typeof createGame>>) =>
    game.decalBarn.decals.filter((d) => d.type.startsWith("decal_supply_canopy"));
/** the test map has no weather and no sleigh of its own */
async function snowGame() {
    const game = await createGame(TeamMode.Solo, "test_normal");
    game.map.mapDef.biome.airdrop.sleigh = true;
    return game;
}

describe("the parachute of a supply drop", () => {
    test.for([
        ["airdrop_crate_holiday_01", "decal_supply_canopy"],
        ["airdrop_crate_holiday_02", "decal_supply_canopy"],
        ["prism_airdrop_legendary", "decal_supply_canopy_legendary"],
    ])("%s leaves its own in the snow, once", async ([type, cloth]) => {
        const game = await snowGame();
        game.airdropBarn.addAirdrop(v2.copy(AT), type);
        game.step(GameConfig.airdrop.fallTime - 0.5);
        expect(canopies(game)).toHaveLength(0);
        game.step(3);
        expect(canopies(game).map((d) => [d.type, d.pos.x, d.pos.y])).toEqual([[cloth, AT.x, AT.y]]);
        expect(game.airdropBarn.crates.map((c) => [c.type, c.dead])).toEqual([[type, false]]);
        // (it stays: that is how one sees that somebody has been here)
        game.step(30);
        expect(canopies(game)).toHaveLength(1);
    });

    test("not on the other maps, which have planes", async () => {
        const game = await createGame(TeamMode.Solo, "test_normal");
        drop(game, "airdrop_crate_01");
        expect(game.airdropBarn.crates).toHaveLength(1);
        expect(canopies(game)).toHaveLength(0);
    });

    test("not on the floor of a house, nor through its wall", async () => {
        const game = await snowGame();
        // the house is where the cloth would come down
        game.map.genBuilding("house_red_01", v2.create(AT.x + SupplyCanopy.x + 14, AT.y + SupplyCanopy.y), 0, 0);
        const near = game.map.buildings[0].zoomRegions.map((r) => r.zoomIn!);
        const left = Math.min(...near.map((r) => (r as { min: { x: number } }).min.x));
        // it touches the edge of the house
        drop(game, "airdrop_crate_holiday_01", v2.create(left - SupplyCanopy.x - SupplyCanopy.rad + 0.5, AT.y));
        expect(canopies(game)).toHaveLength(0);
    });

    test("and beside a house it does", async () => {
        const game = await snowGame();
        game.map.genBuilding("house_red_01", v2.create(AT.x + SupplyCanopy.x + 14, AT.y + SupplyCanopy.y), 0, 0);
        const near = game.map.buildings[0].zoomRegions.map((r) => r.zoomIn!);
        const left = Math.min(...near.map((r) => (r as { min: { x: number } }).min.x));
        drop(game, "airdrop_crate_holiday_01", v2.create(left - SupplyCanopy.x - SupplyCanopy.rad - 0.5, AT.y));
        expect(canopies(game)).toHaveLength(1);
    });

    test("it sinks when it comes down on water", async () => {
        const game = await snowGame();
        const wet = new Set<number>();
        const isOnWater = game.map.isOnWater.bind(game.map);
        // the crate stands on the shore, the cloth falls into the river
        game.map.isOnWater = (pos, layer) => {
            wet.add(pos.x);
            return pos.x > AT.x + 1 || isOnWater(pos, layer);
        };
        drop(game, "airdrop_crate_holiday_01");
        expect(canopies(game)).toHaveLength(0);
        expect(wet.has(AT.x + SupplyCanopy.x)).toBe(true);
    });
});

test("the players hear which kind of drop is coming down", async () => {
    for (const type of CRATES) {
        const game = await snowGame();
        game.airdropBarn.addAirdrop(v2.copy(AT), type);
        const airdrop = game.airdropBarn.airdrops[0];
        const fns = ObjectSerializeFns[ObjectType.Airdrop];
        const stream = new BitStream(new ArrayBuffer(fns.serializedFullSize));
        fns.serializeFull(stream, airdrop);
        stream.index = 0;
        const data = {} as { pos: typeof AT; legendary: boolean };
        fns.deserializeFull(stream, data as never);
        expect(data.legendary).toBe(type === "prism_airdrop_legendary");
        expect(v2.distance(data.pos, AT)).toBeLessThan(0.05);
    }
});

describe("the present and what is inside", () => {
    test.for(CRATES)("%s opens, and out comes a crate one can break for its loot", async (type) => {
        const game = await snowGame();
        const player = game.playerBarn.addTestPlayer({ pos: v2.sub(AT, v2.create(4, 0)) });
        drop(game, type);
        const crate = game.airdropBarn.crates[0];
        // locked, it can't be broken
        crate.damage({ amount: 1e4, damageType: GameConfig.DamageType.Player, dir: v2.create(1, 0), source: player });
        expect(crate.dead).toBe(false);

        crate.interact(player);
        game.step(3);
        expect(crate.dead).toBe(true);
        const inside = game.map.obstacles.find((o) => o.type === obstacle(type).destroyType)!;
        expect(inside.dead).toBe(false);
        expect(inside.pos).toEqual(crate.pos);

        const before = game.lootBarn.loots.length;
        inside.damage({ amount: 1e4, damageType: GameConfig.DamageType.Player, dir: v2.create(1, 0), source: player });
        game.step(0.1);
        expect(inside.dead).toBe(true);
        expect(game.lootBarn.loots.length - before).toBeGreaterThan(6);
    });
});

/** every obstacle that a match on this map can have in it */
function pictures(atlases: readonly string[]) {
    return new Set(
        atlases.flatMap((atlas) => Atlases[atlas as keyof typeof Atlases].images)
            .map((image) => image.split("/").at(-1)!.replace(/\.(svg|png)$/, ".img")),
    );
}

describe("the pictures", () => {
    test.for(SNOW_MAPS)("%s has all of them", (map) => {
        const there = pictures(MapDefs[map].assets.atlases);
        const { airdrop } = MapDefs[map].biome;
        expect(airdrop.sleigh).toBe(true);
        const wanted = [
            airdrop.planeImg,
            airdrop.airdropImg,
            // (supplyDrop.ts and reindeer.ts ask for these by name)
            "prismfall3d-supply-sleigh-shadow.img",
            "prismfall3d-supply-chute.img",
            "prismfall3d-supply-crate-1.img",
            "prismfall3d-drop-chute-shadow.img",
            // (and smoke.ts those of a smoke grenade)
            ...[0, 1, 2, 3].map((cloud) => `prismfall3d-smoke-${cloud}.img`),
            "prismfall3d-smoke-shadow.img",
            "prismfall3d-drop-deer-shadow.img",
            ...[0, 1, 2, 3, 4, 5].map((step) => `prismfall3d-drop-deer-${step}.img`),
            MapObjectDefs.typeToDef("decal_supply_canopy", "decal").img.sprite,
        ];
        // the Legendary Drop does not come on every map
        const { planes } = MapDefs[map].gameConfig;
        const legendary = planes.timings.some((t) => t.options.airdropType === "prism_airdrop_legendary");
        expect(legendary).toBe(map !== "holiday");
        if (legendary) {
            wanted.push(
                "prismfall3d-supply-chute-legendary.img",
                "prismfall3d-crate-legendary-1.img",
                MapObjectDefs.typeToDef("decal_supply_canopy_legendary", "decal").img.sprite,
            );
        }
        const types = [...planes.crates.map((c) => c.name), ...(legendary ? ["prism_airdrop_legendary"] : [])];
        for (const name of types) {
            for (let type: string | undefined = name; type; type = obstacle(type).destroyType) {
                const { img, button } = obstacle(type);
                const parts = [...(img.bands ?? []), ...(button?.useBands ?? [])];
                wanted.push(...parts.map((band) => band.sprite), img.sprite!);
                if (button?.useImg) wanted.push(button.useImg);
                if (img.residue && img.residue !== "none") wanted.push(img.residue);
                // performance mode has one flat picture instead of the parts
                if (img.bands?.length) wanted.push(img.sprite!.replace("-0.img", "-flat.img"));
                if (button?.useBands?.length) wanted.push(button.useImg.replace("-0.img", "-flat.img"));
            }
        }
        expect(wanted.filter((picture) => !there.has(picture))).toEqual([]);
    });
});

describe("what breaks leaves something in 3D", () => {
    const rendered = MapObjectDefs.getAllTypes()
        .map((type) => [type, MapObjectDefs.typeToDef(type)] as const)
        .filter((entry): entry is [string, ObstacleDef] => {
            const def = entry[1];
            return def.type === "obstacle" && !!def.img.sprite?.startsWith("prismfall3d-");
        });

    test("there are many of them", () => {
        expect(rendered.length).toBeGreaterThan(60);
    });

    test("and none of them leaves a flat drawing", () => {
        const flat = rendered
            .filter(([, def]) => def.destructible && def.img.residue && def.img.residue !== "none")
            .filter(([, def]) => !def.img.residue!.startsWith("prismfall3d-"))
            .map(([type, def]) => `${type}: ${def.img.residue}`);
        expect(flat).toEqual([]);
    });

    test("it is as large as it was made, however small the thing had become", () => {
        for (const [type, def] of rendered) {
            if (!/3d-(rubble|supply-rubble)/.test(def.img.residue ?? "")) continue;
            // (32 pixels to the unit, where the game draws 16)
            const size = def.img.residueScale! * def.scale.destroy / 0.5;
            expect(size, type).toBeGreaterThan(0.7);
            expect(size, type).toBeLessThan(1.4);
            expect(def.img.residueAlpha, type).toBe(1);
        }
    });

    test("a street lamp can be shot out", async () => {
        const game = await createGame(TeamMode.Solo, "test_normal");
        const player = game.playerBarn.addTestPlayer({ pos: v2.create(120, 120) });
        const lamp = game.map.genObstacle("np_lamp", AT);
        const hit = { amount: 50, damageType: GameConfig.DamageType.Player, dir: v2.create(1, 0), source: player };
        lamp.damage(hit);
        expect(lamp.dead).toBe(false);
        lamp.damage(hit);
        game.step(0.1);
        expect(lamp.dead).toBe(true);
        expect(obstacle("np_lamp").img.residue).toBe("prismfall3d-rubble-lamp-0.img");
        // it is glass that flies then, and glass that one hears
        expect(obstacle("np_lamp").explodeParticle).toBe("windowBreak");
        expect(obstacle("np_lamp").sound.explode).toContain("window");
    });
});
