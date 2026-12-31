import * as PIXI from "pixi.js-legacy";
import { type DragonMsg, DragonPhase, type DragonStrike } from "../../shared/net/dragonMsg.ts";
import { coldet } from "../../shared/utils/coldet.ts";
import { collider } from "../../shared/utils/collider.ts";
import {
    dragonAt,
    DragonBreath,
    dragonCircles,
    dragonHeading,
    dragonMouth,
    dragonScale,
    DragonShape,
    onDragonStrip,
} from "../../shared/utils/dragonShape.ts";
import { math } from "../../shared/utils/math.ts";
import { util } from "../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../shared/utils/v2.ts";
import type { Announcer } from "./announcer.ts";
import type { AudioManager } from "./audioManager.ts";
import type { Camera } from "./camera.ts";
import { lights } from "./daylight.ts";
import { DragonFurrow } from "./dragonFurrow.ts";
import type { SoundHandle } from "./lib/createJS.ts";
import type { Map } from "./map.ts";
import type { FrostBreath } from "./objects/frostBreath.ts";
import type { ParticleBarn } from "./objects/particles.ts";
import type { Player } from "./objects/player.ts";
import { perfMode } from "./perfMode.ts";
import type { Renderer } from "./renderer.ts";
import { cardOf, sheets } from "./sheets.ts";
import { Silhouettes } from "./silhouettes.ts";

//
// The Ice Dragon as you see and hear it (what it does is decided in
// server/src/game/iceDragon.ts, its shape is in shared/utils/dragonShape.ts, the art in
// client/art/prismfall3d/dragon.py). Its body is one long picture bent along its back;
// the wings are eight pictures of one beat, blended from each to the next; its shadow
// slides over the ground, further from it the higher it flies.
//

/** pictures: pixels for one of the art's units (finish_dragon.py) */
const PPU = { body: 24, wing: 20, glow: 12 };
/** the body picture, measured backwards from the neck */
const BODY = { from: 32.6, to: -1.4, points: 26 };
const HEAD_ANCHOR = { x: 5.3 / 11, y: 0.5 };
const WING_ANCHOR = { x: 12.4 / 18, y: 21.5 / 22.4 };
const WING_FRAMES = 8;
/** how far out each wing picture reaches (printed by finish_dragon.py) */
const WING_SPAN = [16.88, 17.85, 17.48, 16.12, 17.73, 19.65, 19.23, 16.77];
/** the picture it glides with: wide open */
const GLIDE = 5.2 / WING_FRAMES;

/** everything up there is over the roofs, which are drawn on the layer above both floors */
const SKY_LAYER = 2;
/** tree tops go up to 910 or so, supply planes are at 1500 */
const Z = { shadow: 1395, breath: 1420, dragon: 1450, chips: 1460 };
/** where the shadow falls from up there: right and down, like all of them */
const SHADOW = { x: 10, y: -7.5 };
/** the shadow's picture: this many units across, at this many pixels a unit */
const SHADOW_SIZE = 56;
const SHADOW_PPU = 5;

/** it ploughs on through the snow for this long after it hits it */
const SLIDE_TIME = 1.3;

export class IceDragon {
    phase = DragonPhase.Gone;
    /** its back as it is drawn right now */
    spine: Vec2[] = [];
    height = 1;
    healthT = 1;
    breathing = false;
    strike: DragonStrike | null = null;
    slayerId = 0;
    /** 0–1: how much its mouth glows (its light at night, daylight.ts) */
    breath = 0;
    /** seconds since it was announced */
    age = 0;

    private from: Vec2[] = [];
    private to: Vec2[] = [];
    private heights = { from: 1, to: 1 };
    private interpTicker = 0;
    private phaseTime = 0;
    private time = 0;
    private strikeAge = 0;

    // the pictures
    private built = false;
    /** the graphics card they are on */
    private card = -1;
    private container = new PIXI.Container();
    private bodyPoints: PIXI.Point[] = [];
    private body: PIXI.SimpleRope | null = null;
    private bodyGlow: PIXI.SimpleRope | null = null;
    private head = new PIXI.Sprite();
    private headGlow = new PIXI.Sprite();
    private wings: Array<{ under: PIXI.Sprite; over: PIXI.Sprite; side: number }> = [];
    private frames: PIXI.Texture[] = [];
    private flap = 0;
    private flapRate = 0.8;
    private glide = 0;
    private sweep = 0;
    private flinch = 0;

    private silhouettes: Silhouettes | null = null;
    private shadow = new PIXI.Sprite();
    private shadowStage = new PIXI.Container();
    private shadowTexture: PIXI.RenderTexture | null = null;
    private shadowBody: PIXI.SimpleRope | null = null;
    private shadowPoints: PIXI.Point[] = [];
    private shadowHead = new PIXI.Sprite();
    private shadowWings: PIXI.Sprite[] = [];

    private strip = new PIXI.Graphics();
    private furrow = new DragonFurrow();

    private breathSound: SoundHandle | null = null;
    private frostTicker = 0;
    private dustTicker = 0;
    private waveTicker = 0;
    private warned = false;

