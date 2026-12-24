import { isPlayerId, parseEmbed, type EmbedKind } from "@/features/blocks/embeds";
import { mediaKeyFromUrl } from "./layout.mjs";

/** The pure half of `covers.ts`: reading and rewriting the server-owned cover fields of stored and submitted blocks. */

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);
const EMBED_TYPES: Record<string, EmbedKind> = { video: "video", music: "music" };

function embedBlocks(blocks: unknown): Record<string, unknown>[] {
  return Array.isArray(blocks) ? blocks.filter((b): b is Record<string, unknown> => isObject(b) && typeof b.type === "string" && Object.hasOwn(EMBED_TYPES, b.type) && isObject(b.config)) : [];
}

/** The blocks of a stored profile document, its unfinished kept ones included. */
function documentBlocks(...docs: unknown[]): unknown[] {
  return docs.flatMap((d) => (isObject(d) ? [d.blocks, isObject(d.incomplete) ? d.incomplete.blocks : undefined] : [])).flatMap((b) => (Array.isArray(b) ? b : []));
}

/** Address -> the stored copy of its cover (null when the look-up found none). */
export function lookedUp(docs: unknown[]): Map<string, string | null> {
  const out = new Map<string, string | null>();
  for (const b of embedBlocks(documentBlocks(...docs))) {
    const { coverFor, coverAuto } = b.config as { coverFor?: unknown; coverAuto?: unknown };
    if (typeof coverFor === "string" && !out.get(coverFor)) out.set(coverFor, typeof coverAuto === "string" && mediaKeyFromUrl(coverAuto) ? coverAuto : null);
  }
  return out;
}

/** What one save's look-ups found: the covers by address, and the players' ids (Bandcamp, Rumble) by address. */
export type FoundCovers = Map<string, string | null> & { players?: Map<string, string> };

/** Address -> the player id kept with a stored block looked up for it. */
function keptPlayers(docs: unknown[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const b of embedBlocks(documentBlocks(...docs))) {
    const { coverFor, playerId } = b.config as { coverFor?: unknown; playerId?: unknown };
    const embed = typeof coverFor === "string" ? parseEmbed(coverFor, EMBED_TYPES[b.type as string]) : null;
    if (embed && embed.canonicalUrl === coverFor && isPlayerId(embed.provider, playerId)) out.set(coverFor as string, playerId);
  }
  return out;
}

/** As `lookedUp`, but without an address whose provider needs a player id the stored block lacks (Bandcamp, Rumble): a later save asks again. */
export function settled(docs: unknown[]): Map<string, string | null> {
  const out = lookedUp(docs);
  const players = keptPlayers(docs);
  for (const address of [...out.keys()]) {
    const embed = parseEmbed(address, "video") ?? parseEmbed(address, "music");
    if (embed?.needsPlayerId && !players.has(address)) out.delete(address);
  }
  return out;
}

/** The copies of provider covers a stored document refers to. */
export function autoCoverUrls(...docs: unknown[]): Set<string> {
  return new Set([...lookedUp(docs).values()].filter((v): v is string => v !== null));
}

/** Whether any block holds a video or music address that parses (a cheap check before anything is read). */
export const hasAddressesToLookUp = (blocks: unknown) => addressesToLookUp(blocks, new Map()).length > 0;

/** The addresses a patch's blocks need looked up: new, or changed since they were last looked up. */
export function addressesToLookUp(blocks: unknown, known: Map<string, string | null>): { address: string; kind: EmbedKind }[] {
  const seen = new Set<string>();
  const out: { address: string; kind: EmbedKind }[] = [];
  for (const b of embedBlocks(blocks)) {
    const url = (b.config as { url?: unknown }).url;
    const embed = typeof url === "string" ? parseEmbed(url, EMBED_TYPES[b.type as string]) : null;
    if (embed && !known.has(embed.canonicalUrl) && !seen.has(embed.canonicalUrl)) {
      seen.add(embed.canonicalUrl);
      out.push({ address: embed.canonicalUrl, kind: embed.kind });
    }
  }
  return out;
}

/**
 * The blocks with their server-owned cover fields rewritten: from a stored
 * block looked up for the same address, else from this save's look-ups, else
 * absent (and looked up on a later save). The owner's own `cover` is untouched.
 */
export function applyCovers(blocks: unknown[], stored: unknown[], found: FoundCovers): unknown[] {
  const known = settled(stored);
  const old = lookedUp(stored);
  const players = keptPlayers(stored);
  return blocks.map((b) => {
    if (!isObject(b) || typeof b.type !== "string" || !Object.hasOwn(EMBED_TYPES, b.type) || !isObject(b.config)) return b;
    const config = { ...b.config };
    delete config.coverAuto;
    delete config.coverFor;
    delete config.playerId;
    const embed = typeof config.url === "string" ? parseEmbed(config.url, EMBED_TYPES[b.type]) : null;
    const src = embed ? (known.has(embed.canonicalUrl) ? known.get(embed.canonicalUrl) : found.has(embed.canonicalUrl) ? found.get(embed.canonicalUrl) : old.get(embed.canonicalUrl)) : undefined;
    if (!embed || src === undefined) return { ...b, config };
    const playerId = known.has(embed.canonicalUrl) ? players.get(embed.canonicalUrl) : found.players?.get(embed.canonicalUrl);
    return { ...b, config: { ...config, coverFor: embed.canonicalUrl, ...(src ? { coverAuto: src } : {}), ...(playerId ? { playerId } : {}) } };
  });
}

