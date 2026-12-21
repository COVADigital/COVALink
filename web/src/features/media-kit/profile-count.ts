import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";
import { env } from "@/lib/env";
import type { KitPlatform } from "./kit";

/**
 * "Fill from profile": reads the follower count a platform shows on a public profile, signed out, once, when the
 * owner asks. Only the platform's own address is requested, built here from the name in the owner's link (never the
 * link as typed), redirects are followed only within the platform's own sites, and the page is read for one number
 * and discarded. Sites change their pages and often refuse servers, so every failure is just "type it in".
 */

interface Reader {
  /** The address to request, from the owner's (already validated) profile link; null when it names no profile. */
  target(link: URL): string | null;
  /** The exact hosts the request and its redirects may use. */
  hosts: string[];
  read(body: string): number | null;
}

const segment = (link: URL, i: number) => {
  try {
    return decodeURIComponent(link.pathname.split("/").filter(Boolean)[i] ?? "");
  } catch {
    return "";
  }
};
const RESERVED_PATHS = new Set(["p", "reel", "reels", "explore", "stories", "share", "watch", "groups", "events", "pages", "login"]);

/** "104M", "12.8K", "28,731,045", "2 700 000" → a whole number; null when it isn't one ("1.234" could be either). */
export function parseCount(raw: string): number | null {
  const m = /^(\d{1,3}(?:[,\s\xa0]\d{3})+|\d+(?:\.\d+(?=\s*[KMB]$))?)\s*([KMB])?$/i.exec(raw.trim());
  if (!m) return null;
  const scale = { K: 1e3, M: 1e6, B: 1e9 }[(m[2] ?? "").toUpperCase() as "K" | "M" | "B"] ?? 1;
  const value = Math.round(Number(m[1].replace(/[,\s\xa0]/g, "")) * scale);
  return Number.isSafeInteger(value) && value <= 9_999_999_999 ? value : null;
}

/** The count before "followers" in the page's description tags (Instagram, Facebook, Threads). The patterns stay linear on any page. */
export function followersFromMeta(html: string): number | null {
  for (const tag of html.match(/<meta\b[^<>]*>/gi) ?? []) {
    if (!/\b(?:property|name)\s*=\s*["'](?:og:description|description)["']/i.test(tag)) continue;
    const content = /\bcontent\s*=\s*"([^"]*)"|\bcontent\s*=\s*'([^']*)'/i.exec(tag);
    const m = /(\d[\d.,\s\xa0]{0,15}[KMB]?)\s{1,3}followers\b/i.exec(content?.[1] ?? content?.[2] ?? "");
    const n = m ? parseCount(m[1]) : null;
    if (n !== null) return n;
  }
  return null;
}

/** TikTok puts the profile's numbers in the page's data, under the profile's own entry (not other accounts it lists). */
export function followersFromTikTok(html: string): number | null {
  const at = html.indexOf('"webapp.user-detail"');
  const m = at < 0 ? null : /"followerCount"\s*:\s*(\d{1,12})\b/.exec(html.slice(at));
  return m ? parseCount(m[1]) : null;
}

/** Bluesky's public API answers with the profile as JSON. */
export function followersFromBluesky(body: string): number | null {
  try {
    const n = (JSON.parse(body) as { followersCount?: unknown }).followersCount;
    return typeof n === "number" && Number.isSafeInteger(n) && n >= 0 && n <= 9_999_999_999 ? n : null;
  } catch {
    return null;
  }
}

const named = (pattern: RegExp) => (s: string) => (pattern.test(s) && !RESERVED_PATHS.has(s.toLowerCase()) ? s : null);
const atName = (s: string, pattern: RegExp) => (s.startsWith("@") && pattern.test(s.slice(1)) ? s.slice(1) : null);

