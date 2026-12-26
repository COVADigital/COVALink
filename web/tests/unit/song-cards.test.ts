import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { createItem, itemConfig, toEditorItems, validateItem } from "@/components/editor/block-items";
import { ProfileView } from "@/components/profile/profile-view";
import { ServiceLogo } from "@/components/profile/service-logo";
import { parseBlock, type Block } from "@/features/blocks/block";
import { versionToStore } from "@/features/blocks/definitions";
import { PRESAVE_SERVICES } from "@/features/blocks/presave-services";
import { serviceKey, serviceName } from "@/features/blocks/presave";
import { assessStoredBlocks, resolveBlockList } from "@/features/blocks/input";
import { isPublicNow } from "@/features/blocks/visibility";
import { addressesToLookUp, applyCovers, autoCoverUrls, shownCover } from "@/features/media/cover-fields";
import { createDefaultDocument } from "@/features/profiles/document";
import { stripCopies } from "../../scripts/deezer-covers-core.mjs";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SPOTIFY = "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC";
const DEEZER = "https://www.deezer.com/track/3135556";
const COPY = "/media/00000000-0000-4000-9000-000000000002.webp";
const OWN = "/media/00000000-0000-4000-9000-000000000001.webp";

const music = (config: object, n = 1) => ({ id: ID(n), type: "music", visible: true, config: { url: SPOTIFY, ...config } });
const stored = (raw: object, version: number) => parseBlock({ ...raw, version });
const list = (...blocks: object[]) => resolveBlockList(blocks, assessStoredBlocks([], []));
const render = (blocks: Block[], mode: "public" | "preview" = "public") =>
  renderToStaticMarkup(createElement(ProfileView, { document: { ...createDefaultDocument("Ana"), blocks }, verified: false, mode, now: Date.now() }));
const blocksOf = (...raw: object[]) => {
  const r = list(...raw);
  if (!r.ok) throw new Error(JSON.stringify(r.errors));
  return r.blocks;
};

describe("song card fields", () => {
  it("leaves a block without them at its old version, and stores the new ones at the newer one", () => {
    expect(list(music({ title: "Old" }))).toMatchObject({ ok: true, write: [{ version: 2 }] });
    for (const extra of [{ line: "Single \u2022 2026" }, { isNew: true }, { layout: "compact" }, { collection: ID(9) }]) {
      expect(list(music(extra)), JSON.stringify(extra)).toMatchObject({ ok: true, write: [{ version: 3, config: extra }] });
    }
    // Switched off and left blank, nothing is added.
    expect(list(music({ isNew: false, line: "  ", layout: "", collection: "" }))).toMatchObject({ ok: true, write: [{ version: 2 }] });
    expect(versionToStore("collection", { layout: "list" })).toBe(1);
    expect(versionToStore("collection", { layout: "list", size: "expanded" })).toBe(2);
    expect(list({ id: ID(2), type: "collection", visible: true, config: { layout: "list", size: "compact" } })).toMatchObject({ ok: true, write: [{ version: 1 }] });
    expect(stored(music({}), 2)).toMatchObject({ success: true });
    expect(stored(music({ layout: "expanded" }), 6)).toMatchObject({ success: false });
  });

  it("refuses values the server does not accept, and a video in a collection", () => {
    for (const bad of [{ line: "a".repeat(61) }, { line: "a\nb" }, { isNew: "yes" }, { layout: "huge" }, { collection: "x" }]) {
      expect(list(music(bad)).ok, JSON.stringify(bad)).toBe(false);
    }
    expect(list({ id: ID(1), type: "video", visible: true, config: { url: "https://vimeo.com/76979871", collection: ID(9) } }).ok).toBe(false);
  });

  it("starts a new song compact and keeps an older one expanded through an edit", () => {
    const fresh = createItem("music");
    expect(fresh.values.layout).toBe("compact");
    fresh.values.url = SPOTIFY;
    expect(validateItem(fresh)).toMatchObject({ ok: true, block: { config: { layout: "compact" } } });
    const [old] = toEditorItems([{ id: ID(1), type: "music", visible: true, config: { url: SPOTIFY } }]);
    expect(itemConfig(old)).toMatchObject({ layout: "", isNew: false });
    const saved = list(music(itemConfig(old)));
    expect(saved).toMatchObject({ ok: true, write: [{ version: 2 }] });
    expect(render(blocksOf(music({})))).toContain('data-size="expanded"');
    expect(render(blocksOf(music({ layout: "compact" })))).toContain('data-size="compact"');
  });

  it("draws a song by its collection's layout, not its own choice", () => {
    const inCollection = (layout: string, size?: string) =>
      render(blocksOf({ id: ID(9), type: "collection", visible: true, config: { layout, ...(size ? { size } : {}) } }, music({ layout: "expanded", collection: ID(9) })));
    expect(inCollection("list")).toContain('data-size="compact"');
    expect(inCollection("list", "expanded")).toContain('data-size="expanded"');
    expect(inCollection("grid")).toContain('data-size="tile"');
    expect(inCollection("showcase")).toContain('data-size="tile"');
    expect(inCollection("carousel")).toContain('data-size="expanded"');
  });

  it("shows the typed line and the NEW tag, and names the service for screen readers", () => {
    const html = render(blocksOf(music({ layout: "compact", title: "Song", line: "Single \u2022 2026", isNew: true })));
    expect(html).toContain("Single \u2022 2026");
    expect(html).toContain('<span class="pp-embed-new">New</span>');
    expect(html).toContain('<span class="pp-embed-provider sr-only">Spotify</span>');
    expect(html).toContain('data-service="spotify"');
  });

  it("takes a song off the page with its hidden collection", () => {
    const [collection, song] = blocksOf({ id: ID(9), type: "collection", visible: false, config: { layout: "list" } }, music({ collection: ID(9) }));
    expect(isPublicNow(song, [collection, song], Date.now())).toBe(false);
  });
});

