import { describe, expect, it, vi } from "vitest";
vi.mock("@/lib/env", () => ({ env: () => ({ BETTER_AUTH_SECRET: "unit-test-secret-unit-test-secret" }) }));
import { socialDestination } from "@/features/blocks/social-platforms";
import { FILLABLE_PLATFORMS, kitProfileHref, mediaKitSchema, type KitPlatform } from "@/features/media-kit/kit";
import { followersFromBluesky, followersFromMeta, followersFromTikTok, isReadCount, parseCount, READ_LIMITS, readProfileCount, READERS, signCount } from "@/features/media-kit/profile-count";

/** "Fill from profile": which addresses may be requested, and reading the count out of what comes back. No live sites. */
const link = (p: KitPlatform, url: string) => socialDestination(p, url)!;
const reply = (body: string, init: ResponseInit = {}) => new Response(body, { status: 200, ...init });
const META = (d: string) => `<html><head><meta property="og:title" content="x"><meta property="og:description" content="${d}" /></head></html>`;

describe("reading a count", () => {
  it.each([
    ["104M", 104_000_000],
    ["12.8K", 12_800],
    ["1.2b", 1_200_000_000],
    ["28,731,045", 28_731_045],
    ["2 700 000", 2_700_000],
    ["96", 96],
  ])("%s", (raw, n) => expect(parseCount(raw)).toBe(n));
  it.each(["", "many", "1,23", "1.234", "12.8.1K", "99B"])("not a count: %s", (raw) => expect(parseCount(raw)).toBeNull());

  it("finds followers in each platform's page, and nothing in a login page", () => {
    expect(followersFromMeta(META("104M Followers, 96 Following, 5,060 Posts - See Instagram photos and videos from NASA (&#064;nasa)"))).toBe(104_000_000);
    expect(followersFromMeta(META("NASA - National Aeronautics and Space Administration. 28,731,045 followers &#xb7; 62,181 talking about this."))).toBe(28_731_045);
    expect(followersFromMeta(`<meta name='description' content='12.8M Followers &#x2022; 173 Threads'>`)).toBe(12_800_000);
    expect(followersFromMeta(META("Log in to see photos and videos from friends."))).toBeNull();
    expect(followersFromTikTok('{"suggested":[{"followerCount":1}],"webapp.user-detail":{"userInfo":{"stats":{"followerCount":2700000,"followingCount":5}}}}')).toBe(2_700_000);
    expect(followersFromTikTok('{"suggested":[{"followerCount":1}]}')).toBeNull();
    expect(followersFromTikTok("<title>Verify</title>")).toBeNull();
    expect(followersFromBluesky('{"handle":"a.b","followersCount":42}')).toBe(42);
    expect(followersFromBluesky('{"error":"InvalidRequest"}')).toBeNull();
    expect(followersFromBluesky("not json")).toBeNull();
  });
});

it("stays fast on a hostile page as large as the size limit", () => {
  const started = performance.now();
  for (const body of ["<meta".repeat(400_000), META("1 ".repeat(1_000_000)), META("1" + " ".repeat(2_000_000)), META("1".repeat(2_000_000))]) expect(followersFromMeta(body)).toBeNull();
  expect(performance.now() - started).toBeLessThan(2_000);
});

it("a signature holds only for the number, link and day that were read", () => {
  const read = { platform: "instagram" as const, url: "https://instagram.com/sol", followers: 5, asOf: "2026-01-01" };
  const proof = signCount(read);
  expect(isReadCount({ ...read, proof })).toBe(true);
  for (const other of [{ followers: 6 }, { url: "https://instagram.com/luna" }, { asOf: "2026-01-02" }, { platform: "threads" as const }, { proof: "" }, { proof: "0".repeat(64) }]) {
    expect(isReadCount({ ...read, proof, ...other }), JSON.stringify(other)).toBe(false);
  }
});

