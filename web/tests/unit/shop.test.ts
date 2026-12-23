import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { blocksFor } from "@/components/profile/blocks";
import { ProfileView } from "@/components/profile/profile-view";
import { parseBlock, type Block } from "@/features/blocks/block";
import { BLOCK_DEFINITIONS, BLOCK_INPUT_SCHEMAS } from "@/features/blocks/definitions";
import { assessStoredBlocks, resolveBlockList, type ImageMediaLookup } from "@/features/blocks/input";
import { isCountablePress } from "@/features/analytics/press";
import { createDefaultDocument, readDocument } from "@/features/profiles/document";
import { shopInputSchema } from "@/features/profiles/draft-input";
import { isShopOpen, productOnPage, productReachable, shopProducts, storeHost, type ProductBlock } from "@/features/shop/products";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PHOTO = (n: number) => `/media/00000000-0000-4000-9000-${String(n).padStart(12, "0")}.webp`;
const NOW = Date.parse("2026-12-22T12:00:00Z");
const ADDED = "2026-12-01T10:00:00.000Z";

const product = (over: Record<string, unknown> = {}) => ({
  title: "Ceramic mug",
  url: "https://shop.example.com/mug",
  photos: [{ src: PHOTO(1), alt: "A blue mug on a table" }],
  price: "$24",
  description: "Hand thrown",
  ...over,
});
const parse = (config: unknown) => BLOCK_INPUT_SCHEMAS.product.safeParse(config);
const ok: ImageMediaLookup = () => ({ width: 100, height: 100 });
const entry = (n: number, config: Record<string, unknown> = product(), extra: Record<string, unknown> = {}) => ({ id: ID(n), type: "product", visible: true, config, ...extra });
const stored = (n: number, extra: Record<string, unknown> = {}) =>
  ({ id: ID(n), type: "product", version: 1, visible: true, config: { ...product(), addedAt: ADDED }, ...extra }) as unknown as Block;

describe("product destination", () => {
  it("accepts an https address and a bare domain, stored as https", () => {
    expect(parse(product()).data?.url).toBe("https://shop.example.com/mug");
    expect(parse(product({ url: "shop.example.com/mug" })).data?.url).toBe("https://shop.example.com/mug");
  });

  it.each([
    ["javascript:", "javascript:alert(1)"],
    ["plain http", "http://shop.example.com/mug"],
    ["data:", "data:text/html,<b>x</b>"],
    ["user info", "https://user:pw@shop.example.com/mug"],
    ["backslashes", "https:\\\\shop.example.com\\mug"],
    ["a single slash", "https:/shop.example.com"],
    ["protocol-relative", "//shop.example.com"],
    ["empty", ""],
    ["single-label host", "https://shop"],
  ])("refuses %s", (_name, url) => {
    expect(parse(product({ url })).success).toBe(false);
  });
});

describe("product text and photos", () => {
  it("limits the title, price and description, and refuses line breaks", () => {
    expect(parse(product({ title: "x".repeat(101) })).success).toBe(false);
    expect(parse(product({ title: "" })).success).toBe(false);
    expect(parse(product({ title: "Two\nlines" })).success).toBe(false);
    expect(parse(product({ price: "x".repeat(33) })).success).toBe(false);
    expect(parse(product({ description: "x".repeat(161) })).success).toBe(false);
    expect(parse(product({ price: "from 20 EUR", description: "" })).data).toMatchObject({ price: "from 20 EUR", description: undefined });
  });

  it("keeps the price as typed, never as money", () => {
    expect(parse(product({ price: "  about $24.00 " })).data?.price).toBe("about $24.00");
  });

  it("needs one to eight uploaded photos, each with single-line alt text of at most 200 characters", () => {
    const photo = (n: number) => ({ src: PHOTO(n), alt: `Photo ${n}` });
    expect(parse(product({ photos: [] })).success).toBe(false);
    expect(parse(product({ photos: Array.from({ length: 8 }, (_, i) => photo(i)) })).success).toBe(true);
    expect(parse(product({ photos: Array.from({ length: 9 }, (_, i) => photo(i)) })).success).toBe(false);
    expect(parse(product({ photos: [{ src: PHOTO(1), alt: "" }] })).success).toBe(false);
    expect(parse(product({ photos: [{ src: PHOTO(1), alt: "   " }] })).success).toBe(false);
    expect(parse(product({ photos: [{ src: PHOTO(1), alt: "a\tb" }] })).success).toBe(false);
    expect(parse(product({ photos: [{ src: PHOTO(1), alt: "x".repeat(201) }] })).success).toBe(false);
    expect(parse(product({ photos: [{ src: "https://cdn.example.com/a.jpg", alt: "Outside" }] })).success).toBe(false);
    expect(parse(product({ photos: [{ src: PHOTO(1), alt: "ok", extra: 1 }] })).success).toBe(false);
  });

  it("refuses unknown keys", () => {
    expect(parse(product({ sku: "1" })).success).toBe(false);
  });
});

