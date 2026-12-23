import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, openDesignPanel, test } from "./fixtures";

/**
 * The footer's administration: site pages (edit, preview, publish, unpublish, reset with confirmation), the reports
 * queue (status changes, filter, empty state), denial for ordinary users, and the Design > Footer switch for
 * "About this account". Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const OWNER = { name: "Owner Person", email: "owner@example.com", password: "correct-horse-battery" };
const USER = { name: "Fiona Footer", email: "footer-user@example.com", password: "footer-user-password-1" };
const HANDLE = "footerpage";
let ip = 0;
const nextIp = () => `198.51.150.${++ip}`;

async function signIn(page: Page, baseURL: string, who: { email: string; password: string }) {
  await page.context().clearCookies();
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: who.email, password: who.password }, headers: { origin: baseURL, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
}

/** Guarded access to the E2E database (same checks as global-setup.ts). */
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

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.151.1" } });
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill(OWNER.name);
    await page.locator("#email").fill(OWNER.email);
    await page.locator("#password").fill(OWNER.password);
    await page.locator("#confirm").fill(OWNER.password);
    await page.getByRole("button", { name: "Create administrator" }).click();
    await expect(page.getByRole("status")).toContainText("ready");
  }
  const res = await page.request.post("/api/auth/sign-up/email", { data: { name: USER.name, email: USER.email, password: USER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await context.close();
});

test("an ordinary user can't open the site pages or the reports", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, USER);
  for (const path of ["/admin/pages", "/admin/pages/privacy", "/admin/reports"]) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/dashboard\?denied=1$/);
  }
});

test("the administrator edits, previews, publishes, unpublishes and resets a site page", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, OWNER);
  await page.goto("/admin/pages");
  await expect(page.getByTestId("legal-row-privacy")).toContainText("Not published");
  await expect(page.getByRole("list", { name: "Site pages" }).getByRole("listitem")).toHaveCount(5);
  await page.getByRole("link", { name: "Edit Privacy" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Privacy" })).toBeVisible();
  await expect(page.getByText("Templates aren't legal advice. Review the text before you publish.")).toBeVisible();
  const text = page.getByLabel("Privacy text");
  await text.fill("# Our privacy page\n\n- First point\n\nSee [the site](https://example.com).");
  await expect(page.locator("#legal-count")).toContainText("of 20,000 characters");
  await page.getByRole("button", { name: "Preview" }).click();
  const preview = page.getByTestId("legal-preview");
  await expect(preview.getByRole("heading", { name: "Our privacy page" })).toBeVisible();
  await expect(preview.getByRole("link", { name: "the site" })).toHaveAttribute("href", "https://example.com/");

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Privacy saved.");
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Privacy is published.");
  await expect(page.getByRole("link", { name: "View the public page" })).toHaveAttribute("href", "/legal/privacy");
  await expect(page.getByRole("button", { name: "Unpublish" })).toBeVisible();

  await page.getByRole("button", { name: "Unpublish" }).click();
  await expect(page.getByRole("status")).toContainText("no longer published");

  // Reset asks first, and says the page is unpublished.
  await page.getByRole("button", { name: "Publish", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("Privacy is published.");
  await page.getByRole("button", { name: "Reset to template" }).click();
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("unpublished");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await expect(text).toHaveValue(/Our privacy page/);
  await page.getByRole("button", { name: "Reset to template" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Reset to template" }).click();
  await expect(page.getByRole("status")).toContainText("reset to the template");
  await expect(text).not.toHaveValue(/Our privacy page/);
  await expect(page.getByRole("button", { name: "Publish", exact: true })).toBeVisible();
  await page.goto("/admin/pages");
  await expect(page.getByTestId("legal-row-privacy")).toContainText("Not published");
});

test("an unknown site page is a 404", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, OWNER);
  const res = await page.goto("/admin/pages/nope");
  // The admin pages stream, so the 404 is the not-found boundary in the body, not the status line.
  expect(await res?.text()).toContain("NEXT_HTTP_ERROR_FALLBACK;404");
  await expect(page.getByText("The page you're looking for doesn't exist.")).toBeVisible();
});

test("the reports queue filters by status and a report moves between statuses", async ({ page, baseURL }) => {
  await withDb((sql) => sql`insert into reports (handle, category, details, reporter_email) values (${HANDLE}, 'scam', ${"Looks like a fake shop.\nSecond line."}, 'reporter@example.com')`);
  await signIn(page, baseURL!, OWNER);
  await page.goto("/admin/reports");
  await expect(page.getByText("Reporter emails are deleted when a report is closed or after 90 days.")).toBeVisible();
  const item = page.getByRole("listitem").filter({ hasText: "Looks like a fake shop." });
  await expect(item).toContainText("Scam, spam or fake account");
  await expect(item).toContainText("reporter@example.com");
  await expect(item.getByRole("link", { name: `@${HANDLE}` })).toHaveAttribute("href", `/${HANDLE}`);
  await expect(page.getByRole("link", { name: /^Reports ?, \d+ open$/ }).first()).toBeVisible();

  await item.getByRole("button", { name: "Dismiss" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Looks like a fake shop." })).toHaveCount(0);
  await page.getByRole("link", { name: "Dismissed" }).click();
  const closed = page.getByRole("listitem").filter({ hasText: "Looks like a fake shop." });
  await expect(closed).toBeVisible();
  await expect(closed).not.toContainText("reporter@example.com");
  await closed.getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByTestId("reports-empty")).toContainText("No dismissed reports.");
  await page.getByRole("link", { name: "Open", exact: true }).click();
  await page.getByRole("listitem").filter({ hasText: "Looks like a fake shop." }).getByRole("button", { name: "Mark acted on" }).click();
  await page.getByRole("link", { name: "Acted on" }).click();
  await expect(page.getByRole("listitem").filter({ hasText: "Looks like a fake shop." })).toBeVisible();
});

test("the Design > Footer switch for About this account saves", async ({ page, baseURL }) => {
  await signIn(page, baseURL!, USER);
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Footer");
  await page.locator("#displayName").fill("Fiona");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  const editor = page.url();
  await page.locator("[data-hydrated]").waitFor();
  await openDesignPanel(page, "Footer");
  const toggle = page.getByRole("switch", { name: "Show About this account" });
  await expect(toggle).toBeChecked();
  await toggle.click();
  await page.getByRole("button", { name: "Save changes" }).filter({ visible: true }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Draft saved");
  await page.goto(editor);
  await page.locator("[data-hydrated]").waitFor();
  await openDesignPanel(page, "Footer");
  await expect(page.getByRole("switch", { name: "Show About this account" })).not.toBeChecked();
});
