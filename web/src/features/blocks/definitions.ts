import { z } from "zod";
import { OUTPUT_BOX } from "@/features/media/constants";
import { isMediaUrl } from "@/lib/validation/media";
import { hasWebAddress, linkUrlSchema, parseLinkUrl } from "@/lib/validation/url";
import { canonicalPhone, EMAIL_MAX_LENGTH, hasControlChars, hasControlCharsExceptLf, SUBJECT_MAX_LENGTH } from "./contact-points";
import { embedUrlProblem, parseEmbed, type EmbedKind } from "./embeds";
import {
  animationField,
  LINK_OPTION_KEYS,
  linkOptionFields,
  linkOptionRules,
  lockFields,
  lockRules,
  popupPriorityField,
  presaveOptionFields,
  rulesField,
  scheduleFields,
  scheduleRules,
  type LinkRule,
  type RuleKind,
} from "./link-options";
import { isTimeZone, parseReleaseId } from "./presave";
import { currentService, getService, MAX_PRESAVE_SERVICES, SERVICE_IDS, SERVICE_LABELS } from "./presave-services";
import { getSocialPlatform, SOCIAL_PLATFORM_IDS, socialDestination } from "./social-platforms";

/**
 * Isomorphic part of the block contract: type, version, schema and defaults.
 * Renderers (src/components/profile/blocks) and editors
 * (src/components/editor/block-editors) are keyed by the same `type`, kept in
 * separate modules so public pages never bundle editor code.
 *
 * `BLOCK_DEFINITIONS` is the storage/read compatibility registry: it knows
 * every scaffolded type so stored documents parse and are preserved. Which
 * types a client may create/edit and which are rendered publicly are
 * separate, narrower lists (`EDITABLE_BLOCK_TYPES`,
 * `RENDERABLE_BLOCK_TYPES`).
 */
export interface BlockDefinition<TSchema extends z.ZodType> {
  type: string;
  version: number;
  label: string;
  description: string;
  category: "links" | "content" | "media" | "contact" | "shop";
  schema: TSchema;
  defaults: () => z.input<TSchema>;
  /**
   * Stored versions below this are unreadable whatever their content, so they
   * protect their draft and are never rendered or upgraded (image v1).
   */
  minReadableVersion?: number;
  /** Upgrades a config stored with an older `version`. Identity until a v2 exists. */
  migrate?: (config: unknown, fromVersion: number) => unknown;
  /**
   * Config keys of older versions that `migrate` drops on purpose. Any other
   * stored key that doesn't survive parsing counts as data loss.
   */
  retiredFields?: readonly string[];
  /** The oldest version that can hold a config, stored instead of `version` so an earlier release can still read it. */
  storedVersion?: (config: Record<string, unknown>) => number;
}

/** The version number to store with a valid config. */
export function versionToStore(type: BlockType, config: unknown): number {
  const def: BlockDefinition<z.ZodType> = BLOCK_DEFINITIONS[type];
  return def.storedVersion?.(config as Record<string, unknown>) ?? def.version;
}

function define<const T extends string, S extends z.ZodType>(def: BlockDefinition<S> & { type: T }) {
  return def;
}

const optionalText = (max: number, message?: string) =>
  z
    .string()
    .trim()
    .max(max, message)
    .optional()
    .transform((v) => (v ? v : undefined));

/** Schedule and rules, on every type (links and pre-saves have theirs among the link options). */
const shownWhen = (kind: RuleKind) => ({ ...scheduleFields, rules: rulesField(kind) });
const animated = { animation: animationField };
const openable = { priority: popupPriorityField };
const openWindow = (noun: string) => (c: { showAt?: string; hideAt?: string }, ctx: z.RefinementCtx) => scheduleRules(c, ctx, noun);

/**
 * The version to store for a type that gained those options: the new `version` only when the config uses one, so
 * every other block is stored exactly as before and an earlier release still reads it. An earlier release refuses
 * the new number, so it never shows a block while ignoring its schedule or rules.
 */
const withOptions =
  (version: number, otherwise: (config: Record<string, unknown>) => number = () => version - 1) =>
  (config: Record<string, unknown>) =>
    ["showAt", "hideAt", "rules", "animation", "priority"].some((k) => config[k] !== undefined) ? version : otherwise(config);

/**
 * The version to store for a type that can be locked: the new `version` only while it is, so an earlier release,
 * which would drop the lock or refuse the block anyway, leaves a locked one out.
 */
const locking =
  (version: number, otherwise: (config: Record<string, unknown>) => number) =>
  (config: Record<string, unknown>) =>
    config.lock !== undefined ? version : otherwise(config);

const CONTROL_MESSAGE = "Remove line breaks, tabs and other control characters";

/**
 * Single-line text without control characters. The check runs before
 * trimming, so a tab or line break is refused rather than trimmed away.
 */
