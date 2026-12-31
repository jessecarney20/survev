import * as PIXI from "pixi.js-legacy";

//
// Reindeer in harness, seen from above: they gallop, two by two, in front of the sleigh
// that brings the players (sleighFlight.ts) and of the one that brings supply drops
// (supplyDrop.ts). The pictures are from client/art/prismfall3d/drop.py.
//

/** the world is drawn at 16 pixels to the unit; the pictures of the reindeer have 24 */
const DEER_SCALE = 16 / 24;
const SHADOW_SCALE = 2;
const GALLOP = 6;

export interface TeamShape {
    pairs: number;
    /** where the last pair runs, in units from the middle of the sleigh, and how far apart the pairs are */
    first: number;
    gap: number;
    /** from the middle line to each of them */
    side: number;
    size: number;
    /** where the reins begin at the sleigh */
    reins: { x: number; y: number };
}

interface Deer {
    body: PIXI.Sprite;
    shadows: PIXI.Sprite[];
    x: number;
    y: number;
    phase: number;
}

const picture = (name: string) => PIXI.Texture.from(`prismfall3d-drop-${name}.img`);

function sprite(texture: PIXI.Texture, scale: number) {
    const s = new PIXI.Sprite(texture);
    s.anchor.set(0.5, 0.5);
    s.scale.set(scale, scale);
    return s;
}

export class ReindeerTeam {
    /** reins and reindeer, nose toward +x, 16 pixels to the unit */
    bodies = new PIXI.Container();
    deer: Deer[] = [];

    /** each of the `shadows` gets a shadow of every reindeer */
    constructor(private shape: TeamShape, shadows: PIXI.Container[]) {
        for (let i = 0; i < shape.pairs * 2; i++) {
            const side = i % 2 ? -1 : 1;
            const deer: Deer = {
                body: sprite(picture("deer-0"), DEER_SCALE * shape.size),
                shadows: shadows.map(() => sprite(picture("deer-shadow"), SHADOW_SCALE * shape.size)),
                x: shape.first + Math.floor(i / 2) * shape.gap,
                y: side * shape.side,
                phase: Math.floor(i / 2) * 2.3 + (i % 2) * 2.7,
            };
            this.deer.push(deer);
            deer.shadows.forEach((s, k) => shadows[k].addChild(s));
        }
        this.bodies.addChild(this.drawReins(), ...this.deer.map((d) => d.body));
    }

    /** two long reins down the middle, and a strap to each reindeer */
    private drawReins() {
        const g = new PIXI.Graphics();
        const px = 16;
        const { pairs, first, gap, side: apart, size, reins } = this.shape;
        // (drawn for reindeer of one and a half times their size)
        const k = size / 1.5;
        const last = first + (pairs - 1) * gap;
        const y = 0.8 * k;
        const line = (width: number, color: number) => {
            g.lineStyle({ width: width * k * px, color, cap: PIXI.LINE_CAP.ROUND, join: PIXI.LINE_JOIN.ROUND });
            for (const side of [-1, 1]) {
                g.moveTo(reins.x * px, -side * reins.y * px);
                g.quadraticCurveTo(
                    ((reins.x + first) / 2) * px,
                    -side * y * 0.94 * px,
                    (first + 0.5 * k) * px,
                    -side * y * px,
                );
                g.lineTo((last - 3.4 * k) * px, -side * y * px);
                for (let i = 0; i < pairs; i++) {
                    const x = first + i * gap;
                    g.moveTo((x - 3.4 * k) * px, -side * y * px);
                    g.quadraticCurveTo(
                        (x - 1.2 * k) * px,
                        -side * 1 * k * px,
                        (x + 0.8 * k) * px,
                        -side * (apart - k) * px,
                    );
                }
            }
        };
        line(0.42, 0x3d2014);
        line(0.2, 0xc98a35);
        g.lineStyle(0);
        for (const side of [-1, 1]) {
            for (let i = 0; i < pairs; i++) {
                const x = (first + i * gap - 3.4 * k) * px;
                g.beginFill(0x7a4a10).drawCircle(x, -side * y * px, 0.46 * k * px).endFill();
                g.beginFill(0xffc94a).drawCircle(x, -side * y * px, 0.34 * k * px).endFill();
                g.beginFill(0xfff3c4).drawCircle(x - 0.1 * k * px, -side * y * px - 0.1 * k * px, 0.12 * k * px)
                    .endFill();
            }
        }
        return g;
    }

    update(time: number) {
        for (const deer of this.deer) {
            const beat = time * 11 + deer.phase;
            deer.body.texture = picture(`deer-${Math.floor(beat) % GALLOP}`);
            const leap = Math.sin((beat / GALLOP) * Math.PI * 2);
            const x = (deer.x + 0.28 * leap) * 16;
            const y = -(deer.y + 0.1 * Math.sin(time * 2.3 + deer.phase)) * 16;
            deer.body.position.set(x, y);
            const size = DEER_SCALE * this.shape.size * (1 + 0.035 * leap);
            deer.body.scale.set(size, size);
            for (const s of deer.shadows) s.position.set(x, y);
        }
    }
}
