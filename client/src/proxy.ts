import type { ProxyDef } from "../../shared/types/api.ts";
import { offline } from "./offline.ts";

declare const PROXY_DEFS: Record<string, ProxyDef>;

/** without a server the page itself takes care of accounts */
const OFFLINE: ProxyDef = { password: true, signUp: true };

export const proxy = {
    getProxyDef() {
        if (offline) return { proxy: window.location.hostname, def: OFFLINE };

        for (const proxy in PROXY_DEFS) {
            if (window.location.hostname.indexOf(proxy) !== -1) {
                return { proxy: proxy, def: PROXY_DEFS[proxy] };
            }
        }

        if (PROXY_DEFS.default) {
            return {
                proxy: window.location.hostname,
                def: PROXY_DEFS.default,
            };
        }

        return null;
    },

    loginSupported(loginType: keyof ProxyDef) {
        const proxyDef = proxy.getProxyDef();
        return proxyDef ? !!(proxyDef.def[loginType] || proxyDef.def.all) : false;
    },

    /** may players make their own accounts here? */
    signUpOpen() {
        return !!proxy.getProxyDef()?.def.signUp;
    },

    anyLoginSupported() {
        return (
            proxy.loginSupported("google")
            || proxy.loginSupported("discord")
            || proxy.loginSupported("mock")
            || proxy.loginSupported("password")
        );
    },
};
