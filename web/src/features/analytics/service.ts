import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { audienceContacts, profiles } from "@/db/schema";
import { isPublicNow } from "@/features/blocks/visibility";
import { readDocument } from "@/features/profiles/document";
import { getSetting } from "@/features/settings/service";
import { AppError } from "@/lib/errors";
import { DEVICES, type Device } from "./classify";
import { fillDaily, totals, type DailyRow, type Totals } from "./metrics";
import { SHARED_LINK } from "./paths";
import { formatDay, previousRange, rangeDays, resolveRange, type AnalyticsRange, type RangeInput } from "./range";

/**
 * Owner-only analytics reads. The ownership check is part of this
 * service, not the page: the profile row is selected by id **and** owner, and
 * every aggregate query is scoped to that profile id, so another user's id,
 * a guessed id or a tampered active-profile cookie yields NOT_FOUND and no
 * numbers. Queries cover the half-open UTC interval [range.start, range.end).
 * Referrers, devices and sources describe views; top links describe clicks.
 */

export const TOP_LIMIT = 10;

export interface LinkStat {
  blockId: string;
  /**
   * The link's title in the current published snapshot ("Social links" for a
   * social block, "Image: {alt}" or "Image" for an image); null when the
   * block no longer exists.
   */
  title: string | null;
  hidden: boolean;
  /** Where the block leads and its picture, when it is a link or a linked image. */
  url: string | null;
  thumbnail: string;
  icon: string;
  clicks: number;
}

export interface BreakdownRow<K extends string | null = string | null> {
  key: K;
  views: number;
}

export interface ProfileAnalytics {
  profile: { id: string; handle: string; label: string; isPublished: boolean };
  range: AnalyticsRange;
  rangeError: string | null;
  retentionDays: number;
  totals: Totals;
  daily: DailyRow[];
  topLinks: LinkStat[];
  referrers: BreakdownRow[];
  devices: BreakdownRow<Device>[];
  sources: BreakdownRow[];
}

export async function getProfileAnalytics(
  ownerId: string,
  profileId: string,
  input: RangeInput = {},
  now: Date = new Date(),
  limit = TOP_LIMIT,
): Promise<ProfileAnalytics> {
  if (typeof ownerId !== "string" || !ownerId || !z.uuid().safeParse(profileId).success) {
    throw new AppError("Profile not found", "NOT_FOUND");
  }
  const [profile] = await db
    .select({
      id: profiles.id,
      handle: profiles.handle,
      label: profiles.label,
      isPublished: profiles.isPublished,
      published: profiles.published,
    })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .limit(1);
  if (!profile) throw new AppError("Profile not found", "NOT_FOUND");

  const retentionDays = await getSetting("analytics.retentionDays");
  const resolved = resolveRange(input, { now, retentionDays });
  const { range } = resolved;
  const scope = within(profile.id, range);

  const [dailyRows, linkRows, referrerRows, deviceRows, sourceRows] = await Promise.all([
    db.execute<{ day: string; views: number; clicks: number; visitors: number; unhashed: number; clickers: number }>(sql`
      select to_char((occurred_at at time zone 'utc')::date, 'YYYY-MM-DD') as day,
             count(*) filter (where type = 'view')::int as views,
             count(*) filter (where type = 'click')::int as clicks,
             count(distinct visitor_hash) filter (where type = 'view')::int as visitors,
             count(*) filter (where type = 'view' and visitor_hash is null)::int as unhashed,
             count(distinct visitor_hash) filter (where type = 'click')::int as clickers
      from analytics_events where ${scope}
      group by 1`),
    db.execute<{ block_id: string; clicks: number }>(sql`
      select block_id, count(*)::int as clicks from analytics_events
      where ${scope} and type = 'click'
      group by block_id order by clicks desc, block_id limit ${limit}`),
    breakdown("referrer_host", scope, limit),
    breakdown("device", scope, limit),
    breakdown("source", scope, limit),
  ]);

  const daily = fillDaily(
    rangeDays(range),
    dailyRows.map((r) => ({ day: r.day, views: r.views, clicks: r.clicks, visitors: r.visitors, viewsWithoutHash: r.unhashed, clickers: r.clickers })),
  );
  const blocks = profile.published ? readDocument(profile.published, profile.label).doc.blocks : [];
  const topLinks = linkRows.map((r): LinkStat => {
    const block = blocks.find((b) => b.id === r.block_id);
    // Social clicks are aggregated per block, so the block is the row.
    const title =
      block?.type === "link"
        ? block.config.title
        : block?.type === "social"
          ? "Social links"
          : block?.type === "image"
            ? block.config.alt
              ? `Image: ${block.config.alt}`
              : "Image"
            : null;
    return {
      blockId: r.block_id,
      title,
      hidden: Boolean(block && !isPublicNow(block, blocks, Date.now())),
      url: block?.type === "link" ? block.config.url : block?.type === "image" ? (block.config.href ?? null) : null,
      thumbnail: block?.type === "link" ? (block.config.thumbnail ?? "") : block?.type === "image" ? block.config.src : "",
      icon: (block?.type === "link" && block.config.icon) || "",
      clicks: r.clicks,
    };
  });
  const deviceCounts = new Map<string | null, number>(deviceRows.map((r) => [r.key, r.views]));

  return {
    profile: { id: profile.id, handle: profile.handle, label: profile.label, isPublished: profile.isPublished },
    range,
    rangeError: resolved.ok ? null : resolved.error,
    retentionDays,
    totals: totals(daily),
    daily,
    topLinks,
    referrers: referrerRows,
    devices: DEVICES.map((key) => ({ key, views: deviceCounts.get(key) ?? 0 })).filter((r) => r.views > 0),
    sources: sourceRows,
  };
}

