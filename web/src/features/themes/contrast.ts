/**
 * WCAG 2.x contrast checks for profile themes. Pure and isomorphic:
 * the editor shows the warnings live and the server enforces them on publish.
 *
 * Blending model (matches `themeToStyle`):
 * - The page background is the solid color, or every color a gradient paints
 *   along its sRGB blend (which can pass darker or brighter than both ends); a
 *   button or text can sit over any part of it, so the worst color wins, and,
 *   as over an image, a color whose luminance falls within the gradient's range
 *   is scored 1:1.
 * - `fill`/`soft` buttons are opaque `button.color`.
 * - `outline` buttons are transparent: their text sits on the page stop.
 * - `glass` buttons are `button.color` at 16% alpha over the page stop. The
 *   backdrop blur is not modelled.
 * - Uploaded image backgrounds are drawn under a black overlay
 *   of opacity `o`, so every page pixel lies between `#000000` and the
 *   brightest possible pixel, gray `round(255 × (1 − o))`. Those are the two
 *   stops. Because an image can contain every luminance in between, a color
 *   whose luminance falls between the two surfaces it is checked against
 *   has no guaranteed contrast and is scored 1:1. External image URLs
 *   aren't rendered, so their themes use `background.color` as before.
 * - A blur background draws the avatar, which can be any image, so it always
 *   follows the image rule with its overlay, whether or not an avatar exists.
 * - A pattern draws ink (black or white by the background's lightness) at
 *   `PATTERN_ALPHA` over the color: the page is the color and that ink.
 * - Grain draws noise at up to `NOISE_ALPHA`, so each gradient stop can be
 *   anywhere between itself darkened and lightened by that much (themeToStyle
 *   draws exactly these constants). Radial gradients have the same stops.
 */

import { isMediaUrl } from "@/lib/validation/media";

export interface ContrastTheme {
  background: { type: string; color: string; gradientTo: string; imageUrl?: string; overlayOpacity?: number; noise?: boolean; gradientType?: string; pattern?: string };
  text: { color: string; muted: string; title?: string };
  accent: string;
  button: { variant: string; color: string; textColor: string };
}

/** Theme field a problem is reported against (dot path under `theme`). */
export type ContrastField = "text.color" | "text.muted" | "text.title" | "button.textColor" | "button.color" | "accent";

export interface ContrastIssue {
  field: ContrastField;
  ratio: number;
  required: number;
  message: string;
}

export const TEXT_CONTRAST = 4.5;
export const NON_TEXT_CONTRAST = 3;
export const GLASS_ALPHA = 0.16;
export const PATTERN_ALPHA = 0.12;
export const NOISE_ALPHA = 0.1;

const HEX = /^#[0-9a-f]{6}$/i;

function channels(hex: string): [number, number, number] {
  if (!HEX.test(hex)) throw new Error(`contrast: not a #rrggbb color: ${hex}`);
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
}

