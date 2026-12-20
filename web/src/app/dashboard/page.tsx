import type { Metadata } from "next";
import Link from "next/link";
import { ChevronRight, Link2, Paintbrush, PanelTop, Plus, Share, Share2 } from "lucide-react";
import { Suspense } from "react";
import { DailyChart } from "@/components/analytics/daily-chart";
import { AppShell } from "@/components/app-shell";
import { SharePage } from "@/components/editor/content/share";
import { PILL_INK, PILL_QUIET } from "@/components/editor/content/pill";
import { Mark } from "@/components/editor/workspace-nav";
import { Greeting } from "@/components/dashboard-home/greeting";
import { WorldDots } from "@/components/dashboard-home/world-dots";
import { Skeleton } from "@/components/ui/skeleton";
import { trafficHeadline } from "@/features/analytics/headline";
import { getProfileAnalytics } from "@/features/analytics/service";
import { stillUrl } from "@/features/media/layout.mjs";
import { getActiveProfile, readOwnedProfile } from "@/features/profiles/active";
import type { OwnedProfile } from "@/features/profiles/service";
import { requireUser } from "@/lib/auth/session";
import { env } from "@/lib/env";
import { logger } from "@/lib/logger";

export const metadata: Metadata = { title: "Home", robots: { index: false, follow: false } };

export default function DashboardPage({ searchParams }: PageProps<"/dashboard">) {
  return (
    <Suspense fallback={<DashboardSkeleton />}>
      <Dashboard searchParams={searchParams} />
    </Suspense>
  );
}

const main = "mx-auto w-full max-w-6xl px-4 py-5 sm:px-6 ed-lg:px-7.5";
const card = "relative grid min-w-0 content-start overflow-hidden rounded-3xl border border-cl-line bg-cl-surface p-5";
const chip = "relative z-10 inline-flex min-h-11 max-w-full items-center gap-2 rounded-full border border-cl-line-strong bg-cl-surface px-3.5 text-sm outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:min-h-8";
const round = "grid size-11 shrink-0 place-items-center rounded-full bg-cl-surface outline-none hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent data-open:bg-cl-line ed-lg:size-9";

/**
 * Reads the session per request (cookies) behind a Suspense boundary, as Cache
 * Components requires. Nothing here uses `use cache`, so user data is never
 * stored in a shared cache.
 */
async function Dashboard({ searchParams }: Pick<PageProps<"/dashboard">, "searchParams">) {
  const user = await requireUser();
  const { denied } = await searchParams;
  const { active } = await getActiveProfile(user.id);
  const profile =
    active &&
    (await readOwnedProfile(user.id, active.id).catch((err) => {
      logger.error({ err, profileId: active.id }, "Loading the active profile failed");
      return null;
    }));
  const origin = new URL(env().APP_URL).origin;
  const share = profile && {
    profile: { id: profile.id, handle: profile.handle, origin, isPublished: profile.isPublished },
    socials: profile.draft.blocks.flatMap((b) => (b.type === "social" && b.visible && !b.archived ? b.config.items.filter((i) => !i.hidden) : [])),
  };
  const address = profile && `${new URL(origin).host}/${profile.handle}`;
  return (
    <AppShell user={user} current="home">
      <main className={main}>
        {denied && (
          <p role="alert" className="mb-4 rounded-2xl border border-cl-danger/30 bg-cl-danger-wash px-4 py-3 text-sm text-cl-danger">
            You don&apos;t have access to that page.
          </p>
        )}
        <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-3 ed-lg:border-b ed-lg:border-cl-line ed-lg:pb-5">
          <div className="min-w-0">
            <h1 className="text-3xl font-semibold tracking-tight text-balance wrap-anywhere ed-lg:text-2xl">
              <Greeting name={user.name} />
            </h1>
            {address && <p className="mt-1 truncate text-sm text-cl-ink-2 ed-lg:hidden">{address}</p>}
          </div>
          {share && (
            <SharePage
              {...share}
              trigger={
                <button type="button" className={`${PILL_QUIET} max-w-full ed-lg:min-w-60 ed-lg:pl-2`}>
                  <span className="hidden shrink-0 ed-lg:block [&_svg]:size-6" aria-hidden="true">
                    <Mark />
                  </span>
                  <span className="sr-only">Share </span>
                  <span className="flex-1 truncate max-ed-lg:hidden">{address}</span>
                  <Share aria-hidden="true" />
                  <span className="ed-lg:hidden" aria-hidden="true">
                    Share
                  </span>
                </button>
              }
            />
          )}
        </div>
        {profile && share ? (
          <>
            <nav aria-label="Quick actions" className="mt-4 flex flex-wrap gap-2 ed-lg:hidden">
              {(
                [
                  ["add", "Add", Plus],
                  ["header", "Header", PanelTop],
                  ["design", "Design", Paintbrush],
                ] as const
              ).map(([open, label, Icon]) => (
                <Link key={open} href={`/dashboard/profiles/${profile.id}?open=${open}`} className={PILL_QUIET}>
                  <Icon aria-hidden="true" />
                  {label}
                </Link>
              ))}
            </nav>
            <PageCard profile={profile} share={share} />
            <LastWeek userId={user.id} profile={profile} />
          </>
        ) : active ? (
          <p role="alert" className="mt-6 rounded-3xl border border-cl-line bg-cl-surface p-5 text-sm">
            Your page couldn&apos;t be loaded. Reload to try again.
          </p>
        ) : (
          <section aria-labelledby="page-heading" className="mt-6 grid gap-3.5">
            <h2 id="page-heading" className="text-xl font-semibold tracking-tight">
              Your page
            </h2>
            <div className="grid max-w-92 justify-items-start gap-4 rounded-3xl border border-dashed border-cl-line-strong p-6">
              <p className="text-cl-ink-2">You don&apos;t have a profile yet. Create one to get your public page.</p>
              <Link href="/dashboard/profiles" className={PILL_INK}>
                Create a profile
              </Link>
            </div>
          </section>
        )}
      </main>
    </AppShell>
  );
}

