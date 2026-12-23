import { beforeEach, describe, expect, test, vi } from "vitest";

const film = new Blob(["film"]);
let links: Array<{ href: string; download: string; click: () => void }>;

/** the module remembers what the site said: a fresh one for every test */
const load = async (claude?: unknown) => {
    vi.resetModules();
    vi.stubGlobal("window", { claude });
    return import("../../client/src/saveFile.ts");
};

beforeEach(() => {
    links = [];
    vi.stubGlobal("document", {
        createElement: () => {
            const link = { href: "", download: "", click: vi.fn() };
            links.push(link);
            return link;
        },
    });
    vi.spyOn(URL, "createObjectURL").mockReturnValue("blob:film");
    vi.spyOn(console, "warn").mockImplementation(() => {});
});

describe("giving a file to the player", () => {
    test("an ordinary page downloads it", async () => {
        const { canGiveFiles, giveFile } = await load();
        expect(await canGiveFiles()).toBe(true);
        expect(await giveFile("replay.mp4", film)).toBe(true);
        expect(links).toMatchObject([{ href: "blob:film", download: "replay.mp4" }]);
        expect(links[0].click).toHaveBeenCalledOnce();
    });

    test("inside another site, that site is asked, once for its way of saving", async () => {
        const save = vi.fn().mockResolvedValue({ status: "saved" });
        const use = vi.fn().mockResolvedValue({ save });
        const { canGiveFiles, giveFile } = await load({ use });
        expect(await canGiveFiles()).toBe(true);
        expect(await giveFile("replay.mp4", film)).toBe(true);
        expect(await giveFile("again.mp4", film)).toBe(true);
        expect(use).toHaveBeenCalledExactlyOnceWith("downloads");
        expect(save).toHaveBeenNthCalledWith(1, { filename: "replay.mp4", data: film });
        expect(links).toEqual([]);
    });

    test("they say no: it can be offered again", async () => {
        const save = vi.fn().mockRejectedValueOnce({ code: "declined" }).mockResolvedValue({ status: "saved" });
        const { giveFile } = await load({ use: async () => ({ save }) });
        expect(await giveFile("replay.mp4", film)).toBe(false);
        expect(await giveFile("replay.mp4", film)).toBe(true);
    });

    test("the site cannot save files, or breaks", async () => {
        for (const use of [async () => null, async () => Promise.reject(new Error("gone"))]) {
            const { canGiveFiles, giveFile } = await load({ use });
            expect(await canGiveFiles()).toBe(false);
            expect(await giveFile("replay.mp4", film)).toBe(false);
            expect(links).toEqual([]);
        }
    });
});
