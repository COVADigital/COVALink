import { beforeEach, describe, expect, it, vi } from "vitest";

// `use cache` helpers only work inside Next.js; here the cached function runs uncached.
vi.mock("next/cache", async (importOriginal) => ({
  ...(await importOriginal<typeof import("next/cache")>()),
  cacheTag: vi.fn(),
  cacheLife: vi.fn(),
}));

import { handleClick } from "@/features/analytics/click";
import { getBlockClicks } from "@/features/analytics/service";
import { MAX_USER_AGENT } from "@/features/analytics/classify";
import { visitorOf } from "@/features/blocks/visitor";
import { handleUnlock, UNLOCK_LIMITS } from "@/features/links/unlock";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { signUp } from "../support/auth-http";
import { resetDatabase, testSql } from "../support/db";
import { TEST_APP_URL, TEST_SETUP_TOKEN } from "../support/test-env";

/** Locked, scheduled, archived, grouped and personalized links behind `/go` and `/api/unlock`, against the test database. */

const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const SECRET = "https://members.example.com/area";
const link = (n: number, config: object = {}, extra: object = {}) => ({ id: ID(n), type: "link", visible: true, config: { title: `Link ${n}`, url: SECRET, ...config }, ...extra });

let alice = "";
let bob = "";
let profileId = "";
let revision = 0;

