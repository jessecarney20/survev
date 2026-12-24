import { type SettingsResponse, settingsSchema, SYNCED_KEYS, type SyncedSettings } from "../../shared/types/account.ts";
import type { Account } from "./account.ts";
import { api } from "./api.ts";
import type { ConfigKey, ConfigManager } from "./config.ts";

//
// Settings, key binds and the player's name are kept with the account. They are sent a
// moment after a change and fetched when somebody signs in, so every device has the same.
// A device that was cut off sends what it could not save when it comes back.
//

const STORE = "survev_settings_sync";
const WAIT = 1500;
/** after it did not work */
const AGAIN = 20_000;

type Status = "saved" | "saving" | "failed";

export class SettingsSync {
    status: Status = "saved";
    onStatus?: () => void;

    private timer: ReturnType<typeof setTimeout> | undefined;
    private applying = false;
    private fetched = false;

    constructor(
        private config: ConfigManager,
        private account: Account,
        /** the settings of the account are in the config now: show them */
        private onApplied: () => void,
    ) {
        config.addModifiedListener((key) => this.onModified(key));
        account.addEventListener("login", () => this.fetch());
        window.addEventListener("pagehide", () => this.flush(true));
        document.addEventListener("visibilitychange", () => {
            if (document.hidden) this.flush(true);
        });
        window.addEventListener("online", () => this.flush());
    }

    /** the settings of this device; what is not valid stays here */
    collect(): SyncedSettings {
        const out: Record<string, unknown> = {};
        for (const key of SYNCED_KEYS) {
            const value = settingsSchema.shape[key].safeParse(this.config.get(key));
            if (value.success && value.data !== undefined) out[key] = value.data;
        }
        return out as SyncedSettings;
    }

    /** whose changes have not been sent yet */
    private get unsent() {
        try {
            return localStorage.getItem(STORE);
        } catch {
            return null;
        }
    }

    private set unsent(user: string | null) {
        try {
            if (user) localStorage.setItem(STORE, user);
            else localStorage.removeItem(STORE);
        } catch {
            // (private browsing: then they are only sent while the page is open)
        }
    }

    private setStatus(status: Status) {
        this.status = status;
        this.onStatus?.();
    }

    private onModified(key?: ConfigKey) {
        if (this.applying || !key || !this.account.loggedIn) return;
        if (!(SYNCED_KEYS as string[]).includes(key)) return;
        this.unsent = this.account.profile.slug;
        this.setStatus("saving");
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.send(), WAIT);
    }

    /** right away, if something waits; `leaving` = the page is about to go */
    async flush(leaving = false) {
        if (this.timer === undefined) return;
        clearTimeout(this.timer);
        await this.send(leaving);
    }

    private async post(path: string, body: object, keepalive = false) {
        const res = await fetch(api.resolveUrl(`/api/user/${path}`), {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
            keepalive,
        });
        if (!res.ok) throw new Error(String(res.status));
        return await res.json();
    }

    private async send(leaving = false) {
        this.timer = undefined;
        if (!this.account.loggedIn) return;
        // (not before the account's own have arrived: they would be lost)
        if (!this.fetched) return await this.fetch();
        const user = this.account.profile.slug;
        const settings = this.collect();
        try {
            await this.post("save_settings", { settings }, leaving);
            // (they may have changed something meanwhile)
            if (this.timer !== undefined) return;
            this.unsent = null;
            this.setStatus("saved");
        } catch {
            this.unsent = user;
            this.failed();
        }
    }

    private failed() {
        this.setStatus("failed");
        clearTimeout(this.timer);
        this.timer = setTimeout(() => this.send(), AGAIN);
    }

    private async fetch() {
        this.fetched = false;
        let settings: SettingsResponse["settings"];
        try {
            ({ settings } = await this.post("settings", {}) as SettingsResponse);
        } catch {
            this.failed();
            return;
        }
        this.fetched = true;
        const known = settings && settingsSchema.safeParse(settings);
        if (known?.success && this.unsent !== this.account.profile.slug) this.apply(known.data);
        else await this.send();
        // (whoever has an account has a name: they need not type it once more)
        if (this.account.loggedIn && !this.config.get("playerName")) {
            this.config.set("playerName", this.account.profile.username);
        }
    }

    private apply(settings: SyncedSettings) {
        this.applying = true;
        for (const key of SYNCED_KEYS) {
            const value = settings[key];
            if (value !== undefined && value !== this.config.get(key)) this.config.set(key, value as never);
        }
        this.onApplied();
        this.applying = false;
        this.unsent = null;
        this.setStatus("saved");
    }
}