const plainText = (max: number, required: string) =>
  z
    .string()
    .refine((v) => !hasControlChars(v), CONTROL_MESSAGE)
    .trim()
    .min(1, required)
    .max(max, `Use at most ${max} characters`);

const optionalPlainText = (max: number) =>
  z
    .string()
    .refine((v) => !hasControlChars(v), CONTROL_MESSAGE)
    .trim()
    .max(max, `Use at most ${max} characters`)
    .optional()
    .transform((v) => (v ? v : undefined));

const PHONE_MESSAGE = "Enter a phone number with 4 to 15 digits, like +1 555 010 0100";
/** Stored as typed (trimmed); `canonicalPhone` decides validity and builds the `tel:` URI. */
const phoneNumber = z
  .string()
  .max(64, PHONE_MESSAGE)
  .refine((v) => canonicalPhone(v) !== null, PHONE_MESSAGE)
  .transform((v) => v.trim());

const emailAddress = z.email("Enter a valid email address").max(EMAIL_MAX_LENGTH, `Use at most ${EMAIL_MAX_LENGTH} characters`);

/** Optional outbound address with the link-destination rules (http or https, strict syntax). */
const optionalLinkUrl = z
  .string()
  .trim()
  .max(2048, "URL is too long")
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const url = parseLinkUrl(v);
    if (!url) {
      ctx.addIssue({ code: "custom", message: "Enter a valid http(s) address, like example.com" });
      return z.NEVER;
    }
    return url.toString();
  });

/**
 * v1 → v2 of the social, email, phone, contact and spacer types: the config is unchanged, nothing is
 * retired. The stricter v2 rules decide whether a stored v1 block still reads;
 * one that doesn't is unreadable and protects its draft.
 */
const sameConfig = (config: unknown) => config;

/**
 * Link v1 (the original scaffold) also stored `icon`, `thumbnailUrl` and `featured`,
 * which never had an editor or a reviewed renderer. v2 is the narrow
 * editable contract; `migrate` maps v1 onto it by keeping title, url and description
 * and dropping the three presentation fields. v3 adds the options in
 * link-options.ts; a link that uses none of them is still stored as v2. v4 adds
 * rules by country; a link without one is still stored as v3 or v2.
 */
const linkBlock = define({
  type: "link",
  version: 4,
  label: "Link",
  description: "A button that opens a web address.",
  category: "links",
  schema: z
    .object({
      title: z.string().trim().min(1, "Add a title").max(100, "Use at most 100 characters"),
      url: linkUrlSchema,
      description: optionalText(160, "Use at most 160 characters"),
      ...linkOptionFields,
    })
    .strict()
    .superRefine(linkOptionRules),
  defaults: () => ({
    title: "",
    url: "",
    description: "",
    thumbnail: "",
    icon: "" as const,
    layout: "classic" as const,
    animation: "none" as const,
    showAt: "",
    hideAt: "",
    priority: "none" as const,
    lock: "none" as const,
    lockSecret: "",
    lockAge: "" as const,
    lockNote: "",
    collection: "",
    rules: [],
  }),
  storedVersion: (config) =>
    (config.rules as LinkRule[] | undefined)?.some((r) => r.on === "country") ? 4 : LINK_OPTION_KEYS.some((k) => config[k] !== undefined) ? 3 : 2,
  retiredFields: ["icon", "thumbnailUrl", "featured"],
  migrate: (config, fromVersion) => {
    if (fromVersion !== 1 || !config || typeof config !== "object") return config;
    const { title, url, description } = config as Record<string, unknown>;
    return { title, url, description };
  },
});

export const COLLECTION_LAYOUTS = ["list", "grid", "carousel", "showcase"] as const;

/** How a song is drawn where it stands alone or in a stacked collection: a thin row, or a taller card. */
export const SONG_SIZES = ["compact", "expanded"] as const;
export type SongSize = (typeof SONG_SIZES)[number];
const songSize = z.union([z.literal(""), z.enum(SONG_SIZES)]).transform((v) => v || undefined);

/**
 * A group of links and songs. They name it in their `collection` field; their order in the block list is the order inside it.
 * v2 adds `size`, the stacked layout's song size; only "expanded" is stored (compact is the default), so others stay v1.
 * v3 adds a schedule and rules.
 */
const collectionBlock = define({
  type: "collection",
  version: 3,
  label: "Collection",
  description: "A group of links and songs under one title, as a list, grid, carousel or showcase.",
  category: "links",
  schema: z
    .object({
      title: optionalPlainText(100),
      layout: z.enum(COLLECTION_LAYOUTS),
      size: songSize.transform((v) => (v === "expanded" ? v : undefined)).optional(),
      ...shownWhen("title"),
    })
    .strict()
    .superRefine(openWindow("collection")),
  defaults: () => ({ title: "", layout: "list" as const, size: "" as const }),
  storedVersion: withOptions(3, (config) => (config.size ? 2 : 1)),
});

