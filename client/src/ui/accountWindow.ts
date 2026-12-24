import $ from "jquery";
import {
    AccountRules,
    passwordProblem,
    type RecoverResponse,
    type SignInResponse,
    type SignUpResponse,
} from "../../../shared/types/account.ts";
import type { Account } from "../account.ts";
import { api } from "../api.ts";
import { helpers } from "../helpers.ts";
import { kept, offline } from "../offline.ts";
import { proxy } from "../proxy.ts";
import type { SettingsSync } from "../settingsSync.ts";
import type { Localization } from "./localization.ts";
import { MenuModal } from "./menuModal.ts";
import { ownerMenu } from "./ownerMenu.ts";
import { thousands } from "./rewards.ts";

//
// Everything about the player's account in one window, the same on computers and phones:
// making one, signing in, getting back in with the recovery code, and once signed in
// the name, the password, the statistics and the way out. (Without a server the accounts
// are kept by the page itself, and the statistics have no page of their own.)
//

type View =
    | "create"
    | "signin"
    | "recover"
    | "code"
    | "home"
    | "name"
    | "password"
    | "newcode"
    | "reset"
    | "delete";

/** the way back from a page inside the window */
const BACK: Partial<Record<View, View>> = {
    recover: "signin",
    name: "home",
    password: "home",
    newcode: "home",
    reset: "home",
    delete: "home",
};

interface Field {
    row: JQuery;
    input: JQuery<HTMLInputElement>;
}

export class AccountWindow {
    modal: MenuModal;
    private root = $("#your-account");
    private body = $("#your-account-body");
    private view: View = "create";
    /** a line above the forms: why the window came up */
    private reason = "";
    private busy = false;

    constructor(
        private account: Account,
        private localization: Localization,
        private sync: SettingsSync,
    ) {
        this.modal = new MenuModal($("#modal-your-account"));
        const onKey = (e: JQuery.KeyDownEvent) => {
            // (the code must be seen: only its button leads on)
            if (e.key === "Escape" && this.view !== "code") this.modal.hide();
        };
        this.modal.onShow(() => {
            $(document).on("keydown", onKey);
        });
        this.modal.onHide(() => {
            $(document).off("keydown", onKey);
            this.reason = "";
        });
        this.root.find("#your-account-back").on("click", () => this.open(BACK[this.view] ?? "home"));
        // typing must not trigger the shortcuts of the menu and the game
        this.root.on("keydown keyup keypress", (e) => {
            if (e.key !== "Escape") e.stopPropagation();
        });
        sync.onStatus = () => this.showSaved();
        window.addEventListener("survev-kept", () => this.showSaved());
        account.addEventListener("requestsComplete", () => {
            if (this.modal.isVisible() && this.view === "home") this.open("home");
        });
    }

    private t(key: string, ...sub: string[]) {
        let text = this.localization.translate(key);
        sub.forEach((s, i) => text = text.replace(`{${i}}`, s));
        return text;
    }

    /** opens it where the player is: signed in or not */
    show(opts: { reason?: string; view?: View } = {}) {
        this.reason = opts.reason ?? "";
        const been = !!this.account.config.get("profile");
        const first: View = this.account.loggedIn
            ? "home"
            : proxy.signUpOpen() && !been
            ? "create"
            : "signin";
        this.open(opts.view ?? first);
        this.modal.show();
        this.focusFirst();
    }

    hide() {
        this.modal.hide();
    }

    private focusFirst() {
        // (on a phone the keyboard would jump up and cover the window)
        if (window.matchMedia("(hover: hover)").matches) this.body.find("input").first().trigger("focus");
    }

    private open(view: View) {
        this.view = view;
        this.busy = false;
        const outside = !this.account.loggedIn && (view === "create" || view === "signin");
        this.root.toggleClass("with-tabs", outside && proxy.signUpOpen());
        this.root.find("#your-account-back").toggle(!!BACK[view]);
        this.root.find(".win-close").toggle(view !== "code");
        this.root.find("h2").text(this.t(`account-title-${view === "create" || view === "signin" ? "in" : view}`));
        this.body.empty().scrollTop(0);
        if (this.root.hasClass("with-tabs")) this.body.append(this.tabs());
        if (this.reason && outside) this.body.append($("<p/>", { class: "account-reason", text: this.reason }));
        this[`${view}View`]();
        this.focusFirst();
    }

