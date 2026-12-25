import "server-only";
import { z } from "zod";
import type { EmbedInfo, EmbedProvider } from "@/features/blocks/embeds";
import { logger } from "@/lib/logger";

/**
 * Asks a provider's official oEmbed endpoint for a video or music cover and
 * downloads it, on the server, when the owner saves the block. Visitors only
 * ever load the owner's own stored copy, so none of this contacts a provider on
 * their behalf. The endpoint is built here from an address `parseEmbed` already
 * accepted, never from anything the owner typed; the picture's address comes from the provider's answer, so it must be https
 * and on a short list of that provider's image hosts. No redirect is followed (TIDAL's one hop within tidal.com is the only exception), every
 * request has a deadline, and both bodies are cut off at a byte cap while they stream.
 * A few providers have no oEmbed cover; for those the picture's address is the `og:image` tag of the
 * provider's own page for the accepted address (fixed host, https, no redirect, capped, no HTML parser).
 * Nothing here throws: any failure is "no cover".
 */

export const COVER_FETCH_TIMEOUT_MS = 5_000;
export const MAX_OEMBED_BYTES = 256 * 1024;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;
export const MAX_PAGE_BYTES = 512 * 1024;

/** Providers whose oEmbed answer carries the cover. The others are read from their page (`PAGE_COVER`). */
const ENDPOINTS: Partial<Record<EmbedProvider, (address: string) => string>> = {
  youtube: (a) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(a)}`,
  vimeo: (a) => `https://vimeo.com/api/oembed.json?width=640&url=${encodeURIComponent(a)}`,
  spotify: (a) => `https://open.spotify.com/oembed?url=${encodeURIComponent(a)}`,
  soundcloud: (a) => `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(a)}`,
  dailymotion: (a) => `https://www.dailymotion.com/services/oembed?format=json&url=${encodeURIComponent(a)}`,
  streamable: (a) => `https://api.streamable.com/oembed.json?url=${encodeURIComponent(a)}`,
  loom: (a) => `https://www.loom.com/v1/oembed?url=${encodeURIComponent(a)}`,
  deezer: (a) => `https://api.deezer.com/oembed?url=${encodeURIComponent(a)}`,
  mixcloud: (a) => `https://app.mixcloud.com/oembed/?format=json&url=${encodeURIComponent(a)}`,
  rumble: (a) => `https://rumble.com/api/Media/oembed.json?url=${encodeURIComponent(a)}`,
};

/** The hosts each provider serves cover pictures from (checked against its real answers). */
export const COVER_HOSTS: Record<EmbedProvider, readonly string[]> = {
  youtube: ["i.ytimg.com"],
  vimeo: ["i.vimeocdn.com"],
  spotify: ["image-cdn-ak.spotifycdn.com", "image-cdn-fa.spotifycdn.com", "image-cdn-ig.spotifycdn.com", "i.scdn.co"],
  soundcloud: ["i1.sndcdn.com"],
  dailymotion: ["s1.dmcdn.net", "s2.dmcdn.net"],
  streamable: ["cdn-cf-west.streamable.com"],
  loom: ["cdn.loom.com"],
  twitch: ["static-cdn.jtvnw.net"],
  deezer: ["cdn-images.dzcdn.net"],
  mixcloud: ["thumbnailer.mixcloud.com"],
  applemusic: ["is1-ssl.mzstatic.com"],
  applepodcasts: ["is1-ssl.mzstatic.com"],
  audiomack: ["i.audiomack.com"],
  bandcamp: ["f4.bcbits.com"],
  tidal: ["resources.tidal.com"],
  kick: ["files.kick.com"],
  rumble: ["hugh.cdn.rumble.cloud"],
};

/** A provider whose picture must also start with this path: Twitch's own pages carry a generic logo that isn't a cover. */
const COVER_PATH_PREFIX: Partial<Record<EmbedProvider, string>> = { twitch: "/jtv_user_pictures/", tidal: "/images/", kick: "/images/user/" };

/** The picture address in the page itself, for the providers with no oEmbed cover. Only the first `MAX_PAGE_BYTES` of the page are read: the tag sits in its head. */
const PAGE_COVER = new Set<EmbedProvider>(["twitch", "applemusic", "applepodcasts", "audiomack", "bandcamp", "tidal", "kick"]);

