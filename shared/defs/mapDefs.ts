import { type GameConfig, type MapId } from "../gameConfig.ts";
import type { DeepPartial } from "../utils/util.ts";
import type { Vec2 } from "../utils/v2.ts";
import type { RoleDef } from "./gameObjects/roleDefs.ts";
import type { SurfaceType } from "./mapObjectsTyping.ts";
import { Main } from "./maps/baseDefs.ts";
import { Beach } from "./maps/beachDefs.ts";
import { Birthday } from "./maps/birthdayDefs.ts";
import { Cobalt } from "./maps/cobaltDefs.ts";
import { Desert } from "./maps/desertDefs.ts";
import { Faction } from "./maps/factionDefs.ts";
import { FactionPotato } from "./maps/factionPotatoDefs.ts";
import { Halloween } from "./maps/halloweenDefs.ts";
import { Holiday } from "./maps/holidayDefs.ts";
import { MainSpring } from "./maps/mainSpringDefs.ts";
import { MainSummer } from "./maps/mainSummerDefs.ts";
import { NorthPole } from "./maps/northpoleDefs.ts";
import { Potato } from "./maps/potatoDefs.ts";
import { PotatoSpring } from "./maps/potatoSpringDefs.ts";
import { Prismfall } from "./maps/prismfallDefs.ts";
import { Savannah } from "./maps/savannahDefs.ts";
import { Snow } from "./maps/snowDefs.ts";
import { testFaction, testNormal } from "./maps/testDefs.ts";
import { Turkey } from "./maps/turkeyDefs.ts";
import { Woods } from "./maps/woodsDefs.ts";
import { WoodsSnow } from "./maps/woodsSnowDefs.ts";
import { WoodsSpring } from "./maps/woodsSpringDefs.ts";
import { WoodsSummer } from "./maps/woodsSummerDefs.ts";

export type Atlas =
    | "loadout"
    | "shared"
    | "main"
    | "desert"
    | "faction"
    | "halloween"
    | "potato"
    | "snow"
    | "holiday"
    | "prismfall"
    | "woods"
    | "cobalt"
    | "savannah"
    | "turkey"
    | "beach";

const _MapDefs = {
    main: Main,
    main_spring: MainSpring,
    main_summer: MainSummer,
    desert: Desert,
    faction: Faction,
    faction_potato: FactionPotato,
    halloween: Halloween,
    potato: Potato,
    potato_spring: PotatoSpring,
    snow: Snow,
    holiday: Holiday,
    prismfall: Prismfall,
    northpole: NorthPole,
    woods: Woods,
    woods_snow: WoodsSnow,
    woods_spring: WoodsSpring,
    woods_summer: WoodsSummer,
    savannah: Savannah,
    cobalt: Cobalt,
    turkey: Turkey,
    birthday: Birthday,
    beach: Beach,

    /* STRIP_FROM_PROD_CLIENT:START */
    test_normal: testNormal,
    test_faction: testFaction,
    /* STRIP_FROM_PROD_CLIENT:END */
} satisfies Record<string, MapDef>;

export type MapDefKey = keyof typeof _MapDefs;

export const MapDefs = _MapDefs as Record<MapDefKey, MapDef>;

