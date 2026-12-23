import type { FromMatch, ToMatch } from "../../../shared/types/offline.ts";
import { OfflineHost } from "./host.ts";
import { remember } from "./standins/botSettings.ts";

//
// A match in a worker of the page (see host.ts). The bundler puts everything it needs
// into one file for browsers: rolldown.offline.config.ts
//

// (only pages with https have it, and a match in the same house may come without)
if (globalThis.crypto && !crypto.randomUUID) {
    crypto.randomUUID = () => {
        const hex = [...crypto.getRandomValues(new Uint8Array(16))].map((n) => n.toString(16).padStart(2, "0")).join(
            "",
        );
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    };
}

const scope = globalThis as unknown as {
    postMessage(msg: FromMatch, transfer: ArrayBuffer[]): void;
    onmessage: ((event: { data: ToMatch }) => void) | null;
};

const post = (msg: FromMatch, transfer: ArrayBuffer[] = []) => scope.postMessage(msg, transfer);

const host = new OfflineHost(post);
remember.bots = (bots) => post({ op: "bots", bots });
scope.onmessage = (event) => host.handle(event.data);