describe("product date added", () => {
  const resolve = (input: unknown[], storedBlocks = assessStoredBlocks([], []), now = new Date("2026-12-22T09:30:00.000Z")) => resolveBlockList(input, storedBlocks, ok, now);

  it("is set by the server on the first valid save and a client value is dropped", () => {
    const r = resolve([entry(1, { ...product(), addedAt: "1999-01-01T00:00:00.000Z" })]);
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect((r.blocks[0].config as { addedAt: string }).addedAt).toBe("2026-12-22T09:30:00.000Z");
  });

  it("keeps the stored date on later saves, whatever the client sends", () => {
    const first = resolve([entry(1)]);
    if (!first.ok) throw new Error("expected valid");
    const known = assessStoredBlocks([{ ...first.write[0] as object, config: { ...product(), addedAt: ADDED } }], []);
    const again = resolve([entry(1, { ...product({ title: "Renamed" }), addedAt: "2030-01-01T00:00:00.000Z" })], known);
    if (!again.ok) throw new Error("expected valid");
    expect(again.blocks[0].config).toMatchObject({ title: "Renamed", addedAt: ADDED });
  });

  it("refuses a photo that isn't in the library, naming the photo", () => {
    const r = resolveBlockList([entry(1)], assessStoredBlocks([], []), () => ({ error: "nope" }));
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.items[0].fields).toEqual({ "photos.0.src": ["nope"] });
  });

  it("keeps an unfinished product (no photos yet) as a draft", () => {
    const r = resolveBlockList([entry(1, { title: "Half done", url: "", photos: [], price: "", description: "" })], assessStoredBlocks([], []), ok);
    expect(r.ok).toBe(false);
    expect(r.draft).toHaveLength(1);
  });

  it("is a required, valid date in storage", () => {
    expect(parseBlock({ id: ID(1), type: "product", version: 1, visible: true, config: product() }).success).toBe(false);
    expect(parseBlock({ id: ID(1), type: "product", version: 1, visible: true, config: { ...product(), addedAt: "yesterday" } }).success).toBe(false);
    expect(parseBlock(stored(1)).success).toBe(true);
  });
});

const doc = (blocks: Block[], shop: Partial<{ published: boolean }> = { published: true }) => {
  const base = createDefaultDocument("Ivy");
  return { ...base, blocks, settings: { ...base.settings, shop: { ...base.settings.shop, ...shop } } };
};

