import { NextRequest } from "next/server";
import { describe, expect, it, vi } from "vitest";

const envValues = vi.hoisted(() => ({ APP_URL: "https://covalink.example", SHORT_LINK_DOMAIN: "short.example" as string | undefined }));
vi.mock("@/lib/env", () => ({ env: () => envValues }));
vi.mock("@/features/profiles/live-check", () => ({ checkLiveProfile: async () => null }));
vi.mock("@/features/media-kit/live", () => ({ isMediaKitLive: async (handle: string) => handle === "shared" }));

import { mediaKitSchema, orderedPlatforms, readMediaKit } from "@/features/media-kit/kit";
import { isShortLinkAddress, requestHost, shortLinkBase, shortLinkHost } from "@/features/short-links/host";
import { normalizeSlug, randomSlug, shortLinkCreateSchema, shortLinkUpdateSchema, SLUG_PATTERN } from "@/features/short-links/slug";
import { proxy } from "@/proxy";

const req = (url: string) => new NextRequest(url, { headers: { host: new URL(url).host } });

describe("short-link endings", () => {
  it("accept lowercase letters, digits and inner hyphens, 1 to 40 characters", () => {
    for (const ok of ["a", "summer-sale", "x2", "a".repeat(40)]) expect(SLUG_PATTERN.test(ok)).toBe(true);
    for (const bad of ["", "-a", "a-", "A", "a_b", "a.b", "a/b", "favicon.ico", "a".repeat(41)]) expect(SLUG_PATTERN.test(bad)).toBe(false);
    expect(normalizeSlug("  Summer Sale ")).toBe("summer-sale");
  });

  it("random endings use 7 symbols without look-alikes, evenly", () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 400; i++) for (const ch of randomSlug()) counts.set(ch, (counts.get(ch) ?? 0) + 1);
    expect([...counts.keys()].every((c) => "23456789abcdefghjkmnpqrstuvwxyz".includes(c))).toBe(true);
    expect(randomSlug()).toMatch(/^[a-z2-9]{7}$/);
    // Bytes from the uneven top of the range (248–255) are skipped instead of wrapping onto the first symbols.
    let n = 0;
    expect(randomSlug((len) => Uint8Array.from({ length: len }, () => (n++ % 2 ? 250 : 0)))).toBe("2222222");
  });

  it("only web addresses can be shortened, and labels are plain text", () => {
    expect(shortLinkCreateSchema.safeParse({ url: "https://example.com/x", slug: "", label: "" }).success).toBe(true);
    for (const url of ["javascript:alert(1)", "data:text/html,x", "/relative", "https:evil.com", "ftp://example.com", ""]) {
      expect(shortLinkCreateSchema.safeParse({ url, slug: "", label: "" }).success).toBe(false);
    }
    expect(shortLinkUpdateSchema.safeParse({ url: "https://example.com", label: "a\nb" }).success).toBe(false);
    expect(shortLinkUpdateSchema.safeParse({ url: "https://example.com", label: "x".repeat(61) }).success).toBe(false);
    expect(shortLinkCreateSchema.safeParse({ url: "https://example.com", slug: "x", label: "", extra: 1 }).success).toBe(false);
  });
});

