import type { Browser, Page } from "@playwright/test";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * The link shortener and the media kit: the feature intro, making a short link, following it (counted once), the QR
 * download, archiving; then the media kit's intro, its two setup steps, the editor with the live preview, and sharing
 * it publicly; and both on a phone. Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Sol Short", email: "short-owner@example.com", password: "short-password-123" };
const HANDLE = "solshort";
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let signInCount = 0;
let profileId = "";

async function withDb<T>(fn: (sql: postgres.Sql) => Promise<T>): Promise<T> {
  const fileEnv: Record<string, string> = {};
  config({ path: ".env", quiet: true, processEnv: fileEnv });
  const { url } = assertTestDatabaseUrl(process.env.E2E_DATABASE_URL ?? fileEnv.E2E_DATABASE_URL, { devDatabaseUrl: fileEnv.DATABASE_URL ?? process.env.DATABASE_URL });
  const sql = postgres(url, { max: 1, onnotice: () => {} });
  try {
    await assertTestDatabaseMarker(sql, new URL(url).pathname.slice(1));
    return await fn(sql);
  } finally {
    await sql.end();
  }
}

async function axe(page: Page) {
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished)));
  await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const run = (window as unknown as { axe: { run: (c: unknown, o: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } }).axe;
    const r = await run.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 160)).join(" | ")}`);
  });
}

test.beforeAll(async ({ browser }: { browser: Browser }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.152.1" } });
  const page = await context.newPage();
  await page.goto("/register");
  await page.locator("#name").fill(OWNER.name);
  await page.locator("#email").fill(OWNER.email);
  await page.locator("#password").fill(OWNER.password);
  await page.locator("#confirm").fill(OWNER.password);
  await page.getByRole("button", { name: "Create account" }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill(HANDLE);
  await page.locator("#displayName").fill("Sol");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  await withDb((sql) => sql`update profiles set published = draft, is_published = true, published_revision = draft_revision, published_at = now() where id = ${profileId}`);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: OWNER.email, password: OWNER.password },
    headers: { origin: baseURL!, "x-forwarded-for": `198.51.153.${++signInCount}` },
  });
  expect(res.status()).toBe(200);
});

test("the link shortener opens on its intro, makes a link that redirects and counts, and archives it", async ({ page, browser, baseURL }) => {
  await page.goto("/dashboard/short-links");
  await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}/short-links$`));
  await expect(page.getByRole("heading", { name: "Link shortener", level: 1 })).toBeVisible();
  await expect(page.getByTestId("short-link-bento").getByRole("listitem")).toHaveCount(4);
  expect(await axe(page)).toEqual([]);

  await page.getByTestId("shorten-link").click();
  const form = page.getByTestId("short-link-form");
  await form.getByLabel("Destination").fill("javascript:alert(1)");
  await form.getByRole("button", { name: "Shorten" }).click();
  await expect(form.getByText("Enter a full web address")).toBeVisible();
  await form.getByLabel("Destination").fill("https://example.com/summer?utm=bio");
  await form.getByLabel("Custom ending (optional)").fill("Sol Summer");
  await expect(form.getByText(/\/s\/sol-summer\./)).toBeVisible();
  await form.getByLabel("Label (optional)").fill("Instagram bio");
  await form.getByRole("button", { name: "Shorten" }).click();
  await expect(form).toBeHidden();
  const row = page.getByTestId("short-link-row");
  await expect(row).toHaveCount(1);
  await expect(row).toContainText("Instagram bio");
  await expect(row).toContainText("/s/sol-summer");
  expect(await axe(page)).toEqual([]);

  await row.getByRole("button", { name: /QR code for/ }).click();
  const qr = page.getByTestId("short-link-qr");
  await expect(qr.getByRole("img", { name: /QR code for/ })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  const download = page.waitForEvent("download");
  await qr.getByRole("link", { name: "Download SVG" }).click();
  expect((await download).suggestedFilename()).toBe("covalink-sol-summer-qr.svg");
  await page.keyboard.press("Escape");

  // A visitor follows it: a redirect to the destination, counted once.
  const visitor = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.152.20" } });
  const res = await visitor.request.get(`${baseURL}/s/sol-summer`, { maxRedirects: 0 });
  expect(res.status()).toBe(302);
  expect(res.headers().location).toBe("https://example.com/summer?utm=bio");
  await visitor.close();
  // The owner's own signed-in visit redirects too but isn't counted, and the page says so.
  expect((await page.request.get(`${baseURL}/s/sol-summer`, { maxRedirects: 0 })).status()).toBe(302);
  await page.reload();
  await expect(row.getByText("All time:").locator("..")).toHaveText(/All time:\s*1$/);
  await expect(page.getByText("Your own clicks aren't counted while you're signed in.")).toBeVisible();
  await page.goto(`/dashboard/profiles/${profileId}/analytics`);
  await expect(page.getByTestId("card-short-links")).toContainText("Instagram bio");
  await page.goto(`/dashboard/profiles/${profileId}/short-links`);

  await row.getByRole("button", { name: /More for/ }).click();
  await page.getByRole("menuitem", { name: "Archive" }).click();
  await expect(page.getByRole("heading", { name: /Archived/ })).toBeVisible();
  expect((await page.request.get(`${baseURL}/s/sol-summer`, { maxRedirects: 0 })).status()).toBe(404);
  await row.getByRole("button", { name: /More for/ }).click();
  await page.getByRole("menuitem", { name: "Restore" }).click();
  await expect(page.getByRole("heading", { name: /Archived/ })).toBeHidden();
});

