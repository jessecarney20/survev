import $ from "jquery";
import * as PIXI from "pixi.js-legacy";
import { GameConfig } from "../../shared/gameConfig.ts";
import * as net from "../../shared/net/net.ts";
import type {
    FindGameBody,
    FindGameError,
    FindGameMatchData,
    FindGameResponse,
    GameWsDisconnectReason,
} from "../../shared/types/api.ts";
import { math } from "../../shared/utils/math.ts";
import { Account } from "./account.ts";
import type { AdBreaks } from "./ads/adBreaks.ts";
import { createAds } from "./ads/ads.ts";
import { Ambiance } from "./ambiance.ts";
import { api } from "./api.ts";
import { AudioManager } from "./audioManager.ts";
import { AutoSharpness } from "./autoSharpness.ts";
import { type ConfigKey, ConfigManager, type ConfigType } from "./config.ts";
import { device } from "./device.ts";
import { errorLogManager } from "./errorLogs.ts";
import { Game } from "./game.ts";
import { helpers } from "./helpers.ts";
import { InputHandler } from "./input.ts";
import { InputBinds, InputBindUi } from "./inputBinds.ts";
import { Lobby } from "./lobby/lobby.ts";
import { menuReady, offline, ownPage, prepareMatch } from "./offline.ts";
import { people } from "./people/people.ts";
import { perfMode } from "./perfMode.ts";
import { PingTest } from "./pingTest.ts";
import { proxy } from "./proxy.ts";
import { ResourceManager } from "./resources.ts";
import { SDK } from "./sdk/sdk.ts";
import { SettingsSync } from "./settingsSync.ts";
import { SiteInfo } from "./siteInfo.ts";
import { Soundtrack } from "./soundtrack.ts";
import { AccountWindow } from "./ui/accountWindow.ts";
import { openGuide } from "./ui/guide.ts";
import { LoadoutMenu } from "./ui/loadoutMenu.ts";
import { Localization } from "./ui/localization.ts";
import { MarketWindow } from "./ui/marketWindow.ts";
import Menu from "./ui/menu.ts";
import { MenuModal } from "./ui/menuModal.ts";
import { ModePicker } from "./ui/modePicker.ts";
import { LoadoutDisplay } from "./ui/opponentDisplay.ts";
import { ownerMenu } from "./ui/ownerMenu.ts";
import { PassCard } from "./ui/passCard.ts";
import { PassScreen } from "./ui/passScreen.ts";
import { ProfileUi } from "./ui/profileUi.ts";
import { Rewards } from "./ui/rewards.ts";
import { SettingsWindow } from "./ui/settingsWindow.ts";
import { TeamMenu } from "./ui/teamMenu.ts";
import { loadStaticDomImages } from "./ui/ui2.ts";
import { WalletUi } from "./ui/walletUi.ts";
import { wallet } from "./wallet.ts";
import { WarmUp } from "./warmUp.ts";
import { watchWipe, WIPE_TIME } from "./watchMode.ts";

/** stands in for a game mode's number: watch a match between bots instead of playing */
const WATCH_MODE = 100;

const brokenParts = new Set<string>();
/**
 * Pixi stops its clock for good when somebody on it fails, and the screen freezes. One bad
 * frame must not do that. (Something that fails in every frame is written down once.)
 */
function guarded(part: () => void) {
    try {
        part();
    } catch (err) {
        const what = String((err as Error)?.stack ?? err);
        if (brokenParts.has(what)) return;
        brokenParts.add(what);
        console.error(err);
    }
}

export class Application {
    nameInput = $("#player-name-input-solo");
    serverSelect = $("#server-select-main");
    playBtn = $("#btn-play");
    watchBtn = $("#btn-watch");
    muteBtns = $(".btn-sound-toggle");
    aimLineBtn = $("#btn-game-aim-line");
    masterSliders = $<HTMLInputElement>(".sl-master-volume");
    soundSliders = $<HTMLInputElement>(".sl-sound-volume");
    musicSliders = $<HTMLInputElement>(".sl-music-volume");
    serverWarning = $("#server-warning");
    languageSelect = $<HTMLSelectElement>(".language-select");
    settingsWindow?: SettingsWindow;
    startMenuWrapper = $("#start-menu-wrapper");
    gameAreaWrapper = $("#game-area-wrapper");
    playButtons = $(".play-button-container");
    playLoading = $(".play-loading-outer");
    errorModal = new MenuModal($("#modal-notification"));
    refreshModal = new MenuModal($("#modal-refresh"));
    ipBanModal = new MenuModal($("#modal-ip-banned"));
    config = new ConfigManager();
    localization = new Localization();

    account!: Account;
    settingsSync!: SettingsSync;
    accountWindow!: AccountWindow;
    loadoutMenu!: LoadoutMenu;
    passScreen!: PassScreen;
    passCard!: PassCard;
    profileUi!: ProfileUi;

    pingTest = new PingTest();
    audioManager = new AudioManager();
    ambience = new Ambiance();
    soundtrack = new Soundtrack(this.audioManager);

    siteInfo!: SiteInfo;
    modePicker!: ModePicker;
    teamMenu!: TeamMenu;

    pixi: PIXI.Application<HTMLCanvasElement> | null = null;
    /** (not with the canvas renderer) */
    sharpness: AutoSharpness | null = null;
    resourceManager: ResourceManager | null = null;
    warmUp: WarmUp | null = null;
    input: InputHandler | null = null;
    inputBinds: InputBinds | null = null;
    inputBindUi: InputBindUi | null = null;
    game: Game | null = null;
    loadoutDisplay: LoadoutDisplay | null = null;
    lobby: Lobby | null = null;
    domContentLoaded = false;
    configLoaded = false;
    initialized = false;
    active = false;
    sessionId = helpers.random64();
    contextListener = function(e: MouseEvent) {
        e.preventDefault();
    };

