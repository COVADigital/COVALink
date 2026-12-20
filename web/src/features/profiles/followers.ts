import { z } from "zod";

/** The follower total an owner types in, with the day it was true. Nothing checks it. Isomorphic. */
export const followersSchema = z.strictObject({
  count: z.number().int("Enter a whole number").min(1, "Enter a whole number above 0").max(9_999_999_999, "Use at most 10 digits"),
  asOf: z.iso.date("Choose a date").refine((d) => d >= "2000-01-01", "Choose a date from 2000 on"),
});
export type Followers = z.output<typeof followersSchema>;

/** Written values also can't lie in the future: no later than today where the day starts first (UTC+14). */
export const followersInputSchema = followersSchema.refine(({ asOf }) => asOf <= new Date(Date.now() + 14 * 3_600_000).toISOString().slice(0, 10), {
  path: ["asOf"],
  message: "Choose today or an earlier date",
});

const compact = new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: 1 });
const month = new Intl.DateTimeFormat("en", { month: "short", year: "numeric", timeZone: "UTC" });

/** "12.5K followers · Dec 2026". */
export const followersText = ({ count, asOf }: Followers) => `${compact.format(count)} ${count === 1 ? "follower" : "followers"} · ${month.format(new Date(asOf))}`;
