/**
 * Metric definitions. Pure, so the dashboard and the tests compute
 * them the same way.
 *
 * - Views: accepted view events in the interval.
 * - Clicks: accepted click events in the interval (never deduplicated).
 * - CTR: clicks ÷ views over the same interval; undefined ("—") when there
 *   are no views. It can exceed 100% (clicks aren't deduplicated, and
 *   visitors without JavaScript can click without a view).
 * - Approximate visitors: for each UTC day, the number of distinct non-null
 *   visitor hashes among that day's views; summed over the days. A visitor
 *   seen on two days counts twice (salts rotate daily).
 * - Clicking visitors: the same, among each day's clicks.
 */

export function clickThroughRate(clicks: number, views: number): number | null {
  return views === 0 ? null : clicks / views;
}

export function formatRate(rate: number | null): string {
  return rate === null ? "—" : `${(rate * 100).toFixed(1)}%`;
}

/**
 * How trustworthy the visitor count is for a period:
 * - `none`: no views at all;
 * - `approximate`: every view had a visitor hash;
 * - `partial`: some views had no hash (no trusted client address), so the count is a lower bound;
 * - `unavailable`: no view had a hash; no visitor count can be given.
 */
export type VisitorAvailability = "none" | "approximate" | "partial" | "unavailable";

export function visitorAvailability(views: number, viewsWithoutHash: number): VisitorAvailability {
  if (views === 0) return "none";
  if (viewsWithoutHash === 0) return "approximate";
  return viewsWithoutHash >= views ? "unavailable" : "partial";
}

export interface DailyRow {
  day: string;
  views: number;
  clicks: number;
  visitors: number;
  viewsWithoutHash: number;
  /** Distinct visitor hashes among the day's clicks. */
  clickers: number;
}

/** One row per day of `days` (zeros where nothing happened), in order. */
export function fillDaily(days: string[], rows: DailyRow[]): DailyRow[] {
  const byDay = new Map(rows.map((r) => [r.day, r]));
  return days.map((day) => byDay.get(day) ?? { day, views: 0, clicks: 0, visitors: 0, viewsWithoutHash: 0, clickers: 0 });
}

/** How much `now` is above or below `before`, in percent; null when there is nothing to compare with. */
export function change(now: number, before: number | null): number | null {
  return before === null || before === 0 ? null : Math.round(((now - before) / before) * 100);
}

/** Most points a chart draws; longer ranges are drawn by week. */
export const MAX_POINTS = 92;

/** Groups the indexes of `days` into chart points: one per day, or weeks counted back from the last day. */
export function chartPoints(days: string[]): { from: string; to: string; indexes: number[] }[] {
  const size = days.length > MAX_POINTS ? 7 : 1;
  const first = days.length % size || size;
  const points: { from: string; to: string; indexes: number[] }[] = [];
  for (let start = 0, end = first; start < days.length; start = end, end += size) {
    const indexes = Array.from({ length: end - start }, (_, i) => start + i);
    points.push({ from: days[start], to: days[end - 1], indexes });
  }
  return points;
}

/** Clean axis steps from 0 to at least `max`: 1, 2, 5, 10, 20, … */
export function axis(max: number, steps = 4): { top: number; ticks: number[] } {
  const raw = Math.max(max, 1) / steps;
  const power = 10 ** Math.floor(Math.log10(raw));
  const step = Math.max(1, [1, 2, 5, 10].map((m) => m * power).find((s) => s >= raw)!);
  const top = step * Math.ceil(Math.max(max, 1) / step);
  return { top, ticks: Array.from({ length: top / step + 1 }, (_, i) => i * step) };
}

export interface Totals {
  views: number;
  clicks: number;
  ctr: number | null;
  visitors: number;
  viewsWithoutHash: number;
  visitorAvailability: VisitorAvailability;
}

export function totals(daily: DailyRow[]): Totals {
  const sum = (k: Exclude<keyof DailyRow, "day">) => daily.reduce((n, r) => n + r[k], 0);
  const views = sum("views");
  const clicks = sum("clicks");
  const viewsWithoutHash = sum("viewsWithoutHash");
  return {
    views,
    clicks,
    ctr: clickThroughRate(clicks, views),
    visitors: sum("visitors"),
    viewsWithoutHash,
    visitorAvailability: visitorAvailability(views, viewsWithoutHash),
  };
}
