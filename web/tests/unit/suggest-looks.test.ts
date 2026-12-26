import { describe, expect, it } from "vitest";
import { pageKind } from "@/components/editor/enhance/tips";
import { BLURRY, brightnessOf, DARK, detailOf, highlightOf, photoIssue } from "@/features/media/photo-check";
import { contrastProblem, contrastRatio, themeContrastIssues } from "@/features/themes/contrast";
import { getPreset } from "@/features/themes/presets";
import { HEADLINE_FONT_IDS, themeInputSchema, type ThemeInput } from "@/features/themes/schema";
import { socialInkWarning } from "@/features/themes/social";
import { lookDistance, suggestLooks, type LookInput } from "@/features/themes/suggest";

const current: ThemeInput = {
  ...getPreset("minimal").theme,
  font: { ...getPreset("minimal").theme.font, scale: "lg" },
  layout: { width: "wide", spacing: "relaxed", align: "left" },
  avatar: { shape: "square", size: "lg", ring: true },
  header: { layout: "hero" },
  social: { color: "brand", outline: true },
};
const input = (over: Partial<LookInput> = {}): LookInput => ({ current, colors: ["#8a2f4b", "#1b1016", "#d8a48f"], brightness: 0.25, kind: "music", seed: "a", ...over });
const lightness = (t: ThemeInput) => parseInt(t.background.color.slice(3, 5), 16) / 255;

describe("Looks for you", () => {
  it("gives the same looks for the same page, and keeps the first ones when more are asked for", () => {
    expect(suggestLooks(input(), 8)).toEqual(suggestLooks(input(), 8));
    expect(suggestLooks(input(), 8).slice(0, 4)).toEqual(suggestLooks(input(), 4));
  });

  it("offers only publishable looks unlike each other, and keeps layout, avatar, header, text size and social colors", () => {
    for (const kind of ["music", "general"] as const) {
      for (let i = 0; i < 12; i++) {
        const colors = i % 3 === 0 ? [] : [`#${((i * 1234567) % 0xffffff).toString(16).padStart(6, "0")}`, "#7f7f7f"];
        const looks = suggestLooks(input({ kind, colors, brightness: colors.length ? i / 12 : null, seed: `page ${i}` }), 12);
        expect(looks.length).toBeGreaterThanOrEqual(8);
        looks.forEach(({ theme, reason }, a) => {
          expect(themeInputSchema.safeParse(theme).success).toBe(true);
          expect(themeContrastIssues(theme)).toEqual([]);
          // Nothing the other tips would complain about once it is applied.
          expect(contrastProblem(theme)).toBeNull();
          expect(HEADLINE_FONT_IDS).not.toContain(theme.font.body);
          expect(theme).toMatchObject({ layout: current.layout, avatar: current.avatar, header: current.header, social: current.social, font: { scale: "lg" } });
          expect(reason).not.toBe("");
          // A hard shadow in the button's own color would only misshape it.
          if (theme.button.shadow === "hard") expect(contrastRatio(theme.text.color, theme.button.color)).toBeGreaterThanOrEqual(1.5);
          for (const other of looks.slice(a + 1)) expect(lookDistance(theme, other.theme)).toBeGreaterThanOrEqual(0.25);
        });
      }
    }
  });

  it("replaces an uploaded background, and keeps a fixed icon color visible", () => {
    const background = { type: "image" as const, color: "#ffffff", gradientTo: "#ffffff", gradientAngle: 180, imageUrl: "/media/00000000-0000-4000-8000-000000000001.webp", overlayOpacity: 0.3 };
    const looks = suggestLooks(input({ current: { ...current, background, social: { color: "custom", customColor: "#ffffff" } } }), 12);
    expect(looks.length).toBeGreaterThanOrEqual(4);
    for (const { theme } of looks) {
      expect(theme.background.type).not.toBe("image");
      expect(socialInkWarning(theme, "#ffffff")).toBeUndefined();
    }
  });

  it("ranks a dark look first for a dark photo and a light one for a light photo", () => {
    const [dark] = suggestLooks(input({ colors: ["#161a24", "#2b3040"], brightness: 0.12, kind: "general" }), 4);
    const [light] = suggestLooks(input({ colors: ["#f0e6d8", "#d9c9b0"], brightness: 0.88, kind: "general" }), 4);
    expect(lightness(dark.theme)).toBeLessThan(0.35);
    expect(lightness(light.theme)).toBeGreaterThan(0.65);
  });

  it("gives only reasons that are true", () => {
    for (const brightness of [0.1, 0.5, 0.9]) {
      for (const { theme, reason } of suggestLooks(input({ brightness, kind: "shop" }), 12)) {
        if (reason === "Dark, like your photo") expect(brightness < 0.45 && lightness(theme) < 0.5).toBe(true);
        if (reason === "Light, like your photo") expect(brightness > 0.55 && lightness(theme) > 0.5).toBe(true);
        expect(reason).not.toMatch(/music|video|writer|work/);
      }
    }
    // Only looks made from the photo go with it: grey photos match no pastel, green ones no pink or navy.
    for (const colors of [["#0a0a0a", "#808080", "#f0f0f0"], ["#10b040", "#0c1408"]]) {
      for (const { theme, reason } of suggestLooks(input({ colors, brightness: 0.5, kind: "general" }), 12)) {
        if (theme.preset !== "custom") expect(reason).not.toBe("Goes with your photo");
      }
    }
    // Nothing is said about a photo or a kind of page there isn't.
    for (const { reason } of suggestLooks(input({ colors: [], brightness: null, kind: "general" }), 12)) expect(reason).not.toMatch(/photo|Suits/);
  });
});

