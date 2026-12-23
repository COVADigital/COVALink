import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { toBlockInput, toEditorItems } from "@/components/editor/block-items";
import { socialBrandColor } from "@/components/profile/social-mark";
import { ProfileView } from "@/components/profile/profile-view";
import { parseBlock } from "@/features/blocks/block";
import { BLOCK_INPUT_SCHEMAS, versionToStore } from "@/features/blocks/definitions";
import { SOCIAL_PLATFORMS } from "@/features/blocks/social-platforms";
import { createDefaultDocument } from "@/features/profiles/document";
import { getPreset } from "@/features/themes/presets";
import { storedThemeSchema, themeInputSchema, type ThemeInput } from "@/features/themes/schema";
import { pruneSocial, socialInk, socialInkWarning } from "@/features/themes/social";
import { assessStoredTheme, canonicalTheme, presetTheme, toThemeInput } from "@/features/themes/theme";

const ID = "00000000-0000-4000-8000-000000000001";
const input = (): ThemeInput => JSON.parse(JSON.stringify(getPreset("creator").theme));

describe("social icon colour choice", () => {
  it("auto draws nothing of its own; brand, theme and custom give one color; an icon's own color wins", () => {
    expect(socialInk(undefined, undefined, "#111111")).toBeUndefined();
    expect(socialInk({ color: "auto" }, undefined, "#111111")).toBeUndefined();
    expect(socialInk({ color: "brand" }, undefined, "#111111")).toBe("#111111");
    expect(socialInk({ color: "brand" })).toBeUndefined(); // the globe has no brand color
    expect(socialInk({ color: "theme" })).toBe("var(--pp-btn-text)");
    expect(socialInk({ color: "custom", customColor: "#ff0000" }, undefined, "#111111")).toBe("#ff0000");
    expect(socialInk({ color: "custom" })).toBeUndefined();
    for (const color of ["auto", "brand", "theme", "custom"] as const) expect(socialInk({ color, customColor: "#ff0000" }, "#00ff00", "#111111")).toBe("#00ff00");
  });

  it("knows each logo's own color, LinkedIn's blue, and no color for the website globe", () => {
    expect(socialBrandColor("facebook")).toBe("#0866ff");
    expect(socialBrandColor("linkedin")).toBe("#0a66c2");
    expect(socialBrandColor("website")).toBeUndefined();
    for (const p of SOCIAL_PLATFORMS.filter((p) => p.id !== "website")) expect(socialBrandColor(p.id), p.id).toMatch(/^#[0-9a-f]{6}$/);
  });

  it("stores only what differs from the default", () => {
    expect(pruneSocial()).toBeUndefined();
    expect(pruneSocial({ color: "auto", customColor: "#ff0000", outline: false })).toBeUndefined();
    expect(pruneSocial({ color: "custom", customColor: "#ff0000", outline: true })).toEqual({ color: "custom", customColor: "#ff0000", outline: true });
    expect(pruneSocial({ color: "brand", customColor: "#ff0000" })).toEqual({ color: "brand" });
    expect(pruneSocial({ outline: true })).toEqual({ outline: true });
  });

  it("warns, without blocking, when the color has under 3:1 contrast with the button", () => {
    const t = presetTheme("minimal");
    expect(socialInkWarning(t, t.button.textColor)).toBeUndefined();
    expect(socialInkWarning(t, t.background.color)).toMatch(/1\.00:1 against the button/);
  });
});

describe("theme storage of the icon colors", () => {
  it("an unchanged theme is stored exactly as before, and an old stored theme still reads", () => {
    const t = canonicalTheme(input());
    expect(t.social).toEqual({ style: getPreset("creator").socialStyle });
    expect(toThemeInput(t)).not.toHaveProperty("social");
    expect(assessStoredTheme(t).status).toBe("editable");
  });

  it("round-trips a chosen color and outline, still version 1", () => {
    const t = canonicalTheme({ ...input(), social: { color: "custom", customColor: "#aa00ff", outline: true } });
    expect(t.version).toBe(1);
    expect(t.social).toEqual({ style: getPreset("creator").socialStyle, color: "custom", customColor: "#aa00ff", outline: true });
    expect(storedThemeSchema.parse(t)).toEqual(t);
    expect(toThemeInput(t).social).toEqual({ color: "custom", customColor: "#aa00ff", outline: true });
    expect(assessStoredTheme(t).status).toBe("editable");
    // Back to the defaults: nothing extra is stored.
    expect(canonicalTheme({ ...input(), social: { color: "auto", outline: false } }).social).toEqual({ style: getPreset("creator").socialStyle });
  });

  it("an earlier release, which ignores unknown social keys, still parses it (its editor shows it locked)", () => {
    const t = canonicalTheme({ ...input(), social: { color: "brand", outline: true } });
    const earlier = storedThemeSchema.parse({ ...t, social: { style: t.social.style } });
    expect(earlier.social).toEqual({ style: t.social.style });
  });

  it("the client contract refuses a custom color without a color, a color without custom, and anything else", () => {
    const parse = (social: unknown) => themeInputSchema.safeParse({ ...input(), social }).success;
    expect(parse({ color: "custom", customColor: "#aa00ff" })).toBe(true);
    expect(parse({ color: "brand", outline: true })).toBe(true);
    expect(parse({ color: "custom" })).toBe(false);
    expect(parse({ color: "brand", customColor: "#aa00ff" })).toBe(false);
    expect(parse({ color: "custom", customColor: "red" })).toBe(false);
    expect(parse({ color: "rainbow" })).toBe(false);
    expect(parse({ style: "pill" })).toBe(false);
  });
});

describe("an icon's own color", () => {
  const items = (extra: object = {}) => [{ platform: "github", url: "https://github.com/ana", ...extra }, { platform: "x", url: "https://x.com/ana" }];
  const config = (list: unknown[]) => ({ items: list, style: "inherit" });

  it("is stored only when set: such a block is version 4, others keep the older version", () => {
    expect(versionToStore("social", BLOCK_INPUT_SCHEMAS.social.parse(config(items())))).toBe(2);
    expect(versionToStore("social", BLOCK_INPUT_SCHEMAS.social.parse(config(items({ hidden: true }))))).toBe(3);
    const colored = BLOCK_INPUT_SCHEMAS.social.parse(config(items({ color: "#AA00FF" })));
    expect(colored.items[0].color).toBe("#aa00ff");
    expect(versionToStore("social", colored)).toBe(4);
  });

  it("must be a #rrggbb color", () => {
    for (const color of ["red", "#fff", "#ggg000", "aa00ff", "#aa00ff;x"]) expect(BLOCK_INPUT_SCHEMAS.social.safeParse(config(items({ color }))).success, color).toBe(false);
  });

  it("survives the editor's rows", () => {
    const block = parseBlock({ id: ID, type: "social", version: 4, visible: true, config: config(items({ color: "#aa00ff" })) });
    if (!block.success) throw new Error("unreadable");
    expect(toBlockInput(toEditorItems([block.block]))[0].config).toMatchObject({ items: [{ platform: "github", color: "#aa00ff" }, { platform: "x" }] });
    expect(JSON.stringify(toBlockInput(toEditorItems([block.block]))[0].config)).not.toMatch(/"x","url":"https:\/\/x.com\/ana","color"/);
  });
});

describe("rendering the icon colors", () => {
  const render = (look: object | undefined, list: object[] = [{ platform: "facebook", url: "https://facebook.com/ana" }, { platform: "website", url: "https://ana.example/" }]) => {
    const d = createDefaultDocument("Ana");
    const block = parseBlock({ id: ID, type: "social", version: 4, visible: true, config: { items: list, style: "inherit" } });
    if (!block.success) throw new Error("unreadable");
    return renderToStaticMarkup(createElement(ProfileView, { document: { ...d, theme: { ...d.theme, social: { style: "icon", ...look } }, blocks: [block.block] }, verified: false, mode: "preview", now: 0 }));
  };

  it("auto is today's markup: no color of its own, Facebook on its white disc", () => {
    const html = render(undefined);
    expect(html).toContain('<ul class="pp-social" data-style="icon" aria-label="Social links">');
    expect(html).not.toContain('style="--logo');
    expect(html).toContain('<circle cx="12" cy="12" r="11.5" fill="#fff">');
  });

  it("brand draws each logo in its own color, the globe in the button's", () => {
    const html = render({ color: "brand" });
    expect(html).toContain("--logo:#0866ff");
    expect(html).not.toContain('r="11.5"');
    expect(html.match(/style="--logo/g)).toHaveLength(1);
  });

  it("theme and custom draw every icon in one color", () => {
    expect(render({ color: "theme" }).match(/style="--logo:var\(--pp-btn-text\)/g)).toHaveLength(2);
    expect(render({ color: "custom", customColor: "#aa00ff" }).match(/style="--logo:#aa00ff/g)).toHaveLength(2);
  });

  it("an icon's own color beats the page's choice, for that icon only", () => {
    const html = render({ color: "custom", customColor: "#aa00ff" }, [{ platform: "github", url: "https://github.com/ana", color: "#00aa11" }, { platform: "x", url: "https://x.com/ana" }]);
    expect(html.match(/style="--logo:#00aa11/g)).toHaveLength(1);
    expect(html.match(/style="--logo:#aa00ff/g)).toHaveLength(1);
    expect(render(undefined, [{ platform: "github", url: "https://github.com/ana", color: "#00aa11" }])).toContain("--logo:#00aa11");
  });

  it("outline adds the ring switch; high contrast keeps the system text color and a border", () => {
    expect(render({ outline: true })).toContain('data-outline="true"');
    expect(render({ outline: false })).not.toContain("data-outline");
    expect(render({ color: "custom", customColor: "#aa00ff" })).toContain("forced-colors:fill-[CanvasText]");
  });
});
