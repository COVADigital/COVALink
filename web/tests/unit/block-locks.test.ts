import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { BLOCK_EDITORS } from "@/components/editor/block-editors";
import { LockLink } from "@/components/editor/content/power-ups";
import { createItem, itemLabel, playerOptions, toBlockInput, toEditorItems, validateItem } from "@/components/editor/block-items";
import { ProfileView, type ViewDocument } from "@/components/profile/profile-view";
import { offerPass, takePass } from "@/components/profile/unlock-return";
import { isLocalPath } from "@/features/audience/consent";
import { collectsSubscribers } from "@/features/audience/tools";
import { parseBlock, type Block } from "@/features/blocks/block";
import { BLOCK_DEFINITIONS, versionToStore, type BlockType } from "@/features/blocks/definitions";
import { assessStoredBlocks, resolveBlockList } from "@/features/blocks/input";
import { createDefaultDocument } from "@/features/profiles/document";

// The editor imports server actions, which open the database as they load.
vi.mock("@/lib/auth/server", () => ({ auth: {} }));
vi.mock("@/db", () => ({ db: {} }));

/** Locks on videos, songs, pictures, text cards and contact cards: what is stored, and what the page holds before unlocking. */

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const MEDIA = "/media/00000000-0000-4000-8000-0000000000aa.webp";
const COVER = "/media/00000000-0000-4000-8000-0000000000bb.webp";
const LOCK = { lock: "password", lockSecret: "MARKsecret99", lockNote: "Ask me at the show" };

type Lockable = "video" | "music" | "image" | "text" | "contact";
/** Each type's content, every field marked, and the versions an earlier release reads. */
const CONTENT: Record<Lockable, { config: object; markers: string[]; before: number; locked: number; face: string }> = {
  video: {
    config: { url: "https://www.youtube.com/watch?v=MARKvideo01", cover: COVER },
    markers: ["MARKvideo01", COVER, "YouTube"],
    before: 4,
    locked: 5,
    face: "Locked video",
  },
  music: {
    config: { url: "https://open.spotify.com/track/MARKsong000000000000AA", cover: COVER, line: "MARKline", isNew: true, layout: "expanded" },
    markers: ["MARKsong", COVER, "Spotify", "MARKline", "pp-embed-new", "expanded"],
    before: 4,
    locked: 5,
    face: "Locked song",
  },
  image: {
    config: { src: MEDIA, width: 1234, height: 987, alt: "MARKalt", decorative: false, caption: "MARKcaption", href: "https://markhref.example.com/", aspect: "portrait" },
    markers: [MEDIA, "1234", "987", "MARKalt", "MARKcaption", "markhref", "portrait"],
    before: 3,
    locked: 4,
    face: "Locked picture",
  },
  text: {
    config: { markdown: "MARKmarkdown [x](https://marklink.example.com/)", card: true },
    markers: ["MARKmarkdown", "marklink"],
    before: 2,
    locked: 3,
    face: "Locked text",
  },
  contact: {
    config: { label: "My details", firstName: "MARKfirst", lastName: "MARKlast", organization: "MARKorg", jobTitle: "MARKjob", email: "markmail@example.com", phone: "+1 555 867 5309", website: "https://marksite.example.com/", note: "MARKnote" },
    markers: ["MARKfirst", "MARKlast", "MARKorg", "MARKjob", "markmail", "867", "marksite", "MARKnote"],
    before: 3,
    locked: 4,
    face: "My details",
  },
};
const TYPES = Object.keys(CONTENT) as Lockable[];

