import "server-only";
import { cacheLife, cacheTag } from "next/cache";
import { getProfileAnalytics } from "@/features/analytics/service";
import type { Device } from "@/features/analytics/classify";
import type { BlockType } from "@/features/blocks/definitions";
import { publicTags } from "@/features/profiles/cache";

const KIT_TYPES: readonly (BlockType | null)[] = ["link", "presave", "social", "image", "product", "video", "music"];

/** The COVALink numbers a media kit shows, for the last `days` days. */
export interface KitStats {
  days: number;
  views: number;
  clicks: number;
  /** Clicks per view, 0–1; null without views. */
  ctr: number | null;
  /** Up to three items on the page now, by clicks or, for a song or video, plays. */
  topLinks: { title: string; count: number; unit: "click" | "play" }[];
  /** Share of views per known device, 0–1. */
  devices: { key: Exclude<Device, "unknown">; share: number }[];
}

/** For the owner's dashboard: fresh. Throws NOT_FOUND for another owner's profile. */
export async function kitStats(ownerId: string, profileId: string, days: number): Promise<KitStats> {
  // Enough rows for every block on a page: the kinds a kit lists are picked first, then the three most used.
  const a = await getProfileAnalytics(ownerId, profileId, { range: String(days) }, new Date(), 200);
  const known = a.devices.filter((d): d is { key: Exclude<Device, "unknown">; views: number } => d.key !== "unknown");
  const seen = known.reduce((n, d) => n + d.views, 0);
  return {
    days: a.range.days,
    views: a.totals.views,
    clicks: a.totals.clicks,
    ctr: a.totals.ctr,
    topLinks: a.topLinks
      .filter((l) => l.title && !l.hidden && KIT_TYPES.includes(l.type))
      // Opening a player's share menu isn't a play.
      // A locked block is named by its face, never by anything it keeps back.
      .map((l) => (l.type === "video" || l.type === "music" ? { title: l.face ?? l.title!, count: l.clicks - l.shares, unit: "play" as const } : { title: l.face ?? l.title!, count: l.clicks, unit: "click" as const }))
      .filter((l) => l.count > 0)
      .sort((x, y) => y.count - x.count)
      .slice(0, 3),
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
  // Recounted on publish, so a newly locked block's name doesn't linger.
  cacheTag(publicTags.profile(profileId));
  return kitStats(ownerId, profileId, days);
}
