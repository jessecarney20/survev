//
// Gives a finished file to whoever plays. The play link is a page inside another one and may
// not download anything by itself: there the site around it asks them, and saves it.
//

interface Saver {
    save(file: { filename: string; data: Blob }): Promise<unknown>;
}

interface Host {
    use(name: "downloads"): Promise<Saver | null>;
}

let answer: Promise<Saver | null> | undefined;

/** nothing: this is an ordinary page. (The site around it may take a while to answer) */
function saver() {
    const { claude } = window as { claude?: Host };
    if (typeof claude?.use !== "function") return undefined;
    return answer ??= claude.use("downloads").catch(() => null);
}

/** is there a way to give them a file? */
export async function canGiveFiles() {
    const site = saver();
    return !site || !!(await site);
}

/** false: they said no, or it did not work. It may be offered again when they ask for it */
export async function giveFile(filename: string, data: Blob) {
    const site = saver();
    if (site) {
        try {
            await (await site)!.save({ filename, data });
            return true;
        } catch (err) {
            console.warn("The file was not saved:", (err as { code?: string }).code ?? err);
            return false;
        }
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(data);
    link.download = filename;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 60_000);
    return true;
}
