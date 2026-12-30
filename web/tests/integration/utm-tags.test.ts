import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { handleClick, handleItemClick } from "@/features/analytics/click";
import { handleUnlock } from "@/features/links/unlock";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { processImage } from "@/features/media/pipeline";
import { storeAsset } from "@/features/media/service";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import * as img from "../support/images";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

/** The page setting that adds UTM tags to the addresses visitors are sent to, against the test database. */

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SITE = new URL(TEST_APP_URL).hostname;
const tagged = (address: string, title: string) => `${address}?${new URLSearchParams({ utm_source: SITE, utm_medium: "social", utm_campaign: title })}`;
const block = (n: number, type: string, config: object) => ({ id: ID(n), type, visible: true, config });
const RULES = [{ on: "device", op: "is", values: "mobile", then: "change", title: "Only on phones", url: "https://phones.example.com/" }];
const blocksWith = (src: string) => [
  block(1, "link", { title: "Tour", url: "https://tour.example.com/", rules: RULES }),
  block(2, "link", { title: "Members", url: "https://members.example.com/", lock: "sensitive" }),
  block(3, "product", { title: "Mug", url: "https://mugs.example.com/", photos: [{ src, alt: "A mug" }], price: "", description: "", onPage: true, commission: false, collection: "" }),
  block(5, "image", { src, alt: "A lighthouse", decorative: false, caption: "", href: "https://coast.example.com/", aspect: "auto" }),
  block(6, "image", { src, alt: "A secret place", decorative: false, caption: "", href: "https://secret.example.com/", aspect: "auto", lock: "sensitive" }),
  block(4, "social", { items: [{ platform: "instagram", url: "https://www.instagram.com/ana" }], style: "inherit" }),
];
const HEADER = { header: { displayName: "Alice", bio: "" }, seo: { noindex: false } };

let BLOCKS: ReturnType<typeof blocksWith> = [];
let alice = "";
let id = "";
let revision = 0;

const publish = async (patch: object = {}) => {
  ({ revision } = await svc.publishProfile(alice, id, { expectedRevision: revision, patch: { ...HEADER, blocks: BLOCKS, ...patch } }));
};
const request = (path: string, method = "GET") => new Request(`${TEST_APP_URL}${path}`, { method, headers: { "user-agent": BROWSER } });
// Recording gets longer than a visitor waits, so a slow computer doesn't change the count.
const go = async (n: number, query = "", method = "GET") => (await handleClick(request(`/go/${id}/${ID(n)}${query}`, method), id, ID(n), { deadlineMs: 5000 })).headers.get("location");
const icon = async () => (await handleItemClick(request(`/go/${id}/${ID(4)}/0`), id, ID(4), "0", { deadlineMs: 5000 })).headers.get("location");
const unlock = async (n = 2) => {
  const headers = { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER };
  const res = await handleUnlock(new Request(`${TEST_APP_URL}/api/unlock`, { method: "POST", headers, body: JSON.stringify({ p: id, b: ID(n) }) }), { deadlineMs: 5000 });
  const { url, href } = (await res.json()) as { url?: string; href?: string };
  return url ?? href!;
};
const everything = async () => [await go(1), await go(1, "?r=0"), await go(1, "", "HEAD"), await go(3), await go(5), await go(6, new URL(await unlock(6), TEST_APP_URL).search), await unlock(), await icon()];
const clicks = async () => (await testSql()`select block_id, target from analytics_events where type = 'click' order by block_id, target`).map((r) => [r.block_id, r.target]);

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  expect((await signUp("alice@example.com")).status).toBe(200);
  alice = ((await testSql()`select id from users where email = 'alice@example.com'`)[0] as { id: string }).id;
  ({ id } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  revision = 0;
  const dir = await mkdtemp(path.join(tmpdir(), "covalink-utm-src-"));
  await writeFile(path.join(dir, "in.png"), await img.png(64, 48, "#224466"));
  BLOCKS = blocksWith((await storeAsset(alice, "background", await processImage(path.join(dir, "in.png"), "background"), "in.png")).asset.url);
  await rm(dir, { recursive: true, force: true });
});

describe("UTM tags on a page's links", () => {
  it("are on every link and product, also behind a rule or a lock, only once published, and change no count", async () => {
    await publish();
    const plain = ["https://tour.example.com/", "https://phones.example.com/", "https://tour.example.com/", "https://mugs.example.com/", "https://coast.example.com/", "https://secret.example.com/", "https://members.example.com/", "https://www.instagram.com/ana"];
    expect(await everything()).toEqual(plain);
    const before = await clicks();
    await testSql()`delete from analytics_events`;

    ({ revision } = await svc.saveDraft(alice, id, { expectedRevision: revision, patch: { ...HEADER, utmTags: true } }));
    expect(await go(1, "", "HEAD")).toBe(plain[0]);
    await publish();
    expect(await everything()).toEqual([
      tagged("https://tour.example.com/", "Tour"),
      // The same title as for everyone, so the other site isn't told which rule matched.
      tagged("https://phones.example.com/", "Tour"),
      tagged("https://tour.example.com/", "Tour"),
      tagged("https://mugs.example.com/", "Mug"),
      tagged("https://coast.example.com/", "A lighthouse"),
      tagged("https://secret.example.com/", "Locked picture"),
      tagged("https://members.example.com/", "Members"),
      "https://www.instagram.com/ana",
    ]);
    expect(await clicks()).toEqual(before);
    expect(before).toHaveLength(7);
  });

  it("stay on in an unfinished draft until it is published, and only the owner's editor can set them", async () => {
    await publish();
    const unfinished = [...BLOCKS, block(7, "link", { title: "", url: "" })];
    ({ revision } = await svc.saveDraft(alice, id, { expectedRevision: revision, patch: { ...HEADER, blocks: unfinished, utmTags: true } }));
    expect((await svc.getOwnedProfile(alice, id)).incomplete?.utmTags).toBe(true);
    // Another save that doesn't mention the setting, then a publish of what is kept.
    ({ revision } = await svc.saveDraft(alice, id, { expectedRevision: revision, patch: { ...HEADER, blocks: unfinished } }));
    ({ revision } = await svc.saveDraft(alice, id, { expectedRevision: revision, patch: { ...HEADER, blocks: BLOCKS } }));
    ({ revision } = await svc.publishProfile(alice, id, { expectedRevision: revision }));
    expect(await go(1)).toBe(tagged("https://tour.example.com/", "Tour"));
    await expect(svc.saveDraft(alice, id, { expectedRevision: revision, patch: { ...HEADER, utmTags: "yes" } })).rejects.toMatchObject({ code: "VALIDATION" });
  });
});