    private tabs() {
        const tabs = $("<div/>", { class: "account-tabs", role: "tablist" });
        for (const view of ["create", "signin"] as const) {
            tabs.append(
                $("<button/>", {
                    type: "button",
                    role: "tab",
                    "aria-selected": String(view === this.view),
                    class: view === this.view ? "on" : "",
                    text: this.t(`account-tab-${view}`),
                }).on("click", () => this.open(view)),
            );
        }
        return tabs;
    }

    //
    // Forms
    //

    private field(label: string, attrs: Record<string, string | number>, hint?: string): Field {
        const id = `account-field-${label}`;
        const input = $<HTMLInputElement>("<input/>", {
            id,
            class: "account-input",
            type: "text",
            autocapitalize: "off",
            autocorrect: "off",
            spellcheck: "false",
            ...attrs,
        });
        const box = $("<div/>", { class: "account-input-box" }).append(input);
        if (attrs.type === "password") {
            const eye = $("<button/>", {
                type: "button",
                class: "account-eye",
                "aria-label": this.t("account-show-password"),
                "aria-pressed": "false",
            }).on("click", () => {
                const shown = input.attr("type") === "text";
                input.attr("type", shown ? "password" : "text").trigger("focus");
                eye.attr("aria-pressed", String(!shown)).toggleClass("on", !shown);
            });
            box.append(eye);
        }
        const row = $("<div/>", { class: "account-field" }).append(
            $("<label/>", { for: id, text: this.t(`account-${label}`) }),
            box,
        );
        if (hint) row.append($("<small/>", { text: hint }));
        return { row, input };
    }

    private nameField(value = "") {
        const field = this.field("name", {
            name: "username",
            autocomplete: "username",
            maxlength: 32,
            placeholder: this.t("account-name-hint"),
        });
        field.input.val(value);
        return field;
    }

    private newPasswordField(label = "password") {
        const field = this.field(
            label,
            {
                type: "password",
                name: "new-password",
                autocomplete: "new-password",
                maxlength: AccountRules.maxPassword,
            },
            this.t("account-password-hint", String(AccountRules.minPassword)),
        );
        // how good it is, while they type
        const meter = $("<div/>", { class: "account-meter" }).append($("<i/>"));
        field.row.find(".account-input-box").after(meter);
        field.input.on("input", () => {
            const text = String(field.input.val());
            const kinds = [/[a-z]/, /[A-Z]/, /\d/, /[^a-zA-Z\d]/].filter((r) => r.test(text)).length;
            const score = !text
                ? 0
                : passwordProblem(text, "")
                ? 1
                : text.length >= 14 || (text.length >= 10 && kinds >= 3)
                ? 3
                : 2;
            meter.attr("data-score", score);
        });
        return field;
    }

    private oldPasswordField(label = "password") {
        return this.field(label, {
            type: "password",
            name: "password",
            autocomplete: "current-password",
            maxlength: AccountRules.maxPassword,
        });
    }

    /** `send` returns the code of what went wrong, or nothing */
    private form(fields: Field[], button: string, send: () => Promise<string | undefined>, danger = false) {
        const error = $("<div/>", { class: "account-error", role: "alert" });
        const submit = $("<button/>", {
            type: "submit",
            class: `account-button main${danger ? " danger" : ""}`,
            text: this.t(button),
        });
        const form = $("<form/>", { class: "account-form", novalidate: "novalidate" });
        form.append(fields.map((f) => f.row), error, submit);
        // (they are putting it right)
        form.on("input", () => error.text(""));
        form.on("submit", async (e) => {
            e.preventDefault();
            if (this.busy) return;
            this.busy = true;
            error.text("");
            submit.prop("disabled", true).addClass("busy");
            const problem = await send().catch(() => "offline");
            // (another page of the window may be open by now)
            submit.prop("disabled", false).removeClass("busy");
            this.busy = false;
            if (problem) {
                error.text(this.t(`account-error-${problem}`) || this.t("account-error-failed"));
                form.removeClass("shake");
                void form[0].offsetWidth;
                form.addClass("shake");
            }
        });
        return form;
    }

