import { createHmac } from "node:crypto";
import sharp from "sharp";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Music Pre-save against the guarded test database, with `fetch` stubbed (nothing
 * here reaches a provider): the `/go` redirects before and after release, the
 * lock and its pass, the release lookup, and ownership of the album cover.
 */
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { handleClick, handleItemClick } from "@/features/analytics/click";
import { getBlockClicks } from "@/features/analytics/service";
import { handleUnlock } from "@/features/links/unlock";
import { issuePass, PASS_SECONDS } from "@/features/links/pass";
import { lookUpRelease, RELEASE_LOOKUPS_PER_HOUR, storeReleaseCover } from "@/features/media/release-lookup";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { env } from "@/lib/env";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const TRACK = "spotify:track:4uLU6hMCjMI75M1A2tKUQC";
const BEFORE = "https://distributor.example/presave";
const AFTER = "https://music.example/album";

const services = [
  { service: "tidal", label: "Stream", hidden: true },
  { service: "spotify", url: BEFORE, releasedUrl: AFTER, label: "Pre-Save" },
  { service: "other", key: "abcd1234", name: "My shop", url: "https://shop.example/x", label: "Pre-Order" },
];
const presave = (n: number, config: object = {}) => ({
  id: ID(n),
  type: "presave",
  visible: true,
  config: { title: "Night Drive", artist: "Ana", releaseAt: "2099-01-01T00:00:00Z", releaseZone: "UTC", services, ...config },
});

let alice = "";
let bob = "";
let profileId = "";
let revision = 0;

const patch = (blocks: object[]) => ({ header: { displayName: "Ana", bio: "" }, seo: { noindex: false }, blocks });
const publish = async (...blocks: object[]) => {
  ({ revision } = await svc.publishProfile(alice, profileId, { expectedRevision: revision, patch: patch(blocks) }));
};
// Recording gets longer than a visitor waits, so a slow computer doesn't change the count.
const go = (item: string, query = "", method = "GET") =>
  handleItemClick(new Request(`${TEST_APP_URL}/go/${profileId}/${ID(1)}/${item}${query}`, { method, headers: { "user-agent": BROWSER } }), profileId, ID(1), item, { deadlineMs: 5000 });
const location = async (item: string, query = "") => (await go(item, query)).headers.get("location");
const unlock = (answer: string) =>
  handleUnlock(
    new Request(`${TEST_APP_URL}/api/unlock`, {
      method: "POST",
      headers: { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": "198.51.100.7" },
      body: JSON.stringify({ p: profileId, b: ID(1), answer }),
    }),
    { trustProxy: true },
  );
const assets = async () => Number((await testSql()`select count(*)::int as n from media_assets`)[0].n);

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [alice, bob] = await Promise.all(
    ["alice@example.com", "bob@example.com"].map(async (email) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id),
  );
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Ana", displayName: "Ana" }));
  revision = 0;
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetModules();
});

describe("service buttons through /go", () => {
  it("switches to the address after release at the release instant, and counts each service", async () => {
    await publish(presave(1, { releaseAt: "2099-01-01T00:00:00Z" }));
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2098-12-31T23:59:59.999Z"));
    expect(await location("spotify")).toBe(BEFORE);
    vi.setSystemTime(new Date("2099-01-01T00:00:00.000Z"));
    expect(await location("spotify")).toBe(AFTER);
    expect(await location("other-abcd1234")).toBe("https://shop.example/x");
    vi.useRealTimers();
    expect((await go("spotify", "", "HEAD")).status).toBe(302);
    const { targets } = await getBlockClicks(alice, profileId);
    expect(targets[ID(1)]).toEqual({ spotify: { total: 2, week: 2 }, "other-abcd1234": { total: 1, week: 1 } });
  });

  it("opens nothing for hidden rows, unknown targets, the block itself or an unpublished page", async () => {
    await publish(presave(1));
    for (const item of ["tidal", "deezer", "other-zzzzzzzz", "0", "../x", "SPOTIFY", "a".repeat(33)]) expect((await go(item)).status, item).toBe(404);
    expect((await handleClick(new Request(`${TEST_APP_URL}/go/x`), profileId, ID(1))).status).toBe(404);
    await svc.unpublishProfile(alice, profileId);
    expect((await go("spotify")).status).toBe(404);
  });

  it("follows the schedule", async () => {
    await publish(presave(1, { showAt: "2098-01-01T00:00:00Z" }));
    expect((await go("spotify")).status).toBe(404);
  });
});

