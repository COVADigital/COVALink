import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { countsClicks, itemLabel, toEditorItems } from "@/components/editor/block-items";
import { BlockDetail } from "@/components/editor/content/block-detail";
import { countOf } from "@/components/editor/content/types";
import { parseBlock, type Block } from "@/features/blocks/block";
import { BLOCK_DEFINITIONS, type BlockType } from "@/features/blocks/definitions";

/** Which tabs and power-ups the editor offers, for every block type and variant. */

// The editor's components import server actions, whose modules would read the environment. Nothing here calls one.
vi.mock("@/lib/auth/server", () => ({ auth: {} }));
vi.mock("@/db", () => ({ db: {} }));

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MEDIA = "/media/00000000-0000-4000-8000-000000000001.webp";

const CONFIGS: Record<BlockType, object> = {
  link: { title: "Shop", url: "https://example.com/" },
  heading: { text: "Hello", size: "md", align: "inherit" },
  text: { markdown: "Words", align: "inherit" },
  divider: { style: "line" },
  spacer: { size: "md" },
  image: { src: MEDIA, width: 10, height: 10, alt: "A dot", decorative: false, aspect: "auto" },
  social: { items: [{ platform: "github", url: "https://github.com/a" }], style: "inherit" },
  video: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" },
  music: { url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" },
  email: { label: "Write", email: "a@example.com" },
  phone: { label: "Call", phone: "+1 555 0100" },
  contact: { label: "Save contact", firstName: "Ana" },
  subscribe: { title: "Join", buttonLabel: "Go" },
  message: { title: "Message" },
  collection: { title: "Group", layout: "list" },
  product: { title: "Mug", url: "https://store.example.com/", photos: [{ src: MEDIA, alt: "Mug" }], addedAt: "2026-01-01T00:00:00.000Z" },
  presave: { title: "Soon", artist: "Band", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", services: [] },
};

const block = (type: BlockType, over: object = {}): Block => {
  const r = parseBlock({ id: ID(1), type, version: BLOCK_DEFINITIONS[type].version, visible: true, config: { ...CONFIGS[type], ...over } });
  if (!r.success) throw new Error(`${type}: ${String(r.error)}`);
  return r.block;
};

/** The block's settings as the editor draws them on one tab, without a browser. */
function settings(block: Block, tab: "details" | "powerups") {
  const [item] = toEditorItems([block]);
  const list = { items: [item], errorsFor: () => ({ fields: {}, attention: false }), rows: () => ({}), photos: () => ({}), services: () => ({ rows: [] }) };
  const profile = { id: ID(50), clicks: {}, targets: {}, signups: {}, clickDays: 30, countryKnown: true };
  return renderToStaticMarkup(createElement(BlockDetail, { item, open: { id: item.id, tab }, list: list as never, disabled: false, media: null as never, profile: profile as never, onBack: () => {} }));
}
/** The names in the power-ups list, in order. */
const offered = (markup: string) => ["Schedule", "Animate", "Prioritize", "Rules", "Lock"].filter((name) => markup.includes(`>${name}</span>`));
const tabNames = (markup: string) => ["Details", "Power-ups", "Insights"].filter((name) => markup.includes(`</svg>${name}</button>`));

describe("the editor's settings for each block", () => {
  const two = ["Details", "Power-ups"];
  const three = [...two, "Insights"];
  const base = ["Schedule", "Rules"];
  const moving = ["Schedule", "Animate", "Rules"];
  const popup = ["Schedule", "Animate", "Prioritize", "Rules"];
  it.each([
    ["link", {}, three, [...popup, "Lock"]],
    ["presave", {}, three, [...popup, "Lock"]],
    ["heading", {}, two, base],
    ["text", {}, two, base],
    ["text", { card: true }, three, [...popup, "Lock"]],
    ["divider", {}, two, base],
    ["spacer", {}, two, base],
    ["image", {}, two, [...base, "Lock"]],
    ["image", { href: "https://example.com/" }, three, [...moving, "Lock"]],
    ["social", {}, three, moving],
    ["video", {}, three, [...moving, "Lock"]],
    ["music", {}, three, [...moving, "Lock"]],
    ["email", {}, three, moving],
    ["phone", {}, three, moving],
    ["contact", {}, three, [...popup, "Lock"]],
    ["subscribe", {}, three, moving],
    ["message", {}, three, moving],
    ["collection", {}, [], base],
    ["product", {}, three, base],
    ["product", { onPage: true }, three, popup],
  ] as const)("%s %o", (type, over, tabs, powerUps) => {
    const made = block(type, over);
    expect(tabNames(settings(made, "details"))).toEqual(tabs);
    expect(offered(settings(made, "powerups"))).toEqual(powerUps);
    expect(countsClicks(toEditorItems([made])[0])).toBe((tabs as readonly string[]).includes("Insights"));
  });
});

describe("a block's row", () => {
  const count = (type: BlockType) => {
    const [item] = toEditorItems([block(type, type === "text" ? { card: true } : {})]);
    const shared = { shared: 0, sharedWeek: 0 };
    return countOf(item, { clicks: { [ID(1)]: { total: 5, week: 2, ...shared } }, targets: { [ID(1)]: { share: { total: 1, week: 1 } } }, signups: { [ID(1)]: { total: 1, week: 0 } } } as never).text;
  };
  it("counts what its Insights count, by the same name", () => {
    expect((["link", "music", "video", "text", "contact", "subscribe"] as const).map(count)).toEqual(["5 clicks", "4 plays", "4 plays", "4 opens", "4 saves", "1 sign-up"]);
  });
  it("names a text card by its title, and plain text by its words", () => {
    const label = (over: object) => itemLabel(toEditorItems([block("text", over)])[0]);
    expect(label({ card: true, title: "Welcome" })).toBe("Welcome");
    expect(label({ card: true })).toBe("Words");
    expect(label({})).toBe("Words");
  });
});
