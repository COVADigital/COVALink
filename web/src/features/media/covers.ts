import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { mediaAssets } from "@/db/schema";
import { consumeAttempt } from "@/features/account/throttle";
import { parseEmbed, type EmbedKind } from "@/features/blocks/embeds";
import { addressesToLookUp, lookedUp, settled, type FoundCovers } from "./cover-fields";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { ImageRejectedError, processImage } from "./pipeline";
import { fetchProviderCover } from "./oembed";
import { mediaKeyFromUrl } from "./layout.mjs";
import { deleteMedia, storeAsset } from "./service";
import { mediaStorage } from "./storage";
import { decodeGate } from "./upload";
import { ConcurrencyGate, DeadlineError, GateSaturatedError, withDeadline } from "./gate";

/**
 * Covers for video and music blocks. When a save carries an address that no
 * stored block has been looked up for, the server asks the provider for its
 * cover (`oembed.ts`) and keeps a copy as the owner's own image, counted in
 * their storage quota. `coverAuto` and `coverFor` are the server's:
 * every save rewrites them from what is stored, so what a browser sends there
 * is never used. A final failure is remembered; one that may be temporary
 * (network, timeout, 5xx, a busy server) is retried on a later save.
 */

/** Provider lookups per owner per hour, counted whether or not they work. */
export const COVER_FETCHES_PER_HOUR = 20;
/** Provider requests in flight at once, for the whole server; more wait briefly, then the look-up is skipped and tried on a later save. */
export const lookupGate = new ConcurrencyGate({ maxActive: 4, maxQueued: 16, queueTimeoutMs: 10_000 });
/** Addresses looked up in one save. */
const MAX_PER_SAVE = 4;

/** "full": the owner's image storage has no room for it. */
type Outcome = { cover: string | null; playerId?: string } | "full" | undefined;

/**
 * Fetches, re-encodes and stores one cover. A string is its `/media/` address; null, the provider had none or the picture
 * is unusable (final); undefined, it wasn't done and may pass (a limit, a busy server, a network or 5xx failure), so a later save tries again.
 * Only the owner's storage quota applies to the copy; the lookup limit above is what bounds how often this runs.
 * `idOnly`: a cover is already stored for the address, so only the player id is read and no new copy is made.
 */
async function storeCover(ownerId: string, address: string, kind: EmbedKind, idOnly: boolean): Promise<Outcome> {
  const embed = parseEmbed(address, kind);
  if (!embed) return { cover: null };
  if (!(await consumeAttempt(`cover-fetch:${ownerId}`, 3600, COVER_FETCHES_PER_HOUR, { refusedExtend: false }))) return undefined;
  let bytes: Uint8Array | null | undefined;
  const extras: { playerId?: string; idOnly?: boolean } = { idOnly };
  try {
    bytes = await lookupGate.run(() => fetchProviderCover(embed, fetch, extras));
  } catch (err) {
    if (err instanceof GateSaturatedError) return undefined;
    throw err;
  }
  if (bytes === undefined) return undefined;
  if (!bytes) return { cover: null, playerId: extras.playerId };
  const storage = mediaStorage();
  const temp = await storage.writeTemp(bytes);
  try {
    const image = await withDeadline(decodeGate.run(() => processImage(temp, "background")), 20_000);
    return { cover: (await storeAsset(ownerId, "background", image, `${embed.label} cover`, storage)).asset.url, playerId: extras.playerId };
  } catch (err) {
    if (err instanceof ImageRejectedError) return { cover: null, playerId: extras.playerId };
    if (err instanceof AppError && err.code === "LIMIT") return "full";
    if (!(err instanceof GateSaturatedError || err instanceof DeadlineError)) logger.warn({ provider: embed.provider, errCode: (err as { code?: string })?.code }, "Cover could not be stored");
    return undefined;
  } finally {
    await storage.removeTemp(temp).catch(() => {});
  }
}

/**
 * Looks up every address in `blocks` that no stored block has been looked up
 * for. Slow (network), so call it before opening a transaction. Never throws.
 */
export async function prepareCovers(ownerId: string, stored: unknown[], blocks: unknown): Promise<FoundCovers> {
  const found: FoundCovers = new Map<string, string | null>();
  if (!env().MEDIA_COVER_FETCH) return found;
  try {
    // Together, so a save waits for the slowest provider, not for each in turn.
    const have = lookedUp(stored);
    const all = addressesToLookUp(blocks, settled(stored));
    const wanted = all.slice(0, MAX_PER_SAVE);
    // Counted until answered, so the owner hears what is left: past the limit of one save, or not done this time.
    found.missing = all.length;
    const outcomes = await Promise.all(wanted.map(({ address, kind }) => storeCover(ownerId, address, kind, Boolean(have.get(address)))));
    wanted.forEach(({ address, kind }, i) => {
      const outcome = outcomes[i];
      if (!outcome) return;
      found.missing!--;
      // Saving again wouldn't fetch it, so it is told apart from what is left to come.
      if (outcome === "full") return void (found.full = (found.full ?? 0) + 1);
      found.set(address, outcome.cover);
      if (outcome.playerId) (found.players ??= new Map()).set(address, outcome.playerId);
      // A final answer with no id for a provider that needs one: remembered, so later saves don't ask again.
      else if (parseEmbed(address, kind)?.needsPlayerId) (found.noPlayer ??= new Set()).add(address);
    });
    // With no room left, saving again wouldn't fetch the rest either.
    if (found.full) {
      found.full += found.missing;
      found.missing = 0;
    }
  } catch (err) {
    logger.warn({ errCode: (err as { code?: string })?.code }, "Cover look-up failed");
  }
  return found;
}

/** Removes the copies the owner no longer has any use for; a copy a draft or published page still holds is refused by `deleteMedia` and kept. Never throws. */
export async function removeUnusedCovers(ownerId: string, urls: Iterable<string>): Promise<void> {
  for (const url of urls) {
    try {
      const key = mediaKeyFromUrl(url);
      if (!key) continue;
      const [row] = await db
        .select({ id: mediaAssets.id })
        .from(mediaAssets)
        .where(and(eq(mediaAssets.ownerId, ownerId), eq(mediaAssets.storageKey, key), isNull(mediaAssets.stillOf)));
      if (row) await deleteMedia(ownerId, row.id);
    } catch {
      // Still in use, or already gone.
    }
  }
}
