import { mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

/** The Shop page's list and numbers, read for their owner only, against the guarded test database. */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { getShopInsights } from "@/features/analytics/service";
import type { MediaKind } from "@/features/media/constants";
import { processImage } from "@/features/media/pipeline";
import * as media from "@/features/media/service";
import { LocalStorage, mediaStorage } from "@/features/media/storage";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { getShopRows } from "@/features/shop/table";
import { AppError } from "@/lib/errors";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";
import { TEST_SETUP_TOKEN } from "../support/test-env";

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const HEADER = { header: { displayName: "Ivy", bio: "" }, seo: { noindex: false } };
const SHOP_ON = { published: true, layout: "list" as const, onHome: false };

let alice = "";
let bob = "";
let profileId = "";
let photo = "";

const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const revision = async (id: string) => ((await testSql()`select draft_revision from profiles where id = ${id}`)[0] as { draft_revision: number }).draft_revision;
const P = (n: number, extra: Record<string, unknown> = {}, flags: Record<string, unknown> = {}) => ({
  id: ID(n),
  type: "product",
  visible: true,
  ...flags,
  config: { title: `Product ${n}`, url: `https://store.example.com/${n}`, photos: [{ src: photo, alt: `Photo ${n}` }], price: "$10", description: "", ...extra },
});
const save = async (blocks: unknown[], shop?: unknown) =>
  svc.saveDraft(alice, profileId, { expectedRevision: await revision(profileId), patch: { ...HEADER, blocks, ...(shop ? { shop } : {}) } });
const publish = async (blocks: unknown[], shop?: unknown) =>
  svc.publishProfile(alice, profileId, { expectedRevision: await revision(profileId), patch: { ...HEADER, blocks, ...(shop ? { shop } : {}) } });
const clicksOf = async (owner = alice, id = profileId) => new Map((await getShopInsights(owner, id)).products.map((p) => [p.blockId, p.clicks]));
const status = (rows: { id: string; status: string }[]) => rows.map((r) => [r.id, r.status]);

beforeEach(async () => {
  await resetDatabase();
  const root = await (mediaStorage() as LocalStorage).root();
  for (const entry of await readdir(root).catch(() => [])) await rm(path.join(root, entry), { recursive: true, force: true });
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [alice, bob] = await Promise.all(["alice@example.com", "bob@example.com"].map(idOf));
  profileId = (await svc.createProfile(alice, { handle: "ivy", label: "ivy", displayName: "Ivy" })).id;
  const dir = await mkdtemp(path.join(tmpdir(), "covalink-shop-table-"));
  await writeFile(path.join(dir, "in.png"), await img.png(1200, 700, "#335577"));
  const kind: MediaKind = "background";
  photo = (await media.storeAsset(alice, kind, await processImage(path.join(dir, "in.png"), kind), "background.png")).asset.url;
  await rm(dir, { recursive: true, force: true });
});

describe("the Shop page's products", () => {
  it("is empty for a profile with no products", async () => {
    expect(await getShopRows(alice, profileId, new Map())).toEqual({ rows: [], shopOn: false });
  });

  it("gives each product its status: published, unpublished, archived and incomplete", async () => {
    await publish([P(1), P(2)], SHOP_ON);
    await save([P(1), P(2), P(3), P(4, {}, { visible: false, archived: true })]);
    const unfinished = await save([P(1), P(2), P(3), P(4, {}, { visible: false, archived: true }), P(5, { title: "", url: "" })]);
    expect(unfinished.needsAttention).not.toBeNull();
    const { rows, shopOn } = await getShopRows(alice, profileId, await clicksOf());
    expect(shopOn).toBe(true);
    expect(status(rows)).toEqual([[ID(1), "published"], [ID(2), "published"], [ID(3), "unpublished"], [ID(4), "archived"], [ID(5), "incomplete"]]);
    expect(rows[0]).toMatchObject({ title: "Product 1", host: "store.example.com", price: "$10", cover: { src: photo } });
    expect(rows[0].addedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(rows[4].addedAt).toBeNull();
  });

  it("calls products Unpublished while the shop is switched off, and counts their clicks", async () => {
    await publish([P(1)]);
    await testSql()`insert into analytics_events (profile_id, type, block_id, device) values (${profileId}, 'click', ${ID(1)}, 'unknown'), (${profileId}, 'click', ${ID(1)}, 'unknown')`;
    const insights = await getShopInsights(alice, profileId);
    const { rows, shopOn } = await getShopRows(alice, profileId, await clicksOf());
    expect(shopOn).toBe(false);
    expect(status(rows)).toEqual([[ID(1), "unpublished"]]);
    expect(rows[0].clicks).toBe(2);
    expect(insights.productClicks).toBe(2);
  });

  it("reads another owner's profile like a missing one", async () => {
    await publish([P(1)], SHOP_ON);
    for (const read of [() => getShopRows(bob, profileId, new Map()), () => getShopRows(alice, "not-an-id", new Map()), () => getShopRows(alice, ID(99), new Map()), () => getShopInsights(bob, profileId)]) {
      await expect(read()).rejects.toMatchObject({ code: "NOT_FOUND" });
      await expect(read()).rejects.toBeInstanceOf(AppError);
    }
  });
});
