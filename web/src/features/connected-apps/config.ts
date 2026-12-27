import { env } from "@/lib/env";

/** What an app asks for: reading the profiles the person ticks, and staying connected without signing in every hour. */
export const APP_SCOPE = "profiles:read";
export const APP_SCOPES = [APP_SCOPE, "offline_access"];

export const appOrigin = () => new URL(env().APP_URL).origin;

/** The address people paste into their AI app. */
export const connectedAppsUrl = () => `${appOrigin()}/api/mcp`;

/**
 * Whether this site's address can be used at all: https, or this computer. The sign-in plugin refuses anything
 * else when it is created, so on a plain http site it is left out and connected apps stay unavailable.
 */
export function addressSupported(origin = appOrigin()): boolean {
  const { protocol, hostname } = new URL(origin);
  return protocol === "https:" || (protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(hostname));
}
