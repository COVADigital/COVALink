import type { PresetId, ThemeInput } from "./schema";

/**
 * The selectable starting points (a blank canvas and nineteen designed ones). Each is a complete strict
 * theme input; the stored form is built by `canonicalTheme`. A stored theme
 * holds copied values, not a reference, so changing a preset here never
 * changes a page someone already saved.
 *
 * Every preset must pass the contrast policy (tests/unit/themes.test.ts).
 * Contrast corrections: Creator's button color (#ea580c → #c2410c, white label
 * 3.56:1 → 5.18:1) and Glass's first gradient stop (#0f766e → #115e59, muted
 * text 4.12:1 → 5.71:1, glass button label 3.84:1 → 4.91:1).
 */
export interface ThemePreset {
  id: PresetId;
  name: string;
  description: string;
  theme: ThemeInput;
  /** Social icon style isn't editable; the server stamps the preset's value. */
  socialStyle: "icon" | "pill";
}

type PresetTheme = Omit<ThemeInput, "preset">;

function preset(id: PresetId, name: string, description: string, socialStyle: "icon" | "pill", theme: PresetTheme): ThemePreset {
  return { id, name, description, socialStyle, theme: { preset: id, ...theme } };
}

const baseLayout = { width: "normal", spacing: "normal", align: "center" } as const;

