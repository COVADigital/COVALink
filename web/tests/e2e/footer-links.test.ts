import { beforeAll, describe, expect, it } from "vitest";
import { publishLegalPage, saveLegalPage, unpublishLegalPage } from "@/features/legal/service";
import * as svc from "@/features/profiles/service";
import { bootstrapSuperAdmin } from "@/features/setup/service";
import { resetDatabase, testSql } from "../support/db";

/**
 * The footer's server side over real HTTP against the production server: the report endpoint (accepted, refused when
 * invalid, a page that isn't public) and the site pages at /legal/* (404 until published, 200 after, 404 again).
 */
const BASE = process.env.E2E_BASE_URL!;
const PASSWORD = "correct-horse-battery";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
let ip = 1;
const nextIp = () => `198.18.60.${ip++ % 250}`;
let ownerId = "";
let profileId = "";

async function signUp(name: string, email: string) {
  const res = await fetch(`${BASE}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: BASE, "x-forwarded-for": nextIp() },
    body: JSON.stringify({ name, email, password: PASSWORD }),
  });
  expect(res.status).toBe(200);
  return ((await testSql()`select id from users where email = ${email}`)[0] as { id: string }).id;
}

const report = (body: unknown) =>
  fetch(`${BASE}/api/report`, { method: "POST", headers: { origin: BASE, "content-type": "application/json", "user-agent": BROWSER, "x-forwarded-for": nextIp() }, body: JSON.stringify(body) });
// No browser user agent: a browser gets the streamed shell with a 200 first, a crawler (or this client) the real status.
const page = (path: string) => fetch(`${BASE}${path}`, { redirect: "manual", headers: { "x-forwarded-for": nextIp() } });

beforeAll(async () => {
  await resetDatabase();
  ({ userId: ownerId } = await bootstrapSuperAdmin({ token: process.env.E2E_SETUP_TOKEN, name: "Owner", email: "owner@example.com", password: PASSWORD }));
  const alice = await signUp("Alice", "alice-footer@example.com");
  ({ id: profileId } = await svc.createProfile(alice, { handle: "footerpage", label: "Footer", displayName: "Footer page" }));
  await svc.publishProfile(alice, profileId, { expectedRevision: 0, patch: { header: { displayName: "Footer page", bio: "" }, seo: { noindex: false }, blocks: [] } });
});

describe("POST /api/report", () => {
  it("accepts a report for a live page and stores it", async () => {
    const res = await report({ p: profileId, category: "scam", details: "Pretends to be a shop", email: "reporter@example.com" });
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ ok: true });
    const rows = await testSql()`select category, status, handle from reports where profile_id = ${profileId}`;
    expect(rows).toEqual([expect.objectContaining({ category: "scam", status: "open", handle: "footerpage" })]);
  });

  it("answers 400 for a body that fails validation", async () => {
    for (const body of [{}, { p: profileId, category: "nope", details: "x" }, { p: profileId, category: "scam", details: "" }, { p: profileId, category: "copyright", details: "x" }]) {
      expect((await report(body)).status, JSON.stringify(body)).toBe(400);
    }
  });

  it("answers 404 for a page that doesn't exist", async () => {
    expect((await report({ p: "00000000-0000-4000-8000-00000000dead", category: "other", details: "Nothing here" })).status).toBe(404);
  });
});

describe("/legal/*", () => {
  it("answers 404 for an unknown page and for a page nobody published", async () => {
    expect((await page("/legal/nope")).status).toBe(404);
    expect((await page("/legal/privacy")).status).toBe(404);
    expect((await page("/legal")).status).toBe(404);
  });

  it("serves a published page with its text, and 404 again once it is unpublished", async () => {
    await saveLegalPage(ownerId, "privacy", "# What we keep\n\nOnly what the site needs. <b>not bold</b>\n\n- one\n- two");
    await publishLegalPage(ownerId, "privacy");
    const res = await page("/legal/privacy");
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain("What we keep");
    expect(html).toContain("Only what the site needs.");
    expect(html).toContain("&lt;b&gt;not bold&lt;/b&gt;");
    expect(html).toContain("Last updated");
    await unpublishLegalPage(ownerId, "privacy");
    expect((await page("/legal/privacy")).status).toBe(404);
  });

  it("shows the footer links on a profile only for published pages", async () => {
    await saveLegalPage(ownerId, "cookies", "No cookies.");
    await publishLegalPage(ownerId, "cookies");
    const html = await (await page("/footerpage")).text();
    // A link in the HTML, so it works without JavaScript; a button for the privacy choices once the page is interactive.
    expect(html).toMatch(/<a[^>]+href="\/legal\/cookies"[^>]*>Cookies<\/a>/);
    expect(html).not.toContain('href="/legal/privacy"');
    expect(html).toContain("Report");
    expect(html).toContain("About this account");
  });
});
