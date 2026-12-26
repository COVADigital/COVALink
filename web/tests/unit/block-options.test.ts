import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createItem, duplicateItem, playerOptions, serializeItems, toBlockInput, toEditorItems, toViewBlocks, validateItem } from "@/components/editor/block-items";
import { ProfileView, type ViewDocument } from "@/components/profile/profile-view";
import { isCountablePress } from "@/features/analytics/press";
import { parseBlock, type Block } from "@/features/blocks/block";
import { BLOCK_DEFINITIONS, BLOCK_TYPES, versionToStore, type BlockType } from "@/features/blocks/definitions";
import { assessStoredBlocks, resolveBlockList } from "@/features/blocks/input";
import { LINK_ANIMATIONS } from "@/features/blocks/link-options";
import { hasThumbnail, isCollectable, powerUpsOf } from "@/features/blocks/power-ups";
import { blockTitle } from "@/features/blocks/title";
import { isPublicNow, redirectFor, shownTo } from "@/features/blocks/visibility";
import { createDefaultDocument } from "@/features/profiles/document";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = Date.parse("2026-06-15T12:00:00Z");
const PAST = "2026-01-01T00:00:00.000Z";
const MEDIA = "/media/00000000-0000-4000-8000-000000000001.webp";

/** A valid config of every type, with no option set, and the version it is stored at. */
const PLAIN: Record<BlockType, [object, number]> = {
  link: [{ title: "Shop", url: "https://example.com/" }, 2],
  heading: [{ text: "Hello", size: "md", align: "inherit" }, 1],
  text: [{ markdown: "Words", align: "inherit" }, 1],
  divider: [{ style: "line" }, 1],
  spacer: [{ size: "md" }, 1],
  image: [{ src: MEDIA, width: 10, height: 10, alt: "A dot", decorative: false, aspect: "auto" }, 2],
  social: [{ items: [{ platform: "github", url: "https://github.com/a" }], style: "inherit" }, 2],
  video: [{ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }, 2],
  music: [{ url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" }, 2],
  email: [{ label: "Write", email: "a@example.com" }, 2],
  phone: [{ label: "Call", phone: "+1 555 0100" }, 2],
  contact: [{ label: "Save contact", firstName: "Ana" }, 2],
  subscribe: [{ title: "Join", buttonLabel: "Go" }, 1],
  message: [{ title: "Message" }, 1],
  collection: [{ title: "Group", layout: "list" }, 1],
  product: [{ title: "Mug", url: "https://store.example.com/", photos: [{ src: MEDIA, alt: "Mug" }], onPage: true, addedAt: PAST }, 1],
  presave: [{ title: "Soon", artist: "Band", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", services: [] }, 1],
};
const NEWER: Partial<Record<BlockType, number>> = { heading: 2, text: 2, divider: 2, spacer: 2, subscribe: 2, message: 2, product: 2, collection: 3, image: 3, email: 3, phone: 3, contact: 3, video: 4, music: 4, social: 5 };

const block = (n: number, type: BlockType, over: object = {}, visible = true) => {
  const r = parseBlock({ id: ID(n), type, version: BLOCK_DEFINITIONS[type].version, visible, config: { ...PLAIN[type][0], ...over } });
  if (!r.success) throw new Error(`${type}: ${String(r.error)}`);
  return r.block;
};
const rule = (over: object = {}) => ({ on: "device", op: "is", values: "mobile", then: "hide", title: "", url: "", ...over });
const phone = { device: "mobile" };
const titled = BLOCK_TYPES.filter((t) => powerUpsOf(t, PLAIN[t][0]).rules === "title" && t !== "link");

const html = (blocks: Block[], over: Partial<Parameters<typeof ProfileView>[0]> = {}, shop = false) => {
  const doc = createDefaultDocument("Alice");
  return renderToStaticMarkup(
    createElement(ProfileView, {
      document: { ...doc, settings: { ...doc.settings, shop: { ...doc.settings.shop, published: shop, onHome: true } }, blocks } as ViewDocument,
      verified: false,
      mode: "public",
      clickTrackingProfileId: ID(50),
      handle: "alice",
      subscribeLive: true,
      now: NOW,
      ...over,
    }),
  );
};

describe("which options each block has", () => {
  const all = [...LINK_ANIMATIONS];
  const boxed = all.filter((a) => a !== "shimmer");
  it.each([
    ["link", {}, "address", all, "redirect", true, true],
    ["presave", {}, "title", all, "expand", true, true],
    ["heading", {}, "title", [], null, false, false],
    ["text", {}, "hide", [], null, false, false],
    ["text", { card: true }, "title", all, "expand", true, true],
    ["divider", {}, "hide", [], null, false, false],
    ["spacer", {}, "hide", [], null, false, false],
    ["image", {}, "hide", [], null, true, false],
    ["image", { href: "https://example.com/" }, "hide", boxed, null, true, true],
    ["image", { lock: "sensitive" }, "hide", boxed, null, true, true],
    ["social", {}, "hide", boxed, null, false, true],
    ["video", {}, "title", boxed, null, true, true],
    ["music", {}, "title", boxed, null, true, true],
    ["email", {}, "title", all, null, false, true],
    ["phone", {}, "title", all, null, false, true],
    ["contact", {}, "title", all, "expand", true, true],
    ["subscribe", {}, "title", boxed, null, false, true],
    ["message", {}, "title", all, null, false, true],
    ["collection", {}, "title", [], null, false, false],
    ["product", {}, "title", [], "expand", false, true],
    ["product", { onPage: true }, "title", boxed, "expand", false, true],
  ] as const)("%s %o", (type, config, rules, animations, priority, lock, insights) => {
    const expected = { rules, animations, priority: type === "product" && !("onPage" in config) ? null : priority, lock, insights };
    expect(powerUpsOf(type, config)).toEqual(expected);
  });

  it("keeps the same types collectable and with thumbnails", () => {
    expect(BLOCK_TYPES.filter(isCollectable).sort()).toEqual(["link", "music", "presave", "product"]);
    expect(BLOCK_TYPES.filter(hasThumbnail).sort()).toEqual(["link", "presave"]);
  });
});

describe("stored versions", () => {
  const changed = Object.keys(NEWER) as BlockType[];

  it.each(changed)("stores a %s without the new options as before", (type) => {
    const [config, version] = PLAIN[type];
    expect(versionToStore(type, block(1, type).config)).toBe(version);
    const raw = { id: ID(1), type, version, visible: true, config };
    const stored = assessStoredBlocks([raw], []);
    expect(stored.protectedCount).toBe(0);
    const sent = toBlockInput(toEditorItems([stored.draft.get(ID(1))!.block]));
    const r = resolveBlockList(sent, stored, () => ({ width: 10, height: 10 }));
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(JSON.parse(JSON.stringify(r.write[0]))).toEqual(raw);
  });

  const options = (type: BlockType) => {
    const { animations, priority } = powerUpsOf(type, PLAIN[type][0]);
    return [
      { showAt: PAST },
      { hideAt: PAST },
      { rules: [rule()] },
      ...(animations.length ? [{ animation: "pulse" }] : []),
      ...(priority === "expand" ? [{ priority: "expand" }] : []),
    ];
  };

  it.each(changed)("raises a %s's version for each new option, keeps the option, and the editor sends it back", (type) => {
    for (const extra of options(type)) {
      const made = block(1, type, extra);
      expect(made.config, JSON.stringify(extra)).toMatchObject(extra);
      expect(versionToStore(type, made.config), JSON.stringify(extra)).toBe(NEWER[type]);
      const stored = { ...made, version: NEWER[type]! };
      const [sent] = toBlockInput(toEditorItems([JSON.parse(JSON.stringify(stored))]));
      expect(sent.config, JSON.stringify(extra)).toMatchObject(extra);
      // A release from before knows one version less, so it leaves the block out and keeps the draft as it is.
      // A type that can be locked has one newer version still, stored only while it is locked.
      expect(NEWER[type]).toBe(BLOCK_DEFINITIONS[type].version - (["text", "image", "video", "music", "contact"].includes(type) ? 1 : 0));
      expect(parseBlock({ ...stored, version: BLOCK_DEFINITIONS[type].version + 1 }).success).toBe(false);
    }
  });

  it("refuses a title rule where there is no title, and a window that never opens", () => {
    const change = { rules: [rule({ then: "change", title: "New" })] };
    for (const type of ["text", "divider", "spacer", "image", "social"] as const) expect(() => block(1, type, change), type).toThrow();
    expect(() => block(1, "text", { card: true, ...change })).not.toThrow();
    for (const type of changed) expect(() => block(1, type, { showAt: NOW_AT, hideAt: PAST }), type).toThrow();
  });
});
const NOW_AT = new Date(NOW).toISOString();

describe("schedules and rules on every block", () => {
  it.each(BLOCK_TYPES)("leaves a %s out before its window opens and after it closes", (type) => {
    for (const extra of [{ showAt: "2099-01-01T00:00:00.000Z" }, { hideAt: PAST }]) {
      const b = block(1, type, extra);
      expect(isPublicNow(b, [b], NOW)).toBe(false);
      expect(html([b], { messages: undefined })).not.toContain(`data-block-id="${ID(1)}"`);
    }
  });

  it("hides a collection's blocks with its schedule or rules", () => {
    const child = block(2, "link", { collection: ID(9), priority: "redirect" });
    for (const extra of [{ hideAt: PAST }, { rules: [rule()] }]) {
      const blocks = [block(9, "collection", extra), child];
      expect(shownTo(child, blocks, phone, NOW)).toBe(false);
      expect(html(blocks, { visitor: phone })).not.toContain("Shop");
      // The redirect agrees with the page.
      expect(redirectFor(blocks, phone, NOW)).toBeNull();
    }
    expect(redirectFor([block(9, "collection", { rules: [rule()] }), child], { device: "desktop" }, NOW)).toEqual({ id: ID(2) });
  });

  it("retitles every block with a title, for the visitors the rule fits", () => {
    for (const type of titled) {
      if (type === "presave") continue;
      const b = block(1, type, { ...(type === "text" ? { card: true } : {}), rules: [rule({ then: "change", title: "Ruled title" })] });
      const blocks = type === "collection" ? [b, block(2, "link", { collection: ID(1) })] : [b];
      const message = { profileId: ID(50), name: "Alice", intro: { button: false, welcome: "", faqs: [] }, inert: false };
      const draw = (visitor: object) => html(blocks, { visitor, share: { pageUrl: "https://bio.example/alice", profileId: ID(50) }, messages: message.intro });
      expect(draw(phone), type).toContain("Ruled title");
      expect(draw({}), type).not.toContain("Ruled title");
    }
  });

  it("hides every type from the visitors its rule fits", () => {
    for (const type of BLOCK_TYPES) {
      const b = block(1, type, { rules: [rule()] });
      expect(shownTo(b, [b], phone, NOW), type).toBe(false);
      expect(shownTo(b, [b], {}, NOW), type).toBe(true);
    }
  });

  it("keeps a product on the Shop page when its Home collection is hidden, and applies its own rules there", () => {
    const product = block(2, "product", { collection: ID(9) });
    const blocks = [block(9, "collection", { hideAt: PAST }), product];
    expect(isPublicNow(product, blocks, NOW)).toBe(true);
    expect(html(blocks, { view: "shop" }, true)).toContain("Mug");
    expect(html(blocks, {}, true)).toContain("1 product");
    expect(html(blocks, {}, true)).not.toContain("Mug</span>");

    const ruled = [block(1, "product", { rules: [rule({ then: "change", title: "Phone mug" })] }), block(3, "product", { title: "Cap", rules: [rule()] })];
    const shop = html(ruled, { view: "shop", visitor: phone }, true);
    expect(shop).toContain("Phone mug");
    expect(shop).not.toContain("Cap");
    expect(html(ruled, { visitor: phone }, true)).toContain("1 product");
    // With nothing for this visitor, Home offers no shop, and the Shop page still offers the way back.
    const none = [block(1, "product", { rules: [rule()] })];
    expect(html(none, { visitor: phone }, true)).not.toContain("/alice/shop");
    expect(html(none, { view: "shop", visitor: phone }, true)).toContain('href="/alice"');
  });

  it("counts no press on a scheduled-off block", () => {
    const doc = createDefaultDocument("Alice");
    for (const type of ["email", "phone", "video", "music", "subscribe", "message", "social", "contact"] as const) {
      const off = { ...doc, blocks: [block(1, type, { hideAt: PAST })] } as ViewDocument;
      const on = { ...doc, blocks: [block(1, type)] } as ViewDocument;
      expect(isCountablePress(on, ID(1), "share", NOW, true), type).toBe(true);
      expect(isCountablePress(off, ID(1), "share", NOW, true), type).toBe(false);
      expect(isCountablePress(off, ID(1), undefined, NOW, true), type).toBe(false);
    }
  });
});

describe("animation", () => {
  it("wraps only a block that can be animated, and ignores it elsewhere", () => {
    const moving = (type: BlockType, over: object = {}) => html([block(1, type, { animation: "wiggle", ...over })]).includes('data-motion="wiggle"');
    for (const type of ["email", "phone", "contact", "social", "video", "music", "subscribe", "link"] as const) expect(moving(type), type).toBe(true);
    expect(moving("text", { card: true })).toBe(true);
    expect(moving("text")).toBe(false);
    expect(moving("image")).toBe(false);
    expect(moving("image", { href: "https://example.com/" })).toBe(true);
    expect(html([block(1, "social", { animation: "shimmer" })])).not.toContain("data-motion");
  });

  it("is cleared on a copy, with the priority, whatever the type", () => {
    for (const type of ["contact", "video"] as const) {
      const item = createItem(type);
      item.values = { ...item.values, animation: "pulse", ...(type === "contact" ? { priority: "expand" } : {}) };
      const copy = duplicateItem(item);
      expect(copy.values.animation).toBe("none");
      expect(copy.values.priority ?? "none").toBe("none");
      expect("priority" in copy.values).toBe(type === "contact");
    }
  });

  it("keeps an untouched new block free of the new options", () => {
    for (const type of ["email", "heading"] as const) {
      const item = createItem(type);
      item.values = { ...item.values, label: "Write", email: "a@example.com", text: "Hi" };
      if (type === "email") delete item.values.text;
      else {
        delete item.values.label;
        delete item.values.email;
      }
      const [made] = toViewBlocks([item]);
      expect(versionToStore(type, made.config)).toBe(PLAIN[type][1]);
    }
  });
});

describe("a link turned into a player", () => {
  const link = () => {
    const item = createItem("link");
    item.values = { ...item.values, showAt: PAST, animation: "pulse" };
    item.rules = [rule(), rule({ then: "change", title: "Listen", url: "https://example.com/other" }), rule({ then: "change", url: "https://example.com/only" })] as never;
    return item;
  };

  it("keeps its schedule, animation and rules, without their other addresses", () => {
    expect(playerOptions(link())).toEqual({ visible: true, values: { showAt: PAST, hideAt: "", animation: "pulse" }, rules: [rule(), rule({ then: "change", title: "Listen" })] });
  });

  it("drops a shimmer, which a player can't show", () => {
    const item = link();
    item.values = { ...item.values, animation: "shimmer" };
    expect(playerOptions(item).values.animation).toBe("none");
  });

  it("is hidden when it leaves a collection that not everyone gets", () => {
    const group = createItem("collection");
    expect(playerOptions(link(), group).visible).toBe(true);
    for (const over of [{ visible: false }, { values: { ...group.values, hideAt: PAST } }, { rules: [rule()] as never }]) {
      expect(playerOptions(link(), { ...group, ...over }).visible, JSON.stringify(over)).toBe(false);
    }
  });
});

describe("turning an option on and off again", () => {
  it.each(BLOCK_TYPES)("leaves nothing to save on a %s", (type) => {
    const [item] = toEditorItems([block(1, type)]);
    const off = { ...item, values: { ...item.values, animation: "none", priority: "none", showAt: "", hideAt: "" } };
    expect(serializeItems([off])).toBe(serializeItems([item]));
  });

  it("keeps saving possible when a variant no longer offers the option", () => {
    const options = { animation: "pulse", priority: "expand" };
    const cases = [
      ["text", { card: true }, { card: "false" }],
      ["image", { href: "https://example.com/" }, { href: "" }],
      ["product", { onPage: true }, { onPage: "false" }],
    ] as const;
    for (const [type, config, change] of cases) {
      const [item] = toEditorItems([block(1, type, config)]);
      const values = { ...item.values, ...(type === "image" ? { animation: "pulse" } : options), ...change };
      expect(validateItem({ ...item, values }).ok, type).toBe(true);
    }
  });
});

describe("what the owner's numbers call a block", () => {
  it.each(BLOCK_TYPES)("has a name for a %s", (type) => {
    expect(blockTitle(block(1, type), NOW)).toEqual(expect.stringMatching(/\S/));
  });
});

describe("opening a text card", () => {
  it("is counted, and a plain text block has nothing to count", () => {
    const doc = (card: boolean) => ({ ...createDefaultDocument("Alice"), blocks: [block(1, "text", card ? { card } : {})] }) as ViewDocument;
    expect(isCountablePress(doc(true), ID(1), undefined, NOW, true)).toBe(true);
    expect(isCountablePress(doc(true), ID(1), "share", NOW, true)).toBe(true);
    expect(isCountablePress(doc(false), ID(1), undefined, NOW, true)).toBe(false);
    expect(isCountablePress(doc(false), ID(1), "share", NOW, true)).toBe(false);
  });
});
