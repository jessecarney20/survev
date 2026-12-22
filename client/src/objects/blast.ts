import * as PIXI from "pixi.js-legacy";
import { math } from "../../../shared/utils/math.ts";
import { util } from "../../../shared/utils/util.ts";
import { v2, type Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import { device } from "../device.ts";
import { perfMode } from "../perfMode.ts";
import type { Renderer } from "../renderer.ts";
import { BLASTS, SCORCH, SHEET } from "./blastSheet.ts";
import type { ParticleBarn } from "./particles.ts";

//
// Fire that was modelled in 3D and photographed picture by picture
// (client/art/prismfall3d/blast.py): the fireball of an explosion and the burning
// mane of a meteor. All of it lies on one sheet that loads while a match starts;
// until it is there explosions are the round flash they used to be.
//

type Kind = keyof typeof BLASTS;

let sheet: PIXI.BaseTexture | null = null;
const films: Partial<Record<Kind, PIXI.Texture[][]>> = {};

function loadSheet() {
    if (!sheet) {
        const small = perfMode.enabled || device.mobile;
        sheet = PIXI.BaseTexture.from(small ? SHEET.low : SHEET.url, { resolution: small ? 0.5 : 1 });
    }
    return sheet.valid;
}

let scorches: PIXI.Texture[] | null = null;

/** the crater a blast leaves in the snow, or null while the sheet is still on its way */
export function getScorch(n: number) {
    if (!loadSheet()) return null;
    const { size, spots } = SCORCH;
    scorches ??= [0, 2].map((i) => new PIXI.Texture(sheet!, new PIXI.Rectangle(spots[i], spots[i + 1], size, size)));
    return scorches[n % 2];
}

/** every version of a film, or null while the sheet is still on its way */
export function getFilms(kind: Kind) {
    if (!loadSheet()) return null;
    return (films[kind] ??= BLASTS[kind].films.map((spots) => {
        const pictures: PIXI.Texture[] = [];
        for (let i = 0; i < spots.length; i += 2) {
            const { w, h } = BLASTS[kind];
            pictures.push(new PIXI.Texture(sheet!, new PIXI.Rectangle(spots[i], spots[i + 1], w, h)));
        }
        return pictures;
    }));
}

/** a burning bit that flies out of an explosion and draws a line of smoke behind it */
interface Streamer {
    pos: Vec2;
    vel: Vec2;
    left: number;
    /** how far it still flies until it leaves the next bit of smoke */
    next: number;
}

class Blast {
    active = false;
    container = new PIXI.Container();
    pos = v2.create(0, 0);
    layer = 0;
    /** the fireball's radius when it is largest */
    rad = 1;
    ticker = 0;
    film: PIXI.Texture[] = [];
    streamers: Streamer[] = [];
    // one picture turning into the next: at sixty frames a second that is as smooth as a film
    private now = new PIXI.Sprite();
    private then = new PIXI.Sprite();

    constructor() {
        for (const sprite of [this.now, this.then]) {
            sprite.anchor.set(0.5, 0.5);
            this.container.addChild(sprite);
        }
    }

    init(film: PIXI.Texture[], pos: Vec2, layer: number, rad: number, tint: number) {
        this.active = true;
        this.film = film;
        this.pos = v2.copy(pos);
        this.layer = layer;
        this.rad = rad;
        this.ticker = 0;
        this.now.tint = this.then.tint = tint;
        // (its smoke is lit from the top left of the screen: no more than a slight turn)
        this.container.rotation = util.random(-0.4, 0.4);
        this.container.visible = true;
        this.streamers.length = 0;
    }

    update(dt: number, camera: Camera, particleBarn: ParticleBarn) {
        const { times, units } = BLASTS.fire;
        this.ticker += dt;
        const last = times.length - 1;
        if (this.ticker >= times[last]) {
            this.active = this.container.visible = false;
            return;
        }
        let i = 0;
        while (i < last - 1 && times[i + 1] <= this.ticker) i++;
        const t = math.clamp((this.ticker - times[i]) / (times[i + 1] - times[i]), 0, 1);
        this.now.texture = this.film[i];
        this.then.texture = this.film[i + 1];
        this.then.visible = !perfMode.enabled;
        this.then.alpha = t;
        // whoever stands in the smoke must still be seen
        const age = this.ticker / times[last];
        this.container.alpha = math.remap(age, 0.22, 0.6, 1, 0.62);

        const at = camera.m_pointToScreen(this.pos);
        const scale = (camera.m_scaleToScreen(this.rad * units)) / BLASTS.fire.w;
        this.container.position.set(at.x, at.y);
        this.container.scale.set(scale, scale);

        for (const s of this.streamers) {
            if (s.left <= 0) continue;
            s.left -= dt;
            s.vel = v2.mul(s.vel, 1 / (1 + dt * 2.2));
            const way = v2.normalizeSafe(s.vel);
            const step = v2.length(s.vel) * dt;
            const size = math.clamp(s.left * 2, 0.35, 1) * math.clamp(this.rad / 8, 0.5, 1.4);
            for (s.next -= step; s.next <= 0; s.next += 0.42 * size) {
                // (so close together that it is a line and not a row of dots)
                const at = v2.add(s.pos, v2.mul(way, step + s.next));
                particleBarn.addParticle("blastTrail", this.layer, at, v2.mul(s.vel, 0.05), size);
            }
            s.pos = v2.add(s.pos, v2.mul(way, step));
            if (s.left > 0.28) particleBarn.addParticle("blastFlame", this.layer, s.pos, v2.mul(s.vel, 0.3), size);
        }
    }
}

export class BlastBarn {
    private blasts: Blast[] = [];

    constructor(private renderer: Renderer) {
        // the first explosion should already be a good one
        getFilms("fire");
    }

    /** false: the pictures are not there yet */
    add(pos: Vec2, layer: number, rad: number, particleBarn: ParticleBarn, tint = 0xffffff) {
        const versions = getFilms("fire");
        if (!versions) return false;
        let blast = this.blasts.find((b) => !b.active);
        if (!blast) {
            blast = new Blast();
            this.blasts.push(blast);
        }
        blast.init(util.randomItem(versions), pos, layer, rad, tint);
        this.renderer.addPIXIObj(blast.container, layer, 24);
        particleBarn.blowAway(pos, rad * 1.5);
        // its light on the ground (by night daylight.ts does that)
        particleBarn.addParticle("blastGlow", layer, pos, v2.create(0, 0), rad, 0);

        // sparks, and the bits that trail smoke
        const calm = perfMode.enabled ? 3 : 1;
        const size = math.clamp(rad / 8, 0.35, 1.5);
        for (let i = 0; i < (22 * size) / calm; i++) {
            const a = Math.random() * Math.PI * 2;
            const way = v2.create(Math.cos(a), Math.sin(a));
            particleBarn.addParticle(
                "blastSpark",
                layer,
                v2.add(pos, v2.mul(way, rad * 0.25)),
                v2.mul(way, util.random(3.2, 8) * rad),
                util.random(0.7, 1.3) * math.clamp(size, 0.6, 1.2),
                // (screens turn the other way round)
                -a,
            );
        }
        if (rad > 5 && calm === 1) {
            const turn = Math.random() * Math.PI * 2;
            const count = Math.round(5 * size);
            for (let i = 0; i < count; i++) {
                const a = turn + ((i + util.random(-0.35, 0.35)) / count) * Math.PI * 2;
                const vel = v2.create(Math.cos(a) * rad * util.random(2.6, 4), Math.sin(a) * rad * util.random(2.6, 4));
                blast.streamers.push({ pos: v2.copy(pos), vel, left: util.random(0.35, 0.62), next: rad * 0.5 });
            }
        }
        return true;
    }

    m_update(dt: number, camera: Camera, particleBarn: ParticleBarn) {
        for (const blast of this.blasts) {
            if (blast.active) blast.update(dt, camera, particleBarn);
        }
    }
}