const parse = (type: BlockType, config: object, n = 1, version: number = BLOCK_DEFINITIONS[type].version) => parseBlock({ id: ID(n), type, version, visible: true, config });
const block = (type: Lockable, over: object = LOCK, n = 1): Block => {
  const r = parse(type, { ...CONTENT[type].config, ...over }, n);
  if (!r.success) throw new Error(`${type}: ${String(r.error)}`);
  return r.block;
};
const html = (blocks: Block[], mode: "public" | "preview" = "public") => {
  const doc = createDefaultDocument("Alice");
  return renderToStaticMarkup(
    createElement(ProfileView, {
      document: { ...doc, blocks } as ViewDocument,
      verified: false,
      mode,
      clickTrackingProfileId: mode === "public" ? ID(50) : undefined,
      share: { pageUrl: "https://bio.example/alice", profileId: ID(50) },
      handle: "alice",
      now: Date.now(),
    }),
  );
};

describe("a locked block's stored version", () => {
  it.each(TYPES)("is one above what an earlier release of a %s reads, only while it is locked", (type) => {
    const { before, locked, config } = CONTENT[type];
    for (const lock of [LOCK, { lock: "code", lockSecret: "246810" }, { lock: "birthdate", lockAge: "18" }, { lock: "sensitive" }]) {
      expect(versionToStore(type, block(type, lock).config)).toBe(locked);
    }
    expect(versionToStore(type, block(type, {}).config)).toBeLessThanOrEqual(before);
    // The release before this one knows versions up to `before`, so it leaves every locked block out.
    expect(locked).toBe(before + 1);
    expect(BLOCK_DEFINITIONS[type].version).toBe(locked);
    expect(parse(type, { ...config, ...LOCK }, 1, locked + 1).success).toBe(false);
  });

  it("refuses a lock on plain text, a lock with a pop-up that opens by itself, and an incomplete lock", () => {
    expect(parse("text", { markdown: "Words", ...LOCK }).success).toBe(false);
    expect(parse("text", { markdown: "Words", card: false, lock: "sensitive" }).success).toBe(false);
    for (const type of ["text", "contact"] as const) expect(parse(type, { ...CONTENT[type].config, lock: "sensitive", priority: "expand" }).success).toBe(false);
    for (const type of TYPES) for (const bad of [{ lock: "code", lockSecret: "12" }, { lock: "password", lockSecret: "short" }, { lock: "birthdate" }]) expect(parse(type, { ...CONTENT[type].config, ...bad }).success, `${type} ${bad.lock}`).toBe(false);
  });
});

describe("the editor", () => {
  it.each(TYPES)("keeps a %s's lock through a save", (type) => {
    const raw = { id: ID(1), type, version: CONTENT[type].locked, visible: true, config: block(type).config };
    const stored = assessStoredBlocks([JSON.parse(JSON.stringify(raw))], []);
    expect(stored.protectedCount).toBe(0);
    const [item] = toEditorItems([stored.draft.get(ID(1))!.block]);
    expect(validateItem(item).ok).toBe(true);
    const r = resolveBlockList(toBlockInput([item]), stored, () => ({ width: 1234, height: 987 }));
    if (!r.ok) throw new Error(JSON.stringify(r.errors));
    expect(r.write[0]).toMatchObject({ version: CONTENT[type].locked, config: LOCK });
  });

  it("adds nothing to a new block whose lock was turned off again", () => {
    for (const type of TYPES) {
      const [item] = toEditorItems([block(type, {})]);
      const off = { ...item, values: { ...item.values, lock: "none", lockSecret: "", lockAge: "", lockNote: "" } };
      expect(toBlockInput([off])).toEqual(toBlockInput([item]));
    }
  });

  it("carries a link's lock into the player made from it", () => {
    const link = createItem("link");
    link.values = { ...link.values, ...LOCK };
    expect(playerOptions(link).values).toMatchObject(LOCK);
  });

  it("names an untitled player as its public card does", () => {
    for (const [type, name] of [["video", "YouTube video"], ["music", "Spotify player"]] as const) expect(itemLabel(toEditorItems([block(type, {})])[0])).toBe(name);
  });
});

