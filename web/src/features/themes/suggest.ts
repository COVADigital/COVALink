import { blend, buttonStandout, buttonSurface, contrastRatio, contrastProblem, relativeLuminance } from "./contrast";
import { hexToHsv } from "./hsv";
import { matchThemeToBackground } from "./match";
import { THEME_PRESETS } from "./presets";
import { HEADLINE_FONT_IDS, themeInputSchema, type FontId, type ThemeInput } from "./schema";
import { randomLook } from "./shuffle";
import { socialInkWarning } from "./social";

/**
 * "Looks for you": ready-made looks ranked for one page by a fixed, readable
 * score (no trained model, nothing sent anywhere). Pure and seeded, so the same
 * page always gets the same looks. Layout, avatar, header, text size and social
 * icon colors are kept; every look passes the input schema and contrast policy.
 */

/** What a page's links and blocks say it is for; `general` when that isn't clear. */
export type PageKind = "music" | "video" | "shop" | "writing" | "work" | "general";

export interface LookInput {
  current: ThemeInput;
  /** Main photo colors, most common first; empty without a readable photo. */
  colors: readonly string[];
  /** Average lightness of the photo, 0 to 1; null without one. */
  brightness: number | null;
  kind: PageKind;
  /** Anything that identifies the page; decides the random looks. */
  seed: string;
}

export interface Look {
  theme: ThemeInput;
  reason: string;
}

type Term = "color" | "brightness" | "kind" | "readable" | "fresh";
const WEIGHTS: Record<Term, number> = { color: 0.35, brightness: 0.2, kind: 0.2, readable: 0.15, fresh: 0.1 };
/** A term must score this much to be given as the reason. */
const REASON_MIN = 0.6;
/** How much a look loses for resembling one already picked. */
const SAMENESS = 0.5;
/** Closer than this to one already picked is the same look again: the same colors in another font or corner. */
const DISTINCT = 0.25;
const RANDOM_LOOKS = 70;
/** Random looks give way to designed ones that fit about as well. */
const RANDOM_HANDICAP = 0.2;

const KINDS: Record<Exclude<PageKind, "general">, { reason: string; fonts: readonly FontId[]; radii: readonly string[]; variants: readonly string[] }> = {
  music: { reason: "Suits a music page", fonts: ["space-grotesk", "bricolage-grotesque", "fraunces", "playfair-display"], radii: ["lg", "full"], variants: ["fill", "glass"] },
  video: { reason: "Suits a video page", fonts: ["space-grotesk", "bricolage-grotesque", "nunito", "manrope"], radii: ["lg", "full"], variants: ["fill"] },
  shop: { reason: "Suits a shop", fonts: ["inter", "dm-sans", "manrope", "nunito"], radii: ["sm", "md"], variants: ["fill"] },
  writing: { reason: "Suits a writer's page", fonts: ["lora", "dm-serif", "fraunces", "playfair-display"], radii: ["none", "sm"], variants: ["outline"] },
  work: { reason: "Suits a work page", fonts: ["inter", "manrope", "dm-sans"], radii: ["none", "sm", "md"], variants: ["fill", "outline"] },
};

/** A repeatable random source for `seed` (FNV-1a into mulberry32). */
function seeded(seed: string): () => number {
  let h = 2166136261;
  for (let i = 0; i < seed.length; i++) h = Math.imul(h ^ seed.charCodeAt(i), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp = (v: number) => Math.min(1, Math.max(0, v));
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);

/** Lightness as the eye sees it, 0 to 1. */
const lightness = (hex: string) => {
  const [r, g, b] = rgb(hex);
  return 0.299 * r + 0.587 * g + 0.114 * b;
};

/** 0 for the same hue and strength, 1 for clearly different ones; two greys match whatever their lightness. */
function hueDistance(a: string, b: string): number {
  const point = (hex: string) => {
    const [h, s, v] = hexToHsv(hex);
    const angle = (h * Math.PI) / 180;
    return [s * v * Math.cos(angle), s * v * Math.sin(angle)];
  };
  const [p, q] = [point(a), point(b)];
  return clamp(2 * Math.hypot(p[0] - q[0], p[1] - q[1]));
}

/** 0 for the same color, 1 for clearly different ones. */
const colorDistance = (a: string, b: string) => {
  const [p, q] = [rgb(a), rgb(b)];
  return clamp(1.5 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]));
};

