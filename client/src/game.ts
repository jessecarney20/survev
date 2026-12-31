import * as PIXI from "pixi.js-legacy";

import { GameConfig, Input, TeamMode, WeaponSlot } from "../../shared/gameConfig.ts";
import * as net from "../../shared/net/net.ts";
import { ObjectType } from "../../shared/net/objectSerializeFns.ts";
import { FrostConfig } from "../../shared/utils/frost.ts";
import { math } from "../../shared/utils/math.ts";
import { DropConfig, DropState } from "../../shared/utils/sleighDrop.ts";
import { util } from "../../shared/utils/util.ts";
import { v2 } from "../../shared/utils/v2.ts";
import type { Ambiance } from "./ambiance.ts";
import type { AudioManager } from "./audioManager.ts";
import { Camera } from "./camera.ts";
import type { ConfigManager, DebugRendererOpts } from "./config.ts";
import { DebugHUD } from "./debug/debugHUD.ts";
import { debugLines } from "./debug/debugLines.ts";

/* STRIP_FROM_PROD_CLIENT:START */
import { Editor } from "./debug/editor.ts";
/* STRIP_FROM_PROD_CLIENT:END */

import { GameObjectDefs } from "../../shared/defs/register.ts";
import { type Connection, ConnectionState, WebsocketConnection } from "../../shared/net/connection.ts";
import { SpectateAction } from "../../shared/net/spectateMsg.ts";
import type { GameWsDisconnectReason } from "../../shared/types/api.ts";
import { Announcer } from "./announcer.ts";
import { Aurora } from "./aurora.ts";
import { Blizzard } from "./blizzard.ts";
import { CannonAim } from "./cannonAim.ts";
import { ChillScreen } from "./chillScreen.ts";
import { CinematicOverlay } from "./cinematic.ts";
import { DamageFeedback } from "./damageFeedback.ts";
import { DayCycle, muzzleFlash } from "./daylight.ts";
import { DeathFx } from "./deathFx.ts";
import { device } from "./device.ts";
import { EmoteBarn } from "./emote.ts";
import { errorLogManager } from "./errorLogs.ts";
import { Gas } from "./gas.ts";
import { helpers } from "./helpers.ts";
import { Hints } from "./hints.ts";
import { HitMarkers } from "./hitMarkers.ts";
import { IceDragon } from "./iceDragon.ts";
import { IceWallAim } from "./iceWallAim.ts";
import { type InputHandler, Key } from "./input.ts";
import type { InputBinds, InputBindUi } from "./inputBinds.ts";
import { KillStreak } from "./killStreak.ts";
import type { SoundHandle } from "./lib/createJS.ts";
import { Map } from "./map.ts";
import { MatchEvents } from "./matchEvents.ts";
import { MatchReplay, type ReplayScene } from "./matchReplay.ts";
import { AirdropBarn } from "./objects/airdrop.ts";
import { BulletBarn, createBullet } from "./objects/bullet.ts";
import { ColdLooks } from "./objects/coldLook.ts";
import { DeadBodyBarn } from "./objects/deadBody.ts";
import { DecalBarn } from "./objects/decal.ts";
import { ExplosionBarn } from "./objects/explosion.ts";
import { FlareBarn } from "./objects/flare.ts";
import { FrostBreath } from "./objects/frostBreath.ts";
import { HuskyBarn } from "./objects/husky.ts";
import { LootBarn } from "./objects/loot.ts";
import { Creator } from "./objects/objectPool.ts";
import { ParticleBarn } from "./objects/particles.ts";
import { PlaneBarn } from "./objects/plane.ts";
import { type Player, PlayerBarn } from "./objects/player.ts";
import { ProjectileBarn } from "./objects/projectile.ts";
import { ShotBarn } from "./objects/shot.ts";
import { SmokeBarn } from "./objects/smoke.ts";
import { VehicleBarn } from "./objects/vehicle.ts";
import { perfMode } from "./perfMode.ts";
import { Renderer } from "./renderer.ts";
import type { ResourceManager } from "./resources.ts";
import { SDK } from "./sdk/sdk.ts";
import { SleighFlight } from "./sleighFlight.ts";
import type { Mood, Soundtrack } from "./soundtrack.ts";
import { AuraPopups } from "./ui/auraPopups.ts";
import { BossBar } from "./ui/bossBar.ts";
import type { Localization } from "./ui/localization.ts";
import { ownerMenu } from "./ui/ownerMenu.ts";
import { Speedometer } from "./ui/speedometer.ts";
import { Touch } from "./ui/touch.ts";
import { RESULTS_DELAY, UiManager } from "./ui/ui.ts";
import { UiManager2 } from "./ui/ui2.ts";
import { wallet } from "./wallet.ts";
import { WatchMode } from "./watchMode.ts";

export interface Ctx {
    audioManager: AudioManager;
    renderer: Renderer;
    particleBarn: ParticleBarn;
    map: Map;
    smokeBarn: SmokeBarn;
    decalBarn: DecalBarn;
    /** (only in a match) */
    airdropBarn?: AirdropBarn;
}

export class Game {
    initialized = false;
    teamMode: TeamMode = TeamMode.Solo;

    victoryMusic: SoundHandle | null = null;
    m_connection: Connection | null = null;

    connecting = false;
    connected = false;

    m_touch!: Touch;
    m_camera!: Camera;
    m_renderer!: Renderer;
    m_particleBarn!: ParticleBarn;
    m_decalBarn!: DecalBarn;
    m_map!: Map;
    m_playerBarn!: PlayerBarn;
    m_bulletBarn!: BulletBarn;
    m_hitMarkers!: HitMarkers;
    m_damageFeedback!: DamageFeedback;
    m_killStreak!: KillStreak;
    m_announcer!: Announcer;
    m_auraPopups!: AuraPopups;
    m_matchEvents!: MatchEvents;
    m_hints!: Hints;
    /** the whole match on the map, next to the results */
    m_replay!: MatchReplay;
    m_deathFx!: DeathFx;
    m_blizzard!: Blizzard;
    m_aurora!: Aurora;
    m_dayCycle!: DayCycle;
    m_flareBarn!: FlareBarn;
    m_projectileBarn!: ProjectileBarn;
    m_explosionBarn!: ExplosionBarn;
    m_planeBarn!: PlaneBarn;
    m_airdropBarn!: AirdropBarn;
    m_vehicleBarn!: VehicleBarn;
    m_huskyBarn!: HuskyBarn;
    m_speedometer = new Speedometer();
    /** the flight in, at the start of a match on the snow maps */
    m_dropSleigh!: SleighFlight;
    m_iceDragon!: IceDragon;
    m_bossBar = new BossBar();
    /** where an Ice Wall would stand if it were thrown now, and which way one points */
    m_iceWallAim!: IceWallAim;
    m_frostBreath!: FrostBreath;
    m_coldLooks!: ColdLooks;
    m_chillScreen!: ChillScreen;
    m_cannonAim!: CannonAim;
    /** on a phone: the finger let go of the cannon, so it fires as soon as it is loaded */
    private cannonDue = 0;
    private cannonPulled = false;
    m_aimDir = v2.create(1, 0);
    m_aimLen = 0;
    m_smokeBarn!: SmokeBarn;
    m_deadBodyBarn!: DeadBodyBarn;
    m_lootBarn!: LootBarn;
    m_gas!: Gas;
    m_uiManager!: UiManager;
    m_ui2Manager!: UiManager2;
    m_emoteBarn!: EmoteBarn;
    m_shotBarn!: ShotBarn;
    m_objectCreator!: Creator;

    m_debugDisplay!: PIXI.Graphics;
    m_canvasMode!: boolean;

    m_updatePass!: boolean;
    m_updatePassDelay!: number;
    m_playing!: boolean;
    m_gameOver!: boolean;
    m_spectating!: boolean;
    m_inputMsgTimeout!: number;
    m_prevInputMsg!: net.InputMsg;
    m_playingTicker!: number;
    m_updateRecvCount!: number;
    m_localId!: number;
    m_activeId!: number;
    m_activePlayer!: Player;
    /** owner menu ESP lines, drawn above everything else */
    espGfx = new PIXI.Graphics();
    /** film-like finish over the world on the 3D maps */
    cinematic!: CinematicOverlay;
    m_validateAlpha!: boolean;
    m_targetZoom!: number;
    /** seconds since we won (the victory camera), or -1 */
    victoryCamTime = -1;
    /** the next match joined is one between bots, to watch (main.ts) */
    m_watchNext = false;
    /** a team started this match together, from its room: that is where it goes afterwards */
    m_fromRoom = false;
    /** set while watching a match between bots */
    m_watch: WatchMode | null = null;
    m_debugZoom!: number;
    m_useDebugZoom!: boolean;

    editor!: Editor;
    debugHUD!: DebugHUD;

    seq!: number;
    seqInFlight!: boolean;
    seqSendTime!: number;
    pings!: number[];
    debugPingTime!: number;
    lastUpdateTime!: number;
    updateIntervals!: number[];

    constructor(
        public m_pixi: PIXI.Application,
        public m_audioManager: AudioManager,
        public m_localization: Localization,
        public m_config: ConfigManager,
        public m_input: InputHandler,
        public m_inputBinds: InputBinds,
        public m_inputBindUi: InputBindUi,
        public m_ambience: Ambiance,
        public m_soundtrack: Soundtrack,
        public m_resourceManager: ResourceManager,
        public onJoin: () => void,
        public onQuit: (err?: GameWsDisconnectReason) => void,
        /** watch mode: this match is over, on to the next */
        public onWatchNext: () => void,
        /** "Play Again" on the results screen */
        public onPlayAgain: () => void,
        /** they are done with this match and go on: there may be an ad before `go` */
        public onGoOn: (go: () => void) => void,
    ) {
        if (IS_DEV) {
            this.editor = new Editor(this.m_config);
        }
    }

    tryJoinGame(url: string, joinToken: string, onConnectFail: () => void) {
        if (this.connecting || this.connected || this.initialized) return;

        if (this.m_connection) {
            this.m_connection.resetAndClose();
            this.m_connection = null;
        }

        this.connecting = true;
        this.connected = false;
        try {
            this.m_connection = new WebsocketConnection(url);
            this.m_connection.onError = () => {
                this.m_connection?.close();
            };
            this.m_connection.onOpen = () => {
                this.connecting = false;
                this.connected = true;
                const name = this.m_config.get("playerName")!;
                const joinMessage = new net.JoinMsg();
                joinMessage.protocol = GameConfig.protocolVersion;
                joinMessage.joinToken = joinToken;
                joinMessage.name = name;
                joinMessage.useTouch = device.touch;
                joinMessage.isMobile = device.mobile || window.mobile!;
                joinMessage.bot = false;
                joinMessage.loadout = this.m_config.get("loadout")!;
                this.m_sendMessage(net.MsgType.Join, joinMessage, 8192);
            };
            this.m_connection.onMessage = (data) => {
                const msgStream = new net.MsgStream(data);
                while (true) {
                    const type = msgStream.deserializeMsgType();
                    if (type == net.MsgType.None) {
                        break;
                    }
                    this.m_onMsg(type, msgStream.getStream());
                    msgStream.stream.readAlignToNextByte();
                }
                this.debugHUD?.netInGraph.addEntry(
                    msgStream.stream.buffer.byteLength,
                );
            };
            this.m_connection.onClose = (_, reason) => {
                const displayingStats = this.m_uiManager?.displayingStats;
                const connecting = this.connecting;
                const connected = this.connected;
                this.connecting = false;
                this.connected = false;
                if (connecting) {
                    onConnectFail();
                } else if (connected && !this.m_gameOver && !displayingStats) {
                    const errMsg = (reason as GameWsDisconnectReason) || "host_closed";
                    this.onQuit(errMsg);
                }
            };
        } catch (err) {
            console.error(err);
            this.connecting = false;
            this.connected = false;
            onConnectFail();
        }
    }

