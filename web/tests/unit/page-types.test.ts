import { describe, expect, it } from "vitest";
import { createItem, type EditableItem } from "@/components/editor/block-items";
import { newItems, readPage } from "@/components/editor/enhance/page-blocks";
import { EDITABLE_BLOCK_TYPES, type BlockType } from "@/features/blocks/definitions";
import { SOCIAL_PLATFORM_IDS } from "@/features/blocks/social-platforms";
import { arrange, guessPageType, PAGE_GOAL_IDS, PAGE_TYPE_IDS, readPurpose, suggestedBlocks, suggestNext, type PageBlock, type PageGoal, type PageType } from "@/features/profiles/page-types";

const block = (id: string, over: Partial<PageBlock> = {}): PageBlock => ({ id, type: "link", title: "Something", url: "https://example.com", top: true, ...over });
const next = (type: PageType | null, blocks: PageBlock[] = [], over: Partial<Parameters<typeof suggestNext>[0]> & { goal?: PageGoal | null } = {}) => {
  const { goal = null, ...rest } = over;
  return suggestNext({ purpose: { type, goal }, blocks, socials: [], can: () => true, room: 50, ...rest });
};
const ids = (...args: Parameters<typeof next>) => next(...args).map((s) => s.id);

describe("what a page is for", () => {
  const links = (...urls: string[]) => urls.map((url) => ({ url }));
  it("is guessed only from a clear winner among links and blocks", () => {
    expect(guessPageType(links("https://open.spotify.com/artist/1", "https://soundcloud.com/a"), [])).toBe("musician");
    expect(guessPageType(links("https://open.spotify.com/artist/1"), ["presave"])).toBe("musician");
    expect(guessPageType([], ["product", "product", "video"])).toBe("shop");
    expect(guessPageType(links("https://github.com/ana", "https://www.linkedin.com/in/ana"), [])).toBe("portfolio");
    expect(guessPageType(links("https://podcasts.apple.com/us/podcast/a/id1", "https://open.spotify.com/show/1"), [])).toBe("podcaster");
    expect(guessPageType(links("https://www.opentable.co.uk/r/luna"), [])).toBe("restaurant");
    expect(guessPageType(links("https://open.spotify.com/artist/1"), [])).toBeNull();
    expect(guessPageType(links("https://open.spotify.com/artist/1", "https://youtu.be/x"), ["music", "video"])).toBeNull();
    // A booking page alone could be anyone's.
    expect(guessPageType(links("https://calendly.com/ana", "https://cal.com/ana"), [])).toBeNull();
    expect(guessPageType(links("not an address", "https://example.com", "https://notspotify.com/a", "https://notspotify.com/b"), ["link", "text"])).toBeNull();
  });

  it("reads a stored answer this version doesn't know as not set", () => {
    expect(readPurpose("beauty", "bookings")).toEqual({ type: "beauty", goal: "bookings" });
    expect(readPurpose("astronaut", "bookings")).toEqual({ type: null, goal: null });
    expect(readPurpose("beauty", "fame")).toEqual({ type: "beauty", goal: null });
    expect(readPurpose(null, null)).toEqual({ type: null, goal: null });
  });
});

