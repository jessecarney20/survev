import { type Action, type Anim, GameConfig, HasteType } from "../gameConfig.ts";
import type { HuskyMood, HuskyVoice } from "../utils/husky.ts";
import { DropConfig, DropState } from "../utils/sleighDrop.ts";
import type { Vec2 } from "../utils/v2.ts";
import { BitSizes, type BitStream, Constants } from "./net.ts";

export enum ObjectType {
    Invalid,
    Player,
    Obstacle,
    Loot,
    LootSpawner, // NOTE: unused
    DeadBody,
    Building,
    Structure,
    Decal,
    Projectile,
    Smoke,
    Airdrop,
    Vehicle,
    Husky,
}

export type ObjectData<T extends ObjectType> = ObjectsFullData[T] & ObjectsPartialData[T];
export interface ObjectsPartialData {
    [ObjectType.Invalid]: unknown;
    [ObjectType.Player]: {
        pos: Vec2;
        dir: Vec2;
    };
    [ObjectType.Obstacle]: {
        pos: Vec2;
        ori: number;
        scale: number;
    };
    [ObjectType.Loot]: {
        pos: Vec2;
    };
    [ObjectType.LootSpawner]: {
        pos: Vec2;
        layer: number;
        type: string;
    };
    [ObjectType.DeadBody]: {
        pos: Vec2;
    };
    [ObjectType.Building]: {
        ceilingDead: boolean;
        occupied: boolean;
        ceilingDamaged: boolean;
        hasPuzzle: boolean;
        puzzle?: {
            solved: boolean;
            errSeq: number;
        };
    };
    [ObjectType.Structure]: unknown;
    [ObjectType.Decal]: unknown;
    [ObjectType.Projectile]: {
        pos: Vec2;
        posZ: number;
        dir: Vec2;
    };
    [ObjectType.Smoke]: {
        pos: Vec2;
        rad: number;
    };
    [ObjectType.Airdrop]: {
        fallT: number;
        landed: boolean;
    };
    [ObjectType.Vehicle]: {
        pos: Vec2;
        /** the way the nose points, in radians */
        heading: number;
        /** the way its cannon points, if it has one */
        turret: number | null;
    };
    [ObjectType.Husky]: {
        pos: Vec2;
        /** the way its nose points, in radians */
        heading: number;
    };
}