    constructor(
        private renderer: PIXI.IRenderer,
        private audioManager: AudioManager,
        private announcer: Announcer,
        /** what to write when it is shot down: who did it */
        private onFall: (slayerId: number) => void,
    ) {
        this.container.visible = false;
        this.shadow.visible = false;
        this.strip.visible = false;
        this.shadow.anchor.set(0.5, 0.5);
    }

    get here() {
        return this.phase !== DragonPhase.Gone;
    }

    get flying() {
        return this.phase === DragonPhase.Hunting || this.phase === DragonPhase.Diving
            || this.phase === DragonPhase.Leaving;
    }

    free() {
        for (let id = 0; id < 3; id++) lights.glows.delete(id);
        this.container.parent?.removeChild(this.container);
        this.shadow.parent?.removeChild(this.shadow);
        this.strip.parent?.removeChild(this.strip);
        this.furrow.free();
        this.shadowTexture?.destroy(true);
        this.shadowTexture = null;
        this.breathSound?.stop();
    }

    // ------------------------------------------------------------ from the server

    receive(msg: DragonMsg, me: Player | null, nameOf: (id: number) => string) {
        const was = this.phase;
        this.phase = msg.phase;
        if (msg.phase === DragonPhase.Gone) {
            if (was === DragonPhase.Down) this.shatterNext = true;
            this.strike = null;
            this.breathing = false;
            return;
        }
        const fresh = was === DragonPhase.Gone || !this.to.length;
        if (fresh) this.age = 0;
        this.from = (fresh ? msg.spine : this.spine.length ? this.spine : msg.spine).map((p) => v2.copy(p));
        this.to = msg.spine;
        this.heights = { from: fresh ? msg.height : this.height, to: msg.height };
        this.interpTicker = 0;
        if (msg.healthT < this.healthT - 0.0005 && !fresh) this.flinch = 1;
        this.healthT = msg.healthT;
        this.breathing = msg.breathing;
        this.slayerId = msg.slayerId;
        if (msg.strike && !this.strike) {
            this.strikeAge = 0;
            this.warned = false;
        }
        this.strike = msg.strike;
        if (was === msg.phase) return;

        this.phaseTime = 0;
        const { audioManager, announcer } = this;
        // (joined while it was already here: no fanfare)
        const news = !fresh || msg.phase === DragonPhase.Hunting;
        if (was === DragonPhase.Gone && msg.phase === DragonPhase.Hunting && msg.healthT >= 0.999) {
            announcer.show({
                text: "ICE DRAGON",
                from: "#f2feff",
                to: "#3fb4ff",
                sub: "SHOOT IT DOWN FOR LEGENDARY LOOT",
                big: true,
                duration: 3.8,
                priority: 3,
            });
            audioManager.playSound("dragon_roar_01", { channel: "sfx", volumeScale: 0.95 });
        } else if (msg.phase === DragonPhase.Diving && news) {
            audioManager.playSound("dragon_growl_01", {
                channel: "sfx",
                soundPos: msg.spine[0],
                rangeMult: 2.2,
                fallOff: 1.2,
                layer: 0,
            });
        } else if (msg.phase === DragonPhase.Falling && news) {
            const by = msg.slayerId ? nameOf(msg.slayerId) : "";
            const mine = !!me && msg.slayerId === me.__id;
            announcer.show({
                text: "THE DRAGON FALLS",
                from: "#f2feff",
                to: "#3fb4ff",
                sub: mine ? "YOU SHOT IT DOWN" : by ? `SHOT DOWN BY ${by.toUpperCase()}` : "GET TO THE WRECK",
                duration: 3.6,
                priority: 3,
            });
            audioManager.playSound("dragon_fall_01", { channel: "sfx", volumeScale: 0.95 });
            this.onFall(msg.slayerId);
        } else if (msg.phase === DragonPhase.Leaving && news) {
            announcer.show({
                text: "ICE DRAGON",
                from: "#f2feff",
                to: "#3fb4ff",
                sub: "IT HAS HAD ENOUGH, AND FLIES HOME",
                duration: 2.8,
                priority: 1,
            });
            audioManager.playSound("dragon_roar_01", { channel: "sfx", volumeScale: 0.5 });
        }
    }

    private shatterNext = false;

    // ------------------------------------------------------------ bullets

    /** where a bullet on its way from `a` to `b` meets it, as on the server */
    intersect(a: Vec2, b: Vec2) {
        if (!this.flying || this.spine.length < 2) return null;
        if (v2.distance(v2.lerp(0.5, a, b), this.spine[0]) > 42 + v2.distance(a, b) / 2) return null;
        let best: { point: Vec2; normal: Vec2 } | null = null;
        let nearest = Infinity;
        for (const c of dragonCircles(this.spine, this.height)) {
            const res = coldet.intersectSegmentCircle(a, b, c.pos, c.rad);
            if (!res) continue;
            const dist = v2.distance(a, res.point);
            if (dist < nearest) {
                nearest = dist;
                best = res;
            }
        }
        return best;
    }