/** The active page as a card: all of it opens the editor, and its Share button sits on top. */
function PageCard({ profile, share }: { profile: OwnedProfile; share: Parameters<typeof SharePage>[0] }) {
  const { displayName, avatarUrl } = profile.draft.header;
  const links = profile.draft.blocks.filter((b) => b.type === "link" && !b.archived).length;
  const status = !profile.isPublished ? "Not published" : profile.hasUnpublishedChanges ? "Unpublished changes" : null;
  return (
    <section aria-labelledby="page-heading" className="mt-5 grid gap-3.5 ed-lg:mt-7">
      <h2 id="page-heading" className="text-xl font-semibold tracking-tight max-ed-lg:sr-only">
        Your page
      </h2>
      <div className="relative grid h-82 w-full grid-rows-[1fr_auto] rounded-3xl bg-cl-inset transition-shadow hover:shadow-[0_6px_24px_rgb(0_0_0/0.12)] motion-reduce:transition-none ed-md:w-92 ed-lg:w-64.5" data-testid="page-card">
        {status && <p className="absolute top-4 left-4 rounded-full bg-cl-surface px-2.5 py-1 text-xs font-medium">{status}</p>}
        <div className="grid place-items-center pt-8">
          <div className="grid size-38 place-items-center overflow-hidden rounded-full bg-cl-ink text-5xl font-semibold text-cl-surface" aria-hidden="true">
            {avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element -- the owner's image, uploaded or from another site
              <img src={stillUrl(avatarUrl)} alt="" referrerPolicy="no-referrer" className="size-full object-cover" />
            ) : (
              displayName.trim().charAt(0).toUpperCase()
            )}
          </div>
        </div>
        <div className="flex items-center gap-2 p-4">
          <div className="min-w-0 flex-1">
            <p className="truncate text-lg leading-6 font-semibold">{displayName}</p>
            <p className="text-sm text-cl-ink-2">
              {links} {links === 1 ? "link" : "links"}
            </p>
          </div>
          <SharePage
            {...share}
            align="start"
            trigger={
              <button type="button" aria-label="Share your page" title="Share" className={`${round} relative z-10`}>
                <Share2 className="size-4" aria-hidden="true" />
              </button>
            }
          />
          <Link
            href={`/dashboard/profiles/${profile.id}`}
            aria-label={`Edit ${profile.label}`}
            className="inline-flex min-h-11 items-center rounded-full bg-cl-surface px-4 text-sm font-medium outline-none after:absolute after:inset-0 after:rounded-3xl hover:bg-cl-line focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:min-h-9"
          >
            Edit
          </Link>
        </div>
      </div>
    </section>
  );
}

