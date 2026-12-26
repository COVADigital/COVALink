import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { VISITOR_NOTES } from "@/components/analytics/analytics-panels";
import { describe, expect, it } from "vitest";
import type { PictureCheck } from "@/features/media/photo-check";
import type { ThemeInput } from "@/features/themes/schema";
import { changesFor, findTips, iconFor, isBareAddress, newColors, titleFor, type Choices, type TipInput, type TipLink } from "@/components/editor/enhance/tips";
import { SocialMark } from "@/components/profile/social-mark";
import { SOCIAL_PLATFORMS } from "@/features/blocks/social-platforms";
import { contrastProblem, themeContrastIssues } from "@/features/themes/contrast";
import { headerOf } from "@/features/themes/header";
import { mainColor, mainColors } from "@/features/themes/hsv";
import { getPreset, THEME_PRESETS } from "@/features/themes/presets";
import { canonicalTheme } from "@/features/themes/theme";

const PHOTO = "/media/11111111-1111-4111-8111-111111111111.webp";
const THUMB = "/media/22222222-2222-4222-8222-222222222222.webp";
const link = (id: string, over: Partial<TipLink> = {}): TipLink => ({ id, title: "Shop", url: "https://shop.example.com", thumbnail: "", icon: "", layout: "classic", animation: "none", ...over });
const input = (over: Partial<TipInput> = {}): TipInput => ({
  links: [link("a")],
  clicks: {},
  theme: getPreset("minimal").theme,
  photo: PHOTO,
  bio: "Photographer",
  photoColors: ["#c8283c", "#202020", "#e0d0c0"],
  ...over,
});
const allOn = (tips: ReturnType<typeof findTips>, over: Partial<Choices> = {}): Choices => ({
  on: new Set(tips.map((t) => t.id)),
  color: 0,
  titles: new Set(Object.keys(tips.find((t) => t.id === "titles")?.links ?? {})),
  bio: "",
  ...over,
});
const ids = (i: TipInput) => findTips(i).map((t) => t.id);

