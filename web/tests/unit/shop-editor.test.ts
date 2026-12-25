import { describe, expect, it } from "vitest";
import { collectionOf, countsClicks, createItem, imageSources, inLinks, itemConfig, itemLabel, moveItem, SHOP_CONTAINER, toBlockInput, toEditorItems, validateItem, type EditableItem } from "@/components/editor/block-items";
import { EDITABLE_BLOCK_TYPES } from "@/features/blocks/definitions";

/** The editor's side of products: where they are listed, what is sent, what is checked, and which rows count clicks. */

const SRC = "/media/7c9e6679-7425-40de-944b-e07fc1f90ae7.webp";

function product(over: Partial<EditableItem["values"]> = {}, photos = [{ src: SRC, alt: "A mug from the front" }]): EditableItem {
  const item = createItem("product");
  return { ...item, values: { ...item.values, title: "Mug", url: "https://store.example.com/mug", ...over }, photos };
}

describe("products in the editor list", () => {
  it("join the Links list only when shown on the page, and may sit in a collection there", () => {
    const collection = createItem("collection");
    const link = { ...createItem("link"), values: { ...createItem("link").values, collection: collection.id } };
    const shopOnly = product({ collection: collection.id });
    const onPage = product({ onPage: "true", collection: collection.id });
    const items = [collection, link, shopOnly, onPage];
    expect(inLinks(shopOnly)).toBe(false);
    expect(inLinks(onPage)).toBe(true);
    expect(inLinks(link)).toBe(true);
    expect(collectionOf(onPage, items)).toBe(collection.id);
    expect(collectionOf(link, items)).toBe(collection.id);
    expect(collectionOf(collection, items)).toBe("");
    expect(SHOP_CONTAINER).toBe("shop");
  });

  it("send the page and commission switches only when on, and a collection only while on the page", () => {
    const group = createItem("collection").id;
    expect(itemConfig(product())).not.toHaveProperty("onPage");
    expect(itemConfig(product())).not.toHaveProperty("commission");
    expect(itemConfig(product({ collection: group }))).not.toHaveProperty("collection");
    expect(itemConfig(product({ onPage: "true", commission: "true", collection: group }))).toMatchObject({ onPage: true, commission: true, collection: group });
    expect(validateItem(product({ onPage: "true", commission: "true" })).ok).toBe(true);
    const loaded = toEditorItems([{ id: group, type: "product", visible: true, config: { title: "Mug", url: "https://store.example.com/mug", photos: [{ src: SRC, alt: "Front" }], onPage: true, addedAt: "2026-12-01T10:00:00.000Z" } }]);
    expect(inLinks(loaded[0])).toBe(true);
    expect(loaded[0].values.commission).toBe("false");
  });

  it("start with no photos, so a new one needs one before it is valid", () => {
    const fresh = createItem("product");
    expect(fresh.photos).toEqual([]);
    const result = validateItem(fresh);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(Object.keys(result.fields)).toEqual(expect.arrayContaining(["title", "url", "photos"]));
  });

  it("send no addedAt and accept a stored one without complaint", () => {
    const stored = toEditorItems([{ id: "7c9e6679-7425-40de-944b-e07fc1f90ae7", type: "product", visible: true, config: { title: "Mug", url: "https://store.example.com/mug", photos: [{ src: SRC, alt: "Front" }], price: "", description: "", addedAt: "2026-12-01T10:00:00.000Z" } }]);
    expect(stored[0].values.addedAt).toBe("2026-12-01T10:00:00.000Z");
    expect("addedAt" in itemConfig(stored[0])).toBe(false);
    expect("addedAt" in (toBlockInput(stored)[0].config as object)).toBe(false);
    expect(validateItem(stored[0]).ok).toBe(true);
  });

  it("refuse an address that is not https, and a photo without a description", () => {
    const http = validateItem(product({ url: "http://store.example.com/mug" }));
    expect(http.ok === false && http.fields.url).toEqual([expect.stringContaining("https://")]);
    const bare = validateItem(product({}, [{ src: SRC, alt: "" }]));
    expect(bare.ok === false && Object.keys(bare.fields)).toContain("photos.0.alt");
  });

  it("allow at most eight photos", () => {
    const eight = Array.from({ length: 8 }, (_, i) => ({ src: SRC, alt: `Photo ${i + 1}` }));
    expect(validateItem(product({}, eight)).ok).toBe(true);
    expect(validateItem(product({}, [...eight, { src: SRC, alt: "Ninth" }])).ok).toBe(false);
  });

  it("move photos like any list, the first being the cover", () => {
    const photos = [1, 2, 3].map((n) => ({ src: SRC, alt: `Photo ${n}` }));
    expect(moveItem(photos, 2, 0).map((p) => p.alt)).toEqual(["Photo 3", "Photo 1", "Photo 2"]);
    expect(imageSources([product({}, photos)])).toEqual([SRC, SRC, SRC]);
  });

  it("are named by their title", () => {
    expect(itemLabel(product({ title: "Blue mug" }))).toBe("Blue mug");
    expect(itemLabel(createItem("product"))).toBe("Untitled product");
  });
});

describe("which rows show a click count", () => {
  it("is everything a visitor can press, an image only when it links somewhere", () => {
    const counted = ["link", "social", "email", "phone", "contact", "subscribe", "message", "video", "music", "product"] as const;
    for (const type of counted) expect(countsClicks(createItem(type)), type).toBe(true);
    for (const type of ["heading", "divider", "spacer", "collection"] as const) expect(countsClicks(createItem(type)), type).toBe(false);
    // A new text block is a card, which visitors open; plain text has nothing to press.
    const text = createItem("text");
    expect(countsClicks(text)).toBe(true);
    expect(countsClicks({ ...text, values: { ...text.values, card: "false" } })).toBe(false);
    const image = createItem("image");
    expect(countsClicks(image)).toBe(false);
    expect(countsClicks({ ...image, values: { ...image.values, href: "https://example.com" } })).toBe(true);
  });

  it("leaves no editable type undecided", () => {
    expect(EDITABLE_BLOCK_TYPES.every((type) => typeof countsClicks(createItem(type)) === "boolean")).toBe(true);
  });
});
