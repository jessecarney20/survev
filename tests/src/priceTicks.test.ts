import { expect, test } from "vitest";
import { priceTicks } from "../../client/src/ui/priceTicks.ts";

test("the scale of the price chart is round and holds every price", () => {
    let seed = 7;
    const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
    for (let i = 0; i < 2000; i++) {
        const top = 100 + random() * 30000;
        const prices = Array.from({ length: 1 + Math.floor(random() * 30) }, () => Math.round(100 + random() * top));
        const [low, high] = priceTicks(prices);
        expect(low).toBeLessThanOrEqual(Math.min(...prices));
        expect(high).toBeGreaterThan(Math.max(...prices));
        expect(low).toBeGreaterThanOrEqual(0);
        // not mostly empty either
        expect(high - low).toBeLessThan(Math.max(Math.max(...prices) - Math.min(...prices), high * 0.12, 10) * 2.6);
        for (const line of [low, high, (low + high) / 2]) {
            expect(Number.isInteger(line) && String(line).replace(/0+$/, "").length <= 4, `${prices} ${line}`).toBe(
                true,
            );
        }
    }
});

test("one price, again and again, lies in the middle of it", () => {
    const [low, high] = priceTicks([1000, 1000, 1000]);
    expect((1000 - low) / (high - low)).toBeGreaterThan(0.2);
    expect((1000 - low) / (high - low)).toBeLessThan(0.8);
});
