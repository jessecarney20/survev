import type { Account } from "../account.ts";
import type { AudioManager } from "../audioManager.ts";
import type { ConfigManager } from "../config.ts";
import { SDK } from "../sdk/sdk.ts";
import type { SiteInfo } from "../siteInfo.ts";
import type { Localization } from "../ui/localization.ts";
import { AdBreaks } from "./adBreaks.ts";
import { GoogleAds } from "./googleAds.ts";
import { houseAds, type Places } from "./houseAds.ts";
import { PictureAds } from "./pictureAds.ts";

interface App {
    config: ConfigManager;
    siteInfo: SiteInfo;
    account: Account;
    localization: Localization;
    audioManager: AudioManager;
    places(): Places;
    /** they play with a team that waits for them */
    inTeam(): boolean;
}

/** the ads between matches, as they are in this game (adBreaks.ts has the rules) */
export function createAds({ config, siteInfo, account, localization, audioManager, places, inTeam }: App) {
    const saved = () => config.get("ads")!;
    const save = (change: Partial<ReturnType<typeof saved>>) => config.set("ads", { ...saved(), ...change });
    const text = (key: string, value?: number) => localization.translate(key).replace("{0}", String(value));
    const spared = () => !!account.pass?.premium;

    return new AdBreaks({
        // (game portals have their own)
        rules: () => SDK.isAnySDK ? undefined : siteInfo.info.ads,
        spared,
        get matches() {
            return saved().matches;
        },
        set matches(matches) {
            save({ matches });
        },
        now: () => performance.now() / 1000,
    }, [
        new GoogleAds(
            (on) => audioManager.setForcedMute(on),
            () => !!config.get("muteAudio"),
        ),
        new PictureAds({
            list: ({ own, house }) => own.length ? own : house ? houseAds(places(), !inTeam(), text) : [],
            get turn() {
                return saved().turn;
            },
            set turn(turn) {
                save({ turn });
            },
            text,
            quieter: (on) => audioManager.setQuiet(on),
            noMore: () => {
                const { pass } = places();
                return pass && !spared() && !inTeam() ? () => pass("pass") : undefined;
            },
        }),
    ]);
}
