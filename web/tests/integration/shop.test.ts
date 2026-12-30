import { spawn } from "node:child_process";
import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Products, shop settings, shop views, presses and clicks against the guarded
 * test database and a throwaway storage root.
 */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { handleViewBeacon } from "@/features/analytics/beacon";
import { handleClick, handleSocialClick } from "@/features/analytics/click";
import { recordEvent } from "@/features/analytics/ingest";
import { getBlockClicks, getInsights, getProfileAnalytics, getShopInsights } from "@/features/analytics/service";
import { kitStats } from "@/features/media-kit/stats";
import type { MediaKind } from "@/features/media/constants";
import { processImage, type ProcessedImage } from "@/features/media/pipeline";
import * as media from "@/features/media/service";
import { LocalStorage, mediaStorage } from "@/features/media/storage";
import { getLiveProfile, getPublishedDocument } from "@/features/profiles/public";
import * as svc from "@/features/profiles/service";
import { handleVcard } from "@/features/profiles/vcard-download";
import { isShopLive } from "@/features/shop/live";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { setSetting } from "@/features/settings/service";
import { AppError } from "@/lib/errors";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";
import { expectKeptUnfinished } from "../support/unfinished";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const GUESSED = "/media/7c9e6679-7425-40de-944b-e07fc1f90ae7.webp";
const HEADER = { header: { displayName: "Ivy", bio: "" }, seo: { noindex: false } };
const SHOP_ON = { published: true, layout: "list" as const, onHome: false };
const SHOP_OFF = { ...SHOP_ON, published: false };

let superId = "";
let alice = "";
let bob = "";
let profileId = "";
let bobProfileId = "";
let root = "";
let a1 = "";
let a2 = "";

const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const failure = (p: Promise<unknown>) =>
  p.then(
    () => null,
    (e: unknown) => {
      if (e instanceof AppError) return e;
      throw e;
    },
  );
const events = async () =>
  (await testSql()`select type, block_id, target from analytics_events order by id`) as unknown as { type: string; block_id: string | null; target: string | null }[];
const count = async (type?: string) =>
  Number((await (type ? testSql()`select count(*)::int as n from analytics_events where type = ${type}` : testSql()`select count(*)::int as n from analytics_events`))[0].n);

type StoredShop = { published: boolean; layout: string; onHome: boolean };
type Stored = { blocks: { id: string; config: Record<string, unknown> }[]; settings: { shop?: StoredShop } };
const row = async (id: string) =>
  (await testSql()`select draft, published, draft_revision from profiles where id = ${id}`)[0] as { draft: Stored; published: Stored | null; draft_revision: number };

const processedCache: Partial<Record<MediaKind, ProcessedImage>> = {};
async function processed(kind: MediaKind): Promise<ProcessedImage> {
  if (!processedCache[kind]) {
    const p = path.join(await mkdtemp(path.join(tmpdir(), "covalink-shop-src-")), "in.png");
    await writeFile(p, await img.png(kind === "avatar" ? 300 : 1200, kind === "avatar" ? 300 : 700, "#335577"));
    processedCache[kind] = await processImage(p, kind);
    await rm(path.dirname(p), { recursive: true, force: true });
  }
  return processedCache[kind]!;
}
const asset = async (owner: string, kind: MediaKind = "background") => (await media.storeAsset(owner, kind, await processed(kind), `${kind}.png`)).asset;

const P = (n: number, src: string, extra: Record<string, unknown> = {}, visible = true) => ({
  id: ID(n),
  type: "product",
  visible,
  config: { title: `Product ${n}`, url: `https://store.example.com/${n}`, photos: [{ src, alt: `Photo of product ${n}` }], price: "$10", description: "", ...extra },
});
const LINK = (n: number) => ({ id: ID(n), type: "link", visible: true, config: { title: `Link ${n}`, url: `https://example.com/${n}` } });
const EMAIL = (n: number) => ({ id: ID(n), type: "email", visible: true, config: { label: "Email me", email: "me@example.com", subject: "" } });
const SOCIAL = (n: number) => ({
  id: ID(n),
  type: "social",
  visible: true,
  config: { items: [{ platform: "instagram", url: "https://instagram.com/ivy" }, { platform: "x", url: "https://x.com/ivy", hidden: true }], style: "inherit" },
});
const CONTACT = (n: number) => ({ id: ID(n), type: "contact", visible: true, config: { label: "Save contact", firstName: "Ivy" } });

