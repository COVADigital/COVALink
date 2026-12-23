import { isMediaUrl } from "@/lib/validation/media";
import { pruneHeader } from "./header";
import { getPreset } from "./presets";
import { pruneSocial } from "./social";
import { isPresetId, storedThemeSchema, THEME_VERSION, type PresetId, type ThemeConfig, type ThemeInput } from "./schema";

/**
 * Stored theme ↔ editor theme. Like blocks, the parsed view
 * is for rendering and validation; what gets written is either the exact
 * stored JSON or a theme built here from strict input.
 */

/** The stored (version 1) theme for a strict input; the server stamps everything the client can't send. */
export function canonicalTheme(input: ThemeInput): ThemeConfig {
  const { background: bg } = input;
  const base = { color: bg.color, gradientTo: bg.gradientTo, gradientAngle: bg.gradientAngle };
  let background: ThemeConfig["background"];
  switch (bg.type) {
    // An image background keeps its media URL (when chosen) and overlay; a blur keeps the overlay only; others get overlay 0.
    case "image":
      background = { type: "image", ...base, ...(bg.imageUrl !== undefined ? { imageUrl: bg.imageUrl } : {}), overlayOpacity: bg.overlayOpacity ?? 0 };
      break;
    case "blur":
      background = { type: "blur", ...base, overlayOpacity: bg.overlayOpacity ?? 0 };
      break;
    case "pattern":
      background = { type: "pattern", ...base, ...(bg.pattern ? { pattern: bg.pattern } : {}), overlayOpacity: 0 };
      break;
    case "gradient":
      // Options are stored only when they differ from the default, so older themes read back byte for byte.
      background = {
        type: "gradient",
        ...base,
        ...(bg.gradientType === "radial" ? { gradientType: "radial" as const } : {}),
        ...(bg.noise ? { noise: true } : {}),
        ...(bg.animate ? { animate: true } : {}),
        overlayOpacity: 0,
      };
      break;
    default:
      background = { type: "solid", ...base, overlayOpacity: 0 };
  }
  const header = input.header && pruneHeader(input.header);
  return {
    version: THEME_VERSION,
    preset: input.preset,
    background,
    text: { ...input.text },
    accent: input.accent,
    button: { ...input.button },
    font: { ...input.font },
    layout: { ...input.layout },
    avatar: { ...input.avatar },
    ...(header ? { header } : {}),
    social: { style: getPreset(input.preset).socialStyle, ...pruneSocial(input.social) },
  };
}

export const presetTheme = (id: PresetId): ThemeConfig => canonicalTheme(getPreset(id).theme);

export const DEFAULT_THEME: ThemeConfig = presetTheme("minimal");

/**
 * The editor's input for a parsed stored theme. Only meaningful for editable
 * themes (recognized preset; solid, gradient or uploaded-image background).
 */
export function toThemeInput(t: ThemeConfig): ThemeInput {
  const bg = t.background;
  const base = { color: bg.color, gradientTo: bg.gradientTo, gradientAngle: bg.gradientAngle };
  // Optional keys absent from the stored theme are the defaults, so the input omits them too.
  const background: ThemeInput["background"] =
    bg.type === "image"
      ? { type: "image", ...base, ...(bg.imageUrl !== undefined ? { imageUrl: bg.imageUrl } : {}), overlayOpacity: bg.overlayOpacity }
      : bg.type === "blur"
        ? { type: "blur", ...base, overlayOpacity: bg.overlayOpacity }
        : bg.type === "pattern"
          ? { type: "pattern", ...base, ...(bg.pattern ? { pattern: bg.pattern } : {}) }
          : bg.type === "gradient"
            ? { type: "gradient", ...base, ...(bg.gradientType === "radial" ? { gradientType: "radial" as const } : {}), ...(bg.noise ? { noise: true } : {}), ...(bg.animate ? { animate: true } : {}) }
            : { type: "solid", ...base };
  return {
    preset: t.preset as PresetId,
    background,
    text: { ...t.text },
    accent: t.accent,
    button: { ...t.button },
    font: { ...t.font },
    layout: { ...t.layout },
    avatar: { ...t.avatar },
    ...(t.header ? { header: { ...t.header } } : {}),
    ...(pruneSocial(t.social) ? { social: pruneSocial(t.social) } : {}),
  };
}

export type ThemeStatus = "editable" | "locked" | "invalid";
export type LockReason = "preset" | "image" | "fields";

export interface StoredTheme {
  /**
   * - `editable` (A): the editor can reproduce every stored field.
   * - `locked` (B): valid, rendered, publishable, but the editor can't round-trip it.
   * - `invalid` (C): unreadable (including a newer version); readers fall back to the default.
   */
  status: ThemeStatus;
  reasons: LockReason[];
  /** Parsed view for rendering and checks; the default theme when invalid. */
  theme: ThemeConfig;
}

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * True when `raw` has exactly the keys of `expected` at every level (it may
 * omit the top-level `version`: legacy v1) and each leaf's parsed value equals
 * the expected one. Exposed fields always match their parsed value, so a
 * mismatch means an unknown key, a missing key, or a stamped field (overlay
 * opacity, social style) the server wouldn't reproduce.
 */
function reproduces(raw: unknown, parsed: unknown, expected: unknown, top = false): boolean {
  if (!isObject(expected)) return parsed === expected;
  if (!isObject(raw) || !isObject(parsed)) return false;
  const rawKeys = Object.keys(raw);
  const wanted = Object.keys(expected).filter((k) => !(top && k === "version" && !Object.hasOwn(raw, "version")));
  if (rawKeys.length !== wanted.length || !wanted.every((k) => Object.hasOwn(raw, k))) return false;
  return wanted.every((k) => reproduces(raw[k], parsed[k], expected[k]));
}

export function assessStoredTheme(raw: unknown): StoredTheme {
  const r = storedThemeSchema.safeParse(raw);
  if (!r.success) return { status: "invalid", reasons: [], theme: DEFAULT_THEME };
  const theme = r.data;
  const reasons: LockReason[] = [];
  if (!isPresetId(theme.preset)) reasons.push("preset");
  // Editable images are exact uploaded-media URLs; an external image, or an
  // image URL left on a solid/gradient background, keeps the theme locked.
  const rawBackground = isObject(raw) && isObject(raw.background) ? raw.background : {};
  if (theme.background.type === "image" ? !isMediaUrl(theme.background.imageUrl) : Object.hasOwn(rawBackground, "imageUrl")) {
    reasons.push("image");
  }
  // Banners and logos are uploads too; any other address there isn't drawn and can't be edited.
  if ([theme.header?.bannerUrl, theme.header?.logoUrl].some((u) => u !== undefined && !isMediaUrl(u)) && !reasons.includes("image")) reasons.push("image");
  if (reasons.length === 0 && !reproduces(raw, theme, canonicalTheme(toThemeInput(theme)), true)) reasons.push("fields");
  return { status: reasons.length ? "locked" : "editable", reasons, theme };
}
