import $ from "jquery";
import { coins } from "./itemCard.ts";
import { priceTicks } from "./priceTicks.ts";
import { thousands } from "./rewards.ts";

//
// What something was sold for lately: one line, sale by sale. Point at it to read every one.
//

const W = 460;
const H = 104;
const LEFT = 6;
const RIGHT = 52;
const TOP = 12;
const BOTTOM = 10;

export interface Sale {
    price: number;
    at: number;
}

function svg(name: string, attrs: Record<string, string | number>) {
    const elem = document.createElementNS("http://www.w3.org/2000/svg", name);
    for (const [key, value] of Object.entries(attrs)) elem.setAttribute(key, String(value));
    return elem;
}

/** `sales` the latest first, as the server sends them */
export function priceChart(sales: readonly Sale[], ago: (at: number) => string, label: string): JQuery {
    const list = [...sales].reverse();
    const box = $("<div/>", { class: "price-chart" });
    const chart = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": label });
    const [low, high] = priceTicks(list.map((s) => s.price));
    const x = (i: number) => LEFT + (W - LEFT - RIGHT) * (list.length > 1 ? i / (list.length - 1) : 1);
    const y = (price: number) => TOP + (H - TOP - BOTTOM) * (1 - (price - low) / (high - low));

    for (const price of [high, (high + low) / 2, low]) {
        chart.append(svg("line", { x1: LEFT, x2: W - RIGHT, y1: y(price), y2: y(price), class: "price-chart-grid" }));
        const text = svg("text", { x: W - RIGHT + 8, y: y(price) + 4, class: "price-chart-tick" });
        text.textContent = thousands(price);
        chart.append(text);
    }
    const line = list.map((s, i) => `${x(i).toFixed(1)},${y(s.price).toFixed(1)}`);
    chart.append(svg("polygon", {
        points: `${x(0)},${H - BOTTOM} ${line.join(" ")} ${x(list.length - 1)},${H - BOTTOM}`,
        class: "price-chart-area",
    }));
    chart.append(svg("polyline", { points: line.join(" "), class: "price-chart-line" }));
    const cross = svg("line", { y1: TOP - 4, y2: H - BOTTOM, class: "price-chart-cross" });
    const dot = svg("circle", { r: 5, class: "price-chart-dot" });
    chart.append(cross, dot);

    const tip = $("<div/>", { class: "price-chart-tip" });
    const point = (i: number, reading: boolean) => {
        const sale = list[i];
        dot.setAttribute("cx", String(x(i)));
        dot.setAttribute("cy", String(y(sale.price)));
        cross.setAttribute("x1", String(x(i)));
        cross.setAttribute("x2", String(x(i)));
        cross.style.display = reading ? "" : "none";
        tip.toggle(reading).empty().append(coins(sale.price), $("<small/>", { text: ago(sale.at) }));
        tip.css({ left: `${x(i) / W * 100}%`, transform: `translateX(${-x(i) / W * 100}%)` });
    };
    point(list.length - 1, false);
    box.on("pointermove pointerdown", (e) => {
        const rect = chart.getBoundingClientRect();
        const at = ((e.clientX ?? 0) - rect.left) / rect.width * W;
        const i = Math.round((at - LEFT) / (W - LEFT - RIGHT) * (list.length - 1));
        point(Math.max(0, Math.min(list.length - 1, i || 0)), true);
    });
    box.on("pointerleave pointercancel", () => point(list.length - 1, false));
    box.append(chart as unknown as HTMLElement, tip);
    return box;
}