describe("Deezer covers", () => {
  const block = (config: object) => ({ id: ID(1), type: "music", visible: true, config: { url: DEEZER, ...config } });

  it("is never looked up, and a copy stored earlier is dropped on save", () => {
    expect(addressesToLookUp([block({})], new Map())).toEqual([]);
    const before = { blocks: [block({ coverAuto: COPY, coverFor: DEEZER })] };
    const [saved] = applyCovers([block({ cover: OWN })], [before], new Map()) as { config: object }[];
    expect(saved.config).toEqual({ url: DEEZER, cover: OWN });
    // The save's sweep still learns of the old copy, to delete it.
    expect([...autoCoverUrls(before)]).toEqual([COPY]);
  });

  it("never shows a stored copy, on drafts and published pages alike, but shows the owner's choice", () => {
    expect(shownCover({ url: DEEZER, coverAuto: COPY, coverFor: DEEZER })).toBeUndefined();
    // The address was changed in the editor and not yet saved: the copy is still Deezer's.
    expect(shownCover({ url: SPOTIFY, coverAuto: COPY, coverFor: DEEZER })).toBeUndefined();
    expect(shownCover({ url: DEEZER, cover: OWN, coverAuto: COPY })).toBe(OWN);
    const raw = stored(block({ coverAuto: COPY, coverFor: DEEZER }), 2);
    if (!raw.success) throw new Error("unreadable");
    for (const mode of ["public", "preview"] as const) expect(render([raw.block], mode)).not.toContain(COPY);
  });

  it("is stripped from every part of a stored document, leaving other covers alone", () => {
    const other = music({ coverAuto: COPY, coverFor: SPOTIFY }, 2);
    const doc = { blocks: [block({ cover: OWN, coverAuto: COPY, coverFor: DEEZER }), other], incomplete: { blocks: [block({ coverAuto: COPY, coverFor: DEEZER })] } };
    expect(stripCopies(doc)).toBe(2);
    expect(doc.blocks[0].config).toEqual({ url: DEEZER, cover: OWN });
    expect(doc.blocks[1]).toEqual(other);
    expect(stripCopies(doc)).toBe(0);
    expect(stripCopies(null)).toBe(0);
  });
});

