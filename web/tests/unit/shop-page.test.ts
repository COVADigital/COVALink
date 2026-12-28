import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ProfileView, type ProfileViewName } from "@/components/profile/profile-view";
import { sendPress } from "@/components/profile/press";
import type { Block } from "@/features/blocks/block";
import { createDefaultDocument, DEFAULT_SHOP, type ShopSettings } from "@/features/profiles/document";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const PROFILE = ID(900);
const NOW = Date.parse("2026-12-22T12:00:00Z");
const photo = (n: number) => `/media/00000000-0000-4000-9000-${String(n).padStart(12, "0")}.webp`;

const product = (n: number, over: Record<string, unknown> = {}) =>
  ({
    id: ID(n),
    type: "product",
    version: 1,
    visible: true,
    config: {
      title: `Mug ${n}`,
      url: `https://www.store${n}.example.com/mug`,
      photos: [
        { src: photo(n), alt: `Mug ${n} from the front` },
        { src: photo(n + 50), alt: `Mug ${n} from above` },
      ],
      price: "$24",
      description: "Hand thrown",
      addedAt: "2026-12-01T10:00:00.000Z",
      ...over,
    },
  }) as unknown as Block;

function render(opts: { shop?: Partial<ShopSettings>; products?: number; over?: (n: number) => Record<string, unknown>; extra?: Block[]; mode?: "public" | "preview"; view?: ProfileViewName; handle?: string }) {
  const { mode = "public", view = "shop", handle = "ivy" } = opts;
  const document = createDefaultDocument("Ivy");
  document.blocks = [...Array.from({ length: opts.products ?? 3 }, (_, i) => product(i + 1, opts.over?.(i + 1))), ...(opts.extra ?? [])];
  document.settings = { ...document.settings, shop: { ...DEFAULT_SHOP, published: true, ...opts.shop } };
  return renderToStaticMarkup(
    createElement(ProfileView, {
      document,
      verified: false,
      mode,
      view,
      now: NOW,
      ...(mode === "public" ? { handle, clickTrackingProfileId: PROFILE } : {}),
      share: { pageUrl: `https://covalink.example/${handle}/shop`, profileId: PROFILE },
    }),
  );
}

