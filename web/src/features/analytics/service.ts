import "server-only";
import { and, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/db";
import { audienceContacts, profiles } from "@/db/schema";
import type { BlockType } from "@/features/blocks/definitions";
import { blockTitle, faceName, isLockedKind } from "@/features/blocks/title";
import { isPublicNow, lockOf } from "@/features/blocks/visibility";
import { readDocument } from "@/features/profiles/document";
import { getSetting } from "@/features/settings/service";
import { productReachable } from "@/features/shop/products";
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
  /** The block's name in the current published snapshot (`blockTitle`); null when the block no longer exists. */
  title: string | null;
  /** What a locked block is called in public, when that isn't `title`. */
  face?: string;
  type: BlockType | null;
  hidden: boolean;
  /** Where the block leads and its picture, when it is a link or a linked image. */
  url: string | null;
  thumbnail: string;
  icon: string;
  clicks: number;
  /** How many of the clicks only opened the block's share menu. */
  shares: number;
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
    db.execute<{ block_id: string; clicks: number; shares: number }>(sql`
      select block_id, count(*)::int as clicks, (count(*) filter (where target = 'share'))::int as shares from analytics_events
      where ${scope} and type = 'click' and block_id is not null
      group by block_id order by clicks desc, block_id limit ${limit}`),
    breakdown("referrer_host", scope, limit),
    breakdown("device", scope, limit),
    breakdown("source", scope, limit),
  ]);

  const daily = fillDaily(
    rangeDays(range),
    dailyRows.map((r) => ({ day: r.day, views: r.views, clicks: r.clicks, visitors: r.visitors, viewsWithoutHash: r.unhashed, clickers: r.clickers })),
  );
  const doc = profile.published ? readDocument(profile.published, profile.label).doc : null;
  const blocks = doc?.blocks ?? [];
  const topLinks = linkRows.map((r): LinkStat => {
    const block = blocks.find((b) => b.id === r.block_id);
    return {
      blockId: r.block_id,
      // Social clicks are aggregated per block, so the block is the row.
      title: block ? blockTitle(block, Date.now()) : null,
      // A locked block's name may hold content (an image's description, a player's default title): public numbers use this.
      face: block && lockOf(block) && isLockedKind(block.type) ? faceName(block as Parameters<typeof faceName>[0]) : undefined,
      type: block?.type ?? null,
      hidden: Boolean(doc && block && !(block.type === "product" ? productReachable(doc, block, Date.now()) : isPublicNow(block, blocks, Date.now()))),
      url: block?.type === "link" || block?.type === "product" ? block.config.url : block?.type === "image" ? (block.config.href ?? null) : null,
      thumbnail: block?.type === "link" || block?.type === "presave" ? (block.config.thumbnail ?? "") : block?.type === "image" ? block.config.src : block?.type === "product" ? block.config.photos[0].src : "",
      icon: ((block?.type === "link" || block?.type === "presave") && block.config.icon) || "",
      clicks: r.clicks,
      shares: r.shares,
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
        card: sql<number>`count(*) filter (where ${audienceContacts.source} = 'card' and ${audienceContacts.confirmedAt} >= ${data.range.start.toISOString()}::timestamptz and ${audienceContacts.confirmedAt} < ${data.range.end.toISOString()}::timestamptz)::int`,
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
    contacts: { total: contacts.total, card: contacts.card },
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

/** Presses of one part of a block, or of a top-bar button. */
export interface TargetClicks {
  total: number;
  week: number;
}

export interface BlockClicks {
  /** Every click still kept (the retention setting decides how far back). */
  total: number;
  week: number;
  /** Of those, the ones on an address the owner shared. */
  shared: number;
  sharedWeek: number;
}

/**
 * Clicks per block of one of the owner's profiles, for the editor's rows and each link's Insights tab.
 * `targets`: presses of a part of a block (a social icon by its position, `share`), by block id then target.
 * `topBar`: the top bar's buttons (`share`, `message`, `subscribe`), which have no block. A block's own `total`
 * includes its targets.
 */
export async function getBlockClicks(
  ownerId: string,
  profileId: string,
): Promise<{
  days: number;
  clicks: Record<string, BlockClicks>;
  targets: Record<string, Record<string, TargetClicks>>;
  topBar: Record<string, TargetClicks>;
  /** Confirmed sign-ups per Subscribe block; contacts aren't purged, so `total` is all of them. */
  signups: Record<string, TargetClicks>;
}> {
  const days = await getSetting("analytics.retentionDays");
  if (!z.uuid().safeParse(profileId).success) return { days, clicks: {}, targets: {}, topBar: {}, signups: {} };
  const kept = sql`e.profile_id = ${profileId} and p.owner_id = ${ownerId} and e.type = 'click' and e.occurred_at > now() - make_interval(days => ${days}::int)`;
  const [rows, parts, joined] = await Promise.all([
    db.execute<{ block_id: string; total: number; week: number; shared: number; shared_week: number }>(sql`
      select e.block_id, count(*)::int as total, count(*) filter (where e.occurred_at > now() - interval '7 days')::int as week,
             count(*) filter (where e.source = ${SHARED_LINK})::int as shared,
             count(*) filter (where e.source = ${SHARED_LINK} and e.occurred_at > now() - interval '7 days')::int as shared_week
      from analytics_events e join profiles p on p.id = e.profile_id
      where ${kept} and e.block_id is not null
      group by e.block_id`),
    db.execute<{ block_id: string | null; target: string; total: number; week: number }>(sql`
      select e.block_id, e.target, count(*)::int as total, count(*) filter (where e.occurred_at > now() - interval '7 days')::int as week
      from analytics_events e join profiles p on p.id = e.profile_id
      where ${kept} and e.target is not null
      group by e.block_id, e.target`),
    db.execute<{ block_id: string; total: number; week: number }>(sql`
      select c.block_id, count(*)::int as total, count(*) filter (where c.confirmed_at > now() - interval '7 days')::int as week
      from audience_contacts c join profiles p on p.id = c.profile_id
      where c.profile_id = ${profileId} and p.owner_id = ${ownerId} and c.status = 'confirmed' and c.block_id is not null
      group by c.block_id`),
  ]);
  const targets: Record<string, Record<string, TargetClicks>> = {};
  const topBar: Record<string, TargetClicks> = {};
  for (const r of parts) {
    const counts = { total: r.total, week: r.week };
    if (r.block_id === null) topBar[r.target] = counts;
    else (targets[r.block_id] ??= {})[r.target] = counts;
  }
  return { days, clicks: Object.fromEntries(rows.map((r) => [r.block_id, { total: r.total, week: r.week, shared: r.shared, sharedWeek: r.shared_week }])), targets, topBar, signups: Object.fromEntries(joined.map((r) => [r.block_id, { total: r.total, week: r.week }])) };
}

export interface ShopProductStat {
  blockId: string;
  title: string;
  /** Clicks still kept, all time (the retention setting decides how far back). */
  clicks: number;
  /** When the server first saved the product. */
  addedAt: string;
}

export interface ShopInsights {
  profile: { id: string; handle: string; label: string; isPublished: boolean };
  range: AnalyticsRange;
  rangeError: string | null;
  /** Loads of the shop page in the range, and of the same number of days before (null when no longer all kept). */
  shopViews: number;
  previousShopViews: number | null;
  /** Clicks on products in the range (a product leaving the page keeps its past clicks only while it is in either document). */
  productClicks: number;
  previousProductClicks: number | null;
  /** `productClicks` divided by `shopViews`, as a fraction; null with no views. */
  clickRate: number | null;
  /** Products in the draft (any status). */
  productCount: number;
  products: ShopProductStat[];
}

/** The Shop page's numbers. Checks the owner first; every query is for the id it returns. */
/** Product clicks are visits to the store (`/go`); opening a product's share menu is counted on the product's row but isn't a product click. */
export async function getShopInsights(ownerId: string, profileId: string, input: RangeInput = {}, now: Date = new Date()): Promise<ShopInsights> {
  if (typeof ownerId !== "string" || !ownerId || !z.uuid().safeParse(profileId).success) throw new AppError("Profile not found", "NOT_FOUND");
  const [profile] = await db
    .select({ id: profiles.id, handle: profiles.handle, label: profiles.label, isPublished: profiles.isPublished, draft: profiles.draft, published: profiles.published })
    .from(profiles)
    .where(and(eq(profiles.id, profileId), eq(profiles.ownerId, ownerId)))
    .limit(1);
  if (!profile) throw new AppError("Profile not found", "NOT_FOUND");
  const retentionDays = await getSetting("analytics.retentionDays");
  const resolved = resolveRange(input, { now, retentionDays });
  const before = previousRange(resolved.range, { now, retentionDays });
  const productsOf = (raw: unknown) => (raw ? readDocument(raw, profile.label).doc.blocks : []).filter((b) => b.type === "product");
  const draftProducts = productsOf(profile.draft);
  const ids = [...new Set([...draftProducts, ...productsOf(profile.published)].map((b) => b.id))];
  const period = async (range: { start: Date; end: Date } | null) => {
    if (!range) return null;
    const [row] = await db.execute<{ views: number; clicks: number }>(sql`
      select count(*) filter (where type = 'shop_view')::int as views,
             count(*) filter (where type = 'click' and target is null and ${ids.length ? sql`block_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})` : sql`false`})::int as clicks
      from analytics_events where ${within(profile.id, range)}`);
    return row;
  };
  const [current, earlier, perProduct] = await Promise.all([
    period(resolved.range),
    period(before),
    ids.length
      ? db.execute<{ block_id: string; clicks: number }>(sql`
          select block_id, count(*)::int as clicks from analytics_events
          where profile_id = ${profile.id} and type = 'click' and target is null and block_id in (${sql.join(ids.map((id) => sql`${id}::uuid`), sql`, `)})
          group by block_id`)
      : [],
  ]);
  const clicksById = new Map(perProduct.map((r) => [r.block_id, r.clicks]));
  const { views, clicks } = current!;
  return {
    profile: { id: profile.id, handle: profile.handle, label: profile.label, isPublished: profile.isPublished },
    range: resolved.range,
    rangeError: resolved.ok ? null : resolved.error,
    shopViews: views,
    previousShopViews: earlier?.views ?? null,
    productClicks: clicks,
    previousProductClicks: earlier?.clicks ?? null,
    clickRate: views > 0 ? clicks / views : null,
    productCount: draftProducts.length,
    products: draftProducts.map((b) => ({ blockId: b.id, title: b.config.title, clicks: clicksById.get(b.id) ?? 0, addedAt: b.config.addedAt })),
  };
}
