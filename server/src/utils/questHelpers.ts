import type { ConfigType } from "../../../configType.ts";
import {
    exclusivityGroups,
    type MapFilter,
    type MapFilterEntry,
    QuestDefs,
    QuestDifficulty,
    type QuestMapFilter,
} from "../../../shared/defs/gameObjects/questDefs.ts";
import { type MapDefKey, MapDefs } from "../../../shared/defs/mapDefs.ts";
import { MapId } from "../../../shared/gameConfig.ts";
import { passUtil } from "../../../shared/utils/passUtil.ts";

const questTypes = Object.keys(QuestDefs);

const incompatibleQuestMap = new Map(
    questTypes
        .map<[string, Set<string>]>(quest => {
            const incompatibleQuests = new Set(
                exclusivityGroups
                    .filter(g => g.includes(quest))
                    .flat(),
            );
            incompatibleQuests.delete(quest);

            return [
                quest,
                incompatibleQuests,
            ];
        })
        .filter(([, groups]) => groups.size > 0),
);

/** from here on every quest can come up */
const BEGINNER_UNTIL = 3;

export const questHelpers = {
    /** with so much XP in their pass */
    isBeginner(passType: string, totalXp: number): boolean {
        return totalXp < passUtil.xpForLevel(passType, BEGINNER_UNTIL);
    },

    getAvailableQuestsForModes(
        modes: ConfigType["modes"],
        currentQuests: ReadonlySet<string>,
        rerollingId?: string,
        beginner = false,
    ): string[] {
        modes = modes.filter(mode => mode.enabled);
        const serverMapNames = modes.map(mode => mode.mapName);

        // for top in solo / squad quests
        // filter them based on running modes not being normal mode
        // getting top in solos while a mode is running on squads is really frustrating :)
        const nonNormalTeamModes = modes
            .filter(m => MapDefs[m.mapName].mapId !== MapId.Main)
            .map(m => m.teamMode);

        const available = questTypes.filter(questType => {
            if (currentQuests.has(questType)) return false;

            const questDef = QuestDefs[questType];
            if (rerollingId !== undefined && questDef.difficulty === QuestDifficulty.Hard) {
                return false;
            }

            if (!questHelpers.satisfiesMapFilter(serverMapNames, questDef)) {
                return false;
            }

            const modeFilter = questDef.filters?.find(f => f.type === "team_mode");
            if (modeFilter !== undefined) {
                // (nobody can come in the top of the duos where there are none)
                if (!modes.some(m => m.teamMode === modeFilter.mode)) return false;
                if (nonNormalTeamModes.length > 0 && !nonNormalTeamModes.includes(modeFilter.mode)) return false;
            }

            const incompatibleQuests = incompatibleQuestMap.get(questType);
            if (incompatibleQuests === undefined) {
                return true;
            }

            const validBlockers = new Set(currentQuests);
            if (rerollingId !== undefined) {
                validBlockers.delete(rerollingId);
            }
            // (`isDisjointFrom` is too new for some phones, and this runs in browsers too)
            return ![...incompatibleQuests].some((quest) => validBlockers.has(quest));
        });
        if (!beginner) return available;

        // ("Fight the Ice Dragon" is no way to begin)
        const easy = available.filter((type) => QuestDefs[type].difficulty === QuestDifficulty.Easy);
        return easy.length > 0 ? easy : available;
    },

    satisfiesMapFilter(serverMaps: MapDefKey[], mapFilter: QuestMapFilter): boolean {
        if (mapFilter.mapFilterType === undefined) {
            return true;
        }

        return (mapFilter.mapFilterType === "only_on") === this.hasMapMatch(serverMaps, mapFilter.maps);
    },

    hasMapMatch(serverMaps: MapDefKey[], available: MapFilter): boolean {
        return serverMaps.some(map => available.some(a => this.matchesFilter(map, a)));
    },

    matchesFilter(map: MapDefKey, filter: MapFilterEntry): boolean {
        return typeof filter === "string" ? filter === map : filter === MapDefs[map].mapId;
    },
};