/** One profile's events from `start` up to `end`. */
const within = (profileId: string, { start, end }: { start: Date; end: Date }) =>
  sql`profile_id = ${profileId} and occurred_at >= ${start.toISOString()}::timestamptz and occurred_at < ${end.toISOString()}::timestamptz`;

async function breakdown(column: "referrer_host" | "device" | "source", scope: ReturnType<typeof sql>, limit: number): Promise<BreakdownRow[]> {
  // stack-audit-ignore sec.10 -- `column` is a typed literal union set by this file, never input.
  const col = sql.identifier(column);
  const rows = await db.execute<{ key: string | null; views: number }>(sql`
    select ${col} as key, count(*)::int as views from analytics_events
    where ${scope} and type = 'view'
    group by 1 order by views desc, key nulls last limit ${limit}`);
  return rows.map((r) => ({ key: r.key, views: r.views }));
}

interface Counts {
  views: number;
  clicks: number;
  contacts: number;
}

export interface Insights extends ProfileAnalytics {
  /** Confirmed sign-ups in the period, and how many of them came from the business card. */
  contacts: { total: number; card: number };
  /** The same number of days just before, or null when they are no longer all kept. */
  previous: Counts | null;
  /** Everything still kept; contacts aren't purged. */
  lifetime: Counts;
  /**
   * Short-link clicks in the period: separate from the page's views and clicks, since a short link never loads the
   * page. `top`: up to three links with clicks, most first.
   */
  shortLinks: { clicks: number; top: { slug: string; label: string; clicks: number }[] };
}

/** The overview: a period, what changed since the one before it, and the totals. */
export async function getInsights(ownerId: string, profileId: string, input: RangeInput = {}, now: Date = new Date()): Promise<Insights> {
  // Checks the owner first: every query below is for the id it returns.
  const data = await getProfileAnalytics(ownerId, profileId, input, now);
  const id = data.profile.id;
  const before = previousRange(data.range, { now, retentionDays: data.retentionDays });
  const events = async (where: ReturnType<typeof sql>) =>
    (
      await db.execute<{ views: number; clicks: number }>(sql`
        select count(*) filter (where type = 'view')::int as views, count(*) filter (where type = 'click')::int as clicks
        from analytics_events where ${where}`)
    )[0];
  const confirmed = (period: { start: Date; end: Date }) =>
    sql<number>`count(*) filter (where ${audienceContacts.confirmedAt} >= ${period.start.toISOString()}::timestamptz and ${audienceContacts.confirmedAt} < ${period.end.toISOString()}::timestamptz)::int`;
  const [all, earlier, [contacts], shortRows] = await Promise.all([
    events(sql`profile_id = ${id}`),
    before && events(within(id, before)),
    db
      .select({
        all: sql<number>`count(*)::int`,
        total: confirmed(data.range),
        block: sql<number>`count(*) filter (where ${audienceContacts.source} = 'block' and ${audienceContacts.confirmedAt} >= ${data.range.start.toISOString()}::timestamptz and ${audienceContacts.confirmedAt} < ${data.range.end.toISOString()}::timestamptz)::int`,
        earlier: before ? confirmed(before) : sql<number>`0`,
      })
      .from(audienceContacts)
      .where(and(eq(audienceContacts.profileId, id), eq(audienceContacts.status, "confirmed"))),
    db.execute<{ slug: string; label: string; clicks: number }>(sql`
      select s.slug, s.label, sum(c.clicks)::int as clicks
      from short_link_clicks c join short_links s on s.id = c.short_link_id
      where s.profile_id = ${id} and s.deleted_at is null and c.day >= ${data.range.from}::date and c.day < ${formatDay(data.range.end)}::date
      group by s.id order by clicks desc, s.slug`),
  ]);
  return {
    shortLinks: { clicks: shortRows.reduce((n, r) => n + r.clicks, 0), top: shortRows.slice(0, 3).map((r) => ({ slug: r.slug, label: r.label, clicks: r.clicks })) },
    ...data,
    contacts: { total: contacts.total, card: contacts.total - contacts.block },
    previous: earlier && { views: earlier.views, clicks: earlier.clicks, contacts: contacts.earlier },
    lifetime: { views: all.views, clicks: all.clicks, contacts: contacts.all },
  };
}

