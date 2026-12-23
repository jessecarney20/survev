//
// Does this page run without a server? Then offline/page.ts stands in for one, and left
// this here before the game started. (Nothing is imported here: the small pages of the
// website use this file too.)
//

const page = typeof window === "undefined" ? undefined : window.survevOffline;

export const offline = !!page;

/** the address of a picture in a menu: without a server the small ones come out of one big file */
export function pictureUrl(path: string): string {
    return page?.picture(path) ?? path;
}

/** the start screen can be used now */
export function menuReady() {
    page?.ready();
}
