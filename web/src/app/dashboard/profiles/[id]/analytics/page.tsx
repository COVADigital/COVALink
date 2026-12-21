import { ChevronRight, Eye, MousePointerClick, Percent, UserRound, type LucideIcon } from "lucide-react";
import type { Metadata } from "next";
import Link from "next/link";
import { Suspense, type ReactNode } from "react";
import { card, Change, DeviceBar, linkLabel, LinkTile, number, SourceIcon, sourceLabel, topDevice } from "@/components/analytics/analytics-panels";
import { ActivityChart } from "@/components/analytics/charts";
import { InsightsPage, InsightsSkeleton } from "@/components/analytics/insights-page";
import { PILL_QUIET, ring } from "@/components/editor/content/pill";
import { change, clickThroughRate, formatRate } from "@/features/analytics/metrics";
import { qrFileName, qrTargetUrl } from "@/features/analytics/qr";
import { getInsights, type Insights } from "@/features/analytics/service";
import { env } from "@/lib/env";

export const metadata: Metadata = { title: "Insights", robots: { index: false, follow: false } };

export default function AnalyticsPage({ params, searchParams }: PageProps<"/dashboard/profiles/[id]/analytics">) {
  return (
    <Suspense fallback={<InsightsSkeleton />}>
      <InsightsPage title="Insights" params={params} searchParams={searchParams} read={getInsights}>
        {(data, links) => <Overview data={data} {...links} />}
      </InsightsPage>
    </Suspense>
  );
}

/** A number that opens its own page. */
function Tile({ href, Icon, label, value, change: moved, days, testId }: { href: string; Icon: LucideIcon; label: string; value: number; change: number | null; days: number; testId: string }) {
  return (
    <Link href={href} className={`${card} gap-0.5 p-3.5 hover:border-cl-line-strong ${ring}`}>
      <Icon className="size-4.5" aria-hidden="true" />
      <span className="flex flex-wrap items-baseline gap-x-2">
        <span className="text-xl leading-7 font-semibold tabular-nums" data-testid={testId}>
          {number.format(value)}
        </span>
        <Change value={moved} days={days} />
      </span>
      <span className="text-[0.8125rem]">{label}</span>
    </Link>
  );
}

/** A card whose title opens the details. */
function Card({ title, href, id, children, className = "" }: { title: string; href?: string; id: string; children: ReactNode; className?: string }) {
  return (
    <section aria-labelledby={`${id}-heading`} className={`${card} relative gap-4 p-4.5 ed-md:min-h-49 ${className}`} data-testid={`card-${id}`}>
      <h2 id={`${id}-heading`} className="text-sm font-semibold">
        {href ? (
          <Link href={href} className="flex items-center justify-between gap-2 outline-none after:absolute after:inset-0 after:rounded-3xl hover:after:ring-1 hover:after:ring-cl-line-strong focus-visible:after:ring-2 focus-visible:after:ring-cl-accent">
            {title}
            <ChevronRight className="size-4.5 shrink-0" aria-hidden="true" />
          </Link>
        ) : (
          title
        )}
      </h2>
      {children}
    </section>
  );
}

const row = "flex min-h-8.5 items-center gap-2.5 rounded-xl border border-cl-line bg-cl-canvas px-2.5 text-[0.8125rem]";
const quiet = "text-sm text-cl-ink-2";

