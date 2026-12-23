import path from "node:path";
import { defineConfig, type Plugin, type RolldownOptions } from "rolldown";
import { getConfig } from "../config.ts";
import { stripBlockPlugin } from "../shared/utils/stripBlockPlugin.ts";

//
// The two scripts of the game without a server (`pnpm offline`, scripts/offline.ts):
//   match.js     the whole match, in a worker of the page
//   offline.js   the page's side of it
//

const here = import.meta.dirname;
const standin = (name: string) => path.join(here, "src/offline/standins", name);

/** what needs Node, and what takes its place in a browser */
const STANDINS: Record<string, string> = {
    [path.join(here, "src/config.ts")]: standin("config.ts"),
    [path.join(here, "src/game/botSettings.ts")]: standin("botSettings.ts"),
    [path.join(here, "src/game/ownerAuth.ts")]: standin("ownerAuth.ts"),
};

const standins: Plugin = {
    name: "offline-standins",
    async resolveId(source, importer) {
        if (source === "node:util") return standin("nodeUtil.ts");
        if (source.startsWith("node:")) {
            throw new Error(`${importer} uses ${source}, which a browser does not have: it needs a stand-in`);
        }
        if (!source.startsWith(".") || !importer) return null;
        return STANDINS[path.resolve(path.dirname(importer), source)] ?? null;
    },
};

const common: RolldownOptions = {
    platform: "browser",
    transform: {
        define: {
            "process.env.NODE_ENV": "'production'",
            "process.env.VITEST": "undefined",
            "process.env.SURVEV_MAP_SEED": "undefined",
            "process.env.PASS_TYPE": JSON.stringify(getConfig(true, "").passType),
        },
    },
};

const output: RolldownOptions["output"] = {
    dir: process.env.OFFLINE_OUT ?? "./dist-offline",
    format: "iife",
    minify: true,
    entryFileNames: "[name].js",
};

export default defineConfig([
    {
        ...common,
        input: { match: "src/offline/worker.ts" },
        output,
        plugins: [
            standins,
            stripBlockPlugin({ start: "STRIP_FROM_PROD_SERVER:START", end: "STRIP_FROM_PROD_SERVER:END" }),
        ],
    },
    {
        ...common,
        input: { offline: "../client/src/offline/page.ts" },
        output,
    },
]);
