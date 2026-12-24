import * as PIXI from "pixi.js-legacy";
import highResAtlasDefs from "virtual-atlases-high";
import lowResAtlasDefs from "virtual-atlases-low";
import { type Atlas, type MapDefKey, MapDefs } from "../../shared/defs/mapDefs.ts";
import type { AudioManager } from "./audioManager.ts";
import { openPictures } from "./bigPictures.ts";
import type { ConfigManager } from "./config.ts";
import { device } from "./device.ts";
import { perfMode } from "./perfMode.ts";
import { sheets } from "./sheets.ts";
import SoundDefs from "./soundDefs.ts";

type AtlasDef = Record<Atlas, PIXI.ISpritesheetData[]>;

const spritesheetDefs = {
    low: lowResAtlasDefs as AtlasDef,
    high: highResAtlasDefs as AtlasDef,
};

function loadSpritesheet(baseTex: PIXI.BaseTexture, data: PIXI.ISpritesheetData) {
    const sheet = new PIXI.Spritesheet(baseTex, data);
    sheet.resolution = baseTex.resolution;
    sheet.parse();

    return sheet;
}

/** on which atlas each picture is */
function homesOf(defs: AtlasDef) {
    const homes = new Map<string, Atlas>();
    for (const [atlas, parts] of Object.entries(defs) as Array<[Atlas, PIXI.ISpritesheetData[]]>) {
        for (const { frames } of parts) {
            for (const name in frames) if (!homes.has(name)) homes.set(name, atlas);
        }
    }
    return homes;
}

function selectTextureRes(renderer: PIXI.IRenderer, config: ConfigManager) {
    let minDim = Math.min(window.screen.width, window.screen.height);
    let maxDim = Math.max(window.screen.width, window.screen.height);
    minDim *= window.devicePixelRatio;
    maxDim *= window.devicePixelRatio;
    const smallScreen = maxDim < 1366 && minDim < 768;
    let textureRes: "high" | "low" = config.get("highResTex") ? "high" : "low";

    if (
        smallScreen
        || (device.mobile && !device.tablet)
        || renderer.type == PIXI.RENDERER_TYPE.CANVAS
        || perfMode.enabled
    ) {
        textureRes = "low";
    }
    if (renderer.type == PIXI.RENDERER_TYPE.WEBGL) {
        const s = (renderer as PIXI.Renderer).gl;
        if (s.getParameter(s.MAX_TEXTURE_SIZE) < 4096) {
            textureRes = "low";
        }
    }
    console.log(
        "TextureRes",
        textureRes,
        "screenDims",
        window.screen.width,
        window.screen.height,
    );
    return textureRes;
}

export class ResourceManager {
    atlases = {} as Record<
        Atlas,
        {
            loaded: boolean;
            spritesheets: PIXI.Spritesheet[];
        }
    >;

    loadTicker = 0;
    loaded = false;

    textureRes!: "high" | "low";
    mapName!: string;
    preloadMap!: boolean;

    constructor(
        public renderer: PIXI.IRenderer,
        public audioManager: AudioManager,
        public config: ConfigManager,
        public basePath = "",
    ) {
        this.textureRes = selectTextureRes(this.renderer, this.config);
        sheets.start(this.renderer);
        this.bringWhatIsMissing();
    }

    /**
     * A map only brings the atlases of what is on it. The owner can order everything everywhere, a
     * snowmobile where there are none: then its atlas comes when somebody first asks for a picture of it.
     */
    private bringWhatIsMissing() {
        const { Texture } = PIXI;
        const from = Texture.from;
        let homes: Map<string, Atlas> | undefined;
        Texture.from = ((source: PIXI.TextureSource, ...rest: unknown[]) => {
            if (typeof source === "string" && source.endsWith(".img") && !PIXI.utils.TextureCache[source]) {
                homes ??= homesOf(spritesheetDefs[this.textureRes]);
                const home = homes.get(source);
                if (home) this.loadAtlas(home);
            }
            return from.call(Texture, source, ...rest as []);
        }) as typeof from;
    }

    isAtlasLoaded(name: Atlas) {
        return this.atlases[name]?.loaded;
    }

    atlasTexturesLoaded(name: Atlas) {
        if (!this.isAtlasLoaded(name)) {
            return false;
        }

        const atlas = this.atlases[name];
        for (let i = 0; i < atlas.spritesheets.length; i++) {
            const spritesheet = atlas.spritesheets[i];
            if (!spritesheet.baseTexture.valid) {
                return false;
            }
        }

        return true;
    }

