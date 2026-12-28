import type { Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * The footer row on a public page: Cookies, Report and About this account open pop-ups, Privacy appears only once its
 * site page is published, a report is sent, and everything works at phone and desktop sizes and by keyboard.
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Fiona Footer", email: "footer-owner@example.com", password: "footer-owner-password-1" };
const HANDLE = "footerrow";
const PLATFORMS: [string, string][] = [["instagram", "instagram.com"], ["youtube", "youtube.com"], ["tiktok", "tiktok.com"], ["x", "x.com"], ["github", "github.com"], ["twitch", "twitch.tv"]];
const SOCIAL = { id: "00000000-0000-4000-8000-0000000000c1", type: "social", version: 1, visible: true, config: { items: PLATFORMS.map(([platform, host]) => ({ platform, url: `https://${host}/fiona` })) } };
let ip = 0;
const nextIp = () => `198.51.170.${++ip}`;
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

const publishPage = (page: string, body: string) =>
  withDb(
    (sql) =>
      sql`insert into system_settings (key, value) values (${`legal.${page}`}, ${sql.json({ body, published: true, updatedAt: new Date().toISOString() })}) on conflict (key) do update set value = excluded.value`,
  );
const footer = (page: Page) => page.getByRole("navigation", { name: "Page information" });

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Footer");
  await page.locator("#displayName").fill("Fiona Footer");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  await withDb(async (sql) => {
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json([SOCIAL] as never)}) where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
  await context.close();
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

for (const [name, size] of [["phone", { width: 390, height: 844 }], ["desktop", { width: 1440, height: 1000 }]] as const) {
  test(`the footer row shows Report and About, not unpublished pages (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`/${HANDLE}`);
    await expect(footer(page).getByRole("button", { name: "Cookies" })).toBeVisible();
    await expect(footer(page).getByRole("button", { name: "Report" })).toBeVisible();
    await expect(footer(page).getByRole("button", { name: "About this account" })).toBeVisible();
    await expect(footer(page).getByRole("link")).toHaveCount(0);
    const box = await footer(page).getByRole("button", { name: "Report" }).boundingBox();
    expect(box!.height).toBeGreaterThanOrEqual(44);
  });

  test(`About this account opens, closes with Escape and returns focus (${name})`, async ({ page }) => {
    await page.setViewportSize(size);
    await page.goto(`/${HANDLE}`);
    const opener = footer(page).getByRole("button", { name: "About this account" });
    await opener.click();
    const dialog = page.getByRole("dialog", { name: "About this account" });
    await expect(dialog).toContainText(HANDLE);
    await expect(dialog).toContainText("To help keep our community authentic");
    await expect(dialog).toContainText("Joined");
    await expect(dialog).toContainText("Instagram");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    await expect(opener).toBeFocused();
    await opener.click();
    await dialog.getByRole("button", { name: "Close" }).click();
    await expect(dialog).toHaveCount(0);
  });
}

test("a report can be sent, and a bad one is refused before it leaves the page", async ({ page }) => {
  await page.goto(`/${HANDLE}`);
  await footer(page).getByRole("button", { name: "Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Report this page" });
  await expect(dialog.getByRole("link", { name: "Terms" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Choose what you want to report.");
  await dialog.getByRole("radio", { name: "Copyright or trademark" }).check();
  await expect(dialog.getByLabel("Rights holder")).toBeVisible();
  await dialog.getByRole("radio", { name: "Scam, spam or fake account" }).check();
  await expect(dialog.getByLabel("Rights holder")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("alert")).toContainText("Describe what you saw");
  await dialog.getByLabel("What did you see?").fill("Pretends to be a shop");
  await dialog.getByLabel(/Your email/).fill("reporter@example.com");
  await dialog.getByRole("button", { name: "Send report" }).click();
  await expect(dialog.getByRole("status")).toContainText("Thanks. Your report was sent.");
  const rows = await withDb((sql) => sql`select category, details, reporter_email, status from reports where profile_id = ${profileId}`);
  expect(rows).toEqual([expect.objectContaining({ category: "scam", details: "Pretends to be a shop", reporter_email: "reporter@example.com", status: "open" })]);
});

test("published site pages appear as links, in the report text and on their own page", async ({ page }) => {
  await publishPage("cookies", "# Cookies\n\nThis site sets none for visitors.");
  await publishPage("privacy", "Privacy text.");
  await publishPage("terms", "Terms text.");
  await publishPage("contact", "Write to us.");
  await page.goto(`/${HANDLE}`);
  await expect(footer(page).getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/legal/privacy");
  await footer(page).getByRole("button", { name: "Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Report this page" });
  await expect(dialog.getByRole("link", { name: "Terms" })).toHaveAttribute("href", "/legal/terms");
  await expect(dialog.getByRole("link", { name: "visit our Contact page" })).toHaveAttribute("href", "/legal/contact");
  await page.keyboard.press("Escape");
  await footer(page).getByRole("button", { name: "Cookies" }).click();
  await expect(page.getByRole("dialog", { name: "Your privacy choices" }).getByRole("link", { name: "About cookies" })).toHaveAttribute("href", "/legal/cookies");
  await page.goto("/legal/cookies");
  await expect(page.getByRole("heading", { level: 1, name: "Cookies" })).toBeVisible();
  await expect(page.getByText("Last updated")).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Other site pages" }).getByRole("link", { name: "Privacy" })).toBeVisible();
  expect((await page.request.get("/legal/rules")).status()).toBe(404);
});

test("the editor preview shows the row, and its report form can't be sent", async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await page.goto(`/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  // The preview row matches the live page: the pages published above are linked.
  await expect(preview.getByRole("link", { name: "Privacy" })).toHaveAttribute("href", "/legal/privacy");
  await expect(preview.getByRole("button", { name: "Cookies" })).toBeVisible();
  await preview.getByRole("button", { name: "Report" }).click();
  const dialog = page.getByRole("dialog", { name: "Report this page" });
  // The same form as the live page's; only screen readers are told it sends nothing.
  await expect(dialog.getByRole("button", { name: "Send report" })).toHaveAttribute("aria-disabled", "true");
  await expect(dialog.getByRole("button", { name: "Send report" })).toHaveAccessibleDescription("Nothing is sent from the editor preview.");
});

test("a long About text folds behind Read more and unfolds in full", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`/${HANDLE}`);
  await footer(page).getByRole("button", { name: "About this account" }).click();
  const dialog = page.getByRole("dialog", { name: "About this account" });
  await expect(dialog.getByText("Twitch")).not.toBeInViewport();
  await dialog.getByRole("button", { name: "Read more..." }).click();
  await expect(dialog.getByText("Twitch")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Read more..." })).toHaveCount(0);
});
