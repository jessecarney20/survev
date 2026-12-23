import type { FromMatch, ToMatch } from "../../../shared/types/offline.ts";
import { OfflineHost } from "./host.ts";
import { remember } from "./standins/botSettings.ts";

//
// A match in a worker of the page (see host.ts). The bundler puts everything it needs
// into one file for browsers: rolldown.offline.config.ts
//

const scope = globalThis as unknown as {
    postMessage(msg: FromMatch, transfer: ArrayBuffer[]): void;
    onmessage: ((event: { data: ToMatch }) => void) | null;
};

const post = (msg: FromMatch, transfer: ArrayBuffer[] = []) => scope.postMessage(msg, transfer);

const host = new OfflineHost(post);
remember.bots = (bots) => post({ op: "bots", bots });
scope.onmessage = (event) => host.handle(event.data);