    init() {
        this.m_canvasMode = this.m_pixi.renderer.type == PIXI.RENDERER_TYPE.CANVAS;

        // Modules
        this.m_touch = new Touch(this.m_input, this.m_config);
        this.m_camera = new Camera();
        this.m_renderer = new Renderer(this, this.m_canvasMode);
        this.m_particleBarn = new ParticleBarn(this.m_renderer);
        this.m_decalBarn = new DecalBarn();
        this.m_map = new Map(this.m_decalBarn);
        this.m_playerBarn = new PlayerBarn();
        this.m_bulletBarn = new BulletBarn();
        this.m_frostBreath = new FrostBreath();
        this.m_coldLooks = new ColdLooks();
        this.m_chillScreen = new ChillScreen(!perfMode.enabled && !this.m_canvasMode);
        this.m_hitMarkers = new HitMarkers(
            this.m_audioManager,
            () => (device.touch || this.m_watch ? null : this.m_input.mousePos),
        );
        this.m_bulletBarn.onLocalHit = (pos) => this.m_hitMarkers.hit(pos);
        this.m_damageFeedback = new DamageFeedback(this.m_audioManager);
        this.m_bulletBarn.onLocalHurt = (dir) => this.m_damageFeedback.hurt(dir);
        // (nothing across your results)
        this.m_announcer = new Announcer(() => !!this.m_uiManager?.displayingStats);
        this.m_auraPopups = new AuraPopups(this.m_localization, this.m_audioManager);
        wallet.paid = undefined;
        this.m_killStreak = new KillStreak(this.m_audioManager, this.m_announcer);
        this.m_matchEvents = new MatchEvents(this.m_audioManager, this.m_announcer);
        this.m_hints = new Hints(this.m_config, this.m_localization, this.m_inputBinds);
        this.m_replay = new MatchReplay(this.m_localization);
        this.m_deathFx = new DeathFx(
            this.m_pixi.stage,
            this.m_audioManager,
            this.m_pixi.renderer.type === PIXI.RENDERER_TYPE.WEBGL && !perfMode.enabled,
        );
        this.m_blizzard = new Blizzard(this.m_particleBarn, this.m_audioManager, this.m_announcer, perfMode.enabled);
        this.m_aurora = new Aurora(this.m_audioManager, this.m_announcer, perfMode.enabled);
        this.m_dayCycle = new DayCycle(this.m_pixi.renderer, perfMode.enabled || this.m_canvasMode);
        this.m_dropSleigh = new SleighFlight(() => {
            const watching = !!this.m_watch;
            this.m_announcer.show({
                text: watching ? "THE DROP" : "JUMP!",
                from: "#fff6d8",
                to: "#ffb52e",
                sub: watching ? "Everybody is on the way down" : "Pick your spot and steer down to it",
                priority: 2,
            });
        });
        this.m_iceDragon = new IceDragon(this.m_pixi.renderer, this.m_audioManager, this.m_announcer, (slayerId) => {
            const name = this.m_playerBarn.getPlayerName(slayerId, this.m_activeId, true);
            this.m_ui2Manager.addKillFeedMessage(
                slayerId ? `${helpers.htmlEscape(name)} shot down the Ice Dragon` : "The Ice Dragon has fallen",
                "#8fe0ff",
            );
        });
        // recoil: your own shots push the view back a touch, heavier guns more
        this.m_bulletBarn.onShot = (playerId, dir, damage) => {
            if (playerId === this.m_localId && this.m_activeId === this.m_localId) {
                this.m_camera.m_addKick(dir, math.clamp(damage / 110, 0.04, 0.3));
            }
            // and every shot lights the dark for a moment (at night, daylight.ts)
            const shooter = this.m_playerBarn.getPlayerById(playerId);
            if (shooter) muzzleFlash(shooter.m_visualPos, dir, shooter.layer);
        };
        this.m_flareBarn = new FlareBarn();
        this.m_projectileBarn = new ProjectileBarn();
        this.m_explosionBarn = new ExplosionBarn(this.m_renderer);
        this.m_planeBarn = new PlaneBarn(this.m_audioManager);
        // an airstrike zone marked: a meteor shower on the snow maps
        this.m_planeBarn.onAirstrike = (zone) => {
            const starfall = !!this.m_map.getMapDef().biome.particles.camera?.includes("snow");
            const near = !!this.m_activePlayer
                && v2.distance(this.m_activePlayer.m_pos, zone.pos) < zone.rad + 30;
            this.m_announcer.show(
                starfall
                    ? {
                        text: "METEOR SHOWER",
                        from: "#fff4d6",
                        to: "#ff6a1a",
                        sub: near ? "GET OUT OF THE MARKED ZONE" : "THE SKY IS FALLING",
                        priority: 3,
                        duration: 3,
                    }
                    : { text: "AIRSTRIKE", from: "#ffd1d1", to: "#ff3b4a", sub: "TAKE COVER", priority: 1 },
            );
            this.m_audioManager.playSound("callout_01", { channel: "ui", volumeScale: 0.7 });
        };
        this.m_airdropBarn = new AirdropBarn();
        this.m_vehicleBarn = new VehicleBarn(this.m_canvasMode);
        this.m_huskyBarn = new HuskyBarn();
        this.m_huskyBarn.onFriend = (name) => {
            if (this.m_watch || this.m_spectating || this.m_activeId !== this.m_localId) return;
            this.m_announcer.show({
                text: `${name.toUpperCase()} JOINS YOU`,
                from: "#ffffff",
                to: "#8fc6ff",
                sub: "THE BARK POINTS TO HIDDEN ENEMIES",
                duration: 3,
                priority: 1,
            });
        };
        this.m_iceWallAim = new IceWallAim();
        this.m_cannonAim = new CannonAim();
        this.m_smokeBarn = new SmokeBarn();
        this.m_deadBodyBarn = new DeadBodyBarn();
        this.m_lootBarn = new LootBarn();
        this.m_gas = new Gas(this.m_canvasMode);
        this.m_uiManager = new UiManager(
            this,
            this.m_audioManager,
            this.m_particleBarn,
            this.m_planeBarn,
            this.m_localization,
            this.m_canvasMode,
            this.m_touch,
            this.m_inputBinds,
            this.m_inputBindUi,
        );
        this.m_ui2Manager = new UiManager2(this.m_localization, this.m_inputBinds);
        this.m_emoteBarn = new EmoteBarn(
            this.m_audioManager,
            this.m_uiManager,
            this.m_playerBarn,
            this.m_camera,
            this.m_map,
        );
        // map events every player gets: the supply drops and the Legendary Drop
        this.m_emoteBarn.onMapEvent = (type) => {
            if (type === "ping_airdrop") {
                this.m_announcer.show({
                    text: "SUPPLY DROP",
                    from: "#fff2b8",
                    to: "#ff8a3a",
                    sub: "A CRATE IS COMING DOWN",
                    priority: 1,
                });
            } else if (type === "ping_legendary") {
                this.m_announcer.show({
                    text: "LEGENDARY DROP",
                    from: "#fff6c8",
                    to: "#ffb21e",
                    sub: "THE BEST LOOT IN THE MATCH IS FALLING",
                    big: true,
                    duration: 3.2,
                    priority: 3,
                });
            } else {
                return;
            }
            this.m_audioManager.playSound("callout_01", { channel: "ui", volumeScale: 0.7 });
        };
        this.m_shotBarn = new ShotBarn();
        this.debugHUD = new DebugHUD(this.m_config);

        // this.particleBarn,
        // this.audioManager,
        // this.uiManager

        // Register types
        const TypeToPool = {
            [ObjectType.Player]: this.m_playerBarn.playerPool,
            [ObjectType.Obstacle]: this.m_map.m_obstaclePool,
            [ObjectType.Loot]: this.m_lootBarn.lootPool,
            [ObjectType.DeadBody]: this.m_deadBodyBarn.deadBodyPool,
            [ObjectType.Building]: this.m_map.m_buildingPool,
            [ObjectType.Structure]: this.m_map.m_structurePool,
            [ObjectType.Decal]: this.m_decalBarn.decalPool,
            [ObjectType.Projectile]: this.m_projectileBarn.projectilePool,
            [ObjectType.Smoke]: this.m_smokeBarn.m_smokePool,
            [ObjectType.Airdrop]: this.m_airdropBarn.airdropPool,
            [ObjectType.Vehicle]: this.m_vehicleBarn.vehiclePool,
            [ObjectType.Husky]: this.m_huskyBarn.huskyPool,
        };

        this.m_objectCreator = new Creator();
        for (const type in TypeToPool) {
            if (TypeToPool.hasOwnProperty(type)) {
                this.m_objectCreator.m_registerType(
                    type,
                    TypeToPool[type as unknown as keyof typeof TypeToPool],
                );
            }
        }
        this.m_watch = this.m_watchNext ? this.startWatching() : null;
        // (somebody else's reload, in the middle of the screen)
        this.m_uiManager.m_pieTimer.container.renderable = !this.m_watch;

        // the sleigh's line goes over the zones on the maps, under the icons
        const { container: mapParts, display: mapDisplay } = this.m_uiManager;
        mapParts.addChildAt(this.m_dropSleigh.mapContainer, mapParts.getChildIndex(mapDisplay.mapSprites));

        // Render ordering
        this.m_debugDisplay = new PIXI.Graphics();
        this.cinematic = new CinematicOverlay();
        this.cinematic.resize(device.screenWidth, device.screenHeight);
        this.m_chillScreen.resize(device.screenWidth, device.screenHeight);
        const pixiContainers = [
            this.m_map.display.ground,
            this.m_renderer.layers[0],
            this.m_renderer.ground,
            this.m_renderer.layers[1],
            this.m_renderer.layers[2],
            this.m_renderer.layers[3],
            this.m_debugDisplay,
            // the time of day: the colour grade, and at night the light map (over the world)
            this.m_dayCycle.container,
            // the aurora finale's curtains of light: over the night, under the gas
            this.m_aurora.container,
            this.m_gas.gasRenderer.display,
            // the blizzard's white-out: over the world, under the HUD and the minimap
            this.m_blizzard.container,
            this.cinematic.container,
            // your own cold: frost on the glass
            this.m_chillScreen.container,
            this.m_watch?.container,
            this.m_touch.container,
            this.m_emoteBarn.container,
            this.m_uiManager.container,
            this.m_uiManager.m_pieTimer.container,
            this.m_emoteBarn.indContainer,
            this.debugHUD.container,
        ];
        for (let i = 0; i < pixiContainers.length; i++) {
            const container = pixiContainers[i];
            if (container) {
                container.interactiveChildren = false;
                this.m_pixi.stage.addChild(container);
            }
        }
        // the stage is destroyed between matches, so make a fresh layer each time
        this.espGfx = new PIXI.Graphics();
        this.espGfx.interactiveChildren = false;
        this.m_pixi.stage.addChild(this.espGfx);
        this.m_pixi.stage.addChild(this.m_damageFeedback.container);
        this.m_pixi.stage.addChild(this.m_hitMarkers.container);
        // Local vars
        this.m_playing = false;
        this.m_gameOver = false;
        this.m_spectating = false;
        this.m_inputMsgTimeout = 0;
        this.m_prevInputMsg = new net.InputMsg();
        this.m_playingTicker = 0;
        this.m_updateRecvCount = 0;
        this.m_updatePass = false;
        this.m_updatePassDelay = 0;
        this.m_localId = 0;
        this.m_activeId = 0;
        this.m_activePlayer = null as unknown as Player;
        this.m_validateAlpha = false;
        this.m_targetZoom = 1;
        this.victoryCamTime = -1;
        this.m_debugZoom = 1;
        this.m_useDebugZoom = false;

        // Latency determination

        this.seq = 0;
        this.seqInFlight = false;
        this.seqSendTime = 0;
        this.pings = [];
        this.updateIntervals = [];
        this.lastUpdateTime = 0;
        this.debugPingTime = 0;

        // Process config
        this.m_camera.m_setShakeEnabled(this.m_config.get("screenShake")!);
        this.m_camera.m_setInterpEnabled(this.m_config.get("interpolation")!);
        this.m_camera.m_setRotationEnabled(this.m_config.get("localRotation")!);
        this.m_playerBarn.anonPlayerNames = this.m_config.get("anonPlayerNames")!;
        this.initialized = true;
    }

