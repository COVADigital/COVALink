import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import type { Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * A lock and a warning in front of a whole page, on the built app: set in the editor, shown in its preview, and opened
 * by keyboard at 320 px, without JavaScript, from a business card's code and on a page with a prioritized link. Serial:
 * the account is made once.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Petra Page", email: "page-lock-owner@example.com", password: "page-lock-owner-password-1" };
const HANDLE = "closedpage";
const LINK = { id: "00000000-0000-4000-8000-000000000001", type: "link", version: 1, visible: true, config: { url: "https://outside.example.com/", title: "Behind the lock" } };
const axeSource = readFileSync(createRequire(`${process.cwd()}/package.json`).resolve("axe-core/axe.min.js"), "utf8");
let ip = 0;
const nextIp = () => `198.51.189.${++ip}`;
let profileId = "";
let state: Awaited<ReturnType<import("@playwright/test").BrowserContext["storageState"]>>;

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

const axeProblems = async (page: Page) => {
  await page.evaluate(axeSource); // through CDP, so the page's CSP doesn't apply to the injected checker
  return page.evaluate(async () => {
    const { axe } = window as unknown as { axe: { run: (ctx: unknown, opts: unknown) => Promise<{ violations: { id: string; nodes: { html: string }[] }[] }> } };
    const r = await axe.run(document, { runOnly: { type: "tag", values: ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"] } });
    return r.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.html.slice(0, 140)).join(", ")}`);
  });
};
const gate = (page: Page) => page.getByTestId("page-gate");
const link = (page: Page) => page.getByRole("link", { name: /Behind the lock/ });
const views = () => withDb(async (sql) => Number((await sql`select count(*)::int as n from analytics_events where profile_id = ${profileId}`)[0].n));

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Closed");
  await page.locator("#displayName").fill("Petra Page");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  state = await context.storageState();
  await context.close();
  await withDb((sql) => sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json([LINK] as never)}), draft_revision = draft_revision + 1 where id = ${profileId}`);
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

test("the owner locks the page in Settings: the preview shows the screen, and Publish waits for a full code", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, storageState: state, extraHTTPHeaders: { "x-forwarded-for": nextIp() }, viewport: { width: 1440, height: 900 } });
  const page = await context.newPage();
  await page.goto(`/dashboard/profiles/${profileId}?open=settings`);
  await page.locator("[data-hydrated]").waitFor();
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await expect(preview).toContainText("Behind the lock");
  await page.getByRole("switch", { name: "Sensitive content warning" }).click();
  await page.getByRole("switch", { name: "Lock your page" }).click();
  await page.locator("#page-secret").fill("1234");
  await page.locator("#page-message").fill("Ask me for the code");
  await expect(preview).toContainText("Sensitive content");
  await expect(preview).toContainText("Ask me for the code");
  await expect(preview).not.toContainText("Behind the lock");
  await expect(preview.locator("form")).toHaveAttribute("inert", ""); // shown, never typed in or sent

  const publish = page.getByRole("button", { name: /^Publish/ }).filter({ visible: true });
  const status = page.getByTestId("editor-status").filter({ visible: true });
  await publish.click();
  await expect(page.locator("#page-secret-error")).toHaveText("Enter a code of 6 to 8 digits");
  await expect(page.locator("#page-secret")).toBeFocused();
  await page.locator("#page-secret").fill("24681012");
  await publish.click();
  await expect(status).toContainText("Published");
  // It is still there after a reload, and another tab of the editor shows the page itself.
  await page.reload();
  await page.locator("[data-hydrated]").waitFor();
  await expect(page.locator("#page-secret")).toHaveValue("24681012");
  await page.getByRole("tab", { name: /^Content/ }).click();
  await expect(preview).toContainText("Behind the lock");

  // The owner meets the same screen on the page.
  await page.goto(`/${HANDLE}`);
  await expect(gate(page)).toBeVisible();
  await expect(link(page)).toHaveCount(0);
  await context.close();
});

test("a visitor opens it by keyboard at 320 px, after a wrong code, and it stays open", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`/${HANDLE}`);
  await expect(page.getByRole("heading", { level: 1, name: "Petra Page" })).toBeVisible();
  await expect(gate(page)).toContainText("Ask me for the code");
  await expect(page.getByRole("button", { name: "Report" })).toBeVisible();
  await expect(page.getByRole("button", { name: "About this account" })).toHaveCount(0);
  expect(await axeProblems(page)).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  for (const box of [page.getByLabel("Code"), page.getByRole("button", { name: "Continue" })]) expect((await box.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const before = await views();

  await page.getByLabel("Code").focus();
  await page.keyboard.type("11111111");
  await page.keyboard.press("Enter");
  await expect(gate(page).getByRole("alert")).toHaveText("That code isn't right. Try again.");
  await expect(page.getByLabel("Code")).toBeFocused();
  await expect(page).toHaveURL(new RegExp(`/${HANDLE}$`));
  expect(await axeProblems(page)).toEqual([]);
  expect(await views()).toBe(before);

  await page.keyboard.type("24681012");
  await page.keyboard.press("Enter");
  await expect(link(page)).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${HANDLE}$`));
  await expect.poll(views).toBe(before + 1);
  await page.reload();
  await expect(link(page)).toBeVisible();
  await expect(gate(page)).toHaveCount(0);
});

test("it opens without JavaScript, and says so when the browser didn't keep the cookie", async ({ browser, baseURL }) => {
  const context = await browser.newContext({ baseURL, javaScriptEnabled: false, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const page = await context.newPage();
  await page.goto(`/${HANDLE}?lock=open`);
  await expect(gate(page)).toContainText("Allow cookies for this site");
  await page.getByLabel("Code").fill("24681012");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(link(page)).toBeVisible();
  await context.close();
});

test("a scanned business card still offers the contact once the page is open", async ({ page }) => {
  const contact = { label: "Save contact", firstName: "Petra", email: "petra@example.com" };
  await withDb((sql) => sql`update profiles set card = ${sql.json({ displayName: "Petra Card", color: "#1e3a8a", saveContact: true, contact })} where id = ${profileId}`);
  await page.goto(`/${HANDLE}?src=card`);
  await expect(gate(page)).toBeVisible();
  await expect(page.getByTestId("card-welcome")).toHaveCount(0);
  await page.getByLabel("Code").fill("24681012");
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByTestId("card-welcome")).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`/${HANDLE}$`));
});

test("behind a warning, a prioritized link waits for Continue and for the next visit", async ({ page }) => {
  await withDb(async (sql) => {
    const blocks = [{ ...LINK, version: 3, config: { ...LINK.config, priority: "redirect" } }];
    await sql`update profiles set draft = jsonb_set(jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), '{settings,access}', ${sql.json({ warning: "18" })}), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now() where id = ${profileId}`;
  });
  await page.goto(`/${HANDLE}`);
  await expect(gate(page)).toContainText("18+");
  await expect(page.getByRole("textbox")).toHaveCount(0);
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(link(page)).toBeVisible();
  // The next visit goes straight on.
  const next = await page.request.get(`/${HANDLE}`, { maxRedirects: 0 });
  expect(next.status()).toBe(307);
  expect(next.headers().location).toBe(`/go/${profileId}/${LINK.id}`);
});
