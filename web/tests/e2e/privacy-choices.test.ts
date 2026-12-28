import { beforeAll, describe, expect, it } from "vitest";
import * as svc from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";

/**
 * Privacy choices over real HTTP against the production server: the banner is in the page's HTML only for a visitor it
 * should ask, visitors never get each other's answer, no page sets a cookie, and the plain form works without JavaScript.
 */
const BASE = process.env.E2E_BASE_URL!;
const PASSWORD = "correct-horse-battery";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const BANNER = 'class="pp-consent"';
let ip = 1;
const nextIp = () => `198.18.61.${ip++ % 250}`;
let admin = "";
let profileId = "";

const page = (path: string, headers: Record<string, string> = {}) => fetch(`${BASE}${path}`, { redirect: "manual", headers: { "user-agent": BROWSER, "x-forwarded-for": nextIp(), ...headers } });
const save = (body: Record<string, string>, headers: Record<string, string> = {}) =>
  fetch(`${BASE}/api/choices`, { method: "POST", redirect: "manual", headers: { origin: BASE, "sec-fetch-site": "same-origin", ...headers }, body: new URLSearchParams(body) });
const views = async () => Number((await testSql()`select count(*)::int as n from analytics_events where profile_id = ${profileId}`)[0].n);

beforeAll(async () => {
  await resetDatabase();
  ({ userId: admin } = await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD }));
  const res = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": nextIp() },
    body: JSON.stringify({ name: "Alice", email: "alice-choices@example.com", password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  const [{ id }] = (await testSql()`select id from users where email = 'alice-choices@example.com'`) as unknown as { id: string }[];
  ({ id: profileId } = await svc.createProfile(id, { handle: "choices", label: "Choices", displayName: "Choices page" }));
  await svc.publishProfile(id, profileId, { expectedRevision: 0, patch: { header: { displayName: "Choices page", bio: "" }, seo: { noindex: false }, blocks: [] } });
});

describe("the banner in the page", () => {
  it("is there for a new visitor, before the page's content, and the page sets no cookie and stays private", async () => {
    const res = await page("/choices");
    const html = await res.text();
    expect(html).toContain(BANNER);
    expect(html.indexOf(BANNER)).toBeLessThan(html.indexOf("<main"));
    expect(html).toContain('name="back" value="/choices"');
    expect(res.headers.getSetCookie()).toEqual([]);
    expect(res.headers.get("cache-control")).toMatch(/private.*no-store/);
  });

  it("follows each visitor's own answer, also for many at once", async () => {
    const visitors: [Record<string, string>, boolean][] = [
      [{}, true],
      [{ cookie: "covalink-choices=1.yy" }, false],
      [{ cookie: "covalink-choices=1.nn" }, false],
      [{ cookie: "covalink-choices=1.--" }, false],
      [{ cookie: "covalink-choices=99.yy" }, true],
      [{ "sec-gpc": "1" }, false],
      [{ "sec-gpc": "0" }, true],
    ];
    const seen = await Promise.all([...visitors, ...visitors, ...visitors].map(async ([headers, shown]) => [(await (await page("/choices", headers)).text()).includes(BANNER), shown]));
    expect(seen.filter(([is, should]) => is !== should)).toEqual([]);
  });

  it("isn't there while the administrator has it off", async () => {
    await setSetting("site.cookieBanner", false, admin);
    expect(await (await page("/choices")).text()).not.toContain(BANNER);
    await setSetting("site.cookieBanner", true, admin);
    expect(await (await page("/choices")).text()).toContain(BANNER);
  });

  it("isn't on the start page or a page that doesn't exist", async () => {
    for (const path of ["/", "/nobody-here", "/login"]) expect(await (await page(path)).text(), path).not.toContain(BANNER);
  });
});

describe("saving", () => {
  it("works as a plain form: back to the page, which no longer asks", async () => {
    const res = await save({ back: "/choices", c: "nn" });
    expect(res.status).toBe(303);
    expect(new URL(res.headers.get("location")!, BASE).pathname).toBe("/choices");
    const [cookie] = res.headers.getSetCookie();
    expect(cookie).toBe("covalink-choices=1.nn; Path=/; Max-Age=15552000; SameSite=Lax");
    expect(await (await page("/choices", { cookie: cookie.split(";")[0] })).text()).not.toContain(BANNER);
  });

  it("is refused from another origin and for another method", async () => {
    const res = await save({ c: "yy" }, { origin: "https://evil.example", "sec-fetch-site": "cross-site" });
    expect(res.status).toBe(403);
    expect(res.headers.getSetCookie()).toEqual([]);
    expect((await page("/api/choices")).status).toBe(405);
  });

  it("stops a refused visitor's views from being counted", async () => {
    const view = (headers: Record<string, string>) =>
      fetch(`${BASE}/api/v`, { method: "POST", headers: { origin: BASE, "sec-fetch-site": "same-origin", "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": nextIp(), ...headers }, body: JSON.stringify({ p: profileId }) });
    const before = await views();
    expect((await view({ cookie: "covalink-choices=1.yn" })).status).toBe(204);
    expect((await view({ "sec-gpc": "1" })).status).toBe(204);
    expect(await views()).toBe(before);
    await view({ cookie: "covalink-choices=1.--" });
    expect(await views()).toBe(before + 1);
  });
});