describe("service marks", () => {
  it("draws a mark for every pre-save service, and the letter only for Other", () => {
    for (const s of PRESAVE_SERVICES) {
      const html = renderToStaticMarkup(createElement(ServiceLogo, { service: s.id, name: s.name }));
      expect(html.includes("<svg"), s.id).toBe(s.id !== "other");
      expect(html).toContain('aria-hidden="true"');
    }
    // A faint official color stays: the service is named beside the mark.
    expect(renderToStaticMarkup(createElement(ServiceLogo, { service: "walmart", name: "Walmart" }))).toContain("#ffc220");
  });
});

describe("pre-save services no longer listed", () => {
  const gone = ["qobuz", "anghami", "boomplay", "jiosaavn"];
  const config = (services: object[]) => ({ title: "Soon", artist: "The Paper Kites Club", releaseAt: "2099-01-01T12:00:00.000Z", releaseZone: "UTC", services });
  const rows = gone.map((service) => ({ service, url: `https://example.com/${service}`, label: "Stream" }));

  it("reads stored rows as Other with their names, keeping each address, label and click key", () => {
    const raw = { id: ID(1), type: "presave", version: 1, visible: true, config: config(rows) };
    const parsed = parseBlock(raw);
    if (!parsed.success || parsed.block.type !== "presave") throw new Error("unreadable");
    const services = parsed.block.config.services;
    expect(services.map((s) => [s.service, serviceName(s), s.url, s.label])).toEqual(gone.map((id) => ["other", { qobuz: "Qobuz", anghami: "Anghami", boomplay: "Boomplay", jiosaavn: "JioSaavn" }[id], `https://example.com/${id}`, "Stream"]));
    expect(services.map(serviceKey)).toEqual(gone);
    // Saved again in the new form, it reads the same, and the editor protects nothing.
    expect(parseBlock({ ...raw, config: config(services) })).toEqual(parsed);
    expect(assessStoredBlocks([raw], [])).toMatchObject({ unreadable: 0, lossy: 0, protectedCount: 0 });
    const [item] = toEditorItems([parsed.block]);
    expect(validateItem(item)).toMatchObject({ ok: true });
  });

  it("is no longer offered", () => {
    expect(PRESAVE_SERVICES.map((s) => s.id).filter((id) => gone.includes(id))).toEqual([]);
    expect(PRESAVE_SERVICES).toHaveLength(16);
  });
});

describe("Show title", () => {
  const VIMEO = "https://vimeo.com/76979871";
  const video = (config: object) => ({ id: ID(2), type: "video", visible: true, config: { url: VIMEO, ...config } });

  it("is stored only when switched off, at the newer version", () => {
    expect(list(video({ showTitle: true }), music({ showTitle: true }))).toMatchObject({ ok: true, write: [{ version: 2 }, { version: 2 }] });
    expect(list(video({ showTitle: false }), music({ showTitle: false }))).toMatchObject({ ok: true, write: [{ version: 3, config: { showTitle: false } }, { version: 3, config: { showTitle: false } }] });
    expect(list(video({ showTitle: "no" })).ok).toBe(false);
  });

  it("is on for a stored block without it, and off survives the editor", () => {
    for (const type of ["video", "music"] as const) {
      const url = type === "video" ? VIMEO : SPOTIFY;
      const [on, off] = toEditorItems([
        { id: ID(1), type, visible: true, config: { url } },
        { id: ID(2), type, visible: true, config: { url, showTitle: false } },
      ] as never);
      expect(itemConfig(on)).not.toHaveProperty("showTitle");
      expect(itemConfig(off)).toMatchObject({ showTitle: false });
    }
  });

  it("when off, keeps the title as hidden text and as the card's name", () => {
    for (const block of [video({ title: "Rehearsal", showTitle: false }), music({ title: "Rehearsal", showTitle: false })]) {
      const html = render(blocksOf(block));
      expect(html).toContain('<span class="pp-embed-title sr-only" dir="auto">Rehearsal</span>');
      expect(html).toContain('aria-label="Rehearsal"');
    }
    expect(render(blocksOf(music({ title: "Rehearsal" })))).toContain('<span class="pp-embed-title" dir="auto">Rehearsal</span>');
  });
});
