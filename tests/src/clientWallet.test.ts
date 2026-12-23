import { beforeEach, describe, expect, test, vi } from "vitest";
import { wallet } from "../../client/src/wallet.ts";
import { RewardsMsg, RewardState } from "../../shared/net/auraMsg.ts";

//
// The coins and the aura as the player's own game shows them.
//

function paid(state: RewardState, coins: number, aura: number, code = `code-${coins}-${aura}`, xp = 0) {
    const msg = new RewardsMsg();
    msg.xp = xp;
    msg.state = state;
    msg.code = code;
    msg.aura = aura;
    msg.pay.kills = coins;
    return msg;
}

let kept: string[][];
beforeEach(() => {
    vi.useFakeTimers();
    kept = [];
    wallet.keep = (waiting) => kept.push(waiting.map((r) => r.code));
    wallet.fetch = vi.fn();
    wallet.set(undefined);
    wallet.setWaiting([]);
    wallet.paid = undefined;
    return () => vi.useRealTimers();
});

describe("guests", () => {
    test("keep what they earned until they have an account", () => {
        wallet.matchPaid(paid(RewardState.Guest, 40, 120));
        wallet.matchPaid(paid(RewardState.Guest, 25, -30));
        expect([wallet.waitingCoins, wallet.waitingAura]).toEqual([65, 90]);
        expect(kept).toEqual([["code-40-120"], ["code-40-120", "code-25--30"]]);
        // what they had before the last match, for the bar that fills up
        expect(wallet.paid?.before).toEqual({ coins: 40, aura: 120, bestAura: 0, xp: 0 });
        expect(wallet.fetch).not.toHaveBeenCalled();
    });

    test("never see less than nothing", () => {
        wallet.matchPaid(paid(RewardState.Guest, 5, -80));
        expect(wallet.waitingAura).toBe(0);
        // a match that only cost them something is not worth keeping
        wallet.matchPaid(paid(RewardState.Guest, 0, -80));
        expect(kept).toHaveLength(1);
    });

    test("keep the XP for the battle pass too", () => {
        // (from an older version of the game: no XP in there)
        wallet.setWaiting([{ code: "old", coins: 3, aura: 0, at: 1 }]);
        expect(wallet.xp).toBe(0);
        wallet.matchPaid(paid(RewardState.Guest, 40, 120, "a", 90));
        // a bad match is worth something as well
        wallet.matchPaid(paid(RewardState.Guest, 0, -20, "b", 35));
        expect(wallet.xp).toBe(125);
        expect(wallet.paid).toMatchObject({ xp: 35, before: { xp: 90 } });
        expect(kept.at(-1)).toEqual(["old", "a", "b"]);
    });

    test("keep the last twenty matches", () => {
        for (let i = 1; i <= 25; i++) wallet.matchPaid(paid(RewardState.Guest, i, 0));
        expect(wallet.waiting).toHaveLength(20);
        expect(wallet.waiting[0].coins).toBe(6);
        expect(kept.at(-1)).toHaveLength(20);
    });
});

describe("with an account", () => {
    test("the new balance is asked for once the match is saved", () => {
        wallet.set({ coins: 100, aura: 50, bestAura: 50 });
        wallet.matchPaid(paid(RewardState.Saved, 30, 20));
        expect(wallet.paid).toMatchObject({ coins: 30, aura: 20, before: { coins: 100, aura: 50 } });
        expect(wallet.waiting).toEqual([]);
        expect(wallet.fetch).not.toHaveBeenCalled();
        vi.advanceTimersByTime(6000);
        expect(wallet.fetch).toHaveBeenCalled();
    });

    test("the XP is the account's, not what waited for a guest", () => {
        wallet.matchPaid(paid(RewardState.Guest, 40, 0, "a", 90));
        wallet.set({ coins: 0, aura: 0, bestAura: 0 });
        wallet.setXp(500);
        expect(wallet.xp).toBe(500);
        wallet.matchPaid(paid(RewardState.Saved, 10, 0, "b", 60));
        expect(wallet.paid).toMatchObject({ xp: 60, before: { xp: 500 } });
        // signed out: what still waits
        wallet.set(undefined);
        expect(wallet.xp).toBe(90);
    });

    test("a match that does not count changes nothing", () => {
        wallet.set({ coins: 100, aura: 50, bestAura: 50 });
        for (const state of [RewardState.Owner, RewardState.None]) wallet.matchPaid(paid(state, 30, 20));
        vi.advanceTimersByTime(6000);
        expect(wallet.fetch).not.toHaveBeenCalled();
        expect([kept, wallet.now.coins]).toEqual([[], 100]);
    });
});

test("whoever shows it hears of every change, until they stop listening", () => {
    const heard: number[] = [];
    const stop = wallet.onChange(() => heard.push(wallet.now.coins));
    wallet.set({ coins: 7, aura: 0, bestAura: 0 });
    expect(wallet.mine).toBe(true);
    stop();
    wallet.set(undefined);
    expect([heard, wallet.mine, wallet.now.coins]).toEqual([[7], false, 0]);
});
