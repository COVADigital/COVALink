import { Globe, Link2 } from "lucide-react";
import { LINK_ICON_COMPONENTS } from "@/components/profile/link-icons";
import { SocialMark } from "@/components/profile/social-mark";
import type { DailyRow, VisitorAvailability } from "@/features/analytics/metrics";
import type { BreakdownRow, LinkStat } from "@/features/analytics/service";
import { RULE_PLATFORMS, type LinkIcon } from "@/features/blocks/link-options";
import { getSocialPlatform, hostMatches } from "@/features/blocks/social-platforms";
import { stillUrl } from "@/features/media/layout.mjs";
import { isMediaUrl } from "@/lib/validation/media";

/** Pieces shared by the analytics pages, usable in server and client components. */

export const card = "grid min-w-0 content-start rounded-3xl border border-cl-line bg-cl-surface p-5";
export const number = new Intl.NumberFormat("en-US");

export const VISITOR_NOTES: Record<VisitorAvailability, string> = {
  none: "No views in this period.",
  approximate: "Approximate: the different visitors of each day (UTC), added up.",
  partial: "Partial: some views had no trusted visitor address, so this undercounts.",
  unavailable: "Unavailable: this site can't tell visitors apart yet. Ask your administrator to set it up.",
};

/** How a number moved since the period before. Nothing when there is nothing to compare with. */
export function Change({ value, days }: { value: number | null; days: number }) {
  if (value === null) return null;
  const before = days === 1 ? "the day before" : `the ${days} days before`;
  return (
    <span className={`text-sm font-medium whitespace-nowrap ${value > 0 ? "text-cl-ok" : value < 0 ? "text-cl-danger" : "text-cl-ink-2"}`}>
      <span aria-hidden="true">
        {number.format(Math.abs(value))}%{value > 0 ? " ↑" : value < 0 ? " ↓" : ""}
      </span>
      <span className="sr-only">{value === 0 ? `, the same as ${before}` : `, ${number.format(Math.abs(value))}% ${value > 0 ? "more" : "less"} than ${before}`}</span>
    </span>
  );
}

export const sourceLabel = (host: string | null) => host ?? "Direct or unknown";

/** A known platform's logo, or a globe. */
export function SourceIcon({ host }: { host: string | null }) {
  const platform = host && Object.entries(RULE_PLATFORMS).find(([, p]) => hostMatches(host, p.hosts))?.[0];
  return (
    <span className="grid size-5 shrink-0 place-items-center rounded-full bg-cl-inset text-[0.5625rem] font-semibold" aria-hidden="true">
      {platform && getSocialPlatform(platform) ? <SocialMark platform={platform} className="size-3" /> : <Globe className="size-3.5" />}
    </span>
  );
}

export const linkLabel = (l: LinkStat) => (l.title === null ? "Deleted link" : l.hidden ? `${l.title} (hidden)` : l.title);

/** A link's own picture or icon. */
export function LinkTile({ link, className = "size-6 rounded-md" }: { link: LinkStat; className?: string }) {
  const Icon = LINK_ICON_COMPONENTS[link.icon as LinkIcon] ?? Link2;
  return (
    <span className={`grid shrink-0 place-items-center overflow-hidden bg-cl-inset ${className}`} aria-hidden="true">
      {isMediaUrl(link.thumbnail) ? (
        // eslint-disable-next-line @next/next/no-img-element -- same-origin uploaded media, already resized
        <img src={stillUrl(link.thumbnail)} alt="" loading="lazy" decoding="async" className="size-full object-cover" />
      ) : (
        <Icon className="size-1/2" />
      )}
    </span>
  );
}

const DEVICE_LABELS: Record<string, string> = { mobile: "Phone", tablet: "Tablet", desktop: "Computer", unknown: "Unknown" };
const DEVICE_COLORS: Record<string, string> = { mobile: "var(--cl-viz-1)", desktop: "var(--cl-viz-2)", tablet: "var(--cl-viz-3)", unknown: "var(--cl-line-strong)" };

/** One bar split by device, with the shares written out beside their colors. */
export function DeviceBar({ devices }: { devices: BreakdownRow[] }) {
  const rows = devices.map((d) => ({ key: d.key ?? "unknown", views: d.views })).sort((a, b) => b.views - a.views);
  const total = rows.reduce((n, r) => n + r.views, 0);
  if (total === 0) return <p className="text-sm text-cl-ink-2">No views in this period.</p>;
  return (
    <div className="grid gap-3">
      <div className="flex h-10 gap-0.5 overflow-hidden rounded-lg" aria-hidden="true">
        {rows.map((r) => (
          <span key={r.key} style={{ flexGrow: r.views, background: DEVICE_COLORS[r.key] }} />
        ))}
      </div>
      <table className="w-full text-sm" data-testid="devices-table">
        <caption className="sr-only">Devices</caption>
        <thead className="sr-only">
          <tr>
            <th scope="col">Device</th>
            <th scope="col">Share</th>
            <th scope="col">Views</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.key}>
              <th scope="row" className="py-0.5 text-left font-normal">
                <span className="flex items-center gap-2">
                  <span className="size-2 shrink-0 rounded-full" style={{ background: DEVICE_COLORS[r.key] }} aria-hidden="true" />
                  {DEVICE_LABELS[r.key]}
                </span>
              </th>
              <td className="w-14 py-0.5 text-right font-medium tabular-nums">{Math.round((r.views / total) * 100)}%</td>
              <td className="w-14 py-0.5 text-right text-cl-ink-2 tabular-nums">{number.format(r.views)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export const topDevice = (devices: BreakdownRow[]) => {
  const top = devices.reduce<BreakdownRow | null>((best, d) => (d.key !== "unknown" && d.views > (best?.views ?? 0) ? d : best), null);
  return top && { label: DEVICE_LABELS[top.key!].toLowerCase(), views: top.views };
};

/** How people opened the page: the codes and links that name themselves. */
export const openedWith = (key: string | null) => (key === "qr" ? "QR code" : key === "card" ? "Business card" : (key ?? "A link, or the address typed in"));

export function DailyTable({ daily, showVisitors }: { daily: DailyRow[]; showVisitors: boolean }) {
  const cell = "px-3 py-2 text-right tabular-nums";
  return (
    <div role="region" aria-labelledby="daily-table-caption" tabIndex={0} className="max-h-72 overflow-auto rounded-2xl border border-cl-line bg-cl-surface outline-none focus-visible:ring-2 focus-visible:ring-cl-accent">
      <table className="w-full text-sm" data-testid="daily-table">
        <caption id="daily-table-caption" className="sr-only">
          Views, clicks{showVisitors ? " and approximate visitors" : ""} per UTC day
        </caption>
        <thead className="sticky top-0 bg-cl-inset text-left">
          <tr>
            <th scope="col" className="px-3 py-2 font-medium">Day (UTC)</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Views</th>
            <th scope="col" className="px-3 py-2 text-right font-medium">Clicks</th>
            {showVisitors && <th scope="col" className="px-3 py-2 text-right font-medium">Visitors</th>}
          </tr>
        </thead>
        <tbody>
          {[...daily].reverse().map((d) => (
            <tr key={d.day} className="border-t border-cl-line">
              <th scope="row" className="px-3 py-2 text-left font-normal tabular-nums">{d.day}</th>
              <td className={cell}>{number.format(d.views)}</td>
              <td className={cell}>{number.format(d.clicks)}</td>
              {showVisitors && <td className={cell}>{number.format(d.visitors)}</td>}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