export interface ObjectsFullData {
    [ObjectType.Invalid]: unknown;
    [ObjectType.Player]: {
        outfit: string;
        backpack: string;
        helmet: string;
        chest: string;
        activeWeapon: string;
        layer: number;
        dead: boolean;
        downed: boolean;

        animType: Anim;
        animSeq: number;

        actionType: Action;
        actionSeq: number;

        wearingPan: boolean;
        healEffect: boolean;
        lastStandEffect: boolean;

        frozen: boolean;
        frozenOri: number;
        frozenType: string;

        /** how cold the Frostmaw's breath has made them: 0 to FrostConfig.levels (utils/frost.ts) */
        chill: number;
        /** in a block of ice */
        solid: boolean;
        /** which block it is: another one every time */
        iceSeq: number;

        hasteType: Exclude<HasteType, HasteType.Count>;
        hasteSeq: number;

        actionItem: string;

        scale: number;

        role: string;

        perks: Array<{
            type: string;
            droppable: boolean;
        }>;

        /** on the way down from the sleigh (shared/utils/sleighDrop.ts) */
        dropState: DropState;
        /** where they sit on it */
        dropSeat: number;
        /** seconds into falling, or into hanging under the parachute */
        dropTime: number;

        /** how far their aura has grown in this match (utils/aura.ts) */
        auraLevel: number;
    };
    [ObjectType.Obstacle]: {
        healthT: number;
        type: string;
        layer: number;
        dead: boolean;
        isDoor: boolean;
        door?: {
            open: boolean;
            canUse: boolean;
            locked: boolean;
            seq: number;
        };
        isButton: boolean;
        button?: {
            onOff: boolean;
            canUse: boolean;
            seq: number;
        };
        isPuzzlePiece: boolean;
        parentBuildingId?: number;
        isSkin: boolean;
        skinPlayerId?: number;
    };
    [ObjectType.Loot]: {
        type: string;
        layer: number;
        isOld: boolean;
        isPreloadedGun: boolean;
        count: number;
        hasOwner: boolean;
        ownerId: number;
    };
    [ObjectType.LootSpawner]: unknown;
    [ObjectType.DeadBody]: {
        layer: number;
        playerId: number;
    };
    [ObjectType.Building]: {
        pos: Vec2;
        type: string;
        ori: number;
        layer: number;
    };
    [ObjectType.Structure]: {
        pos: Vec2;
        type: string;
        ori: number;
        interiorSoundEnabled: boolean;
        interiorSoundAlt: boolean;
        layerObjIds: number[];
    };
    [ObjectType.Decal]: {
        pos: Vec2;
        scale: number;
        type: string;
        ori: number;
        layer: number;
        goreKills: number;
    };
    [ObjectType.Projectile]: {
        type: string;
        layer: number;
    };
    [ObjectType.Smoke]: {
        layer: number;
        interior: number;
    };
    [ObjectType.Airdrop]: {
        pos: Vec2;
        /** the Legendary Drop: it has a parachute of its own */
        legendary: boolean;
    };
    [ObjectType.Vehicle]: {
        type: string;
        layer: number;
        healthT: number;
        /** a burnt-out wreck */
        dead: boolean;
        /** counts up at every knock, for the sound and the sparks */
        hitSeq: number;
        /** the player riding it, or 0 */
        driverId: number;
        /** who stands on its deck: a place each, 0 for a free one */
        deckIds: number[];
        /** counts up with every shot of its cannon */
        shotSeq: number;
    };
    [ObjectType.Husky]: {
        /** which of them it is: its name and its coat (HuskyLooks) */
        look: number;
        layer: number;
        mood: HuskyMood;
        /** the player it goes with, or 0 */
        ownerId: number;
        /** the vehicle it sits on, or 0 */
        rideId: number;
        /** what it said last; the count goes up each time */
        voice: HuskyVoice;
        voiceSeq: number;
        /** it smells somebody: which way, and which of HuskyConfig.scents that is close to */
        scent: { angle: number; far: number } | null;
    };
}

