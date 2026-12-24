import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createItem, toBlockInput, toEditorItems, validateItem } from "@/components/editor/block-items";
import { ProfileView } from "@/components/profile/profile-view";
import type { Block } from "@/features/blocks/block";
import { BLOCK_INPUT_SCHEMAS } from "@/features/blocks/definitions";
import { createDefaultDocument, DEFAULT_SHOP } from "@/features/profiles/document";
import { markdownText } from "@/lib/markdown";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROFILE = ID(900);
const NOW = Date.parse("2026-12-23T12:00:00Z");
const block = (n: number, type: string, config: Record<string, unknown>) => ({ id: ID(n), type, version: 1, visible: true, config }) as unknown as Block;
const photo = (n: number) => `/media/00000000-0000-4000-9000-${String(n).padStart(12, "0")}.webp`;

function render(blocks: Block[], opts: { mode?: "public" | "preview"; shop?: boolean; share?: boolean } = {}) {
  const { mode = "public", shop = false, share = true } = opts;
  const document = createDefaultDocument("Ivy");
  const product = block(50, "product", {
    title: "Mug", url: "https://store.example.com/mug", photos: [{ src: photo(1), alt: "A mug" }], addedAt: "2026-12-01T10:00:00.000Z",
  });
  document.blocks = [...blocks, ...(shop ? [product] : [])];
  document.settings = { ...document.settings, shop: { ...DEFAULT_SHOP, published: shop } };
  return renderToStaticMarkup(
    createElement(ProfileView, {
      document, verified: false, mode, now: NOW, handle: "ivy", clickTrackingProfileId: PROFILE,
      ...(share ? { share: { pageUrl: "https://covalink.example/ivy", profileId: PROFILE } } : {}),
    }),
  );
}

describe("text block card", () => {
  it("starts on for a new block, and stays off for a stored block without the field", () => {
    expect(createItem("text").values.card).toBe("true");
    const stored = toEditorItems([{ id: ID(1), type: "text", visible: true, config: { markdown: "Hi", align: "inherit" } }]);
    expect(stored[0].values.card).toBe("false");
    expect(toBlockInput(stored)[0].config).toMatchObject({ card: false });
    const checked = validateItem(stored[0]);
    expect(checked.ok && (checked.block.config as { card?: boolean }).card).toBeUndefined();
  });

  it("stores the card flag and title only while the card is on, with plain text and a length cap", () => {
    const item = { ...createItem("text"), values: { ...createItem("text").values, markdown: "Body", title: "About me" } };
    const on = validateItem(item);
    expect(on.ok && on.block.config).toMatchObject({ card: true, title: "About me" });
    const off = validateItem({ ...item, values: { ...item.values, card: "false" } });
    expect(off.ok && (off.block.config as { title?: string }).title).toBeUndefined();
    expect(validateItem({ ...item, values: { ...item.values, title: "a".repeat(101) } }).ok).toBe(false);
    expect(validateItem({ ...item, values: { ...item.values, title: "two\nlines" } }).ok).toBe(false);
    expect(BLOCK_INPUT_SCHEMAS.text.safeParse({ markdown: "x", align: "inherit", card: "true" }).success).toBe(false);
  });

  it("before the page is interactive shows the whole text with its links, and the plain paragraph otherwise", () => {
    const md = "Hi **there**, read [the docs](https://docs.example.com).";
    const card = render([block(1, "text", { markdown: md, align: "inherit", card: true, title: "About me" })]);
    expect(card).toContain('class="pp-btn pp-text-card" data-static=""');
    expect(card).not.toMatch(/<button[^>]*pp-text-card/);
    expect(card).toContain("About me");
    expect(card).toContain('href="https://docs.example.com/"');
    expect(card).not.toContain("pp-text-card-body");
    const plain = render([block(1, "text", { markdown: md, align: "inherit" })]);
    expect(plain).toContain('<div class="pp-text"');
    expect(plain).toContain('href="https://docs.example.com/"');
    expect(markdownText("a\nb *c* [d](https://e.example.com)")).toBe("a b c d");
  });
});

describe("links", () => {
  const thumb = photo(7);
  it("shows the subtitle under the title on classic and featured links", () => {
    for (const layout of ["classic", "featured"]) {
      const html = render([block(1, "link", { title: "Tickets", url: "https://t.example.com", description: "Doors at 7", thumbnail: thumb, layout })]);
      expect(html).toContain('<span class="pp-btn-desc">Doors at 7</span>');
    }
  });

  it("insets the picture of a featured link on its own, and not inside a grid", () => {
    const link = { title: "Tickets", url: "https://t.example.com", thumbnail: thumb, layout: "featured" };
    expect(render([block(1, "link", link)])).toContain("pp-btn pp-card pp-feature");
    const grid = render([block(2, "collection", { title: "G", layout: "grid" }), block(1, "link", { ...link, collection: ID(2) })]);
    expect(grid).toContain('class="pp-btn pp-card"');
    expect(grid).not.toContain("pp-feature");
  });
});

describe("social row and tabs", () => {
  const social = block(1, "social", { items: [{ platform: "github", url: "https://github.com/ivy" }], style: "inherit" });
  const link = block(2, "link", { title: "Site", url: "https://site.example.com" });
  it("puts a leading social row above the Home | Shop switch", () => {
    const html = render([social, link], { shop: true });
    expect(html.indexOf("pp-social")).toBeGreaterThan(-1);
    expect(html.indexOf("pp-social")).toBeLessThan(html.indexOf("pp-tabs"));
    expect(html.indexOf("pp-tabs")).toBeLessThan(html.indexOf(">Site<"));
    expect(html.match(/class="pp-social"/g)).toHaveLength(1);
  });

  it("leaves the order alone without a shop, or when the social row isn't first", () => {
    const plain = render([social, link]);
    expect(plain).not.toContain("pp-tabs");
    expect(plain.indexOf("pp-social")).toBeLessThan(plain.indexOf(">Site<"));
    const later = render([link, social], { shop: true });
    expect(later.indexOf("pp-tabs")).toBeLessThan(later.indexOf("pp-social"));
  });
});

describe("View on mobile code", () => {
  it("is on the public page only, never in the editor preview or without a page address", () => {
    expect(render([])).toMatch(/<aside class="pp-qr" aria-label="View on mobile">.*<path d="M/);
    expect(render([], { mode: "preview" })).not.toContain("pp-qr");
    expect(render([], { share: false })).not.toContain("pp-qr");
  });
});