/** TIDAL answers an album's address with one redirect to the same address with its title in it; that one hop, within tidal.com, is followed. */
const followTidal = (target: URL) => target.protocol === "https:" && target.hostname === "tidal.com" && !target.port && !target.username && !target.password && /^\/(?:album|track|playlist|video)\//.test(target.pathname);

/** What the provider's page or answer says about the player, which the link doesn't: Bandcamp's item id, Rumble's embed id. */
const BANDCAMP_PROPERTIES = z.object({ item_type: z.enum(["a", "t"]), item_id: z.number().int().positive().max(Number.MAX_SAFE_INTEGER) });
export function bandcampPlayerId(html: string, address: string): string | null {
  for (const tag of metaTags(html)) {
    if (!/\bname\s*=\s*["']bc-page-properties["']/i.test(tag)) continue;
    const content = /\bcontent\s*=\s*"([^"]{1,2000})"/i.exec(tag)?.[1];
    if (!content) return null;
    try {
      const parsed = BANDCAMP_PROPERTIES.safeParse(JSON.parse(content.replaceAll("&quot;", '"')));
      if (parsed.success && parsed.data.item_type === (address.includes("/album/") ? "a" : "t")) return String(parsed.data.item_id);
    } catch {
      // Not JSON: no id.
    }
    return null;
  }
  return null;
}
const RUMBLE_PLAYER = /<iframe[^>]{0,500}?\ssrc=\\?"https:\/\/rumble\.com\/embed\/(v[a-z0-9]{4,10})\/\\?"/;

// "image/jpg" is not a registered type, but Streamable serves its pictures with it; the decode step still rejects anything that isn't an image.
const IMAGE_TYPES = new Set(["image/jpeg", "image/jpg", "image/png", "image/webp", "image/gif"]);
const answer = z.object({ thumbnail_url: z.string().min(1).max(2048) });
/** Only Rumble's answer is read for its `html`; every other provider's is ignored. */
const rumbleAnswer = answer.extend({ html: z.string().max(4096).optional() });

/** A refusal. `transient` ones (a 5xx answer) may go away, so they are not remembered as "no cover". */
class Refused extends Error {
  constructor(
    reason: string,
    readonly transient = false,
  ) {
    super(reason);
  }
}

/** The thumbnail address if it is plain https on one of the provider's image hosts, else null. */
export function acceptedCoverUrl(raw: string, provider: EmbedProvider): URL | null {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const ok = url.protocol === "https:" && !url.username && !url.password && !url.port && COVER_HOSTS[provider].includes(url.hostname) && url.pathname.startsWith(COVER_PATH_PREFIX[provider] ?? "/");
  return ok ? url : null;
}

/** Meta tags sit in the head: Apple, Audiomack, Twitch, Kick, Bandcamp and TIDAL all put them in the first 20 KB, and every head ends before 101 KB. */
const HEAD_SCAN_BYTES = 128 * 1024;

/** The `<meta ...>` tags of the head (of at most `HEAD_SCAN_BYTES`), found in one pass over the text so a hostile page costs no more than its length. */
function* metaTags(html: string): Generator<string> {
  const end = html.slice(0, HEAD_SCAN_BYTES).search(/<\/head/i);
  const head = end < 0 ? html.slice(0, HEAD_SCAN_BYTES) : html.slice(0, end);
  let close = -1;
  for (const m of head.matchAll(/<meta(?=\s)/gi)) {
    // One `>` search serves every tag that starts before it.
    if (close < m.index) close = head.indexOf(">", m.index);
    if (close < 0) return;
    if (close - m.index <= 2000) yield head.slice(m.index, close + 1);
  }
}

/**
 * The `og:image` address of a page, or null. Reads `<meta>` tags with bounded patterns, in either attribute order and with
 * either kind of quote; only `&amp;` is decoded. Nothing is parsed or run, and the result is checked by `acceptedCoverUrl`.
 */