describe("the short domain", () => {
  it("serves short links at its root, and APP_URL under /s/ when there is none", () => {
    expect(shortLinkHost()).toBe("short.example");
    expect(shortLinkBase()).toBe("https://short.example/");
    envValues.SHORT_LINK_DOMAIN = "covalink.example";
    expect(shortLinkHost()).toBeUndefined();
    expect(shortLinkBase()).toBe("https://covalink.example/s/");
    envValues.SHORT_LINK_DOMAIN = undefined;
    expect(shortLinkBase()).toBe("https://covalink.example/s/");
    envValues.SHORT_LINK_DOMAIN = "short.example";
    expect(requestHost(new Headers({ host: "Short.Example:443" }))).toBe("short.example");
  });

  it("a destination can't be another short link on this site or the short domain", () => {
    for (const url of ["https://covalink.example/s/x", "https://covalink.example/S/x", "https://covalink.example/s", "https://short.example/x", "https://short.example./x", "https://covalink.example/%73/x", "https://covalink.example//s/x"]) {
      expect(isShortLinkAddress(url), url).toBe(true);
    }
    for (const url of ["https://covalink.example/alice", "https://covalink.example/sale", "https://example.com/s/x"]) expect(isShortLinkAddress(url), url).toBe(false);
  });

  it("rewrites /{ending} to the redirect, sends the bare domain to the site, and serves nothing else", async () => {
    const link = await proxy(req("https://short.example/Summer"));
    expect(link.headers.get("x-middleware-rewrite")).toBe("https://short.example/s/summer");
    const root = await proxy(req("https://short.example/"));
    expect(root.status).toBe(307);
    expect(root.headers.get("location")).toBe("https://covalink.example/");
    // (/api/media isn't matched by the proxy at all; see config.matcher.)
    for (const path of ["/dashboard", "/login", "/dashboard/profiles", "/admin/users", "/a.b", "/robots.txt", "/sitemap.xml", "/-x", "/api/auth/get-session", "/go/a/b", "/media/x", "/auth/subscribe/confirm", "/s/x"]) {
      const res = await proxy(req(`https://short.example${path}`));
      if (path === "/dashboard" || path === "/login") expect(res.headers.get("x-middleware-rewrite")).toMatch(/\/s\/(dashboard|login)$/);
      else expect(res.status, path).toBe(404);
    }
  });

  it("a media kit address is a real 404 unless it's shared, and cosmetic handle variants redirect", async () => {
    expect((await proxy(req("https://covalink.example/private/media-kit"))).status).toBe(404);
    expect((await proxy(req("https://covalink.example/shared/media-kit"))).headers.get("x-middleware-next")).toBe("1");
    const moved = await proxy(req("https://covalink.example/@Shared/media-kit"));
    expect(moved.status).toBe(308);
    expect(moved.headers.get("location")).toBe("https://covalink.example/shared/media-kit");
    expect((await proxy(req("https://covalink.example/%E0%A4%A/media-kit"))).status).toBe(404);
  });

  it("a trailing dot in the host is the same short domain", async () => {
    const res = await proxy(new NextRequest("https://short.example/login/x", { headers: { host: "short.example." } }));
    expect(res.status).toBe(404);
  });

  it("leaves the main site alone", async () => {
    expect((await proxy(req("https://covalink.example/"))).headers.get("x-middleware-next")).toBe("1");
    for (const path of ["/api/health", "/media/x", "/s/media-kit", "/go/a/b"]) expect((await proxy(req(`https://covalink.example${path}`))).headers.get("x-middleware-next"), path).toBe("1");
    expect((await proxy(req("https://covalink.example/dashboard"))).status).toBe(307);
  });
});

describe("media kit settings", () => {
  const kit = { ready: true, platforms: [{ platform: "tiktok", followers: 10, asOf: "2026-01-01" }, { platform: "instagram", followers: 5, asOf: "2026-01-01" }], primary: "instagram" };

  it("defaults to private and empty, and reads unreadable stored values as empty", () => {
    expect(readMediaKit(null)).toMatchObject({ ready: false, shared: false, platforms: [], periodDays: 28 });
    expect(readMediaKit({ shared: "yes" })).toMatchObject({ shared: false });
    expect(orderedPlatforms(mediaKitSchema.parse(kit)).map((p) => p.platform)).toEqual(["instagram", "tiktok"]);
  });

  it("refuses duplicate platforms, a main account that isn't listed, future dates and bad numbers", () => {
    const bad = (patch: object) => mediaKitSchema.safeParse({ ...kit, ...patch }).success;
    expect(bad({})).toBe(true);
    expect(bad({ platforms: [kit.platforms[0], kit.platforms[0]], primary: "tiktok" })).toBe(false);
    expect(bad({ primary: "youtube" })).toBe(false);
    expect(bad({ platforms: [{ ...kit.platforms[1], asOf: "2999-01-01" }] })).toBe(false);
    expect(bad({ platforms: [{ ...kit.platforms[1], followers: 1.5 }] })).toBe(false);
    expect(bad({ platforms: [{ ...kit.platforms[1], engagement: 101 }] })).toBe(false);
    expect(bad({ platforms: [{ ...kit.platforms[1], engagement: 5.25 }] })).toBe(false);
    expect(bad({ platforms: [{ ...kit.platforms[1], platform: "myspace" }] })).toBe(false);
    expect(bad({ periodDays: 7 })).toBe(false);
    expect(bad({ email: "not-an-email" })).toBe(false);
    expect(bad({ intro: "tab\there" })).toBe(false);
    expect(bad({ intro: "two\nlines" })).toBe(true);
  });
});
