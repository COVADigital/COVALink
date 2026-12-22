import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import {
  backgroundStops,
  blend,
  buttonSurface,
  contrastFieldErrors,
  contrastRatio,
  imageExtremes,
  NOISE_ALPHA,
  PATTERN_ALPHA,
  patternInk,
  relativeLuminance,
  themeContrastIssues,
  usesImageRule,
} from "@/features/themes/contrast";
import { blobsLayer, FONT_STACKS, NOISE_LAYER, themeToStyle } from "@/features/themes/css";
import { getPreset, THEME_PRESETS } from "@/features/themes/presets";
import {
  ALIGNS,
  AVATAR_SHAPES,
  AVATAR_SIZES,
  BUTTON_VARIANTS,
  FONT_IDS,
  PATTERNS,
  PRESET_IDS,
  RADII,
  SCALES,
  SHADOWS,
  SPACINGS,
  storedThemeSchema,
  themeInputSchema,
  WIDTHS,
  type ThemeConfig,
  type ThemeInput,
} from "@/features/themes/schema";
import { assessStoredTheme, canonicalTheme, DEFAULT_THEME, presetTheme, toThemeInput } from "@/features/themes/theme";

const SRC = path.resolve(import.meta.dirname, "../../src");
const clone = <T>(v: T): T => JSON.parse(JSON.stringify(v)) as T;
const input = (): ThemeInput => clone(getPreset("creator").theme);
const omit = <T extends object>(obj: T, key: keyof T) => {
  const copy: Partial<T> = clone(obj);
  delete copy[key];
  return copy;
};

/** The original scaffold default as it was stored in every existing profile (no `version`). */
const LEGACY_MINIMAL = {
  preset: "minimal",
  background: { type: "solid", color: "#fafafa", gradientTo: "#f4f4f5", gradientAngle: 180, overlayOpacity: 0 },
  text: { color: "#18181b", muted: "#52525b" },
  accent: "#18181b",
  button: { variant: "outline", color: "#18181b", textColor: "#18181b", radius: "md", shadow: "none", borderWidth: 1 },
  font: { body: "inter", heading: "inter", scale: "md" },
  layout: { width: "normal", spacing: "normal", align: "center" },
  avatar: { shape: "circle", size: "md", ring: false },
  social: { style: "icon" },
};

