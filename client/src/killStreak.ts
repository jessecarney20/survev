import type { Announcer } from "./announcer.ts";
import type { AudioManager } from "./audioManager.ts";

//
// Kill streak callouts: kills in quick succession pop a banner near the top of
// the screen (DOUBLE KILL, TRIPLE KILL, QUAD KILL, RAMPAGE) with a rising chime,
// one note more for each step up.
//

/** seconds between kills that still keep a streak going */
const WINDOW = 5;

const TIERS = [
    { name: "DOUBLE KILL", from: "#fff2b8", to: "#ffb02e", sound: "streak_02" },
    { name: "TRIPLE KILL", from: "#ffd9a0", to: "#ff6a2a", sound: "streak_03" },
    { name: "QUAD KILL", from: "#ffc2d1", to: "#ff2d5a", sound: "streak_04" },
    { name: "RAMPAGE", from: "#e9dcff", to: "#9b5cff", sound: "streak_04" },
];

export class KillStreak {
    private count = 0;
    private last = -Infinity;

    constructor(
        private audioManager: AudioManager,
        private announcer: Announcer,
    ) {}

    /** the watched player got a kill */
    kill() {
        const now = performance.now() / 1000;
        this.count = now - this.last <= WINDOW ? this.count + 1 : 1;
        this.last = now;
        if (this.count < 2) return;
        const tier = TIERS[Math.min(this.count, 5) - 2];
        this.announcer.show({
            text: tier.name,
            from: tier.from,
            to: tier.to,
            sub: this.count > 4 ? `${this.count} KILLS IN A ROW` : undefined,
        });
        this.audioManager.playSound(tier.sound, { channel: "ui", volumeScale: 0.85 });
    }

    /** forget the streak (a new match, or spectating someone else) */
    reset() {
        this.count = 0;
        this.last = -Infinity;
    }
}
