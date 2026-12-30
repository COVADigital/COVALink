import "server-only";
import { hasPagePass, issuePagePass, PAGE_PASS_SECONDS } from "@/features/links/pass";
import { env } from "@/lib/env";
import type { PageAccess, StoredAccess } from "./page-access";

/** The browsers' side of a closed page: one signed cookie per page that was opened. The only place that reads it. */

/** Pages kept open in one browser; the oldest go first, so the cookies can't outgrow a request. */
export const MAX_OPEN_PAGES = 20;

const secure = () => new URL(env().APP_URL).protocol === "https:";
const PLAIN = "covalink-page-";
/** Over https the prefix keeps a neighbouring subdomain from planting one. */
const prefix = () => (secure() ? `__Host-${PLAIN}` : PLAIN);

/** The page cookies of a request, the first of each name. */
function pagePasses(cookies: string): Map<string, string> {
  const start = prefix();
  const found = new Map<string, string>();
  // Not `trim()`: it also drops other Unicode spaces, and then a name that only looks like the protected one would match.
  for (const cookie of cookies.split(/;[ \t]*/)) {
    const at = cookie.indexOf("=");
    if (at < 0 || !cookie.startsWith(start)) continue;
    const id = cookie.slice(start.length, at);
    if (/^[0-9a-f-]{36}$/.test(id) && !found.has(id)) found.set(id, cookie.slice(at + 1));
  }
  return found;
}

/** Whether the page is open to this visitor. Call it on every request, never inside a `use cache` function. */
export function isOpenTo(profileId: string, access: StoredAccess, headers: Pick<Headers, "get">): boolean {
  if (!access) return true;
  if (access === "unreadable") return false;
  return hasPagePass(pagePasses(headers.get("cookie") ?? "").get(profileId), profileId, access);
}

/** The `Set-Cookie` lines that open the page in this browser. */
export function openPageCookies(profileId: string, access: PageAccess, headers: Pick<Headers, "get">): string[] {
  const line = (id: string, value: string, age: number) => `${prefix()}${id}=${value}; Path=/; Max-Age=${age}; HttpOnly; SameSite=Lax${secure() ? "; Secure" : ""}`;
  const until = (value: string) => Number.parseInt(value, 10) || 0;
  const others = [...pagePasses(headers.get("cookie") ?? "")].filter(([id]) => id !== profileId).sort((a, b) => until(b[1]) - until(a[1]));
  return [line(profileId, issuePagePass(profileId, access), PAGE_PASS_SECONDS), ...others.slice(MAX_OPEN_PAGES - 1).map(([id]) => line(id, "", 0))];
}