    /** a bullet hit it there: chips of ice */
    chip(point: Vec2, normal: Vec2, particleBarn: ParticleBarn) {
        this.audioManager.playSound(`dragon_hit_0${1 + Math.floor(Math.random() * 3)}`, {
            channel: "hits",
            soundPos: point,
            fallOff: 1,
            layer: 0,
            volumeScale: 0.75,
        });
        for (let i = 0; i < 3; i++) {
            const dir = v2.rotate(normal, util.random(-0.9, 0.9));
            particleBarn.addParticle(
                "iceShard",
                SKY_LAYER,
                point,
                v2.mul(dir, util.random(7, 17)),
                util.random(0.8, 1.25),
                Math.random() * Math.PI * 2,
                null,
                Z.chips,
            );
        }
    }

    // ------------------------------------------------------------ every frame

    update(
        dt: number,
        camera: Camera,
        map: Map,
        activePlayer: Player,
        particleBarn: ParticleBarn,
        frostBreath: FrostBreath,
        renderer: Renderer,
    ) {
        this.time += dt;
        this.furrow.update(dt, camera, renderer);
        if (this.shatterNext) {
            this.shatterNext = false;
            this.shatter(camera, particleBarn);
        }
        if (!this.here || !this.to.length) {
            this.container.visible = this.shadow.visible = this.strip.visible = false;
            this.breathSound?.stop();
            this.breathSound = null;
            this.breath = 0;
            this.spine = [];
            for (let id = 0; id < 3; id++) lights.glows.delete(id);
            return;
        }
        const phaseTimeOld = this.phaseTime;
        this.phaseTime += dt;
        this.age += dt;

        // between the last two places the server put it
        let t = 1;
        if (camera.m_interpEnabled) {
            this.interpTicker += dt;
            t = math.clamp(this.interpTicker / camera.m_interpInterval, 0, 1);
        }
        this.spine = this.to.map((p, i) => v2.lerp(t, this.from[i] ?? p, p));
        this.height = math.lerp(t, this.heights.from, this.heights.to);
        this.breath = math.lerp(math.clamp(dt * (this.breathing ? 14 : 5), 0, 1), this.breath, this.breathing ? 1 : 0);
        this.flinch = Math.max(0, this.flinch - dt * 7);

        const scale = dragonScale(this.height);
        const middle = dragonAt(this.spine, 9, scale).pos;
        const w = camera.m_screenWidth;
        const h = camera.m_screenHeight;
        const at = camera.m_pointToScreen(middle);
        const reach = camera.m_scaleToScreen(40);
        const above = !(activePlayer.layer & 1) || (activePlayer.layer & 2) !== 0;
        const near = at.x > -reach && at.y > -reach && at.x < w + reach && at.y < h + reach;
        const seen = near && above;

        // it shines a cold light of its own at night
        for (const [id, [behind, rad]] of [[-3, 13], [8, 15], [20, 9]].entries()) {
            lights.glows.set(id, {
                pos: dragonAt(this.spine, behind, scale).pos,
                rad,
                color: 0xa6e6ff,
                intensity: 0.72 + 0.2 * this.breath,
            });
        }
        this.beat(dt, camera, seen);
        this.drawStrip(dt, camera, renderer, activePlayer);
        if (seen && this.build()) {
            this.draw(camera, map, activePlayer, renderer, scale);
        } else {
            this.container.visible = this.shadow.visible = false;
        }
        this.breathe(dt, camera, particleBarn, frostBreath, renderer, seen);
        this.stirSnow(dt, camera, particleBarn, seen, phaseTimeOld);
    }

    /** the wings: beating, held wide in a dive, gone limp in the fall */
    private beat(dt: number, camera: Camera, seen: boolean) {
        const { phase } = this;
        const diving = phase === DragonPhase.Diving;
        const down = phase === DragonPhase.Down;
        const rate = phase === DragonPhase.Falling ? 2.3 : down ? 0 : diving ? 0.35 : this.height < 0.85 ? 1.25 : 0.78;
        this.flapRate = math.lerp(math.clamp(dt * 3, 0, 1), this.flapRate, rate);
        this.glide = math.lerp(math.clamp(dt * 4, 0, 1), this.glide, diving || down ? 1 : 0);
        this.sweep = math.lerp(
            math.clamp(dt * 3.4, 0, 1),
            this.sweep,
            diving ? 0.3 : phase === DragonPhase.Falling ? 0.55 : down ? 0.4 : 0,
        );
        const before = this.flap;
        this.flap = (this.flap + this.flapRate * dt) % 1;
        // the downstroke is what one hears, and what lifts the snow
        const stroke = 0.42;
        const passed = before < stroke ? this.flap >= stroke : this.flap < before && this.flap >= stroke;
        if (passed && this.glide < 0.5 && !down) {
            this.audioManager.playSound("dragon_wing_01", {
                channel: "sfx",
                soundPos: this.spine[0],
                rangeMult: 1.5,
                fallOff: 1.5,
                layer: 0,
                volumeScale: 0.8,
            });
            if (seen && this.height < 0.55) camera.m_addShake(this.spine[1], 0.25);
        }
    }

    // ------------------------------------------------------------ the pictures

