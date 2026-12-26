import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { collectionOf, createItem, duplicateItem, imageSources, putBack, serializeItems, setAside, toBlockInput, toEditorItems, toViewBlocks } from "@/components/editor/block-items";
import { ProfileBlocks } from "@/components/profile/blocks";
import { LockedLink } from "@/components/profile/locked-link";
import { ShareMenu } from "@/components/profile/page-share";
import { ProfileView, type ViewDocument } from "@/components/profile/profile-view";
import { parseBlock, type Block } from "@/features/blocks/block";
import { BLOCK_INPUT_SCHEMAS } from "@/features/blocks/definitions";
import { assessStoredBlocks, resolveBlockList } from "@/features/blocks/input";
import { RULE_VALUES } from "@/features/blocks/link-options";
import { isPublicNow, matchingRule, platformOfHost, preferredLanguage, redirectFor } from "@/features/blocks/visibility";
import { createDefaultDocument } from "@/features/profiles/document";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NOW = Date.parse("2026-06-15T12:00:00Z");
const base = { title: "Shop", url: "https://shop.example.com/" };
const rule = (over: object = {}) => ({ on: "platform", op: "is", values: "instagram", then: "hide", title: "", url: "", ...over });
const input = (n: number, config: object, extra: object = {}, type = "link") => ({ id: ID(n), type, visible: true, config, ...extra });
const none = assessStoredBlocks([], []);

/** Blocks as the server would store them. */
const stored = (...list: object[]): Block[] => {
  const r = resolveBlockList(list, none);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.blocks;
};
const problems = (config: object) => {
  const r = BLOCK_INPUT_SCHEMAS.link.safeParse({ ...base, ...config });
  return r.success ? [] : r.error.issues.map((i) => i.path.join("."));
};

describe("link options", () => {
  it("stores a link without options exactly as before, so an older version still reads it", () => {
    const [item] = toEditorItems(stored(input(1, base)));
    const [plain] = stored(...toBlockInput([item]));
    expect(plain).toEqual({ id: ID(1), type: "link", version: 2, visible: true, config: base });
    expect(stored(input(1, { ...base, animation: "pulse" }))[0]).toMatchObject({ version: 3, config: { animation: "pulse" } });
  });

  it("stores a newer version only for a link with a rule by country, so an older release still shows the others", () => {
    const version = (...rules: object[]) => stored(input(1, { ...base, rules }))[0].version;
    expect(version(rule())).toBe(3);
    expect(version(rule(), rule({ on: "country", values: "CA" }))).toBe(4);
    const [block] = stored(input(1, { ...base, rules: [rule({ on: "country", op: "is_not", values: "CA,FR" })] }));
    expect(assessStoredBlocks([JSON.parse(JSON.stringify(block))], []).protectedCount).toBe(0);
    expect(stored(...toBlockInput(toEditorItems([block])))[0]).toEqual(block);
  });

  it("takes every country in one rule, each once", () => {
    const all = RULE_VALUES.country;
    expect(new Set(all).size).toBe(250);
    expect(all.filter((c) => !/^[A-Z]{2}$/.test(c))).toEqual([]);
    expect(problems({ rules: [rule({ on: "country", values: all.join(",") })] })).toEqual([]);
  });

  it("reads stored options back losslessly, and the editor sends the same ones", () => {
    const options = {
      icon: "globe", layout: "featured", showAt: "2026-06-01T00:00:00.000Z", hideAt: "2026-07-01T00:00:00.000Z", lock: "code", lockSecret: "123456", lockNote: "Ask me",
      collection: ID(9), rules: [rule(), rule({ on: "language", op: "is_not", values: "en,fr", then: "change", title: "Boutique", url: "https://fr.example.com/" })],
    };
    const [block] = stored(input(1, { ...base, ...options }));
    const raw = JSON.parse(JSON.stringify(block));
    expect(parseBlock(raw).success).toBe(true);
    expect(assessStoredBlocks([raw], []).protectedCount).toBe(0);
    expect(stored(...toBlockInput(toEditorItems([block])))[0]).toEqual(block);
  });

  it.each([
    ["a window that closes before it opens", { showAt: "2026-06-02T00:00:00Z", hideAt: "2026-06-01T00:00:00Z" }, "hideAt"],
    ["a short code", { lock: "code", lockSecret: "12345" }, "lockSecret"],
    ["a code with letters", { lock: "code", lockSecret: "1234ab" }, "lockSecret"],
    ["a blank password", { lock: "password", lockSecret: "          " }, "lockSecret"],
    ["a short password", { lock: "password", lockSecret: "1234567" }, "lockSecret"],
    ["an age lock without an age", { lock: "birthdate" }, "lockAge"],
    ["a lock on the link that takes every visitor", { lock: "sensitive", priority: "redirect" }, "priority"],
    ["an outside thumbnail", { thumbnail: "https://evil.example.com/x.png" }, "thumbnail"],
    ["a rule without values", { rules: [rule({ values: "" })] }, "rules.0.values"],
    ["a rule with an unknown value", { rules: [rule({ values: "instagram,nowhere" })] }, "rules.0.values"],
    ["a country that isn't one", { rules: [rule({ on: "country", values: "CA,XX" })] }, "rules.0.values"],
    ["a country code in small letters", { rules: [rule({ on: "country", values: "ca" })] }, "rules.0.values"],
    ["a rule that changes nothing", { rules: [rule({ then: "change" })] }, "rules.0.title"],
    ["a script address in a rule", { rules: [rule({ then: "change", url: "javascript:alert(1)" })] }, "rules.0.url"],
    ["too many rules", { rules: Array.from({ length: 11 }, () => rule()) }, "rules"],
    ["a collection that isn't an id", { collection: "x" }, "collection"],
  ])("refuses %s", (_name, config, field) => {
    expect(problems(config)).toContain(field);
  });

  it("archives a block out of sight and keeps it in the draft", () => {
    const [block] = stored(input(1, base, { archived: true }));
    expect(block).toMatchObject({ archived: true, visible: false });
    expect(assessStoredBlocks([JSON.parse(JSON.stringify(block))], []).protectedCount).toBe(0);
    const items = toEditorItems([block]);
    expect(items[0].archived).toBe(true);
    expect(toViewBlocks(items)).toEqual([]);
    expect(serializeItems(items)).toContain('"archived":true');
  });

  it.each([true, false])("restores an archived block as it was after saving and reloading (shown: %s)", (visible) => {
    const items = toEditorItems(stored(input(1, base, { visible }))).map(setAside);
    const saved = stored(...toBlockInput(items));
    expect(saved[0].visible).toBe(false);
    const reloaded = toEditorItems(JSON.parse(JSON.stringify(saved)));
    expect(putBack(reloaded[0])).toMatchObject({ visible, archived: undefined });
    expect(stored(...toBlockInput(reloaded.map(putBack)))[0]).toEqual(stored(input(1, base, { visible }))[0]);
  });});

