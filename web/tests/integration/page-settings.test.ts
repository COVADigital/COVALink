import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * The About text, the share picture and what a page is about, through every kind of save against the real database;
 * and which pages a sitemap lists.
 */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { setUserBanned } from "@/features/admin/users";
import type { MediaKind } from "@/features/media/constants";
import { processImage } from "@/features/media/pipeline";
import * as media from "@/features/media/service";
import * as svc from "@/features/profiles/service";
import { findSitemapPaths } from "@/features/profiles/sitemap";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { AppError } from "@/lib/errors";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";
import { TEST_SETUP_TOKEN } from "../support/test-env";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HEADER = { header: { displayName: "Ann", bio: "" }, seo: { noindex: false } };
const LINK = { id: ID(1), type: "link", visible: true, config: { title: "Link", url: "https://example.com/" } };
/** Saved as an unfinished draft: the link has no address. */
const UNFINISHED = [{ ...LINK, config: { title: "Link", url: "" } }];

let superId = "";
let ann = "";
let bob = "";
let id = "";
const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const revision = async (pid = id) => ((await testSql()`select draft_revision as r from profiles where id = ${pid}`)[0] as { r: number }).r;
const save = async (patch: object) => svc.saveDraft(ann, id, { expectedRevision: await revision(), patch: { ...HEADER, ...patch } });
const publish = async (patch?: object, pid = id) => svc.publishProfile(ann, pid, { expectedRevision: await revision(pid), ...(patch ? { patch: { ...HEADER, ...patch } } : {}) });
const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => {
      if (e instanceof AppError) return e;
      throw e;
    },
  );
type Settings = { about?: string; shareImage?: string; subject?: string; aboutAccount: boolean };
type Row = { draft: { settings: Settings; incomplete?: { about?: string; shareImage?: string | null; subject?: string } }; published: { settings: Settings } | null };
const row = async () => (await testSql()`select draft, published from profiles where id = ${id}`)[0] as unknown as Row;