    /** make the pictures, once the atlas is loaded */
    private build() {
        const card = cardOf(this.renderer);
        // (once the browser has taken the card away, they are gone)
        if (this.built && card === this.card) return true;
        const wings = Array.from({ length: WING_FRAMES }, (_, k) => `wing-${k}`);
        const here = (name: string) => {
            const { width, baseTexture } = PIXI.Texture.from(`prismfall3d-dragon-${name}.img`);
            return width > 1 && sheets.here(baseTexture);
        };
        if (!["body", "body-glow", "head", "head-glow", ...wings].every(here)) return false;
        this.card = card;
        this.silhouettes ??= new Silhouettes(this.renderer);

        // the body bends: that needs a picture of its own, not a piece of the atlas
        const alone = (name: string) => {
            const texture = PIXI.Texture.from(name);
            const made = PIXI.RenderTexture.create({ width: texture.width, height: texture.height });
            const sprite = new PIXI.Sprite(texture);
            this.renderer.render(sprite, { renderTexture: made, clear: true });
            sprite.destroy();
            return made;
        };
        const points = () => Array.from({ length: BODY.points }, () => new PIXI.Point(0, 0));
        this.bodyPoints = points();
        this.shadowPoints = points();
        this.body = new PIXI.SimpleRope(alone("prismfall3d-dragon-body.img"), this.bodyPoints);
        this.bodyGlow = new PIXI.SimpleRope(alone("prismfall3d-dragon-body-glow.img"), this.bodyPoints);
        this.bodyGlow.blendMode = PIXI.BLEND_MODES.ADD;
        this.head.texture = PIXI.Texture.from("prismfall3d-dragon-head.img");
        this.headGlow.texture = PIXI.Texture.from("prismfall3d-dragon-head-glow.img");
        this.headGlow.blendMode = PIXI.BLEND_MODES.ADD;
        this.head.anchor.set(HEAD_ANCHOR.x, HEAD_ANCHOR.y);
        this.headGlow.anchor.set(HEAD_ANCHOR.x, HEAD_ANCHOR.y);
        this.frames = Array.from(
            { length: WING_FRAMES },
            (_, k) => PIXI.Texture.from(`prismfall3d-dragon-wing-${k}.img`),
        );
        this.container.removeChildren();
        this.wings = [1, -1].map((side) => {
            const wing = { under: new PIXI.Sprite(), over: new PIXI.Sprite(), side };
            for (const s of [wing.under, wing.over]) {
                s.anchor.set(WING_ANCHOR.x, WING_ANCHOR.y);
                this.container.addChild(s);
            }
            return wing;
        });
        this.container.addChild(this.body, this.bodyGlow, this.head, this.headGlow);

        this.shadowBody = new PIXI.SimpleRope(
            this.silhouettes.get(PIXI.Texture.from("prismfall3d-dragon-body.img")),
            this.shadowPoints,
        );
        this.shadowHead.texture = this.silhouettes.get(this.head.texture);
        this.shadowHead.anchor.set(HEAD_ANCHOR.x, HEAD_ANCHOR.y);
        this.shadowWings = [1, -1].map(() => {
            const s = new PIXI.Sprite();
            s.anchor.set(WING_ANCHOR.x, WING_ANCHOR.y);
            return s;
        });
        this.shadowStage.removeChildren();
        this.shadowStage.addChild(...this.shadowWings, this.shadowBody, this.shadowHead);
        for (const s of this.shadowStage.children) (s as PIXI.Sprite).tint = 0;
        const size = SHADOW_SIZE * SHADOW_PPU;
        this.shadowTexture ??= PIXI.RenderTexture.create({ width: size, height: size });
        this.shadow.texture = this.shadowTexture;
        this.built = true;
        return true;
    }