describe("what is on the page now", () => {
  const shown = (config: object, others: Block[] = [], now = NOW) => {
    const [block] = stored(input(1, { ...base, ...config }));
    return isPublicNow(block, [block, ...others], now);
  };

  it("follows the schedule, opening at its start and closing at its end", () => {
    const at = new Date(NOW).toISOString();
    expect(shown({ showAt: at })).toBe(true);
    expect(shown({ showAt: at }, [], NOW - 1)).toBe(false);
    expect(shown({ hideAt: at })).toBe(false);
    expect(shown({ hideAt: at }, [], NOW - 1)).toBe(true);
  });

  it("hides a collection's links with it, and lets a link whose collection is gone stand alone", () => {
    const collection = (extra: object) => stored(input(9, { title: "Group", layout: "grid" }, extra, "collection"));
    expect(shown({ collection: ID(9) }, collection({}))).toBe(true);
    expect(shown({ collection: ID(9) }, collection({ visible: false }))).toBe(false);
    expect(shown({ collection: ID(9) })).toBe(true);
  });

  it("uses the first rule that fits; an unknown visitor matches only `is not`", () => {
    const rules = [rule({ values: "instagram,tiktok" }), rule({ on: "device", op: "is_not", values: "mobile" })] as Parameters<typeof matchingRule>[0];
    expect(matchingRule(rules, { platform: "tiktok", device: "mobile" })?.index).toBe(0);
    expect(matchingRule(rules, { device: "desktop" })?.index).toBe(1);
    expect(matchingRule(rules, { device: "mobile" })).toBeNull();
    expect(matchingRule(rules, {})?.index).toBe(1);
  });

  it("treats an unknown country like any other unknown part", () => {
    const rules = [rule({ on: "country", values: "CA,FR" }), rule({ on: "country", op: "is_not", values: "DE" })] as Parameters<typeof matchingRule>[0];
    expect(matchingRule(rules, { country: "FR" })?.index).toBe(0);
    expect(matchingRule(rules, { country: "US" })?.index).toBe(1);
    expect(matchingRule(rules, { country: "DE" })).toBeNull();
    expect(matchingRule(rules, {})?.index).toBe(1);
  });

  it("redirects to the prioritized link while it is on the page, following its rules", () => {
    const url = "https://example.com/app";
    const rules = [rule(), rule({ on: "device", values: "mobile", then: "change", url })];
    const blocks = (over: object = {}) => stored(input(1, base), input(2, { ...base, priority: "redirect", rules, ...over }));
    expect(redirectFor(blocks(), {}, NOW)).toEqual({ id: ID(2) });
    expect(redirectFor(blocks(), { device: "mobile" }, NOW)).toEqual({ id: ID(2), rule: 1 });
    expect(redirectFor(blocks(), { platform: "instagram" }, NOW)).toBeNull();
    expect(redirectFor(blocks({ hideAt: new Date(NOW).toISOString() }), {}, NOW)).toBeNull();
    expect(redirectFor(stored(input(1, base)), {}, NOW)).toBeNull();
  });

  it("recognizes platforms by host, never by a lookalike, and the preferred language", () => {
    expect(platformOfHost("l.instagram.com")).toBe("instagram");
    expect(platformOfHost("notinstagram.com")).toBeUndefined();
    expect(platformOfHost("instagram.com.evil.example")).toBeUndefined();
    expect(preferredLanguage("de;q=0.5, fr-CA, en;q=0.9")).toBe("fr");
    expect(preferredLanguage("nb-NO")).toBe("no");
    expect(preferredLanguage("*")).toBeUndefined();
    expect(preferredLanguage(null)).toBeUndefined();
  });
});