const far = (bg: ThemeInput["background"]) => (bg.type === "gradient" ? bg.gradientTo : bg.color);
const pageLightness = ({ background: bg }: ThemeInput) => (lightness(bg.color) + lightness(far(bg))) / 2;

/** How different two looks are, 0 to 1. */
export function lookDistance(a: ThemeInput, b: ThemeInput): number {
  // An uploaded or blurred picture isn't its fallback color, so it differs from any drawn background.
  const drawn = (t: ThemeInput) => t.background.type !== "image" && t.background.type !== "blur";
  const page = drawn(a) && drawn(b) ? (colorDistance(a.background.color, b.background.color) + colorDistance(far(a.background), far(b.background))) / 2 : 1;
  return (
    0.5 * page +
    0.2 * colorDistance(a.button.color, b.button.color) +
    0.1 * Number(a.button.variant !== b.button.variant) +
    0.1 * Number(a.button.radius !== b.button.radius) +
    0.1 * Number(a.font.heading !== b.font.heading)
  );
}

/** The backgrounds and colors one photo color gives: soft, deep, plain and a fade. */
function photoColorings(color: string, base: ThemeInput): Pick<ThemeInput, "background" | "text" | "accent" | "button">[] {
  const button = { ...base.button, variant: "fill" as const, borderWidth: 0 };
  const plain = (bg: string) => ({ type: "solid" as const, color: bg, gradientTo: bg, gradientAngle: 180 });
  const label = contrastRatio(color, "#ffffff") >= contrastRatio(color, "#111827") ? "#ffffff" : "#111827";
  const soft = blend(color, "#ffffff", 0.12);
  const deep = blend(color, "#0b0b0f", 0.16);
  const fade = { type: "gradient" as const, color, gradientTo: blend(color, relativeLuminance(color) > 0.35 ? "#ffffff" : "#000000", 0.45), gradientAngle: 180 };
  return [
    { background: plain(soft), text: { color: "#111827", muted: blend("#111827", soft, 0.8) }, accent: color, button: { ...button, color, textColor: label } },
    { background: plain(deep), text: { color: "#f8fafc", muted: blend("#f8fafc", deep, 0.8) }, accent: color, button: { ...button, color, textColor: label } },
    ...[plain(color), fade].map((background) => {
      const { text, accent, button: matched } = matchThemeToBackground({ ...base, background, text: { color: base.text.color, muted: base.text.muted }, button });
      return { background, text, accent, button: matched };
    }),
  ];
}

interface Candidate {
  theme: ThemeInput;
  handicap: number;
  /** Built from a photo color, so it can be said to go with the photo. */
  fromPhoto: boolean;
}

function candidates({ current, colors, seed }: LookInput): Candidate[] {
  const kept = { layout: { ...current.layout }, avatar: { ...current.avatar }, ...(current.header ? { header: current.header } : {}), ...(current.social ? { social: current.social } : {}) };
  // A hard shadow is drawn in the text color; on a button of that color it only blurs the shape.
  const shadowOf = ({ text, button }: ThemeInput) => (button.shadow === "hard" && contrastRatio(text.color, button.color) < 1.5 ? "none" : button.shadow);
  const own = (t: ThemeInput): ThemeInput => ({ ...t, ...kept, font: { ...t.font, scale: current.font.scale }, button: { ...t.button, shadow: shadowOf(t) } });
  const presets = THEME_PRESETS.map((p) => p.theme);
  const colorings = colors.flatMap((c) => photoColorings(c, current));
  const rng = seeded(seed);
  return [
    ...presets.map((p) => ({ theme: own(p), handicap: 0, fromPhoto: false })),
    ...presets.flatMap((p) =>
      colorings.map((c) => ({
        theme: own({ ...p, ...c, preset: "custom", button: { ...c.button, radius: p.button.radius, shadow: p.button.shadow } }),
        handicap: 0,
        fromPhoto: true,
      })),
    ),
    ...Array.from({ length: RANDOM_LOOKS }, () => ({ theme: own(randomLook(current, rng)), handicap: RANDOM_HANDICAP, fromPhoto: false })),
  ];
}

