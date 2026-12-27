import { z } from "zod";
import { parseLinkUrl } from "@/lib/validation/url";
import { isMediaUrl } from "@/lib/validation/media";

/**
 * The optional parts of a link (v3): how it looks, when and to whom it shows,
 * and what a visitor must do first. Every option is a string field, so editor
 * forms and unfinished drafts hold them like any other text; only the rules
 * are a list. Isomorphic: shared by the editor, the server and the renderer.
 */

/** Motion effects (CSS only). Each stops within five seconds and is off for people who ask for less motion. */
export const LINK_ANIMATIONS = ["wiggle", "pop", "pulse", "bounce", "glow", "shimmer", "tilt", "flash"] as const;

/** Icons a link can show instead of a thumbnail (drawn in components/profile/link-icons.tsx). */
export const LINK_ICONS = [
  "globe", "store", "calendar", "ticket", "mail", "phone", "map-pin", "book", "file", "download", "camera", "image",
  "video", "music", "mic", "heart", "star", "gift", "briefcase", "graduation-cap", "utensils", "coffee", "dumbbell", "users",
] as const;
export type LinkIcon = (typeof LINK_ICONS)[number];

export const LINK_LOCKS = ["code", "password", "birthdate", "sensitive", "email"] as const;
export type LinkLock = (typeof LINK_LOCKS)[number];
export const LOCK_AGES = ["13", "16", "18", "21"] as const;
/** Whether an email lock also asks for a name. Stored only when it isn't "required". */
export type NameAsk = "required" | "optional" | "off";

export const MAX_LINK_RULES = 10;
export type LinkAnimation = (typeof LINK_ANIMATIONS)[number];

export const RULE_DEVICES = { mobile: "Phone", tablet: "Tablet", desktop: "Computer" } as const;
/** Where a visitor came from, by the referring site's host. */
export const RULE_PLATFORMS = {
  instagram: { label: "Instagram", hosts: ["instagram.com"] },
  tiktok: { label: "TikTok", hosts: ["tiktok.com"] },
  facebook: { label: "Facebook", hosts: ["facebook.com", "fb.com", "fb.me"] },
  youtube: { label: "YouTube", hosts: ["youtube.com", "youtu.be"] },
  x: { label: "X", hosts: ["x.com", "twitter.com", "t.co"] },
  linkedin: { label: "LinkedIn", hosts: ["linkedin.com", "lnkd.in"] },
  pinterest: { label: "Pinterest", hosts: ["pinterest.com", "pin.it"] },
  reddit: { label: "Reddit", hosts: ["reddit.com"] },
  threads: { label: "Threads", hosts: ["threads.net", "threads.com"] },
  snapchat: { label: "Snapchat", hosts: ["snapchat.com"] },
} as const;
export const RULE_LANGUAGES = {
  ar: "Arabic", zh: "Chinese", cs: "Czech", da: "Danish", nl: "Dutch", en: "English", fi: "Finnish", fr: "French", de: "German",
  el: "Greek", he: "Hebrew", hi: "Hindi", id: "Indonesian", it: "Italian", ja: "Japanese", ko: "Korean", no: "Norwegian", pl: "Polish",
  pt: "Portuguese", ro: "Romanian", ru: "Russian", es: "Spanish", sv: "Swedish", th: "Thai", tr: "Turkish", uk: "Ukrainian", vi: "Vietnamese",
} as const;

