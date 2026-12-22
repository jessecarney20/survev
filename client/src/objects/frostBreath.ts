import * as PIXI from "pixi.js-legacy";
import { GameObjectDefs } from "../../../shared/defs/register.ts";
import type { Bullet } from "../../../shared/net/updateMsg.ts";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { AudioManager } from "../audioManager.ts";
import type { Camera } from "../camera.ts";
import { lights } from "../daylight.ts";
import type { IceDragon } from "../iceDragon.ts";
import type { Map as GameMap } from "../map.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { getPuffs, loadFrost } from "./frostArt.ts";
import { PUFF } from "./frostSheet.ts";
import { cloudWay, firstWall, type Meeting } from "./frostWay.ts";
import type { ParticleBarn } from "./particles.ts";
import type { Player, PlayerBarn } from "./player.ts";
import type { VehicleBarn } from "./vehicle.ts";
import { MachineLoops } from "./vehicleArt.ts";

//
// Frozen breath: the Frostmaw's, and the Ice Dragon's, whose head it is made of. The
// server sends the gun's as bullets, a puff every few hundredths of a second
// (server/src/game/objects/bullet.ts, breathe()). Here they only say that somebody is
// breathing: for as long as they come, clouds of ice roll out of the muzzle that is on
// the screen, widen on their way, and spread along the first wall they meet.
//

const Z_BREATH = 22;

/** how the clouds of one breath roll */
interface Roll {
    /** units a second, until they slow down */
    speed: number;
    /** how far they get */
    reach: number;
    life: number;
    /** how wide a cloud is at the start, and by how much it widens every unit */
    narrow: number;
    widen: number;
    zOrd: number;
}

/** the gun's: as fast as its bullets, and as far, with what they still roll on */
const GUN: Roll = { speed: 38, reach: 17, life: 0.8, narrow: 0.42, widen: 0.115, zOrd: Z_BREATH };

let jetTexture: PIXI.Texture | null = null;
/** what shoots out of the jaws: a cone of white cold with streaks in it */
function getJetTexture() {
    if (!jetTexture) {
        const w = 256;
        const h = 96;
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const g = canvas.getContext("2d")!;
        const img = g.createImageData(w, h);
        for (let y = 0; y < h; y++) {
            for (let x = 0; x < w; x++) {
                const u = (x + 0.5) / w;
                const v = Math.abs((y + 0.5) / h - 0.5) * 2;
                const wide = 0.13 + 0.8 * Math.pow(u, 0.85);
                const across = math.clamp(1 - v / wide, 0, 1);
                const lane = ((y + 0.5) / h - 0.5) / wide;
                const streaks = 0.72 + 0.28 * Math.sin(lane * 23 + Math.sin(u * 9) * 0.7) * Math.sin(lane * 9 + 1.3);
                const a = Math.pow(across, 0.9) * Math.pow(1 - u, 1.15) * (streaks + (1 - streaks) * (1 - u) ** 3);
                const core = math.clamp(across * 1.7 - 0.35 - u * 0.5, 0, 1);
                const i = (y * w + x) * 4;
                img.data[i] = 96 + 154 * core;
                img.data[i + 1] = 205 + 48 * core;
                img.data[i + 2] = 255;
                img.data[i + 3] = 255 * math.clamp(a * 1.5, 0, 1);
            }
        }
        g.putImageData(img, 0, 0);
        jetTexture = PIXI.Texture.from(canvas);
    }
    return jetTexture;
}

interface Puff {
    active: boolean;
    /** when it was made: the young ones are drawn on top */
    order: number;
    sprite: PIXI.Sprite;
    film: PIXI.Texture[];
    layer: number;
    from: Vec2;
    dir: Vec2;
    age: number;
    life: number;
    size: number;
    roll: Roll;
    turn: number;
    /** how far it can go until it meets a wall, and where it goes then */
    free: number;
    along: Vec2;
}

/** somebody who is breathing frost */
interface Stream {
    id: number;
    /** since their last puff */
    quiet: number;
    /** 0 to 1: how much comes out */
    on: number;
    owed: number;
    glints: number;
    light: number;
    time: number;
    seed: number;
    /** puffs that came since the last frame */
    shots: number;
    weapon: string;
    layer: number;
    pos: Vec2;
    jets: PIXI.Container;
    loops: MachineLoops;
}