describe("what to add next", () => {
  it("gives an empty page of every kind and goal up to three different blocks that exist, the first for the top", () => {
    for (const type of [null, ...PAGE_TYPE_IDS]) {
      for (const goal of [null, ...PAGE_GOAL_IDS]) {
        const found = next(type, [], { goal });
        expect(found.length, `${type} ${goal}`).toBeGreaterThanOrEqual(2);
        expect(found.length).toBeLessThanOrEqual(3);
        expect(new Set(found.map((s) => s.id)).size).toBe(found.length);
        expect(found.map((s) => s.add?.top)).toEqual(found.map((_, i) => i === 0));
        for (const s of found) {
          expect(EDITABLE_BLOCK_TYPES).toContain(s.add?.type);
          expect(s.title.endsWith("?"), s.title).toBe(true);
          expect(`${s.title} ${s.text}`).not.toMatch(/more clicks|guarantee|will (get|increase)/i);
          // Only fields the block has, or what was filled in would be lost.
          const fields = createItem(s.add!.type).values;
          for (const field of Object.keys(s.add?.values ?? {})) expect(Object.keys(fields), `${s.id} ${field}`).toContain(field);
        }
      }
    }
  });

  it("never suggests what the page already has: by its block, its site, its title or a social icon", () => {
    expect(ids("beauty")).toEqual(["booking", "prices", "photos"]);
    expect(ids("beauty", [block("a", { url: "https://calendly.com/ana" }), block("b", { type: "image", title: "" }), block("c", { type: "text", title: "Price list" })])).toEqual(["reviews", "location"]);
    expect(ids("beauty", [block("a", { title: "Book now" })])).not.toContain("booking");
    expect(ids("musician", [block("a", { type: "presave" })])).not.toContain("release");
    expect(ids("portfolio", [], { socials: ["linkedin"] })).not.toContain("network");
    // A book isn't a booking, and a booking isn't a book.
    expect(ids("author", [block("a", { title: "Book now" })])).toContain("book");
    expect(ids("beauty", [block("a", { title: "My new book" })])).toContain("booking");
  });

  it("doesn't suggest again what was just added, even before it is filled in", () => {
    for (const can of [() => true, (t: string) => t !== "message" && t !== "subscribe"]) {
      for (const type of PAGE_TYPE_IDS) {
        for (const goal of [null, ...PAGE_GOAL_IDS]) {
          const page: PageBlock[] = [];
          const seen = new Set<string>();
          for (let found = next(type, page, { goal, can }); found.some((s) => s.add); found = next(type, page, { goal, can })) {
            const s = found.find((f) => f.add)!;
            expect(seen.has(s.id), `${type} ${goal} ${s.id}`).toBe(false);
            seen.add(s.id);
            page.push(readPage([...newItems([s.add!]).top, ...newItems([s.add!]).end]).blocks[0]);
          }
        }
      }
    }
  });

  it("isn't misled by a site's other sections or by words with another meaning", () => {
    const music = block("a", { url: "https://music.amazon.com/artists/1", title: "Amazon Music" });
    expect(guessPageType([music, { url: "https://open.spotify.com/artist/1" }], [])).toBe("musician");
    expect(ids("musician", [block("b", { title: "Out now" }), music, block("c", { title: "Tour dates" })])).toEqual(["merch", "newsletter", "presskit"]);
    expect(guessPageType([{ url: "https://www.amazon.co.uk/shops/a" }, { url: "https://amazon.com/b" }], [])).toBe("shop");
    expect(ids("other", [block("a", { title: "Join my email list" })])).toContain("contact");
    expect(ids("artist", [block("a", { title: "Support my work" })])).toContain("work");
    expect(ids("musician", [], { socials: ["spotify"] })).not.toContain("streaming");
    // Every platform named is one the social icons have.
    for (const p of ["behance", "discord", "github", "linkedin", "reddit", "soundcloud", "spotify", "telegram", "whatsapp"]) expect(SOCIAL_PLATFORM_IDS).toContain(p);
  });

  it("offers to move what matters most to the top, wherever the leading text and icons are", () => {
    const page = [block("s", { type: "social" }), block("t", { type: "text" }), block("a"), block("b"), block("h", { type: "heading" }), block("c", { title: "Book now" })];
    const [first] = next("beauty", page);
    expect(first).toMatchObject({ id: "move", move: "c", title: "Move “Book now” to the top?" });
    expect(first.text).toContain("third");
    expect(ids("beauty", [page[0], page[1], page[4], page[5], page[2]])).not.toContain("move");
    // Nothing says which block matters most on a page for anything.
    for (const type of [null, "other"] as const) expect(ids(type, [block("n", { type: "subscribe" }), block("a")])).not.toContain("move");
    // In a collection it has its place already.
    expect(ids("beauty", [block("a"), block("c", { title: "Book now", top: false })])).not.toContain("move");
  });

  it("puts the goal first, also one the kind of page doesn't usually have", () => {
    expect(ids("author")[0]).toBe("book");
    expect(ids("author", [], { goal: "list" })[0]).toBe("newsletter");
    expect(ids("beauty", [], { goal: "sell" })[0]).toBe("product");
    expect(ids("author", [block("a", { title: "My novel" }), block("n", { type: "subscribe", title: "Join" })], { goal: "list" })[0]).toBe("move");
  });

  it("uses what the site allows, and leaves out what no longer fits", () => {
    const can = (t: string) => t !== "message" && t !== "subscribe";
    expect(next("author", [], { can, goal: "list" })[0].add).toMatchObject({ type: "link" });
    expect(suggestedBlocks({ type: "shop", goal: null }, can).slice(0, 4)).toEqual(["product", "text", "link", "email"]);
    expect(ids("beauty", [], { room: 0 })).toEqual([]);
    expect(ids("beauty", [], { room: 1 })).toEqual(["booking"]);
  });

  it("suggests a collection only above twelve links, and never a second one", () => {
    const many = Array.from({ length: 13 }, (_, i) => block(`l${i}`));
    expect(ids("other", many)).toContain("tidy");
    expect(ids("other", many.slice(1))).not.toContain("tidy");
    expect(ids("other", [...many, block("c", { type: "collection" })])).not.toContain("tidy");
  });

  it("starts the Add window's list with the kind of page, and with the usual blocks when it isn't set", () => {
    expect(suggestedBlocks({ type: null, goal: null }, () => true)).toEqual(["message", "social", "image", "video", "music", "presave", "subscribe"]);
    expect(suggestedBlocks({ type: "creator", goal: null }, () => true)[0]).toBe("video");
  });
});