    private async post<T extends object>(path: string, body: object): Promise<T> {
        const res = await fetch(api.resolveUrl(path), {
            method: "POST",
            credentials: "include",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
        });
        return await res.json().catch(() => ({ error: "failed" }));
    }

    private lines(...keys: string[]) {
        return $("<ul/>", { class: "account-lines" }).append(keys.map((key) => $("<li/>", { text: this.t(key) })));
    }

    /** the owner of a server can offer Google and Discord as well */
    private otherWays() {
        const ways = (["google", "discord", "mock"] as const).filter((way) => proxy.loginSupported(way));
        if (!ways.length) return $();
        return $("<div/>", { class: "account-ways" }).append(
            $("<span/>", { text: this.t("account-or") }),
            ways.map((way) =>
                $("<button/>", {
                    type: "button",
                    class: `account-button way-${way}`,
                    text: this.t(`index-${way}`),
                }).on("click", () => {
                    window.location.href = api.resolveUrl(`/api/auth/${way}`);
                })
            ),
        );
    }

    //
    // Before signing in
    //

    /** what became of it: nothing if they are in */
    private async trySignIn(username: string, password: string) {
        const res = await this.post<SignInResponse>("/api/auth/password", { username, password });
        if (!res.success) return res.error || "failed";
        this.enter();
    }

    private async trySignUp(username: string, password: string) {
        const settings = this.sync.collect();
        const res = await this.post<SignUpResponse>("/api/auth/password/signup", {
            username,
            password,
            // what they set up before they had an account comes along
            // (and whoever had no name in matches gets this one)
            settings: { ...settings, playerName: settings.playerName || username },
            loadout: this.account.loadout,
        });
        if (!res.success) return res.error || "failed";
        this.enter(res.recoveryCode);
    }

    /** what it is good for. (Without a server: and where it is kept) */
    private reasons() {
        const reasons = this.lines(offline ? "account-why-here" : "account-why-1", "account-why-2", "account-why-3");
        if (offline) reasons.find("li").eq(1).attr("data-kept", "");
        return reasons;
    }

    /** (without a server) nobody should type in another account of theirs */
    private onlyHere(key: string) {
        return offline ? $("<p/>", { class: "account-only", text: this.t(key) }) : $();
    }

    private createView() {
        const name = this.nameField((this.account.config.get("playerName") || "").slice(0, AccountRules.maxName));
        name.input.attr("maxlength", AccountRules.maxName);
        const password = this.newPasswordField();
        const form = this.form([name, password], "account-create", async () => {
            const username = String(name.input.val()).trim();
            const pass = String(password.input.val());
            if (username.length < AccountRules.minName) return "name_short";
            if (!pass) return "empty";
            const problem = passwordProblem(pass, username) ?? await this.trySignUp(username, pass);
            // (do they have an account already, and are only in the wrong place?)
            const maybe = !!problem && /^(name_taken|password)/.test(problem);
            return maybe && !await this.trySignIn(username, pass) ? undefined : problem;
        });
        this.body.append(form, this.reasons(), this.onlyHere("account-only-new"), this.otherWays());
        this.showSaved();
    }

    private signinView() {
        if (!proxy.loginSupported("password")) {
            this.body.append(this.otherWays());
            return;
        }
        const name = this.nameField();
        const password = this.oldPasswordField();
        const form = this.form([name, password], "account-signin", async () => {
            const username = String(name.input.val());
            const pass = String(password.input.val());
            return username.trim() && pass ? await this.trySignIn(username, pass) : "empty";
        });
        const forgot = $("<button/>", { type: "button", class: "account-link-button", text: this.t("account-forgot") })
            .on("click", () => this.open("recover"));
        this.body.append(form, forgot, this.onlyHere("account-only-in"), this.otherWays());
    }