describe("what a page is for", () => {
  const links = (...urls: string[]) => urls.map((url) => ({ url }));
  it("needs a clear winner with two signs, from links and blocks", () => {
    expect(pageKind(links("https://open.spotify.com/artist/1", "https://soundcloud.com/a"), [])).toBe("music");
    expect(pageKind(links("https://open.spotify.com/artist/1"), ["presave"])).toBe("music");
    expect(pageKind([], ["product", "product", "video"])).toBe("shop");
    expect(pageKind(links("https://github.com/ana", "https://www.linkedin.com/in/ana"), [])).toBe("work");
    expect(pageKind(links("https://open.spotify.com/artist/1"), [])).toBe("general");
    expect(pageKind(links("https://open.spotify.com/artist/1", "https://youtu.be/x"), ["music", "video"])).toBe("general");
    expect(pageKind(links("not an address", "https://example.com"), ["link", "text"])).toBe("general");
  });
});

describe("photo checks", () => {
  const SIDE = 64;
  const picture = (grey: (x: number, y: number) => number, alpha = 255) =>
    Array.from({ length: SIDE * SIDE }, (_, i) => {
      const v = grey(i % SIDE, Math.floor(i / SIDE));
      return [v, v, v, alpha];
    }).flat();

  it("tells a sharp picture from a blurred one, and doesn't judge a flat one", () => {
    const sharp = detailOf(picture((x, y) => ((x >> 3) + (y >> 3)) % 2 ? 220 : 40), SIDE)!;
    const blurred = detailOf(picture((x, y) => 128 + 90 * Math.sin((x + y) / 20)), SIDE)!;
    expect(sharp).toBeGreaterThan(BLURRY);
    expect(blurred).toBeLessThan(BLURRY);
    expect(detailOf(picture(() => 90), SIDE)).toBeNull();
  });

  it("measures brightness from what can be seen", () => {
    expect(brightnessOf(picture(() => 255))).toBeCloseTo(1);
    expect(brightnessOf(picture(() => 0))).toBe(0);
    expect(brightnessOf(picture(() => 0, 0))).toBeNull();
  });

  it("calls a picture dark only when nothing in it is bright", () => {
    expect(highlightOf(picture((x) => (x < 4 ? 200 : 10)))).toBeGreaterThan(DARK);
    expect(highlightOf(picture((x) => (x < 4 ? 40 : 10)))).toBeLessThan(DARK);
    // A dark logo cut out of its background isn't a dark photo.
    expect(highlightOf(picture(() => 0, 0))).toBe(1);
    expect(highlightOf([])).toBeNull();
  });

  it("names one thing at most, with the size that would do", () => {
    const fine = { highlight: 0.8, detail: 0.1, width: 1080, height: 1440 };
    expect(photoIssue(fine, true)).toBeNull();
    expect(photoIssue({ ...fine, width: 512, detail: 0, highlight: 0 }, true)).toMatch(/512 × 1440 px.*1080/);
    expect(photoIssue({ ...fine, width: 512 }, false)).toBeNull();
    expect(photoIssue({ ...fine, detail: 0, highlight: 0 }, true)).toMatch(/blurry/);
    expect(photoIssue({ ...fine, highlight: 0.05 }, true)).toMatch(/dark/);
    expect(photoIssue({ ...fine, highlight: null, detail: null }, true)).toBeNull();
  });
});