const revisionOf = async (id: string) => (await row(id)).draft_revision;
const save = async (owner: string, id: string, blocks?: unknown[], shop?: unknown) =>
  svc.saveDraft(owner, id, { expectedRevision: await revisionOf(id), patch: { ...HEADER, ...(blocks ? { blocks } : {}), ...(shop ? { shop } : {}) } });
const publish = async (owner: string, id: string, blocks?: unknown[], shop?: unknown) =>
  svc.publishProfile(owner, id, { expectedRevision: await revisionOf(id), ...(blocks || shop ? { patch: { ...HEADER, ...(blocks ? { blocks } : {}), ...(shop ? { shop } : {}) } } : {}) });

const headersFor = (extra: Record<string, string> = {}) => new Headers({ "user-agent": BROWSER, ...extra });
const req = (p: string, method = "GET") => new Request(`${TEST_APP_URL}${p}`, { method, headers: { "user-agent": BROWSER } });
// Recording gets longer than a visitor waits, so a slow computer doesn't change the count.
const go = (pid: string, bid: string, query = "", method = "GET") => handleClick(req(`/go/${pid}/${bid}${query}`, method), pid, bid, { deadlineMs: 5000 });
const goSocial = (pid: string, bid: string, index: string) => handleSocialClick(req(`/go/${pid}/${bid}/${index}`), pid, bid, index, { deadlineMs: 5000 });
const vcard = (pid: string, bid: string, method = "GET") => handleVcard(req(`/api/vcard/${pid}/${bid}`, method), pid, bid);
const beacon = (body: unknown, init: { origin?: string | null; type?: string; raw?: string } = {}) => {
  const h = headersFor({ "content-type": init.type ?? "application/json" });
  if (init.origin !== null) h.set("origin", init.origin ?? TEST_APP_URL);
  return handleViewBeacon(new Request(`${TEST_APP_URL}/api/v`, { method: "POST", headers: h, body: init.raw ?? JSON.stringify(body) }));
};

