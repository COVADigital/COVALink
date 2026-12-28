import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));
// `after` runs its work once the response is sent; here it is collected so a test can wait for it.
const pending = vi.hoisted(() => [] as Promise<unknown>[]);
vi.mock("next/server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/server")>()),
  after: (fn: () => unknown) => void pending.push(Promise.resolve().then(fn)),
}));

import { handleViewBeacon } from "@/features/analytics/beacon";
import { handleClick } from "@/features/analytics/click";
import { recordEvent } from "@/features/analytics/ingest";
import { handleUnlock } from "@/features/links/unlock";
import { handleChoices } from "@/features/privacy/save";
import * as svc from "@/features/profiles/service";
import { handleVcard } from "@/features/profiles/vcard-download";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { handleShortLink } from "@/features/short-links/service";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

/** A visitor's privacy choices: saving them, and every way of counting that keeps to them while the page still works. */

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const NO: Record<string, string> = { cookie: "covalink-choices=1.yn" };
const GPC: Record<string, string> = { "sec-gpc": "1" };
let profileId = "";
let ownerId = "";

const counted = async () => {
  await Promise.all(pending.splice(0));
  const [row] = await testSql()`select (select count(*) from analytics_events)::int as events, (select coalesce(sum(clicks), 0) from short_link_clicks)::int as short`;
  return row as { events: number; short: number };
};
const get = (path: string, headers: Record<string, string>) => new Request(`${TEST_APP_URL}${path}`, { headers: { "user-agent": BROWSER, ...headers } });
const post = (path: string, body: object, headers: Record<string, string>) =>
  new Request(`${TEST_APP_URL}${path}`, { method: "POST", headers: { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": "198.51.100.9", ...headers }, body: JSON.stringify(body) });

/** Does everything a visitor can do that is counted, and checks that each thing worked. */
async function visitEverything(headers: Record<string, string>) {
  for (const body of [{ p: profileId }, { p: profileId, k: "shop" }, { p: profileId, k: "press", t: "share" }]) expect((await handleViewBeacon(post("/api/v", body, headers))).status).toBe(204);
  const go = await handleClick(get(`/go/${profileId}/${ID(1)}`, headers), profileId, ID(1), { deadlineMs: 5000 });
  expect(go.headers.get("location")).toBe("https://shop.example.com/");
  expect((await handleUnlock(post("/api/unlock", { p: profileId, b: ID(2), answer: "246810" }, headers), { trustProxy: true, deadlineMs: 5000 })).status).toBe(200);
  expect((await handleVcard(get(`/api/vcard/${profileId}/${ID(3)}`, headers), profileId, ID(3))).status).toBe(200);
  const short = await handleShortLink(get("/s/summer", headers), "summer");
  expect(short.headers.get("location")).toBe("https://summer.example.com/");
}

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  expect((await signUp("alice@example.com")).status).toBe(200);
  ownerId = ((await testSql()`select id from users where email = 'alice@example.com'`)[0] as { id: string }).id;
  ({ id: profileId } = await svc.createProfile(ownerId, { handle: "alice", label: "Alice", displayName: "Alice" }));
  await svc.publishProfile(ownerId, profileId, {
    expectedRevision: 0,
    patch: {
      header: { displayName: "Alice", bio: "" },
      seo: { noindex: false },
      blocks: [
        { id: ID(1), type: "link", visible: true, config: { title: "Shop", url: "https://shop.example.com" } },
        { id: ID(2), type: "video", visible: true, config: { url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", title: "Clip", lock: "code", lockSecret: "246810" } },
        { id: ID(3), type: "contact", visible: true, config: { label: "My details", firstName: "Ana" } },
      ],
    },
  });
  await testSql()`insert into short_links (profile_id, slug, url, label) values (${profileId}, 'summer', 'https://summer.example.com', '')`;
});

describe("counting", () => {
  it("stops everywhere for a visitor who said no, or whose browser does, and everything still works", async () => {
    await visitEverything(NO);
    await visitEverything(GPC);
    expect(await counted()).toEqual({ events: 0, short: 0 });
  });

  it("goes on until a visitor says no, and for one who allowed it here despite Global Privacy Control", async () => {
    await visitEverything({});
    const before = await counted();
    // The view, the share press, the link, the unlock's own rule and the contact card; the shop is closed.
    expect(before.events).toBeGreaterThanOrEqual(4);
    expect(before.short).toBe(1);
    await visitEverything({ ...GPC, cookie: "covalink-choices=1.ny" });
    const after = await counted();
    expect(after.events).toBeGreaterThan(before.events);
    expect(after.short).toBe(2);
  });

  it("says that a visit was declined, a shop visit too", async () => {
    for (const type of ["view", "shop_view", "click"] as const)
      expect(await recordEvent({ type, profileId, ownerId, headers: new Headers({ "user-agent": BROWSER, ...NO }) })).toBe("declined");
  });
});

describe("POST /api/choices", () => {
  const save = (body: string, headers: Record<string, string> = {}) =>
    handleChoices(new Request(`${TEST_APP_URL}/api/choices`, { method: "POST", headers: { origin: TEST_APP_URL, "content-type": "application/x-www-form-urlencoded;charset=UTF-8", ...headers }, body }));
  const cookies = (res: Response) => res.headers.getSetCookie();

  it("keeps a choice for 180 days, and closing without one only for the browser session", async () => {
    const res = await save("c=ny");
    expect(res.status).toBe(204);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(cookies(res)).toEqual(["covalink-choices=1.ny; Path=/; Max-Age=15552000; SameSite=Lax"]);
    expect(cookies(await save("c=--"))).toEqual(["covalink-choices=1.--; Path=/; SameSite=Lax"]);
    expect(cookies(await save("c=--", NO))).toEqual(["covalink-choices=1.yn; Path=/; Max-Age=15552000; SameSite=Lax"]);
    expect(cookies(await save("c=n-", NO))).toEqual(["covalink-choices=1.nn; Path=/; Max-Age=15552000; SameSite=Lax"]);
  });

  it("sends a plain form back to its page", async () => {
    const res = await save("back=%2Falice%2Fshop&c=yy");
    expect(res.status).toBe(303);
    expect(res.headers.get("location")).toBe("/alice/shop");
    expect(cookies(res)).toHaveLength(1);
  });

  it.each([
    ["another origin", "c=yy", { origin: "https://evil.example" }, 403],
    ["another site", "c=yy", { "sec-fetch-site": "cross-site" }, 403],
    ["another type", "c=yy", { "content-type": "text/plain" }, 415],
    ["too much", `c=yy&back=/${"a".repeat(300)}`, {}, 413],
    ["nothing", "", {}, 400],
    ["an unknown value", "c=yes", {}, 400],
    ["two answers", "c=yy&c=nn", {}, 400],
    ["another field", "c=yy&x=1", {}, 400],
    ["a way off the site", "c=yy&back=//evil.example", {}, 400],
  ])("refuses %s, and sets no cookie", async (_, body, headers, status) => {
    const res = await save(body, headers as Record<string, string>);
    expect(res.status).toBe(status);
    expect(cookies(res)).toEqual([]);
  });
});