async function asset(owner: string, kind: MediaKind = "background") {
  const dir = await mkdtemp(path.join(tmpdir(), "covalink-page-settings-"));
  try {
    await writeFile(path.join(dir, "in.png"), await img.png(kind === "avatar" ? 300 : 1200, kind === "avatar" ? 300 : 630, "#335577"));
    return (await media.storeAsset(owner, kind, await processImage(path.join(dir, "in.png"), kind), "in.png")).asset;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

beforeEach(async () => {
  await resetDatabase();
  ({ userId: superId } = await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" }));
  for (const email of ["ann@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [ann, bob] = await Promise.all(["ann@example.com", "bob@example.com"].map(idOf));
  id = (await svc.createProfile(ann, { handle: "ann", label: "ann", displayName: "Ann" })).id;
});

describe("saving the page settings", () => {
  it("saves, publishes, keeps what a later save doesn't mention, and discards back to the published values", async () => {
    const { url } = await asset(ann);
    await publish({ about: "  Hello\nthere  ", shareImage: url, subject: "business" });
    expect((await row()).published?.settings).toMatchObject({ about: "Hello\nthere", shareImage: url, subject: "business" });
    await publish({});
    expect((await row()).published?.settings).toMatchObject({ about: "Hello\nthere", shareImage: url, subject: "business" });
    await save({ about: "", shareImage: null, subject: "person" });
    const { draft } = await row();
    expect(draft.settings.subject).toBe("person");
    expect(draft.settings).not.toHaveProperty("about");
    expect(draft.settings).not.toHaveProperty("shareImage");
    await svc.revertDraft(ann, id, { expectedRevision: await revision() });
    expect((await row()).draft.settings).toMatchObject({ about: "Hello\nthere", shareImage: url, subject: "business" });
  });

  it("keeps them with an unfinished draft, and a removed picture stays removed until and after publishing", async () => {
    const { url } = await asset(ann);
    await publish({ about: "Old", shareImage: url });
    await save({ blocks: UNFINISHED, shareImage: null, about: "New", subject: "business" });
    // A later save that doesn't mention them.
    await save({ blocks: UNFINISHED });
    const kept = await row();
    expect(kept.draft.incomplete).toMatchObject({ shareImage: null, about: "New", subject: "business" });
    expect(kept.published?.settings).toMatchObject({ about: "Old", shareImage: url, subject: "person" });
    await publish({ blocks: [LINK] });
    const { settings } = (await row()).published!;
    expect(settings).toMatchObject({ about: "New", subject: "business" });
    expect(settings).not.toHaveProperty("shareImage");
  });

  it("keeps an About text that is too long as an unfinished draft, and doesn't publish it", async () => {
    const about = "word ".repeat(61).trim();
    const r = await save({ about });
    expect(r.needsAttention?.fieldErrors?.about?.[0]).toContain("60 words");
    expect((await row()).draft.incomplete?.about).toBe(about);
    expect((await failure(publish({ about })))?.code).toBe("VALIDATION");
    expect((await row()).published).toBeNull();
  });
});

describe("the share picture", () => {
  it("refuses another owner's, a missing and a profile-picture upload, on the field, and an outside address outright", async () => {
    for (const { url } of [await asset(bob), { url: "/media/7c9e6679-7425-40de-944b-e07fc1f90ae7.webp" }, await asset(ann, "avatar")]) {
      expect((await failure(save({ shareImage: url })))?.fieldErrors, url).toHaveProperty("shareImage");
      expect((await failure(save({ shareImage: url, blocks: UNFINISHED })))?.fieldErrors, url).toHaveProperty("shareImage");
      expect((await failure(publish({ shareImage: url })))?.fieldErrors, url).toHaveProperty("shareImage");
    }
    expect((await failure(save({ shareImage: "https://elsewhere.example/a.png" })))?.code).toBe("VALIDATION");
    expect(JSON.stringify(await row())).not.toMatch(/shareImage/);
  });

  it("can't be deleted while a draft, an unfinished draft or the public page uses it; an address typed into the About text doesn't count", async () => {
    const picture = await asset(ann);
    const refused = async () => expect((await failure(media.deleteMedia(ann, picture.id)))?.code).toBe("VALIDATION");
    await save({ shareImage: picture.url, blocks: UNFINISHED });
    await refused();
    await publish({ shareImage: picture.url, blocks: [LINK] });
    await save({ shareImage: null });
    await refused();
    await publish({ about: picture.url });
    await save({ about: `${picture.url} `, blocks: UNFINISHED });
    await expect(media.deleteMedia(ann, picture.id)).resolves.toEqual({ id: picture.id });
  });
});

describe("the sitemap", () => {
  const page = async (handle: string, patch: object | null, owner = ann) => {
    const pid = (await svc.createProfile(owner, { handle, label: handle, displayName: handle })).id;
    if (patch) await svc.publishProfile(owner, pid, { expectedRevision: 0, patch: { ...HEADER, ...patch } });
    return pid;
  };
  const set = (pid: string, at: string, value: unknown) => testSql()`update profiles set published = jsonb_set(published, ${at}::text[], ${testSql().json(value as never)}) where id = ${pid}`;
  const link = (n: number, config: object, over: object = {}) => ({ ...LINK, id: ID(n), ...over, config: { ...LINK.config, ...config } });

  beforeEach(async () => {
    await testSql()`insert into system_settings (key, value) values ('profiles.maxPerUser', '50'::jsonb)`;
  });

  it("lists public pages in order, without unpublished, hidden, redirecting and banned owners' pages", async () => {
    await page("zed", { blocks: [link(1, { priority: "redirect" }, { visible: false })] });
    await page("amy", { blocks: [link(1, {})] });
    await page("draft-only", null);
    await page("offline", {}).then((pid) => svc.unpublishProfile(ann, pid));
    await page("hidden", { seo: { noindex: true } });
    await page("sends-on", { blocks: [link(1, { priority: "redirect" })] });
    await page("bobs", {}, bob);
    const old = await page("old-page", {});
    await testSql()`update profiles set published = published #- '{settings,seo}' where id = ${old}`;
    expect(await findSitemapPaths(Date.now())).toEqual(["/amy", "/bobs", "/old-page", "/zed"]);
    await setUserBanned(superId, bob, true, "test");
    expect(await findSitemapPaths(Date.now())).toEqual(["/amy", "/old-page", "/zed"]);
    expect(await findSitemapPaths(Date.now(), 2)).toEqual(["/amy", "/old-page"]);
  });

  it("adds a shop only while it is open, even on a page that sends visitors on", async () => {
    const { url } = await asset(ann);
    const product = (config: object = {}) => ({ id: ID(9), type: "product", visible: true, config: { title: "Mug", url: "https://store.example.com/1", photos: [{ src: url, alt: "A mug" }], price: "$10", description: "", ...config } });
    const shop = { published: true, layout: "list", onHome: false };
    await page("open", { blocks: [product()], shop });
    await page("off", { blocks: [product()], shop: { ...shop, published: false } });
    await page("empty", { shop });
    await page("on-and-off", { blocks: [link(1, { priority: "redirect" }), product()], shop });
    const later = await page("later", { blocks: [product()], shop });
    await set(later, "{blocks,0,config,showAt}", new Date(Date.now() + 3_600_000).toISOString());
    const paths = await findSitemapPaths(Date.now());
    expect(paths).toEqual(["/empty", "/later", "/off", "/on-and-off/shop", "/open", "/open/shop"]);
    expect(await findSitemapPaths(Date.now(), 5)).toHaveLength(5);
  });
});
