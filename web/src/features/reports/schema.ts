import { z } from "zod";
import { hasControlChars, hasControlCharsExceptLf } from "@/features/blocks/contact-points";

/** What a visitor may report about a page. Pure and client-safe: the form and the server share it. */

export const REPORT_CATEGORIES = [
  { slug: "scam", label: "Scam, spam or fake account" },
  { slug: "bullying", label: "Bullying or harassment" },
  { slug: "restricted", label: "Selling restricted items" },
  { slug: "adult", label: "Adult or sexual content" },
  { slug: "false_info", label: "False information" },
  { slug: "self_harm", label: "Self-harm or child safety" },
  { slug: "hate", label: "Hate or violent content" },
  { slug: "intimate_image", label: "Intimate image shared without consent" },
  { slug: "copyright", label: "Copyright or trademark" },
  { slug: "other", label: "Something else" },
] as const;
export type ReportCategory = (typeof REPORT_CATEGORIES)[number]["slug"];
export const REPORT_CATEGORY_SLUGS = REPORT_CATEGORIES.map((c) => c.slug) as [ReportCategory, ...ReportCategory[]];
export const reportCategoryLabel = (slug: string) => REPORT_CATEGORIES.find((c) => c.slug === slug)?.label ?? "Unknown";

export const REPORT_STATUSES = ["open", "dismissed", "actioned"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];
export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = { open: "Open", dismissed: "Dismissed", actioned: "Acted on" };

/** The queue's keyset cursor: the last row's exact UTC timestamp (microseconds) and id. */
export const REPORT_CURSOR = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{6}Z)_([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/;

export const MAX_REPORT_DETAILS = 2000;
export const MAX_REPORT_RIGHTS_FIELD = 200;

const line = z.string().max(400).trim().refine((v) => !hasControlChars(v), "No control characters").pipe(z.string().max(MAX_REPORT_RIGHTS_FIELD));
const optionalLine = line.optional().transform((v) => v || undefined);

/**
 * The body of `POST /api/report`: `p` is the page's id; `email` is optional ("" counts as none); `rightsHolder` and
 * `work` are required for a copyright or trademark report and dropped for any other; `hp` is the honeypot field,
 * which the form leaves empty.
 */
export const reportInputSchema = z
  .object({
    p: z.uuid(),
    category: z.enum(REPORT_CATEGORY_SLUGS),
    details: z
      .string()
      .max(MAX_REPORT_DETAILS * 3)
      .transform((v) => v.replace(/\r\n?/g, "\n").trim())
      .pipe(z.string().min(1, "Describe what you saw").max(MAX_REPORT_DETAILS).refine((v) => !hasControlCharsExceptLf(v), "No control characters")),
    email: z
      .union([z.literal(""), z.string().max(320).trim().toLowerCase().pipe(z.email().max(254))])
      .optional()
      .transform((v) => v || undefined),
    rightsHolder: optionalLine,
    work: optionalLine,
    hp: z.string().max(200).optional(),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.category !== "copyright") return;
    for (const key of ["rightsHolder", "work"] as const) if (!v[key]) ctx.addIssue({ code: "custom", path: [key], message: "Required for a copyright or trademark report" });
  })
  .transform((v) => (v.category === "copyright" ? v : { ...v, rightsHolder: undefined, work: undefined }));

export type ReportInput = z.output<typeof reportInputSchema>;
