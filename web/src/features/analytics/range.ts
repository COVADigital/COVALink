/**
 * Dashboard date ranges. All days are UTC calendar days written
 * `YYYY-MM-DD`. A range covers `from` through `to` inclusive, queried as the
 * half-open instant interval [from 00:00Z, (to + 1 day) 00:00Z).
 *
 * - Preset N (7, 28, 90, 365): today and the N − 1 days before it, capped at the
 *   retention period. `all`: every day still kept (the retention period, at
 *   most MAX_RANGE_DAYS).
 * - Custom: explicit `from`/`to`, not in the future, at most
 *   min(retentionDays, MAX_RANGE_DAYS) days long, and starting no earlier
 *   than the oldest retained day (today − (retentionDays − 1)).
 */

export const PRESET_DAYS = [7, 28, 90, 365] as const;
export type PresetDays = (typeof PRESET_DAYS)[number];
/** Every day still kept. */
export const ALL_KEPT = "all";
export type Preset = PresetDays | typeof ALL_KEPT;
export const DEFAULT_PRESET: PresetDays = 7;
/** Longest range one dashboard view renders (daily table and chart size). */
export const MAX_RANGE_DAYS = 400;

const DAY_MS = 86_400_000;
const DATE = /^\d{4}-\d{2}-\d{2}$/;

export interface AnalyticsRange {
  from: string;
  to: string;
  days: number;
  /** Inclusive start instant. */
  start: Date;
  /** Exclusive end instant. */
  end: Date;
  preset: Preset | null;
  /** True when the retention period shortened the requested range. */
  capped: boolean;
}

export type RangeResult = { ok: true; range: AnalyticsRange } | { ok: false; error: string; range: AnalyticsRange };

export interface RangeInput {
  range?: string;
  from?: string;
  to?: string;
}

/** Parses a strict UTC calendar date; `2026-02-30` and other non-dates are refused. */
export function parseDay(value: string | undefined): Date | null {
  if (!value || !DATE.test(value)) return null;
  const d = new Date(`${value}T00:00:00.000Z`);
  return Number.isNaN(d.getTime()) || formatDay(d) !== value ? null : d;
}

export const formatDay = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (d: Date, n: number) => new Date(d.getTime() + n * DAY_MS);
export const utcToday = (now: Date) => parseDay(formatDay(now))!;

function build(fromDay: Date, toDay: Date, preset: Preset | null, capped: boolean): AnalyticsRange {
  return {
    from: formatDay(fromDay),
    to: formatDay(toDay),
    days: Math.round((toDay.getTime() - fromDay.getTime()) / DAY_MS) + 1,
    start: fromDay,
    end: addDays(toDay, 1),
    preset,
    capped,
  };
}

export function presetRange(preset: Preset, { now, retentionDays }: { now: Date; retentionDays: number }): AnalyticsRange {
  const today = utcToday(now);
  const wanted = preset === ALL_KEPT ? retentionDays : preset;
  const days = Math.min(wanted, retentionDays, MAX_RANGE_DAYS);
  // Only the retention period shortens a preset: MAX_RANGE_DAYS is above 365.
  return build(addDays(today, -(days - 1)), today, preset, retentionDays < wanted);
}

export function resolveRange(input: RangeInput, ctx: { now: Date; retentionDays: number }): RangeResult {
  const fallback = presetRange(DEFAULT_PRESET, ctx);
  if (input.from === undefined && input.to === undefined) {
    if (input.range === undefined) return { ok: true, range: fallback };
    const preset = input.range === ALL_KEPT ? ALL_KEPT : PRESET_DAYS.find((p) => String(p) === input.range);
    return preset ? { ok: true, range: presetRange(preset, ctx) } : { ok: false, error: "Choose 7, 28, 90 or 365 days, all kept days, or your own dates.", range: fallback };
  }
  const from = parseDay(input.from);
  const to = parseDay(input.to);
  if (!from || !to) return { ok: false, error: "Enter both dates as YYYY-MM-DD.", range: fallback };
  const today = utcToday(ctx.now);
  const oldest = addDays(today, -(ctx.retentionDays - 1));
  const maxDays = Math.min(ctx.retentionDays, MAX_RANGE_DAYS);
  if (from > to) return { ok: false, error: "The start date must be on or before the end date.", range: fallback };
  if (to > today) return { ok: false, error: "The end date can't be in the future (dates are UTC).", range: fallback };
  if (from < oldest) {
    return { ok: false, error: `Analytics are kept for ${ctx.retentionDays} days; the earliest available day is ${formatDay(oldest)}.`, range: fallback };
  }
  const range = build(from, to, null, false);
  if (range.days > maxDays) return { ok: false, error: `Choose at most ${maxDays} days.`, range: fallback };
  return { ok: true, range };
}

/** The same number of days just before the range, or null when some of them are no longer kept. */
export function previousRange(range: AnalyticsRange, { now, retentionDays }: { now: Date; retentionDays: number }): { start: Date; end: Date } | null {
  const start = addDays(range.start, -range.days);
  return start < addDays(utcToday(now), -(retentionDays - 1)) ? null : { start, end: range.start };
}

/** The range as an address, so every analytics page shows the same period. */
export const rangeQuery = (range: AnalyticsRange) => (range.preset ? `?range=${range.preset}` : `?from=${range.from}&to=${range.to}`);

/** "Last 7 days", "All kept", or the dates: "Nov 6 – Nov 12, 2026". */
export function rangeLabel(range: AnalyticsRange): string {
  // One page shows at most MAX_RANGE_DAYS, so a longer retention period isn't all there.
  if (range.preset === ALL_KEPT) return range.days >= MAX_RANGE_DAYS ? `Last ${range.days} days` : "All kept";
  if (range.preset) return range.days === 1 ? "Today" : `Last ${range.days} days`;
  const day = (d: Date, year: boolean) => d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: year ? "numeric" : undefined, timeZone: "UTC" });
  const to = addDays(range.end, -1);
  return range.days === 1 ? day(to, true) : `${day(range.start, range.start.getUTCFullYear() !== to.getUTCFullYear())} – ${day(to, true)}`;
}

/** Every day of the range, in order. */
export function rangeDays(range: AnalyticsRange): string[] {
  return Array.from({ length: range.days }, (_, i) => formatDay(addDays(range.start, i)));
}
