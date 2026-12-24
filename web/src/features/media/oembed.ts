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
 * and on a short list of that provider's image hosts. No redirect is followed, every
 * request has a deadline, and both bodies are cut off at a byte cap while they stream.
 * Nothing here throws: any failure is "no cover".
 */

export const COVER_FETCH_TIMEOUT_MS = 5_000;
export const MAX_OEMBED_BYTES = 256 * 1024;
export const MAX_COVER_BYTES = 2 * 1024 * 1024;

const ENDPOINTS: Record<EmbedProvider, (address: string) => string> = {
  youtube: (a) => `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(a)}`,
  vimeo: (a) => `https://vimeo.com/api/oembed.json?width=640&url=${encodeURIComponent(a)}`,
  spotify: (a) => `https://open.spotify.com/oembed?url=${encodeURIComponent(a)}`,
  soundcloud: (a) => `https://soundcloud.com/oembed?format=json&url=${encodeURIComponent(a)}`,
};

/** The hosts each provider serves cover pictures from (checked against its real answers). */
export const COVER_HOSTS: Record<EmbedProvider, readonly string[]> = {
  youtube: ["i.ytimg.com"],
  vimeo: ["i.vimeocdn.com"],
  spotify: ["image-cdn-ak.spotifycdn.com", "image-cdn-fa.spotifycdn.com", "image-cdn-ig.spotifycdn.com", "i.scdn.co"],
  soundcloud: ["i1.sndcdn.com"],
};

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp", "image/gif"]);
const answer = z.object({ thumbnail_url: z.string().min(1).max(2048) });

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
  const ok = url.protocol === "https:" && !url.username && !url.password && !url.port && COVER_HOSTS[provider].includes(url.hostname);
  return ok ? url : null;
}

/** The body as bytes, stopped (and the connection cancelled) as soon as it passes `max`. */
async function readCapped(res: Response, max: number): Promise<Uint8Array> {
  const declared = res.headers.get("content-length");
  if (declared !== null && Number(declared) > max) throw new Refused("too_large");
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
      throw new Refused("too_large");
    }
    chunks.push(value);
  }
  if (size === 0) throw new Refused("empty");
  return Buffer.concat(chunks, size);
}

async function get(url: string, accept: string, types: (type: string) => boolean, max: number, fetchImpl: typeof fetch): Promise<Uint8Array> {
  const res = await fetchImpl(url, {
    redirect: "manual",
    credentials: "omit",
    headers: { accept },
    signal: AbortSignal.timeout(COVER_FETCH_TIMEOUT_MS),
  });
  if (res.status !== 200) {
    await res.body?.cancel().catch(() => {});
    throw new Refused(res.status >= 500 ? "server_error" : res.status >= 300 && res.status < 400 ? "redirect" : "status", res.status >= 500);
  }
  const type = (res.headers.get("content-type") ?? "").split(";")[0].trim().toLowerCase();
  if (!types(type)) {
    await res.body?.cancel().catch(() => {});
    throw new Refused("content_type");
  }
  return readCapped(res, max);
}

/**
 * The provider's cover picture for an accepted address. Null when the provider has none or refused (a wrong host or type, bad JSON,
 * a 4xx answer, a redirect): final. Undefined when the try failed in a way that may pass (a network error, a timeout, a 5xx answer):
 * the caller tries again later. Only the provider's name and the reason are logged.
 */
export async function fetchProviderCover(embed: Pick<EmbedInfo, "provider" | "canonicalUrl">, fetchImpl: typeof fetch = fetch): Promise<Uint8Array | null | undefined> {
  try {
    const json = await get(ENDPOINTS[embed.provider](embed.canonicalUrl), "application/json", (t) => t === "application/json", MAX_OEMBED_BYTES, fetchImpl);
    let body: unknown;
    try {
      body = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(json));
    } catch {
      throw new Refused("bad_json");
    }
    const parsed = answer.safeParse(body);
    if (!parsed.success) throw new Refused("bad_json");
    const thumbnail = acceptedCoverUrl(parsed.data.thumbnail_url, embed.provider);
    if (!thumbnail) throw new Refused("thumbnail_host");
    return await get(thumbnail.href, "image/*", (t) => IMAGE_TYPES.has(t), MAX_COVER_BYTES, fetchImpl);
  } catch (err) {
    const refused = err instanceof Refused;
    const reason = refused ? err.message : (err as Error)?.name === "TimeoutError" ? "timeout" : "network";
    logger.warn({ provider: embed.provider, reason }, "Cover fetch failed");
    return refused && !err.transient ? null : undefined;
  }
}