describe("the request", () => {
  it("offers exactly the platforms that have a reader", () => {
    expect([...FILLABLE_PLATFORMS].sort()).toEqual(Object.keys(READERS).sort());
  });

  it.each<[KitPlatform, string, string | null]>([
    ["instagram", "https://instagram.com/nasa?igsh=abc", "https://www.instagram.com/nasa/"],
    ["instagram", "https://instagram.com/p/Cxyz", null],
    ["instagram", "https://instagram.com/a%2F..%2Fb", null],
    ["threads", "https://threads.net/@nasa", "https://www.threads.com/@nasa"],
    ["facebook", "https://fb.com/NASA", "https://www.facebook.com/NASA"],
    ["facebook", "https://facebook.com/profile.php?id=100064", "https://www.facebook.com/profile.php?id=100064"],
    ["facebook", "https://facebook.com/profile.php?id=1%26x=1", null],
    ["tiktok", "https://tiktok.com/@nasa/video/1", "https://www.tiktok.com/@nasa"],
    ["tiktok", "https://tiktok.com/nasa", null],
    ["bluesky", "https://bsky.app/profile/bsky.app", "https://public.api.bsky.app/xrpc/app.bsky.actor.getProfile?actor=bsky.app"],
    ["bluesky", "https://bsky.app/search?q=x", null],
  ])("%s %s → %s", (p, url, target) => expect(READERS[p]!.target(link(p, url))).toBe(target));

  it("asks once, signed out, and returns the count", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(reply(META("5 Followers")));
    expect(await readProfileCount("instagram", link("instagram", "https://instagram.com/sol"), fetcher)).toBe(5);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [url, init] = fetcher.mock.calls[0];
    expect(String(url)).toBe("https://www.instagram.com/sol/");
    expect(init).toMatchObject({ redirect: "manual" });
    expect(new Headers(init!.headers).has("cookie")).toBe(false);
  });

  it("never asks for a platform without a reader or a link that names no profile", async () => {
    const fetcher = vi.fn<typeof fetch>();
    expect(await readProfileCount("youtube", link("youtube", "https://youtube.com/@sol"), fetcher)).toBeNull();
    expect(await readProfileCount("instagram", link("instagram", "https://instagram.com/explore"), fetcher)).toBeNull();
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("follows redirects only within the platform, over https, and only a few", async () => {
    const to = (location: string) => reply("", { status: 302, headers: { location } });
    const ok = vi.fn<typeof fetch>().mockResolvedValueOnce(to("https://www.threads.net/@sol")).mockResolvedValueOnce(reply(META("7 Followers")));
    expect(await readProfileCount("threads", link("threads", "https://threads.net/@sol"), ok)).toBe(7);
    for (const bad of ["http://www.threads.com/@sol", "https://127.0.0.1/", "http://169.254.169.254/latest", "https://threads.com.evil.example/@sol", "https://old.threads.com/@sol", "https://www.threads.com:8443/@sol", `https://u:p${"@"}www.threads.com/@sol`]) {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValueOnce(to(bad)).mockResolvedValue(reply(META("9 Followers")));
      expect(await readProfileCount("threads", link("threads", "https://threads.net/@sol"), fetcher), bad).toBeNull();
      expect(fetcher).toHaveBeenCalledTimes(1);
    }
    const loop = vi.fn<typeof fetch>().mockImplementation(async () => to("/@sol"));
    expect(await readProfileCount("threads", link("threads", "https://threads.net/@sol"), loop)).toBeNull();
    expect(loop).toHaveBeenCalledTimes(READ_LIMITS.maxRedirects + 1);
  });

  it("gives up on an error page, and reads no further than the size limit", async () => {
    expect(await readProfileCount("tiktok", link("tiktok", "https://tiktok.com/@sol"), vi.fn<typeof fetch>().mockResolvedValue(reply('"followerCount":5', { status: 403 })))).toBeNull();
    let pulled = 0;
    const endless = new ReadableStream<Uint8Array>({
      pull(c) {
        pulled += 65_536;
        c.enqueue(new Uint8Array(65_536).fill(32));
      },
    });
    expect(await readProfileCount("tiktok", link("tiktok", "https://tiktok.com/@sol"), vi.fn<typeof fetch>().mockResolvedValue(new Response(endless)))).toBeNull();
    expect(pulled).toBeLessThanOrEqual(READ_LIMITS.maxBytes + 2 * 65_536);
  });
});

describe("the kit's profile links", () => {
  const row = { platform: "instagram", followers: 5, asOf: "2026-01-01" };
  const parse = (extra: object) => mediaKitSchema.safeParse({ platforms: [{ ...row, ...extra }] });
  it("are optional, so kits saved before still load as self-reported", () => {
    const old = parse({});
    expect(old.success && old.data.platforms[0]).toMatchObject({ url: "", source: "typed" });
  });
  it("must be the platform's own https address, and a filled count needs one", () => {
    expect(parse({ url: "https://instagram.com/sol", source: "profile" }).success).toBe(true);
    for (const url of ["https://example.com/sol", "http://instagram.com/sol", "javascript:alert(1)"]) expect(parse({ url }).success, url).toBe(false);
    expect(parse({ source: "profile" }).success).toBe(false);
    expect(kitProfileHref({ platform: "instagram", url: "instagram.com/sol" })).toBe("https://instagram.com/sol");
    expect(kitProfileHref({ platform: "instagram", url: "" })).toBeNull();
  });
});
