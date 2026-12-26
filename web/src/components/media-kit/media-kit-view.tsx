import { ExternalLink, Mail } from "lucide-react";
import { SocialMark } from "@/components/profile/social-mark";
import { formatRate } from "@/features/analytics/metrics";
import { asOfText, compactNumber, kitPlatformLabel, kitProfileHref, orderedPlatforms, type MediaKit } from "@/features/media-kit/kit";
import type { KitStats } from "@/features/media-kit/stats";

const number = new Intl.NumberFormat("en-US");
const DEVICE_LABELS = { mobile: "Phone", tablet: "Tablet", desktop: "Computer" } as const;
const card = "rounded-cl-lg border border-cl-line bg-cl-surface p-5 print:break-inside-avoid";

/**
 * A media kit as brands see it. The public page and the dashboard preview render this same component, so the
 * preview is exact. Social numbers are the owner's own and are labelled so; page numbers are COVALink's.
 */
export function MediaKitView({
  name,
  handle,
  pageUrl,
  avatarUrl,
  kit,
  stats,
  preview = false,
}: {
  /** In the dashboard preview the page has its own h1, so the name is a level-2 heading. */
  preview?: boolean;
  name: string;
  handle: string;
  pageUrl: string;
  avatarUrl?: string;
  kit: MediaKit;
  stats: KitStats;
}) {
  const platforms = orderedPlatforms(kit);
  const Name = preview ? "h2" : "h1";
  const tiles = [
    ["Page views", number.format(stats.views)],
    ["Clicks and plays", number.format(stats.clicks)],
    ["Click rate", formatRate(stats.ctr)],
  ] as const;
  return (
    <article className="mx-auto grid w-full max-w-3xl gap-5 text-cl-ink" data-testid="media-kit">
      <header className={`${card} grid gap-4 sm:grid-cols-[auto_minmax(0,1fr)] sm:items-center`}>
        {avatarUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- the owner's own uploaded picture
          <img src={avatarUrl} alt="" width={96} height={96} className="size-24 rounded-full object-cover" />
        ) : (
          <div aria-hidden="true" className="grid size-24 place-items-center rounded-full bg-cl-inset text-3xl font-semibold">
            {name.slice(0, 1).toUpperCase()}
          </div>
        )}
        <div className="grid min-w-0 gap-2">
          <p className="text-xs font-medium tracking-wide text-cl-ink-2 uppercase">Media kit</p>
          <Name className="text-2xl font-semibold tracking-tight break-words">{name}</Name>
          <a href={pageUrl} className="w-fit text-sm text-cl-accent underline-offset-4 hover:underline">
            {pageUrl.replace(/^https?:\/\//, "")}
          </a>
          {kit.intro && <p className="text-sm whitespace-pre-line text-cl-ink-2">{kit.intro}</p>}
          {kit.email && (
            <a
              href={`mailto:${kit.email}?subject=${encodeURIComponent(`Partnership with @${handle}`)}`}
              className="inline-flex min-h-11 w-fit items-center gap-2 rounded-full bg-cl-ink px-5 text-sm font-medium text-cl-canvas print:hidden"
            >
              <Mail aria-hidden="true" className="size-4" />
              Contact me
            </a>
          )}
          {kit.email && <p className="hidden text-sm print:block">{kit.email}</p>}
        </div>
      </header>

      {platforms.length > 0 && (
        <section aria-labelledby="kit-audience" className="grid gap-3">
          <h2 id="kit-audience" className="text-lg font-semibold">
            Audience
          </h2>
          <ul className="grid gap-3 sm:grid-cols-2">
            {platforms.map((p) => (
              <li key={p.platform} className={`${card} grid gap-3`} data-testid="kit-platform">
                <div className="flex items-center gap-2 font-medium">
                  <SocialMark platform={p.platform} className="size-7.5" />
                  {kitPlatformLabel(p.platform)}
                  {p.platform === kit.primary && <span className="rounded-full bg-cl-inset px-2 py-0.5 text-xs font-normal text-cl-ink-2">Main</span>}
                </div>
                <dl className="grid grid-cols-3 gap-2">
                  <Stat label="Followers" value={compactNumber(p.followers)} />
                  <Stat label="Avg. views" value={p.avgViews === null ? "—" : compactNumber(p.avgViews)} />
                  <Stat label="Engagement" value={p.engagement === null ? "—" : `${p.engagement}%`} />
                </dl>
                <p className="text-xs text-cl-ink-2">
                  {p.source === "profile" ? "Followers read from the linked profile" : `Self-reported by ${name}`} · As of {asOfText(p.asOf)}
                </p>
                {kitProfileHref(p) && (
                  <a href={kitProfileHref(p)!} target="_blank" rel="noopener nofollow ugc" className="inline-flex min-h-11 w-fit items-center gap-1.5 text-sm font-medium underline underline-offset-4 sm:min-h-0">
                    View on {kitPlatformLabel(p.platform)}
                    <ExternalLink aria-hidden="true" className="size-3.5 print:hidden" />
                    <span className="sr-only">(opens in a new tab)</span>
                  </a>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}

      <section aria-labelledby="kit-performance" className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="kit-performance" className="text-lg font-semibold">
            Performance
          </h2>
          <p className="text-xs text-cl-ink-2">This page, last {stats.days} days, counted by COVALink</p>
        </div>
        <dl className="grid grid-cols-3 gap-3">
          {tiles.map(([label, value]) => (
            <div key={label} className={`${card} grid gap-1`}>
              <dt className="text-xs text-cl-ink-2">{label}</dt>
              <dd className="text-2xl font-semibold tabular-nums">{value}</dd>
            </div>
          ))}
        </dl>
        {(stats.topLinks.length > 0 || stats.devices.length > 0) && (
          <div className="grid gap-3 sm:grid-cols-2">
            {stats.topLinks.length > 0 && (
              <div className={`${card} grid content-start gap-3`}>
                <h3 className="text-sm font-medium">Most popular</h3>
                <ol className="grid gap-2 text-sm">
                  {stats.topLinks.map((l, i) => (
                    <li key={i} className="flex justify-between gap-3">
                      <span className="min-w-0 truncate">{l.title}</span>
                      <span className="shrink-0 text-cl-ink-2 tabular-nums">
                        {number.format(l.count)} {l.count === 1 ? l.unit : `${l.unit}s`}
                      </span>
                    </li>
                  ))}
                </ol>
              </div>
            )}
            {stats.devices.length > 0 && (
              <div className={`${card} grid content-start gap-3`}>
                <h3 className="text-sm font-medium">Devices</h3>
                <ul className="grid gap-2 text-sm">
                  {stats.devices.map((d) => (
                    <li key={d.key} className="grid gap-1">
                      <div className="flex justify-between">
                        <span>{DEVICE_LABELS[d.key]}</span>
                        <span className="text-cl-ink-2 tabular-nums">{Math.round(d.share * 100)}%</span>
                      </div>
                      <div className="h-2 rounded-full bg-cl-inset">
                        <div className="h-2 rounded-full bg-cl-accent" style={{ width: `${Math.round(d.share * 100)}%` }} />
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </section>

      {kit.rates.length > 0 && (
        <section aria-labelledby="kit-rates" className={`${card} grid gap-3`}>
          <h2 id="kit-rates" className="text-lg font-semibold">
            Rates
          </h2>
          <dl className="grid gap-2 text-sm">
            {kit.rates.map((r, i) => (
              <div key={i} className="flex justify-between gap-4 border-b border-cl-line pb-2 last:border-0 last:pb-0">
                <dt className="min-w-0 break-words">{r.label}</dt>
                <dd className="shrink-0 font-medium">{r.price}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </article>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="grid gap-0.5">
      <dt className="text-xs text-cl-ink-2">{label}</dt>
      <dd className="text-lg font-semibold tabular-nums">{value}</dd>
    </div>
  );
}
