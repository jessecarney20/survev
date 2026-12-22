import { FrostConfig } from "../../../shared/utils/frost.ts";
import { math } from "../../../shared/utils/math.ts";
import type { Player } from "./objects/player.ts";

/** How cold one player is, from warm to frozen solid (shared/utils/frost.ts) */
export class Cold {
    /** 0 warm, 1 about to freeze */
    chill = 0;
    /** seconds left in the block of ice */
    solid = 0;
    /** goes up by one every time they freeze: the clients turn the block another way */
    seq = 0;

    private hold = 0;
    private immune = 0;
    private ice = 0;
    /** what the clients were told last */
    private told = 0;

    constructor(private player: Player) {}

    /** 0 to FrostConfig.levels */
    get level() {
        return this.solid > 0 ? FrostConfig.levels : Math.max(0, Math.ceil(this.chill * FrostConfig.levels - 0.001));
    }

    get frozen() {
        return this.solid > 0;
    }

    /** the share of their speed that is left */
    get speed() {
        return 1 - this.chill * FrostConfig.slow;
    }

    /** can the cold do anything to this one? */
    private feels() {
        const p = this.player;
        return !p.dead && !p.aloft && !p.shielded && !p.debug.godMode && p.role !== "frost_golem";
    }

    /** colder by this much. True if that froze them solid */
    add(amount: number) {
        if (this.solid > 0 || this.immune > 0 || !this.feels()) return false;
        this.hold = FrostConfig.hold;
        const p = this.player;
        // nobody freezes solid on a moving sled or on their knees, only nearly
        const most = p.vehicle || p.downed ? 0.9 : 1;
        this.chill = Math.max(this.chill, math.min(this.chill + amount, most));
        if (this.chill < 1) {
            this.tell();
            return false;
        }
        this.freeze();
        return true;
    }

    freeze() {
        this.chill = 1;
        this.solid = FrostConfig.solid;
        this.ice = FrostConfig.ice;
        this.seq = (this.seq + 1) % 4;
        const p = this.player;
        p.cancelAction();
        p.shootStart = false;
        // (a grenade in the hand goes where it was going to)
        p.weaponManager.throwThrowable();
        p.setDirty();
    }

    /** somebody hits the ice: this much of it gets through. (More frost doesn't break it) */
    hit(amount: number, frost: boolean) {
        if (!frost) this.ice -= amount;
        if (this.ice <= 0) this.shatter();
        return amount * FrostConfig.through;
    }

    /** the ice breaks */
    shatter() {
        if (this.solid <= 0) return;
        this.solid = 0;
        this.chill = 0.35;
        this.hold = 0;
        this.immune = FrostConfig.immune;
        this.player.setDirty();
    }

    update(dt: number) {
        if (this.solid > 0) {
            this.solid -= dt;
            if (this.solid <= 0) {
                this.solid = 0.001;
                this.shatter();
            }
            return;
        }
        if (this.immune > 0) this.immune -= dt;
        if (this.chill <= 0) return;
        if (this.hold > 0) this.hold -= dt;
        else this.chill = Math.max(0, this.chill - FrostConfig.thaw * dt);
        this.tell();
    }

    /** the clients hear of it when it shows */
    private tell() {
        const { level } = this;
        if (level === this.told) return;
        this.told = level;
        this.player.setDirty();
    }

    clear() {
        this.chill =
            this.solid =
            this.hold =
            this.immune =
                0;
        this.tell();
    }
}