    /** a match between bots: no character, only a camera (watchMode.ts) */
    private startWatching() {
        return new WatchMode(
            this.m_audioManager,
            this.m_localization,
            (action, playerId = 0) => {
                const msg = new net.SpectateMsg();
                msg.action = action;
                msg.playerId = playerId;
                this.m_sendMessage(net.MsgType.Spectate, msg, 128);
            },
            {
                won: (player) => {
                    const kills = this.m_watch!.killsOf(player.__id);
                    const name = this.m_playerBarn.getPlayerName(player.__id, 0, false);
                    this.m_matchEvents.winner(name, kills, !this.playVictoryMusic());
                },
                hasReplay: () => this.m_replay.whole,
                replay: () => this.openReplay({ me: 0, mates: [], delay: 0, place: "tv" }),
                replayLeft: () => this.m_replay.left,
                // (between two frames: this runs while the match is being drawn)
                next: () => setTimeout(() => this.m_watch && this.onWatchNext(), 0),
                leave: () => this.m_uiManager.quitGame(),
            },
        );
    }

    /** false: only a fanfare is called for, the music has one of its own */
    private playVictoryMusic() {
        if (this.m_soundtrack.enabled) return this.m_soundtrack.end(true);
        this.victoryMusic = this.m_audioManager.playSound(this.m_map.getMapDef().biome.ambience.music, {
            channel: "music",
            delay: 1300,
            forceStart: true,
        });
        return false;
    }

    /** what is going on, for the music (soundtrack.ts) */
    m_mood(): Mood {
        const player = this.m_activePlayer;
        const drop = this.m_playing ? player?.m_netData.m_dropState ?? DropState.None : DropState.None;
        return {
            flight: drop === DropState.None ? "" : drop === DropState.Aboard ? "ride" : "fall",
            boss: this.m_bossBar.presence,
            alive: this.m_uiManager.m_alive,
            shots: this.m_bulletBarn.bullets.some((b) => b.alive),
            below: !!player && (player.layer & 1) === 1,
            results: this.m_uiManager.displayingStats,
        };
    }

    /** the whole match again, on the map (matchReplay.ts) */
    private openReplay(who: Pick<ReplayScene, "me" | "mates" | "delay" | "place">) {
        return this.m_replay.open({
            ...who,
            map: this.m_map,
            renderer: this.m_pixi.renderer,
            canvasMode: this.m_canvasMode,
            nameOf: (id) => this.m_playerBarn.getPlayerName(id, this.m_localId, false),
            visible: () => this.initialized && (!!this.m_watch || this.m_uiManager.displayingStats),
        });
    }

    free() {
        if (this.m_connection) {
            this.m_connection.resetAndClose();
            this.m_connection = null;
        }
        this.connecting = false;
        this.connected = false;
        if (this.initialized) {
            this.initialized = false;
            ownerMenu.onLeave();
            this.m_updatePass = false;
            this.m_updatePassDelay = 0;
            this.m_emoteBarn.m_free();
            this.m_ui2Manager.m_free();
            this.m_uiManager.m_free();
            this.m_gas.m_free();
            this.m_airdropBarn.m_free();
            this.m_vehicleBarn.m_free();
            this.m_huskyBarn.m_free();
            this.m_speedometer.free();
            this.m_dropSleigh.free();
            this.m_iceDragon.free();
            this.m_bossBar.free();
            this.m_iceWallAim.free();
            this.m_frostBreath.m_free();
            this.m_coldLooks.m_free();
            this.m_chillScreen.reset();
            this.m_cannonAim.free();
            this.m_watch?.free();
            this.m_watch = null;
            this.m_planeBarn.m_free();
            this.m_map.m_free();
            this.m_particleBarn.m_free();
            this.m_renderer.m_free();
            this.m_input.m_free();
            this.m_audioManager.stopAll();
            this.m_killStreak.reset();
            this.m_announcer.clear();
            this.m_auraPopups.clear();
            this.m_matchEvents.reset();
            this.m_hints.free();
            this.m_replay.free();
            this.m_blizzard.reset();
            this.m_aurora.reset();
            this.m_dayCycle.reset();
            this.m_deathFx.stop();

            while (this.m_pixi.stage.children.length > 0) {
                const c = this.m_pixi.stage.children[0];
                this.m_pixi.stage.removeChild(c);
                c.destroy({
                    children: true,
                });
            }
        }
    }

    warnPageReload() {
        return (
            import.meta.env.PROD
            && this.initialized
            && this.m_playing
            && !this.m_spectating
            && !this.m_uiManager.displayingStats
        );
    }

