import "server-only";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { profiles, users } from "@/db/schema";
import { readMediaKit } from "./kit";

/** Whether /{handle}/media-kit is public now: shared, set up, the profile published and the owner not banned. Uncached. */
export async function isMediaKitLive(handle: string): Promise<boolean> {
  const [row] = await db
    .select({ mediaKit: profiles.mediaKit })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(profiles.handle, handle), eq(profiles.isPublished, true), eq(users.banned, false)))
    .limit(1);
  if (!row) return false;
  const kit = readMediaKit(row.mediaKit);
  return kit.ready && kit.shared;
}
