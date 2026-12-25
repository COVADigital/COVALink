import { describe, expect, it } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProfileHeader } from "@/components/profile/profile-view";
import { blend, contrastRatio, themeContrastIssues } from "@/features/themes/contrast";
import { themeToStyle } from "@/features/themes/css";
import { headerOf, pruneHeader, SHAPE_PATHS, shapeMask, withHeader, type ThemeHeader } from "@/features/themes/header";
import { hexToHsv, hsvToHex, mainColor } from "@/features/themes/hsv";
import { matchThemeToBackground } from "@/features/themes/match";
import { getPreset } from "@/features/themes/presets";
import { DISPLAY_FONT_IDS, FONT_IDS, HEADER_SHAPES, TEXT_FONT_IDS, themeInputSchema, type ThemeInput } from "@/features/themes/schema";
import { shuffleTheme } from "@/features/themes/shuffle";
import { assessStoredTheme, canonicalTheme, toThemeInput } from "@/features/themes/theme";

const IMAGE = "/media/11111111-1111-4111-8111-111111111111.webp";
const OTHER = "/media/22222222-2222-4222-8222-222222222222.webp";
const base = getPreset("minimal").theme;
const withH = (header: unknown) => ({ ...base, header }) as ThemeInput;

describe("header settings of a theme", () => {
  it("accepts what each layout uses and refuses the rest", () => {
    const ok: ThemeHeader[] = [
      { layout: "classic" },
      { layout: "hero", logoUrl: IMAGE },
      { layout: "banner" },
      { layout: "banner", bannerUrl: IMAGE },
      { layout: "cutout" },
      { layout: "shape", shape: "burst" },
    ];
    for (const h of ok) expect(themeInputSchema.safeParse(withH(h)).success, JSON.stringify(h)).toBe(true);
    const bad = [
      { layout: "poster" },
      { layout: "shape" },
      { layout: "shape", shape: "star" },
      { layout: "hero", shape: "oval" },
      { layout: "classic", bannerUrl: IMAGE },
      { layout: "banner", bannerUrl: "https://example.com/a.png" },
      { layout: "banner", bannerUrl: `${IMAGE}?still=1` },
      { layout: "classic", logoUrl: "javascript:alert(1)" },
      { layout: "classic", logoUrl: '/media/x.webp") url("https://evil.example' },
      { layout: "classic", extra: true },
    ];
    for (const h of bad) expect(themeInputSchema.safeParse(withH(h)).success, JSON.stringify(h)).toBe(false);
  });

  it("stores nothing for the default header, so older themes read back unchanged", () => {
    expect(canonicalTheme(base)).not.toHaveProperty("header");
    expect(canonicalTheme(withH({ layout: "classic" }))).not.toHaveProperty("header");
    expect(assessStoredTheme(canonicalTheme(base)).status).toBe("editable");
    expect(headerOf(base)).toEqual({ layout: "classic" });
  });

  it("reads every layout back as it was saved", () => {
    for (const h of [{ layout: "shape", shape: "oval", logoUrl: OTHER }, { layout: "banner", bannerUrl: IMAGE }, { layout: "classic", logoUrl: IMAGE }, { layout: "hero" }]) {
      const stored = canonicalTheme(themeInputSchema.parse(withH(h)));
      expect(stored.header).toEqual(h);
      const read = assessStoredTheme(JSON.parse(JSON.stringify(stored)));
      expect(read.status).toBe("editable");
      expect(toThemeInput(read.theme).header).toEqual(h);
    }
  });

  it("keeps a theme with an image from elsewhere as it is, not editable", () => {
    const stored = { ...canonicalTheme(withH({ layout: "banner", bannerUrl: IMAGE })), header: { layout: "banner", bannerUrl: "https://example.com/b.png" } };
    expect(assessStoredTheme(stored)).toMatchObject({ status: "locked", reasons: ["image"] });
  });

  it("drops what another layout used, and the key with the default", () => {
    expect(pruneHeader({ layout: "hero", shape: "oval", bannerUrl: IMAGE })).toEqual({ layout: "hero" });
    expect(pruneHeader({ layout: "shape", bannerUrl: IMAGE })).toEqual({ layout: "shape", shape: "loop" });
    const hero = withHeader(base, { layout: "hero" });
    expect(hero.header).toEqual({ layout: "hero" });
    expect(withHeader(hero, { layout: "classic" })).toEqual(base);
    expect(Object.keys(withHeader(hero, undefined))).not.toContain("header");
  });

  it("stays when the look is shuffled or matched to a background", () => {
    const theme = withH({ layout: "shape", shape: "flower", logoUrl: IMAGE });
    for (let i = 0; i < 20; i++) expect(shuffleTheme(theme).header).toEqual(theme.header);
    expect(matchThemeToBackground(theme).header).toEqual(theme.header);
  });
});