export const READERS: Partial<Record<KitPlatform, Reader>> = {
  instagram: {
    hosts: ["www.instagram.com", "instagram.com"],
    target: (l) => {
      const h = named(/^[A-Za-z0-9._]{1,30}$/)(segment(l, 0));
      return h && `https://www.instagram.com/${h}/`;
    },
    read: followersFromMeta,
  },
  threads: {
    hosts: ["www.threads.com", "threads.com", "www.threads.net", "threads.net"],
    target: (l) => {
      const h = atName(segment(l, 0), /^[A-Za-z0-9._]{1,30}$/);
      return h && `https://www.threads.com/@${h}`;
    },
    read: followersFromMeta,
  },
  facebook: {
    hosts: ["www.facebook.com", "facebook.com", "m.facebook.com"],
    target: (l) => {
      const first = segment(l, 0);
      const id = l.searchParams.get("id");
      if (first === "profile.php") return id && /^\d{1,20}$/.test(id) ? `https://www.facebook.com/profile.php?id=${id}` : null;
      const h = named(/^[A-Za-z0-9.-]{1,80}$/)(first);
      return h && `https://www.facebook.com/${h}`;
    },
    read: followersFromMeta,
  },
  tiktok: {
    hosts: ["www.tiktok.com", "tiktok.com"],
    target: (l) => {
      const h = atName(segment(l, 0), /^[A-Za-z0-9._]{1,24}$/);
      return h && `https://www.tiktok.com/@${h}`;
    },
    read: followersFromTikTok,
  },
  bluesky: {
    hosts: ["public.api.bsky.app"],
    target: (l) => {
      const actor = segment(l, 1);
      if (segment(l, 0) !== "profile" || !/^(?:[a-z0-9-]{1,63}\.)+[a-z]{2,63}$|^did:plc:[a-z2-7]{24}$/i.test(actor)) return null;
      return `https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=${encodeURIComponent(actor)}`;
    },
    read: followersFromBluesky,
  },
};

/** Per account and for the whole site, so nobody can make this server hammer the platforms. */
export const FILL_ATTEMPTS = { windowSeconds: 3600, max: 20, siteMax: 200 };

export interface ReadCount {
  platform: KitPlatform;
  url: string;
  followers: number;
  asOf: string;
}

/** This server's signature on a count it read, so a save can tell a filled number from one that only claims to be. */
export function signCount(c: ReadCount): string {
  const key = createHmac("sha256", env().BETTER_AUTH_SECRET).update("covalink:media-kit-fill").digest();
  return createHmac("sha256", key).update(JSON.stringify([c.platform, c.url, c.followers, c.asOf])).digest("hex");
}

export function isReadCount(c: ReadCount & { proof: string }): boolean {
  const [given, expected] = [Buffer.from(c.proof), Buffer.from(signCount(c))];
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const READ_LIMITS = { timeoutMs: 8_000, maxBytes: 2 * 1024 * 1024, maxRedirects: 3 };

/** At most `maxBytes` of the body; the rest is never downloaded. */
async function readCapped(res: Response, maxBytes: number): Promise<string> {
  if (!res.body) return "";
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (size < maxBytes) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    size += value.byteLength;
  }
  await reader.cancel().catch(() => {});
  const all = new Uint8Array(Math.min(size, maxBytes));
  let at = 0;
  for (const c of chunks) {
    const part = c.subarray(0, all.length - at);
    all.set(part, at);
    at += part.length;
  }
  return new TextDecoder().decode(all);
}

/** The follower count on the public profile the link names, or null when it can't be read. */
export async function readProfileCount(platform: KitPlatform, link: URL, fetcher: typeof fetch = fetch): Promise<number | null> {
  const reader = READERS[platform];
  let url: string | null = reader?.target(link) ?? null;
  if (!reader || !url) return null;
  const signal = AbortSignal.timeout(READ_LIMITS.timeoutMs);
  for (let hop = 0; hop <= READ_LIMITS.maxRedirects; hop++) {
    const current: URL = new URL(url);
    if (current.protocol !== "https:" || current.username || current.password || current.port || !reader.hosts.includes(current.hostname)) return null;
    const res: Response = await fetcher(current, {
      redirect: "manual",
      signal,
      cache: "no-store",
      headers: { "user-agent": "Mozilla/5.0 (compatible; COVALink media kit)", "accept-language": "en", accept: "text/html,application/json" },
    });
    if (res.status >= 300 && res.status < 400) {
      const location: string | null = res.headers.get("location");
      await res.body?.cancel().catch(() => {});
      if (!location) return null;
      url = new URL(location, current).toString();
      continue;
    }
    if (!res.ok) {
      await res.body?.cancel().catch(() => {});
      return null;
    }
    return reader.read(await readCapped(res, READ_LIMITS.maxBytes));
  }
  return null;
}
