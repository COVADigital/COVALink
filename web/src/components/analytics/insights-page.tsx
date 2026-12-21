import { ChevronLeft } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";
import { AppShell } from "@/components/app-shell";
import { DateRange } from "@/components/analytics/date-range";
import { Glossary } from "@/components/analytics/glossary";
import { PILL_INK, ring } from "@/components/editor/content/pill";
import { profileLinks } from "@/components/section-links";
import { Skeleton } from "@/components/ui/skeleton";
import { addDays, formatDay, MAX_RANGE_DAYS, rangeLabel, rangeQuery, utcToday, type RangeInput } from "@/features/analytics/range";
import type { ProfileAnalytics } from "@/features/analytics/service";
import { listOwnedProfiles } from "@/features/profiles/active";
import { can } from "@/lib/auth/permissions";
import { requireUser } from "@/lib/auth/session";
import { AppError } from "@/lib/errors";
import { logger } from "@/lib/logger";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v : undefined);
const wrap = "mx-auto grid w-full max-w-195 gap-5 px-4 py-5 sm:px-6 ed-lg:px-0";

/**
 * The frame of every analytics page: the title, the period and what the
 * numbers mean stay at the top. `read` loads the page's data and enforces that
 * the profile is the signed-in user's; any other id is a 404. Reads the
 * session per request behind Suspense, and nothing here is cached.
 */
export async function InsightsPage<T extends ProfileAnalytics>({
  title,
  path = "",
  params,
  searchParams,
  read,
  children,
}: {
  title: string;
  /** Below the overview, such as "/activity"; the overview itself has none. */
  path?: string;
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
  read: (ownerId: string, profileId: string, input: RangeInput) => Promise<T>;
  /** `admin`: the viewer runs this site, so notes can name its settings. */
  children: (data: T, links: { base: string; query: string; admin: boolean }) => ReactNode;
}) {
  const user = await requireUser();
  const { id } = await params;
  const sp = await searchParams;
  let data: T;
  try {
    data = await read(user.id, id, { range: one(sp.range), from: one(sp.from), to: one(sp.to) });
  } catch (err) {
    if (err instanceof AppError && err.code === "NOT_FOUND") notFound();
    logger.error({ err, userId: user.id }, "Loading analytics failed");
    return (
      <AppShell user={user} current="analytics">
        <main className={wrap}>
          <h1 className="text-xl font-semibold tracking-tight">{title}</h1>
          <div role="alert" className="grid justify-items-start gap-3 rounded-3xl border border-cl-line bg-cl-surface p-5 text-sm" data-testid="analytics-error">
            <p>Analytics couldn&apos;t be loaded right now. Your data is safe; try again in a moment.</p>
            <Link href={`/dashboard/profiles/${encodeURIComponent(id)}/analytics${path}`} className={PILL_INK}>
              Try again
            </Link>
          </div>
        </main>
      </AppShell>
    );
  }

  const { profile, range } = data;
  const base = `/dashboard/profiles/${profile.id}/analytics`;
  const query = rangeQuery(range);
  const today = utcToday(new Date());
  const sub = profileLinks(await listOwnedProfiles(user.id), (pid) => `/dashboard/profiles/${pid}/analytics`, profile.id);
  return (
    <AppShell user={user} profileId={profile.id} current="analytics" sub={sub}>
      <div className="sticky top-0 z-20 flex min-h-14 items-center gap-2 border-b border-cl-line bg-cl-canvas px-4 py-1.5 ed-lg:px-3.5">
        {path && (
          <Link href={`${base}${query}`} aria-label="Back to Insights" className={`-ml-2 grid size-11 shrink-0 place-items-center rounded-full hover:bg-cl-inset ed-lg:size-9 ${ring}`}>
            <ChevronLeft className="size-5" aria-hidden="true" />
          </Link>
        )}
        <h1 className="min-w-0 flex-1 truncate text-lg font-semibold tracking-tight">{title}</h1>
        <Glossary />
        <DateRange
          basePath={`${base}${path}`}
          from={range.from}
          to={range.to}
          preset={range.preset}
          label={rangeLabel(range)}
          today={formatDay(today)}
          oldest={formatDay(addDays(today, -(data.retentionDays - 1)))}
          maxDays={Math.min(data.retentionDays, MAX_RANGE_DAYS)}
        />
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
        {range.capped && (
          <p role="note" className="rounded-2xl bg-cl-inset px-4 py-3 text-sm text-cl-ink-2">
            Analytics are kept for {data.retentionDays} {data.retentionDays === 1 ? "day" : "days"}, so this is everything there is.
          </p>
        )}
        {!profile.isPublished && (
          <p role="note" className="rounded-2xl bg-cl-inset px-4 py-3 text-sm text-cl-ink-2">
            /{profile.handle} isn&apos;t published, so no new views or clicks are recorded.
          </p>
        )}
        {children(data, { base, query, admin: can(user.role, "admin.access") })}
      </main>
    </AppShell>
  );
}

export function InsightsSkeleton() {
  return (
    <div className={wrap} aria-busy="true" aria-label="Loading analytics" data-testid="analytics-loading">
      <Skeleton className="h-9 w-48 rounded-full" />
      <Skeleton className="h-24 w-full rounded-3xl" />
      <Skeleton className="h-80 w-full rounded-3xl" />
      <Skeleton className="h-50 w-full rounded-3xl" />
    </div>
  );
}
