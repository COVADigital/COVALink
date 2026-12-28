import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { JsonLd } from "@/components/profile/json-ld";
import type { Block } from "@/features/blocks/block";
import { countWords, strengthOf } from "@/features/profiles/discoverability";
import { createDefaultDocument, readDocument, type ProfileDocument } from "@/features/profiles/document";
import { draftPatchSchema, incompleteDraftSchema, savablePatchSchema } from "@/features/profiles/draft-input";
import { buildProfileMetadata, pageSummary } from "@/features/profiles/metadata";
import { robotsTxt, sitemapXml } from "@/features/profiles/search-files";
import { scriptJson, structuredData } from "@/features/profiles/structured-data";

const NOW = Date.UTC(2026, 11, 28);
const HOUR = 3_600_000;
const APP = "https://links.example.com";
const PICTURE = "/media/7c9e6679-7425-40de-944b-e07fc1f90ae7.webp";
const AVATAR = "/media/0b0e7f0e-90a5-4b3a-8f0e-5d6b0e1b8a11.webp";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const block = (n: number, type: string, config: object, over: object = {}) => ({ id: ID(n), type, version: 1, visible: true, config, ...over }) as unknown as Block;
const link = (n: number, over: object = {}, config: object = {}) => block(n, "link", { title: `L${n}`, url: `https://example.com/${n}`, ...config }, over);
const social = (n: number, items: object[], over: object = {}, config: object = {}) => block(n, "social", { items, style: "inherit", ...config }, over);
const INSTAGRAM = { platform: "instagram", url: "https://www.instagram.com/ann" };

function page(over: { header?: Partial<ProfileDocument["header"]>; settings?: Partial<ProfileDocument["settings"]>; blocks?: Block[] } = {}): ProfileDocument {
  const base = createDefaultDocument("Ann");
  return { ...base, header: { ...base.header, ...over.header }, settings: { ...base.settings, ...over.settings }, blocks: over.blocks ?? [] };
}

describe("stored page settings", () => {
  const stored = (settings: object) => readDocument({ ...createDefaultDocument("Ann"), settings: { ...createDefaultDocument("Ann").settings, ...settings } }, "x").doc.settings;

  it("reads a page saved before these settings as a person's page with neither text nor picture", () => {
    const old = { ...createDefaultDocument("Ann").settings, subject: undefined };
    const { doc } = readDocument({ ...createDefaultDocument("Ann"), settings: old }, "x");
    expect(doc.settings).toMatchObject({ subject: "person", aboutAccount: true });
    expect(doc.settings.about).toBeUndefined();
    expect(doc.settings.shareImage).toBeUndefined();
  });

  it("drops an unreadable new value alone, and keeps a hidden page hidden", () => {
    const seo = { title: "Mine", noindex: true };
    expect(stored({ seo, about: 5, shareImage: "https://elsewhere.example/a.png", subject: "robot" })).toMatchObject({ about: undefined, shareImage: undefined, subject: "person", seo });
    // Settings that can't be read at all, or an unreadable title beside the switch.
    expect(stored({ seo, openLinksInNewTab: "maybe" }).seo.noindex).toBe(true);
    expect(stored({ seo: { title: 7, noindex: true } }).seo.noindex).toBe(true);
    expect(stored({ seo: { title: 7, noindex: "yes" } }).seo.noindex).toBe(false);
  });
});

describe("what a save accepts", () => {
  const valid = { header: { displayName: "Ann", bio: "" }, seo: { noindex: false } };

  it("counts words and bounds text written without spaces", () => {
    expect(countWords("  one two\nthree ")).toBe(3);
    const about = (text: string) => draftPatchSchema.safeParse({ ...valid, about: text }).success;
    expect(about(Array(60).fill("word").join(" "))).toBe(true);
    expect(about(Array(61).fill("word").join(" "))).toBe(false);
    expect(about("字".repeat(600))).toBe(true);
    expect(about("字".repeat(601))).toBe(false);
    // Too long still saves as an unfinished draft.
    expect(savablePatchSchema.safeParse({ ...valid, about: "word ".repeat(61) }).success).toBe(true);
  });

  it("takes only an uploaded picture, in every kind of save, and null to remove it", () => {
    // What is kept of an unfinished draft also carries its problems.
    const kept = { safeParse: (v: object) => incompleteDraftSchema.safeParse({ ...v, issues: { message: "" } }) };
    for (const schema of [draftPatchSchema, savablePatchSchema, kept]) {
      const ok = (shareImage: unknown) => schema.safeParse({ ...valid, shareImage }).success;
      expect(ok(PICTURE)).toBe(true);
      expect(ok(null)).toBe(true);
      for (const bad of ["https://elsewhere.example/a.png", `${APP}${PICTURE}`, "javascript:alert(1)", "/media/../x.webp", ""]) expect(ok(bad), bad).toBe(false);
    }
  });

  it("knows only a person or a business", () => {
    expect(draftPatchSchema.safeParse({ ...valid, subject: "business" }).success).toBe(true);
    expect(draftPatchSchema.safeParse({ ...valid, subject: "musician" }).success).toBe(false);
  });
});

