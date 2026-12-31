import type { Ad } from "./pictureAds.ts";

/** where the ads of the game itself lead; what is not there (no accounts, no bots...) has no ad */
export type Places = Partial<Record<"pass" | "aura" | "market" | "watch" | "guide", (ad: string) => void>>;

/** what the game has to offer, in the order in which they take turns */
const ADS: Array<{ id: string; to: keyof Places; focus: string }> = [
    { id: "pass", to: "pass", focus: "75% 50%" },
    { id: "dragon", to: "guide", focus: "58% 60%" },
    { id: "aura", to: "aura", focus: "72% 50%" },
    { id: "snowcat", to: "guide", focus: "70% 60%" },
    { id: "market", to: "market", focus: "71% 45%" },
    { id: "husky", to: "guide", focus: "85% 15%" },
    { id: "watch", to: "watch", focus: "95% 45%" },
];

/** `follow`: they can go there now. Not on the way back to their team: the others wait for them */
export function houseAds(places: Places, follow: boolean, text: (key: string) => string): Ad[] {
    return ADS.filter(({ to }) => places[to]).map(({ id, to, focus }) => ({
        picture: `img/ads/${id}.webp`,
        focus,
        title: text(`ad-${id}-title`),
        text: text(`ad-${id}-text`),
        ...(follow ? { button: text(`ad-${id}-go`), press: () => places[to]?.(id) } : {}),
    }));
}
