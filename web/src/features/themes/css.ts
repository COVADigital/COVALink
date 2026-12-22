import type { CSSProperties } from "react";
import { stillUrl } from "@/features/media/layout.mjs";
import { isMediaUrl } from "@/lib/validation/media";
import { backgroundStops, buttonSurface, contrastRatio, GLASS_ALPHA, NOISE_ALPHA, patternInk, renderedImage } from "./contrast";
import { shapeMask } from "./header";
import type { FontId, PatternId, ThemeConfig } from "./schema";

export const FONT_LABELS: Record<FontId, string> = {
  inter: "Inter",
  manrope: "Manrope",
  "space-grotesk": "Space Grotesk",
  "dm-serif": "DM Serif Display",
  fraunces: "Fraunces",
  "jetbrains-mono": "JetBrains Mono",
  "dm-sans": "DM Sans",
  "bricolage-grotesque": "Bricolage Grotesque",
  nunito: "Nunito",
  lora: "Lora",
  "playfair-display": "Playfair Display",
  "space-mono": "Space Mono",
};

/**
 * Font stacks for the self-hosted Fontsource faces. The family names
 * are the ones declared by the imported Fontsource CSS
 * (components/profile/theme-fonts.ts); the fallbacks apply until the file
 * arrives (font-display: swap) or if it can't load.
 */
export const FONT_STACKS: Record<FontId, string> = {
  inter: "'Inter Variable', ui-sans-serif, system-ui, sans-serif",
  manrope: "'Manrope Variable', ui-sans-serif, system-ui, sans-serif",
  "space-grotesk": "'Space Grotesk Variable', ui-sans-serif, system-ui, sans-serif",
  "dm-serif": "'DM Serif Display', ui-serif, Georgia, serif",
  fraunces: "'Fraunces Variable', ui-serif, Georgia, serif",
  "jetbrains-mono": "'JetBrains Mono Variable', ui-monospace, monospace",
  "dm-sans": "'DM Sans Variable', ui-sans-serif, system-ui, sans-serif",
  "bricolage-grotesque": "'Bricolage Grotesque Variable', ui-sans-serif, system-ui, sans-serif",
  nunito: "'Nunito Variable', ui-sans-serif, system-ui, sans-serif",
  lora: "'Lora Variable', ui-serif, Georgia, serif",
  "playfair-display": "'Playfair Display Variable', ui-serif, Georgia, serif",
  "space-mono": "'Space Mono', ui-monospace, monospace",
};

const RADIUS = { none: "0px", sm: "6px", md: "12px", lg: "18px", full: "999px" } as const;
const WIDTH = { narrow: "28rem", normal: "36rem", wide: "44rem" } as const;
const GAP = { compact: "0.5rem", normal: "0.75rem", relaxed: "1.125rem" } as const;
const SCALE = { sm: "15px", md: "16px", lg: "17.5px" } as const;
const AVATAR = { sm: "72px", md: "96px", lg: "120px" } as const;
const AVATAR_RADIUS = { circle: "999px", rounded: "24%", square: "6px" } as const;

const SHADOW_STRONG = "0 2px 4px rgb(0 0 0 / 0.2), 0 12px 28px -4px rgb(0 0 0 / 0.38)";

/**
 * Grain: one fixed, hand-written SVG (fractal noise in greyscale) drawn at
 * `NOISE_ALPHA` over a gradient. A constant `data:` image, never built from
 * theme data; the contrast model uses the same alpha.
 */
const NOISE_SVG =
  "<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'>" +
  "<filter id='n' x='0' y='0' width='100%' height='100%'><feTurbulence type='fractalNoise' baseFrequency='0.8' numOctaves='2' stitchTiles='stitch'/>" +
  "<feColorMatrix type='saturate' values='0'/></filter>" +
  `<rect width='100%' height='100%' filter='url(#n)' opacity='${NOISE_ALPHA}'/></svg>`;
export const NOISE_LAYER = `url("data:image/svg+xml,${encodeURIComponent(NOISE_SVG)}") 0 0 / 160px 160px`;

const HEX_INK = /^#[0-9a-f]{6}$/;

