/// <reference types="vite/client" />
/// <reference types="turnstile-types" />

declare global {
    interface Navigator {
        standalone?: boolean;
        userLanguage: string;
    }

    interface JQuery<TElement = HTMLElement> extends Iterable<TElement> {
        html(
            htmlString_function:
                | number /** Allow for number values to be passed */
                | JQuery.htmlString
                | JQuery.Node
                | ((
                    this: TElement,
                    index: number,
                    oldhtml: JQuery.htmlString,
                ) => JQuery.htmlString | JQuery.Node),
        ): this;
    }

    interface Window {
        mobile?: boolean;
        webkitAudioContext?: AudioContext;
        CP: any;
        /** there is no server behind this page: what stands in for it (offline/page.ts) */
        survevOffline?: {
            picture(path: string): string | undefined;
            ready(): void;
            /** where the player's progress is safe */
            kept(): "online" | "browser" | "nowhere";
            /** somebody is signed in, as far as the page knows */
            signedIn(): boolean;
            /** they will play this one next: its place in the list of modes */
            prepare(mode: number): void;
        };

        fusetag?: {
            que: Array<() => any>;
            initialised?: boolean;
            fuseUUID?: string;
            activateZone: (id: string) => void;
            pageInit: (options?: PageInitOptions) => void;
            registerAll: () => void;
            registerZone: (id: string) => void;
            setTargeting: (key: string, value: TargetingValue) => void;
            setAllowRefreshCallback: (callback: (slotDivId: string) => boolean) => void;
            destroySticky: () => void;
        };
        nitroAds?: {
            queue: Array<unknown>;
            createAd: (id: string, options: Record<string, unknown>) => Promise<unknown>;
        };

        // SDK
        CrazyGames: any;
        PokiSDK: any;
        SDK_OPTIONS: any;
        sdk: any;
        SpellSyncConfig: any;
        spellSync: any;
        showAdFlag: boolean;
    }

    interface Document {
        mozFullScreenElement?: Element | null;
        webkitFullscreenElement?: Element | null;
        webkitFullscreenEnabled?: boolean;
        msFullscreenElement?: Element | null;
        msExitFullscreen: (options?: FullscreenOptions) => Promise<void>;
        mozCancelFullScreen: (options?: FullscreenOptions) => Promise<void>;
        webkitExitFullscreen: (options?: FullscreenOptions) => Promise<void>;
    }
    interface Element {
        msRequestFullscreen: (options?: FullscreenOptions) => Promise<void>;
        mozRequestFullScreen: (options?: FullscreenOptions) => Promise<void>;
        webkitRequestFullscreen: (options?: FullscreenOptions) => Promise<void>;
    }
    const GAME_REGIONS: Record<
        string,
        {
            readonly https: boolean;
            readonly address: string;
            readonly l10n: string;
        }
    >;

    const PASS_TYPE: string;

    const IS_DEV: boolean;
    const VITE_ENABLE_SURVEV_ADS: boolean;

    const GIT_VERSION: string | undefined;

    const AD_PREFIX: string | undefined;
    const GAMEMONETIZE_ID: string | undefined;
    const TURNSTILE_SITE_KEY: string | undefined;

    window.fusetag = window.fusetag || (window.fusetag = { que: [] });
}

declare module "pixi.js-legacy" {
    interface DisplayObject {
        __zOrd: number;
        __zIdx: number;
        __layerIdx: number;
    }
}
export {};