    update(dt: number) {
        this.debugHUD.m_update(dt, this);

        if (IS_DEV) {
            if (this.m_input.keyPressed(Key.Tilde)) {
                this.editor.setEnabled(!this.editor.enabled);
            }
            if (this.editor.enabled) {
                this.editor.m_update(this.m_input);
            }
        }

        let debug: DebugRendererOpts;
        if (IS_DEV) {
            debug = this.m_config.get("debugRenderer")!;
            dt *= this.editor.toolParams.gameSpeedEnabled
                ? this.editor.toolParams.gameSpeed
                : 1;
        } else {
            debug = {} as DebugRendererOpts;
        }

        const smokeParticles = this.m_smokeBarn.m_particles;

        if (this.m_playing) {
            this.m_playingTicker += dt;
        }
        // the snowmobiles first: whoever rides one is drawn on its seat
        this.m_vehicleBarn.m_update(
            dt,
            this.m_activeId,
            this.m_camera,
            this.m_map,
            this.m_playerBarn,
            this.m_particleBarn,
            this.m_audioManager,
        );
        // and the dogs: they may sit on one too
        this.m_huskyBarn.m_update(
            dt,
            this.m_activeId,
            this.m_camera,
            this.m_map,
            this.m_vehicleBarn,
            this.m_playerBarn,
            this.m_particleBarn,
            this.m_audioManager,
        );
        // and the sleigh: its passengers sit on it
        this.m_dropSleigh.place(dt, this.m_camera, this.m_playerBarn);
        this.m_playerBarn.m_update(
            dt,
            this.m_activeId,
            this.m_renderer,
            this.m_particleBarn,
            this.m_camera,
            this.m_map,
            this.m_inputBinds,
            this.m_audioManager,
            this.m_ui2Manager,
            this.m_emoteBarn.wheelKeyTriggered,
            this.m_uiManager.displayingStats,
            this.m_spectating,
        );
        this.updateAmbience();

        // riding, you see more of what you are heading for
        const ride = this.m_activePlayer.vehicle;
        this.m_camera.m_updateLead(dt, ride ? v2.mul(ride.vel, 0.17) : v2.create(0, 0));
        this.m_camera.m_pos = this.m_watch
            ? this.m_watch.updateCamera(dt, this.m_camera, this.m_activePlayer, this.m_playerBarn)
            : v2.add(this.m_activePlayer.m_visualPos, this.m_camera.m_lead);
        this.m_camera.m_pos = v2.add(this.m_camera.m_pos, this.m_dropSleigh.eyeOffset(dt, this.m_activePlayer));
        this.m_camera.m_updateKick(dt);
        this.m_camera.m_applyShake();
        let zoom = this.m_watch?.zoom ?? this.m_activePlayer.m_getZoom();
        // up in the air one sees a lot more, and less and less on the way down
        const height = this.m_activePlayer.dropHeight;
        if (height > 0 && !this.m_watch) zoom = Math.max(zoom, math.lerp(height, zoom, DropConfig.zoom));

        const minDim = math.min(
            this.m_camera.m_screenWidth,
            this.m_camera.m_screenHeight,
        );
        const maxDim = math.max(
            this.m_camera.m_screenWidth,
            this.m_camera.m_screenHeight,
        );
        const maxScreenDim = math.max(minDim * (16 / 9), maxDim);
        this.m_camera.m_targetZoom = (maxScreenDim * 0.5) / (zoom * this.m_camera.m_ppu);
        // the victory camera: a slow push in on the winner while the fireworks go up
        if (this.victoryCamTime >= 0) {
            this.victoryCamTime += dt;
            const push = math.easeOutSine(math.clamp(this.victoryCamTime / 5, 0, 1));
            this.m_camera.m_targetZoom *= 1 + 0.9 * push;
            // and a drift up, so the winner settles under the stats panel instead of behind it
            const halfHeight = this.m_camera.m_screenHeight / 2 / (this.m_camera.m_zoom * this.m_camera.m_ppu);
            this.m_camera.m_pos = v2.add(this.m_camera.m_pos, v2.create(0, push * halfHeight * 0.45));
        }
        if (this.m_watch?.takeSnap()) {
            this.m_camera.m_zoom = this.m_camera.m_targetZoom;
            // (it was about someone who is no longer on screen)
            this.m_ui2Manager.hideKillMessage();
        }
        if (height > 0 && this.m_playingTicker < 0.3) this.m_camera.m_zoom = this.m_camera.m_targetZoom;
        const zoomLerpIn = this.m_activePlayer.zoomFast ? 3 : 2;
        const zoomLerpOut = this.m_activePlayer.zoomFast ? 3 : 1.4;
        const zoomLerp = this.m_camera.m_targetZoom > this.m_camera.m_zoom ? zoomLerpIn : zoomLerpOut;
        this.m_camera.m_zoom = math.lerp(
            dt * zoomLerp,
            this.m_camera.m_zoom,
            this.m_camera.m_targetZoom,
        );
        this.m_audioManager.cameraPos = v2.copy(this.m_camera.m_pos);
        if (this.m_input.keyPressed(Key.Escape)) {
            this.m_uiManager.toggleEscMenu();
        }
        // Large Map
        if (
            this.m_inputBinds.isBindPressed(Input.ToggleMap)
            || (this.m_input.keyPressed(Key.G) && !this.m_inputBinds.isKeyBound(Key.G))
        ) {
            this.m_uiManager.displayMapLarge(false);
        }
        // Minimap
        if (this.m_inputBinds.isBindPressed(Input.CycleUIMode)) {
            this.m_uiManager.cycleVisibilityMode();
        }
        // Hide UI
        if (
            this.m_inputBinds.isBindPressed(Input.HideUI)
            || (this.m_input.keyPressed(Key.Escape) && !this.m_uiManager.hudVisible)
        ) {
            this.m_uiManager.cycleHud();
        }
        // Update facing direction
        const playerPos = this.m_activePlayer.m_pos;
        const mousePos = v2.create(
            this.m_activePlayer.m_pos.x
                + this.m_camera.m_lead.x
                + (this.m_input.mousePos.x - this.m_camera.m_screenWidth * 0.5)
                    / this.m_camera.m_z(),
            this.m_activePlayer.m_pos.y
                + this.m_camera.m_lead.y
                + (this.m_camera.m_screenHeight * 0.5 - this.m_input.mousePos.y)
                    / this.m_camera.m_z(),
        );
        // const mousePos = this.m_camera.m_screenToPoint(this.m_input.mousePos);
        const toMousePos = v2.sub(mousePos, playerPos);
        let toMouseLen = v2.length(toMousePos);
        let toMouseDir = toMouseLen > 0.00001 ? v2.div(toMousePos, toMouseLen) : v2.create(1, 0);

        if (this.m_emoteBarn.wheelDisplayed) {
            toMouseLen = this.m_prevInputMsg.toMouseLen;
            toMouseDir = this.m_prevInputMsg.toMouseDir;
        }

        // Input
        const inputMsg = new net.InputMsg();
        inputMsg.seq = this.seq;
        const cannon = this.m_activePlayer.atCannon ? this.m_activePlayer.vehicle!.def.turret : undefined;
        if (!this.m_spectating) {
            if (device.touch) {
                const touchPlayerMovement = this.m_touch.getTouchMovement(this.m_camera);
                const touchAimMovement = this.m_touch.getAimMovement(
                    this.m_activePlayer,
                    this.m_camera,
                );
                let aimDir = v2.copy(touchAimMovement.aimMovement.toAimDir);
                this.m_touch.turnDirTicker -= dt;
                // (the Snowcat's turret stays where one left it)
                if (this.m_touch.moveDetected && !touchAimMovement.touched && !cannon) {
                    // Keep looking in the old aimDir while waiting for the ticker
                    const touchDir = v2.normalizeSafe(
                        touchPlayerMovement.toMoveDir,
                        v2.create(1, 0),
                    );
                    const modifiedAimDir = this.m_touch.turnDirTicker < 0
                        ? touchDir
                        : touchAimMovement.aimMovement.toAimDir;
                    this.m_touch.setAimDir(modifiedAimDir);
                    aimDir = modifiedAimDir;
                }
                if (touchAimMovement.touched) {
                    this.m_touch.turnDirTicker = this.m_touch.turnDirCooldown;
                }
                if (this.m_touch.moveDetected) {
                    inputMsg.touchMoveDir = v2.normalizeSafe(
                        touchPlayerMovement.toMoveDir,
                        v2.create(1, 0),
                    );
                    inputMsg.touchMoveLen = Math.round(
                        math.clamp(touchPlayerMovement.toMoveLen, 0, 1) * 255,
                    );
                } else {
                    inputMsg.touchMoveLen = 0;
                }
                inputMsg.touchMoveActive = true;
                const aimLen = touchAimMovement.aimMovement.toAimLen;
                const toTouchLenAdjusted = math.clamp(aimLen / this.m_touch.padPosRange, 0, 1)
                    * GameConfig.player.throwableMaxMouseDist;
                inputMsg.toMouseLen = toTouchLenAdjusted;
                inputMsg.toMouseDir = aimDir;
                if (cannon) {
                    const pull = math.clamp(aimLen / this.m_touch.padPosRange, 0, 1);
                    inputMsg.toMouseLen = math.lerp(pull, cannon.range.min, cannon.range.max);
                }
            } else {
                // Only use arrow keys if they are unbound
                inputMsg.moveLeft = this.m_inputBinds.isBindDown(Input.MoveLeft)
                    || (this.m_input.keyDown(Key.Left)
                        && !this.m_inputBinds.isKeyBound(Key.Left));
                inputMsg.moveRight = this.m_inputBinds.isBindDown(Input.MoveRight)
                    || (this.m_input.keyDown(Key.Right)
                        && !this.m_inputBinds.isKeyBound(Key.Right));
                inputMsg.moveUp = this.m_inputBinds.isBindDown(Input.MoveUp)
                    || (this.m_input.keyDown(Key.Up)
                        && !this.m_inputBinds.isKeyBound(Key.Up));
                inputMsg.moveDown = this.m_inputBinds.isBindDown(Input.MoveDown)
                    || (this.m_input.keyDown(Key.Down)
                        && !this.m_inputBinds.isKeyBound(Key.Down));
                inputMsg.toMouseDir = v2.copy(toMouseDir);
                inputMsg.toMouseLen = toMouseLen;
            }
            inputMsg.touchMoveDir = v2.normalizeSafe(
                inputMsg.touchMoveDir,
                v2.create(1, 0),
            );
            inputMsg.touchMoveLen = math.clamp(inputMsg.touchMoveLen, 0, 255);
            inputMsg.toMouseDir = v2.normalizeSafe(inputMsg.toMouseDir, v2.create(1, 0));
            inputMsg.toMouseLen = math.clamp(
                inputMsg.toMouseLen,
                0,
                net.Constants.MouseMaxDist,
            );
            this.m_aimDir = v2.copy(inputMsg.toMouseDir);
            this.m_aimLen = inputMsg.toMouseLen;
            // owner menu aim tools
            if (ownerMenu.key && (ownerMenu.aimbot || ownerMenu.spinbot)) {
                const me = this.m_activePlayer;
                const myTeam = this.m_playerBarn.getPlayerInfo(this.m_localId).teamId;
                let best: Player | null = null;
                let bestDist = 45;
                if (ownerMenu.aimbot) {
                    const pool = this.m_playerBarn.playerPool.m_getPool();
                    for (let i = 0; i < pool.length; i++) {
                        const p = pool[i];
                        if (!p.active || p === me || p.m_netData.m_dead) continue;
                        if (this.m_playerBarn.getPlayerInfo(p.__id).teamId === myTeam) continue;
                        if (!util.sameLayer(p.layer, me.layer)) continue;
                        const dist = v2.length(v2.sub(p.m_pos, me.m_pos));
                        if (dist < bestDist) {
                            bestDist = dist;
                            best = p;
                        }
                    }
                }
                if (best) {
                    inputMsg.toMouseDir = v2.normalizeSafe(v2.sub(best.m_pos, me.m_pos), v2.create(1, 0));
                    inputMsg.toMouseLen = math.clamp(bestDist, 0, net.Constants.MouseMaxDist);
                } else if (
                    ownerMenu.spinbot && !this.m_inputBinds.isBindDown(Input.Fire)
                    && !this.m_touch.shotDetected
                ) {
                    // holding fire aims where the mouse is, so you can break things
                    const a = (performance.now() / 1000) * 20;
                    inputMsg.toMouseDir = v2.create(Math.cos(a), Math.sin(a));
                }
            }
            inputMsg.shootStart = this.m_inputBinds.isBindPressed(Input.Fire) || this.m_touch.shotDetected;
            inputMsg.shootHold = this.m_inputBinds.isBindDown(Input.Fire) || this.m_touch.shotDetected;
            // the cannon on a phone: pull to where the ball should land, let go to fire
            if (device.touch && cannon) {
                const { touchingAim, aimMovement } = this.m_touch;
                const pulled = touchingAim && aimMovement.toAimLen > 0;
                if (this.cannonPulled && !touchingAim) this.cannonDue = cannon.reload;
                this.cannonPulled = pulled;
                this.cannonDue = pulled ? 0 : Math.max(0, this.cannonDue - dt);
                const fire = this.cannonDue > 0 && this.m_activePlayer.vehicle!.reload <= 0.1;
                if (fire) this.cannonDue = 0;
                inputMsg.shootStart = fire;
                inputMsg.shootHold = false;
            }
            inputMsg.portrait = this.m_camera.m_screenWidth < this.m_camera.m_screenHeight;
            const checkInputs = [
                Input.Reload,
                Input.Revive,
                Input.Use,
                Input.Loot,
                Input.Cancel,
                Input.EquipPrimary,
                Input.EquipSecondary,
                Input.EquipThrowable,
                Input.EquipMelee,
                Input.EquipNextWeap,
                Input.EquipPrevWeap,
                Input.EquipLastWeap,
                Input.EquipOtherGun,
                Input.EquipPrevScope,
                Input.EquipNextScope,
                Input.StowWeapons,
            ];
            for (let i = 0; i < checkInputs.length; i++) {
                const input = checkInputs[i];
                if (this.m_inputBinds.isBindPressed(input)) {
                    inputMsg.addInput(input);
                }
            }

            // Handle Interact
            // Interact should not activate Revive, Use, or Loot if those inputs are bound separately.
            if (this.m_inputBinds.isBindPressed(Input.Interact)) {
                const inputs = [];
                const interactBinds = [Input.Revive, Input.Use, Input.Loot];
                for (let i = 0; i < interactBinds.length; i++) {
                    const b = interactBinds[i];
                    if (!this.m_inputBinds.getBind(b)) {
                        inputs.push(b);
                    }
                }
                if (inputs.length == interactBinds.length) {
                    inputMsg.addInput(Input.Interact);
                } else {
                    for (let i = 0; i < inputs.length; i++) {
                        inputMsg.addInput(inputs[i]);
                    }
                }
            }

            // Swap weapon slots
            if (
                this.m_inputBinds.isBindPressed(Input.SwapWeapSlots)
                || this.m_uiManager.swapWeapSlots
            ) {
                inputMsg.addInput(Input.SwapWeapSlots);
                this.m_activePlayer.gunSwitchCooldown = 0;
            }

            // Handle touch inputs
            if (this.m_uiManager.reloadTouched) {
                inputMsg.addInput(Input.Reload);
            }
            if (this.m_uiManager.interactionTouched) {
                inputMsg.addInput(Input.Interact);
                inputMsg.addInput(Input.Cancel);
            }

            // Process 'use' actions trigger from the ui
            for (let i = 0; i < this.m_ui2Manager.uiEvents.length; i++) {
                const e = this.m_ui2Manager.uiEvents[i];
                if (e.action == "use") {
                    if (e.type == "weapon") {
                        const weapIdxToInput = {
                            [WeaponSlot.Primary]: Input.EquipPrimary,
                            [WeaponSlot.Secondary]: Input.EquipSecondary,
                            [WeaponSlot.Melee]: Input.EquipMelee,
                            [WeaponSlot.Throwable]: Input.EquipThrowable,
                        };
                        const input = weapIdxToInput[e.data as keyof typeof weapIdxToInput];
                        if (input) {
                            inputMsg.addInput(input);
                        }
                    } else {
                        inputMsg.useItem = e.data as string;
                    }
                }
            }
            if (this.m_inputBinds.isBindPressed(Input.UseBandage)) {
                inputMsg.useItem = "bandage";
            } else if (this.m_inputBinds.isBindPressed(Input.UseHealthKit)) {
                inputMsg.useItem = "healthkit";
            } else if (this.m_inputBinds.isBindPressed(Input.UseSoda)) {
                inputMsg.useItem = "soda";
            } else if (this.m_inputBinds.isBindPressed(Input.UsePainkiller)) {
                inputMsg.useItem = "painkiller";
            }

            // Process 'drop' actions triggered from the ui
            let playDropSound = false;
            for (let X = 0; X < this.m_ui2Manager.uiEvents.length; X++) {
                const uiEvent = this.m_ui2Manager.uiEvents[X];
                if (uiEvent.action == "drop") {
                    const dropMsg = new net.DropItemMsg();
                    if (uiEvent.type == "weapon") {
                        const eventData = uiEvent.data as number;
                        const Y = this.m_activePlayer.m_localData.m_weapons;
                        dropMsg.item = Y[eventData].type;
                        dropMsg.weapIdx = eventData;
                    } else if (uiEvent.type == "perk") {
                        const eventData = uiEvent.data as number;
                        const J = this.m_activePlayer.m_netData.m_perks;
                        const Q = J.length > eventData ? J[eventData] : null;
                        if (Q?.droppable) {
                            dropMsg.item = Q.type;
                        }
                    } else {
                        const item = uiEvent.data == "helmet"
                            ? this.m_activePlayer.m_netData.m_helmet
                            : uiEvent.data == "chest"
                            ? this.m_activePlayer.m_netData.m_chest
                            : uiEvent.data;
                        dropMsg.item = item as string;
                    }
                    if (dropMsg.item != "") {
                        this.m_sendMessage(net.MsgType.DropItem, dropMsg, 128);
                        if (dropMsg.item != "fists") {
                            playDropSound = true;
                        }
                    }
                }
            }
            if (playDropSound) {
                this.m_audioManager.playSound("loot_drop_01", {
                    channel: "ui",
                });
            }
            if (this.m_uiManager.roleSelected) {
                const roleSelectMessage = new net.PerkModeRoleSelectMsg();
                roleSelectMessage.role = this.m_uiManager.roleSelected;
                this.m_sendMessage(
                    net.MsgType.PerkModeRoleSelect,
                    roleSelectMessage,
                    128,
                );
                this.m_config.set("perkModeRole", roleSelectMessage.role);
            }
        }

        let specAction = this.m_uiManager.specAction;
        if (specAction === SpectateAction.None && this.m_spectating) {
            if (this.m_input.keyPressed(Key.Right)) {
                specAction = SpectateAction.Next;
            } else if (this.m_input.keyPressed(Key.Left)) {
                specAction = SpectateAction.Prev;
            }
        }

        if (specAction !== SpectateAction.None) {
            const specMsg = new net.SpectateMsg();
            specMsg.action = specAction;
            this.m_sendMessage(net.MsgType.Spectate, specMsg, 128);

            this.m_uiManager.specAction = SpectateAction.None;
        }

        this.m_uiManager.reloadTouched = false;
        this.m_uiManager.interactionTouched = false;
        this.m_uiManager.swapWeapSlots = false;
        this.m_uiManager.roleSelected = "";

        // Only send a InputMsg if the new data has changed from the previously sent data. For the look direction, we need to determine if the angle difference is large enough.
        let diff = false;
        for (const k in inputMsg) {
            if (inputMsg.hasOwnProperty(k)) {
                if (k == "inputs") {
                    diff = inputMsg[k].length > 0;
                } else if (k == "toMouseDir" || k == "touchMoveDir") {
                    const dot = math.clamp(
                        v2.dot(inputMsg[k], this.m_prevInputMsg[k]),
                        -1,
                        1,
                    );
                    const angle = math.rad2deg(Math.acos(dot));
                    diff = angle > 0.1;
                } else if (k == "toMouseLen") {
                    diff = Math.abs(this.m_prevInputMsg[k] - inputMsg[k]) > 0.5;
                } else if (k == "shootStart") {
                    diff = inputMsg[k] || inputMsg[k] != this.m_prevInputMsg[k];
                } else if (
                    this.m_prevInputMsg[k as keyof typeof this.m_prevInputMsg]
                        != inputMsg[k as keyof typeof inputMsg]
                ) {
                    diff = true;
                }
                if (diff) {
                    break;
                }
            }
        }
        this.m_inputMsgTimeout -= dt;
        if (diff || this.m_inputMsgTimeout < 0) {
            if (!this.seqInFlight) {
                this.seq = (this.seq + 1) % 256;
                this.seqSendTime = Date.now();
                this.seqInFlight = true;
                inputMsg.seq = this.seq;
            }
            this.m_sendMessage(net.MsgType.Input, inputMsg, 128);
            this.m_inputMsgTimeout = 1;
            this.m_prevInputMsg = inputMsg;
        }

        // Clear cached data
        this.m_ui2Manager.flushInput();

        const ownerMsg = ownerMenu.takeMsg();
        if (ownerMsg) {
            this.m_sendMessage(net.MsgType.Edit, ownerMsg);
        }

        if (IS_DEV && this.editor.enabled && this.editor.sendMsg) {
            var msg = this.editor.getMsg();
            this.m_sendMessage(net.MsgType.Edit, msg);
            this.editor.postSerialization();
        }

        this.m_map.m_update(
            dt,
            this.m_activePlayer,
            this.m_playerBarn,
            this.m_particleBarn,
            this.m_audioManager,
            this.m_ambience,
            this.m_renderer,
            this.m_camera,
            smokeParticles,
            debug,
        );
        this.m_lootBarn.m_update(
            dt,
            this.m_activePlayer,
            this.m_map,
            this.m_audioManager,
            this.m_camera,
            debug,
        );
        this.m_bulletBarn.m_update(
            dt,
            this.m_playerBarn,
            this.m_vehicleBarn,
            this.m_map,
            this.m_camera,
            this.m_activePlayer,
            this.m_renderer,
            this.m_particleBarn,
            this.m_audioManager,
            this.m_iceDragon,
        );
        this.m_frostBreath.m_update(
            dt,
            this.m_activeId,
            this.m_playerBarn,
            this.m_vehicleBarn,
            this.m_map,
            this.m_camera,
            this.m_renderer,
            this.m_particleBarn,
            this.m_audioManager,
            this.m_iceDragon,
        );
        this.m_coldLooks.m_update(
            dt,
            this.m_playerBarn,
            this.m_camera,
            this.m_renderer,
            this.m_particleBarn,
            this.m_audioManager,
        );
        this.m_chillScreen.update(dt, this.m_watch ? null : this.m_activePlayer);
        this.m_flareBarn.m_update(dt, this.m_map, this.m_activePlayer, this.m_renderer);
        this.m_hitMarkers.update(dt, this.m_camera);
        if (this.m_watch) {
            this.m_watch.update(dt, this.m_camera, this.m_activePlayer, this.m_playerBarn, this.m_map);
        } else {
            this.m_damageFeedback.update(dt, this.m_camera, this.m_activePlayer);
        }
        const { bigmapDisplayed, displayingStats, escMenuDisplayed } = this.m_uiManager;
        this.m_hints.update(
            dt,
            this.m_activePlayer,
            this.m_gas,
            this.m_lootBarn,
            this.m_spectating || !!this.m_watch || this.m_gameOver || displayingStats || escMenuDisplayed,
            bigmapDisplayed,
        );
        this.m_deathFx.update(dt, this.m_activePlayer, !this.m_spectating && this.m_activeId === this.m_localId);
        this.m_blizzard.update(dt, this.m_gas, this.m_map, this.m_camera, this.m_activePlayer, !this.m_gameOver);
        this.m_dayCycle.update(
            dt,
            this.m_gas,
            this.m_map,
            this.m_camera,
            this.m_activePlayer,
            this.m_playerBarn,
            this.m_vehicleBarn,
            this.m_huskyBarn,
            this.m_renderer,
        );
        this.m_aurora.update(dt, this.m_gas, this.m_map, this.m_camera, this.m_activePlayer, !this.m_gameOver);
        for (const aim of [this.m_iceWallAim, this.m_cannonAim]) {
            aim.update(
                dt,
                this.m_spectating || this.m_watch ? null : this.m_activePlayer,
                this.m_aimDir,
                this.m_aimLen,
                this.m_map,
                this.m_camera,
                this.m_renderer,
            );
        }
        this.m_projectileBarn.m_update(
            dt,
            this.m_particleBarn,
            this.m_audioManager,
            this.m_activePlayer,
            this.m_map,
            this.m_renderer,
            this.m_camera,
        );
        this.m_explosionBarn.m_update(
            dt,
            this.m_map,
            this.m_playerBarn,
            this.m_camera,
            this.m_particleBarn,
            this.m_audioManager,
            debug,
        );
        this.m_airdropBarn.m_update(
            dt,
            this.m_activePlayer,
            this.m_camera,
            this.m_map,
            this.m_particleBarn,
            this.m_renderer,
            this.m_audioManager,
        );
        this.m_planeBarn.m_update(
            dt,
            this.m_camera,
            this.m_activePlayer,
            this.m_map,
            this.m_renderer,
        );
        this.m_dropSleigh.update(
            dt,
            this.m_camera,
            this.m_map,
            this.m_activePlayer,
            this.m_playerBarn,
            this.m_particleBarn,
            this.m_audioManager,
            this.m_renderer,
        );
        this.m_iceDragon.update(
            dt,
            this.m_camera,
            this.m_map,
            this.m_activePlayer,
            this.m_particleBarn,
            this.m_frostBreath,
            this.m_renderer,
        );
        const dragon = this.m_iceDragon;
        // (once its fanfare is over: the same name twice would be one too many)
        if (dragon.flying && dragon.spine.length && dragon.age > 3.7) {
            this.m_bossBar.set("dragon", "ICE DRAGON", dragon.spine[0], dragon.healthT, 95);
        } else {
            this.m_bossBar.remove("dragon");
        }
        this.m_bossBar.update(dt, this.m_activePlayer);
        this.m_smokeBarn.m_update(
            dt,
            this.m_camera,
            this.m_activePlayer,
            this.m_map,
            this.m_renderer,
        );
        this.m_shotBarn.m_update(
            dt,
            this.m_activeId,
            this.m_playerBarn,
            this.m_particleBarn,
            this.m_audioManager,
        );
        this.m_particleBarn.m_update(dt, this.m_camera);
        this.m_deadBodyBarn.m_update(
            dt,
            this.m_playerBarn,
            this.m_activePlayer,
            this.m_map,
            this.m_camera,
            this.m_renderer,
        );
        this.m_decalBarn.m_update(dt, this.m_camera, this.m_renderer);
        this.m_auraPopups.update(dt);
        this.m_uiManager.m_update(
            dt,
            this.m_activePlayer,
            this.m_map,
            this.m_gas,
            this.m_playerBarn,
            this.m_camera,
            this.teamMode,
            this.m_map.factionMode,
        );
        this.m_ui2Manager.m_update(
            dt,
            this.m_activePlayer,
            this.m_spectating,
            this.m_playerBarn,
            this.m_lootBarn,
            this.m_vehicleBarn,
            this.m_huskyBarn,
            this.m_dropSleigh,
            this.m_map,
            this.m_inputBinds,
        );
        this.showFrozen(dt);
        this.m_speedometer.update(dt, this.m_activePlayer.vehicle);
        this.m_emoteBarn.m_update(
            dt,
            this.m_localId,
            this.m_activePlayer,
            this.teamMode,
            this.m_deadBodyBarn,
            this.m_map,
            this.m_renderer,
            this.m_input,
            this.m_inputBinds,
            this.m_spectating,
        );
        this.m_touch.m_update(
            dt,
            this.m_activePlayer,
            this.m_map,
            this.m_camera,
            this.m_renderer,
        );
        this.m_renderer.m_update(dt, this.m_camera, this.m_map, debug?.structures?.layerMasks);

        for (let i = 0; i < this.m_emoteBarn.newPings.length; i++) {
            const ping = this.m_emoteBarn.newPings[i];
            const msg = new net.EmoteMsg();
            msg.type = ping.type;
            msg.pos = ping.pos;
            msg.isPing = true;
            this.m_sendMessage(net.MsgType.Emote, msg, 128);
        }
        this.m_emoteBarn.newPings = [];
        for (let i = 0; i < this.m_emoteBarn.newEmotes.length; i++) {
            const emote = this.m_emoteBarn.newEmotes[i];
            const msg = new net.EmoteMsg();
            msg.type = emote.type;
            msg.pos = emote.pos;
            msg.isPing = false;
            this.m_sendMessage(net.MsgType.Emote, msg, 128);
        }
        this.m_emoteBarn.newEmotes = [];

        const now = Date.now();
        if (now > this.debugPingTime) {
            this.debugPingTime = now + 20000;
            function format(str: string, len: number) {
                return (" ".repeat(len) + str).slice(-len);
            }
            const pings = this.pings.sort((a, b) => {
                return a - b;
            });
            const pLen = pings.length;
            if (pLen > 0) {
                const med = pings[Math.floor(pLen * 0.5)];
                const p95 = pings[Math.floor(pLen * 0.95)];
                const max = pings[pLen - 1];
                console.log(
                    "Ping     min:",
                    format(pings[0].toFixed(2), 7),
                    "med:",
                    format(med.toFixed(2), 7),
                    "p95:",
                    format(p95.toFixed(2), 7),
                    "max:",
                    format(max.toFixed(2), 7),
                );
            }
            this.pings = [];

            const intervals = this.updateIntervals.sort((a, b) => {
                return a - b;
            });
            const inteLen = intervals.length;
            if (inteLen > 0) {
                const med = intervals[Math.floor(inteLen * 0.5)];
                const p95 = intervals[Math.floor(inteLen * 0.95)];
                const max = intervals[inteLen - 1];
                console.log(
                    "Interval min:",
                    format(intervals[0].toFixed(2), 7),
                    "med:",
                    format(med.toFixed(2), 7),
                    "p95:",
                    format(p95.toFixed(2), 7),
                    "max:",
                    format(max.toFixed(2), 7),
                );
            }
            this.updateIntervals = [];
        }

        this.m_render(dt, debug);
    }

