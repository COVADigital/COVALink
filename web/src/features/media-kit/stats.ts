import "server-only";
import { cacheLife } from "next/cache";
import { getProfileAnalytics } from "@/features/analytics/service";
import type { Device } from "@/features/analytics/classify";

/** The COVALink numbers a media kit shows, for the last `days` days. */
export interface KitStats {
  days: number;
  views: number;
  clicks: number;
  /** Clicks per view, 0–1; null without views. */
  ctr: number | null;
  /** Up to three visible links by clicks. */
  topLinks: { title: string; clicks: number }[];
  /** Share of views per known device, 0–1. */
  devices: { key: Exclude<Device, "unknown">; share: number }[];
}

/** For the owner's dashboard: fresh. Throws NOT_FOUND for another owner's profile. */
export async function kitStats(ownerId: string, profileId: string, days: number): Promise<KitStats> {
  const a = await getProfileAnalytics(ownerId, profileId, { range: String(days) }, new Date(), 10);
  const known = a.devices.filter((d): d is { key: Exclude<Device, "unknown">; views: number } => d.key !== "unknown");
  const seen = known.reduce((n, d) => n + d.views, 0);
  return {
    days: a.range.days,
    views: a.totals.views,
    clicks: a.totals.clicks,
    ctr: a.totals.ctr,
    topLinks: a.topLinks
      .filter((l) => l.title && !l.hidden)
      .slice(0, 3)
      .map((l) => ({ title: l.title!, clicks: l.clicks })),
    devices: seen ? known.map((d) => ({ key: d.key, share: d.views / seen })) : [],
  };
}

/**
 * For the public kit: cached for an hour per profile and period, so visitors can't make the server recount the
 * profile's events on every request.
 */
export async function publicKitStats(ownerId: string, profileId: string, days: number): Promise<KitStats> {
  "use cache";
  cacheLife("hours");
  return kitStats(ownerId, profileId, days);
}