/** Each signal from 0 to 1; a signal the page can't give is left out. */
function termsOf(theme: ThemeInput, { current, colors, brightness, kind }: LookInput): Partial<Record<Term, number>> {
  const { background: bg, button, text } = theme;
  const fit = (c: string) => 1 - Math.min(...colors.map((p) => hueDistance(c, p)));
  const ends = [bg.color, far(bg)];
  // The ends are enough to rank by, and more than 7:1 (WCAG AAA) earns nothing extra; the full policy decides later.
  const contrast = Math.min(...ends.flatMap((end) => [contrastRatio(text.color, end), contrastRatio(text.muted, end), contrastRatio(button.textColor, buttonSurface(theme, end))]));
  // A filled button should look like one; nothing is gained past 3:1. An outline's border is held to that anyway.
  const standout = button.variant === "outline" ? 1 : clamp((buttonStandout(theme) - 1) / 2);
  const suits = kind === "general" ? null : KINDS[kind];
  return {
    ...(colors.length ? { color: 0.6 * ((fit(bg.color) + fit(far(bg))) / 2) + 0.4 * Math.max(fit(button.color), fit(theme.accent)) } : {}),
    ...(brightness === null ? {} : { brightness: 1 - Math.abs(pageLightness(theme) - brightness) }),
    ...(suits
      ? { kind: (Number(suits.fonts.includes(theme.font.heading)) + Number(suits.radii.includes(button.radius)) + Number(suits.variants.includes(button.variant))) / 3 }
      : {}),
    readable: 0.7 * clamp((contrast - 4.5) / 2.5) + 0.3 * standout,
    fresh: lookDistance(theme, current),
  };
}

/** What a term says about a look, or null when it wouldn't be true of it. */
function reasonFor(term: Term, { theme, fromPhoto }: Candidate, { brightness, kind }: LookInput): string | null {
  switch (term) {
    case "color":
      return fromPhoto ? "Goes with your photo" : null;
    case "brightness": {
      const page = pageLightness(theme);
      if (brightness! < 0.45 && page < 0.45) return "Dark, like your photo";
      return brightness! > 0.55 && page > 0.55 ? "Light, like your photo" : null;
    }
    case "kind":
      return kind === "general" ? null : KINDS[kind].reason;
    case "readable":
      return "Easy to read";
    default:
      return "A change of style";
  }
}

const FALLBACK = "Fresh and readable";

/**
 * Up to `count` looks, best first and each unlike the ones before it. Asking for
 * more keeps the earlier ones in place.
 */
export function suggestLooks(input: LookInput, count: number): Look[] {
  let pool = candidates(input)
    .filter(({ theme }) => lookDistance(theme, input.current) > 0.05)
    .map((c) => {
      const terms = Object.entries(termsOf(c.theme, input)) as [Term, number][];
      const weight = terms.reduce((sum, [t]) => sum + WEIGHTS[t], 0);
      return { ...c, terms, score: terms.reduce((sum, [t, v]) => sum + WEIGHTS[t] * v, 0) / weight - c.handicap, nearest: 0 };
    });
  const iconColor = input.current.social?.color === "custom" ? input.current.social.customColor : undefined;
  const looks: Look[] = [];
  while (looks.length < count && pool.length) {
    const best = pool.reduce((a, b) => (b.score - SAMENESS * b.nearest > a.score - SAMENESS * a.nearest ? b : a));
    pool = pool.filter((c) => c !== best);
    // A look has to pass the checks behind the other tips. Checked only when picked: the contrast policy walks every color of a gradient.
    const parsed = themeInputSchema.safeParse(best.theme);
    if (!parsed.success || contrastProblem(parsed.data) || HEADLINE_FONT_IDS.includes(parsed.data.font.body)) continue;
    // A fixed icon color has to show on the new buttons too.
    if (iconColor && socialInkWarning(parsed.data, iconColor)) continue;
    const told = best.terms
      .filter(([, v]) => v >= REASON_MIN)
      .sort(([a, x], [b, y]) => WEIGHTS[b] * y - WEIGHTS[a] * x)
      .flatMap(([t]) => reasonFor(t, best, input) ?? []);
    // The strongest reason not already given among the four shown together.
    const recent = looks.slice(looks.length - (looks.length % 4)).map((l) => l.reason);
    looks.push({ theme: parsed.data, reason: told.find((r) => !recent.includes(r)) ?? told[0] ?? FALLBACK });
    for (const c of pool) c.nearest = Math.max(c.nearest, 1 - lookDistance(c.theme, best.theme));
    pool = pool.filter((c) => c.nearest <= 1 - DISTINCT);
  }
  return looks;
}