/** Seven days of real numbers: where views came from, and views against clicks. */
async function LastWeek({ userId, profile }: { userId: string; profile: OwnedProfile }) {
  const data = await getProfileAnalytics(userId, profile.id, { range: "7" }).catch((err) => {
    logger.error({ err, profileId: profile.id }, "Loading the week's analytics failed");
    return null;
  });
  const analytics = `/dashboard/profiles/${profile.id}/analytics`;
  const heading = (
    <h2 id="week-heading" className="text-xl font-semibold tracking-tight">
      {!data || data.range.days === 7 ? "In the last week" : `In the last ${data.range.days === 1 ? "day" : `${data.range.days} days`}`}
    </h2>
  );
  if (!data) {
    return (
      <section aria-labelledby="week-heading" className="mt-8 grid gap-3.5">
        {heading}
        <p role="alert" className="rounded-3xl border border-cl-line bg-cl-surface p-5 text-sm">
          These numbers couldn&apos;t be loaded. Reload the page to try again.
        </p>
      </section>
    );
  }
  const { views, clicks } = data.totals;
  const headline = trafficHeadline(data.referrers, views);
  const top = data.topLinks.filter((l) => l.title !== null).slice(0, 3);
  return (
    <section aria-labelledby="week-heading" className="mt-8 grid gap-3.5 pb-24 ed-lg:pb-4">
      {heading}
      <div className="grid gap-5 ed-md:grid-cols-2">
        <div className={`${card} min-h-78 grid-rows-[auto_1fr_auto]`} data-testid="week-traffic">
          <WorldDots className="pointer-events-none absolute inset-x-5 bottom-2 w-[calc(100%-2.5rem)] text-cl-line" />
          <div className="flex items-center justify-between gap-3">
            <h3 className="font-semibold">Page visits</h3>
            <Link href={`${analytics}?range=7`} className="-mr-2 inline-flex min-h-11 items-center gap-1 rounded-full px-2 text-sm outline-none hover:bg-cl-inset focus-visible:ring-2 focus-visible:ring-cl-accent ed-lg:min-h-8">
              {data.range.days === 1 ? "Last day" : `Last ${data.range.days} days`}
              <ChevronRight className="size-4" aria-hidden="true" />
            </Link>
          </div>
          <div className="relative grid content-end gap-3.5 py-5">
            <span className="grid size-10 place-items-center rounded-full bg-cl-surface shadow-[0_2px_10px_rgb(0_0_0/0.14)]" aria-hidden="true">
              <Link2 className="size-4.5 text-cl-accent" />
            </span>
            <p className="text-2xl leading-7 font-semibold tracking-tight text-balance wrap-anywhere">
              {headline ?? (profile.isPublished ? "No visits yet. Share your page to bring people in." : "Publish your page to start getting visits.")}
            </p>
          </div>
          <div className="relative">
            <Link href={`${analytics}/sources?range=7`} className={chip}>
              Where do visits come from?
            </Link>
          </div>
        </div>
        <div className={`${card} justify-items-center text-center`} data-testid="week-numbers">
          <div className="w-full rounded-2xl bg-cl-inset p-4 text-left">
            <div className="mx-auto max-w-104 rounded-xl bg-cl-surface p-3 shadow-[0_2px_16px_rgb(0_0_0/0.08)]">
              <DailyChart id="week" daily={data.daily} compact />
            </div>
          </div>
          <h3 className="mt-4 text-xl font-semibold tracking-tight">
            {views.toLocaleString("en-US")} {views === 1 ? "view" : "views"} and {clicks.toLocaleString("en-US")} {clicks === 1 ? "click" : "clicks"}
          </h3>
          <p className="mt-0.5 text-sm text-cl-ink-2">{top.length ? "Most clicked in this time." : "Clicks on your links show here."}</p>
          {top.length > 0 && (
            <ul className="mt-3.5 flex max-w-full flex-wrap justify-center gap-2.5">
              {top.map((l) => (
                <li key={l.blockId} className="max-w-full">
                  <Link href={`${analytics}/links?range=7`} className={`${chip} border-dashed`}>
                    <span className="truncate">{l.title}</span>
                    <span className="text-cl-ink-2 tabular-nums">
                      {l.clicks.toLocaleString("en-US")}
                      <span className="sr-only"> {l.clicks === 1 ? "click" : "clicks"}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}

function DashboardSkeleton() {
  return (
    <div className={`${main} grid gap-6`} aria-busy="true" aria-label="Loading dashboard">
      <Skeleton className="h-9 w-64" />
      <Skeleton className="h-82 w-full rounded-3xl ed-lg:w-64.5" />
      <Skeleton className="h-78 w-full rounded-3xl" />
    </div>
  );
}
