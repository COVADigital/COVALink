import { readdirSync, readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import * as svc from "@/features/profiles/service";
import { setSetting } from "@/features/settings/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";

/**
 * Rules by country, the follower total and the feedback line over real HTTP.
 * The main server reads the country from `x-test-country`; the mail server,
 * on the same database, names no header.
 */
const MAIN = process.env.E2E_BASE_URL!;
const NO_HEADER = process.env.E2E_MAIL_BASE_URL!;
const PASSWORD = "correct-horse-battery";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;

let ownerId = "";
let cookie = "";
let profileId = "";

/** Node's own client, because `fetch` can't send one header twice. */
function get(url: string, headers: Record<string, string | string[]> = {}): Promise<{ status: number; location?: string; html: string }> {
  return new Promise((resolve, reject) => {
    http
      .get(url, { headers: { "user-agent": BROWSER, ...headers } }, (res) => {
        let html = "";
        res
          .setEncoding("utf8")
          .on("data", (d) => (html += d))
          .on("end", () => resolve({ status: res.statusCode!, location: res.headers.location, html }));
      })
      .on("error", reject);
  });
}

const rule = (over: object) => ({ on: "country", op: "is", values: "CA", then: "hide", title: "", url: "", ...over });

beforeAll(async () => {
  await resetDatabase();
  ({ userId: ownerId } = await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD }));
  const res = await fetch(`${MAIN}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: MAIN, "x-forwarded-for": "198.18.9.1" },
    body: JSON.stringify({ email: "owner@example.com", password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  cookie = res.headers
    .getSetCookie()
    .map((c) => c.split(";")[0])
    .join("; ");
  ({ id: profileId } = await svc.createProfile(ownerId, { handle: "extras", label: "Extras", displayName: "Extras" }));
  const { id: goId } = await svc.createProfile(ownerId, { handle: "extras-go", label: "Go", displayName: "Go" });
  const header = (displayName: string) => ({ header: { displayName, bio: "" }, seo: { noindex: false } });
  const link = (n: number, title: string, rules: object[], extra: object = {}) => ({
    id: ID(n),
    type: "link",
    visible: true,
    config: { title, url: "https://example.com/all", rules, ...extra },
  });
  await svc.publishProfile(ownerId, profileId, {
    expectedRevision: 0,
    patch: {
      ...header("Extras"),
      followers: { count: 12_500, asOf: "2025-12-04" },
      blocks: [
        // The check in docs/DEPLOYMENT.md "COUNTRY_HEADER".
        link(1, "Country test", [rule({ values: "AQ", then: "change", title: "Spoofed" }), rule({ then: "change", title: "Country works" })]),
        link(2, "Not for elsewhere", [rule({ op: "is_not" })]),
      ],
    },
  });
  // The same rules decide where the page itself sends people.
  await svc.publishProfile(ownerId, goId, {
    expectedRevision: 0,
    patch: { ...header("Go"), blocks: [link(3, "Everyone", [rule({ then: "change", url: "https://example.com/canada" }), rule({ values: "DE" })], { priority: "redirect" })] },
  });
});

/** What a visitor gets: the first link's title, whether the second shows, and where the redirect leads (null: the page). */
async function visit(base: string, country?: string | string[]) {
  const headers = country === undefined ? undefined : { "x-test-country": country };
  const page = await get(`${base}/extras`, headers);
  expect(page.status).toBe(200);
  const sent = await get(`${base}/extras-go`, headers);
  let to: string | null | undefined = null;
  if (sent.status === 307) to = (await get(new URL(sent.location!, base).toString())).location;
  else expect(sent.status).toBe(200);
  return [[...new Set(page.html.match(/Spoofed|Country works|Country test/g))].join(), page.html.includes("Not for elsewhere"), to];
}

describe("rules by country", () => {
  const unknown = ["Country test", false, "https://example.com/all"];

  it("give the page and the redirect the same answer for a fitting, another and an unknown country", async () => {
    expect(await visit(MAIN, "CA")).toEqual(["Country works", true, "https://example.com/canada"]);
    expect(await visit(MAIN, "DE")).toEqual(["Country test", false, null]);
    // What the documented check shows when a proxy passes the visitor's own header through.
    expect((await visit(MAIN, "AQ"))[0]).toBe("Spoofed");
    for (const value of [undefined, "", "XX", "T1", "ca", "CA, CA", ["CA", "CA"], ["US", "CA"]]) expect(await visit(MAIN, value), JSON.stringify(value)).toEqual(unknown);
  });

  it("ignore a sent country while no header is named", async () => {
    for (const value of [undefined, "CA", "DE", "AQ"]) expect(await visit(NO_HEADER, value), value).toEqual(unknown);
  });

  it("leave no trace of the country in the database or the logs", async () => {
    const headers = { "x-forwarded-for": "198.18.9.7", "x-test-country": "XK" };
    const beacon = await fetch(`${MAIN}/api/v`, {
      method: "POST",
      headers: { ...headers, "content-type": "application/json", origin: MAIN, "user-agent": BROWSER },
      body: JSON.stringify({ p: profileId }),
    });
    expect(beacon.status).toBe(204);
    expect((await get(`${MAIN}/go/${profileId}/${ID(1)}`, headers)).status).toBe(302);
    const types = async () => (await testSql()`select distinct type from analytics_events where profile_id = ${profileId} order by type`).map((r) => r.type);
    await expect.poll(types).toEqual(["click", "view"]);
    for (const { table_name } of await testSql()`select table_name from information_schema.tables where table_schema = 'public' and table_type = 'BASE TABLE'`) {
      expect(JSON.stringify(await testSql()`select * from ${testSql()(table_name as string)}`), table_name as string).not.toMatch(/\bXK\b|x-test-country/);
    }
    const logs = process.env.E2E_LOG_DIR!;
    for (const name of readdirSync(logs)) expect(readFileSync(path.join(logs, name), "utf8"), name).not.toMatch(/\bXK\b|x-test-country/);
  });
});

it("shows the follower total on the public page", async () => {
  expect((await get(`${MAIN}/extras`)).html).toContain("12.5K followers · Dec 2025");
});

it("shows the feedback line on dashboard pages only, while an address is set", async () => {
  const linked = async (url: string) => /<a href="([^"]*)"[^>]*>Share feedback</.exec((await get(`${MAIN}${url}`, { cookie })).html)?.[1];
  const pages = ["/dashboard", "/dashboard/profiles", "/dashboard/account", `/dashboard/profiles/${profileId}/analytics`];
  const others = ["/admin", "/admin/settings", `/dashboard/profiles/${profileId}`, "/extras", "/login"];
  for (const url of [...pages, ...others]) expect(await linked(url), url).toBeUndefined();
  await setSetting("site.feedbackUrl", "https://example.com/ideas", ownerId);
  for (const url of pages) expect(await linked(url), url).toBe("https://example.com/ideas");
  for (const url of others) expect(await linked(url), url).toBeUndefined();
  await setSetting("site.feedbackUrl", "mailto:ideas@example.com", ownerId);
  expect(await linked("/dashboard")).toBe("mailto:ideas@example.com");
  await setSetting("site.feedbackUrl", "", ownerId);
  expect(await linked("/dashboard")).toBeUndefined();
});
