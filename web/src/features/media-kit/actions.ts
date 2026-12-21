"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { getCurrentUser } from "@/lib/auth/session";
import type { ActionResult } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { mediaKitSchema, type MediaKit } from "./kit";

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
