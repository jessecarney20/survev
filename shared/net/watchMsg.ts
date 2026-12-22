import type { AbstractMsg, BitStream } from "./net.ts";

//
// Watch mode (server/src/game/director.ts, client/src/watchMode.ts): what the screen
// of someone watching a bot match shows on top of the game itself. Sent to viewers
// only, with every update.
//

export interface WatchedPlayer {
    id: number;
    /** 0 to 100 */
    health: number;
}

export interface WatchTableRow {
    id: number;
    kills: number;
    alive: boolean;
}

export class WatchMsg implements AbstractMsg {
    /** the camera picks who to follow by itself */
    auto = true;
    /** a cut to somewhere else is coming in a moment */
    cutting = false;
    /** who the player on screen is up against (0: nobody) */
    foeId = 0;
    /** the last one standing (0: the match is still on) */
    winnerId = 0;
    /** everyone in the picture */
    players: WatchedPlayer[] = [];
    /** the most kills in the match so far, sent now and then */
    table: WatchTableRow[] = [];

    serialize(s: BitStream) {
        /* STRIP_FROM_PROD_CLIENT:START */
        s.writeBoolean(this.auto);
        s.writeBoolean(this.cutting);
        s.writeUint16(this.foeId);
        s.writeUint16(this.winnerId);
        s.writeArray(this.players, 8, (player) => {
            s.writeUint16(player.id);
            s.writeUint8(player.health);
        });
        s.writeArray(this.table, 8, (row) => {
            s.writeUint16(row.id);
            s.writeUint8(row.kills);
            s.writeBoolean(row.alive);
        });
        /* STRIP_FROM_PROD_CLIENT:END */
    }

    deserialize(s: BitStream) {
        this.auto = s.readBoolean();
        this.cutting = s.readBoolean();
        this.foeId = s.readUint16();
        this.winnerId = s.readUint16();
        this.players = s.readArray(8, () => ({
            id: s.readUint16(),
            health: s.readUint8(),
        }));
        this.table = s.readArray(8, () => ({
            id: s.readUint16(),
            kills: s.readUint8(),
            alive: s.readBoolean(),
        }));
    }
}