describe("how a page introduces itself", () => {
  it("describes the page by the owner's text, else the bio, else the About text while visitors can open it", () => {
    const all = { header: { bio: "Bio" }, settings: { about: "About\nme", seo: { title: undefined, description: "Mine", noindex: false } } };
    expect(pageSummary(page(all), "Site").description).toBe("Mine");
    expect(pageSummary(page({ ...all, settings: { about: "About\nme" } }), "Site").description).toBe("Bio");
    expect(pageSummary(page({ settings: { about: "About\nme" } }), "Site").description).toBe("About me");
    expect(pageSummary(page({ settings: { about: "About me", aboutAccount: false } }), "Site").description).toBe("Ann on Site");
  });

  it("shares the chosen picture large, and the profile picture small", () => {
    const meta = (doc: ProfileDocument, shop = false) => buildProfileMetadata({ published: doc, handle: "ann", appUrl: APP, siteName: "Site", shop });
    const chosen = page({ header: { avatarUrl: AVATAR }, settings: { shareImage: PICTURE } });
    for (const shop of [false, true]) {
      expect(meta(chosen, shop).twitter).toMatchObject({ card: "summary_large_image", images: [`${APP}${PICTURE}?still=1`] });
      expect(JSON.stringify(meta(chosen, shop).openGraph?.images)).toContain(PICTURE);
    }
    expect(meta(page({ header: { avatarUrl: AVATAR } })).twitter).toMatchObject({ card: "summary", images: [`${APP}${AVATAR}?still=1`] });
    expect(meta(page()).twitter).toMatchObject({ card: "summary", images: undefined });
  });

  it("gives the shop its own title and address, and hides it with the page", () => {
    const m = buildProfileMetadata({ published: page({ header: { bio: "Bio" }, settings: { seo: { title: "T", description: undefined, noindex: true } } }), handle: "ann", appUrl: APP, siteName: "Site", shop: true });
    expect(m).toMatchObject({ title: { absolute: "Ann · Shop" }, description: "Bio", alternates: { canonical: `${APP}/ann/shop` }, robots: { index: false, follow: false } });
  });
});

describe("structured data", () => {
  const data = (doc: ProfileDocument) => structuredData({ published: doc, handle: "ann", appUrl: APP, now: NOW });

  it("names a person or a business, with the page's own details", () => {
    const doc = page({ header: { bio: "Bio", avatarUrl: AVATAR }, settings: { about: "About me" }, blocks: [social(1, [INSTAGRAM, INSTAGRAM])] });
    expect(data(doc)).toEqual({
      "@context": "https://schema.org",
      "@type": "ProfilePage",
      url: `${APP}/ann`,
      mainEntity: { "@type": "Person", name: "Ann", alternateName: "ann", description: "About me", image: `${APP}${AVATAR}?still=1`, sameAs: ["https://www.instagram.com/ann"] },
    });
    expect(data({ ...doc, settings: { ...doc.settings, subject: "business", aboutAccount: false } })?.mainEntity).toMatchObject({ "@type": "Organization", description: "Bio" });
  });

  it("says nothing for a page hidden from search engines", () => {
    expect(data(page({ settings: { seo: { title: undefined, description: undefined, noindex: true } } }))).toBeNull();
  });

  it("lists only social addresses every visitor gets", () => {
    const links = (...blocks: Block[]) => data(page({ blocks }))?.mainEntity.sameAs;
    expect(links(social(1, [{ ...INSTAGRAM, hidden: true }, { platform: "facebook", url: "javascript:alert(1)" }]))).toBeUndefined();
    expect(links(social(1, [INSTAGRAM], { visible: false }))).toBeUndefined();
    expect(links(social(1, [INSTAGRAM], { archived: true }))).toBeUndefined();
    expect(links(social(1, [INSTAGRAM], {}, { showAt: new Date(NOW + HOUR).toISOString() }))).toBeUndefined();
    expect(links(social(1, [INSTAGRAM], {}, { rules: [{ on: "country", is: ["US"], then: "hide" }] }))).toBeUndefined();
    expect(links(social(1, [INSTAGRAM]))).toEqual(["https://www.instagram.com/ann"]);
  });

  it("leaves out addresses that hold a phone number", () => {
    const items = [
      { platform: "whatsapp", url: "https://wa.me/15550100100" },
      { platform: "telegram", url: "https://t.me/+15550100100" },
      { platform: "telegram", url: "https://t.me/ann" },
      { platform: "mastodon", url: "https://social.example/@ann" },
    ];
    expect(data(page({ blocks: [social(1, items)] }))?.mainEntity.sameAs).toEqual(["https://t.me/ann", "https://social.example/@ann"]);
  });

  it("can't be closed or commented out by what an owner typed", () => {
    const name = '</script><script>alert(1)</script><!-- \u2028\u2029 "';
    const html = renderToStaticMarkup(createElement(JsonLd, { data: { name } }));
    expect(html.match(/<\/?script/g)).toEqual(["<script", "</script"]);
    expect(html).not.toContain("<!--");
    const json = scriptJson({ name });
    expect(json).not.toMatch(/[<\u2028\u2029]/);
    expect(JSON.parse(json)).toEqual({ name });
  });
});