describe("the lock's editor notes", () => {
  const nothing = () => {};
  const list = { update: nothing, touch: nothing } as never;

  it.each([["none", true, false], ["sensitive", false, false], ["sensitive", true, true]] as const)("warns about the business card only when it applies (lock %s, card saves %s)", (lock, cardSaves, warned) => {
    const item = createItem("contact");
    item.values = { ...item.values, lock };
    const page = renderToStaticMarkup(createElement(LockLink, { item, list, errors: {}, countryKnown: true, cardSaves }));
    expect(page.includes("Your business card still offers contact details.")).toBe(warned);
  });

  it.each([["sensitive", true], ["none", false]] as const)("disables Show as card while locked (lock %s)", (lock, disabled) => {
    const item = createItem("text");
    item.values = { ...item.values, card: "true", lock };
    const page = renderToStaticMarkup(createElement(BLOCK_EDITORS.text, { item, errors: {}, onChange: nothing, onBlur: nothing } as never));
    expect(page.includes("Remove the lock first.")).toBe(disabled);
    const toggle = /<[^>]*role="switch"[^>]*>/.exec(page)![0];
    expect(toggle.includes(' disabled=""')).toBe(disabled);
  });
});

describe("the page before unlocking", () => {
  const all = TYPES.map((type, i) => block(type, LOCK, i + 1));

  it.each(["public", "preview"] as const)("holds only each block's face (%s)", (mode) => {
    const page = html(all, mode);
    for (const type of TYPES) {
      expect(page).toContain(CONTENT[type].face);
      for (const marker of CONTENT[type].markers) expect(page, `${type} ${marker}`).not.toContain(marker);
    }
    expect(page).not.toContain("MARKsecret");
  });

  it.each(["list", "grid", "carousel", "showcase"])("holds only a song's face in a %s collection", (layout) => {
    const group = parse("collection", { title: "Songs", layout }, 9);
    if (!group.success) throw new Error("collection");
    const page = html([group.block, block("music", { ...LOCK, collection: ID(9) })]);
    expect(page).toContain("Locked song");
    for (const marker of CONTENT.music.markers) expect(page, marker).not.toContain(marker);
  });
});

describe("the email and name lock", () => {
  const link = (extra: object) => parse("link", { url: "https://example.com/", title: "T", lock: "email", ...extra }, 1);

  it("stores whether a name is asked for, only when it isn't required", () => {
    const stored = (lockName: string) => (link({ lockName }) as { block: Block }).block.config as { lockName?: string };
    expect(stored("")).not.toHaveProperty("lockName", "");
    expect(stored("").lockName).toBeUndefined();
    expect(stored("optional").lockName).toBe("optional");
  });

  it("refuses a rule that hides the block from everyone except one site", () => {
    const rule = { on: "platform", op: "is_not", values: "instagram", then: "hide", title: "", url: "" };
    expect(link({ rules: [rule] }).success).toBe(false);
    expect(link({ rules: [{ ...rule, op: "is" }] }).success).toBe(true);
    expect(link({ lock: "sensitive", rules: [rule] }).success).toBe(true);
  });

  it("counts as collecting subscribers", () => {
    const block = { type: "video", visible: true, config: { lock: "email" } };
    expect(collectsSubscribers({ blocks: [block], subscribeButton: false })).toBe(true);
    expect(collectsSubscribers({ blocks: [{ ...block, visible: false }], subscribeButton: false })).toBe(false);
  });

  it("follows only a path on this site after confirming", () => {
    for (const path of ["/alice", "/alice?unlock=1#unlock=a.1.b"]) expect(isLocalPath(path), path).toBe(true);
    for (const path of ["//evil.example", "/\\evil.example", "https://evil.example", "/a\\b", "/\t/evil.example", "alice", "", undefined]) expect(isLocalPath(path), String(path)).toBe(false);
  });

  it("hands the pass from the address out once, and only to its own block", () => {
    offerPass(ID(1), "pass");
    expect(takePass(ID(2))).toBeNull();
    expect(takePass(ID(1))).toBe("pass");
    expect(takePass(ID(1))).toBeNull();
  });
});
