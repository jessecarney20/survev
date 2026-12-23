import { type AuraEvent, AuraEventList, type Pay, PayKinds } from "../utils/aura.ts";
import type { AbstractMsg, BitStream } from "./net.ts";

/** you just gained some aura, or lost some */
export class AuraMsg implements AbstractMsg {
    event: AuraEvent = "kill";
    /** all of this match so far */
    total = 0;

    serialize(s: BitStream) {
        s.writeUint8(AuraEventList.indexOf(this.event));
        s.writeInt16(this.total);
    }

    deserialize(s: BitStream) {
        this.event = AuraEventList[s.readUint8()];
        this.total = s.readInt16();
    }
}

/** what becomes of what you earned in a match */
export enum RewardState {
    /** it goes to your account */
    Saved,
    /** nobody is signed in: it is kept for whoever brings the code */
    Guest,
    /** the owner menu was used for more than looking round: this match does not count */
    Owner,
    /** there are no accounts here */
    None,
}

/** when your match is over: what it paid */
export class RewardsMsg implements AbstractMsg {
    state = RewardState.None;
    /** under this name the server knows it (server/src/api/economy) */
    code = "";
    aura = 0;
    pay: Pay = { time: 0, kills: 0, place: 0, bosses: 0 };
    /** for the battle pass */
    xp = 0;

    serialize(s: BitStream) {
        s.writeUint8(this.state);
        s.writeString(this.code);
        s.writeInt16(this.aura);
        for (const kind of PayKinds) s.writeUint16(this.pay[kind]);
        s.writeUint16(this.xp);
    }

    deserialize(s: BitStream) {
        this.state = s.readUint8();
        this.code = s.readString();
        this.aura = s.readInt16();
        for (const kind of PayKinds) this.pay[kind] = s.readUint16();
        this.xp = s.readUint16();
    }
}