    errorMessage = "";
    quickPlayPendingModeIdx = -1;
    /** how much of the map's pictures is here while a play button waits for them */
    picturesLoaded = 1;
    private gettingReady = 0;
    ads: AdBreaks;
    /** when this match began for them; 0: in none, or it is counted already */
    joinedAt = 0;

    findGameAttempts = 0;
    findGameTime = 0;
    pauseTime = 0;
    wasPlayingVideo = false;
    checkedPingTest = false;
    hasFocus = true;
    newsDisplayed = true;

    updateLogoBasedOnLanguage(lang: string) {
        const header = $("#start-row-header");
        if (!header.length) return;
        header.toggleClass("lang-ru", lang === "ru");
    }

    constructor() {
        this.account = new Account(this.config);
        this.settingsSync = new SettingsSync(this.config, this.account, () => this.showSettings());
        this.config.addModifiedListener((key) => {
            if (key === "playerName") this.nameInput.val(this.config.get("playerName")!);
        });
        this.accountWindow = new AccountWindow(this.account, this.localization, this.settingsSync);
        this.loadoutMenu = new LoadoutMenu(this.account, this.localization);
        this.profileUi = new ProfileUi(
            this.account,
            this.localization,
            this.loadoutMenu,
            this.accountWindow,
            this.errorModal,
        );
        const market = new MarketWindow(
            this.account,
            this.localization,
            this.loadoutMenu,
            this.audioManager,
            (reason) => this.accountWindow.show({ reason }),
        );
        $(".account-market-link").parent().parent().on("click", () => market.show(wallet.sold > 0 ? "mine" : "shop"));
        new WalletUi(this.localization, {
            coins: () => wallet.mine ? market.show("mine") : this.showWallet(),
            aura: () => this.loadoutMenu.show("aura"),
        });
        const signIn = (reason: string) => this.accountWindow.show({ reason });
        this.passScreen = new PassScreen(this.account, this.localization, this.audioManager, signIn);
        this.passCard = new PassCard(
            this.account,
            this.localization,
            () => this.passScreen.show(),
            () => signIn(this.localization.translate("account-reason-pass")),
        );
        this.passScreen.sparesAds = () => !!this.siteInfo.info.ads;
        // on the results screen: "make an account and keep them"
        Rewards.onKeep = () => setTimeout(() => this.showWallet(), 300);
        this.modePicker = new ModePicker(this.config, this.localization, () => this.getReady());
        this.siteInfo = new SiteInfo(this.config, this.localization, this.modePicker);

        this.teamMenu = new TeamMenu(
            this.config,
            this.pingTest,
            this.siteInfo,
            this.localization,
            this.audioManager,
            this.onTeamMenuJoinGame.bind(this),
            this.onTeamMenuLeave.bind(this),
        );

        // (the game's own ads lead somewhere: out of the match, if they are still in one)
        const from = (open: (ad: string) => void) => (ad: string) => {
            if (this.game?.initialized) this.game.m_uiManager.quitGame();
            open(ad);
        };
        this.ads = createAds({
            config: this.config,
            siteInfo: this.siteInfo,
            account: this.account,
            localization: this.localization,
            audioManager: this.audioManager,
            inTeam: () => this.teamMenu.active,
            places: () => ({
                ...(!SDK.isAnySDK && proxy.anyLoginSupported()
                    ? {
                        ...(PASS_TYPE ? { pass: from(() => this.passScreen.show()) } : {}),
                        aura: from(() => this.loadoutMenu.show("aura")),
                        market: from(() => market.show()),
                    }
                    : {}),
                ...(this.siteInfo.info.watchMode ? { watch: from(() => this.tryQuickStartGame(WATCH_MODE)) } : {}),
                guide: from((ad) => openGuide("island", ad)),
            }),
        });

        ownerMenu.showAd = () => void this.ads.showOne();
        ownerMenu.ask = (path, body) => this.account.askOwner(path, { key: ownerMenu.key, ...body });
        ownerMenu.onWallet = (now) => wallet.set(now);
        ownerMenu.signIn = () => this.accountWindow.show({ view: "signin" });
        ownerMenu.play = () => this.playBtn.trigger("click");
        ownerMenu.init();
        void ownPage().then((own) => own && ownerMenu.onOwnPage());
        $(".account-details-button-admin").on("click", () => ownerMenu.toggle());
        this.account.addEventListener("request", ({ ownerKey, isOwner }) => ownerMenu.onAccount(ownerKey, isOwner));

        const onLoadComplete = () => {
            this.config.load(() => {
                this.configLoaded = true;
                this.tryLoad();
            });
        };
        this.loadBrowserDeps(onLoadComplete);
    }

    private showWallet() {
        this.accountWindow.show(
            this.account.loggedIn ? {} : { reason: this.localization.translate("rewards-reason") },
        );
    }

    async loadBrowserDeps(onLoadCompleteCb: () => void) {
        await SDK.init(this);
        onLoadCompleteCb();
    }

