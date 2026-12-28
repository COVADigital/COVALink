import type { Browser, Page } from "@playwright/test";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { expect, openBlock, test } from "./fixtures";

/**
 * A pre-save's Get Notified on the built app. On MAIL (:3103, SMTP to the runner's sink) visitors ask by keyboard at
 * 320 px and confirm from the email, the owner moves the release to now in the editor, and the server's own timer
 * sends each waiting person one email. On MAIN, without SMTP, there is no button and the editor says why.
 * Serial: steps build on each other.
 */
test.describe.configure({ mode: "serial" });

const MAIL = process.env.E2E_MAIL_BASE_URL!;
const SINK = process.env.E2E_MAIL_URL!;
const OWNER = { name: "Nell Notify", email: "notify-owner@example.com", password: "notify-owner-password-1" };
const HANDLE = "notifypage";
const BLOCK = "00000000-0000-4000-8000-000000000001";
const POSTAL = "PO Box 77, Leeds";
const BROWSER = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/141.0.0.0 Safari/537.36";
let ip = 0;
const nextIp = () => `198.51.189.${++ip}`;
let profileId = "";
let addedPages: string[] = [];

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
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const res = await context.request.post(`${baseURL}/api/auth/sign-up/email`, { data: OWNER, headers: { origin: baseURL! } });
  expect(res.status()).toBe(200);
  const page = await context.newPage();
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Notify");
  await page.locator("#displayName").fill("Nell");
  await page.getByRole("button", { name: "Create profile" }).click();
  await page.waitForURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileId = page.url().split("/").pop()!;
  await context.close();
  const blocks = [
    {
      id: BLOCK,
      type: "presave",
      version: 2,
      visible: true,
      config: { title: "Night Drive", artist: "Nell", releaseAt: "2099-01-02T00:00:00.000Z", releaseZone: "UTC", services: [{ service: "spotify", url: "https://outside.example.com/presave", label: "Pre-Save" }], notify: true, notifyAddress: POSTAL },
    },
  ];
  await withDb(async (sql) => {
    await sql`update users set email_verified = true where email = ${OWNER.email}`;
    await sql`insert into system_settings (key, value) values ('audience.presaveNotifyEnabled', 'true'::jsonb) on conflict (key) do update set value = excluded.value`;
    for (const key of ["legal.terms", "legal.privacy"]) {
      const added = await sql`insert into system_settings (key, value) values (${key}, ${sql.json({ body: "Our page.", published: true, updatedAt: new Date().toISOString() })}) on conflict (key) do nothing returning key`;
      if (added.length) addedPages.push(key);
    }
    await sql`update profiles set draft = jsonb_set(draft, '{blocks}', ${sql.json(blocks as never)}), draft_revision = draft_revision + 1 where id = ${profileId}`;
    await sql`update profiles set published = draft, published_revision = draft_revision, published_at = now(), is_published = true where id = ${profileId}`;
  });
});

test.afterAll(async () => {
  await withDb((sql) => sql`delete from system_settings where key = any(${["audience.presaveNotifyEnabled", ...addedPages]})`);
  addedPages = [];
});

test.beforeEach(async ({ context }) => {
  await context.setExtraHTTPHeaders({ "x-forwarded-for": nextIp() });
});

const emails = async (to: string) => ((await (await fetch(`${SINK}/messages`)).json()) as { to: string[]; raw: string; text: string }[]).filter((m) => m.to.includes(to));
const linkIn = (text: string, page: "confirm" | "remove") => `${MAIL}/auth/subscribe/${page}#token=${new RegExp(`/auth/subscribe/${page}#token=([^\\s"<>&]+)`).exec(text)![1]}`;
/** A header's value, with its folded lines joined. */
const header = (raw: string, name: string) => new RegExp(`^${name}:(.*(?:\\r?\\n[ \\t].*)*)`, "im").exec(raw)?.[1].replace(/\r?\n[ \t]+/g, " ").trim();

async function openSheet(page: Page, base = MAIL) {
  await page.goto(`${base}/${HANDLE}`);
  await page.getByRole("button", { name: /^Night Drive/ }).focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByRole("dialog", { name: "Night Drive" });
  await expect(sheet).toBeVisible();
  return sheet;
}

