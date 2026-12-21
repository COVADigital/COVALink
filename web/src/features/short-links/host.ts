import { env } from "@/lib/env";

/** The short domain, when short links are served at its root: SHORT_LINK_DOMAIN, unless it is APP_URL's own host. */
export function shortLinkHost(): string | undefined {
  const { APP_URL, SHORT_LINK_DOMAIN } = env();
  return SHORT_LINK_DOMAIN && SHORT_LINK_DOMAIN !== new URL(APP_URL).hostname ? SHORT_LINK_DOMAIN : undefined;
}

/** Where short links live: `https://{short domain}/` when one is set, else `{APP_URL}/s/`. */
export function shortLinkBase(): string {
  const app = new URL(env().APP_URL);
  const host = shortLinkHost();
  return host ? `${app.protocol}//${host}/` : new URL("/s/", app).toString();
}

/** A destination that is itself one of this site's short links would redirect in a loop, or hide one link behind another. */
export function isShortLinkAddress(url: string): boolean {
  const u = new URL(url);
  const app = new URL(env().APP_URL);
  const short = shortLinkHost();
  const host = u.hostname.replace(/\.$/, "");
  let path = u.pathname;
  try {
    path = decodeURIComponent(path);
  } catch {}
  return (host === app.hostname && /^\/+s(\/|$)/i.test(path)) || (!!short && host === short);
}

/** The host a request was sent to, lowercase, without a port or a trailing dot (`short.example.` is the same host). */
export function requestHost(headers: Headers): string {
  return (headers.get("host") ?? "").toLowerCase().replace(/:\d+$/, "").replace(/\.$/, "");
}