describe("a locked pre-save", () => {
  it("gives a pass for its services only to the right answer, without addresses or a click", async () => {
    await publish(presave(1, { lock: "code", lockSecret: "246810", thankYou: "See you there." }));
    expect((await go("spotify")).status).toBe(404);
    expect((await unlock("111111")).status).toBe(403);
    const right = await unlock("246810");
    expect(right.status).toBe(200);
    const text = await right.text();
    expect(text).not.toContain("distributor.example");
    const { services: opened, thankYou } = JSON.parse(text) as { services: { key: string; href: string }[]; thankYou: string };
    expect(thankYou).toBe("See you there.");
    expect(opened.map((s) => s.key)).toEqual(["spotify", "other-abcd1234"]);
    expect((await getBlockClicks(alice, profileId)).clicks[ID(1)]).toBeUndefined();
    const query = new URL(opened[0].href, TEST_APP_URL).search;
    expect(await location("spotify", query)).toBe(BEFORE);
    expect((await getBlockClicks(alice, profileId)).clicks[ID(1)]).toMatchObject({ total: 1 });
    expect((await go("spotify", `${query}x`)).status).toBe(404);
  });

  it("refuses an expired pass, and every old pass once the lock changes", async () => {
    const config = { lock: "code" as const, lockSecret: "246810" };
    await publish(presave(1, config));
    const old = issuePass(profileId, { id: ID(1), config }, Date.now() - (PASS_SECONDS + 5) * 1000);
    expect((await go("spotify", `?k=${old}`)).status).toBe(404);
    // The pass is signed with a key of its own, not with the server's secret itself.
    const expires = Math.floor(Date.now() / 1000) + PASS_SECONDS;
    const signed = createHmac("sha256", env().BETTER_AUTH_SECRET).update(JSON.stringify([profileId, ID(1), expires, "code", "246810", ""])).digest("base64url");
    expect((await go("spotify", `?k=${expires}.${signed}`)).status).toBe(404);
    const current = issuePass(profileId, { id: ID(1), config });
    expect((await go("spotify", `?k=${current}`)).status).toBe(302);
    await publish(presave(1, { ...config, lockSecret: "999999" }));
    expect((await go("spotify", `?k=${current}`)).status).toBe(404);
  });
});

describe("the release lookup and album cover", () => {
  async function providers() {
    const jpeg = await sharp({ create: { width: 640, height: 640, channels: 3, background: "#3344cc" } }).jpeg().toBuffer();
    const fetchImpl = vi.fn(async (input: string | URL | Request) =>
      String(input).includes("oembed")
        ? Response.json({ title: "Night Drive", thumbnail_url: "https://image-cdn-ak.spotifycdn.com/image/abc" })
        : new Response(new Uint8Array(jpeg), { headers: { "content-type": "image/jpeg" } }),
    );
    vi.stubGlobal("fetch", fetchImpl);
    return fetchImpl;
  }

  it("stores nothing until the details are used, and previews the cover without a provider address", async () => {
    await providers();
    const found = await lookUpRelease(alice, TRACK);
    expect(found).toMatchObject({ found: true, title: "Night Drive", releaseId: TRACK });
    expect(found.found && found.preview).toMatch(/^data:image\/webp;base64,/);
    expect(await assets()).toBe(0);
    expect((await storeReleaseCover(alice, TRACK)).url).toMatch(/^\/media\//);
    expect(await assets()).toBe(1);
  });

  it("asks no provider when switched off or for an ISRC, and limits an owner's lookups", async () => {
    const fetchImpl = await providers();
    expect(await lookUpRelease(alice, "USRC17607839")).toMatchObject({ found: false, note: expect.stringContaining("Paste the Spotify link instead") });
    vi.resetModules();
    vi.stubEnv("MEDIA_COVER_FETCH", "false");
    const off = await import("@/features/media/release-lookup");
    expect(await off.lookUpRelease(alice, TRACK)).toMatchObject({ found: false, releaseId: TRACK });
    await expect(off.storeReleaseCover(alice, TRACK)).rejects.toThrow(/cover/);
    expect(fetchImpl).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
    await expect(lookUpRelease(alice, "not an id")).rejects.toThrow(/Spotify/);
    for (let i = 0; i < RELEASE_LOOKUPS_PER_HOUR; i++) await lookUpRelease(alice, TRACK);
    await expect(lookUpRelease(alice, TRACK)).rejects.toThrow(/lot of lookups/);
    expect((await lookUpRelease(bob, TRACK)).found).toBe(true);
  });

  it("counts looking up and then using the details as one lookup, and asks the provider once", async () => {
    const fetchImpl = await providers();
    const counted = async () => Number((await testSql()`select count from rate_limits where key = ${`covalink:release-lookup:${alice}`}`)[0]?.count ?? 0);
    await lookUpRelease(alice, TRACK);
    const calls = fetchImpl.mock.calls.length;
    await storeReleaseCover(alice, TRACK);
    expect([await counted(), fetchImpl.mock.calls.length]).toEqual([1, calls]);
    // The held cover is used once: asking again goes to the provider and is counted.
    await storeReleaseCover(alice, TRACK);
    expect([await counted(), fetchImpl.mock.calls.length]).toEqual([2, calls * 2]);
    // Another owner's lookup is not theirs to use.
    await lookUpRelease(alice, TRACK);
    await storeReleaseCover(bob, TRACK);
    expect(fetchImpl.mock.calls.length).toBe(calls * 4);
  });

  it("refuses another owner's picture as the album cover, in a publish and a draft", async () => {
    await providers();
    const { url } = await storeReleaseCover(bob, TRACK);
    await expect(publish(presave(1, { thumbnail: url }))).rejects.toThrow();
    await expect(svc.saveDraft(alice, profileId, { expectedRevision: revision, patch: patch([presave(1, { thumbnail: url })]) })).rejects.toThrow();
    const own = await storeReleaseCover(alice, TRACK);
    await publish(presave(1, { thumbnail: own.url }));
  });
});
