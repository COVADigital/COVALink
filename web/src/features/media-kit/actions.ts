"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { consumeAttempt } from "@/features/account/throttle";
import { socialDestination } from "@/features/blocks/social-platforms";
import { getSetting } from "@/features/settings/service";
import { getCurrentUser } from "@/lib/auth/session";
import type { ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { FILLABLE_PLATFORMS, KIT_PLATFORMS, mediaKitSchema, type MediaKit } from "./kit";
import { FILL_ATTEMPTS, isReadCount, readProfileCount, signCount } from "./profile-count";

const input = z.object({ profileId: z.uuid(), kit: z.unknown() }).strict();

/** `platforms.0.followers` stays a path, so the form can show the error on its field. */
function fieldErrors(error: z.ZodError): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const issue of error.issues) (out[issue.path.join(".") || "form"] ??= []).push(issue.message);
  return out;
}

/**
 * Saves a profile's whole media kit. A public endpoint: re-checks the session, validates the kit and updates the
 * row only among the caller's profiles. Only `media_kit` changes.
 */
export async function saveMediaKitAction(raw: unknown): Promise<ActionResult<MediaKit>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has expired. Please sign in again." };
  const outer = input.safeParse(raw);
  if (!outer.success) return { ok: false, error: "That profile couldn't be found." };
  const kit = mediaKitSchema.safeParse(outer.data.kit);
  if (!kit.success) return { ok: false, error: "Check the highlighted fields.", fieldErrors: fieldErrors(kit.error) };
  // "Read from the profile" is this server's claim to brands, so it's kept only for a number this server signed.
  kit.data.platforms = kit.data.platforms.map((p) => (p.source === "profile" && isReadCount(p) ? p : { ...p, source: "typed" as const, proof: "" }));
  try {
    const where = and(eq(profiles.id, outer.data.profileId), eq(profiles.ownerId, user.id));
    const [row] = await db.update(profiles).set({ mediaKit: kit.data }).where(where).returning({ handle: profiles.handle });
    if (!row) return { ok: false, error: "That profile couldn't be found.", code: "NOT_FOUND" };
    revalidatePath(`/${row.handle}/media-kit`);
    return { ok: true, data: kit.data };
  } catch (err) {
    logger.error({ err: err instanceof Error ? err.name : "unknown", action: "saveMediaKit", userId: user.id }, "Server action failed");
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const fillInput = z.object({ platform: z.enum(KIT_PLATFORMS), url: z.string().max(2048) }).strict();
const CANT_READ = "Couldn't read the count from that page. Type it in.";

/**
 * "Fill from profile": the follower count on the owner's public profile, read once by the server. A public endpoint:
 * signed in only, the admin setting on, limits per account and for the site, and only a link the kit itself would accept. Nothing is
 * saved here; the number goes back to the form, where the owner can still change it.
 */
export async function fillFromProfileAction(raw: unknown): Promise<ActionResult<{ followers: number; asOf: string; proof: string }>> {
  const user = await getCurrentUser();
  if (!user) return { ok: false, error: "Your session has expired. Please sign in again." };
  const parsed = fillInput.safeParse(raw);
  if (!parsed.success || !FILLABLE_PLATFORMS.includes(parsed.data.platform)) return { ok: false, error: CANT_READ };
  const link = socialDestination(parsed.data.platform, parsed.data.url.trim());
  if (!link) return { ok: false, error: "Enter your profile's https address on this platform.", fieldErrors: { url: ["Enter your profile's https address on this platform"] } };
  try {
    if (!(await getSetting("mediaKit.readProfiles"))) return { ok: false, error: "Reading profiles is turned off on this site. Type the number in." };
    if (!(await consumeAttempt(`media-kit-fill|${user.id}`, FILL_ATTEMPTS.windowSeconds, FILL_ATTEMPTS.max, { refusedExtend: false }))) {
      return { ok: false, error: "You've filled from profiles many times in the last hour. Type the number in, or try again later." };
    }
    if (!(await consumeAttempt("media-kit-fill:site", FILL_ATTEMPTS.windowSeconds, FILL_ATTEMPTS.siteMax, { refusedExtend: false }))) {
      return { ok: false, error: "This site has read many profiles in the last hour. Type the number in, or try again later." };
    }
    const followers = await readProfileCount(parsed.data.platform, link);
    if (followers === null) return { ok: false, error: CANT_READ };
    const asOf = new Date().toISOString().slice(0, 10);
    return { ok: true, data: { followers, asOf, proof: signCount({ platform: parsed.data.platform, url: parsed.data.url.trim(), followers, asOf }) } };
  } catch (err) {
    // A timeout or a refused connection is the platform's doing; only the kind is logged, never the address.
    logger.warn({ err: err instanceof Error ? err.name : "unknown", action: "fillFromProfile", platform: parsed.data.platform }, "Profile count not read");
    return { ok: false, error: CANT_READ };
  }
}