const publish = async (...blocks: object[]) => {
  ({ revision } = await svc.publishProfile(alice, profileId, {
    expectedRevision: revision,
    patch: { header: { displayName: "Alice", bio: "" }, seo: { noindex: false }, blocks },
  }));
};
const post = (
  body: unknown,
  { ip = "198.51.100.7", headers = {}, trustProxy = true }: { ip?: string; headers?: Record<string, string>; trustProxy?: boolean } = {},
) =>
  handleUnlock(
    new Request(`${TEST_APP_URL}/api/unlock`, {
      method: "POST",
      headers: { origin: TEST_APP_URL, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": ip, ...headers },
      body: typeof body === "string" ? body : JSON.stringify(body),
    }),
    { trustProxy, deadlineMs: 5000 },
  );
const unlock = (n: number, answer?: string, ip?: string, r?: number) => post({ p: profileId, b: ID(n), answer, r }, { ip });
// Recording gets longer than a visitor waits, so a slow computer doesn't change the count.
const go = (n: number, query = "") => handleClick(new Request(`${TEST_APP_URL}/go/${profileId}/${ID(n)}${query}`, { headers: { "user-agent": BROWSER } }), profileId, ID(n), { deadlineMs: 5000 });
const clicks = async () => Number((await testSql()`select count(*)::int as n from analytics_events where type = 'click'`)[0].n);

beforeEach(async () => {
  await resetDatabase();
  await bootstrapSuperAdmin({ token: TEST_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: "correct-horse-battery" });
  for (const email of ["alice@example.com", "bob@example.com"]) expect((await signUp(email)).status).toBe(200);
  [alice, bob] = await Promise.all(
    ["alice@example.com", "bob@example.com"].map(async (email) => ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id),
  );
  ({ id: profileId } = await svc.createProfile(alice, { handle: "alice", label: "Alice", displayName: "Alice" }));
  revision = 0;
});

it("looks only at the start of an over-long user agent", () => {
  expect(visitorOf(new Headers({ "user-agent": "x".repeat(MAX_USER_AGENT) + "iPhone Mobi" })).device).toBe("unknown");
  expect(visitorOf(new Headers({ "user-agent": "Mozilla/5.0 (iPhone) Mobi" })).device).toBe("mobile");
});

describe("the visitor's country", () => {
  const at = (value?: string) => new Headers(value === undefined ? {} : { "x-test-country": value });

  it("is one exact, known code; anything else is unknown", () => {
    expect(visitorOf(at("CA")).country).toBe("CA");
    for (const value of [undefined, "", "XX", "T1", "ca", "CAN", "C", "CA, US", "CA,CA", "CA;q=1", "ß", "../CA"]) expect(visitorOf(at(value)).country, value).toBeUndefined();
    const repeated = at("CA");
    repeated.append("x-test-country", "CA");
    expect(visitorOf(repeated).country).toBeUndefined();
  });

  it("is never read while no header is named", async () => {
    vi.resetModules();
    vi.stubEnv("COUNTRY_HEADER", "");
    const fresh = await import("@/features/blocks/visitor");
    expect(fresh.visitorOf(at("CA"))).toEqual(fresh.visitorOf(at()));
    vi.unstubAllEnvs();
    vi.resetModules();
  });
});

describe("locked links", () => {
  it("never open through /go, and open with the right code only, counting the click once", async () => {
    await publish(link(1, { lock: "code", lockSecret: "246810" }));
    expect((await go(1)).status).toBe(404);
    const wrong = await unlock(1, "135791");
    expect(wrong.status).toBe(403);
    expect(await wrong.text()).toBe("");
    expect(await clicks()).toBe(0);
    const right = await unlock(1, " 246810 ");
    expect(right.status).toBe(200);
    expect(right.headers.get("cache-control")).toBe("no-store");
    expect(await right.json()).toEqual({ url: SECRET });
    expect(await clicks()).toBe(1);
  });

  it("limits wrong answers per client, without counting right ones, and closes a link under a wide attack", async () => {
    await publish(link(1, { lock: "password", lockSecret: "open sesame" }), link(2, { lock: "password", lockSecret: "other one" }));
    for (let i = 0; i < UNLOCK_LIMITS.perClient + 2; i++) expect((await unlock(1, "open sesame")).status).toBe(200);
    for (let i = 0; i < UNLOCK_LIMITS.perClient; i++) expect((await unlock(1, "guess")).status).toBe(403);
    expect((await unlock(1, "open sesame")).status).toBe(429);
    // Another visitor and another link aren't affected.
    expect((await unlock(1, "open sesame", "198.51.100.8")).status).toBe(200);
    expect((await unlock(2, "other one")).status).toBe(200);

    await testSql()`update rate_limits set count = ${UNLOCK_LIMITS.perLink} where key = ${`covalink:unlock:link:${profileId}:${ID(1)}`}`;
    expect((await unlock(1, "open sesame", "198.51.100.9")).status).toBe(429);
    // A closed link reopens when its window ends, whatever was tried meanwhile.
    await testSql()`update rate_limits set last_request = last_request - ${UNLOCK_LIMITS.windowSeconds * 1000 + 1} where key like 'covalink:unlock:%'`;
    expect((await unlock(1, "open sesame")).status).toBe(200);
  });

  it("holds the limit when guesses arrive together", async () => {
    await publish(link(1, { lock: "code", lockSecret: "246810" }));
    const results = await Promise.all(Array.from({ length: UNLOCK_LIMITS.perClient * 2 }, () => unlock(1, "000000")));
    expect(results.filter((r) => r.status === 403)).toHaveLength(UNLOCK_LIMITS.perClient);
    expect(results.filter((r) => r.status === 429)).toHaveLength(UNLOCK_LIMITS.perClient);
    // Refused guesses don't count on the link, so a burst from one client can't close it for others.
    const [{ count }] = await testSql()`select count::int from rate_limits where key = ${`covalink:unlock:link:${profileId}:${ID(1)}`}`;
    expect(count).toBe(UNLOCK_LIMITS.perClient);
  });

  it("doesn't use up an IPv6 site's limit with guesses refused in one of its networks", async () => {
    await publish(link(1, { lock: "code", lockSecret: "246810" }));
    const burst = await Promise.all(Array.from({ length: UNLOCK_LIMITS.perSite + 10 }, () => unlock(1, "000000", "2001:db8:1:1::1")));
    expect(burst.filter((r) => r.status === 403).length).toBeLessThanOrEqual(UNLOCK_LIMITS.perClient);
    expect((await unlock(1, "246810", "2001:db8:1:2::1")).status).toBe(200);
  });

  it("limits an IPv6 site however many of its networks the guesses come from", async () => {
    await publish(link(1, { lock: "code", lockSecret: "246810" }));
    const statuses = [];
    for (let net = 1; net <= UNLOCK_LIMITS.perSite + 5; net++) statuses.push((await unlock(1, "000000", `2001:db8:1:${net.toString(16)}::1`)).status);
    expect(statuses.filter((x) => x === 403)).toHaveLength(UNLOCK_LIMITS.perSite);
    expect((await unlock(1, "246810", "2001:db8:1:ff::1")).status).toBe(429);
    expect((await unlock(1, "246810", "2001:db8:2:1::1")).status).toBe(200);
  });

  it("counts only the link's own limit with TRUST_PROXY=false, whatever address the request claims", async () => {
    await publish(link(1, { lock: "code", lockSecret: "246810" }));
    const untrusted = async (answer: string, ip?: string) => (await post({ p: profileId, b: ID(1), answer }, { ip, trustProxy: false })).status;
    // One claimed address gets every try: no limit per sender, and no shared stand-in for one.
    for (let i = 1; i <= UNLOCK_LIMITS.perLink; i++) expect(await untrusted("000000"), `try ${i}`).toBe(403);
    expect(await untrusted("000000")).toBe(429);
    // Claiming another address doesn't help, even with the right answer.
    expect(await untrusted("246810", "198.51.100.8")).toBe(429);
    const rows = await testSql()`select key, count::int from rate_limits where key like 'covalink:unlock:%'`;
    expect([...rows]).toEqual([{ key: `covalink:unlock:link:${profileId}:${ID(1)}`, count: UNLOCK_LIMITS.perLink }]);

    await testSql()`update rate_limits set last_request = last_request - ${UNLOCK_LIMITS.windowSeconds * 1000 + 1} where key like 'covalink:unlock:%'`;
    expect(await untrusted("246810")).toBe(200);
  });

  it("limits links of two profiles apart, even with the same block id", async () => {
    const locked = link(1, { lock: "code", lockSecret: "246810" });
    await publish(locked);
    const other = await svc.createProfile(bob, { handle: "bob", label: "Bob", displayName: "Bob" });
    await svc.publishProfile(bob, other.id, { expectedRevision: 0, patch: { header: { displayName: "Bob", bio: "" }, seo: { noindex: false }, blocks: [locked] } });
    for (let i = 0; i < UNLOCK_LIMITS.perClient; i++) await post({ p: other.id, b: ID(1), answer: "000000" });
    expect((await post({ p: other.id, b: ID(1), answer: "246810" })).status).toBe(429);
    expect((await unlock(1, "246810")).status).toBe(200);
  });

  it("stores no address and no answer", async () => {
    await publish(link(1, { lock: "birthdate", lockAge: "18" }), link(2, { lock: "code", lockSecret: "246810" }));
    await unlock(1, "1990-02-03");
    await unlock(2, "975319");
    const tables = await testSql()`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`;
    for (const { table_name } of tables) {
      const dump = JSON.stringify(await testSql()`select * from ${testSql()(table_name as string)}`);
      expect(dump, table_name as string).not.toMatch(/198\.51\.100\.7|1990-02-03|975319/);
    }
  });

  it("checks an age and refuses dates that aren't one; sensitive content only asks", async () => {
    await publish(link(1, { lock: "birthdate", lockAge: "18" }), link(2, { lock: "sensitive" }));
    const day = (years: number, days = 0) => {
      const d = new Date();
      return new Date(Date.UTC(d.getUTCFullYear() - years, d.getUTCMonth(), d.getUTCDate() + days)).toISOString().slice(0, 10);
    };
    expect((await unlock(1, day(19))).status).toBe(200);
    expect((await unlock(1, day(18, 1))).status).toBe(403);
    for (const answer of ["", "2000-02-31", "01/02/1990", day(200), day(-1)]) expect((await unlock(1, answer)).status, answer).toBe(403);
    expect((await unlock(2)).status).toBe(200);
  });

  it("answers only same-origin JSON about a link that is locked and on the page", async () => {
    await publish(link(1, { lock: "sensitive" }), link(2), link(3, { lock: "sensitive" }, { visible: false }), link(4, { lock: "sensitive", showAt: "2999-01-01T00:00:00Z" }));
    const body = { p: profileId, b: ID(1) };
    expect((await post(body, { headers: { origin: "https://evil.example" } })).status).toBe(403);
    expect((await post(body, { headers: { "content-type": "text/plain" } })).status).toBe(415);
    expect((await post("{")).status).toBe(400);
    expect((await post({ ...body, extra: 1 })).status).toBe(400);
    expect((await post({ ...body, answer: "x".repeat(2000) })).status).toBe(413);
    for (const n of [2, 3, 4, 5]) expect((await unlock(n)).status, `link ${n}`).toBe(404);
    await svc.unpublishProfile(alice, profileId);
    expect((await unlock(1)).status).toBe(404);
  });
});

describe("links that aren't on the page", () => {
  it("answer 404: outside their schedule, archived, or in a hidden collection", async () => {
    const past = "2020-01-01T00:00:00Z";
    await publish(
      link(1, { showAt: "2999-01-01T00:00:00Z" }),
      link(2, { hideAt: past }),
      link(3, {}, { archived: true }),
      link(4, { collection: ID(8) }),
      link(5, { collection: ID(9) }),
      link(6, { showAt: past, hideAt: "2999-01-01T00:00:00Z" }),
      { id: ID(8), type: "collection", visible: false, config: { title: "Hidden", layout: "grid" } },
      { id: ID(9), type: "collection", visible: true, config: { title: "Shown", layout: "grid" } },
    );
    for (const n of [1, 2, 3, 4]) expect((await go(n)).status, `link ${n}`).toBe(404);
    for (const n of [5, 6]) expect((await go(n)).status, `link ${n}`).toBe(302);
  });
});

describe("a rule's own address", () => {
  it("is chosen by position from the published rules, never from the request", async () => {
    const rule = (over: object) => ({ on: "device", op: "is", values: "mobile", then: "change", title: "", url: "", ...over });
    await publish(link(1, { rules: [rule({ url: "https://phones.example.com/" }), rule({ title: "Same place" }), rule({ then: "hide" })] }));
    expect((await go(1)).headers.get("location")).toBe(SECRET);
    expect((await go(1, "?r=0")).headers.get("location")).toBe("https://phones.example.com/");
    expect((await go(1, "?r=1")).headers.get("location")).toBe(SECRET);
    for (const query of ["?r=2", "?r=3", "?r=01", "?r=-1", "?r=https://evil.example/"]) expect((await go(1, query)).status, query).toBe(404);
  });
});

describe("clicks in the editor", () => {
  it("are counted per block for the profile's owner only", async () => {
    await publish(link(1), link(2));
    await go(1);
    await go(1, "?src=share");
    await go(1, "?src=qr"); // Any other value counts as the page.
    await go(2, "?src=share");
    await testSql()`update analytics_events set occurred_at = now() - interval '8 days' where block_id = ${ID(2)}`;
    const { clicks: mine, days } = await getBlockClicks(alice, profileId);
    expect(days).toBeGreaterThan(0);
    expect(mine).toEqual({
      [ID(1)]: { total: 3, week: 3, shared: 1, sharedWeek: 1 },
      [ID(2)]: { total: 1, week: 0, shared: 1, sharedWeek: 0 },
    });
    expect((await getBlockClicks(bob, profileId)).clicks).toEqual({});
    expect((await getBlockClicks(alice, "nope")).clicks).toEqual({});
  });
});