    tryLoad() {
        if (this.domContentLoaded && this.configLoaded && !this.initialized) {
            this.initialized = true;
            // this should be this.config.config.teamAutofill = true???
            // this.config.teamAutoFill = true;
            if (device.mobile) {
                Menu.applyMobileBrowserStyling(device.tablet);
            }
            if (SDK.isSpellSync) {
                this.localization.setLocale(window.spellSync.language);
                this.updateLogoBasedOnLanguage(window.spellSync.language);
            } else {
                const language = this.config.get("language") || this.localization.detectLocale();
                this.config.set("language", language);
                this.localization.setLocale(language);
                this.updateLogoBasedOnLanguage(language);
            }
            this.localization.populateLanguageSelect();
            this.startPingTest();
            this.siteInfo.load();
            this.localization.localizeIndex();
            this.account.init();

            this.nameInput.attr("maxLength", net.Constants.PlayerNameMaxLen);

            this.playBtn.on("click", () => {
                SDK.requestMidGameAd(() => {
                    this.ads.between(() => this.tryQuickStartGame(this.modePicker.mode));
                });
            });
            this.watchBtn.on("click", () => {
                this.tryQuickStartGame(WATCH_MODE);
            });

            this.serverSelect.on("change", () => {
                const t = this.serverSelect.find(":selected").val();
                this.config.set("region", t as string);
            });
            this.nameInput.on("blur", (_t) => {
                this.setConfigFromDOM();
            });
            // (the name is done: on a phone the keyboard goes, elsewhere Enter once more plays)
            this.nameInput.on("keydown", (e) => {
                if (e.key !== "Enter") return;
                e.preventDefault();
                e.currentTarget.blur();
                if (!device.touch) this.playBtn.trigger("focus");
            });
            this.muteBtns.on("click", (_t) => {
                this.config.set("muteAudio", !this.config.get("muteAudio"));
            });
            this.muteBtns.on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.masterSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.soundSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            $(this.musicSliders).on("mousedown", (e) => {
                e.stopPropagation();
            });
            this.masterSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setMasterVolume(r);
                this.config.set("masterVolume", r);
            });
            this.soundSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setSoundVolume(r);
                this.config.set("soundVolume", r);
            });
            this.musicSliders.on("input", (t) => {
                const r = Number($(t.target).val()) / 100;
                this.audioManager.setMusicVolume(r);
                this.config.set("musicVolume", r);
            });
            this.settingsWindow = new SettingsWindow(this.config);
            // performance mode is saved by perfMode.ts (changing it reloads the page)
            $("#perfModeToggle")
                .prop("checked", perfMode.enabled)
                .on("change", (t) => {
                    perfMode.set($(t.target).is(":checked"));
                });
            $(".btn-fullscreen-toggle").on("click", () => {
                helpers.toggleFullScreen();
            });
            this.languageSelect.on("change", (t) => {
                const r = t.target.value;
                if (r) {
                    this.config.set("language", r as ConfigType["language"]);
                    if (SDK.isSpellSync && window.spellSync) {
                        window.spellSync.changeLanguage(r);
                    }
                    this.updateLogoBasedOnLanguage(r);
                }
            });
            $("#btn-create-team").on("click", () => {
                this.tryJoinTeam(true);
            });
            $("#btn-team-mobile-link-join").on("click", () => {
                let t = $<HTMLInputElement>("#team-link-input").val()!.trim()!;
                const r = t.indexOf("#");
                if (r >= 0) {
                    t = t.slice(r + 1);
                }
                if (t.length > 0) {
                    $("#team-mobile-link").css("display", "none");
                    this.tryJoinTeam(false, t);
                } else {
                    $("#team-mobile-link-desc").css("display", "none");
                    $("#team-mobile-link-warning").css("display", "none").fadeIn(100);
                }
            });
            $("#btn-team-leave").on("click", () => {
                if (window.history) {
                    window.history.replaceState("", "", "/");
                }
                $("#news-block").css("display", "block");
                this.game?.free();
                this.teamMenu.leave();
            });

            // the news are there by default where nobody can have an account, and so no battle pass
            if (!SDK.isAnySDK && proxy.anyLoginSupported() && PASS_TYPE) {
                $("#news-wrapper").hide();
                $("#pass-wrapper").show();
                this.newsDisplayed = false;
            } else {
                $(".right-column-toggle").hide();
                $("#news-wrapper").show();
                $("#pass-wrapper").hide();
                this.newsDisplayed = true;
            }

            const currentNews = $("#news-current").data("date");
            const currentNewsTime = new Date(currentNews).getTime();
            const newsRead = () => {
                this.config.set("lastNewsTimestamp", currentNewsTime);
                $(".js-news-alert").hide();
            };
            $(".account-details-button-news").on("click", newsRead);
            $(".right-column-toggle").on("click", () => {
                if (this.newsDisplayed) {
                    $("#news-wrapper").fadeOut(250);
                    $("#pass-wrapper").fadeIn(250);
                } else {
                    newsRead();
                    $("#news-wrapper").fadeIn(250);
                    $("#pass-wrapper").fadeOut(250);
                }
                this.newsDisplayed = !this.newsDisplayed;
            });
            const lastSeenNewsTime = this.config.get("lastNewsTimestamp")!;
            if (currentNewsTime > lastSeenNewsTime) $(".js-news-alert").show();
            this.setDOMFromConfig();
            this.setAppActive(true);
            const domCanvas = document.querySelector<HTMLCanvasElement>("#cvs")!;

            const rendererRes = !perfMode.enabled && window.devicePixelRatio > 1 ? 2 : 1;

            if (device.os == "ios") {
                PIXI.settings.PRECISION_FRAGMENT = PIXI.PRECISION.HIGH;
            }

            // pictures that nobody has seen for so many frames leave the graphics card, and to bring one
            // back takes time: not after a minute, as it is by default, but hardly ever in a match
            PIXI.TextureGCSystem.defaultMaxIdle = 60 * 60 * 10;

            const createPixiApplication = (forceCanvas: boolean) => {
                return new PIXI.Application<HTMLCanvasElement>({
                    width: window.innerWidth,
                    height: window.innerHeight,
                    view: domCanvas,
                    antialias: false,
                    resolution: rendererRes,
                    hello: true,
                    forceCanvas,
                });
            };
            let pixi = null;
            try {
                pixi = createPixiApplication(false);
            } catch (_e) {
                pixi = createPixiApplication(true);
            }
            this.pixi = pixi;
            const { renderer } = pixi;
            people.init(renderer);
            if (renderer instanceof PIXI.Renderer) {
                this.sharpness = new AutoSharpness(rendererRes, (resolution) => {
                    renderer.resolution = resolution;
                    renderer.resize(device.screenWidth, device.screenHeight);
                });
            }
            this.pixi.renderer.events.destroy();
            this.pixi.ticker.add(this.update, this);
            this.pixi.renderer.background.color = 7378501;
            this.resourceManager = new ResourceManager(
                this.pixi.renderer,
                this.audioManager,
                this.config,
            );
            this.warmUp = new WarmUp(renderer);
            // start with the pictures of the map that is picked: they should be there when
            // somebody presses Play
            this.siteInfo.loading.then(() => {
                if (this.game?.initialized || this.quickPlayPendingModeIdx !== -1) return;
                this.resourceManager!.loadMapAssets(this.modePicker.map ?? "main");
                menuReady();
            });
            this.input = new InputHandler(document.getElementById("game-touch-area")!);
            this.inputBinds = new InputBinds(this.input, this.config);
            this.inputBindUi = new InputBindUi(
                this.input,
                this.inputBinds,
                this.localization,
            );
            const onJoin = () => {
                this.loadoutDisplay!.free();
                this.game!.init();
                this.onResize();
                this.findGameAttempts = 0;
                this.ambience.onGameStart();
                this.soundtrack.reset();
                watchWipe.open();
                this.joinedAt = performance.now();
                this.ads.prepare();
            };
            // (watching costs nothing)
            const matchOver = () => {
                if (this.joinedAt && !this.game!.m_watchNext) {
                    this.ads.matchOver((performance.now() - this.joinedAt) / 1000);
                }
                this.joinedAt = 0;
            };
            const onQuit = (errMsg?: GameWsDisconnectReason, toNextMatch = false) => {
                matchOver();
                if (this.game!.m_updatePass) {
                    setTimeout(
                        () => this.account.loggedIn && this.account.getPass(true),
                        this.game!.m_updatePassDelay * 1000,
                    );
                }
                this.game!.free();
                this.sharpness?.stop();
                this.errorMessage = errMsg ? this.getErrorString(errMsg, "host_closed") : "";
                this.teamMenu.onGameComplete(this.errorMessage);
                this.ambience.onGameComplete(this.audioManager);
                this.soundtrack.reset();
                this.ambience.setMap(this.siteInfo?.info?.clientTheme || "main", this.audioManager);
                this.setAppActive(true);
                this.setPlayLockout(false);
                // (may ask something, which has to wait until the menu is really back)
                if (!toNextMatch) perfMode.onMatchEnd();

                if (errMsg == "invalid_protocol") {
                    this.showInvalidProtocolModal();
                }
                if (errMsg == "behind_proxy" || errMsg == "ip_banned") {
                    this.showErrorModal(errMsg);
                }
                if (errMsg) {
                    console.warn("Quitting", errMsg);
                }

                SDK.gamePlayStop();
            };
            // (the wipe covers the start screen until the next match is there)
            const toNextMatch = (mode: number) => {
                onQuit(undefined, true);
                this.tryQuickStartGame(mode);
            };
            this.game = new Game(
                this.pixi,
                this.audioManager,
                this.localization,
                this.config,
                this.input,
                this.inputBinds,
                this.inputBindUi,
                this.ambience,
                this.soundtrack,
                this.resourceManager,
                onJoin,
                onQuit,
                () => toNextMatch(WATCH_MODE),
                () => {
                    watchWipe.close();
                    watchWipe.title(this.localization.translate("watch-next-match"));
                    setTimeout(() => toNextMatch(this.modePicker.mode), WIPE_TIME);
                },
                (go) => {
                    matchOver();
                    this.ads.between(go);
                },
            );
            this.loadoutDisplay = new LoadoutDisplay(
                this.pixi,
                this.audioManager,
                this.config,
                this.inputBinds,
                this.account,
            );

            if (this.pixi.renderer.type === PIXI.RENDERER_TYPE.WEBGL) {
                this.pixi.view.addEventListener("webglcontextrestored", () => {
                    if (this.game?.initialized && this.game.m_map.mapLoaded) {
                        this.game.m_map.renderMap(this.pixi!.renderer, false);
                    }
                });
            }

            this.loadoutMenu.loadoutDisplay = this.loadoutDisplay;
            this.passScreen.display = this.loadoutDisplay;
            void this.passScreen.comeBack();
            this.lobby = new Lobby(
                this.loadoutDisplay,
                this.loadoutMenu,
                this.account,
                this.config,
                this.localization,
            );
            this.onResize();
            this.tryJoinTeam(false);
            Menu.setupModals(this.inputBinds, this.inputBindUi, this.localization);
            this.onConfigModified();
            this.config.addModifiedListener(this.onConfigModified.bind(this));
            loadStaticDomImages();

            SDK.gameLoadComplete();

            this.tryJoinGameFromParam();
        }
    }

    onUnload() {
        this.teamMenu.leave();
    }

    onResize() {
        device.onResize();
        Menu.onResize();
        this.loadoutMenu.onResize();
        this.pixi?.renderer.resize(device.screenWidth, device.screenHeight);
        if (this.game?.initialized) {
            this.game.resize();
        }
        if (this.loadoutDisplay?.initialized) {
            this.loadoutDisplay.resize();
        }
        this.refreshUi();
    }

    startPingTest() {
        const regions = this.config.get("regionSelected")
            ? [this.config.get("region")!]
            : this.pingTest.getRegionList();
        this.pingTest.start(regions);
    }

    setAppActive(active: boolean) {
        this.active = active;
        this.quickPlayPendingModeIdx = -1;
        this.refreshUi();

        // Certain systems, like the account, can throw errors
        // while the user is already in a game.
        // Seeing these errors when returning to the menu would be
        // confusing, so we'll hide the modal instead.
        if (active) {
            this.errorModal.hide();
        }
    }

    setPlayLockout(lock: boolean) {
        // (back from a match the menu can be used at once: only the second half of a double
        // click on the results screen must not press something here)
        const delay = lock || IS_DEV ? 0 : 200;
        this.playButtons
            .stop()
            .delay(delay)
            .animate(
                {
                    opacity: lock ? 0.5 : 1,
                },
                IS_DEV ? 0 : 250,
            );
        this.playLoading
            .stop()
            .delay(delay)
            .animate(
                {
                    opacity: lock ? 1 : 0,
                },
                {
                    duration: IS_DEV ? 0 : 250,
                    start: () => {
                        this.playLoading.css({
                            "pointer-events": lock ? "initial" : "none",
                        });
                    },
                },
            );
    }

    onTeamMenuJoinGame(data: FindGameMatchData) {
        this.waitOnAccount(() => {
            if (this.game) {
                this.game.m_watchNext = false;
                this.game.m_fromRoom = true;
            }
            this.joinGame(data);
        });
    }

    onTeamMenuLeave(errTxt?: string) {
        if (errTxt && window.history) {
            window.history.replaceState("", "", "/");
        }

        this.errorMessage = errTxt || "";
        this.setDOMFromConfig();
        this.refreshUi();
    }

    // Config
    /** the switches in the settings window */
    /** the player's own settings came from their account (settingsSync.ts) */
    showSettings() {
        this.settingsWindow?.refresh();
        this.nameInput.val(this.config.get("playerName")!);
        this.languageSelect.val(this.localization.getLocale());
        this.inputBinds?.loadBinds();
        this.inputBindUi?.refresh();
    }

    setConfigFromDOM() {
        const playerName = helpers.sanitizeNameInput(this.nameInput.val() as string);
        this.config.set("playerName", playerName);
        const region = this.serverSelect.find(":selected").val();
        this.config.set("region", region as string);
    }

    setDOMFromConfig() {
        if (SDK.isAnySDK && !this.config.get("playerName")) {
            SDK.getPlayerName().then((username) => {
                if (!username) return;
                this.config.set("playerName", username);
                this.nameInput.val(username);
            });
        }

        this.nameInput.val(this.config.get("playerName")!);
        this.serverSelect.find("option").each((_i, ele) => {
            const spellSyncLang = SDK.isSpellSync && window.spellSync.language;
            const configRegion = this.config.get("region");
            ele.selected = spellSyncLang
                ? ele.value === spellSyncLang
                : ele.value === configRegion;
        });
        this.languageSelect.val(this.localization.getLocale());
    }

    onConfigModified(key?: ConfigKey) {
        const muteAudio = this.config.get("muteAudio")!;
        if (muteAudio != this.audioManager.mute) {
            this.muteBtns.removeClass(muteAudio ? "audio-on-icon" : "audio-off-icon");
            this.muteBtns.addClass(muteAudio ? "audio-off-icon" : "audio-on-icon");
            this.audioManager.setMute(muteAudio);
        }

        const masterVolume = this.config.get("masterVolume")!;
        this.masterSliders.val(masterVolume * 100);
        this.audioManager.setMasterVolume(masterVolume);

        const soundVolume = this.config.get("soundVolume")!;
        this.soundSliders.val(soundVolume * 100);
        this.audioManager.setSoundVolume(soundVolume);

        const musicVolume = this.config.get("musicVolume")!;
        this.musicSliders.val(musicVolume * 100);
        this.audioManager.setMusicVolume(musicVolume);
        this.settingsWindow?.refresh();

        if (key == "language") {
            const language = this.config.get("language")!;
            this.localization.setLocale(language);
            this.updateLogoBasedOnLanguage(language);
        }

        if (key == "region") {
            this.config.set("regionSelected", true);
            this.startPingTest();
        }

        if (key == "highResTex") {
            location.reload();
        }

        if (key == "clientTheme") {
            if (!this.game?.initialized) {
                this.ambience.setMap(this.config.get("clientTheme") || "main", this.audioManager);
            }
        }

        if (key === "debugHUD") {
            this.game?.debugHUD?.onConfigModified();
        }
    }

    refreshUi() {
        this.startMenuWrapper.css("display", this.active ? "flex" : "none");
        this.gameAreaWrapper.css({
            display: this.active ? "none" : "block",
            opacity: this.active ? 0 : 1,
        });
        if (this.active) {
            $("body").removeClass("user-select-none");
            document.removeEventListener("contextmenu", this.contextListener);
        } else {
            $("body").addClass("user-select-none");
            $("#start-main").stop(true);
            document.addEventListener("contextmenu", this.contextListener);
        }

        // Hide the left section if on mobile, oriented portrait, and viewing create team
        $("#ad-block-left").css(
            "display",
            !device.isLandscape && this.teamMenu.active ? "none" : "block",
        );

        // Warning
        const hasError = this.active && this.errorMessage != "";
        this.serverWarning.css({
            display: "block",
            opacity: hasError ? 1 : 0,
        });
        this.serverWarning.html(this.errorMessage);

        // the button they pressed turns its wheel until the match is there
        const pending = this.quickPlayPendingModeIdx;
        const loaded = this.picturesLoaded < 1 ? `${Math.round(this.picturesLoaded * 100)}%` : "";
        const wait = (button: JQuery<HTMLElement>, waiting: boolean) => {
            button.toggleClass("waiting", waiting).find(".play-progress").text(waiting ? loaded : "");
        };
        wait(this.playBtn, pending !== -1 && pending !== WATCH_MODE);
        wait(this.watchBtn, pending === WATCH_MODE);
        this.modePicker.lock(pending !== -1);
    }

    /** the map they picked: its pictures come, and its match is made, before they press Play */
    private getReady() {
        clearTimeout(this.gettingReady);
        // (not for each one they only pass on the way)
        this.gettingReady = window.setTimeout(() => {
            const { map, mode } = this.modePicker;
            if (!map || !this.active || this.quickPlayPendingModeIdx !== -1) return;
            this.resourceManager?.loadMapAssets(map);
            prepareMatch(mode);
        }, 350);
    }

    /** the match starts when its pictures are here, so that nobody lands on an empty island */
    async waitOnPictures(gameModeIdx: number) {
        const modes = this.siteInfo.info.modes ?? [];
        const mapName = modes[gameModeIdx === WATCH_MODE ? this.modePicker.mode : gameModeIdx]?.mapName;
        if (!mapName || !this.resourceManager) return;
        await this.resourceManager.prepareMap(mapName, 60 * 1000, (part) => {
            if (part === this.picturesLoaded) return;
            this.picturesLoaded = part;
            this.refreshUi();
        });
        // (and the effects: rather a second now than a jolt in a fight)
        for (let i = 0; i < 40 && !this.warmUp?.done; i++) await new Promise((done) => setTimeout(done, 50));
    }

    waitOnAccount(cb: () => void) {
        if (this.account.requestsInFlight == 0) {
            cb();
        } else {
            // Wait some maximum amount of time for pending account requests
            const timeout = setTimeout(() => {
                runOnce();
                errorLogManager.storeGeneric("account", "wait_timeout");
            }, 2500);
            const runOnce = () => {
                cb();
                clearTimeout(timeout);
                this.account.removeEventListener("requestsComplete", runOnce);
            };
            this.account.addEventListener("requestsComplete", runOnce);
        }
    }

    tryJoinTeam(create: boolean, url?: string) {
        if (this.active && this.quickPlayPendingModeIdx === -1) {
            // Join team if the url contains a team address
            let roomUrl = url || window.location.hash.slice(1);

            const sdkRoom = SDK.getRoomInviteParam();
            if (sdkRoom) {
                roomUrl = sdkRoom;
                create = false;
            }

            if (create || roomUrl != "") {
                // The main menu and squad menus have separate
                // DOM elements for input, such as player name and
                // selected region. We will stash the menu values
                // into the config so the team menu can read them.
                this.setConfigFromDOM();
                this.teamMenu.connect(create, roomUrl);
                this.refreshUi();
            }
        }
    }

    tryQuickStartGame(gameModeIdx: number) {
        if (this.quickPlayPendingModeIdx === -1) {
            // Update UI to display a spinner on the play button
            this.errorMessage = "";
            this.quickPlayPendingModeIdx = gameModeIdx;
            this.setConfigFromDOM();
            this.refreshUi();

            // Wait some amount of time if we've recently attempted to
            // find a game to prevent spamming the server
            let delay = 0;
            if (this.findGameAttempts > 0 && Date.now() - this.findGameTime < 30000) {
                delay = Math.min(this.findGameAttempts * 2.5 * 1000, 7500);
            } else {
                this.findGameAttempts = 0;
            }
            this.findGameTime = Date.now();
            this.findGameAttempts++;

            // the delay is annoying on dev
            if (IS_DEV) {
                delay = 0;
            }

            const version = GameConfig.protocolVersion;
            let region = this.config.get("region")!;
            const paramRegion = helpers.getParameterByName("region");
            if (paramRegion !== undefined && paramRegion.length > 0) {
                region = paramRegion;
            }
            let zones = this.pingTest.getZones(region);
            const paramZone = helpers.getParameterByName("zone");
            if (paramZone !== undefined && paramZone.length > 0) {
                zones = [paramZone];
            }

            const matchArgs: FindGameBody = {
                version,
                region,
                zones,
                playerCount: 1,
                autoFill: true,
                gameModeIdx: gameModeIdx === WATCH_MODE ? this.modePicker.mode : gameModeIdx,
                watch: gameModeIdx === WATCH_MODE,
            };

            const tryQuickStartGameImpl = async () => {
                await this.waitOnPictures(gameModeIdx);
                this.waitOnAccount(() => {
                    this.findGame(matchArgs, {
                        error: (err) => {
                            this.onJoinGameError(err);
                        },
                        success: (data) => {
                            if (this.game) {
                                this.game.m_watchNext = !!matchArgs.watch;
                                this.game.m_fromRoom = false;
                            }
                            this.joinGame(data);
                        },
                        ban: (ban) => {
                            this.showIpBanModal(ban);
                        },
                    });
                });
            };

            if (delay == 0) {
                // We can improve findGame responsiveness by ~30 ms by skipping
                // the 0ms setTimeout
                tryQuickStartGameImpl();
            } else {
                setTimeout(() => {
                    tryQuickStartGameImpl();
                }, delay);
            }
        }
    }

    findGame(
        matchArgs: FindGameBody,
        cbs: {
            error: (err: FindGameError) => void;
            success: (matchData: FindGameMatchData) => void;
            ban: (data: FindGameResponse & { type: "banned" }) => void;
        },
    ) {
        const findGameImpl = (iter: number, maxAttempts: number, token: string) => {
            if (iter >= maxAttempts) {
                cbs.error("full");
                return;
            }
            const retry = () => {
                setTimeout(() => {
                    helpers.verifyTurnstile(
                        this.siteInfo.info.captchaEnabled && !this.account.loggedIn,
                        (token) => {
                            findGameImpl(iter + 1, maxAttempts, token);
                        },
                    );
                }, 500);
            };
            matchArgs.turnstileToken = token;

            fetch(api.resolveUrl("/api/find_game_v2"), {
                method: "POST",
                body: JSON.stringify(matchArgs),
                headers: {
                    "Content-Type": "application/json; charset=utf-8",
                },
                credentials: proxy.anyLoginSupported() ? "include" : "omit",
                signal: helpers.abortSignal(10 * 1000),
            }).then(res => res.json()).then((data: FindGameResponse) => {
                if (data.type === "error") {
                    cbs.error(data.error);
                } else if (data.type === "banned") {
                    cbs.ban(data);
                } else if (data.type === "success") {
                    cbs.success(data.res);
                }
            }).catch(() => {
                retry();
            });
        };

        helpers.verifyTurnstile(
            this.siteInfo.info.captchaEnabled && !this.account.loggedIn,
            (token) => {
                findGameImpl(0, 2, token);
            },
        );
    }

    joinGame(matchData: FindGameMatchData) {
        if (!this.game) {
            setTimeout(() => {
                this.joinGame(matchData);
            }, 250);
            return;
        }
        const urls = [...matchData.urls];

        const joinGameImpl = (urls: string[], matchData: FindGameMatchData) => {
            let url = urls.shift();
            if (url?.startsWith("/")) {
                // a path on the page's own host (see the sameOrigin region option)
                const protocol = window.location.protocol === "https:" ? "wss" : "ws";
                url = `${protocol}://${window.location.host}${url}`;
            }
            if (!url) {
                this.onJoinGameError("join_game_failed");
                return;
            }
            const onFailure = function() {
                joinGameImpl(urls, matchData);
            };
            this.game!.tryJoinGame(
                url,
                matchData.joinToken,
                onFailure,
            );
        };
        joinGameImpl(urls, matchData);
    }

    tryJoinGameFromParam() {
        const params = new URLSearchParams(window.location.search);
        // a link straight to watch mode: /?watch
        if (params.has("watch")) this.tryQuickStartGame(WATCH_MODE);
        if (params.has("u") && params.has("jt")) {
            try {
                const urls = atob(params.get("u")!).split(",");
                const joinToken = params.get("jt")!;

                this!.joinGame({ urls, joinToken });
            } catch (e) {
                console.error("Failed to parse join data:", e);
                this.onJoinGameError("join_game_failed");
            }

            params.delete("u");
            params.delete("jt");
            window.history.pushState(
                "",
                "",
                params.size ? `${window.location.pathname}?${params.toString()}` : window.location.pathname,
            );
        }
    }

    getErrorString(err: FindGameError | GameWsDisconnectReason, fallback: "host_closed" | "full") {
        const errMap: Partial<Record<FindGameError | GameWsDisconnectReason, string>> = {
            banned: this.localization.translate("index-ip-banned"),
            behind_proxy: this.localization.translate("index-behind-proxy"),
            find_game_failed: this.localization.translate("index-failed-finding-game"),
            full: this.localization.translate("index-failed-finding-game"),
            host_closed: this.localization.translate("index-host-closed"),
            invalid_captcha: this.localization.translate("index-invalid-captcha"),
            invalid_packet: this.localization.translate("index-invalid-packet"),
            invalid_protocol: this.localization.translate("index-invalid-protocol"),
            invalid_token: this.localization.translate("index-invalid-token"),
            ip_banned: this.localization.translate("index-ip-banned"),
            join_game_failed: this.localization.translate("index-failed-joining-game"),
            player_not_found: this.localization.translate("index-player-not-found"),
            rate_limited: this.localization.translate("index-rate-limited"),
            server_crashed: this.localization.translate("index-server-crashed"),
            server_restart: this.localization.translate("index-server-restart"),
        };
        return errMap[err] || errMap[fallback]!;
    }

    onJoinGameError(err: FindGameError) {
        if (err == "invalid_protocol") {
            this.showInvalidProtocolModal();
        }

        // Forcefully set captcha to enabled if we fail the captcha
        // This can happen if it was disabled when the page loaded which would meant it was sending an empty token
        // And we only fetch the state when the page loads...
        if (err === "invalid_captcha") {
            this.siteInfo.info.captchaEnabled = true;
        }
        if (err == "behind_proxy" || err == "banned") {
            this.showErrorModal(err);
        }

        this.errorMessage = this.getErrorString(err, "full");
        this.quickPlayPendingModeIdx = -1;
        watchWipe.open();
        this.teamMenu.leave("join_game_failed");
        this.refreshUi();
    }

    showInvalidProtocolModal() {
        this.refreshModal.show(true);
    }

    showIpBanModal(ban: FindGameResponse & { type: "banned" }) {
        $("#modal-ip-banned-reason").text(`Reason: ${ban.reason}`);

        let expiration = "Duration: indefinite";
        if (!ban.permanent) {
            const expiresIn = new Date(ban.expiresIn);
            const timeLeft = expiresIn.getTime() - Date.now();

            const daysLeft = Math.round(timeLeft / (1000 * 60 * 60 * 24));
            const hoursLeft = Math.round(timeLeft / (1000 * 60 * 60));

            if (daysLeft > 1) {
                expiration = `Expires in: ${daysLeft} days`;
            } else if (hoursLeft > 1) {
                expiration = `Expires in: ${hoursLeft} hours`;
            } else {
                expiration = `Expires in: less than an hour`;
            }
        }

        $("#modal-ip-banned-expiration").text(expiration);

        this.ipBanModal.show(true);

        this.quickPlayPendingModeIdx = -1;
        watchWipe.open();
        this.teamMenu.leave("banned");
        this.refreshUi();
    }

    showErrorModal(err: FindGameError | GameWsDisconnectReason) {
        const text = this.getErrorString(err, "full");
        if (text) {
            this.errorModal.selector.find(".modal-body-text").html(text);
            this.errorModal.show();
        }
    }

    update() {
        const dt = math.clamp(this.pixi!.ticker.elapsedMS / 1000, 0.001, 1 / 8);
        // each part for itself: one that is broken must not take the others with it
        guarded(() => this.updatePage(dt));
        guarded(() => this.updateGame(dt));
        guarded(() => this.updateLobby(dt));
        guarded(() => this.input!.flush());
    }

    private updatePage(dt: number) {
        this.pingTest.update(dt);
        if (!this.checkedPingTest && this.pingTest.isComplete()) {
            if (!this.config.get("regionSelected")) {
                const region = this.pingTest.getRegion();

                if (region) {
                    this.config.set("region", region);
                    this.setDOMFromConfig();
                }
            }
            this.checkedPingTest = true;
        }
        const waiting = this.quickPlayPendingModeIdx !== -1;
        this.resourceManager!.update(dt, waiting);
        if (this.active && this.resourceManager!.progress === 1) this.warmUp?.update(dt, waiting);
        this.audioManager.update(dt);
        this.ambience.update(dt, this.audioManager, !this.active);
        this.soundtrack.enabled = this.ambience.scored;
        this.soundtrack.update(dt, this.game?.initialized ? this.game.m_mood() : null);
    }

    private updateGame(dt: number) {
        if (this.game?.initialized && this.game.m_playing) {
            if (this.active) {
                this.setAppActive(false);
                this.setPlayLockout(true);
            }
            perfMode.trackFrame(this.pixi!.ticker.elapsedMS);
            if (this.config.get("autoSharpness")) this.sharpness?.frame(this.pixi!.ticker.elapsedMS);
            else this.sharpness?.stop();
            this.game.update(dt);
        }
    }

    /** the character on the start screen, in the Loadout and next to the battle pass */
    private updateLobby(dt: number) {
        if (this.active && this.loadoutDisplay && this.game && !this.game.initialized) {
            this.lobby!.update();
            const { active: inPass } = this.passScreen;
            // (without the scene there is a picture of it, and only the Loadout is drawn)
            if (this.loadoutMenu.active || (this.lobby!.on && !this.lobby!.flat)) {
                if (!this.loadoutDisplay.initialized) {
                    this.loadoutDisplay.init();
                }
                this.loadoutDisplay.show(this.loadoutMenu.active ? "loadout" : inPass ? "pass" : "lobby");
                this.passScreen.update();
                this.loadoutDisplay.update(dt, this.hasFocus);
            } else {
                this.loadoutDisplay.hide();
                this.passScreen.update();
            }
        }
        if (!this.active) {
            if (this.loadoutMenu.active) this.loadoutMenu.hide();
            if (this.passScreen.active) this.passScreen.hide();
        }
    }
}