    private frozenFor = 0;

    /** solid ice (server/src/game/cold.ts): how long it still holds you, in the ring that reloads show too */
    private showFrozen(dt: number) {
        const timer = this.m_uiManager.m_pieTimer;
        const net = this.m_activePlayer.m_netData;
        if (net.m_inIce && !net.m_dead && !this.m_uiManager.displayingStats) {
            this.frozenFor += dt;
            if (!timer.active) {
                timer.start(this.m_localization.translate("game-frozen"), this.frozenFor, FrostConfig.solid);
            }
        } else {
            if (this.frozenFor > 0) timer.stop();
            this.frozenFor = 0;
        }
    }

    m_render(dt: number, debug: DebugRendererOpts) {
        const grassColor = this.m_map.mapLoaded
            ? this.m_map.getMapDef().biome.colors.grass
            : 0x80af49;
        this.m_pixi.renderer.background.color = grassColor;
        // Module rendering
        this.m_vehicleBarn.m_render(this.m_camera, this.m_renderer, this.m_map, this.m_activePlayer);
        this.m_huskyBarn.m_render(this.m_camera, this.m_renderer, this.m_map, this.m_activePlayer);
        this.m_playerBarn.m_render(this.m_camera, debug);
        this.m_bulletBarn.m_render(this.m_camera);
        this.m_flareBarn.m_render(this.m_camera);
        this.m_decalBarn.m_render(this.m_camera, debug, this.m_activePlayer.layer);
        this.m_map.m_render(this.m_camera);
        this.m_gas.m_render(dt, this.m_camera, this.m_gameOver);
        this.m_uiManager.m_render(
            this.m_activePlayer.m_pos,
            this.m_gas,
            this.m_map,
            this.m_planeBarn,
        );
        this.m_dropSleigh.renderMap(this.m_uiManager, this.m_map);
        this.m_emoteBarn.m_render(this.m_camera);
        this.renderEsp();
        if (IS_DEV) {
            this.m_debugDisplay.clear();
            if (debug.enabled) {
                debugLines.m_render(this.m_camera, this.m_debugDisplay);
            }
            debugLines.flush();
        }
    }