describe("Enhance tips", () => {
  it("suggests only what applies to the page", () => {
    expect(ids(input())).toEqual(["hero", "colors", "picture", "animation", "icons"]);
    // No photo: no Hero and no photo colors. Locked look: no look tips at all.
    expect(ids(input({ photo: null }))).not.toContain("hero");
    expect(ids(input({ photo: null }))).not.toContain("colors");
    expect(ids(input({ theme: null }))).toEqual(["picture", "animation", "icons"]);
    // Already Hero, already animated, already has an icon, and a bio: nothing left.
    const hero = { ...getPreset("minimal").theme, header: { layout: "hero" as const } };
    expect(ids(input({ theme: hero, photoColors: [], links: [link("a", { animation: "pulse", thumbnail: THUMB, layout: "featured" })] }))).toEqual([]);
    expect(ids(input({ bio: "  " }))).toContain("bio");
    expect(ids(input({ links: [] }))).toEqual(["hero", "colors"]);
  });

  it("doesn't offer the animation tip when a hidden or archived link is animated", () => {
    expect(ids(input())).toContain("animation");
    expect(ids(input({ hiddenAnimated: true }))).not.toContain("animation");
  });

  it("doesn't offer a photo color the page already uses", () => {
    const solid = { ...getPreset("minimal").theme, background: { type: "solid" as const, color: "#202020", gradientTo: "#202020", gradientAngle: 180 } };
    expect(newColors(solid, ["#C8283C", "#202020"])).toEqual(["#C8283C"]);
    expect(newColors(solid, ["#202020"])).toEqual([]);
    expect(newColors(null, ["#202020"])).toEqual(["#202020"]);
  });

  it("features the most-clicked link that has a picture, and only when none is featured", () => {
    const links = [link("a", { thumbnail: THUMB }), link("b", { thumbnail: THUMB }), link("c")];
    const tip = findTips(input({ links, clicks: { a: { total: 2 }, b: { total: 9 }, c: { total: 50 } } })).find((t) => t.id === "featured");
    expect(tip?.links).toEqual({ b: { layout: "featured" } });
    expect(ids(input({ links: [link("a", { thumbnail: THUMB, layout: "featured" })] }))).not.toContain("featured");
    expect(ids(input({ links: [link("a")] }))).not.toContain("featured");
    // An external address is not a stored picture.
    expect(ids(input({ links: [link("a", { thumbnail: "https://example.com/x.png" })] }))).not.toContain("featured");
  });

  const check = (over: Partial<PictureCheck> = {}): PictureCheck => ({ highlight: 0.9, detail: 0.2, width: 1200, height: 1200, ...over });
  const tip = (i: TipInput, id: string) => findTips(i).find((t) => t.id === id);
  const themed = (over: Partial<ThemeInput>): ThemeInput => ({ ...getPreset("minimal").theme, ...over });

  it("asks for a larger photo before Hero, and names a blurry or dark one", () => {
    const small = input({ photoCheck: check({ width: 512, height: 640 }) });
    expect(tip(small, "photo")?.found).toContain("512 × 640 px");
    expect(tip(small, "hero")).toMatchObject({ off: true });
    expect(tip(input({ photoCheck: check() }), "photo")).toBeUndefined();
    expect(tip(input({ photoCheck: check() }), "hero")).not.toHaveProperty("off");
    // Size matters only where the photo is, or can be, shown large.
    const banner = themed({ header: { layout: "banner" } });
    expect(tip({ ...small, theme: banner }, "photo")).toBeUndefined();
    expect(tip(input({ theme: banner, photoCheck: check({ detail: 0.001 }) }), "photo")?.found).toContain("blurry");
    expect(tip(input({ photoCheck: check({ highlight: 0.1 }) }), "photo")?.found).toContain("dark");
    const tips = findTips(small);
    expect(changesFor(tips, { on: new Set(), color: 0, titles: new Set(), bio: "", photo: PHOTO }, small)).toEqual({ links: {}, photo: PHOTO });
  });

  it("suggests a picture for the top link when none has one, or a better one where it looks poor", () => {
    const none = input({ links: [link("a", { icon: "store" }), link("b")] });
    expect(tip(none, "picture")?.link).toEqual({ id: "a", replace: false });
    // It takes the icon's place, and does nothing until one is chosen.
    const tips = findTips(none);
    const on = new Set(["picture", "icons"] as const);
    expect(changesFor(tips, { on, color: 0, titles: new Set(), bio: "", picture: THUMB }, none).links).toEqual({ a: { thumbnail: THUMB, icon: "" }, b: { icon: "globe" } });
    expect(changesFor(tips, { on: new Set(["picture"] as const), color: 0, titles: new Set(), bio: "" }, none).links).toEqual({});

    const links = [link("a"), link("b", { thumbnail: THUMB, layout: "featured", title: "Album" })];
    expect(tip(input({ links, pictures: { b: check() } }), "picture")).toBeUndefined();
    expect(tip(input({ links, pictures: { b: check({ width: 300 }) } }), "picture")).toMatchObject({ link: { id: "b", replace: true }, found: expect.stringContaining("300 px wide") });
    // Beside a title a small picture is fine, a blurry one isn't; and a small one is never suggested for the large card.
    const row = [link("b", { thumbnail: THUMB })];
    expect(tip(input({ links: row, pictures: { b: check({ width: 300 }) } }), "picture")).toBeUndefined();
    expect(tip(input({ links: row, pictures: { b: check({ width: 300 }) } }), "featured")).toBeUndefined();
    expect(tip(input({ links: row, pictures: { b: check({ detail: 0.001 }) } }), "picture")?.found).toContain("blurry");
  });

  it("names what is hard to read or see, and fixes it", () => {
    const white = { type: "solid" as const, color: "#ffffff", gradientTo: "#ffffff", gradientAngle: 180 };
    const button = getPreset("creator").theme.button;
    const cases: [ThemeInput, RegExp][] = [
      [themed({ background: white, text: { color: "#cccccc", muted: "#cccccc" } }), /text is hard to read/],
      [themed({ background: white, button: { ...button, color: "#ffff00", textColor: "#ffffff" } }), /text on your buttons/],
      [themed({ background: white, button: { ...button, color: "#fafafa", textColor: "#111827", shadow: "none" } }), /blend into the background/],
    ];
    for (const [theme, message] of cases) {
      const i = input({ theme, photo: null, photoColors: [] });
      expect(tip(i, "contrast")?.found).toMatch(message);
      const fixed = changesFor(findTips(i), { on: new Set(["contrast"] as const), color: 0, titles: new Set(), bio: "" }, i).theme!;
      expect(contrastProblem(fixed)).toBeNull();
      expect(themeContrastIssues(canonicalTheme(fixed))).toEqual([]);
      expect(fixed.background).toEqual(theme.background);
    }
    // Colors taken from a photo leave nothing for this tip to fix either.
    for (const color of ["#101010", "#7a7a7a", "#e8c547", "#2255aa", "#f5f5f5"]) {
      const i = input({ photoColors: [color] });
      const tips = findTips(i);
      expect(contrastProblem(changesFor(tips, allOn(tips), i).theme!)).toBeNull();
    }
    for (const p of THEME_PRESETS) expect([p.id, findTips(input({ theme: p.theme })).filter((t) => t.id === "contrast" || t.id === "font")]).toEqual([p.id, []]);
    // A shadow sets a pale button apart, and the default look has nothing to fix.
    expect(contrastProblem(themed({ background: white, button: { ...button, color: "#fafafa", textColor: "#111827", shadow: "soft" } }))).toBeNull();
    expect(tip(input(), "contrast")).toBeUndefined();
  });

  it("suggests larger text and a clearer text font, which a look's own fonts replace", () => {
    const font = { body: "playfair-display", heading: "playfair-display", scale: "sm" } as const;
    const i = input({ theme: themed({ font }), photo: null, photoColors: [] });
    const tips = findTips(i);
    expect(tips.map((t) => t.id)).toEqual(expect.arrayContaining(["font", "textsize"]));
    expect(changesFor(tips, allOn(tips), i).theme!.font).toEqual({ body: "lora", heading: "playfair-display", scale: "md" });
    const look = getPreset("neon").theme;
    expect(changesFor(tips, allOn(tips, { look }), i).theme!.font).toEqual({ ...look.font, scale: "md" });
    expect(ids(input())).not.toEqual(expect.arrayContaining(["font"]));
    expect(ids(input())).not.toContain("textsize");
  });

  it("renames links whose title is just their address", () => {
    expect(isBareAddress("https://instagram.com/ana", "https://instagram.com/ana")).toBe(true);
    expect(isBareAddress("www.example.com", "https://example.com")).toBe(true);
    expect(isBareAddress("example.com/shop", "https://example.com/shop")).toBe(true);
    expect(isBareAddress("My shop", "https://example.com")).toBe(false);
    expect(isBareAddress("Version 2.0", "https://example.com")).toBe(false);
    expect(titleFor("https://www.instagram.com/ana")).toBe("Instagram");
    expect(titleFor("https://youtu.be/x")).toBe("YouTube");
    expect(titleFor("https://www.rememberingreagan.com/about")).toBe("Rememberingreagan");
    expect(titleFor("https://shop.example.co.uk")).toBe("Example");
    expect(titleFor("https://192.168.0.1")).toBeNull();
    expect(titleFor("https://x.com.evil.test/")).toBe("Evil"); // a look-alike host isn't named after the platform
    const tips = findTips(input({ links: [link("a", { title: "https://tiktok.com/@ana", url: "https://tiktok.com/@ana" }), link("b")] }));
    expect(tips.find((t) => t.id === "titles")?.links).toEqual({ a: { title: "TikTok" } });
  });

  it("picks a link icon by the kind of site", () => {
    expect(iconFor("https://open.spotify.com/artist/1")).toBe("music");
    expect(iconFor("https://www.youtube.com/@ana")).toBe("video");
    expect(iconFor("https://calendly.com/ana")).toBe("calendar");
    expect(iconFor("https://wa.me/15550100")).toBe("phone");
    expect(iconFor("https://example.com/menu.pdf")).toBe("file");
    expect(iconFor("https://www.google.com/maps/place/x")).toBe("map-pin");
    expect(iconFor("https://ana.etsy.com")).toBe("store");
    expect(iconFor("https://example.com")).toBe("globe");
    // Look-alike hosts don't match.
    expect(iconFor("https://notspotify.com")).toBe("globe");
  });

  it("applies only the switched-on tips, and keeps the look publishable", () => {
    const links = [link("a", { title: "https://x.com/ana", url: "https://x.com/ana" }), link("b", { title: "https://github.com/ana", url: "https://github.com/ana" })];
    const base = input({ links, bio: "" });
    const tips = findTips(base);
    const all = changesFor(tips, allOn(tips, { bio: "  Hello  ", color: 1 }), base);
    expect(all.bio).toBe("Hello");
    expect(all.links.a).toEqual({ title: "X", animation: "pulse", icon: "users" });
    expect(all.links.b).toEqual({ title: "GitHub", icon: "book" });
    expect(headerOf(all.theme!).layout).toBe("hero");
    expect(all.theme!.background).toMatchObject({ type: "solid", color: "#202020" });
    expect(themeContrastIssues(canonicalTheme(all.theme!))).toEqual([]);

    // Review: one title unticked. Colors off: Hero alone. Bio on but empty: no bio.
    const some = changesFor(tips, allOn(tips, { titles: new Set(["b"]), on: new Set(["hero", "titles", "bio"]) }), base);
    expect(some.links).toEqual({ b: { title: "GitHub" } });
    expect(some.theme!.background).toEqual(base.theme!.background);
    expect(some.bio).toBeUndefined();

    // A chosen look replaces the photo color, and Hero still applies on top.
    const look = getPreset("dusk").theme;
    const withLook = changesFor(tips, allOn(tips, { look }), base);
    expect(withLook.theme!.background).toEqual(look.background);
    expect(headerOf(withLook.theme!).layout).toBe("hero");
    // A look that can't be edited stays as it is.
    expect(changesFor(tips, allOn(tips, { look }), { ...base, theme: null }).theme).toBeUndefined();

    // Nothing on: nothing changes.
    expect(changesFor(tips, allOn(tips, { on: new Set() }), base)).toEqual({ links: {} });
  });
});