    private recoverView() {
        const name = this.nameField();
        const code = this.field("code", { autocomplete: "off", placeholder: "XXXX-XXXX-XXXX-XXXX", maxlength: 40 });
        code.input.addClass("code");
        const password = this.newPasswordField("new-password");
        const form = this.form([name, code, password], "account-recover", async () => {
            const username = String(name.input.val());
            const pass = String(password.input.val());
            if (!username.trim() || !String(code.input.val()).trim()) return "empty";
            const problem = passwordProblem(pass, username);
            if (problem) return problem;
            const res = await this.post<RecoverResponse>("/api/auth/password/recover", {
                username,
                code: code.input.val(),
                password: pass,
            });
            if (!res.success) return res.error === "invalid_login" ? "code" : res.error || "failed";
            this.enter(res.recoveryCode);
        });
        this.body.append($("<p/>", { class: "account-text", text: this.t("account-recover-text") }), form);
    }

    /** signed in: load everything, and show the recovery code if there is a new one */
    private enter(code?: string) {
        this.account.login();
        if (code) this.showCode(code);
        else this.modal.hide();
    }

    private code = "";
    private showCode(code: string) {
        this.code = code;
        this.open("code");
    }

    private codeView() {
        const copy = $("<button/>", { type: "button", class: "account-button", text: this.t("account-copy") });
        copy.on("click", async () => {
            const done = await navigator.clipboard?.writeText(this.code).then(() => true, () => false);
            if (!done) {
                // (no clipboard without https: select it for them)
                const range = document.createRange();
                range.selectNodeContents(this.body.find(".account-code")[0]);
                getSelection()?.removeAllRanges();
                getSelection()?.addRange(range);
                if (!document.execCommand("copy")) return;
            }
            copy.text(this.t("account-copied")).addClass("done");
        });
        this.body.append(
            $("<p/>", { class: "account-text", text: this.t("account-code-text") }),
            $("<div/>", { class: "account-code", text: this.code }),
            copy,
            $("<button/>", { type: "button", class: "account-button main", text: this.t("account-code-saved") })
                .on("click", () => {
                    this.code = "";
                    this.modal.hide();
                }),
        );
    }

    //
    // Signed in
    //

    private homeView() {
        const { profile } = this.account;
        const card = $("<div/>", { class: "account-card" }).append(
            $("<div/>", { class: "account-card-icon" }).css(
                "background-image",
                `url(${helpers.getPlayerPicture(this.account.loadout)})`,
            ),
            $("<div/>").append(
                $("<strong/>", { text: profile.username || this.t("lobby-you") }),
                $("<span/>", { class: "account-saved" }),
            ),
        );
        const list = $("<div/>", { class: "account-list" });
        const entry = (
            key: string,
            onClick: () => void,
            extra: { cls?: string; note?: string; off?: boolean } = {},
        ) => {
            const button = $("<button/>", { type: "button", class: extra.cls ?? "", disabled: !!extra.off }).append(
                $("<b/>", { text: this.t(key) }),
                $("<small/>", { text: extra.note ?? "" }),
            );
            button.on("click", onClick);
            list.append(button);
        };
        if (this.account.isOwner || ownerMenu.admin) {
            entry("admin-title", () => {
                this.modal.hide();
                ownerMenu.toggle(true);
            }, { cls: "account-admin" });
        }
        if (!offline) {
            entry("index-my-stats", () => {
                window.open(`/stats/?slug=${profile.slug || ""}`, "_blank");
            });
        }
        const days = Math.ceil(Math.max(0, profile.usernameChangeTime) / (24 * 60 * 60 * 1000));
        entry("index-change-account-name", () => this.open("name"), {
            off: days > 0,
            note: days > 0 ? this.t("account-name-wait", String(days)) : "",
        });
        if (profile.hasPassword) {
            entry("account-change-password", () => this.open("password"));
            entry("account-new-code", () => this.open("newcode"));
        }
        entry("index-reset-stats", () => this.open("reset"));
        entry("index-delete-account", () => this.open("delete"), { cls: "danger" });
        this.body.append(
            card,
            offline ? this.statTiles() : $(),
            list,
            $("<button/>", { type: "button", class: "account-button", text: this.t("index-log-out") }).on(
                "click",
                async () => {
                    // (what was changed in the last second goes along first)
                    await this.sync.flush();
                    this.account.logout(() => this.open("signin"));
                },
            ),
        );
        this.showSaved();
    }

