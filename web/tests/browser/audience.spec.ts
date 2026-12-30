import type { Browser, Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { config } from "dotenv";
import postgres from "postgres";
import { assertTestDatabaseMarker, assertTestDatabaseUrl } from "../../scripts/test-db-guard.mjs";
import { addBlock, expect, openWorkspaceMenu, test } from "./fixtures";

/**
 * Browser workflows for the Subscribe block and the Audience page. Without
 * SMTP (MAIN) the page and the block editor explain that email is needed, and
 * the public page leaves the block out. On MAIL (:3103, SMTP to the runner's
 * sink, same database) a visitor signs up, confirms from the emailed link (the
 * token leaves the address bar and works once), and the owner sees, exports
 * and deletes the contact; a second visitor removes themselves with the remove
 * link. The owner stays on MAIN, where sign-in doesn't need verification.
 * Serial: steps build on each other. Every test also fails on CSP violations
 * or page errors (fixtures.ts).
 */
test.describe.configure({ mode: "serial" });

const MAIL = process.env.E2E_MAIL_BASE_URL!;
const SINK = process.env.E2E_MAIL_URL!;
const OWNER = { name: "Ada Audience", email: "audience-owner@example.com", password: "audience-password-123" };
const HANDLE = "audiencepage";
const FAN = "fan-one@example.com";
const LEAVER = "fan-two@example.com";
let ip = 0;
const nextIp = () => `198.51.130.${++ip}`;
let profileUrl = "";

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

interface SinkMessage {
  to: string[];
  raw: string;
  text: string;
}
const sinkMessages = async (): Promise<SinkMessage[]> => (await fetch(`${SINK}/messages`)).json();
const clearSink = () => fetch(`${SINK}/messages`, { method: "DELETE" });
async function tokensFor(to: string) {
  await expect.poll(async () => (await sinkMessages()).filter((m) => m.to.includes(to)).length, { timeout: 10_000 }).toBe(1);
  const { text } = (await sinkMessages()).find((m) => m.to.includes(to))!;
  const pick = (page: string) => decodeURIComponent(new RegExp(`${page}#token=([^\\s"<>&]+)`).exec(text)![1]);
  return { confirm: pick("/auth/subscribe/confirm"), remove: pick("/auth/subscribe/remove") };
}

test.beforeAll(async ({ browser, baseURL }: { browser: Browser; baseURL?: string }) => {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": "198.51.131.1" } });
  const page = await context.newPage();
  await page.goto("/setup");
  if (await page.locator("#token").count()) {
    await page.locator("#token").fill(process.env.E2E_SETUP_TOKEN!);
    await page.locator("#name").fill("Setup Owner");
    await page.locator("#email").fill("audience-admin@example.com");
    await page.locator("#password").fill("correct-horse-battery");
    await page.locator("#confirm").fill("correct-horse-battery");
    await page.getByRole("button", { name: "Create administrator" }).click();
    await expect(page.getByRole("status")).toContainText("ready");
  }
  const res = await page.request.post("/api/auth/sign-up/email", {
    data: OWNER,
    headers: { origin: baseURL!, "x-forwarded-for": nextIp() },
  });
  expect(res.status()).toBe(200);
  await context.close();
});

test.beforeEach(async ({ page, baseURL }) => {
  const res = await page.request.post("/api/auth/sign-in/email", {
    data: { email: OWNER.email, password: OWNER.password },
    headers: { origin: baseURL!, "x-forwarded-for": nextIp() },
  });
  expect(res.status()).toBe(200);
});

const status = (page: Page) => page.getByTestId("editor-status").filter({ visible: true });

/** A signed-out visitor on MAIL with its own client address. */
async function visitor(browser: Browser) {
  const context = await browser.newContext({ extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  return { context, page: await context.newPage() };
}

async function signUp(browser: Browser, email: string) {
  const { context, page } = await visitor(browser);
  await page.goto(`${MAIL}/${HANDLE}`);
  const form = page.getByRole("form", { name: "Join the club" });
  await form.getByLabel("Email address").fill(email);
  await form.getByRole("button", { name: "Sign me up" }).click();
  await expect(form.getByRole("status")).toContainText("check your inbox");
  await expect(form.getByLabel("Email address")).toHaveCount(0);
  await expect(form.getByText("By subscribing")).toHaveCount(0);
  await context.close();
}

/** `/subscribe` is where links emailed before the pages moved under /auth point; they redirect, keeping the token. */
async function useLink(browser: Browser, action: "confirm" | "remove", token: string, base: "/auth/subscribe" | "/subscribe" = "/auth/subscribe") {
  const { context, page } = await visitor(browser);
  await page.goto(`${MAIL}${base}/${action}#token=${encodeURIComponent(token)}`);
  const button = page.getByRole("button", { name: action === "confirm" ? "Confirm subscription" : "Remove my email" });
  await expect(button).toBeVisible();
  expect(page.url()).toBe(`${MAIL}/auth/subscribe/${action}`);
  await button.click();
  await expect(page.getByTestId("subscribe-done")).toBeFocused();
  return { context, page };
}

test("without email: the Audience page and the block editor say so, and the public page leaves the block out", async ({ page }) => {
  await page.goto("/dashboard/profiles");
  await page.locator("#handle").fill(HANDLE);
  await page.locator("#label").fill("Audience");
  await page.locator("#displayName").fill("Ada");
  await page.getByRole("button", { name: "Create profile" }).click();
  await expect(page).toHaveURL(/\/dashboard\/profiles\/[0-9a-f-]{36}$/);
  profileUrl = page.url();

  await (await openWorkspaceMenu(page)).getByRole("link", { name: "Audience" }).click();
  await expect(page).toHaveURL(`${profileUrl}/audience`);
  await expect(page.getByRole("heading", { level: 1, name: "Audience" })).toBeVisible();
  await expect(page.getByRole("note").filter({ hasText: "Email isn't set up on this server" })).toBeVisible();
  await expect(page.getByTestId("audience-empty")).toBeVisible();
  await expect(page.getByRole("link", { name: "Set up: Collect subscribers" })).toHaveAttribute("href", `${new URL(profileUrl).pathname}?open=add`);
  await page.getByRole("link", { name: "Add a Subscribe block" }).click();
  await expect(page.getByRole("dialog", { name: "Add", exact: true })).toBeVisible();
  await expect(page).toHaveURL(profileUrl);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Add", exact: true })).toHaveCount(0);

  const card = await addBlock(page, "subscribe");
  await expect(card.getByRole("note").filter({ hasText: "Email isn't set up on this server" })).toBeVisible();
  await card.getByLabel("Title").fill("Join the club");
  await card.getByLabel("Button label").fill("Sign me up");
  // Visitors don't get the block without email, so the preview doesn't either.
  const preview = page.getByTestId("profile-preview").filter({ visible: true });
  await expect(preview.getByRole("button", { name: "Sign me up" })).toHaveCount(0);
  await page.getByRole("button", { name: /^Publish/ }).click();
  await expect(status(page)).toContainText("Published");

  await page.goto(`/${HANDLE}`);
  await expect(page.getByText("Ada", { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("form", { name: "Join the club" })).toHaveCount(0);

  await page.goto(`${profileUrl}/audience`);
  // Nobody can sign up without email, so the page doesn't say it is ready.
  await expect(page.getByTestId("audience-none").getByRole("heading")).toHaveText("No sign-ups yet");
  await expect(page.getByRole("link", { name: "Manage: Collect subscribers" })).toHaveAttribute("href", `${new URL(profileUrl).pathname}?open=content`);
});

test("the tools carousel moves one card per press, by keyboard too, and jumps for people who ask for less motion", async ({ page }) => {
  await page.goto(`${profileUrl}/audience`);
  const list = page.getByTestId("audience-tools");
  const cards = list.getByRole("listitem");
  await expect(cards).toHaveCount(10);
  const left = () => list.evaluate((el) => Math.round(el.scrollLeft));
  const step = await cards.nth(1).evaluate((el) => (el as HTMLElement).offsetLeft);
  const previous = page.getByRole("button", { name: "Previous tools" });
  const more = page.getByRole("button", { name: "More tools" });
  await expect(previous).toBeHidden();
  await more.click();
  await expect.poll(left).toBe(step);
  await expect(previous).toBeVisible();
  await more.focus();
  await page.keyboard.press("Enter");
  await expect.poll(left).toBe(2 * step);

  await page.emulateMedia({ reducedMotion: "reduce" });
  // Read in the same task as the press: there is no slide to wait for.
  expect(await previous.evaluate((b, id) => ((b as HTMLElement).click(), Math.round(document.querySelector(`[data-testid="${id}"]`)!.scrollLeft)), "audience-tools")).toBe(step);
  await previous.click();
  await expect.poll(left).toBe(0);
  // Back at the start the arrow keeps its focus, and goes once focus leaves it.
  await expect(previous).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(previous).toBeHidden();

  // Tab reaches every card's button and brings it into view.
  await cards.last().getByRole("link").focus();
  await expect(cards.last()).toBeInViewport({ ratio: 0.9 });
  await expect(more).toBeHidden();
});

test("phone width: the Audience page fits, and its tools are large enough to tap", async ({ page }) => {
  await page.setViewportSize({ width: 375, height: 740 });
  await page.goto(`${profileUrl}/audience`);
  const link = page.getByRole("link", { name: "Set up: Show your socials" });
  await link.scrollIntoViewIfNeeded();
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
});

test("with email, an unverified owner is told to verify, does so from the Account page, and only then can visitors sign up", async ({ page, browser }) => {
  // Before: no form on the public page.
  const before = await visitor(browser);
  await before.page.goto(`${MAIL}/${HANDLE}`);
  await expect(before.page.getByText("Ada", { exact: true }).first()).toBeVisible();
  await expect(before.page.getByRole("form", { name: "Join the club" })).toHaveCount(0);
  await before.context.close();

  // The session from MAIN works on MAIL (cookies are per host).
  await clearSink();
  await page.goto(`${MAIL}${new URL(profileUrl).pathname}/audience`);
  const note = page.getByRole("note").filter({ hasText: "Verify your email address to collect sign-ups" });
  await expect(note).toBeVisible();
  await note.getByRole("link", { name: "Verify on the Account page" }).click();
  await expect(page.getByText("Not verified.", { exact: false })).toBeVisible();
  await page.getByRole("button", { name: "Send verification link" }).click();
  await expect(page.getByText("We've sent a verification link.")).toBeVisible();

  await expect.poll(async () => (await sinkMessages()).filter((m) => m.to.includes(OWNER.email)).length, { timeout: 10_000 }).toBe(1);
  const text = (await sinkMessages()).find((m) => m.to.includes(OWNER.email))!.text;
  const token = decodeURIComponent(/\/verify-email#token=([^\s"<>&]+)/.exec(text)![1]);
  await page.goto(`${MAIL}/verify-email#token=${encodeURIComponent(token)}`);
  await page.getByRole("button", { name: "Verify my email" }).click();
  await expect(page.getByTestId("verify-verified")).toBeFocused();

  await page.goto(`${MAIL}${new URL(profileUrl).pathname}/audience`);
  await expect(page.getByRole("note").filter({ hasText: "Verify your email address" })).toHaveCount(0);
  const after = await visitor(browser);
  await after.page.goto(`${MAIL}/${HANDLE}`);
  await expect(after.page.getByRole("form", { name: "Join the club" })).toBeVisible();
  await after.context.close();
  const heading = page.getByTestId("audience-none").getByRole("heading");
  await expect(heading).toHaveText("You're ready to collect sign-ups");

  // It goes by the published page: while that has no form, a block that is only in the draft doesn't count.
  const id = profileUrl.split("/").pop()!;
  const [{ published }] = await withDb((sql) => sql`select published from profiles where id = ${id}`);
  const revise = (doc: postgres.JSONValue) => withDb((sql) => sql`update profiles set published = ${sql.json(doc)}, published_revision = published_revision + 1, draft_revision = draft_revision + 1 where id = ${id}`);
  await revise({ ...published, blocks: [] });
  try {
    await page.reload();
    await expect(heading).toHaveText("No sign-ups yet");
  } finally {
    await revise(published);
  }
});

test("the switch for emails about new subscribers works by keyboard, survives a reload and fits a narrow phone", async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 640 });
  await page.goto(`${profileUrl}/audience`);
  const toggle = page.getByRole("switch", { name: "Email me about new subscribers" });
  await expect(toggle).not.toBeChecked();
  await expect(toggle).toHaveAccessibleDescription("At most one email a day for this page.");
  await toggle.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("status").filter({ hasText: "Emails about new subscribers are on." })).toBeAttached();
  await expect(toggle).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  await page.reload();
  await expect(toggle).toBeChecked();

  // A save that fails puts the switch back and says so.
  await page.route("**/audience", (route) => (route.request().method() === "POST" ? route.abort() : route.continue()));
  await toggle.click();
  await expect(page.getByRole("alert").filter({ hasText: "Couldn't reach the server." })).toBeVisible();
  await expect(toggle).toBeChecked();
});

test("a tool's Manage opens the list of links, whatever the editor was last left on", async ({ page }) => {
  await page.goto(profileUrl);
  await page.locator("[data-hydrated]").waitFor();
  await page.getByRole("tab", { name: "Shop", exact: true }).filter({ visible: true }).click();
  await (await openWorkspaceMenu(page)).getByRole("link", { name: "Audience" }).click();
  await page.getByRole("link", { name: "Manage: Collect subscribers" }).click();
  await expect(page).toHaveURL(profileUrl);
  await expect(page.getByRole("tab", { name: "Links", exact: true }).filter({ visible: true })).toHaveAttribute("aria-selected", "true");
});

test("a visitor signs up and confirms from the email; the owner sees, exports and deletes the contact", async ({ page, browser }) => {
  await clearSink();
  await signUp(browser, FAN);
  const tokens = await tokensFor(FAN);
  expect((await sinkMessages())[0].raw).toMatch(/^Subject: Confirm your subscription\r?$/m);

  // Before confirming, the owner sees nothing to export.
  await page.goto(`${profileUrl}/audience`);
  await expect(page.getByText("0 confirmed contacts")).toBeVisible();
  await expect(page.getByRole("link", { name: "Export CSV" })).toHaveCount(0);
  // The visitor hasn't agreed to share the address yet, so the pending row masks it.
  await expect(page.getByRole("row").filter({ hasText: "f•••@example.com" })).toBeVisible();
  await expect(page.getByText(FAN)).toHaveCount(0);

  const { context, page: linkPage } = await useLink(browser, "confirm", tokens.confirm);
  // The same link again (a fresh load, as from the email): the preview already knows it's used, so there's no button.
  await linkPage.goto("about:blank");
  await linkPage.goto(`${MAIL}/auth/subscribe/confirm#token=${encodeURIComponent(tokens.confirm)}`);
  await expect(linkPage.getByTestId("subscribe-gone")).toBeFocused();
  await expect(linkPage.getByRole("button", { name: "Confirm subscription" })).toHaveCount(0);
  // Without a token there's nothing to confirm.
  await linkPage.goto(`${MAIL}/auth/subscribe/confirm`);
  await expect(linkPage.getByTestId("subscribe-gone")).toBeVisible();
  await context.close();

  await page.reload();
  await expect(page.getByText("1 confirmed contact", { exact: false })).toBeVisible();
  const row = page.getByRole("row").filter({ hasText: FAN });
  await expect(row.getByText("Confirmed")).toBeVisible();

  const download = page.waitForEvent("download");
  await page.getByRole("link", { name: "Export CSV" }).click();
  const file = await download;
  expect(file.suggestedFilename()).toBe(`${HANDLE}-contacts.csv`);
  const lines = (await readFile((await file.path())!, "utf8")).trimEnd().split("\r\n");
  expect(lines[0]).toBe("email,name,phone,note,source,confirmed_at,consent_text");
  expect(lines).toHaveLength(2);
  expect(lines[1]).toMatch(new RegExp(`^${FAN.replace(/\./g, "\\.")},,,,block,\\d{4}-\\d{2}-\\d{2}T`));

  // The owner switched on emails about new subscribers: one arrives, without the visitor's address.
  await expect.poll(async () => (await sinkMessages()).filter((m) => m.to.includes(OWNER.email)).length, { timeout: 10_000 }).toBe(1);
  const told = (await sinkMessages()).find((m) => m.to.includes(OWNER.email))!;
  expect(told.raw).toMatch(/^Subject: You have a new subscriber\r?$/m);
  expect(told.raw).not.toContain(FAN);

  // Delete: cancel returns focus to the row's button; confirming removes the row and says so.
  const del = row.getByRole("button", { name: `Delete ${FAN}` });
  await del.click();
  await expect(page.getByRole("alertdialog", { name: `Delete ${FAN}?` })).toBeVisible();
  await page.getByRole("button", { name: "Cancel" }).click();
  await expect(del).toBeFocused();
  await del.click();
  await page.getByRole("button", { name: "Delete contact" }).click();
  await expect(page.getByText(`Deleted ${FAN}.`)).toBeAttached();
  await expect(page.getByRole("row").filter({ hasText: FAN })).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId("audience-none")).toBeVisible();
});

test("a confirmed subscriber removes themselves with the email's remove link", async ({ page, browser }) => {
  await clearSink();
  await signUp(browser, LEAVER);
  const tokens = await tokensFor(LEAVER);
  (await useLink(browser, "confirm", tokens.confirm, "/subscribe")).context.close(); // An old-style link still works.

  await page.goto(`${profileUrl}/audience`);
  await expect(page.getByRole("row").filter({ hasText: LEAVER })).toBeVisible();
  // On a phone the table scrolls inside its own box; the page doesn't.
  await page.setViewportSize({ width: 375, height: 740 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);

  const { context, page: linkPage } = await useLink(browser, "remove", tokens.remove);
  await linkPage.goto("about:blank");
  await linkPage.goto(`${MAIL}/auth/subscribe/remove#token=${encodeURIComponent(tokens.remove)}`);
  await linkPage.getByRole("button", { name: "Remove my email" }).click();
  await expect(linkPage.getByTestId("subscribe-gone")).toBeFocused();
  await context.close();

  await page.reload();
  await expect(page.getByRole("row").filter({ hasText: LEAVER })).toHaveCount(0);
  await expect(page.getByTestId("audience-none")).toBeVisible();
});

test("phone width: the public form fits and its controls are large enough to tap", async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 375, height: 740 }, extraHTTPHeaders: { "x-forwarded-for": nextIp() } });
  const page = await context.newPage();
  await page.goto(`${MAIL}/${HANDLE}`);
  const form = page.getByRole("form", { name: "Join the club" });
  await expect(form).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375);
  for (const control of [form.getByLabel("Email address"), form.getByRole("button", { name: "Sign me up" })]) {
    const box = (await control.boundingBox())!;
    expect(box.height).toBeGreaterThanOrEqual(44);
  }
  await context.close();
});