describe("reading and changing the page in the editor", () => {
  const item = (id: string, type: "link" | "collection" | "social" | "product" | "text" = "link", over: Partial<EditableItem> = {}): EditableItem => ({ ...createItem(type), id, ...over, values: { ...createItem(type).values, ...over.values } });

  it("reads only what visitors see", () => {
    const rows = [{ key: "1", platform: "instagram", url: "a" }, { key: "2", platform: "linkedin", url: "b", hidden: true as const }];
    const { blocks, socials } = readPage([
      item("social", "social", { rows }),
      item("hidden", "link", { visible: false }),
      item("archived", "link", { archived: true }),
      item("open", "collection"),
      item("inside", "link", { values: { collection: "open" } }),
      item("closed", "collection", { visible: false }),
      item("unseen", "link", { values: { collection: "closed" } }),
      item("shoponly", "product"),
      item("shown", "product", { values: { onPage: "true", title: "Print" } }),
    ]);
    expect(blocks.map((b) => [b.id, b.top])).toEqual([["social", true], ["open", true], ["inside", false], ["shoponly", false], ["shown", true]]);
    expect(blocks.at(-1)?.title).toBe("Print");
    expect(socials).toEqual(["instagram"]);
  });

  it("moves and adds below the icons and opening text, and at the end", () => {
    const list = (["social", "text", "heading", "link", "link"] as BlockType[]).map((type, i) => ({ id: String(i), type }));
    const at = (o: Parameters<typeof arrange<(typeof list)[number]>>[1]) => arrange(list, o).map((b) => b.id).join("");
    expect(at({ move: "4" })).toBe("01423");
    expect(at({ top: [{ id: "x", type: "link" }], end: [{ id: "y", type: "text" }] })).toBe("01x234y");
    expect(at({ move: "gone" })).toBe("01234");
    expect(arrange([], { top: [{ id: "x", type: "link" }] })).toHaveLength(1);
  });

  it("adds blocks empty, apart from a title", () => {
    const { top, end } = newItems([{ type: "link", values: { title: "Book now" }, top: true }, { type: "text", values: { title: "Prices" }, top: false }]);
    expect(top[0].values).toMatchObject({ title: "Book now", url: "" });
    expect(end[0].values).toMatchObject({ title: "Prices", markdown: "" });
  });
});
