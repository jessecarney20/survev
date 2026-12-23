import { perfMode } from "../perfMode.ts";
import { startShowcase } from "./showcase.ts";

//
// Christmas look for the start screen, used when the server theme is "holiday":
// twinkling string lights, falling snow, a ribbon under the logo and snowy panels.
// Performance mode keeps the look but turns the animations off.
//

const LIGHT_COLORS = ["#ff4d4d", "#ffd34d", "#4dd2ff", "#7dff8a", "#ff8ad8"];

let applied = false;
let snowRunning = false;

function buildLights(wrapper: HTMLElement) {
    const lights = document.createElement("div");
    lights.id = "holiday-lights";

    // the wire sags in three loops across the top of the screen
    const svgNs = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(svgNs, "svg");
    svg.setAttribute("viewBox", "0 0 1200 70");
    svg.setAttribute("preserveAspectRatio", "none");
    const wire = document.createElementNS(svgNs, "path");
    wire.setAttribute("d", "M0 6 Q200 62 400 6 Q600 62 800 6 Q1000 62 1200 6");
    wire.setAttribute("vector-effect", "non-scaling-stroke");
    svg.appendChild(wire);
    lights.appendChild(svg);

    const bulbs = 36;
    for (let i = 0; i < bulbs; i++) {
        const t = (i + 0.5) / bulbs; // 0..1 across the screen
        const loop = (t * 3) % 1; // position inside one sagging loop
        const sag = 4 * loop * (1 - loop); // 0 at the ends, 1 in the middle
        const bulb = document.createElement("span");
        bulb.className = "holiday-bulb";
        bulb.style.left = `${t * 100}%`;
        bulb.style.top = `${6 + sag * 50}px`;
        const color = LIGHT_COLORS[i % LIGHT_COLORS.length];
        bulb.style.setProperty("--bulb", color);
        bulb.style.animationDelay = `${(i * 0.37) % 2.4}s`;
        lights.appendChild(bulb);
    }
    wrapper.appendChild(lights);
}

function startSnow(wrapper: HTMLElement) {
    const canvas = document.createElement("canvas");
    canvas.id = "holiday-snow";
    wrapper.insertBefore(canvas, wrapper.children[1] ?? null);
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    type Flake = { x: number; y: number; r: number; vy: number; sway: number; phase: number };
    let flakes: Flake[] = [];
    let w = 0;
    let h = 0;

    const resize = () => {
        const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
        w = window.innerWidth;
        h = window.innerHeight;
        canvas.width = Math.floor(w * dpr);
        canvas.height = Math.floor(h * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        const count = Math.min(170, Math.floor((w * h) / 9000));
        flakes = Array.from({ length: count }, () => ({
            x: Math.random() * w,
            y: Math.random() * h,
            r: 0.8 + Math.random() * 2.6,
            vy: 18 + Math.random() * 38,
            sway: 8 + Math.random() * 22,
            phase: Math.random() * Math.PI * 2,
        }));
    };
    resize();
    window.addEventListener("resize", resize);

    let last = performance.now();
    snowRunning = true;
    const frame = (now: number) => {
        const dt = Math.min(0.05, (now - last) / 1000);
        last = now;
        // only animate while the start screen is showing (main.ts hides it with an inline style:
        // asking for the computed one would lay out the page in every frame of the match),
        // and not over the clearing with its own snow (lobby/)
        if (wrapper.style.display !== "none" && !document.body.classList.contains("lobby")) {
            ctx.clearRect(0, 0, w, h);
            ctx.fillStyle = "rgba(255,255,255,0.9)";
            for (const f of flakes) {
                f.y += f.vy * dt;
                f.phase += dt;
                const x = f.x + Math.sin(f.phase) * f.sway;
                if (f.y > h + 5) {
                    f.y = -5;
                    f.x = Math.random() * w;
                }
                ctx.globalAlpha = 0.45 + f.r / 6;
                ctx.beginPath();
                ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.globalAlpha = 1;
        }
        if (snowRunning) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
}

export function applyHolidayMenu(theme: string | undefined) {
    if (theme !== "holiday" || applied) return;
    const wrapper = document.getElementById("start-menu-wrapper");
    const header = document.getElementById("start-row-header");
    if (!wrapper || !header) return;
    applied = true;

    document.body.classList.add("theme-holiday");
    if (perfMode.enabled) document.body.classList.add("perf-mode");

    const aurora = document.createElement("div");
    aurora.id = "holiday-aurora";
    wrapper.insertBefore(aurora, wrapper.children[1] ?? null);

    buildLights(wrapper);

    const ribbon = document.createElement("div");
    ribbon.id = "holiday-ribbon";
    ribbon.textContent = "Holiday Edition";
    header.appendChild(ribbon);

    if (!perfMode.enabled) startSnow(wrapper);
    startShowcase(wrapper);
}