describe("shop products", () => {
  it("opens nothing until the shop is switched on and has a product on the page", () => {
    expect(isShopOpen(doc([stored(1)], { published: false }), NOW)).toBe(false);
    expect(isShopOpen(doc([]), NOW)).toBe(false);
    expect(isShopOpen(doc([stored(1)]), NOW)).toBe(true);
  });

  it("leaves hidden and archived products off the shop, in document order", () => {
    const d = doc([stored(1), stored(2, { visible: false }), stored(3, { archived: true, visible: false }), stored(4, { archived: "hidden", visible: false }), stored(5)]);
    expect(shopProducts(d, NOW).map((b) => b.id)).toEqual([ID(1), ID(5)]);
    expect(isShopOpen(doc([stored(2, { visible: false })]), NOW)).toBe(false);
  });

  it("is among the Home blocks only when switched on for the page, in the page and the preview", () => {
    const link = { id: ID(9), type: "link", version: 4, visible: true, config: { title: "Home link", url: "https://example.com/" } } as unknown as Block;
    const d = doc([stored(1), link, stored(2, { config: { ...product(), addedAt: ADDED, onPage: true, title: "Blue mug" } })]);
    for (const mode of ["public", "preview"] as const) {
      expect(blocksFor(d.blocks, { mode, now: NOW }).map((b) => b.id)).toEqual([ID(9), ID(2)]);
      const html = renderToStaticMarkup(createElement(ProfileView, { document: d, verified: false, mode, now: NOW }));
      expect(html).toContain("Home link");
      expect(html).toContain("Blue mug");
      expect(html).not.toContain("Ceramic mug");
    }
  });

  it("is reachable when shown on Home or when the shop is open, and only while public", () => {
    const on = (extra: Record<string, unknown> = {}, over: Record<string, unknown> = {}) => stored(1, { config: { ...product(), addedAt: ADDED, onPage: true, ...extra }, ...over });
    const plain = stored(1);
    const reach = (b: Block, d: ReturnType<typeof doc>) => productReachable(d, b as ProductBlock, NOW);
    expect(reach(plain, doc([plain], { published: false }))).toBe(false);
    expect(reach(plain, doc([plain]))).toBe(true);
    expect(reach(on(), doc([on()], { published: false }))).toBe(true);
    const hidden = on({}, { visible: false });
    expect(reach(hidden, doc([hidden]))).toBe(false);
    // A hidden collection takes its products off Home, not off the shop.
    const group = { id: ID(70), type: "collection", version: 1, visible: false, config: { title: "Mugs", layout: "grid" } } as unknown as Block;
    const inside = on({ collection: ID(70) });
    expect(productOnPage(inside as ProductBlock, [group, inside], NOW)).toBe(false);
    expect(reach(inside, doc([group, inside], { published: false }))).toBe(false);
    expect(reach(inside, doc([group, inside]))).toBe(true);
  });

  it("stores the page and commission switches only when on, and refuses other keys", () => {
    const sent = (config: Record<string, unknown>) => resolveBlockList([entry(1, config)], assessStoredBlocks([], []), ok);
    const on = sent(product({ onPage: true, commission: true, collection: ID(70) }));
    if (!on.ok) throw new Error(JSON.stringify(on.errors));
    expect(on.blocks[0].config).toMatchObject({ onPage: true, commission: true, collection: ID(70) });
    const off = sent(product({ onPage: false, commission: false, collection: "" }));
    if (!off.ok) throw new Error(JSON.stringify(off.errors));
    for (const k of ["onPage", "commission", "collection"]) expect(k in (off.blocks[0].config as object) && (off.blocks[0].config as Record<string, unknown>)[k] !== undefined).toBe(false);
    expect(sent(product({ collection: "not-an-id" })).ok).toBe(false);
  });

  it("keeps old documents readable with the shop off and rejects nothing in them", () => {
    const old = { ...createDefaultDocument("Ivy"), settings: { openLinksInNewTab: false, showBranding: true, subscribeButton: false, seo: { noindex: false } } };
    expect(readDocument(old).doc.settings.shop).toEqual({ published: false, layout: "list", onHome: false });
    // The shop-wide commission switch never shipped; a stored one is ignored.
    const retired = { ...old, settings: { ...old.settings, shop: { published: true, disclosure: true, layout: "grid", onHome: false } } };
    expect(readDocument(retired).doc.settings.shop).toEqual({ published: true, layout: "grid", onHome: false });
    const broken = { ...old, settings: { ...old.settings, shop: { layout: "spiral" } } };
    expect(readDocument(broken).doc.settings.shop.layout).toBe("list");
    expect(readDocument(broken).doc.settings.seo.noindex).toBe(false);
  });

  it("accepts the three shop switches together and nothing else", () => {
    expect(shopInputSchema.safeParse({ published: true, layout: "grid", onHome: true }).success).toBe(true);
    expect(shopInputSchema.safeParse({ published: true }).success).toBe(false);
    expect(shopInputSchema.safeParse({ published: true, layout: "wall", onHome: true }).success).toBe(false);
    expect(shopInputSchema.safeParse({ published: true, disclosure: true, layout: "grid", onHome: true }).success).toBe(false);
  });

  it("has its own category and no default that would validate", () => {
    expect(BLOCK_DEFINITIONS.product.category).toBe("shop");
    expect(BLOCK_INPUT_SCHEMAS.product.safeParse(BLOCK_DEFINITIONS.product.defaults()).success).toBe(false);
  });
});