export class FrostBreath {
    private puffs: Puff[] = [];
    private streams = new Map<number, Stream>();
    private count = 0;
    /** out of the dragon's mouth */
    private maw: PIXI.Container | null = null;
    private mawOwed = 0;
    private mawTime = 0;

    constructor() {
        loadFrost();
    }

    /** true if this bullet is a puff of frost: then there is nothing else to draw or to hear for it */
    take(bullet: Bullet) {
        if (!GameObjectDefs.typeToDef(bullet.bulletType, "bullet").frost) return false;
        let stream = this.streams.get(bullet.playerId);
        if (!stream) {
            stream = {
                id: bullet.playerId,
                quiet: 99,
                on: 0,
                owed: 0,
                glints: 0,
                light: 0,
                time: 0,
                seed: Math.random() * 100,
                shots: 0,
                weapon: bullet.shotSourceType,
                layer: bullet.layer,
                pos: v2.copy(bullet.pos),
                jets: new PIXI.Container(),
                loops: new MachineLoops(),
            };
            this.addJets(stream.jets);
            this.streams.set(bullet.playerId, stream);
        }
        stream.shots++;
        stream.layer = bullet.layer;
        stream.weapon = bullet.shotSourceType;
        return true;
    }

    private addJets(jets: PIXI.Container) {
        for (let i = 0; i < 2; i++) {
            const jet = new PIXI.Sprite(getJetTexture());
            jet.anchor.set(0, 0.5);
            jets.addChild(jet);
        }
    }

    /** a cloud on its way */
    private puff(from: Vec2, dir: Vec2, layer: number, size: number, wall: Meeting | null, passed: number, roll = GUN) {
        const films = getPuffs();
        if (!films) return;
        let p = this.puffs.find((x) => !x.active);
        if (!p) {
            const sprite = new PIXI.Sprite();
            sprite.anchor.set(0.5, 0.5);
            p = { sprite } as Puff;
            this.puffs.push(p);
        }
        p.active = true;
        p.order = this.count++;
        p.film = films[p.order % films.length];
        p.layer = layer;
        p.from = v2.copy(from);
        p.dir = v2.copy(dir);
        p.age = passed;
        p.life = roll.life * util.random(0.85, 1.12);
        p.roll = roll;
        p.size = size * util.random(0.85, 1.2);
        // (lit from the top left of the screen: no more than a slight turn)
        p.turn = util.random(-0.6, 0.6);
        p.free = Infinity;
        if (wall) {
            // it spreads to both sides, mostly to the one it was going to anyway
            const side = v2.perp(wall.normal);
            const lean = v2.dot(side, dir) + util.random(-0.7, 0.7);
            p.free = wall.dist;
            p.along = v2.add(
                v2.mul(side, Math.sign(lean) * util.random(0.25, 0.7)),
                v2.mul(wall.normal, util.random(0.05, 0.3)),
            );
        }
    }

    m_free() {
        for (const stream of this.streams.values()) {
            stream.loops.stop();
            stream.jets.destroy({ children: true });
        }
        this.streams.clear();
        this.maw?.destroy({ children: true });
        this.maw = null;
        for (const p of this.puffs) p.sprite.destroy();
        this.puffs.length = 0;
    }

    m_update(
        dt: number,
        activeId: number,
        playerBarn: PlayerBarn,
        vehicleBarn: VehicleBarn,
        map: GameMap,
        camera: Camera,
        renderer: Renderer,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        dragon: IceDragon | null,
    ) {
        for (const stream of this.streams.values()) {
            const player = playerBarn.getPlayerById(stream.id);
            this.blow(
                dt,
                stream,
                player,
                stream.id === activeId,
                vehicleBarn,
                map,
                camera,
                renderer,
                particleBarn,
                audioManager,
                dragon,
            );
            if (stream.on <= 0 && stream.quiet > 0.5) {
                stream.loops.stop();
                stream.jets.destroy({ children: true });
                this.streams.delete(stream.id);
            }
        }
        for (const p of this.puffs) {
            if (p.active) this.roll(dt, p, camera, renderer);
        }
    }

