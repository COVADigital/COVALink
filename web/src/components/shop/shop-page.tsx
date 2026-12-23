import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { Change, number } from "@/components/analytics/analytics-panels";
import { DateRange } from "@/components/analytics/date-range";
import { PILL_INK } from "@/components/editor/content/pill";
import { profileLinks } from "@/components/section-links";
import { ProductsTable } from "@/components/shop/products-table";
import { ShopGlossary } from "@/components/shop/shop-glossary";
import { Skeleton } from "@/components/ui/skeleton";
import { change, clickThroughRate, formatRate } from "@/features/analytics/metrics";
import { addDays, formatDay, MAX_RANGE_DAYS, rangeLabel, utcToday } from "@/features/analytics/range";
import { getShopInsights } from "@/features/analytics/service";
import { listOwnedProfiles } from "@/features/profiles/active";
import { getShopRows } from "@/features/shop/table";
import { getSetting } from "@/features/settings/service";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const wrap = "mx-auto grid w-full max-w-5xl gap-5 px-4 py-5 sm:px-6 ed-lg:px-0";
const TITLE_BAR = "sticky top-0 z-20 flex min-h-14 items-center gap-2 border-b border-cl-line bg-cl-canvas px-4 py-1.5 ed-lg:px-3.5";

/**
 * A profile's Shop page: how the shop is doing in a period, and every product with its status
 * and clicks. Owner only: the numbers and the list are read through owner-scoped queries, so any
 * other id is a 404. Reads the session per request behind Suspense; nothing here is cached.
 */
export async function ShopPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  let data: Awaited<ReturnType<typeof getShopInsights>>;
  let list: Awaited<ReturnType<typeof getShopRows>>;
  try {
    data = await getShopInsights(user.id, id, { range: one(sp.range), from: one(sp.from), to: one(sp.to) });
    list = await getShopRows(user.id, id, new Map(data.products.map((p) => [p.blockId, p.clicks])));
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    logger.error({ err, userId: user.id }, "Loading the shop page failed");
    return (
      <AppShell user={user} current="shop">
        <main className={wrap}>
          <h1 className="text-xl font-semibold tracking-tight">Shop</h1>
          <div role="alert" className="grid justify-items-start gap-3 rounded-3xl border border-cl-line bg-cl-surface p-5 text-sm" data-testid="shop-error">
            <p>Your shop couldn&apos;t be loaded right now. Your products are safe; try again in a moment.</p>
            <Link href={`/dashboard/profiles/${encodeURIComponent(id)}/shop`} className={PILL_INK}>
              Try again
            </Link>
          </div>
        </main>
      </AppShell>
    );
  }

  const { profile, range } = data;
  const retentionDays = await getSetting("analytics.retentionDays");
  const today = utcToday(new Date());
  const sub = profileLinks(await listOwnedProfiles(user.id), (pid) => `/dashboard/profiles/${pid}/shop`, profile.id);
  const rate = data.clickRate;
  const earlierRate = data.previousShopViews === null || data.previousProductClicks === null ? null : clickThroughRate(data.previousProductClicks, data.previousShopViews);
  const stats = [
    ["Shop views", number.format(data.shopViews), change(data.shopViews, data.previousShopViews), "stat-shop-views"],
    ["Product clicks", number.format(data.productClicks), change(data.productClicks, data.previousProductClicks), "stat-product-clicks"],
    ["Click rate", formatRate(rate), rate === null || earlierRate === null ? null : change(rate, earlierRate), "stat-click-rate"],
    ["Products", number.format(data.productCount), null, "stat-products"],
  ] as const;
  return (
    <AppShell user={user} profileId={profile.id} current="shop" sub={sub}>
      <div className={TITLE_BAR}>
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">Shop</h1>
        <ShopGlossary />
      </div>
      <main className={wrap}>
        <p className="sr-only" data-testid="range-summary">
          Showing {range.from} to {range.to} ({range.days} {range.days === 1 ? "day" : "days"}), in UTC.
        </p>
        {data.rangeError && (
          <p role="alert" className="rounded-2xl border border-cl-danger/30 bg-cl-danger-wash px-4 py-3 text-sm text-cl-danger" data-testid="range-error">
            {data.rangeError} Showing the last {range.days} days instead.
          </p>
        )}
        {!profile.isPublished && (
          <p role="note" className="rounded-2xl bg-cl-inset px-4 py-3 text-sm text-cl-ink-2">
            /{profile.handle} isn&apos;t published, so no new shop views or clicks are recorded.
          </p>
        )}

        <section aria-labelledby="performance-heading" className="grid gap-5 rounded-3xl border border-cl-line bg-cl-surface p-4 sm:p-5" data-testid="shop-summary">
          <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
            <div>
              <h2 id="performance-heading" className="text-base font-semibold">
                Shop performance
              </h2>
              <p className="text-sm text-cl-ink-2">{range.preset ? `In the last ${range.days} ${range.days === 1 ? "day" : "days"}` : rangeLabel(range)}</p>
            </div>
            <DateRange
              basePath={`/dashboard/profiles/${profile.id}/shop`}
              from={range.from}
              to={range.to}
              preset={range.preset}
              label={rangeLabel(range)}
              today={formatDay(today)}
              oldest={formatDay(addDays(today, -(retentionDays - 1)))}
              maxDays={Math.min(retentionDays, MAX_RANGE_DAYS)}
            />
          </div>
          <dl className="grid grid-cols-2 gap-y-5 ed-md:grid-cols-4 ed-md:divide-x ed-md:divide-cl-line">
            {stats.map(([label, value, moved, testId]) => (
              <div key={label} className="grid content-start gap-0.5 px-1 ed-md:px-5 ed-md:first:pl-1">
                <dt className="text-xs text-cl-ink-2">{label}</dt>
                <dd className="text-2xl font-semibold tabular-nums" data-testid={testId}>
                  {value}
                </dd>
                <dd className="min-h-5">
                  {moved === null ? (
                    <span className="text-sm text-cl-ink-2">
                      <span aria-hidden="true">—</span>
                      <span className="sr-only">Nothing to compare with</span>
                    </span>
                  ) : (
                    <Change value={moved} days={range.days} />
                  )}
                </dd>
              </div>
            ))}
          </dl>
        </section>

        <ProductsTable profileId={profile.id} rows={list.rows} shopOn={list.shopOn} />
      </main>
    </AppShell>
  );
}

export function ShopSkeleton() {
  return (
    <div className={wrap} aria-busy="true" aria-label="Loading your shop" data-testid="shop-loading">
      <Skeleton className="h-9 w-40 rounded-full" />
      <Skeleton className="h-40 w-full rounded-3xl" />
      <Skeleton className="h-72 w-full rounded-3xl" />
    </div>
  );
}
