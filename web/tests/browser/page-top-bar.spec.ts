import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, test } from "./fixtures";

/**
 * The buttons at the top of the public page and the share menu on links: the
 * owner turns the Subscribe button on in the Header section, the preview shows
 * the same bar, visitors share the page or one link, and sign up from the
 * pop-up on MAIL (:3103, SMTP to the runner's sink, same database). Serial:
 * steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const MAIL = process.env.E2E_MAIL_BASE_URL!;
const SINK = process.env.E2E_MAIL_URL!;
const OWNER = { name: "Tara Topbar", email: "topbar-owner@example.com", password: "topbar-password-123" };
const HANDLE = "topbarpage";
const SECRET = "https://secret.example.com/vip";
let ip = 0;
const nextIp = () => `198.51.140.${++ip}`;
let profileUrl = "";
let profileId = "";

/** A signed-out visitor with its own client address. */
async function visitor(browser: Browser, viewport = { width: 390, height: 844 }) {
  const context = await browser.newContext({ viewport, permissions: ["clipboard-read", "clipboard-write"], extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const page = await context.newPage();
  await page.goto(`${MAIL}/${HANDLE}`);
  return { context, page };
}
const share = (page: Page) => page.getByRole("button", { name: "Share this page" });
const dialog = (page: Page, name: string) => page.getByRole("dialog", { name, exact: true });
const ID = (n: number) => `00000000-0000-4000-8000-0000000000b${n}`;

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

test.beforeAll(async ({ browser, baseURL }) => {
  const context = await browser.newContext();
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: baseURL!, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
});

test("the owner turns the Subscribe button on in the Header section, and the preview shows the page's own bar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Top bar");
  await page.locator("#displayName").fill("Tara");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileUrl = page.url();
  profileId = profileUrl.split("/").pop()!;
  await withDb(async (sql) => {
    await sql`update users set email_verified = true where email = ${OWNER.email}`;
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json([
      { id: ID(1), type: "link", version: 2, visible: true, config: { title: "Shop", url: "https://shop.example.com/" } },
      { id: ID(2), type: "link", version: 3, visible: true, config: { title: "Members", url: SECRET, lock: "code", lockSecret: "864210" } },
      { id: ID(3), type: "email", version: 1, visible: true, config: { label: "Write to me", email: "tara@example.com" } },
    ] as never)}) where id = ${profileId}`;
  });
  await page.goto(`${profileUrl}?tab=header`);
  await page.locator("[data-hydrated]").waitFor();
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await expect(share(page)).toHaveCount(1);
  await expect(preview.getByRole("button", { name: "Subscribe", exact: true })).toHaveCount(0);

  await page.getByRole("tab", { name: /Header/ }).click();
  await page.getByRole("switch", { name: "Subscribe button" }).click();
  await expect(page.getByRole("note").filter({ hasText: "Email isn't set up on this server" }).filter({ visible: true })).toBeVisible();
  await preview.getByRole("button", { name: "Subscribe", exact: true }).click();
  // In the preview the form does nothing.
  await expect(dialog(page, "Subscribe").getByLabel("Email address")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog(page, "Subscribe")).toHaveCount(0);
  // The section's own Cancel puts the switch back.
  const toggle = page.getByRole("switch", { name: "Subscribe button" });
  await page.getByRole("button", { name: "Cancel", exact: true }).filter({ visible: true }).click();
  await page.getByRole("alertdialog", { name: "Undo all changes?" }).getByRole("button", { name: "Undo all changes" }).click();
  await expect(toggle).not.toBeChecked();
  await expect(page.getByRole("button", { name: "Cancel", exact: true }).filter({ visible: true })).toHaveCount(0);
  await toggle.click();
  await expect(page.getByRole("button", { name: "Save changes" }).filter({ visible: true })).toBeEnabled();
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");
});

test("without email the button is left out, and sharing still works", async ({ page }) => {
  await page.goto(`/${HANDLE}`);
  await expect(share(page)).toBeVisible();
  await expect(page.getByRole("button", { name: "Subscribe", exact: true })).toHaveCount(0);
});

test("a visitor shares the page: a card, Copy link and the apps; closing gives the focus back", async ({ browser }) => {
  const { context, page } = await visitor(browser);
  await share(page).click();
  const sheet = dialog(page, "Share this page");
  await expect(sheet).toContainText(`${new URL(MAIL).host}/${HANDLE}`);
  await sheet.getByRole("button", { name: "Copy link" }).click();
  await expect(sheet.getByRole("status")).toHaveText("Link copied.");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${MAIL}/${HANDLE}`);
  await expect(sheet.getByRole("link", { name: "Share with WhatsApp" })).toHaveAttribute("href", `https://wa.me/?text=${encodeURIComponent(`${MAIL}/${HANDLE}`)}`);
  // LinkedIn's logo is a mask over a background, so a style for the circle must not paint over it.
  await expect(sheet.locator('[data-logo="linkedin"]')).toHaveCSS("background-color", "rgb(0, 0, 0)");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(share(page)).toBeFocused();
  // A press beside the pop-up closes it too.
  await share(page).click();
  await page.mouse.click(5, 5);
  await expect(sheet).toHaveCount(0);
  await context.close();
});

