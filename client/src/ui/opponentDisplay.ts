import * as PIXI from "pixi.js-legacy";

import type { OutfitDef } from "../../../shared/defs/gameObjects/outfitDefs.ts";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { type Action, type Anim, GameConfig } from "../../../shared/gameConfig.ts";
import type { MapMsg } from "../../../shared/net/mapMsg.ts";
import { type ObjectData, ObjectType } from "../../../shared/net/objectSerializeFns.ts";
import { collider } from "../../../shared/utils/collider.ts";
import { type Loadout, loadout as loadouts } from "../../../shared/utils/loadout.ts";
import { math } from "../../../shared/utils/math.ts";
import { DropState } from "../../../shared/utils/sleighDrop.ts";
import { v2 } from "../../../shared/utils/v2.ts";
import type { Account } from "../account.ts";
import type { AudioManager } from "../audioManager.ts";
import { Camera } from "../camera.ts";
import type { ConfigManager, DebugRendererOpts } from "../config.ts";
import { debugLines } from "../debug/debugLines.ts";
import { device } from "../device.ts";
import type { Game } from "../game.ts";
import type { InputBinds } from "../inputBinds.ts";
import { LobbyStage, type Place } from "../lobby/stage.ts";
import { Map } from "../map.ts";
import { DecalBarn } from "../objects/decal.ts";
import { Creator } from "../objects/objectPool.ts";
import { ParticleBarn } from "../objects/particles.ts";
import { type Player, PlayerBarn } from "../objects/player.ts";
import { SmokeBarn } from "../objects/smoke.ts";
import { PORTRAIT } from "../people/person.ts";
import { tipped } from "../people/pose.ts";
import { perfMode } from "../perfMode.ts";
import { Renderer } from "../renderer.ts";
import { DUSK, LoadoutScene } from "./loadoutScene.ts";
import { RarityColors } from "./rarity.ts";
import type { UiManager2 } from "./ui2.ts";

/** the middle of the rug */
const HOME = v2.create(50, 50);
/** the character looks at you, a little to the side */
const FRONT = -Math.PI * 0.44;

export class LoadoutDisplay {
    active = false;
    initialized = false;

    canvasMode!: boolean;
    camera!: Camera;
    renderer!: Renderer;
    particleBarn!: ParticleBarn;
    decalBarn!: DecalBarn;
    map!: Map;
    playerBarn!: PlayerBarn;
    smokeBarn!: SmokeBarn;
    objectCreator!: Creator;
    debugDisplay!: PIXI.Graphics;
    /** the clearing at night, on the start screen and here (holiday theme) */
    stage: LobbyStage | null = null;
    /** the winter camp from above, for browsers that cannot draw people in 3D */
    scene: LoadoutScene | null = null;

    loadout!: Loadout;
    view!: string;
    viewOld!: string;
    cameraOffset = v2.create(0, 0);
    q = 1;
    debugZoom = 1;
    useDebugZoom = false;

    outfitOld!: string;
    meleeOld!: string;

    animIdleTicker!: number;
    animSeq!: number;
    actionSeq!: number;

    activeId = 98;
    activePlayer!: Player;
    /** which way the character looks, in radians: dragging turns it */
    private heading = FRONT;
    private spin = 0;
    private untouched = 0;

    constructor(
        public pixi: PIXI.Application,
        public audioManager: AudioManager,
        public config: ConfigManager,
        public inputBinds: InputBinds,
        public account: Account,
    ) {}

