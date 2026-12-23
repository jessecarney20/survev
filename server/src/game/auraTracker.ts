import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { DamageType } from "../../../shared/gameConfig.ts";
import { AuraMsg, MsgType, RewardsMsg, RewardState } from "../../../shared/net/net.ts";
import {
    type AuraEvent,
    AuraEvents,
    auraLevel,
    AuraRules,
    type MatchDeeds,
    matchPay,
    matchXp,
    totalPay,
} from "../../../shared/utils/aura.ts";
import { v2 } from "../../../shared/utils/v2.ts";
import type { DamageParams } from "./objects/gameObject.ts";
import type { Player } from "./objects/player.ts";

//
// What one player gains (or loses) in aura during a match, how far it has grown, and what
// the match pays them in the end. The rules are in shared/utils/aura.ts, what becomes of it
// in server/src/api/economy.
//

/** what the database is told about somebody's match */
export interface MatchReward {
    code: string;
    userId: string | null;
    gameId: string;
    coins: number;
    aura: number;
    xp: number;
}

/** once a match and no more */
const ONCE = new Set<AuraEvent>(["leader", "top_10", "top_5", "top_3", "win", "first_out"]);
const MOST: Partial<Record<AuraEvent, number>> = { revive: 5 };

const PLACES = [["top_10", 10], ["top_5", 5], ["top_3", 3]] as const;

export class AuraTracker {
    points = 0;
    /** for everybody to see: 0 to MAX_AURA_LEVEL */
    level = 0;
    golems = 0;
    dragons = 0;
    legendary = 0;
    /** they helped themselves with the owner menu: this match does not count */
    cheated = false;
    settled = false;
    readonly counts: Partial<Record<AuraEvent, number>> = {};
    private lastKill = -Infinity;
    private spree = 0;

    constructor(private readonly player: Player) {}

    private get game() {
        return this.player.game;
    }

    private get isBot() {
        return this.player.client.isAiBot || this.player.bot;
    }

    add(event: AuraEvent) {
        // (whoever goes down in the last blast of the match has won or lost already)
        if (this.settled || !this.game.started) return;
        const before = this.counts[event] ?? 0;
        if (before >= (ONCE.has(event) ? 1 : MOST[event] ?? Infinity)) return;
        this.counts[event] = before + 1;
        const { questManager } = this.player;
        questManager.deed(event);
        questManager.deed("aura", AuraEvents[event]);

        this.points = Math.max(AuraRules.lowest, this.points + AuraEvents[event]);
        const level = auraLevel(this.points);
        // (it does not shrink before everybody's eyes)
        if (level > this.level) {
            this.level = level;
            this.player.setDirty();
        }
        if (this.isBot || this.player.disconnected) return;
        const msg = new AuraMsg();
        msg.event = event;
        msg.total = this.points;
        this.player.client.sendMsg(MsgType.Aura, msg);
    }

    /** they killed `victim`, who may have been in a block of ice */
    killed(victim: Player, params: DamageParams, inIce: boolean) {
        if (victim.role === "frost_golem") {
            this.golems++;
            this.add("golem");
            return;
        }
        this.add("kill");
        const now = this.game.startedTime;
        this.spree = now - this.lastKill <= AuraRules.spree ? this.spree + 1 : 0;
        this.lastKill = now;
        if (this.spree > 0) this.add(this.spree > 1 ? "spree" : "double");

        const weapon = params.weaponSourceType || params.gameSourceType || "";
        const def = GameObjectDefs.typeToDefSafe(params.gameSourceType ?? "");
        if (weapon === "fists") this.add("fists");
        else if (def?.type === "melee") this.add("melee");
        else if (def?.type === "vehicle" && weapon === params.gameSourceType && !params.isExplosion) this.add("ram");
        else if (
            def?.type === "gun"
            && !params.isExplosion
            && v2.distance(this.player.pos, victim.pos) >= AuraRules.longShot
        ) this.add("long_shot");

        if (inIce) this.add("shatter");
        if (victim.isKillLeader) this.add("leader_down");
        if (!this.player.dead && !this.player.downed && this.player.health < AuraRules.clutchHealth) {
            this.add("clutch");
        }
    }

    /** they died: some ways to go are more embarrassing than others */
    died(params: DamageParams) {
        const by = params.killCreditSource ?? params.source;
        if (params.damageType === DamageType.Gas) this.add("gas");
        else if (params.damageType === DamageType.Airstrike) this.add("meteor");
        else if (by === this.player && params.damageType === DamageType.Player) this.add("own_blast");
        else if (params.gameSourceType === "fists") this.add("punched");
        // (`killedIndex` counts from 0)
        if (this.player.killedIndex === 0 && this.teams >= 10) this.add("first_out");
    }

    /** somebody else is out: so many are left */
    outlived(left: number) {
        if (this.player.dead || this.player.role === "frost_golem") return;
        for (const [event, place] of PLACES) {
            if (left <= place && this.teams >= place * 2) this.add(event);
        }
    }

    openedCrate(type: string) {
        if (type !== "prism_airdrop_legendary") return;
        this.legendary++;
        this.add("legendary");
    }

    shotDragon() {
        this.dragons++;
        this.add("dragon");
    }

    /** how many players, or teams, were in this match */
    private get teams() {
        const { game } = this;
        if (game.map.factionMode) return game.playerBarn.teams.length;
        return game.isTeamMode ? game.playerBarn.groups.length : game.playerBarn.players.length;
    }

    /**
     * Their match is over (or they are leaving): add it up. Does nothing while a team mate
     * can still win it for them.
     */
    settle(winningTeamId?: number) {
        const { player, game } = this;
        if (this.settled || !game.started) return;
        const won = winningTeamId !== undefined && winningTeamId === player.teamId;
        const team = game.map.factionMode ? player.team : game.isTeamMode ? player.group : undefined;
        const out = team ? team.livingPlayers.length === 0 : player.dead;
        const left = player.disconnected && !player.dead;
        if (!out && !left && !game.over) return;
        if (won) this.add("win");
        this.settled = true;
        if (this.isBot || game.config.watch) return;

        const deeds: MatchDeeds = {
            time: player.timeAlive,
            kills: player.kills,
            place: won ? 1 : left ? Infinity : game.modeManager.aliveCount() + 1,
            of: this.teams,
            golems: this.golems,
            dragons: this.dragons,
            legendary: this.legendary,
        };
        const msg = new RewardsMsg();
        msg.aura = this.points;
        msg.pay = matchPay(deeds);
        msg.xp = matchXp(deeds);
        const { userId } = player;
        if (!game.paysRewards) msg.state = RewardState.None;
        else if (this.cheated) msg.state = RewardState.Owner;
        else msg.state = userId ? RewardState.Saved : RewardState.Guest;

        // (a guest who has left will never hear of the code)
        if (msg.state === RewardState.Saved || (msg.state === RewardState.Guest && !player.disconnected)) {
            // (not before: a match in the player's own browser may have no `crypto`)
            msg.code = crypto.randomUUID();
            game.sendReward({
                code: msg.code,
                userId,
                gameId: game.id,
                coins: totalPay(msg.pay),
                aura: this.points,
                xp: msg.xp,
            }, deeds);
        }
        if (!player.disconnected) player.client.sendMsg(MsgType.Rewards, msg);
    }
}
