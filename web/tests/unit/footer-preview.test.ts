import { describe, expect, it } from "vitest";
import { previewFooter } from "@/components/profile/footer-preview";
import { createDefaultDocument } from "@/features/profiles/document";

const NOW = Date.UTC(2026, 11, 22);
const social = { id: "00000000-0000-4000-8000-0000000000c1", type: "social", version: 1, visible: true, config: { items: [{ platform: "instagram", url: "https://www.instagram.com/fiona" }] } };

describe("the editor preview's footer", () => {
  it("builds About from the draft and links no site pages", () => {
    const doc = { ...createDefaultDocument("Fiona"), blocks: [social] } as never;
    const data = previewFooter(doc, true, NOW);
    expect(data.pages).toEqual([]);
    expect(data.about?.joined).toBe("December 2026");
    expect(data.about?.paragraphs.flatMap((p) => p.items ?? [])).toEqual(["Instagram"]);
    expect(data.about?.paragraphs.at(-1)?.text).toContain("has a Shop");
  });

  it("leaves About out when the owner turned it off", () => {
    const doc = createDefaultDocument("Fiona");
    expect(previewFooter({ ...doc, settings: { ...doc.settings, aboutAccount: false } }, false, NOW).about).toBeUndefined();
  });

  it("shows the owner's own text first, only while the pop-up is on", () => {
    const doc = createDefaultDocument("Fiona");
    const settings = { ...doc.settings, about: "I bake." };
    expect(previewFooter({ ...doc, settings }, false, NOW).about?.paragraphs[0]).toEqual({ text: "I bake." });
    expect(JSON.stringify(previewFooter({ ...doc, settings: { ...settings, aboutAccount: false } }, false, NOW))).not.toContain("I bake.");
  });

  it("names the page's display name and counts years up to now", () => {
    const site = { siteName: "Acme", pages: [], handle: "fiona", createdAt: Date.UTC(2023, 2, 5) };
    const data = previewFooter(createDefaultDocument("Fiona Fox"), false, NOW, site);
    expect(data.about?.paragraphs[0].text).toBe("Fiona Fox has been a member of Acme for 3 years and joined in March 2023.");
  });

  it("lists only social links with a valid address", () => {
    const bad = { ...social, config: { items: [{ platform: "instagram", url: "https://www.instagram.com/fiona" }, { platform: "facebook", url: "javascript:alert(1)" }] } };
    const doc = { ...createDefaultDocument("Fiona"), blocks: [bad] } as never;
    expect(previewFooter(doc, false, NOW).about?.paragraphs.flatMap((p) => p.items ?? [])).toEqual(["Instagram"]);
  });

  it("uses the stored site name, pages, handle and creation date when given", () => {
    const site = { siteName: "Acme", contactEmail: "hi@example.com", pages: [{ page: "privacy" as const, title: "Privacy" }], handle: "fiona", createdAt: Date.UTC(2025, 2, 5) };
    const data = previewFooter(createDefaultDocument("Fiona"), false, NOW, site);
    expect(data.pages).toEqual(site.pages);
    expect(data.contactEmail).toBe("hi@example.com");
    expect(data.about?.handle).toBe("fiona");
    expect(data.about?.joined).toBe("March 2025");
  });
});
