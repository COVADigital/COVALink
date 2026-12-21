import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Short links and the media kit: owner-scoped actions over the real database, and the public redirect. */
const session = vi.hoisted(() => ({ user: null as null | { id: string; name: string; email: string; emailVerified: boolean; role: "user" } }));
vi.mock("@/lib/auth/session", () => ({ getCurrentUser: async () => session.user, resolveSessionUser: async () => session.user }));
// `after` runs its work once the response is sent; here it is collected so a test can wait for it.
const pending = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  connection: async () => {},
  after: (fn: () => unknown) => void pending.push(Promise.resolve().then(fn)),
}));
const flush = () => Promise.all(pending.splice(0));
vi.mock("next/cache", async (importOriginal) => ({ ...(await importOriginal<typeof import("next/cache")>()), cacheTag: vi.fn(), cacheLife: vi.fn(), revalidatePath: vi.fn() }));

import { GET, HEAD } from "@/app/s/[slug]/route";
import { consumeAttempt } from "@/features/account/throttle";
import { fillFromProfileAction, saveMediaKitAction } from "@/features/media-kit/actions";
import { FILL_ATTEMPTS } from "@/features/media-kit/profile-count";
import { getInsights } from "@/features/analytics/service";
import { kitStats } from "@/features/media-kit/stats";
import * as svc from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { archiveShortLinkAction, createShortLinkAction, deleteShortLinkAction, updateShortLinkAction } from "@/features/short-links/actions";
import { listShortLinks, SHORT_LINK_LIMITS } from "@/features/short-links/service";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0 Safari/537.36";
let owner = "";
let alice = "";
let bob = "";
let profileId = "";
let bobProfile = "";
const as = (id: string | null) => {
  session.user = id ? { id, name: id, email: `${id}@example.com`, emailVerified: true, role: "user" } : null;
};
const idOf = async (email: string) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
const visit = (slug: string, method: "GET" | "HEAD" = "GET", headers: Record<string, string> = { "user-agent": UA }) =>
  (method === "GET" ? GET : HEAD)(new Request(`${TEST_APP_URL}/s/${slug}`, { method, headers }), { params: Promise.resolve({ slug }) } as RouteContext<"/s/[slug]">);
const make = (input: Record<string, unknown>, pid = profileId) => createShortLinkAction({ profileId: pid, input: { slug: "", label: "", ...input } });

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [owner, alice, bob] = await Promise.all(["owner@example.com", "alice@example.com", "bob@example.com"].map(idOf));
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  ({ id: bobProfile } = await svc.createProfile(bob, { handle: "bobby", label: "Bob", displayName: "Bob" }));
});