const ALIGN = z.enum(["inherit", "left", "center"]);

const headingBlock = define({
  type: "heading",
  version: 2,
  storedVersion: withOptions(2),
  label: "Heading",
  description: "A section title.",
  category: "content",
  schema: z.object({
    text: z.string().trim().min(1, "Add heading text").max(120, "Use at most 120 characters"),
    size: z.enum(["sm", "md", "lg"]).default("md"),
    align: ALIGN.default("inherit"),
    ...shownWhen("title"),
  }).superRefine(openWindow("heading")),
  defaults: () => ({ text: "", size: "md" as const, align: "inherit" as const }),
});

const textBlock = define({
  type: "text",
  // v3 adds a lock, on a card only.
  version: 3,
  storedVersion: locking(3, withOptions(2)),
  label: "Text",
  description: "A paragraph with **bold**, *italic* and [links](https://…).",
  category: "content",
  schema: z.object({
    markdown: z.string().trim().min(1, "Add some text").max(2000, "Use at most 2000 characters"),
    align: ALIGN.default("inherit"),
    /** The card's heading and the pop-up's title; only used while `card` is on. */
    title: optionalPlainText(100).optional(),
    /** Drawn as a button-style card that opens the full text. Stored only when true, so older blocks stay plain. */
    card: z.boolean().transform((v) => v || undefined).optional(),
    ...shownWhen("title"),
    ...animated,
    ...openable,
    ...lockFields,
  }).superRefine((c, ctx) => {
    openWindow("text")(c, ctx);
    lockRules(c, ctx, "text");
    // A plain text is all on the page, so turning the card off can never publish a locked one.
    if (!c.card && c.lock) ctx.addIssue({ code: "custom", path: ["lock"], message: "Show the text as a card to lock it" });
    // Only a card has a title to change.
    if (!c.card && c.rules?.some((r) => r.then === "change")) ctx.addIssue({ code: "custom", path: ["rules"], message: "Show the text as a card to change its title with a rule" });
  }),
  defaults: () => ({ markdown: "", align: "inherit" as const, title: "", card: false }),
});

const dividerBlock = define({
  type: "divider",
  version: 2,
  storedVersion: withOptions(2),
  label: "Divider",
  description: "A line between sections.",
  category: "content",
  schema: z.object({ style: z.enum(["line", "dots", "fade"]).default("line"), ...shownWhen("hide") }).superRefine(openWindow("divider")),
  defaults: () => ({ style: "line" as const }),
});

const spacerBlock = define({
  type: "spacer",
  version: 2,
  storedVersion: withOptions(2),
  label: "Spacer",
  description: "Empty vertical space.",
  category: "content",
  schema: z.object({ size: z.enum(["xs", "sm", "md", "lg", "xl"]).default("md"), ...shownWhen("hide") }).superRefine(openWindow("spacer")),
  defaults: () => ({ size: "md" as const }),
});

export const IMAGE_ASPECTS = ["auto", "square", "wide", "portrait"] as const;
export const IMAGE_ALT_MAX = 200;

/** Exactly a canonical uploaded-media URL (`/media/{uuid}.webp`); nothing is trimmed, decoded or completed. */
const imageSrc = z.string().refine((v) => isMediaUrl(v), "Choose or upload an image");
const imageDimension = z.number().int().min(1).max(OUTPUT_BOX.background);

const imageFields = {
  // Not `.trim()` here: `imageRules` needs the raw value for a decorative image's exactly empty alt text.
  alt: z
    .string()
    .refine((v) => !hasControlChars(v), CONTROL_MESSAGE)
    .refine((v) => v.trim().length <= IMAGE_ALT_MAX, `Use at most ${IMAGE_ALT_MAX} characters`),
  decorative: z.boolean(),
  caption: optionalPlainText(200),
  href: optionalLinkUrl,
  aspect: z.enum(IMAGE_ASPECTS),
  ...shownWhen("hide"),
  ...animated,
  ...lockFields,
};

/**
 * Alt text is required unless the image is decorative; a decorative image has
 * exactly empty alt text and no link, so a link always has a name.
 */
function imageRules(c: { alt: string; decorative: boolean; href?: string; showAt?: string; hideAt?: string; lock?: "code" | "password" | "birthdate" | "sensitive" | "email"; lockSecret?: string; lockAge?: "13" | "16" | "18" | "21" }, ctx: z.RefinementCtx) {
  openWindow("image")(c, ctx);
  lockRules(c, ctx, "picture");
  if (c.decorative) {
    if (c.alt !== "") ctx.addIssue({ code: "custom", path: ["alt"], message: "Leave the description empty for a decorative image" });
    if (c.href) ctx.addIssue({ code: "custom", path: ["href"], message: "A decorative image can't be a link. Add a description instead." });
  } else if (!c.alt.trim()) {
    ctx.addIssue({ code: "custom", path: ["alt"], message: "Describe the image, or mark it as decorative" });
  }
}