    private blow(
        dt: number,
        stream: Stream,
        player: Player | null | undefined,
        isActive: boolean,
        vehicleBarn: VehicleBarn,
        map: GameMap,
        camera: Camera,
        renderer: Renderer,
        particleBarn: ParticleBarn,
        audioManager: AudioManager,
        dragon: IceDragon | null,
    ) {
        const gun = GameObjectDefs.typeToDef(stream.weapon, "gun");
        const channel = isActive ? "activePlayer" : "otherPlayers";
        if (stream.shots > 0) {
            if (stream.quiet > 0.45) {
                audioManager.playSound(gun.sound.shoot, {
                    channel,
                    soundPos: stream.pos,
                    layer: stream.layer,
                    filter: "muffled",
                });
            }
            stream.quiet = 0;
            // the gun shakes in their hands
            player?.addRecoil(gun.worldImg.recoil, true, true);
            stream.shots = 0;
        } else {
            stream.quiet += dt;
        }
        const alive = !!player && player.active && !player.m_netData.m_dead;
        const breathing = stream.quiet < 0.16 && alive;
        const before = stream.on;
        stream.on = math.clamp(stream.on + dt * (breathing ? 11 : -9), 0, 1);
        stream.time += dt;
        if (before > 0 && stream.on <= 0) {
            audioManager.playSound("frostmaw_breath_end_01", {
                channel,
                soundPos: stream.pos,
                layer: stream.layer,
                filter: "muffled",
            });
        }

        if (player) {
            // (where the gun points on the screen: your own turns with the mouse, ahead of the server)
            const turn = player.bodyContainer.rotation;
            const aim = v2.create(Math.cos(turn), -Math.sin(turn));
            const muzzle = v2.add(player.m_visualPos, v2.mul(aim, gun.barrelLength));
            stream.pos = muzzle;
            const layer = player.renderLayer;

            if (breathing) {
                const mid = player.m_visualPos;
                const every = perfMode.enabled ? 1 / 20 : 1 / 58;
                stream.owed = Math.min(stream.owed + dt, 0.2);
                while (stream.owed > every) {
                    stream.owed -= every;
                    // it waves about a little, like water from a hose, and every cloud finds its own way
                    const t = stream.time * 6.5 + stream.seed;
                    const wave = Math.sin(t) * 0.035 + Math.sin(t * 2.3) * 0.03;
                    const dir = v2.rotate(aim, wave + util.random(-0.1, 0.1));
                    const wall = firstWall(
                        mid,
                        v2.add(mid, v2.mul(dir, gun.barrelLength + GUN.reach + 1)),
                        player.layer,
                        stream.id,
                        {
                            walls: map.m_obstaclePool.m_getPool(),
                            vehicles: vehicleBarn.vehiclePool.m_getPool(),
                            dragon,
                        },
                    );
                    if (wall) wall.dist = Math.max(0, wall.dist - gun.barrelLength - 0.35);
                    this.puff(
                        wall && wall.dist <= 0 ? wall.point : muzzle,
                        dir,
                        layer,
                        perfMode.enabled ? 1.25 : 1,
                        wall,
                        stream.owed,
                    );
                }
                stream.glints -= dt;
                if (stream.glints <= 0 && !perfMode.enabled) {
                    stream.glints = 0.045;
                    particleBarn.addParticle(
                        "frostGlint",
                        layer,
                        v2.add(muzzle, v2.mul(aim, util.random(0, 2))),
                        v2.mul(v2.rotate(aim, util.random(-0.16, 0.16)), util.random(18, 34)),
                        1,
                        Math.random() * Math.PI * 2,
                        null,
                        Z_BREATH + 1,
                    );
                }
                stream.light -= dt;
                if (stream.light <= 0) {
                    stream.light = 0.045;
                    lights.flash(
                        v2.add(muzzle, v2.mul(aim, 4)),
                        player.layer,
                        util.random(9.5, 11),
                        0x7fd8ff,
                        0.5,
                        0.09,
                    );
                }
                if (isActive) camera.m_addShake(player.m_visualPos, 0.035);
            }

            this.drawJets(stream.jets, muzzle, turn, stream.on, stream.time, 5.6, 2.5, camera);
            if (stream.jets.visible) renderer.addPIXIObj(stream.jets, layer, Z_BREATH, Number.MAX_SAFE_INTEGER);
        } else {
            stream.jets.visible = false;
        }

        const { on } = stream;
        const flutter = 1 + 0.03 * Math.sin(stream.time * 5.1);
        stream.loops.update(
            dt,
            audioManager,
            stream.pos,
            [{ name: "frostmaw_breath_loop_01", volume: on, rate: (0.86 + 0.14 * on) * flutter }],
            1.15,
            stream.layer,
        );
    }

