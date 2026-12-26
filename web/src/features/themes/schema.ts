import { z } from "zod";
import { isMediaUrl, optionalImageSrcSchema } from "@/lib/validation/media";
import { SOCIAL_COLORS } from "./social";

/**
 * Theme contracts.
 *
 * - `storedThemeSchema` is the tolerant read view of `draft.theme` /
 *   `published.theme`: it accepts legacy themes without `version` and strips
 *   unknown keys, so it is a rendering view, never what gets written back.
 * - `themeInputSchema` is the strict client contract: only the fields the
 *   appearance editor controls, every object `.strict()`, no version, CSS,
 *   font or free-text field, and no URL except the exact `/media/{uuid}.webp`
 *   of an image background, a banner or a logo. The server builds the stored theme from it
 *   (`canonicalTheme`) and stamps the version.
 */

export const THEME_VERSION = 1;

const HEX = /^#[0-9a-fA-F]{6}$/;
const HEX_MESSAGE = "Use a 6-digit hex color like #1a2b3c";

/** Stored colors: tolerant of surrounding whitespace and case. */
export const hexColor = z
  .string()
  .trim()
  .regex(HEX, HEX_MESSAGE)
  .transform((v) => v.toLowerCase());

/** Client colors: exactly `#rrggbb`, nothing around it. */
const inputHex = z
  .string()
  .regex(HEX, HEX_MESSAGE)
  .transform((v) => v.toLowerCase());

/** Fonts that read well at any size. */
export const TEXT_FONT_IDS = ["inter", "manrope", "space-grotesk", "dm-sans", "nunito", "lora"] as const;
/** Fonts with more character, offered first for the title. */
export const DISPLAY_FONT_IDS = ["bricolage-grotesque", "dm-serif", "fraunces", "jetbrains-mono", "playfair-display", "space-mono"] as const;
/** Of those, the ones whose thin strokes get lost in small text. */
export const HEADLINE_FONT_IDS: readonly FontId[] = ["dm-serif", "playfair-display"];
export const FONT_IDS = [...TEXT_FONT_IDS, ...DISPLAY_FONT_IDS] as const;
export type FontId = (typeof FONT_IDS)[number];

export const PRESET_IDS = [
  "custom",
  "minimal",
  "midnight",
  "editorial",
  "creator",
  "portfolio",
  "neon",
  "soft-gradient",
  "business",
  "music",
  "glass",
  "graph",
  "smoke",
  "blush",
  "block",
  "peach",
  "dusk",
  "ember",
  "nightfall",
  "lagoon",
] as const;
export type PresetId = (typeof PRESET_IDS)[number];
export const isPresetId = (v: unknown): v is PresetId => (PRESET_IDS as readonly unknown[]).includes(v);

export const BUTTON_VARIANTS = ["fill", "outline", "soft", "glass"] as const;
export const RADII = ["none", "sm", "md", "lg", "full"] as const;
export const SHADOWS = ["none", "soft", "hard", "strong"] as const;
export const BACKGROUND_TYPES = ["solid", "gradient", "image", "blur", "pattern"] as const;
export const PATTERNS = ["grid", "stripes", "blobs", "checker"] as const;
export type PatternId = (typeof PATTERNS)[number];
export const GRADIENT_TYPES = ["linear", "radial"] as const;
export const SCALES = ["sm", "md", "lg"] as const;
export const WIDTHS = ["narrow", "normal", "wide"] as const;
export const SPACINGS = ["compact", "normal", "relaxed"] as const;
export const ALIGNS = ["center", "left"] as const;
export const AVATAR_SHAPES = ["circle", "rounded", "square"] as const;
export const AVATAR_SIZES = ["sm", "md", "lg"] as const;
export const HEADER_LAYOUTS = ["classic", "hero", "banner", "cutout", "shape"] as const;
export type HeaderLayout = (typeof HEADER_LAYOUTS)[number];
export const HEADER_SHAPES = ["loop", "flower", "oval", "rounded", "burst"] as const;
export type HeaderShape = (typeof HEADER_SHAPES)[number];

const angle = z.number().int("Use a whole number of degrees").min(0, "Use 0 to 360 degrees").max(360, "Use 0 to 360 degrees");
const borderWidth = z.number().int().min(0, "Use 0 to 3 pixels").max(3, "Use 0 to 3 pixels");

