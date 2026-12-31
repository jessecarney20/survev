import type { Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import type { Player } from "../objects/player.ts";
import { CampScene } from "./campScene.ts";
import { besideWindow, type Frame, frameFor, inBox, type Spot } from "./framing.ts";
import { type MoveName, Moves } from "./moves.ts";

//
// Your character on the rug in the winter camp: where on the screen that is, what they look at,
// and what they do when something happens. The start screen, the Loadout and the battle pass are
// views of the same place: going from one to the other moves the camera.
//

/** what says where the character stands (css/lobby.css), and the window that they stand beside */
const SPOTS = { lobby: "lobby-spot", loadout: "modal-content-left", pass: "pass-spot" } as const;
export type Place = keyof typeof SPOTS;

/** down the screen and a little to the side: they look at you */
export const FRONT = -Math.PI * 0.44;
/** seconds without the mouse or a finger until they look somewhere else */
const PATIENCE = 6;

const { exp, min, max, atan2, hypot, sin, cos } = Math;

/** eases in and out, and may be sent somewhere else at any time */
class Glide {
    speed = 0;
    constructor(public at = 0) {}
    to(goal: number, dt: number, time: number) {
        const w = 2 / time;
        const x = w * dt;
        const k = 1 / (1 + x + 0.48 * x * x + 0.235 * x * x * x);
        const gap = this.at - goal;
        const push = (this.speed + w * gap) * dt;
        this.speed = (this.speed - w * push) * k;
        this.at = goal + (gap + push) * k;
        return this.at;
    }
    jump(goal: number) {
        this.at = goal;
        this.speed = 0;
    }
}

export class LobbyStage {
    readonly scene: CampScene;
    readonly moves = new Moves();
    place: Place = "lobby";
    frame: Frame | undefined;
    /** which way they look, in radians */
    heading = FRONT;
    private readonly glide = { x: new Glide(), y: new Glide(), unit: new Glide() };
    private goal: Spot | undefined;
    private look = 0;
    /** the mouse or the finger on the screen, and for how long it has not moved */
    private readonly mouse = { x: 0, y: 0, still: Infinity };
    /** what they look at when there is no mouse, and for how much longer */
    private glance = FRONT;
    private glanceTime = 2;
    private dim = 1;
    /** how much of them is there: they come when their pictures have come */
    private appear = 0;
    private greeted = false;

    constructor(calm: boolean, canvas: boolean) {
        this.scene = new CampScene(calm, canvas);
        window.addEventListener("pointermove", this.onPointer, { passive: true });
        window.addEventListener("pointerdown", this.onPointer, { passive: true });
    }

    free() {
        window.removeEventListener("pointermove", this.onPointer);
        window.removeEventListener("pointerdown", this.onPointer);
        this.scene.free();
    }

    private readonly onPointer = (e: PointerEvent) => {
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
        this.mouse.still = 0;
    };

    /** the colour of a skin that is worth it, as "#rrggbb", or nothing */
    wear(color: string | undefined) {
        this.scene.glow(color ? Number.parseInt(color.slice(1), 16) : undefined);
    }

    /** (in the colour of the skin, or in gold) */
    celebrate(color?: string) {
        this.scene.celebrate(color ? Number.parseInt(color.slice(1), 16) : undefined);
    }

    private measure(width: number, height: number): Spot {
        const box = document.getElementById(SPOTS[this.place])?.getBoundingClientRect();
        if (!box || box.height < 20) {
            // (the page is not ready: in the middle)
            return this.goal ?? inBox({ left: 0, top: height * 0.25, width, height: height * 0.45 });
        }
        return this.place === "loadout" ? besideWindow(width, height, box) : inBox(box);
    }

    /** the screen has another size: be there at once */
    resize() {
        this.frame = undefined;
    }

    /** Before the character is drawn: `home` is where in the world they stand. */
    update(dt: number, width: number, height: number, camera: Camera, home: Vec2) {
        const { glide, scene, mouse, moves } = this;
        this.look -= dt;
        if (this.look < 0 || !this.goal || !this.frame) {
            this.goal = this.measure(width, height);
            this.look = 0.12;
        }
        const { goal } = this;
        for (const key of ["x", "y", "unit"] as const) {
            if (!this.frame) glide[key].jump(goal[key]);
            else glide[key].to(goal[key], dt, 0.36);
        }
        const frame = this.frame = frameFor(width, height, {
            x: glide.x.at,
            y: glide.y.at,
            unit: glide.unit.at,
        });

        mouse.still += dt;
        const awake = mouse.still < PATIENCE;
        this.heading = this.turn(dt, awake, frame);
        moves.update(dt);

        const eye = awake
            ? { x: (mouse.x / width) * 2 - 1, y: (mouse.y / height) * 2 - 1 }
            : { x: 0, y: 0 };
        this.dim += ((this.place === "loadout" ? 0.8 : 1) - this.dim) * (1 - exp(-dt * 5));
        scene.update(dt, frame, eye, this.heading, this.dim);
        if (moves.landed) scene.land();

        const { unit } = frame;
        camera.m_zoom = camera.m_targetZoom = unit / camera.m_ppu;
        camera.m_pos.x = home.x - (frame.x - width / 2) / unit;
        camera.m_pos.y = home.y + (frame.y - height / 2) / unit;
    }

    /** They look at the mouse as in a match, and round about when nobody is there. */
    private turn(dt: number, awake: boolean, frame: Frame) {
        const { mouse } = this;
        let goal = this.glance;
        if (awake) {
            const [x, y] = [mouse.x - frame.x, frame.y - mouse.y];
            // (right on top of them there is nowhere to look)
            goal = hypot(x, y) > frame.unit * 0.5 ? atan2(y, x) : this.heading;
            this.glance = FRONT;
            this.glanceTime = 1.5;
        } else {
            this.glanceTime -= dt;
            if (this.glanceTime < 0) {
                // most of the time at you
                this.glance = this.glance === FRONT ? FRONT + (Math.random() - 0.5) * 2.6 : FRONT;
                this.glanceTime = this.glance === FRONT ? 2.5 + Math.random() * 4 : 0.8 + Math.random() * 1.4;
            }
        }
        const gap = atan2(sin(goal - this.heading), cos(goal - this.heading));
        const next = this.heading + gap * (1 - exp(-dt * (awake ? 16 : 5)));
        return atan2(sin(next), cos(next));
    }

    /** After they have been put on the screen. */
    after(dt: number, player: Player) {
        const { container, glow, bodySprite, dropShadowSprite, auraContainer } = player;
        const here = this.scene.shown > 0.3 && bodySprite.texture.baseTexture.valid;
        this.appear = here ? min(1, this.appear + dt * 3) : 0;
        if (here && !this.greeted) {
            this.greeted = true;
            this.moves.play("hop");
        }
        const { lift } = this.moves.shift;
        // they come towards you, and their shadow stays where it is
        const size = 1 + 0.28 * max(0, lift);
        container.scale.set(container.scale.x * size);
        container.alpha = this.appear;
        glow.under.scale.set(glow.under.scale.x * (1 + 0.12 * lift));
        glow.under.visible &&= this.appear > 0.5;
        auraContainer.visible &&= this.appear > 0.5;
        dropShadowSprite.position.set(3.5 + 11 * lift, 4.5 + 14 * lift);
        dropShadowSprite.alpha = 1 - 0.45 * min(1, lift);
        dropShadowSprite.scale.set(0.3 * (1 + 0.1 * lift));
    }

    play(name: MoveName) {
        this.moves.play(name);
    }
}
