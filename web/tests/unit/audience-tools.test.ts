import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ToolArt } from "@/components/audience/tool-art";
import { collectsSubscribers, growthTools, toolPage, type ToolId, type ToolPage } from "@/features/audience/tools";

const block = (type: string, over: Partial<ToolPage["blocks"][number]> = {}) => ({ type, visible: true, ...over });
const page = (over: Partial<ToolPage> = {}): ToolPage => ({ blocks: [], subscribeButton: false, messages: false, ...over });
/** Each card's button and where it goes, by id. */
const cards = (p: ToolPage, off: ToolId[] = []) => Object.fromEntries(growthTools("p1", p, off).map((t) => [t.id, `${t.action} ${t.href.replace("/dashboard/profiles/p1", "")}`]));

describe("tools to grow your audience", () => {
  it("offers every tool in order, to set up or open, on a new page", () => {
    expect(Object.entries(cards(page()))).toEqual([
      ["subscribe", "Set up ?open=add"],
      ["messages", "Set up /messages/configure"],
      ["card", "Open /card"],
      ["lock", "Open editor ?open=content"],
      ["shop", "Set up /shop"],
      ["contact", "Set up ?open=add"],
      ["social", "Set up ?open=add"],
      ["media", "Set up ?open=add"],
      ["short-links", "Open /short-links"],
      ["media-kit", "Open /media-kit"],
    ]);
  });

  it("offers to manage what is already on the page", () => {
    expect(cards(page({ blocks: [block("subscribe"), block("product"), block("contact"), block("social"), block("music")], messages: true }))).toMatchObject({
      subscribe: "Manage ?open=content",
      messages: "Manage /messages",
      shop: "Manage /shop",
      contact: "Manage ?open=content",
      social: "Manage ?open=content",
      media: "Manage ?open=content",
    });
    expect(cards(page({ blocks: [block("video")] })).media).toBe("Manage ?open=content");
    // The Subscribe button is switched on in the Header section.
    expect(cards(page({ subscribeButton: true })).subscribe).toBe("Manage ?open=header");
  });

  it("doesn't count blocks that are archived or switched off", () => {
    const blocks = [block("subscribe", { archived: true, visible: false }), block("social", { archived: "hidden" }), block("contact", { visible: false })];
    expect(cards(page({ blocks }))).toEqual(cards(page()));
    expect(collectsSubscribers(page({ blocks }))).toBe(false);
  });

  it("leaves out tools the administrator has turned off", () => {
    expect(Object.keys(cards(page(), ["subscribe", "messages", "short-links"]))).toEqual(["card", "lock", "shop", "contact", "social", "media", "media-kit"]);
  });

  it("reads an unfinished draft in place of the saved one, as the editor does", () => {
    const draft = { blocks: [block("social")], settings: { subscribeButton: false } };
    expect(toolPage({ draft })).toEqual({ blocks: draft.blocks, subscribeButton: false });
    expect(toolPage({ draft, incomplete: { blocks: [block("video")], subscribeButton: true } })).toEqual({ blocks: [block("video")], subscribeButton: true });
    expect(toolPage({ draft, incomplete: {} })).toEqual({ blocks: draft.blocks, subscribeButton: false });
  });

  it("has a drawing for every tool, hidden from screen readers", () => {
    for (const { id } of growthTools("p1", page())) {
      const svg = renderToStaticMarkup(createElement(ToolArt, { id }));
      expect(svg, id).toContain('aria-hidden="true"');
      expect(svg, id).not.toMatch(/<(text|title)|NaN|undefined/);
    }
  });
});
