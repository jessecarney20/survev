import type { AccountNews } from "../../shared/types/offline.ts";

//
// Does this page run without a server? Then offline/page.ts stands in for one, and left
// this here before the game started. (Nothing but types is imported here: the small pages of
// the website use this file too.)
//

const page = typeof window === "undefined" ? undefined : window.survevOffline;

export const offline = !!page;

/** the address of a picture in a menu: without a server the small ones come out of one big file */
export function pictureUrl(path: string): string {
    return page?.picture(path) ?? path;
}

/** where the progress is safe */
export const kept = () => page?.kept() ?? "online";

/** (without a server) is somebody signed in, as far as the page knows? */
export const signedInHere = () => !!page?.signedIn();

/**
 * Is this the page of whoever looks at it? Without a server the place that shows it can say so.
 * With one, it is whoever sits at the computer that the game runs on.
 */
export async function ownPage(): Promise<boolean> {
    if (["localhost", "127.0.0.1", "[::1]"].includes(location.hostname)) return true;
    type Host = { use?(name: "user"): Promise<{ isOwner(): Promise<boolean> } | null> };
    const { claude } = window as { claude?: Host };
    if (!offline || !claude?.use) return false;
    try {
        return await (await claude.use("user"))?.isOwner() ?? false;
    } catch {
        return false;
    }
}

/** something happened to the account that nobody here has asked for */
export function onAccountNews(listener: (news: AccountNews) => void) {
    if (page) window.addEventListener("survev-account", (e) => listener((e as CustomEvent<AccountNews>).detail));
}

/** they will play this one next (its place in the list of modes): time to draw up its map */
export function prepareMatch(mode: number) {
    page?.prepare(mode);
}

/** the start screen can be used now */
export function menuReady() {
    page?.ready();
}