describe("storeHost", () => {
  it.each([
    ["https://www.shop.example.com/a?b=1", "shop.example.com"],
    ["https://Store.Example.com/", "store.example.com"],
    ["https://wwwshop.example.com", "wwwshop.example.com"],
    ["not a url", ""],
  ])("%s -> %s", (url, host) => {
    expect(storeHost(url)).toBe(host);
  });
});

describe("which presses count", () => {
  const block = (type: string, config: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) =>
    ({ id: ID(1), type, version: 1, visible: true, config, ...extra }) as unknown as Block;
  const social = block("social", { items: [{ platform: "instagram", url: "https://instagram.com/a" }, { platform: "x", url: "https://x.com/a", hidden: true }] });
  const press = (blocks: Block[], b: string | undefined, t: string | undefined, over: { subscribeButton?: boolean; messages?: boolean } = {}) => {
    const base = doc(blocks);
    return isCountablePress({ ...base, settings: { ...base.settings, subscribeButton: over.subscribeButton ?? false } }, b, t, NOW, over.messages ?? false);
  };

  it("counts a button press without a target only for the types that don't navigate", () => {
    for (const type of ["email", "phone", "subscribe", "video", "music"]) expect(press([block(type)], ID(1), undefined), type).toBe(true);
    for (const type of ["link", "contact", "image", "heading", "social", "product", "collection"]) expect(press([block(type)], ID(1), undefined), type).toBe(false);
  });

  it("counts a message press only while messaging works", () => {
    expect(press([block("message")], ID(1), undefined)).toBe(false);
    expect(press([block("message")], ID(1), undefined, { messages: true })).toBe(true);
  });

  it("counts a share press on a block with a count, not on text or layout blocks", () => {
    expect(press([block("link")], ID(1), "share")).toBe(true);
    expect(press([block("product")], ID(1), "share")).toBe(true);
    // A product's share counts only while visitors can reach it.
    const off = (config: Record<string, unknown>) => isCountablePress(doc([block("product", config)], { published: false }), ID(1), "share", NOW, false);
    expect(off({})).toBe(false);
    expect(off({ onPage: true })).toBe(true);
    expect(press([block("heading")], ID(1), "share")).toBe(false);
    expect(press([block("divider")], ID(1), "share")).toBe(false);
  });

  it("counts a social press only for a visible icon that exists", () => {
    expect(press([social], ID(1), "0")).toBe(true);
    expect(press([social], ID(1), "1")).toBe(false);
    expect(press([social], ID(1), "2")).toBe(false);
    expect(press([social], ID(1), "00")).toBe(false);
    expect(press([block("email")], ID(1), "0")).toBe(false);
  });

  it("counts nothing for a block that isn't on the page now, or an unknown block or target", () => {
    expect(press([block("email", {}, { visible: false })], ID(1), undefined)).toBe(false);
    expect(press([block("email", {}, { archived: true, visible: false })], ID(1), undefined)).toBe(false);
    expect(press([block("email")], ID(2), undefined)).toBe(false);
    expect(press([block("email")], ID(1), "play")).toBe(false);
  });

  it("follows the page's settings for the top bar", () => {
    expect(press([], undefined, "share")).toBe(true);
    expect(press([], undefined, "message")).toBe(false);
    expect(press([], undefined, "message", { messages: true })).toBe(true);
    expect(press([], undefined, "subscribe")).toBe(false);
    expect(press([], undefined, "subscribe", { subscribeButton: true })).toBe(true);
    expect(press([], undefined, "other", { subscribeButton: true, messages: true })).toBe(false);
  });
});
