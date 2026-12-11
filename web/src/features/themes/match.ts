import { backgroundStops, blend, contrastRatio, themeContrastIssues } from "./contrast";
import type { ThemeInput } from "./schema";

/**
 * "Update theme to match": recolors the text, title, accent and button colors
 * so they read on the current background, from tints of its own stops where
 * that passes and plain near-black or near-white where it doesn't. The
 * background, layout, fonts and avatar are never touched. The result passes
 * the contrast policy whenever any single text color can (stops that are all
 * light or all dark); otherwise the least-failing candidate is returned.
 */
const TEXTS = [["#111827", "#f8fafc"], ["#000000", "#ffffff"]] as const;

const worstContrast = (color: string, stops: string[]) => Math.min(...stops.map((s) => contrastRatio(color, s)));

export function matchThemeToBackground(theme: ThemeInput): ThemeInput {
  const stops = backgroundStops(theme);
  let best: { theme: ThemeInput; issues: number } | null = null;
  for (const [ink, paper] of TEXTS) {
    // Whichever reads better first.
    const texts = worstContrast(ink, stops) >= worstContrast(paper, stops) ? [ink, paper] : [paper, ink];
    for (const text of texts) {
      const onButton = worstContrast("#000000", [text]) >= worstContrast("#ffffff", [text]) ? "#000000" : "#ffffff";
      for (const muted of [0.8, 0.9, 1]) {
        for (const accent of [0.55, 1]) {
          const solid = theme.button.variant === "fill" || theme.button.variant === "soft";
          const next: ThemeInput = {
            ...theme,
            text: { ...theme.text, color: text, muted: blend(text, stops[0], muted), ...(theme.text.title === undefined ? {} : { title: text }) },
            accent: blend(text, stops[0], accent),
            // The glass tint is hidden in the panels, so matching leaves it as set.
            button: { ...theme.button, color: theme.button.variant === "glass" ? theme.button.color : text, textColor: solid ? onButton : text },
          };
          const issues = themeContrastIssues(next).length;
          if (issues === 0) return next;
          if (!best || issues < best.issues) best = { theme: next, issues };
        }
      }
    }
  }
  return best!.theme;
}
