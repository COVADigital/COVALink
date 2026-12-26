import { describe, expect, it } from "vitest";
import { trafficHeadline } from "@/features/analytics/headline";
import { createBlock, type Block } from "@/features/blocks/block";
import { createDefaultDocument } from "@/features/profiles/document";
import type { PageType } from "@/features/profiles/page-types";
import { setupSteps } from "@/features/profiles/setup";
import { presetTheme } from "@/features/themes/theme";

describe("the week's headline", () => {
  it("names the largest source of views, and never claims more than was recorded", () => {
    expect(trafficHeadline([{ key: "instagram.com", views: 2 }, { key: null, views: 1 }], 3)).toBe("67% of your views came from instagram.com.");
    expect(trafficHeadline([{ key: null, views: 1 }, { key: "x.com", views: 1 }], 2)).toBe("50% of your views came straight to your page, or didn't say from where.");
    expect(trafficHeadline([], 0)).toBeNull();
  });
});

describe("the setup checklist", () => {
  const done = (doc: ReturnType<typeof createDefaultDocument>, published = false) =>
    setupSteps(doc, published, { type: null, goal: null })
      .filter((s) => s.done)
      .map((s) => s.id);
  const link = (extra: object = {}) => ({ ...createBlock("link"), config: { title: "A", url: "https://example.com" }, ...extra }) as unknown as Block;

  it("starts with nothing done on a new page", () => {
    expect(done(createDefaultDocument("Ada"))).toEqual([]);
  });

  it("follows the draft: bio, image, socials, three links, design and publishing", () => {
    const doc = createDefaultDocument("Ada");
    doc.header = { ...doc.header, bio: "Hello", avatarUrl: "https://example.com/a.png" };
    const social = { ...createBlock("social"), config: { items: [{ platform: "instagram", url: "ada" }] } } as unknown as Block;
    doc.blocks = [social, link(), link()];
    expect(done(doc)).toEqual(["name", "image", "socials"]);
    doc.blocks.push(link({ archived: true, visible: false }));
    expect(done(doc), "an archived link isn't on the page").not.toContain("links");
    doc.blocks.push(link());
    doc.theme = presetTheme("midnight");
    expect(done(doc, true)).toEqual(["name", "image", "socials", "links", "design", "publish"]);
  });

  it("asks what the page is for while other steps are left, but doesn't bring back a finished checklist", () => {
    const doc = createDefaultDocument("Ada");
    const purpose = (type: PageType | null) => setupSteps(doc, true, { type, goal: null }).find((s) => s.id === "purpose")?.done;
    expect(purpose(null)).toBe(false);
    expect(purpose("musician")).toBe(true);
    doc.header = { ...doc.header, bio: "Hello", avatarUrl: "https://example.com/a.png" };
    doc.blocks = [{ ...createBlock("social"), config: { items: [{ platform: "instagram", url: "ada" }] } } as unknown as Block, link(), link(), link()];
    doc.theme = presetTheme("midnight");
    expect(purpose(null)).toBeUndefined();
  });

  it("does not count blocks that are switched off", () => {
    const doc = createDefaultDocument("Ada");
    const social = { ...createBlock("social"), config: { items: [{ platform: "instagram", url: "ada" }] }, visible: false } as unknown as Block;
    doc.blocks = [social, link(), link(), link({ visible: false })];
    expect(done(doc)).toEqual([]);
    for (const b of doc.blocks) b.visible = true;
    expect(done(doc)).toEqual(["socials", "links"]);
  });

  it("does not count social icons hidden from visitors", () => {
    const doc = createDefaultDocument("Ada");
    const items = [{ platform: "instagram", url: "ada", hidden: true }];
    const social = { ...createBlock("social"), config: { items } } as unknown as Block;
    doc.blocks = [social];
    expect(done(doc)).not.toContain("socials");
    items[0].hidden = false;
    expect(done(doc)).toContain("socials");
  });
});