/**
 * Blobs: a fixed, hand-written SVG of rounded shapes whose only variable part
 * is the ink, a validated `#rrggbb`. It is encoded as a whole, so nothing but
 * those six hex digits can differ between two themes.
 */
export function blobsLayer(ink: string): string {
  if (!HEX_INK.test(ink)) throw new Error("blobs: ink is not a #rrggbb color");
  const svg =
    "<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'>" +
    `<g fill='${ink}'><path d='M22 38C14 22 34 8 52 14c18 6 24 24 12 38-10 12-34 12-42-14z'/>` +
    "<path d='M112 20c16-6 36 6 34 24-2 16-22 24-36 14-12-8-14-30 2-38z'/>" +
    "<path d='M80 96c18-8 40 4 40 24s-24 32-42 22c-16-10-16-38 2-46z'/>" +
    "<path d='M14 112c12-10 30-2 30 14s-18 26-30 14c-8-8-8-20 0-28z'/></g></svg>";
  return `url("data:image/svg+xml,${encodeURIComponent(svg)}") 0 0 / 160px 160px`;
}

/** Pattern layers over the color, from fixed templates; `ink` is a validated `#rrggbb`. */
const PATTERN_LAYERS: Record<PatternId, (ink: string) => string> = {
  grid: (ink) => `linear-gradient(${ink} 1px, transparent 1px) 0 0 / 24px 24px, linear-gradient(90deg, ${ink} 1px, transparent 1px) 0 0 / 24px 24px`,
  stripes: (ink) => `repeating-linear-gradient(135deg, ${ink} 0px, ${ink} 10px, transparent 10px, transparent 24px)`,
  blobs: blobsLayer,
  checker: (ink) => `conic-gradient(${ink} 25%, transparent 25% 50%, ${ink} 50% 75%, transparent 75%) 0 0 / 32px 32px`,
};

/** The `background` value a pattern draws on `color`; the editor's pattern tiles use it too. */
export const patternBackground = (pattern: PatternId, color: string) => `${PATTERN_LAYERS[pattern](patternInk(color))}, ${color}`;

/** Only `#rrggbb` reaches here (enforced by storedThemeSchema), so values are safe in CSS. */
function alpha(hex: string, a: number): string {
  const v = Math.round(a * 255).toString(16).padStart(2, "0");
  return `${hex}${v}`;
}

/** Brand logos are only black or white: whichever has more contrast with the button where it has least. */
function logoColor(theme: ThemeConfig): string {
  const surfaces = new Set(backgroundStops(theme).map((stop) => buttonSurface(theme, stop)));
  const worst = (color: string) => Math.min(...[...surfaces].map((s) => contrastRatio(color, s)));
  return worst("#ffffff") > worst("#000000") ? "#ffffff" : "#000000";
}

/**
 * Converts a validated theme into CSS custom properties consumed by the
 * public profile primitives (`.pp-*` classes in globals.css). Every value is
 * a lookup-table entry, a validated `#rrggbb` color or a bounded integer, and
 * the result is a React style object, never CSS text.
 *
 * An image background is drawn only for an exact uploaded-media
 * URL (`/media/{uuid}.webp`: lowercase hex, dashes and `.webp`, nothing that
 * can break out of `url("…")`): a uniform black overlay at the stored
 * opacity over the image (cover, centered, no repeat) over the background
 * color, which shows while the image loads. Any other stored image URL is
 * never put into CSS; that theme shows its background color.
 *
 * A blur background draws `blurImage` (the avatar) blurred under the overlay,
 * through the `--pp-blur-image` property and the `.pp-root[data-blur]` rules; it
 * is used only as an exact uploaded-media URL, so an external avatar never
 * reaches CSS and the page then shows the overlaid color.
 *
 * On a wide page `photo` (the large picture of the header) is drawn blurred beside the
 * column, through `--pp-photo` and the `.pp-root[data-photo]` rules; the same URL rule applies.
 *
 * All use the image's still first frame: a wallpaper never moves.
 */