test("a link's menu shares its counted address; a locked link's shares only its place on the page", async ({ browser }) => {
  const { context, page } = await visitor(browser);
  const copied = async (title: string) => {
    await page.getByRole("button", { name: `Share ${title}`, exact: true }).click();
    const sheet = dialog(page, "Share link");
    await sheet.getByRole("button", { name: "Copy link" }).click();
    await expect(sheet.getByRole("status")).toHaveText("Link copied.");
    expect(await sheet.innerHTML()).not.toContain("secret.example.com");
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toHaveCount(0);
    return page.evaluate(() => navigator.clipboard.readText());
  };
  const shop = await copied("Shop");
  expect(shop).toBe(`${MAIL}/go/${profileId}/${ID(1)}?src=share`);
  const res = await page.request.get(shop, { maxRedirects: 0 });
  expect(res.headers().location).toBe("https://shop.example.com/");
  expect(await copied("Members")).toBe(`${MAIL}/${HANDLE}#profile-block-${ID(2)}`);
  expect(await copied("Write to me")).toBe(`${MAIL}/${HANDLE}#profile-block-${ID(3)}`);
  expect(await page.content()).not.toContain("secret.example.com");
  await context.close();
});

test("a visitor subscribes from the button and confirms by email", async ({ page, browser }) => {
  await fetch(`${SINK}/messages`, { method: "DELETE" });
  const { context, page: visit } = await visitor(browser);
  await visit.getByRole("button", { name: "Subscribe", exact: true }).click();
  const form = visit.getByRole("form", { name: "Subscribe to Tara" });
  await expect(form.getByText("By subscribing, you agree to share your email with Tara.")).toBeVisible();
  await form.getByLabel("Email address").fill("fan@example.com");
  await form.getByRole("button", { name: "Subscribe" }).click();
  await expect(form.getByRole("status")).toContainText("check your inbox");
  // Only this visitor's mail, so nothing else in the shared test mailbox can match.
  const messages = async (): Promise<{ to: string[]; text: string }[]> =>
    ((await (await fetch(`${SINK}/messages`)).json()) as { to: string[]; text: string }[]).filter((m) => m.to.includes("fan@example.com"));
  await expect.poll(async () => (await messages()).length, { timeout: 10_000 }).toBe(1);
  const token = /confirm#token=([^\s"<>&]+)/.exec((await messages())[0].text)![1];
  await visit.goto(`${MAIL}/auth/subscribe/confirm#token=${token}`);
  await visit.getByRole("button", { name: "Confirm subscription" }).click();
  await expect(visit.getByTestId("subscribe-done")).toBeFocused();
  await context.close();
  await page.goto(`${profileUrl}/audience`);
  await expect(page.getByRole("row").filter({ hasText: "fan@example.com" })).toContainText("Subscribe button");
});

test("the bar and the menus are large enough to tap, and nothing overlaps or overflows on a narrow phone", async ({ browser }) => {
  const { context, page } = await visitor(browser, { width: 320, height: 640 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  const menu = (await page.getByRole("button", { name: "Share Shop", exact: true }).boundingBox())!;
  expect(Math.min(menu.width, menu.height)).toBeGreaterThanOrEqual(44);
  const bar = (await page.locator(".pp-bar").boundingBox())!;
  const name = (await page.getByTestId("profile-name").boundingBox())!;
  expect(name.y).toBeGreaterThanOrEqual(bar.y + bar.height);
  await share(page).click();
  const sheet = (await dialog(page, "Share this page").boundingBox())!;
  expect(sheet.x).toBeGreaterThanOrEqual(0);
  expect(sheet.x + sheet.width).toBeLessThanOrEqual(320);
  await context.close();
});