    init() {
        this.canvasMode = this.pixi.renderer.type == PIXI.RENDERER_TYPE.CANVAS;
        this.camera = new Camera();
        this.renderer = new Renderer(this as unknown as Game, this.canvasMode);
        this.particleBarn = new ParticleBarn(this.renderer);
        this.decalBarn = new DecalBarn();
        this.map = new Map(this.decalBarn);
        this.playerBarn = new PlayerBarn();
        this.smokeBarn = new SmokeBarn();

        // Register types
        const TypeToPool = {
            [ObjectType.Player]: this.playerBarn.playerPool,
            [ObjectType.Obstacle]: this.map.m_obstaclePool,
            [ObjectType.Building]: this.map.m_buildingPool,
            [ObjectType.Structure]: this.map.m_structurePool,
            [ObjectType.Decal]: this.decalBarn.decalPool,
            [ObjectType.Smoke]: this.smokeBarn.m_smokePool,
        };

        this.objectCreator = new Creator();
        for (const type in TypeToPool) {
            if (TypeToPool.hasOwnProperty(type)) {
                this.objectCreator.m_registerType(
                    type,
                    TypeToPool[type as unknown as keyof typeof TypeToPool],
                );
            }
        }

        // Render ordering
        this.debugDisplay = new PIXI.Graphics();
        const holiday = document.body.classList.contains("theme-holiday");
        this.stage = holiday && LobbyStage.possible ? new LobbyStage(perfMode.enabled) : null;
        this.scene = holiday && !this.stage ? new LoadoutScene() : null;

        const pixiContainers = [
            this.stage?.scene.back ?? this.scene?.ground ?? this.map.display.ground,
            this.renderer.layers[0],
            this.renderer.ground,
            this.renderer.layers[1],
            this.renderer.layers[2],
            this.renderer.layers[3],
            this.stage?.scene.front ?? this.scene?.air,
            this.debugDisplay,
        ];
        for (let i = 0; i < pixiContainers.length; i++) {
            const container = pixiContainers[i];
            if (container) {
                container.interactiveChildren = false;
                this.pixi.stage.addChild(container);
            }
        }

        this.loadout = loadouts.defaultLoadout();
        this.setLoadout(this.loadout);
        this.view = "outfit";
        this.viewOld = this.view;

        this.outfitOld = this.loadout.outfit;
        this.meleeOld = this.loadout.melee;

        this.map.loadMap(
            {
                grassInset: 18,
                groundPatches: [],
                height: 720,
                mapName: "main",
                objects: [],
                places: [],
                rivers: [],
                seed: 218051654,
                shoreInset: 48,
                width: 720,
                serialize() {},
                deserialize() {},
            } satisfies MapMsg,
            this.camera,
            this.canvasMode,
            this.particleBarn,
        );

        this.activePlayer = this.playerBarn.getPlayerById(this.activeId)!;
        this.activePlayer.m_setLocalData({
            boost: 100,
            boostDirty: true,
            actionDirty: false,
            action: {
                time: 0,
                duration: 0,
                targetId: 0,
            },
            health: 100,
            healthDirty: true,
            inventoryDirty: false,
            spectatorCountDirty: false,
            spectatorCount: 0,
            zoomDirty: false,
            zoom: 0,
            scope: "1xscope",
            inventory: {},
            weapsDirty: true,
            curWeapIdx: 2,
            weapons: [
                {
                    type: "",
                    ammo: 0,
                },
                {
                    type: "",
                    ammo: 0,
                },
                {
                    type: "bayonet_rugged",
                    ammo: 0,
                },
                {
                    type: "",
                    ammo: 0,
                },
            ],
        });

        this.activePlayer.layer = this.activePlayer.m_netData.m_layer;
        this.activePlayer.isLoadoutAvatar = true;
        this.activePlayer.alwaysShaded = !!this.scene;
        this.activePlayer.person.avatar = this.stage?.avatar;
        this.renderer.setActiveLayer(this.activePlayer.layer);
        this.audioManager.activeLayer = this.activePlayer.layer;

        // Idle anim ticker
        this.animIdleTicker = 3;
        this.animSeq = 0;
        this.actionSeq = 0;

        this.hide();
        this.account.addEventListener("loadout", (loadout) => {
            this.setLoadout(loadout, true);
        });

        // @NOTE: Necessary because the account could have already loaded
        this.setLoadout(this.account.loadout, true);

        this.initialized = true;

        this.resize();
    }

    free() {
        if (this.initialized) {
            this.scene?.free();
            this.scene = null;
            this.stage?.free();
            this.stage = null;
            this.map.m_free();
            this.particleBarn.m_free();
            this.renderer.m_free();
            while (this.pixi.stage.children.length > 0) {
                const e = this.pixi.stage.children[0];
                this.pixi.stage.removeChild(e);
                e.destroy({
                    children: true,
                });
            }
        }
        this.initialized = false;
    }