export const storedThemeSchema = z
  .object({
    version: z.literal(THEME_VERSION).optional(),
    preset: z.string().max(40).default("minimal"),
    background: z.object({
      type: z.enum(BACKGROUND_TYPES),
      color: hexColor,
      gradientTo: hexColor,
      gradientAngle: angle,
      // Stored only when not the default (linear, no noise, no pattern), so older themes read back unchanged.
      pattern: z.enum(PATTERNS).optional(),
      gradientType: z.enum(GRADIENT_TYPES).optional(),
      noise: z.boolean().optional(),
      animate: z.boolean().optional(),
      // Rendered and editable only as an exact uploaded-media URL; an
      // https image (older data) stays readable but locked and isn't rendered.
      imageUrl: z.string().max(2048).optional(),
      overlayOpacity: z.number().min(0).max(0.9),
    }),
    // `title` colors the profile name; absent, the name uses `color`.
    text: z.object({ color: hexColor, muted: hexColor, title: hexColor.optional() }),
    accent: hexColor,
    button: z.object({
      variant: z.enum(BUTTON_VARIANTS),
      color: hexColor,
      textColor: hexColor,
      radius: z.enum(RADII),
      shadow: z.enum(SHADOWS),
      borderWidth,
    }),
    font: z.object({ body: z.enum(FONT_IDS), heading: z.enum(FONT_IDS), scale: z.enum(SCALES) }),
    layout: z.object({ width: z.enum(WIDTHS), spacing: z.enum(SPACINGS), align: z.enum(ALIGNS) }),
    avatar: z.object({ shape: z.enum(AVATAR_SHAPES), size: z.enum(AVATAR_SIZES), ring: z.boolean() }),
    // How the top of the page is arranged. Absent: the classic layout with the name as text.
    header: z
      .object({
        layout: z.enum(HEADER_LAYOUTS),
        shape: z.enum(HEADER_SHAPES).optional(),
        bannerUrl: z.string().max(2048).optional(),
        logoUrl: z.string().max(2048).optional(),
      })
      .optional(),
    // `color`, `customColor` and `outline` are stored only when not the default, so an unchanged theme stays as it was. Older releases still read a changed one (they ignore the keys) but their editor shows it locked.
    social: z.object({
      style: z.enum(["icon", "pill"]),
      color: z.enum(SOCIAL_COLORS).optional(),
      customColor: hexColor.optional(),
      outline: z.boolean().optional(),
    }),
  })
  .superRefine((t, ctx) => {
    // Same rule as other image sources: uploaded media or https.
    if (t.background.type === "image") {
      const r = optionalImageSrcSchema.safeParse(t.background.imageUrl);
      if (!r.success || !r.data) {
        ctx.addIssue({ code: "custom", path: ["background", "imageUrl"], message: "Choose a background image" });
      }
    }
    if (t.background.type === "pattern" && !t.background.pattern) {
      ctx.addIssue({ code: "custom", path: ["background", "pattern"], message: "Choose a pattern" });
    }
  });

export type ThemeConfig = z.output<typeof storedThemeSchema>;

export const MAX_OVERLAY = 0.9;

/**
 * Client background. An image background needs an exact
 * canonical uploaded-media URL (ownership and kind are checked by the
 * service) and a black overlay opacity; solid and gradient backgrounds must
 * not carry either.
 */
const inputBackgroundFields = z.strictObject({
  type: z.enum(BACKGROUND_TYPES, "Choose a fill, gradient, blur, pattern or image background"),
  color: inputHex,
  gradientTo: inputHex,
  gradientAngle: angle,
  imageUrl: z.string().max(100).optional(),
  overlayOpacity: z.number().min(0, "Use 0% to 90%").max(MAX_OVERLAY, "Use 0% to 90%").optional(),
  pattern: z.enum(PATTERNS, "Choose a pattern").optional(),
  gradientType: z.enum(GRADIENT_TYPES).optional(),
  noise: z.boolean().optional(),
  animate: z.boolean().optional(),
});