    private showSaved() {
        const where = kept();
        const line = this.body.find(".account-saved, [data-kept]");
        if (offline) {
            line.text(this.t(`account-kept-${where}`)).attr("data-status", where === "nowhere" ? "failed" : "");
        } else line.text(this.t(`account-sync-${this.sync.status}`)).attr("data-status", this.sync.status);
    }

    /** (without a server) what they have done so far */
    private statTiles() {
        const tiles = $("<div/>", { class: "account-stats" });
        void this.account.localStats().then((stats) => {
            if (!stats) return;
            const { matches, wins, kills, mostKills, best, time } = stats;
            const minutes = Math.round(time / 60);
            const tile = (key: string, value: string) =>
                tiles.append($("<div/>").append($("<b/>", { text: value }), $("<span/>", { text: this.t(key) })));
            tile("account-stat-matches", thousands(matches));
            tile("account-stat-wins", thousands(wins));
            tile("account-stat-kills", thousands(kills));
            tile("account-stat-most", thousands(mostKills));
            tile("account-stat-best", best ? `#${best}` : "-");
            tile(
                "account-stat-time",
                minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`,
            );
        });
        return tiles;
    }

    private nameView() {
        const name = this.nameField(this.account.profile.username || "");
        name.input.attr("maxlength", AccountRules.maxName);
        const form = this.form([name], "account-save", () =>
            new Promise((resolve) => {
                this.account.setUsername(String(name.input.val()), (err) => {
                    if (!err) this.open("home");
                    resolve(err && `name_${err}`);
                });
            }));
        const text = [
            this.t(offline ? "account-name-here" : "account-name-text"),
            // (not with Google or Discord, or if it is in the server's settings)
            ...(this.account.profile.hasPassword ? [this.t("account-name-login")] : []),
        ].join(" ");
        this.body.append($("<p/>", { class: "account-text", text }), form);
    }

    private passwordView() {
        const old = this.oldPasswordField("old-password");
        const password = this.newPasswordField("new-password");
        const form = this.form([old, password], "account-change-password", async () => {
            const problem = passwordProblem(String(password.input.val()), this.account.profile.username);
            if (problem) return problem;
            const res = await this.post<{ success?: boolean; error?: string }>("/api/user/change_password", {
                current: String(old.input.val()),
                password: String(password.input.val()),
            });
            if (!res.success) return res.error || "failed";
            this.open("home");
        });
        const text = this.t(offline ? "account-password-here" : "account-password-text");
        this.body.append($("<p/>", { class: "account-text", text }), form);
    }

    private newcodeView() {
        const old = this.oldPasswordField();
        const form = this.form([old], "account-new-code", async () => {
            const res = await this.post<RecoverResponse>("/api/user/new_recovery_code", {
                current: String(old.input.val()),
            });
            if (!res.success) return res.error === "invalid_login" ? "wrong_password" : res.error || "failed";
            this.showCode(res.recoveryCode);
        });
        this.body.append($("<p/>", { class: "account-text", text: this.t("account-newcode-text") }), form);
    }

    /** things that cannot be undone ask for a word */
    private confirmView(text: string, word: string, button: string, act: () => void) {
        const field = this.field("confirm", { autocomplete: "off" });
        field.row.find("label").text(this.t("account-confirm", word));
        const form = this.form([field], button, async () => {
            if (String(field.input.val()).trim().toUpperCase() !== word) return "word";
            act();
        }, true);
        this.body.append($("<p/>", { class: "account-text", text: this.t(text) }), form);
    }

    private resetView() {
        this.confirmView(offline ? "account-reset-here" : "account-reset-text", "RESET", "index-reset-stats", () => {
            this.account.resetStats();
            this.open("home");
        });
    }

    private deleteView() {
        this.confirmView("account-delete-text", "DELETE", "index-delete-account", () => {
            this.account.deleteAccount(() => this.open("create"));
        });
    }
}