/** ISO 3166-1 alpha-2 codes, and XK (Kosovo), which proxies report too. Their names come from `Intl.DisplayNames`. */
const RULE_COUNTRIES = (
  "AD AE AF AG AI AL AM AO AQ AR AS AT AU AW AX AZ BA BB BD BE BF BG BH BI BJ BL BM BN BO BQ BR BS BT BV BW BY BZ " +
  "CA CC CD CF CG CH CI CK CL CM CN CO CR CU CV CW CX CY CZ DE DJ DK DM DO DZ EC EE EG EH ER ES ET FI FJ FK FM FO FR " +
  "GA GB GD GE GF GG GH GI GL GM GN GP GQ GR GS GT GU GW GY HK HM HN HR HT HU ID IE IL IM IN IO IQ IR IS IT JE JM JO JP " +
  "KE KG KH KI KM KN KP KR KW KY KZ LA LB LC LI LK LR LS LT LU LV LY MA MC MD ME MF MG MH MK ML MM MN MO MP MQ MR MS MT " +
  "MU MV MW MX MY MZ NA NC NE NF NG NI NL NO NP NR NU NZ OM PA PE PF PG PH PK PL PM PN PR PS PT PW PY QA RE RO RS RU RW " +
  "SA SB SC SD SE SG SH SI SJ SK SL SM SN SO SR SS ST SV SX SY SZ TC TD TF TG TH TJ TK TL TM TN TO TR TT TV TW TZ " +
  "UA UG UM US UY UZ VA VC VE VG VI VN VU WF WS XK YE YT ZA ZM ZW"
).split(" ");

export const RULE_VALUES: Record<"country" | "platform" | "device" | "language", readonly string[]> = {
  country: RULE_COUNTRIES,
  platform: Object.keys(RULE_PLATFORMS),
  device: Object.keys(RULE_DEVICES),
  language: Object.keys(RULE_LANGUAGES),
};

/** `values` holds ids joined by commas, so a rule is a record of strings like the rest of a form. */
export const ruleValues = (values: string) => values.split(",").filter(Boolean);

const blank = (v: string) => (v ? v : undefined);

/** What a rule may change besides hiding the block. */
export type RuleKind = "address" | "title" | "hide";

/**
 * A rule of a link; with "title", of a block with a title but no single address to set; with "hide", of a block
 * with no title either.
 */
const ruleSchema = (kind: RuleKind) => z
  .object({
    on: z.enum(["country", "platform", "device", "language"]),
    op: z.enum(["is", "is_not"]),
    // Every country at once takes 749 characters.
    values: z.string().max(1000),
    then: z.enum(["hide", "change"]),
    title: z.string().trim().max(100, "Use at most 100 characters"),
    url: z.string().trim().max(2048, "URL is too long"),
  })
  .strict()
  .transform((rule, ctx) => {
    const values = [...new Set(ruleValues(rule.values))];
    if (values.length === 0) ctx.addIssue({ code: "custom", path: ["values"], message: "Choose at least one" });
    if (values.some((v) => !RULE_VALUES[rule.on].includes(v))) ctx.addIssue({ code: "custom", path: ["values"], message: "This choice isn't supported" });
    const base = { ...rule, values: values.join(",") };
    if (rule.then === "hide") return { ...base, title: "", url: "" };
    if (kind === "hide") {
      ctx.addIssue({ code: "custom", path: ["then"], message: "This kind of rule can only hide" });
      return base;
    }
    if (kind !== "address" && rule.url) ctx.addIssue({ code: "custom", path: ["url"], message: "This kind of rule can't set another address" });
    if (!rule.title && !rule.url) ctx.addIssue({ code: "custom", path: ["title"], message: kind === "address" ? "Add another title, another address or both" : "Add another title" });
    const url = rule.url ? parseLinkUrl(rule.url) : null;
    if (rule.url && !url) ctx.addIssue({ code: "custom", path: ["url"], message: "Enter a valid http(s) address, like example.com" });
    return { ...base, url: url?.toString() ?? "" };
  });
export const linkRuleSchema = ruleSchema("address");
export const titleRuleSchema = ruleSchema("title");
export const hideRuleSchema = ruleSchema("hide");
export type LinkRule = z.output<typeof linkRuleSchema>;

const RULE_SCHEMAS = { address: linkRuleSchema, title: titleRuleSchema, hide: hideRuleSchema };

export const rulesField = (kind: RuleKind) =>
  z
    .array(RULE_SCHEMAS[kind])
    .max(MAX_LINK_RULES, `Use at most ${MAX_LINK_RULES} rules`)
    .transform((v) => (v.length ? v : undefined))
    .optional();

const option = <const T extends readonly string[]>(values: T, message?: string) =>
  z
    .union([z.literal(""), z.literal("none"), z.enum(values, message)])
    .transform((v) => (v && v !== "none" ? (v as T[number]) : undefined))
    .optional();