export function ogImageAddress(html: string): string | null {
  for (const tag of metaTags(html)) {
    const attrs = new Map<string, string>();
    for (const m of tag.matchAll(/\b([a-z:-]{1,20})\s*=\s*(?:"([^"]{0,2048})"|'([^']{0,2048})')/gi)) attrs.set(m[1].toLowerCase(), m[2] ?? m[3]);
    const name = attrs.get("property") ?? attrs.get("name");
    const content = attrs.get("content");
    if (name?.toLowerCase() === "og:image" && content) return content.replaceAll("&amp;", "&");
  }
  return null;
}

/** The body as bytes, stopped (and the connection cancelled) as soon as it passes `max`: refused, or, for `head`, cut to its first `max` bytes. */
async function readCapped(res: Response, max: number, head = false): Promise<Uint8Array> {
  const declared = res.headers.get("content-length");
  if (!head && declared !== null && Number(declared) > max) throw new Refused("too_large");
  if (!res.body) throw new Refused("empty");
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel().catch(() => {});
      if (!head) throw new Refused("too_large");
      chunks.push(value.subarray(0, value.length - (size - max)));
      size = max;
      break;
    }
    chunks.push(value);
  }
  if (size === 0) throw new Refused("empty");
  return Buffer.concat(chunks, size);
}

async function get(url: string, accept: string, types: (type: string) => boolean, max: number, fetchImpl: typeof fetch, head = false, follow?: (target: URL) => boolean): Promise<Uint8Array> {
  const res = await fetchImpl(url, {
    redirect: "manual",
    credentials: "omit",
    headers: { accept },
    signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
  });
  if (follow && (res.status === 301 || res.status === 302 || res.status === 308)) {
    await res.body?.cancel().catch(() => {});
    let target: URL | null = null;
    try {
      target = new URL(res.headers.get("location") ?? "", url);
    } catch {
      // Not an address: refused below.
    }
    if (target && follow(target)) return get(target.href, accept, types, max, fetchImpl, head);
    throw new Refused("redirect");
  }
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => {});
    // A rate limit or request timeout may pass, like a 5xx answer.
    const transient = res.status >= 500 || res.status === 429 || res.status === 408;
    throw new Refused(res.status >= 500 ? "server_error" : res.status >= 300 && res.status < 400 ? "redirect" : "status", transient);
  }
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!types(type)) {
    await res.body?.cancel().catch(() => {});
    throw new Refused("content_type");
  }
  return readCapped(res, max, head);
}

/**
 * The provider's cover picture for an accepted address. Null when the provider has none or refused (a wrong host or type, bad JSON,
 * a 4xx answer, a redirect): final. Undefined when the try failed in a way that may pass (a network error, a timeout, a 5xx answer):
 * the caller tries again later. Only the provider's name and the reason are logged.
 */
export async function fetchProviderCover(
  embed: Pick<EmbedInfo, "provider" | "canonicalUrl">,
  fetchImpl: typeof fetch = fetch,
  /** Filled in with the player id of a Bandcamp or Rumble link, when the provider's answer has one. `idOnly` stops (null) once that is read, without downloading the cover. */
  extras: { playerId?: string; idOnly?: boolean } = {},
): Promise<Uint8Array | null | undefined> {
  try {
    let address: string | null;
    if (PAGE_COVER.has(embed.provider)) {
      const page = await get(embed.canonicalUrl, "text/html", (t) => t === "text/html", MAX_PAGE_BYTES, fetchImpl, true, embed.provider === "tidal" ? followTidal : undefined);
      const html = new TextDecoder("utf-8").decode(page);
      if (embed.provider === "bandcamp") extras.playerId = bandcampPlayerId(html, embed.canonicalUrl) ?? undefined;
      if (extras.idOnly) return null;
      address = ogImageAddress(html);
      if (!address) throw new Refused("no_og_image");
    } else {
      const json = await get(ENDPOINTS[embed.provider]!(embed.canonicalUrl), "application/json", (t) => t === "application/json", MAX_OEMBED_BYTES, fetchImpl);
      let body: unknown;
      try {
        body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
      } catch {
        throw new Refused("bad_json");
      }
      const parsed = (embed.provider === "rumble" ? rumbleAnswer : answer).safeParse(body);
      if (!parsed.success) throw new Refused("bad_json");
      if (embed.provider === "rumble") extras.playerId = RUMBLE_PLAYER.exec((parsed.data as { html?: string }).html ?? "")?.[1];
      if (extras.idOnly) return null;
      // Streamable sometimes answers without the scheme.
      address = embed.provider === "streamable" && parsed.data.thumbnail_url.startsWith("//") ? `https:${parsed.data.thumbnail_url}` : parsed.data.thumbnail_url;
    }
    const thumbnail = acceptedCoverUrl(address, embed.provider);
    if (!thumbnail) throw new Refused("thumbnail_host");
    // Loom's thumbnail is an animated picture of several MiB; the still of the same name is small.
    if (embed.provider === "loom") thumbnail.pathname = thumbnail.pathname.replace(/\.gif$/, ".jpg");
    return await get(thumbnail.href, "image/*", (t) => IMAGE_TYPES.has(t), MAX_COVER_BYTES, fetchImpl);
  } catch (err) {
    const refused = err instanceof Refused;
    const reason = refused ? err.message : (err as Error)?.name === "TimeoutError" ? "timeout" : "network";
    logger.warn({ provider: embed.provider, reason }, "Cover fetch failed");
    return refused && !err.transient ? null : undefined;
  }
}

