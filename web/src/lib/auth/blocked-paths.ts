/**
 * Better Auth endpoints that are never reachable over HTTP.
 * COVALink calls the same operations through `auth.api.*` from its own server
 * code, which these blocks don't affect:
 * - `/delete-user`, `/delete-user/callback`: deletion needs COVALink's typed
 *   confirmation, so it goes only through the account Server Action.
 * - `/verify-email` (GET, token in the query) and `/reset-password/<token>`
 *   (GET, token in the path): COVALink's links carry tokens in the fragment
 *   and submit them in request bodies; these URLs would put tokens in access
 *   logs.
 * - `/token` and everything under `/admin` and `/oauth2` except the endpoints
 *   apps need (`APP_PATHS`): connecting an app goes only through COVALink's
 *   Allow page, and nothing else of the OAuth provider is used.
 * - everything under `/two-factor`: COVALink's own rules (one method, limits per
 *   account, a code for every change) live in features/account/two-step.ts,
 *   and these endpoints would go around them.
 * `POST /reset-password` stays public for a token in the body; a `token` in
 * its query string is refused by `isBlockedAuthRequest`.
 */
export const BLOCKED_AUTH_PATHS = [
  "/delete-user",
  "/delete-user/callback",
  "/verify-email",
  "/token",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/get-totp-uri",
  "/two-factor/verify-totp",
  "/two-factor/send-otp",
  "/two-factor/verify-otp",
  "/two-factor/verify-backup-code",
  "/two-factor/generate-backup-codes",
] as const;

/** What a connected app calls itself; open only while the site switch is on (features/connected-apps/gate.ts). */
const APP_PATHS: readonly string[] = ["/oauth2/authorize", "/oauth2/token", "/oauth2/register", "/oauth2/revoke", "/jwks"];

/**
 * Every address under `/api/auth` that answers: what COVALink's own pages call, what apps call, and the library's own
 * session and error addresses. A new client call needs its address here.
 */
const KNOWN_PATHS: readonly string[] = [
  "/sign-in/email",
  "/sign-up/email",
  "/sign-out",
  "/request-password-reset",
  "/reset-password",
  "/change-password",
  "/send-verification-email",
  "/update-user",
  "/get-session",
  "/error",
  ...APP_PATHS,
];

const AUTH_BASE = "/api/auth";

/**
 * Decodes a request path and normalizes letter case, backslashes, repeated or
 * trailing slashes and dot segments; `null` when it can't be decoded.
 */
function normalizePath(pathname: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    return null;
  }
  const segments: string[] = [];
  for (const part of decoded.toLowerCase().replaceAll("\\", "/").split("/")) {
    if (part === "" || part === ".") continue;
    if (part === "..") segments.pop();
    else segments.push(part);
  }
  return `/${segments.join("/")}`;
}

/**
 * True when a request path (the URL's pathname, still percent-encoded) would
 * reach a blocked endpoint. Decoding, letter case, repeated or trailing
 * slashes and dot segments are normalized first, so spelling variants can't
 * slip past; a path that can't be decoded is blocked.
 */
export function isBlockedAuthPath(pathname: string): boolean {
  const path = normalizePath(pathname);
  if (path === null) return true;
  if (!path.startsWith(`${AUTH_BASE}/`)) return false;
  const rest = path.slice(AUTH_BASE.length);
  if ((BLOCKED_AUTH_PATHS as readonly string[]).includes(rest)) return true;
  if (/^\/(oauth2|admin|two-factor|\.well-known)(\/|$)/.test(rest) && !APP_PATHS.includes(rest)) return true;
  return rest.startsWith("/reset-password/") || rest.startsWith("/delete-user/") || rest.startsWith("/verify-email/");
}

/**
 * Whether a path is one of `KNOWN_PATHS`, spelled exactly so but for one trailing slash. Better Auth counts a request
 * for its limits before it looks for the endpoint, so every made-up address would leave a row in the database.
 */
export function isKnownAuthPath(pathname: string): boolean {
  return pathname.startsWith(`${AUTH_BASE}/`) && KNOWN_PATHS.includes(pathname.slice(AUTH_BASE.length).replace(/\/$/, ""));
}

/** The endpoint a connected app's request reaches (`/oauth2/token`), or null for every other path. */
export function appAuthPath(pathname: string): string | null {
  const rest = normalizePath(pathname)?.slice(AUTH_BASE.length) ?? "";
  return APP_PATHS.includes(rest) ? rest : null;
}

/**
 * The external request guard for the Better Auth catch-all: a blocked path,
 * or `/reset-password` with a `token` query parameter. Better Auth
 * 1.7.32 reads `ctx.body.token || ctx.query?.token`, so the query form would
 * reset a password with the token in the request target, where proxies and
 * access logs keep it. Any method is refused: only POST is routed, but no
 * request should carry a reset token in its URL. The query is read exactly as
 * Better Auth's router reads it (`URL.searchParams`, decoded keys).
 */
export function isBlockedAuthRequest(request: Pick<Request, "url">): boolean {
  const url = new URL(request.url);
  if (isBlockedAuthPath(url.pathname)) return true;
  return normalizePath(url.pathname) === `${AUTH_BASE}/reset-password` && url.searchParams.has("token");
}
