import type { BreakdownRow } from "./service";

/** The week in one sentence: the largest group of views by where they came from. `rows` are the referring sites, biggest first. */
export function trafficHeadline(rows: BreakdownRow[], views: number): string | null {
  const top = rows[0];
  if (!top || views === 0) return null;
  const share = `${Math.round((top.views / views) * 100)}% of your views`;
  return top.key === null ? `${share} came straight to your page, or didn't say from where.` : `${share} came from ${top.key}.`;
}
