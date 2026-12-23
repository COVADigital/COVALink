import type { ContrastIssue } from "@/features/themes/contrast";
import { themeToStyle } from "@/features/themes/css";
import { getPreset } from "@/features/themes/presets";
import { canonicalTheme } from "@/features/themes/theme";
import type { PresetId, ThemeInput } from "@/features/themes/schema";

/**
 * Shared vocabulary of the Design tab: the panels, which panel holds which
 * theme field, and the labels the controls and summary rows use.
 */

export const PANELS = ["theme", "wallpaper", "buttons", "text", "colors", "layout", "footer"] as const;
export type PanelId = (typeof PANELS)[number];
export type DesignView = "summary" | PanelId;

/** The panel that holds a theme field (dot path under `theme`), so an error on it can be shown. */
export function openFor(path: string): PanelId {
  if (path.startsWith("background.")) return "wallpaper";
  if (path.startsWith("text.") || path === "accent") return "colors";
  if (path.startsWith("button.") || path.startsWith("social.")) return "buttons";
  if (path.startsWith("font.")) return "text";
  if (path.startsWith("layout.") || path.startsWith("avatar.")) return "layout";
  if (path === "showBranding") return "footer";
  return "theme";
}

const COLOR_PATHS = ["background.color", "background.gradientTo", "text.color", "text.muted", "text.title", "accent", "button.color", "button.textColor"];

/** Whether `panel` already shows the field, so an error on it can stay where the person is. */
export const panelHosts = (panel: DesignView, path: string) =>
  panel !== "summary" && (panel === openFor(path) || (panel === "text" && (path === "text.color" || path === "text.title")) || (panel === "colors" && COLOR_PATHS.includes(path)));

export const BACKGROUND_LABELS = { solid: "Fill", gradient: "Gradient", blur: "Blur", pattern: "Pattern", image: "Image" } as const;
export const PATTERN_LABELS = { grid: "Grid", stripes: "Stripes", blobs: "Blobs", checker: "Checker" } as const;
export const RADIUS_LABELS = { none: "Square", sm: "Slight", md: "Rounded", lg: "Large", full: "Pill" } as const;
export const SHADOW_LABELS = { none: "None", soft: "Soft", strong: "Strong", hard: "Hard" } as const;
export const SCALE_LABELS = { sm: "Small", md: "Medium", lg: "Large" } as const;
export const WIDTH_LABELS = { narrow: "Narrow", normal: "Normal", wide: "Wide" } as const;
export const SPACING_LABELS = { compact: "Compact", normal: "Normal", relaxed: "Relaxed" } as const;
export const ALIGN_LABELS = { center: "Centered", left: "Left" } as const;
export const SHAPE_LABELS = { circle: "Circle", rounded: "Rounded", square: "Square" } as const;
/** `soft` stays valid stored data but is retired from the controls: it shows as Solid. */
export const VARIANT_LABELS = { fill: "Solid", glass: "Glass", outline: "Outline" } as const;

export type Background = ThemeInput["background"];

/** Drops the options that equal their default, so an unchanged theme serializes the way a stored one does. */
export function pruneBackground(bg: Background): Background {
  const { gradientType, noise, animate, ...rest } = bg;
  return { ...rest, ...(gradientType === "radial" ? { gradientType } : {}), ...(noise ? { noise } : {}), ...(animate ? { animate } : {}) };
}

/** A background of another type, keeping the colors; type-specific fields exist only on their own type. */
export function switchBackground(bg: Background, type: Background["type"], last: { imageUrl?: string; overlayOpacity: number }): Background {
  const base = { color: bg.color, gradientTo: bg.gradientTo, gradientAngle: bg.gradientAngle };
  const overlayOpacity = bg.overlayOpacity ?? last.overlayOpacity;
  switch (type) {
    case "image": {
      const imageUrl = bg.imageUrl ?? last.imageUrl;
      return { type, ...base, ...(imageUrl ? { imageUrl } : {}), overlayOpacity };
    }
    case "blur":
      return { type, ...base, overlayOpacity };
    case "pattern":
      return { type, ...base, pattern: bg.pattern ?? "grid" };
    case "gradient":
      return pruneBackground({ type, ...base, gradientType: bg.gradientType, noise: bg.noise, animate: bg.animate });
    default:
      return { type, ...base };
  }
}

/** Whether the look differs from its preset; the header isn't part of one. */
export const isEdited = (theme: ThemeInput) => JSON.stringify({ ...theme, header: undefined }) !== JSON.stringify(getPreset(theme.preset).theme);

/** Theme custom properties of `theme` as an inline style, for a preview tile (`.pp-tile`). */
export const tileStyle = (theme: ThemeInput) => themeToStyle(canonicalTheme(theme));

/** What the panels need from `useAppearance`. */
export interface DesignList {
  issues: ContrastIssue[];
  serverErrors: Record<string, string[]>;
  /** The colors the page uses, offered in every color picker. */
  colors: readonly string[];
  missingImage: boolean;
  /** Changes when a stored theme replaced unfinished text. */
  resets: number;
  /** What `holdUnfinished` last announced. */
  held: string;
  update(path: string, value: unknown): void;
  setPending(path: string, pending: boolean): void;
  /** Whether the field at `path` holds unfinished text. */
  isUnfinished(path: string): boolean;
  /** Focuses and announces the first of `paths` holding unfinished text and returns true, so a view that would drop it stays. */
  holdUnfinished(paths: readonly string[]): boolean;
  applyPreset(id: PresetId): void;
  shuffle(): void;
}

export interface PanelProps {
  list: DesignList;
  theme: ThemeInput;
  onBack: () => void;
}
