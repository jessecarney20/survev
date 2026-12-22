//
// The island's bosses that are not players (the Frost Golem is one: roleDefs.ts).
// The Ice Dragon's flying and fighting is in server/src/game/iceDragon.ts, its shape
// in shared/utils/dragonShape.ts, the drawing in client/src/iceDragon.ts.
//

export interface BossDef {
    readonly type: "boss";
    name: string;
    /** its place shows on everyone's map */
    mapIndicator: {
        sprite: string;
        tint: number;
        pulse: boolean;
        pulseTint: number;
    };
}

export const BossDefs: Record<string, BossDef> = {
    ice_dragon: {
        type: "boss",
        name: "Ice Dragon",
        mapIndicator: {
            sprite: "prismfall3d-dragon-icon.img",
            tint: 0xffffff,
            pulse: true,
            pulseTint: 0x4fe3ff,
        },
    },
};