describe("photo colors", () => {
  const px = (n: number, ...rgba: number[]) => Array.from({ length: n }, () => rgba).flat();
  it("returns distinct colors, most common first", () => {
    const pixels = [...px(50, 200, 40, 60, 255), ...px(30, 205, 45, 62, 255), ...px(20, 20, 20, 200, 255), ...px(10, 240, 240, 240, 255)];
    const colors = mainColors(pixels, 3);
    expect(colors).toHaveLength(3);
    expect(colors[1]).toBe("#1414c8");
    // The near-duplicate red isn't offered twice.
    expect(colors.filter((c) => c.startsWith("#c") || c.startsWith("#cd")).length).toBe(1);
    expect(mainColors(px(5, 0, 0, 0, 0), 3)).toEqual([]);
    expect(mainColor(pixels)).toBe(colors[0]);
  });
});

describe("Insights notes", () => {
  it("tells page owners what to do without naming server settings", () => {
    expect(VISITOR_NOTES.unavailable).not.toMatch(/TRUST_PROXY|proxy/i);
    expect(VISITOR_NOTES.unavailable).toContain("administrator");
  });
});

describe("social logos", () => {
  it("draws a brand logo for every platform listed, and a globe for a website", () => {
    for (const p of SOCIAL_PLATFORMS) {
      const html = renderToStaticMarkup(createElement(SocialMark, { platform: p.id }));
      if (p.id === "linkedin") expect(html).toMatch(/^<span aria-hidden="true" class="logo-linkedin [^"]+" data-logo="linkedin"><\/span>$/);
      else if (p.id === "website") expect(html).toContain("lucide-globe");
      else expect(html, p.id).toMatch(new RegExp(`^<svg viewBox="0 0 24 24" aria-hidden="true" class="fill-\\(--logo\\) forced-colors[^"]+" data-logo="${p.id}">(<circle [^>]+></circle>)?<path d="M`));
    }
  });
});
