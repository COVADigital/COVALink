import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { profiles } from "@/db/schema";
import { readDocument } from "@/features/profiles/document";
import { incompleteDraftSchema } from "@/features/profiles/draft-input";
import { AppError } from "@/lib/errors";
import { buildShopRows, type ShopRow } from "./status";

const obj = (v: unknown) => (v && typeof v === "object" ? (v as Record<string, unknown>) : {});

/**
 * The products of a profile's draft with their status, for the Shop page. Owner only: another
 * owner's profile reads like a missing one. `clicks` are all-time clicks per product (see `getShopInsights`).
 */
export async function getShopRows(ownerId: string, profileId: string, clicks: ReadonlyMap<string, number>, now: Date = new Date()): Promise<{ rows: ShopRow[]; shopOn: boolean }> {
  if (typeof ownerId !== "string" || !ownerId || !z.uuid().safeParse(profileId).success) throw new AppError("Profile not found", "NOT_FOUND");
  const [row] = await db
    .select({ label: profiles.label, isPublished: profiles.isPublished, draft: profiles.draft, published: profiles.published })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .limit(1);
  if (!row) throw new AppError("Profile not found", "NOT_FOUND");
  const draft = readDocument(row.draft, row.label).doc;
  const published = row.published ? readDocument(row.published, row.label).doc : null;
  // The editor opens an unfinished draft in place of the saved one; so does this list.
  const kept = incompleteDraftSchema.safeParse(obj(row.draft).incomplete);
  const blocks = kept.success && kept.data.blocks ? kept.data.blocks : draft.blocks;
  const known = new Map<string, string>();
  for (const b of [...(published?.blocks ?? []), ...draft.blocks]) if (b.type === "product") known.set(b.id, b.config.addedAt);
  const shop = kept.success && kept.data.shop ? kept.data.shop : draft.settings.shop;
  return {
    rows: buildShopRows({ blocks, known, published, live: row.isPublished, clicks, now: now.getTime() }),
    shopOn: shop.published,
  };
}
