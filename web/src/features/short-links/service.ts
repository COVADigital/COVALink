import "server-only";
import { and, asc, desc, eq, isNull, sql, TransactionRollbackError } from "drizzle-orm";
import { after } from "next/server";
import { db } from "@/db";
import { profiles, retiredShortLinkSlugs, shortLinkClicks, shortLinks, users } from "@/db/schema";
import { isBot, isPrefetch } from "@/features/analytics/classify";
import { isOwnerRequest } from "@/features/analytics/owner";
import { addDays, formatDay, utcToday } from "@/features/analytics/range";
import { choicesOf } from "@/features/privacy/server";
import { isReservedHandle } from "@/features/profiles/handle";
import { getSetting } from "@/features/settings/service";
import { env } from "@/lib/env";
import { AppError, isUniqueViolation } from "@/lib/errors";
import { logger } from "@/lib/logger";
import { parseLinkUrl } from "@/lib/validation/url";
import { isShortLinkAddress } from "./host";
import { randomSlug, type ShortLinkCreate, type ShortLinkUpdate } from "./slug";

/**
 * Short links: owner-scoped reads and writes, and the public redirect. Every owner query joins the profile on its
 * owner, so another owner's link id is "not found". Creation is limited per owner (in total and per hour) under an
 * advisory lock, so parallel requests can't pass the limits together: a short link on this site's domain could
 * otherwise be used to hide a scam page behind a trusted address in bulk.
 */

export const SHORT_LINK_LIMITS = { perOwner: 500, perHour: 30 } as const;
/** Advisory-lock class for per-owner short-link creation (see the list in features/settings/service.ts). */
const CREATE_LOCK_CLASS = 727_006;

export interface ShortLinkRow {
  id: string;
  slug: string;
  url: string;
  label: string;
  archived: boolean;
  createdAt: string;
  clicks: { total: number; last7: number; last28: number };
}

async function ownedProfile(ownerId: string, profileId: string) {
  const [row] = await db
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .limit(1);
  if (!row) throw new AppError("Profile not found", "NOT_FOUND");
  return row;
}

/** A profile's short links, newest first, with their click counts. */
export async function listShortLinks(ownerId: string, profileId: string, now = new Date()): Promise<ShortLinkRow[]> {
  await ownedProfile(ownerId, profileId);
  const today = utcToday(now);
  const from7 = formatDay(addDays(today, -6));
  const from28 = formatDay(addDays(today, -27));
  const rows = await db
    .select({
      id: shortLinks.id,
      slug: shortLinks.slug,
      url: shortLinks.url,
      label: shortLinks.label,
      archivedAt: shortLinks.archivedAt,
      createdAt: shortLinks.createdAt,
      total: sql<number>`coalesce(sum(${shortLinkClicks.clicks}), 0)::int`,
      last7: sql<number>`coalesce(sum(${shortLinkClicks.clicks}) filter (where ${shortLinkClicks.day} >= ${from7}::date), 0)::int`,
      last28: sql<number>`coalesce(sum(${shortLinkClicks.clicks}) filter (where ${shortLinkClicks.day} >= ${from28}::date), 0)::int`,
    })
    .from(shortLinks)
    .leftJoin(shortLinkClicks, eq(shortLinkClicks.shortLinkId, shortLinks.id))
    .where(and(eq(shortLinks.profileId, profileId), isNull(shortLinks.deletedAt)))
    .groupBy(shortLinks.id)
    .orderBy(desc(shortLinks.createdAt), asc(shortLinks.slug));
  return rows.map((r) => ({
    id: r.id,
    slug: r.slug,
    url: r.url,
    label: r.label,
    archived: r.archivedAt !== null,
    createdAt: r.createdAt.toISOString(),
    clicks: { total: r.total, last7: r.last7, last28: r.last28 },
  }));
}

export type CreateOutcome = { ok: true; id: string; slug: string } | { ok: false; reason: "slug_taken" | "limit" | "hourly_limit" | "disabled" | "loop" };