    renderEsp() {
        const g = this.espGfx;
        g.clear();
        const me = this.m_activePlayer;
        if (!ownerMenu.key || !ownerMenu.esp || !me) return;

        const myTeam = this.m_playerBarn.getPlayerInfo(this.m_localId).teamId;
        const from = this.m_camera.m_pointToScreen(me.m_visualPos);
        const half = this.m_camera.m_pixels(1.5);
        const pool = this.m_playerBarn.playerPool.m_getPool();
        for (let i = 0; i < pool.length; i++) {
            const p = pool[i];
            if (!p.active || p === me || p.m_netData.m_dead) continue;
            if (this.m_playerBarn.getPlayerInfo(p.__id).teamId === myTeam) continue;
            const to = this.m_camera.m_pointToScreen(p.m_visualPos);
            // red on your floor, orange on the other floor (bunkers)
            const color = util.sameLayer(p.layer, me.layer) ? 0xff3b3b : 0xffa020;
            g.lineStyle(2, color, 0.85);
            g.moveTo(from.x, from.y);
            g.lineTo(to.x, to.y);
            g.drawRect(to.x - half, to.y - half, half * 2, half * 2);
        }
    }

    /** a burst of ice shards and snow where a player fell (on the snow maps) */
    shatter(playerId: number) {
        const player = this.m_playerBarn.getPlayerById(playerId);
        if (!player || v2.distance(player.m_pos, this.m_camera.m_pos) > 60) return;
        const pos = v2.copy(player.m_pos);
        for (let i = 0; i < 22; i++) {
            const dir = v2.randomUnit();
            this.m_particleBarn.addParticle(
                "iceShard",
                player.layer,
                v2.add(pos, v2.mul(dir, 0.4)),
                v2.mul(dir, util.random(8, 18)),
                1,
                Math.random() * Math.PI * 2,
            );
        }
        for (let i = 0; i < 5; i++) {
            this.m_particleBarn.addParticle("snowPuff", player.layer, pos, v2.mul(v2.randomUnit(), util.random(2, 5)));
        }
        this.m_audioManager.playSound("ice_shatter_01", {
            channel: "sfx",
            soundPos: pos,
            layer: player.layer,
            fallOff: 1,
        });
    }

    updateAmbience() {
        const playerPos = this.m_activePlayer.m_pos;
        let wavesWeight = 0;
        let riverWeight = 0;
        let windWeight = 1;
        if (this.m_map.isInOcean(playerPos)) {
            wavesWeight = 1;
            riverWeight = 0;
            windWeight = 0;
        } else {
            const dist = this.m_map.distanceToShore(playerPos);
            wavesWeight = math.delerp(dist, 50, 0);
            riverWeight = 0;
            for (let i = 0; i < this.m_map.terrain!.rivers.length; i++) {
                const river = this.m_map.terrain!.rivers[i];
                const closestPointT = river.spline.getClosestTtoPoint(playerPos);
                const closestPoint = river.spline.getPos(closestPointT);
                const distanceToRiver = v2.length(v2.sub(closestPoint, playerPos));
                const riverWidth = river.waterWidth + 2;
                const normalizedDistance = math.delerp(
                    distanceToRiver,
                    30 + riverWidth,
                    riverWidth,
                );
                const riverStrength = math.clamp(river.waterWidth / 8, 0.25, 1);
                riverWeight = math.max(normalizedDistance * riverStrength, riverWeight);
            }
            if (this.m_activePlayer.layer == 1) {
                riverWeight = 0;
            }
            windWeight = 1;
        }
        this.m_ambience.getTrack("wind").weight = windWeight;
        this.m_ambience.getTrack("river").weight = riverWeight;
        this.m_ambience.getTrack("waves").weight = wavesWeight;
    }

    resize() {
        this.m_camera.m_screenWidth = device.screenWidth;
        this.m_camera.m_screenHeight = device.screenHeight;
        this.m_map.resize(this.m_pixi.renderer, this.m_canvasMode);
        this.m_gas.resize();
        this.m_uiManager.resize(this.m_map, this.m_camera);
        this.m_touch.resize();
        this.m_renderer.resize(this.m_map, this.m_camera);
        this.cinematic?.resize(device.screenWidth, device.screenHeight);
        this.m_chillScreen?.resize(device.screenWidth, device.screenHeight);
    }

