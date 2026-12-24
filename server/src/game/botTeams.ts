import { util } from "../../../shared/utils/util.ts";
import { v2 } from "../../../shared/utils/v2.ts";
import type { AiBot } from "./botBarn.ts";
import type { Game } from "./game.ts";
import type { Group } from "./group.ts";
import type { Player } from "./objects/player.ts";

//
// Who plays with whom in a team match: a real player who wants company gets it, and the rest
// of the bots come in squads of their own, most of them complete.
//

/** as far as somebody comes over to a player who joined late */
const NEARBY = 90;

export class BotTeams {
    /** the squad that is being put together, and how many it still lacks */
    private open: { group: Group; left: number } | null = null;

    constructor(private readonly game: Game) {}

    /** the squad for the next bot */
    next(): Group | undefined {
        const { isTeamMode, playerBarn, teamMode } = this.game;
        if (!isTeamMode) return undefined;
        const lonely = playerBarn.groups.find((g) => this.room(g) > 0);
        if (lonely) return lonely;
        if (!this.open?.left) {
            const size = Math.random() < 0.75 ? teamMode : util.randomInt(1, teamMode - 1);
            this.open = { group: playerBarn.addGroup(false), left: size };
        }
        this.open.left--;
        return this.open.group;
    }

    /** how many bots a real player in there would still like (their friends may be on the way) */
    private room(group: Group) {
        const people = group.players.filter((p) => !p.client.isAiBot);
        if (!group.autoFill || !people.some((p) => !p.dead)) return 0;
        const bots = group.players.length - people.length;
        return group.maxPlayers - Math.max(group.reservedSlots, people.length) - bots;
    }

    /** a real player is about to join this squad: one of the bots goes to play with others */
    makeRoom(group: Group) {
        while (group.players.length >= group.maxPlayers) {
            const bot = group.players.filter((p) => p.client.isAiBot).pop();
            if (!bot) return;
            this.move(bot, this.game.playerBarn.addGroup(false));
        }
    }

    /** somebody real came when all the squads were made: a few bots leave theirs for them */
    join(player: Player) {
        const { group } = player;
        if (!group) return;
        for (let n = this.room(group); n > 0; n--) {
            const [bot] = this.game.botBarn.bots
                .filter(({ player: p }) => {
                    if (p.dead || p.downed || p.group === group || (p.group?.players.length ?? 0) < 2) return false;
                    if (p.group!.players.some((m) => !m.client.isAiBot)) return false;
                    return (p.aloft && player.aloft) || v2.distance(p.pos, player.pos) < NEARBY;
                })
                .sort((a, b) => size(b) - size(a));
            if (!bot) return;
            this.move(bot.player, group);
        }
    }

    private move(player: Player, to: Group) {
        const { playerBarn, map } = this.game;
        const from = player.group;
        from?.removePlayer(player);
        to.addPlayer(player);
        if (!map.factionMode) player.teamId = player.groupId;
        for (const group of [from, to]) {
            for (const p of group?.players ?? []) p.groupStatusDirty = p.playerStatusDirty = true;
        }
        playerBarn.regrouped(player);
        this.game.botBarn.of(player)?.newSquad();
    }
}

function size(bot: AiBot) {
    return bot.player.group?.livingPlayers.length ?? 0;
}
