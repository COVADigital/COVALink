import { getSessionCookie } from "better-auth/cookies";
import { NextResponse, type NextRequest } from "next/server";
import { resolveHandleParam } from "@/features/profiles/handle";
import { getPublishedLegalPages } from "@/features/legal/service";
import { isMediaKitLive } from "@/features/media-kit/live";
import { isShopLive } from "@/features/shop/live";
import { checkLiveProfile } from "@/features/profiles/live-check";
import { requestHost, shortLinkHost } from "@/features/short-links/host";
import { SLUG_PATTERN } from "@/features/short-links/slug";
import { env } from "@/lib/env";

/**
 * Runs before rendering, the only point where an HTTP status can still be
 * chosen (Next.js streams pages with 200 once rendering starts).
 *
 * 1. Private areas: optimistic gate. Requests without a session cookie are
 *    redirected to /login. The authoritative check (valid, unexpired, not
 *    banned) is `requireUser()` / `requireCapability()` in each page.
 * 2. Public profiles (`/{segment}`): canonical redirects (308) and real 404s.
 *    Malformed handles are rejected without I/O; valid ones get one fast
 *    indexed existence lookup, as Next.js recommends for request-time 404s.
 *    A prioritized link answers with a redirect to it (307), which depends on
 *    the visitor and the time, so it must not be cached.
 *    `?unlock=1` (a visitor back from confirming their email) isn't redirected from a page with a block locked by email.
 *    `?lock=open` (a visitor who just opened a closed page) isn't redirected from a page with a lock or warning.
 *    The page repeats the live check and renders only published content.
 */
export async function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const shortHost = shortLinkHost();
  if (shortHost && requestHost(request.headers) === shortHost) return shortDomainGate(request);
  if (isPrivateArea(pathname, "/dashboard") || isPrivateArea(pathname, "/admin")) return authGate(request);
  // Every other path is matched only so the short domain sees all of them; on this site, only these shapes are gated.
  const segments = pathname.split("/").length - 1;
  if (segments === 1 && pathname !== "/") return publicProfileGate(request);
  if (segments === 2 && pathname.endsWith("/media-kit") && !pathname.startsWith("/s/")) return mediaKitGate(request);
  if (segments === 2 && pathname.startsWith("/legal/")) return legalGate(request);
  if (segments === 2 && pathname.endsWith("/shop") && !pathname.startsWith("/s/")) return shopGate(request);
  return NextResponse.next();
}

/** Match an application segment and its descendants, not valid handles that merely share its prefix. */
function isPrivateArea(pathname: string, segment: "/dashboard" | "/admin") {
  return pathname === segment || pathname.startsWith(`${segment}/`);
}

function authGate(request: NextRequest) {
  if (getSessionCookie(request)) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname);
  return NextResponse.redirect(login);
}

/** Top-level segments served by real application routes (not profiles). */
const APP_SEGMENTS = new Set([
  "login", "register", "setup", "forgot-password", "reset-password", "verify-email", "dashboard", "admin", "favicon.ico", "robots.txt", "sitemap.xml",
]);

async function publicProfileGate(request: NextRequest) {
  let segment: string;
  try {
    segment = decodeURIComponent(request.nextUrl.pathname.slice(1));
  } catch {
    return notFound(request);
  }
  if (APP_SEGMENTS.has(segment)) return NextResponse.next();
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") return NextResponse.redirect(new URL(`/${resolved.handle}`, request.url), 308);
  const live = resolved.kind === "not_found" ? null : await checkLiveProfile(resolved.handle, request.headers, {
    stay: request.nextUrl.searchParams.get("unlock") === "1",
    unlocked: request.nextUrl.searchParams.get("lock") === "open",
  });
  if (!live) return notFound(request);
  if (!live.redirect) return NextResponse.next();
  return NextResponse.redirect(new URL(live.redirect, request.url), { status: 307, headers: { "cache-control": "no-store" } });
}

/** 4. A shared media kit (`/{handle}/media-kit`): the same canonical redirects, and a real 404 unless it's shared. */
async function mediaKitGate(request: NextRequest) {
  let segment: string;
  try {
    segment = decodeURIComponent(request.nextUrl.pathname.slice(1, -"/media-kit".length));
  } catch {
    return notFound(request);
  }
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") return NextResponse.redirect(new URL(`/${resolved.handle}/media-kit`, request.url), 308);
  if (resolved.kind === "not_found" || !(await isMediaKitLive(resolved.handle))) return notFound(request);
  return NextResponse.next();
}

/** 5. A profile's shop (`/{handle}/shop`): the same canonical redirects, and a real 404 unless the shop is open. */
async function shopGate(request: NextRequest) {
  let segment: string;
  try {
    segment = decodeURIComponent(request.nextUrl.pathname.slice(1, -"/shop".length));
  } catch {
    return notFound(request);
  }
  const resolved = resolveHandleParam(segment);
  if (resolved.kind === "redirect") return NextResponse.redirect(new URL(`/${resolved.handle}/shop`, request.url), 308);
  if (resolved.kind === "not_found" || !(await isShopLive(resolved.handle))) return notFound(request);
  return NextResponse.next();
}

/** A site page (`/legal/{page}`): a real 404 unless that page is published. */
async function legalGate(request: NextRequest) {
  const page = request.nextUrl.pathname.slice("/legal/".length);
  if (!(await getPublishedLegalPages()).some((p) => p.page === page)) return notFound(request);
  return NextResponse.next();
}

/**
 * 3. The short domain (SHORT_LINK_DOMAIN): `/{slug}` is the short link at `/s/{slug}`, the bare domain opens the
 *    main site, and every other path is a 404, so sign-in, the dashboard, the API and profiles are never served on it.
 */
function shortDomainGate(request: NextRequest) {
  const { pathname } = request.nextUrl;
  // Temporary, so the operator can later give the bare short domain a page of its own.
  if (pathname === "/") return NextResponse.redirect(new URL("/", env().APP_URL), 307);
  const slug = pathname.slice(1).toLowerCase();
  if (!SLUG_PATTERN.test(slug)) return notFound(request);
  return NextResponse.rewrite(new URL(`/s/${slug}`, request.url));
}

function notFound(request: NextRequest) {
  return NextResponse.rewrite(new URL("/_not-found", request.url), { status: 404 });
}

export const config = {
  // Every path but Next.js's build assets, so the short domain can refuse all of them; on the main site only
  // profiles, media kits and the private areas do any work here.
  // Not the upload endpoint: running the proxy makes Next.js buffer the request body, and the endpoint must stop an
  // oversized upload as it streams. On the short domain it still refuses everyone: it needs a session, and the main
  // site's session cookie is never sent to the short domain.
  matcher: ["/((?!_next/static/|_next/image|api/media(?:/|$)).*)"],
};