    private draw(camera: Camera, map: Map, activePlayer: Player, renderer: Renderer, scale: number) {
        const { spine } = this;
        const zoom = camera.m_z();
        const origin = spine[0];
        const screen = camera.m_pointToScreen(origin);
        // a wing beat lifts it a little, and a hit jolts it
        const lift = 1 + 0.018 * Math.sin(this.flap * Math.PI * 2) * (1 - this.glide);
        const size = scale * lift;

        // its back, with a wave running down to the tail
        const swim = this.phase === DragonPhase.Down ? Math.max(0, 1 - this.phaseTime * 1.4) : 1;
        const wild = this.phase === DragonPhase.Falling ? 1.9 : 1;
        for (let i = 0; i < BODY.points; i++) {
            const behind = math.lerp(i / (BODY.points - 1), BODY.from, BODY.to);
            const { pos, dir } = dragonAt(spine, behind, scale);
            const far = math.clamp(behind / DragonShape.length, 0, 1);
            const wave = Math.sin(behind * 0.27 - this.time * 4.6 * wild) * far ** 1.4 * 1.05 * swim * wild * scale;
            const x = pos.x - origin.x - dir.y * wave;
            const y = pos.y - origin.y + dir.x * wave;
            this.bodyPoints[i].set((x * PPU.body) / size, (-y * PPU.body) / size);
            this.shadowPoints[i].set(
                (x * PPU.body * this.silhouettes!.scale) / size,
                (-y * PPU.body * this.silhouettes!.scale) / size,
            );
        }
        const body = this.body!;
        const glow = this.bodyGlow!;
        body.scale.set(size / PPU.body);
        glow.scale.set(size / PPU.glow);
        // (the glow is half as big: its points have to be, too)
        const half = PPU.glow / PPU.body;
        (glow.geometry as PIXI.RopeGeometry).points = this.bodyPoints.map((p) =>
            new PIXI.Point(p.x * half, p.y * half)
        );

        const neck = dragonAt(spine, -DragonShape.head, scale);
        const heading = dragonHeading(spine);
        const nod = Math.sin(this.time * 2.1) * 0.05 * swim + Math.sin(this.time * 31) * 0.02 * this.breath;
        const headScale = size * DragonShape.headSize;
        for (const [s, ppu] of [[this.head, PPU.body], [this.headGlow, PPU.glow]] as const) {
            s.position.set(neck.pos.x - origin.x, -(neck.pos.y - origin.y));
            s.rotation = -Math.atan2(heading.y, heading.x) + nod;
            s.scale.set(headScale / ppu);
        }

        // the wings: this picture and the next, stretched to the same span so nothing jumps
        const p = math.lerp(this.glide, this.flap, this.nearestGlide()) * WING_FRAMES;
        const i = ((Math.floor(p) % WING_FRAMES) + WING_FRAMES) % WING_FRAMES;
        const j = (i + 1) % WING_FRAMES;
        const f = p - Math.floor(p);
        const span = math.lerp(f, WING_SPAN[i], WING_SPAN[j]);
        const shoulder = dragonAt(spine, DragonShape.shoulder, scale);
        const turn = -Math.atan2(shoulder.dir.y, shoulder.dir.x);
        const crumple = this.phase === DragonPhase.Falling
            ? 0.72 + 0.1 * Math.sin(this.time * 17)
            : this.phase === DragonPhase.Down
            ? 0.82
            : 1;
        this.wings.forEach((wing, k) => {
            const off = v2.mul(v2.perp(shoulder.dir), wing.side * DragonShape.wingGap * size);
            const x = shoulder.pos.x + off.x - origin.x;
            const y = shoulder.pos.y + off.y - origin.y;
            // swept back in a dive; one side then the other as it tumbles
            const limp = this.phase === DragonPhase.Falling ? 0.16 * Math.sin(this.time * 9 + k * 2) : 0;
            const angle = turn - wing.side * (this.sweep + limp);
            const place = (s: PIXI.Sprite, frame: number, alpha: number) => {
                s.texture = this.frames[frame];
                s.position.set(x, -y);
                s.rotation = angle;
                s.scale.set(size / PPU.wing, (wing.side * size * crumple * span) / WING_SPAN[frame] / PPU.wing);
                s.alpha = alpha;
                s.visible = alpha > 0.01;
            };
            place(wing.under, i, 1);
            place(wing.over, j, f);
            const s = this.shadowWings[k];
            const frame = f < 0.5 ? i : j;
            s.texture = this.silhouettes!.get(this.frames[frame]);
            s.position.set(x, -y);
            s.rotation = angle;
            const soft = PPU.wing * this.silhouettes!.scale;
            s.scale.set(size / soft, (wing.side * size * crumple * span) / WING_SPAN[frame] / soft);
        });

        // shot: it flashes pale for a moment; on the ground it goes dark, then burns up from inside
        const dying = this.phase === DragonPhase.Down ? math.clamp((this.phaseTime - 0.9) / 1.6, 0, 1) : 0;
        const flash = this.flinch * 0.5;
        const tint = util.lerpColor(flash, 0xffffff, 0xaeeaff);
        this.head.tint = body.tint = tint;
        for (const wing of this.wings) wing.under.tint = wing.over.tint = tint;
        glow.alpha = math.clamp(0.35 + 0.15 * Math.sin(this.time * 2.6) + this.breath * 0.6 + flash + dying * 2, 0, 1);
        this.headGlow.alpha = math.clamp(0.5 + this.breath + dying, 0, 1);

        // through a roof you are under, it is only a shade
        const alpha = activePlayer.layer === 0 && this.roofless(map, activePlayer) ? 1 : 0.35;
        this.container.alpha = math.lerp(0.12, this.container.alpha, alpha);
        this.container.position.set(screen.x, screen.y);
        this.container.scale.set(zoom);
        this.container.visible = true;
        renderer.addPIXIObj(this.container, SKY_LAYER, Z.dragon, 0);

        this.drawShadow(camera, renderer, scale, size, neck.pos, heading, nod);
    }

    /** the flap position to glide with, the short way round from here */
    private nearestGlide() {
        const d = GLIDE - this.flap;
        return d > 0.5 ? GLIDE - 1 : d < -0.5 ? GLIDE + 1 : GLIDE;
    }