function Overview({ data, base, query }: { data: Insights; base: string; query: string }) {
  const { totals, range, previous, contacts, lifetime, profile } = data;
  const device = topDevice(data.devices);
  const people = totals.visitorAvailability === "approximate" || totals.visitorAvailability === "partial";
  const share = (n: number) => `${Math.round((n / Math.max(1, totals.views)) * 100)}%`;
  const scans = data.sources.filter((s) => s.key === "qr" || s.key === "card").reduce((n, s) => n + s.views, 0);
  const contactsPage = `${base}/contacts${query}`;
  return (
    <>
      <section aria-labelledby="totals-heading">
        <h2 id="totals-heading" className="sr-only">
          This period
        </h2>
        <div className="grid grid-cols-3 gap-2 ed-md:gap-5">
          <Tile href={`${base}/activity${query}`} Icon={Eye} label="Views" value={totals.views} change={change(totals.views, previous && previous.views)} days={range.days} testId="stat-views" />
          <Tile href={`${base}/activity${query}`} Icon={MousePointerClick} label="Clicks" value={totals.clicks} change={change(totals.clicks, previous && previous.clicks)} days={range.days} testId="stat-clicks" />
          <Tile href={contactsPage} Icon={UserRound} label="New contacts" value={contacts.total} change={change(contacts.total, previous && previous.contacts)} days={range.days} testId="stat-contacts" />
        </div>
      </section>

      <section aria-labelledby="activity-heading" className={`${card} gap-4 p-4.5`}>
        <h2 id="activity-heading" className="text-sm font-semibold">
          <Link href={`${base}/activity${query}`} className={`-my-2 flex min-h-11 items-center justify-between gap-2 rounded-xl ${ring}`}>
            Page activity
            <ChevronRight className="size-4.5 shrink-0" aria-hidden="true" />
          </Link>
        </h2>
        <ActivityChart daily={data.daily} />
        {totals.views === 0 && totals.clicks === 0 && (
          <p className={quiet} data-testid="analytics-empty">
            No views or clicks in this period yet. Your own visits while signed in aren&apos;t counted.
          </p>
        )}
      </section>

      <div className="grid gap-5 ed-md:grid-cols-2 ed-lg:grid-cols-3">
        <Card id="referrers" title="Top traffic sources" href={`${base}/sources${query}`}>
          {data.referrers.length === 0 ? (
            <p className={quiet}>No views in this period.</p>
          ) : (
            <ul className="grid gap-2">
              {data.referrers.slice(0, 3).map((r) => (
                <li key={r.key ?? ""} className={row}>
                  <SourceIcon host={r.key} />
                  <span className="min-w-0 flex-1 truncate">{sourceLabel(r.key)}</span>
                  <span className="text-cl-ink-2 tabular-nums">{share(r.views)}</span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card id="links" title="Most clicked" href={`${base}/links${query}`}>
          {data.topLinks.length === 0 ? (
            <p className={quiet}>No clicks in this period.</p>
          ) : (
            <ul className="grid gap-2">
              {data.topLinks.slice(0, 3).map((l) => (
                <li key={l.blockId} className={row}>
                  <LinkTile link={l} />
                  <span className="min-w-0 flex-1 truncate">{linkLabel(l)}</span>
                  <span className="text-cl-ink-2 tabular-nums">
                    {number.format(l.clicks)}
                    <span className="sr-only"> {l.clicks === 1 ? "click" : "clicks"}</span>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </Card>

        <Card id="visitors" title="Visitors" href={`${base}/visitors${query}`}>
          {device ? (
            <p className="text-sm leading-5.5">
              Most people visit you on a <strong className="font-semibold">{device.label}</strong> ({share(device.views)} of views)
              {scans > 0 && (
                <>
                  , and <strong className="font-semibold">{share(scans)}</strong> of views came from your QR codes and business card
                </>
              )}
              .{people && totals.visitors > 0 && <> That was about {number.format(totals.visitors)} {totals.visitors === 1 ? "visitor" : "visitors"}.</>}
            </p>
          ) : (
            <p className={quiet}>No views in this period.</p>
          )}
        </Card>

        <Card id="contacts" title="Contacts" href={contactsPage}>
          {contacts.total === 0 ? (
            <p className={quiet}>No new contacts in this period.</p>
          ) : (
            <div className="grid gap-1 text-sm">
              <p className="leading-5.5">
                New contacts came {contacts.card === 0 || contacts.card === contacts.total ? "" : "mostly "}from{" "}
                <strong className="font-semibold">{contacts.card * 2 > contacts.total ? "your business card" : "your page"}</strong>.
              </p>
              <p className="text-xl font-semibold tabular-nums">{number.format(contacts.total)}</p>
              <p className={quiet}>New contacts</p>
            </div>
          )}
        </Card>

        <Card id="devices" title="Devices" href={`${base}/visitors${query}`}>
          <DeviceBar devices={data.devices} />
        </Card>

        <Card id="short-links" title="Short links" href={`/dashboard/profiles/${profile.id}/short-links`} className="ed-lg:col-span-2">
          {data.shortLinks.clicks === 0 ? (
            <p className={quiet}>No short-link clicks in this period. They&apos;re counted apart from your page&apos;s clicks.</p>
          ) : (
            <>
              <p className="text-sm leading-5.5">
                <strong className="font-semibold tabular-nums">{number.format(data.shortLinks.clicks)}</strong> {data.shortLinks.clicks === 1 ? "click" : "clicks"} on your short
                links, apart from your page&apos;s clicks.
              </p>
              <ul className="grid gap-2">
                {data.shortLinks.top.map((l) => (
                  <li key={l.slug} className={row}>
                    <span className="min-w-0 flex-1 truncate">{l.label || l.slug}</span>
                    <span className="text-cl-ink-2 tabular-nums">
                      {number.format(l.clicks)}
                      <span className="sr-only"> {l.clicks === 1 ? "click" : "clicks"}</span>
                    </span>
                  </li>
                ))}
              </ul>
            </>
          )}
        </Card>

        <Card id="qr" title="QR code">
          <div className="flex items-start gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element -- same-origin generated SVG */}
            <img src={`/dashboard/profiles/${profile.id}/qr`} alt="" width={72} height={72} className="size-18 shrink-0 rounded-lg border border-cl-line bg-white" />
            <p className="min-w-0 text-xs text-cl-ink-2">
              Opens <span className="wrap-anywhere" data-testid="qr-target">{qrTargetUrl(env().APP_URL, profile.handle)}</span>. If you change your handle, download a new one.
            </p>
          </div>
          <a href={`/dashboard/profiles/${profile.id}/qr`} download={qrFileName(profile.handle)} className={PILL_QUIET} data-testid="qr-download">
            Download SVG
          </a>
        </Card>
      </div>

      <section aria-labelledby="lifetime-heading" className="grid gap-3.5 pb-4">
        <h2 id="lifetime-heading" className="text-base font-semibold tracking-tight">
          Lifetime totals
        </h2>
        <dl className="grid grid-cols-2 gap-y-5 rounded-3xl border border-cl-line bg-cl-surface py-5 text-center ed-md:grid-cols-4 ed-md:divide-x ed-md:divide-cl-line" data-testid="lifetime">
          {(
            [
              [Eye, number.format(lifetime.views), "Views"],
              [MousePointerClick, number.format(lifetime.clicks), "Clicks"],
              [Percent, formatRate(clickThroughRate(lifetime.clicks, lifetime.views)), "Click rate"],
              [UserRound, number.format(lifetime.contacts), "Contacts"],
            ] as const
          ).map(([Icon, value, label]) => (
            <div key={label} className="flex flex-col-reverse items-center">
              <dt className="text-sm">{label}</dt>
              <dd className="grid justify-items-center gap-1 text-lg font-semibold tabular-nums">
                <Icon className="size-5" aria-hidden="true" />
                {value}
              </dd>
            </div>
          ))}
        </dl>
        <p className="text-xs text-cl-ink-2">
          Views and clicks are kept for {data.retentionDays} {data.retentionDays === 1 ? "day" : "days"}, so older ones aren&apos;t in these totals.
        </p>
      </section>
    </>
  );
}