/** Asks for the release email by keyboard alone, then confirms from the email. Returns the confirmation email. */
async function ask(page: Page, email: string, news: boolean) {
  const sheet = await openSheet(page);
  await sheet.getByRole("button", { name: "Get Notified" }).focus();
  await page.keyboard.press("Enter");
  const field = sheet.getByLabel("Email address");
  await expect(field).toBeFocused();
  await page.keyboard.type(email);
  const box = sheet.getByRole("checkbox", { name: /^Also join the email list/ });
  await expect(box).not.toBeChecked();
  if (news) {
    await page.keyboard.press("Tab");
    await expect(box).toBeFocused();
    await page.keyboard.press("Space");
  }
  await field.press("Enter");
  await expect(sheet.getByRole("status").filter({ hasText: "Check your email and open the link to confirm." })).toBeFocused();
  await expect(sheet.getByRole("link", { name: "Pre-Save on Spotify" })).toBeVisible();
  await expect.poll(async () => (await emails(email)).length, { timeout: 10_000 }).toBe(1);
  const [message] = await emails(email);

  await page.goto(linkIn(message.text, "confirm"));
  await expect(page.getByRole("heading", { name: "Confirm your release reminder" })).toBeVisible();
  await expect(page.getByText('one email when "Night Drive" is out')).toBeVisible();
  await noSideways(page);
  await page.getByRole("button", { name: news ? "Confirm both" : "Confirm", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("subscribe-done")).toContainText("You'll get one email when it's out.");
  return message;
}

const noSideways = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("visitors ask by keyboard on a small phone and confirm by email", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 700 });
  const html = await (await page.request.get(`${MAIL}/${HANDLE}`, { headers: { "user-agent": BROWSER } })).text();
  expect(html).toContain("Night Drive");
  expect(html).not.toContain(POSTAL);

  const sheet = await openSheet(page);
  await sheet.getByRole("button", { name: "Get Notified" }).click();
  for (const button of await sheet.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await noSideways(page);

  await ask(page, "news@example.com", true);
  await ask(page, "plain@example.com", false);
  const cancelled = await ask(page, "cancelled@example.com", false);
  await page.goto(linkIn(cancelled.text, "remove"));
  await expect(page.getByRole("heading", { name: "Cancel your release reminder" })).toBeVisible();
  await page.getByRole("button", { name: "Delete my email" }).click();
  await expect(page.getByTestId("subscribe-done")).toHaveText("Your email address was deleted. You won't get a release email.");
});

test("the editor preview draws the form and sends nothing", async ({ page }) => {
  await signIn(page, MAIL);
  await openEditor(page, MAIL);
  let posted = 0;
  page.on("request", (r) => void (r.url().endsWith("/api/presave/notify") && posted++));
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await preview.getByRole("button", { name: /^Night Drive/ }).click();
  const sheet = preview.getByRole("dialog", { name: "Night Drive" });
  await sheet.getByRole("button", { name: "Get Notified" }).click();
  await sheet.getByLabel("Email address").fill("preview@example.com");
  await expect(sheet.getByRole("button", { name: "Get Notified" })).toHaveAttribute("aria-disabled", "true");
  await sheet.getByLabel("Email address").press("Enter");
  await expect(sheet.getByLabel("Email address")).toBeVisible();
  expect(posted).toBe(0);
});