test("the media kit's intro leads through two steps to an editor with a live preview, and sharing makes it public", async ({ page, browser, baseURL }) => {
  await page.goto("/dashboard/media-kit");
  await expect(page).toHaveURL(new RegExp(`/dashboard/profiles/${profileId}/media-kit$`));
  await expect(page.getByRole("heading", { name: "Show off your stats to brands" })).toBeVisible();
  expect(await axe(page)).toEqual([]);
  await page.getByRole("button", { name: "Get started" }).click();

  await expect(page.getByText("Step 1 of 2")).toBeVisible();
  await expect(page.getByLabel("Main account")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Skip for now" })).toBeEnabled();
  await page.getByRole("button", { name: "Add Instagram" }).click();
  await expect(page.getByRole("button", { name: "Continue" })).toBeDisabled();
  // A link that names no profile fails without the server contacting the platform; the owner carries on by typing.
  await page.getByLabel("Profile link (optional)").fill("https://instagram.com/explore");
  await page.getByRole("button", { name: "Fill from profile" }).click();
  await expect(page.getByText("Couldn't read the count from that page. Type it in.")).toBeVisible();
  await page.getByLabel("Profile link (optional)").fill("https://instagram.com/sol.short");
  await page.getByLabel("Followers").fill("48200");
  await page.getByLabel("Engagement % (optional)").fill("5.1");
  await expect(page.getByRole("button", { name: "Continue" })).toBeEnabled();
  expect(await axe(page)).toEqual([]);
  await page.getByRole("button", { name: "Continue" }).click();

  await expect(page.getByText("Step 2 of 2")).toBeVisible();
  await page.getByLabel("Intro").fill("I make slow travel videos.");
  await page.getByLabel("Email for brands (optional)").fill("sol@example.com");
  await page.getByRole("button", { name: "Create media kit" }).click();

  const preview = page.getByTestId("media-kit");
  await expect(preview).toContainText("I make slow travel videos.");
  await expect(preview.getByTestId("kit-platform")).toContainText("48.2K");
  await page.getByRole("button", { name: "Add a rate" }).click();
  await page.locator("#kit-rate-0-label").fill("Instagram post");
  await page.locator("#kit-rate-0-price").fill("$250");
  await expect(preview).toContainText("$250");
  expect((await page.request.get(`${baseURL}/${HANDLE}/media-kit`)).status()).toBe(404);

  await page.getByRole("switch", { name: "Share my media kit" }).click();
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Unsaved changes")).toBeHidden();
  expect(await axe(page)).toEqual([]);

  const ids = ["00000000-0000-4000-8000-000000000001", "00000000-0000-4000-8000-000000000002"];
  await withDb(async (sql) => {
    const blocks = [
      { id: ids[0], type: "link", version: 1, visible: true, config: { title: "Tour dates", url: "https://example.com/" } },
      { id: ids[1], type: "music", version: 1, visible: true, config: { title: "New single", url: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" } },
    ];
    await sql`update profiles set published = jsonb_set(published, '{blocks}', ${sql.json(blocks)}) where id = ${profileId}`;
    for (const id of [ids[0], ids[1], ids[1], ids[1]]) await sql`insert into analytics_events (profile_id, type, block_id, device) values (${profileId}, 'click', ${id}, 'mobile')`;
  });

  const visitor = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.152.21" } });
  const pub = await visitor.newPage();
  const res = await pub.goto(`/${HANDLE}/media-kit`);
  expect(res?.status()).toBe(200);
  await expect(pub.getByRole("heading", { name: "Sol", level: 1 })).toBeVisible();
  await expect(pub.getByTestId("kit-platform")).toContainText("Self-reported by Sol · As of");
  await expect(pub.getByText("Clicks and plays")).toBeVisible();
  await expect(pub.getByRole("listitem").filter({ hasText: "New single" })).toHaveText("New single3 plays");
  await expect(pub.getByRole("listitem").filter({ hasText: "Tour dates" })).toHaveText("Tour dates1 click");
  const profileLink = pub.getByRole("link", { name: /View on Instagram/ });
  await expect(profileLink).toHaveAttribute("href", "https://instagram.com/sol.short");
  await expect(profileLink).toHaveAttribute("rel", /nofollow/);
  await expect(pub.getByRole("link", { name: "Contact me" })).toHaveAttribute("href", /^mailto:.+\?subject=Partnership/);
  expect(await pub.locator('meta[name="robots"]').getAttribute("content")).toContain("noindex");
  expect(await axe(pub)).toEqual([]);
  await visitor.close();
});

test("both work on a phone", async ({ page }) => {
  // Tall, so the fixed tab bar doesn't happen to cover a control that scrolls clear of it on a real phone.
  await page.setViewportSize({ width: 320, height: 1600 });
  for (const path of ["short-links", "media-kit"]) {
    await page.goto(`/dashboard/profiles/${profileId}/${path}`);
    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    expect(await axe(page)).toEqual([]);
  }
});