/** Provider text made safe to show: no control or line-separator characters, trimmed and cut to a title's length. */
const clean = (text: string | undefined) =>
  (text ?? "").replace(/[\p{Cc}\p{Zl}\p{Zp}\u202a-\u202e\u2066-\u2069]/gu, "").trim().slice(0, 100).replace(/[\ud800-\udbff]$/, "").trim();

const spotifyRelease = z.object({ title: z.string().max(2048), thumbnail_url: z.string().max(2048).optional() });
/** Text only. Apple's artwork may only be shown beside its store badge, so it is never read. */
const itunesRelease = z.object({
  results: z.array(z.object({ collectionName: z.string().max(2048).optional(), artistName: z.string().max(2048).optional(), releaseDate: z.string().max(40).optional() })).max(200),
});

export interface Release {
  title: string;
  artist?: string;
  /** `YYYY-MM-DD`. */
  date?: string;
  /** The cover's bytes as the provider sent them; the caller re-encodes them. */
  cover?: Uint8Array;
}

/**
 * What a provider knows about a release, with the same rules as covers: a fixed host and an address built here,
 * no redirect, a deadline, a byte cap, the expected content type and a checked answer. Spotify's oEmbed gives a
 * title and a cover; iTunes gives a UPC's title, artist and date. Null when there is nothing; never throws.
 */
export async function fetchRelease(source: { spotify: string } | { upc: string }, fetchImpl: typeof fetch = fetch): Promise<Release | null> {
  const provider = "spotify" in source ? "spotify" : "itunes";
  const read = async <T>(url: string, types: string[], schema: z.ZodType<T>) => {
    const bytes = await get(url, "application/json", (t) => types.includes(t), MAX_OEMBED_BYTES, fetchImpl);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    } catch {
      throw new Refused("bad_json");
    }
    const parsed = schema.safeParse(body);
    if (!parsed.success) throw new Refused("bad_json");
    return parsed.data;
  };
  const reasonOf = (err: unknown) => (err instanceof Refused ? err.message : (err as Error)?.name === "TimeoutError" ? "timeout" : "network");
  try {
    if ("upc" in source) {
      // iTunes labels its JSON as JavaScript.
      const { results } = await read(`https://itunes.apple.com/lookup?upc=${encodeURIComponent(source.upc)}`, ["text/javascript", "application/json"], itunesRelease);
      const found = results.find((r) => clean(r.collectionName));
      if (!found) return null;
      const date = z.iso.date().safeParse(found.releaseDate?.slice(0, 10));
      return { title: clean(found.collectionName), artist: clean(found.artistName) || undefined, date: date.success ? date.data : undefined };
    }
    const answered = await read(ENDPOINTS.spotify!(source.spotify), ["application/json"], spotifyRelease);
    const title = clean(answered.title);
    if (!title) return null;
    const thumbnail = answered.thumbnail_url ? acceptedCoverUrl(answered.thumbnail_url, "spotify") : null;
    let cover: Uint8Array | undefined;
    if (thumbnail) {
      cover = await get(thumbnail.href, "image/*", (t) => IMAGE_TYPES.has(t), MAX_COVER_BYTES, fetchImpl).catch((err: unknown) => {
        logger.warn({ provider, reason: reasonOf(err) }, "Release cover fetch failed");
        return undefined;
      });
    }
    return { title, cover };
  } catch (err) {
    logger.warn({ provider, reason: reasonOf(err) }, "Release lookup failed");
    return null;
  }
}
