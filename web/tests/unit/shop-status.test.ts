import { describe, expect, it } from "vitest";
import type { Block } from "@/features/blocks/block";
import { createDefaultDocument } from "@/features/profiles/document";
import { buildShopRows, DEFAULT_STATUSES, filterRows, type ShopRow } from "@/features/shop/status";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PHOTO = "/media/00000000-0000-4000-9000-000000000001.webp";
const NOW = Date.parse("2026-12-22T12:00:00Z");
const ADDED = "2026-12-01T10:00:00.000Z";
const config = (over: Record<string, unknown> = {}) => ({
  title: "Ceramic mug",
  url: "https://www.shop.example.com/mug",
  photos: [{ src: PHOTO, alt: "A blue mug" }],
  price: "$24",
  description: "",
  ...over,
});
/** What the editor sends and the unfinished draft keeps: no `addedAt`. */
const raw = (n: number, over: Record<string, unknown> = {}, extra: Record<string, unknown> = {}) => ({ id: ID(n), type: "product", visible: true, config: config(over), ...extra });
const stored = (n: number, extra: Record<string, unknown> = {}) => ({ id: ID(n), type: "product", version: 1, visible: true, config: { ...config(), addedAt: ADDED }, ...extra }) as unknown as Block;
const doc = (blocks: Block[], open = true) => {
  const d = createDefaultDocument("Ivy");
  return { ...d, blocks, settings: { ...d.settings, shop: { ...d.settings.shop, published: open } } };
};
const build = (blocks: unknown[], published: ReturnType<typeof doc> | null, live = true, clicks = new Map<string, number>()) =>
  buildShopRows({ blocks, known: new Map(), published, live, clicks, now: NOW });

describe("shop product statuses", () => {
  it("is Published only for a product on the live page now", () => {
    const rows = build([raw(1), raw(2)], doc([stored(1)]));
    expect(rows.map((r) => [r.id, r.status])).toEqual([[ID(1), "published"], [ID(2), "unpublished"]]);
  });

  it("is Unpublished while the shop is off or the profile isn't published", () => {
    expect(build([raw(1)], doc([stored(1)], false))[0].status).toBe("unpublished");
    expect(build([raw(1)], doc([stored(1)]), false)[0].status).toBe("unpublished");
    expect(build([raw(1)], null)[0].status).toBe("unpublished");
  });

  it("is Archived for an archived product, even when the published page still has it", () => {
    expect(build([raw(1, {}, { visible: false, archived: true })], doc([stored(1)]))[0].status).toBe("archived");
    expect(build([raw(1, {}, { visible: false, archived: "hidden" })], null)[0].status).toBe("archived");
  });

  it("is Incomplete for a draft product that wouldn't validate, with what was typed", () => {
    const [row] = build([raw(1, { title: "", url: "http://insecure.example.com", photos: [] })], doc([stored(1)]));
    expect(row).toMatchObject({ status: "incomplete", title: "Untitled product", host: "insecure.example.com", cover: null });
    expect(build([raw(2, { url: "javascript:alert(1)" })], null)[0].host).toBe("");
  });

  it("takes a saved product's server-set fields out of validation", () => {
    const [row] = buildShopRows({ blocks: [{ ...stored(1), config: { ...config(), addedAt: ADDED } }], known: new Map([[ID(1), ADDED]]), published: null, live: true, clicks: new Map(), now: NOW });
    expect(row).toMatchObject({ status: "unpublished", addedAt: ADDED });
  });

  it("shows host without www, price, the cover only when it's an uploaded picture, and clicks", () => {
    const rows = build([raw(1), raw(2, { photos: [{ src: "https://cdn.example.com/x.png", alt: "x" }] })], null, true, new Map([[ID(1), 7]]));
    expect(rows[0]).toMatchObject({ host: "shop.example.com", price: "$24", cover: { src: PHOTO, alt: "A blue mug" }, clicks: 7 });
    expect(rows[1].cover).toBeNull();
    expect(rows[1].clicks).toBe(0);
  });

  it("ignores other blocks and malformed entries", () => {
    expect(build([{ id: ID(3), type: "link", visible: true, config: {} }, null, "x", { type: "product" }], null).map((r) => r.status)).toEqual(["incomplete"]);
  });
});

describe("filtering the shop list", () => {
  const rows: ShopRow[] = build(
    [raw(1, { title: "Blue Mug" }), raw(2, { title: "Poster", url: "https://prints.example.org/p" }), raw(3, { title: "Old", url: "https://www.mugs.example.com/x" }, { visible: false, archived: true }), raw(4, { title: "" })],
    doc([stored(1)]),
  );

  it("hides Archived until chosen", () => {
    expect(filterRows(rows, { query: "", statuses: DEFAULT_STATUSES }).map((r) => r.status)).toEqual(["published", "unpublished", "incomplete"]);
    expect(filterRows(rows, { query: "", statuses: ["archived"] }).map((r) => r.title)).toEqual(["Old"]);
    expect(filterRows(rows, { query: "", statuses: [] })).toEqual([]);
  });

  it("searches title and store, ignoring case and spaces around the words", () => {
    expect(filterRows(rows, { query: "  MUG ", statuses: ["published", "unpublished", "archived"] }).map((r) => r.title)).toEqual(["Blue Mug", "Old"]);
    expect(filterRows(rows, { query: "prints.example", statuses: DEFAULT_STATUSES }).map((r) => r.title)).toEqual(["Poster"]);
    expect(filterRows(rows, { query: "nothing like this", statuses: DEFAULT_STATUSES })).toEqual([]);
  });
});