    setLoadout(loadout: Loadout, skipEffects?: boolean) {
        const meleeChanged = this.loadout.melee !== loadout.melee;
        this.loadout = loadouts.validate(loadout);
        this.updateCharDisplay({
            animType: meleeChanged ? GameConfig.Anim.None : this.activePlayer?.currentAnim(),
            animSeq: meleeChanged ? -1 : this.activePlayer?.anim.seq,
        });
        if (skipEffects) {
            this.outfitOld = this.loadout.outfit;
            this.meleeOld = this.loadout.melee;
        }
        if (this.activePlayer) {
            this.activePlayer.playActionStartSfx = true;
        }
        if (this.activePlayer?.currentAnim() === GameConfig.Anim.None) {
            // (time to get into it, for somebody who was only standing there)
            this.animIdleTicker = this.stage ? 0.35 : 0;
        }
        const outfit = GameObjectDefs.typeToDefSafe(this.loadout.outfit) as OutfitDef | undefined;
        const rarity = outfit?.rarity ?? 0;
        this.stage?.wear(rarity > 1 ? RarityColors[rarity] : undefined);
    }

    setView(view: string) {
        this.viewOld = this.view;
        this.view = view;
    }

    updateCharDisplay(
        options = {} as Partial<{
            animType: Anim;
            animSeq: number;
            actionSeq: number;
            actionType: Action;
            actionItem: string;
        }>,
    ) {
        const ctx = {
            audioManager: this.audioManager,
            renderer: this.renderer,
            particleBarn: this.particleBarn,
            map: this.map,
            smokeBarn: this.smokeBarn,
            decalBarn: this.decalBarn,
        };

        // HACK: clear the player particle emitter and reset the anim counter
        if (this.activePlayer?.useItemEmitters.length) {
            for (const emitter of this.activePlayer.useItemEmitters) {
                emitter.stop();
            }

            this.activePlayer.useItemEmitters = [];
        }

        const obj: ObjectData<ObjectType.Player> = {
            outfit: this.loadout.outfit,
            backpack: "backpack02",
            helmet: "",
            chest: "",
            activeWeapon: this.loadout.melee,
            layer: 0,
            dead: false,
            downed: false,
            animType: options.animType || 0,
            animSeq: options.animSeq || 0,
            actionSeq: options.actionSeq || 0,
            actionType: options.actionType || 0,
            actionItem: options.actionItem || "",
            wearingPan: false,
            healEffect: false,
            lastStandEffect: false,
            frozen: false,
            frozenOri: 0,
            frozenType: "",
            chill: 0,
            solid: false,
            iceSeq: 0,
            hasteType: 0,
            hasteSeq: 0,
            scale: 1,
            role: "",
            perks: [],
            dropState: DropState.None,
            dropSeat: 0,
            dropTime: 0,
            auraLevel: 0,
            pos: this.place(),
            dir: v2.create(Math.cos(this.heading), Math.sin(this.heading)),
        };

        this.objectCreator.m_updateObjFull(ObjectType.Player, 98, obj, ctx);

        this.playerBarn.setPlayerInfo({
            playerId: 98,
            teamId: 0,
            groupId: 0,
            name: "",
            loadout: {
                heal: this.loadout.heal,
                boost: this.loadout.boost,
                aura: this.loadout.aura,
            },
        });
    }

    /** where the character is: its feet stay in the middle of the rug however it turns */
    private place() {
        if (this.stage) return v2.copy(HOME);
        return v2.create(HOME.x, HOME.y - tipped(PORTRAIT, this.heading).up);
    }

    /** by a finger or the mouse: how far to the right, in pixels, and whether that was all */
    turn(dx: number, done = false) {
        if (done) {
            this.untouched = 0;
            return;
        }
        this.spin = 0;
        this.untouched = -Infinity;
        const by = (dx / device.screenHeight) * 9;
        this.heading += by;
        this.spin = by;
    }

    getCameraTargetZoom() {
        return (
            ((document.getElementById("modal-content-left")!.getBoundingClientRect()
                .height
                / this.camera.m_screenHeight)
                * 0.165
                * this.camera.m_screenHeight
                * 0.5)
            / this.camera.m_ppu
        );
    }