describe("header shapes", () => {
  it("draws each shape from a fixed path that fills its box", () => {
    expect(Object.keys(SHAPE_PATHS).sort()).toEqual([...HEADER_SHAPES].sort());
    for (const shape of HEADER_SHAPES) {
      expect(SHAPE_PATHS[shape], shape).toMatch(/^[MAQHVZ0-9 .-]+$/);
      expect(shapeMask(shape)).toMatch(/^url\("data:image\/svg\+xml,[A-Za-z0-9%'().!~*_-]+"\)$/);
    }
    const style = themeToStyle(canonicalTheme(withH({ layout: "shape", shape: "oval" }))) as Record<string, string>;
    expect(style["--pp-shape"]).toBe(shapeMask("oval"));
    expect(themeToStyle(canonicalTheme(base))).not.toHaveProperty("--pp-shape");
  });
});

describe("profile header markup", () => {
  const html = (look: ThemeHeader, mode: "public" | "preview", avatarUrl: string | undefined = IMAGE) =>
    renderToStaticMarkup(createElement(ProfileHeader, { header: { displayName: "Ada & Co", bio: "", avatarUrl }, look, verified: false, mode }));

  it("uses the chosen layout, and the classic one while its image is missing", () => {
    for (const layout of ["classic", "hero", "cutout", "shape"] as const) expect(html({ layout }, "public")).toContain(`data-layout="${layout}"`);
    for (const layout of ["hero", "cutout", "shape"] as const) expect(html({ layout }, "public", "")).toContain('data-layout="classic"');
    expect(html({ layout: "banner" }, "public")).toContain('data-layout="classic"');
    expect(html({ layout: "banner" }, "public")).not.toContain("pp-banner");
    expect(html({ layout: "banner" }, "preview")).toContain('data-layout="classic"');
    expect(html({ layout: "banner" }, "preview")).not.toContain("pp-banner");
    const banner = html({ layout: "banner", bannerUrl: OTHER }, "public");
    expect(banner).toContain('data-layout="banner"');
    expect(banner).toContain(`src="${OTHER}"`);
  });

  it("shows a logo in the heading with the title as its text", () => {
    const logo = html({ layout: "classic", logoUrl: OTHER }, "public");
    expect(logo).toMatch(/<h1 class="pp-name"[^>]*>.*<img class="pp-logo"[^>]* alt="Ada &amp; Co".*<\/h1>/);
    expect(logo).not.toContain(">Ada &amp; Co<");
  });

  it("never draws an image from another site as a banner or logo", () => {
    const out = html({ layout: "banner", bannerUrl: "https://example.com/b.png", logoUrl: "https://example.com/l.png" }, "public");
    expect(out).not.toContain("example.com");
    expect(out).toContain("Ada &amp; Co");
  });
});

describe("contrast of the title over a hero photo", () => {
  it("stays at 3:1 or more for large text where the photo is down to 20%", () => {
    const greys = Array.from({ length: 52 }, (_, i) => `#${(i * 5).toString(16).padStart(2, "0").repeat(3)}`);
    let worst = 21;
    for (const bg of greys)
      for (const text of greys) {
        if (contrastRatio(text, bg) < 4.5) continue;
        // The worst pixel is one in the color of the text.
        worst = Math.min(worst, contrastRatio(text, blend(text, bg, 0.2)));
      }
    expect(worst).toBeGreaterThanOrEqual(3);
  });
});

describe("colors", () => {
  it("goes from hex to hue, saturation and brightness and back without loss", () => {
    for (let i = 0; i < 0xffffff; i += 4099) {
      const hex = `#${i.toString(16).padStart(6, "0")}`;
      expect(hsvToHex(hexToHsv(hex))).toBe(hex);
    }
    expect(hexToHsv("#ff0000")).toEqual([0, 1, 1]);
    expect(hsvToHex([360, 1, 1])).toBe("#ff0000");
  });

  it("finds the color that stands out, ignoring transparent pixels", () => {
    const px = (n: number, ...rgba: number[]) => Array.from({ length: n }, () => rgba).flat();
    expect(mainColor([...px(60, 128, 128, 128, 255), ...px(40, 200, 40, 60, 255)])).toBe("#c8283c");
    expect(mainColor(px(10, 255, 0, 0, 0))).toBeNull();
    expect(mainColor(px(10, 0, 0, 0, 255))).toBe("#000000");
  });

  it("makes a publishable look from any photo color", () => {
    for (let i = 0; i < 0xffffff; i += 65_521) {
      const color = `#${i.toString(16).padStart(6, "0")}`;
      const theme = matchThemeToBackground({ ...base, background: { type: "solid", color, gradientTo: color, gradientAngle: 180 } });
      expect(themeContrastIssues(theme), color).toEqual([]);
    }
  });
});

describe("fonts", () => {
  it("lists every font once, in one of the two groups", () => {
    expect(new Set(FONT_IDS).size).toBe(TEXT_FONT_IDS.length + DISPLAY_FONT_IDS.length);
  });
});
