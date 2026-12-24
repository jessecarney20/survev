import * as PIXI from "pixi.js-legacy";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import { errorLogManager } from "../errorLogs.ts";
import type { Player } from "../objects/player.ts";
import { offline } from "../offline.ts";
import { perfMode } from "../perfMode.ts";
import { assemble, type PeopleFile, readPeople, type Wear } from "./meshes.ts";
import { type CardModel, Painter, type Quality, SHADOW_SIZE, type Sitter } from "./painter.ts";
import patternNames from "./patterns.json" with { type: "json" };
import { type Person, PLAN } from "./person.ts";
import { poseFigure } from "./pose.ts";

//
// The players as real 3D figures. Everyone in view is painted into one sheet of pictures just
// before the game is drawn; each player's sprites then show their part of it, so for the rest
// of the game (layers, roofs, light, smoke) they are what they always were.
// Without WebGL 2, or while the models are loading, players are drawn flat like before.
//

const MODELS = "img/prismfall/people.bin";
const PATTERNS = "img/prismfall/people-patterns.png";

const SHEET = 1024;
const BIGGEST_SHEET = 2048;
/** models of people who have not been seen for this many frames may go */
const KEEP = 60 * 45;
const MOST_MODELS = 120;
/** with this many pixels for a unit one sees every stitch: on the start screen and in the Loadout */
const CLOSE = 90;
/** a skin that is only looked at in passing does not need its finest model: after so many frames */
const SETTLED = 20;
/** (they are big) */
const MOST_FINE_MODELS = 3;
/**
 * The ms of a frame that may go into making models. When a whole sleigh full of people comes into
 * view, the last of them are there a few frames later, and a new helmet is on a moment after it was taken.
 */
const NEW_CLOTHES = 4;

const FULL: Quality = { samples: 4, shade: 128, outline: 1.15, dark: 0.85 };
const LIGHT: Quality = { samples: 0, shade: 0, outline: 1.1, dark: 0.85 };

/** what hides under a helmet */
const HELMET_HIDES = new Set(["hair", "hat"]);
const NOTHING: ReadonlySet<string> = new Set();

async function get(url: string): Promise<Response> {
    for (let attempt = 0;; attempt++) {
        try {
            const response = await fetch(url, { cache: "no-cache" });
            if (response.ok) return response;
            throw new Error(`${url}: ${response.status}`);
        } catch (err) {
            if (attempt >= 3) throw err;
            await new Promise((resolve) => setTimeout(resolve, 500 * 3 ** attempt));
        }
    }
}

/** (without a server the same file comes as text, see scripts/offline.ts) */
async function getModels(): Promise<ArrayBuffer> {
    if (!offline) return (await get(MODELS)).arrayBuffer();
    const text = atob(await (await get(MODELS.replace(/bin$/, "json"))).json());
    const bytes = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) bytes[i] = text.charCodeAt(i);
    return bytes.buffer;
}

class People {
    private renderer: PIXI.Renderer | null = null;
    private painter: Painter | null = null;
    private uid = -1;
    private file: PeopleFile | null = null;
    private patterns: { size: number; pixels: Uint8Array } | null = null;
    private sheet: PIXI.BaseRenderTexture | null = null;
    private readonly models = new Map<string, CardModel>();
    /** the finest of them, the oldest first */
    private readonly fine: string[] = [];
    private readonly sitters: Sitter[] = [];
    private frame = 0;
    /** no more new models in this frame after that */
    private until = 0;
    /** in the middle of our own drawing */
    private drawing = false;
    /** goes up when players have to be dressed again: the models are here, or lost */
    version = 0;
    /** they did not come, or could not be painted: everybody is drawn flat */
    private failed = false;

    /** once, when the game has something to draw on */
    init(renderer: PIXI.IRenderer) {
        if (!(renderer instanceof PIXI.Renderer) || renderer.context.webGLVersion < 2) return;
        this.renderer = renderer;
        this.load().catch((err) => {
            console.error("The figures could not be loaded", err);
            this.failed = true;
        });
    }