    getCameraLoadoutOffset() {
        const zoomPrev = this.camera.m_zoom;

        const targetZoom = this.getCameraTargetZoom();
        this.camera.m_zoom = targetZoom;

        const modal = document.getElementById("modal-content-left")!;
        const modalBound = modal.getBoundingClientRect();
        const modalAabb = collider.createAabb(
            this.camera.m_screenToPoint(
                v2.create(modalBound.left, modalBound.top + modalBound.height),
            ),
            this.camera.m_screenToPoint(
                v2.create(modalBound.left + modalBound.width, modalBound.top),
            ),
        );
        const modalExt = v2.mul(v2.sub(modalAabb.max, modalAabb.min), 0.5);
        const modalPos = v2.add(modalAabb.min, modalExt);

        const screenAabb = collider.createAabb(
            this.camera.m_screenToPoint(v2.create(0, this.camera.m_screenHeight)),
            this.camera.m_screenToPoint(v2.create(this.camera.m_screenWidth, 0)),
        );

        const screenExt = v2.mul(v2.sub(screenAabb.max, screenAabb.min), 0.5);
        const screenPos = v2.add(screenAabb.min, screenExt);
        const modalOffset = v2.sub(modalPos, screenPos);
        const viewWidth = screenExt.x - modalOffset.x - modalExt.x;
        const below = modalAabb.min.y - screenAabb.min.y;
        if (viewWidth < 4 && below > 4) {
            // phones held upright: no room beside the window, so the character stands below it
            this.camera.m_zoom = zoomPrev;
            return v2.create(0, screenAabb.min.y + below * 0.5 - screenPos.y);
        }
        const offsetX = math.clamp(viewWidth * 0.5, 2.5, 6);
        const offsetY = 0.33;
        const offset = v2.create(
            modalOffset.x + modalExt.x + offsetX,
            modalOffset.y + offsetY,
        );
        this.camera.m_zoom = zoomPrev;
        return offset;
    }

    show(place: Place = "loadout") {
        if (this.stage) this.stage.place = place;
        if (!this.active) {
            this.active = true;
            this.resize();
        }
    }

    hide() {
        if (this.active) {
            this.active = false;
            this.camera.m_zoom = 2;
        }
    }

