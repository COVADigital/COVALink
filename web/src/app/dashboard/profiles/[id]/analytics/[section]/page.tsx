import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { card, Change, DailyTable, DeviceBar, number, openedWith, SourceIcon, sourceLabel, VISITOR_NOTES } from "@/components/analytics/analytics-panels";
import { ActivityChart, ClickRateChart, CountChart, SourcesView } from "@/components/analytics/charts";
import { InsightsPage, InsightsSkeleton } from "@/components/analytics/insights-page";
import { LinkRanking } from "@/components/analytics/link-ranking";
import { change, formatRate } from "@/features/analytics/metrics";
import type { RangeInput } from "@/features/analytics/range";
import Link from "next/link";
import { PILL_QUIET } from "@/components/editor/content/pill";
import { getContactInsights, getProfileAnalytics, getSourceTraffic, type ContactInsights, type ProfileAnalytics, type SourceTraffic } from "@/features/analytics/service";

type Props = PageProps<"/dashboard/profiles/[id]/analytics/[section]">;

const TITLES: Record<string, string> = { activity: "Activity", sources: "Traffic sources", links: "Most clicked", visitors: "Visitors", contacts: "Contacts" };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { section } = await params;
  return { title: Object.hasOwn(TITLES, section) ? TITLES[section] : "Insights", robots: { index: false, follow: false } };
}

export default function InsightsSectionPage(props: Props) {
  return (
    <Suspense fallback={<InsightsSkeleton />}>
      <Section {...props} />
    </Suspense>
  );
}

async function Section({ params, searchParams }: Props) {
  const { section } = await params;
  if (!Object.hasOwn(TITLES, section)) notFound();
  const page = { title: TITLES[section], path: `/${section}`, params, searchParams };
  if (section === "sources") {
    return (
      <InsightsPage {...page} read={getSourceTraffic}>
        {(data) => <Sources data={data} />}
      </InsightsPage>
    );
  }
  if (section === "contacts") {
    return (
      <InsightsPage {...page} read={getContactInsights}>
        {(data) => <Contacts data={data} />}
      </InsightsPage>
    );
  }
  const View = section === "activity" ? Activity : section === "links" ? Links : Visitors;
  return (
    <InsightsPage {...page} read={all}>
      {(data, { admin }) => (View === Visitors ? <Visitors data={data} admin={admin} /> : <View data={data} />)}
    </InsightsPage>
  );
}

/** A page has at most 100 blocks; deleted ones can add a few more. */
const all = (ownerId: string, profileId: string, input: RangeInput) => getProfileAnalytics(ownerId, profileId, input, new Date(), 200);

const empty = "rounded-3xl border border-dashed border-cl-line-strong p-6 text-sm text-cl-ink-2";

function Figure({ value, label, testId }: { value: string; label: string; testId: string }) {
  return (
    <div className="flex flex-col-reverse">
      <dt className="text-xs text-cl-ink-2">{label}</dt>
      <dd className="text-lg leading-6 font-semibold tabular-nums" data-testid={testId}>
        {value}
      </dd>
    </div>
  );
}

function Activity({ data }: { data: ProfileAnalytics }) {
  const { totals } = data;
  const visitors = totals.visitorAvailability === "approximate" || totals.visitorAvailability === "partial";
  return (
    <>
      <dl className="flex flex-wrap gap-x-8 gap-y-3">
        <Figure value={number.format(totals.views)} label="Total views" testId="stat-views" />
        <Figure value={number.format(totals.clicks)} label="Total clicks" testId="stat-clicks" />
      </dl>
      <section aria-labelledby="daily-heading" className="pt-2">
        <h2 id="daily-heading" className="sr-only">
          Views and clicks by day
        </h2>
        <ActivityChart daily={data.daily} unique={visitors} />
      </section>
      <section aria-labelledby="rate-heading" className="grid gap-5 pt-8">
        <h2 id="rate-heading" className="flex flex-col-reverse">
          <span className="text-xs font-normal text-cl-ink-2">Average click rate</span>
          <span className="text-lg leading-6 font-semibold tabular-nums" data-testid="stat-ctr">
            {formatRate(totals.ctr)}
          </span>
        </h2>
        <ClickRateChart daily={data.daily} average={totals.ctr} />
      </section>
      <details className="group grid gap-3 pt-4">
        <summary className="w-fit cursor-pointer rounded-full text-sm font-medium outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">The numbers by day</summary>
        <div className="pt-3">
          <DailyTable daily={data.daily} showVisitors={visitors} />
        </div>
      </details>
    </>
  );
}

function Sources({ data }: { data: SourceTraffic }) {
  if (data.referrers.length === 0) return <p className={empty} data-testid="referrers-empty">No views in this period, so there are no sources to show yet.</p>;
  return (
    <SourcesView
      days={data.daily.map((d) => d.day)}
      views={data.totals.views}
      rows={data.referrers.map((r, i) => ({ key: r.key ?? "", label: sourceLabel(r.key), views: r.views, values: data.lines[i]?.values, icon: <SourceIcon host={r.key} /> }))}
    />
  );
}