    private roofless(map: Map, player: Player) {
        const spot = collider.createCircle(player.m_visualPos, 0.5);
        for (const b of map.m_buildingPool.m_getPool()) {
            // (an open camp has none)
            if (!b.active || b.ceilingDead || b.layer !== 0 || !b.imgs.some((i) => i.isCeiling)) continue;
            for (const region of b.ceiling.zoomRegions) {
                if (region.zoomIn && coldet.test(region.zoomIn, spot)) return false;
            }
        }
        return true;
    }

    /** all of it in black on one small picture, so where wing and body overlap it is not darker */
    private drawShadow(
        camera: Camera,
        renderer: Renderer,
        scale: number,
        size: number,
        neck: Vec2,
        heading: Vec2,
        nod: number,
    ) {
        const { spine } = this;
        const middle = dragonAt(spine, 9, scale).pos;
        const origin = spine[0];
        this.shadowBody!.scale.set(size / (PPU.body * this.silhouettes!.scale));
        this.shadowHead.position.set(neck.x - origin.x, -(neck.y - origin.y));
        this.shadowHead.rotation = -Math.atan2(heading.y, heading.x) + nod;
        this.shadowHead.scale.set((size * DragonShape.headSize) / (PPU.body * this.silhouettes!.scale));
        this.shadowStage.scale.set(SHADOW_PPU);
        const half = (SHADOW_SIZE * SHADOW_PPU) / 2;
        this.shadowStage.position.set(
            half - (middle.x - origin.x) * SHADOW_PPU,
            half + (middle.y - origin.y) * SHADOW_PPU,
        );
        this.renderer.render(this.shadowStage, { renderTexture: this.shadowTexture!, clear: true });

        const up = Math.max(this.height, 0.05);
        const at = camera.m_pointToScreen(v2.add(middle, v2.create(SHADOW.x * up, SHADOW.y * up)));
        this.shadow.position.set(at.x, at.y);
        // (smaller than the beast itself, which is nearer to you)
        this.shadow.scale.set((camera.m_z() / SHADOW_PPU) * (DragonShape.size / scale) * (1 + 0.12 * up));
        this.shadow.alpha = 0.42 - 0.16 * Math.min(1, up);
        this.shadow.visible = true;
        renderer.addPIXIObj(this.shadow, SKY_LAYER, Z.shadow, 0);
    }

    /** the marked strip on the snow, with arrows running the way it comes */
    private drawStrip(dt: number, camera: Camera, renderer: Renderer, activePlayer: Player) {
        const { strike, strip } = this;
        if (!strike || (activePlayer.layer & 1) !== 0) {
            strip.visible = false;
            return;
        }
        this.strikeAge += dt;
        const length = v2.distance(strike.from, strike.to);
        const half = DragonBreath.halfWidth;
        const show = math.clamp(this.strikeAge / 0.22, 0, 1);
        const near = 1 - math.clamp(strike.time / 1.4, 0, 1);
        const pulse = 0.5 + 0.5 * Math.sin(this.strikeAge * (9 + 9 * near));

        strip.clear();
        // (opens from the middle)
        const wide = half * (0.35 + 0.65 * show);
        strip.beginFill(0x1f86ff, 0.13 + 0.1 * pulse * near);
        strip.drawRoundedRect(0, -wide, length, wide * 2, 2.2);
        strip.endFill();
        strip.lineStyle({ width: 0.42, color: 0x0b62f0, alpha: 0.55 + 0.4 * pulse });
        strip.drawRoundedRect(0, -wide, length, wide * 2, 2.2);
        const gap = 7.2;
        const run = (this.strikeAge * 15) % gap;
        for (let x = run - gap; x < length; x += gap) {
            const a = math.clamp(Math.min(x, length - x) / 6, 0, 1);
            if (a <= 0) continue;
            strip.lineStyle({
                width: 0.95,
                color: 0x1670ff,
                alpha: a * (0.5 + 0.3 * pulse),
                cap: PIXI.LINE_CAP.ROUND,
                join: PIXI.LINE_JOIN.ROUND,
            });
            strip.moveTo(x - 2.3, -wide * 0.52);
            strip.lineTo(x, 0);
            strip.lineTo(x - 2.3, wide * 0.52);
        }
        const at = camera.m_pointToScreen(strike.from);
        const way = v2.sub(strike.to, strike.from);
        strip.position.set(at.x, at.y);
        strip.rotation = -Math.atan2(way.y, way.x);
        strip.scale.set(camera.m_z());
        strip.alpha = show;
        strip.visible = true;
        // on the ground: under everybody's feet, under trees and roofs
        renderer.addPIXIObj(strip, 0, 9, 9);

        if (!this.warned && strike.time > 0.25 && !activePlayer.m_netData.m_dead && activePlayer.layer === 0) {
            this.warned = true;
            if (onDragonStrip(activePlayer.m_visualPos, strike.from, strike.to, 1.5)) {
                this.announcer.show({
                    text: "GET OFF THE STRIP!",
                    from: "#ffffff",
                    to: "#58c6ff",
                    sub: "THE DRAGON IS DIVING AT YOU",
                    duration: 1.5,
                    priority: 2,
                });
            }
        }
    }

    // ------------------------------------------------------------ frost, snow, ice