export const THEME_PRESETS: readonly ThemePreset[] = [
  preset("custom", "Custom", "A blank canvas to build your own look.", "icon", {
    background: { type: "solid", color: "#ffffff", gradientTo: "#f4f4f5", gradientAngle: 180 },
    text: { color: "#18181b", muted: "#52525b" },
    accent: "#2563eb",
    button: { variant: "fill", color: "#18181b", textColor: "#ffffff", radius: "md", shadow: "none", borderWidth: 0 },
    font: { body: "inter", heading: "inter", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "md", ring: false },
  }),
  preset("minimal", "Minimal", "Quiet monochrome with crisp outlines.", "icon", {
    background: { type: "solid", color: "#fafafa", gradientTo: "#f4f4f5", gradientAngle: 180 },
    text: { color: "#18181b", muted: "#52525b" },
    accent: "#18181b",
    button: { variant: "outline", color: "#18181b", textColor: "#18181b", radius: "md", shadow: "none", borderWidth: 1 },
    font: { body: "inter", heading: "inter", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "md", ring: false },
  }),
  preset("midnight", "Midnight", "Deep navy, luminous buttons, high contrast.", "icon", {
    background: { type: "gradient", color: "#0b1020", gradientTo: "#1a1f3c", gradientAngle: 160 },
    text: { color: "#f1f5f9", muted: "#a5b4cf" },
    accent: "#7dd3fc",
    button: { variant: "fill", color: "#1e2a4a", textColor: "#e2e8f0", radius: "lg", shadow: "soft", borderWidth: 0 },
    font: { body: "manrope", heading: "manrope", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: true },
  }),
  preset("editorial", "Editorial", "Serif headlines on warm paper, left aligned.", "pill", {
    background: { type: "solid", color: "#f6f1e7", gradientTo: "#efe6d4", gradientAngle: 180 },
    text: { color: "#2b2118", muted: "#6b5a49" },
    accent: "#9a3412",
    button: { variant: "outline", color: "#2b2118", textColor: "#2b2118", radius: "none", shadow: "none", borderWidth: 1 },
    font: { body: "inter", heading: "dm-serif", scale: "lg" },
    layout: { width: "normal", spacing: "relaxed", align: "left" },
    avatar: { shape: "square", size: "md", ring: false },
  }),
  preset("creator", "Creator", "Bold color pops and chunky pill buttons.", "icon", {
    background: { type: "solid", color: "#fff7ed", gradientTo: "#ffedd5", gradientAngle: 180 },
    text: { color: "#1c1917", muted: "#57534e" },
    accent: "#ea580c",
    button: { variant: "fill", color: "#c2410c", textColor: "#ffffff", radius: "full", shadow: "hard", borderWidth: 2 },
    font: { body: "space-grotesk", heading: "space-grotesk", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: true },
  }),
  preset("portfolio", "Portfolio", "Wide, airy and understated for showcasing work.", "pill", {
    background: { type: "solid", color: "#ffffff", gradientTo: "#f8fafc", gradientAngle: 180 },
    text: { color: "#0f172a", muted: "#64748b" },
    accent: "#2563eb",
    button: { variant: "fill", color: "#f1f5f9", textColor: "#0f172a", radius: "sm", shadow: "none", borderWidth: 0 },
    font: { body: "manrope", heading: "fraunces", scale: "md" },
    layout: { width: "wide", spacing: "relaxed", align: "left" },
    avatar: { shape: "rounded", size: "md", ring: false },
  }),
  preset("neon", "Neon", "Black canvas with electric outlined buttons.", "icon", {
    background: { type: "solid", color: "#050505", gradientTo: "#111111", gradientAngle: 180 },
    text: { color: "#f5f5f5", muted: "#a3a3a3" },
    accent: "#a3e635",
    button: { variant: "outline", color: "#a3e635", textColor: "#a3e635", radius: "md", shadow: "none", borderWidth: 2 },
    font: { body: "jetbrains-mono", heading: "space-grotesk", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "rounded", size: "md", ring: true },
  }),
  preset("soft-gradient", "Soft Gradient", "Pastel sunrise gradient with frosted buttons.", "icon", {
    background: { type: "gradient", color: "#fbcfe8", gradientTo: "#c7d2fe", gradientAngle: 135 },
    text: { color: "#1e1b4b", muted: "#4c1d95" },
    accent: "#7c3aed",
    button: { variant: "glass", color: "#ffffff", textColor: "#1e1b4b", radius: "lg", shadow: "soft", borderWidth: 1 },
    font: { body: "manrope", heading: "manrope", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: true },
  }),
  preset("business", "Business", "Trustworthy slate and blue, compact layout.", "pill", {
    background: { type: "solid", color: "#f1f5f9", gradientTo: "#e2e8f0", gradientAngle: 180 },
    text: { color: "#0f172a", muted: "#475569" },
    accent: "#1d4ed8",
    button: { variant: "fill", color: "#1d4ed8", textColor: "#ffffff", radius: "sm", shadow: "soft", borderWidth: 0 },
    font: { body: "inter", heading: "inter", scale: "sm" },
    layout: { width: "normal", spacing: "compact", align: "center" },
    avatar: { shape: "rounded", size: "sm", ring: false },
  }),
  preset("music", "Music", "Moody plum gradient for artists and podcasts.", "icon", {
    background: { type: "gradient", color: "#2e1065", gradientTo: "#831843", gradientAngle: 200 },
    text: { color: "#fdf4ff", muted: "#f0abfc" },
    accent: "#f472b6",
    button: { variant: "fill", color: "#fdf4ff", textColor: "#2e1065", radius: "full", shadow: "none", borderWidth: 0 },
    font: { body: "space-grotesk", heading: "fraunces", scale: "lg" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: false },
  }),
  preset("glass", "Glass", "Frosted cards floating over a cool backdrop.", "icon", {
    background: { type: "gradient", color: "#115e59", gradientTo: "#1e3a8a", gradientAngle: 145 },
    text: { color: "#f0fdfa", muted: "#bae6fd" },
    accent: "#5eead4",
    button: { variant: "glass", color: "#ffffff", textColor: "#f0fdfa", radius: "lg", shadow: "soft", borderWidth: 1 },
    font: { body: "inter", heading: "manrope", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "md", ring: true },
  }),
  preset("graph", "Graph", "Sage graph paper, heavy type and stamped pill buttons.", "icon", {
    background: { type: "pattern", color: "#c8d5b9", gradientTo: "#b7c7a5", gradientAngle: 180, pattern: "grid" },
    text: { color: "#1a2414", muted: "#3c4a33" },
    accent: "#1a2414",
    button: { variant: "fill", color: "#ffffff", textColor: "#1a2414", radius: "full", shadow: "hard", borderWidth: 2 },
    font: { body: "dm-sans", heading: "bricolage-grotesque", scale: "lg" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: false },
  }),
  preset("smoke", "Smoke", "A smoky dark glow with frosted cards.", "icon", {
    background: { type: "gradient", color: "#3f3f46", gradientTo: "#09090b", gradientAngle: 180, gradientType: "radial", noise: true },
    text: { color: "#fafafa", muted: "#d4d4d8" },
    accent: "#e4e4e7",
    button: { variant: "glass", color: "#ffffff", textColor: "#fafafa", radius: "md", shadow: "none", borderWidth: 1 },
    font: { body: "dm-sans", heading: "dm-sans", scale: "lg" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: false },
  }),
  preset("blush", "Blush", "Grainy pink pastel with soft serif type.", "icon", {
    background: { type: "gradient", color: "#fce7f3", gradientTo: "#f9a8d4", gradientAngle: 180, noise: true },
    text: { color: "#4a0d2c", muted: "#5e1238" },
    accent: "#9d174d",
    button: { variant: "fill", color: "#fff5fa", textColor: "#4a0d2c", radius: "md", shadow: "soft", borderWidth: 0 },
    font: { body: "lora", heading: "lora", scale: "lg" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: false },
  }),
  preset("block", "Block", "Electric violet with hard-edged block buttons.", "icon", {
    background: { type: "solid", color: "#6d28d9", gradientTo: "#5b21b6", gradientAngle: 180 },
    text: { color: "#ffffff", muted: "#ede9fe" },
    accent: "#f0abfc",
    button: { variant: "fill", color: "#f0abfc", textColor: "#2e1065", radius: "none", shadow: "hard", borderWidth: 2 },
    font: { body: "space-grotesk", heading: "space-grotesk", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "md", ring: false },
  }),
  preset("peach", "Peach", "Typewriter type on peach with outlined pills.", "icon", {
    background: { type: "solid", color: "#ffe8dc", gradientTo: "#ffd9c7", gradientAngle: 180 },
    text: { color: "#3b1f12", muted: "#6e3d28" },
    accent: "#9a3412",
    button: { variant: "outline", color: "#3b1f12", textColor: "#3b1f12", radius: "full", shadow: "none", borderWidth: 1 },
    font: { body: "space-mono", heading: "space-mono", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "md", ring: false },
  }),
  preset("dusk", "Dusk", "An evening purple fade with lavender pills.", "icon", {
    background: { type: "gradient", color: "#1e1b4b", gradientTo: "#7e22ce", gradientAngle: 180 },
    text: { color: "#ffffff", muted: "#f3e8ff" },
    accent: "#e9d5ff",
    button: { variant: "fill", color: "#e9d5ff", textColor: "#2e1065", radius: "full", shadow: "none", borderWidth: 0 },
    font: { body: "nunito", heading: "playfair-display", scale: "lg" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: false },
  }),
  preset("ember", "Ember", "A slow-moving orange to crimson glow.", "icon", {
    background: { type: "gradient", color: "#c2410c", gradientTo: "#7f1d1d", gradientAngle: 160, animate: true },
    text: { color: "#ffffff", muted: "#ffedd5" },
    accent: "#fed7aa",
    button: { variant: "fill", color: "#ffffff", textColor: "#7f1d1d", radius: "full", shadow: "none", borderWidth: 0 },
    font: { body: "bricolage-grotesque", heading: "bricolage-grotesque", scale: "lg" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: false },
  }),
  preset("nightfall", "Nightfall", "Slate blobs with warm sand buttons.", "icon", {
    background: { type: "pattern", color: "#1e293b", gradientTo: "#0f172a", gradientAngle: 180, pattern: "blobs" },
    text: { color: "#f8fafc", muted: "#cbd5e1" },
    accent: "#f1e3c4",
    button: { variant: "fill", color: "#f1e3c4", textColor: "#1e293b", radius: "lg", shadow: "none", borderWidth: 0 },
    font: { body: "dm-sans", heading: "dm-sans", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "md", ring: false },
  }),
  preset("lagoon", "Lagoon", "Deep teal light with crisp white outlines.", "icon", {
    background: { type: "gradient", color: "#0e7490", gradientTo: "#082f49", gradientAngle: 180, gradientType: "radial" },
    text: { color: "#ffffff", muted: "#cffafe" },
    accent: "#a5f3fc",
    button: { variant: "outline", color: "#ffffff", textColor: "#ffffff", radius: "full", shadow: "none", borderWidth: 2 },
    font: { body: "nunito", heading: "nunito", scale: "md" },
    layout: baseLayout,
    avatar: { shape: "circle", size: "lg", ring: true },
  }),
];

export function getPreset(id: PresetId): ThemePreset {
  const p = THEME_PRESETS.find((x) => x.id === id);
  if (!p) throw new Error(`Unknown theme preset: ${id}`);
  return p;
}
