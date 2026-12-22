import type { VehicleDef } from "../defs/gameObjects/vehicleDefs.ts";
import { v2, type Vec2 } from "./v2.ts";

//
// The huskies of Prismfall: what the server (server/src/game/objects/husky.ts) and the
// client (client/src/objects/husky.ts) both have to know about them.
//

/** what one sees it do */
export enum HuskyMood {
    /** curled up in the snow */
    Sleep,
    /** sitting, its tail wagging */
    Sit,
    /** on its feet: running, or standing if it does not move */
    Go,
    /** standing there and barking */
    Bark,
    Dig,
    /** through the air after its owner, off a Frost Geyser or onto a sled */
    Leap,
    /** its owner is dead */
    Howl,
}

/** what one hears from it */
export enum HuskyVoice {
    /** there is somebody you can't see */
    Alarm,
    /** it dug something up */
    Found,
    /** somebody comes by who could be a friend */
    Hello,
    /** petted */
    Love,
    Howl,
}

export interface HuskyLook {
    name: string;
    /** the colour of its coat, laid over the grey one of the pictures */
    tint: number;
}

export const HuskyLooks: HuskyLook[] = [
    { name: "Koda", tint: 0xffffff },
    { name: "Biscuit", tint: 0xffdcb4 },
    { name: "Pepper", tint: 0xb4b9c6 },
    { name: "Maple", tint: 0xffc79c },
    { name: "Nuka", tint: 0xe4ecff },
    { name: "Skadi", tint: 0xffffff },
    { name: "Juniper", tint: 0xd9cfc6 },
    { name: "Comet", tint: 0xcdd6e6 },
];

export const HuskyConfig = {
    /** from the player's side to the dog's middle, to pet it */
    reach: 1.9,
    /** how close the one it smells is: the middle of each step, in units */
    scents: [11, 21, 31, 40],
};

/** where it sits on somebody's vehicle, forward and to the left of the middle, and which way it looks */
export function huskySeat(def: VehicleDef, taken: boolean[]): { pos: Vec2; turn: number } {
    // on the rack behind the one who drives, watching their back
    if (!def.deck.length) return { pos: v2.create(def.seat.x - 1.95, 0), turn: Math.PI };
    // on a deck: the last place that is free, or between everybody's feet
    for (let i = def.deck.length - 1; i >= 0; i--) if (!taken[i]) return { pos: v2.copy(def.deck[i]), turn: 0 };
    const sum = def.deck.reduce((a, b) => v2.add(a, b), v2.create(0, 0));
    return { pos: v2.mul(sum, 1 / def.deck.length), turn: 0 };
}