    update(dt: number, hasFocus: boolean) {
        const debug = {} as DebugRendererOpts;

        // let go, it turns on for a moment, and after a while it looks at you again
        this.untouched += dt;
        if (this.untouched > 0) {
            this.heading += this.spin;
            this.spin *= Math.exp(-dt * 4);
            if (this.untouched > 4) {
                const back = math.angleDiff(this.heading, FRONT);
                this.heading += back * (1 - Math.exp(-dt * 2.5));
            }
        }
        this.activePlayer.m_netData.m_pos = this.place();
        this.activePlayer.m_netData.m_dir = v2.create(Math.cos(this.heading), Math.sin(this.heading));

        // Camera
        if (this.stage) {
            this.stage.update(dt, this.camera.m_screenWidth, this.camera.m_screenHeight, this.camera, HOME);
        } else {
            this.camera.m_pos = v2.sub(HOME, this.cameraOffset);
            this.camera.m_zoom = math.lerp(
                dt * 5,
                this.camera.m_zoom,
                this.camera.m_targetZoom,
            );
        }

        this.audioManager.cameraPos = v2.copy(this.camera.m_pos);

        // DebugLines.addAabb(modalAabb.min, modalAabb.max, 0xff0000, 0.0);
        // DebugLines.addCircle(this.m_activePlayer.pos, 1.5, 0xff0000, 0.0);

        // Throw out an idle anim once in a while
        // (in the clearing they pose, and only show how a weapon swings when one is chosen)
        const showing = !this.stage || this.stage.place === "loadout";
        this.activePlayer.silent = !showing;
        const swings = this.stage ? this.view === "melee" : this.view != "emote" && this.view != "crosshair";
        if (this.stage) {
            const busy = this.activePlayer.currentAnim() !== GameConfig.Anim.None;
            this.stage.avatar.playing = showing && swings && (busy || this.animIdleTicker < 0.35);
        }
        if (hasFocus && showing) {
            if (
                this.view != this.viewOld
                && (this.view == "heal" || this.view == "boost")
            ) {
                this.animIdleTicker = 0.0;
            }
            this.viewOld = this.view;

            if (this.activePlayer.currentAnim() === GameConfig.Anim.None) {
                this.animIdleTicker -= dt;
            }

            if (this.animIdleTicker < 0.0) {
                if (this.view == "heal") {
                    this.actionSeq = (this.actionSeq + 1) % 8;
                    const options = {
                        actionType: GameConfig.Action.UseItem,
                        actionItem: "bandage",
                        actionSeq: this.actionSeq,
                    };
                    this.updateCharDisplay(options);
                    this.animIdleTicker = 2 + Math.random();
                } else if (this.view == "boost") {
                    this.actionSeq = (this.actionSeq + 1) % 8;
                    const options = {
                        actionType: GameConfig.Action.UseItem,
                        actionItem: "soda",
                        actionSeq: this.actionSeq,
                    };
                    this.updateCharDisplay(options);
                    this.animIdleTicker = 2 + Math.random();
                } else if (swings) {
                    let animType = GameConfig.Anim.Melee;
                    const meleeDef = GameObjectDefs.typeToDef(this.loadout.melee, "melee");
                    // force the deploy anim if we just switched to that melee
                    // otherwise have a 50% chance of playing the idle anim instead of attack
                    if (this.meleeOld !== this.loadout.melee && meleeDef.anim.deployAnims) {
                        animType = GameConfig.Anim.DeployMelee;
                    } else if (Math.random() < 0.5 && meleeDef.anim.idleAnims) {
                        animType = GameConfig.Anim.IdleMelee;
                    }
                    this.meleeOld = this.loadout.melee;

                    this.animSeq = (this.animSeq + 1) % 8;
                    const options = {
                        animType: animType,
                        animSeq: this.animSeq,
                    };
                    this.updateCharDisplay(options);
                    this.animIdleTicker = (this.stage ? 2.6 : 1.5) + Math.random();
                }
            }
        }

        // Play a sound when changing oufits
        const outfitDirty = this.loadout.outfit != this.outfitOld;
        this.outfitOld = this.loadout.outfit;
        if (hasFocus && outfitDirty) {
            const itemDef = GameObjectDefs.typeToDefSafe(this.loadout.outfit) as OutfitDef;
            if (itemDef) {
                this.audioManager.playSound(itemDef.sound.pickup, {
                    channel: "ui",
                });
            }
            this.stage?.celebrate();
            this.stage?.avatar.hero.play("hop");
        }
        this.playerBarn.m_update(
            dt,
            this.activeId,
            this.renderer,
            this.particleBarn,
            this.camera,
            this.map,
            this.inputBinds,
            this.audioManager,
            // ui2 manager is only used for updating perks, as long as we dont add any perks
            // it should be fine :)
            undefined as unknown as UiManager2,
            false,
            false,
        );
        this.smokeBarn.m_update(
            dt,
            this.camera,
            this.activePlayer,
            this.map,
            this.renderer,
        );
        this.particleBarn.m_update(dt, this.camera);
        this.decalBarn.m_update(dt, this.camera, this.renderer);
        this.renderer.m_update(dt, this.camera, this.map, false);
        this.activePlayer.playActionStartSfx = false;
        this.scene?.update(dt, this.camera, HOME);

        this.render(dt, debug);
    }

    render(dt: number, debug: DebugRendererOpts) {
        const grassColor = this.map.mapLoaded
            ? this.map.getMapDef().biome.colors.grass
            : 0x80af49;

        this.pixi.renderer.background.color = this.scene || this.stage ? DUSK : grassColor;

        // Module rendering
        this.playerBarn.m_render(this.camera, debug);
        this.stage?.after(dt, this.activePlayer);
        this.map.m_render(this.camera);

        debugLines.m_render(this.camera, this.debugDisplay);
        debugLines.flush();
    }

    resize() {
        if (this.initialized) {
            this.camera.m_screenWidth = device.screenWidth;
            this.camera.m_screenHeight = device.screenHeight;
            this.map.resize(this.pixi.renderer, this.canvasMode);
            this.renderer.resize(this.map, this.camera);
            if (this.stage) {
                this.stage.resize();
                return;
            }
            this.camera.m_targetZoom = this.getCameraTargetZoom();
            this.cameraOffset = this.getCameraLoadoutOffset();
        }
    }
}
