import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createItem, toViewBlocks } from "@/components/editor/block-items";
import { ProfileView, type ViewDocument } from "@/components/profile/profile-view";
import type { Block } from "@/features/blocks/block";
import { createDefaultDocument } from "@/features/profiles/document";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const block = (n: number, type: string, config: object, visible = true) => ({ id: ID(n), type, version: 1, visible, config }) as unknown as Block;
const link = (n: number, title: string, visible = true) => block(n, "link", { title, url: "https://example.com/" }, visible);
const share = { pageUrl: "https://bio.example/ada", profileId: ID(99) };

/** The page's markup with what only the page's own landmarks differ by taken out. */
const markup = (document: ViewDocument, mode: "public" | "preview", view: "home" | "shop" = "home") =>
  renderToStaticMarkup(createElement(ProfileView, { document, verified: false, mode, view, share, now: Date.now() }))
    // The "View on mobile" card floats outside the page and is never part of the editor.
    .replace(/<aside class="pp-qr".*<\/aside>/, "")
    .replace(/ data-mode="\w+"/, "")
    .replace(/<(\/?)(main|h1)\b/g, (_, slash: string, tag: string) => `<${slash}${tag === "main" ? "div" : "p"}`);

describe("the editor preview matches the public page", () => {
  const base = createDefaultDocument("Ada");
  const doc = (blocks: Block[], over: Partial<ViewDocument> = {}): ViewDocument => ({ ...base, blocks, settings: { ...base.settings, openLinksInNewTab: true }, ...over });

  it("for hidden, unfinished, empty and not-live blocks", () => {
    const unfinished = toViewBlocks([createItem("link"), createItem("video"), createItem("image")]);
    expect(unfinished).toEqual([]);
    const page = doc([
      link(1, "Shown"),
      link(2, "Hidden", false),
      block(3, "collection", { title: "Empty collection", layout: "list" }),
      block(4, "subscribe", { title: "Join", buttonLabel: "Subscribe" }),
      block(5, "message", { title: "Write to me" }),
      ...unfinished,
    ]);
    const preview = markup(page, "preview");
    expect(preview).toBe(markup(page, "public"));
    expect(preview).toContain("Shown");
    expect(preview).not.toMatch(/Hidden|Empty collection|Join|Write to me|unfinished|Incomplete/);
  });

  it("for the Subscribe button without sign-ups, a banner not chosen yet and an empty shop", () => {
    const page = doc([], {
      settings: { ...base.settings, subscribeButton: true },
      theme: { ...base.theme, header: { layout: "banner" } },
    });
    for (const view of ["home", "shop"] as const) expect(markup(page, "preview", view)).toBe(markup(page, "public", view));
    expect(markup(page, "preview")).not.toMatch(/>Subscribe<|pp-banner/);
  });
});
