import { perfMode } from "../perfMode.ts";

//
// The picture show on the start screen: what is new in the game, one picture
// after the other. It fills the box on the left that is meant for an
// advertisement, and stays away when there is one. The slides themselves are in
// index.html, the pictures in public/img/showcase.
//

/** how long a picture stays, in ms (the bar of its dot fills up in that time, see #showcase-dots) */
const STAY = 6500;

let started = false;

export function startShowcase(menu: HTMLElement) {
    const box = document.getElementById("showcase");
    const dots = document.getElementById("showcase-dots");
    if (started || !box || !dots || document.querySelector(".surviv-shirts a")) return;
    started = true;

    const slides = Array.from(box.querySelectorAll<HTMLElement>(".showcase-slide"));
    const buttons = slides.map((slide, i) => {
        const button = document.createElement("button");
        button.type = "button";
        button.ariaLabel = slide.querySelector("strong")!.textContent;
        button.addEventListener("click", (e) => {
            e.stopPropagation();
            show(i);
        });
        dots.appendChild(button);
        return button;
    });

    // slow computers and people who want less movement see the pictures change, and nothing else
    const calm = perfMode.enabled || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    box.classList.toggle("calm", calm);
    box.style.setProperty("--stay", `${STAY}ms`);

    let current = -1;
    let wanted = -1;
    let resting = false;
    let timer = 0;

    const load = (i: number, then: () => void) => {
        const picture = slides[i].querySelector<HTMLElement>(".showcase-picture")!;
        if (picture.style.backgroundImage) return then();
        const url = `img/showcase/${slides[i].dataset.img}.webp`;
        const img = new Image();
        img.onload = () => {
            picture.style.backgroundImage = `url(${url})`;
            then();
        };
        img.src = url;
    };

    const show = (i: number) => {
        wanted = i;
        load(i, () => {
            if (wanted !== i || current === i) return;
            current = i;
            slides.forEach((slide, k) => slide.classList.toggle("on", k === i));
            buttons.forEach((button, k) => button.classList.toggle("on", k === i));
            box.classList.add("ready");
            wait();
            // (the next one is there when its time comes)
            load((i + 1) % slides.length, () => {});
        });
    };

    const wait = () => {
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
            // nothing moves on during a match, or while somebody is reading
            if (resting || document.hidden || menu.style.display === "none") wait();
            else show((current + 1) % slides.length);
        }, STAY);
    };

    const rest = (on: boolean) => {
        resting = on;
        box.classList.toggle("resting", on);
        if (!on) wait();
    };
    box.addEventListener("pointerenter", (e) => {
        if (e.pointerType === "mouse") rest(true);
    });
    box.addEventListener("pointerleave", () => {
        if (resting) rest(false);
    });

    // a click opens the news (there is no room for them on a phone held upright)
    box.addEventListener("click", () => {
        const toggle = document.querySelector<HTMLElement>(".news-toggle");
        if (toggle?.offsetParent && !document.getElementById("news-wrapper")?.offsetParent) toggle.click();
    });

    show(0);
}
