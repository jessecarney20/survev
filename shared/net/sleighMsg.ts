import type { Vec2 } from "../utils/v2.ts";
import { v2 } from "../utils/v2.ts";
import type { AbstractMsg, BitStream } from "./net.ts";

//
// Where the sleigh is that everyone arrives on (server/src/game/sleighDrop.ts). Sent to
// everybody with every update for as long as it is around.
//

/** it starts and ends out over the sea, off the edge of the map */
const FIELD = { min: -256, max: 1280, bits: 17 };

const writePos = (s: BitStream, pos: Vec2) => s.writeVec(pos, FIELD.min, FIELD.min, FIELD.max, FIELD.max, FIELD.bits);
const readPos = (s: BitStream) => s.readVec(FIELD.min, FIELD.min, FIELD.max, FIELD.max, FIELD.bits);

export class SleighMsg implements AbstractMsg {
    pos = v2.create(0, 0);
    /** the way it flies, in radians */
    heading = 0;
    /** under way (before that it waits for its passengers) */
    flying = false;
    /** past the island and out of sight */
    gone = false;
    /** the first and the last place to jump */
    from = v2.create(0, 0);
    to = v2.create(0, 0);
    canJump = false;
    /** how many are still sitting on it */
    aboard = 0;

    serialize(s: BitStream) {
        /* STRIP_FROM_PROD_CLIENT:START */
        writePos(s, this.pos);
        s.writeFloat(this.heading, -Math.PI, Math.PI, 13);
        s.writeBoolean(this.flying);
        s.writeBoolean(this.gone);
        s.writeBoolean(this.canJump);
        writePos(s, this.from);
        writePos(s, this.to);
        s.writeUint8(this.aboard);
        /* STRIP_FROM_PROD_CLIENT:END */
    }

    deserialize(s: BitStream) {
        this.pos = readPos(s);
        this.heading = s.readFloat(-Math.PI, Math.PI, 13);
        this.flying = s.readBoolean();
        this.gone = s.readBoolean();
        this.canJump = s.readBoolean();
        this.from = readPos(s);
        this.to = readPos(s);
        this.aboard = s.readUint8();
    }
}