    m_processGameUpdate(msg: net.UpdateMsg) {
        // Latency determination
        // calculate this before the rest of this function
        // so client-side lag caused by the rest of the code wont count
        // on the server latency and update interval measurements
        const now = Date.now();
        this.m_updateRecvCount++;
        if (msg.ack == this.seq && this.seqInFlight) {
            this.seqInFlight = false;
            const ping = now - this.seqSendTime;
            this.debugHUD.pingGraph.addEntry(ping);
            this.pings.push(ping);
        }
        if (this.lastUpdateTime > 0) {
            const interval = now - this.lastUpdateTime;
            this.m_camera.m_interpInterval = interval / 1000;
            this.debugHUD.updateIntervalGraph.addEntry(interval);
            this.updateIntervals.push(interval);
        }
        this.lastUpdateTime = now;

        const ctx: Ctx = {
            audioManager: this.m_audioManager,
            renderer: this.m_renderer,
            particleBarn: this.m_particleBarn,
            map: this.m_map,
            smokeBarn: this.m_smokeBarn,
            decalBarn: this.m_decalBarn,
            airdropBarn: this.m_airdropBarn,
        };
        // Update active playerId
        if (msg.activePlayerIdDirty) {
            this.m_activeId = msg.activePlayerId;
        }
        // Update player infos
        for (let i = 0; i < msg.playerInfos.length; i++) {
            this.m_playerBarn.setPlayerInfo(msg.playerInfos[i]);
        }
        // Delete player infos
        for (let i = 0; i < msg.deletedPlayerIds.length; i++) {
            const playerId = msg.deletedPlayerIds[i];
            this.m_playerBarn.deletePlayerInfo(playerId);
        }
        if (msg.playerInfos.length > 0 || msg.deletedPlayerIds.length > 0) {
            this.m_playerBarn.recomputeTeamData();
        }
        // Update player status
        if (msg.playerStatusDirty) {
            const teamId = this.m_playerBarn.getPlayerInfo(this.m_activeId).teamId;
            this.m_playerBarn.updatePlayerStatus(
                teamId,
                msg.playerStatus,
                this.m_map.factionMode,
            );
        }

        // Update group status
        if (msg.groupStatusDirty) {
            const groupId = this.m_playerBarn.getPlayerInfo(this.m_activeId).groupId;
            this.m_playerBarn.updateGroupStatus(groupId, msg.groupStatus);
        }

        // Delete objects
        for (let i = 0; i < msg.delObjIds.length; i++) {
            this.m_objectCreator.m_deleteObj(msg.delObjIds[i]);
        }

        // Update full objects
        for (let i = 0; i < msg.fullObjects.length; i++) {
            const obj = msg.fullObjects[i];
            this.m_objectCreator.m_updateObjFull(obj.__type, obj.__id, obj, ctx);
        }

        // Update partial objects
        for (let i = 0; i < msg.partObjects.length; i++) {
            const obj = msg.partObjects[i];

            const clientType = this.m_objectCreator.m_getObjById(obj.__id)?.__type ?? 0;
            if (obj.__type !== clientType) {
                const errString = `updateObjPart: type mismatch, received ${obj.__type}, client has ${clientType};`;
                errorLogManager.logError(errString, {
                    id: obj.__id,
                    ids: Object.keys(this.m_objectCreator.m_idToObj),
                    msg,
                });
                console.error(errString);
                continue;
            }

            this.m_objectCreator.m_updateObjPart(obj.__id, obj, ctx);
        }
        this.m_spectating = this.m_activeId != this.m_localId;
        this.m_activePlayer = this.m_playerBarn.getPlayerById(this.m_activeId)!;
        this.m_activePlayer.m_setLocalData(msg.activePlayerData);
        if (msg.activePlayerData.weapsDirty) {
            this.m_uiManager.weapsDirty = true;
        }
        if (this.m_spectating) {
            this.m_uiManager.setSpectateTarget(
                this.m_activeId,
                this.m_localId,
                this.teamMode,
                this.m_playerBarn,
            );
            this.m_touch.hideAll();
        }
        this.m_activePlayer.layer = this.m_activePlayer.m_netData.m_layer;
        this.m_renderer.setActiveLayer(this.m_activePlayer.layer);
        this.m_audioManager.activeLayer = this.m_activePlayer.layer;
        const underground = this.m_activePlayer.isUnderground(this.m_map);
        this.m_renderer.setUnderground(underground);
        this.m_audioManager.underground = underground;

        // Gas data
        if (msg.gasDirty) {
            this.m_gas.setFullState(msg.gasT, msg.gasData, this.m_uiManager);
        }
        if (msg.gasTDirty) {
            this.m_gas.setProgress(msg.gasT);
        }

        // Create bullets
        for (let i = 0; i < msg.bullets.length; i++) {
            const b = msg.bullets[i];
            if (this.m_frostBreath.take(b)) continue;
            createBullet(
                b,
                this.m_bulletBarn,
                this.m_flareBarn,
                this.m_playerBarn,
                this.m_renderer,
            );
            if (b.shotFx) {
                this.m_shotBarn.addShot(b);
            }
        }
        // Create explosions
        for (let i = 0; i < msg.explosions.length; i++) {
            const e = msg.explosions[i];
            this.m_explosionBarn.addExplosion(e.type, e.pos, e.layer);
        }

        // Create emotes and pings
        for (let i = 0; i < msg.emotes.length; i++) {
            const e = msg.emotes[i];
            if (e.isPing) {
                this.m_emoteBarn.addPing(e, this.m_map.factionMode);
            } else {
                this.m_emoteBarn.addEmote(e);
            }
        }

        // Update planes
        this.m_planeBarn.updatePlanes(msg.planes, this.m_map);

        // Create airstrike zones
        for (let x = 0; x < msg.airstrikeZones.length; x++) {
            this.m_planeBarn.createAirstrikeZone(msg.airstrikeZones[x]);
        }

        // Update map indicators
        this.m_uiManager.updateMapIndicators(msg.mapIndicators);

        // Update kill leader
        if (msg.killLeaderDirty) {
            const leaderNameText = helpers.htmlEscape(
                this.m_playerBarn.getPlayerName(msg.killLeaderId, this.m_activeId, true),
            );
            this.m_uiManager.updateKillLeader(
                msg.killLeaderId,
                leaderNameText,
                msg.killLeaderKills,
                this.m_map.getMapDef().gameMode,
            );
            this.m_matchEvents.killLeader(msg.killLeaderId, msg.killLeaderKills, this.m_activeId);
        }
    }