export async function createShortLink(ownerId: string, profileId: string, input: ShortLinkCreate): Promise<CreateOutcome> {
  if (!(await getSetting("shortLinks.enabled"))) return { ok: false, reason: "disabled" };
  // Reserved words (login, admin, support…) would let a link pose as the site's own pages.
  if (input.slug && isReservedHandle(input.slug)) return { ok: false, reason: "slug_taken" };
  if (isShortLinkAddress(input.url)) return { ok: false, reason: "loop" };
  await ownedProfile(ownerId, profileId);
  // A generated slug can collide with an existing one; a few fresh tries make that practically impossible.
  for (let attempt = 0; attempt < 5; attempt++) {
    const slug = input.slug || randomSlug();
    try {
      return await db.transaction(async (tx) => {
        await tx.execute(sql`select pg_advisory_xact_lock(${CREATE_LOCK_CLASS}::int, hashtext(${ownerId}::text))`);
        const owned = sql`${shortLinks.profileId} in (select id from profiles where owner_id = ${ownerId})`;
        // Deleted links stay as rows, so deleting doesn't reset the hourly limit; only live ones use up the total.
        const [{ total, recent }] = await tx
          .select({
            total: sql<number>`count(*) filter (where ${shortLinks.deletedAt} is null)::int`,
            recent: sql<number>`count(*) filter (where ${shortLinks.createdAt} > now() - interval '1 hour')::int`,
          })
          .from(shortLinks)
          .where(owned);
        if (total >= SHORT_LINK_LIMITS.perOwner) return { ok: false, reason: "limit" } as const;
        if (recent >= SHORT_LINK_LIMITS.perHour) return { ok: false, reason: "hourly_limit" } as const;
        const [row] = await tx
          .insert(shortLinks)
          .values({ profileId, slug, url: input.url, label: input.label })
          .returning({ id: shortLinks.id, slug: shortLinks.slug });
        // An ending whose profile or account was deleted. Checked after the insert, which waits for a deletion in
        // progress, so an ending can't slip through between being removed and being retired.
        const [retired] = await tx.select({ slug: retiredShortLinkSlugs.slug }).from(retiredShortLinkSlugs).where(eq(retiredShortLinkSlugs.slug, slug)).limit(1);
        if (retired) return tx.rollback();
        return { ok: true, id: row.id, slug: row.slug } as const;
      });
    } catch (err) {
      if (!(err instanceof TransactionRollbackError) && !isUniqueViolation(err, "short_links_slug_unique")) throw err;
    }
    if (input.slug) return { ok: false, reason: "slug_taken" };
  }
  throw new Error("No free short-link slug after 5 tries");
}

/** The link, among the owner's own; throws NOT_FOUND otherwise. */
async function ownedLink(ownerId: string, profileId: string, linkId: string) {
  const [row] = await db
    .select({ id: shortLinks.id, slug: shortLinks.slug, url: shortLinks.url, archivedAt: shortLinks.archivedAt })
    .from(shortLinks)
    .innerJoin(profiles, eq(profiles.id, shortLinks.profileId))
    .where(and(eq(shortLinks.id, linkId), eq(shortLinks.profileId, profileId), eq(profiles.ownerId, ownerId), isNull(shortLinks.deletedAt)))
    .limit(1);
  if (!row) throw new AppError("Short link not found", "NOT_FOUND");
  return row;
}

export async function getOwnedShortLink(ownerId: string, profileId: string, linkId: string) {
  return ownedLink(ownerId, profileId, linkId);
}

/** Refused while short links are turned off, like creating. An archived link can still be edited before it's restored. */
export async function updateShortLink(ownerId: string, profileId: string, linkId: string, input: ShortLinkUpdate): Promise<void> {
  await ownedLink(ownerId, profileId, linkId);
  if (!(await getSetting("shortLinks.enabled"))) throw new AppError("Short links are turned off on this site.", "CONFLICT");
  if (isShortLinkAddress(input.url)) throw new AppError("A short link can't lead to another short link", "VALIDATION", { url: ["Enter the final address, not a short link"] });
  await db.update(shortLinks).set({ url: input.url, label: input.label }).where(eq(shortLinks.id, linkId));
}

