import type { Vec2 } from "../../../shared/utils/v2.ts";
import type { Camera } from "../camera.ts";
import type { Player } from "../objects/player.ts";
import { Avatar, FEET, VIEW } from "../people/avatar.ts";
import { people } from "../people/people.ts";
import { besideWindow, type Frame, frameFor, type Spot, TALL } from "./framing.ts";
import { LobbyScene } from "./lobbyScene.ts";

//
// Your character in the clearing: where on the screen it stands, what it looks at, and what it
// does when something happens. The start screen and the Loadout are two views of the same place:
// going from one to the other moves the camera.
//

/** what says where the character stands (css/lobby.css), and the window that it stands beside */
const SPOTS = { lobby: "lobby-spot", loadout: "modal-content-left" } as const;
export type Place = keyof typeof SPOTS;

/** the light of the stone, unless a rare skin brings its own */
const CYAN = 0x80eeff;

const { exp, max, min, hypot, atan2, PI } = Math;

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
    readonly avatar = new Avatar();
    readonly scene: LobbyScene;
    place: Place = "lobby";
    frame: Frame | undefined;
    private readonly glide = { x: new Glide(), y: new Glide(), unit: new Glide() };
    private goal: Spot | undefined;
    private look = 0;
    /** the mouse on the screen, and for how long it has not moved */
    private readonly mouse = { x: 0, y: 0, still: Infinity };
    /** how much of the character is there: it comes when its model has loaded */
    private appear = 0;
    private greeted = false;
    private inAir = false;
    private dim = 1;

    constructor(calm: boolean) {
        this.scene = new LobbyScene(calm);
        this.scene.glow(CYAN);
        window.addEventListener("pointermove", this.onPointer, { passive: true });
    }

    free() {
        window.removeEventListener("pointermove", this.onPointer);
        this.scene.free();
    }

    private readonly onPointer = (e: PointerEvent) => {
        // (a finger is not something to look at: it is on the character itself)
        if (e.pointerType !== "mouse") return;
        this.mouse.x = e.clientX;
        this.mouse.y = e.clientY;
        this.mouse.still = 0;
    };

    /** the colour of a skin that is worth it, as "#rrggbb", or nothing */
    wear(color: string | undefined) {
        const n = color ? Number.parseInt(color.slice(1), 16) : CYAN;
        this.scene.glow(n);
    }

    celebrate() {
        this.scene.celebrate();
    }

    private measure(width: number, height: number): Spot {
        const box = document.getElementById(SPOTS[this.place])?.getBoundingClientRect();
        if (!box || box.height < 20) {
            // (the page is not ready: in the middle)
            return this.goal ?? { x: width / 2, y: height * 0.8, unit: (height * 0.42) / TALL };
        }
        if (this.place === "lobby") {
            return { x: box.left + box.width / 2, y: box.bottom, unit: box.height / TALL };
        }
        return besideWindow(width, height, box);
    }

    /** the screen has another size: be there at once */
    resize() {
        this.frame = undefined;
    }

    /** Before the character moves. `heading`: which way it stands. */
    update(dt: number, width: number, height: number, camera: Camera, home: Vec2) {
        const { glide, scene, avatar, mouse } = this;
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
        const awake = mouse.still < 6;
        const eye = awake
            ? { x: (mouse.x / width) * 2 - 1, y: (mouse.y / height) * 2 - 1 }
            : { x: 0, y: 0 };
        this.dim += ((this.place === "lobby" ? 1 : 0.6) - this.dim) * (1 - exp(-dt * 5));
        scene.update(dt, width, height, frame, eye, this.dim);

        // they look at the mouse, or at you
        const { unit } = frame;
        const across = awake ? (mouse.x - frame.x) / unit : 0;
        const up = awake ? (frame.y - 2.3 * VIEW.high * unit - mouse.y) / unit : 0;
        avatar.look.heading = -PI / 2 + atan2(across, 4.4);
        avatar.look.up = atan2(up, hypot(across, 5.5)) * 0.8;
        const [r, g, b] = Array.from(scene.ringColor);
        avatar.night(scene.fire, r * 0.62, g * 0.62, b * 0.62);

        camera.m_zoom = camera.m_targetZoom = unit / camera.m_ppu;
        camera.m_pos.x = home.x - (frame.x - width / 2) / unit;
        camera.m_pos.y = home.y + (frame.y - FEET * unit - height / 2) / unit;
    }

    /** After it has been put on the screen. */
    after(dt: number, player: Player) {
        const { scene, avatar, frame } = this;
        const { person } = player;
        const { hero } = avatar;
        const here = person.shown && scene.ready;
        this.appear = here ? min(1, this.appear + dt * 2.6) : 0;
        player.container.alpha = this.appear;
        player.container.visible = here;
        player.glow.under.alpha = player.glow.over.alpha = this.appear;
        if (!here || !frame) return;
        if (!this.greeted) {
            this.greeted = true;
            scene.celebrate();
            hero.play("wave");
        }
        const { heading } = person.stance;
        scene.ground(person, player.container, avatar.pose, heading, this.appear);
        scene.breath(dt, heading + avatar.pose.turn, hero.blowing);
        const { hop } = avatar.pose;
        if (hop > 0.05) this.inAir = true;
        else if (this.inAir && hop < 0.01) {
            this.inAir = false;
            scene.land();
        }
    }

    /** whether this browser can show it */
    static get possible() {
        return people.supported;
    }

    /** where the character is on the screen, for a click on it */
    hits(x: number, y: number) {
        const { frame } = this;
        if (!frame) return false;
        const { unit } = frame;
        return Math.abs(x - frame.x) < 1.35 * unit && y < frame.y + 0.3 * unit && y > max(0, frame.y - 3.4 * unit);
    }
}
