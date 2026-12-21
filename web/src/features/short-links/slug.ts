import { z } from "zod";
import { parseLinkUrl } from "@/lib/validation/url";

/**
 * Short-link endings ("slugs") and the owner's input. Isomorphic: the dashboard form and the server use the same
 * rules. A slug is 1–40 lowercase letters, digits and inner hyphens, so it never contains a dot or slash and can't
 * collide with a file such as `/favicon.ico` on the short domain.
 */

export const SLUG_PATTERN = /^[a-z0-9]([a-z0-9-]{0,38}[a-z0-9])?$/;
export const MAX_LABEL = 60;
/** Generated slugs: 7 characters from an alphabet without look-alikes (no 0/o, 1/l/i). */
const ALPHABET = "23456789abcdefghjkmnpqrstuvwxyz";
export const RANDOM_SLUG_LENGTH = 7;

/** Lowercases and trims what the owner typed; spaces become hyphens. Validation is `SLUG_PATTERN`. */
export const normalizeSlug = (raw: string) => raw.trim().toLowerCase().replace(/\s+/g, "-");

export function randomSlug(random: (n: number) => Uint8Array = (n) => crypto.getRandomValues(new Uint8Array(n))): string {
  // 31 symbols: bytes from the uneven top of the range are skipped, so every symbol is equally likely.
  let out = "";
  while (out.length < RANDOM_SLUG_LENGTH) {
    for (const b of random(RANDOM_SLUG_LENGTH * 2)) {
      if (b < 248 && out.length < RANDOM_SLUG_LENGTH) out += ALPHABET[b % ALPHABET.length];
    }
  }
  return out;
}

const destination = z
  .string()
  .trim()
  .min(1, "Enter the address to shorten")
  .transform((v, ctx) => {
    const url = parseLinkUrl(v);
    if (url) return url.toString();
    ctx.addIssue({ code: "custom", message: "Enter a full web address, such as https://example.com/page" });
    return z.NEVER;
  });

const label = z
  .string()
  .refine((v) => !/[\x00-\x1f\x7f]/.test(v), "Remove line breaks, tabs and other control characters")
  .trim()
  .max(MAX_LABEL, `Use at most ${MAX_LABEL} characters`);

/** A new short link. An empty `slug` asks the server to pick one. */
export const shortLinkCreateSchema = z
  .object({
    url: destination,
    slug: z
      .string()
      .transform(normalizeSlug)
      .refine((v) => v === "" || SLUG_PATTERN.test(v), "Use 1 to 40 lowercase letters, numbers and hyphens, not starting or ending with a hyphen"),
    label: label.default(""),
  })
  .strict();

/** A change to an existing link: its destination and label. The slug never changes, so shared copies keep working. */
export const shortLinkUpdateSchema = z.object({ url: destination, label: label.default("") }).strict();

export type ShortLinkCreate = z.output<typeof shortLinkCreateSchema>;
export type ShortLinkUpdate = z.output<typeof shortLinkUpdateSchema>;
