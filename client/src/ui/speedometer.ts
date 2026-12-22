import { math } from "../../../shared/utils/math.ts";
import type { Vehicle } from "../objects/vehicle.ts";

//
// The dial you get while riding a snowmobile: speed as an arc and a number, and
// under it how much the sled can still take. It sits left of the ammo counter
// (index.html, game.css).
//

/** what a unit a second reads as */
const KMH = 3;
/** the arc's length, in its own units (index.html) */
const ARC = 125.7;

export class Speedometer {
    private root = document.getElementById("ui-sled-dial");
    private arc = document.getElementById("ui-sled-arc");
    private number = document.getElementById("ui-sled-speed");
    private health = document.getElementById("ui-sled-health-bar");
    private shown = false;
    private speed = 0;
    private last = { speed: -1, health: -1, color: -1 };

    update(dt: number, vehicle: Vehicle | null) {
        if (!this.root || !this.arc || !this.number || !this.health) return;
        const show = !!vehicle && !vehicle.dead;
        if (show !== this.shown) {
            this.shown = show;
            this.root.classList.toggle("on", show);
            if (show) this.speed = 0;
        }
        if (!vehicle || !show) return;

        this.speed = math.lerp(math.clamp(dt * 9, 0, 1), this.speed, vehicle.speed);
        const speed = Math.round(this.speed * KMH);
        const color = vehicle.def.color;
        if (speed !== this.last.speed) {
            this.last.speed = speed;
            this.number.textContent = `${speed}`;
            const share = math.clamp(this.speed / (vehicle.def.topSpeed * 1.2), 0, 1);
            this.arc.style.strokeDashoffset = `${ARC * (1 - share)}`;
        }
        if (color !== this.last.color) {
            this.last.color = color;
            this.arc.style.stroke = `#${color.toString(16).padStart(6, "0")}`;
        }
        const health = Math.round(vehicle.healthT * 100);
        if (health !== this.last.health) {
            this.last.health = health;
            this.health.style.width = `${health}%`;
            this.root.classList.toggle("low", health < 35);
        }
    }

    free() {
        this.shown = false;
        this.root?.classList.remove("on", "low");
    }
}
