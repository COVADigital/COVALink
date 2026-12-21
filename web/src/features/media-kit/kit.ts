import { z } from "zod";
import { hasControlChars, hasControlCharsExceptLf } from "@/features/blocks/contact-points";
import { getSocialPlatform, socialDestination } from "@/features/blocks/social-platforms";

/**
 * A profile's media kit: the owner's own numbers for each social platform (typed in, labelled self-reported, each with
 * the day it was true), an intro, optional rates and a contact address, shown with the profile's COVALink stats for a
 * chosen period. Each platform may link to the owner's profile there, so brands can check, and its followers may be
 * filled from that public profile ("Fill from profile", server side); a number filled that way and left alone is
 * labelled as such, anything typed or edited is self-reported. Isomorphic.
 */

/** The platforms a kit can list, in the order the setup offers them. */
export const KIT_PLATFORMS = ["instagram", "tiktok", "youtube", "x", "threads", "bluesky", "facebook", "twitch", "linkedin", "pinterest", "snapchat", "spotify", "soundcloud"] as const;
export type KitPlatform = (typeof KIT_PLATFORMS)[number];
export const kitPlatformLabel = (id: KitPlatform) => getSocialPlatform(id)?.label ?? id;

export const KIT_PERIODS = [28, 90, 365] as const;
export const MAX_PLATFORMS = KIT_PLATFORMS.length;
export const MAX_RATES = 6;

const plain = (max: number) =>
  z
    .string()
    .refine((v) => !hasControlChars(v), "Remove line breaks, tabs and other control characters")
    .trim()
    .max(max, `Use at most ${max} characters`);

const count = (label: string) =>
  z.number(`Enter the number of ${label}`).int("Enter a whole number").min(0, "Enter 0 or more").max(9_999_999_999, "Use at most 10 digits");

/** No later than today where the day starts first (UTC+14), and from 2000 on. */
const asOf = z.iso
  .date("Choose a date")
  .refine((d) => d >= "2000-01-01", "Choose a date from 2000 on")
  .refine((d) => d <= new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10), "Choose today or an earlier date");

export const kitPlatformSchema = z
  .object({
    platform: z.enum(KIT_PLATFORMS, "Pick a platform"),
    followers: count("followers"),
    avgViews: count("views").nullable().default(null),
    /** Percent, one decimal. */
    engagement: z.number("Enter a percentage").min(0, "Enter 0 or more").max(100, "Enter at most 100").multipleOf(0.1, "Use at most one decimal").nullable().default(null),
    asOf,
    /** The owner's profile on the platform; "" for none. */
    url: z.string().trim().max(2048, "Use at most 2048 characters").default(""),
    /** Where `followers` came from: typed in, or read from `url`'s public profile and not changed since. */
    source: z.enum(["typed", "profile"]).default("typed"),
    /** The server's signature on a number it read; saving turns "profile" into "typed" without a matching one. */
    proof: z.string().max(64).default(""),
  })
  .strict()
  .refine((p) => p.url === "" || socialDestination(p.platform, p.url) !== null, {
    message: "Enter your profile's https address on this platform",
    path: ["url"],
  })
  .refine((p) => p.source === "typed" || p.url !== "", { message: "Add the profile link the number came from", path: ["url"] });

/** The profile link as a safe https address for the kit's "View profile", or null. */
export const kitProfileHref = (p: { platform: KitPlatform; url: string }) => (p.url ? (socialDestination(p.platform, p.url)?.href ?? null) : null);

/** Platforms whose public profile "Fill from profile" can read (see profile-count.ts). */
export const FILLABLE_PLATFORMS: readonly KitPlatform[] = ["instagram", "facebook", "threads", "tiktok", "bluesky"];

export const kitRateSchema = z
  .object({ label: plain(60).min(1, "Name what the rate is for"), price: plain(30).min(1, "Add a price, such as $250 or From $500") })
  .strict();

export const mediaKitSchema = z
  .object({
    /** The setup steps are done; until then the dashboard shows the intro and setup. */
    ready: z.boolean().default(false),
    /** Public at /{handle}/media-kit. Off by default. */
    shared: z.boolean().default(false),
    intro: z
      .string()
      .refine((v) => !hasControlCharsExceptLf(v), "Remove tabs and other control characters")
      .trim()
      .max(500, "Use at most 500 characters")
      .default(""),
    platforms: z
      .array(kitPlatformSchema)
      .max(MAX_PLATFORMS)
      .refine((ps) => new Set(ps.map((p) => p.platform)).size === ps.length, "List each platform once")
      .default([]),
    /** Shown first; must be one of `platforms`. */
    primary: z.enum(KIT_PLATFORMS).nullable().default(null),
    rates: z.array(kitRateSchema).max(MAX_RATES, `Add at most ${MAX_RATES} rates`).default([]),
    /** A Contact button opens an email to it. Empty: no button. */
    email: z.union([z.literal(""), z.email("Enter an email address such as you@example.com").max(254)]).default(""),
    periodDays: z.union(KIT_PERIODS.map((d) => z.literal(d)) as [z.ZodLiteral<28>, z.ZodLiteral<90>, z.ZodLiteral<365>]).default(28),
  })
  .strict()
  .refine((k) => k.primary === null || k.platforms.some((p) => p.platform === k.primary), { message: "Choose one of your listed platforms", path: ["primary"] });

export type MediaKit = z.output<typeof mediaKitSchema>;
export type KitPlatformNumbers = MediaKit["platforms"][number];

export const EMPTY_KIT: MediaKit = { ready: false, shared: false, intro: "", platforms: [], primary: null, rates: [], email: "", periodDays: 28 };

/** The saved kit, or the empty one when nothing (or nothing readable) is stored. */
export function readMediaKit(stored: unknown): MediaKit {
  const parsed = mediaKitSchema.safeParse(stored);
  return parsed.success ? parsed.data : EMPTY_KIT;
}

/** The platforms, primary first. */
export const orderedPlatforms = (kit: MediaKit) => [...kit.platforms].sort((a, b) => Number(b.platform === kit.primary) - Number(a.platform === kit.primary));

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
export const compactNumber = (n: number) => compact.format(n);
const month = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });
export const asOfText = (day: string) => month.format(new Date(day));
