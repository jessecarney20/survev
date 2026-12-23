/** the lowest and the highest line of a chart: round numbers just outside of what is shown */
export function priceTicks(prices: number[]): [low: number, high: number] {
    const low = Math.min(...prices);
    const high = Math.max(...prices);
    // (always the same price: some room above and below it)
    const span = Math.max(high - low, high * 0.1, 10);
    const step = 10 ** Math.floor(Math.log10(span));
    // (three lines are drawn, so half of the way has to be a round number too)
    const round = [0.2, 0.5, 1, 2, 5].map((k) => k * step).find((s) => span / s <= 6)!;
    const from = Math.max(0, Math.floor((low - span * 0.08) / round) * round);
    const lines = Math.ceil((high + span * 0.08 - from) / round);
    return [from, from + (lines + lines % 2) * round];
}