describe("short links", () => {
  it("are made only by the profile's owner, with a custom or random ending, and only for web addresses", async () => {
    as(null);
    expect((await make({ url: "https://example.com" })).ok).toBe(false);
    as(bob);
    expect(await make({ url: "https://example.com" })).toMatchObject({ ok: false });
    as(alice);
    expect(await make({ url: "javascript:alert(1)" })).toMatchObject({ ok: false, fieldErrors: { url: expect.any(Array) } });
    expect(await make({ url: "https://example.com", slug: "-bad" })).toMatchObject({ ok: false, fieldErrors: { slug: expect.any(Array) } });
    expect(await make({ url: "https://example.com/a", slug: " Summer Sale " })).toEqual({ ok: true, data: { id: expect.any(String), slug: "summer-sale" } });
    const random = await make({ url: "https://example.com/b" });
    expect(random.ok && random.data.slug).toMatch(/^[23456789abcdefghjkmnpqrstuvwxyz]{7}$/);
    as(bob);
    expect(await make({ url: "https://example.com/c", slug: "summer-sale" }, bobProfile)).toMatchObject({ ok: false, fieldErrors: { slug: expect.any(Array) } });
    expect(await testSql()`select count(*)::int as n from short_links`).toEqual([{ n: 2 }]);
  });

  it("redirect with no-store, count visitor GETs per day, and never count HEAD, bots or prefetches", async () => {
    as(alice);
    await make({ url: "https://example.com/landing?x=1", slug: "go-now" });
    const res = await visit("GO-NOW");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("https://example.com/landing?x=1");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-robots-tag")).toBe("noindex, nofollow");
    expect((await visit("go-now", "HEAD")).status).toBe(302);
    expect((await visit("go-now", "GET", { "user-agent": "Googlebot/2.1" })).status).toBe(302);
    expect((await visit("go-now", "GET", { "user-agent": UA, "sec-purpose": "prefetch" })).status).toBe(302);
    await visit("go-now");
    await flush();
    const [link] = await listShortLinks(alice, profileId);
    expect(link.clicks).toEqual({ total: 2, last7: 2, last28: 2 });
    expect(await testSql()`select count(*)::int as n from short_link_clicks`).toEqual([{ n: 1 }]);
    // Insights lists them apart from the page's own clicks.
    const insights = await getInsights(alice, profileId);
    expect(insights.shortLinks).toEqual({ clicks: 2, top: [{ slug: "go-now", label: "", clicks: 2 }] });
    expect(insights.totals.clicks).toBe(0);
    await expect(listShortLinks(bob, profileId)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("stop redirecting when archived, when the owner is banned, when turned off, or when the stored address is unsafe", async () => {
    as(alice);
    const made = await make({ url: "https://example.com", slug: "live" });
    const linkId = made.ok ? made.data.id : "";
    for (const slug of ["nope", "a/b", "x".repeat(41)]) expect((await visit(slug)).status).toBe(404);

    expect(await archiveShortLinkAction({ profileId, linkId, archived: true })).toEqual({ ok: true, data: undefined });
    expect((await visit("live")).status).toBe(404);
    await archiveShortLinkAction({ profileId, linkId, archived: false });
    expect((await visit("live")).status).toBe(302);

    await testSql()`update users set banned = true where id = ${alice}`;
    expect((await visit("live")).status).toBe(404);
    await testSql()`update users set banned = false where id = ${alice}`;

    await setSetting("shortLinks.enabled", false, owner);
    expect((await visit("live")).status).toBe(404);
    expect(await make({ url: "https://example.com/new" })).toMatchObject({ ok: false, error: expect.stringContaining("turned off") });
    const [off] = await listShortLinks(alice, profileId);
    expect(await updateShortLinkAction({ profileId, linkId: off.id, input: { url: "https://example.com/elsewhere" } })).toMatchObject({ ok: false, error: expect.stringContaining("turned off") });
    expect((await listShortLinks(alice, profileId))[0].url).toBe(off.url);
    await setSetting("shortLinks.enabled", true, owner);

    await testSql()`update short_links set url = 'javascript:alert(1)' where id = ${linkId}`;
    expect((await visit("live")).status).toBe(404);
  });

  it("edit and archive only the owner's links; delete only archived ones", async () => {
    as(alice);
    const made = await make({ url: "https://example.com", slug: "edit-me" });
    const linkId = made.ok ? made.data.id : "";
    as(bob);
    expect(await updateShortLinkAction({ profileId, linkId, input: { url: "https://evil.example" } })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await updateShortLinkAction({ profileId: bobProfile, linkId, input: { url: "https://evil.example" } })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await archiveShortLinkAction({ profileId, linkId, archived: true })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    expect(await deleteShortLinkAction({ profileId, linkId })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    as(alice);
    expect(await updateShortLinkAction({ profileId, linkId, input: { url: "https://example.org/new", label: "Bio" } })).toEqual({ ok: true, data: undefined });
    expect((await visit("edit-me")).headers.get("location")).toBe("https://example.org/new");
    expect(await deleteShortLinkAction({ profileId, linkId })).toMatchObject({ ok: false, code: "CONFLICT" });
    await archiveShortLinkAction({ profileId, linkId, archived: true });
    expect(await deleteShortLinkAction({ profileId, linkId })).toEqual({ ok: true, data: undefined });
    expect(await listShortLinks(alice, profileId)).toEqual([]);
    expect((await visit("edit-me")).status).toBe(404);
    // The ending is retired: nobody, not even the owner, can point it somewhere new.
    as(bob);
    expect(await make({ url: "https://evil.example", slug: "edit-me" }, bobProfile)).toMatchObject({ ok: false, fieldErrors: { slug: expect.any(Array) } });
    expect(await testSql()`select url, label, deleted_at is not null as deleted from short_links where id = ${linkId}`).toEqual([{ url: "", label: "", deleted: true }]);
    expect(await updateShortLinkAction({ profileId, linkId, input: { url: "https://example.org" } })).toMatchObject({ ok: false, code: "NOT_FOUND" });
  });

  it("refuse endings the site uses for its own pages", async () => {
    as(alice);
    expect(await make({ url: "https://example.com", slug: "login" })).toMatchObject({ ok: false, fieldErrors: { slug: expect.any(Array) } });
  });

  it("limit how many links an owner makes per hour, across their profiles and parallel requests", async () => {
    as(alice);
    const { id: second } = await svc.createProfile(alice, { handle: "alice2", label: "Alice 2", displayName: "Alice" });
    const results = await Promise.all(
      Array.from({ length: SHORT_LINK_LIMITS.perHour + 5 }, (_, i) => make({ url: `https://example.com/${i}` }, i % 2 ? second : profileId)),
    );
    expect(results.filter((r) => r.ok)).toHaveLength(SHORT_LINK_LIMITS.perHour);
    expect(results.find((r) => !r.ok)).toMatchObject({ error: expect.stringContaining("last hour") });
    // Deleting links doesn't give the hour's allowance back.
    const ids = (await testSql()`select id, profile_id from short_links`) as unknown as { id: string; profile_id: string }[];
    for (const { id, profile_id } of ids.slice(0, 5)) {
      await archiveShortLinkAction({ profileId: profile_id, linkId: id, archived: true });
      expect(await deleteShortLinkAction({ profileId: profile_id, linkId: id })).toMatchObject({ ok: true });
    }
    expect(await make({ url: "https://example.com/again" })).toMatchObject({ ok: false, error: expect.stringContaining("last hour") });
  });
});

describe("retired endings", () => {
  it("stay retired after the profile or the whole account is deleted, for a custom or a random ending", async () => {
    as(alice);
    const { id: second } = await svc.createProfile(alice, { handle: "alice2", label: "Two", displayName: "Two" });
    await make({ url: "https://example.com/flyer", slug: "flyer" }, second);
    await svc.deleteProfile(alice, second);
    expect(await testSql()`select count(*)::int as n from short_links where slug = 'flyer'`).toEqual([{ n: 0 }]);
    as(bob);
    expect(await make({ url: "https://evil.example", slug: "flyer" }, bobProfile)).toMatchObject({ ok: false, fieldErrors: { slug: expect.any(Array) } });

    as(alice);
    await make({ url: "https://example.com/card", slug: "card-qr" });
    await testSql()`delete from users where id = ${alice}`;
    as(bob);
    expect(await make({ url: "https://evil.example", slug: "card-qr" }, bobProfile)).toMatchObject({ ok: false, fieldErrors: { slug: expect.any(Array) } });
    expect(await testSql()`select slug from retired_short_link_slugs order by slug`).toEqual([{ slug: "card-qr" }, { slug: "flyer" }]);
    expect(await testSql()`select count(*)::int as n from short_links where slug in ('flyer', 'card-qr')`).toEqual([{ n: 0 }]);
    expect(await make({ url: "https://example.com/ok" }, bobProfile)).toMatchObject({ ok: true });
  });
});

describe("fill from profile", () => {
  const ask = (url = "https://instagram.com/sol", platform = "instagram") => fillFromProfileAction({ platform, url });
  const page = () => new Response('<meta property="og:description" content="1,234 Followers, 5 Following">');
  afterEach(() => vi.unstubAllGlobals());

  it("needs a session and the admin setting, and reads only the platform's own address", async () => {
    const fetcher = vi.fn(async () => page());
    vi.stubGlobal("fetch", fetcher);
    as(null);
    expect((await ask()).ok).toBe(false);
    as(alice);
    expect(await ask("https://example.com/sol")).toMatchObject({ ok: false, fieldErrors: { url: expect.any(Array) } });
    expect(await ask("https://youtube.com/@sol", "youtube")).toMatchObject({ ok: false });
    await setSetting("mediaKit.readProfiles", false, owner);
    expect(await ask()).toMatchObject({ ok: false, error: expect.stringContaining("turned off") });
    expect(fetcher).not.toHaveBeenCalled();
    await setSetting("mediaKit.readProfiles", true, owner);
    expect(await ask()).toEqual({ ok: true, data: { followers: 1234, asOf: new Date().toISOString().slice(0, 10), proof: expect.stringMatching(/^[0-9a-f]{64}$/) } });
    expect(String((fetcher.mock.calls as unknown[][])[0][0])).toBe("https://www.instagram.com/sol/");
  });

  it("says to type it in when the platform refuses or times out", async () => {
    as(alice);
    vi.stubGlobal("fetch", vi.fn(async () => { throw new DOMException("timed out", "TimeoutError"); }));
    expect(await ask()).toMatchObject({ ok: false, error: expect.stringContaining("Type it in") });
    vi.stubGlobal("fetch", vi.fn(async () => new Response("Log in", { status: 200 })));
    expect(await ask()).toMatchObject({ ok: false, error: expect.stringContaining("Type it in") });
  });

  it("keeps the label only for a number this server read, unchanged, however it is sent", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => page()));
    as(alice);
    const res = await ask();
    if (!res.ok) throw new Error(res.error);
    const row = { platform: "instagram", url: "https://instagram.com/sol", source: "profile", ...res.data };
    const save = async (over: object) => {
      const saved = await saveMediaKitAction({ profileId, kit: { platforms: [{ ...row, ...over }] } });
      return saved.ok && saved.data.platforms[0];
    };
    expect(await save({})).toMatchObject({ source: "profile", followers: 1234 });
    for (const forged of [{ followers: 999_999 }, { url: "https://instagram.com/nasa" }, { asOf: "2026-01-01" }, { proof: "" }, { proof: "f".repeat(64) }]) {
      expect(await save(forged), JSON.stringify(forged)).toMatchObject({ source: "typed", proof: "" });
    }
    expect((await testSql()`select media_kit->'platforms'->0->>'source' as source from profiles where id = ${profileId}`)[0]).toEqual({ source: "typed" });
  });

  it("is limited for the whole site each hour", async () => {
    const fetcher = vi.fn(async () => page());
    vi.stubGlobal("fetch", fetcher);
    for (let i = 0; i < FILL_ATTEMPTS.siteMax; i++) await consumeAttempt("media-kit-fill:site", FILL_ATTEMPTS.windowSeconds, FILL_ATTEMPTS.siteMax, { refusedExtend: false });
    as(alice);
    expect(await ask()).toMatchObject({ ok: false, error: expect.stringContaining("This site has read many") });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("is limited per account each hour", async () => {
    const fetcher = vi.fn(async () => page());
    vi.stubGlobal("fetch", fetcher);
    as(alice);
    for (let i = 0; i < FILL_ATTEMPTS.max; i++) expect((await ask()).ok).toBe(true);
    expect(await ask()).toMatchObject({ ok: false, error: expect.stringContaining("last hour") });
    expect(fetcher).toHaveBeenCalledTimes(FILL_ATTEMPTS.max);
    as(bob);
    expect((await ask()).ok).toBe(true);
  });
});

describe("media kit", () => {
  const kit = {
    ready: true,
    shared: true,
    intro: "Hi brands",
    platforms: [{ platform: "instagram", followers: 48200, avgViews: 9000, engagement: 5.1, asOf: "2026-12-01" }],
    primary: "instagram",
    rates: [{ label: "Post", price: "$250" }],
    email: "alice@example.com",
    periodDays: 28,
  };
  const stored = async () => ((await testSql()`select media_kit from profiles where id = ${profileId}`)[0] as { media_kit: unknown }).media_kit;

  it("saves only for the owner and only a valid kit", async () => {
    as(bob);
    expect(await saveMediaKitAction({ profileId, kit })).toMatchObject({ ok: false, code: "NOT_FOUND" });
    as(null);
    expect((await saveMediaKitAction({ profileId, kit })).ok).toBe(false);
    as(alice);
    expect(await saveMediaKitAction({ profileId, kit: { ...kit, primary: "tiktok" } })).toMatchObject({ ok: false, fieldErrors: { primary: expect.any(Array) } });
    expect(await saveMediaKitAction({ profileId, kit: { ...kit, platforms: [{ ...kit.platforms[0], followers: -1 }] } })).toMatchObject({
      ok: false,
      fieldErrors: { "platforms.0.followers": expect.any(Array) },
    });
    expect(await saveMediaKitAction({ profileId, kit: { ...kit, email: "x" } })).toMatchObject({ ok: false, fieldErrors: { email: expect.any(Array) } });
    expect(await stored()).toBeNull();
    expect(await saveMediaKitAction({ profileId, kit })).toMatchObject({ ok: true, data: { shared: true, primary: "instagram" } });
    expect(await stored()).toMatchObject({ intro: "Hi brands", platforms: [{ followers: 48200 }] });
  });

  it("stats are the owner's own profile's only", async () => {
    expect(await kitStats(alice, profileId, 28)).toMatchObject({ days: 28, views: 0, clicks: 0, ctr: null, topLinks: [], devices: [] });
    await expect(kitStats(bob, profileId, 28)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });
});
