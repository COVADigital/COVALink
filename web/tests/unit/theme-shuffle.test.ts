import { describe, expect, it } from "vitest";
import { themeContrastIssues } from "@/features/themes/contrast";
import { getPreset } from "@/features/themes/presets";
import { themeInputSchema } from "@/features/themes/schema";
import { shuffleTheme } from "@/features/themes/shuffle";

/** A small deterministic generator (mulberry32), so a failing seed can be replayed. */
function seeded(seed: number) {
  let a = seed;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("shuffleTheme", () => {
  const start = (() => {
    const t = structuredClone(getPreset("editorial").theme);
    t.avatar = { shape: "square", size: "lg", ring: true };
    t.layout = { width: "wide", spacing: "compact", align: "left" };
    t.font.scale = "lg";
    return t;
  })();

  it("always gives a valid, publishable Custom theme that keeps layout and avatar and never an image or blur (500 seeds)", () => {
    const types = new Set<string>();
    for (let seed = 1; seed <= 500; seed++) {
      const t = shuffleTheme(start, seeded(seed));
      expect(themeInputSchema.safeParse(t).success, `seed ${seed}`).toBe(true);
      expect(themeContrastIssues(t), `seed ${seed}`).toEqual([]);
      // Nothing the Buttons panel hides for this style: no shadow on Outline, a width only on Outline and Glass.
      if (t.button.variant === "outline") expect(t.button.shadow, `seed ${seed}`).toBe("none");
      if (t.button.variant === "fill") expect(t.button.borderWidth, `seed ${seed}`).toBe(0);
      if (t.button.variant === "outline") expect(t.button.borderWidth, `seed ${seed}`).toBeGreaterThanOrEqual(1);
      expect(["image", "blur"], `seed ${seed}`).not.toContain(t.background.type);
      expect(t.background).not.toHaveProperty("imageUrl");
      expect(t.layout).toEqual(start.layout);
      expect(t.avatar).toEqual(start.avatar);
      expect(t.preset).toBe("custom");
      types.add(t.background.type);
    }
    // It really varies: fills, gradients and patterns all come up.
    expect([...types].sort()).toEqual(["gradient", "pattern", "solid"]);
  });

  it("is a pure function of the generator", () => {
    expect(shuffleTheme(start, seeded(7))).toEqual(shuffleTheme(start, seeded(7)));
    expect(shuffleTheme(start, seeded(7))).not.toEqual(shuffleTheme(start, seeded(8)));
  });

  it("rarely needs the fallback, and a degenerate generator still gives a valid theme", () => {
    const blank = JSON.stringify(shuffleTheme({ ...start, font: { ...start.font } }, () => 0.999999));
    const fallbacks = Array.from({ length: 200 }, (_, i) => shuffleTheme(start, seeded(i + 1))).filter(
      (t) => t.background.color === "#ffffff" && t.background.type === "solid" && t.button.color === "#18181b",
    );
    expect(fallbacks.length).toBeLessThan(5);
    expect(blank.length).toBeGreaterThan(0);
    const t = shuffleTheme(start, () => 0);
    expect(themeInputSchema.safeParse(t).success).toBe(true);
    expect(themeContrastIssues(t)).toEqual([]);
    expect(t.preset).toBe("custom");
    expect(t.layout).toEqual(start.layout);
  });
});