/** WCAG relative luminance of an sRGB `#rrggbb` color. */
export function relativeLuminance(hex: string): number {
  const [r, g, b] = channels(hex).map((c) => {
    const v = c / 255;
    return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** WCAG contrast ratio, from 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

/** `fg` at `alpha` composited over opaque `bg`. */
export function blend(fg: string, bg: string, alpha: number): string {
  const f = channels(fg);
  const b = channels(bg);
  return `#${f.map((c, i) => Math.round(c * alpha + b[i] * (1 - alpha)).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * The image URL a background renders, or null. Only an image background with
 * an exact uploaded-media URL draws an image (themeToStyle uses the same rule).
 */
export function renderedImage(bg: ContrastTheme["background"]): string | null {
  return bg.type === "image" && isMediaUrl(bg.imageUrl) ? bg.imageUrl : null;
}

/** Blur backgrounds and rendered images can show any luminance, so they are scored by the image rule. */
export const usesImageRule = (bg: ContrastTheme["background"]): boolean => bg.type === "blur" || renderedImage(bg) !== null;

/** The pattern ink on a background color: black on light colors, white on dark ones, at `PATTERN_ALPHA`. */
export function patternInk(color: string): string {
  return blend(relativeLuminance(color) > 0.18 ? "#000000" : "#ffffff", color, PATTERN_ALPHA);
}

/** The darkest and brightest pixel an image can have under a black overlay of `opacity`. */
export function imageExtremes(opacity: number): [string, string] {
  // round(255 × (1 − o)), computed on a 6-decimal value so float noise (1 − 0.9 = 0.0999…) can't round the brightest pixel down.
  const v = Math.round(Number((255 * (1 - opacity)).toFixed(6))).toString(16).padStart(2, "0");
  return ["#000000", `#${v}${v}${v}`];
}

export function backgroundStops(theme: ContrastTheme): string[] {
  const bg = theme.background;
  if (usesImageRule(bg)) return imageExtremes(bg.overlayOpacity ?? 0);
  if (bg.type === "pattern") return [bg.color, patternInk(bg.color)];
  if (bg.type !== "gradient") return [bg.color];
  // The page blends hex stops in sRGB, which can pass darker or brighter than both ends (red to green dips to brown),
  // so take every color it can paint: the color at each point where a channel rounds to its next value, and between them.
  // Points are exact fractions [p, q] (q > 0) so channels that round at the same point aren't split by float error.
  const [from, to] = [channels(bg.color), channels(bg.gradientTo)];
  const at = ([p, q]: [number, number]) =>
    `#${from.map((a, i) => Math.floor((2 * (a * q + (to[i] - a) * p) + q) / (2 * q)).toString(16).padStart(2, "0")).join("")}`;
  const cuts: [number, number][] = [[0, 1], [1, 1]];
  from.forEach((a, i) => {
    const d = to[i] - a;
    // Channel i reaches v + 0.5 at t = (2v + 1 - 2a) / 2d.
    for (let v = Math.min(a, to[i]); v < Math.max(a, to[i]); v++) cuts.push(d > 0 ? [2 * v + 1 - 2 * a, 2 * d] : [2 * a - 2 * v - 1, -2 * d]);
  });
  cuts.sort(([p1, q1], [p2, q2]) => p1 * q2 - p2 * q1);
  const painted = cuts.flatMap(([p, q], i) => {
    if (i === 0) return [at([p, q])];
    const [pp, pq] = cuts[i - 1];
    return [at([pp * q + p * pq, 2 * pq * q]), at([p, q])];
  });
  const stops = [...new Set(painted)];
  return bg.noise ? stops.flatMap((s) => [blend("#000000", s, NOISE_ALPHA), blend("#ffffff", s, NOISE_ALPHA)]) : stops;
}

export function buttonSurface(theme: ContrastTheme, pageStop: string): string {
  switch (theme.button.variant) {
    case "outline":
      return pageStop;
    case "glass":
      return blend(theme.button.color, pageStop, GLASS_ALPHA);
    default:
      return theme.button.color;
  }
}

/** How much a button's own surface stands out from the page where it stands out most, as a contrast ratio. An outline button has none. */
export function buttonStandout(theme: ContrastTheme): number {
  return Math.max(...backgroundStops(theme).map((stop) => contrastRatio(buttonSurface(theme, stop), stop)));
}

const LABELS: Record<ContrastField, string> = {
  "text.color": "Text",
  "text.muted": "Muted text",
  "text.title": "The title",
  "button.textColor": "Button text",
  "button.color": "The outline button border",
  accent: "The accent (link underlines, focus rings)",
};

const AGAINST: Record<ContrastField, string> = {
  "text.color": "the background",
  "text.muted": "the background",
  "text.title": "the background",
  "button.textColor": "the button",
  "button.color": "the background",
  accent: "the background",
};

const fmt = (n: number) => (Math.floor(n * 100) / 100).toFixed(2);

/** All contrast problems of a theme; empty when it can be published. */
export function themeContrastIssues(theme: ContrastTheme): ContrastIssue[] {
  const stops = backgroundStops(theme);
  const image = usesImageRule(theme.background);
  // An image, and a gradient, take every luminance between their extremes.
  const continuous = image || theme.background.type === "gradient";
  const worst = (fg: (stop: string) => [string, string]) => {
    const pairs = stops.map(fg);
    const ratio = Math.min(...pairs.map(([f, s]) => contrastRatio(f, s)));
    if (!continuous) return ratio;
    const surfaces = pairs.map(([, s]) => relativeLuminance(s));
    const l = relativeLuminance(pairs[0][0]);
    return l >= Math.min(...surfaces) && l <= Math.max(...surfaces) ? 1 : ratio;
  };
  const checks: [ContrastField, number, number][] = [
    ["text.color", worst((s) => [theme.text.color, s]), TEXT_CONTRAST],
    ["text.muted", worst((s) => [theme.text.muted, s]), TEXT_CONTRAST],
    ...(theme.text.title === undefined ? [] : [["text.title", worst((s) => [theme.text.title!, s]), TEXT_CONTRAST] as [ContrastField, number, number]]),
    ["button.textColor", worst((s) => [theme.button.textColor, buttonSurface(theme, s)]), TEXT_CONTRAST],
    ["accent", worst((s) => [theme.accent, s]), NON_TEXT_CONTRAST],
  ];
  // An outline button's border is its only boundary; other variants have a filled surface and a text label.
  if (theme.button.variant === "outline") checks.push(["button.color", worst((s) => [theme.button.color, s]), NON_TEXT_CONTRAST]);

  const against = (field: ContrastField) =>
    image && AGAINST[field] === "the background" ? "the darkest or brightest part of the background image" : AGAINST[field];
  return checks
    .filter(([, ratio, required]) => ratio < required)
    .map(([field, ratio, required]) => ({
      field,
      ratio,
      required,
      message: `${LABELS[field]} contrast is ${fmt(ratio)}:1 against ${against(field)}; it needs at least ${required}:1.`,
    }));
}

/** Issues keyed as `theme.<field>` messages, the shape `AppError.fieldErrors` carries. */
export function contrastFieldErrors(issues: ContrastIssue[]): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  for (const i of issues) (out[`theme.${i.field}`] ??= []).push(i.message);
  return out;
}

/** Below this a filled button without a shadow all but disappears into the page. */
const FAINT_BUTTON = 1.08;

/** What is hard to read or see in a look, or null when nothing is. */
export function contrastProblem(theme: ContrastTheme & { button: { shadow: string } }): string | null {
  const field = themeContrastIssues(theme)[0]?.field;
  if (field === "button.textColor") return "The text on your buttons is hard to read";
  if (field === "button.color") return "Your button outlines are hard to see";
  if (field === "accent") return "Your accent color is hard to see on the background";
  if (field) return "Some of your text is hard to read on the background";
  const filled = theme.button.variant === "fill" || theme.button.variant === "soft";
  return filled && theme.button.shadow === "none" && buttonStandout(theme) < FAINT_BUTTON ? "Your buttons blend into the background" : null;
}