describe("discoverability strength", () => {
  const doc = page({ header: { avatarUrl: AVATAR, bio: "Bio" }, settings: { about: "Me" }, blocks: [social(1, [INSTAGRAM]), link(2), link(3), link(4)] });
  const done = (d: ProfileDocument) => strengthOf(d, NOW).steps.filter((s) => s.done).map((s) => s.id);

  it("goes from Low to Good as steps are done", () => {
    expect(strengthOf(page(), NOW)).toMatchObject({ level: "Low" });
    expect(strengthOf(doc, NOW)).toMatchObject({ level: "Good" });
    expect(strengthOf({ ...doc, blocks: [] }, NOW).level).toBe("Medium");
    expect(strengthOf(page({ header: { bio: "Bio" }, settings: { about: "Me" } }), NOW).level).toBe("Low");
  });

  it("counts only what visitors get", () => {
    expect(done(doc)).toEqual(["picture", "bio", "about", "social", "links"]);
    expect(done({ ...doc, settings: { ...doc.settings, aboutAccount: false } })).not.toContain("about");
    expect(done({ ...doc, settings: { ...doc.settings, about: "word ".repeat(61) } })).not.toContain("about");
    expect(done({ ...doc, blocks: [social(1, [{ ...INSTAGRAM, hidden: true }]), link(2), link(3), link(4, { visible: false })] })).toEqual(["picture", "bio", "about"]);
  });
});

describe("robots.txt and the sitemap", () => {
  /** Google's rule matching: the longest rule that is a prefix, or for a rule ending in "$" the whole path. */
  const closed = (path: string) =>
    [...robotsTxt(APP, false).matchAll(/^(Allow|Disallow): (.+)$/gm)]
      .filter(([, , rule]) => (rule.endsWith("$") ? path === rule.slice(0, -1) : path.startsWith(rule)))
      .sort((a, b) => b[2].length - a[2].length)[0]?.[1] === "Disallow";

  it("closes the application's own areas, never a page whose handle starts like one", () => {
    for (const path of ["/dashboard", "/dashboard/profiles", "/admin", "/admin/users", "/api/v", "/auth", "/auth/connect"]) expect(closed(path), path).toBe(true);
    for (const path of ["/", "/admin-anna", "/dashboarder", "/apiary", "/authors", "/ann", "/ann/shop", "/go/x/y", "/api/vcard/x/y"]) expect(closed(path), path).toBe(false);
  });

  it("names the sitemap only while it is on", () => {
    expect(robotsTxt(APP, false)).not.toContain("Sitemap");
    expect(robotsTxt(APP, true)).toContain(`\nSitemap: ${APP}/sitemap.xml\n`);
  });

  it("lists absolute addresses, escaped", () => {
    expect(sitemapXml(["/ann", "/ann/shop"], APP)).toContain(`<url><loc>${APP}/ann</loc></url>\n<url><loc>${APP}/ann/shop</loc></url>`);
    expect(sitemapXml(["/a?b&c"], APP)).toContain("/a?b&#38;c<");
    expect(sitemapXml([], APP)).toContain("<urlset");
  });
});
