import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ProductsTable } from "@/components/shop/products-table";
import type { ShopRow } from "@/features/shop/status";

const ID = "00000000-0000-4000-8000-000000000001";
const row = (over: Partial<ShopRow> = {}): ShopRow => ({ id: ID, title: "Ceramic mug", host: "shop.example.com", price: "$24", cover: null, status: "published", clicks: 1, addedAt: "2026-12-01T10:00:00.000Z", ...over });
const render = (rows: ShopRow[], shopOn = true) => renderToStaticMarkup(createElement(ProductsTable, { profileId: "p-1", rows, shopOn }));

describe("the Shop page's product list", () => {
  it("links Add and Edit into the editor's Shop tab and writes nothing itself", () => {
    const html = render([row()]);
    expect(html).toContain('href="/dashboard/profiles/p-1?open=shop-add"');
    expect(html).toContain(`href="/dashboard/profiles/p-1?open=shop&amp;block=${ID}"`);
    expect(html).toContain("> click</span>");
    expect(html).not.toContain("<form");
  });

  it("says so when there are no products, and points an unfinished one without an id at the Shop tab", () => {
    expect(render([])).toContain("Nothing on your shop yet.");
    expect(render([row({ id: "product-0", status: "incomplete" })])).toContain('href="/dashboard/profiles/p-1?open=shop"');
  });

  it("explains a shop that is switched off", () => {
    expect(render([row()], false)).toContain("Your shop page is off");
    expect(render([row()], true)).not.toContain("Your shop page is off");
  });

  it("doesn't show archived products at first", () => {
    const html = render([row(), row({ id: "00000000-0000-4000-8000-000000000002", title: "Old poster", status: "archived" })]);
    expect(html).toContain("Ceramic mug");
    expect(html).not.toContain("Old poster");
  });
});