describe("theme input contract (strict)", () => {
  it("accepts every preset and lower-cases colors", () => {
    for (const p of THEME_PRESETS) expect(themeInputSchema.safeParse(p.theme).success, p.id).toBe(true);
    const t = input();
    t.accent = "#ABCDEF";
    expect(themeInputSchema.parse(t).accent).toBe("#abcdef");
  });

  // Deliberately untyped: the cases write values the input type forbids.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  type Loose = Record<string, any>;
  const set = (mutate: (t: Loose) => void) => {
    const t = input() as unknown as Loose;
    mutate(t);
    return t;
  };

  it.each([
    ["a named color", set((t) => (t.accent = "red"))],
    ["a 3-digit hex", set((t) => (t.accent = "#fff"))],
    ["an 8-digit hex (alpha)", set((t) => (t.accent = "#ffffffff"))],
    ["surrounding whitespace", set((t) => (t.accent = " #ffffff"))],
    ["a declaration break-out", set((t) => (t.text.color = "#ffffff;}body{display:none"))],
    ["url(javascript:)", set((t) => (t.background.color = "url(javascript:alert(1))"))],
    ["expression()", set((t) => (t.button.color = "expression(alert(1))"))],
    ["a style-tag break-out", set((t) => (t.button.textColor = "</style><script>alert(1)</script>"))],
    ["a CSS escape", set((t) => (t.text.muted = "\\23 ffffff"))],
    ["a numeric color", set((t) => (t.accent = 0xffffff))],
    ["an angle below 0", set((t) => (t.background.gradientAngle = -1))],
    ["an angle above 360", set((t) => (t.background.gradientAngle = 361))],
    ["a fractional angle", set((t) => (t.background.gradientAngle = 1.5))],
    ["an angle as text", set((t) => (t.background.gradientAngle = "90"))],
    ["border width 4", set((t) => (t.button.borderWidth = 4))],
    ["a fractional border width", set((t) => (t.button.borderWidth = 1.5))],
    ["an unknown preset", set((t) => (t.preset = "custom-x"))],
    ["an image background", set((t) => (t.background.type = "image"))],
    ["an image URL", set((t) => (t.background.imageUrl = "https://img.example.com/bg.png"))],
    ["an overlay opacity", set((t) => (t.background.overlayOpacity = 0.4))],
    ["a client version", set((t) => (t.version = 1))],
    ["a social style", set((t) => (t.social = { style: "pill" }))],
    ["custom CSS", set((t) => (t.css = "body{}"))],
    ["a font URL", set((t) => (t.font.url = "https://fonts.example.com/x.woff2"))],
    ["an unknown font", set((t) => (t.font.body = "comic-sans"))],
    ["a font family string", set((t) => (t.font.heading = "'Inter', url(x)"))],
    ["an unknown button variant", set((t) => (t.button.variant = "neon"))],
    ["a non-boolean ring", set((t) => (t.avatar.ring = "true"))],
    ["an extra nested key", set((t) => (t.button.html = "<b>"))],
    ["a missing section", set((t) => delete t.layout)],
    ["an array for an object", set((t) => (t.text = ["#000000", "#ffffff"]))],
  ])("rejects %s", (_label, payload) => {
    expect(themeInputSchema.safeParse(payload).success).toBe(false);
  });

  it("rejects prototype-related keys, top-level and nested", () => {
    const base = JSON.stringify(input());
    for (const json of [
      base.replace(/^\{/, '{"__proto__":{"polluted":true},'),
      base.replace('"button":{', '"button":{"__proto__":{"polluted":true},'),
      base.replace(/^\{/, '{"constructor":{"prototype":{"polluted":true}},'),
      base.replace(/^\{/, '{"prototype":{},'),
    ]) {
      expect(themeInputSchema.safeParse(JSON.parse(json)).success, json.slice(0, 40)).toBe(false);
    }
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });
});

describe("stored theme, version and canonical form", () => {
  it("stamps version 1, no overlay and the preset's social style; never anything from the client", () => {
    const t = canonicalTheme(input());
    expect(t.version).toBe(1);
    expect(t.background.overlayOpacity).toBe(0);
    expect(t.background).not.toHaveProperty("imageUrl");
    expect(t.social.style).toBe(getPreset("creator").socialStyle);
    expect(canonicalTheme({ ...input(), preset: "editorial" }).social.style).toBe("pill");
    expect(storedThemeSchema.parse(t)).toEqual(t);
  });

  it("reads a legacy theme without `version` as v1, and refuses newer or malformed versions", () => {
    expect(storedThemeSchema.safeParse(LEGACY_MINIMAL).success).toBe(true);
    for (const version of [2, 0, "1", null]) {
      expect(storedThemeSchema.safeParse({ ...LEGACY_MINIMAL, version }).success, String(version)).toBe(false);
    }
  });

  it("the default theme is the canonical Minimal preset", () => {
    expect(DEFAULT_THEME).toEqual(presetTheme("minimal"));
    expect(DEFAULT_THEME.version).toBe(1);
  });

  it("applying or resetting a preset yields exactly that preset's theme", () => {
    for (const id of PRESET_IDS) {
      expect(toThemeInput(presetTheme(id))).toEqual(getPreset(id).theme);
      expect(canonicalTheme(getPreset(id).theme)).toEqual(presetTheme(id));
    }
  });
});

describe("assessStoredTheme: editable, locked (compatible), invalid", () => {
  const status = (raw: unknown) => assessStoredTheme(raw);

  it("editable: every preset, the legacy scaffold default, and normalized-only differences", () => {
    for (const id of PRESET_IDS) expect(status(presetTheme(id)).status, id).toBe("editable");
    expect(status(LEGACY_MINIMAL)).toMatchObject({ status: "editable", reasons: [] });
    const upper = clone(LEGACY_MINIMAL);
    upper.accent = "#18181B";
    upper.text.color = " #18181b ";
    expect(status(upper).status).toBe("editable");
    // A preset theme the owner customized is still editable.
    expect(status({ ...presetTheme("neon"), accent: "#ff00ff" }).status).toBe("editable");
  });

  it.each([
    ["an unknown top-level key", { ...LEGACY_MINIMAL, futureFlag: true }, "fields"],
    ["a blank unknown key", { ...LEGACY_MINIMAL, futureFlag: "" }, "fields"],
    ["an unknown nested key", { ...LEGACY_MINIMAL, button: { ...LEGACY_MINIMAL.button, glow: null } }, "fields"],
    ["a custom preset name", { ...LEGACY_MINIMAL, preset: "custom-x" }, "preset"],
    ["a missing preset", omit(LEGACY_MINIMAL, "preset"), "fields"],
    ["an image background", { ...LEGACY_MINIMAL, background: { ...LEGACY_MINIMAL.background, type: "image", imageUrl: "https://img.example.com/bg.png" } }, "image"],
    ["an image URL on a solid background", { ...LEGACY_MINIMAL, background: { ...LEGACY_MINIMAL.background, imageUrl: "https://img.example.com/bg.png" } }, "image"],
    ["a non-zero overlay", { ...LEGACY_MINIMAL, background: { ...LEGACY_MINIMAL.background, overlayOpacity: 0.3 } }, "fields"],
    ["a social style the preset wouldn't stamp", { ...LEGACY_MINIMAL, social: { style: "pill" } }, "fields"],
    ["a missing social section", omit(LEGACY_MINIMAL, "social"), "invalid"],
  ])("%s", (_label, raw, expected) => {
    const r = status(raw);
    if (expected === "invalid") {
      expect(r.status).toBe("invalid");
    } else {
      expect(r.status).toBe("locked");
      expect(r.reasons).toContain(expected);
      // Locked themes are still rendered from their parsed values.
      expect(r.theme.accent).toBe(LEGACY_MINIMAL.accent);
    }
  });

  it.each([
    ["a newer version", { ...presetTheme("neon"), version: 2 }],
    ["an invalid color", { ...LEGACY_MINIMAL, accent: "red" }],
    ["an image background without a usable URL", { ...LEGACY_MINIMAL, background: { ...LEGACY_MINIMAL.background, type: "image", imageUrl: "javascript:alert(1)" } }],
    ["null", null],
    ["missing", undefined],
    ["an array", []],
    ["a string", "minimal"],
  ])("invalid: %s, read as the default theme", (_label, raw) => {
    expect(status(raw)).toEqual({ status: "invalid", reasons: [], theme: DEFAULT_THEME });
  });
});

describe("themeToStyle", () => {
  const style = (patch: (t: ThemeInput) => void) => {
    const t = input();
    patch(t);
    return themeToStyle(canonicalTheme(t)) as Record<string, string>;
  };
  // Hex colors, numbers with units, the fixed rgb()/linear-gradient()/blur() forms and quoted family names; no `;`, `{`, `<`, `\` or `:`.
  const SAFE = /^[#0-9a-zA-Z.,%()' /-]*$/;

  it("maps every option of every control to a distinct, safe custom property value", () => {
    const cases: [string, readonly (string | number | boolean)[], (t: ThemeInput, v: never) => void][] = [
      ["--pp-btn-radius", RADII, (t, v) => (t.button.radius = v)],
      ["--pp-btn-shadow", SHADOWS, (t, v) => (t.button.shadow = v)],
      ["--pp-btn-border-width", [0, 1, 2, 3], (t, v) => ((t.button.variant = "fill"), (t.button.borderWidth = v))],
      ["--pp-font-body", FONT_IDS, (t, v) => (t.font.body = v)],
      ["--pp-font-heading", FONT_IDS, (t, v) => (t.font.heading = v)],
      ["--pp-font-size", SCALES, (t, v) => (t.font.scale = v)],
      ["--pp-width", WIDTHS, (t, v) => (t.layout.width = v)],
      ["--pp-gap", SPACINGS, (t, v) => (t.layout.spacing = v)],
      ["--pp-align", ALIGNS, (t, v) => (t.layout.align = v)],
      ["--pp-avatar-radius", AVATAR_SHAPES, (t, v) => (t.avatar.shape = v)],
      ["--pp-avatar-size", AVATAR_SIZES, (t, v) => (t.avatar.size = v)],
      ["--pp-avatar-ring", [true, false], (t, v) => (t.avatar.ring = v)],
      // fill and soft share the surface and differ by border, so compare both.
      ["--pp-btn-bg|--pp-btn-border", BUTTON_VARIANTS, (t, v) => (t.button.variant = v)],
    ];
    for (const [prop, values, apply] of cases) {
      const seen = values.map((v) => {
        const s = style((t) => apply(t, v as never));
        return prop.split("|").map((p) => s[p]).join(" ");
      });
      expect(new Set(seen).size, prop).toBe(values.length);
      for (const s of seen) expect(s, `${prop}: ${s}`).toMatch(SAFE);
    }
  });

  it("renders solid and gradient backgrounds, and never an image URL", () => {
    expect(style((t) => ((t.background.type = "solid"), (t.background.color = "#123456")))["--pp-bg"]).toBe("#123456");
    expect(
      style((t) => {
        t.background = { type: "gradient", color: "#111111", gradientTo: "#222222", gradientAngle: 45 };
      })["--pp-bg"],
    ).toBe("linear-gradient(45deg, #111111, #222222)");
    const image: ThemeConfig = { ...LEGACY_MINIMAL, background: { ...LEGACY_MINIMAL.background, type: "image", imageUrl: "https://img.example.com/bg.png" } } as ThemeConfig;
    const css = themeToStyle(storedThemeSchema.parse(image)) as Record<string, string>;
    expect(css["--pp-bg"]).toBe("#fafafa");
    expect(JSON.stringify(css)).not.toMatch(/url\(|img\.example/);
  });

  it("button variants: fill and soft are opaque, outline transparent, glass translucent", () => {
    const v = (variant: ThemeInput["button"]["variant"]) => style((t) => ((t.button.variant = variant), (t.button.color = "#336699")));
    expect(v("fill")["--pp-btn-bg"]).toBe("#336699");
    expect(v("soft")["--pp-btn-border"]).toBe("transparent");
    expect(v("outline")["--pp-btn-bg"]).toBe("transparent");
    expect(v("outline")["--pp-btn-border-width"]).toBe("2px"); // creator's 2px border kept
    expect(v("glass")["--pp-btn-bg"]).toBe("#33669929"); // 16% alpha, the contrast blending model
    expect(v("glass")["--pp-btn-blur"]).toBe("blur(12px)");
  });

  it("draws logos in black or white, whichever shows better on the button", () => {
    const logo = (color: string, textColor: string, variant: ThemeInput["button"]["variant"] = "fill", page = "#ffffff") =>
      style((t) => {
        t.background = { ...t.background, type: "solid", color: page };
        t.button = { ...t.button, variant, color, textColor };
      })["--logo"];
    expect(logo("#ffffff", "#767676")).toBe("#000000"); // mid greys pass on both white and black
    expect(logo("#000000", "#757575")).toBe("#ffffff");
    expect(logo("#ffffff", "#ffffff", "outline", "#111111")).toBe("#ffffff"); // the page shows through
    expect(logo("#000000", "#000000", "glass", "#fafafa")).toBe("#000000");
    for (const id of PRESET_IDS) {
      const t = presetTheme(id);
      const color = (themeToStyle(t) as Record<string, string>)["--logo"];
      expect(["#000000", "#ffffff"], id).toContain(color);
      for (const stop of backgroundStops(t)) expect(contrastRatio(color, buttonSurface(t, stop)), `${id} ${stop}`).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("emits only validated values for every preset", () => {
    for (const id of PRESET_IDS) {
      for (const [k, val] of Object.entries(themeToStyle(presetTheme(id)) as Record<string, string>)) {
        // The grain and blob layers are constants (checked on their own below); everything else is plain values.
        const rest = `${val}`.replace(NOISE_LAYER, "").replace(/url\("data:image\/svg\+xml,[^"]*"\)/g, "");
        expect(rest, `${id} ${k}`).toMatch(/^[#0-9a-zA-Z.,%()' /-]*$/);
      }
    }
  });
});

describe("contrast (WCAG 2.x)", () => {
  it("matches reference values", () => {
    expect(relativeLuminance("#ffffff")).toBeCloseTo(1, 6);
    expect(relativeLuminance("#000000")).toBe(0);
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 6);
    expect(contrastRatio("#ffffff", "#000000")).toBeCloseTo(21, 6);
    expect(contrastRatio("#123456", "#123456")).toBe(1);
    // The commonly cited AA boundary greys on white.
    expect(contrastRatio("#767676", "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio("#777777", "#ffffff")).toBeLessThan(4.5);
    expect(contrastRatio("#949494", "#ffffff")).toBeGreaterThanOrEqual(3);
    expect(contrastRatio("#959595", "#ffffff")).toBeLessThan(3);
  });

  it("blends a translucent color over an opaque one", () => {
    expect(blend("#ffffff", "#000000", 0.5)).toBe("#808080");
    expect(blend("#336699", "#ffffff", 0)).toBe("#ffffff");
    expect(blend("#336699", "#ffffff", 1)).toBe("#336699");
  });

  const theme = (over: Partial<Record<"type" | "bg" | "to" | "text" | "muted" | "accent" | "variant" | "btn" | "btnText", string>>) => ({
    background: { type: over.type ?? "solid", color: over.bg ?? "#ffffff", gradientTo: over.to ?? "#ffffff" },
    text: { color: over.text ?? "#000000", muted: over.muted ?? "#555555" },
    accent: over.accent ?? "#0000ff",
    button: { variant: over.variant ?? "fill", color: over.btn ?? "#000000", textColor: over.btnText ?? "#ffffff" },
  });

  it("passes a high-contrast theme", () => {
    expect(themeContrastIssues(theme({}))).toEqual([]);
  });

  it("checks every gradient stop and reports the worst", () => {
    const sampled = backgroundStops(theme({ type: "gradient", bg: "#ffffff", to: "#000000" }));
    expect([sampled[0], sampled.at(-1)]).toEqual(["#ffffff", "#000000"]);
    expect(backgroundStops(theme({ type: "solid", to: "#000000" }))).toEqual(["#ffffff"]);
    const issues = themeContrastIssues(theme({ type: "gradient", to: "#000000" }));
    expect(issues.map((i) => i.field)).toEqual(expect.arrayContaining(["text.color", "text.muted"]));
    expect(issues.find((i) => i.field === "text.color")?.ratio).toBeCloseTo(1, 6);
  });

  it("uses each variant's effective button surface", () => {
    expect(buttonSurface(theme({ variant: "fill", btn: "#123456" }), "#ffffff")).toBe("#123456");
    expect(buttonSurface(theme({ variant: "outline", btn: "#123456" }), "#abcdef")).toBe("#abcdef");
    expect(buttonSurface(theme({ variant: "glass", btn: "#ffffff" }), "#000000")).toBe(blend("#ffffff", "#000000", 0.16));
    // Outline: the label sits on the page, so white text on a white page fails…
    expect(themeContrastIssues(theme({ variant: "outline", btnText: "#ffffff" })).map((i) => i.field)).toContain("button.textColor");
    // …and the border is its only boundary (3:1); a filled button has no border check.
    expect(themeContrastIssues(theme({ variant: "outline", btn: "#eeeeee", btnText: "#000000" })).map((i) => i.field)).toContain("button.color");
    expect(themeContrastIssues(theme({ variant: "fill", btn: "#eeeeee", btnText: "#000000" })).map((i) => i.field)).not.toContain("button.color");
  });

  it("holds the accent to 3:1 and text to 4.5:1", () => {
    expect(themeContrastIssues(theme({ accent: "#949494" }))).toEqual([]);
    expect(themeContrastIssues(theme({ accent: "#959595" })).map((i) => i.field)).toEqual(["accent"]);
    expect(themeContrastIssues(theme({ muted: "#767676" }))).toEqual([]);
    const [muted] = themeContrastIssues(theme({ muted: "#777777" }));
    expect(muted).toMatchObject({ field: "text.muted", required: 4.5 });
    expect(muted.message).toMatch(/^Muted text contrast is 4\.4\d:1 against the background; it needs at least 4\.5:1\.$/);
  });

  it("keys issues as theme.<field> field errors", () => {
    const errors = contrastFieldErrors(themeContrastIssues(theme({ text: "#ffffff", accent: "#ffffff" })));
    expect(Object.keys(errors).sort()).toEqual(["theme.accent", "theme.text.color"]);
  });

  it("every preset passes, including the corrected Creator and Glass", () => {
    expect(THEME_PRESETS.map((p) => p.id)).toEqual([...PRESET_IDS]);
    for (const id of PRESET_IDS) expect(themeContrastIssues(presetTheme(id)), id).toEqual([]);
    expect(getPreset("creator").theme.button.color).toBe("#c2410c");
    expect(getPreset("glass").theme.background.color).toBe("#115e59");
  });
});

describe("link button titles and descriptions", () => {
  const css = readFileSync(path.join(SRC, "app/globals.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  /** Declarations of every rule whose selector mentions `.pp-btn` (title, description, states). */
  const buttonRules = [...css.matchAll(/([^{}]*\.pp-btn[^{}]*)\{([^}]*)\}/g)].map((m) => ({ selector: m[1].trim(), body: m[2] }));

  it("never fades or recolors button text: both use the validated button text color at full opacity", () => {
    expect(buttonRules.map((r) => r.selector)).toEqual(expect.arrayContaining([".pp-btn", ".pp-btn-label", ".pp-btn-desc"]));
    for (const { selector, body: decls } of buttonRules) {
      expect(decls, selector).not.toMatch(/(^|[;\s])opacity\s*:/);
      expect(decls, selector).not.toMatch(/(^|[;\s])filter\s*:/);
      expect(decls, selector).not.toMatch(/mix-blend-mode|color-mix/);
      const color = /(^|[;\s])color\s*:\s*([^;]+)/.exec(decls)?.[2]?.trim();
      if (color) expect(color, selector).toMatch(/^var\(--pp-btn-text(, *#[0-9a-f]{6})?\)$/);
    }
    expect(buttonRules.find((r) => r.selector === ".pp-btn")?.body).toMatch(/(^|[;\s])color:\s*var\(--pp-btn-text/);
  });

  it("renders a link description inside the button with no style of its own (Creator and Glass)", async () => {
    const { createElement } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { ProfileView } = await import("@/components/profile/profile-view");
    const { createDefaultDocument } = await import("@/features/profiles/document");
    for (const id of ["creator", "glass"] as const) {
      const doc = {
        ...createDefaultDocument("Alex"),
        theme: presetTheme(id),
        blocks: [
          {
            id: "00000000-0000-4000-8000-000000000001",
            type: "link" as const,
            version: 2,
            visible: true,
            config: { title: "Shop", url: "https://shop.example.com/", description: "New arrivals every week" },
          },
        ],
      };
      const html = renderToStaticMarkup(createElement(ProfileView, { document: doc, verified: false, mode: "public", now: Date.now() }));
      expect(html, id).toMatch(
        /<a class="pp-btn" href="https:\/\/shop\.example\.com\/"[^>]*><span class="pp-btn-label"><span class="pp-btn-title">Shop<\/span><span class="pp-btn-desc">New arrivals every week<\/span><\/span><\/a>/,
      );
      expect(html, id).toContain(`--pp-btn-text:${presetTheme(id).button.textColor}`);
    }
  });

  it("every preset's button text, title and description alike, is at least 4.5:1 on every button surface and stop", () => {
    for (const id of PRESET_IDS) {
      const t = presetTheme(id);
      for (const stop of backgroundStops(t)) {
        const ratio = contrastRatio(t.button.textColor, buttonSurface(t, stop));
        expect(ratio, `${id} on ${stop}`).toBeGreaterThanOrEqual(4.5);
      }
    }
    // The two presets the review measured below 4.5:1 with the old 0.8 opacity.
    const creator = presetTheme("creator");
    expect(contrastRatio(creator.button.textColor, buttonSurface(creator, creator.background.color))).toBeCloseTo(5.18, 2);
    const glass = presetTheme("glass");
    expect(contrastRatio(glass.button.textColor, buttonSurface(glass, glass.background.color))).toBeCloseTo(4.91, 2);
  });
});

describe("theme fonts (self-hosted)", () => {
  const files = (dir: string): string[] =>
    readdirSync(dir).flatMap((f) => {
      const p = path.join(dir, f);
      return statSync(p).isDirectory() ? files(p) : /\.(ts|tsx|css)$/.test(f) ? [p] : [];
    });

  it("no source file imports next/font/google", () => {
    const offenders = files(SRC).filter((f) => /next\/font\/google|fonts\.googleapis|fonts\.gstatic/.test(readFileSync(f, "utf8")));
    expect(offenders).toEqual([]);
  });

  it("every recognized font maps to a family the imported Fontsource CSS declares", () => {
    const fontsModule = readFileSync(path.join(SRC, "components/profile/theme-fonts.ts"), "utf8");
    const imports = [...fontsModule.matchAll(/^import "([^"]+\.css)";$/gm)].map((m) => m[1]);
    expect(imports).toHaveLength(12);
    const declared = new Set(
      imports.flatMap((spec) => [...readFileSync(path.resolve("node_modules", spec), "utf8").matchAll(/font-family: '([^']+)'/g)].map((m) => m[1])),
    );
    expect(Object.keys(FONT_STACKS).sort()).toEqual([...FONT_IDS].sort());
    for (const id of FONT_IDS) {
      const family = /^'([^']+)'/.exec(FONT_STACKS[id])?.[1];
      expect(declared.has(family ?? ""), `${id} → ${family}`).toBe(true);
    }
  });
});

const MEDIA = "/media/0b9a4b1e-7f55-4d7c-8d2a-3c1f0e6b7a11.webp";
const bg = (extra: Record<string, unknown>) => {
  const t = clone(getPreset("custom").theme) as unknown as Record<string, Record<string, unknown>>;
  t.background = { type: "solid", color: "#336699", gradientTo: "#112233", gradientAngle: 90, ...extra };
  return t;
};

describe("theme input contract: wallpaper options, shadow, fonts and the custom preset", () => {
  it.each<[string, unknown]>([
    ["a blur with an overlay", bg({ type: "blur", overlayOpacity: 0.5 })],
    ...PATTERNS.map((pattern): [string, unknown] => [`the ${pattern} pattern`, bg({ type: "pattern", pattern })]),
    ["a radial gradient", bg({ type: "gradient", gradientType: "radial" })],
    ["a gradient with grain", bg({ type: "gradient", noise: true })],
    ["an explicit linear, grain-free gradient", bg({ type: "gradient", gradientType: "linear", noise: false })],
    ["the strong shadow", { ...bg({}), button: { ...input().button, shadow: "strong" } }],
  ])("accepts %s", (_label, payload) => {
    expect(themeInputSchema.safeParse(payload).success).toBe(true);
  });

  it.each<[string, unknown]>([
    ["a blur without an overlay", bg({ type: "blur" })],
    ["a blur with an image address", bg({ type: "blur", overlayOpacity: 0.5, imageUrl: MEDIA })],
    ["a blur overlay above 90%", bg({ type: "blur", overlayOpacity: 0.95 })],
    ["a pattern without a pattern", bg({ type: "pattern" })],
    ["an unknown pattern", bg({ type: "pattern", pattern: "waves" })],
    ["a pattern on a solid fill", bg({ pattern: "blobs" })],
    ["a pattern on a gradient", bg({ type: "gradient", pattern: "blobs" })],
    ["an overlay on a pattern", bg({ type: "pattern", pattern: "blobs", overlayOpacity: 0.2 })],
    ["an overlay on a gradient", bg({ type: "gradient", overlayOpacity: 0.2 })],
    ["a gradient direction on a solid fill", bg({ gradientType: "radial" })],
    ["a gradient direction on a pattern", bg({ type: "pattern", pattern: "blobs", gradientType: "radial" })],
    ["grain on a solid fill", bg({ noise: true })],
    ["grain on a blur", bg({ type: "blur", overlayOpacity: 0.5, noise: false })],
    ["an unknown gradient type", bg({ type: "gradient", gradientType: "conic" })],
    ["grain as text", bg({ type: "gradient", noise: "yes" })],
    ["an unknown shadow", { ...bg({}), button: { ...input().button, shadow: "huge" } }],
    ["an unknown background type", bg({ type: "video" })],
  ])("rejects %s", (_label, payload) => {
    expect(themeInputSchema.safeParse(payload).success).toBe(false);
  });

  it("offers twelve fonts and the Custom preset first, and Custom passes contrast with the icon social style", () => {
    expect(FONT_IDS).toHaveLength(12);
    expect(PRESET_IDS[0]).toBe("custom");
    expect(getPreset("custom").socialStyle).toBe("icon");
    expect(themeContrastIssues(presetTheme("custom"))).toEqual([]);
  });
});

describe("canonical theme: options are stored only when they differ from the default", () => {
  /** What `canonicalTheme` stored before the wallpaper options existed. */
  const legacyCanonical = (t: ThemeInput) => ({
    version: 1,
    preset: t.preset,
    background: { type: t.background.type, color: t.background.color, gradientTo: t.background.gradientTo, gradientAngle: t.background.gradientAngle, overlayOpacity: 0 },
    text: t.text,
    accent: t.accent,
    button: t.button,
    font: t.font,
    layout: t.layout,
    avatar: t.avatar,
    social: { style: getPreset(t.preset).socialStyle },
  });

  it("every earlier preset still stores byte for byte the same JSON; only Midnight and Portfolio moved from soft to fill", () => {
    // Frozen copies of what each earlier preset stores, so a change to the presets or to canonicalTheme can't pass by changing both sides.
    // They match the stored JSON from before the redesign, except "soft" became "fill" in Midnight and Portfolio.
    const EARLIER = {
        "minimal": "{\"version\":1,\"preset\":\"minimal\",\"background\":{\"type\":\"solid\",\"color\":\"#fafafa\",\"gradientTo\":\"#f4f4f5\",\"gradientAngle\":180,\"overlayOpacity\":0},\"text\":{\"color\":\"#18181b\",\"muted\":\"#52525b\"},\"accent\":\"#18181b\",\"button\":{\"variant\":\"outline\",\"color\":\"#18181b\",\"textColor\":\"#18181b\",\"radius\":\"md\",\"shadow\":\"none\",\"borderWidth\":1},\"font\":{\"body\":\"inter\",\"heading\":\"inter\",\"scale\":\"md\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"normal\",\"align\":\"center\"},\"avatar\":{\"shape\":\"circle\",\"size\":\"md\",\"ring\":false},\"social\":{\"style\":\"icon\"}}",
        "midnight": "{\"version\":1,\"preset\":\"midnight\",\"background\":{\"type\":\"gradient\",\"color\":\"#0b1020\",\"gradientTo\":\"#1a1f3c\",\"gradientAngle\":160,\"overlayOpacity\":0},\"text\":{\"color\":\"#f1f5f9\",\"muted\":\"#a5b4cf\"},\"accent\":\"#7dd3fc\",\"button\":{\"variant\":\"fill\",\"color\":\"#1e2a4a\",\"textColor\":\"#e2e8f0\",\"radius\":\"lg\",\"shadow\":\"soft\",\"borderWidth\":0},\"font\":{\"body\":\"manrope\",\"heading\":\"manrope\",\"scale\":\"md\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"normal\",\"align\":\"center\"},\"avatar\":{\"shape\":\"circle\",\"size\":\"lg\",\"ring\":true},\"social\":{\"style\":\"icon\"}}",
        "editorial": "{\"version\":1,\"preset\":\"editorial\",\"background\":{\"type\":\"solid\",\"color\":\"#f6f1e7\",\"gradientTo\":\"#efe6d4\",\"gradientAngle\":180,\"overlayOpacity\":0},\"text\":{\"color\":\"#2b2118\",\"muted\":\"#6b5a49\"},\"accent\":\"#9a3412\",\"button\":{\"variant\":\"outline\",\"color\":\"#2b2118\",\"textColor\":\"#2b2118\",\"radius\":\"none\",\"shadow\":\"none\",\"borderWidth\":1},\"font\":{\"body\":\"inter\",\"heading\":\"dm-serif\",\"scale\":\"lg\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"relaxed\",\"align\":\"left\"},\"avatar\":{\"shape\":\"square\",\"size\":\"md\",\"ring\":false},\"social\":{\"style\":\"pill\"}}",
        "creator": "{\"version\":1,\"preset\":\"creator\",\"background\":{\"type\":\"solid\",\"color\":\"#fff7ed\",\"gradientTo\":\"#ffedd5\",\"gradientAngle\":180,\"overlayOpacity\":0},\"text\":{\"color\":\"#1c1917\",\"muted\":\"#57534e\"},\"accent\":\"#ea580c\",\"button\":{\"variant\":\"fill\",\"color\":\"#c2410c\",\"textColor\":\"#ffffff\",\"radius\":\"full\",\"shadow\":\"hard\",\"borderWidth\":2},\"font\":{\"body\":\"space-grotesk\",\"heading\":\"space-grotesk\",\"scale\":\"md\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"normal\",\"align\":\"center\"},\"avatar\":{\"shape\":\"circle\",\"size\":\"lg\",\"ring\":true},\"social\":{\"style\":\"icon\"}}",
        "portfolio": "{\"version\":1,\"preset\":\"portfolio\",\"background\":{\"type\":\"solid\",\"color\":\"#ffffff\",\"gradientTo\":\"#f8fafc\",\"gradientAngle\":180,\"overlayOpacity\":0},\"text\":{\"color\":\"#0f172a\",\"muted\":\"#64748b\"},\"accent\":\"#2563eb\",\"button\":{\"variant\":\"fill\",\"color\":\"#f1f5f9\",\"textColor\":\"#0f172a\",\"radius\":\"sm\",\"shadow\":\"none\",\"borderWidth\":0},\"font\":{\"body\":\"manrope\",\"heading\":\"fraunces\",\"scale\":\"md\"},\"layout\":{\"width\":\"wide\",\"spacing\":\"relaxed\",\"align\":\"left\"},\"avatar\":{\"shape\":\"rounded\",\"size\":\"md\",\"ring\":false},\"social\":{\"style\":\"pill\"}}",
        "neon": "{\"version\":1,\"preset\":\"neon\",\"background\":{\"type\":\"solid\",\"color\":\"#050505\",\"gradientTo\":\"#111111\",\"gradientAngle\":180,\"overlayOpacity\":0},\"text\":{\"color\":\"#f5f5f5\",\"muted\":\"#a3a3a3\"},\"accent\":\"#a3e635\",\"button\":{\"variant\":\"outline\",\"color\":\"#a3e635\",\"textColor\":\"#a3e635\",\"radius\":\"md\",\"shadow\":\"none\",\"borderWidth\":2},\"font\":{\"body\":\"jetbrains-mono\",\"heading\":\"space-grotesk\",\"scale\":\"md\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"normal\",\"align\":\"center\"},\"avatar\":{\"shape\":\"rounded\",\"size\":\"md\",\"ring\":true},\"social\":{\"style\":\"icon\"}}",
        "soft-gradient": "{\"version\":1,\"preset\":\"soft-gradient\",\"background\":{\"type\":\"gradient\",\"color\":\"#fbcfe8\",\"gradientTo\":\"#c7d2fe\",\"gradientAngle\":135,\"overlayOpacity\":0},\"text\":{\"color\":\"#1e1b4b\",\"muted\":\"#4c1d95\"},\"accent\":\"#7c3aed\",\"button\":{\"variant\":\"glass\",\"color\":\"#ffffff\",\"textColor\":\"#1e1b4b\",\"radius\":\"lg\",\"shadow\":\"soft\",\"borderWidth\":1},\"font\":{\"body\":\"manrope\",\"heading\":\"manrope\",\"scale\":\"md\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"normal\",\"align\":\"center\"},\"avatar\":{\"shape\":\"circle\",\"size\":\"lg\",\"ring\":true},\"social\":{\"style\":\"icon\"}}",
        "business": "{\"version\":1,\"preset\":\"business\",\"background\":{\"type\":\"solid\",\"color\":\"#f1f5f9\",\"gradientTo\":\"#e2e8f0\",\"gradientAngle\":180,\"overlayOpacity\":0},\"text\":{\"color\":\"#0f172a\",\"muted\":\"#475569\"},\"accent\":\"#1d4ed8\",\"button\":{\"variant\":\"fill\",\"color\":\"#1d4ed8\",\"textColor\":\"#ffffff\",\"radius\":\"sm\",\"shadow\":\"soft\",\"borderWidth\":0},\"font\":{\"body\":\"inter\",\"heading\":\"inter\",\"scale\":\"sm\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"compact\",\"align\":\"center\"},\"avatar\":{\"shape\":\"rounded\",\"size\":\"sm\",\"ring\":false},\"social\":{\"style\":\"pill\"}}",
        "music": "{\"version\":1,\"preset\":\"music\",\"background\":{\"type\":\"gradient\",\"color\":\"#2e1065\",\"gradientTo\":\"#831843\",\"gradientAngle\":200,\"overlayOpacity\":0},\"text\":{\"color\":\"#fdf4ff\",\"muted\":\"#f0abfc\"},\"accent\":\"#f472b6\",\"button\":{\"variant\":\"fill\",\"color\":\"#fdf4ff\",\"textColor\":\"#2e1065\",\"radius\":\"full\",\"shadow\":\"none\",\"borderWidth\":0},\"font\":{\"body\":\"space-grotesk\",\"heading\":\"fraunces\",\"scale\":\"lg\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"normal\",\"align\":\"center\"},\"avatar\":{\"shape\":\"circle\",\"size\":\"lg\",\"ring\":false},\"social\":{\"style\":\"icon\"}}",
        "glass": "{\"version\":1,\"preset\":\"glass\",\"background\":{\"type\":\"gradient\",\"color\":\"#115e59\",\"gradientTo\":\"#1e3a8a\",\"gradientAngle\":145,\"overlayOpacity\":0},\"text\":{\"color\":\"#f0fdfa\",\"muted\":\"#bae6fd\"},\"accent\":\"#5eead4\",\"button\":{\"variant\":\"glass\",\"color\":\"#ffffff\",\"textColor\":\"#f0fdfa\",\"radius\":\"lg\",\"shadow\":\"soft\",\"borderWidth\":1},\"font\":{\"body\":\"inter\",\"heading\":\"manrope\",\"scale\":\"md\"},\"layout\":{\"width\":\"normal\",\"spacing\":\"normal\",\"align\":\"center\"},\"avatar\":{\"shape\":\"circle\",\"size\":\"md\",\"ring\":true},\"social\":{\"style\":\"icon\"}}",
    } as const;
    for (const [id, stored] of Object.entries(EARLIER) as [keyof typeof EARLIER, string][]) {
      const preset = getPreset(id).theme;
      expect(JSON.stringify(presetTheme(id)), id).toBe(stored);
      expect(JSON.stringify(presetTheme(id)), id).toBe(JSON.stringify(legacyCanonical(preset)));
      expect(JSON.stringify(presetTheme(id)), id).not.toMatch(/"(pattern|gradientType|noise)"/);
    }
    expect(THEME_PRESETS.filter((p) => p.theme.button.variant === "soft")).toEqual([]);
    for (const id of ["midnight", "portfolio"] as const) {
      const fill = presetTheme(id);
      expect(fill.button).toMatchObject({ variant: "fill", borderWidth: 0 });
      // The same render as the soft style had at no border: same surface, a zero-width border.
      const soft = { ...fill, button: { ...fill.button, variant: "soft" as const } };
      const [a, b] = [themeToStyle(fill), themeToStyle(soft)] as Record<string, string>[];
      expect(a["--pp-btn-bg"]).toBe(b["--pp-btn-bg"]);
      expect(a["--pp-btn-border-width"]).toBe("0px");
      expect(b["--pp-btn-border-width"]).toBe("0px");
    }
  });

  it("stores each new option exactly and nothing for its default", () => {
    const store = (extra: Record<string, unknown>) => canonicalTheme(themeInputSchema.parse(bg(extra))).background;
    expect(store({ type: "gradient", gradientType: "radial", noise: true })).toEqual({
      type: "gradient", color: "#336699", gradientTo: "#112233", gradientAngle: 90, gradientType: "radial", noise: true, overlayOpacity: 0,
    });
    expect(store({ type: "gradient", gradientType: "linear", noise: false })).toEqual({ type: "gradient", color: "#336699", gradientTo: "#112233", gradientAngle: 90, overlayOpacity: 0 });
    expect(store({ type: "pattern", pattern: "checker" })).toEqual({ type: "pattern", color: "#336699", gradientTo: "#112233", gradientAngle: 90, pattern: "checker", overlayOpacity: 0 });
    expect(store({ type: "blur", overlayOpacity: 0.4 })).toEqual({ type: "blur", color: "#336699", gradientTo: "#112233", gradientAngle: 90, overlayOpacity: 0.4 });
  });

  it("round-trips every new option through the stored form and stays editable", () => {
    for (const extra of [
      { type: "gradient", gradientType: "radial" },
      { type: "gradient", noise: true },
      { type: "pattern", pattern: "stripes" },
      { type: "blur", overlayOpacity: 0.7 },
    ]) {
      const parsed = themeInputSchema.parse(bg(extra));
      const stored = canonicalTheme(parsed);
      expect(assessStoredTheme(stored), JSON.stringify(extra)).toMatchObject({ status: "editable", reasons: [] });
      expect(toThemeInput(stored)).toEqual(parsed);
    }
  });

  it("older stored themes stay editable, a soft button included, and a reading keeps absent options at their defaults", () => {
    const soft = { ...presetTheme("minimal"), button: { ...presetTheme("minimal").button, variant: "soft" as const } };
    expect(assessStoredTheme(soft).status).toBe("editable");
    expect(toThemeInput(assessStoredTheme(soft).theme).button.variant).toBe("soft");
    expect(toThemeInput(LEGACY_MINIMAL as ThemeConfig).background).toEqual({ type: "solid", color: "#fafafa", gradientTo: "#f4f4f5", gradientAngle: 180 });
  });

  it.each([
    ["grain stored on a solid fill", { type: "solid", noise: true }, "fields"],
    ["a radial type stored on a solid fill", { type: "solid", gradientType: "radial" }, "fields"],
    ["a default linear type stored explicitly", { type: "gradient", gradientType: "linear" }, "fields"],
    ["an image address stored on a blur", { type: "blur", overlayOpacity: 0.5, imageUrl: MEDIA }, "image"],
  ])("locks a stored theme with %s", (_label, extra, reason) => {
    const raw = { ...clone(LEGACY_MINIMAL), background: { ...LEGACY_MINIMAL.background, ...extra } };
    const r = assessStoredTheme(raw);
    expect(r.status).toBe("locked");
    expect(r.reasons).toContain(reason);
  });

  it("reads a stored pattern without its pattern as unreadable", () => {
    expect(assessStoredTheme({ ...clone(LEGACY_MINIMAL), background: { ...LEGACY_MINIMAL.background, type: "pattern" } }).status).toBe("invalid");
  });
});

describe("themeToStyle: wallpaper options and shadow draw only fixed values", () => {
  const style = (extra: Record<string, unknown>, blurImage?: string) =>
    themeToStyle(canonicalTheme(themeInputSchema.parse(bg(extra))), { blurImage }) as Record<string, string>;
  const SAFE = /^[#0-9a-zA-Z.,%()' /-]*$/;
  /** The constants a value may carry besides the plain set: the grain image and an uploaded-media URL. */
  const stripConstants = (v: string) => v.replace(NOISE_LAYER, "").replace(blobsLayer(patternInk("#336699")), "").replace(/url\("\/media\/[0-9a-f-]{36}\.webp\?still=1"\)/g, "");

  it("draws a radial gradient from the page's top and linear ones at their angle", () => {
    expect(style({ type: "gradient", gradientType: "radial" })["--pp-bg"]).toBe("radial-gradient(circle at 50% 0%, #336699, #112233)");
    expect(style({ type: "gradient" })["--pp-bg"]).toBe("linear-gradient(90deg, #336699, #112233)");
  });

  it("layers the fixed grain image over a gradient, and only over a gradient", () => {
    const grain = style({ type: "gradient", noise: true })["--pp-bg"];
    expect(grain).toBe(`${NOISE_LAYER}, linear-gradient(90deg, #336699, #112233)`);
    expect(NOISE_LAYER).toMatch(/^url\("data:image\/svg\+xml,[A-Za-z0-9%'()._~!*-]+"\) 0 0 \/ 160px 160px$/);
    expect(decodeURIComponent(NOISE_LAYER)).toContain(`opacity='${NOISE_ALPHA}'`);
    expect(style({ type: "gradient", gradientType: "radial", noise: true })["--pp-bg"]).toContain("radial-gradient");
    expect(style({})["--pp-bg"]).toBe("#336699");
  });

  it("draws each pattern from its template in the validated ink over the color, without any URL", () => {
    const ink = patternInk("#336699");
    expect(ink).toBe(blend("#ffffff", "#336699", PATTERN_ALPHA));
    const seen = new Set<string>();
    for (const pattern of PATTERNS) {
      const v = style({ type: "pattern", pattern })["--pp-bg"];
      seen.add(v);
      expect(v, pattern).toContain(pattern === "blobs" ? encodeURIComponent(ink) : ink);
      expect(v, pattern).toMatch(pattern === "blobs" ? /^url\("data:image\/svg\+xml,[A-Za-z0-9%'()._~!*-]+"\) 0 0 \/ 160px 160px/ : /gradient\(/);
      expect(v, pattern).toMatch(/, #336699$/);
      if (pattern !== "blobs") expect(v, pattern).not.toMatch(/url\(/);
      expect(stripConstants(v) || "", pattern).toMatch(SAFE);
    }
    expect(seen.size).toBe(PATTERNS.length);
    expect(patternInk("#fafafa")).toBe(blend("#000000", "#fafafa", PATTERN_ALPHA));
  });

  it("draws a blur from an uploaded avatar only, under the overlay; an external avatar never reaches CSS", () => {
    const blur = { type: "blur", overlayOpacity: 0.5 };
    const withAvatar = style(blur, MEDIA);
    expect(withAvatar["--pp-blur-image"]).toBe(`url("${MEDIA}?still=1")`);
    expect(withAvatar["--pp-blur-overlay"]).toBe("rgb(0 0 0 / 0.5)");
    expect(withAvatar["--pp-bg"]).toBe("linear-gradient(rgb(0 0 0 / 0.5), rgb(0 0 0 / 0.5)), #336699");
    for (const external of ["https://img.example.com/me.png", "javascript:alert(1)", '/media/x.webp");}body{', undefined]) {
      const css = style(blur, external);
      expect(css, String(external)).not.toHaveProperty("--pp-blur-image");
      expect(JSON.stringify(css), String(external)).not.toMatch(/url\(|example\.com|javascript/);
    }
    // Another background type never takes the avatar.
    expect(style({}, MEDIA)).not.toHaveProperty("--pp-blur-image");
  });

  it("takes the backdrop's photo from an upload only", () => {
    const photo = (url?: string) => themeToStyle(canonicalTheme(input()), { photo: url }) as Record<string, string>;
    expect(photo(MEDIA)["--pp-photo"]).toBe(`url("${MEDIA}?still=1")`);
    for (const other of ["https://img.example.com/me.png", "javascript:alert(1)", '/media/x.webp");}body{', undefined]) {
      expect(photo(other), String(other)).not.toHaveProperty("--pp-photo");
    }
  });

  it("maps the strong shadow to a fixed, distinct value", () => {
    const shadows = SHADOWS.map((s) => (themeToStyle(canonicalTheme({ ...input(), button: { ...input().button, shadow: s } })) as Record<string, string>)["--pp-btn-shadow"]);
    expect(new Set(shadows).size).toBe(SHADOWS.length);
    expect(shadows[SHADOWS.indexOf("strong")]).toMatch(SAFE);
  });

  it("every value of every new option is a lookup entry, a validated color, a bounded number or a constant", () => {
    const options = [
      { type: "gradient", gradientType: "radial", noise: true },
      { type: "gradient", noise: true, animate: true },
      ...PATTERNS.map((pattern) => ({ type: "pattern", pattern })),
      { type: "blur", overlayOpacity: 0.9 },
    ];
    for (const extra of options) {
      for (const [k, v] of Object.entries(style(extra, MEDIA))) expect(stripConstants(v), `${JSON.stringify(extra)} ${k}`).toMatch(SAFE);
    }
  });
});

describe("contrast: pattern, grain and blur backgrounds", () => {
  const theme = (background: Record<string, unknown>, over: Partial<{ text: string; muted: string }> = {}) => ({
    background: { type: "solid", color: "#ffffff", gradientTo: "#ffffff", ...background },
    text: { color: over.text ?? "#000000", muted: over.muted ?? "#555555" },
    accent: "#0000ff",
    button: { variant: "fill", color: "#000000", textColor: "#ffffff" },
  });

  it("scores a pattern against the color and its ink", () => {
    const stops = backgroundStops(theme({ type: "pattern", color: "#ffffff" }));
    expect(stops).toEqual(["#ffffff", patternInk("#ffffff")]);
    // Text that just passes on the plain color fails on its ink.
    const edge = "#6f6f6f";
    expect(contrastRatio(edge, "#ffffff")).toBeGreaterThanOrEqual(4.5);
    expect(contrastRatio(edge, patternInk("#ffffff"))).toBeLessThan(4.5);
    expect(themeContrastIssues(theme({ type: "solid" }, { muted: edge }))).toEqual([]);
    expect(themeContrastIssues(theme({ type: "pattern" }, { muted: edge })).map((i) => i.field)).toContain("text.muted");
  });

  it("scores grain as each stop darkened and lightened by the grain's alpha, for radial gradients too", () => {
    const t = theme({ type: "gradient", color: "#808080", gradientTo: "#202020", noise: true });
    expect([...backgroundStops(t).slice(0, 2), ...backgroundStops(t).slice(-2)]).toEqual([
      blend("#000000", "#808080", NOISE_ALPHA),
      blend("#ffffff", "#808080", NOISE_ALPHA),
      blend("#000000", "#202020", NOISE_ALPHA),
      blend("#ffffff", "#202020", NOISE_ALPHA),
    ]);
    expect(backgroundStops({ ...t, background: { ...t.background, gradientType: "radial" } })).toEqual(backgroundStops(t));
    const plain = backgroundStops(theme({ type: "gradient", color: "#808080", gradientTo: "#202020" }));
    expect([plain[0], plain.at(-1)]).toEqual(["#808080", "#202020"]);
    expect(backgroundStops(t)).toHaveLength(plain.length * 2);
  });

  it("scores a gradient's middle, which in sRGB can be darker than both ends", () => {
    // Black clears 4.5:1 on #ff0000 and on #009400, but not on the brown between them.
    expect(contrastRatio("#000000", "#ff0000")).toBeGreaterThan(4.5);
    expect(contrastRatio("#000000", "#009400")).toBeGreaterThan(4.5);
    const t = theme({ type: "gradient", color: "#ff0000", gradientTo: "#009400" }, { text: "#000000", muted: "#000000" });
    const issue = themeContrastIssues(t).find((i) => i.field === "text.color");
    expect(issue?.ratio).toBeLessThan(3.5);
    // A dip just under the threshold, which evenly spaced samples miss.
    const near = theme({ type: "gradient", color: "#a7de1d", gradientTo: "#cf04df" }, { text: "#010101", muted: "#010101" });
    expect(themeContrastIssues(near).find((i) => i.field === "text.color")?.ratio).toBeLessThan(4.5);
  });

  it("lists exactly the colors a gradient paints, including where two channels round at once", () => {
    // Every color of the blend, by exact scan: t = k / 2^20 (finer than any span: distinct rounding points are >= 1 / 510^2 apart) plus each rounding point.
    const oracle = (from: string, to: string) => {
      const ch = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
      const [a, b] = [ch(from), ch(to)];
      const out = new Set<string>();
      const add = (p: number, q: number) =>
        out.add(`#${a.map((x, i) => Math.floor((2 * (x * q + (b[i] - x) * p) + q) / (2 * q)).toString(16).padStart(2, "0")).join("")}`);
      for (let i = 0; i < 3; i++) for (let v = 0; v < 255; v++) if (b[i] !== a[i]) { const p = 2 * v + 1 - 2 * a[i], q = 2 * (b[i] - a[i]); if (p / q >= 0 && p / q <= 1) add(q > 0 ? p : -p, Math.abs(q)); }
      for (let k = 0; k <= 2 ** 20; k++) add(k, 2 ** 20);
      return out;
    };
    for (const [from, to] of [["#000300", "#030000"], ["#030400", "#000100"], ["#a7de1d", "#cf04df"], ["#ff0000", "#009400"], ["#123456", "#123456"]]) {
      const stops = backgroundStops(theme({ type: "gradient", color: from, gradientTo: to }));
      expect(stops[0]).toBe(from);
      expect(new Set(stops)).toEqual(oracle(from, to));
    }
    expect(backgroundStops(theme({ type: "gradient", color: "#000300", gradientTo: "#030000" }))).toContain("#030100");
    expect(backgroundStops(theme({ type: "gradient", color: "#030400", gradientTo: "#000100" }))).not.toContain("#000200");
  });

  it("scores a blur by the image rule whether or not there is an avatar, as a function of the theme alone", () => {
    const t = theme({ type: "blur", color: "#111111", overlayOpacity: 0.6 });
    expect(usesImageRule(t.background)).toBe(true);
    expect(backgroundStops(t)).toEqual(imageExtremes(0.6));
    // Dark text can't be guaranteed over any picture; white text with a strong overlay can.
    expect(themeContrastIssues(t).map((i) => i.field)).toEqual(expect.arrayContaining(["text.color"]));
    const light = theme({ type: "blur", color: "#111111", overlayOpacity: 0.9 }, { text: "#ffffff", muted: "#e4e4e7" });
    expect(themeContrastIssues({ ...light, accent: "#ffffff", button: { variant: "fill", color: "#ffffff", textColor: "#111111" } })).toEqual([]);
    // A mid-luminance color has no guaranteed contrast over a picture.
    expect(themeContrastIssues(theme({ type: "blur", overlayOpacity: 0 }, { text: "#767676", muted: "#767676" })).find((i) => i.field === "text.color")?.ratio).toBe(1);
  });
});

describe("title color, blobs, animation, pre-made gradients, matching and button styles", () => {
  it("stores a title color only when set; the name uses it, else the text color", () => {
    const plain = canonicalTheme(input());
    expect(plain.text).not.toHaveProperty("title");
    expect((themeToStyle(plain) as Record<string, string>)["--pp-title"]).toBe(plain.text.color);
    const titled = canonicalTheme(themeInputSchema.parse({ ...input(), text: { ...input().text, title: "#ABCDEF" } }));
    expect(titled.text.title).toBe("#abcdef");
    expect((themeToStyle(titled) as Record<string, string>)["--pp-title"]).toBe("#abcdef");
    expect(assessStoredTheme(titled).status).toBe("editable");
    expect(toThemeInput(titled).text.title).toBe("#abcdef");
    expect(themeInputSchema.safeParse({ ...input(), text: { ...input().text, title: "red" } }).success).toBe(false);
  });

  it("holds the title to 4.5:1 on every stop, reporting it as its own field", () => {
    const withTitle = (title: string) => canonicalTheme({ ...input(), text: { ...input().text, title } });
    expect(themeContrastIssues(withTitle("#fafafa")).map((i) => i.field)).toContain("text.title");
    expect(themeContrastIssues(withTitle("#18181b")).map((i) => i.field)).not.toContain("text.title");
  });

  it("builds the blobs image from one constant shape; only the validated ink can differ", () => {
    const [a, b] = ["#aabbcc", "#112233"].map((ink) => decodeURIComponent(blobsLayer(ink)).replace(ink, "INK"));
    expect(a).toBe(b);
    expect(a).toContain("fill='INK'");
    for (const bad of ["red", "#abc", "#AABBCC", "#aabbcc'/><script", ""]) expect(() => blobsLayer(bad), bad).toThrow();
  });

  it("animates only a gradient, with an explicit size and stored only when on", () => {
    const g = (extra: Record<string, unknown>) => themeInputSchema.safeParse(bg({ type: "gradient", ...extra }));
    expect(g({ animate: true }).success).toBe(true);
    expect(themeInputSchema.safeParse(bg({ animate: true })).success).toBe(false);
    expect(themeInputSchema.safeParse(bg({ type: "pattern", pattern: "grid", animate: false })).success).toBe(false);
    const stored = canonicalTheme(themeInputSchema.parse(bg({ type: "gradient", animate: true, noise: true })));
    expect(stored.background).toMatchObject({ animate: true, noise: true });
    expect((themeToStyle(stored) as Record<string, string>)["--pp-bg-size"]).toBe("160px 160px, 200% 200%");
    expect(canonicalTheme(themeInputSchema.parse(bg({ type: "gradient", animate: false }))).background).not.toHaveProperty("animate");
    expect(themeToStyle(canonicalTheme(themeInputSchema.parse(bg({ type: "gradient" }))))).not.toHaveProperty("--pp-bg-size");
    // The motion is opt-out for people who ask for less: the rule sits inside no-preference.
    const css = readFileSync(path.join(SRC, "app/globals.css"), "utf8");
    expect(css).toMatch(/@media \(prefers-reduced-motion: no-preference\) \{\s*\.pp-root\[data-animate\] \{\s*animation:/);
  });

  it("offers nine valid pre-made gradients", async () => {
    const { PREMADE_GRADIENTS } = await import("@/features/themes/gradients");
    expect(PREMADE_GRADIENTS).toHaveLength(9);
    expect(new Set(PREMADE_GRADIENTS.map((p) => p.id)).size).toBe(9);
    for (const p of PREMADE_GRADIENTS) {
      const background = { type: "gradient", color: p.color, gradientTo: p.gradientTo, gradientAngle: p.gradientAngle, ...(p.gradientType ? { gradientType: p.gradientType } : {}) };
      expect(themeInputSchema.safeParse(bg(background)).success, p.id).toBe(true);
    }
  });

  it("scores a color whose luminance falls between a gradient's stops as having no contrast", () => {
    for (const gradientType of ["linear", "radial"] as const) {
      const t = { ...input(), background: { type: "gradient", color: "#000000", gradientTo: "#ffffff", gradientAngle: 90, gradientType }, text: { ...input().text, color: "#757575" } } as unknown as ThemeInput;
      // #757575 clears 4.5:1 against both ends, but the gradient passes through the same gray.
      expect(contrastRatio("#757575", "#000000")).toBeGreaterThanOrEqual(4.5);
      expect(contrastRatio("#757575", "#ffffff")).toBeGreaterThanOrEqual(4.5);
      expect(themeContrastIssues(t).find((i) => i.field === "text.color")?.ratio).toBe(1);
    }
    const outside = { ...input(), background: { type: "gradient", color: "#ffffff", gradientTo: "#e5e7eb", gradientAngle: 90 }, text: { ...input().text, color: "#111111" } } as unknown as ThemeInput;
    expect(themeContrastIssues(outside).find((i) => i.field === "text.color")).toBeUndefined();
  });

  it("every pre-made gradient, with or without grain, can be matched to readable colors for every button style", async () => {
    const { matchThemeToBackground } = await import("@/features/themes/match");
    const { PREMADE_GRADIENTS } = await import("@/features/themes/gradients");
    const failing: string[] = [];
    for (const g of PREMADE_GRADIENTS) {
      for (const noise of [false, true]) {
        for (const variant of ["fill", "outline", "glass"] as const) {
          const { id, label, ...colors } = g;
          void label;
          const background = { type: "gradient", ...colors, ...(noise ? { noise: true } : {}) };
          const button = { ...input().button, variant, ...(variant === "glass" ? { color: "#ffffff" } : {}) };
          const out = matchThemeToBackground({ ...input(), background, button } as unknown as ThemeInput);
          if (themeContrastIssues(out).length) failing.push(`${id} noise=${noise} ${variant}`);
        }
      }
    }
    expect(failing).toEqual([]);
  });

  it("keeps Back on the Text panel when its title color is unfinished", async () => {
    const { panelHosts } = await import("@/components/editor/design/model");
    expect(panelHosts("text", "text.title")).toBe(true);
    expect(panelHosts("text", "text.color")).toBe(true);
    expect(panelHosts("text", "text.muted")).toBe(false);
  });

  it("hides the button rows the reference hides and keeps hidden settings from changing the page", async () => {
    const { visibleButtonFields, buttonForVariant } = await import("@/features/themes/buttons");
    expect(visibleButtonFields("fill")).toMatchObject({ color: true, shadow: true });
    expect(visibleButtonFields("outline")).toMatchObject({ color: true, shadow: false });
    // Glass draws its shadow, so the row shows; its tint row shows only for a tint other than the default white.
    expect(visibleButtonFields("glass")).toMatchObject({ color: false, shadow: true });
    expect(visibleButtonFields("glass", "#1e293b")).toMatchObject({ color: true, shadow: true });
    const strong = { ...input().button, variant: "fill" as const, shadow: "strong" as const, color: "#336699" };
    expect(buttonForVariant(strong, "glass")).toMatchObject({ variant: "glass", shadow: "strong", color: "#ffffff" });
    expect(buttonForVariant(strong, "outline")).toMatchObject({ variant: "outline", shadow: "none", color: "#336699" });
    expect(buttonForVariant({ ...strong, borderWidth: 0 }, "fill")).toEqual({ ...strong, borderWidth: 0 });
    // Border thickness only shows for Outline: leaving it resets the width (a glass edge is 1 px).
    const thick = { ...strong, variant: "outline" as const, shadow: "none" as const, borderWidth: 3 };
    expect(buttonForVariant(thick, "outline").borderWidth).toBe(3);
    expect(buttonForVariant(thick, "fill").borderWidth).toBe(0);
    expect(buttonForVariant(thick, "glass").borderWidth).toBe(1);
    expect(buttonForVariant({ ...strong, borderWidth: 0 }, "outline").borderWidth).toBe(1);
  });

  it("matching recolors for any background that one text color can serve (500 random ones) and touches nothing else", async () => {
    const { matchThemeToBackground } = await import("@/features/themes/match");
    let a = 12345;
    const rnd = () => ((a = (a * 1664525 + 1013904223) >>> 0) / 4294967296);
    const hex = (light: boolean) => {
      // Light colors sit in the top half of each channel, dark ones in the bottom third.
      const ch = () => Math.floor(light ? 150 + rnd() * 105 : rnd() * 80).toString(16).padStart(2, "0");
      return `#${ch()}${ch()}${ch()}`;
    };
    for (let i = 0; i < 500; i++) {
      const light = rnd() < 0.5;
      const kind = ["solid", "gradient", "pattern", "blur"][i % 4];
      const background: Record<string, unknown> = { type: kind, color: hex(light), gradientTo: hex(light), gradientAngle: 90 };
      if (kind === "gradient") Object.assign(background, rnd() < 0.5 ? { noise: true } : {}, rnd() < 0.5 ? { gradientType: "radial" } : {});
      if (kind === "pattern") background.pattern = PATTERNS[i % PATTERNS.length];
      if (kind === "blur") background.overlayOpacity = 0.6 + Math.floor(rnd() * 7) / 20;
      const variant = (["fill", "outline", "glass", "soft"] as const)[i % 4];
      const start = { ...input(), background, button: { ...input().button, variant, ...(variant === "glass" ? { color: "#ffffff" } : {}) }, text: { ...input().text, color: "#808080", muted: "#808080", title: "#808080" }, accent: "#808080" } as unknown as ThemeInput;
      const out = matchThemeToBackground(start);
      expect(themeContrastIssues(out), JSON.stringify(background) + variant).toEqual([]);
      expect(themeInputSchema.safeParse(out).success).toBe(true);
      expect({ background: out.background, font: out.font, layout: out.layout, avatar: out.avatar, preset: out.preset }).toEqual({
        background: start.background, font: start.font, layout: start.layout, avatar: start.avatar, preset: start.preset,
      });
      expect(out.button.variant).toBe(variant);
      if (variant === "glass") expect(out.button.color).toBe("#ffffff"); // the hidden tint is left as set
    }
  });
});