export const ObjectSerializeFns: {
    [K in ObjectType]: {
        // in bytes not bits!
        serializedPartialSize: number;
        serializedFullSize: number;
        serializePart: (s: BitStream, data: ObjectsPartialData[K]) => void;
        serializeFull: (s: BitStream, data: ObjectsFullData[K]) => void;
        deserializePart: (s: BitStream, data: ObjectsPartialData[K]) => void;
        deserializeFull: (s: BitStream, data: ObjectsFullData[K]) => void;
    };
} = {
    [ObjectType.Player]: {
        serializedPartialSize: 6,
        serializedFullSize: 34, // calculating this one is... yeah...
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeUnitVec(data.dir, 8);
        },
        serializeFull: (s, data) => {
            s.writeGameType(data.outfit);
            s.writeGameType(data.backpack);
            s.writeGameType(data.helmet);
            s.writeGameType(data.chest);
            s.writeGameType(data.activeWeapon);

            s.writeBits(data.layer, 2);
            s.writeBoolean(data.dead);
            s.writeBoolean(data.downed);

            s.writeBits(data.animType, BitSizes.Anim);
            s.writeBits(data.animSeq, 3);

            s.writeBits(data.actionType, BitSizes.Action);
            s.writeBits(data.actionSeq, 3);

            s.writeBoolean(data.wearingPan);
            s.writeBoolean(data.healEffect);
            s.writeBoolean(data.lastStandEffect);

            s.writeBoolean(data.frozen);
            if (data.frozen) {
                s.writeBits(data.frozenOri, 2);
                s.writeGameType(data.frozenType);
            }

            s.writeBoolean(data.chill > 0);
            if (data.chill > 0) {
                s.writeBits(data.chill, 3);
                s.writeBoolean(data.solid);
                s.writeBits(data.iceSeq, 2);
            }

            s.writeBoolean(data.hasteType !== HasteType.None);
            if (data.hasteType !== HasteType.None) {
                s.writeBits(data.hasteType, BitSizes.Haste);
                s.writeBits(data.hasteSeq, 3);
            }

            s.writeBoolean(data.actionItem !== "");
            if (data.actionItem !== "") {
                s.writeGameType(data.actionItem);
            }

            const hasScale = data.scale !== 1;
            s.writeBoolean(hasScale);
            if (hasScale) {
                s.writeFloat(
                    data.scale,
                    Constants.PlayerMinScale,
                    Constants.PlayerMaxScale,
                    8,
                );
            }

            const hasRole = data.role !== "";
            s.writeBoolean(hasRole);
            if (hasRole) {
                s.writeGameType(data.role);
            }

            const hasPerks = data.perks.length > 0;
            s.writeBoolean(hasPerks);
            if (hasPerks) {
                s.writeArray(data.perks, BitSizes.Perks, (perk) => {
                    s.writeGameType(perk.type);
                    s.writeBoolean(perk.droppable);
                });
            }

            s.writeBits(data.dropState, 2);
            if (data.dropState === DropState.Aboard) {
                s.writeBits(data.dropSeat, 6);
            } else if (data.dropState !== DropState.None) {
                s.writeFloat(Math.min(data.dropTime, DropConfig.maxTime), 0, DropConfig.maxTime, 8);
            }

            s.writeBits(data.auraLevel, 2);
        },
        /* STRIP_FROM_PROD_CLIENT:END */
        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
            data.dir = s.readUnitVec(8);
        },
        deserializeFull: (s, data) => {
            data.outfit = s.readGameType();
            data.backpack = s.readGameType();
            data.helmet = s.readGameType();
            data.chest = s.readGameType();
            data.activeWeapon = s.readGameType();

            data.layer = s.readBits(2);
            data.dead = s.readBoolean();
            data.downed = s.readBoolean();

            data.animType = s.readBits(BitSizes.Anim);
            data.animSeq = s.readBits(3);

            data.actionType = s.readBits(BitSizes.Action);
            data.actionSeq = s.readBits(3);

            data.wearingPan = s.readBoolean();
            data.healEffect = s.readBoolean();
            data.lastStandEffect = s.readBoolean();

            data.frozen = s.readBoolean();
            data.frozenOri = 0;
            data.frozenType = "";
            if (data.frozen) {
                data.frozenOri = s.readBits(2);
                data.frozenType = s.readGameType();
            }

            data.chill = 0;
            data.solid = false;
            data.iceSeq = 0;
            if (s.readBoolean()) {
                data.chill = s.readBits(3);
                data.solid = s.readBoolean();
                data.iceSeq = s.readBits(2);
            }

            data.hasteType = HasteType.None;
            data.hasteSeq = -1;

            const hasHaste = s.readBoolean();
            if (hasHaste) {
                data.hasteType = s.readBits(BitSizes.Haste);
                data.hasteSeq = s.readBits(3);
            }

            const hasActionItem = s.readBoolean();
            data.actionItem = hasActionItem ? s.readGameType() : "";

            const hasScale = s.readBoolean();
            data.scale = hasScale
                ? s.readFloat(Constants.PlayerMinScale, Constants.PlayerMaxScale, 8)
                : 1;

            const hasRole = s.readBoolean();
            data.role = hasRole ? s.readGameType() : "";

            data.perks = [];
            const hasPerks = s.readBoolean();
            if (hasPerks) {
                data.perks = s.readArray(BitSizes.Perks, () => {
                    return {
                        type: s.readGameType(),
                        droppable: s.readBoolean(),
                    };
                });
            }

            data.dropState = s.readBits(2);
            data.dropSeat = 0;
            data.dropTime = 0;
            if (data.dropState === DropState.Aboard) {
                data.dropSeat = s.readBits(6);
            } else if (data.dropState !== DropState.None) {
                data.dropTime = s.readFloat(0, DropConfig.maxTime, 8);
            }

            data.auraLevel = s.readBits(2);
        },
    },
    [ObjectType.Obstacle]: {
        serializedPartialSize: 6,
        serializedFullSize: 16,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeBits(data.ori, 2);
            s.writeFloat(
                data.scale,
                Constants.MapObjectMinScale,
                Constants.MapObjectMaxScale,
                8,
            );
        },
        serializeFull: (s, data) => {
            s.writeFloat(data.healthT, 0, 1, 8);
            s.writeMapType(data.type);
            s.writeBits(data.layer, 2);
            s.writeBoolean(data.dead);
            s.writeBoolean(data.isDoor);
            if (data.isDoor) {
                s.writeBoolean(data.door!.open);
                s.writeBoolean(data.door!.canUse);
                s.writeBoolean(data.door!.locked);
                s.writeBits(data.door!.seq, 5);
            }

            s.writeBoolean(data.isButton);
            if (data.isButton) {
                s.writeBoolean(data.button!.onOff);
                s.writeBoolean(data.button!.canUse);
                s.writeBits(data.button!.seq, 6);
            }

            s.writeBoolean(data.isPuzzlePiece);
            if (data.isPuzzlePiece) s.writeUint16(data.parentBuildingId!);

            s.writeBoolean(data.isSkin);
            if (data.isSkin) s.writeUint16(data.skinPlayerId!);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
            data.ori = s.readBits(2);
            data.scale = s.readFloat(
                Constants.MapObjectMinScale,
                Constants.MapObjectMaxScale,
                8,
            );
        },
        deserializeFull: (s, data) => {
            data.healthT = s.readFloat(0, 1, 8);
            data.type = s.readMapType();
            data.layer = s.readBits(2);
            data.dead = s.readBoolean();
            data.isDoor = s.readBoolean();
            if (data.isDoor) {
                data.door = {} as ObjectsFullData[ObjectType.Obstacle]["door"];
                data.door!.open = s.readBoolean();
                data.door!.canUse = s.readBoolean();
                data.door!.locked = s.readBoolean();
                data.door!.seq = s.readBits(5);
            }
            data.isButton = s.readBoolean();
            if (data.isButton) {
                data.button = {} as ObjectsFullData[ObjectType.Obstacle]["button"];
                data.button!.onOff = s.readBoolean();
                data.button!.canUse = s.readBoolean();
                data.button!.seq = s.readBits(6);
            }
            data.isPuzzlePiece = s.readBoolean();
            if (data.isPuzzlePiece) {
                data.parentBuildingId = s.readUint16();
            }
            data.isSkin = s.readBoolean();
            if (data.isSkin) {
                data.skinPlayerId = s.readUint16();
            }
        },
    },
    [ObjectType.Building]: {
        serializedPartialSize: 2,
        serializedFullSize: 9,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeBoolean(data.ceilingDead);
            s.writeBoolean(data.occupied);
            s.writeBoolean(data.ceilingDamaged);
            s.writeBoolean(data.hasPuzzle);
            if (data.hasPuzzle) {
                s.writeBoolean(data.puzzle!.solved);
                s.writeBits(data.puzzle!.errSeq, 7);
            }
        },
        serializeFull: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeMapType(data.type);
            s.writeBits(data.ori, 2);
            s.writeBits(data.layer, 2);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.ceilingDead = s.readBoolean();
            data.occupied = s.readBoolean();
            data.ceilingDamaged = s.readBoolean();
            data.hasPuzzle = s.readBoolean();
            if (data.hasPuzzle) {
                data.puzzle = {
                    solved: s.readBoolean(),
                    errSeq: s.readBits(7),
                };
            }
        },
        deserializeFull: (s, data) => {
            data.pos = s.readMapPos();
            data.type = s.readMapType();
            data.ori = s.readBits(2);
            data.layer = s.readBits(2);
        },
    },
    [ObjectType.Structure]: {
        serializedPartialSize: 0,
        serializedFullSize: 10,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: () => {},
        serializeFull: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeMapType(data.type);
            s.writeBits(data.ori, 2);
            s.writeBoolean(data.interiorSoundEnabled);
            s.writeBoolean(data.interiorSoundAlt);
            for (let r = 0; r < GameConfig.structureLayerCount; r++) {
                s.writeUint16(data.layerObjIds[r]);
            }
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: () => {},
        deserializeFull: (s, data) => {
            data.pos = s.readMapPos();
            data.type = s.readMapType();
            data.ori = s.readBits(2);
            data.interiorSoundEnabled = s.readBoolean();
            data.interiorSoundAlt = s.readBoolean();
            data.layerObjIds = [];
            for (let r = 0; r < GameConfig.structureLayerCount; r++) {
                const a = s.readUint16();
                data.layerObjIds.push(a);
            }
        },
    },
    [ObjectType.LootSpawner]: {
        serializedPartialSize: 8,
        serializedFullSize: 0,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeMapType(data.type);
            s.writeBits(data.layer, 2);
        },
        serializeFull: () => {},
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
            data.type = s.readMapType();
            data.layer = s.readBits(2);
        },
        deserializeFull: () => {},
    },
    [ObjectType.Loot]: {
        serializedPartialSize: 4,
        serializedFullSize: 5,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
        },
        serializeFull: (s, data) => {
            s.writeGameType(data.type);
            s.writeUint8(data.count);
            s.writeBits(data.layer, 2);
            s.writeBoolean(data.isOld);
            s.writeBoolean(data.isPreloadedGun);
            s.writeBoolean(data.ownerId != 0);
            if (data.ownerId != 0) {
                s.writeUint16(data.ownerId);
            }
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
        },
        deserializeFull: (s, data) => {
            data.type = s.readGameType();
            data.count = s.readUint8();
            data.layer = s.readBits(2);
            data.isOld = s.readBoolean();
            data.isPreloadedGun = s.readBoolean();
            data.hasOwner = s.readBoolean();
            if (data.hasOwner) {
                data.ownerId = s.readUint16();
            }
        },
    },
    [ObjectType.DeadBody]: {
        serializedPartialSize: 4,
        serializedFullSize: 3,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
        },
        serializeFull: (s, data) => {
            s.writeUint8(data.layer);
            s.writeUint16(data.playerId);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
        },
        deserializeFull: (s, data) => {
            data.layer = s.readUint8();
            data.playerId = s.readUint16();
        },
    },
    [ObjectType.Decal]: {
        serializedPartialSize: 0,
        serializedFullSize: 8,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: () => {},
        serializeFull: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeFloat(
                data.scale,
                Constants.MapObjectMinScale,
                Constants.MapObjectMaxScale,
                8,
            );
            s.writeMapType(data.type);
            s.writeBits(data.ori, 2);
            s.writeBits(data.layer, 2);
            s.writeUint8(data.goreKills);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: () => {},
        deserializeFull: (s, data) => {
            data.pos = s.readMapPos();
            data.scale = s.readFloat(
                Constants.MapObjectMinScale,
                Constants.MapObjectMaxScale,
                8,
            );
            data.type = s.readMapType();
            data.ori = s.readBits(2);
            data.layer = s.readBits(2);
            data.goreKills = s.readUint8();
        },
    },
    [ObjectType.Projectile]: {
        serializedPartialSize: 8,
        serializedFullSize: 2,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeFloat(data.posZ, 0, GameConfig.projectile.maxHeight, 10);
            s.writeUnitVec(data.dir, 7);
        },
        serializeFull: (s, data) => {
            s.writeGameType(data.type);
            s.writeBits(data.layer, 2);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
            data.posZ = s.readFloat(0, GameConfig.projectile.maxHeight, 10);
            data.dir = s.readUnitVec(7);
        },
        deserializeFull: (s, data) => {
            data.type = s.readGameType();
            data.layer = s.readBits(2);
        },
    },
    [ObjectType.Smoke]: {
        serializedPartialSize: 5,
        serializedFullSize: 1,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeFloat(data.rad, 0, Constants.SmokeMaxRad, 8);
        },
        serializeFull: (s, data) => {
            s.writeBits(data.layer, 2);
            s.writeBits(data.interior, 6);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
            data.rad = s.readFloat(0, Constants.SmokeMaxRad, 8);
        },
        deserializeFull: (s, data) => {
            data.layer = s.readBits(2);
            data.interior = s.readBits(6);
        },
    },
    [ObjectType.Airdrop]: {
        serializedPartialSize: 1,
        serializedFullSize: 5,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeFloat(data.fallT, 0, 1, 7);
            s.writeBoolean(data.landed);
        },
        serializeFull: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeBoolean(data.legendary);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.fallT = s.readFloat(0, 1, 7);
            data.landed = s.readBoolean();
        },
        deserializeFull: (s, data) => {
            data.pos = s.readMapPos();
            data.legendary = s.readBoolean();
        },
    },
    [ObjectType.Vehicle]: {
        serializedPartialSize: 8,
        serializedFullSize: 13,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeFloat(data.heading, -Math.PI, Math.PI, 12);
            s.writeBoolean(data.turret !== null);
            if (data.turret !== null) s.writeFloat(data.turret, -Math.PI, Math.PI, 12);
        },
        serializeFull: (s, data) => {
            s.writeGameType(data.type);
            s.writeBits(data.layer, 2);
            s.writeFloat(data.healthT, 0, 1, 7);
            s.writeBoolean(data.dead);
            s.writeBits(data.hitSeq, 3);
            s.writeUint16(data.driverId);
            s.writeBits(data.deckIds.length, 2);
            for (const id of data.deckIds) s.writeUint16(id);
            s.writeBits(data.shotSeq, 3);
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
            data.heading = s.readFloat(-Math.PI, Math.PI, 12);
            data.turret = s.readBoolean() ? s.readFloat(-Math.PI, Math.PI, 12) : null;
        },
        deserializeFull: (s, data) => {
            data.type = s.readGameType();
            data.layer = s.readBits(2);
            data.healthT = s.readFloat(0, 1, 7);
            data.dead = s.readBoolean();
            data.hitSeq = s.readBits(3);
            data.driverId = s.readUint16();
            const places = s.readBits(2);
            data.deckIds = [];
            for (let i = 0; i < places; i++) data.deckIds.push(s.readUint16());
            data.shotSeq = s.readBits(3);
        },
    },
    [ObjectType.Husky]: {
        serializedPartialSize: 6,
        serializedFullSize: 8,
        /* STRIP_FROM_PROD_CLIENT:START */
        serializePart: (s, data) => {
            s.writeMapPos(data.pos);
            s.writeFloat(data.heading, -Math.PI, Math.PI, 10);
        },
        serializeFull: (s, data) => {
            s.writeBits(data.look, 3);
            s.writeBits(data.layer, 2);
            s.writeBits(data.mood, 3);
            s.writeUint16(data.ownerId);
            s.writeUint16(data.rideId);
            s.writeBits(data.voice, 3);
            s.writeBits(data.voiceSeq, 3);
            s.writeBoolean(data.scent !== null);
            if (data.scent) {
                s.writeFloat(data.scent.angle, -Math.PI, Math.PI, 6);
                s.writeBits(data.scent.far, 2);
            }
        },
        /* STRIP_FROM_PROD_CLIENT:END */

        deserializePart: (s, data) => {
            data.pos = s.readMapPos();
            data.heading = s.readFloat(-Math.PI, Math.PI, 10);
        },
        deserializeFull: (s, data) => {
            data.look = s.readBits(3);
            data.layer = s.readBits(2);
            data.mood = s.readBits(3);
            data.ownerId = s.readUint16();
            data.rideId = s.readUint16();
            data.voice = s.readBits(3);
            data.voiceSeq = s.readBits(3);
            data.scent = s.readBoolean()
                ? { angle: s.readFloat(-Math.PI, Math.PI, 6), far: s.readBits(2) }
                : null;
        },
    },
    // * to please ts
    [ObjectType.Invalid]: {
        serializedPartialSize: 0,
        serializedFullSize: 0,
        deserializeFull: () => {},
        deserializePart: () => {},
        serializeFull: () => {},
        serializePart: () => {},
    },
};