export interface MapDef {
    mapId: MapId;
    desc: {
        name: string;
        icon: string;
        buttonCss: string;
        buttonText?: string;
        /** the picture people pick it by on the start screen, 480×300 (client/art/prismfall3d/map_cards.py) */
        cardImg?: string;
        backgroundImg: string;
    };
    assets: {
        audio: Array<{
            name: string;
            channel: string;
        }>;
        atlases: Atlas[];
    };
    biome: {
        colors: {
            background: number;
            water: number;
            waterRipple: number;
            beach: number;
            riverbank: number;
            lakeWater?: number;
            lakeWaterRipple?: number;
            lakeRiverbank?: number;
            grass: number;
            underground: number;
            playerSubmerge: number;
            playerGhillie: number;
        };
        valueAdjust: number;
        sound: {
            riverShore: SurfaceType;
        };
        particles: {
            camera: string;
        };
        /** footprints and snow puffs on the ground */
        snowFx?: boolean;
        /** strength of the dark frosty edge drawn over the screen, 0 for none */
        frostVignette?: number;
        /**
         * Paths drawn on the ground and the minimap. Points are fractions of the
         * map size (+y north). Map generation keeps trees, rocks and ordinary
         * buildings off them.
         */
        paths?: {
            width: number;
            color: number;
            edgeColor: number;
            lines: Vec2[][];
        };
        /**
         * A seamless image tiled over the land (not the minimap), e.g. snow drifts.
         * Lit from the top-left like the map art.
         */
        groundTexture?: {
            url: string;
            /** game units covered by one tile */
            unitsPerTile: number;
            alpha: number;
        };
        /** a soft shadow under the players (Prismfall) */
        playerShadow?: boolean;
        /** the picture gets the colours and the dark corners of a film (client/src/cinematic.ts) */
        cinematic?: boolean;
        ambience: {
            music: string;
            wind: string;
            river: string;
            waves: string;
        };
        tracerColors: DeepPartial<typeof GameConfig["tracerColors"]>;
        airdrop: {
            planeImg: string;
            planeSound: string;
            airdropImg: string;
            /** a sleigh brings it, and it hangs under its parachute (client/src/objects/supplyDrop.ts) */
            sleigh?: boolean;
        };
    };
    gameMode: {
        maxPlayers: number;
        killLeaderEnabled: boolean;
        desertMode?: boolean;
        factionMode?: boolean;
        factions?: number;
        potatoMode?: boolean;
        woodsMode?: boolean;
        sniperMode?: boolean;
        perkMode?: boolean;
        perkModeRoles?: string[];
        turkeyMode?: boolean;
        spookyKillSounds?: boolean;
    };
    gameConfig: {
        planes: {
            timings: Array<{
                circleIdx: number;
                wait: number;
                options: {
                    type: number;
                    numPlanes?: Array<{
                        count: number;
                        weight: number;
                    }>;
                    airstrikeZoneRad?: number;
                    wait?: number;
                    delay?: number;
                    airdropType?: string;
                };
            }>;
            crates: Array<{
                name: string;
                weight: number;
            }>;
        };
        /** Prismfall's boss: when it wakes (server/src/game/frostGolem.ts) */
        frostGolem?: { circleIdx: number; wait: number };
        /** the Ice Dragon: when it comes (server/src/game/iceDragon.ts) */
        iceDragon?: { circleIdx: number; wait: number };
        /** everyone arrives on one big sleigh and jumps off it (server/src/game/sleighDrop.ts) */
        sleighDrop?: boolean;
        roles?: {
            timings: Array<{
                role: string | (() => string);
                circleIdx: number;
                wait: number;
            }>;
            roleOverrides?: Record<string, Partial<RoleDef>>;
        };
        unlocks?: {
            timings: Array<{
                type: string; // can either be a building with the door(s) to unlock OR the door itself, no support for structures yet
                stagger: number; // only for buildings with multiple unlocks, will stagger the unlocks instead of doing them all at once
                circleIdx: number;
                wait: number;
            }>;
        };
        bagSizes: Partial<typeof GameConfig["bagSizes"]>;
        bleedDamage: number;
        bleedDamageMult: number;
        gasDamageScaleMult: number;
    };
    lootTable: Record<
        string,
        Array<{
            name: string;
            count: number;
            weight: number;
            preload?: boolean;
        }>
    >;
    mapGen: {
        map: {
            baseWidth: number;
            baseHeight: number;
            scale: {
                small: number;
                large: number;
            };
            extension: number;
            shoreInset: number;
            grassInset: number;
            rivers: {
                lakes: Array<{
                    odds: number;
                    innerRad: number;
                    outerRad: number;
                    centerObj?: string;
                    /**
                     * Disables bushes and rocks from spawning
                     */
                    noRiverObjs?: boolean;
                    riverMaskRad?: number;
                    spawnBound: {
                        pos: Vec2;
                        rad: number;
                    };
                }>;
                weights: Array<{
                    weight: number;
                    widths: number[];
                }>;
                smoothness: number;
                masks: Array<{
                    pos?: Vec2;
                    genOnShore?: boolean;
                    rad: number;
                }>;
                spawnCabins: boolean;
            };
        };
        places: Array<{
            name: string;
            pos: Vec2;
            dontSpawnObjects?: boolean;
        }>;
        bridgeTypes: {
            medium: string;
            large: string;
            xlarge: string;
        };
        customSpawnRules: {
            locationSpawns: Array<{
                type: string;
                pos: Vec2;
                rad: number;
                retryOnFailure: boolean;
            }>;
            placeSpawns: string[];
        };
        densitySpawns: [Record<string, number>];
        fixedSpawns: [
            Record<string, number | { odds: number } | { small: number; large: number }>,
        ];
        randomSpawns: Array<{
            spawns: string[];
            choose: number;
        }>;
        spawnReplacements: [Record<string, string>];
        importantSpawns: string[];
    };
}
