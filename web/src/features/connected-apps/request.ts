export const MAX_APP_NAME = 60;

/** The app's own name for itself, made safe to show: one line, no invisible or direction-changing characters. */
export function appName(name: string | null | undefined): string {
  const clean = (name ?? "").replace(/[\p{C}\p{Zl}\p{Zp}]/gu, " ").replace(/\s+/g, " ").trim();
  return clean.length > MAX_APP_NAME ? `${clean.slice(0, MAX_APP_NAME - 1)}…` : clean || "An unnamed app";
}

/**
 * Where an app's sign-in request leads back to, in words, or null when the address isn't one the app registered.
 * An app on the person's own computer may use any port there (RFC 8252).
 */
export function returnsTo(registered: readonly string[], redirectUri: string | undefined): string | null {
  if (!redirectUri || !URL.canParse(redirectUri)) return null;
  const url = new URL(redirectUri);
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  const withoutPort = (raw: string) => {
    const u = new URL(raw);
    u.port = "";
    return u.href;
  };
  const known = registered.some((r) => r === redirectUri || (local && url.protocol === "http:" && URL.canParse(r) && withoutPort(r) === withoutPort(redirectUri)));
  if (!known) return null;
  if (local) return "an app on this computer";
  return url.protocol === "https:" ? url.host : `the app that opens ${url.protocol}// links`;
}
