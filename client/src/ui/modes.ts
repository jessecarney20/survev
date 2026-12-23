import { type MapDefKey, MapDefs } from "../../../shared/defs/mapDefs.ts";
import { GameConfig, type TeamMode } from "../../../shared/gameConfig.ts";

//
// What can be played. The server has one list of modes, each a map and a team size; the
// start screen asks for the two one after the other: which map, and how many in a team.
// (No page here, so that the tests can use it: modePicker.ts draws it.)
//

export interface Mode {
    mapName: string;
    teamMode: TeamMode;
    enabled: boolean;
}

export interface TeamSize {
    /** its place in the server's list, which is what the server wants to hear */
    mode: number;
    teamMode: TeamMode;
    /** "solo", "duo", "squad", or what the map calls it ("50v50") */
    text: string;
}

export interface MapChoice {
    map: string;
    name: string;
    /** what it looks like. Maps without a picture have their sign on their own colour */
    picture?: string;
    icon?: string;
    css?: string;
    sizes: TeamSize[];
}

/** what somebody picked: a map, and the team size they like best */
export interface Picked {
    map: string;
    team: number;
}

/** the maps in the order of the list, each once */
export function mapChoices(modes: Mode[]): MapChoice[] {
    const choices: MapChoice[] = [];
    modes.forEach(({ mapName, teamMode, enabled }, mode) => {
        if (!enabled) return;
        const { desc } = MapDefs[mapName as MapDefKey] ?? MapDefs.main;
        let choice = choices.find((c) => c.map === mapName);
        if (!choice) {
            choice = {
                map: mapName,
                name: desc.name,
                picture: desc.cardImg,
                icon: desc.icon || undefined,
                css: desc.buttonCss || undefined,
                sizes: [],
            };
            choices.push(choice);
        }
        const text = desc.buttonText ?? GameConfig.TeamModeToString[teamMode];
        // (the same twice in the list: once is enough)
        if (!choice.sizes.some((size) => size.teamMode === teamMode)) choice.sizes.push({ mode, teamMode, text });
    });
    for (const choice of choices) choice.sizes.sort((a, b) => a.teamMode - b.teamMode);
    return choices;
}

/**
 * The map and the team size that go with what they picked last. What is not there any
 * more (owners change their list) becomes the first there is.
 */
export function chosen(choices: MapChoice[], pick: Picked): { choice: MapChoice; size: TeamSize } | undefined {
    const choice = choices.find((c) => c.map === pick.map) ?? choices[0];
    if (!choice) return undefined;
    return { choice, size: choice.sizes.find((size) => size.teamMode === pick.team) ?? choice.sizes[0] };
}
