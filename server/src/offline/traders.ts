import { Rarity } from "../../../shared/gameConfig.ts";
import { dice, priceRange, rarityOf, tradableItems } from "../../../shared/utils/market.ts";

//
// The others in the marketplace of the version without a server: bots, and they say so.
// Nothing of what they do is kept anywhere. It follows from the date alone, so the same
// offers are there after a reload, and today's sales are in tomorrow's list of prices.
//
// Every item has a few places for an offer. A place has its own rhythm: every eight to
// thirty hours somebody else may put one up there, for a price of their own. A good price
// finds a buyer soon, a bad one stays until its time is over.
//

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

const NAMES = [
    "Acorn",
    "Biscuit",
    "Bramble",
    "Button",
    "Clover",
    "Cocoa",
    "Comet",
    "Cricket",
    "Domino",
    "Dusty",
    "Fern",
    "Ginger",
    "Hazel",
    "Jingle",
    "Juniper",
    "Marble",
    "Maple",
    "Mochi",
    "Nimbus",
    "Noodle",
    "Otter",
    "Pebble",
    "Pepper",
    "Pixel",
    "Pudding",
    "Rusty",
    "Skipper",
    "Sprocket",
    "Tundra",
    "Turnip",
    "Waffle",
    "Widget",
];

/** how many places an item has, and how often there is somebody in them */
const PLACES: Partial<Record<Rarity, [places: number, chance: number]>> = {
    [Rarity.Common]: [3, 0.6],
    [Rarity.Uncommon]: [3, 0.55],
    [Rarity.Rare]: [3, 0.45],
    [Rarity.Epic]: [2, 0.5],
    [Rarity.Mythic]: [2, 0.35],
};
const MOST_PLACES = 4;
/** (an offer's number is made of the item, the place in it, and the turn) */
const TURNS = 2 ** 18;
/** bigger than all of theirs: the player's own offers begin here */
export const OWN_OFFERS = 2 ** 30;

export interface BotOffer {
    id: number;
    item: string;
    price: number;
    seller: string;
    from: number;
    /** when it is gone again */
    until: number;
    /** because somebody bought it */
    sold: boolean;
}

/** the same number for the same text, always and everywhere */
export function numberFor(text: string): number {
    let h = 0x811c9dc5;
    for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193);
    h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
    return (h ^ (h >>> 13)) >>> 0;
}

/** prices go up and down a little over the weeks */
function mood(item: string, at: number): number {
    const roll = dice(numberFor(item));
    const wave = (days: number) => Math.sin(at / (days * DAY) * 2 * Math.PI + roll() * 7);
    return 1 + 0.12 * wave(9 + roll() * 6) + 0.07 * wave(3 + roll() * 2);
}

/** when the turns of this place begin, and how long one is */
function rhythm(item: string, place: number) {
    const roll = dice(numberFor(`${item}:${place}`));
    const long = Math.round((8 + 22 * roll()) * HOUR);
    return { long, shift: Math.round(roll() * long) };
}

function offerOf(idx: number, place: number, turn: number): BotOffer | undefined {
    const item = tradableItems()[idx];
    const [places, chance] = (item ? PLACES[rarityOf(item)] : undefined) ?? [0, 0];
    if (place >= places) return undefined;
    const { long, shift } = rhythm(item, place);
    const roll = dice(numberFor(`${item}:${place}:${turn}`));
    if (roll() > chance) return undefined;

    const begin = turn * long + shift;
    const from = begin + Math.round(long * 0.35 * roll());
    const { min, max, usual } = priceRange(item);
    // (most ask about what it goes for, a few much less, a few much more)
    const taste = (roll() + roll() + roll() - 1.5) / 1.5;
    const fair = usual * mood(item, from);
    const price = Math.max(min, Math.min(max, Math.round(fair * Math.exp(taste * 0.8) / 10) * 10));
    const dear = price / fair;
    const sold = roll() < Math.exp(-1.7 * (dear - 0.7));
    const end = begin + long;
    const until = sold ? from + Math.round((end - from) * (0.1 + 0.85 * roll() * Math.min(1, dear))) : end;
    const seller = `Bot ${NAMES[Math.floor(roll() * NAMES.length)]}`;
    return { id: (idx * MOST_PLACES + place) * TURNS + turn % TURNS, item, price, seller, from, until, sold };
}

const isOn = (offer: BotOffer, now: number) => offer.from <= now && now < offer.until;

function turnAt(item: string, place: number, now: number) {
    const { long, shift } = rhythm(item, place);
    return Math.floor((now - shift) / long);
}

/** what the bots ask for one thing right now */
export function botOffers(item: string, now: number): BotOffer[] {
    const idx = tradableItems().indexOf(item);
    if (idx < 0) return [];
    const offers: BotOffer[] = [];
    for (let place = 0; place < MOST_PLACES; place++) {
        const offer = offerOf(idx, place, turnAt(item, place, now));
        if (offer && isOn(offer, now)) offers.push(offer);
    }
    return offers;
}

/** the offer with this number, if it is still there */
export function botOffer(id: number, now: number): BotOffer | undefined {
    if (id < 0 || id >= OWN_OFFERS) return undefined;
    const place = Math.floor(id / TURNS) % MOST_PLACES;
    const idx = Math.floor(id / TURNS / MOST_PLACES);
    const item = tradableItems()[idx];
    if (!item) return undefined;
    const turn = turnAt(item, place, now);
    if (turn % TURNS !== id % TURNS) return undefined;
    const offer = offerOf(idx, place, turn);
    return offer && isOn(offer, now) ? offer : undefined;
}

/** what the bots sold it to each other for in the last weeks */
export function botSales(item: string, now: number, days = 21): Array<{ price: number; at: number }> {
    const idx = tradableItems().indexOf(item);
    if (idx < 0) return [];
    const sales: Array<{ price: number; at: number }> = [];
    for (let place = 0; place < MOST_PLACES; place++) {
        const last = turnAt(item, place, now);
        const first = turnAt(item, place, now - days * DAY);
        for (let turn = first; turn <= last; turn++) {
            const offer = offerOf(idx, place, turn);
            if (offer?.sold && offer.until <= now) sales.push({ price: offer.price, at: offer.until });
        }
    }
    return sales;
}

/**
 * How long something of the player's own stays up before a bot takes it: a bargain a few
 * minutes, the usual price about an hour, and twice that most of a day.
 */
export function timeToSell(item: string, price: number, cheaper: number, luck: number): number {
    const dear = price / priceRange(item).usual;
    const minutes = 40 * Math.exp(2.3 * (dear - 1)) * (0.5 + luck) * (1 + cheaper * 0.5);
    return Math.round(minutes * 60 * 1000);
}