    private async load() {
        const [models, picture] = await Promise.all([
            getModels(),
            get(PATTERNS).then((r) => r.blob()),
        ]);
        const img = await createImageBitmap(picture);
        const canvas = document.createElement("canvas");
        canvas.width = img.width;
        canvas.height = img.height;
        const g = canvas.getContext("2d", { willReadFrequently: true })!;
        g.drawImage(img, 0, 0);
        const { data } = g.getImageData(0, 0, img.width, img.height);
        this.patterns = { size: img.width, pixels: new Uint8Array(data.buffer) };
        this.file = readPeople(models);
        this.version++;
    }

    get ready() {
        return !!this.file && !!this.renderer;
    }

    /** whether this browser can draw them, or could once they have loaded */
    get supported() {
        return !!this.renderer && !this.failed;
    }

    /** a painter for the graphics card there is now (a card can be lost, and comes back empty) */
    private getPainter(renderer: PIXI.Renderer): Painter {
        if (!this.painter || this.uid !== renderer.CONTEXT_UID) {
            // (nobody may go on wearing one of them)
            for (const model of this.models.values()) model.usedAt = -1;
            this.models.clear();
            this.fine.length = 0;
            this.painter = new Painter(renderer.gl as WebGL2RenderingContext);
            this.painter.setPatterns(patternNames, this.patterns!.size, this.patterns!.pixels);
            this.uid = renderer.CONTEXT_UID;
            this.version++;
        }
        return this.painter;
    }

    /**
     * What a player looks like now. False when they are not drawn as a figure: disguised as a
     * barrel or all leaves in a match, or because this browser cannot do it.
     * `team`: whose colours the helmet has, when the match is one of two big teams.
     */
    dress(player: Player, team: "" | "Red" | "Blue" = ""): boolean {
        const { person, m_netData: net } = player;
        // (what they wore belongs to another graphics card)
        if (person.version !== this.version) person.model = null;
        person.version = this.version;
        person.shown = false;
        const def = GameObjectDefs.typeToDefSafe(net.m_outfit);
        if (!this.file || !this.renderer || def?.type !== "outfit") return false;
        if ((def.ghillie || def.obstacleType) && !player.isLoadoutAvatar) return false;
        const { figures } = this.file.head;
        if (net.m_outfit === "outfitFrostGolem" && !figures[net.m_outfit]) return false;
        const wears: Wear[] = [];
        if (figures[net.m_outfit]) {
            wears.push({ figure: net.m_outfit });
        } else {
            const img = def.skinImg;
            const plain = img.baseTint === 0xffffff && !/base-(02|3d)\.img$/.test(img.baseSprite);
            wears.push({
                figure: "outfitBase",
                colors: {
                    main: plain ? img.backpackTint : img.baseTint,
                    glove: img.handTint,
                    second: img.backpackTint,
                },
            });
        }
        const own = figures[wears[0].figure];
        const slim = own.slim ?? 1;
        const pack = own.pack ? parseInt(own.pack.slice(1), 16) : def.skinImg.backpackTint;
        const gear = (type: string, wear: Partial<Wear> = {}) => {
            if (!type) return false;
            // (the helmets of leaders and medics are the one they are made from, in another colour)
            const figure = figures[type] ? type : type.split("_")[0];
            if (!figures[figure]) return false;
            wears.push({ figure, ...wear });
            return true;
        };
        gear(net.m_chest, { wide: slim });
        if (!player.downed) gear(net.m_backpack, { wide: slim, colors: { pack } });
        const helmet = GameObjectDefs.typeToDefSafe(net.m_helmet);
        let shell: number | undefined;
        if (helmet?.type === "helmet" && (team || net.m_helmet.includes("_"))) {
            const img = helmet.skinImg;
            shell = team === "Red" ? img.baseTintRed : team === "Blue" ? img.baseTintBlue : img.baseTint;
            // (pictures that have their own colours: something of the team's all the same)
            if (shell === 0xffffff) shell = team === "Red" ? 0xc8393c : team === "Blue" ? 0x3a6fd8 : undefined;
        }
        const covered = gear(net.m_helmet, shell === undefined ? {} : { colors: { shell } });
        const outfit = JSON.stringify(wears) + covered;
        if (outfit !== person.outfit || !person.model) {
            person.outfit = outfit;
            person.wornSince = this.frame;
        }
        person.figure = figures[wears[0].figure];
        for (let i = 0; i < 3; i++) person.span[i] = Math.max(...wears.map((w) => figures[w.figure].span[i]));
        person.stance.eyes = person.figure.eyes;
        person.stance.mouth = person.figure.mouth;
        person.stance.tail = person.figure.tail;
        person.stance.bob = person.figure.bob;
        person.wears = wears;
        person.covered = covered;
        person.shown = true;
        return true;
    }