export function themeToStyle(theme: ThemeConfig, opts: { blurImage?: string; photo?: string } = {}): CSSProperties {
  const { background: bg, button: btn } = theme;
  const image = renderedImage(bg);
  const overlay = `rgb(0 0 0 / ${Number(bg.overlayOpacity.toFixed(4))})`;
  const blurImage = bg.type === "blur" && isMediaUrl(opts.blurImage) ? opts.blurImage : undefined;
  let background: string;
  if (image) background = `linear-gradient(${overlay}, ${overlay}), url("${stillUrl(image)}") center / cover no-repeat ${bg.color}`;
  else if (bg.type === "blur") background = `linear-gradient(${overlay}, ${overlay}), ${bg.color}`;
  else if (bg.type === "pattern" && bg.pattern) background = patternBackground(bg.pattern, bg.color);
  else if (bg.type === "gradient") {
    const stops = `${bg.color}, ${bg.gradientTo}`;
    const gradient = bg.gradientType === "radial" ? `radial-gradient(circle at 50% 0%, ${stops})` : `linear-gradient(${bg.gradientAngle}deg, ${stops})`;
    background = bg.noise ? `${NOISE_LAYER}, ${gradient}` : gradient;
  } else background = bg.color;

  let btnBg: string;
  let btnBorder: string;
  switch (btn.variant) {
    case "fill":
      btnBg = btn.color;
      btnBorder = btn.color;
      break;
    case "outline":
      btnBg = "transparent";
      btnBorder = btn.color;
      break;
    case "soft":
      btnBg = btn.color;
      btnBorder = "transparent";
      break;
    case "glass":
      btnBg = alpha(btn.color, GLASS_ALPHA);
      btnBorder = alpha(btn.color, 0.35);
      break;
  }

  const shadow =
    btn.shadow === "hard"
      ? `4px 4px 0 0 ${theme.text.color}`
      : btn.shadow === "soft"
        ? "0 1px 2px rgb(0 0 0 / 0.08), 0 6px 16px -6px rgb(0 0 0 / 0.18)"
        : btn.shadow === "strong"
          ? SHADOW_STRONG
          : "none";

  return {
    "--pp-bg": background,
    ...(bg.type === "blur" ? { "--pp-blur-overlay": overlay } : {}),
    ...(blurImage ? { "--pp-blur-image": `url("${stillUrl(blurImage)}")` } : {}),
    ...(isMediaUrl(opts.photo) ? { "--pp-photo": `url("${stillUrl(opts.photo)}")` } : {}),
    // Only a picture looks different blurred; other backdrops skip the cost.
    ...(image || (bg.type === "pattern" && bg.pattern) ? { "--pp-backdrop": "blur(40px)" } : {}),
    "--pp-text": theme.text.color,
    "--pp-title": theme.text.title ?? theme.text.color,
    ...(bg.type === "gradient" && bg.animate ? { "--pp-bg-size": bg.noise ? "160px 160px, 200% 200%" : "200% 200%" } : {}),
    "--pp-muted": theme.text.muted,
    "--pp-accent": theme.accent,
    "--pp-btn-bg": btnBg,
    "--pp-btn-text": btn.textColor,
    "--logo": logoColor(theme),
    "--pp-btn-border": btnBorder,
    "--pp-btn-border-width": `${btn.variant === "outline" ? Math.max(1, btn.borderWidth) : btn.borderWidth}px`,
    "--pp-btn-radius": RADIUS[btn.radius],
    "--pp-btn-shadow": shadow,
    "--pp-btn-blur": btn.variant === "glass" ? "blur(12px)" : "none",
    "--pp-font-body": FONT_STACKS[theme.font.body],
    "--pp-font-heading": FONT_STACKS[theme.font.heading],
    "--pp-font-size": SCALE[theme.font.scale],
    "--pp-width": WIDTH[theme.layout.width],
    "--pp-gap": GAP[theme.layout.spacing],
    "--pp-align": theme.layout.align,
    "--pp-items": theme.layout.align === "left" ? "flex-start" : "center",
    "--pp-avatar-size": AVATAR[theme.avatar.size],
    "--pp-avatar-radius": AVATAR_RADIUS[theme.avatar.shape],
    "--pp-avatar-ring": theme.avatar.ring ? `0 0 0 3px ${theme.accent}` : "none",
    ...(theme.header?.layout === "shape" ? { "--pp-shape": shapeMask(theme.header.shape ?? "loop") } : {}),
  } as CSSProperties;
}