/** `draft`: an image background may still be waiting for its image; nothing else is relaxed. */
const backgroundRules = (draft: boolean) => (bg: z.output<typeof inputBackgroundFields>, ctx: z.RefinementCtx) => {
  if (bg.type === "image") {
    if (bg.imageUrl === undefined ? !draft : !isMediaUrl(bg.imageUrl)) {
      ctx.addIssue({ code: "custom", path: ["imageUrl"], message: "Choose a background image from your library" });
    }
  } else if (bg.imageUrl !== undefined) {
    ctx.addIssue({ code: "custom", path: ["imageUrl"], message: "Only image backgrounds have an image" });
  }
  // A blur draws the avatar under the same overlay as an image.
  if (bg.type === "image" || bg.type === "blur") {
    if (bg.overlayOpacity === undefined) ctx.addIssue({ code: "custom", path: ["overlayOpacity"], message: "Choose how dark the overlay is" });
  } else if (bg.overlayOpacity !== undefined) {
    ctx.addIssue({ code: "custom", path: ["overlayOpacity"], message: "Only image and blur backgrounds have an overlay" });
  }
  if (bg.type === "pattern") {
    if (bg.pattern === undefined) ctx.addIssue({ code: "custom", path: ["pattern"], message: "Choose a pattern" });
  } else if (bg.pattern !== undefined) {
    ctx.addIssue({ code: "custom", path: ["pattern"], message: "Only pattern backgrounds have a pattern" });
  }
  if (bg.type !== "gradient") {
    if (bg.gradientType !== undefined) ctx.addIssue({ code: "custom", path: ["gradientType"], message: "Only gradients have a direction type" });
    if (bg.noise !== undefined) ctx.addIssue({ code: "custom", path: ["noise"], message: "Only gradients have a grain option" });
    if (bg.animate !== undefined) ctx.addIssue({ code: "custom", path: ["animate"], message: "Only gradients can be animated" });
  }
};

const libraryImage = (message: string) => z.string().max(100).refine(isMediaUrl, message).optional();

const inputHeader = z
  .strictObject({
    layout: z.enum(HEADER_LAYOUTS, "Choose one of the header layouts"),
    shape: z.enum(HEADER_SHAPES, "Choose one of the shapes").optional(),
    bannerUrl: libraryImage("Choose a banner image from your library"),
    logoUrl: libraryImage("Choose a logo from your library"),
  })
  .superRefine((h, ctx) => {
    if ((h.layout === "shape") !== (h.shape !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["shape"], message: h.layout === "shape" ? "Choose a shape" : "Only the Shape layout has a shape" });
    }
    if (h.layout !== "banner" && h.bannerUrl !== undefined) {
      ctx.addIssue({ code: "custom", path: ["bannerUrl"], message: "Only the Banner layout has a banner image" });
    }
  });

const inputSocial = z
  .strictObject({ color: z.enum(SOCIAL_COLORS, "Choose how the icons are colored").optional(), customColor: inputHex.optional(), outline: z.boolean().optional() })
  .superRefine((s, ctx) => {
    if ((s.color === "custom") !== (s.customColor !== undefined)) {
      ctx.addIssue({ code: "custom", path: ["customColor"], message: s.color === "custom" ? "Choose a color" : "Only a custom color has one" });
    }
  });

const themeInput = <B extends z.ZodType<z.output<typeof inputBackgroundFields>>>(background: B) =>
  z.strictObject({
    preset: z.enum(PRESET_IDS, "Choose one of the presets"),
    background,
    text: z.strictObject({ color: inputHex, muted: inputHex, title: inputHex.optional() }),
    accent: inputHex,
    button: z.strictObject({
      variant: z.enum(BUTTON_VARIANTS),
      color: inputHex,
      textColor: inputHex,
      radius: z.enum(RADII),
      shadow: z.enum(SHADOWS),
      borderWidth,
    }),
    font: z.strictObject({ body: z.enum(FONT_IDS), heading: z.enum(FONT_IDS), scale: z.enum(SCALES) }),
    layout: z.strictObject({ width: z.enum(WIDTHS), spacing: z.enum(SPACINGS), align: z.enum(ALIGNS) }),
    avatar: z.strictObject({ shape: z.enum(AVATAR_SHAPES), size: z.enum(AVATAR_SIZES), ring: z.boolean() }),
    header: inputHeader.optional(),
    social: inputSocial.optional(),
  });

export const themeInputSchema = themeInput(inputBackgroundFields.superRefine(backgroundRules(false)));

export type ThemeInput = z.output<typeof themeInputSchema>;

/**
 * A theme an unfinished draft may keep: `themeInputSchema`, except that an
 * image background may still be waiting for its image. It can be saved,
 * never published; publishing uses `themeInputSchema`.
 */
export const draftThemeSchema = themeInput(inputBackgroundFields.superRefine(backgroundRules(true)));