/** A moment in UTC, to the minute or finer, as `Date.toISOString` writes it. */
const moment = z
  .union([z.literal(""), z.iso.datetime("Choose a date and time")])
  .transform((v) => (v ? new Date(v).toISOString() : undefined))
  .optional();

export const animationField = option(LINK_ANIMATIONS);
/** Opening the block's own pop-up on arrival, for one that has no single address to redirect to. */
export const popupPriorityField = option(["expand"]);
export const scheduleFields = { showAt: moment, hideAt: moment };

/** What a lock needs, on every type that can have one. */
export const lockFields = {
  lock: option(LINK_LOCKS),
  /** The code or password to type. Shared with visitors by the owner, so it is a gate, not an account credential. */
  lockSecret: z.string().max(64, "Use at most 64 characters").transform(blank).optional(),
  lockAge: option(LOCK_AGES, "Choose an age"),
  lockName: option(["optional", "off"]),
  lockNote: z.string().trim().max(200, "Use at most 200 characters").transform(blank).optional(),
};

type LockOptions = { [K in keyof typeof lockFields]?: z.output<(typeof lockFields)[K]> };

/** Everything a lock needs, and no pop-up that opens by itself while it is locked. */
export function lockRules(c: LockOptions & { priority?: string; rules?: { on: string; op: string; then: string }[] }, ctx: z.RefinementCtx, noun: string) {
  const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
  if (c.lock === "code" && !/^\d{6,8}$/.test(c.lockSecret ?? "")) issue("lockSecret", "Enter a code of 6 to 8 digits");
  if (c.lock === "password" && (c.lockSecret ?? "").trim().length < 8) issue("lockSecret", "Enter at least 8 characters");
  if (c.lock === "birthdate" && !c.lockAge) issue("lockAge", "Choose an age");
  // The site a visitor came from isn't known once they come back from their email, so such a rule would hide the block from everyone.
  if (c.lock === "email" && c.rules?.some((r) => r.on === "platform" && r.op === "is_not" && r.then === "hide")) {
    issue("lock", `A rule hides this ${noun} from everyone except those from one site, which isn't known after the email. Remove that rule or choose another lock.`);
  }
  if (c.lock && c.priority) issue("priority", noun === "link" ? "A locked link can't receive all visitors. Remove the lock or the priority." : `A locked ${noun} can't open by itself. Remove the lock or the priority.`);
}

export const linkOptionFields = {
  thumbnail: z
    .string()
    .refine((v) => !v || isMediaUrl(v), "Choose or upload an image")
    .transform(blank)
    .optional(),
  icon: option(LINK_ICONS),
  layout: z
    .union([z.literal(""), z.enum(["classic", "featured"])])
    .transform((v) => (v === "featured" ? v : undefined))
    .optional(),
  animation: animationField,
  ...scheduleFields,
  priority: option(["redirect"]),
  ...lockFields,
  /** The collection block this link belongs to. */
  collection: z.union([z.literal(""), z.uuid()]).transform(blank).optional(),
  rules: rulesField("address"),
};

/** A pre-save's options: a link's, except that it opens itself instead of redirecting, and a rule can't set an address. */
export const presaveOptionFields = { ...linkOptionFields, priority: popupPriorityField, rules: rulesField("title") };

export const LINK_OPTION_KEYS = Object.keys(linkOptionFields) as (keyof typeof linkOptionFields)[];

type LinkOptions = { [K in keyof typeof linkOptionFields]?: z.output<(typeof linkOptionFields)[K]> };

/** A schedule whose window can open. */
export function scheduleRules(c: { showAt?: string; hideAt?: string }, ctx: z.RefinementCtx, noun: string) {
  if (c.showAt && c.hideAt && c.hideAt <= c.showAt) ctx.addIssue({ code: "custom", path: ["hideAt"], message: `Hide the ${noun} after it's shown` });
}

/** Rules across fields: a window that can open, and everything a lock needs. */
export function linkOptionRules(
  c: Omit<LinkOptions, "priority"> & { priority?: string },
  ctx: z.RefinementCtx,
  noun: "link" | "pre-save" = "link",
) {
  scheduleRules(c, ctx, noun);
  lockRules(c, ctx, noun);
}
