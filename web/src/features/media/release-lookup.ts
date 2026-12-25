import "server-only";
import sharp from "sharp";
import { consumeAttempt } from "@/features/account/throttle";
import { ISRC_NOTE, MANUAL_NOTE, type ReleaseLookup } from "@/features/blocks/release-lookup-types";
import { parseReleaseId } from "@/features/blocks/presave";
import { env } from "@/lib/env";
import { AppError } from "@/lib/errors";
import { lookupGate } from "./covers";
import { DeadlineError, GateSaturatedError, withDeadline } from "./gate";
import { fetchRelease, type Release } from "./oembed";
import { ImageRejectedError, processImage, type ProcessedImage } from "./pipeline";
import { storeAsset } from "./service";
import { mediaStorage } from "./storage";
import { decodeGate } from "./upload";

/**
 * The autofill of a Music Pre-save block: what a provider knows about a release ID, asked only when the owner
 * asks. Nothing is stored by looking up; the cover enters the owner's library only through `storeReleaseCover`.
 * "Look up" then "Use these details" asks the provider once and counts once: the cover is held in memory for
 * that one use. Every call to the provider is counted.
 * The preview picture is a small copy inside the answer, so the owner's browser never contacts the provider.
 */
export const RELEASE_LOOKUPS_PER_HOUR = 30;
const PREVIEW_SIZE = 192;
const BUSY = "Lookups are busy right now. Try again in a moment.";

/**
 * Each owner's last looked-up cover, waiting to be used. In memory only, so after a restart or on another
 * instance using it asks the provider again, counted as usual.
 */
const held = new Map<string, { releaseId: string; image: ProcessedImage; until: number }>();
const HOLD_MS = 10 * 60_000;
const MAX_HELD = 50;

function hold(ownerId: string, releaseId: string, image: ProcessedImage) {
  held.delete(ownerId);
  for (const [owner, entry] of held) if (entry.until < Date.now() || held.size >= MAX_HELD) held.delete(owner);
  held.set(ownerId, { releaseId, image, until: Date.now() + HOLD_MS });
}

async function ask(ownerId: string, source: { spotify: string } | { upc: string }): Promise<Release | null> {
  if (!(await consumeAttempt(`release-lookup:${ownerId}`, 3600, RELEASE_LOOKUPS_PER_HOUR, { refusedExtend: false }))) {
    throw new AppError("That's a lot of lookups. Wait a while, or type the details in.", "LIMIT");
  }
  try {
    return await lookupGate.run(() => fetchRelease(source));
  } catch (err) {
    if (err instanceof GateSaturatedError) throw new AppError(BUSY, "LIMIT");
    throw err;
  }
}

/** The cover through the upload pipeline, or null when the picture can't be used. */
async function decode(bytes: Uint8Array): Promise<ProcessedImage | null> {
  const storage = mediaStorage();
  const temp = await storage.writeTemp(bytes);
  try {
    return await withDeadline(decodeGate.run(() => processImage(temp, "background")), 20_000);
  } catch (err) {
    if (err instanceof ImageRejectedError) return null;
    if (err instanceof GateSaturatedError || err instanceof DeadlineError) throw new AppError(BUSY, "LIMIT");
    throw err;
  } finally {
    await storage.removeTemp(temp).catch(() => {});
  }
}

/** The address Spotify's oEmbed endpoint takes for a stored ID (`spotify:track:…`). */
const spotifyAddress = (id: string) => `https://open.spotify.com/${id.split(":")[1]}/${id.split(":")[2]}`;

export async function lookUpRelease(ownerId: string, input: string): Promise<ReleaseLookup> {
  const parsed = parseReleaseId(input);
  if (!parsed.ok) throw new AppError(parsed.message, "VALIDATION");
  const manual = (note: string): ReleaseLookup => ({ found: false, releaseId: parsed.id, note });
  if (!env().MEDIA_COVER_FETCH) return manual(MANUAL_NOTE);
  if (parsed.kind === "isrc") return manual(ISRC_NOTE);
  const release = await ask(ownerId, parsed.kind === "spotify" ? { spotify: spotifyAddress(parsed.id) } : { upc: parsed.id });
  if (!release) return manual(MANUAL_NOTE);
  const image = release.cover ? await decode(release.cover) : null;
  if (image && parsed.kind === "spotify") hold(ownerId, parsed.id, image);
  const preview = image
    ? `data:image/webp;base64,${(await sharp(image.data).resize(PREVIEW_SIZE, PREVIEW_SIZE, { fit: "inside" }).webp({ quality: 70 }).toBuffer()).toString("base64")}`
    : undefined;
  return { found: true, releaseId: parsed.id, title: release.title, artist: release.artist, date: release.date, preview };
}

/** Puts a Spotify release's cover in the owner's library, with the normal quota, and returns its address. */
export async function storeReleaseCover(ownerId: string, input: string): Promise<{ url: string }> {
  const parsed = parseReleaseId(input);
  const unavailable = new AppError("The cover couldn't be fetched. Add it yourself under the album cover.", "VALIDATION");
  if (!parsed.ok || parsed.kind !== "spotify" || !env().MEDIA_COVER_FETCH) throw unavailable;
  const entry = held.get(ownerId);
  let image = entry && entry.releaseId === parsed.id && entry.until > Date.now() ? entry.image : null;
  // Used once: asking again is counted again.
  if (image) held.delete(ownerId);
  else {
    const release = await ask(ownerId, { spotify: spotifyAddress(parsed.id) });
    image = release?.cover ? await decode(release.cover) : null;
  }
  if (!image) throw unavailable;
  return { url: (await storeAsset(ownerId, "background", image, "Release cover", mediaStorage())).asset.url };
}