export async function setShortLinkArchived(ownerId: string, profileId: string, linkId: string, archived: boolean): Promise<void> {
  await ownedLink(ownerId, profileId, linkId);
  await db.update(shortLinks).set({ archivedAt: archived ? new Date() : null }).where(eq(shortLinks.id, linkId));
}

/**
 * Only an archived link can be deleted, so a live, shared address is never removed by one click. Its address, label
 * and counts are removed; the row stays as a tombstone so its slug is never given to anyone else.
 */
export async function deleteShortLink(ownerId: string, profileId: string, linkId: string): Promise<void> {
  const link = await ownedLink(ownerId, profileId, linkId);
  if (!link.archivedAt) throw new AppError("Archive the link before deleting it", "CONFLICT");
  await db.transaction(async (tx) => {
    await tx.delete(shortLinkClicks).where(eq(shortLinkClicks.shortLinkId, linkId));
    await tx.update(shortLinks).set({ deletedAt: new Date(), url: "", label: "" }).where(eq(shortLinks.id, linkId));
  });
}

/** An active link whose owner isn't banned, by slug; null otherwise. Short links don't need a published page. */
async function liveLink(slug: string) {
  const [row] = await db
    .select({ id: shortLinks.id, url: shortLinks.url, ownerId: profiles.ownerId })
    .from(shortLinks)
    .innerJoin(profiles, eq(profiles.id, shortLinks.profileId))
    .innerJoin(users, eq(users.id, profiles.ownerId))
    .where(and(eq(shortLinks.slug, slug), isNull(shortLinks.archivedAt), isNull(shortLinks.deletedAt), eq(users.banned, false)))
    .limit(1);
  return row ?? null;
}

function notFound(): Response {
  return new Response("Not found", {
    status: 404,
    headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store", "x-robots-tag": "noindex, nofollow" },
  });
}

/**
 * `GET /s/{slug}` (and `{SHORT_LINK_DOMAIN}/{slug}`): a temporary, uncacheable redirect to the link's stored
 * address, revalidated with the link-write rules, so archiving, edits, bans and turning the feature off apply at once.
 * Every other case is the same 404. A GET from a visitor adds one to today's count after the response is sent;
 * HEAD, prefetches, bots and the owner's own clicks aren't counted, and counting never delays or blocks the redirect.
 * shortcut: counts are per day with no per-visitor limit, so a scripted client can inflate them (as with any
 * cookie-free counter); add a per-link rate ceiling if owners come to rely on them for payment.
 */
export async function handleShortLink(request: Request, rawSlug: string): Promise<Response> {
  const slug = rawSlug.toLowerCase();
  if (!/^[a-z0-9-]{1,40}$/.test(slug)) return notFound();
  if (!(await getSetting("shortLinks.enabled"))) return notFound();
  const link = await liveLink(slug);
  const destination = link && parseLinkUrl(link.url);
  if (!link || !destination) return notFound();
  if (request.method === "GET") {
    const headers = new Headers(request.headers);
    after(() => countClick(headers, link).catch((err) => logger.error({ err: err instanceof Error ? err.name : "unknown" }, "Short-link click not counted")));
  }
  return new Response(null, {
    status: 302,
    headers: { location: destination.toString(), "cache-control": "no-store", "x-robots-tag": "noindex, nofollow", "referrer-policy": "no-referrer" },
  });
}

async function countClick(headers: Headers, link: { id: string; ownerId: string }) {
  if (isPrefetch(headers) || isBot(headers.get("user-agent")) || choicesOf(headers).stats === "no") return;
  if (await isOwnerRequest(headers, link.ownerId, env().BETTER_AUTH_SECRET)) return;
  const day = formatDay(new Date());
  await db
    .insert(shortLinkClicks)
    .values({ shortLinkId: link.id, day, clicks: 1 })
    .onConflictDoUpdate({ target: [shortLinkClicks.shortLinkId, shortLinkClicks.day], set: { clicks: sql`${shortLinkClicks.clicks} + 1` } });
}
