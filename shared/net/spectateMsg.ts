import type { AbstractMsg, BitStream } from "./net.ts";

export enum SpectateAction {
    None,
    Begin,
    Next,
    Prev,
    /** watch mode: back to the automatic camera */
    Auto,
    /** watch mode: stay on one player */
    Follow,
}

export class SpectateMsg implements AbstractMsg {
    action: SpectateAction = SpectateAction.None;
    /** who to follow */
    playerId = 0;

    serialize(s: BitStream) {
        s.writeUint8(this.action);
        s.writeUint16(this.playerId);
    }

    deserialize(s: BitStream) {
        this.action = s.readUint8();
        this.playerId = s.readUint16();
    }
}