    // Socket functions
    m_onMsg(type: net.MsgType, stream: net.BitStream) {
        switch (type) {
            case net.MsgType.Joined: {
                const msg = new net.JoinedMsg();
                msg.deserialize(stream);
                this.onJoin();
                ownerMenu.onJoin(!!this.m_watch);
                this.teamMode = msg.teamMode;
                this.m_localId = msg.playerId;
                this.m_validateAlpha = true;
                this.m_emoteBarn.updateEmoteWheel(msg.emotes);
                if (!msg.started) {
                    this.m_uiManager.setWaitingForPlayers(true);
                }
                this.m_uiManager.removeAds();
                if (this.victoryMusic) {
                    this.victoryMusic.stop();
                    this.victoryMusic = null;
                }
                // Play a sound if the user in another windows or tab
                if (!document.hasFocus()) {
                    this.m_audioManager.playSound("notification_start_01", {
                        channel: "ui",
                    });
                }
                if (IS_DEV) {
                    if (this.editor.enabled) {
                        this.editor.sendMsg = true;
                    }
                }

                SDK.gamePlayStart();
                break;
            }
            case net.MsgType.Map: {
                const msg = new net.MapMsg();
                msg.deserialize(stream);
                this.m_map.loadMap(
                    msg,
                    this.m_camera,
                    this.m_canvasMode,
                    this.m_particleBarn,
                );

                this.m_ambience.setMap(this.m_map.mapName, this.m_audioManager);
                this.m_resourceManager.loadMapAssets(this.m_map.mapName);
                ownerMenu.onMap(this.m_map.mapName);
                this.m_map.renderMap(this.m_pixi.renderer, this.m_canvasMode);
                this.m_renderer.resize(this.m_map, this.m_camera);
                this.m_bulletBarn.onMapLoad(this.m_map);
                this.m_particleBarn.onMapLoad(this.m_map);
                this.m_uiManager.onMapLoad(this.m_map, this.m_camera);
                this.m_ui2Manager.starfall = !!this.m_map.getMapDef().biome.particles.camera?.includes("snow");
                this.cinematic.setEnabled(!!this.m_map.getMapDef().biome.cinematic);
                const frostVignette = document.getElementById("frost-vignette");
                if (frostVignette) {
                    const frost = perfMode.enabled ? 0 : this.m_map.getMapDef().biome.frostVignette ?? 0;
                    frostVignette.style.display = frost > 0 ? "block" : "none";
                    frostVignette.style.opacity = String(frost);
                }
                if (this.m_map.perkMode && this.m_localId) {
                    const player = this.m_activePlayer as Player | undefined;
                    if (!player?.m_netData.m_role) {
                        const role = this.m_config.get("perkModeRole")!;
                        this.m_uiManager.setRoleMenuOptions(
                            role,
                            this.m_map.getMapDef().gameMode.perkModeRoles!,
                        );
                        this.m_uiManager.setRoleMenuActive(true);
                    }
                } else {
                    this.m_uiManager.setRoleMenuActive(false);
                }

                if (IS_DEV) {
                    this.editor.toolParams.mapSeed = msg.seed;
                    this.editor.pane.refresh();
                }
                break;
            }
            case net.MsgType.Update: {
                const msg = new net.UpdateMsg();
                msg.deserialize(stream, this.m_objectCreator);
                this.m_playing = true;
                this.m_processGameUpdate(msg);
                break;
            }
            case net.MsgType.Watch: {
                const msg = new net.WatchMsg();
                msg.deserialize(stream);
                this.m_watch?.receive(msg, this.m_playerBarn);
                // (the connection closes a few seconds later: nothing went wrong)
                if (msg.winnerId) this.m_gameOver = true;
                break;
            }
            case net.MsgType.Sleigh: {
                const msg = new net.SleighMsg();
                msg.deserialize(stream);
                this.m_dropSleigh.receive(msg);
                break;
            }
            case net.MsgType.Dragon: {
                const msg = new net.DragonMsg();
                msg.deserialize(stream);
                this.m_iceDragon.receive(
                    msg,
                    this.m_activePlayer ?? null,
                    (id) => this.m_playerBarn.getPlayerName(id, this.m_activeId, false),
                );
                break;
            }
            case net.MsgType.Boss: {
                const msg = new net.BossMsg();
                msg.deserialize(stream);
                this.m_bossBar.set(msg.type, msg.type.replace(/_/g, " ").toUpperCase(), msg.pos, msg.healthT, 48);
                if (msg.healthT <= 0) this.m_bossBar.remove(msg.type);
                break;
            }
            case net.MsgType.Replay: {
                const msg = new net.ReplayMsg();
                msg.deserialize(stream);
                this.m_replay.receive(msg);
                break;
            }
            case net.MsgType.Kill: {
                const msg = new net.KillMsg();
                msg.deserialize(stream);
                if (msg.killed && msg.killCreditId) this.m_watch?.countKill(msg.killCreditId, msg.killerKills);
                const sourceType = msg.itemSourceType || msg.mapSourceType;
                const activeTeamId = this.m_playerBarn.getPlayerInfo(
                    this.m_activeId,
                ).teamId;
                const useKillerInfoInFeed = (msg.downed && !msg.killed)
                    || msg.damageType == GameConfig.DamageType.Gas
                    || msg.damageType == GameConfig.DamageType.Bleeding
                    || msg.damageType == GameConfig.DamageType.Airdrop;
                const targetInfo = this.m_playerBarn.getPlayerInfo(msg.targetId);
                const killerInfo = this.m_playerBarn.getPlayerInfo(msg.killCreditId);
                const killfeedKillerInfo = useKillerInfoInFeed
                    ? killerInfo
                    : this.m_playerBarn.getPlayerInfo(msg.killerId);
                let targetName = this.m_playerBarn.getPlayerName(
                    targetInfo.playerId,
                    this.m_activeId,
                    true,
                );
                let killerName = this.m_playerBarn.getPlayerName(
                    killerInfo.playerId,
                    this.m_activeId,
                    true,
                );
                let killfeedKillerName = this.m_playerBarn.getPlayerName(
                    killfeedKillerInfo.playerId,
                    this.m_activeId,
                    true,
                );
                targetName = helpers.htmlEscape(targetName);
                killerName = helpers.htmlEscape(killerName);
                killfeedKillerName = helpers.htmlEscape(killfeedKillerName);
                // on the snow maps a player shatters into ice where they fall
                if (
                    msg.killed && !perfMode.enabled && this.m_map.getMapDef().biome.particles.camera?.includes("snow")
                ) {
                    this.shatter(msg.targetId);
                }
                // the match's first kill by a player: FIRST BLOOD for everyone
                if (
                    msg.killed && msg.killCreditId != msg.targetId && msg.damageType == GameConfig.DamageType.Player
                ) {
                    this.m_matchEvents.kill(
                        this.m_playerBarn.getPlayerName(killerInfo.playerId, this.m_activeId, false),
                        msg.killCreditId == this.m_activeId,
                    );
                }
                // Display the kill / downed notification for the active player
                if (msg.killCreditId == this.m_activeId) {
                    const completeKill = msg.killerId == this.m_activeId;
                    const suicide = msg.killCreditId == msg.targetId;
                    const killText = this.m_ui2Manager.getKillText(
                        killerName,
                        targetName,
                        completeKill,
                        msg.downed,
                        msg.killed,
                        suicide,
                        sourceType,
                        msg.damageType,
                        this.m_spectating,
                    );
                    const killCountText = msg.killed && !suicide
                        ? this.m_ui2Manager.getKillCountText(msg.killerKills)
                        : "";
                    this.m_ui2Manager.displayKillMessage(killText, killCountText);
                    if (!suicide) {
                        if (msg.killed) {
                            this.m_hitMarkers.kill();
                            this.m_killStreak.kill();
                        } else if (msg.downed) this.m_hitMarkers.down();
                    }
                } else if (msg.targetId == this.m_activeId && msg.downed && !msg.killed) {
                    const downedText = this.m_ui2Manager.getDownedText(
                        killerName,
                        targetName,
                        sourceType,
                        msg.damageType,
                        this.m_spectating,
                    );
                    this.m_ui2Manager.displayKillMessage(downedText, "");
                }

                // Update local kill counter
                if (msg.killCreditId == this.m_localId && msg.killed) {
                    this.m_uiManager.setLocalKills(msg.killerKills);
                }

                // Add killfeed entry for this kill
                const killText = this.m_ui2Manager.getKillFeedText(
                    targetName,
                    killfeedKillerInfo.teamId ? killfeedKillerName : "",
                    sourceType,
                    msg.damageType,
                    msg.downed && !msg.killed,
                );
                const killColor = this.m_ui2Manager.getKillFeedColor(
                    activeTeamId,
                    targetInfo.teamId,
                    killerInfo.teamId,
                    this.m_map.factionMode,
                );
                this.m_ui2Manager.addKillFeedMessage(killText, killColor);
                if (msg.killed) {
                    this.m_playerBarn.addDeathEffect(
                        msg.targetId,
                        msg.killerId,
                        this.m_audioManager,
                        this.m_particleBarn,
                    );
                }

                // Bullets often don't play hit sounds on the frame that a player dies
                if (msg.damageType == GameConfig.DamageType.Player) {
                    this.m_bulletBarn.createBulletHit(
                        this.m_playerBarn,
                        msg.targetId,
                        this.m_audioManager,
                    );
                }

                break;
            }
            case net.MsgType.RoleAnnouncement: {
                const msg = new net.RoleAnnouncementMsg();
                msg.deserialize(stream);
                const roleDef = GameObjectDefs.typeToDef(msg.role, "role");
                const playerInfo = this.m_playerBarn.getPlayerInfo(msg.playerId);
                // Prismfall's boss waking, and falling (server/src/game/frostGolem.ts)
                if (msg.role === "frost_golem") {
                    if (msg.assigned) {
                        this.m_announcer.show({
                            text: "FROST GOLEM",
                            from: "#effcff",
                            to: "#58c6ff",
                            sub: "IT HAS WOKEN. BRING IT DOWN FOR LEGENDARY LOOT",
                            big: true,
                            duration: 3.6,
                            priority: 3,
                        });
                        this.m_audioManager.playSound("golem_roar_01", { channel: "sfx", volumeScale: 0.9 });
                    } else if (msg.killed) {
                        this.m_announcer.show({
                            text: "THE GOLEM HAS FALLEN",
                            from: "#effcff",
                            to: "#58c6ff",
                            sub: "ITS LOOT LIES WHERE IT FELL",
                            duration: 3.2,
                            priority: 3,
                        });
                    }
                }
                const nameText = helpers.htmlEscape(
                    this.m_playerBarn.getPlayerName(msg.playerId, this.m_activeId, true),
                );
                if (msg.assigned) {
                    if (roleDef.sound?.assign) {
                        if (
                            msg.role == "kill_leader"
                            && this.m_map.getMapDef().gameMode.spookyKillSounds
                        ) {
                            // Halloween map has special logic for the kill leader sounds
                            this.m_audioManager.playGroup("kill_leader_assigned", {
                                channel: "ui",
                            });
                        } else if (
                            // The intent here is to not play the role-specific assignment sounds in perkMode unless you're the player selecting a role.
                            msg.role == "kill_leader"
                            || !this.m_map.perkMode
                            || this.m_localId == msg.playerId
                        ) {
                            this.m_audioManager.playSound(roleDef.sound.assign, {
                                channel: "ui",
                            });
                        }
                    }
                    if (this.m_map.perkMode && this.m_localId == msg.playerId) {
                        this.m_uiManager.setRoleMenuActive(false);
                    }
                    if (roleDef.killFeed?.assign) {
                        // In addition to playing a sound, display a notification on the killfeed
                        const killText = this.m_ui2Manager.getRoleAssignedKillFeedText(
                            msg.role,
                            playerInfo.teamId,
                            nameText,
                        );
                        const killColor = this.m_ui2Manager.getRoleKillFeedColor(
                            msg.role,
                            playerInfo.teamId,
                            this.m_playerBarn,
                        );
                        this.m_ui2Manager.addKillFeedMessage(killText, killColor);
                    }
                    // Show an announcement if you've been assigned a role
                    if (roleDef.announce && this.m_localId == msg.playerId) {
                        const assignText = this.m_ui2Manager.getRoleAnnouncementText(
                            msg.role,
                            playerInfo.teamId,
                        );
                        this.m_uiManager.displayAnnouncement(assignText.toUpperCase());
                    }
                } else if (msg.killed) {
                    if (roleDef.killFeed?.dead) {
                        let killerName = helpers.htmlEscape(
                            this.m_playerBarn.getPlayerName(
                                msg.killerId,
                                this.m_activeId,
                                true,
                            ),
                        );

                        if (msg.playerId == msg.killerId) {
                            killerName = "";
                        }
                        const killText = this.m_ui2Manager.getRoleKilledKillFeedText(
                            msg.role,
                            playerInfo.teamId,
                            killerName,
                        );
                        const killColor = this.m_ui2Manager.getRoleKillFeedColor(
                            msg.role,
                            playerInfo.teamId,
                            this.m_playerBarn,
                        );
                        this.m_ui2Manager.addKillFeedMessage(killText, killColor);
                    }
                    if (roleDef.sound?.dead) {
                        if (this.m_map.getMapDef().gameMode.spookyKillSounds) {
                            this.m_audioManager.playGroup("kill_leader_dead", {
                                channel: "ui",
                            });
                        } else {
                            this.m_audioManager.playSound(roleDef.sound.dead, {
                                channel: "ui",
                            });
                        }
                    }
                }
                break;
            }
            case net.MsgType.Aura: {
                const msg = new net.AuraMsg();
                msg.deserialize(stream);
                this.m_auraPopups.add(msg.event, msg.total);
                break;
            }
            case net.MsgType.Rewards: {
                const msg = new net.RewardsMsg();
                msg.deserialize(stream);
                wallet.matchPaid(msg);
                this.m_uiManager.placeRewards();
                break;
            }
            case net.MsgType.PlayerStats: {
                const msg = new net.PlayerStatsMsg();
                msg.deserialize(stream);
                this.m_uiManager.setLocalStats(msg.playerStats);
                this.m_uiManager.showTeamAd(msg.playerStats, this.m_ui2Manager);
                break;
            }
            case net.MsgType.Stats: {
                stream.readString();
                break;
            }
            case net.MsgType.GameOver: {
                const msg = new net.GameOverMsg();
                msg.deserialize(stream);
                // whoever is on screen died or won: watch mode has its own way of telling
                if (this.m_watch) break;
                this.m_gameOver = msg.gameOver;
                const localTeamId = this.m_playerBarn.getPlayerInfo(
                    this.m_localId,
                ).teamId;

                // Set local stats based on final results.
                // This is necessary because the last person on a team to die
                // will not receive a PlayerStats message, they will only receive
                // the GameOver message.
                for (let j = 0; j < msg.playerStats.length; j++) {
                    const stats = msg.playerStats[j];
                    if (stats.playerId == this.m_localId) {
                        this.m_uiManager.setLocalStats(stats);
                        break;
                    }
                }
                this.m_uiManager.showStats(
                    msg.playerStats,
                    msg.teamId,
                    msg.teamRank,
                    msg.winningTeamId,
                    msg.gameOver,
                    localTeamId,
                    this.teamMode,
                    this.m_spectating,
                    this.m_playerBarn,
                    this.m_audioManager,
                    this.m_map,
                    this.m_ui2Manager,
                );
                if (this.m_uiManager.displayingStats) {
                    // next to the results, once they show
                    this.openReplay({
                        me: this.m_localId,
                        mates: Object.values(this.m_playerBarn.playerInfo)
                            .filter((p) => p.teamId === localTeamId && p.playerId !== this.m_localId)
                            .map((p) => p.playerId),
                        delay: localTeamId == msg.winningTeamId ? RESULTS_DELAY.victory : RESULTS_DELAY.defeat,
                        place: msg.playerStats.length < 3 ? "aside" : "button",
                    });
                }
                if (localTeamId == msg.winningTeamId) {
                    this.m_matchEvents.victory(this.teamMode > 1, !this.playVictoryMusic());
                    this.victoryCamTime = 0;
                } else if (this.m_uiManager.displayingStats) {
                    this.m_soundtrack.end(false);
                }
                this.m_touch.hideAll();
                break;
            }
            case net.MsgType.Pickup: {
                const msg = new net.PickupMsg();
                msg.deserialize(stream);
                if (msg.type == net.PickupMsgType.Success && msg.item) {
                    this.m_activePlayer.playItemPickupSound(
                        msg.item,
                        this.m_audioManager,
                    );
                    const itemDef = GameObjectDefs.typeToDefSafe(msg.item);
                    if (itemDef && itemDef.type == "xp") {
                        this.m_ui2Manager.addRareLootMessage(msg.item, true);
                    }
                } else {
                    this.m_ui2Manager.displayPickupMessage(msg.type);
                }
                break;
            }
            case net.MsgType.UpdatePass: {
                new net.UpdatePassMsg().deserialize(stream);
                this.m_updatePass = true;
                this.m_updatePassDelay = 0;
                break;
            }
            case net.MsgType.AliveCounts: {
                const msg = new net.AliveCountsMsg();
                msg.deserialize(stream);
                if (msg.teamAliveCounts.length == 1) {
                    this.m_uiManager.updatePlayersAlive(msg.teamAliveCounts[0]);
                    this.m_matchEvents.alive(
                        msg.teamAliveCounts[0],
                        !this.m_spectating && !!this.m_activePlayer && !this.m_activePlayer.m_netData.m_dead,
                    );
                } else if (msg.teamAliveCounts.length >= 2) {
                    this.m_uiManager.updatePlayersAliveRed(msg.teamAliveCounts[0]);
                    this.m_uiManager.updatePlayersAliveBlue(msg.teamAliveCounts[1]);
                }
                break;
            }
        }
    }

    m_sendMessage(type: net.MsgType, data: net.Msg, maxLen?: number) {
        const bufSz = maxLen || 128;
        const msgStream = new net.MsgStream(new ArrayBuffer(bufSz));
        msgStream.serializeMsg(type, data);
        this.m_sendMessageImpl(msgStream);
    }

    m_sendMessageImpl(msgStream: net.MsgStream) {
        // Separate function call so sendMessage can be optimized;
        // v8 won't optimize functions containing a try/catch
        if (this.m_connection && this.m_connection.state == ConnectionState.Open) {
            try {
                this.m_connection.send(msgStream.getBuffer());
            } catch (e) {
                console.error("sendMessageException", e);
                this.m_connection.close();
            }
        }
    }
}