function Links({ data }: { data: ProfileAnalytics }) {
  if (data.topLinks.length === 0) return <p className={empty} data-testid="links-empty">No clicks in this period. Clicks on your links, images and social icons, and plays of your songs and videos, are listed here.</p>;
  return <LinkRanking links={data.topLinks} />;
}

function Contacts({ data }: { data: ContactInsights }) {
  const { contacts, previous, range } = data;
  const page = contacts.total - contacts.card;
  return (
    <>
      <section aria-labelledby="growth-heading" className="grid gap-5">
        <h2 id="growth-heading" className="flex flex-col-reverse">
          <span className="text-xs font-normal text-cl-ink-2">New contacts</span>
          <span className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-lg leading-6 font-semibold tabular-nums" data-testid="stat-contacts">
              {number.format(contacts.total)}
            </span>
            <Change value={previous && change(contacts.total, previous.contacts)} days={range.days} />
          </span>
        </h2>
        <CountChart
          days={data.contactsDaily.map((d) => d.day)}
          values={data.contactsDaily.map((d) => d.contacts)}
          name="New contacts"
          label={`New contacts by day: ${number.format(contacts.total)} in this period`}
        />
      </section>
      <section aria-labelledby="from-heading" className={`${card} gap-3`}>
        <h2 id="from-heading" className="text-base font-semibold">
          Where they signed up
        </h2>
        {contacts.total === 0 ? (
          <p className="text-sm text-cl-ink-2">No new contacts in this period. People who sign up on your page or with your business card and confirm their email show here.</p>
        ) : (
          <table className="w-full text-sm" data-testid="contacts-table">
            <caption className="sr-only">Where they signed up</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">Where</th>
                <th scope="col">New contacts</th>
              </tr>
            </thead>
            <tbody>
              {(
                [
                  ["Subscribe form on your page", page],
                  ["Business card", contacts.card],
                ] as const
              ).map(([where, n]) => (
                <tr key={where} className="border-t border-cl-line first:border-t-0">
                  <th scope="row" className="py-2 text-left font-normal">{where}</th>
                  <td className="py-2 text-right font-medium tabular-nums">{number.format(n)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <Link href={`/dashboard/profiles/${data.profile.id}/audience`} className={`${PILL_QUIET} w-fit`}>
          See all contacts
        </Link>
      </section>
    </>
  );
}

function Visitors({ data, admin }: { data: ProfileAnalytics; admin?: boolean }) {
  const { totals } = data;
  return (
    <div className="grid items-start gap-5 ed-md:grid-cols-2">
      <section aria-labelledby="devices-heading" className={`${card} gap-4`}>
        <h2 id="devices-heading" className="text-base font-semibold">
          Devices
        </h2>
        <DeviceBar devices={data.devices} />
      </section>
      <section aria-labelledby="visitors-heading" className={`${card} gap-1`}>
        <h2 id="visitors-heading" className="text-base font-semibold">
          {totals.visitorAvailability === "partial" ? "Visitors (partial)" : "Visitors (approximate)"}
        </h2>
        <p className="mt-3 text-2xl leading-7 font-semibold tabular-nums" data-testid="stat-visitors" data-availability={totals.visitorAvailability}>
          {totals.visitorAvailability === "unavailable" ? "—" : number.format(totals.visitors)}
        </p>
        <p className="text-sm text-cl-ink-2">
          {totals.visitorAvailability === "unavailable" && admin ? (
            <>
              Unavailable: this server can&apos;t tell visitors apart. Set <code>TRUST_PROXY=true</code> after the check in the deployment guide.
            </>
          ) : (
            VISITOR_NOTES[totals.visitorAvailability]
          )}
        </p>
      </section>
      <section aria-labelledby="opened-heading" className={`${card} gap-3`}>
        <h2 id="opened-heading" className="text-base font-semibold">
          How they opened your page
        </h2>
        {data.sources.length === 0 ? (
          <p className="text-sm text-cl-ink-2">No views in this period.</p>
        ) : (
          <table className="w-full text-sm" data-testid="opened-table">
            <caption className="sr-only">How they opened your page</caption>
            <thead className="sr-only">
              <tr>
                <th scope="col">With</th>
                <th scope="col">Views</th>
              </tr>
            </thead>
            <tbody>
              {data.sources.map((s) => (
                <tr key={s.key ?? ""} className="border-t border-cl-line first:border-t-0">
                  <th scope="row" className="py-2 text-left font-normal">{openedWith(s.key)}</th>
                  <td className="py-2 text-right font-medium tabular-nums">{number.format(s.views)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  );
}
