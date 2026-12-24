import type { AbstractMsg, BitStream } from "./net.ts";

/** how well bots play, in the order the owner menu and EditMsg.botDifficulty use */
export const BOT_DIFFICULTIES = ["easy", "normal", "hard", "pro", "real"] as const;
export type BotDifficulty = (typeof BOT_DIFFICULTIES)[number];

/** more than looking round and setting the match up: whoever does this earns nothing in the match */
export function helpsYourself(msg: EditMsg): boolean {
    return msg.godMode || msg.autoFire || msg.noClip || msg.healSelf || msg.maxGear || msg.maxGearNew
        || msg.speedEnabled || msg.gameSpeedEnabled || msg.zoomEnabled || msg.teleportToPings || msg.skipGas
        || msg.tpRandomPlayer || msg.toggleLayer || msg.promoteToRole || msg.moveObjs
        || [msg.spawnLootType, msg.giveGun, msg.summon, msg.tpBuilding].some((what) => what !== "");
}

export class EditMsg implements AbstractMsg {
    zoomEnabled = false;
    zoom = 1;

    speedEnabled = false;
    speed = 0;

    gameSpeedEnabled = false;
    gameSpeed = 1;

    loadNewMap = false;
    newMapSeed = 0;

    spawnLootType = "";
    promoteToRole = false;
    promoteToRoleType = "";

    toggleLayer = false;

    noClip = false;
    teleportToPings = false;
    godMode = false;
    moveObjs = false;
    preventGameStart = false;

    // owner menu: the server only accepts these with its owner key
    ownerKey = "";
    addBots = 0;
    removeBots = false;
    healSelf = false;
    skipGas = false;
    maxGear = false;
    autoFire = false;
    tpRandomPlayer = false;
    /** bots per match for future matches, 255 means no change */
    botCount = 255;
    /** index into BOT_DIFFICULTIES for this match and future ones, 255 means no change */
    botDifficulty = 255;
    /** teleport next to the first building of this type (owner menu landmark list) */
    tpBuilding = "";
    /** max gear with the new guns only */
    maxGearNew = false;
    /** put this gun in the owner's hands (owner menu new guns list) */
    giveGun = "";
    /** come here now: "ice_dragon", "frost_golem" or "husky" */
    summon = "";
    /** onto the owner's account */
    giveCoins = false;

    serialize(s: BitStream) {
        s.writeBoolean(this.zoomEnabled);
        if (this.zoomEnabled) {
            s.writeUint8(this.zoom);
        }

        s.writeBoolean(this.speedEnabled);
        if (this.speedEnabled) {
            s.writeFloat32(this.speed);
        }

        s.writeBoolean(this.gameSpeedEnabled);
        if (this.gameSpeedEnabled) {
            s.writeFloat32(this.gameSpeed);
        }

        s.writeBoolean(this.loadNewMap);
        if (this.loadNewMap) {
            s.writeUint32(this.newMapSeed);
        }

        s.writeGameType(this.spawnLootType);
        s.writeBoolean(this.promoteToRole);
        if (this.promoteToRole) {
            s.writeGameType(this.promoteToRoleType);
        }
        s.writeBoolean(this.toggleLayer);

        s.writeBoolean(this.noClip);
        s.writeBoolean(this.teleportToPings);
        s.writeBoolean(this.godMode);
        s.writeBoolean(this.moveObjs);
        s.writeBoolean(this.preventGameStart);

        s.writeString(this.ownerKey, 64);
        s.writeUint8(this.addBots);
        s.writeBoolean(this.removeBots);
        s.writeBoolean(this.healSelf);
        s.writeBoolean(this.skipGas);
        s.writeBoolean(this.maxGear);
        s.writeBoolean(this.autoFire);
        s.writeBoolean(this.tpRandomPlayer);
        s.writeUint8(this.botCount);
        s.writeUint8(this.botDifficulty);
        s.writeString(this.tpBuilding, 32);
        s.writeBoolean(this.maxGearNew);
        s.writeGameType(this.giveGun);
        s.writeString(this.summon, 16);
        s.writeBoolean(this.giveCoins);
    }

    deserialize(s: BitStream) {
        this.zoomEnabled = s.readBoolean();
        if (this.zoomEnabled) {
            this.zoom = s.readUint8();
        }

        this.speedEnabled = s.readBoolean();
        if (this.speedEnabled) {
            this.speed = s.readFloat32();
        }

        this.gameSpeedEnabled = s.readBoolean();
        if (this.gameSpeedEnabled) {
            this.gameSpeed = s.readFloat32();
        }

        this.loadNewMap = s.readBoolean();
        if (this.loadNewMap) {
            this.newMapSeed = s.readUint32();
        }

        this.spawnLootType = s.readGameType();
        this.promoteToRole = s.readBoolean();
        if (this.promoteToRole) {
            this.promoteToRoleType = s.readGameType();
        }
        this.toggleLayer = s.readBoolean();

        this.noClip = s.readBoolean();
        this.teleportToPings = s.readBoolean();
        this.godMode = s.readBoolean();
        this.moveObjs = s.readBoolean();
        this.preventGameStart = s.readBoolean();

        this.ownerKey = s.readString(64);
        this.addBots = s.readUint8();
        this.removeBots = s.readBoolean();
        this.healSelf = s.readBoolean();
        this.skipGas = s.readBoolean();
        this.maxGear = s.readBoolean();
        this.autoFire = s.readBoolean();
        this.tpRandomPlayer = s.readBoolean();
        this.botCount = s.readUint8();
        this.botDifficulty = s.readUint8();
        this.tpBuilding = s.readString(32);
        this.maxGearNew = s.readBoolean();
        this.giveGun = s.readGameType();
        this.summon = s.readString(16);
        this.giveCoins = s.readBoolean();
    }
}
