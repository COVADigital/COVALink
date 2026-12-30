import "server-only";
import { and, eq } from "drizzle-orm";
import { cacheLife, cacheTag } from "next/cache";
import { cache } from "react";
import { z } from "zod";
import { db } from "@/db";
import { profiles, users } from "@/db/schema";
import { publicTags } from "./cache";
import { readDocument, type ProfileDocument } from "./document";
import { isValidHandle } from "./handle";
import { closedPage, type ClosedPage, type StoredAccess } from "./page-access";
import { isOpenTo } from "./page-pass";

/**
 * Public profile reads. Two steps:
 *
 * 1. `getLiveProfile` (uncached, one indexed lookup per request, deduped per
 *    render): is this handle currently published by an owner who exists and
 *    isn't banned, and which published revision is current? Unpublish, rename,
 *    delete, ban, unban and account deletion are therefore effective on the very
 *    next request, on every replica, independent of cache invalidation.
 * 2. `getPublishedDocument`: the published JSON for a specific
 *    (profile, revision), from a `use cache` function. A new publish creates a new cache key, so cached
 *    content can't be stale. Tags (profile, owner, handle) let mutations evict
 *    entries eagerly; they are memory hygiene, not the correctness mechanism.
 *
 * A page can have a lock or a warning in front of it. Both functions ask who is
 * reading, and check that outside the cache, on every request.
 *
 * Only the published snapshot is ever read here; drafts never reach public
 * HTML or metadata.
 */

export interface LiveProfile {
  id: string;
  ownerId: string;
  handle: string;
  verified: boolean;
  publishedRevision: number;
}

export const getLiveProfile = cache(async (handle: string): Promise<LiveProfile | null> => {
  if (!isValidHandle(handle)) return null;
  const [row] = await db
    .select({
      id: profiles.id,
      ownerId: profiles.ownerId,
      handle: profiles.handle,
      verified: profiles.verified,
      publishedRevision: profiles.publishedRevision,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(profiles.handle, handle), eq(profiles.isPublished, true), eq(users.banned, false)))
    .limit(1);
  if (!row || row.publishedRevision === null) return null;
  return { ...row, publishedRevision: row.publishedRevision };
});

/**
 * The same live check by profile id, for analytics (the view beacon and
 * `/go`): currently published, owner exists and isn't banned. Uncached.
 */
export const getLiveProfileById = cache(async (profileId: string): Promise<LiveProfile | null> => {
  if (!z.uuid().safeParse(profileId).success) return null;
  const [row] = await db
    .select({
      id: profiles.id,
      ownerId: profiles.ownerId,
      handle: profiles.handle,
      verified: profiles.verified,
      publishedRevision: profiles.publishedRevision,
    })
    .from(profiles)
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(profiles.id, profileId), eq(profiles.isPublished, true), eq(users.banned, false)))
    .limit(1);
  if (!row || row.publishedRevision === null) return null;
  return { ...row, publishedRevision: row.publishedRevision };
});

/**
 * Who is reading: the headers of a visitor's request, or `"trusted"`, which looks behind a lock. Trusted is only for
 * the owner's own tools, and for showing visitors no more than the page's name, its picture or what kind a block is.
 */
export type Reader = Pick<Headers, "get"> | "trusted";

/** The page for the public pages themselves: its document, or what the screen in front of a closed one shows. */
export async function getPublicPage(live: LiveProfile, reader: Reader): Promise<{ published: ProfileDocument } | { closed: ClosedPage } | null> {
  const found = await publishedDocumentByRevision(live.id, live.publishedRevision, live.ownerId, live.handle);
  if (!found) return null;
  const { doc, access } = found;
  return !access || reader === "trusted" || isOpenTo(live.id, access, reader) ? { published: doc } : { closed: closedPage(doc, access) };
}

/** The lock and warning of a live page as stored, code or password included: only for checking an answer. */
export async function getPageAccess(live: LiveProfile): Promise<StoredAccess> {
  const found = await publishedDocumentByRevision(live.id, live.publishedRevision, live.ownerId, live.handle);
  return found ? found.access : "unreadable";
}

/** The published document, or null when there is none or the page is closed to this reader. */
export async function getPublishedDocument(live: LiveProfile, reader: Reader): Promise<ProfileDocument | null> {
  const page = await getPublicPage(live, reader);
  return page && "published" in page ? page.published : null;
}

async function publishedDocumentByRevision(
  profileId: string,
  revision: number,
  ownerId: string,
  handle: string,
): Promise<{ doc: ProfileDocument; access: StoredAccess } | null> {
  "use cache";
  cacheTag(publicTags.profile(profileId), publicTags.owner(ownerId), publicTags.handle(handle));
  cacheLife("hours");
  const [row] = await db
    .select({ published: profiles.published, label: profiles.label })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.publishedRevision, revision)))
    .limit(1);
  if (!row?.published) return null;
  const { doc } = readDocument(row.published, row.label);
  const { access, ...settings } = doc.settings;
  // The code or password never leaves this module, and search engines never list a page with a lock or a warning.
  return { doc: { ...doc, settings: access ? { ...settings, seo: { ...settings.seo, noindex: true } } : settings }, access };
}
