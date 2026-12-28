import { beforeAll, describe, expect, it } from "vitest";
import * as svc from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";

/**
 * /robots.txt, /sitemap.xml and a page's structured data over real HTTP against `next start`. The server keeps the
 * sitemap's list for up to an hour, so the pages exist before the first request for it.
 */
const BASE = process.env.E2E_BASE_URL!;
let ip = 1;
let ownerId = "";
let profileId = "";

async function get(path: string, init: RequestInit = {}) {
  const res = await fetch(`${BASE}${path}`, { redirect: "manual", ...init, headers: { "x-forwarded-for": `198.18.7.${ip++ % 250}` } });
  return { res, text: await res.text() };
}
const publish = async (patch: object) => {
  const [{ r }] = (await testSql()`select draft_revision as r from profiles where id = ${profileId}`) as unknown as { r: number }[];
  return svc.publishProfile(ownerId, profileId, { expectedRevision: r, patch: { header: { displayName: "Ann </script><script>alert(1)</script>", bio: "Bio" }, seo: { noindex: false }, ...patch } });
};
const jsonLd = (html: string) => [...html.matchAll(/<script type="application\/ld\+json">([^<]*)<\/script>/g)].map((m) => JSON.parse(m[1]));

beforeAll(async () => {
  await resetDatabase();
  ({ userId: ownerId } = await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" }));
  ({ id: profileId } = await svc.createProfile(ownerId, { handle: "ann", label: "ann", displayName: "Ann" }));
  await publish({ about: "I bake." });
  const hidden = await svc.createProfile(ownerId, { handle: "hidden", label: "hidden", displayName: "Hidden" });
  await svc.publishProfile(ownerId, hidden.id, { expectedRevision: 0, patch: { header: { displayName: "Hidden", bio: "" }, seo: { noindex: true } } });
});

describe("search files", () => {
  it("serves robots.txt without a sitemap, and no sitemap, until an administrator turns it on", async () => {
    const { res, text } = await get("/robots.txt");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("text/plain; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(text).toContain("Disallow: /dashboard/");
    expect(text).not.toContain("Sitemap");
    expect((await get("/sitemap.xml")).res.status).toBe(404);
  });

  it("serves both at once when it is on, and stops at once when it is off", async () => {
    await setSetting("site.sitemapEnabled", true, ownerId);
    expect((await get("/robots.txt")).text).toContain(`Sitemap: ${BASE}/sitemap.xml`);
    const { res, text } = await get("/sitemap.xml");
    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/xml; charset=utf-8");
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(res.headers.getSetCookie()).toEqual([]);
    expect([...text.matchAll(/<loc>([^<]*)<\/loc>/g)].map((m) => m[1])).toEqual([`${BASE}/ann`]);
    expect((await get("/sitemap.xml", { method: "HEAD" })).res.status).toBe(200);
    await setSetting("site.sitemapEnabled", false, ownerId);
    expect((await get("/sitemap.xml")).res.status).toBe(404);
    expect((await get("/robots.txt")).text).not.toContain("Sitemap");
  });
});

describe("structured data on the public page", () => {
  it("describes the page's owner, with nothing an owner typed able to leave the script", async () => {
    const { text } = await get("/ann");
    expect(jsonLd(text)).toEqual([
      {
        "@context": "https://schema.org",
        "@type": "ProfilePage",
        url: `${BASE}/ann`,
        mainEntity: { "@type": "Person", name: "Ann </script><script>alert(1)</script>", alternateName: "ann", description: "I bake." },
      },
    ]);
    expect(text).not.toContain("<script>alert(1)");
    expect(text).toContain("I bake.");
  });

  it("follows what the owner chose, and is left out of a hidden page", async () => {
    await publish({ subject: "business", aboutAccount: false });
    const { text } = await get("/ann");
    expect(jsonLd(text)[0].mainEntity).toMatchObject({ "@type": "Organization", description: "Bio" });
    // The About text goes nowhere while its pop-up is off.
    expect(text).not.toContain("I bake.");
    await publish({ seo: { noindex: true } });
    expect(jsonLd((await get("/ann")).text)).toEqual([]);
  });
});