    /** the white cold right in front of the jaws, `long` and `wide` in units */
    private drawJets(
        jets: PIXI.Container,
        mouth: Vec2,
        turn: number,
        on: number,
        time: number,
        long: number,
        wide: number,
        camera: Camera,
    ) {
        jets.visible = on > 0;
        if (!jets.visible) return;
        const at = camera.m_pointToScreen(mouth);
        jets.position.set(at.x, at.y);
        jets.rotation = turn;
        jets.alpha = on;
        for (let i = 0; i < jets.children.length; i++) {
            const jet = jets.children[i] as PIXI.Sprite;
            const flicker = 1 + 0.14 * Math.sin(time * (47 + 16 * i) + i * 2) + util.random(-0.07, 0.07);
            jet.scale.set(
                camera.m_scaleToScreen(long * on * flicker) / jet.texture.width,
                (camera.m_scaleToScreen(wide * (0.8 + 0.2 * flicker)) / jet.texture.height) * (i ? -1 : 1),
            );
            jet.alpha = i ? 0.55 : 0.8;
        }
    }

    /**
     * the Ice Dragon's, once a frame while it is here: `on` (0 to 1) is how much comes out,
     * `carried` how fast it flies, which the clouds do as well
     */
    roar(
        dt: number,
        mouth: { pos: Vec2; dir: Vec2 },
        on: number,
        breathing: boolean,
        carried: number,
        layer: number,
        zOrd: number,
        camera: Camera,
        renderer: Renderer,
    ) {
        if (!this.maw) this.addJets(this.maw = new PIXI.Container());
        this.mawTime += dt;
        const turn = -Math.atan2(mouth.dir.y, mouth.dir.x);
        this.drawJets(this.maw, mouth.pos, turn, on < 0.03 ? 0 : on, this.mawTime, 13, 7, camera);
        if (this.maw.visible) renderer.addPIXIObj(this.maw, layer, zOrd, Number.MAX_SAFE_INTEGER);
        if (!breathing) return;
        // so fast that they are at the end of its reach (dragonShape.ts) before it is there itself
        const roll: Roll = {
            speed: carried + 58,
            reach: 17 + carried * 0.42,
            life: 1.15,
            narrow: 0.95,
            widen: 0.095,
            zOrd,
        };
        const every = perfMode.enabled ? 1 / 32 : 1 / 100;
        this.mawOwed = Math.min(this.mawOwed + dt, 0.2);
        while (this.mawOwed > every) {
            this.mawOwed -= every;
            const wave = Math.sin(this.mawTime * 7) * 0.04;
            const dir = v2.rotate(mouth.dir, wave + util.random(-0.2, 0.2));
            this.puff(mouth.pos, dir, layer, perfMode.enabled ? 1.3 : 1, null, this.mawOwed, roll);
        }
    }

    private roll(dt: number, p: Puff, camera: Camera, renderer: Renderer) {
        p.age += dt;
        const { sprite, film } = p;
        const { speed, reach, narrow, widen, zOrd } = p.roll;
        if (p.age >= p.life) {
            p.active = sprite.visible = false;
            return;
        }
        const way = reach * cloudWay((p.age * speed) / reach);
        const over = Math.max(0, way - p.free);
        let pos = v2.add(p.from, v2.mul(p.dir, way - over));
        if (over > 0) pos = v2.add(pos, v2.mul(p.along, over));
        // narrow at the muzzle, as wide as the breath reaches at its end
        const rad = p.size * (narrow + widen * (way - over) + 0.16 * over);
        const t = p.age / p.life;
        sprite.texture = film[Math.min(film.length - 1, Math.floor(t * film.length))];
        const at = camera.m_pointToScreen(pos);
        const scale = camera.m_scaleToScreen(rad * PUFF.units) / PUFF.size;
        sprite.position.set(at.x, at.y);
        sprite.scale.set(scale, scale);
        sprite.rotation = p.turn * (0.4 + t);
        // (whoever stands in it must still be seen)
        sprite.alpha = Math.min(1, p.age * 30) * math.remap(t, 0.1, 0.45, 0.94, 0.56);
        sprite.visible = true;
        renderer.addPIXIObj(sprite, p.layer, zOrd, p.order);
    }
}