const trimAlt = <T extends { alt: string }>(c: T): T => ({ ...c, alt: c.alt.trim() });

/**
 * What a client may send for an image block: no `width`/`height`.
 * The server stamps them from the asset row, then parses the result with the
 * stored schema below.
 */
export const imageInputSchema = z.object({ src: imageSrc, ...imageFields }).strict().superRefine(imageRules).transform(trimAlt);

/**
 * v2: an uploaded image with server-stamped dimensions. Every v1
 * block is legacy and unreadable (`minReadableVersion`): v1 allowed
 * external sources and had no dimensions or decorative flag.
 */
const imageBlock = define({
  type: "image",
  // v4 adds a lock.
  version: 4,
  storedVersion: locking(4, withOptions(3)),
  minReadableVersion: 2,
  label: "Image",
  description: "One of your uploaded images, with an optional caption and link.",
  category: "media",
  schema: z
    .object({ src: imageSrc, width: imageDimension, height: imageDimension, ...imageFields })
    .strict()
    .superRefine(imageRules)
    .transform(trimAlt),
  defaults: () => ({ src: "", width: 0, height: 0, alt: "", decorative: false, caption: "", href: "", aspect: "auto" as const }),
});

export const MAX_SOCIAL_ITEMS = 24;

/** One social item: a registry platform and its https destination (`socialDestination`). */
const socialItem = z
  .object({
    platform: z.enum(SOCIAL_PLATFORM_IDS, "Choose a platform"),
    url: z.string().trim().min(1, "Add the profile address").max(2048, "URL is too long"),
    /** Turned off: kept in the list, not shown. */
    hidden: z.literal(true).optional(),
    /** This icon's own color, over the page's choice. */
    color: z
      .string()
      .regex(/^#[0-9a-fA-F]{6}$/, "Use a 6-digit hex color like #1a2b3c")
      .transform((v) => v.toLowerCase())
      .optional(),
  })
  .strict()
  .transform((item, ctx) => {
    const destination = socialDestination(item.platform, item.url);
    if (!destination) {
      const platform = getSocialPlatform(item.platform)!;
      ctx.addIssue({
        code: "custom",
        path: ["url"],
        message: platform.hosts.length
          ? `Enter an https:// ${platform.label} address, like ${platform.placeholder}`
          : "Enter an https:// address, like https://example.com",
      });
      return z.NEVER;
    }
    return { platform: item.platform, url: destination.toString(), ...(item.hidden && { hidden: item.hidden }), ...(item.color && { color: item.color }) };
  });

/**
 * v2: 1–24 strict items with the https destination rule; v1 allowed 0 items, `http:` and unknown keys.
 * v3 adds `hidden` to an item; a block without one is still stored as v2.
 * v4 adds an icon's own `color`; a block without one is still stored as v3 or v2. v5 adds a schedule, rules and
 * an animation.
 */
const socialBlock = define({
  type: "social",
  version: 5,
  label: "Social links",
  description: "A row of icons linking to your accounts.",
  category: "links",
  schema: z
    .object({
      items: z.array(socialItem).min(1, "Add at least one social link").max(MAX_SOCIAL_ITEMS, `Use at most ${MAX_SOCIAL_ITEMS} social links`),
      style: z.enum(["inherit", "icon", "pill"]).default("inherit"),
      ...shownWhen("hide"),
      ...animated,
    })
    .strict()
    .superRefine(openWindow("social links")),
  defaults: () => ({ items: [{ platform: SOCIAL_PLATFORM_IDS[0], url: "" }], style: "inherit" as const }),
  storedVersion: withOptions(5, (config) => {
    const items = config.items as { hidden?: true; color?: string }[];
    return items.some((i) => i.color) ? 4 : items.some((i) => i.hidden) ? 3 : 2;
  }),
  migrate: sameConfig,
});

/** A provider link, stored in its canonical form (`parseEmbed`). */
const embedUrl = (kind: EmbedKind) =>
  z.string().transform((value, ctx) => {
    const embed = parseEmbed(value, kind);
    if (!embed) {
      ctx.addIssue({ code: "custom", message: embedUrlProblem(value, kind) });
      return z.NEVER;
    }
    return embed.canonicalUrl;
  });

/**
 * The picture on a video or music card. `cover` is the owner's own choice and always wins. `coverAuto` and
 * `coverFor` belong to the server: the copy of the provider's cover taken when the address was saved, and the
 * address it was looked up for (so an address is looked up once). The server rewrites both on every save.
 */
const mediaOrBlank = z
  .string()
  .refine((v) => !v || isMediaUrl(v), "Choose or upload an image")
  .transform((v) => (v ? v : undefined))
  .optional();
const embedCoverFields = {
  cover: mediaOrBlank,
  coverAuto: mediaOrBlank,
  coverFor: z
    .string()
    .max(2048)
    .transform((v) => (v ? v : undefined))
    .optional(),
  /** Server-owned like `coverAuto`: the player id Bandcamp and Rumble links need, read from the provider at save time. */
  playerId: z
    .string()
    .max(20)
    .regex(/^[A-Za-z0-9]*$/)
    .transform((v) => (v ? v : undefined))
    .optional(),
  /** Server-owned: set when the provider finally had no player id for this address, so later saves don't ask again. */
  playerFailed: z.literal(true).optional(),
};

/** Whether the card draws its title. Stored only when switched off; the title stays in the page's HTML either way. */
const showTitle = z.boolean().transform((v) => (v ? undefined : false)).optional();

/**
 * v4 adds a schedule, rules and an animation. v3 adds `showTitle`; a block without any of them is still stored as v2.
 * v2: strict, with an allowlisted canonical URL. A stored v1 block
 * that meets these rules reads as v2 and is canonicalized on its next save; one
 * that doesn't (`http:`, a loose path, an unknown key) is unreadable.
 */
const videoBlock = define({
  type: "video",
  // v5 adds a lock.
  version: 5,
  label: "Video",
  description: "A video from YouTube, Vimeo, Streamable, Loom, Twitch, Kick or Rumble that loads when a visitor asks for it, or a Dailymotion link card.",
  category: "media",
  schema: z
    .object({ url: embedUrl("video"), title: optionalPlainText(100), ...embedCoverFields, showTitle, ...shownWhen("title"), ...animated, ...lockFields })
    .strict()
    .superRefine((c, ctx) => {
      openWindow("video")(c, ctx);
      lockRules(c, ctx, "video");
    }),
  defaults: () => ({ url: "", title: "", cover: "" }),
  storedVersion: locking(5, withOptions(4, (config) => (config.showTitle === false ? 3 : 2))),
  migrate: sameConfig,
});

/**
 * v2: as `video`; v1 had no title. v3 adds the song card's `line`, `isNew`, `layout` and `collection`; a block
 * without them is still stored as v2. No `layout` (every block from before v3) is drawn expanded; a new block
 * is given "compact" by the editor, not by `defaults`, so saving an older one doesn't shrink it. v4 adds a schedule,
 * rules and an animation.
 */
const musicBlock = define({
  type: "music",
  // v5 adds a lock.
  version: 5,
  label: "Music",
  description: "A player from Spotify, SoundCloud, Deezer, Mixcloud, Apple Music, Apple Podcasts, Audiomack, Bandcamp or TIDAL that loads when a visitor asks for it.",
  category: "media",
  schema: z
    .object({
      url: embedUrl("music"),
      title: optionalPlainText(100),
      ...embedCoverFields,
      /** A line under the title, typed by the owner: "Single • 2026". */
      line: optionalPlainText(60),
      /** The NEW tag. Stored only when true. */
      isNew: z.boolean().transform((v) => v || undefined).optional(),
      layout: songSize.optional(),
      collection: linkOptionFields.collection,
      showTitle,
      ...shownWhen("title"),
      ...animated,
      ...lockFields,
    })
    .strict()
    .superRefine((c, ctx) => {
      openWindow("song")(c, ctx);
      lockRules(c, ctx, "song");
    }),
  defaults: () => ({ url: "", title: "", cover: "", line: "", isNew: false, layout: "" as const, collection: "" }),
  storedVersion: locking(5, withOptions(4, (config) => (config.line || config.isNew || config.layout || config.collection || config.showTitle === false ? 3 : 2))),
  migrate: sameConfig,
});

/** v2: strict; labels and the subject refuse control characters. v3 adds a schedule, rules and an animation. */
const emailBlock = define({
  type: "email",
  version: 3,
  storedVersion: withOptions(3),
  label: "Email",
  description: "A button that opens the visitor's email app.",
  category: "contact",
  schema: z
    .object({
      label: plainText(100, "Add a label"),
      email: emailAddress,
      subject: optionalPlainText(SUBJECT_MAX_LENGTH),
      ...shownWhen("title"),
      ...animated,
    })
    .strict()
    .superRefine(openWindow("button")),
  defaults: () => ({ label: "Email me", email: "", subject: "" }),
  migrate: sameConfig,
});

/** v2: strict; 4–15 digits once formatting is removed. v3 adds a schedule, rules and an animation. */
const phoneBlock = define({
  type: "phone",
  version: 3,
  storedVersion: withOptions(3),
  label: "Phone",
  description: "A button that starts a call.",
  category: "contact",
  schema: z
    .object({
      label: plainText(100, "Add a label"),
      phone: phoneNumber,
      ...shownWhen("title"),
      ...animated,
    })
    .strict()
    .superRefine(openWindow("button")),
  defaults: () => ({ label: "Call me", phone: "" }),
  migrate: sameConfig,
});

/** v2: strict; the phone rule of `phone` blocks; only the note may contain line breaks. v3 adds a schedule, rules, an animation and a priority. */
const contactBlock = define({
  type: "contact",
  // v4 adds a lock.
  version: 4,
  storedVersion: locking(4, withOptions(3)),
  label: "Contact card",
  description: "Lets visitors download your contact details (vCard).",
  category: "contact",
  schema: z
    .object({
      label: plainText(100, "Add a label").default("Save contact"),
      firstName: optionalPlainText(60),
      lastName: optionalPlainText(60),
      organization: optionalPlainText(100),
      jobTitle: optionalPlainText(100),
      email: z.union([z.literal(""), emailAddress]).optional().transform((v) => v || undefined),
      phone: z.union([z.literal(""), phoneNumber]).optional().transform((v) => v || undefined),
      website: optionalLinkUrl,
      note: z
        .string()
        .refine((v) => !hasControlCharsExceptLf(v), "Remove tabs and other control characters")
        .trim()
        .max(300, "Use at most 300 characters")
        .optional()
        .transform((v) => (v ? v : undefined)),
      ...shownWhen("title"),
      ...animated,
      ...openable,
      ...lockFields,
    })
    .strict()
    .superRefine((c, ctx) => {
      openWindow("contact card")(c, ctx);
      lockRules(c, ctx, "contact card");
    })
    .refine((c) => c.firstName || c.lastName || c.organization, {
      message: "Add a name or organization",
      path: ["firstName"],
    }),
  defaults: () => ({
    label: "Save contact",
    firstName: "",
    lastName: "",
    organization: "",
    jobTitle: "",
    email: "",
    phone: "",
    website: "",
    note: "",
  }),
  migrate: sameConfig,
});

/**
 * An email sign-up form with double opt-in (features/audience). The consent
 * line under the form is fixed, not editable, so every contact agreed to the
 * same wording; the public page hides the block while email isn't set up.
 */
const subscribeBlock = define({
  type: "subscribe",
  version: 2,
  storedVersion: withOptions(2),
  label: "Subscribe",
  description: "Collects visitors' email addresses. Each one confirms by email.",
  category: "contact",
  schema: z
    .object({
      title: plainText(80, "Add a title"),
      description: optionalPlainText(200),
      buttonLabel: plainText(40, "Add a button label"),
      ...shownWhen("title"),
      ...animated,
    })
    .strict()
    .superRefine(openWindow("form")),
  defaults: () => ({ title: "Join my list", description: "", buttonLabel: "Subscribe" }),
});

/** A button that opens the page's message form (features/messaging). Shown to visitors only while messaging works. */
const messageBlock = define({
  type: "message",
  version: 2,
  storedVersion: withOptions(2),
  label: "Message",
  description: "Lets visitors message you from your page.",
  category: "contact",
  schema: z.object({ title: plainText(80, "Add a button label"), ...shownWhen("title"), ...animated }).strict().superRefine(openWindow("button")),
  defaults: () => ({ title: "Message" }),
});

export const MAX_PRODUCT_PHOTOS = 8;

/** A product's destination: the link rules, then https only (a store or payment page never needs plain http). */
const httpsUrl = z
  .string()
  .trim()
  .min(1, "Add a web address")
  .max(2048, "URL is too long")
  .transform((v, ctx) => {
    const url = parseLinkUrl(v);
    if (!url || url.protocol !== "https:") {
      ctx.addIssue({ code: "custom", message: "Enter an https:// address, like https://example.com/product" });
      return z.NEVER;
    }
    return url.toString();
  });

const productPhoto = z
  .object({
    src: imageSrc,
    alt: plainText(IMAGE_ALT_MAX, "Describe the photo"),
  })
  .strict();

const productFields = {
  title: plainText(100, "Add a title"),
  url: httpsUrl,
  /** The first photo is the cover. */
  photos: z.array(productPhoto).min(1, "Add at least one photo").max(MAX_PRODUCT_PHOTOS, `Use at most ${MAX_PRODUCT_PHOTOS} photos`),
  /** Free text as typed ("$25", "from 20 EUR"), never parsed as money. */
  price: optionalPlainText(32),
  description: optionalPlainText(160),
  /** Shown among the Home blocks too, apart from the Shop page. Stored only when true. */
  onPage: z.boolean().transform((v) => v || undefined).optional(),
  /** The link may earn the owner a commission; visitors are told. Stored only when true. */
  commission: z.boolean().transform((v) => v || undefined).optional(),
  /** The collection it sits in on Home (only while `onPage`), like a link's. */
  collection: z.union([z.literal(""), z.uuid()]).transform((v) => v || undefined).optional(),
  ...shownWhen("title"),
  ...animated,
  ...openable,
};

/**
 * What a client may send for a product: no `addedAt`, which only the server sets
 * (`resolveBlockList`). A link to an outside store; nothing is sold here.
 */
export const productInputSchema = z.object(productFields).strict().superRefine(openWindow("product"));

/** A product: always on the Shop page, and on Home too when `onPage`. `addedAt` is the ISO time the server first saved it. */
const productBlock = define({
  type: "product",
  version: 2,
  storedVersion: withOptions(2),
  label: "Product",
  description: "A product that links to an outside store, with photos, a price and a description.",
  category: "shop",
  schema: z.object({ ...productFields, addedAt: z.iso.datetime() }).strict().superRefine(openWindow("product")),
  defaults: () => ({ title: "", url: "", photos: [], price: "", description: "", onPage: false, commission: false, collection: "", addedAt: "" }),
});

/** A service's address: https only, checked with the link rules. Any host, since artists paste distributor links. */
const serviceUrl = z
  .string()
  .trim()
  .max(2048, "URL is too long")
  .optional()
  .transform((v, ctx) => {
    if (!v) return undefined;
    const url = parseLinkUrl(v);
    if (!url || url.protocol !== "https:") {
      ctx.addIssue({ code: "custom", message: "Enter an https:// address" });
      return z.NEVER;
    }
    return url.toString();
  });

/** One row of a pre-save's services. A row without an address is kept, but only hidden. */
const presaveServiceRow = z
  .strictObject({
    service: z.enum(SERVICE_IDS, "Choose a service"),
    /** An "other" row's own random key, so its clicks stay its own when rows move (`serviceKey`). */
    key: z.string().regex(/^[a-z0-9]{8}$/).optional(),
    name: optionalPlainText(40),
    url: serviceUrl,
    releasedUrl: serviceUrl,
    label: z.enum(SERVICE_LABELS, "Choose a button label"),
    hidden: z.literal(true).optional(),
  })
  .superRefine((row, ctx) => {
    const issue = (path: string, message: string) => ctx.addIssue({ code: "custom", path: [path], message });
    if (!getService(row.service)?.labels.includes(row.label)) issue("label", "This service doesn't offer that label");
    if (!row.url && !row.hidden) issue("url", "Add a URL to show this service");
    if (row.service === "other") {
      if (!row.key) issue("name", "Remove this service and add it again");
      if (!row.name && !row.hidden) issue("name", "Name the service");
    }
  })
  .transform(({ key, name, ...row }) => (row.service === "other" ? { ...row, key, name } : row));

/** A row for a service no longer listed is read as "Other" (`currentService`). */
const presaveService = z.preprocess(currentService, presaveServiceRow);

/**
 * A release with a countdown and one button per service. At `releaseAt` it becomes an ordinary music link without
 * a republish: the released title, labels and addresses are chosen by whoever draws or redirects, from the time.
 */
const presaveBlock = define({
  type: "presave",
  // v2 adds Get Notified. An earlier release leaves out a block that has it instead of refusing its fields.
  version: 2,
  storedVersion: (c) => (c.notify !== undefined || c.notifyAddress !== undefined ? 2 : 1),
  label: "Music Pre-save",
  description: "A countdown to your release with pre-save and pre-order buttons, then a music link.",
  category: "media",
  schema: z
    .object({
      title: plainText(100, "Add a title"),
      artist: plainText(100, "Add the artist"),
      releaseId: z
        .string()
        .max(2048)
        .optional()
        .transform((v, ctx) => {
          if (!v?.trim()) return undefined;
          const parsed = parseReleaseId(v);
          if (!parsed.ok) {
            ctx.addIssue({ code: "custom", message: parsed.message });
            return z.NEVER;
          }
          return parsed.id;
        }),
      releaseAt: z.iso.datetime("Choose the release date and time").transform((v) => new Date(v).toISOString()),
      releaseZone: z.string().max(64).refine(isTimeZone, "Choose a time zone"),
      thankYou: z
        .string()
        .refine((v) => !hasControlCharsExceptLf(v), "Remove tabs and other control characters")
        .trim()
        .max(200, "Use at most 200 characters")
        .optional()
        .transform((v) => (v ? v : undefined)),
      releasedTitle: optionalPlainText(100),
      /** Get Notified: visitors can ask for one email at the release (features/presave-notify). Stored only when true. */
      notify: z.boolean().transform((v) => v || undefined).optional(),
      /** The postal address in that email. It never leaves the server on the public page. */
      notifyAddress: optionalPlainText(200).refine((v) => !v || !hasWebAddress(v), "Remove web and email addresses, and put a space after each full stop"),
      services: z
        .array(presaveService)
        .max(MAX_PRESAVE_SERVICES, `Use at most ${MAX_PRESAVE_SERVICES} services`)
        .superRefine((rows, ctx) => {
          const seen = new Set<string>();
          rows.forEach((row, index) => {
            const id = row.service === "other" ? `other-${"key" in row ? row.key : ""}` : row.service;
            if (seen.has(id)) ctx.addIssue({ code: "custom", path: [index, "service"], message: "This service is already listed" });
            seen.add(id);
          });
        }),
      ...presaveOptionFields,
    })
    .strict()
    .superRefine((c, ctx) => linkOptionRules(c, ctx, "pre-save")),
  defaults: () => ({
    title: "",
    artist: "",
    releaseId: "",
    releaseAt: "",
    releaseZone: "UTC",
    thankYou: "",
    releasedTitle: "",
    notify: false,
    notifyAddress: "",
    services: [],
    thumbnail: "",
    icon: "" as const,
    layout: "classic" as const,
    animation: "none" as const,
    showAt: "",
    hideAt: "",
    priority: "none" as const,
    lock: "none" as const,
    lockSecret: "",
    lockAge: "" as const,
    lockNote: "",
    collection: "",
    rules: [],
  }),
});

export const BLOCK_DEFINITIONS = {
  link: linkBlock,
  heading: headingBlock,
  text: textBlock,
  divider: dividerBlock,
  spacer: spacerBlock,
  image: imageBlock,
  social: socialBlock,
  video: videoBlock,
  music: musicBlock,
  email: emailBlock,
  phone: phoneBlock,
  contact: contactBlock,
  subscribe: subscribeBlock,
  message: messageBlock,
  collection: collectionBlock,
  product: productBlock,
  presave: presaveBlock,
} as const;

export type BlockType = keyof typeof BLOCK_DEFINITIONS;
export const BLOCK_TYPES = Object.keys(BLOCK_DEFINITIONS) as BlockType[];

export type BlockConfig<T extends BlockType> = z.output<(typeof BLOCK_DEFINITIONS)[T]["schema"]>;
export type BlockConfigInput<T extends BlockType> = z.input<(typeof BLOCK_DEFINITIONS)[T]["schema"]>;

export function isBlockType(value: string): value is BlockType {
  return Object.hasOwn(BLOCK_DEFINITIONS, value);
}

/**
 * Types a client may create or change. A deliberate review
 * gate for future types: a stored block of a registered type left out of this
 * list protects its whole draft.
 */
export const EDITABLE_BLOCK_TYPES = [
  "link",
  "heading",
  "text",
  "divider",
  "social",
  "email",
  "phone",
  "contact",
  "spacer",
  "image",
  "video",
  "music",
  "subscribe",
  "message",
  "collection",
  "product",
  "presave",
] as const satisfies readonly BlockType[];
export type EditableBlockType = (typeof EDITABLE_BLOCK_TYPES)[number];

/** Types whose renderers have been reviewed and may appear on public pages and in the preview. */
export const RENDERABLE_BLOCK_TYPES = [
  "link",
  "heading",
  "text",
  "divider",
  "social",
  "email",
  "phone",
  "contact",
  "spacer",
  "image",
  "video",
  "music",
  "subscribe",
  "message",
  "collection",
  "product",
  "presave",
] as const satisfies readonly BlockType[];
export type RenderableBlockType = (typeof RENDERABLE_BLOCK_TYPES)[number];

export function isEditableBlockType(value: string): value is EditableBlockType {
  return (EDITABLE_BLOCK_TYPES as readonly string[]).includes(value);
}

export function isRenderableBlockType(value: string): value is RenderableBlockType {
  return (RENDERABLE_BLOCK_TYPES as readonly string[]).includes(value);
}

/**
 * Client input schemas for editable types: the storage schema with unknown
 * keys rejected. (Stored v1 heading/text/divider/spacer configs keep their
 * lenient storage schema so older documents still parse; link v2 and the v2
 * social, email, phone, contact, spacer, video and music types are strict in
 * storage too. Image input omits the stamped dimensions.)
 */
export const BLOCK_INPUT_SCHEMAS = {
  link: linkBlock.schema,
  heading: headingBlock.schema.strict(),
  text: textBlock.schema.strict(),
  divider: dividerBlock.schema.strict(),
  social: socialBlock.schema,
  email: emailBlock.schema,
  phone: phoneBlock.schema,
  contact: contactBlock.schema,
  spacer: spacerBlock.schema.strict(),
  image: imageInputSchema,
  video: videoBlock.schema,
  music: musicBlock.schema,
  subscribe: subscribeBlock.schema,
  message: messageBlock.schema,
  collection: collectionBlock.schema,
  product: productInputSchema,
  presave: presaveBlock.schema,
} satisfies Record<EditableBlockType, z.ZodType>;
