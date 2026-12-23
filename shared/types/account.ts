import { z } from "zod";

//
// What a sign-up form, the server and the tests have to agree on.
//

export const AccountRules = {
    /** (as long as the names in a match) */
    maxName: 16,
    minName: 3,
    minPassword: 8,
    maxPassword: 128,
};

/** passwords everybody tries first; anything with the name in it is refused too */
const GUESSED_FIRST = new Set([
    "password",
    "password1",
    "passw0rd",
    "12345678",
    "123456789",
    "1234567890",
    "87654321",
    "11111111",
    "00000000",
    "abcd1234",
    "abc12345",
    "1q2w3e4r",
    "1qaz2wsx",
    "qwerty12",
    "qwerty123",
    "qwertyui",
    "qwertyuiop",
    "asdfghjk",
    "asdfasdf",
    "iloveyou",
    "sunshine",
    "princess",
    "football",
    "baseball",
    "superman",
    "minecraft",
    "fortnite",
    "roblox123",
    "admin123",
    "letmein1",
    "trustno1",
    "survivio",
    "surviv123",
    "survev123",
]);

export type PasswordProblem = "password_short" | "password_long" | "password_common" | "password_name";

/** what is wrong with a new password; undefined = it will do */
export function passwordProblem(password: string, name: string): PasswordProblem | undefined {
    const plain = password.normalize("NFKC").toLowerCase();
    if (password.length < AccountRules.minPassword) return "password_short";
    if (password.length > AccountRules.maxPassword) return "password_long";
    if (GUESSED_FIRST.has(plain) || new Set(plain).size < 3) return "password_common";
    const who = name.trim().toLowerCase();
    if (
        who.length >= AccountRules.minName && plain.replace(/[^a-z]/g, "") === who.replace(/[^a-z]/g, "")
        && /[a-z]/.test(who)
    ) {
        return "password_name";
    }
    return undefined;
}

export type SignUpError =
    | "name_short"
    | "name_invalid"
    | "name_taken"
    | "closed"
    | "busy"
    | "rate_limited"
    | PasswordProblem;

export type SignUpResponse =
    | { success: true; recoveryCode: string }
    | { success?: false; error: SignUpError };

export type RecoverResponse =
    | { success: true; recoveryCode: string }
    | { success?: false; error: "invalid_login" | "busy" | "rate_limited" | PasswordProblem };

export type ChangePasswordResponse =
    | { success: true }
    | { success?: false; error: "wrong_password" | "no_password" | "busy" | "rate_limited" | PasswordProblem };

//
// Settings that follow a player from device to device. What depends on the device
// itself stays on it: performance mode, sharpness, the server region.
//

const volume = z.number().min(0).max(1);

export const settingsSchema = z.object({
    language: z.string().max(8),
    muteAudio: z.boolean(),
    masterVolume: volume,
    musicVolume: volume,
    soundVolume: volume,
    screenShake: z.boolean(),
    // (what somebody has learned stays on the device: on a phone it is something else)
    hints: z.boolean(),
    interpolation: z.boolean(),
    localRotation: z.boolean(),
    touchMoveStyle: z.enum(["locked", "anywhere"]),
    touchAimStyle: z.enum(["locked", "anywhere"]),
    touchAimLine: z.boolean(),
    binds: z.string().max(1000),
    playerName: z.string().max(AccountRules.maxName),
    teamAutoFill: z.boolean(),
    perkModeRole: z.string().max(32),
}).partial();

export type SyncedSettings = z.infer<typeof settingsSchema>;
export type SyncedKey = keyof SyncedSettings;
export const SYNCED_KEYS = Object.keys(settingsSchema.shape) as SyncedKey[];

export type SettingsResponse = {
    /** null = none saved yet */
    settings: SyncedSettings | null;
    /** goes up by one with every change */
    rev: number;
};