export interface ContactInsights extends Insights {
  /** Confirmed sign-ups per UTC day of the range, in order. */
  contactsDaily: { day: string; contacts: number }[];
}

/** The contacts page: the overview's numbers and the sign-ups of each day. */
export async function getContactInsights(ownerId: string, profileId: string, input: RangeInput = {}, now: Date = new Date()): Promise<ContactInsights> {
  // Checks the owner first: the query below is for the id it returns.
  const data = await getInsights(ownerId, profileId, input, now);
  const rows = await db.execute<{ day: string; contacts: number }>(sql`
    select to_char((confirmed_at at time zone 'utc')::date, 'YYYY-MM-DD') as day, count(*)::int as contacts
    from audience_contacts
    where profile_id = ${data.profile.id} and status = 'confirmed'
      and confirmed_at >= ${data.range.start.toISOString()}::timestamptz and confirmed_at < ${data.range.end.toISOString()}::timestamptz
    group by 1`);
  const byDay = new Map(rows.map((r) => [r.day, r.contacts]));
  return { ...data, contactsDaily: data.daily.map((d) => ({ day: d.day, contacts: byDay.get(d.day) ?? 0 })) };
}

/** Most sites drawn as a line each; the others are only in the table. */
export const SOURCE_LINES = 5;

export interface SourceTraffic extends ProfileAnalytics {
  /** Views per day for the biggest sites, in the order of `referrers`. */
  lines: { key: string | null; values: number[] }[];
}

/** Where views came from, per day for the biggest sites. */
export async function getSourceTraffic(ownerId: string, profileId: string, input: RangeInput = {}, now: Date = new Date()): Promise<SourceTraffic> {
  const data = await getProfileAnalytics(ownerId, profileId, input, now, 100);
  const top = data.referrers.slice(0, SOURCE_LINES).map((r) => r.key);
  // Only the lines drawn: visitors choose referrer hosts, so there can be many.
  const named = top.filter((k): k is string => k !== null);
  const rows = top.length
    ? await db.execute<{ day: string; key: string | null; views: number }>(sql`
        select to_char((occurred_at at time zone 'utc')::date, 'YYYY-MM-DD') as day, referrer_host as key, count(*)::int as views
        from analytics_events where ${within(data.profile.id, data.range)} and type = 'view'
          and (${named.length ? sql`referrer_host in (${sql.join(named.map((h) => sql`${h}`), sql`, `)})` : sql`false`}${top.includes(null) ? sql` or referrer_host is null` : sql``})
        group by 1, 2`)
    : [];
  const counts = new Map(rows.map((r) => [`${r.day} ${r.key}`, r.views]));
  return { ...data, lines: top.map((key) => ({ key, values: data.daily.map((d) => counts.get(`${d.day} ${key}`) ?? 0) })) };
}

export interface BlockClicks {
  /** Every click still kept (the retention setting decides how far back). */
  total: number;
  week: number;
  /** Of those, the ones on an address the owner shared. */
  shared: number;
  sharedWeek: number;
}

/** Clicks per block of one of the owner's profiles, for the editor's rows and each link's Insights tab. */
export async function getBlockClicks(ownerId: string, profileId: string): Promise<{ days: number; clicks: Record<string, BlockClicks> }> {
  const days = await getSetting("analytics.retentionDays");
  if (!z.uuid().safeParse(profileId).success) return { days, clicks: {} };
  const rows = await db.execute<{ block_id: string; total: number; week: number; shared: number; shared_week: number }>(sql`
    select e.block_id, count(*)::int as total, count(*) filter (where e.occurred_at > now() - interval '7 days')::int as week,
           count(*) filter (where e.source = ${SHARED_LINK})::int as shared,
           count(*) filter (where e.source = ${SHARED_LINK} and e.occurred_at > now() - interval '7 days')::int as shared_week
    from analytics_events e join profiles p on p.id = e.profile_id
    where e.profile_id = ${profileId} and p.owner_id = ${ownerId} and e.type = 'click' and e.block_id is not null
      and e.occurred_at > now() - make_interval(days => ${days}::int)
    group by e.block_id`);
  return { days, clicks: Object.fromEntries(rows.map((r) => [r.block_id, { total: r.total, week: r.week, shared: r.shared, sharedWeek: r.shared_week }])) };
}
