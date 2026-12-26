import { backgroundStops, blend, contrastRatio, themeContrastIssues } from "./contrast";
import { getPreset } from "./presets";
import { PATTERNS, RADII, SHADOWS, FONT_IDS, themeInputSchema, type ThemeInput } from "./schema";
import { buttonForVariant } from "./buttons";

/**
 * A random but always publishable look for the editor's Shuffle button. Pure:
 * every choice comes from fixed palettes and token sets through `rng`, never
 * from free text, so the result is a normal strict theme input. Layout,
 * avatar and header settings are kept; the background is never an image or a blur
 * (those need an upload or an avatar). The first candidate that passes the
 * input schema and the contrast policy wins; after `TRIES` misses, the Custom
 * preset is the answer.
 */

const TRIES = 40;
const INK = "#111827";
const PAPER = "#f8fafc";

/** Background color pairs: light, mid and dark. */
const PALETTES = [
  ["#fafafa", "#e4e4e7"],
  ["#ffffff", "#dbeafe"],
  ["#fde68a", "#fca5a5"],
  ["#bfdbfe", "#c7d2fe"],
  ["#fbcfe8", "#fed7aa"],
  ["#ecfccb", "#a7f3d0"],
  ["#0b1020", "#1a1f3c"],
  ["#064e3b", "#134e4a"],
  ["#1e1b4b", "#701a75"],
  ["#0f172a", "#334155"],
  ["#2e1065", "#831843"],
  ["#050505", "#171717"],
] as const;

const ACCENTS = ["#2563eb", "#c2410c", "#7c3aed", "#0f766e", "#be123c", "#a3e635", "#f472b6", "#7dd3fc", "#fbbf24"] as const;
const ANGLES = [0, 45, 90, 135, 160, 180, 200, 225, 270, 315] as const;
const VARIANTS = ["fill", "outline", "glass"] as const;

type Rng = () => number;
const pick = <T>(items: readonly T[], rng: Rng): T => items[Math.min(items.length - 1, Math.floor(rng() * items.length))];

/** Near-black or near-white, whichever reads better on every surface. */
function readable(surfaces: string[]): string {
  const worst = (c: string) => Math.min(...surfaces.map((s) => contrastRatio(c, s)));
  return worst(INK) >= worst(PAPER) ? INK : PAPER;
}

/** One random look, not yet checked against the schema or the contrast policy. */
export function randomLook(current: ThemeInput, rng: Rng): ThemeInput {
  const [color, gradientTo] = pick(PALETTES, rng);
  const kind = pick(["solid", "gradient", "gradient", "pattern"] as const, rng);
  const background: ThemeInput["background"] = { type: kind, color, gradientTo, gradientAngle: pick(ANGLES, rng) };
  if (kind === "gradient") {
    if (rng() < 0.3) background.gradientType = "radial";
    if (rng() < 0.3) background.noise = true;
  } else if (kind === "pattern") {
    background.pattern = pick(PATTERNS, rng);
  }

  const probe = { background, text: { color: INK, muted: INK }, accent: INK, button: { variant: "fill", color: INK, textColor: INK } };
  const stops = backgroundStops(probe);
  const text = readable(stops);
  const variant = pick(VARIANTS, rng);
  const accent = pick(ACCENTS, rng);
  // A filled button takes an accent; an outline or glass button is drawn in the text color on the page.
  const buttonColor = variant === "fill" ? accent : text;
  const buttonText = variant === "fill" ? readable([accent]) : text;
  const body = pick(FONT_IDS, rng);

  return {
    preset: "custom",
    background,
    text: { color: text, muted: blend(text, stops[0], 0.8) },
    accent,
    // The same reset the Buttons panel applies, so Shuffle never sets a value the panel hides.
    button: buttonForVariant(
      { variant, color: buttonColor, textColor: buttonText, radius: pick(RADII, rng), shadow: pick(SHADOWS, rng), borderWidth: pick([0, 1, 2], rng) },
      variant,
    ),
    font: { body, heading: rng() < 0.5 ? body : pick(FONT_IDS, rng), scale: current.font.scale },
    layout: { ...current.layout },
    avatar: { ...current.avatar },
    ...(current.header ? { header: current.header } : {}),
  };
}

export function shuffleTheme(current: ThemeInput, rng: Rng = Math.random): ThemeInput {
  for (let i = 0; i < TRIES; i++) {
    const parsed = themeInputSchema.safeParse(randomLook(current, rng));
    if (!parsed.success) continue;
    // The shared policy: the same check the editor shows and publishing enforces.
    if (themeContrastIssues(parsed.data).length === 0) return parsed.data;
  }
  return { ...getPreset("custom").theme, layout: { ...current.layout }, avatar: { ...current.avatar }, ...(current.header ? { header: current.header } : {}) };
}