describe("rendered links", () => {
  const PROFILE = ID(50);
  const html = (blocks: Block[], over: Partial<Parameters<typeof ProfileView>[0]> = {}) =>
    renderToStaticMarkup(
      createElement(ProfileView, {
        document: { ...createDefaultDocument("Alice"), blocks } as ViewDocument,
        verified: false,
        mode: "public",
        clickTrackingProfileId: PROFILE,
        now: NOW,
        ...over,
      }),
    );

  it("never puts a locked link's address, code or other rules in the page, only what is shown with it", () => {
    const locked = { lock: "code", lockSecret: "864210", lockNote: "Ask at the desk", rules: [rule({ then: "change", url: "https://secret.example.com/vip" })] };
    for (const visitor of [undefined, { platform: "instagram" }]) {
      const out = html(stored(input(1, { title: "Members", description: "For friends", icon: "star", url: "https://secret.example.com/all", ...locked })), { visitor });
      expect(out).toContain("Members");
      expect(out).toContain("Ask at the desk");
      expect(out).toContain("For friends");
      expect(out).toContain("pp-thumb-icon");
      expect(out).not.toMatch(/secret\.example\.com|864210|\/go\//);
    }
  });

  it("applies rules only for a visitor they fit, and points at the rule, not at its address", () => {
    const blocks = stored(
      input(1, { ...base, rules: [rule({ then: "change", title: "Insta deal", url: "https://deal.example.com/" })] }),
      input(2, { title: "Not for phones", url: "https://desk.example.com/", rules: [rule({ on: "device", values: "mobile" })] }),
    );
    const insta = html(blocks, { visitor: { platform: "instagram", device: "mobile" } });
    expect(insta).toContain("Insta deal");
    expect(insta).toContain(`/go/${PROFILE}/${ID(1)}?r=0`);
    expect(insta).not.toMatch(/deal\.example\.com|Not for phones/);
    const plain = html(blocks, { visitor: {} });
    expect(plain).toContain("Shop");
    expect(plain).not.toContain("Insta deal");
    expect(plain).toContain("Not for phones");
  });

  const share = { pageUrl: "https://bio.example/alice", profileId: PROFILE };

  it("adds a share menu to links and contact buttons only where the page's address is given", () => {
    const blocks = stored(input(1, base), input(2, { label: "Email me", email: "a@example.com" }, {}, "email"), input(3, { text: "News" }, {}, "heading"));
    expect(html(blocks)).not.toMatch(/pp-link|pp-bar/);
    const out = html(blocks, { share });
    expect(out.match(/class="pp-link-share"/g)).toHaveLength(2);
    expect(out).toContain('aria-label="Share Shop"');
    // The menu is beside the link, never inside it.
    expect(out).toMatch(/<\/a><button[^>]*class="pp-link-share"/);
  });

  it("gives the share menu a link's counted address, but only a locked link's place on the page", () => {
    const items = (over: object, visitor?: object) => {
      const found: { url: string }[] = [];
      const walk = (node: unknown): void => {
        if (Array.isArray(node)) return node.forEach(walk);
        const el = node as { type?: unknown; props?: Record<string, unknown> } | null;
        if (!el?.props) return;
        if (el.type === ShareMenu) found.push(el.props.item as { url: string });
        if (typeof el.type === "function" && el.type !== ShareMenu && el.type !== LockedLink) walk((el.type as (p: unknown) => unknown)(el.props));
        walk(el.props.children);
      };
      walk(createElement(ProfileBlocks, { blocks: stored(input(1, { ...base, ...over })), ctx: { mode: "public", openLinksInNewTab: false, clickTrackingProfileId: PROFILE, share, visitor, now: NOW } }));
      return found;
    };
    expect(items({})).toEqual([expect.objectContaining({ url: `https://bio.example/go/${PROFILE}/${ID(1)}?src=share` })]);
    const change = { rules: [rule({ then: "change", title: "Insta deal", url: "https://deal.example.com/" })] };
    // A rule fits the visitor who shares, not the person they share with, so the link goes out as everyone gets it.
    expect(items(change, { platform: "instagram" })[0]).toMatchObject({ name: "Insta deal", url: `https://bio.example/go/${PROFILE}/${ID(1)}?src=share` });
    for (const lock of [{ lock: "code", lockSecret: "864210" }, { lock: "password", lockSecret: "open sesame" }, { lock: "birthdate", lockAge: "18" }, { lock: "sensitive" }]) {
      const [item] = items({ ...lock, url: "https://secret.example.com/vip" });
      expect(item.url).toBe(`https://bio.example/alice#profile-block-${ID(1)}`);
      expect(JSON.stringify(item)).not.toMatch(/secret\.example\.com|864210|open sesame|\/go\//);
    }
  });

  it("shows the Subscribe button only when it is on and sign-ups work, in the preview too", () => {
    const page = (subscribeButton: boolean, over: object) => {
      const doc = createDefaultDocument("Alice");
      return html([], { document: { ...doc, settings: { ...doc.settings, subscribeButton } } as ViewDocument, share, ...over });
    };
    const button = />Subscribe<\/button>/;
    expect(createDefaultDocument("Alice").settings.subscribeButton).toBe(false);
    expect(page(false, { subscribeLive: true })).not.toMatch(button);
    expect(page(false, { subscribeLive: true })).toContain('aria-label="Share this page"');
    expect(page(true, { subscribeLive: false })).not.toMatch(button);
    expect(page(true, { subscribeLive: true })).toMatch(button);
    expect(page(true, { mode: "preview" })).not.toMatch(button);
    expect(page(true, { mode: "preview", subscribeLive: true })).toMatch(button);
  });

  it("groups links under their collection in list order and leaves empty collections out", () => {
    const blocks = stored(
      input(1, { title: "Inside", url: "https://a.example.com", collection: ID(9) }),
      input(2, { title: "Outside", url: "https://b.example.com" }),
      input(9, { title: "Workshops", layout: "carousel" }, {}, "collection"),
      input(10, { title: "Nobody home", layout: "grid" }, {}, "collection"),
    );
    const out = html(blocks);
    expect(out.indexOf("Outside")).toBeLessThan(out.indexOf("Workshops"));
    expect(out.indexOf("Workshops")).toBeLessThan(out.indexOf("Inside"));
    expect(out).not.toContain("Nobody home");
    expect(out.match(/Inside/g)).toHaveLength(1);
  });
});

describe("collections in the editor", () => {
  it("places a link by its collection and ignores one that is gone", () => {
    const group = createItem("collection");
    const link = createItem("link");
    link.values = { ...link.values, collection: group.id };
    expect(collectionOf(link, [group, link])).toBe(group.id);
    expect(collectionOf(link, [link])).toBe("");
  });

  it("copies a link without its motion or priority, and counts thumbnails as images in use", () => {
    const link = createItem("link");
    link.values = { ...link.values, animation: "pulse", priority: "redirect", thumbnail: `/media/${"a".repeat(32)}.webp` };
    const copy = duplicateItem(link);
    expect(copy.id).not.toBe(link.id);
    expect(copy.values).toMatchObject({ animation: "none", priority: "none" });
    expect(imageSources([copy])).toEqual([link.values.thumbnail]);
  });
});