    /** what they wear, or wore a moment ago; null: they have only just come */
    private modelFor(person: Person, painter: Painter, close: boolean): CardModel | null {
        const fine = close && this.frame - person.wornSince > SETTLED;
        const key = fine ? `fine ${person.outfit}` : person.outfit;
        let model = this.models.get(key);
        if (!model) {
            if (performance.now() > this.until) {
                const { model: old } = person;
                if (!old || old.usedAt < 0) return null;
                old.usedAt = this.frame;
                return old;
            }
            const hide = person.covered ? HELMET_HIDES : NOTHING;
            model = painter.upload(assemble(this.file!, person.wears, hide, painter.paintNumber, fine));
            this.models.set(key, model);
            if (fine && this.fine.push(key) > MOST_FINE_MODELS) this.drop(this.fine.shift()!, painter);
        }
        model.usedAt = this.frame;
        return model;
    }

    private drop(key: string, painter: Painter) {
        const model = this.models.get(key);
        if (model) painter.drop(model);
        this.models.delete(key);
        // (somebody out of sight may still have it on)
        if (model) model.usedAt = -1;
    }

    private tidy(painter: Painter) {
        if (this.models.size <= MOST_MODELS) return;
        for (const [key, model] of this.models) {
            if (this.frame - model.usedAt > KEEP) this.drop(key, painter);
        }
    }

    private makeSheet(size: number) {
        this.sheet?.destroy();
        this.sheet = new PIXI.BaseRenderTexture({
            width: size,
            height: size,
            resolution: 1,
            scaleMode: PIXI.SCALE_MODES.LINEAR,
        });
        return this.sheet;
    }

    /** Paints everyone who is on the screen, after they have all been put in their places. */
    draw(players: readonly Player[]) {
        const { renderer } = this;
        if (!renderer || !this.file || renderer.context.isLost) return;
        try {
            this.paint(renderer, players);
        } catch (err) {
            // never stop the game for this: back to the flat pictures
            console.error("The figures could not be painted", err);
            errorLogManager.logError("people", { message: String((err as Error)?.stack ?? err) });
            this.file = null;
            this.failed = true;
            this.version++;
            for (const player of players) player.person.hide();
        }
        if (this.drawing) this.giveBack(renderer);
    }

    /** Before our own drawing: the library must not go on as if one of its programs was in use. */
    private take(renderer: PIXI.Renderer) {
        this.drawing = true;
        renderer.batch.flush();
        renderer.shader.reset();
    }

    /** After it: the library looks again at how everything is set. */
    private giveBack(renderer: PIXI.Renderer) {
        this.drawing = false;
        renderer.reset();
        // Nothing of ours may stay where its programs look for pictures: a shadow map there
        // makes everything fail that they draw.
        const nothing = undefined as unknown as PIXI.BaseTexture;
        for (let unit = 0; unit < Painter.units; unit++) renderer.texture.bind(nothing, unit);
    }