    loadAtlas(name: Atlas) {
        if (this.isAtlasLoaded(name)) {
            return;
        }

        console.log("Load atlas", name);

        this.atlases[name] = this.atlases[name] || {
            loaded: false,
            spritesheets: [],
        };

        let atlasDefs = spritesheetDefs[this.textureRes] || spritesheetDefs.low;

        const atlasDef = atlasDefs[name];
        for (let i = 0; i < atlasDef.length; i++) {
            const picture = sheets.open(this.basePath + atlasDef[i].meta.image!);
            this.atlases[name].spritesheets.push(loadSpritesheet(picture, atlasDef[i]));
        }
        this.atlases[name].loaded = true;
    }

    /** how much of the pictures that were asked for is here, 0 to 1 */
    get progress() {
        return sheets.progress;
    }

    /**
     * Loads what a map needs and waits for its pictures. Over the internet they take a
     * moment, and nobody wants to jump onto an empty white island. (Gives up after
     * `limit` ms: rather a match whose trees come late than none.)
     */
    async prepareMap(mapName: string, limit: number, onProgress: (part: number) => void) {
        this.loadMapAssets(mapName);
        const end = performance.now() + limit;
        while (this.progress < 1 && performance.now() < end) {
            onProgress(this.progress);
            await new Promise((done) => setTimeout(done, 100));
        }
        onProgress(1);
    }

    unloadAtlas(name: Atlas) {
        if (!this.isAtlasLoaded(name)) {
            return;
        }

        console.log("Unload atlas", name);

        const atlas = this.atlases[name];
        for (let i = 0; i < atlas.spritesheets.length; i++) {
            atlas.spritesheets[i].destroy(true);
        }
        atlas.loaded = false;
        atlas.spritesheets = [];
    }

    loadMapAssets(mapName: string) {
        console.log("Load map", mapName);

        const mapDef = MapDefs[mapName as MapDefKey];
        if (!mapDef) {
            throw new Error(`Failed loading mapDef ${this.mapName}`);
        }

        //
        // Textures
        //
        const atlasList = mapDef.assets.atlases;

        // Unload all atlases that aren't in the new list
        const keys = Object.keys(this.atlases) as Atlas[];
        for (let i = 0; i < keys.length; i++) {
            const key = keys[i];
            if (!atlasList.includes(key)) {
                this.unloadAtlas(key);
            }
        }

        // Load all new atlases
        for (let i = 0; i < atlasList.length; i++) {
            const atlas = atlasList[i];
            if (!this.isAtlasLoaded(atlas)) {
                this.loadAtlas(atlas);
            }
        }
        openPictures(mapDef);

        //
        // Audio
        //
        // PIXI spritesheets internally defer loading textures if the spritesheet
        // has more than 1000 images as a part of its internal batching process.
        //
        // Because we want images to load before audio, we'll also defer loading
        // audio in a similar fashion.
        setTimeout(() => {
            // Load shared audio
            this.audioManager.preloadSounds();

            // Load audio specific to the map
            const soundList = mapDef.assets.audio;
            for (let i = 0; i < soundList.length; i++) {
                const sound = soundList[i];

                // @HACK: Sometimes the channel doesn't correspond to where
                // the sound is defined in sound-defs.js; this is the case
                // with "players" sounds. Use an alternate method for looking
                // up the sound def.
                let soundsList = SoundDefs.Sounds[sound.channel];
                if (!soundsList) {
                    const channelDef = SoundDefs.Channels[sound.channel];
                    soundsList = SoundDefs.Sounds[channelDef.list];
                }

                const soundDef = soundsList[sound.name];

                const options = {
                    canCoalesce: soundDef.canCoalesce,
                    channels: soundDef.maxInstances,
                    volume: soundDef.volume,
                };

                this.audioManager.loadSound({
                    name: sound.name,
                    channel: sound.channel,
                    path: soundDef.path,
                    options,
                });
            }
        }, 0);
    }

    /** `waiting`: somebody has pressed Play and waits for the pictures, nothing else matters */
    update(dt: number, waiting = false) {
        sheets.update(waiting ? 0.6 : 0.15);

        // Debug
        if (!this.loaded) {
            this.loadTicker += dt;

            let loaded = !this.preloadMap;
            const keys = Object.keys(this.atlases) as Atlas[];
            for (let i = 0; i < keys.length; i++) {
                const key = keys[i];
                if (!this.atlasTexturesLoaded(key)) {
                    loaded = false;
                }
            }
            if (!this.audioManager.allLoaded()) {
                loaded = false;
            }

            if (loaded) {
                console.log("Resource load complete", this.loadTicker.toFixed(2));
                this.loaded = true;
            }
        }
    }
}