    private breathe(
        dt: number,
        camera: Camera,
        particleBarn: ParticleBarn,
        frostBreath: FrostBreath,
        renderer: Renderer,
        seen: boolean,
    ) {
        const mouth = dragonMouth(this.spine, this.height);
        if (this.breathing && !this.breathSound) {
            this.breathSound = this.audioManager.playSound("dragon_breath_01", {
                channel: "sfx",
                soundPos: mouth.pos,
                rangeMult: 1.8,
                fallOff: 1.2,
                layer: 0,
            });
        } else if (this.breathSound) {
            this.audioManager.updateSound(this.breathSound, "sfx", mouth.pos, {
                rangeMult: 1.8,
                fallOff: 1.2,
                layer: 0,
            });
            if (!this.breathing && this.breath < 0.05) this.breathSound = null;
        }
        const speed = v2.distance(this.from[0], this.to[0]) / Math.max(camera.m_interpInterval || 0.03, 0.01);
        const carried = math.clamp(speed, 20, 45);
        frostBreath.roar(
            dt,
            mouth,
            seen ? this.breath : 0,
            this.breathing && seen,
            carried,
            SKY_LAYER,
            Z.breath,
            camera,
            renderer,
        );
        if (!this.breathing || !seen) return;
        const front = v2.add(mouth.pos, v2.mul(mouth.dir, DragonBreath.reach * 0.62));
        camera.m_addShake(front, 0.42);

        // splinters of ice in it, and where it hits the ground, the snow flies
        this.frostTicker += dt;
        const every = perfMode.enabled ? 1 / 12 : 1 / 45;
        while (this.frostTicker > every) {
            this.frostTicker -= every;
            const side = util.random(-1, 1);
            particleBarn.addParticle(
                "dragonShard",
                SKY_LAYER,
                v2.add(mouth.pos, v2.mul(mouth.dir, util.random(-0.4, 1.6))),
                v2.mul(v2.rotate(mouth.dir, side * 0.27), carried + util.random(30, 60)),
                1,
                Math.random() * Math.PI * 2,
                null,
                Z.breath + 1,
            );
            if (!perfMode.enabled) {
                const spread = v2.mul(v2.perp(mouth.dir), side * DragonBreath.far);
                const to = v2.add(mouth.pos, v2.mul(mouth.dir, util.random(5, DragonBreath.reach)));
                particleBarn.addParticle(
                    Math.random() < 0.5 ? "sledSpray" : "geyserSteam",
                    0,
                    v2.add(to, spread),
                    v2.add(v2.mul(mouth.dir, util.random(6, 16)), v2.mul(spread, util.random(0.5, 1.6))),
                    util.random(0.7, 1.2),
                );
            }
        }
        lights.flash(front, 0, 15, 0x9fe6ff, 0.5, 0.08);
    }

    /** low over the ground it takes the snow with it; coming down it takes everything */
    private stirSnow(dt: number, camera: Camera, particleBarn: ParticleBarn, seen: boolean, before: number) {
        const { phase, spine } = this;
        const scale = dragonScale(this.height);
        const down = phase === DragonPhase.Down;
        if (phase === DragonPhase.Falling && seen) {
            // bits of ice and a trail of frost
            this.dustTicker -= dt;
            if (this.dustTicker <= 0) {
                this.dustTicker = 0.022;
                const { pos } = dragonAt(spine, util.random(-2, 20), scale);
                particleBarn.addParticle(
                    Math.random() < 0.6 ? "geyserSteam" : "iceShard",
                    SKY_LAYER,
                    pos,
                    v2.randomUnit(util.random(2, 9)),
                    util.random(0.7, 1.5),
                    Math.random() * Math.PI * 2,
                    null,
                    Z.breath,
                );
            }
        }
        if (down && before === 0) {
            this.audioManager.playSound("dragon_crash_01", {
                channel: "sfx",
                soundPos: spine[0],
                rangeMult: 3,
                fallOff: 1,
                layer: 0,
            });
            // the whole length of it goes into the snow at once
            this.furrow.start();
            for (let behind = 19; behind > 1; behind -= 1) {
                const { pos, dir } = dragonAt(spine, behind, scale);
                this.furrow.plough(pos, dir, behind > 12 ? 1 - (behind - 12) * 0.07 : 1);
            }
            if (seen) this.impact(camera, particleBarn, spine, scale);
        }
        const sliding = down && this.phaseTime < SLIDE_TIME;
        if (sliding) {
            const { pos, dir } = dragonAt(spine, 1, scale);
            this.furrow.plough(pos, dir);
            const force = 1 - this.phaseTime / SLIDE_TIME;
            camera.m_addShake(spine[0], 3 * force);
            // a wave of snow in front of its chest
            this.waveTicker += dt;
            for (; seen && this.waveTicker > 0; this.waveTicker -= perfMode.enabled ? 0.09 : 0.014) {
                const side = util.random(-1, 1);
                const out = v2.rotate(dir, side * 1.5);
                particleBarn.addParticle(
                    "dragonDust",
                    0,
                    v2.add(pos, v2.mul(out, util.random(1.5, 3.2))),
                    v2.mul(out, util.random(6, 20) * (0.35 + force)),
                    util.random(0.55, 1) * (0.5 + 0.5 * force),
                    0,
                );
            }
        } else if (down && before < SLIDE_TIME) {
            const { pos, dir } = dragonAt(spine, 0.5, scale);
            this.furrow.bow(pos, dir);
        }
        const low = this.flying && this.height < 0.5;
        if (!seen || (!sliding && !low) || perfMode.enabled) return;
        this.dustTicker -= dt;
        if (this.dustTicker > 0) return;
        this.dustTicker = sliding ? 0.012 : 0.03;
        const behind = sliding ? util.random(-5, 6) : util.random(2, 14);
        const { pos, dir } = dragonAt(spine, behind, scale);
        const side = Math.random() < 0.5 ? 1 : -1;
        const out = v2.mul(v2.perp(dir), side);
        const off = sliding ? 1.8 : util.random(3, 11);
        particleBarn.addParticle(
            Math.random() < 0.75 ? "sledSpray" : "sledClod",
            0,
            v2.add(pos, v2.mul(out, off)),
            v2.add(v2.mul(out, util.random(5, sliding ? 18 : 10)), v2.mul(dir, sliding ? util.random(4, 16) : -4)),
            sliding ? util.random(1.3, 2.4) : util.random(0.8, 1.5),
        );
    }

