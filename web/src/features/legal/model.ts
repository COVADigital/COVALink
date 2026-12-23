import { z } from "zod";

/** The site pages the administrator writes, and the shape stored for each. Pure and client-safe. */

export const LEGAL_PAGES = ["privacy", "cookies", "terms", "rules", "contact"] as const;
export type LegalPage = (typeof LEGAL_PAGES)[number];

export const LEGAL_TITLES: Record<LegalPage, string> = {
  privacy: "Privacy",
  cookies: "Cookies",
  terms: "Terms",
  rules: "Community rules",
  contact: "Contact",
};

export const MAX_LEGAL_BODY = 20_000;

export const isLegalPage = (value: unknown): value is LegalPage => typeof value === "string" && (LEGAL_PAGES as readonly string[]).includes(value);

export const legalKey = (page: LegalPage) => `legal.${page}` as const;
/** The page a `system_settings` key stores, or null for any other key. */
export const legalPageOfKey = (key: string): LegalPage | null => (key.startsWith("legal.") && isLegalPage(key.slice(6)) ? (key.slice(6) as LegalPage) : null);

// Postgres can't store NUL or lone surrogates in jsonb.
const UNSTORABLE = /\u0000|[\ud800-\udbff](?![\udc00-\udfff])|(?<![\ud800-\udbff])[\udc00-\udfff]/;

/** `null`: never edited, so not published. */
export const legalValueSchema = z
  .object({
    body: z.string().max(MAX_LEGAL_BODY).refine((v) => !UNSTORABLE.test(v), "The text has characters that can't be stored"),
    published: z.boolean(),
    updatedAt: z.iso.datetime(),
  })
  .strict()
  .nullable();
export type LegalValue = z.output<typeof legalValueSchema>;

/** What the audit log keeps of a page: its state and size, not the text. */
export function legalSummary(value: unknown): { published: boolean; length: number } | null {
  const parsed = legalValueSchema.safeParse(value);
  return parsed.success && parsed.data ? { published: parsed.data.published, length: parsed.data.body.length } : null;
}