    private paint(renderer: PIXI.Renderer, players: readonly Player[]) {
        const R = renderer.resolution;
        const width = renderer.screen.width * R;
        const height = renderer.screen.height * R;
        const quality = perfMode.enabled ? LIGHT : FULL;
        this.frame++;
        const { sitters } = this;
        sitters.length = 0;
        const shown: Player[] = [];
        let painter: Painter | null = null;
        for (const player of players) {
            const { person, container } = player;
            person.hide();
            if (!player.active || !person.shown || !container.visible) continue;
            const x = container.position.x * R;
            const y = container.position.y * R;
            const unit = PLAN * container.scale.x * player.bodyContainer.scale.x * R;
            const { box, shadowBox: dark } = person;
            if (x + Math.max(box[2], dark[2]) * unit < 0 || x + box[0] * unit > width) continue;
            if (y - Math.min(box[1], dark[1]) * unit < 0 || y - box[3] * unit > height || unit < 1) continue;
            if (shown.length >= Painter.rows) break;
            if (!painter) {
                this.take(renderer);
                painter = this.getPainter(renderer);
                this.until = performance.now() + NEW_CLOTHES;
            }
            const { sitter } = person;
            sitter.close = !!person.avatar && !perfMode.enabled && unit >= CLOSE;
            person.model = this.modelFor(person, painter, sitter.close);
            if (!person.model) continue;
            sitter.model = person.model;
            sitter.row = shown.length;
            sitter.scale = unit;
            sitter.shadowDark = 0.3;
            poseFigure(person.stance, painter.bones, painter.rowOffset(sitter.row));
            sitters.push(sitter);
            shown.push(player);
        }
        if (!painter || !shown.length) return;

        // as sharp as the screen, or a little less when there are many
        const full = shown.map((player) => player.person.sitter.scale);
        let sharp = perfMode.enabled ? 0.8 : 1;
        for (;; sharp *= 0.85) {
            for (let i = 0; i < sitters.length; i++) {
                const s = sitters[i];
                const { box, shadowBox: dark } = shown[i].person;
                const w = box[2] - box[0];
                const h = box[3] - box[1];
                s.scale = Math.min(full[i] * sharp, (Painter.biggest - 4) / Math.max(w, h));
                s.w = Math.ceil(w * s.scale) + 2;
                s.h = Math.ceil(h * s.scale) + 2;
                const k = s.scale * SHADOW_SIZE;
                s.shadowW = Math.ceil((dark[2] - dark[0]) * k) + 2;
                s.shadowH = Math.ceil((dark[3] - dark[1]) * k) + 2;
                s.shadowX = 1 - dark[0] * k;
                s.shadowY = 1 - dark[1] * k;
            }
            const size = this.sheet?.realWidth ?? SHEET;
            if (Painter.arrange(sitters, size)) break;
            if (size < BIGGEST_SHEET) {
                this.makeSheet(size * 2);
                if (Painter.arrange(sitters, size * 2)) break;
            }
            if (sharp < 0.1) return;
        }
        const sheet = this.sheet ?? this.makeSheet(SHEET);

        for (let i = 0; i < shown.length; i++) {
            const { person, container } = shown[i];
            const s = person.sitter;
            const q = s.scale / full[i];
            // exactly on the pixels of the screen, and the figure in between them
            const px = container.position.x * R;
            const py = container.position.y * R;
            const left = Math.floor(px + person.box[0] * full[i]);
            const top = Math.floor(py - person.box[3] * full[i]);
            s.x = (px - left) * q;
            s.y = s.h - (py - top) * q;
            const back = 1 / (container.scale.x * R);
            for (const [sprite, at] of [[person.under, s.underAt], [person.over, s.overAt]] as const) {
                show(sprite, sheet, at);
                sprite.position.set((left - px) * back, (top - py) * back);
                sprite.scale.set(back / q);
            }
            if (s.shadowAt.w > 0) {
                show(person.shadow, sheet, s.shadowAt);
                const wide = 1 / (q * SHADOW_SIZE);
                person.shadow.position.set((px - s.shadowX * wide) / R, (py - (s.shadowH - s.shadowY) * wide) / R);
                person.shadow.scale.set(wide / R);
            }
        }

        renderer.framebuffer.bind(sheet.framebuffer);
        const target = sheet.framebuffer.glFramebuffers[renderer.CONTEXT_UID].framebuffer;
        painter.paint(sitters, shown.length, target, sheet.realWidth, quality);
        this.tidy(painter);
    }
}

function show(sprite: PIXI.Sprite, sheet: PIXI.BaseTexture, at: { x: number; y: number; w: number; h: number }) {
    let { texture } = sprite;
    if (texture === PIXI.Texture.EMPTY || texture.baseTexture !== sheet) {
        texture = new PIXI.Texture(sheet, new PIXI.Rectangle(at.x, at.y, at.w, at.h));
        sprite.texture = texture;
    } else {
        const { frame } = texture;
        frame.x = at.x;
        frame.y = at.y;
        frame.width = at.w;
        frame.height = at.h;
        // (orig is what a sprite takes its size from)
        texture.orig.width = at.w;
        texture.orig.height = at.h;
        texture.updateUvs();
    }
    sprite.visible = true;
}

export const people = new People();