const App = new Application();

function onPageLoad() {
    App.domContentLoaded = true;
    App.tryLoad();
}

document.addEventListener("DOMContentLoaded", onPageLoad);
window.addEventListener("load", onPageLoad);
// (without a server this script only starts when its pictures are here)
if (document.readyState === "complete") onPageLoad();
// (browsers are giving up on "unload", and pages inside other pages do not get it at all)
window.addEventListener("pagehide", () => {
    App.onUnload();
});
if (window.location.hash == "#_=_") {
    window.location.hash = "";
    history.pushState("", document.title, window.location.pathname);
}
window.addEventListener("resize", () => {
    App.onResize();
});
window.addEventListener("orientationchange", () => {
    App.onResize();
});
window.addEventListener("hashchange", () => {
    App.tryJoinTeam(false);
});
window.addEventListener("beforeunload", (e) => {
    if (App.game?.warnPageReload()) {
        // In new browsers, dialogText is overridden by a generic string
        const dialogText = "Do you want to reload the game?";
        e.returnValue = dialogText;
        return dialogText;
    }
});
window.addEventListener("focus", () => {
    App.hasFocus = true;
});
window.addEventListener("blur", () => {
    App.hasFocus = false;
});

const reportedErrors: string[] = [];
window.onerror = function(msg, url, lineNo, columnNo, error) {
    msg = msg || "undefined_error_msg";
    const stacktrace = error ? error.stack : "";

    // don't report useless errors lol
    if (!url || lineNo === undefined || columnNo === undefined) return;

    // ignore errors not generated by our code
    // and also weird errors that don't have a .js file
    if (!url.startsWith(location.href) || !/.js|.ts/.test(url)) return;

    // ignore scrappers
    if (/googlebot|bingbot|yandexbot|mediapartners-google/gi.test(navigator.userAgent)) return;

    const errObj = {
        msg,
        id: App.sessionId,
        url,
        line: lineNo,
        column: columnNo,
        stacktrace,
        browser: navigator.userAgent,
        protocol: GameConfig.protocolVersion,
        clientGitVersion: GIT_VERSION,
        serverGitVersion: App.siteInfo.info.gitRevision,
    };
    const errStr = JSON.stringify(errObj);

    // Don't report the same error multiple times
    if (!reportedErrors.includes(errStr)) {
        reportedErrors.push(errStr);
        errorLogManager.logWindowOnError(errObj);
    }
};
