import { randomBytes } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import npath from "node:path";
import { afterAll, beforeAll } from "vitest";
import { Config } from "../../server/src/config.ts";

//
// The part of the server that keeps accounts, against a real (embedded) database in a
// folder of its own, and browsers that talk to it.
//

type Router = { request: (path: string, init: RequestInit, env: object) => Response | Promise<Response> };

export const api = {} as {
    db: typeof import("../../server/src/api/db/index.ts").db;
    schema: typeof import("../../server/src/api/db/schema.ts");
    routers: Record<string, Router>;
};

/** Call this first in a test file: it starts the database, and throws it away afterwards. */
export function useDatabase(before?: () => void) {
    const dir = fs.mkdtempSync(npath.join(os.tmpdir(), "survev-test-"));
    beforeAll(async () => {
        Object.assign(Config.database, { enabled: true, embedded: true, embeddedDir: npath.join(dir, "database") });
        before?.();
        api.db = (await import("../../server/src/api/db/index.ts")).db;
        api.schema = await import("../../server/src/api/db/schema.ts");
        const { AuthRouter } = await import("../../server/src/api/routes/user/AuthRouter.ts");
        const { UserRouter } = await import("../../server/src/api/routes/user/UserRouter.ts");
        const { PrivateRouter } = await import("../../server/src/api/routes/private/private.ts");
        const { OwnerRouter } = await import("../../server/src/api/routes/OwnerRouter.ts");
        api.routers = { auth: AuthRouter, user: UserRouter, private: PrivateRouter, owner: OwnerRouter };
    }, 60_000);
    afterAll(async () => {
        await (await import("../../server/src/api/db/index.ts")).closeDatabase();
        // (a folder this made itself)
        fs.rmSync(dir, { recursive: true, force: true });
    });
}

let ip = 1;

/** a browser: it keeps its cookies */
export class Browser {
    cookies = new Map<string, string>();
    address = `10.${ip >> 8}.${ip++ & 255}.7`;
    userId = "";

    /** somebody who is signed in already, without the slow business with passwords */
    static async player(name: string) {
        const { createSession } = await import("../../server/src/api/auth/index.ts");
        const browser = new Browser();
        browser.userId = `id-${name}`;
        await api.db.insert(api.schema.usersTable).values({
            id: browser.userId,
            authId: browser.userId,
            slug: name.toLowerCase(),
            username: name,
            usernameSet: true,
            linked: true,
        });
        const token = randomBytes(20).toString("hex");
        await createSession(token, browser.userId);
        browser.cookies.set("session", token);
        return browser;
    }

    async post(path: string, body: object = {}, headers: Record<string, string> = {}) {
        const [part, ...rest] = path.split("/");
        const res = await api.routers[part].request(`/${rest.join("/")}`, {
            method: "POST",
            headers: {
                "content-type": "application/json",
                cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
                ...headers,
            },
            body: JSON.stringify(body),
        }, { incoming: { socket: { remoteAddress: this.address } } });
        for (const cookie of res.headers.getSetCookie()) {
            const [name, value] = cookie.split(";")[0].split("=");
            if (value) this.cookies.set(name, value);
            else this.cookies.delete(name);
        }
        const text = await res.text();
        let json = {};
        try {
            json = JSON.parse(text);
        } catch {
            json = { text };
        }
        return { status: res.status, ...json as any };
    }

    /** what the match servers say, with their key */
    static tell(path: string, body: object) {
        return new Browser().post(`private/${path}`, body, { "survev-api-key": Config.secrets.SURVEV_API_KEY });
    }
}
