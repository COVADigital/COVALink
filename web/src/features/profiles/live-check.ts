import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { profiles, users } from "@/db/schema";
import { clickPath } from "@/features/analytics/paths";
import { lockOf, redirectFor } from "@/features/blocks/visibility";
import { visitorOf } from "@/features/blocks/visitor";
import { readDocument } from "./document";
import { isValidHandle } from "./handle";
import { isOpenTo } from "./page-pass";

/**
 * Fast check used by Proxy to decide the HTTP status of a public profile
 * request before rendering starts (Next.js can't change the status once a
 * response streams): not live (null), live, or a redirect to a prioritized
 * link. One indexed lookup; the content is fetched only for a page that has
 * a prioritized link. The redirect goes through `/go`, so clicks are counted.
 * `stay` never redirects from a page with a block locked by email: a visitor
 * coming back to unlock it carries a pass in the address, which the other site
 * must not get. On any other page `stay` means nothing.
 * A page closed by its lock or warning never redirects. `unlocked` (the visitor just opened it) doesn't either, once:
 * browsers may refuse to go to another site straight from the form. It means nothing on a page without a lock or warning.
 */
export async function checkLiveProfile(handle: string, headers: Headers, { stay = false, unlocked = false } = {}): Promise<{ redirect?: string } | null> {
  if (!isValidHandle(handle)) return null;
  const [row] = await db
    .select({
      id: profiles.id,
      label: profiles.label,
      published: sql`case when jsonb_path_exists(${profiles.published}, '$.blocks[*].config.priority') then ${profiles.published} end`.mapWith(profiles.published),
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(profiles.handle, handle), eq(profiles.isPublished, true), eq(users.banned, false)))
    .limit(1);
  if (!row) return null;
  if (!row.published) return {};
  const { blocks, settings } = readDocument(row.published, row.label).doc;
  if (settings.access && (unlocked || !isOpenTo(row.id, settings.access, headers))) return {};
  if (stay && blocks.some((b) => lockOf(b) === "email")) return {};
  const link = redirectFor(blocks, visitorOf(headers), Date.now());
  return link ? { redirect: clickPath(row.id, link.id, link.rule) } : {};
}