beforeEach(async () => {
  await resetDatabase();
  root = await (mediaStorage() as LocalStorage).root();
  for (const entry of await readdir(root).catch(() => [])) await rm(path.join(root, entry), { recursive: true, force: true });
  ({ userId: superId } = await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" }));
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [alice, bob] = await Promise.all(["alice@example.com", "bob@example.com"].map(idOf));
  profileId = (await svc.createProfile(alice, { handle: "ivy", label: "ivy", displayName: "Ivy" })).id;
  bobProfileId = (await svc.createProfile(bob, { handle: "bob", label: "bob", displayName: "Bob" })).id;
  a1 = (await asset(alice)).url;
  a2 = (await asset(alice)).url;
});

describe("product photos", () => {
  it("refuses another owner's photo exactly like one that doesn't exist, and stores nothing", async () => {
    const theirs = (await asset(bob)).url;
    const foreign = await failure(save(alice, profileId, [P(1, theirs)]));
    const missing = await failure(save(alice, profileId, [P(1, GUESSED)]));
    expect(foreign?.code).toBe("VALIDATION");
    expect({ code: foreign?.code, blocks: foreign?.blockErrors }).toEqual({ code: missing?.code, blocks: missing?.blockErrors });
    expect(foreign?.blockErrors?.items[0].fields).toHaveProperty(["photos.0.src"]);
    expect((await row(profileId)).draft.blocks).toEqual([]);
    expect((await failure(publish(alice, profileId, [P(1, theirs)])))?.code).toBe("VALIDATION");
  });

  it("refuses a profile-picture upload", async () => {
    const avatar = (await asset(alice, "avatar")).url;
    expect((await failure(save(alice, profileId, [P(1, avatar)])))?.code).toBe("VALIDATION");
  });

  it("blocks deleting a photo a product uses, until the product no longer uses it", async () => {
    const photo = await asset(alice);
    await publish(alice, profileId, [P(1, photo.url)], SHOP_ON);
    expect((await failure(media.deleteMedia(alice, photo.id)))?.code).toBe("VALIDATION");
    await publish(alice, profileId, [P(1, a1)]);
    await expect(media.deleteMedia(alice, photo.id)).resolves.toEqual({ id: photo.id });
  });

  it("also protects the photos of an unfinished product from deletion", async () => {
    const photo = await asset(alice);
    const r = await save(alice, profileId, [P(1, photo.url, { title: "" })]);
    expect(r.needsAttention).not.toBeNull();
    expect((await failure(media.deleteMedia(alice, photo.id)))?.code).toBe("VALIDATION");
  });
});

describe("saving products", () => {
  it("sets the date added once and keeps it through later saves and publishes, ignoring the client's", async () => {
    await save(alice, profileId, [P(1, a1, { addedAt: "1999-01-01T00:00:00.000Z" })]);
    const first = (await row(profileId)).draft.blocks[0].config.addedAt as string;
    expect(Date.parse(first)).toBeGreaterThan(Date.now() - 60_000);
    await save(alice, profileId, [P(1, a1, { title: "Renamed", addedAt: "2031-05-05T00:00:00.000Z" })]);
    await publish(alice, profileId, [P(1, a2, { addedAt: "2031-06-06T00:00:00.000Z" })], SHOP_ON);
    const after = await row(profileId);
    expect(after.draft.blocks[0].config.addedAt).toBe(first);
    expect(after.published?.blocks[0].config.addedAt).toBe(first);
  });

  it("stores the page and commission switches only when on, with the collection a product sits in", async () => {
    const group = { id: ID(8), type: "collection", visible: true, config: { title: "Mugs", layout: "grid" } };
    await save(alice, profileId, [group, P(1, a1, { onPage: true, commission: true, collection: ID(8) }), P(2, a1, { onPage: false, commission: false, collection: "" })]);
    const [, on, off] = (await row(profileId)).draft.blocks;
    expect(on.config).toMatchObject({ onPage: true, commission: true, collection: ID(8) });
    expect(Object.keys(off.config).sort()).toEqual(["addedAt", "photos", "price", "title", "url"]);
    // A value that isn't a switch is kept only as an unfinished draft, never as a valid product.
    expect((await save(alice, profileId, [P(1, a1, { onPage: "yes" })])).needsAttention).not.toBeNull();
    expect((await save(alice, profileId, [P(1, a1, { commission: "yes" })])).needsAttention).not.toBeNull();
  });

  it("saves an unfinished product beside the draft and refuses to publish it", async () => {
    await save(alice, profileId, [LINK(2)]);
    const before = (await testSql()`select draft::text as draft, published::text as published from profiles where id = ${profileId}`)[0];
    const r = await save(alice, profileId, [LINK(2), P(1, a1, { title: "", url: "" })]);
    expect(r.needsAttention).not.toBeNull();
    const kept = await expectKeptUnfinished(profileId, before);
    expect(kept.blocks?.map((b) => b.id)).toEqual([ID(2), ID(1)]);
    expect((await failure(svc.publishProfile(alice, profileId, { expectedRevision: await revisionOf(profileId) })))?.code).toBe("VALIDATION");
    expect((await row(profileId)).published).toBeNull();
  });

  it("round-trips the shop settings through save, publish and an unfinished draft", async () => {
    const shop = { published: true, layout: "carousel" as const, onHome: true };
    await save(alice, profileId, undefined, shop);
    expect((await svc.getOwnedProfile(alice, profileId)).draft.settings.shop).toEqual(shop);
    // Left out of a later patch, the stored switches stay.
    await save(alice, profileId, [LINK(1)]);
    expect((await row(profileId)).draft.settings.shop).toEqual(shop);
    // An unfinished save keeps the switches it was sent; a later valid save without them picks them up.
    const next = { ...shop, layout: "grid" as const, onHome: false };
    await save(alice, profileId, [LINK(1), P(2, a1, { title: "" })], next);
    expect((await row(profileId)).draft.settings.shop).toEqual(shop);
    await save(alice, profileId, [LINK(1), P(2, a1)]);
    expect((await row(profileId)).draft.settings.shop).toEqual(next);
    await publish(alice, profileId);
    expect((await row(profileId)).published?.settings.shop).toEqual(next);
  });

  it("reads a profile saved before the shop existed with the shop off", async () => {
    await testSql()`update profiles set draft = draft #- '{settings,shop}' where id = ${profileId}`;
    expect((await svc.getOwnedProfile(alice, profileId)).draft.settings.shop).toEqual({ published: false, layout: "list", onHome: false });
  });

  it("refuses a bad layout and unknown shop keys", async () => {
    expect((await failure(save(alice, profileId, undefined, { ...SHOP_ON, layout: "wall" })))?.code).toBe("VALIDATION");
    expect((await failure(save(alice, profileId, undefined, { ...SHOP_ON, extra: true })))?.code).toBe("VALIDATION");
  });
});

describe("shop visibility", () => {
  it("is live only when switched on with a product on the published page", async () => {
    await publish(alice, profileId, [P(1, a1)], SHOP_OFF);
    expect(await isShopLive("ivy")).toBe(false);
    await publish(alice, profileId, [P(1, a1)], SHOP_ON);
    expect(await isShopLive("ivy")).toBe(true);
    await publish(alice, profileId, [P(1, a1, {}, false)], SHOP_ON);
    expect(await isShopLive("ivy")).toBe(false);
    expect(await isShopLive("bob")).toBe(false);
    expect(await isShopLive("nobody")).toBe(false);
  });

  it("shows the shop switches to the public reader", async () => {
    await publish(alice, profileId, [P(1, a1)], { ...SHOP_ON, layout: "grid" });
    const live = await getLiveProfile("ivy");
    const doc = live && (await getPublishedDocument(live, new Headers()));
    expect(doc?.settings.shop).toEqual({ published: true, layout: "grid", onHome: false });
    expect(doc?.blocks.map((b) => b.type)).toEqual(["product"]);
  });
});

describe("shop views", () => {
  const shopView = (over: Record<string, unknown> = {}) => beacon({ p: profileId, k: "shop", ...over });

  it("records only for an open shop, with the referrer, separately from page views", async () => {
    await publish(alice, profileId, [P(1, a1)], SHOP_OFF);
    expect((await shopView()).status).toBe(204);
    expect(await count()).toBe(0);
    await publish(alice, profileId, [P(1, a1)], SHOP_ON);
    const res = await shopView({ s: "qr", r: "https://social.example.net/a" });
    expect(res.status).toBe(204);
    expect(await res.text()).toBe("");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect((await beacon({ p: profileId })).status).toBe(204);
    expect(await testSql()`select type, block_id, target, referrer_host, source from analytics_events order by id`).toEqual([
      { type: "shop_view", block_id: null, target: null, referrer_host: "social.example.net", source: "qr" },
      { type: "view", block_id: null, target: null, referrer_host: null, source: null },
    ]);
    expect((await getProfileAnalytics(alice, profileId)).totals.views).toBe(1);
  });

  it("is once per visitor per 30 minutes, apart from page views", async () => {
    await publish(alice, profileId, [P(1, a1)], SHOP_ON);
    const h = headersFor({ "x-forwarded-for": "198.51.100.5" });
    const send = (type: "view" | "shop_view") => recordEvent({ type, profileId, ownerId: alice, headers: h }, { trustProxy: true });
    expect(await send("shop_view")).toBe("recorded");
    expect(await send("shop_view")).toBe("repeat");
    expect(await send("view")).toBe("recorded");
    expect(await send("view")).toBe("repeat");
    await testSql()`update analytics_events set occurred_at = now() - interval '31 minutes'`;
    expect(await send("shop_view")).toBe("recorded");
    expect(await count("shop_view")).toBe(2);
  });

  it("is not recorded for an unpublished profile, and a bad body or origin is refused", async () => {
    await publish(alice, profileId, [P(1, a1)], SHOP_ON);
    expect((await beacon({ p: profileId, k: "shop", extra: 1 })).status).toBe(400);
    expect((await beacon({ p: profileId, k: "other" })).status).toBe(400);
    expect((await beacon({ p: profileId, k: "shop" }, { origin: "https://evil.example" })).status).toBe(403);
    await testSql()`delete from analytics_events`;
    await svc.unpublishProfile(alice, profileId);
    expect((await shopView()).status).toBe(204);
    expect(await count()).toBe(0);
  });
});

describe("product clicks", () => {
  beforeEach(async () => {
    await publish(alice, profileId, [P(1, a1), P(2, a1, {}, false), LINK(3)], SHOP_ON);
  });

  it("redirects to the product's https address and counts one click per GET, never for HEAD", async () => {
    const res = await go(profileId, ID(1));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://store.example.com/1");
    expect((await go(profileId, ID(1), "", "HEAD")).status).toBe(302);
    expect(await events()).toEqual([{ type: "click", block_id: ID(1), target: null }]);
  });

  it("answers 404 and records nothing when the product is hidden, unpublished or asked for with a rule, or the shop is closed", async () => {
    expect((await go(profileId, ID(2))).status).toBe(404);
    expect((await go(profileId, ID(1), "?r=0")).status).toBe(404);
    await save(alice, profileId, [P(1, a1), P(4, a1)]);
    expect((await go(profileId, ID(4))).status).toBe(404);
    await publish(alice, profileId, [P(1, a1), LINK(3)], SHOP_OFF);
    expect((await go(profileId, ID(1))).status).toBe(404);
    expect(await count()).toBe(0);
    // Links keep working with the shop closed, until the profile is unpublished.
    expect((await go(profileId, ID(3))).status).toBe(302);
    await svc.unpublishProfile(alice, profileId);
    expect((await go(profileId, ID(3))).status).toBe(404);
    expect(await count("click")).toBe(1);
  });

  it("follows a product shown on the page with the shop closed, and refuses one that is only on the shop", async () => {
    await publish(alice, profileId, [P(1, a1, { onPage: true }), P(5, a1), LINK(3)], SHOP_OFF);
    const res = await go(profileId, ID(1));
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://store.example.com/1");
    expect((await go(profileId, ID(5))).status).toBe(404);
    expect(await events()).toEqual([{ type: "click", block_id: ID(1), target: null }]);
    // Open shop: both work; a hidden on-page product works in neither.
    await publish(alice, profileId, [P(1, a1, { onPage: true }), P(5, a1), P(6, a1, { onPage: true }, false)], SHOP_ON);
    expect((await go(profileId, ID(5))).status).toBe(302);
    expect((await go(profileId, ID(6))).status).toBe(404);
    expect((await go(profileId, ID(1), "?r=0")).status).toBe(404);
  });

  it("refuses a stored address that isn't https", async () => {
    await testSql()`update profiles set published = jsonb_set(published, '{blocks,0,config,url}', '"http://store.example.com/1"') where id = ${profileId}`;
    expect((await row(profileId)).published!.blocks[0].config.url).toBe("http://store.example.com/1");
    expect((await go(profileId, ID(1))).status).toBe(404);
    expect(await count()).toBe(0);
  });
});

describe("presses from the page", () => {
  const press = (body: Record<string, unknown>) => beacon({ p: profileId, k: "press", ...body });

  beforeEach(async () => {
    await publish(alice, profileId, [EMAIL(1), SOCIAL(2), LINK(3), { ...EMAIL(4), visible: false }, P(5, a1), CONTACT(6)], SHOP_ON);
  });

  it("records the pairs that make sense, as ordinary clicks with their target", async () => {
    for (const body of [{ b: ID(1) }, { b: ID(1), t: "share" }, { b: ID(2), t: "0" }, { b: ID(3), t: "share" }, { b: ID(5), t: "share" }]) {
      expect((await press(body)).status).toBe(204);
    }
    expect(await events()).toEqual([
      { type: "click", block_id: ID(1), target: null },
      { type: "click", block_id: ID(1), target: "share" },
      { type: "click", block_id: ID(2), target: "0" },
      { type: "click", block_id: ID(3), target: "share" },
      { type: "click", block_id: ID(5), target: "share" },
    ]);
  });

  it("silently ignores every other pair with the same empty 204", async () => {
    const nothing = [
      { b: ID(2) },
      { b: ID(2), t: "1" },
      { b: ID(2), t: "9" },
      { b: ID(3) },
      { b: ID(4) },
      { b: ID(4), t: "share" },
      { b: ID(5) },
      { b: ID(6) },
      { b: ID(1), t: "play" },
      { b: ID(99) },
      { b: ID(99), t: "share" },
      { t: "play" },
      { t: "message" },
      { t: "subscribe" },
    ];
    for (const body of nothing) {
      const res = await press(body);
      expect(res.status, JSON.stringify(body)).toBe(204);
      expect(await res.text()).toBe("");
    }
    expect(await count()).toBe(0);
  });

  it("follows the page's settings for the top bar", async () => {
    expect((await press({ t: "share" })).status).toBe(204);
    expect(await events()).toEqual([{ type: "click", block_id: null, target: "share" }]);
    await svc.saveDraft(alice, profileId, { expectedRevision: await revisionOf(profileId), patch: { ...HEADER, subscribeButton: true } });
    // Not published yet: the page still has no Subscribe button.
    await press({ t: "subscribe" });
    expect(await count()).toBe(1);
    await publish(alice, profileId);
    await press({ t: "subscribe" });
    expect(await events()).toEqual([
      { type: "click", block_id: null, target: "share" },
      { type: "click", block_id: null, target: "subscribe" },
    ]);
  });

  it("refuses a body that isn't a press or comes from another site, and records nothing for an unpublished profile", async () => {
    expect((await beacon({ p: profileId, k: "press" })).status).toBe(400);
    expect((await beacon({ p: profileId, k: "press", b: "not-a-uuid" })).status).toBe(400);
    expect((await beacon({ p: profileId, k: "press", t: "Share!" })).status).toBe(400);
    expect((await beacon({ p: profileId, k: "press", t: "share", extra: 1 })).status).toBe(400);
    expect((await beacon({ p: profileId, k: "press", t: "share" }, { origin: "https://evil.example" })).status).toBe(403);
    await svc.unpublishProfile(alice, profileId);
    expect((await press({ b: ID(1) })).status).toBe(204);
    expect(await count()).toBe(0);
  });

  it("never records a press for another profile's block", async () => {
    await publish(bob, bobProfileId, [EMAIL(9)]);
    expect((await press({ b: ID(9) })).status).toBe(204);
    expect(await count()).toBe(0);
  });

  it("refuses a body over the size limit", async () => {
    expect((await beacon(null, { raw: JSON.stringify({ p: profileId, k: "press", t: "share", pad: "x".repeat(5000) }) })).status).toBe(413);
  });
});

describe("social icons and contact cards", () => {
  beforeEach(async () => {
    await publish(alice, profileId, [SOCIAL(2), CONTACT(6)], SHOP_OFF);
  });

  it("records the icon's position with a navigating social click", async () => {
    expect((await goSocial(profileId, ID(2), "0")).status).toBe(302);
    expect((await goSocial(profileId, ID(2), "1")).status).toBe(404);
    expect(await events()).toEqual([{ type: "click", block_id: ID(2), target: "0" }]);
  });

  it("counts a downloaded contact card once, and not a HEAD", async () => {
    expect((await vcard(profileId, ID(6), "HEAD")).status).toBe(200);
    expect(await count()).toBe(0);
    expect((await vcard(profileId, ID(6))).status).toBe(200);
    // Polled: a slow computer can store the download just after the answer.
    await expect.poll(events, { timeout: 5000 }).toEqual([{ type: "click", block_id: ID(6), target: null }]);
    expect((await vcard(profileId, ID(7))).status).toBe(404);
    expect(await count()).toBe(1);
  });
});

describe("insights", () => {
  async function seedClicks() {
    await publish(alice, profileId, [P(1, a1, { title: "Mug" }), SOCIAL(2), EMAIL(3), LINK(4)], SHOP_ON);
    await go(profileId, ID(1));
    await go(profileId, ID(1));
    await goSocial(profileId, ID(2), "0");
    await beacon({ p: profileId, k: "press", b: ID(3) });
    await beacon({ p: profileId, k: "press", b: ID(4), t: "share" });
    await beacon({ p: profileId, k: "press", t: "share" });
    await beacon({ p: profileId, k: "shop" });
  }

  it("counts product clicks and presses in the totals and names a product by its title", async () => {
    await seedClicks();
    const data = await getProfileAnalytics(alice, profileId);
    expect(data.totals.clicks).toBe(6);
    expect(data.totals.views).toBe(0);
    expect(data.topLinks[0]).toMatchObject({ blockId: ID(1), title: "Mug", clicks: 2, url: "https://store.example.com/1", thumbnail: a1 });
    expect(data.topLinks.map((l) => l.blockId)).not.toContain(null);
    expect((await getInsights(alice, profileId)).lifetime.clicks).toBe(6);
  });

  it("keeps a product nobody can reach out of the public media kit", async () => {
    await seedClicks();
    const titles = async () => (await kitStats(alice, profileId, 28)).topLinks.map((l) => l.title);
    expect(await titles()).toContain("Mug");
    await publish(alice, profileId, [P(1, a1, { title: "Mug" })], SHOP_OFF);
    expect(await titles()).not.toContain("Mug");
  });

  it("returns per-target and top-bar counts beside the block counts", async () => {
    await seedClicks();
    const { clicks, targets, topBar } = await getBlockClicks(alice, profileId);
    expect(clicks[ID(1)]).toMatchObject({ total: 2 });
    expect(clicks[ID(2)]).toMatchObject({ total: 1 });
    expect(clicks[ID(4)]).toMatchObject({ total: 1 });
    expect(targets[ID(2)]).toEqual({ "0": { total: 1, week: 1 } });
    expect(targets[ID(4)]).toEqual({ share: { total: 1, week: 1 } });
    expect(topBar).toEqual({ share: { total: 1, week: 1 } });
    expect(Object.keys(clicks)).not.toContain("null");
    expect(await getBlockClicks(bob, profileId)).toMatchObject({ clicks: {}, targets: {}, topBar: {} });
  });

  it("summarises the shop: views with change, product clicks, rate, products and per-product clicks", async () => {
    await publish(alice, profileId, [P(1, a1, { title: "Mug" }), P(2, a1, { title: "Cup" }, false)], SHOP_ON);
    await testSql()`
      insert into analytics_events (profile_id, type, block_id, device, occurred_at) values
        (${profileId}, 'shop_view', null, 'desktop', now()), (${profileId}, 'shop_view', null, 'desktop', now()),
        (${profileId}, 'shop_view', null, 'desktop', now() - interval '10 days'),
        (${profileId}, 'click', ${ID(1)}, 'desktop', now()),
        (${profileId}, 'click', ${ID(1)}, 'desktop', now() - interval '10 days'),
        (${profileId}, 'click', ${ID(9)}, 'desktop', now())`;
    // Opening a product's share menu isn't a visit to the store.
    await testSql()`insert into analytics_events (profile_id, type, block_id, target, device) values (${profileId}, 'click', ${ID(1)}, 'share', 'desktop')`;
    const data = await getShopInsights(alice, profileId, { range: "7" }, new Date());
    expect(data).toMatchObject({ shopViews: 2, previousShopViews: 1, productClicks: 1, previousProductClicks: 1, clickRate: 0.5, productCount: 2 });
    expect(data.products).toEqual([
      { blockId: ID(1), title: "Mug", clicks: 2, addedAt: expect.any(String) },
      { blockId: ID(2), title: "Cup", clicks: 0, addedAt: expect.any(String) },
    ]);
    expect(data.profile).toMatchObject({ id: profileId, handle: "ivy" });
  });

  it("has no click rate without shop views", async () => {
    await publish(alice, profileId, [P(1, a1)], SHOP_ON);
    expect(await getShopInsights(alice, profileId)).toMatchObject({ shopViews: 0, productClicks: 0, clickRate: null });
  });

  it("refuses another owner's profile and a malformed id", async () => {
    expect((await failure(getShopInsights(bob, profileId)))?.code).toBe("NOT_FOUND");
    expect((await failure(getShopInsights(alice, bobProfileId)))?.code).toBe("NOT_FOUND");
    expect((await failure(getShopInsights(alice, "nope")))?.code).toBe("NOT_FOUND");
  });
});

describe("analytics:purge", () => {
  it("removes shop views past the retention boundary and keeps recent ones", async () => {
    await setSetting("analytics.retentionDays", 10, superId);
    await testSql()`
      insert into analytics_events (profile_id, type, device, occurred_at) values
        (${profileId}, 'shop_view', 'desktop', now() - interval '30 days'),
        (${profileId}, 'shop_view', 'desktop', now())`;
    const run = await new Promise<number | null>((resolve) => {
      const p = spawn(process.execPath, ["scripts/analytics-purge.mjs"], { env: { ...process.env, ANALYTICS_RETENTION_DAYS: "" } });
      p.on("close", resolve);
    });
    expect(run).toBe(0);
    expect(await count("shop_view")).toBe(1);
  });
});