test("the owner moves the release to now, and each person waiting gets one email", async ({ page, request }) => {
  test.setTimeout(180_000);
  await signIn(page, MAIL);
  const details = await openEditor(page, MAIL);
  await expect(details.getByTestId("notify-counts")).toHaveText("2 waiting");
  await expect(details.getByText("2 people are waiting. For a different release, add a new block.")).toBeVisible();
  const [date, time] = new Date(Date.now() - 60_000).toISOString().split("T");
  await details.getByLabel("Date", { exact: true }).fill(date);
  await details.getByLabel("Time", { exact: true }).fill(time.slice(0, 5));
  await page.getByRole("button", { name: /^Publish( changes)?$/ }).click();
  await expect(page.getByTestId("editor-status").filter({ visible: true })).toContainText("Published");

  // The server looks every minute.
  for (const to of ["news@example.com", "plain@example.com"]) await expect.poll(async () => (await emails(to)).length, { timeout: 90_000, intervals: [1_000] }).toBe(2);
  const [, message] = await emails("news@example.com");
  expect(header(message.raw, "Subject")).toContain("Night Drive");
  expect(header(message.raw, "List-Unsubscribe-Post")).toBe("List-Unsubscribe=One-Click");
  expect(message.text).toContain(POSTAL);
  expect(message.text).toContain(`${MAIL}/${HANDLE}`);
  expect(message.text).not.toContain("outside.example.com");

  // The mail program's own unsubscribe button: no cookie, no origin. It takes the person off the email list too.
  await expect.poll(list).toEqual(["news@example.com"]);
  const url = /^<(.+)>$/.exec(header(message.raw, "List-Unsubscribe")!)![1];
  expect((await request.get(url, { maxRedirects: 0 })).status()).toBe(405);
  expect((await request.post(url, { form: { "List-Unsubscribe": "One-Click" }, maxRedirects: 0 })).status()).toBe(200);
  expect(await list()).toEqual([]);

  // Another look by the timer sends nobody a second email, and no address is left. Unsubscribing deleted the other row.
  await page.waitForTimeout(65_000);
  expect(await Promise.all(["news@example.com", "plain@example.com", "cancelled@example.com"].map(async (to) => (await emails(to)).length))).toEqual([2, 2, 1]);
  expect(await withDb((sql) => sql`select state, email from presave_notices where profile_id = ${profileId} `)).toEqual([{ state: "sent", email: null }]);
});

test("after the release there is no button, and the editor shows what was sent", async ({ page }) => {
  const sheet = await openSheet(page);
  await expect(sheet).toContainText("Out now");
  await expect(sheet.getByRole("button", { name: "Get Notified" })).toHaveCount(0);
  await signIn(page, MAIL);
  const details = await openEditor(page, MAIL);
  await expect(details.getByTestId("notify-counts")).toHaveText("1 sent");
  await expect(details.getByText("Visitors don't see the button: the release is out.")).toBeVisible();
});

test("without email there is no button, and the editor says why", async ({ page, baseURL }) => {
  await withDb((sql) => sql`update profiles set draft = jsonb_set(draft, '{blocks,0,config,releaseAt}', '"2099-01-02T00:00:00.000Z"'), draft_revision = draft_revision + 1 where id = ${profileId}`);
  await signIn(page, baseURL!);
  const details = await openEditor(page, baseURL!);
  await expect(details.getByText("Visitors don't see the button: email isn't set up on this server.")).toBeVisible();
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await preview.getByRole("button", { name: /^Night Drive/ }).click();
  const sheet = preview.getByRole("dialog", { name: "Night Drive" });
  await expect(sheet.getByRole("link", { name: "Pre-Save on Spotify" })).toBeVisible();
  await expect(sheet.getByRole("button", { name: "Get Notified" })).toHaveCount(0);
  await openSheet(page, baseURL!);
  await expect(page.getByRole("button", { name: "Get Notified" })).toHaveCount(0);
});

const list = () => withDb(async (sql) => (await sql`select email from audience_contacts where profile_id = ${profileId}`).map((r) => r.email as string));

/** The editor with the pre-save's Release info open. */
async function openEditor(page: Page, base: string) {
  await page.goto(`${base}/dashboard/profiles/${profileId}`);
  await page.locator("[data-hydrated]").waitFor();
  const details = await openBlock(page, page.getByTestId("block-list").filter({ visible: true }).locator(`[data-block-id="${BLOCK}"]`));
  await details.getByRole("button", { name: /^Pre-save details/ }).click();
  await details.getByRole("button", { name: "Release info" }).click();
  return details;
}

async function signIn(page: Page, base: string) {
  const res = await page.request.post(`${base}/api/auth/sign-in/email`, { data: { email: OWNER.email, password: OWNER.password }, headers: { origin: base, "x-forwarded-for": nextIp() } });
  expect(res.status()).toBe(200);
}