    /** it hits the ground: snow by the ton, a shock through it, splinters off its scales */
    private impact(camera: Camera, particleBarn: ParticleBarn, spine: Vec2[], scale: number) {
        const count = perfMode.enabled ? 14 : 64;
        for (let i = 0; i < count; i++) {
            const { pos, dir } = dragonAt(spine, util.random(-3, 20), scale);
            const out = v2.mul(v2.perp(dir), Math.random() < 0.5 ? 1 : -1);
            particleBarn.addParticle(
                "dragonDust",
                0,
                v2.add(pos, v2.mul(out, util.random(1, 3))),
                v2.add(v2.mul(out, util.random(8, 34)), v2.mul(dir, util.random(-2, 14))),
                util.random(0.7, 1.35),
                0,
            );
        }
        for (let i = 0; i < count; i++) {
            const { pos, dir } = dragonAt(spine, util.random(-3, 20), scale);
            const out = v2.mul(v2.perp(dir), Math.random() < 0.5 ? 1 : -1);
            particleBarn.addParticle(
                i % 3 ? "sledClod" : "dragonChunk",
                0,
                v2.add(pos, v2.mul(out, 1.5)),
                v2.add(v2.mul(out, util.random(10, 36)), v2.mul(dir, util.random(2, 18))),
                util.random(0.9, 2),
            );
        }
        if (!perfMode.enabled) {
            for (const [k, size] of [[1, 4.2], [2, 3], [0, 2.6]] as const) {
                particleBarn.addParticle("explosionShockwave", 0, spine[k], v2.create(0, 0), size, 0, null);
            }
        }
        lights.flash(spine[1], 0, 34, 0xbdf2ff, 1, 0.6);
        camera.m_addShake(spine[1], 3.4);
    }

    /** to pieces: the whole length of it, and it is over */
    private shatter(camera: Camera, particleBarn: ParticleBarn) {
        const spine = this.to;
        if (!spine.length) return;
        const scale = dragonScale(0);
        this.audioManager.playSound("dragon_shatter_01", {
            channel: "sfx",
            soundPos: spine[1],
            rangeMult: 2.4,
            fallOff: 1,
            layer: 0,
        });
        camera.m_addShake(spine[1], 1.6);
        const count = perfMode.enabled ? 40 : 130;
        for (let i = 0; i < count; i++) {
            const { pos, dir } = dragonAt(spine, util.random(-5, 30), scale);
            const out = v2.rotate(v2.perp(dir), Math.random() * Math.PI * 2);
            particleBarn.addParticle(
                i % 7 === 0 ? "geyserSteam" : i % 3 ? "dragonChunk" : "iceShard",
                0,
                v2.add(pos, v2.mul(out, util.random(0, 1.6))),
                v2.mul(out, util.random(3, 24)),
                util.random(0.9, 1.6),
            );
        }
        if (!perfMode.enabled) {
            for (let i = 0; i < 26; i++) {
                const { pos } = dragonAt(spine, util.random(-3, 24), scale);
                particleBarn.addParticle(
                    "dragonDust",
                    0,
                    pos,
                    v2.randomUnit(util.random(3, 16)),
                    util.random(0.5, 1),
                    0,
                );
            }
            for (const k of [0, 2, 4]) {
                particleBarn.addParticle("explosionShockwave", 0, spine[k], v2.create(0, 0), 2.4, 0, null);
            }
        }
        // it leaves its cold in the ground
        for (const behind of [1, 7, 13, 18.5]) {
            this.furrow.ice(dragonAt(spine, behind, scale).pos, util.random(0.5, 0.68) * (behind > 15 ? 0.75 : 1));
        }
        for (const k of [0, 2, 4]) lights.flash(spine[k], 0, 20, 0xaef0ff, 1, 0.6);
        this.to = [];
    }
}