describe("the shop view", () => {
  it("links every product through the counted address, so it works without scripts", () => {
    const html = render({});
    for (const n of [1, 2, 3]) expect(html).toContain(`href="/go/${PROFILE}/${ID(n)}"`);
    expect(html).not.toContain("store1.example.com/mug");
    expect(html).toContain("store1.example.com · $24");
  });

  it("shows the Home and Shop switch as links with the current page marked", () => {
    const html = render({});
    expect(html).toMatch(/<a href="\/ivy">Home<\/a>/);
    expect(html).toMatch(/<a href="\/ivy\/shop" aria-current="page">Shop<\/a>/);
  });

  it("marks only the products that may earn a commission, and has no shop-wide line", () => {
    const html = render({ over: (n) => (n === 2 ? { commission: true } : {}) });
    expect(html.match(/May earn commission/g)).toHaveLength(1);
    expect(html).toContain("store2.example.com · $24 · May earn commission");
    expect(render({})).not.toContain("commission");
  });

  it.each(["list", "grid", "carousel", "showcase"] as const)("draws the %s layout with every product", (layout) => {
    const html = render({ shop: { layout } });
    expect(html).toContain(`data-layout="${layout}"`);
    expect(html.match(/data-block-type="product"/g)).toHaveLength(3);
  });

  it("lets a card with several photos be paged, but not a list row", () => {
    expect(render({ shop: { layout: "grid" } })).toContain('aria-label="Next photo"');
    expect(render({ shop: { layout: "list" } })).not.toContain('aria-label="Next photo"');
  });

  it("keeps the header and gives the product photos their alt text, loading the first rows at once", () => {
    const html = render({});
    expect(html).toContain('data-testid="profile-name"');
    expect(html).toContain('alt="Mug 1 from the front"');
    expect(html.match(/loading="eager"/g)).toHaveLength(2);
    expect(html.match(/loading="lazy"/g)).toHaveLength(1);
  });

  it("is hidden from the switch until the shop is open: switched off, or nothing on it", () => {
    expect(render({ shop: { published: false } })).not.toContain("Page sections");
    expect(render({ products: 0 })).not.toContain("Page sections");
  });

  it("puts the Shop card on Home only when asked, with the count", () => {
    const home = render({ view: "home", shop: { onHome: true } });
    expect(home).toContain('href="/ivy/shop"');
    expect(home).toContain("3 products");
    expect(render({ view: "home" })).not.toContain("3 products");
    expect(render({ view: "home", shop: { onHome: true }, products: 1 })).toContain("1 product<");
  });

  it("shows a product on Home only when it is switched on for the page, even with the shop off", () => {
    const on = render({ view: "home", shop: { published: false }, over: (n) => (n === 1 ? { onPage: true } : {}) });
    expect(on.match(/data-block-type="product"/g)).toHaveLength(1);
    expect(on).toContain(`href="/go/${PROFILE}/${ID(1)}"`);
    expect(on).toContain("store1.example.com · $24");
    expect(on).not.toContain("Page sections");
    expect(render({ view: "home", shop: { published: false } })).not.toContain('data-block-type="product"');
  });

  it("draws a product on Home inside a collection in that collection's layout, hidden with the collection", () => {
    const collection = (visible: boolean) => ({ id: ID(70), type: "collection", version: 1, visible, config: { title: "Mugs", layout: "grid" } }) as unknown as Block;
    const inside = { onPage: true, collection: ID(70) };
    const html = render({ view: "home", extra: [collection(true)], over: (n) => (n === 1 ? inside : {}) });
    expect(html).toContain('<ul class="pp-cards" data-layout="grid">');
    expect(html).toContain('data-layout="grid"><div class="pp-product-media">');
    expect(render({ view: "home", extra: [collection(false)], over: (n) => (n === 1 ? inside : {}) })).not.toContain('data-block-type="product"');
  });

  it("sends the editor preview's links straight to the store and makes the switch buttons", () => {
    const html = render({ mode: "preview" });
    expect(html).toContain('href="https://www.store1.example.com/mug"');
    expect(html).not.toContain("/go/");
    expect(html).toMatch(/<button type="button" aria-pressed="true" disabled="">Shop<\/button>/);
  });
});

describe("counting a press", () => {
  const choose = (cookie: string) => {
    vi.stubGlobal("document", { cookie });
    vi.stubGlobal("window", { location: { protocol: "http:" } });
  };
  beforeEach(() => choose(""));
  afterEach(() => vi.unstubAllGlobals());

  it("sends nothing for a visitor who turned visit statistics off", () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetch);
    choose("covalink-choices=1.yn");
    sendPress({ profileId: PROFILE, target: "share" });
    expect(fetch).not.toHaveBeenCalled();
  });

  it("posts only the profile, the block and the target to the view beacon", () => {
    const fetch = vi.fn(() => Promise.resolve(new Response(null, { status: 204 })));
    vi.stubGlobal("fetch", fetch);
    sendPress({ profileId: PROFILE, blockId: ID(1), target: "share" });
    sendPress({ profileId: PROFILE, target: "subscribe" });
    const calls = fetch.mock.calls as unknown as [string, RequestInit][];
    expect(calls.map(([url]) => url)).toEqual(["/api/v", "/api/v"]);
    expect(calls.map(([, init]) => JSON.parse(init.body as string))).toEqual([
      { p: PROFILE, k: "press", b: ID(1), t: "share" },
      { p: PROFILE, k: "press", t: "subscribe" },
    ]);
    expect(calls[0][1]).toMatchObject({ method: "POST", keepalive: true, credentials: "same-origin" });
  });

  it("never lets a failed request reach the visitor", async () => {
    vi.stubGlobal("fetch", () => Promise.reject(new Error("offline")));
    expect(() => sendPress({ profileId: PROFILE, target: "share" })).not.toThrow();
    await Promise.resolve();
  });
});
