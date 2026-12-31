import { readFileSync } from "node:fs";
import { expect, test } from "vitest";

test("links to other sites open beside the game, never in its place", () => {
    const page = readFileSync(new URL("../../client/index.html", import.meta.url), "utf8").replace(/<!--.*?-->/gs, "");
    const links = page.match(/<a\b[^>]*href="https?:\/\/[^>]*>/g) ?? [];
    expect(links.length).toBeGreaterThan(5);
    expect(links.filter((link) => !link.includes(`target="_blank"`))).toEqual([]);
});
